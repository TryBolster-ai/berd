import type { OutboxMutation, PersistedHqData } from "../types";

const DB_NAME = "bolster-hq-db";
const DB_VERSION = 1;
const SNAPSHOT_STORE = "snapshots";
const OUTBOX_STORE = "outbox";
const SNAPSHOT_KEY = "workspace:v1";
const FALLBACK_SNAPSHOT_KEY = "bolster-hq:snapshot:v1";
const FALLBACK_OUTBOX_KEY = "bolster-hq:outbox:v1";

function hasIndexedDb(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.indexedDB !== "undefined" &&
    window.indexedDB !== null
  );
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!hasIndexedDb()) {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        db.createObjectStore(SNAPSHOT_STORE);
      }
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        const store = db.createObjectStore(OUTBOX_STORE, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("Failed to open IndexedDB"));
    };
  });
  return dbPromise;
}

function readLocalFallback<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeLocalFallback(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or private-mode restriction; ignore silently.
  }
}

/**
 * Synchronous warm-start read from localStorage mirror so React renders
 * cached workspace data on frame 0 (0ms latency) before IDB resolves.
 */
export function readSyncWarmSnapshot(): PersistedHqData | null {
  if (typeof window === "undefined") return null;
  return readLocalFallback<PersistedHqData>(FALLBACK_SNAPSHOT_KEY);
}

export function readSyncWarmOutbox(): OutboxMutation[] {
  if (typeof window === "undefined") return [];
  return readLocalFallback<OutboxMutation[]>(FALLBACK_OUTBOX_KEY) ?? [];
}

/**
 * Loads the canonical cached workspace snapshot from IndexedDB (with localStorage fallback).
 */
export async function loadCachedSnapshot(): Promise<PersistedHqData | null> {
  if (!hasIndexedDb()) {
    return readSyncWarmSnapshot();
  }
  try {
    const db = await openDb();
    return await new Promise<PersistedHqData | null>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOT_STORE, "readonly");
      const req = tx.objectStore(SNAPSHOT_STORE).get(SNAPSHOT_KEY);
      req.onsuccess = () =>
        resolve((req.result as PersistedHqData | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return readSyncWarmSnapshot();
  }
}

/**
 * Saves the workspace snapshot to IndexedDB + updates the warm-start mirror.
 */
export async function saveCachedSnapshot(
  snapshot: PersistedHqData,
): Promise<void> {
  writeLocalFallback(FALLBACK_SNAPSHOT_KEY, snapshot);
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOT_STORE, "readwrite");
      tx.objectStore(SNAPSHOT_STORE).put(snapshot, SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback mirror already persisted.
  }
}

/**
 * Loads all pending offline mutations in chronological FIFO order.
 */
export async function loadOutboxQueue(): Promise<OutboxMutation[]> {
  if (!hasIndexedDb()) {
    return readSyncWarmOutbox();
  }
  try {
    const db = await openDb();
    const items = await new Promise<OutboxMutation[]>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, "readonly");
      const req = tx.objectStore(OUTBOX_STORE).getAll();
      req.onsuccess = () => resolve((req.result as OutboxMutation[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return readSyncWarmOutbox();
  }
}

export async function putOutboxMutation(
  mutation: OutboxMutation,
): Promise<void> {
  const existing = readSyncWarmOutbox().filter((m) => m.id !== mutation.id);
  const next = [...existing, mutation].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  writeLocalFallback(FALLBACK_OUTBOX_KEY, next);

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, "readwrite");
      tx.objectStore(OUTBOX_STORE).put(mutation);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback mirror already persisted.
  }
}

export async function removeOutboxMutation(id: string): Promise<void> {
  const next = readSyncWarmOutbox().filter((m) => m.id !== id);
  writeLocalFallback(FALLBACK_OUTBOX_KEY, next);

  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, "readwrite");
      tx.objectStore(OUTBOX_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback mirror already updated.
  }
}

export async function clearIdbCache(): Promise<void> {
  try {
    window.localStorage.removeItem(FALLBACK_SNAPSHOT_KEY);
    window.localStorage.removeItem(FALLBACK_OUTBOX_KEY);
  } catch {
    // Ignore
  }
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([SNAPSHOT_STORE, OUTBOX_STORE], "readwrite");
      tx.objectStore(SNAPSHOT_STORE).clear();
      tx.objectStore(OUTBOX_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}
