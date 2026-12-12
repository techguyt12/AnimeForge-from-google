import { MAX_AUDIO_ASSET_BYTES, parseAudioAssetRecord, collectAudioAssetReferenceInventory } from "./domain/audioAsset";
import type { AudioAssetReferenceAuditInput } from "./domain/audioAsset";
import type { AudioAssetRecord, NewAudioAsset } from "./domain/audioAsset";
import { summarizeLibraryProjectRecord } from "./domain/projectLibrary";
import type { LibraryProjectRecord, LibraryProjectSummary } from "./domain/projectLibrary";
import { validateStudioProject } from "./domain/projectValidation";
import { MAX_RASTER_ASSET_BYTES, MAX_PROJECT_RASTER_BYTES, parseRasterArtworkAssetRecord } from "./domain/rasterAnimation";
import type { RasterArtworkAssetRecord, NewRasterArtworkAsset } from "./domain/rasterAnimation";

export { MAX_AUDIO_ASSET_BYTES } from "./domain/audioAsset";
export type { AudioAssetRecord, NewAudioAsset } from "./domain/audioAsset";
export type { LibraryProjectSummary } from "./domain/projectLibrary";

const DB_NAME = "animeforge-studio-db";
const DB_VERSION = 3;
const STORE_PROJECTS = "projects";
const STORE_AUDIO_ASSETS = "audioAssets";
const STORE_RASTER_ASSETS = "rasterAssets";

export const MAX_DECODED_AUDIO_BYTES = 96 * 1024 * 1024;
export const MAX_PROJECT_DECODED_AUDIO_BYTES = 128 * 1024 * 1024;
export const MAX_PROJECT_PACKAGE_BYTES = 256 * 1024 * 1024;

function openStudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable in this browser."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        const store = db.createObjectStore(STORE_PROJECTS, { keyPath: "project_id" });
        store.createIndex("updated_at", "updated_at", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_AUDIO_ASSETS)) {
        const store = db.createObjectStore(STORE_AUDIO_ASSETS, { keyPath: "assetId" });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_RASTER_ASSETS)) {
        const store = db.createObjectStore(STORE_RASTER_ASSETS, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }
    };
    let settled = false;
    req.onsuccess = () => {
      const db = req.result;
      // A request can first be blocked by an older tab and later succeed. Close
      // that late connection instead of leaking it after the caller was rejected.
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      // Let older tabs finish their current transaction, then close so schema
      // upgrades in another Studio tab cannot remain blocked indefinitely.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => {
      if (settled) return;
      settled = true;
      reject(req.error || new Error("Could not open IndexedDB."));
    };
    req.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error("AnimeForge storage is busy in another tab. Close the other Studio tab and try again."));
    };
  });
}

function waitForTransaction(tx: IDBTransaction, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error(message));
    tx.onabort = () => reject(tx.error || new Error(message));
  });
}

export async function sha256Blob(blob: Blob): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Secure file verification is unavailable in this browser. Open AnimeForge on localhost or HTTPS.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createAudioAsset(
  blob: Blob,
  name: string,
  assetId: string
): Promise<NewAudioAsset> {
  if (!(blob instanceof Blob) || blob.size <= 0) {
    throw new Error("The selected audio file is empty or unreadable.");
  }
  if (blob.size > MAX_AUDIO_ASSET_BYTES) {
    throw new Error("Audio files are limited to 64 MiB per track in this version.");
  }
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(assetId)) {
    throw new Error("The audio asset ID is invalid.");
  }
  const now = new Date().toISOString();
  return {
    assetId,
    name: (name.trim() || "audio").slice(0, 180),
    mimeType: blob.type || "application/octet-stream",
    size: blob.size,
    sha256: await sha256Blob(blob),
    createdAt: now,
    updatedAt: now,
    blob,
  };
}

export async function saveAudioAsset(asset: NewAudioAsset): Promise<void> {
  await saveAudioAssets([asset]);
}

export async function saveAudioAssets(assets: NewAudioAsset[]): Promise<void> {
  if (!Array.isArray(assets)) {
    throw new Error("The project package contains an invalid audio asset list.");
  }
  if (!assets.length) return;

  const ids = new Set<string>();
  const validatedAssets: AudioAssetRecord[] = [];
  let totalBytes = 0;
  for (const value of assets) {
    const asset = parseAudioAssetRecord(value);
    if (!asset) {
      throw new Error("An audio asset record is invalid or damaged.");
    }
    if (ids.has(asset.assetId)) {
      throw new Error("The project package contains an invalid or duplicate audio asset ID.");
    }
    ids.add(asset.assetId);
    totalBytes += asset.size;
    if (totalBytes > MAX_PROJECT_PACKAGE_BYTES) {
      throw new Error("Audio media exceeds the 256 MiB project package limit.");
    }
    validatedAssets.push(asset);
  }

  const db = await openStudioDb();
  let conflictError: Error | null = null;
  try {
    const tx = db.transaction(STORE_AUDIO_ASSETS, "readwrite");
    const completed = waitForTransaction(tx, "Failed to store project audio media.");
    const store = tx.objectStore(STORE_AUDIO_ASSETS);
    for (const asset of validatedAssets) {
      const request = store.get(asset.assetId);
      request.onsuccess = () => {
        const existing = parseAudioAssetRecord(request.result);
        if (existing && existing.sha256 !== asset.sha256) {
          conflictError = new Error(
            `Audio asset ID "${asset.assetId}" already belongs to different media. The existing file was preserved.`
          );
          try { tx.abort(); } catch { /* The transaction may already be aborting. */ }
          return;
        }
        try {
          // A damaged stale row is replaced only by a fully validated record.
          store.put(asset);
        } catch (error) {
          // IndexedDB can throw synchronously here (for example QuotaExceededError
          // or DataCloneError). Abort the whole batch so callers never mistake a
          // partially or unsuccessfully persisted asset set for success.
          conflictError = error instanceof Error
            ? error
            : new Error("Failed to store project audio media.");
          try { tx.abort(); } catch { /* The transaction may already be aborting. */ }
        }
      };
    }
    try {
      await completed;
    } catch (error) {
      throw conflictError || error;
    }
  } finally {
    db.close();
  }
}

export async function createRasterArtworkAssetRecord(
  blob: Blob,
  name: string,
  id: string,
  width: number,
  height: number
): Promise<NewRasterArtworkAsset> {
  if (!(blob instanceof Blob) || blob.size <= 0 || blob.size > MAX_RASTER_ASSET_BYTES) {
    throw new Error("Artwork images must be between 1 byte and 16 MiB.");
  }
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
    throw new Error("The raster artwork asset ID is invalid.");
  }
  const mimeType = String(blob.type || "").split(";")[0].toLowerCase();
  if (mimeType !== "image/png" && mimeType !== "image/webp") {
    throw new Error("Only PNG and WebP artwork can be stored as raster animation assets.");
  }
  if (
    !Number.isInteger(width) || !Number.isInteger(height) ||
    width < 1 || height < 1 || width > 3840 || height > 2160 ||
    width * height > 8294400
  ) {
    throw new Error("Raster artwork dimensions exceed the supported canvas budget.");
  }
  const now = new Date().toISOString();
  const record: NewRasterArtworkAsset = {
    id,
    name: (name.trim() || "AI artwork").slice(0, 180),
    mimeType,
    width,
    height,
    size: blob.size,
    sha256: await sha256Blob(blob),
    createdAt: now,
    updatedAt: now,
    blob,
  };
  if (!parseRasterArtworkAssetRecord(record)) {
    throw new Error("The raster artwork asset record did not pass validation.");
  }
  return record;
}

export async function saveRasterArtworkAssets(assets: NewRasterArtworkAsset[]): Promise<void> {
  if (!Array.isArray(assets)) throw new Error("The project package contains an invalid raster artwork asset list.");
  if (!assets.length) return;
  const ids = new Set<string>();
  const validatedAssets: RasterArtworkAssetRecord[] = [];
  let totalBytes = 0;
  for (const value of assets) {
    const asset = parseRasterArtworkAssetRecord(value);
    if (!asset) throw new Error("A raster artwork asset is invalid or damaged.");
    if (ids.has(asset.id)) throw new Error("The project contains a duplicate raster artwork asset ID.");
    ids.add(asset.id);
    totalBytes += asset.size;
    if (totalBytes > MAX_PROJECT_RASTER_BYTES) {
      throw new Error("Raster artwork exceeds the 128 MiB project asset budget.");
    }
    validatedAssets.push(asset);
  }
  const db = await openStudioDb();
  let conflictError: Error | null = null;
  try {
    const tx = db.transaction(STORE_RASTER_ASSETS, "readwrite");
    const completed = waitForTransaction(tx, "Failed to store project raster artwork.");
    const store = tx.objectStore(STORE_RASTER_ASSETS);
    for (const asset of validatedAssets) {
      const request = store.get(asset.id);
      request.onsuccess = () => {
        const existing = parseRasterArtworkAssetRecord(request.result);
        if (existing && existing.sha256 !== asset.sha256) {
          conflictError = new Error("Raster artwork asset ID conflict. The existing file was preserved.");
          try { tx.abort(); } catch { /* Transaction may already be aborting. */ }
          return;
        }
        try {
          store.put(asset);
        } catch (error) {
          conflictError = error instanceof Error ? error : new Error("Failed to store project raster artwork.");
          try { tx.abort(); } catch { /* Transaction may already be aborting. */ }
        }
      };
    }
    try {
      await completed;
    } catch (error) {
      throw conflictError || error;
    }
  } finally {
    db.close();
  }
}

export async function getRasterArtworkAsset(id: string): Promise<RasterArtworkAssetRecord | null> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return null;
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_RASTER_ASSETS, "readonly");
    const completed = waitForTransaction(tx, "Could not finish reading stored raster artwork.");
    const request = tx.objectStore(STORE_RASTER_ASSETS).get(id);
    const result = await new Promise<RasterArtworkAssetRecord | null>((resolve, reject) => {
      request.onsuccess = () => resolve(parseRasterArtworkAssetRecord(request.result));
      request.onerror = () => reject(request.error || new Error("Could not read stored raster artwork."));
    });
    await completed;
    return result;
  } finally {
    db.close();
  }
}

export async function getRasterArtworkAssets(ids: readonly string[]): Promise<RasterArtworkAssetRecord[]> {
  const uniqueIds = [...new Set((ids || []).filter((id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id)))];
  if (!uniqueIds.length) return [];
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_RASTER_ASSETS, "readonly");
    const completed = waitForTransaction(tx, "Could not finish reading stored raster artwork.");
    const store = tx.objectStore(STORE_RASTER_ASSETS);
    const records = await Promise.all(uniqueIds.map((id) => new Promise<RasterArtworkAssetRecord | null>((resolve, reject) => {
      const request = store.get(id);
      request.onsuccess = () => resolve(parseRasterArtworkAssetRecord(request.result));
      request.onerror = () => reject(request.error || new Error("Could not read stored raster artwork."));
    })));
    await completed;
    return records.filter((record): record is RasterArtworkAssetRecord => record !== null);
  } finally {
    db.close();
  }
}

export async function deleteRasterArtworkAsset(id: string): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
    throw new Error("The raster artwork asset ID is invalid.");
  }
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_RASTER_ASSETS, "readwrite");
    const completed = waitForTransaction(tx, "Failed to remove an uncommitted raster artwork asset.");
    tx.objectStore(STORE_RASTER_ASSETS).delete(id);
    await completed;
  } finally {
    db.close();
  }
}

export async function getAudioAsset(assetId: string): Promise<AudioAssetRecord | null> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(assetId)) return null;
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_AUDIO_ASSETS, "readonly");
    const completed = waitForTransaction(tx, "Could not finish reading stored audio media.");
    const req = tx.objectStore(STORE_AUDIO_ASSETS).get(assetId);
    const result = await new Promise<AudioAssetRecord | null>((resolve, reject) => {
      req.onsuccess = () => resolve(parseAudioAssetRecord(req.result));
      req.onerror = () => reject(req.error || new Error("Could not read stored audio media."));
    });
    await completed;
    return result;
  } finally {
    db.close();
  }
}

/** Deletes one asset only; used to roll back an import that was cancelled mid-flight. */
export async function deleteAudioAsset(assetId: string): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(assetId)) {
    throw new Error("The audio asset ID is invalid.");
  }
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_AUDIO_ASSETS, "readwrite");
    const completed = waitForTransaction(tx, "Failed to remove an uncommitted audio asset.");
    tx.objectStore(STORE_AUDIO_ASSETS).delete(assetId);
    await completed;
  } finally {
    db.close();
  }
}

export async function saveLibraryProject(project: LibraryProjectRecord): Promise<void> {
  // The modal bridge hands us a live project, but validate again at the storage
  // boundary so malformed or partially mutated records never enter IndexedDB.
  validateStudioProject(project);

  const storedRecord: LibraryProjectRecord = {
    ...project,
    name: project.name?.trim() || "Untitled animation",
    updated_at: project.updated_at || new Date().toISOString(),
  };

  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_PROJECTS, "readwrite");
    const completed = waitForTransaction(tx, "Failed to save project to library.");
    tx.objectStore(STORE_PROJECTS).put(storedRecord);
    await completed;
  } finally {
    db.close();
  }
}

export async function listLibraryProjects(): Promise<LibraryProjectSummary[]> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_PROJECTS, "readonly");
    const completed = waitForTransaction(tx, "Could not finish listing library projects.");
    const req = tx.objectStore(STORE_PROJECTS).getAll();
    const rows = await new Promise<unknown[]>((resolve, reject) => {
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error || new Error("Failed to list library projects."));
    });
    await completed;
    return rows
      .map(summarizeLibraryProjectRecord)
      .filter((summary): summary is LibraryProjectSummary => summary !== null)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  } finally {
    db.close();
  }
}

export async function loadLibraryProject(projectId: string): Promise<unknown | null> {
  if (typeof projectId !== "string" || !projectId || projectId.length > 128) {
    return null;
  }

  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_PROJECTS, "readonly");
    const completed = waitForTransaction(tx, "Could not finish loading library project.");
    const req = tx.objectStore(STORE_PROJECTS).get(projectId);
    const item = await new Promise<unknown | null>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error("Failed to load library project."));
    });
    await completed;
    return item;
  } finally {
    db.close();
  }
}

export async function deleteLibraryProject(projectId: string): Promise<void> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_PROJECTS, "readwrite");
    const completed = waitForTransaction(tx, "Failed to delete library project.");
    tx.objectStore(STORE_PROJECTS).delete(projectId);
    await completed;
  } finally {
    db.close();
  }
}

export interface AudioAssetStorageAuditEntry {
  assetId: string;
  name: string;
  mimeType: string;
  size: number;
  updatedAt: string;
  sha256: string;
  referencedBy: string[];
}

export interface AudioAssetStorageAudit {
  scannedAt: string;
  storedAssetCount: number;
  referencedAssetCount: number;
  invalidStoredRecordCount: number;
  referencedAssets: AudioAssetStorageAuditEntry[];
  notReferencedByScannedRoots: AudioAssetStorageAuditEntry[];
  missingReferencedAssetIds: string[];
  unknownSources: string[];
  cleanupSafe: false;
  cleanupBlockers: string[];
}

/**
 * Read-only inventory of IndexedDB audio assets and known project roots.
 * No asset is modified or deleted by this function.
 */
export async function auditAudioAssetStorage(
  input: Omit<AudioAssetReferenceAuditInput, "libraryProjects"> = {}
): Promise<AudioAssetStorageAudit> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction([STORE_PROJECTS, STORE_AUDIO_ASSETS], "readonly");
    const completed = waitForTransaction(tx, "Could not finish auditing audio storage.");
    const projectRequest = tx.objectStore(STORE_PROJECTS).getAll();
    const assetRequest = tx.objectStore(STORE_AUDIO_ASSETS).getAll();

    const [projectRows, assetRows] = await Promise.all([
      new Promise<unknown[]>((resolve, reject) => {
        projectRequest.onsuccess = () => resolve(Array.isArray(projectRequest.result) ? projectRequest.result : []);
        projectRequest.onerror = () => reject(projectRequest.error || new Error("Could not read saved projects for the audio audit."));
      }),
      new Promise<unknown[]>((resolve, reject) => {
        assetRequest.onsuccess = () => resolve(Array.isArray(assetRequest.result) ? assetRequest.result : []);
        assetRequest.onerror = () => reject(assetRequest.error || new Error("Could not read stored audio assets for the audit."));
      }),
    ]);
    await completed;

    const inventory = collectAudioAssetReferenceInventory({
      ...input,
      libraryProjects: projectRows,
    });
    const referenceSources = new Map(inventory.references.map((item) => [item.assetId, item.sources]));
    const referencedAssets: AudioAssetStorageAuditEntry[] = [];
    const notReferencedByScannedRoots: AudioAssetStorageAuditEntry[] = [];
    const storedIds = new Set<string>();
    let invalidStoredRecordCount = 0;

    for (const value of assetRows) {
      const asset = parseAudioAssetRecord(value);
      if (!asset) {
        invalidStoredRecordCount++;
        continue;
      }

      storedIds.add(asset.assetId);
      const entry: AudioAssetStorageAuditEntry = {
        assetId: asset.assetId,
        name: asset.name,
        mimeType: asset.mimeType,
        size: asset.size,
        updatedAt: asset.updatedAt,
        sha256: asset.sha256,
        referencedBy: referenceSources.get(asset.assetId) || [],
      };

      if (entry.referencedBy.length) referencedAssets.push(entry);
      else notReferencedByScannedRoots.push(entry);
    }

    const missingReferencedAssetIds = inventory.referencedAssetIds
      .filter((assetId) => !storedIds.has(assetId))
      .sort();

    const cleanupBlockers = [
      "This scan cannot see unsaved projects or undo/redo history in other open Studio tabs.",
      "An import can be between IndexedDB persistence and attachment to the project.",
      "No deletion or automatic cleanup is enabled by this audit.",
    ];
    if (invalidStoredRecordCount) {
      cleanupBlockers.push("One or more stored audio records are malformed and need separate recovery review.");
    }
    if (inventory.unknownSources.length) {
      cleanupBlockers.push("At least one project, recovery, or history source could not be fully inspected.");
    }

    return {
      scannedAt: new Date().toISOString(),
      storedAssetCount: assetRows.length,
      referencedAssetCount: referencedAssets.length,
      invalidStoredRecordCount,
      referencedAssets: referencedAssets.sort((a, b) => a.assetId.localeCompare(b.assetId)),
      notReferencedByScannedRoots: notReferencedByScannedRoots.sort((a, b) => a.assetId.localeCompare(b.assetId)),
      missingReferencedAssetIds,
      unknownSources: inventory.unknownSources,
      cleanupSafe: false,
      cleanupBlockers,
    };
  } finally {
    db.close();
  }
}
