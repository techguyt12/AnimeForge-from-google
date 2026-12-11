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

export interface StudioPreferencesSnapshot {
  theme: "dark" | "light";
  pureWhite: boolean;
  inspectorStacked: boolean;
  onion: boolean;
  cameraPreview: boolean;
  loopPlayback: boolean;
  stylusPressure: boolean;
  velocityTaper: boolean;
  fps: number;
  resolution: string;
  workspace?: string;
}

export interface StudioCommandItem {
  id: string;
  title: string;
  category: string;
  shortcut?: string;
  keywords?: string;
  run: () => void;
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
  getPreferences?: () => StudioPreferencesSnapshot;
  updatePreference?: (key: string, value: boolean | string | number) => void;
  openScreeningPlayer?: () => void;
  getCommands?: () => StudioCommandItem[];
  toast: (msg: string) => void;
}

export interface DialogHandle {
  backdrop: HTMLDivElement;
  body: HTMLDivElement;
  close: () => void;
  open: () => void;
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

export function createDialogShell(id: string, title: string): DialogHandle {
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
