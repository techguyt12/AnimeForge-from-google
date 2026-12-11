export interface AudioAssetRecord {
  assetId: string;
  name: string;
  mimeType: string;
  size: number;
  sha256: string;
  createdAt: string;
  updatedAt: string;
  blob: Blob;
}

export interface NewAudioAsset extends AudioAssetRecord {}

export const MAX_AUDIO_ASSET_BYTES = 64 * 1024 * 1024;

const ASSET_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const MIME_TYPE_ESSENCE_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/i;
const MIME_PARAMETER_PATTERN = /^\s*[a-z0-9][a-z0-9!#$&^_.+-]*\s*=\s*(?:"[^"\r\n]*"|[^;\s"=][^;\r\n]*)\s*$/i;

function isValidMimeType(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 256) return false;
  const [essence, ...parameters] = value.split(";");
  return MIME_TYPE_ESSENCE_PATTERN.test(essence.trim()) &&
    parameters.every((parameter) => MIME_PARAMETER_PATTERN.test(parameter));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidTimestamp(value: unknown): value is string {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= 64 &&
    Number.isFinite(Date.parse(value));
}

/**
 * Parse an untrusted IndexedDB value into the exact audio-asset shape used by
 * Studio. IndexedDB contents can outlive app versions and may be malformed by
 * interrupted writes, manual edits, or browser storage corruption.
 *
 * This validates record metadata and Blob size without reading Blob contents.
 * The SHA-256 content check remains in the audio restore path.
 */
export function parseAudioAssetRecord(value: unknown): AudioAssetRecord | null {
  if (!isRecord(value)) return null;

  const {
    assetId,
    name,
    mimeType,
    size,
    sha256,
    createdAt,
    updatedAt,
    blob,
  } = value;

  if (typeof assetId !== "string" || !ASSET_ID_PATTERN.test(assetId)) return null;
  if (typeof name !== "string" || name.length > 180) return null;
  const normalizedName = name.trim() ? name : "audio";
  if (!isValidMimeType(mimeType)) return null;
  if (
    typeof size !== "number" ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > MAX_AUDIO_ASSET_BYTES
  ) {
    return null;
  }
  if (typeof sha256 !== "string" || !SHA256_PATTERN.test(sha256)) return null;
  if (!isValidTimestamp(createdAt) || !isValidTimestamp(updatedAt)) return null;
  if (typeof Blob === "undefined" || !(blob instanceof Blob) || blob.size !== size) return null;

  // Return a fresh, explicitly shaped record rather than exposing arbitrary
  // additional properties from the untrusted stored value.
  return {
    assetId,
    name: normalizedName,
    mimeType,
    size,
    sha256,
    createdAt,
    updatedAt,
    blob,
  };
}


export type AudioAssetReferenceSource =
  | "active-project"
  | "undo-history"
  | "redo-history"
  | "library-project"
  | "local-recovery"
  | "pending-import";

export interface AudioAssetReferenceAuditInput {
  activeProject?: unknown;
  libraryProjects?: readonly unknown[];
  undoSnapshots?: readonly string[];
  redoSnapshots?: readonly string[];
  localRecoveryRaw?: string | null;
  localRecoveryReadFailed?: boolean;
  recoveryStatusPresent?: boolean;
  pendingAssetIds?: readonly string[];
}

export interface AudioAssetReference {
  assetId: string;
  sources: string[];
}

export interface AudioAssetReferenceInventory {
  references: AudioAssetReference[];
  referencedAssetIds: string[];
  unknownSources: string[];
}

/**
 * Collect durable and in-memory project roots that can still require audio.
 *
 * This is deliberately an inventory only. It does not authorize deletion:
 * callers must also account for other browser tabs and imports whose asset has
 * been persisted but not yet attached to a project.
 */
export function collectAudioAssetReferenceInventory(
  input: AudioAssetReferenceAuditInput = {}
): AudioAssetReferenceInventory {
  const references = new Map<string, Set<string>>();
  const unknownSources = new Set<string>();

  const addTrack = (value: unknown, source: string): void => {
    if (!isRecord(value)) {
      unknownSources.add(source);
      return;
    }

    const assetId = value.assetId;
    if (assetId === undefined || assetId === null || assetId === "") return;
    if (typeof assetId !== "string" || !ASSET_ID_PATTERN.test(assetId)) {
      unknownSources.add(source);
      return;
    }

    let sources = references.get(assetId);
    if (!sources) {
      sources = new Set<string>();
      references.set(assetId, sources);
    }
    sources.add(source);
  };

  const addProject = (value: unknown, source: string): void => {
    if (value === null || value === undefined) return;
    if (!isRecord(value)) {
      unknownSources.add(source);
      return;
    }

    if (value.audioTracks !== undefined && value.audioTracks !== null) {
      if (!Array.isArray(value.audioTracks)) {
        unknownSources.add(source);
      } else {
        for (const track of value.audioTracks) addTrack(track, source);
      }
    }

    // Keep the legacy single-track field as a separate root. Older project
    // versions and partially migrated records can still use it.
    if (value.audio !== undefined && value.audio !== null) {
      addTrack(value.audio, source);
    }
  };

  addProject(input.activeProject, "active-project");

  for (let index = 0; index < (input.libraryProjects || []).length; index++) {
    const value = input.libraryProjects![index];
    const projectId = isRecord(value) && typeof value.project_id === "string"
      ? value.project_id
      : String(index + 1);
    addProject(value, `library-project:${projectId}`);
  }

  const addSnapshots = (
    snapshots: readonly string[] | undefined,
    source: "undo-history" | "redo-history"
  ): void => {
    for (const raw of snapshots || []) {
      try {
        addProject(JSON.parse(raw), source);
      } catch {
        // A damaged history item makes the scan incomplete. Do not assume any
        // asset absent from the remaining snapshots is safe to remove.
        unknownSources.add(source);
      }
    }
  };
  addSnapshots(input.undoSnapshots, "undo-history");
  addSnapshots(input.redoSnapshots, "redo-history");

  if (input.localRecoveryReadFailed) {
    unknownSources.add("local-recovery-unreadable");
  } else if (input.localRecoveryRaw !== undefined && input.localRecoveryRaw !== null) {
    try {
      const parsed: unknown = JSON.parse(input.localRecoveryRaw);
      if (
        isRecord(parsed) &&
        parsed.format === "animeforge.local-recovery"
      ) {
        if (parsed.version !== 1 || parsed.project === undefined) {
          unknownSources.add("local-recovery-unsupported-envelope");
        } else {
          addProject(parsed.project, "local-recovery");
        }
      } else {
        // Legacy recovery stored the project document directly as JSON.
        addProject(parsed, "local-recovery");
      }
    } catch {
      unknownSources.add("local-recovery-damaged");
    }
  }

  if (input.recoveryStatusPresent) {
    // The status marker records project identity and size, not audio asset IDs.
    // Keep this as an uncertainty signal rather than treating it as a reference.
    unknownSources.add("local-recovery-status-has-no-asset-list");
  }

  for (const assetId of input.pendingAssetIds || []) {
    if (typeof assetId !== "string" || !ASSET_ID_PATTERN.test(assetId)) {
      unknownSources.add("pending-import");
      continue;
    }
    let sources = references.get(assetId);
    if (!sources) {
      sources = new Set<string>();
      references.set(assetId, sources);
    }
    sources.add("pending-import");
  }

  const orderedReferences = [...references.entries()]
    .map(([assetId, sources]) => ({ assetId, sources: [...sources].sort() }))
    .sort((a, b) => a.assetId.localeCompare(b.assetId));

  return {
    references: orderedReferences,
    referencedAssetIds: orderedReferences.map((item) => item.assetId),
    unknownSources: [...unknownSources].sort(),
  };
}
