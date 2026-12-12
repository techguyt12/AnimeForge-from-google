import test from "node:test";
import assert from "node:assert/strict";
import { PROJECT_SCHEMA, PROJECT_VERSION } from "./domain/constants";
import type { StudioProjectInput } from "./domain/project";
import { normalizeStudioProject } from "./domain/projectNormalization";

function legacyProject(): StudioProjectInput {
  return {
    schema: PROJECT_SCHEMA,
    schema_version: PROJECT_VERSION,
    canvas: { width: 960, height: 540 },
    fps: 12,
    groups: [{ id: "group-1", name: "" }],
    references: [{
      id: "reference-1",
      name: "Pose guide",
      dataUrl: "data:image/jpeg;base64,AA==",
    }],
    frames: [{
      layers: [{
        id: "layer-1",
        name: "Drawing",
        strokes: [],
      }],
    }],
  };
}

test("normalizer applies legacy defaults without replacing the project object", () => {
  const raw = legacyProject();
  const normalized = normalizeStudioProject(raw, (prefix) => `${prefix}-generated`);

  assert.equal(normalized, raw);
  assert.equal(normalized.project_id, "project-generated");
  assert.deepEqual(normalized.groups[0], {
    id: "group-1",
    name: "Layer group",
    visible: true,
    collapsed: false,
    parentId: null,
  });
  assert.deepEqual(normalized.references[0], {
    id: "reference-1",
    name: "Pose guide",
    dataUrl: "data:image/jpeg;base64,AA==",
    assetWidth: 320,
    assetHeight: 180,
    x: 0,
    y: 0,
    width: 320,
    height: 180,
    opacity: 0.35,
    visible: true,
    locked: false,
    flipX: false,
  });
  assert.equal(normalized.frames[0].viseme, "rest");
  assert.deepEqual(normalized.frames[0].layers[0], {
    id: "layer-1",
    name: "Drawing",
    locked: false,
    alphaLock: false,
    clipToBelow: false,
    opacity: 1,
    blendMode: "source-over",
    groupId: null,
    fx: { blurPx: 0, brightness: 100 },
    strokes: [],
    holdOnBlankFrame: false,
  });
  assert.deepEqual(normalized.audioTracks, []);
  assert.equal(normalized.audio, null);
});

test("normalizer preserves explicit group, reference, frame and layer settings", () => {
  const raw = legacyProject();
  raw.groups = [{
    id: "group-1",
    name: "Characters",
    visible: false,
    collapsed: true,
    parentId: "parent-group",
  }];
  raw.references = [{
    id: "reference-1",
    name: "Pose guide",
    dataUrl: "data:image/jpeg;base64,AA==",
    assetWidth: 120,
    assetHeight: 80,
    x: 14,
    y: 24,
    width: 240,
    height: 160,
    opacity: 0.6,
    visible: false,
    locked: true,
    flipX: true,
  }];
  raw.frames[0].viseme = "A";
  raw.frames[0].layers[0].locked = true;
  raw.frames[0].layers[0].alphaLock = true;
  raw.frames[0].layers[0].clipToBelow = true;
  raw.frames[0].layers[0].opacity = 0.4;
  raw.frames[0].layers[0].blendMode = "multiply";
  raw.frames[0].layers[0].groupId = "group-1";
  raw.frames[0].layers[0].fx = { blurPx: 3, brightness: 80 };

  const normalized = normalizeStudioProject(raw, () => "unused");
  const layer = normalized.frames[0].layers[0];

  assert.equal(normalized.groups[0].visible, false);
  assert.equal(normalized.groups[0].collapsed, true);
  assert.equal(normalized.groups[0].parentId, "parent-group");
  assert.equal(normalized.references[0].opacity, 0.6);
  assert.equal(normalized.references[0].flipX, true);
  assert.equal(normalized.frames[0].viseme, "A");
  assert.equal(layer.locked, true);
  assert.equal(layer.alphaLock, true);
  assert.equal(layer.clipToBelow, true);
  assert.equal(layer.opacity, 0.4);
  assert.equal(layer.blendMode, "multiply");
  assert.equal(layer.groupId, "group-1");
  assert.deepEqual(layer.fx, { blurPx: 3, brightness: 80 });
});

test("normalizer migrates the legacy single audio item into the track list", () => {
  const raw = legacyProject();
  raw.audio = {
    name: "Narration.wav",
    durationSec: 3,
    offsetFrames: 4,
  };

  const normalized = normalizeStudioProject(raw, () => "unused");

  assert.equal(normalized.audioTracks.length, 1);
  assert.equal(normalized.audioTracks[0].id, "track-1");
  assert.equal(normalized.audioTracks[0].name, "Narration.wav");
  assert.equal(normalized.audioTracks[0].durationSec, 3);
  assert.equal(normalized.audioTracks[0].offsetFrames, 4);
  assert.equal(normalized.audioTracks[0].volume, 0.85);
  assert.equal(normalized.audio, normalized.audioTracks[0]);
});

test("normalizer replaces malformed optional collections with empty arrays", () => {
  const raw = legacyProject();
  (raw as unknown as { groups: unknown }).groups = "not-an-array";
  (raw as unknown as { references: unknown }).references = null;

  const normalized = normalizeStudioProject(raw, () => "unused");

  assert.deepEqual(normalized.groups, []);
  assert.deepEqual(normalized.references, []);
});


test("version 1 projects migrate without losing existing frames, strokes, audio and references", () => {
  const raw = legacyProject();
  raw.schema_version = 1;
  raw.frames[0].layers[0].strokes = [{
    tool: "pencil",
    color: "#123456",
    size: 4,
    points: [{ x: 15, y: 25, pressure: 0.7 }],
  }];
  const normalized = normalizeStudioProject(raw, () => "unused");

  assert.equal(normalized.schema_version, 2);
  assert.deepEqual(normalized.rasterAssets, []);
  assert.deepEqual(normalized.rasterCels, []);
  assert.deepEqual(normalized.frames[0].groupTransforms, {});
  assert.equal(normalized.frames[0].layers[0].holdOnBlankFrame, false);
  assert.deepEqual(normalized.frames[0].layers[0].strokes, raw.frames[0].layers[0].strokes);
  assert.equal(normalized.references[0].name, "Pose guide");
});
