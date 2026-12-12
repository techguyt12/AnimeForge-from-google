import { applyEasing } from "./animation";
import type { EasingMode, RigPose } from "./constants";
import type { AnimationFrame, LayerGroupTransform, RasterArtworkAsset, RasterCel, StudioLayer } from "./project";

export const MAX_RASTER_SEQUENCE_FRAMES = 2000;
export const MAX_RASTER_ASSET_BYTES = 16 * 1024 * 1024;
export const MAX_PROJECT_RASTER_BYTES = 128 * 1024 * 1024;
export const MAX_PROJECT_RASTER_PIXELS = 80_000_000;
export const RASTER_IMAGE_MIME_TYPES = new Set(["image/png", "image/webp"]);

export interface RasterArtworkAssetRecord extends RasterArtworkAsset {
  createdAt: string;
  updatedAt: string;
  blob: Blob;
}

export type NewRasterArtworkAsset = RasterArtworkAssetRecord;

export interface RasterSequenceFile {
  name: string;
  type: string;
  size: number;
}

export interface SpriteSheetCell {
  index: number;
  row: number;
  column: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OnionComparisonFrame {
  frameIndex: number;
  direction: "previous" | "next";
  opacity: number;
  tint: string;
}

export interface ContactSheetLayout {
  columns: number;
  rows: number;
  width: number;
  height: number;
  cellWidth: number;
  cellHeight: number;
  gap: number;
  headerHeight: number;
}

const ASSET_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

export function validateRasterArtworkAsset(value: unknown): value is RasterArtworkAsset {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const asset = value as Record<string, unknown>;
  if (typeof asset.id !== "string" || !ASSET_ID_PATTERN.test(asset.id)) return false;
  if (typeof asset.name !== "string" || asset.name.length > 180) return false;
  if (typeof asset.mimeType !== "string" || !RASTER_IMAGE_MIME_TYPES.has(asset.mimeType)) return false;
  if (!Number.isInteger(asset.width) || !Number.isInteger(asset.height)) return false;
  if ((asset.width as number) < 1 || (asset.height as number) < 1) return false;
  if ((asset.width as number) > 3840 || (asset.height as number) > 2160) return false;
  if ((asset.width as number) * (asset.height as number) > 8_294_400) return false;
  if (!Number.isSafeInteger(asset.size) || (asset.size as number) <= 0 || (asset.size as number) > MAX_RASTER_ASSET_BYTES) return false;
  if (typeof asset.sha256 !== "string" || !SHA256_PATTERN.test(asset.sha256)) return false;
  return true;
}

export function parseRasterArtworkAssetRecord(value: unknown): RasterArtworkAssetRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!validateRasterArtworkAsset(raw)) return null;
  if (typeof raw.createdAt !== "string" || !Number.isFinite(Date.parse(raw.createdAt))) return null;
  if (typeof raw.updatedAt !== "string" || !Number.isFinite(Date.parse(raw.updatedAt))) return null;
  if (typeof Blob === "undefined" || !(raw.blob instanceof Blob) || raw.blob.size !== raw.size) return null;
  return {
    id: raw.id,
    name: raw.name,
    mimeType: raw.mimeType as "image/png" | "image/webp",
    width: raw.width as number,
    height: raw.height as number,
    size: raw.size as number,
    sha256: raw.sha256 as string,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    blob: raw.blob,
  };
}

export function validateRasterCel(value: unknown, assetIds: ReadonlySet<string>): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const cel = value as Record<string, unknown>;
  if (typeof cel.id !== "string" || !ASSET_ID_PATTERN.test(cel.id)) return false;
  if (typeof cel.assetId !== "string" || !assetIds.has(cel.assetId)) return false;
  if (![cel.x, cel.y, cel.width, cel.height, cel.opacity].every(Number.isFinite)) return false;
  if ((cel.width as number) <= 0 || (cel.height as number) <= 0) return false;
  if ((cel.width as number) > 7680 || (cel.height as number) > 4320) return false;
  if ((cel.opacity as number) < 0 || (cel.opacity as number) > 1) return false;
  if (cel.flipX !== undefined && typeof cel.flipX !== "boolean") return false;
  if (cel.flipY !== undefined && typeof cel.flipY !== "boolean") return false;
  return true;
}

export function sortRasterSequenceFiles<T extends RasterSequenceFile>(files: readonly T[]): T[] {
  if (!Array.isArray(files) || files.length < 1 || files.length > MAX_RASTER_SEQUENCE_FRAMES) {
    throw new Error("Choose between 1 and 2,000 image frames.");
  }
  const seen = new Set<string>();
  for (const file of files) {
    const name = String(file?.name || "");
    const mime = String(file?.type || "").toLowerCase();
    const extension = name.split(".").pop()?.toLowerCase() || "";
    if (!RASTER_IMAGE_MIME_TYPES.has(mime) && !["png", "webp"].includes(extension)) {
      throw new Error("Artwork import supports transparent PNG and WebP files.");
    }
    if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_RASTER_ASSET_BYTES) {
      throw new Error("Each artwork image must be smaller than 16 MiB.");
    }
    const key = name.toLocaleLowerCase();
    if (seen.has(key)) throw new Error("The image sequence contains duplicate file names.");
    seen.add(key);
  }
  return [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
  );
}

export function sliceSpriteSheet(
  width: number,
  height: number,
  rows: number,
  columns: number,
  frameCount = rows * columns
): SpriteSheetCell[] {
  if (![width, height, rows, columns, frameCount].every(Number.isInteger)) {
    throw new Error("Sprite sheet dimensions and grid values must be whole numbers.");
  }
  if (width < 1 || height < 1 || rows < 1 || columns < 1) {
    throw new Error("Sprite sheet dimensions and grid values must be positive.");
  }
  if (rows * columns > MAX_RASTER_SEQUENCE_FRAMES || frameCount < 1 || frameCount > rows * columns) {
    throw new Error("The sprite sheet must contain between 1 and 2,000 selected cells.");
  }
  if (width % columns !== 0 || height % rows !== 0) {
    throw new Error("Sprite sheet width and height must divide evenly by the selected grid.");
  }
  const cellWidth = width / columns;
  const cellHeight = height / rows;
  return Array.from({ length: frameCount }, (_, index) => {
    const row = Math.floor(index / columns);
    const column = index % columns;
    return {
      index,
      row,
      column,
      x: column * cellWidth,
      y: row * cellHeight,
      width: cellWidth,
      height: cellHeight,
    };
  });
}

export function resolveLayerRasterCel(
  layer: Pick<StudioLayer, "rasterCelId">,
  cels: readonly RasterCel[]
): RasterCel | null {
  if (!layer.rasterCelId) return null;
  return cels.find((cel) => cel.id === layer.rasterCelId) || null;
}

/** Reuses the exact same cel ID across frames; the image bytes are not duplicated. */
export function applyHeldCelExposure(
  frames: AnimationFrame[],
  layerId: string,
  sourceFrameIndex: number,
  targetFrameIndices: readonly number[]
): number {
  if (!Number.isInteger(sourceFrameIndex) || sourceFrameIndex < 0 || sourceFrameIndex >= frames.length) {
    throw new Error("The source frame for the held cel does not exist.");
  }
  const source = frames[sourceFrameIndex].layers.find((layer) => layer.id === layerId);
  if (!source?.rasterCelId) throw new Error("The source layer does not contain a raster cel.");
  let applied = 0;
  for (const index of targetFrameIndices) {
    if (!Number.isInteger(index) || index < 0 || index >= frames.length) continue;
    const target = frames[index].layers.find((layer) => layer.id === layerId);
    if (!target) continue;
    target.rasterCelId = source.rasterCelId;
    applied++;
  }
  return applied;
}

function identityTransform(): LayerGroupTransform {
  return { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, easing: "linear" };
}

export function interpolateGroupTransformAt(
  frames: readonly AnimationFrame[],
  groupId: string,
  frameIndex: number,
  fallback?: LayerGroupTransform
): LayerGroupTransform {
  const base = fallback ? { ...identityTransform(), ...fallback } : identityTransform();
  if (!frames.length || !groupId) return base;
  const index = Math.max(0, Math.min(frames.length - 1, Math.round(frameIndex)));
  let previous = -1;
  let next = -1;
  for (let i = index; i >= 0; i--) {
    if (frames[i]?.groupTransforms?.[groupId]) {
      previous = i;
      break;
    }
  }
  for (let i = index; i < frames.length; i++) {
    if (frames[i]?.groupTransforms?.[groupId]) {
      next = i;
      break;
    }
  }
  if (previous < 0 && next < 0) return base;
  if (previous < 0) return { ...base, ...frames[next].groupTransforms![groupId] };
  if (next < 0 || previous === next) return { ...base, ...frames[previous].groupTransforms![groupId] };

  const a = { ...base, ...frames[previous].groupTransforms![groupId] };
  const b = { ...base, ...frames[next].groupTransforms![groupId] };
  const span = Math.max(1, next - previous);
  const easing = b.easing || "linear";
  const t = applyEasing((index - previous) / span, easing as EasingMode);
  const lerp = (start: number, end: number) => start + (end - start) * t;
  return {
    x: lerp(a.x, b.x),
    y: lerp(a.y, b.y),
    scaleX: lerp(a.scaleX, b.scaleX),
    scaleY: lerp(a.scaleY, b.scaleY),
    rotationDeg: lerp(a.rotationDeg, b.rotationDeg),
    easing,
  };
}

export function createRootMotionKeyframes(
  groupId: string,
  frameCount: number,
  distanceX: number,
  distanceY = 0,
  scale = 1,
  rotationDeg = 0
): Array<Record<string, LayerGroupTransform>> {
  if (!groupId || !Number.isInteger(frameCount) || frameCount < 2 || frameCount > MAX_RASTER_SEQUENCE_FRAMES) {
    throw new Error("Root motion needs a group ID and between 2 and 2,000 frames.");
  }
  if (![distanceX, distanceY, scale, rotationDeg].every(Number.isFinite) || scale <= 0) {
    throw new Error("Root motion values must be finite and scale must be positive.");
  }
  return Array.from({ length: frameCount }, (_, index) => ({
    [groupId]: {
      x: (distanceX * index) / (frameCount - 1),
      y: (distanceY * index) / (frameCount - 1),
      scaleX: scale,
      scaleY: scale,
      rotationDeg: (rotationDeg * index) / (frameCount - 1),
      easing: "linear",
    },
  }));
}

export function createLocomotionRigCycle(
  kind: "walk" | "run",
  centerX: number,
  centerY: number,
  frameCount = 8
): RigPose[] {
  if (!Number.isInteger(frameCount) || frameCount < 4 || frameCount > 48) {
    throw new Error("A walk/run pose cycle must contain between 4 and 48 poses.");
  }
  const run = kind === "run";
  const stride = run ? 56 : 34;
  const lift = run ? 42 : 14;
  const bob = run ? 9 : 4;
  const armSwing = run ? 34 : 21;
  const leanDeg = run ? 14 : 5;
  return Array.from({ length: frameCount }, (_, index) => {
    const phase = (Math.PI * 2 * index) / frameCount;
    const leg = Math.sin(phase);
    const arm = Math.sin(phase + Math.PI);
    const vertical = Math.max(0, Math.cos(phase * 2)) * lift;
    const hipY = centerY + Math.cos(phase * 2) * bob;
    return {
      enabled: true,
      hipX: centerX,
      hipY,
      leanDeg,
      headTiltDeg: -leanDeg * 0.22,
      lHandX: centerX - 54 + arm * armSwing,
      lHandY: hipY - 32 - Math.max(0, arm) * 10,
      rHandX: centerX + 54 - arm * armSwing,
      rHandY: hipY - 32 + Math.max(0, arm) * 10,
      lFootX: centerX - 26 + leg * stride,
      lFootY: centerY + 124 - (leg > 0 ? vertical : 0),
      rFootX: centerX + 26 - leg * stride,
      rFootY: centerY + 124 - (leg < 0 ? vertical : 0),
      color: "#202832",
      springEnabled: true,
    };
  });
}

export function getOnionComparisonFrames(
  currentFrame: number,
  frameCount: number,
  before = 1,
  after = 1,
  opacity = 0.24
): OnionComparisonFrame[] {
  const current = Math.max(0, Math.min(frameCount - 1, Math.floor(currentFrame)));
  const strength = Math.max(0.04, Math.min(0.8, opacity));
  const result: OnionComparisonFrame[] = [];
  for (let offset = Math.max(0, Math.floor(before)); offset >= 1; offset--) {
    const index = current - offset;
    if (index >= 0) {
      result.push({
        frameIndex: index,
        direction: "previous",
        opacity: Math.max(0.04, strength * (1 - (offset - 1) * 0.35)),
        tint: "#e05a6d",
      });
    }
  }
  for (let offset = 1; offset <= Math.max(0, Math.floor(after)); offset++) {
    const index = current + offset;
    if (index < frameCount) {
      result.push({
        frameIndex: index,
        direction: "next",
        opacity: Math.max(0.04, strength * 0.78 * (1 - (offset - 1) * 0.35)),
        tint: "#3b9ae1",
      });
    }
  }
  return result;
}

export function createContactSheetLayout(
  frameCount: number,
  cellWidth = 240,
  cellHeight = 135,
  columns = 4,
  gap = 16,
  headerHeight = 28
): ContactSheetLayout {
  if (
    ![frameCount, cellWidth, cellHeight, columns, gap, headerHeight].every(Number.isInteger) ||
    frameCount < 1 ||
    frameCount > MAX_RASTER_SEQUENCE_FRAMES ||
    cellWidth < 1 ||
    cellHeight < 1 ||
    columns < 1 ||
    columns > 12 ||
    gap < 0 ||
    headerHeight < 0
  ) {
    throw new Error("Contact sheet layout values are invalid.");
  }
  const rows = Math.ceil(frameCount / columns);
  return {
    columns,
    rows,
    width: columns * cellWidth + (columns + 1) * gap,
    height: rows * (cellHeight + headerHeight) + (rows + 1) * gap,
    cellWidth,
    cellHeight,
    gap,
    headerHeight,
  };
}
