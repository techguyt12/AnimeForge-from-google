import test from "node:test";
import assert from "node:assert/strict";
import {
  applyHeldCelExposure,
  createContactSheetLayout,
  createLocomotionRigCycle,
  createRootMotionKeyframes,
  getOnionComparisonFrames,
  interpolateGroupTransformAt,
  sliceSpriteSheet,
  sortRasterSequenceFiles,
  validateRasterArtworkAsset,
  validateRasterCel,
} from "./logic";
import type { AnimationFrame } from "./domain/project";

function layer(id: string, rasterCelId: string | null = null) {
  return {
    id,
    name: id,
    visible: true,
    locked: false,
    alphaLock: false,
    clipToBelow: false,
    opacity: 1,
    blendMode: "source-over" as const,
    groupId: null,
    fx: { blurPx: 0, brightness: 100 },
    strokes: [],
    rasterCelId,
  };
}

test("raster artwork metadata validation accepts bounded transparent PNG and WebP assets", () => {
  const asset = {
    id: "asset-1",
    name: "character.png",
    mimeType: "image/png" as const,
    width: 64,
    height: 64,
    size: 1,
    sha256: "a".repeat(64),
  };
  assert.equal(validateRasterArtworkAsset(asset), true);
  assert.equal(validateRasterArtworkAsset({ ...asset, mimeType: "image/jpeg" }), false);
  assert.equal(validateRasterArtworkAsset({ ...asset, width: 5000 }), false);
  assert.equal(validateRasterCel({
    id: "cel-1", assetId: "asset-1", x: 0, y: 0, width: 64, height: 64, opacity: 1,
  }, new Set(["asset-1"])), true);
  assert.equal(validateRasterCel({
    id: "cel-2", assetId: "missing", x: 0, y: 0, width: 64, height: 64, opacity: 1,
  }, new Set(["asset-1"])), false);
});

test("image sequences sort naturally and reject unsupported or duplicate files", () => {
  const files = [
    { name: "run-10.png", type: "image/png", size: 100 },
    { name: "run-2.png", type: "image/png", size: 100 },
    { name: "run-1.webp", type: "image/webp", size: 100 },
  ];
  assert.deepEqual(sortRasterSequenceFiles(files).map((file) => file.name), [
    "run-1.webp", "run-2.png", "run-10.png",
  ]);
  assert.throws(() => sortRasterSequenceFiles([
    { name: "same.png", type: "image/png", size: 100 },
    { name: "SAME.PNG", type: "image/png", size: 100 },
  ]), /duplicate file names/);
});

test("sprite sheet slicing returns deterministic cell bounds and rejects uneven grids", () => {
  assert.deepEqual(sliceSpriteSheet(120, 80, 2, 3, 4).map((cell) => [
    cell.index, cell.x, cell.y, cell.width, cell.height,
  ]), [
    [0, 0, 0, 40, 40], [1, 40, 0, 40, 40], [2, 80, 0, 40, 40],
    [3, 0, 40, 40, 40],
  ]);
  assert.throws(() => sliceSpriteSheet(121, 80, 2, 3), /divide evenly/);
});

test("held cel exposures reuse the same cel reference without copying image data", () => {
  const celId = "cel-shared";
  const frames: AnimationFrame[] = Array.from({ length: 4 }, () => ({
    duration: 1,
    layers: [layer("character")],
  }));
  frames[0].layers[0].rasterCelId = celId;
  assert.equal(applyHeldCelExposure(frames, "character", 0, [1, 2, 3]), 3);
  assert.deepEqual(frames.map((frame) => frame.layers[0].rasterCelId), [
    celId, celId, celId, celId,
  ]);
});

test("character group transforms interpolate between root-motion keyframes", () => {
  const frames: AnimationFrame[] = [
    { layers: [layer("body")], groupTransforms: { character: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, easing: "linear" } } },
    { layers: [layer("body")] },
    { layers: [layer("body")], groupTransforms: { character: { x: 100, y: 40, scaleX: 1.2, scaleY: 1.2, rotationDeg: 20, easing: "linear" } } },
  ];
  assert.deepEqual(interpolateGroupTransformAt(frames, "character", 1), {
    x: 50, y: 20, scaleX: 1.1, scaleY: 1.1, rotationDeg: 10, easing: "linear",
  });
  const track = createRootMotionKeyframes("character", 3, 100, 40);
  assert.equal(track[0].character.x, 0);
  assert.equal(track[2].character.x, 100);
});

test("walk and run pose templates contain alternating limb motion", () => {
  const walk = createLocomotionRigCycle("walk", 480, 320, 8);
  const run = createLocomotionRigCycle("run", 480, 320, 8);
  assert.equal(walk.length, 8);
  assert.equal(run.length, 8);
  assert.notEqual(walk[1].lFootX, walk[5].lFootX);
  assert.ok(Math.abs(run[0].leanDeg) > Math.abs(walk[0].leanDeg));
  assert.ok(run.every((pose) => pose.enabled));
});

test("onion comparison frames stay inside project bounds and use directional tints", () => {
  const ghosts = getOnionComparisonFrames(0, 3, 2, 2, 0.24);
  assert.equal(ghosts.length, 2);
  assert.equal(ghosts[0].frameIndex, 1);
  assert.equal(ghosts[0].direction, "next");
  assert.ok(Math.abs(ghosts[0].opacity - 0.1872) < 1e-9);
  assert.equal(ghosts[0].tint, "#3b9ae1");
  assert.equal(ghosts[1].frameIndex, 2);
  assert.ok(Math.abs(ghosts[1].opacity - 0.12168) < 1e-9);
  assert.equal(getOnionComparisonFrames(2, 3, 2, 2).length, 2);
});

test("contact sheet layout bounds all frames in a predictable grid", () => {
  const layout = createContactSheetLayout(10, 240, 135, 4, 16, 28);
  assert.equal(layout.columns, 4);
  assert.equal(layout.rows, 3);
  assert.equal(layout.width, 1040);
  assert.equal(layout.height, 553);
});
