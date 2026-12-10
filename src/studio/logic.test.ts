import test from "node:test";
import assert from "node:assert/strict";
import {
  constrainShapePoint,
  fileSafeName,
  stabilizePoints,
  strokeBounds,
  zipCrc32,
} from "./logic";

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

test("stabilizePoints leaves short or zero-strength strokes unchanged", () => {
  const input = [
    { x: 4, y: 8, pressure: 0.4 },
    { x: 12, y: 16, pressure: 0.6 },
  ];
  assert.deepEqual(stabilizePoints(input, 0.6), input);
  assert.deepEqual(stabilizePoints([...input, { x: 20, y: 24, pressure: 0.5 }], 0), [
    ...input,
    { x: 20, y: 24, pressure: 0.5 },
  ]);
});

test("constrainShapePoint snaps rectangles to squares when Shift is held", () => {
  const constrained = constrainShapePoint(
    "rectangle",
    { x: 100, y: 100 },
    { x: 180, y: 130 },
    true
  );
  assert.equal(constrained.x, 180);
  assert.equal(constrained.y, 180);
});

test("constrainShapePoint snaps lines to 45-degree increments when Shift is held", () => {
  const constrained = constrainShapePoint(
    "line",
    { x: 100, y: 100 },
    { x: 200, y: 110 },
    true
  );
  assert.ok(Math.abs(constrained.y - 100) < 1e-6);
  assert.ok(constrained.x > 200);
});

test("strokeBounds computes padded bounding boxes", () => {
  const box = strokeBounds({
    size: 10,
    points: [
      { x: 20, y: 30 },
      { x: 60, y: 90 },
    ],
  });
  assert.deepEqual(box, { x: 11, y: 21, w: 58, h: 78 });
  assert.equal(strokeBounds({ size: 5, points: [] }), null);
});

test("fileSafeName normalizes project names for downloads", () => {
  assert.equal(fileSafeName("Bouncing Ball · v1!"), "bouncing-ball-v1");
  assert.equal(fileSafeName("   "), "animeforge-project");
});

test("zipCrc32 matches standard IEEE CRC-32 test vector", () => {
  const bytes = new TextEncoder().encode("123456789");
  assert.equal(zipCrc32(bytes), 0xcbf43926);
});
