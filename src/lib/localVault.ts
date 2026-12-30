const DB_NAME = 'DharmaDeviceVault';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'snapshots';
const STORE_FILES = 'files';
const PRIMARY_SNAPSHOT_KEY = 'portal_primary_vault';

export interface VaultFileBinary {
  id: string;
  name: string;
  mimeType: string;
  base64: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface VaultSnapshotRecord<T = unknown> {
  id: string;
  savedAt: string;
  data: T;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open local IndexedDB vault.'));
  });
}

export async function saveVaultSnapshot<T>(data: T): Promise<string> {
  const db = await openVaultDb();
  const savedAt = new Date().toISOString();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).put({
        id: PRIMARY_SNAPSHOT_KEY,
        savedAt,
        data,
      } satisfies VaultSnapshotRecord<T>);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to write vault snapshot.'));
    });
    return savedAt;
  } finally {
    db.close();
  }
}

export async function loadVaultSnapshot<T = unknown>(): Promise<VaultSnapshotRecord<T> | null> {
  try {
    const db = await openVaultDb();
    try {
      return await new Promise<VaultSnapshotRecord<T> | null>((resolve, reject) => {
        const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
        const req = tx.objectStore(STORE_SNAPSHOTS).get(PRIMARY_SNAPSHOT_KEY);
        req.onsuccess = () => resolve((req.result as VaultSnapshotRecord<T>) || null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function saveFileBinaryToVault(params: {
  id: string;
  name: string;
  mimeType: string;
  base64: string;
  sizeBytes?: number;
}): Promise<void> {
  try {
    const cleanBase64 = params.base64.includes(',') ? params.base64.split(',')[1] : params.base64;
    const db = await openVaultDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_FILES, 'readwrite');
        tx.objectStore(STORE_FILES).put({
          id: params.id,
          name: params.name,
          mimeType: params.mimeType || 'application/octet-stream',
          base64: cleanBase64,
          sizeBytes: params.sizeBytes ?? Math.floor((cleanBase64.length * 3) / 4),
          updatedAt: new Date().toISOString(),
        } satisfies VaultFileBinary);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // non-fatal if browser storage restricted
  }
}

export async function loadFileBinaryFromVault(id: string): Promise<VaultFileBinary | null> {
  try {
    const db = await openVaultDb();
    try {
      return await new Promise<VaultFileBinary | null>((resolve, reject) => {
        const tx = db.transaction(STORE_FILES, 'readonly');
        const req = tx.objectStore(STORE_FILES).get(id);
        req.onsuccess = () => resolve((req.result as VaultFileBinary) || null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function deleteFileBinaryFromVault(id: string): Promise<void> {
  try {
    const db = await openVaultDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_FILES, 'readwrite');
        tx.objectStore(STORE_FILES).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

export async function clearLocalVault(): Promise<void> {
  try {
    const db = await openVaultDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_SNAPSHOTS, STORE_FILES], 'readwrite');
        tx.objectStore(STORE_SNAPSHOTS).clear();
        tx.objectStore(STORE_FILES).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

export async function getVaultStats(): Promise<{
  hasSnapshot: boolean;
  snapshotSavedAt: string | null;
  cachedFileCount: number;
  cachedBytes: number;
}> {
  try {
    const db = await openVaultDb();
    try {
      const snap = await new Promise<VaultSnapshotRecord | null>((resolve) => {
        const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
        const req = tx.objectStore(STORE_SNAPSHOTS).get(PRIMARY_SNAPSHOT_KEY);
        req.onsuccess = () => resolve((req.result as VaultSnapshotRecord) || null);
        req.onerror = () => resolve(null);
      });
      const files = await new Promise<VaultFileBinary[]>((resolve) => {
        const tx = db.transaction(STORE_FILES, 'readonly');
        const req = tx.objectStore(STORE_FILES).getAll();
        req.onsuccess = () => resolve((req.result as VaultFileBinary[]) || []);
        req.onerror = () => resolve([]);
      });
      return {
        hasSnapshot: Boolean(snap),
        snapshotSavedAt: snap?.savedAt || null,
        cachedFileCount: files.length,
        cachedBytes: files.reduce((acc, f) => acc + (f.sizeBytes || 0), 0),
      };
    } finally {
      db.close();
    }
  } catch {
    return {
      hasSnapshot: false,
      snapshotSavedAt: null,
      cachedFileCount: 0,
      cachedBytes: 0,
    };
  }
}
