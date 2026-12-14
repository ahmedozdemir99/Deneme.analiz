const DATABASE = 'deneme-cloud-recovery:v1';
const STORE = 'pre-merge';

export class RecoveryCopyError extends Error {
  constructor() {
    super('Cihazdaki güvenlik kopyası kaydedilemedi. Yerel arşiv ve bulut yedeği değiştirilmedi.');
    this.name = 'RecoveryCopyError';
  }
}

/** Commit a device-only recovery copy before the cloud snapshot can be replaced.
 * One record per account; a failed transaction leaves the previous copy intact.
 */
export async function savePreMergeRecoveryCopy(uid: string, archiveJson: string): Promise<void> {
  let db: IDBDatabase | undefined;
  try {
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      let blocked = false;
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onblocked = () => { blocked = true; reject(new RecoveryCopyError()); };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        if (blocked) { request.result.close(); return; }
        resolve(request.result);
      };
    });
    db.onversionchange = () => db?.close();
    const tx = db.transaction(STORE, 'readwrite');
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      try {
        tx.objectStore(STORE).put({ archiveJson, savedAt: new Date().toISOString() }, uid);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } catch {
    throw new RecoveryCopyError();
  } finally {
    db?.close();
  }
}
