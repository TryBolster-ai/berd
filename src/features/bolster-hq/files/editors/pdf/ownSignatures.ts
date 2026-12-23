/* The viewer keeps the signatures and stamps someone makes in the browser, for next
   time, whoever is signed in to HQ. On a computer that people share, the next person
   could sign as the one before. So they are forgotten once someone else opens a PDF.

   They do not follow a person to another computer. */

const OWNER_KEY = "bolster-hq:pdf-signatures-of:v1";
/** Where the viewer puts them. */
const DATABASE = "embedpdf-stamps";
const STORE = "libraries";

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Call before a viewer is made. */
export async function forgetOthersSignatures(userId: string) {
  if (localStorage.getItem(OWNER_KEY) === userId) return;
  const all = await indexedDB.databases();
  if (all.some((d) => d.name === DATABASE)) {
    // Emptied and not deleted, which would wait for every other tab to close.
    const db = await done(indexedDB.open(DATABASE));
    try {
      if (db.objectStoreNames.contains(STORE))
        await done(
          db.transaction(STORE, "readwrite").objectStore(STORE).clear(),
        );
    } finally {
      db.close();
    }
  }
  localStorage.setItem(OWNER_KEY, userId);
}
