import test from "node:test";
import assert from "node:assert/strict";
import {
  collectAudioAssetReferenceInventory,
} from "./domain/audioAsset";

function project(
  projectId: string,
  audioTracks: Array<{ id: string; assetId?: string }> = [],
  audio: { id: string; assetId?: string } | null = null
) {
  return { project_id: projectId, audioTracks, audio };
}

function snapshot(value: unknown): string {
  return JSON.stringify(value);
}

test("audio inventory includes active project and legacy single-track references", () => {
  const inventory = collectAudioAssetReferenceInventory({
    activeProject: project("active", [
      { id: "track-1", assetId: "audio_one" },
      { id: "track-2", assetId: "audio_two" },
      { id: "track-3", assetId: "audio_one" },
    ], { id: "legacy", assetId: "audio_legacy" }),
  });

  assert.deepEqual(inventory.references, [
    { assetId: "audio_legacy", sources: ["active-project"] },
    { assetId: "audio_one", sources: ["active-project"] },
    { assetId: "audio_two", sources: ["active-project"] },
  ]);
  assert.deepEqual(inventory.unknownSources, []);
});

test("audio inventory checks every library project and both history stacks", () => {
  const inventory = collectAudioAssetReferenceInventory({
    activeProject: project("active", [{ id: "track", assetId: "audio_current" }]),
    libraryProjects: [
      project("library-a", [{ id: "track", assetId: "audio_library_a" }]),
      project("library-b", [{ id: "track", assetId: "audio_library_b" }]),
    ],
    undoSnapshots: [snapshot(project("undo", [{ id: "track", assetId: "audio_undo" }]))],
    redoSnapshots: [snapshot(project("redo", [{ id: "track", assetId: "audio_redo" }]))],
  });

  assert.deepEqual(inventory.references, [
    { assetId: "audio_current", sources: ["active-project"] },
    { assetId: "audio_library_a", sources: ["library-project:library-a"] },
    { assetId: "audio_library_b", sources: ["library-project:library-b"] },
    { assetId: "audio_redo", sources: ["redo-history"] },
    { assetId: "audio_undo", sources: ["undo-history"] },
  ]);
  assert.deepEqual(inventory.unknownSources, []);
});

test("audio inventory reads both the current recovery envelope and legacy recovery JSON", () => {
  const current = collectAudioAssetReferenceInventory({
    localRecoveryRaw: JSON.stringify({
      format: "animeforge.local-recovery",
      version: 1,
      saved_at: "2026-12-11T12:00:00.000Z",
      project: project("recovered", [{ id: "track", assetId: "audio_recovered" }]),
    }),
  });
  const legacy = collectAudioAssetReferenceInventory({
    localRecoveryRaw: snapshot(project("legacy-recovery", [{ id: "track", assetId: "audio_old" }])),
  });

  assert.deepEqual(current.referencedAssetIds, ["audio_recovered"]);
  assert.deepEqual(current.unknownSources, []);
  assert.deepEqual(legacy.referencedAssetIds, ["audio_old"]);
  assert.deepEqual(legacy.unknownSources, []);
});

test("damaged roots and unsupported IDs make the inventory explicitly incomplete", () => {
  const inventory = collectAudioAssetReferenceInventory({
    activeProject: project("active", [{ id: "track", assetId: "../unsafe" }]),
    undoSnapshots: ["{not-json"],
    localRecoveryRaw: "{also-not-json",
    recoveryStatusPresent: true,
  });

  assert.deepEqual(inventory.referencedAssetIds, []);
  assert.deepEqual(inventory.unknownSources, [
    "active-project",
    "local-recovery-damaged",
    "local-recovery-status-has-no-asset-list",
    "undo-history",
  ]);
});

test("unreadable local recovery storage is reported as an unknown root", () => {
  const inventory = collectAudioAssetReferenceInventory({
    localRecoveryReadFailed: true,
  });

  assert.deepEqual(inventory.unknownSources, ["local-recovery-unreadable"]);
});

test("pending import IDs are retained as references until attached or rolled back", () => {
  const inventory = collectAudioAssetReferenceInventory({
    pendingAssetIds: ["audio_pending"],
  });

  assert.deepEqual(inventory.references, [
    { assetId: "audio_pending", sources: ["pending-import"] },
  ]);
});
