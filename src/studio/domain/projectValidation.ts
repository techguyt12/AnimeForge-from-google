import {
  MAX_FRAMES,
  MAX_LAYERS_PER_FRAME,
  MAX_FRAME_LAYER_CELLS,
  MAX_TOTAL_STROKES,
  MAX_TOTAL_POINTS,
  PROJECT_SCHEMA,
  PROJECT_VERSION,
} from "./constants";
import type {
  LayerBlendMode,
  StudioProjectDocument,
} from "./project";
import { validateRasterArtworkAsset, validateRasterCel, MAX_PROJECT_RASTER_BYTES, MAX_PROJECT_RASTER_PIXELS } from "./rasterAnimation";
import type {
  StrokeBrushStyle,
  StrokeFillType,
  StrokeGradientDirection,
  StudioStrokeTool,
} from "./constants";

/**
 * Validate an already-normalized project document.
 *
 * Keep these limits aligned with the current project format. This function
 * intentionally preserves the existing Studio error text so import, open,
 * recovery, and export surfaces keep their familiar diagnostics.
 */
export function validateStudioProject(data: StudioProjectDocument): true {
  if (!data || data.schema !== PROJECT_SCHEMA || data.schema_version !== PROJECT_VERSION) {
    throw new Error("This is not a supported AnimeForge Drawing Studio project.");
  }
  if (typeof data.project_id !== "string" || !data.project_id || data.project_id.length > 128) {
    throw new Error("Project identity is invalid.");
  }

  const canvasWidth = data.canvas?.width;
  const canvasHeight = data.canvas?.height;
  if (
    !Number.isInteger(canvasWidth) ||
    !Number.isInteger(canvasHeight) ||
    canvasWidth < 320 ||
    canvasWidth > 3840 ||
    canvasHeight < 240 ||
    canvasHeight > 2160
  ) {
    throw new Error("Canvas resolution must be between 320×240 and 3840×2160.");
  }
  if (
    data.canvas.background !== undefined &&
    !/^#[0-9a-f]{6}$/i.test(data.canvas.background)
  ) {
    throw new Error("Canvas background must be a six-digit hex colour.");
  }
  if (!Number.isInteger(data.fps) || data.fps < 1 || data.fps > 60) {
    throw new Error("Project frame rate must be between 1 and 60 FPS.");
  }
  if (!Array.isArray(data.frames) || !data.frames.length) {
    throw new Error("Project must contain at least one frame.");
  }
  if (data.frames.length > MAX_FRAMES) {
    throw new Error("Project exceeds the " + MAX_FRAMES + "-frame limit.");
  }
  if (data.groups !== undefined && (!Array.isArray(data.groups) || data.groups.length > 500)) {
    throw new Error("Project has invalid layer groups.");
  }
  if (data.references !== undefined && (!Array.isArray(data.references) || data.references.length > 8)) {
    throw new Error("Project can contain at most 8 reference images.");
  }

  const groupIds = new Set((data.groups || []).map((group) => group.id));
  for (const group of data.groups || []) {
    const transform = group.transform;
    if (transform !== undefined && (
      ![transform.x, transform.y, transform.scaleX, transform.scaleY, transform.rotationDeg].every(Number.isFinite) ||
      transform.scaleX <= 0 || transform.scaleY <= 0 ||
      Math.abs(transform.x) > 100000 || Math.abs(transform.y) > 100000
    )) {
      throw new Error("A layer group has an invalid transform.");
    }
  }

  const rasterAssets = data.rasterAssets || [];
  const rasterCels = data.rasterCels || [];
  if (!Array.isArray(rasterAssets) || rasterAssets.length > MAX_FRAMES) {
    throw new Error("Project has an invalid raster artwork asset list.");
  }
  if (!Array.isArray(rasterCels) || rasterCels.length > MAX_FRAMES * 4) {
    throw new Error("Project has an invalid raster cel list.");
  }
  const rasterAssetIds = new Set<string>();
  let rasterBytes = 0;
  let rasterPixels = 0;
  for (const asset of rasterAssets) {
    if (!validateRasterArtworkAsset(asset) || rasterAssetIds.has(asset.id)) {
      throw new Error("A raster artwork asset is invalid or duplicated.");
    }
    rasterAssetIds.add(asset.id);
    rasterBytes += asset.size;
    rasterPixels += asset.width * asset.height;
    if (rasterBytes > MAX_PROJECT_RASTER_BYTES) {
      throw new Error("Raster artwork exceeds the 128 MiB project storage limit.");
    }
    if (rasterPixels > MAX_PROJECT_RASTER_PIXELS) {
      throw new Error("Raster artwork exceeds the 80 megapixel decoded project limit.");
    }
  }
  const rasterCelIds = new Set<string>();
  for (const cel of rasterCels) {
    if (!validateRasterCel(cel, rasterAssetIds) || rasterCelIds.has(cel.id)) {
      throw new Error("A raster cel is invalid, duplicated or references missing artwork.");
    }
    rasterCelIds.add(cel.id);
  }

  let referenceBytes = 0;
  let referencePixels = 0;
  let frameLayerCells = 0;
  let totalStrokes = 0;
  let totalPoints = 0;
  const referenceIds = new Set<string>();

  for (const reference of data.references || []) {
    if (
      typeof reference.id !== "string" ||
      !reference.id ||
      referenceIds.has(reference.id) ||
      typeof reference.name !== "string" ||
      typeof reference.dataUrl !== "string" ||
      !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(reference.dataUrl) ||
      reference.dataUrl.length > 900000
    ) {
      throw new Error("A reference image has invalid image data.");
    }

    referenceIds.add(reference.id);
    referenceBytes += reference.dataUrl.length;
    referencePixels += reference.assetWidth * reference.assetHeight;

    if (
      ![
        reference.x,
        reference.y,
        reference.width,
        reference.height,
        reference.opacity,
        reference.assetWidth,
        reference.assetHeight,
      ].every(Number.isFinite) ||
      reference.assetWidth < 1 ||
      reference.assetHeight < 1 ||
      reference.assetWidth > 1600 ||
      reference.assetHeight > 1600 ||
      reference.width <= 0 ||
      reference.height <= 0 ||
      reference.width > 1920 ||
      reference.height > 1080 ||
      reference.opacity < 0 ||
      reference.opacity > 1
    ) {
      throw new Error("A reference image has invalid position or size.");
    }
    if (reference.visible !== undefined && typeof reference.visible !== "boolean") {
      throw new Error("Reference visibility must be boolean.");
    }
    if (reference.locked !== undefined && typeof reference.locked !== "boolean") {
      throw new Error("Reference lock state must be boolean.");
    }
    if (reference.flipX !== undefined && typeof reference.flipX !== "boolean") {
      throw new Error("Reference flip state must be boolean.");
    }
  }

  if (referenceBytes > 1250000) {
    throw new Error("Reference images exceed the project storage limit.");
  }
  if (referencePixels > 8000000) {
    throw new Error("Reference images exceed the decoded-pixel budget.");
  }
  if (data.audioTracks !== undefined && (!Array.isArray(data.audioTracks) || data.audioTracks.length > 4)) {
    throw new Error("Project can have at most 4 audio tracks.");
  }

  const tools = new Set<StudioStrokeTool>([
    "pencil", "eraser", "line", "rectangle", "ellipse", "fill", "text", "wand",
  ]);
  const blendModes = new Set<LayerBlendMode>([
    "source-over", "multiply", "screen", "overlay", "darken", "lighten",
  ]);
  const brushStyles = new Set<StrokeBrushStyle>([
    "pencil", "ink", "marker", "charcoal", "airbrush", "calligraphy", "smudge",
  ]);
  const fillTypes = new Set<StrokeFillType>(["solid", "gradient"]);
  const gradientDirections = new Set<StrokeGradientDirection>([
    "horizontal", "vertical", "diagonal",
  ]);

  let expectedLayerIds: string[] | null = null;
  for (const frame of data.frames) {
    if (!frame || typeof frame !== "object") {
      throw new Error("Project contains an invalid frame.");
    }
    if (
      frame.duration !== undefined &&
      (!Number.isInteger(frame.duration) || frame.duration < 1 || frame.duration > 48)
    ) {
      throw new Error("Frame exposure must be between 1 and 48 frames.");
    }
    if (!Array.isArray(frame.layers) || !frame.layers.length) {
      throw new Error("Each frame must contain at least one layer.");
    }
    if (frame.layers.length > MAX_LAYERS_PER_FRAME) {
      throw new Error("A frame cannot contain more than " + MAX_LAYERS_PER_FRAME + " layers.");
    }

    frameLayerCells += frame.layers.length;
    if (frameLayerCells > MAX_FRAME_LAYER_CELLS) {
      throw new Error("Project exceeds the " + MAX_FRAME_LAYER_CELLS.toLocaleString() + " frame-layer limit.");
    }
    if (frame.layers.some((layer) => !layer || typeof layer !== "object")) {
      throw new Error("Project contains an invalid layer.");
    }

    const layerIds = frame.layers.map((layer) => layer.id);
    if (layerIds.some((id) => typeof id !== "string" || !id) || new Set(layerIds).size !== layerIds.length) {
      throw new Error("Layer IDs must be unique non-empty strings.");
    }
    if (expectedLayerIds && JSON.stringify(layerIds) !== JSON.stringify(expectedLayerIds)) {
      throw new Error("All frames must use the same layer order in this alpha editor.");
    }
    expectedLayerIds = layerIds;

    if (frame.groupTransforms !== undefined && (
      !frame.groupTransforms || typeof frame.groupTransforms !== "object" || Array.isArray(frame.groupTransforms)
    )) {
      throw new Error("Frame group transforms are invalid.");
    }
    for (const [groupId, transform] of Object.entries(frame.groupTransforms || {})) {
      if (!groupIds.has(groupId) || !transform || ![
        transform.x, transform.y, transform.scaleX, transform.scaleY, transform.rotationDeg,
      ].every(Number.isFinite) || transform.scaleX <= 0 || transform.scaleY <= 0) {
        throw new Error("A frame contains an invalid character group transform.");
      }
    }

    for (const layer of frame.layers) {
      if (layer.rasterCelId !== undefined && layer.rasterCelId !== null && !rasterCelIds.has(layer.rasterCelId)) {
        throw new Error("A layer references a missing raster cel.");
      }
      if (layer.blendMode !== undefined && !blendModes.has(layer.blendMode)) {
        throw new Error("Layer has an unsupported blend mode.");
      }
      if (layer.groupId !== undefined && layer.groupId !== null && typeof layer.groupId !== "string") {
        throw new Error("Layer group ID is invalid.");
      }
      if (layer.visible !== undefined && typeof layer.visible !== "boolean") {
        throw new Error("Layer visibility must be boolean.");
      }
      if (layer.locked !== undefined && typeof layer.locked !== "boolean") {
        throw new Error("Layer lock state must be boolean.");
      }
      if (layer.holdOnBlankFrame !== undefined && typeof layer.holdOnBlankFrame !== "boolean") {
        throw new Error("Layer held exposure setting must be boolean.");
      }
      if (!Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1) {
        throw new Error("Layer opacity must be between 0 and 1.");
      }
      if (!Array.isArray(layer.strokes)) {
        throw new Error("A layer has invalid stroke data.");
      }

      totalStrokes += layer.strokes.length;
      if (totalStrokes > MAX_TOTAL_STROKES) {
        throw new Error("Project exceeds the " + MAX_TOTAL_STROKES.toLocaleString() + "-stroke limit.");
      }

      for (const stroke of layer.strokes) {
        if (
          !stroke ||
          typeof stroke !== "object" ||
          !tools.has(stroke.tool) ||
          !Array.isArray(stroke.points) ||
          stroke.points.length > 200000 ||
          typeof stroke.size !== "number" ||
          !Number.isFinite(stroke.size) ||
          stroke.size < 1 ||
          stroke.size > 200
        ) {
          throw new Error("A stroke has invalid or excessive data.");
        }

        totalPoints += stroke.points.length;
        if (totalPoints > MAX_TOTAL_POINTS) {
          throw new Error("Project exceeds the " + MAX_TOTAL_POINTS.toLocaleString() + "-point limit.");
        }
        if (stroke.brushStyle !== undefined && !brushStyles.has(stroke.brushStyle)) {
          throw new Error("A stroke has an unsupported brush preset.");
        }
        if (
          stroke.opacity !== undefined &&
          (!Number.isFinite(stroke.opacity) || stroke.opacity < 0.05 || stroke.opacity > 1)
        ) {
          throw new Error("Stroke opacity must be between 0.05 and 1.");
        }
        if (
          stroke.softness !== undefined &&
          (!Number.isFinite(stroke.softness) || stroke.softness < 0 || stroke.softness > 1)
        ) {
          throw new Error("Stroke softness must be between 0 and 1.");
        }
        if (stroke.rotationDeg !== undefined && !Number.isFinite(stroke.rotationDeg)) {
          throw new Error("Stroke rotation must be finite.");
        }
        if (
          stroke.fontSize !== undefined &&
          (!Number.isFinite(stroke.fontSize) || stroke.fontSize < 8 || stroke.fontSize > 240)
        ) {
          throw new Error("Text font size must be between 8 and 240.");
        }
        if (stroke.fontFamily !== undefined && typeof stroke.fontFamily !== "string") {
          throw new Error("Stroke font family must be string.");
        }
        if (stroke.fontWeight !== undefined && typeof stroke.fontWeight !== "string") {
          throw new Error("Stroke font weight must be string.");
        }
        if (stroke.text !== undefined && (typeof stroke.text !== "string" || stroke.text.length > 2000)) {
          throw new Error("Stroke text value is invalid.");
        }
        if (
          stroke.stabilizer !== undefined &&
          (!Number.isFinite(stroke.stabilizer) || stroke.stabilizer < 0 || stroke.stabilizer > 0.8)
        ) {
          throw new Error("Stroke stabilizer must be between 0 and 0.8.");
        }
        if (stroke.fillType !== undefined && !fillTypes.has(stroke.fillType)) {
          throw new Error("A stroke has an unsupported fill style.");
        }
        if (stroke.gradientDirection !== undefined && !gradientDirections.has(stroke.gradientDirection)) {
          throw new Error("A stroke has an unsupported gradient direction.");
        }
        for (const color of [stroke.color, stroke.fillColor, stroke.fillEndColor]) {
          if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) {
            throw new Error("A stroke contains an invalid colour.");
          }
        }

        for (const point of stroke.points) {
          if (
            !point ||
            typeof point !== "object" ||
            !Number.isFinite(point.x) ||
            !Number.isFinite(point.y) ||
            Math.abs(point.x) > 100000 ||
            Math.abs(point.y) > 100000
          ) {
            throw new Error("A stroke contains invalid coordinates.");
          }
          if (
            point.pressure !== undefined &&
            (!Number.isFinite(point.pressure) || point.pressure < 0 || point.pressure > 1)
          ) {
            throw new Error("A stroke contains invalid pen pressure.");
          }
        }
      }
    }
  }

  return true;
}
