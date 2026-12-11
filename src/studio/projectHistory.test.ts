import test from "node:test";
import assert from "node:assert/strict";
import { PROJECT_SCHEMA, PROJECT_VERSION } from "./domain/constants";
import type { StudioProjectDocument } from "./domain/project";
import {
  MAX_PROJECT_HISTORY_ENTRIES,
  collectProjectHistoryReferenceIds,
  createProjectHistorySnapshot,
  hydrateProjectHistorySnapshot,
  recordProjectHistoryChange,
  takeProjectRedoSnapshot,
  takeProjectUndoSnapshot,
  type ProjectHistorySnapshot,
} from "./domain/projectHistory";

function project(name: string): StudioProjectDocument {
  return {
    schema: PROJECT_SCHEMA,
    schema_version: PROJECT_VERSION,
    project_id: "project-history-test",
    name,
    canvas: { width: 960, height: 540, background: "#ffffff" },
    fps: 12,
    groups: [],
    references: [{
      id: "reference-1",
      name: "Pose guide",
      dataUrl: "data:image/jpeg;base64,AA==",
      assetWidth: 1,
      assetHeight: 1,
      x: 4,
      y: 8,
      width: 20,
      height: 20,
      opacity: 0.35,
      visible: true,
      locked: false,
      flipX: false,
    }],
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
  };
}

test("history snapshot omits reference bytes but preserves metadata and project data", () => {
  const snapshot = createProjectHistorySnapshot(project("Snapshot"));
  const parsed = JSON.parse(snapshot);

  assert.equal(parsed.name, "Snapshot");
  assert.equal(parsed.references[0].id, "reference-1");
  assert.equal(parsed.references[0].x, 4);
  assert.equal("dataUrl" in parsed.references[0], false);
  assert.equal(snapshot.includes("data:image/jpeg;base64"), false);
});

test("history hydration restores reference bytes through the asset resolver", () => {
  const snapshot = createProjectHistorySnapshot(project("Hydrate"));
  const hydrated = hydrateProjectHistorySnapshot(
    snapshot,
    (id) => id === "reference-1" ? "data:image/jpeg;base64,RESTORED" : undefined
  ) as StudioProjectDocument;

  assert.equal(hydrated.name, "Hydrate");
  assert.equal(hydrated.references[0].x, 4);
  assert.equal(hydrated.references[0].dataUrl, "data:image/jpeg;base64,RESTORED");
});

test("history hydration reports a missing reference asset explicitly", () => {
  const snapshot = createProjectHistorySnapshot(project("Missing asset"));
  assert.throws(
    () => hydrateProjectHistorySnapshot(snapshot, () => undefined),
    /Reference image asset reference-1 is unavailable in undo history/
  );
});

test("reference asset retention includes current and undo/redo snapshots only", () => {
  const current = project("Current");
  current.references = [{ ...current.references[0], id: "reference-current" }];
  const undo = createProjectHistorySnapshot(project("Undo"));
  const redoProject = project("Redo");
  redoProject.references = [{ ...redoProject.references[0], id: "reference-redo" }];
  const redo = createProjectHistorySnapshot(redoProject);
  const malformed = "{not-json";

  const ids = collectProjectHistoryReferenceIds(current, [
    undo,
    redo,
    malformed as ProjectHistorySnapshot,
  ]);

  assert.deepEqual([...ids].sort(), [
    "reference-1",
    "reference-current",
    "reference-redo",
  ]);
});

test("recording a history change enforces the undo limit and clears redo", () => {
  assert.equal(MAX_PROJECT_HISTORY_ENTRIES, 40);
  const undo: ProjectHistorySnapshot[] = [];
  const redo = [createProjectHistorySnapshot(project("Redo"))];

  recordProjectHistoryChange(undo, redo, createProjectHistorySnapshot(project("First")), 2);
  recordProjectHistoryChange(undo, redo, createProjectHistorySnapshot(project("Second")), 2);
  recordProjectHistoryChange(undo, redo, createProjectHistorySnapshot(project("Third")), 2);

  assert.equal(undo.length, 2);
  assert.equal(JSON.parse(undo[0]).name, "Second");
  assert.equal(JSON.parse(undo[1]).name, "Third");
  assert.deepEqual(redo, []);
});

test("undo and redo move snapshots between stacks without losing the current state", () => {
  const undo = [
    createProjectHistorySnapshot(project("Before edit")),
    createProjectHistorySnapshot(project("Edited")),
  ];
  const redo: ProjectHistorySnapshot[] = [];
  const current = createProjectHistorySnapshot(project("Latest"));

  const stateToUndo = takeProjectUndoSnapshot(undo, redo, current);
  assert.equal(stateToUndo && JSON.parse(stateToUndo).name, "Edited");
  assert.equal(undo.length, 1);
  assert.equal(redo.length, 1);
  assert.equal(JSON.parse(redo[0]).name, "Latest");

  const stateToRedo = takeProjectRedoSnapshot(undo, redo, stateToUndo!);
  assert.equal(stateToRedo && JSON.parse(stateToRedo).name, "Latest");
  assert.equal(undo.length, 2);
  assert.equal(JSON.parse(undo[1]).name, "Edited");
  assert.equal(redo.length, 0);
});

test("failed undo validation leaves both history stacks unchanged", () => {
  const undo = [createProjectHistorySnapshot(project("Damaged undo"))];
  const redo = [createProjectHistorySnapshot(project("Existing redo"))];
  const current = createProjectHistorySnapshot(project("Current"));
  const beforeUndo = [...undo];
  const beforeRedo = [...redo];

  assert.throws(
    () => takeProjectUndoSnapshot(undo, redo, current, () => {
      throw new Error("Reference image asset is unavailable");
    }),
    /Reference image asset is unavailable/
  );
  assert.deepEqual(undo, beforeUndo);
  assert.deepEqual(redo, beforeRedo);
});

test("failed redo validation leaves both history stacks unchanged", () => {
  const undo = [createProjectHistorySnapshot(project("Existing undo"))];
  const redo = [createProjectHistorySnapshot(project("Damaged redo"))];
  const current = createProjectHistorySnapshot(project("Current"));
  const beforeUndo = [...undo];
  const beforeRedo = [...redo];

  assert.throws(
    () => takeProjectRedoSnapshot(undo, redo, current, () => {
      throw new Error("Reference image asset is unavailable");
    }),
    /Reference image asset is unavailable/
  );
  assert.deepEqual(undo, beforeUndo);
  assert.deepEqual(redo, beforeRedo);
});

test("undo and redo return null without mutating empty stacks", () => {
  const undo: ProjectHistorySnapshot[] = [];
  const redo: ProjectHistorySnapshot[] = [];
  const current = createProjectHistorySnapshot(project("Current"));

  assert.equal(takeProjectUndoSnapshot(undo, redo, current), null);
  assert.equal(takeProjectRedoSnapshot(undo, redo, current), null);
  assert.deepEqual(undo, []);
  assert.deepEqual(redo, []);
});

test("history hydration rejects malformed reference metadata instead of crashing unpredictably", () => {
  assert.throws(
    () => hydrateProjectHistorySnapshot(
      '{"references":{"id":"reference-1"}}' as ProjectHistorySnapshot,
      () => "data:image/jpeg;base64,RESTORED"
    ),
    /reference metadata is invalid/
  );
  assert.throws(
    () => hydrateProjectHistorySnapshot(
      '{"references":[null]}' as ProjectHistorySnapshot,
      () => "data:image/jpeg;base64,RESTORED"
    ),
    /invalid reference metadata/
  );
  assert.throws(
    () => hydrateProjectHistorySnapshot(
      '{"references":[{"id":" "}]}' as ProjectHistorySnapshot,
      () => "data:image/jpeg;base64,RESTORED"
    ),
    /invalid ID/
  );
});

test("reference retention skips malformed current and historical reference entries", () => {
  const current = project("Current");
  (current as unknown as { references: unknown }).references = [null, {}, { id: 42 }, { id: " reference-current " }];
  const malformedObject = '{"references":{"id":"not-an-array"}}' as ProjectHistorySnapshot;
  const malformedEntries = '{"references":[null,{},{"id":false},{"id":"reference-history"}]}' as ProjectHistorySnapshot;

  const ids = collectProjectHistoryReferenceIds(
    current as Pick<StudioProjectDocument, "references">,
    [malformedObject, malformedEntries, "{broken" as ProjectHistorySnapshot]
  );

  assert.deepEqual([...ids].sort(), ["reference-current", "reference-history"]);
});
