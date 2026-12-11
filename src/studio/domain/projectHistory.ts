import type { ReferenceImage, ReferenceImageMetadata, StudioProjectDocument } from "./project";

declare const projectHistorySnapshotBrand: unique symbol;

/** Serialized, compact undo/redo state. Reference image bytes live separately. */
export type ProjectHistorySnapshot = string & {
  readonly [projectHistorySnapshotBrand]: "ProjectHistorySnapshot";
};

export const MAX_PROJECT_HISTORY_ENTRIES = 40;

interface HistorySnapshotShape {
  references?: ReferenceImageMetadata[];
}

/**
 * Capture the project's current state in the same JSON-safe form used by the
 * Studio's undo/redo stack. Large reference-image data URLs are intentionally
 * excluded and resolved from the in-memory reference asset store on restore.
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
  const data = JSON.parse(raw) as HistorySnapshotShape & Record<string, unknown>;

  data.references = (data.references || []).map((reference) => {
    const dataUrl = resolveReferenceAsset(reference.id);
    if (!dataUrl) {
      throw new Error(`Reference image asset ${reference.id} is unavailable in undo history.`);
    }
    return { ...reference, dataUrl };
  });

  return data;
}

/** Collect asset IDs referenced by the live project and retained history. */
export function collectProjectHistoryReferenceIds(
  project: Pick<StudioProjectDocument, "references">,
  snapshots: readonly ProjectHistorySnapshot[]
): Set<string> {
  const wanted = new Set<string>(
    (project.references || []).map((reference) => reference.id)
  );

  for (const raw of snapshots) {
    try {
      const state = JSON.parse(raw) as HistorySnapshotShape | null;
      for (const reference of state?.references || []) {
        if (typeof reference?.id === "string" && reference.id) {
          wanted.add(reference.id);
        }
      }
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
  current: ProjectHistorySnapshot
): ProjectHistorySnapshot | null {
  const previous = undo.pop();
  if (previous === undefined) return null;
  redo.push(current);
  return previous;
}

/** Move one state from redo to undo and return the state to restore. */
export function takeProjectRedoSnapshot(
  undo: ProjectHistorySnapshot[],
  redo: ProjectHistorySnapshot[],
  current: ProjectHistorySnapshot
): ProjectHistorySnapshot | null {
  const next = redo.pop();
  if (next === undefined) return null;
  undo.push(current);
  return next;
}
