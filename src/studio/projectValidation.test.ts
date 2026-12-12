import test from "node:test";
import assert from "node:assert/strict";
import {
  PROJECT_SCHEMA,
  PROJECT_VERSION,
} from "./domain/constants";
import type { StudioProjectDocument } from "./domain/project";
import { validateStudioProject } from "./domain/projectValidation";

function validProject(): StudioProjectDocument {
  return {
    schema: PROJECT_SCHEMA,
    schema_version: PROJECT_VERSION,
    project_id: "project-valid",
    name: "Valid fixture",
    canvas: { width: 960, height: 540, background: "#ffffff" },
    fps: 12,
    groups: [],
    references: [],
    audio: null,
    audioTracks: [],
    frames: [{
      duration: 1,
      viseme: "rest",
      layers: [{
        id: "layer-1",
        name: "Drawing",
        visible: true,
        locked: false,
        alphaLock: false,
        clipToBelow: false,
        opacity: 1,
        blendMode: "source-over",
        groupId: null,
        fx: { blurPx: 0, brightness: 100 },
        strokes: [{
          tool: "pencil",
          color: "#202832",
          size: 4,
          brushStyle: "pencil",
          points: [{ x: 10, y: 20, pressure: 0.5 }],
        }],
      }],
    }],
  };
}

type ProjectMutation = (project: StudioProjectDocument) => void;

const invalidCases: Array<{
  name: string;
  message: RegExp;
  mutate: ProjectMutation;
}> = [
  {
    name: "project schema",
    message: /not a supported AnimeForge Drawing Studio project/,
    mutate: (project) => { (project as unknown as { schema: string }).schema = "unknown"; },
  },
  {
    name: "project identity",
    message: /Project identity is invalid/,
    mutate: (project) => { project.project_id = ""; },
  },
  {
    name: "canvas dimensions",
    message: /Canvas resolution must be between/,
    mutate: (project) => { project.canvas.width = 200; },
  },
  {
    name: "canvas background",
    message: /Canvas background must be a six-digit hex colour/,
    mutate: (project) => { project.canvas.background = "white"; },
  },
  {
    name: "frame rate",
    message: /Project frame rate must be between 1 and 60/,
    mutate: (project) => { project.fps = 0; },
  },
  {
    name: "empty frame list",
    message: /Project must contain at least one frame/,
    mutate: (project) => { project.frames = []; },
  },
  {
    name: "excessive frame count",
    message: /Project exceeds the 2000-frame limit/,
    mutate: (project) => { project.frames = new Array(2001).fill(project.frames[0]); },
  },
  {
    name: "excessive layer groups",
    message: /Project has invalid layer groups/,
    mutate: (project) => {
      project.groups = Array.from({ length: 501 }, (_, index) => ({
        id: `group-${index}`,
        name: "Group",
        visible: true,
        collapsed: false,
        parentId: null,
      }));
    },
  },
  {
    name: "too many reference images",
    message: /Project can contain at most 8 reference images/,
    mutate: (project) => {
      project.references = Array.from({ length: 9 }, (_, index) => ({
        id: `reference-${index}`,
        name: "Reference",
        dataUrl: "data:image/jpeg;base64,AA==",
        assetWidth: 1,
        assetHeight: 1,
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        opacity: 1,
        visible: true,
        locked: false,
        flipX: false,
      }));
    },
  },
  {
    name: "invalid reference image data",
    message: /A reference image has invalid image data/,
    mutate: (project) => {
      project.references = [{
        id: "reference-1",
        name: "Reference",
        dataUrl: "file:///not-an-image",
        assetWidth: 1,
        assetHeight: 1,
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        opacity: 1,
        visible: true,
        locked: false,
        flipX: false,
      }];
    },
  },
  {
    name: "reference storage budget",
    message: /Reference images exceed the project storage limit/,
    mutate: (project) => {
      const dataUrl = "data:image/jpeg;base64," + "A".repeat(700000);
      project.references = [0, 1].map((index) => ({
        id: `reference-${index}`,
        name: "Reference",
        dataUrl,
        assetWidth: 1,
        assetHeight: 1,
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        opacity: 1,
        visible: true,
        locked: false,
        flipX: false,
      }));
    },
  },
  {
    name: "reference decoded-pixel budget",
    message: /Reference images exceed the decoded-pixel budget/,
    mutate: (project) => {
      project.references = Array.from({ length: 4 }, (_, index) => ({
        id: `reference-${index}`,
        name: "Reference",
        dataUrl: "data:image/jpeg;base64,AA==",
        assetWidth: 1600,
        assetHeight: 1600,
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        opacity: 1,
        visible: true,
        locked: false,
        flipX: false,
      }));
    },
  },
  {
    name: "audio track limit",
    message: /Project can have at most 4 audio tracks/,
    mutate: (project) => {
      project.audioTracks = Array.from({ length: 5 }, (_, index) => ({
        id: `track-${index}`,
        name: "Audio",
        durationSec: 1,
        volume: 1,
        muted: false,
      }));
    },
  },
  {
    name: "frame exposure",
    message: /Frame exposure must be between 1 and 48 frames/,
    mutate: (project) => { project.frames[0].duration = 49; },
  },
  {
    name: "empty frame layers",
    message: /Each frame must contain at least one layer/,
    mutate: (project) => { project.frames[0].layers = []; },
  },
  {
    name: "duplicate layer IDs",
    message: /Layer IDs must be unique non-empty strings/,
    mutate: (project) => {
      project.frames[0].layers.push({ ...project.frames[0].layers[0] });
    },
  },
  {
    name: "inconsistent layer ordering between frames",
    message: /All frames must use the same layer order/,
    mutate: (project) => {
      project.frames.push({
        layers: [{ ...project.frames[0].layers[0], id: "layer-2" }],
      });
    },
  },
  {
    name: "layer opacity",
    message: /Layer opacity must be between 0 and 1/,
    mutate: (project) => { project.frames[0].layers[0].opacity = 2; },
  },
  {
    name: "stroke size",
    message: /A stroke has invalid or excessive data/,
    mutate: (project) => { project.frames[0].layers[0].strokes[0].size = 0; },
  },
  {
    name: "invalid stroke tool",
    message: /A stroke has invalid or excessive data/,
    mutate: (project) => {
      (project.frames[0].layers[0].strokes[0] as unknown as { tool: string }).tool = "magic";
    },
  },
  {
    name: "unsupported brush preset",
    message: /unsupported brush preset/,
    mutate: (project) => {
      (project.frames[0].layers[0].strokes[0] as unknown as { brushStyle: string }).brushStyle = "unknown";
    },
  },
  {
    name: "stroke opacity",
    message: /Stroke opacity must be between 0.05 and 1/,
    mutate: (project) => { project.frames[0].layers[0].strokes[0].opacity = 0.01; },
  },
  {
    name: "stroke softness",
    message: /Stroke softness must be between 0 and 1/,
    mutate: (project) => { project.frames[0].layers[0].strokes[0].softness = 2; },
  },
  {
    name: "stroke rotation",
    message: /Stroke rotation must be finite/,
    mutate: (project) => { project.frames[0].layers[0].strokes[0].rotationDeg = Number.NaN; },
  },
  {
    name: "text font size",
    message: /Text font size must be between 8 and 240/,
    mutate: (project) => { project.frames[0].layers[0].strokes[0].fontSize = 300; },
  },
  {
    name: "stroke text length",
    message: /Stroke text value is invalid/,
    mutate: (project) => { project.frames[0].layers[0].strokes[0].text = "x".repeat(2001); },
  },
  {
    name: "stroke stabilizer",
    message: /Stroke stabilizer must be between 0 and 0.8/,
    mutate: (project) => { project.frames[0].layers[0].strokes[0].stabilizer = 0.9; },
  },
  {
    name: "stroke fill type",
    message: /unsupported fill style/,
    mutate: (project) => {
      (project.frames[0].layers[0].strokes[0] as unknown as { fillType: string }).fillType = "pattern";
    },
  },
  {
    name: "stroke gradient direction",
    message: /unsupported gradient direction/,
    mutate: (project) => {
      (project.frames[0].layers[0].strokes[0] as unknown as { gradientDirection: string }).gradientDirection = "radial";
    },
  },
  {
    name: "stroke colour",
    message: /A stroke contains an invalid colour/,
    mutate: (project) => { project.frames[0].layers[0].strokes[0].color = "black"; },
  },
  {
    name: "stroke point coordinate",
    message: /A stroke contains invalid coordinates/,
    mutate: (project) => { project.frames[0].layers[0].strokes[0].points[0].x = 100001; },
  },
  {
    name: "pen pressure",
    message: /A stroke contains invalid pen pressure/,
    mutate: (project) => { project.frames[0].layers[0].strokes[0].points[0].pressure = 2; },
  },
];

test("validator accepts a well-formed Studio project", () => {
  assert.equal(validateStudioProject(validProject()), true);
});
test("validator accepts valid reusable raster artwork and held cels", () => {
  const project = validProject();
  project.rasterAssets = [{
    id: "asset-1",
    name: "background.webp",
    mimeType: "image/webp",
    width: 960,
    height: 540,
    size: 1024,
    sha256: "a".repeat(64),
  }];
  project.rasterCels = [{
    id: "cel-1",
    assetId: "asset-1",
    x: 0,
    y: 0,
    width: 960,
    height: 540,
    opacity: 1,
  }];
  project.frames[0].layers[0].rasterCelId = "cel-1";
  project.frames[0].layers[0].holdOnBlankFrame = true;
  assert.equal(validateStudioProject(project), true);
});

test("validator rejects a layer reference to a missing raster cel", () => {
  const project = validProject();
  project.frames[0].layers[0].rasterCelId = "missing-cel";
  assert.throws(() => validateStudioProject(project), /references a missing raster cel/);
});

test("validator rejects malformed raster asset hashes and excessive decoded pixels", () => {
  const project = validProject();
  project.rasterAssets = [{
    id: "asset-1", name: "background.png", mimeType: "image/png",
    width: 3840, height: 2160, size: 100, sha256: "not-a-hash",
  }];
  assert.throws(() => validateStudioProject(project), /raster artwork asset is invalid/);

  project.rasterAssets = Array.from({ length: 10 }, (_, index) => ({
    id: "asset-" + index, name: "background-" + index + ".png", mimeType: "image/png" as const,
    width: 3840, height: 2160, size: 100, sha256: String(index).padStart(64, "a"),
  }));
  assert.throws(() => validateStudioProject(project), /80 megapixel decoded project limit/);
});

test("validator rejects character group transforms that reference unknown groups", () => {
  const project = validProject();
  project.frames[0].groupTransforms = {
    "missing-group": { x: 12, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0 },
  };
  assert.throws(() => validateStudioProject(project), /invalid character group transform/);
});

test("validator accepts bounded character root motion and held blank-frame settings", () => {
  const project = validProject();
  project.groups = [{
    id: "character",
    name: "Character",
    visible: true,
    collapsed: false,
    parentId: null,
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0 },
  }];
  project.frames[0].groupTransforms = {
    character: { x: 120, y: 0, scaleX: 1.1, scaleY: 1.1, rotationDeg: 3, easing: "ease-in-out" },
  };
  project.frames[0].layers[0].holdOnBlankFrame = true;
  assert.equal(validateStudioProject(project), true);
});


for (const invalidCase of invalidCases) {
  test(`validator rejects ${invalidCase.name}`, () => {
    const project = structuredClone(validProject());
    invalidCase.mutate(project);
    assert.throws(() => validateStudioProject(project), invalidCase.message);
  });
}

test("validator accepts supported boundary values", () => {
  const project = validProject();
  project.canvas.width = 3840;
  project.canvas.height = 2160;
  project.fps = 60;
  project.frames[0].duration = 48;
  project.frames[0].layers[0].opacity = 0;
  project.frames[0].layers[0].strokes[0].size = 200;
  project.frames[0].layers[0].strokes[0].opacity = 1;
  project.frames[0].layers[0].strokes[0].softness = 1;
  project.frames[0].layers[0].strokes[0].stabilizer = 0.8;
  project.frames[0].layers[0].strokes[0].points[0].pressure = 1;

  assert.equal(validateStudioProject(project), true);
});
