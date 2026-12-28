// What the library keeps between visits, in IndexedDB: the folder handle, and
// each comic's details and small cover. Never the comics themselves.
import type { Comic } from "./scan.ts";

const HANDLE_KEY = "folder";

const finished = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const committed = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });

const opening = indexedDB.open("library-spike", 1);
opening.onupgradeneeded = () => {
  opening.result.createObjectStore("handles");
  opening.result.createObjectStore("comics", { keyPath: "path" });
};
const database = finished(opening);

export async function loadHandle(): Promise<
  FileSystemDirectoryHandle | undefined
> {
  const store = (await database).transaction("handles").objectStore("handles");
  return finished(store.get(HANDLE_KEY));
}

export async function saveHandle(
  handle: FileSystemDirectoryHandle,
): Promise<void> {
  const transaction = (await database).transaction("handles", "readwrite");
  transaction.objectStore("handles").put(handle, HANDLE_KEY);
  await committed(transaction);
}

export async function loadComics(): Promise<Comic[]> {
  const store = (await database).transaction("comics").objectStore("comics");
  return finished(store.getAll());
}

/** Replaces every saved comic. */
export async function saveComics(comics: readonly Comic[]): Promise<void> {
  const transaction = (await database).transaction("comics", "readwrite");
  const store = transaction.objectStore("comics");
  store.clear();
  for (const comic of comics) store.put(comic);
  await committed(transaction);
}

export async function forgetEverything(): Promise<void> {
  const transaction = (await database).transaction(
    ["handles", "comics"],
    "readwrite",
  );
  transaction.objectStore("handles").clear();
  transaction.objectStore("comics").clear();
  await committed(transaction);
}
