import test from "node:test";
import assert from "node:assert/strict";
import {
  audioSampleTimeForFrame,
  buildAudioPlaybackSchedule,
  buildFrameSvg,
  clampAudioClip,
  clampLoopRange,
  computeMirroredRigPose,
  computeVelocityPressure,
  constrainShapePoint,
  createDefaultRigPose,
  detectVisemesFromSamples,
  extractMagicWandRegion,
  extractWaveformPeaks,
  fileSafeName,
  PROJECT_SCHEMA,
  PROJECT_VERSION,
  pointInPolygon,
  strokeInsideLasso,
  distanceToSegment,
  hitStroke,
  findStrokeAt,
  selectionBounds,
  interpolateCameraAt,
  interpolateRigAt,
  normalizeAudioTracks,
  resamplePoints,
  resolveFontCss,
  rotatePointAroundPivot,
  scanlineFloodFill,
  snapPointToRuler,
  solveTwoBoneIK,
  stabilizePoints,
  stepSpringChain,
  strokeBounds,
  transformStrokePoints,
  tweenStrokes,
  zipCrc32,
} from "./logic";
import { encodeAnimatedGif } from "./gifEncoder";
import type { StudioProjectDocument, StudioProjectInput } from "./domain/project";
import type { StudioStroke } from "./domain/constants";
import type { StrokeHitLayer, StudioSelectionState } from "./domain/selection";

const typedProjectFixture: StudioProjectDocument = {
  schema: PROJECT_SCHEMA,
  schema_version: PROJECT_VERSION,
  project_id: "project-type-fixture",
  name: "Typed model fixture",
  canvas: { width: 960, height: 540, background: "#ffffff" },
  fps: 12,
  groups: [
    { id: "group-1", name: "Character", visible: true, collapsed: false, parentId: null },
  ],
  references: [
    {
      id: "reference-1",
      name: "Pose reference",
      dataUrl: "data:image/jpeg;base64,AA==",
      assetWidth: 1,
      assetHeight: 1,
      x: 0,
      y: 0,
      width: 64,
      height: 64,
      opacity: 0.35,
      visible: true,
      locked: false,
      flipX: false,
    },
  ],
  audio: null,
  audioTracks: [
    {
      id: "audio-1",
      name: "Voice",
      durationSec: 1,
      volume: 1,
      muted: false,
    },
  ],
  frames: [
    {
      duration: 1,
      viseme: "rest",
      camera: { keyframe: true, x: 0, y: 0, zoom: 1, rotationDeg: 0, easing: "ease-in-out" },
      rig: createDefaultRigPose(480, 300),
      layers: [
        {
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
          strokes: [
            {
              tool: "pencil",
              color: "#202832",
              size: 4,
              brushStyle: "pencil",
              stabilizer: 0,
              filled: false,
              respectAlphaLock: true,
              points: [{ x: 10, y: 20, pressure: 0.5 }],
            },
          ],
        },
      ],
    },
  ],
  created_at: "2026-12-11T00:00:00.000Z",
  updated_at: "2026-12-11T00:00:00.000Z",
};

const legacyProjectInputFixture: StudioProjectInput = {
  schema: PROJECT_SCHEMA,
  schema_version: PROJECT_VERSION,
  canvas: { width: 960, height: 540 },
  fps: 12,
  frames: [
    {
      layers: [
        {
          id: "layer-1",
          name: "Drawing",
          strokes: [],
        },
      ],
    },
  ],
};

const selectionStateFixture: StudioSelectionState = {
  currentFrame: 0,
  selectedFrameIndices: new Set([0]),
  lastSelectedFrame: 0,
  selectedLayerId: "layer-1",
  selectedStrokeIndex: -1,
  selectedStrokeIndices: [],
};

test("typed Studio model covers project, frame, layer, media and selection state", () => {
  assert.equal(typedProjectFixture.frames[0].layers[0].strokes[0].respectAlphaLock, true);
  assert.equal(typedProjectFixture.references[0].id, "reference-1");
  assert.equal(typedProjectFixture.audioTracks[0].id, "audio-1");
  assert.equal(legacyProjectInputFixture.frames[0].layers[0].locked, undefined);
  assert.equal(selectionStateFixture.selectedFrameIndices.has(0), true);
});

test("stabilizePoints smooths interior points while preserving endpoints", () => {
  const input = [
    { x: 0, y: 0, pressure: 0.5 },
    { x: 10, y: 20, pressure: 0.5 },
    { x: 20, y: 0, pressure: 0.5 },
  ];
  const smoothed = stabilizePoints(input, 0.5);
  assert.equal(smoothed.length, 3);
  assert.deepEqual(smoothed[0], input[0]);
  assert.deepEqual(smoothed[2], input[2]);
  assert.ok(smoothed[1].y < 20 && smoothed[1].y > 0);
});

test("constrainShapePoint snaps rectangles to squares and lines to 45 deg", () => {
  const rect = constrainShapePoint("rectangle", { x: 100, y: 100 }, { x: 180, y: 130 }, true);
  assert.equal(rect.x, 180);
  assert.equal(rect.y, 180);

  const line = constrainShapePoint("line", { x: 100, y: 100 }, { x: 200, y: 110 }, true);
  assert.ok(Math.abs(line.y - 100) < 1e-6);
});

test("strokeBounds computes padded bounding boxes and handles empty strokes", () => {
  const box = strokeBounds({
    tool: "pencil",
    size: 10,
    points: [
      { x: 20, y: 30 },
      { x: 60, y: 90 },
    ],
  });
  assert.deepEqual(box, { x: 11, y: 21, w: 58, h: 78 });
  assert.equal(strokeBounds({ tool: "pencil", size: 5, points: [] }), null);
});

test("fileSafeName and zipCrc32 match expected values", () => {
  assert.equal(fileSafeName("Bouncing Ball · v1!"), "bouncing-ball-v1");
  assert.equal(fileSafeName("   "), "animeforge-project");
  const bytes = new TextEncoder().encode("123456789");
  assert.equal(zipCrc32(bytes), 0xcbf43926);
});

test("scanlineFloodFill fills enclosed region and respects boundary pixels", () => {
  const w = 5;
  const h = 5;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Draw a 1px black border around a 3x3 transparent interior
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        rgba[i] = 0;
        rgba[i + 1] = 0;
        rgba[i + 2] = 0;
        rgba[i + 3] = 255;
      }
    }
  }
  const res = scanlineFloodFill(rgba, w, h, 2, 2, [82, 226, 190, 255], 10);
  assert.ok(res !== null);
  assert.equal(res.filledPixels, 9);
  assert.equal(res.minX, 1);
  assert.equal(res.maxX, 3);
  assert.equal(res.minY, 1);
  assert.equal(res.maxY, 3);
});

test("interpolateCameraAt interpolates between camera keyframes", () => {
  const frames = [
    { camera: { keyframe: true, x: 0, y: 0, zoom: 1, rotationDeg: 0, easing: "linear" as const } },
    {},
    { camera: { keyframe: true, x: 100, y: -40, zoom: 2, rotationDeg: 10, easing: "linear" as const } },
  ];
  const mid = interpolateCameraAt(frames, 1);
  assert.equal(mid.x, 50);
  assert.equal(mid.y, -20);
  assert.equal(mid.zoom, 1.5);
  assert.equal(mid.rotationDeg, 5);
});

test("solveTwoBoneIK maintains bone lengths and clamps unreachable targets", () => {
  const sol = solveTwoBoneIK(0, 0, 50, 0, 40, 40, 1);
  const d1 = Math.hypot(sol.midX - 0, sol.midY - 0);
  const d2 = Math.hypot(sol.endX - sol.midX, sol.endY - sol.midY);
  assert.ok(Math.abs(d1 - 40) < 1e-6);
  assert.ok(Math.abs(d2 - 40) < 1e-6);
  assert.ok(Math.hypot(sol.endX - 50, sol.endY - 0) < 1e-3);

  const clamped = solveTwoBoneIK(0, 0, 500, 0, 40, 40, 1);
  assert.ok(clamped.endX <= 80);
});

test("interpolateRigAt and stepSpringChain produce smooth deterministic joints", () => {
  const a = createDefaultRigPose(200, 300);
  const b = createDefaultRigPose(400, 300);
  const mid = interpolateRigAt(a, b, 0.5, "linear");
  assert.equal(mid.hipX, 300);
  const chain = stepSpringChain(300, 200, 15, 4, 12);
  assert.equal(chain.length, 4);
  assert.equal(chain[0].x, 300);
});

test("resamplePoints and tweenStrokes generate valid intermediate vector strokes", () => {
  const resampled = resamplePoints(
    [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
    5
  );
  assert.equal(resampled.length, 5);
  assert.equal(resampled[2].x, 50);

  const tweened = tweenStrokes(
    [{ tool: "pencil", color: "#000000", size: 4, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }],
    [{ tool: "pencil", color: "#ffffff", size: 8, points: [{ x: 0, y: 100 }, { x: 100, y: 100 }] }],
    0.5,
    "linear"
  );
  assert.equal(tweened.length, 1);
  assert.equal(tweened[0].size, 6);
  assert.ok(Math.abs(tweened[0].points[0].y - 50) < 1e-6);
});

test("extractWaveformPeaks and detectVisemesFromSamples classify silence and loud speech", () => {
  const silence = new Float32Array(1200);
  const loud = new Float32Array(1200).fill(0.4);
  const combined = new Float32Array(2400);
  combined.set(silence, 0);
  combined.set(loud, 1200);

  const peaks = extractWaveformPeaks(combined, 4);
  assert.equal(peaks.length, 4);
  assert.equal(peaks[0], 0);
  assert.ok(peaks[3] > 0.3);

  const visemes = detectVisemesFromSamples(combined, 1200, 1, 2);
  assert.deepEqual(visemes, ["rest", "A"]);
});

test("buildFrameSvg outputs valid SVG markup including strokes and rig", () => {
  const svg = buildFrameSvg(
    {
      layers: [
        {
          visible: true,
          opacity: 1,
          strokes: [{ tool: "line", color: "#202832", size: 4, points: [{ x: 10, y: 20 }, { x: 100, y: 20 }] }],
        },
      ],
      rig: createDefaultRigPose(480, 300),
    },
    960,
    540,
    "#ffffff"
  );
  assert.ok(svg.startsWith("<svg"));
  assert.ok(svg.includes("<line"));
  assert.ok(svg.includes("<circle"));
  assert.ok(svg.endsWith("</svg>"));

  const fadedSvg = buildFrameSvg(
    {
      layers: [
        {
          visible: true,
          opacity: 1,
          strokes: [{ tool: "line", color: "#202832", size: 4, opacity: 0.4, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] }],
        },
      ],
    },
    960,
    540,
    "#ffffff"
  );
  assert.ok(fadedSvg.includes('stroke-opacity="0.40"'));
});

test("clampLoopRange keeps loop in/out bounds valid", () => {
  assert.deepEqual(clampLoopRange(2, 6, 8), { start: 2, end: 6 });
  assert.deepEqual(clampLoopRange(10, 12, 5), { start: 4, end: 4 });
  assert.deepEqual(clampLoopRange(4, 1, 8), { start: 4, end: 4 });
  assert.deepEqual(clampLoopRange(null, null, 4), { start: 0, end: 3 });
});

test("computeMirroredRigPose flips limbs and lean around axisX", () => {
  const pose = createDefaultRigPose(480, 300);
  pose.hipX = 430;
  pose.leanDeg = 12;
  pose.lHandX = 360;
  pose.rHandX = 500;
  const mirrored = computeMirroredRigPose(pose, 480);
  assert.equal(mirrored.hipX, 530);
  assert.equal(mirrored.leanDeg, -12);
  assert.equal(mirrored.lHandX, 460);
  assert.equal(mirrored.rHandX, 600);
});

test("rotatePointAroundPivot and transformStrokePoints rotate and scale around pivot", () => {
  const rotated = rotatePointAroundPivot({ x: 100, y: 0 }, { x: 0, y: 0 }, Math.PI / 2);
  assert.ok(Math.abs(rotated.x) < 1e-6);
  assert.ok(Math.abs(rotated.y - 100) < 1e-6);

  const transformed = transformStrokePoints([{ x: 60, y: 50 }], { x: 50, y: 50 }, 2, 2, Math.PI / 2);
  assert.ok(Math.abs(transformed[0].x - 50) < 1e-6);
  assert.ok(Math.abs(transformed[0].y - 70) < 1e-6);
});

test("computeVelocityPressure tapers fast strokes and thickens slow strokes", () => {
  const slow = computeVelocityPressure(2, 32, 0.5);
  const fast = computeVelocityPressure(60, 16, 0.5);
  assert.ok(slow > fast);
  assert.ok(slow <= 0.85 && fast >= 0.2);
});

test("snapPointToRuler snaps points onto line and ellipse guides", () => {
  const lineSnapped = snapPointToRuler(
    { x: 140, y: 260 },
    { mode: "line", cx: 100, cy: 100, angleDeg: 0, rx: 100, ry: 60 }
  );
  assert.ok(Math.abs(lineSnapped.x - 140) < 1e-6);
  assert.ok(Math.abs(lineSnapped.y - 100) < 1e-6);

  const ellipseSnapped = snapPointToRuler(
    { x: 300, y: 100 },
    { mode: "ellipse", cx: 100, cy: 100, angleDeg: 0, rx: 80, ry: 40 }
  );
  assert.ok(Math.abs(ellipseSnapped.x - 180) < 1e-6);
  assert.ok(Math.abs(ellipseSnapped.y - 100) < 1e-6);
});

test("clampAudioClip and audioSampleTimeForFrame respect offset and trim", () => {
  const clip = clampAudioClip({ durationSec: 4.0, offsetFrames: 6, trimStartSec: 0.5, trimEndSec: 3.0 });
  assert.equal(clip.offsetFrames, 6);
  assert.equal(clip.playableSec, 2.5);

  const frames = Array.from({ length: 24 }, () => ({ duration: 1 }));
  assert.equal(audioSampleTimeForFrame(0, frames, 12, clip), null);
  const t6 = audioSampleTimeForFrame(6, frames, 12, clip);
  assert.ok(t6 !== null && Math.abs(t6 - 0.5) < 1e-6);
  const t18 = audioSampleTimeForFrame(18, frames, 12, clip);
  assert.ok(t18 !== null && Math.abs(t18 - 1.5) < 1e-6);

  const trimEndFrame = audioSampleTimeForFrame(36, frames.concat(frames), 12, clip);
  assert.equal(trimEndFrame, null);
});

test("buildFrameSvg renders text strokes and encodeAnimatedGif creates valid GIF89a bytes", () => {
  const svg = buildFrameSvg(
    {
      layers: [
        {
          visible: true,
          opacity: 1,
          strokes: [{ tool: "text", color: "#112233", fontSize: 32, fontFamily: "serif", text: "SMASH!\nBAM", points: [{ x: 100, y: 120 }] }],
        },
      ],
    },
    960,
    540,
    "#ffffff"
  );
  assert.ok(svg.includes("<text"));
  assert.ok(svg.includes("Georgia, serif"));
  assert.ok(svg.includes("<tspan"));

  const w = 16;
  const h = 16;
  const rgba1 = new Uint8ClampedArray(w * h * 4).fill(255);
  const rgba2 = new Uint8ClampedArray(w * h * 4).fill(0);
  for (let i = 3; i < rgba2.length; i += 4) rgba2[i] = 255;
  const gif = encodeAnimatedGif([
    { width: w, height: h, rgba: rgba1, delayCs: 8 },
    { width: w, height: h, rgba: rgba2, delayCs: 16 },
  ]);
  assert.equal(String.fromCharCode(...gif.slice(0, 6)), "GIF89a");
  assert.equal(gif[gif.length - 1], 0x3b);
});

test("extractMagicWandRegion lifts matching block and clears source alpha", () => {
  const w = 6;
  const h = 6;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 1; y <= 3; y++) {
    for (let x = 2; x <= 4; x++) {
      const idx = (y * w + x) * 4;
      rgba[idx] = 82;
      rgba[idx + 1] = 226;
      rgba[idx + 2] = 190;
      rgba[idx + 3] = 255;
    }
  }
  const wand = extractMagicWandRegion(rgba, w, h, 3, 2, 12);
  assert.ok(wand !== null);
  assert.equal(wand.pixelCount, 9);
  assert.equal(wand.width, 3);
  assert.equal(wand.height, 3);
  assert.equal(wand.cutoutRgba[0], 82);
  assert.equal(wand.cutoutRgba[3], 255);
  assert.equal(wand.clearedSourceRgba[(2 * w + 3) * 4 + 3], 0);
});

test("buildAudioPlaybackSchedule mixes independent offsets, trims, volumes and mute states", () => {
  const schedule = buildAudioPlaybackSchedule(
    [
      {
        id: "voice",
        durationSec: 2,
        offsetFrames: 6,
        trimStartSec: 0.25,
        trimEndSec: 1.25,
        volume: 0.4,
        muted: false,
      },
      {
        id: "music",
        durationSec: 3,
        offsetFrames: -6,
        trimStartSec: 0.5,
        trimEndSec: 2.5,
        volume: 0.8,
        muted: false,
      },
      {
        id: "muted",
        durationSec: 2,
        offsetFrames: 0,
        trimStartSec: 0,
        trimEndSec: 2,
        volume: 1,
        muted: true,
      },
      {
        id: "silent",
        durationSec: 2,
        offsetFrames: 0,
        trimStartSec: 0,
        trimEndSec: 2,
        volume: 0,
        muted: false,
      },
    ],
    12,
    0,
    4
  );

  assert.deepEqual(schedule, [
    {
      trackId: "voice",
      timelineStartSec: 0.5,
      bufferStartSec: 0.25,
      durationSec: 1,
      volume: 0.4,
    },
    {
      trackId: "music",
      timelineStartSec: 0,
      bufferStartSec: 1,
      durationSec: 1.5,
      volume: 0.8,
    },
  ]);
});

test("buildAudioPlaybackSchedule clips segments to a later playback range", () => {
  const schedule = buildAudioPlaybackSchedule(
    [{
      id: "voice",
      durationSec: 4,
      offsetFrames: 6,
      trimStartSec: 0.5,
      trimEndSec: 3,
      volume: 1,
      muted: false,
    }],
    12,
    0.75,
    1.25
  );

  assert.deepEqual(schedule, [{
    trackId: "voice",
    timelineStartSec: 0,
    bufferStartSec: 0.75,
    durationSec: 0.5,
    volume: 1,
  }]);
  assert.deepEqual(buildAudioPlaybackSchedule([], 0, 0, 3), []);
  assert.deepEqual(buildAudioPlaybackSchedule([], 12, 2, 2), []);
});

test("normalizeAudioTracks migrates legacy single audio and clamps multi-track items", () => {
  const migrated = normalizeAudioTracks(undefined, {
    name: "Voiceover.wav",
    durationSec: 5.2,
    offsetFrames: 4,
    trimStartSec: 1,
    trimEndSec: 4,
  });
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].id, "track-1");
  assert.equal(clampAudioClip(migrated[0]).playableSec, 3);

  const multi = normalizeAudioTracks(
    [
      { id: "t1", name: "Voice", durationSec: 3, volume: 0.9, muted: false },
      { id: "t2", name: "SFX", durationSec: 1.5, volume: 1.5, muted: true },
    ],
    null
  );
  assert.equal(multi.length, 2);
  assert.equal(multi[1].volume, 1);
  assert.equal(multi[1].muted, true);
});

test("pointInPolygon uses even-odd containment for lasso polygons", () => {
  const polygon = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
    { x: 0, y: 20 },
  ];
  assert.equal(pointInPolygon({ x: 10, y: 10 }, polygon), true);
  assert.equal(pointInPolygon({ x: 30, y: 10 }, polygon), false);
  assert.equal(pointInPolygon({ x: 10, y: 10 }, []), false);
});

test("strokeInsideLasso selects contained points and preserves bounds-centre fallback", () => {
  const polygon = [
    { x: -5, y: -5 },
    { x: 5, y: -5 },
    { x: 5, y: 5 },
    { x: -5, y: 5 },
  ];
  const contained: StudioStroke = {
    tool: "pencil",
    size: 4,
    points: [{ x: 0, y: 0 }],
  };
  const crossesWithoutContainedEndpoints: StudioStroke = {
    tool: "pencil",
    size: 4,
    points: [{ x: -20, y: 0 }, { x: 20, y: 0 }],
  };
  const outside: StudioStroke = {
    tool: "pencil",
    size: 4,
    points: [{ x: 30, y: 30 }, { x: 40, y: 40 }],
  };

  assert.equal(strokeInsideLasso(contained, polygon), true);
  assert.equal(strokeInsideLasso(crossesWithoutContainedEndpoints, polygon), true);
  assert.equal(strokeInsideLasso(outside, polygon), false);
});

test("distanceToSegment handles projections, endpoints, and zero-length segments", () => {
  assert.equal(distanceToSegment(
    { x: 5, y: 3 },
    { x: 0, y: 0 },
    { x: 10, y: 0 }
  ), 3);
  assert.equal(distanceToSegment(
    { x: 12, y: 0 },
    { x: 0, y: 0 },
    { x: 10, y: 0 }
  ), 2);
  assert.equal(distanceToSegment(
    { x: 3, y: 4 },
    { x: 0, y: 0 },
    { x: 0, y: 0 }
  ), 5);
});

test("hitStroke preserves touch tolerance for points, paths, and shape bounds", () => {
  const path: StudioStroke = {
    tool: "pencil",
    size: 5,
    points: [{ x: 0, y: 0 }, { x: 100, y: 0 }],
  };
  const dot: StudioStroke = {
    tool: "pencil",
    size: 5,
    points: [{ x: 10, y: 10 }],
  };
  const rectangle: StudioStroke = {
    tool: "rectangle",
    size: 5,
    points: [{ x: 10, y: 10 }, { x: 20, y: 20 }],
  };
  const empty: StudioStroke = { tool: "pencil", size: 5, points: [] };

  assert.equal(hitStroke(path, { x: 50, y: 7 }), true);
  assert.equal(hitStroke(path, { x: 50, y: 9 }), false);
  assert.equal(hitStroke(dot, { x: 18, y: 10 }), true);
  assert.equal(hitStroke(dot, { x: 19, y: 10 }), false);
  assert.equal(hitStroke(rectangle, { x: -4, y: 15 }), true);
  assert.equal(hitStroke(rectangle, { x: -5, y: 15 }), false);
  assert.equal(hitStroke(empty, { x: 10, y: 10 }), false);
});

test("findStrokeAt returns the topmost hit and handles missing layers", () => {
  const layer: StrokeHitLayer = {
    strokes: [
      { tool: "pencil", size: 5, points: [{ x: 10, y: 10 }] },
      { tool: "pencil", size: 5, points: [{ x: 10, y: 10 }] },
    ],
  };
  assert.equal(findStrokeAt(layer, { x: 10, y: 10 }), 1);
  assert.equal(findStrokeAt(layer, { x: 100, y: 100 }), -1);
  assert.equal(findStrokeAt(null, { x: 10, y: 10 }), -1);
});

test("selectionBounds combines indexed stroke bounds and handles empty selections", () => {
  const layer: StrokeHitLayer = {
    strokes: [
      {
        tool: "pencil",
        size: 4,
        points: [{ x: 10, y: 20 }, { x: 30, y: 40 }],
      },
      {
        tool: "pencil",
        size: 8,
        points: [{ x: -5, y: 5 }, { x: 5, y: 15 }],
      },
      {
        tool: "pencil",
        size: 4,
        points: [],
      },
    ],
  };

  assert.deepEqual(selectionBounds(layer, [0, 1]), {
    x: -13,
    y: -3,
    w: 49,
    h: 49,
  });
  assert.deepEqual(selectionBounds(layer, [0]), {
    x: 4,
    y: 14,
    w: 32,
    h: 32,
  });
  assert.equal(selectionBounds(layer, [2]), null);
  assert.equal(selectionBounds(layer, []), null);
  assert.equal(selectionBounds(null, [0]), null);
});

test("resolveFontCss formats CSS font stacks deterministically", () => {
  assert.ok(resolveFontCss("mono", "400", 24).startsWith("400 24px"));
  assert.ok(resolveFontCss("serif", "700", 30).includes("Georgia"));
});

