import test from "node:test";
import assert from "node:assert/strict";
import {
  summarizeLibraryProjectRecord,
  type LibraryProjectRecord,
} from "./domain/projectLibrary";

function validRecord(): LibraryProjectRecord {
  return {
    schema: "animeforge.drawing-project",
    schema_version: 1,
    project_id: "project-library-1",
    name: "My Animation",
    canvas: { width: 1280, height: 720, background: "#ffffff" },
    fps: 24,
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
        strokes: [],
      }],
    }],
    updated_at: "2026-12-11T12:00:00.000Z",
  };
}

test("library summary exposes stable metadata from a full project record", () => {
  const result = summarizeLibraryProjectRecord(validRecord());

  assert.deepEqual(result, {
    project_id: "project-library-1",
    name: "My Animation",
    updated_at: "2026-12-11T12:00:00.000Z",
    frameCount: 1,
    width: 1280,
    height: 720,
  });
});

test("library summary applies safe defaults to missing optional metadata", () => {
  const record = validRecord();
  delete record.name;
  delete record.updated_at;
  const summary = summarizeLibraryProjectRecord(record);

  assert.deepEqual(summary, {
    project_id: "project-library-1",
    name: "Untitled animation",
    updated_at: "",
    frameCount: 1,
    width: 1280,
    height: 720,
  });
});

test("library summary keeps the historical one-frame fallback when frames are missing", () => {
  const record = validRecord() as LibraryProjectRecord & { frames: unknown };
  (record as unknown as { frames: unknown }).frames = null;

  assert.equal(summarizeLibraryProjectRecord(record)?.frameCount, 1);
});

test("library summary uses safe canvas defaults for malformed dimensions", () => {
  const record = validRecord() as LibraryProjectRecord & {
    canvas: { width: number; height: number; background?: string };
  };
  (record.canvas as unknown as { width: unknown }).width = Number.NaN;
  (record.canvas as unknown as { height: unknown }).height = 99999;

  const summary = summarizeLibraryProjectRecord(record);

  assert.equal(summary?.width, 960);
  assert.equal(summary?.height, 540);
});

test("library summary rejects missing, empty, oversized and non-string project keys", () => {
  assert.equal(summarizeLibraryProjectRecord(null), null);
  assert.equal(summarizeLibraryProjectRecord([]), null);
  assert.equal(summarizeLibraryProjectRecord({ name: "No key" }), null);
  assert.equal(summarizeLibraryProjectRecord({ project_id: "", frames: [] }), null);
  assert.equal(summarizeLibraryProjectRecord({ project_id: "x".repeat(129) }), null);
  assert.equal(summarizeLibraryProjectRecord({ project_id: 123 }), null);
});

test("library summary ignores invalid timestamps rather than rendering Invalid Date", () => {
  const record = validRecord();
  record.updated_at = "not-a-date";

  assert.equal(summarizeLibraryProjectRecord(record)?.updated_at, "");
});
