import test from "node:test";
import assert from "node:assert/strict";
import {
  WORKSPACE_PRESETS,
  buildContextualInspectorSummary,
  resolveWorkspacePreset,
} from "./workspace";

test("resolveWorkspacePreset maps default and unknown names to Animation preset", () => {
  assert.equal(resolveWorkspacePreset("default").id, "animation");
  assert.equal(resolveWorkspacePreset("").id, "animation");
  assert.equal(resolveWorkspacePreset("nonexistent").id, "animation");
  assert.equal(resolveWorkspacePreset(null).id, "animation");
  assert.deepEqual(resolveWorkspacePreset("animation").expandedSceneSections, ["frame"]);
});

test("resolveWorkspacePreset finds each named preset cleanly", () => {
  for (const preset of WORKSPACE_PRESETS) {
    const resolved = resolveWorkspacePreset(preset.id);
    assert.equal(resolved.id, preset.id);
    assert.ok(resolved.expandedSceneSections.length > 0);
  }
  assert.equal(resolveWorkspacePreset("rigging").preferredTool, "rig");
  assert.equal(resolveWorkspacePreset("audio").audioStripOpen, true);
  assert.equal(resolveWorkspacePreset("storyboarding").xsheetOpen, true);
  assert.equal(resolveWorkspacePreset("focus").focusMode, true);
});

test("buildContextualInspectorSummary adapts to selection, rig, reference and audio context", () => {
  const sel = buildContextualInspectorSummary({
    activeTool: "select",
    selectedStrokeCount: 3,
    hasRigOnFrame: false,
    hasCameraKeyOnFrame: false,
    audioTrackCount: 0,
    referenceCount: 0,
    frameNumber: 2,
    frameCount: 8,
    activeLayerName: "Character",
  });
  assert.equal(sel.badge, "3 selected");
  assert.ok(sel.detail.includes("Character"));
  assert.equal(
    sel.actions.some((a) => a.id === "duplicate-selection"),
    true
  );

  const rig = buildContextualInspectorSummary({
    activeTool: "rig",
    selectedStrokeCount: 0,
    hasRigOnFrame: true,
    hasCameraKeyOnFrame: false,
    audioTrackCount: 0,
    referenceCount: 0,
    frameNumber: 1,
    frameCount: 8,
    activeLayerName: "Rig",
  });
  assert.equal(rig.badge, "2D IK Rig");
  assert.ok(rig.detail.includes("Rig active"));
  assert.equal(rig.actions[0]?.label, "Disable Rig");

  const brushWithAudio = buildContextualInspectorSummary({
    activeTool: "pencil",
    selectedStrokeCount: 0,
    hasRigOnFrame: false,
    hasCameraKeyOnFrame: true,
    audioTrackCount: 2,
    referenceCount: 1,
    frameNumber: 4,
    frameCount: 8,
    activeLayerName: "Ink",
  });
  assert.equal(brushWithAudio.badge, "Brush");
  assert.ok(brushWithAudio.detail.includes("Cam Key"));
  assert.ok(brushWithAudio.detail.includes("2 audio"));
});
