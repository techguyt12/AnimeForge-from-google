const DB_NAME = "animeforge-studio-db";
const DB_VERSION = 1;
const STORE_PROJECTS = "projects";

export interface LibraryProjectSummary {
  project_id: string;
  name: string;
  updated_at: string;
  frameCount: number;
  width: number;
  height: number;
}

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
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Could not open IndexedDB."));
  });
}

export async function saveLibraryProject(project: {
  project_id: string;
  name: string;
  updated_at: string;
  canvas: { width: number; height: number };
  frames: unknown[];
}): Promise<void> {
  const db = await openStudioDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, "readwrite");
    const store = tx.objectStore(STORE_PROJECTS);
    store.put({
      ...project,
      updated_at: project.updated_at || new Date().toISOString(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Failed to save project to library."));
  });
  db.close();
}

export async function listLibraryProjects(): Promise<LibraryProjectSummary[]> {
  const db = await openStudioDb();
  const rows = await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, "readonly");
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as Array<Record<string, unknown>>) || []);
    req.onerror = () => reject(req.error || new Error("Failed to list library projects."));
  });
  db.close();
  return rows
    .map((p) => ({
      project_id: String(p.project_id || ""),
      name: String(p.name || "Untitled animation"),
      updated_at: String(p.updated_at || ""),
      frameCount: Array.isArray(p.frames) ? p.frames.length : 1,
      width: Number((p.canvas as { width?: number } | undefined)?.width || 960),
      height: Number((p.canvas as { height?: number } | undefined)?.height || 540),
    }))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export async function loadLibraryProject<T = unknown>(projectId: string): Promise<T | null> {
  const db = await openStudioDb();
  const item = await new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, "readonly");
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.get(projectId);
    req.onsuccess = () => resolve((req.result as T) || null);
    req.onerror = () => reject(req.error || new Error("Failed to load library project."));
  });
  db.close();
  return item;
}

export async function deleteLibraryProject(projectId: string): Promise<void> {
  const db = await openStudioDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, "readwrite");
    const store = tx.objectStore(STORE_PROJECTS);
    store.delete(projectId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Failed to delete library project."));
  });
  db.close();
}
