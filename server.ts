import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, Type } from "@google/genai";
import { WebSocketServer, WebSocket } from "ws";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";
// Production platforms commonly require 0.0.0.0; local development stays loopback-only.
const HOST = (process.env.HOST || (isProduction ? "0.0.0.0" : "127.0.0.1")).trim();
const isLoopbackHost = ["127.0.0.1", "localhost", "::1"].includes(HOST.toLowerCase());
const MAX_COLLAB_PAYLOAD_BYTES = 8 * 1024 * 1024;
const MAX_ACTIVE_ROOMS = 24;
const MAX_ROOM_CLIENTS = 8;
const ROOM_IDLE_TTL_MS = 15 * 60 * 1000;
const AI_REQUEST_WINDOW_MS = 60 * 1000;
const AI_REQUESTS_PER_WINDOW = 6;
const aiRequestWindows = new Map<string, { count: number; resetAt: number }>();

interface RoomClient {
  ws: WebSocket;
  clientId: string;
  name: string;
  color: string;
  cursor: { x: number; y: number; frame: number } | null;
}

interface CollabOperation {
  opId: string;
  type: string;
  payload: unknown;
  clientId: string;
  ts: number;
}

interface RoomState {
  id: string;
  projectSnapshot: unknown | null;
  revision: number;
  seenOpIds: Set<string>;
  clients: Map<string, RoomClient>;
  lastActivityAt: number;
}

const rooms = new Map<string, RoomState>();
const COLLAB_COLORS = ["#52e2be", "#f4b768", "#3b9ae1", "#e05a6d", "#8e6cef", "#8ef0d8"];

function sanitizeRoomId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  return cleaned || "studio-default";
}

function getOrCreateRoom(roomId: string): RoomState | null {
  const id = sanitizeRoomId(roomId);
  let room = rooms.get(id);
  if (!room) {
    if (rooms.size >= MAX_ACTIVE_ROOMS) return null;
    room = {
      id,
      projectSnapshot: null,
      revision: 0,
      seenOpIds: new Set<string>(),
      clients: new Map<string, RoomClient>(),
      lastActivityAt: Date.now(),
    };
    rooms.set(id, room);
  }
  room.lastActivityAt = Date.now();
  return room;
}

const roomGcTimer = setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (room.clients.size === 0 && now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
      rooms.delete(id);
    }
  }
}, 60_000);
roomGcTimer.unref?.();

function allowAiRequest(clientKey: string): boolean {
  const now = Date.now();
  let state = aiRequestWindows.get(clientKey);
  if (!state || state.resetAt <= now) {
    state = { count: 0, resetAt: now + AI_REQUEST_WINDOW_MS };
    aiRequestWindows.set(clientKey, state);
  }
  if (state.count >= AI_REQUESTS_PER_WINDOW) return false;
  state.count++;
  if (aiRequestWindows.size > 2_000) {
    for (const [key, value] of aiRequestWindows) {
      if (value.resetAt <= now) aiRequestWindows.delete(key);
    }
  }
  return true;
}

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isFiniteBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function validateDirectorPlan(plan: unknown, width: number, height: number): string | null {
  if (!isRecord(plan) || !Array.isArray(plan.frames) || plan.frames.length < 4 || plan.frames.length > 12) {
    return "The AI response must contain between 4 and 12 storyboard frames.";
  }
  if (plan.summary !== undefined && (typeof plan.summary !== "string" || plan.summary.length > 400)) {
    return "The AI response contains an invalid summary.";
  }
  if (plan.recommendedFps !== undefined && !isFiniteBetween(plan.recommendedFps, 6, 24)) {
    return "The AI response contains an invalid recommended frame rate.";
  }

  const allowedTools = new Set(["pencil", "line", "rectangle", "ellipse"]);
  const colorPattern = /^#[0-9a-f]{6}$/i;
  let totalStrokes = 0;

  for (const frame of plan.frames) {
    if (!isRecord(frame)) return "The AI response contains an invalid frame.";
    if (frame.note !== undefined && (typeof frame.note !== "string" || frame.note.length > 180)) {
      return "The AI response contains an oversized frame note.";
    }
    if (frame.duration !== undefined && !isFiniteBetween(frame.duration, 1, 48)) {
      return "The AI response contains an invalid frame exposure.";
    }

    if (frame.camera !== undefined) {
      if (!isRecord(frame.camera)) return "The AI response contains an invalid camera keyframe.";
      const camera = frame.camera;
      if (camera.x !== undefined && !isFiniteBetween(camera.x, -width, width)) return "Camera X is outside the safe range.";
      if (camera.y !== undefined && !isFiniteBetween(camera.y, -height, height)) return "Camera Y is outside the safe range.";
      if (camera.zoom !== undefined && !isFiniteBetween(camera.zoom, 0.4, 3.5)) return "Camera zoom is outside the safe range.";
      if (camera.rotationDeg !== undefined && !isFiniteBetween(camera.rotationDeg, -90, 90)) return "Camera rotation is outside the safe range.";
    }

    if (frame.rigPose !== undefined) {
      if (!isRecord(frame.rigPose)) return "The AI response contains an invalid rig pose.";
      const rig = frame.rigPose;
      if (rig.enabled !== undefined && typeof rig.enabled !== "boolean") return "Rig enabled must be boolean.";
      for (const key of ["hipX", "lHandX", "rHandX", "lFootX", "rFootX"]) {
        if (rig[key] !== undefined && !isFiniteBetween(rig[key], -width, width * 2)) return "A rig X coordinate is outside the safe range.";
      }
      for (const key of ["hipY", "lHandY", "rHandY", "lFootY", "rFootY"]) {
        if (rig[key] !== undefined && !isFiniteBetween(rig[key], -height, height * 2)) return "A rig Y coordinate is outside the safe range.";
      }
      if (rig.leanDeg !== undefined && !isFiniteBetween(rig.leanDeg, -90, 90)) return "Rig lean is outside the safe range.";
    }

    if (!Array.isArray(frame.strokes) || frame.strokes.length > 80) {
      return "A storyboard frame contains an invalid number of strokes.";
    }
    totalStrokes += frame.strokes.length;
    if (totalStrokes > 400) return "The AI storyboard contains too many strokes.";

    for (const stroke of frame.strokes) {
      if (!isRecord(stroke) || !allowedTools.has(String(stroke.tool))) return "The AI response contains an unsupported drawing tool.";
      if (typeof stroke.color !== "string" || !colorPattern.test(stroke.color)) return "The AI response contains an invalid stroke colour.";
      if (stroke.size !== undefined && !isFiniteBetween(stroke.size, 1, 48)) return "The AI response contains an invalid stroke size.";
      if (stroke.filled !== undefined && typeof stroke.filled !== "boolean") return "The AI response contains an invalid fill setting.";
      if (stroke.fillColor !== undefined && (typeof stroke.fillColor !== "string" || !colorPattern.test(stroke.fillColor))) return "The AI response contains an invalid fill colour.";
      if (!Array.isArray(stroke.points) || stroke.points.length < 2 || stroke.points.length > 300) return "The AI response contains invalid stroke points.";
      for (const point of stroke.points) {
        if (!isRecord(point) || !isFiniteBetween(point.x, -500, width + 500) || !isFiniteBetween(point.y, -500, height + 500)) {
          return "The AI response contains coordinates outside the safe drawing range.";
        }
      }
    }
  }

  return null;
}

function broadcastRoom(room: RoomState, message: unknown, excludeClientId?: string): void {
  const encoded = JSON.stringify(message);
  for (const [id, client] of room.clients) {
    if (id === excludeClientId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(encoded);
    }
  }
}

function presenceList(room: RoomState) {
  return [...room.clients.values()].map((c) => ({
    clientId: c.clientId,
    name: c.name,
    color: c.color,
    cursor: c.cursor,
  }));
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      aiConfigured: Boolean(createGeminiClient()),
      activeRooms: rooms.size,
      collaborationAvailable: isLoopbackHost,
      listeningHost: HOST,
    });
  });

  app.post("/api/ai-director", async (req, res) => {
    const clientKey = req.socket.remoteAddress || "unknown";
    if (!allowAiRequest(clientKey)) {
      return res.status(429).json({
        error: "AI Director rate limit reached. Wait one minute before trying again.",
      });
    }

    const ai = createGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error:
          "GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets to use AI Director.",
      });
    }

    const body = req.body ?? {};
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const width = Number.isFinite(body.width) ? Math.max(320, Math.min(3840, Number(body.width))) : 960;
    const height = Number.isFinite(body.height) ? Math.max(240, Math.min(2160, Number(body.height))) : 540;
    const fps = Number.isFinite(body.fps) ? Math.max(1, Math.min(60, Math.round(Number(body.fps)))) : 12;

    if (!prompt || prompt.length > 1500) {
      return res.status(400).json({
        error: "Please enter an animation direction prompt (1–1500 characters).",
      });
    }

    try {
      const systemInstruction = `You are AnimeForge AI Director, an expert 2D animation layout and storyboard director.
Given a user animation prompt and a canvas of ${width}x${height} at ${fps} FPS, output a structured, editable animation plan JSON.
Keep coordinates strictly inside 0..${width} (x) and 0..${height} (y).
Generate 4 to 12 sequential keyframes/frames that clearly stage the action with:
1. Clear stroke artwork on each frame (background horizon/props + character/subject strokes using tool 'pencil', 'line', 'rectangle', or 'ellipse').
2. An optional StickMotion character rig pose per frame (11 joints: head, neck, hip, lHand, rHand, lFoot, rFoot) so animators can edit the skeleton with IK.
3. Optional camera keyframes (x pan offset, y pan offset, zoom scale 0.6 to 2.0, rotationDeg -20 to 20).
Keep descriptions concise and artistic.`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Direct this 2D animation sequence on a ${width}x${height} canvas at ${fps} FPS:\n"${prompt}"`,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description: "Short 1-sentence director summary of the staging and timing.",
              },
              recommendedFps: {
                type: Type.INTEGER,
                description: "Suggested FPS between 6 and 24.",
              },
              frames: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    note: { type: Type.STRING },
                    duration: { type: Type.INTEGER },
                    camera: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                        zoom: { type: Type.NUMBER },
                        rotationDeg: { type: Type.NUMBER },
                      },
                    },
                    rigPose: {
                      type: Type.OBJECT,
                      properties: {
                        enabled: { type: Type.BOOLEAN },
                        hipX: { type: Type.NUMBER },
                        hipY: { type: Type.NUMBER },
                        leanDeg: { type: Type.NUMBER },
                        lHandX: { type: Type.NUMBER },
                        lHandY: { type: Type.NUMBER },
                        rHandX: { type: Type.NUMBER },
                        rHandY: { type: Type.NUMBER },
                        lFootX: { type: Type.NUMBER },
                        lFootY: { type: Type.NUMBER },
                        rFootX: { type: Type.NUMBER },
                        rFootY: { type: Type.NUMBER },
                      },
                    },
                    strokes: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          layerRole: { type: Type.STRING },
                          tool: { type: Type.STRING },
                          color: { type: Type.STRING },
                          size: { type: Type.NUMBER },
                          filled: { type: Type.BOOLEAN },
                          fillColor: { type: Type.STRING },
                          points: {
                            type: Type.ARRAY,
                            items: {
                              type: Type.OBJECT,
                              properties: {
                                x: { type: Type.NUMBER },
                                y: { type: Type.NUMBER },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });

      const rawText = (response.text ?? "{}").trim();
      if (rawText.length > 2 * 1024 * 1024) {
        return res.status(502).json({ error: "AI Director returned a storyboard that is too large." });
      }

      const plan = JSON.parse(rawText);
      const validationError = validateDirectorPlan(plan, width, height);
      if (validationError) {
        return res.status(502).json({
          error: "AI Director returned an invalid storyboard: " + validationError,
        });
      }
      return res.json({ plan });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "AI Director request failed.";
      return res.status(502).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_COLLAB_PAYLOAD_BYTES,
    perMessageDeflate: false,
  });

  httpServer.on("upgrade", (req, socket, head) => {
    let requestUrl: URL;
    try {
      requestUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    } catch {
      socket.destroy();
      return;
    }

    // Leave Vite's HMR upgrade paths to Vite. This handler owns only /ws.
    if (requestUrl.pathname !== "/ws") return;

    if (!isLoopbackHost) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    const origin = req.headers.origin;
    const requestHost = req.headers.host?.toLowerCase();
    let originAllowed = false;

    if (origin && requestHost) {
      try {
        const parsedOrigin = new URL(origin);
        originAllowed = parsedOrigin.host.toLowerCase() === requestHost;
      } catch {
        originAllowed = false;
      }
      const explicitOrigins = (process.env.ALLOWED_ORIGINS || "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      if (explicitOrigins.includes(origin)) originAllowed = true;
    }

    if (!originAllowed) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws, req) => {
    const reqUrl = new URL(req.url || "/ws", `http://${req.headers.host || "localhost"}`);
    const roomId = sanitizeRoomId(reqUrl.searchParams.get("room") || "studio-default");
    const clientName = (reqUrl.searchParams.get("name") || "Artist").trim().slice(0, 32) || "Artist";
    const clientId = `peer-${randomUUID()}`;
    const room = getOrCreateRoom(roomId);
    if (!room) {
      ws.close(1013, "Too many active collaboration rooms.");
      return;
    }
    if (room.clients.size >= MAX_ROOM_CLIENTS) {
      ws.close(1013, "This collaboration room is full.");
      return;
    }
    const color = COLLAB_COLORS[room.clients.size % COLLAB_COLORS.length];

    const client: RoomClient = { ws, clientId, name: clientName, color, cursor: null };
    room.clients.set(clientId, client);

    ws.send(
      JSON.stringify({
        type: "room:init",
        roomId: room.id,
        clientId,
        color,
        revision: room.revision,
        projectSnapshot: room.projectSnapshot,
        peers: presenceList(room),
      })
    );

    broadcastRoom(
      room,
      {
        type: "presence:update",
        peers: presenceList(room),
      },
      clientId
    );

    ws.on("message", (raw) => {
      try {
        const text = typeof raw === "string" ? raw : raw.toString("utf-8");
        if (Buffer.byteLength(text, "utf8") > MAX_COLLAB_PAYLOAD_BYTES) return;
        room.lastActivityAt = Date.now();
        const msg = JSON.parse(text);
        if (!msg || typeof msg !== "object") return;

        if (msg.type === "cursor:move" && msg.cursor && typeof msg.cursor === "object") {
          const x = Number(msg.cursor.x);
          const y = Number(msg.cursor.y);
          const frame = Number(msg.cursor.frame);
          if (Number.isFinite(x) && Number.isFinite(y)) {
            client.cursor = {
              x,
              y,
              frame: Number.isInteger(frame) ? frame : 0,
            };
            broadcastRoom(
              room,
              {
                type: "cursor:move",
                clientId,
                name: client.name,
                color: client.color,
                cursor: client.cursor,
              },
              clientId
            );
          }
          return;
        }

        if (msg.type === "project:sync" && isRecord(msg.projectSnapshot)) {
          const snapshotBytes = Buffer.byteLength(JSON.stringify(msg.projectSnapshot), "utf8");
          if (snapshotBytes > MAX_COLLAB_PAYLOAD_BYTES) return;
          const opId = typeof msg.opId === "string" ? msg.opId.slice(0, 128) : `sync-${Date.now()}-${randomUUID()}`;
          if (room.seenOpIds.has(opId)) return;
          room.seenOpIds.add(opId);
          if (room.seenOpIds.size > 500) {
            const first = room.seenOpIds.values().next().value;
            if (first) room.seenOpIds.delete(first);
          }
          room.projectSnapshot = msg.projectSnapshot;
          room.revision += 1;
          const op: CollabOperation = {
            opId,
            type: "project:sync",
            payload: msg.projectSnapshot,
            clientId,
            ts: Date.now(),
          };
          broadcastRoom(
            room,
            {
              type: "project:sync",
              revision: room.revision,
              op,
            },
            clientId
          );
        }
      } catch {
        // Ignore malformed WebSocket payloads
      }
    });

    ws.on("close", () => {
      room.clients.delete(clientId);
      broadcastRoom(room, {
        type: "presence:update",
        peers: presenceList(room),
      });
      room.lastActivityAt = Date.now();
    });
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(`AnimeForge server listening on http://${HOST}:${PORT}`);
    if (!isLoopbackHost) {
      console.warn("Collaboration WebSockets are disabled on non-loopback hosts until authenticated remote rooms are implemented.");
    }
  });
}

startServer();
