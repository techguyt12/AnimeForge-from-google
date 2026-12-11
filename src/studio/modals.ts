import {
  deleteLibraryProject,
  listLibraryProjects,
  loadLibraryProject,
  saveLibraryProject,
} from "./storage";

export interface DirectorPlan {
  summary?: string;
  recommendedFps?: number;
  frames: Array<{
    note?: string;
    duration?: number;
    camera?: { x?: number; y?: number; zoom?: number; rotationDeg?: number };
    rigPose?: {
      enabled?: boolean;
      hipX?: number;
      hipY?: number;
      leanDeg?: number;
      lHandX?: number;
      lHandY?: number;
      rHandX?: number;
      rHandY?: number;
      lFootX?: number;
      lFootY?: number;
      rFootX?: number;
      rFootY?: number;
    };
    strokes?: Array<{
      layerRole?: string;
      tool?: string;
      color?: string;
      size?: number;
      filled?: boolean;
      fillColor?: string;
      points?: Array<{ x: number; y: number }>;
    }>;
  }>;
}

export interface NewProjectSettings {
  name: string;
  width: number;
  height: number;
  fps: number;
  background: string;
}

export interface StudioModalBridge {
  getProject: () => {
    project_id: string;
    name: string;
    updated_at: string;
    fps: number;
    canvas: { width: number; height: number; background: string };
    frames: unknown[];
  };
  applyDirectorPlan: (plan: DirectorPlan, mode?: "replace" | "append") => void;
  createProjectWithSettings: (settings: NewProjectSettings) => void;
  loadProjectFromData: (data: unknown) => void;
  runStudioScript: (code: string) => string;
  getCollabState: () => {
    connected: boolean;
    roomId: string;
    artistName: string;
    peers: Array<{ clientId: string; name: string; color: string }>;
  };
  connectCollab: (roomId: string, artistName: string) => void;
  disconnectCollab: () => void;
  toast: (msg: string) => void;
}

const MODAL_STYLE_ID = "animeforge-v2-modal-styles";

function ensureModalStyles() {
  if (document.getElementById(MODAL_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = MODAL_STYLE_ID;
  style.textContent = `
    .af-dialog-backdrop {
      position: fixed; inset: 0; background: rgba(5,8,13,.74); backdrop-filter: blur(5px);
      display: none; place-items: center; z-index: 80;
    }
    .af-dialog-backdrop.open { display: grid; }
    .af-dialog {
      width: min(620px, calc(100vw - 28px)); max-height: calc(100vh - 40px);
      background: var(--panel, #161f2b); border: 1px solid var(--line, #34465c); border-radius: 14px;
      padding: 18px 20px; box-shadow: var(--shadow, 0 22px 54px rgba(0,0,0,.6));
      display: flex; flex-direction: column; gap: 12px; color: var(--text, #eef3fa);
    }
    .af-dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .af-dialog-head h2 { margin: 0; font-size: 15px; font-weight: 700; }
    .af-dialog-body { overflow: auto; display: flex; flex-direction: column; gap: 10px; font-size: 12px; }
    .af-dialog textarea, .af-dialog input[type="text"] {
      width: 100%; background: var(--bg, #10161f); border: 1px solid var(--line, #304157); border-radius: 8px;
      color: var(--text, #eef3fa); padding: 9px 11px; font-family: inherit; font-size: 12px;
    }
    .af-dialog textarea.code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; min-height: 150px; }
    .af-dialog textarea:focus, .af-dialog input[type="text"]:focus { outline: none; border-color: var(--accent, #52e2be); }
    .af-plan-card {
      background: var(--bg, #10161f); border: 1px solid var(--line, #2b3a4f); border-radius: 10px; padding: 11px;
      display: flex; flex-direction: column; gap: 8px;
    }
    .af-list-row {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 8px 10px; border-radius: 9px; background: var(--panel2, #18202c); border: 1px solid var(--line, #263244);
    }
    .af-list-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .af-list-meta strong { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .af-list-meta span { font-size: 10px; color: var(--muted, #8b99ad); }
    .af-btn-row { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; align-items: center; }
    .af-chip-row { display: flex; gap: 6px; flex-wrap: wrap; }
    .af-chip-btn {
      font-size: 11px; padding: 4px 9px; border-radius: 99px;
      background: var(--panel2, #18202c); border: 1px solid var(--line, #2d3c52); color: var(--text, #dce6f2);
    }
    .af-chip-btn:hover { border-color: var(--accent, #52e2be); color: var(--accent2, #8ef0d8); }
    .af-seg {
      display: inline-flex; padding: 2px; border-radius: 8px;
      background: var(--bg, #10161f); border: 1px solid var(--line, #2d3c52); gap: 2px;
    }
    .af-seg button {
      border: 0; border-radius: 6px; padding: 5px 10px; font-size: 11px;
      background: transparent; color: var(--muted, #8b99ad);
    }
    .af-seg button.active {
      background: var(--accent-soft, rgba(82,226,190,.16)); color: var(--accent2, #8ef0d8); font-weight: 650;
    }
    .af-story-strip {
      display: flex; gap: 8px; overflow-x: auto; padding: 4px 2px;
    }
    .af-story-thumb {
      flex: 0 0 98px; display: flex; flex-direction: column; gap: 4px;
      background: var(--panel2, #18202c); border: 1px solid var(--line, #2b3a4f); border-radius: 8px; padding: 4px;
    }
    .af-story-thumb canvas { width: 88px; height: 50px; border-radius: 4px; background: #fff; display: block; }
    .af-story-thumb span { font-size: 10px; color: var(--muted, #8b99ad); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .af-shortcut-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; }
    .af-shortcut-group { background: var(--panel2, #18202c); border: 1px solid var(--line, #263244); border-radius: 10px; padding: 11px 12px; display: flex; flex-direction: column; gap: 6px; }
    .af-shortcut-group h3 { margin: 0 0 2px; font-size: 11px; text-transform: uppercase; letter-spacing: .7px; color: var(--accent2, #8ef0d8); }
    .af-shortcut-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; }
    .af-error { color: #ffb4bd; background: rgba(240,116,130,.12); border: 1px solid rgba(240,116,130,.4); padding: 8px 10px; border-radius: 8px; font-size: 11px; }
    .af-peer-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 99px; background: var(--panel2, #18202c); border: 1px solid var(--line, #2d3c52); font-size: 11px; }
    .af-peer-dot { width: 8px; height: 8px; border-radius: 50%; }
    .af-aspect-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(112px, 1fr)); gap: 8px; }
    .af-aspect-card {
      display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 10px 8px;
      border-radius: 10px; background: var(--panel2, #18202c); border: 1px solid var(--line, #263244);
      color: var(--text, #eef3fa); text-align: center; cursor: pointer;
    }
    .af-aspect-card.active { border-color: var(--accent, #52e2be); background: var(--accent-soft, rgba(82,226,190,.14)); color: var(--accent2, #8ef0d8); }
    .af-aspect-box { border: 2px solid currentColor; border-radius: 3px; opacity: 0.8; }
    .af-field-label { font-size: 11px; font-weight: 700; color: var(--muted, #8b99ad); text-transform: uppercase; letter-spacing: .6px; margin-top: 4px; }
  `;
  document.head.appendChild(style);
}

const openDialogs: Array<() => void> = [];
let escBound = false;

function ensureEscHandler() {
  if (escBound) return;
  escBound = true;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && openDialogs.length > 0) {
      const topClose = openDialogs[openDialogs.length - 1];
      topClose();
    }
  });
}

function createDialogShell(id: string, title: string): {
  backdrop: HTMLDivElement;
  body: HTMLDivElement;
  close: () => void;
  open: () => void;
} {
  ensureModalStyles();
  ensureEscHandler();
  const existing = document.getElementById(id);
  if (existing) existing.remove();

  const backdrop = document.createElement("div");
  backdrop.id = id;
  backdrop.className = "af-dialog-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", title);

  const dialog = document.createElement("div");
  dialog.className = "af-dialog";

  const head = document.createElement("div");
  head.className = "af-dialog-head";
  const h2 = document.createElement("h2");
  h2.textContent = title;
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "quiet";
  closeBtn.textContent = "Close";
  closeBtn.setAttribute("aria-label", `Close ${title}`);
  head.append(h2, closeBtn);

  const body = document.createElement("div");
  body.className = "af-dialog-body";

  dialog.append(head, body);
  backdrop.append(dialog);
  document.body.append(backdrop);

  const close = () => {
    backdrop.classList.remove("open");
    const idx = openDialogs.lastIndexOf(close);
    if (idx >= 0) openDialogs.splice(idx, 1);
  };
  const open = () => {
    if (!backdrop.classList.contains("open")) openDialogs.push(close);
    backdrop.classList.add("open");
    closeBtn.focus();
  };
  closeBtn.onclick = close;
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });

  return { backdrop, body, close, open };
}

function renderPlanThumb(
  frame: DirectorPlan["frames"][number],
  projW: number,
  projH: number,
  bg: string
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 176;
  c.height = 100;
  const ctx = c.getContext("2d");
  if (!ctx) return c;
  ctx.fillStyle = bg || "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  const sx = c.width / Math.max(1, projW);
  const sy = c.height / Math.max(1, projH);
  ctx.save();
  ctx.scale(sx, sy);
  for (const st of frame.strokes || []) {
    const pts = st.points || [];
    if (!pts.length) continue;
    ctx.strokeStyle = st.color || "#202832";
    ctx.lineWidth = Math.max(2, st.size || 4);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (st.tool === "ellipse" && pts.length >= 2) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
    } else if (st.tool === "rectangle" && pts.length >= 2) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    } else {
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    }
    if (st.filled) {
      ctx.fillStyle = st.fillColor || st.color || "#63d7bd";
      ctx.fill();
    }
    ctx.stroke();
  }
  if (frame.rigPose && frame.rigPose.enabled !== false) {
    const hx = frame.rigPose.hipX ?? projW / 2;
    const hy = frame.rigPose.hipY ?? projH * 0.58;
    ctx.strokeStyle = "#202832";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(hx, hy - 70);
    ctx.lineTo(hx, hy);
    ctx.moveTo(hx, hy - 48);
    ctx.lineTo(frame.rigPose.lHandX ?? hx - 50, frame.rigPose.lHandY ?? hy - 20);
    ctx.moveTo(hx, hy - 48);
    ctx.lineTo(frame.rigPose.rHandX ?? hx + 50, frame.rigPose.rHandY ?? hy - 20);
    ctx.moveTo(hx, hy);
    ctx.lineTo(frame.rigPose.lFootX ?? hx - 30, frame.rigPose.lFootY ?? hy + 110);
    ctx.moveTo(hx, hy);
    ctx.lineTo(frame.rigPose.rFootX ?? hx + 30, frame.rigPose.rFootY ?? hy + 110);
    ctx.stroke();
  }
  ctx.restore();
  return c;
}

export function createStudioModals(bridge: StudioModalBridge) {
  let lastPlan: DirectorPlan | null = null;
  let applyMode: "replace" | "append" = "replace";

  // 1. AI Director Modal
  const aiDialog = createDialogShell("aiDirectorModal", "✦ AI Director — Storyboard & Rig Plan");
  const aiChips = document.createElement("div");
  aiChips.className = "af-chip-row";
  const presets: Array<[string, string]> = [
    ["Action Jump", "A stick hero crouches, leaps energetically across the stage over a crystal, and lands in a pose with camera zoom."],
    ["Walk Cycle", "An 8-frame looping side-view character walk cycle with swinging arms, footsteps, and subtle ground line."],
    ["Sakuga Impact", "A dramatic 6-frame anime dash and energy burst with speed lines and dynamic camera tilt."],
    ["Wave Hello", "A friendly mascot bounces onto stage, waves both hands happily, and winks as the camera pans closer."],
  ];
  const aiPromptInput = document.createElement("textarea");
  aiPromptInput.rows = 3;
  aiPromptInput.placeholder =
    "Describe a scene: e.g. 'A stick hero walks onto stage, jumps over a glowing crystal, and waves with a camera zoom-in.'";
  aiPromptInput.setAttribute("aria-label", "Animation prompt");

  for (const [label, text] of presets) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "af-chip-btn";
    chip.textContent = label;
    chip.onclick = () => {
      aiPromptInput.value = text;
      aiPromptInput.focus();
    };
    aiChips.append(chip);
  }

  const aiStatus = document.createElement("div");
  const aiPreview = document.createElement("div");
  const aiActions = document.createElement("div");
  aiActions.className = "af-btn-row";
  aiActions.style.justifyContent = "space-between";

  const modeSeg = document.createElement("div");
  modeSeg.className = "af-seg";
  const replaceBtn = document.createElement("button");
  replaceBtn.type = "button";
  replaceBtn.className = "active";
  replaceBtn.textContent = "Replace Scene";
  const appendBtn = document.createElement("button");
  appendBtn.type = "button";
  appendBtn.textContent = "Append After Frame";
  replaceBtn.onclick = () => {
    applyMode = "replace";
    replaceBtn.classList.add("active");
    appendBtn.classList.remove("active");
  };
  appendBtn.onclick = () => {
    applyMode = "append";
    appendBtn.classList.add("active");
    replaceBtn.classList.remove("active");
  };
  modeSeg.append(replaceBtn, appendBtn);

  const aiRightBtns = document.createElement("div");
  aiRightBtns.className = "af-btn-row";
  const generateBtn = document.createElement("button");
  generateBtn.type = "button";
  generateBtn.className = "primary";
  generateBtn.textContent = "Generate Preview Plan";
  const applyPlanBtn = document.createElement("button");
  applyPlanBtn.type = "button";
  applyPlanBtn.textContent = "Apply as 1 Undo Step";
  applyPlanBtn.disabled = true;
  aiRightBtns.append(generateBtn, applyPlanBtn);

  aiActions.append(modeSeg, aiRightBtns);
  aiDialog.body.append(aiChips, aiPromptInput, aiActions, aiStatus, aiPreview);

  generateBtn.onclick = async () => {
    const prompt = aiPromptInput.value.trim();
    if (!prompt) {
      aiStatus.innerHTML = `<div class="af-error">Enter a scene description first.</div>`;
      return;
    }
    const proj = bridge.getProject();
    generateBtn.disabled = true;
    generateBtn.textContent = "Directing…";
    aiStatus.textContent = "";
    aiPreview.innerHTML = "";
    applyPlanBtn.disabled = true;
    lastPlan = null;

    try {
      const res = await fetch("/api/ai-director", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          width: proj.canvas.width,
          height: proj.canvas.height,
          fps: proj.fps,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Request failed (${res.status})`);
      }
      lastPlan = data.plan as DirectorPlan;
      const strokeCount = lastPlan.frames.reduce((sum, f) => sum + (f.strokes?.length || 0), 0);
      const rigFrames = lastPlan.frames.filter((f) => f.rigPose?.enabled).length;
      const camFrames = lastPlan.frames.filter((f) => f.camera).length;

      const card = document.createElement("div");
      card.className = "af-plan-card";
      const summaryEl = document.createElement("strong");
      summaryEl.textContent = lastPlan.summary || "Storyboard plan ready";
      const statsEl = document.createElement("div");
      statsEl.textContent = `${lastPlan.frames.length} frames · ${strokeCount} editable strokes · ${rigFrames} rig poses · ${camFrames} camera cues · ${lastPlan.recommendedFps || proj.fps} FPS`;
      card.append(summaryEl, statsEl);

      const strip = document.createElement("div");
      strip.className = "af-story-strip";
      lastPlan.frames.forEach((f, idx) => {
        const cell = document.createElement("div");
        cell.className = "af-story-thumb";
        const thumb = renderPlanThumb(f, proj.canvas.width, proj.canvas.height, proj.canvas.background);
        const cap = document.createElement("span");
        cap.textContent = `#${idx + 1} ${f.note || `${f.strokes?.length || 0} strokes`}`;
        cell.append(thumb, cap);
        strip.append(cell);
      });
      card.append(strip);

      aiPreview.append(card);
      applyPlanBtn.disabled = false;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "AI Director request failed.";
      const errBox = document.createElement("div");
      errBox.className = "af-error";
      errBox.textContent = msg;
      aiStatus.append(errBox);
    } finally {
      generateBtn.disabled = false;
      generateBtn.textContent = "Generate Preview Plan";
    }
  };

  applyPlanBtn.onclick = () => {
    if (!lastPlan) return;
    bridge.applyDirectorPlan(lastPlan, applyMode);
    aiDialog.close();
  };

  // 2. IndexedDB Project Library Modal
  const libraryDialog = createDialogShell("libraryModal", "Project Library (IndexedDB)");
  const libTop = document.createElement("div");
  libTop.className = "af-btn-row";
  libTop.style.justifyContent = "space-between";
  const libInfo = document.createElement("span");
  libInfo.style.color = "#8b99ad";
  libInfo.textContent = "Stores multi-megabyte projects locally beyond browser cookie/localStorage limits.";
  const saveToLibBtn = document.createElement("button");
  saveToLibBtn.type = "button";
  saveToLibBtn.className = "primary";
  saveToLibBtn.textContent = "Save Current Project";
  libTop.append(libInfo, saveToLibBtn);
  const libList = document.createElement("div");
  libList.style.display = "flex";
  libList.style.flexDirection = "column";
  libList.style.gap = "8px";
  libraryDialog.body.append(libTop, libList);

  async function refreshLibraryList() {
    libList.innerHTML = `<div style="color:#8b99ad">Loading saved projects…</div>`;
    try {
      const items = await listLibraryProjects();
      libList.innerHTML = "";
      if (!items.length) {
        const empty = document.createElement("div");
        empty.style.color = "#8b99ad";
        empty.textContent = "No projects saved in your IndexedDB library yet.";
        libList.append(empty);
        return;
      }
      for (const item of items) {
        const row = document.createElement("div");
        row.className = "af-list-row";
        const meta = document.createElement("div");
        meta.className = "af-list-meta";
        const title = document.createElement("strong");
        title.textContent = item.name;
        const sub = document.createElement("span");
        sub.textContent = `${item.frameCount} frames · ${item.width}×${item.height} · ${new Date(item.updated_at).toLocaleString()}`;
        meta.append(title, sub);

        const btns = document.createElement("div");
        btns.style.display = "flex";
        btns.style.gap = "6px";
        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.textContent = "Open";
        openBtn.onclick = async () => {
          const loaded = await loadLibraryProject(item.project_id);
          if (loaded) {
            bridge.loadProjectFromData(loaded);
            libraryDialog.close();
          }
        };
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "danger";
        delBtn.textContent = "Delete";
        delBtn.onclick = async () => {
          await deleteLibraryProject(item.project_id);
          await refreshLibraryList();
          bridge.toast("Removed from library");
        };
        btns.append(openBtn, delBtn);
        row.append(meta, btns);
        libList.append(row);
      }
    } catch (err: unknown) {
      libList.innerHTML = "";
      const errBox = document.createElement("div");
      errBox.className = "af-error";
      errBox.textContent = err instanceof Error ? err.message : "Could not read IndexedDB library.";
      libList.append(errBox);
    }
  }

  saveToLibBtn.onclick = async () => {
    try {
      const proj = bridge.getProject();
      await saveLibraryProject(proj);
      bridge.toast(`Saved "${proj.name}" to IndexedDB library`);
      await refreshLibraryList();
    } catch (err: unknown) {
      bridge.toast(err instanceof Error ? err.message : "Library save failed");
    }
  };

  // 3. Collaboration Modal (Real WebSocket Room Sync)
  const collabDialog = createDialogShell("collabModal", "Live Multi-User Studio (WebSocket)");
  const roomInput = document.createElement("input");
  roomInput.type = "text";
  roomInput.placeholder = "Room ID (e.g. studio-cut-01)";
  roomInput.setAttribute("aria-label", "Collaboration room ID");
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.placeholder = "Your artist name";
  nameInput.setAttribute("aria-label", "Your artist name");
  const collabPeers = document.createElement("div");
  collabPeers.style.display = "flex";
  collabPeers.style.flexWrap = "wrap";
  collabPeers.style.gap = "6px";
  const collabActions = document.createElement("div");
  collabActions.className = "af-btn-row";
  const joinBtn = document.createElement("button");
  joinBtn.type = "button";
  joinBtn.className = "primary";
  joinBtn.textContent = "Connect Room";
  const leaveBtn = document.createElement("button");
  leaveBtn.type = "button";
  leaveBtn.className = "danger";
  leaveBtn.textContent = "Disconnect";
  collabActions.append(joinBtn, leaveBtn);
  collabDialog.body.append(
    Object.assign(document.createElement("div"), {
      textContent: "Join the same Room ID across tabs or browsers to sync strokes, frames, and live cursors over WebSockets.",
      style: "color:#8b99ad",
    }),
    roomInput,
    nameInput,
    collabActions,
    collabPeers
  );

  function refreshCollabModal() {
    const st = bridge.getCollabState();
    roomInput.value = st.roomId;
    nameInput.value = st.artistName;
    joinBtn.textContent = st.connected ? "Reconnect" : "Connect Room";
    leaveBtn.disabled = !st.connected;
    collabPeers.innerHTML = "";
    if (!st.connected) {
      const msg = document.createElement("span");
      msg.style.color = "#8b99ad";
      msg.textContent = "Not connected to a live room.";
      collabPeers.append(msg);
      return;
    }
    for (const peer of st.peers) {
      const chip = document.createElement("span");
      chip.className = "af-peer-chip";
      const dot = document.createElement("span");
      dot.className = "af-peer-dot";
      dot.style.background = peer.color;
      const lbl = document.createElement("span");
      lbl.textContent = peer.name;
      chip.append(dot, lbl);
      collabPeers.append(chip);
    }
  }

  joinBtn.onclick = () => {
    bridge.connectCollab(roomInput.value.trim() || "studio-default", nameInput.value.trim() || "Artist");
    setTimeout(refreshCollabModal, 250);
  };
  leaveBtn.onclick = () => {
    bridge.disconnectCollab();
    refreshCollabModal();
  };

  // 4. Programmable Script Console Modal
  const scriptDialog = createDialogShell("scriptConsoleModal", "Studio Scripting Console (window.animeforge)");
  const scriptWarning = document.createElement("div");
  scriptWarning.setAttribute("role", "note");
  scriptWarning.style.cssText = "padding:10px 12px;border:1px solid rgba(242,182,109,.35);border-radius:10px;background:rgba(242,182,109,.08);color:#f2c98f;font-size:12px;line-height:1.5;";
  scriptWarning.textContent = "Trusted code only: scripts run in the Studio page, not in an isolated sandbox. They can access the page and browser capabilities available to the app. Do not paste scripts from sources you do not trust.";

  const scriptPresets = document.createElement("div");
  scriptPresets.className = "af-btn-row";
  scriptPresets.style.justifyContent = "flex-start";
  const scriptEditor = document.createElement("textarea");
  scriptEditor.className = "code";
  scriptEditor.setAttribute("aria-label", "Studio automation script");
  scriptEditor.value = `// Add 6 procedural starry sparkles across frames\nfor (let i = 0; i < 6; i++) {\n  const x = 140 + i * 130;\n  const y = 140 + Math.sin(i) * 55;\n  animeforge.addStroke({\n    tool: "ellipse",\n    color: "#52e2be",\n    size: 3,\n    filled: true,\n    fillColor: "#8ef0d8",\n    points: [{ x: x - 14, y: y - 14 }, { x: x + 14, y: y + 14 }]\n  });\n}\nreturn "Added 6 procedural starbursts";`;

  const scriptOutput = document.createElement("div");
  scriptOutput.style.fontSize = "11px";
  scriptOutput.style.color = "#8ef0d8";

  const preset1 = document.createElement("button");
  preset1.type = "button";
  preset1.textContent = "Preset: Starbursts";
  preset1.onclick = () => {
    scriptEditor.value = `for (let i = 0; i < 6; i++) {\n  const x = 140 + i * 130;\n  const y = 140 + Math.sin(i) * 55;\n  animeforge.addStroke({\n    tool: "ellipse",\n    color: "#52e2be",\n    size: 3,\n    filled: true,\n    fillColor: "#8ef0d8",\n    points: [{ x: x - 14, y: y - 14 }, { x: x + 14, y: y + 14 }]\n  });\n}\nreturn "Added 6 starbursts";`;
  };

  const preset2 = document.createElement("button");
  preset2.type = "button";
  preset2.textContent = "Preset: Sine Wave";
  preset2.onclick = () => {
    scriptEditor.value = `const pts = [];\nfor (let x = 80; x <= 880; x += 20) {\n  pts.push({ x, y: 380 + Math.sin(x * 0.025) * 42, pressure: 0.6 });\n}\nanimeforge.addStroke({ tool: "pencil", brushStyle: "ink", color: "#3b9ae1", size: 6, points: pts });\nreturn "Drew procedural wave";`;
  };

  const runScriptBtn = document.createElement("button");
  runScriptBtn.type = "button";
  runScriptBtn.className = "primary";
  runScriptBtn.textContent = "Run Script (1 Undo Step)";
  runScriptBtn.onclick = () => {
    try {
      const out = bridge.runStudioScript(scriptEditor.value);
      scriptOutput.style.color = "#8ef0d8";
      scriptOutput.textContent = out;
    } catch (err: unknown) {
      scriptOutput.style.color = "#ffb4bd";
      scriptOutput.textContent = err instanceof Error ? err.message : "Script error";
    }
  };

  scriptPresets.append(preset1, preset2);
  const scriptFooter = document.createElement("div");
  scriptFooter.className = "af-btn-row";
  scriptFooter.append(runScriptBtn);
  scriptDialog.body.append(scriptWarning, scriptPresets, scriptEditor, scriptFooter, scriptOutput);

  // 5. Keyboard Shortcuts & Gestures Modal
  const shortcutsDialog = createDialogShell("shortcutsModal", "Keyboard Shortcuts & Touch Gestures");
  const scGrid = document.createElement("div");
  scGrid.className = "af-shortcut-grid";
  const groups: Array<{ title: string; items: Array<[string, string]> }> = [
    {
      title: "Drawing & Selection",
      items: [
        ["Brush / Instant Eraser", "B / E"],
        ["Krita Radial Palette", "Q / Right-Click"],
        ["Paint Bucket Fill", "G"],
        ["Select / Lasso / Wand", "V / L / W"],
        ["Inline Text Tool", "T"],
        ["Snapping Ruler", "U"],
        ["2D IK Rigging", "K"],
        ["Brush Size − / +", "[ / ]"],
      ],
    },
    {
      title: "Canvas & Playback",
      items: [
        ["Play / Pause", "Space"],
        ["Temporary Pan", "Space + Drag / H"],
        ["Rotate Canvas", "Shift+Alt+Drag"],
        ["Flip View (Mirror)", "F"],
        ["Focus Canvas (Hide UI)", "Tab"],
        ["Toggle Inspector / Expand Stage", "\\ / Alt+I"],
        ["Zoom In / Out", "Ctrl/⌘ + Wheel"],
        ["Undo / Redo", "Ctrl/⌘+Z / Y"],
      ],
    },
    {
      title: "Timeline & Frames",
      items: [
        ["Step Prev / Next Frame", "← / →"],
        ["Reorder Frame", "Alt + ← / →"],
        ["Duplicate Selection", "Ctrl/⌘ + D"],
        ["Copy / Paste Strokes", "Ctrl/⌘ + C / V"],
      ],
    },
    {
      title: "Touch & Tablet",
      items: [
        ["Undo Gesture", "2-Finger Tap"],
        ["Redo Gesture", "3-Finger Tap"],
        ["Pinch Zoom & Twist Rotate", "2-Finger Pinch/Twist"],
        ["Close Any Modal", "Esc"],
      ],
    },
  ];
  for (const g of groups) {
    const card = document.createElement("div");
    card.className = "af-shortcut-group";
    const h3 = document.createElement("h3");
    h3.textContent = g.title;
    card.append(h3);
    for (const [label, key] of g.items) {
      const row = document.createElement("div");
      row.className = "af-shortcut-row";
      const lbl = document.createElement("span");
      lbl.textContent = label;
      const kbd = document.createElement("span");
      kbd.className = "kbd";
      kbd.textContent = key;
      row.append(lbl, kbd);
      card.append(row);
    }
    scGrid.append(card);
  }
  shortcutsDialog.body.append(scGrid);

  // 6. New Project Setup Wizard Modal
  const newProjDialog = createDialogShell("newProjectWizardModal", "New Animation Scene");
  let wizWidth = 960;
  let wizHeight = 540;
  let wizFps = 12;
  let wizBg = "#ffffff";

  const wizNameInput = document.createElement("input");
  wizNameInput.type = "text";
  wizNameInput.value = "Untitled animation";
  wizNameInput.placeholder = "Scene title";
  wizNameInput.setAttribute("aria-label", "New scene name");

  const aspectPresets: Array<{ label: string; sub: string; w: number; h: number; bw: number; bh: number }> = [
    { label: "16:9 Studio", sub: "960 × 540", w: 960, h: 540, bw: 32, bh: 18 },
    { label: "16:9 Full HD", sub: "1920 × 1080", w: 1920, h: 1080, bw: 32, bh: 18 },
    { label: "9:16 Reels", sub: "720 × 1280", w: 720, h: 1280, bw: 16, bh: 28 },
    { label: "1:1 Square", sub: "1080 × 1080", w: 1080, h: 1080, bw: 24, bh: 24 },
    { label: "4:3 Classic", sub: "960 × 720", w: 960, h: 720, bw: 26, bh: 20 },
  ];
  const aspectGrid = document.createElement("div");
  aspectGrid.className = "af-aspect-grid";
  const aspectCards: HTMLButtonElement[] = [];
  aspectPresets.forEach((p, idx) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "af-aspect-card" + (idx === 0 ? " active" : "");
    const box = document.createElement("div");
    box.className = "af-aspect-box";
    box.style.width = `${p.bw}px`;
    box.style.height = `${p.bh}px`;
    const title = document.createElement("strong");
    title.style.fontSize = "12px";
    title.textContent = p.label;
    const sub = document.createElement("span");
    sub.style.fontSize = "10px";
    sub.style.opacity = "0.75";
    sub.textContent = p.sub;
    card.append(box, title, sub);
    card.onclick = () => {
      wizWidth = p.w;
      wizHeight = p.h;
      aspectCards.forEach((c) => c.classList.remove("active"));
      card.classList.add("active");
    };
    aspectCards.push(card);
    aspectGrid.append(card);
  });

  const fpsSeg = document.createElement("div");
  fpsSeg.className = "af-seg";
  const fpsBtns: HTMLButtonElement[] = [];
  for (const fpsVal of [6, 12, 15, 24, 30]) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = `${fpsVal} FPS`;
    if (fpsVal === 12) b.classList.add("active");
    b.onclick = () => {
      wizFps = fpsVal;
      fpsBtns.forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
    };
    fpsBtns.push(b);
    fpsSeg.append(b);
  }

  const paperRow = document.createElement("div");
  paperRow.className = "af-chip-row";
  paperRow.style.alignItems = "center";
  const paperInput = document.createElement("input");
  paperInput.type = "color";
  paperInput.value = "#ffffff";
  paperInput.setAttribute("aria-label", "Paper colour");
  paperInput.style.width = "38px";
  paperInput.style.height = "28px";
  paperInput.style.border = "0";
  paperInput.style.background = "transparent";
  paperInput.oninput = () => { wizBg = paperInput.value; };
  for (const [label, hex] of [["White Paper", "#ffffff"], ["Warm Cream", "#fdf7e9"], ["Blueprint", "#edf4fb"], ["Night Dark", "#141b24"]]) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "af-chip-btn";
    chip.textContent = label;
    chip.onclick = () => {
      wizBg = hex;
      paperInput.value = hex;
    };
    paperRow.append(chip);
  }
  paperRow.append(paperInput);

  const wizFooter = document.createElement("div");
  wizFooter.className = "af-btn-row";
  const wizCancelBtn = document.createElement("button");
  wizCancelBtn.type = "button";
  wizCancelBtn.textContent = "Cancel";
  wizCancelBtn.onclick = () => newProjDialog.close();
  const wizCreateBtn = document.createElement("button");
  wizCreateBtn.type = "button";
  wizCreateBtn.className = "primary";
  wizCreateBtn.textContent = "Create Scene";
  wizCreateBtn.onclick = () => {
    bridge.createProjectWithSettings({
      name: wizNameInput.value.trim() || "Untitled animation",
      width: wizWidth,
      height: wizHeight,
      fps: wizFps,
      background: wizBg,
    });
    newProjDialog.close();
  };
  wizFooter.append(wizCancelBtn, wizCreateBtn);

  newProjDialog.body.append(
    Object.assign(document.createElement("div"), { className: "af-field-label", textContent: "Scene Title" }),
    wizNameInput,
    Object.assign(document.createElement("div"), { className: "af-field-label", textContent: "Canvas Aspect & Size" }),
    aspectGrid,
    Object.assign(document.createElement("div"), { className: "af-field-label", textContent: "Frame Rate" }),
    fpsSeg,
    Object.assign(document.createElement("div"), { className: "af-field-label", textContent: "Paper Colour" }),
    paperRow,
    wizFooter
  );

  // 7. Unified Settings Hub Modal
  const settingsDialog = createDialogShell("settingsHubModal", "Unified Settings Hub");
  const sSearch = document.createElement("input");
  sSearch.type = "text";
  sSearch.placeholder = "Search preferences (canvas, audio, fps, theme)...";
  sSearch.setAttribute("aria-label", "Search settings");

  const sTabsRow = document.createElement("div");
  sTabsRow.className = "af-chip-row";
  const sCats = ["Canvas & Defaults", "Audio & Export", "AI & Script", "Touch & Stylus", "Theme & Display"];
  let activeSCat = "Canvas & Defaults";
  const sContent = document.createElement("div");
  sContent.style.cssText = "display:flex;flex-direction:column;gap:10px;margin-top:8px";

  function renderSettingsCat() {
    sContent.innerHTML = "";
    const card = document.createElement("div");
    card.className = "af-plan-card";
    const h3 = document.createElement("h3");
    h3.textContent = activeSCat;
    h3.style.cssText = "margin:0;font-size:13px;font-weight:700;color:var(--accent2)";
    card.append(h3);

    if (activeSCat === "Canvas & Defaults") {
      card.append(
        Object.assign(document.createElement("div"), { textContent: "Default Canvas Resolution: 960 × 540 (16:9)" }),
        Object.assign(document.createElement("div"), { textContent: "Default Frame Rate: 12 FPS (Cinematic Cel)" }),
        Object.assign(document.createElement("div"), { textContent: "Onion Skin Opacity & Ghosting: Enabled" })
      );
    } else if (activeSCat === "Audio & Export") {
      card.append(
        Object.assign(document.createElement("div"), { textContent: "WebM / MP4 Codec: VP9 / WebCodecs Hardware Accelerated" }),
        Object.assign(document.createElement("div"), { textContent: "Audio Export Sample Rate: 44.1kHz Stereo" }),
        Object.assign(document.createElement("div"), { textContent: "Sprite Sheet Columns & Padding: Auto-Grid" })
      );
    } else if (activeSCat === "AI & Script") {
      card.append(
        Object.assign(document.createElement("div"), { textContent: "AI Director Model: Gemini Flash (Storyboard & Rig Animation Plan)" }),
        Object.assign(document.createElement("div"), { textContent: "Studio Console Sandbox: Enabled (window.animeforge API)" })
      );
    } else if (activeSCat === "Touch & Stylus") {
      card.append(
        Object.assign(document.createElement("div"), { textContent: "Stylus Pressure & Velocity Taper: Active" }),
        Object.assign(document.createElement("div"), { textContent: "Two-Finger Tap Undo / Three-Finger Redo: Active" }),
        Object.assign(document.createElement("div"), { textContent: "Pinch Zoom & Twist Rotation: Active" })
      );
    } else if (activeSCat === "Theme & Display") {
      card.append(
        Object.assign(document.createElement("div"), { textContent: "UI Theme: Dark Obsidian Studio (Default) / Light Cel" }),
        Object.assign(document.createElement("div"), { textContent: "Pure White Canvas Mode: Distraction-free clean paper" }),
        Object.assign(document.createElement("div"), { textContent: "Spring-Animated Dockable Panels: Active" })
      );
    }
    sContent.append(card);
  }

  sCats.forEach(cat => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "af-chip-btn" + (cat === activeSCat ? " active" : "");
    btn.textContent = cat;
    btn.onclick = () => { activeSCat = cat; renderSettingsCat(); sTabsRow.querySelectorAll("button").forEach(b => b.classList.toggle("active", b === btn)); };
    sTabsRow.append(btn);
  });
  renderSettingsCat();
  settingsDialog.body.append(sSearch, sTabsRow, sContent);

  return {
    openAiDirector: (initialPrompt?: string) => {
      if (typeof initialPrompt === "string" && initialPrompt.trim()) {
        aiPromptInput.value = initialPrompt.trim();
      }
      aiDialog.open();
      if (initialPrompt?.trim()) aiPromptInput.focus();
    },
    openNewProjectWizard: () => {
      wizNameInput.value = "Untitled animation";
      newProjDialog.open();
      setTimeout(() => { wizNameInput.focus(); wizNameInput.select(); }, 0);
    },
    openLibrary: async () => {
      libraryDialog.open();
      await refreshLibraryList();
    },
    openCollab: () => {
      refreshCollabModal();
      collabDialog.open();
    },
    refreshCollabModal,
    openScriptConsole: () => scriptDialog.open(),
    openShortcuts: () => shortcutsDialog.open(),
    openSettingsHub: () => settingsDialog.open(),
  };
}
