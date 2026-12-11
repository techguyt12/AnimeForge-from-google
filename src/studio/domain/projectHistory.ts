import type { StudioProjectDocument } from "./project";

declare const projectHistorySnapshotBrand: unique symbol;

/** Serialized, compact undo/redo state. Reference image bytes live separately. */
export type ProjectHistorySnapshot = string & {
  readonly [projectHistorySnapshotBrand]: "ProjectHistorySnapshot";
};

export const MAX_PROJECT_HISTORY_ENTRIES = 40;

function addReferenceIds(value: unknown, target: Set<string>): void {
  if (!Array.isArray(value)) return;
  for (const reference of value) {
    if (!reference || typeof reference !== "object") continue;
    const id = (reference as { id?: unknown }).id;
    if (typeof id === "string" && id.trim()) target.add(id.trim());
  }
}

/**
 * Capture the project's current state in the same JSON-safe form used by the
 * Studio's undo/redo stack. Large reference-image data URLs are intentionally
 * excluded and resolved from the in-memory asset store on restore.
 */
export function createProjectHistorySnapshot(
  project: StudioProjectDocument
): ProjectHistorySnapshot {
  const copy = JSON.parse(JSON.stringify(project)) as StudioProjectDocument;
  const snapshot = {
    ...copy,
    references: (copy.references || []).map(({ dataUrl: _dataUrl, ...metadata }) => metadata),
  };

  return JSON.stringify(snapshot) as ProjectHistorySnapshot;
}

/**
 * Reattach reference bytes to a serialized history state. Returning unknown is
 * deliberate: callers must still normalize this historical input before using
 * it as a live StudioProjectDocument.
 */
export function hydrateProjectHistorySnapshot(
  raw: ProjectHistorySnapshot,
  resolveReferenceAsset: (referenceId: string) => string | undefined
): unknown {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Undo history snapshot is invalid.");
  }

  const data = parsed as Record<string, unknown>;
  const references = data.references === undefined ? [] : data.references;
  if (!Array.isArray(references)) {
    throw new Error("Undo history reference metadata is invalid.");
  }

  data.references = references.map((reference) => {
    if (!reference || typeof reference !== "object" || Array.isArray(reference)) {
      throw new Error("Undo history contains invalid reference metadata.");
    }
    const metadata = reference as Record<string, unknown>;
    const referenceId = metadata.id;
    if (typeof referenceId !== "string" || !referenceId.trim()) {
      throw new Error("Undo history contains a reference with an invalid ID.");
    }
    const dataUrl = resolveReferenceAsset(referenceId);
    if (typeof dataUrl !== "string" || !dataUrl) {
      throw new Error(`Reference image asset ${referenceId} is unavailable in undo history.`);
    }
    return { ...metadata, dataUrl };
  });

  return data;
}

/** Collect asset IDs referenced by the live project and retained history. */
export function collectProjectHistoryReferenceIds(
  project: Pick<StudioProjectDocument, "references">,
  snapshots: readonly ProjectHistorySnapshot[]
): Set<string> {
  const wanted = new Set<string>();
  addReferenceIds(project.references, wanted);

  for (const raw of snapshots) {
    try {
      const state: unknown = JSON.parse(raw);
      if (!state || typeof state !== "object" || Array.isArray(state)) continue;
      addReferenceIds((state as Record<string, unknown>).references, wanted);
    } catch {
      // A damaged history entry must not prevent the remaining assets being kept.
    }
  }

  return wanted;
}

/** Record a completed edit, cap undo history, and invalidate the redo branch. */
export function recordProjectHistoryChange(
  undo: ProjectHistorySnapshot[],
  redo: ProjectHistorySnapshot[],
  snapshot: ProjectHistorySnapshot,
  maxEntries = MAX_PROJECT_HISTORY_ENTRIES
): void {
  undo.push(snapshot);
  if (undo.length > maxEntries) undo.shift();
  redo.length = 0;
}

/** Move one state from undo to redo and return the state to restore. */
export function takeProjectUndoSnapshot(
  undo: ProjectHistorySnapshot[],
  redo: ProjectHistorySnapshot[],
  current: ProjectHistorySnapshot,
  validateSnapshot?: (snapshot: ProjectHistorySnapshot) => void
): ProjectHistorySnapshot | null {
  const previous = undo[undo.length - 1];
  if (previous === undefined) return null;
  // Validate before changing either stack so a damaged history entry remains
  // available for diagnosis/recovery instead of being silently consumed.
  validateSnapshot?.(previous);
  undo.pop();
  redo.push(current);
  return previous;
}

/** Move one state from redo to undo and return the state to restore. */
export function takeProjectRedoSnapshot(
  undo: ProjectHistorySnapshot[],
  redo: ProjectHistorySnapshot[],
  current: ProjectHistorySnapshot,
  validateSnapshot?: (snapshot: ProjectHistorySnapshot) => void
): ProjectHistorySnapshot | null {
  const next = redo[redo.length - 1];
  if (next === undefined) return null;
  // Validate before changing either stack so a damaged history entry remains
  // available for diagnosis/recovery instead of being silently consumed.
  validateSnapshot?.(next);
  redo.pop();
  undo.push(current);
  return next;
}
