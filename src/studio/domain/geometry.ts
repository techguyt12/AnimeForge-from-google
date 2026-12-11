import { CANVAS_HEIGHT, CANVAS_WIDTH, StrokeBounds, StrokePoint, StudioStroke } from "./constants";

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
  const speed = distPx / safeDt;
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

export function strokeBounds(
  stroke: Pick<StudioStroke, "points" | "size" | "fillBounds" | "tool">
): StrokeBounds | null {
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
