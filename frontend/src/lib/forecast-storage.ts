import type { SourceInput } from "./forecast-input";
import type { PreparedDataset } from "./forecast-preparation";

const database = "stocksophie-forecast-trial";
type Store = "sources" | "datasets";

function openArchive() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("sources", { keyPath: "id" });
      request.result.createObjectStore("datasets", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Forecast archive is unavailable."));
  });
}

async function archiveOperation<T>(name: Store, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) {
  const archive = await openArchive();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = archive.transaction(name, mode);
      const request = operation(transaction.objectStore(name));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? request.error ?? new Error("Forecast archive is unavailable."));
    });
  } finally {
    archive.close();
  }
}

export const listSources = () => archiveOperation<SourceInput[]>("sources", "readonly", store => store.getAll());
export const listDatasets = () => archiveOperation<PreparedDataset[]>("datasets", "readonly", store => store.getAll());
export const saveDataset = (dataset: PreparedDataset) => archiveOperation("datasets", "readwrite", store => store.add(dataset));

export async function saveSource<T extends SourceInput>(create: (previous: SourceInput[]) => T) {
  const archive = await openArchive();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = archive.transaction("sources", "readwrite");
      const store = transaction.objectStore("sources");
      const read = store.getAll();
      let entry: T;
      read.onsuccess = () => {
        try {
          entry = create(read.result);
          store.add(entry);
        } catch (error) {
          reject(error);
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(entry);
      transaction.onabort = () => reject(transaction.error ?? new Error("Forecast archive is unavailable."));
    });
  } finally {
    archive.close();
  }
}
