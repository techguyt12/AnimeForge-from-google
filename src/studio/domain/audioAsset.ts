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
const MIME_TYPE_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/i;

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
  if (typeof name !== "string" || !name.trim() || name.length > 180) return null;
  if (typeof mimeType !== "string" || !MIME_TYPE_PATTERN.test(mimeType)) return null;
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
    name,
    mimeType,
    size,
    sha256,
    createdAt,
    updatedAt,
    blob,
  };
}
