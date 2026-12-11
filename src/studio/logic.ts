export const CANVAS_WIDTH = 960;
export const CANVAS_HEIGHT = 540;
export const PROJECT_SCHEMA = "animeforge.drawing-project";
export const PROJECT_VERSION = 1;
export const MAX_FRAMES = 2000;
export const MAX_PROJECT_FILE_BYTES = 32 * 1024 * 1024;
export const MAX_LAYERS_PER_FRAME = 200;
export const MAX_FRAME_LAYER_CELLS = 40000;
export const MAX_TOTAL_STROKES = 25000;
export const MAX_TOTAL_POINTS = 400000;

export const RESOLUTION_PRESETS = [
  { id: "qhd", label: "960 × 540 (16:9 Studio)", width: 960, height: 540 },
  { id: "hd", label: "1280 × 720 (16:9 HD)", width: 1280, height: 720 },
  { id: "fhd", label: "1920 × 1080 (16:9 Full HD)", width: 1920, height: 1080 },
  { id: "reels", label: "720 × 1280 (9:16 Reels / Shorts)", width: 720, height: 1280 },
  { id: "square", label: "1080 × 1080 (1:1 Square)", width: 1080, height: 1080 },
  { id: "classic", label: "960 × 720 (4:3 Classic)", width: 960, height: 720 },
  { id: "uhd", label: "3840 × 2160 (4K UHD)", width: 3840, height: 2160 },
] as const;

export interface StrokePoint {
  x: number;
  y: number;
  pressure?: number;
}

export interface StrokeBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StudioStroke {
  tool: string;
  color?: string;
  size?: number;
  opacity?: number;
  softness?: number;
  rotationDeg?: number;
  text?: string;
  fontSize?: number;
  fontFamily?: "sans" | "serif" | "mono" | "display";
  fontWeight?: "400" | "700";
  brushStyle?: string;
  stabilizer?: number;
  filled?: boolean;
  fillColor?: string;
  fillType?: string;
  fillEndColor?: string;
  gradientDirection?: string;
  fillImageDataUrl?: string;
  fillBounds?: { x: number; y: number; w: number; h: number };
  points: StrokePoint[];
}

export type EasingMode = "linear" | "ease-in" | "ease-out" | "ease-in-out" | "bounce";

export interface CameraState {
  keyframe?: boolean;
  x: number;
  y: number;
  zoom: number;
  rotationDeg: number;
  easing?: EasingMode;
}

export interface RigPose {
  enabled: boolean;
  hipX: number;
  hipY: number;
  leanDeg: number;
  headTiltDeg: number;
  lHandX: number;
  lHandY: number;
  rHandX: number;
  rHandY: number;
  lFootX: number;
  lFootY: number;
  rFootX: number;
  rFootY: number;
  color?: string;
  springEnabled?: boolean;
}

export type VisemeShape = "rest" | "A" | "E" | "I" | "O" | "U";

export function clampLoopRange(
  loopStart: number | null | undefined,
  loopEnd: number | null | undefined,
  frameCount: number
): { start: number; end: number } {
  const maxIdx = Math.max(0, frameCount - 1);
  const rawStart = Number.isInteger(loopStart) ? (loopStart as number) : 0;
  const rawEnd = Number.isInteger(loopEnd) ? (loopEnd as number) : maxIdx;
  const start = Math.max(0, Math.min(maxIdx, rawStart));
  const end = Math.max(start, Math.min(maxIdx, rawEnd));
  return { start, end };
}

export function computeMirroredRigPose(rig: RigPose, axisX = CANVAS_WIDTH / 2): RigPose {
  const mirrorX = (x: number) => 2 * axisX - x;
  return {
    ...rig,
    hipX: mirrorX(rig.hipX),
    leanDeg: -(rig.leanDeg || 0),
    headTiltDeg: -(rig.headTiltDeg || 0),
    lHandX: mirrorX(rig.rHandX),
    lHandY: rig.rHandY,
    rHandX: mirrorX(rig.lHandX),
    rHandY: rig.lHandY,
    lFootX: mirrorX(rig.rFootX),
    lFootY: rig.rFootY,
    rFootX: mirrorX(rig.lFootX),
    rFootY: rig.lFootY,
  };
}

export function rotatePointAroundPivot(
  pt: StrokePoint,
  pivot: { x: number; y: number },
  angleRad: number
): StrokePoint {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const dx = pt.x - pivot.x;
  const dy = pt.y - pivot.y;
  return {
    ...pt,
    x: pivot.x + dx * cos - dy * sin,
    y: pivot.y + dx * sin + dy * cos,
  };
}

export function transformStrokePoints(
  points: StrokePoint[],
  pivot: { x: number; y: number },
  sx: number,
  sy: number,
  angleRad = 0
): StrokePoint[] {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return points.map((pt) => {
    const dx = (pt.x - pivot.x) * sx;
    const dy = (pt.y - pivot.y) * sy;
    return {
      ...pt,
      x: pivot.x + dx * cos - dy * sin,
      y: pivot.y + dx * sin + dy * cos,
    };
  });
}

export function computeVelocityPressure(
  distPx: number,
  dtMs: number,
  prevPressure = 0.5
): number {
  const safeDt = Math.max(4, dtMs || 16);
  const speed = distPx / safeDt; // px per ms
  // Slow careful strokes produce thicker pressure (~0.75); fast flicks taper down (~0.22)
  const target = Math.max(0.2, Math.min(0.82, 0.78 - speed * 0.24));
  return prevPressure * 0.65 + target * 0.35;
}

export interface RulerGuide {
  mode: "off" | "line" | "ellipse";
  cx: number;
  cy: number;
  angleDeg: number;
  rx: number;
  ry: number;
}

export function snapPointToRuler(pt: StrokePoint, ruler: RulerGuide | null | undefined): StrokePoint {
  if (!ruler || ruler.mode === "off") return pt;
  const rad = ((ruler.angleDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  if (ruler.mode === "line") {
    const dx = pt.x - ruler.cx;
    const dy = pt.y - ruler.cy;
    const along = dx * cos + dy * sin;
    return {
      ...pt,
      x: ruler.cx + cos * along,
      y: ruler.cy + sin * along,
    };
  }
  if (ruler.mode === "ellipse") {
    const dx = pt.x - ruler.cx;
    const dy = pt.y - ruler.cy;
    const lx = dx * cos + dy * sin;
    const ly = -dx * sin + dy * cos;
    const rx = Math.max(12, ruler.rx || 140);
    const ry = Math.max(12, ruler.ry || 90);
    const ang = Math.atan2(ly / ry, lx / rx);
    const ex = rx * Math.cos(ang);
    const ey = ry * Math.sin(ang);
    return {
      ...pt,
      x: ruler.cx + ex * cos - ey * sin,
      y: ruler.cy + ex * sin + ey * cos,
    };
  }
  return pt;
}

export interface AudioClipTiming {
  durationSec: number;
  offsetFrames?: number;
  trimStartSec?: number;
  trimEndSec?: number;
}

export function clampAudioClip(
  clip: AudioClipTiming,
  maxOffsetFrames = 2000
): { durationSec: number; offsetFrames: number; trimStartSec: number; trimEndSec: number; playableSec: number } {
  const dur = Math.max(0, Number(clip.durationSec) || 0);
  const offsetFrames = Math.max(-maxOffsetFrames, Math.min(maxOffsetFrames, Math.round(clip.offsetFrames || 0)));
  const trimStartSec = Math.max(0, Math.min(Math.max(0, dur - 0.05), Number(clip.trimStartSec) || 0));
  const rawEnd = clip.trimEndSec !== undefined && Number.isFinite(clip.trimEndSec) ? Number(clip.trimEndSec) : dur;
  const trimEndSec = Math.max(Math.min(dur, trimStartSec + 0.05), Math.min(dur, rawEnd));
  return {
    durationSec: dur,
    offsetFrames,
    trimStartSec,
    trimEndSec,
    playableSec: Math.max(0, trimEndSec - trimStartSec),
  };
}

export function audioSampleTimeForFrame(
  frameIndex: number,
  frames: Array<{ duration?: number }>,
  fps: number,
  clip: AudioClipTiming
): number | null {
  if (!frames.length || fps <= 0 || clip.durationSec <= 0) return null;
  const norm = clampAudioClip(clip);
  let timelineFrames = 0;
  const maxIdx = Math.max(0, Math.min(frames.length - 1, frameIndex));
  for (let i = 0; i < maxIdx; i++) {
    timelineFrames += frames[i]?.duration || 1;
  }
  const timelineSec = (timelineFrames - norm.offsetFrames) / fps;
  const bufSec = norm.trimStartSec + timelineSec;
  // Treat the trim end as exclusive: a preview at the exact end must not
  // start a source that can spill beyond the user's trim range.
  if (bufSec < norm.trimStartSec || bufSec >= norm.trimEndSec) return null;
  return bufSec;
}

export interface AudioPlaybackTrack extends AudioClipTiming {
  id: string;
  volume?: number;
  muted?: boolean;
}

export interface AudioPlaybackScheduleEntry {
  trackId: string;
  /** Seconds after the requested playback range begins. */
  timelineStartSec: number;
  /** Start position inside the source AudioBuffer. */
  bufferStartSec: number;
  durationSec: number;
  volume: number;
}

/**
 * Resolves multiple timeline clips into source-buffer slices for a playback or
 * export range. This is the shared timing contract for preview, WebM and MP4.
 */
export function buildAudioPlaybackSchedule(
  tracks: readonly AudioPlaybackTrack[],
  fps: number,
  rangeStartSec: number,
  rangeEndSec: number
): AudioPlaybackScheduleEntry[] {
  if (
    !Number.isFinite(fps) || fps <= 0 ||
    !Number.isFinite(rangeStartSec) || !Number.isFinite(rangeEndSec) ||
    rangeEndSec <= rangeStartSec
  ) return [];

  const rangeStart = Math.max(0, rangeStartSec);
  const rangeEnd = Math.max(rangeStart, rangeEndSec);
  if (rangeEnd <= rangeStart) return [];

  const schedule: AudioPlaybackScheduleEntry[] = [];
  for (const track of tracks) {
    if (!track || track.muted || !track.id) continue;
    const volume = Number.isFinite(track.volume) ? Math.max(0, Math.min(1, Number(track.volume))) : 1;
    if (volume <= 0) continue;

    const clip = clampAudioClip(track);
    if (clip.durationSec <= 0 || clip.playableSec <= 0) continue;

    const clipStartSec = clip.offsetFrames / fps;
    const clipEndSec = clipStartSec + clip.playableSec;
    const segmentStartSec = Math.max(rangeStart, clipStartSec);
    const segmentEndSec = Math.min(rangeEnd, clipEndSec);
    const durationSec = segmentEndSec - segmentStartSec;
    if (!Number.isFinite(durationSec) || durationSec <= 0.005) continue;

    const bufferStartSec = clip.trimStartSec + (segmentStartSec - clipStartSec);
    if (
      !Number.isFinite(bufferStartSec) ||
      bufferStartSec < clip.trimStartSec ||
      bufferStartSec >= clip.trimEndSec
    ) continue;

    schedule.push({
      trackId: track.id,
      timelineStartSec: segmentStartSec - rangeStart,
      bufferStartSec,
      durationSec,
      volume,
    });
  }
  return schedule;
}

export interface AudioTrackItem extends AudioClipTiming {
  id: string;
  name: string;
  sampleRate?: number;
  peaks?: number[];
  visemes?: VisemeShape[];
  volume: number;
  muted: boolean;
  assetId?: string;
}

export function normalizeAudioTracks(
  rawTracks: Array<Partial<AudioTrackItem>> | null | undefined,
  legacyAudio: Partial<AudioTrackItem> | null | undefined
): AudioTrackItem[] {
  const source: Array<Partial<AudioTrackItem>> =
    Array.isArray(rawTracks) && rawTracks.length
      ? rawTracks
      : legacyAudio && (legacyAudio.durationSec || 0) > 0
      ? [legacyAudio]
      : [];
  return source
    .filter((t) => t && Number.isFinite(t.durationSec) && (t.durationSec || 0) > 0)
    .slice(0, 4)
    .map((t, idx) => {
      const clamped = clampAudioClip({
        durationSec: Number(t.durationSec) || 0,
        offsetFrames: t.offsetFrames,
        trimStartSec: t.trimStartSec,
        trimEndSec: t.trimEndSec,
      });
      return {
        id: typeof t.id === "string" && t.id ? t.id : `track-${idx + 1}`,
        name: typeof t.name === "string" && t.name ? t.name : `Track ${idx + 1}`,
        sampleRate: Number.isFinite(t.sampleRate) ? Number(t.sampleRate) : 44100,
        peaks: Array.isArray(t.peaks) ? t.peaks : [],
        visemes: Array.isArray(t.visemes) ? t.visemes : [],
        volume: Number.isFinite(t.volume) ? Math.max(0, Math.min(1, Number(t.volume))) : 0.85,
        muted: Boolean(t.muted),
        ...(typeof t.assetId === "string" && t.assetId ? { assetId: t.assetId } : {}),
        ...clamped,
      };
    });
}

export function resolveFontCss(
  family: "sans" | "serif" | "mono" | "display" | undefined,
  weight: "400" | "700" | undefined,
  sizePx: number
): string {
  const fs = Math.max(10, Math.min(180, Math.round(sizePx || 28)));
  const fw = weight === "400" ? "400" : "700";
  const stack =
    family === "serif"
      ? 'Georgia, "Times New Roman", serif'
      : family === "mono"
      ? '"JetBrains Mono", "Fira Code", monospace'
      : family === "display"
      ? '"Bricolage Grotesque", "Trebuchet MS", Impact, sans-serif'
      : '"Plus Jakarta Sans", "Avenir Next", "Segoe UI", sans-serif';
  return `${fw} ${fs}px ${stack}`;
}

export function applyEasing(t: number, mode: EasingMode = "ease-in-out"): number {
  const x = Math.max(0, Math.min(1, t));
  switch (mode) {
    case "linear":
      return x;
    case "ease-in":
      return x * x;
    case "ease-out":
      return 1 - (1 - x) * (1 - x);
    case "bounce": {
      if (x < 1 / 2.75) return 7.5625 * x * x;
      if (x < 2 / 2.75) {
        const y = x - 1.5 / 2.75;
        return 7.5625 * y * y + 0.75;
      }
      if (x < 2.5 / 2.75) {
        const y = x - 2.25 / 2.75;
        return 7.5625 * y * y + 0.9375;
      }
      const y = x - 2.625 / 2.75;
      return 7.5625 * y * y + 0.984375;
    }
    case "ease-in-out":
    default:
      return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  }
}

export function stabilizePoints(points: StrokePoint[], strength: number): StrokePoint[] {
  const amount = Math.max(0, Math.min(0.8, Number(strength) || 0));
  if (amount <= 0 || points.length < 3) {
    return points.map((point) => ({ ...point }));
  }
  let output = points.map((point) => ({ ...point }));
  const passes = amount >= 0.45 ? 2 : 1;
  for (let pass = 0; pass < passes; pass++) {
    const next: StrokePoint[] = [{ ...output[0] }];
    for (let i = 1; i < output.length - 1; i++) {
      const before = output[i - 1];
      const current = output[i];
      const after = output[i + 1];
      next.push({
        x: current.x * (1 - amount) + (before.x + after.x) * 0.5 * amount,
        y: current.y * (1 - amount) + (before.y + after.y) * 0.5 * amount,
        pressure:
          (current.pressure ?? 0.5) * (1 - amount) +
          ((before.pressure ?? 0.5) + (after.pressure ?? 0.5)) * 0.5 * amount,
      });
    }
    next.push({ ...output[output.length - 1] });
    output = next;
  }
  return output;
}

export function constrainShapePoint(
  tool: string,
  start: StrokePoint | null | undefined,
  pt: StrokePoint,
  shiftKey: boolean,
  width = CANVAS_WIDTH,
  height = CANVAS_HEIGHT
): StrokePoint {
  if (!shiftKey || !start) return pt;
  const dx = pt.x - start.x;
  const dy = pt.y - start.y;
  if (tool === "line") {
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    return {
      ...pt,
      x: Math.max(0, Math.min(width, start.x + Math.cos(angle) * len)),
      y: Math.max(0, Math.min(height, start.y + Math.sin(angle) * len)),
    };
  }
  if (tool === "rectangle" || tool === "ellipse") {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return {
      ...pt,
      x: Math.max(0, Math.min(width, start.x + (dx >= 0 ? side : -side))),
      y: Math.max(0, Math.min(height, start.y + (dy >= 0 ? side : -side))),
    };
  }
  return pt;
}

export function strokeBounds(stroke: Pick<StudioStroke, "points" | "size" | "fillBounds" | "tool">): StrokeBounds | null {
  if (stroke.tool === "fill" && stroke.fillBounds) {
    return { ...stroke.fillBounds };
  }
  const pts = stroke.points || [];
  if (!pts.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = Math.max(5, (stroke.size || 5) / 2 + 4);
  return {
    x: minX - pad,
    y: minY - pad,
    w: Math.max(1, maxX - minX) + pad * 2,
    h: Math.max(1, maxY - minY) + pad * 2,
  };
}

export function fileSafeName(name: string): string {
  return (
    (name || "animeforge-project")
      .replace(/[^a-z0-9-_]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "animeforge-project"
  );
}

const ZIP_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function zipCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = ZIP_CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface FloodFillResult {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  filledPixels: number;
  outRgba: Uint8ClampedArray;
}

export function scanlineFloodFill(
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillRgba: [number, number, number, number],
  tolerance = 28
): FloodFillResult | null {
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;

  const total = width * height;
  const startIdx = (sy * width + sx) * 4;
  const sr = sourceRgba[startIdx];
  const sg = sourceRgba[startIdx + 1];
  const sb = sourceRgba[startIdx + 2];
  const sa = sourceRgba[startIdx + 3];

  if (
    Math.abs(sr - fillRgba[0]) <= 2 &&
    Math.abs(sg - fillRgba[1]) <= 2 &&
    Math.abs(sb - fillRgba[2]) <= 2 &&
    Math.abs(sa - fillRgba[3]) <= 2
  ) {
    return null;
  }

  const visited = new Uint8Array(total);
  const matches = (pixelIndex: number): boolean => {
    const i = pixelIndex * 4;
    return (
      Math.abs(sourceRgba[i] - sr) <= tolerance &&
      Math.abs(sourceRgba[i + 1] - sg) <= tolerance &&
      Math.abs(sourceRgba[i + 2] - sb) <= tolerance &&
      Math.abs(sourceRgba[i + 3] - sa) <= tolerance
    );
  };

  if (!matches(sy * width + sx)) return null;

  const stack: number[] = [sx, sy];
  let minX = sx;
  let maxX = sx;
  let minY = sy;
  let maxY = sy;
  let filledPixels = 0;

  while (stack.length > 0) {
    const y = stack.pop()!;
    let x = stack.pop()!;
    let idx = y * width + x;
    if (visited[idx] || !matches(idx)) continue;

    while (x > 0 && !visited[y * width + (x - 1)] && matches(y * width + (x - 1))) {
      x--;
    }

    let spanAbove = false;
    let spanBelow = false;
    while (x < width) {
      idx = y * width + x;
      if (visited[idx] || !matches(idx)) break;
      visited[idx] = 1;
      filledPixels++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (y > 0) {
        const upIdx = (y - 1) * width + x;
        const upMatch = !visited[upIdx] && matches(upIdx);
        if (!spanAbove && upMatch) {
          stack.push(x, y - 1);
          spanAbove = true;
        } else if (spanAbove && !upMatch) {
          spanAbove = false;
        }
      }
      if (y < height - 1) {
        const downIdx = (y + 1) * width + x;
        const downMatch = !visited[downIdx] && matches(downIdx);
        if (!spanBelow && downMatch) {
          stack.push(x, y + 1);
          spanBelow = true;
        } else if (spanBelow && !downMatch) {
          spanBelow = false;
        }
      }
      x++;
    }
  }

  if (filledPixels === 0) return null;

  const boxW = maxX - minX + 1;
  const boxH = maxY - minY + 1;
  const outRgba = new Uint8ClampedArray(boxW * boxH * 4);
  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      if (visited[py * width + px]) {
        const oi = ((py - minY) * boxW + (px - minX)) * 4;
        outRgba[oi] = fillRgba[0];
        outRgba[oi + 1] = fillRgba[1];
        outRgba[oi + 2] = fillRgba[2];
        outRgba[oi + 3] = fillRgba[3];
      }
    }
  }

  return { minX, minY, maxX, maxY, filledPixels, outRgba };
}

export interface MagicWandResult {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  pixelCount: number;
  cutoutRgba: Uint8ClampedArray;
  clearedSourceRgba: Uint8ClampedArray;
}

export function extractMagicWandRegion(
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  tolerance = 28
): MagicWandResult | null {
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;

  const total = width * height;
  const startIdx = (sy * width + sx) * 4;
  const sr = sourceRgba[startIdx];
  const sg = sourceRgba[startIdx + 1];
  const sb = sourceRgba[startIdx + 2];
  const sa = sourceRgba[startIdx + 3];

  const visited = new Uint8Array(total);
  const matches = (pixelIndex: number): boolean => {
    const i = pixelIndex * 4;
    return (
      Math.abs(sourceRgba[i] - sr) <= tolerance &&
      Math.abs(sourceRgba[i + 1] - sg) <= tolerance &&
      Math.abs(sourceRgba[i + 2] - sb) <= tolerance &&
      Math.abs(sourceRgba[i + 3] - sa) <= tolerance
    );
  };

  const stack: number[] = [sx, sy];
  let minX = sx;
  let maxX = sx;
  let minY = sy;
  let maxY = sy;
  let pixelCount = 0;

  while (stack.length > 0) {
    const y = stack.pop()!;
    let x = stack.pop()!;
    let idx = y * width + x;
    if (visited[idx] || !matches(idx)) continue;
    while (x > 0 && !visited[y * width + (x - 1)] && matches(y * width + (x - 1))) {
      x--;
    }
    let spanAbove = false;
    let spanBelow = false;
    while (x < width) {
      idx = y * width + x;
      if (visited[idx] || !matches(idx)) break;
      visited[idx] = 1;
      pixelCount++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (y > 0) {
        const upIdx = (y - 1) * width + x;
        const upMatch = !visited[upIdx] && matches(upIdx);
        if (!spanAbove && upMatch) {
          stack.push(x, y - 1);
          spanAbove = true;
        } else if (spanAbove && !upMatch) {
          spanAbove = false;
        }
      }
      if (y < height - 1) {
        const downIdx = (y + 1) * width + x;
        const downMatch = !visited[downIdx] && matches(downIdx);
        if (!spanBelow && downMatch) {
          stack.push(x, y + 1);
          spanBelow = true;
        } else if (spanBelow && !downMatch) {
          spanBelow = false;
        }
      }
      x++;
    }
  }

  if (pixelCount === 0) return null;
  const boxW = maxX - minX + 1;
  const boxH = maxY - minY + 1;
  const cutoutRgba = new Uint8ClampedArray(boxW * boxH * 4);
  const clearedSourceRgba = new Uint8ClampedArray(sourceRgba);

  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const pIdx = py * width + px;
      if (!visited[pIdx]) continue;
      const si = pIdx * 4;
      const oi = ((py - minY) * boxW + (px - minX)) * 4;
      cutoutRgba[oi] = sourceRgba[si];
      cutoutRgba[oi + 1] = sourceRgba[si + 1];
      cutoutRgba[oi + 2] = sourceRgba[si + 2];
      cutoutRgba[oi + 3] = sourceRgba[si + 3];
      clearedSourceRgba[si + 3] = 0;
    }
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: boxW,
    height: boxH,
    pixelCount,
    cutoutRgba,
    clearedSourceRgba,
  };
}

export function interpolateCameraAt(
  frames: Array<{ camera?: CameraState }>,
  frameIndex: number
): CameraState {
  const fallback: CameraState = { x: 0, y: 0, zoom: 1, rotationDeg: 0, easing: "ease-in-out" };
  if (!frames.length) return fallback;
  const clamped = Math.max(0, Math.min(frames.length - 1, frameIndex));
  const exact = frames[clamped]?.camera;
  if (exact && exact.keyframe) {
    return {
      keyframe: true,
      x: exact.x ?? 0,
      y: exact.y ?? 0,
      zoom: exact.zoom ?? 1,
      rotationDeg: exact.rotationDeg ?? 0,
      easing: exact.easing ?? "ease-in-out",
    };
  }

  let prevIdx = -1;
  let nextIdx = -1;
  for (let i = clamped; i >= 0; i--) {
    if (frames[i]?.camera?.keyframe) {
      prevIdx = i;
      break;
    }
  }
  for (let i = clamped; i < frames.length; i++) {
    if (frames[i]?.camera?.keyframe) {
      nextIdx = i;
      break;
    }
  }

  if (prevIdx < 0 && nextIdx < 0) return fallback;
  if (prevIdx >= 0 && nextIdx < 0) {
    const c = frames[prevIdx].camera!;
    return { x: c.x ?? 0, y: c.y ?? 0, zoom: c.zoom ?? 1, rotationDeg: c.rotationDeg ?? 0 };
  }
  if (prevIdx < 0 && nextIdx >= 0) {
    const c = frames[nextIdx].camera!;
    return { x: c.x ?? 0, y: c.y ?? 0, zoom: c.zoom ?? 1, rotationDeg: c.rotationDeg ?? 0 };
  }

  const a = frames[prevIdx].camera!;
  const b = frames[nextIdx].camera!;
  const span = Math.max(1, nextIdx - prevIdx);
  const t = applyEasing((clamped - prevIdx) / span, b.easing || "ease-in-out");
  return {
    x: (a.x ?? 0) + ((b.x ?? 0) - (a.x ?? 0)) * t,
    y: (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * t,
    zoom: (a.zoom ?? 1) + ((b.zoom ?? 1) - (a.zoom ?? 1)) * t,
    rotationDeg: (a.rotationDeg ?? 0) + ((b.rotationDeg ?? 0) - (a.rotationDeg ?? 0)) * t,
  };
}

export function createDefaultRigPose(cx = CANVAS_WIDTH / 2, cy = 320): RigPose {
  return {
    enabled: true,
    hipX: cx,
    hipY: cy,
    leanDeg: 0,
    headTiltDeg: 0,
    lHandX: cx - 54,
    lHandY: cy - 32,
    rHandX: cx + 54,
    rHandY: cy - 32,
    lFootX: cx - 32,
    lFootY: cy + 124,
    rFootX: cx + 32,
    rFootY: cy + 124,
    color: "#202832",
    springEnabled: true,
  };
}

export interface TwoBoneIKSolution {
  midX: number;
  midY: number;
  endX: number;
  endY: number;
}

export function solveTwoBoneIK(
  rootX: number,
  rootY: number,
  targetX: number,
  targetY: number,
  len1: number,
  len2: number,
  bendSign: 1 | -1 = 1
): TwoBoneIKSolution {
  const dx = targetX - rootX;
  const dy = targetY - rootY;
  const rawDist = Math.hypot(dx, dy);
  const minDist = Math.max(2, Math.abs(len1 - len2) + 1);
  const maxDist = Math.max(minDist, len1 + len2 - 0.5);
  const dist = Math.max(minDist, Math.min(maxDist, rawDist));

  const baseAngle = rawDist > 1e-6 ? Math.atan2(dy, dx) : Math.PI / 2;
  const cosA = Math.max(
    -1,
    Math.min(1, (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist))
  );
  const angleOffset = Math.acos(cosA) * bendSign;
  const jointAngle = baseAngle + angleOffset;

  const midX = rootX + Math.cos(jointAngle) * len1;
  const midY = rootY + Math.sin(jointAngle) * len1;
  const endX = rootX + Math.cos(baseAngle) * dist;
  const endY = rootY + Math.sin(baseAngle) * dist;

  return { midX, midY, endX, endY };
}

export function interpolateRigAt(a: RigPose, b: RigPose, tRaw: number, easing: EasingMode = "ease-in-out"): RigPose {
  const t = applyEasing(tRaw, easing);
  const lerp = (u: number, v: number) => u + (v - u) * t;
  return {
    enabled: a.enabled || b.enabled,
    hipX: lerp(a.hipX, b.hipX),
    hipY: lerp(a.hipY, b.hipY),
    leanDeg: lerp(a.leanDeg, b.leanDeg),
    headTiltDeg: lerp(a.headTiltDeg, b.headTiltDeg),
    lHandX: lerp(a.lHandX, b.lHandX),
    lHandY: lerp(a.lHandY, b.lHandY),
    rHandX: lerp(a.rHandX, b.rHandX),
    rHandY: lerp(a.rHandY, b.rHandY),
    lFootX: lerp(a.lFootX, b.lFootX),
    lFootY: lerp(a.lFootY, b.lFootY),
    rFootX: lerp(a.rFootX, b.rFootX),
    rFootY: lerp(a.rFootY, b.rFootY),
    color: a.color || b.color || "#202832",
    springEnabled: a.springEnabled ?? b.springEnabled ?? true,
  };
}

export function stepSpringChain(
  anchorX: number,
  anchorY: number,
  prevVelocityX: number,
  count = 5,
  segmentLen = 14
): StrokePoint[] {
  const points: StrokePoint[] = [{ x: anchorX, y: anchorY, pressure: 0.6 }];
  let x = anchorX;
  let y = anchorY;
  for (let i = 1; i < count; i++) {
    const drag = -prevVelocityX * (0.28 + i * 0.14);
    const wave = Math.sin(i * 0.8 + prevVelocityX * 0.08) * 3.5;
    x += Math.max(-segmentLen * 0.9, Math.min(segmentLen * 0.9, drag + wave));
    y += Math.sqrt(Math.max(9, segmentLen * segmentLen - Math.min(segmentLen * 0.8, Math.abs(drag)) ** 2)) * 0.72;
    points.push({ x, y, pressure: Math.max(0.25, 0.6 - i * 0.08) });
  }
  return points;
}

export function resamplePoints(points: StrokePoint[], targetCount: number): StrokePoint[] {
  if (!points.length || targetCount <= 0) return [];
  if (points.length === 1 || targetCount === 1) {
    return Array.from({ length: targetCount }, () => ({ ...points[0] }));
  }

  const cumulative: number[] = [0];
  let totalLen = 0;
  for (let i = 1; i < points.length; i++) {
    totalLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    cumulative.push(totalLen);
  }

  if (totalLen < 1e-6) {
    return Array.from({ length: targetCount }, () => ({ ...points[0] }));
  }

  const result: StrokePoint[] = [];
  for (let s = 0; s < targetCount; s++) {
    const targetDist = (s / (targetCount - 1)) * totalLen;
    let segIdx = 0;
    while (segIdx < cumulative.length - 2 && cumulative[segIdx + 1] < targetDist) {
      segIdx++;
    }
    const segStart = cumulative[segIdx];
    const segEnd = cumulative[segIdx + 1];
    const span = Math.max(1e-6, segEnd - segStart);
    const localT = Math.max(0, Math.min(1, (targetDist - segStart) / span));
    const a = points[segIdx];
    const b = points[segIdx + 1];
    result.push({
      x: a.x + (b.x - a.x) * localT,
      y: a.y + (b.y - a.y) * localT,
      pressure: (a.pressure ?? 0.5) + ((b.pressure ?? 0.5) - (a.pressure ?? 0.5)) * localT,
    });
  }
  return result;
}

function parseHexColor(hex: string | undefined): [number, number, number] {
  const clean = (hex || "#202832").replace("#", "");
  if (clean.length !== 6) return [32, 40, 50];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function lerpColorHex(aHex: string | undefined, bHex: string | undefined, t: number): string {
  const [r1, g1, b1] = parseHexColor(aHex);
  const [r2, g2, b2] = parseHexColor(bHex);
  const mix = (u: number, v: number) =>
    Math.max(0, Math.min(255, Math.round(u + (v - u) * t)))
      .toString(16)
      .padStart(2, "0");
  return `#${mix(r1, r2)}${mix(g1, g2)}${mix(b1, b2)}`;
}

export function tweenStrokes(
  strokesA: StudioStroke[],
  strokesB: StudioStroke[],
  tRaw: number,
  easing: EasingMode = "ease-in-out"
): StudioStroke[] {
  const t = applyEasing(tRaw, easing);
  const count = Math.min(strokesA.length, strokesB.length);
  const result: StudioStroke[] = [];
  for (let i = 0; i < count; i++) {
    const a = strokesA[i];
    const b = strokesB[i];
    if (a.tool === "fill" || b.tool === "fill") continue;
    const sampleCount = Math.max(2, Math.min(64, Math.max(a.points.length, b.points.length)));
    const ptsA = resamplePoints(a.points, sampleCount);
    const ptsB = resamplePoints(b.points, sampleCount);
    const points: StrokePoint[] = ptsA.map((pa, idx) => {
      const pb = ptsB[idx];
      return {
        x: pa.x + (pb.x - pa.x) * t,
        y: pa.y + (pb.y - pa.y) * t,
        pressure: (pa.pressure ?? 0.5) + ((pb.pressure ?? 0.5) - (pa.pressure ?? 0.5)) * t,
      };
    });
    result.push({
      ...a,
      tool: t < 0.5 ? a.tool : b.tool,
      color: lerpColorHex(a.color, b.color, t),
      size: (a.size ?? 5) + ((b.size ?? 5) - (a.size ?? 5)) * t,
      opacity: (a.opacity ?? 1) + ((b.opacity ?? 1) - (a.opacity ?? 1)) * t,
      filled: Boolean(a.filled && b.filled),
      fillColor: a.fillColor && b.fillColor ? lerpColorHex(a.fillColor, b.fillColor, t) : a.fillColor,
      points,
    });
  }
  return result;
}

export function extractWaveformPeaks(samples: ArrayLike<number>, bucketCount: number): number[] {
  if (!samples.length || bucketCount <= 0) return [];
  const peaks: number[] = [];
  const step = Math.max(1, Math.floor(samples.length / bucketCount));
  for (let i = 0; i < bucketCount; i++) {
    const start = i * step;
    const end = Math.min(samples.length, start + step);
    let maxVal = 0;
    for (let j = start; j < end; j++) {
      const abs = Math.abs(samples[j]);
      if (abs > maxVal) maxVal = abs;
    }
    peaks.push(Math.min(1, maxVal));
  }
  return peaks;
}

export function detectVisemesFromSamples(
  samples: ArrayLike<number>,
  sampleRate: number,
  fps: number,
  frameCount: number
): VisemeShape[] {
  if (!samples.length || sampleRate <= 0 || fps <= 0 || frameCount <= 0) {
    return Array.from({ length: Math.max(0, frameCount) }, () => "rest" as VisemeShape);
  }
  const samplesPerFrame = Math.max(1, Math.floor(sampleRate / fps));
  const visemes: VisemeShape[] = [];
  for (let f = 0; f < frameCount; f++) {
    const start = f * samplesPerFrame;
    const end = Math.min(samples.length, start + samplesPerFrame);
    if (start >= samples.length) {
      visemes.push("rest");
      continue;
    }
    let sumSq = 0;
    let zeroCrossings = 0;
    let prev = samples[start];
    for (let i = start; i < end; i++) {
      const v = samples[i];
      sumSq += v * v;
      if ((v >= 0 && prev < 0) || (v < 0 && prev >= 0)) zeroCrossings++;
      prev = v;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    const zcr = zeroCrossings / Math.max(1, end - start);
    if (rms < 0.03) visemes.push("rest");
    else if (rms > 0.24) visemes.push("A");
    else if (zcr > 0.16) visemes.push("I");
    else if (rms > 0.14) visemes.push("O");
    else if (zcr > 0.09) visemes.push("E");
    else visemes.push("U");
  }
  return visemes;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildFrameSvg(
  frame: {
    layers: Array<{
      visible: boolean;
      opacity: number;
      strokes: StudioStroke[];
    }>;
    rig?: RigPose;
  },
  width: number,
  height: number,
  background: string
): string {
  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="100%" height="100%" fill="${escapeXml(background || "#ffffff")}"/>`,
  ];

  for (const layer of frame.layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    lines.push(`<g opacity="${layer.opacity.toFixed(2)}">`);
    for (const s of layer.strokes) {
      if (s.tool === "eraser" || s.tool === "fill" || !s.points?.length) continue;
      const strokeColor = escapeXml(s.color || "#202832");
      const sw = s.size || 5;
      const opAttr = s.opacity !== undefined && s.opacity < 0.999 ? ` stroke-opacity="${Math.max(0.05, Math.min(1, s.opacity)).toFixed(2)}"` : "";
      if (s.tool === "text" && s.points.length >= 1 && s.text) {
        const a = s.points[0];
        const fs = Math.max(10, Math.min(180, s.fontSize || 28));
        const ff =
          s.fontFamily === "serif"
            ? "Georgia, serif"
            : s.fontFamily === "mono"
            ? "monospace"
            : "sans-serif";
        const fw = s.fontWeight === "400" ? "400" : "700";
        const textLines = s.text.split("\n");
        const content = textLines
          .map((line, i) =>
            textLines.length === 1
              ? escapeXml(line)
              : `<tspan x="${a.x.toFixed(1)}" dy="${i === 0 ? "0" : (fs * 1.2).toFixed(1)}">${escapeXml(line)}</tspan>`
          )
          .join("");
        lines.push(
          `<text x="${a.x.toFixed(1)}" y="${a.y.toFixed(1)}" fill="${strokeColor}" font-family="${ff}" font-weight="${fw}" font-size="${fs}"${opAttr}>${content}</text>`
        );
      } else if (s.tool === "line" && s.points.length >= 2) {
        const a = s.points[0];
        const b = s.points[s.points.length - 1];
        lines.push(
          `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="${strokeColor}" stroke-width="${sw}"${opAttr} stroke-linecap="round"/>`
        );
      } else if (s.tool === "rectangle" && s.points.length >= 2) {
        const a = s.points[0];
        const b = s.points[s.points.length - 1];
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const rw = Math.abs(b.x - a.x);
        const rh = Math.abs(b.y - a.y);
        const fill = s.filled ? escapeXml(s.fillColor || strokeColor) : "none";
        lines.push(
          `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="${fill}" stroke="${strokeColor}" stroke-width="${sw}"${opAttr} stroke-linejoin="round"/>`
        );
      } else if (s.tool === "ellipse" && s.points.length >= 2) {
        const a = s.points[0];
        const b = s.points[s.points.length - 1];
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        const rx = Math.abs(b.x - a.x) / 2;
        const ry = Math.abs(b.y - a.y) / 2;
        const fill = s.filled ? escapeXml(s.fillColor || strokeColor) : "none";
        lines.push(
          `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${fill}" stroke="${strokeColor}" stroke-width="${sw}"${opAttr}/>`
        );
      } else {
        const d = s.points
          .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(" ");
        lines.push(
          `<path d="${d}" fill="none" stroke="${strokeColor}" stroke-width="${sw}"${opAttr} stroke-linecap="round" stroke-linejoin="round"/>`
        );
      }
    }
    lines.push("</g>");
  }

  if (frame.rig?.enabled) {
    const rig = frame.rig;
    const leanRad = ((rig.leanDeg || 0) * Math.PI) / 180;
    const chestX = rig.hipX + Math.sin(leanRad) * 64;
    const chestY = rig.hipY - Math.cos(leanRad) * 64;
    const headX = chestX + Math.sin(leanRad + ((rig.headTiltDeg || 0) * Math.PI) / 180) * 32;
    const headY = chestY - Math.cos(leanRad + ((rig.headTiltDeg || 0) * Math.PI) / 180) * 32;
    const lArm = solveTwoBoneIK(chestX - 10, chestY + 8, rig.lHandX, rig.lHandY, 38, 36, 1);
    const rArm = solveTwoBoneIK(chestX + 10, chestY + 8, rig.rHandX, rig.rHandY, 38, 36, -1);
    const lLeg = solveTwoBoneIK(rig.hipX - 10, rig.hipY, rig.lFootX, rig.lFootY, 56, 56, -1);
    const rLeg = solveTwoBoneIK(rig.hipX + 10, rig.hipY, rig.rFootX, rig.rFootY, 56, 56, 1);
    const c = escapeXml(rig.color || "#202832");
    lines.push(`<g stroke="${c}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none">`);
    lines.push(`<circle cx="${headX.toFixed(1)}" cy="${headY.toFixed(1)}" r="16" fill="#ffffff"/>`);
    lines.push(`<line x1="${rig.hipX.toFixed(1)}" y1="${rig.hipY.toFixed(1)}" x2="${chestX.toFixed(1)}" y2="${chestY.toFixed(1)}"/>`);
    lines.push(`<polyline points="${(chestX - 10).toFixed(1)},${(chestY + 8).toFixed(1)} ${lArm.midX.toFixed(1)},${lArm.midY.toFixed(1)} ${lArm.endX.toFixed(1)},${lArm.endY.toFixed(1)}"/>`);
    lines.push(`<polyline points="${(chestX + 10).toFixed(1)},${(chestY + 8).toFixed(1)} ${rArm.midX.toFixed(1)},${rArm.midY.toFixed(1)} ${rArm.endX.toFixed(1)},${rArm.endY.toFixed(1)}"/>`);
    lines.push(`<polyline points="${(rig.hipX - 10).toFixed(1)},${rig.hipY.toFixed(1)} ${lLeg.midX.toFixed(1)},${lLeg.midY.toFixed(1)} ${lLeg.endX.toFixed(1)},${lLeg.endY.toFixed(1)}"/>`);
    lines.push(`<polyline points="${(rig.hipX + 10).toFixed(1)},${rig.hipY.toFixed(1)} ${rLeg.midX.toFixed(1)},${rLeg.midY.toFixed(1)} ${rLeg.endX.toFixed(1)},${rLeg.endY.toFixed(1)}"/>`);
    lines.push("</g>");
  }

  lines.push("</svg>");
  return lines.join("\n");
}
