import type { StudioProjectDocument } from "./project";

export interface LibraryProjectSummary {
  project_id: string;
  name: string;
  updated_at: string;
  frameCount: number;
  width: number;
  height: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validDimension(value: unknown, minimum: number, maximum: number): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= minimum &&
    value <= maximum
    ? value
    : null;
}

/**
 * Convert an IndexedDB value into the small, safe record used by the library
 * list. Stored values are treated as untrusted because older versions or
 * interrupted/manual storage edits may leave malformed records behind.
 *
 * Invalid project IDs are omitted: such rows cannot be opened or deleted by
 * the library's normal project-key operations.
 */
export function summarizeLibraryProjectRecord(value: unknown): LibraryProjectSummary | null {
  if (!isRecord(value)) return null;

  const projectId = value.project_id;
  if (typeof projectId !== "string" || !projectId || projectId.length > 128) {
    return null;
  }

  const canvas = isRecord(value.canvas) ? value.canvas : {};
  const width = validDimension(canvas.width, 320, 3840) ?? 960;
  const height = validDimension(canvas.height, 240, 2160) ?? 540;
  const updatedAt = typeof value.updated_at === "string" &&
    Number.isFinite(Date.parse(value.updated_at))
    ? value.updated_at
    : "";

  return {
    project_id: projectId,
    name: typeof value.name === "string" && value.name.trim()
      ? value.name
      : "Untitled animation",
    updated_at: updatedAt,
    frameCount: Array.isArray(value.frames) ? value.frames.length : 1,
    width,
    height,
  };
}

/** The library stores the complete project document, not a reduced summary. */
export type LibraryProjectRecord = StudioProjectDocument;
