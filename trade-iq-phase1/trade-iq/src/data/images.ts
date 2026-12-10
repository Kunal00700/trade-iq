// Screenshot validation and compression (browser only).

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export function validateImage(file: File): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) return 'Only PNG, JPEG or WebP images are allowed.';
  if (file.size > 15 * 1024 * 1024) return 'Image is larger than 15 MB.';
  return null;
}

/** Downscale to max 1920px and re-encode as JPEG so stored files stay small (well under 5 MB). */
export async function compressImage(file: File, maxDim = 1920, quality = 0.85): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
  if (!blob) throw new Error('Could not process the image.');
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error('Image is still larger than 5 MB after compression.');
  return blob;
}

// ---- Local screenshot storage (IndexedDB, with in-memory fallback) ----

const DB_NAME = 'trade-iq-screenshots';
const STORE = 'files';
const memory = new Map<string, Blob>();

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function localPut(key: string, blob: Blob, persist: boolean): Promise<void> {
  memory.set(key, blob);
  if (!persist) return;
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((res) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(blob, key);
    tx.oncomplete = () => res();
    tx.onerror = () => res();
  });
}

export async function localGet(key: string): Promise<Blob | null> {
  const m = memory.get(key);
  if (m) return m;
  const db = await openDb();
  if (!db) return null;
  return new Promise((res) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    req.onsuccess = () => res((req.result as Blob) ?? null);
    req.onerror = () => res(null);
  });
}

export async function localDelete(key: string): Promise<void> {
  memory.delete(key);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((res) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => res();
    tx.onerror = () => res();
  });
}
