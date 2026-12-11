import type { StrokeBounds, StrokePoint, StudioStroke } from "./constants";
import { strokeBounds } from "./geometry";

export interface StrokeHitLayer {
  readonly strokes: readonly StudioStroke[];
}

/** Related timeline and drawing selection values held by the Studio controller. */
export interface StudioSelectionState {
  currentFrame: number;
  selectedFrameIndices: Set<number>;
  lastSelectedFrame: number;
  selectedLayerId: string;
  selectedStrokeIndex: number;
  selectedStrokeIndices: number[];
}

/** Combine the bounds of the indexed strokes for the current selection. */
export function selectionBounds(
  layer: StrokeHitLayer | null | undefined,
  indices: readonly number[]
): StrokeBounds | null {
  if (!layer || !indices.length) return null;

  const boxes = indices
    .map((index) => strokeBounds(layer.strokes[index]))
    .filter((bounds): bounds is StrokeBounds => bounds !== null);
  if (!boxes.length) return null;

  const x = Math.min(...boxes.map((bounds) => bounds.x));
  const y = Math.min(...boxes.map((bounds) => bounds.y));
  const right = Math.max(...boxes.map((bounds) => bounds.x + bounds.w));
  const bottom = Math.max(...boxes.map((bounds) => bounds.y + bounds.h));
  return { x, y, w: right - x, h: bottom - y };
}

/**
 * Test a point against a polygon using the even-odd ray-crossing rule.
 * This preserves the Studio's existing lasso boundary behavior.
 */
export function pointInPolygon(
  point: StrokePoint,
  polygon: readonly StrokePoint[]
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const cross =
      (a.y > point.y) !== (b.y > point.y) &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y + 1e-9) + a.x;
    if (cross) inside = !inside;
  }
  return inside;
}

/**
 * Lasso selection keeps the Studio's current rules:
 * select when any stored point is inside, otherwise test the stroke-bounds centre.
 */
export function strokeInsideLasso(
  stroke: StudioStroke,
  polygon: readonly StrokePoint[]
): boolean {
  const points = stroke.points || [];
  if (points.some((point) => pointInPolygon(point, polygon))) return true;
  const bounds = strokeBounds(stroke);
  return bounds
    ? pointInPolygon(
        {
          x: bounds.x + bounds.w / 2,
          y: bounds.y + bounds.h / 2,
        },
        polygon
      )
    : false;
}

/** Return the shortest distance from a point to a finite line segment. */
export function distanceToSegment(
  point: StrokePoint,
  start: StrokePoint,
  end: StrokePoint
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return Math.hypot(point.x - start.x, point.y - start.y);

  const t = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared
    )
  );
  return Math.hypot(
    point.x - (start.x + t * dx),
    point.y - (start.y + t * dy)
  );
}

/** Hit-test a stroke using the Studio's existing minimum touch tolerance. */
export function hitStroke(stroke: StudioStroke, point: StrokePoint): boolean {
  const points = stroke.points || [];
  if (!points.length) return false;

  const tolerance = Math.max(8, (stroke.size || 5) * 1.6);
  if (
    stroke.tool === "rectangle" ||
    stroke.tool === "ellipse" ||
    stroke.tool === "fill" ||
    stroke.tool === "text"
  ) {
    const bounds = strokeBounds(stroke);
    return bounds
      ? point.x >= bounds.x - tolerance &&
          point.x <= bounds.x + bounds.w + tolerance &&
          point.y >= bounds.y - tolerance &&
          point.y <= bounds.y + bounds.h + tolerance
      : false;
  }

  if (points.length === 1) {
    return Math.hypot(point.x - points[0].x, point.y - points[0].y) <= tolerance;
  }

  return points.some(
    (current, index) =>
      index > 0 &&
      distanceToSegment(point, points[index - 1], current) <= tolerance
  );
}

/** Find the topmost stroke under the pointer, matching canvas stacking order. */
export function findStrokeAt(
  layer: StrokeHitLayer | null | undefined,
  point: StrokePoint
): number {
  if (!layer) return -1;
  for (let index = layer.strokes.length - 1; index >= 0; index--) {
    if (hitStroke(layer.strokes[index], point)) return index;
  }
  return -1;
}
