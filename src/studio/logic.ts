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
  brushStyle?: string;
  stabilizer?: number;
  filled?: boolean;
  fillColor?: string;
  fillType?: string;
  fillEndColor?: string;
  gradientDirection?: string;
  points: StrokePoint[];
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

export function strokeBounds(stroke: Pick<StudioStroke, "points" | "size">): StrokeBounds | null {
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
