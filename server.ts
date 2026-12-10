import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, Type } from "@google/genai";
import { WebSocketServer, WebSocket } from "ws";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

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
}

const rooms = new Map<string, RoomState>();
const COLLAB_COLORS = ["#52e2be", "#f4b768", "#3b9ae1", "#e05a6d", "#8e6cef", "#8ef0d8"];

function sanitizeRoomId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  return cleaned || "studio-default";
}

function getOrCreateRoom(roomId: string): RoomState {
  const id = sanitizeRoomId(roomId);
  let room = rooms.get(id);
  if (!room) {
    room = {
      id,
      projectSnapshot: null,
      revision: 0,
      seenOpIds: new Set<string>(),
      clients: new Map<string, RoomClient>(),
    };
    rooms.set(id, room);
  }
  return room;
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
  app.use(express.json({ limit: "8mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      aiConfigured: Boolean(createGeminiClient()),
      activeRooms: rooms.size,
    });
  });

  app.post("/api/ai-director", async (req, res) => {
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
      const plan = JSON.parse(rawText);
      if (!plan || !Array.isArray(plan.frames) || plan.frames.length === 0) {
        return res.status(502).json({
          error: "AI Director returned an empty storyboard plan. Try rephrasing your prompt.",
        });
      }
      return res.json({ plan });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "AI Director request failed.";
      return res.status(502).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  wss.on("connection", (ws, req) => {
    const reqUrl = new URL(req.url || "/ws", `http://${req.headers.host || "localhost"}`);
    const roomId = sanitizeRoomId(reqUrl.searchParams.get("room") || "studio-default");
    const clientName = (reqUrl.searchParams.get("name") || "Artist").trim().slice(0, 32) || "Artist";
    const clientId = `peer-${Math.random().toString(36).slice(2, 9)}`;
    const room = getOrCreateRoom(roomId);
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
        if (text.length > 6 * 1024 * 1024) return;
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

        if (msg.type === "project:sync" && msg.projectSnapshot) {
          const opId = typeof msg.opId === "string" ? msg.opId : `sync-${Date.now()}-${Math.random()}`;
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
      if (room.clients.size === 0 && !room.projectSnapshot) {
        rooms.delete(room.id);
      }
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

  httpServer.listen(PORT, "127.0.0.1", () => {
    console.log(`AnimeForge server listening on http://127.0.0.1:${PORT}`);
  });
}

startServer();
