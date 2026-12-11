import test from "node:test";
import assert from "node:assert/strict";
import { PROJECT_SCHEMA, PROJECT_VERSION } from "./domain/constants";
import type { StudioProjectDocument } from "./domain/project";
import {
  RECOVERY_FORMAT,
  RECOVERY_KEY,
  RECOVERY_LIMIT_CHARS,
  RECOVERY_STATUS_KEY,
  createRecoveryStatusRecord,
  parseLocalRecovery,
  parseRecoveryStatusRecord,
  serializeLocalRecovery,
} from "./domain/projectRecovery";

function project(): StudioProjectDocument {
  return {
    schema: PROJECT_SCHEMA,
    schema_version: PROJECT_VERSION,
    project_id: "project-recovery-test",
    name: "Recovery fixture",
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
        strokes: [],
      }],
    }],
    created_at: "2026-12-11T10:00:00.000Z",
    updated_at: "2026-12-11T11:00:00.000Z",
  };
}

test("recovery storage keys, format and character budget remain unchanged", () => {
  assert.equal(RECOVERY_KEY, "animeforge.drawing-project.recovery.v1");
  assert.equal(RECOVERY_STATUS_KEY, "animeforge.drawing-project.recovery-status.v1");
  assert.equal(RECOVERY_FORMAT, "animeforge.local-recovery");
  assert.equal(RECOVERY_LIMIT_CHARS, 1.5 * 1024 * 1024);
});

test("current recovery envelope serializes and parses with its project and timestamp", () => {
  const savedAt = "2026-12-11T12:34:56.000Z";
  const raw = serializeLocalRecovery(project(), savedAt);
  const parsed = parseLocalRecovery(raw);

  assert.equal(parsed.legacy, false);
  assert.equal(parsed.saved_at, savedAt);
  assert.equal((parsed.project as StudioProjectDocument).project_id, "project-recovery-test");
  assert.equal(JSON.parse(raw).format, RECOVERY_FORMAT);
  assert.equal(JSON.parse(raw).version, 1);
});

test("legacy raw project recovery remains readable", () => {
  const legacyProject = project();
  const parsed = parseLocalRecovery(JSON.stringify(legacyProject));

  assert.equal(parsed.legacy, true);
  assert.equal(parsed.saved_at, legacyProject.updated_at);
  assert.deepEqual(parsed.project, legacyProject);
});

test("malformed recovery JSON still throws so the caller can discard the damaged backup", () => {
  assert.throws(() => parseLocalRecovery("{not-json"), SyntaxError);
});

test("oversized recovery status preserves the existing project identity and warning details", () => {
  const source = project();
  const record = createRecoveryStatusRecord(
    source,
    "2026-12-11T12:34:56.000Z",
    2_000_000
  );

  assert.deepEqual(record, {
    format: "animeforge.recovery-status",
    version: 1,
    state: "too_large",
    project_id: "project-recovery-test",
    project_name: "Recovery fixture",
    updated_at: source.updated_at,
    attempted_at: "2026-12-11T12:34:56.000Z",
    characters: 2_000_000,
  });
  assert.deepEqual(parseRecoveryStatusRecord(JSON.stringify(record)), record);
});

test("recovery status parser ignores absent, damaged and unsupported status records", () => {
  assert.equal(parseRecoveryStatusRecord(null), null);
  assert.equal(parseRecoveryStatusRecord("{not-json"), null);
  assert.equal(parseRecoveryStatusRecord(JSON.stringify({ format: RECOVERY_FORMAT, version: 1 })), null);
  assert.equal(parseRecoveryStatusRecord(JSON.stringify({
    format: "animeforge.recovery-status",
    version: 2,
    state: "too_large",
  })), null);
});
