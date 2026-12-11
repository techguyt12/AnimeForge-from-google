export interface StoryStarterTemplate {
  id: string;
  label: string;
  summary: string;
  prompt: string;
}

export const STORY_SCENE_STARTERS: readonly StoryStarterTemplate[] = [
  {
    id: "action-leap",
    label: "Action Leap",
    summary: "Anticipation crouch, airborne arc, landing pose & camera push",
    prompt:
      "A young hero crouches behind a mossy boulder, springs into a dynamic airborne leap over a glowing crystal chasm, and lands in a low balanced pose as the camera tracks and zooms in.",
  },
  {
    id: "walk-cycle",
    label: "Walk Cycle",
    summary: "8-frame looping stride with arm swing and clean ground plane",
    prompt:
      "An 8-frame looping side-view character walk cycle with confident stride, swinging arms, crisp passing poses, and subtle ground shadow.",
  },
  {
    id: "glowing-seed",
    label: "Glowing Seed",
    summary: "Quiet wonder beat turning into bright reveal",
    prompt:
      "A traveler discovers a pulsing luminous seed in a quiet forest clearing. The seed floats upward, bursts with soft light, and reveals a tiny friendly spirit while the camera tilts gently upward.",
  },
  {
    id: "rainy-duo",
    label: "Rainy Rooftop",
    summary: "Atmospheric rain streaks, cape flutter & wind reaction",
    prompt:
      "A small robot shelters a glowing flower beneath its umbrella on a rainy rooftop while wind ripples its scarf and rain streaks drift diagonally across a wide static shot.",
  },
];

export function formatFrameCountLabel(count: number): string {
  const safe = Math.max(0, Math.round(Number(count) || 0));
  return `${safe} ${safe === 1 ? "frame" : "frames"}`;
}

export function formatProjectSummary(
  frameCount: number,
  width: number,
  height: number,
  fps?: number
): string {
  const safeW = Math.max(1, Math.round(Number(width) || 960));
  const safeH = Math.max(1, Math.round(Number(height) || 540));
  const parts = [formatFrameCountLabel(frameCount), `${safeW}×${safeH}`];
  if (typeof fps === "number" && Number.isFinite(fps) && fps > 0) {
    parts.push(`${Math.round(fps)} FPS`);
  }
  return parts.join(" · ");
}

export function computeAspectPreviewBox(
  width: number,
  height: number,
  maxDim = 28
): { width: number; height: number } {
  const safeW = Math.max(1, Number(width) || 16);
  const safeH = Math.max(1, Number(height) || 9);
  const scale = maxDim / Math.max(safeW, safeH);
  return {
    width: Math.max(10, Math.round(safeW * scale)),
    height: Math.max(10, Math.round(safeH * scale)),
  };
}

export function hsvToRgb(
  hDeg: number,
  s: number,
  v: number
): [number, number, number] {
  const h = (((hDeg % 360) + 360) % 360);
  const sat = Math.max(0, Math.min(1, s));
  const val = Math.max(0, Math.min(1, v));
  const c = val * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = val - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

export function hsvToHex(hDeg: number, s: number, v: number): string {
  const [r, g, b] = hsvToRgb(hDeg, s, v);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

/**
 * Convert RGB channel values to a CSS hex colour.
 * Values are rounded and clamped to the 0–255 channel range.
 */
export function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((value) =>
        Math.max(0, Math.min(255, Math.round(value)))
          .toString(16)
          .padStart(2, "0")
      )
      .join("")
  );
}

/**
 * Convert a hex colour to opaque RGBA channels.
 * Invalid/missing channels keep the Studio's historical zero fallback.
 */
export function hexToRgba(
  hex: string | null | undefined
): [number, number, number, number] {
  const value = (hex || "#202832").replace("#", "");
  return [
    parseInt(value.slice(0, 2), 16) || 0,
    parseInt(value.slice(2, 4), 16) || 0,
    parseInt(value.slice(4, 6), 16) || 0,
    255,
  ];
}

export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const clean = (hex || "").trim().replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return { h: 0, s: 0, v: 0 };
  }
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta > 1e-6) {
    if (max === r) h = 60 * (((g - b) / delta) % 6);
    else if (max === g) h = 60 * ((b - r) / delta + 2);
    else h = 60 * ((r - g) / delta + 4);
  }
  if (h < 0) h += 360;
  const s = max <= 1e-6 ? 0 : delta / max;
  return { h, s, v: max };
}

export interface SearchableSetting {
  category: string;
  label: string;
  keywords?: string;
}

export function matchesSettingQuery(
  item: SearchableSetting,
  rawQuery: string
): boolean {
  const query = (rawQuery || "").trim().toLowerCase();
  if (!query) return true;
  const haystack = `${item.category} ${item.label} ${item.keywords || ""}`.toLowerCase();
  return query.split(/\s+/).every((token) => haystack.includes(token));
}

export function resolveRadialSelection(
  tool?: string,
  preset?: string
): { tool?: string; preset?: string } {
  if (preset) return { tool: "pencil", preset };
  if (tool === "ink" || tool === "marker" || tool === "charcoal" || tool === "airbrush") {
    return { tool: "pencil", preset: tool };
  }
  return tool ? { tool } : {};
}

export function clampRadialPosition(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
  halfWidth = 140,
  halfHeight = 160,
  margin = 10
): { left: number; top: number } {
  const safeW = Math.max(halfWidth * 2 + margin * 2, viewportWidth || 344);
  const safeH = Math.max(halfHeight * 2 + margin * 2, viewportHeight || 480);
  const minX = halfWidth + margin;
  const maxX = Math.max(minX, safeW - halfWidth - margin);
  const minY = halfHeight + margin;
  const maxY = Math.max(minY, safeH - halfHeight - margin);
  return {
    left: Math.round(Math.max(minX, Math.min(maxX, Number(x) || 0))),
    top: Math.round(Math.max(minY, Math.min(maxY, Number(y) || 0))),
  };
}
