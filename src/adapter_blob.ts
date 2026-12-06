export interface BlobAdapter {
  saveBlob(path: string, file: Blob): Promise<void>;
  getBlobUrl(path: string): Promise<string | null>;
  deleteBlob(path: string): Promise<void>;
}

const DB_NAME = 'mini_bb_blobs_v1';
const STORE_NAME = 'blobs';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class LocalBlobAdapter implements BlobAdapter {
  async saveBlob(path: string, file: Blob): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(file, path);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  async getBlobUrl(path: string): Promise<string | null> {
    const db = await openDb();
    const blob = await new Promise<Blob | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(path);
      req.onsuccess = () => resolve(req.result as Blob | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!blob) return null;
    return URL.createObjectURL(blob);
  }

  async deleteBlob(path: string): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(path);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }
}

let activeBlobAdapter: BlobAdapter = new LocalBlobAdapter();

export function setBlobAdapter(adapter: BlobAdapter): void {
  activeBlobAdapter = adapter;
}

export const blobAdapter: BlobAdapter = {
  saveBlob(path, file) {
    return activeBlobAdapter.saveBlob(path, file);
  },
  getBlobUrl(path) {
    return activeBlobAdapter.getBlobUrl(path);
  },
  deleteBlob(path) {
    return activeBlobAdapter.deleteBlob(path);
  },
};
