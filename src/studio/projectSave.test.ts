import test from "node:test";
import assert from "node:assert/strict";
import type { StudioProjectDocument } from "./domain/project";
import {
  createProjectSaveSnapshot,
  isProjectSaveCurrent,
  isProjectSaveSessionCurrent,
} from "./domain/projectSave";

function project(name: string): StudioProjectDocument {
  return {
    project_id: "save-project",
    name,
    nested: { value: 1 },
  } as unknown as StudioProjectDocument;
}

test("save snapshot is detached from subsequent live project edits", () => {
  const live = project("Before save");
  const snapshot = createProjectSaveSnapshot(live, 4, 2);

  live.name = "Edited during packaging";
  (live as unknown as { nested: { value: number } }).nested.value = 2;

  assert.equal(snapshot.project.name, "Before save");
  assert.equal(snapshot.projectName, "Before save");
  assert.equal((snapshot.project as unknown as { nested: { value: number } }).nested.value, 1);
});

test("save is current only for the same unchanged project session", () => {
  const snapshot = createProjectSaveSnapshot(project("Animation"), 4, 2);

  assert.equal(isProjectSaveCurrent(snapshot, "save-project", 4, 2), true);
  assert.equal(isProjectSaveCurrent(snapshot, "save-project", 5, 2), false);
  assert.equal(isProjectSaveCurrent(snapshot, "another-project", 4, 2), false);
  assert.equal(isProjectSaveCurrent(snapshot, "save-project", 4, 3), false);
});

test("save session check distinguishes edits from switching projects", () => {
  const snapshot = createProjectSaveSnapshot(project("Animation"), 4, 2);

  assert.equal(isProjectSaveSessionCurrent(snapshot, "save-project", 2), true);
  assert.equal(isProjectSaveSessionCurrent(snapshot, "save-project", 3), false);
  assert.equal(isProjectSaveSessionCurrent(snapshot, "another-project", 2), false);
});
