import { normalizeAudioTracks } from "./audioAnalysis";
import type { StudioProjectDocument, StudioProjectInput } from "./project";
import { PROJECT_VERSION } from "./constants";

/**
 * Apply the defaults historically applied by the Studio before validating a
 * saved, imported, recovered, or synchronized project.
 *
 * This intentionally mutates and returns the supplied object to preserve the
 * legacy controller's existing normalization behavior.
 */
export function normalizeStudioProject(
  rawData: unknown,
  makeId: (prefix: string) => string
): StudioProjectDocument {
  const data = rawData as StudioProjectInput;

  if (data.schema_version !== undefined && data.schema_version !== 1 && data.schema_version !== PROJECT_VERSION) {
    throw new Error("This AnimeForge project version cannot be migrated by this Studio build.");
  }
  // Version 1 projects migrate in memory without changing existing vector data.
  data.schema_version = PROJECT_VERSION;
  if (!Array.isArray(data.rasterAssets)) data.rasterAssets = [];
  if (!Array.isArray(data.rasterCels)) data.rasterCels = [];

  if (data.project_id === undefined) data.project_id = makeId("project");
  if (!Array.isArray(data.groups)) data.groups = [];
  if (!Array.isArray(data.references)) data.references = [];

  data.audioTracks = normalizeAudioTracks(data.audioTracks, data.audio);
  data.audio = data.audioTracks[0] || null;

  for (const group of data.groups) {
    if (typeof group.visible !== "boolean") group.visible = true;
    if (typeof group.collapsed !== "boolean") group.collapsed = false;
    if (typeof group.name !== "string" || !group.name) group.name = "Layer group";
    if (group.parentId === undefined) group.parentId = null;
  }

  for (const reference of data.references) {
    if (typeof reference.visible !== "boolean") reference.visible = true;
    if (typeof reference.locked !== "boolean") reference.locked = false;
    if (typeof reference.flipX !== "boolean") reference.flipX = false;
    if (!Number.isFinite(reference.opacity)) reference.opacity = 0.35;
    if (!Number.isFinite(reference.x)) reference.x = 0;
    if (!Number.isFinite(reference.y)) reference.y = 0;
    if (!Number.isFinite(reference.width)) reference.width = 320;
    if (!Number.isFinite(reference.height)) reference.height = 180;
    if (!Number.isFinite(reference.assetWidth)) reference.assetWidth = reference.width;
    if (!Number.isFinite(reference.assetHeight)) reference.assetHeight = reference.height;
  }

  for (const frame of data.frames || []) {
    if (frame.groupTransforms === undefined) frame.groupTransforms = {};
    if (!frame.viseme) frame.viseme = "rest";
    for (const layer of frame.layers || []) {
      if (typeof layer.locked !== "boolean") layer.locked = false;
      if (typeof layer.alphaLock !== "boolean") layer.alphaLock = false;
      if (typeof layer.clipToBelow !== "boolean") layer.clipToBelow = false;
      if (!layer.fx || typeof layer.fx !== "object") {
        layer.fx = { blurPx: 0, brightness: 100 };
      }
      if (!layer.blendMode) layer.blendMode = "source-over";
      if (layer.groupId === undefined) layer.groupId = null;
      if (typeof layer.holdOnBlankFrame !== "boolean") layer.holdOnBlankFrame = false;
      if (!Number.isFinite(layer.opacity)) layer.opacity = 1;
    }
  }

  return data as StudioProjectDocument;
}
