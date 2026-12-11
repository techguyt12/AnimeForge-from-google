import test from "node:test";
import assert from "node:assert/strict";
import {
  STORY_SCENE_STARTERS,
  clampRadialPosition,
  computeAspectPreviewBox,
  formatFrameCountLabel,
  formatProjectSummary,
  hexToHsv,
  hexToRgba,
  hsvToHex,
  hsvToRgb,
  matchesSettingQuery,
  resolveRadialSelection,
  rgbToHex,
} from "./uiHelpers";

test("formatFrameCountLabel handles singular and plural counts", () => {
  assert.equal(formatFrameCountLabel(1), "1 frame");
  assert.equal(formatFrameCountLabel(0), "0 frames");
  assert.equal(formatFrameCountLabel(12), "12 frames");
});

test("formatProjectSummary builds clean typographic metadata strings", () => {
  assert.equal(formatProjectSummary(1, 960, 540, 12), "1 frame · 960×540 · 12 FPS");
  assert.equal(formatProjectSummary(8, 720, 1280), "8 frames · 720×1280");
});

test("computeAspectPreviewBox preserves landscape, portrait, and square proportions", () => {
  const wide = computeAspectPreviewBox(1920, 1080, 28);
  assert.equal(wide.width, 28);
  assert.equal(wide.height, 16);

  const tall = computeAspectPreviewBox(720, 1280, 28);
  assert.equal(tall.width, 16);
  assert.equal(tall.height, 28);

  const square = computeAspectPreviewBox(1080, 1080, 24);
  assert.deepEqual(square, { width: 24, height: 24 });
});

test("HSV and Hex conversions round-trip primaries cleanly", () => {
  assert.deepEqual(hsvToRgb(0, 1, 1), [255, 0, 0]);
  assert.deepEqual(hsvToRgb(120, 1, 1), [0, 255, 0]);
  assert.deepEqual(hsvToRgb(240, 1, 1), [0, 0, 255]);
  assert.equal(hsvToHex(168, 0.64, 0.89), "#52e3c6");

  const roundTrip = hexToHsv("#52e2be");
  assert.ok(Math.abs(roundTrip.h - 165) < 2);
  assert.ok(roundTrip.s > 0.6 && roundTrip.v > 0.85);
});

test("rgbToHex rounds and clamps channel values", () => {
  assert.equal(rgbToHex(12.7, 126.5, 300), "#0d7fff");
  assert.equal(rgbToHex(-8, 128, 255), "#0080ff");
});

test("hexToRgba converts colours and preserves safe fallbacks", () => {
  assert.deepEqual(hexToRgba("#a1B2c3"), [161, 178, 195, 255]);
  assert.deepEqual(hexToRgba(""), [32, 40, 50, 255]);
  assert.deepEqual(hexToRgba("#GG0000"), [0, 0, 0, 255]);
});

test("matchesSettingQuery supports multi-word filtering", () => {
  const item = { category: "Theme & Display", label: "Pure White Canvas", keywords: "paper inspection stage" };
  assert.equal(matchesSettingQuery(item, ""), true);
  assert.equal(matchesSettingQuery(item, "white paper"), true);
  assert.equal(matchesSettingQuery(item, "audio"), false);
});

test("resolveRadialSelection maps brush presets cleanly to pencil tool + preset", () => {
  assert.deepEqual(resolveRadialSelection("ink"), { tool: "pencil", preset: "ink" });
  assert.deepEqual(resolveRadialSelection("marker"), { tool: "pencil", preset: "marker" });
  assert.deepEqual(resolveRadialSelection("eraser"), { tool: "eraser" });
  assert.deepEqual(resolveRadialSelection("pencil", "charcoal"), { tool: "pencil", preset: "charcoal" });
});

test("STORY_SCENE_STARTERS provides editable non-empty prompts", () => {
  assert.ok(STORY_SCENE_STARTERS.length >= 4);
  for (const starter of STORY_SCENE_STARTERS) {
    assert.ok(starter.label.length > 0);
    assert.ok(starter.prompt.length > 30);
  }
});

test("clampRadialPosition keeps popup palette within viewport edges", () => {
  assert.deepEqual(clampRadialPosition(20, 20, 1440, 900, 140, 160, 10), {
    left: 150,
    top: 170,
  });
  assert.deepEqual(clampRadialPosition(1430, 895, 1440, 900, 140, 160, 10), {
    left: 1290,
    top: 730,
  });
  assert.deepEqual(clampRadialPosition(700, 420, 1440, 900, 140, 160, 10), {
    left: 700,
    top: 420,
  });
});
