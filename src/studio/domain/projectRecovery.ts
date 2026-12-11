import type { StudioProjectDocument } from "./project";

export const RECOVERY_KEY = "animeforge.drawing-project.recovery.v1";
export const RECOVERY_STATUS_KEY = "animeforge.drawing-project.recovery-status.v1";
export const RECOVERY_FORMAT = "animeforge.local-recovery";
export const RECOVERY_LIMIT_CHARS = 1.5 * 1024 * 1024;

export interface LocalRecoveryEnvelope {
  format: typeof RECOVERY_FORMAT;
  version: 1;
  saved_at: string;
  project: StudioProjectDocument;
}

export interface RecoveryStatusRecord {
  format: "animeforge.recovery-status";
  version: 1;
  state: "too_large";
  project_id: string;
  project_name: string;
  updated_at: string | null;
  attempted_at: string;
  characters: number;
}

export interface ParsedLocalRecovery {
  project: unknown;
  saved_at: string | null;
  legacy: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Serialize the existing v1 local-recovery envelope without changing its format. */
export function serializeLocalRecovery(
  project: StudioProjectDocument,
  savedAt: string
): string {
  const record: LocalRecoveryEnvelope = {
    format: RECOVERY_FORMAT,
    version: 1,
    saved_at: savedAt,
    project,
  };
  return JSON.stringify(record);
}

/** Build the small status marker used when a project exceeds localStorage budget. */
export function createRecoveryStatusRecord(
  project: Pick<StudioProjectDocument, "project_id" | "name" | "updated_at">,
  attemptedAt: string,
  characters: number
): RecoveryStatusRecord {
  return {
    format: "animeforge.recovery-status",
    version: 1,
    state: "too_large",
    project_id: project.project_id,
    project_name: project.name || "Untitled animation",
    updated_at: project.updated_at || null,
    attempted_at: attemptedAt,
    characters,
  };
}

/** Parse a status marker. Invalid or legacy values are treated as no status. */
export function parseRecoveryStatusRecord(
  raw: string | null
): RecoveryStatusRecord | null {
  if (!raw) return null;

  try {
    const value: unknown = JSON.parse(raw);
    if (
      !isRecord(value) ||
      value.format !== "animeforge.recovery-status" ||
      value.version !== 1 ||
      value.state !== "too_large" ||
      typeof value.project_id !== "string" ||
      typeof value.project_name !== "string" ||
      (value.updated_at !== null && typeof value.updated_at !== "string") ||
      typeof value.attempted_at !== "string" ||
      !Number.isFinite(value.characters)
    ) {
      return null;
    }
    return value as unknown as RecoveryStatusRecord;
  } catch {
    return null;
  }
}

/**
 * Read both the current v1 envelope and older projects stored as raw JSON.
 * JSON parse errors intentionally propagate so the UI can discard a damaged
 * recovery entry and show its existing recovery warning.
 */
export function parseLocalRecovery(raw: string): ParsedLocalRecovery {
  const parsed: unknown = JSON.parse(raw);

  if (
    isRecord(parsed) &&
    parsed.format === RECOVERY_FORMAT &&
    parsed.version === 1 &&
    parsed.project
  ) {
    return {
      project: parsed.project,
      saved_at: typeof parsed.saved_at === "string" ? parsed.saved_at : null,
      legacy: false,
    };
  }

  return {
    project: parsed,
    saved_at: isRecord(parsed) && typeof parsed.updated_at === "string"
      ? parsed.updated_at
      : null,
    legacy: true,
  };
}
