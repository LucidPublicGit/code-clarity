import type { ClarityDocument } from '@shared/schema';

export interface StoredChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  contextLabel?: string;
}

const DB_NAME = 'code-clarity-db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

const ACTIVE_DOC_KEY = 'active-doc';
const LEGACY_DOC_LS_KEY = 'code-clarity.active-doc.v1';
const HAS_STORED_DOC_HINT_KEY = 'code-clarity.has-active-doc.v1';
const CHAT_KEY_PREFIX = 'chat:';
const CHAT_LS_PREFIX = 'code-clarity.chat.v1:';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function formatStorageError(err: unknown, fallback: string): string {
  if (err instanceof DOMException) {
    if (err.name === 'QuotaExceededError') {
      return 'Browser storage quota exceeded. Try clearing old data or exporting your document.';
    }
    return err.message || err.name || fallback;
  }
  if (err instanceof Error) {
    return err.message || fallback;
  }
  return fallback;
}

function getLocalStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) {
    return dbPromise;
  }

  let request: IDBOpenDBRequest;
  try {
    request = indexedDB.open(DB_NAME, DB_VERSION);
  } catch {
    dbPromise = null;
    return Promise.resolve(null);
  }

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      resolve(null);
    };

    request.onblocked = () => {
      dbPromise = null;
      resolve(null);
    };
  });

  return dbPromise;
}

async function idbGet<T>(key: string): Promise<{ available: boolean; value?: T }> {
  const db = await openDb();
  if (!db) return { available: false };

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);

      req.onsuccess = () => {
        resolve({ available: true, value: req.result as T | undefined });
      };
      req.onerror = () => {
        resolve({ available: true, value: undefined });
      };
    } catch {
      resolve({ available: false });
    }
  });
}

async function idbSet(
  key: string,
  value: unknown
): Promise<{ available: boolean; ok: boolean; error?: string }> {
  const db = await openDb();
  if (!db) return { available: false, ok: false };

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(value, key);

      let settled = false;
      const finish = (result: { available: boolean; ok: boolean; error?: string }) => {
        if (!settled) {
          settled = true;
          resolve(result);
        }
      };

      tx.oncomplete = () => finish({ available: true, ok: true });
      tx.onabort = () =>
        finish({
          available: true,
          ok: false,
          error: formatStorageError(tx.error ?? req.error, 'Failed to write to IndexedDB'),
        });
      tx.onerror = () =>
        finish({
          available: true,
          ok: false,
          error: formatStorageError(tx.error ?? req.error, 'Failed to write to IndexedDB'),
        });
      req.onerror = () =>
        finish({
          available: true,
          ok: false,
          error: formatStorageError(req.error, 'Failed to write to IndexedDB'),
        });
    } catch (err) {
      resolve({
        available: true,
        ok: false,
        error: formatStorageError(err, 'Failed to write to IndexedDB'),
      });
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function readLegacyLocalStorageDoc(): ClarityDocument | null {
  const ls = getLocalStorage();
  if (!ls) return null;
  try {
    const raw = ls.getItem(LEGACY_DOC_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      return parsed as ClarityDocument;
    }
    return null;
  } catch {
    return null;
  }
}

function setStoredDocumentHint(present: boolean): void {
  const ls = getLocalStorage();
  if (!ls) return;
  try {
    if (present) {
      ls.setItem(HAS_STORED_DOC_HINT_KEY, '1');
    } else {
      ls.removeItem(HAS_STORED_DOC_HINT_KEY);
    }
  } catch {
    // Ignore localStorage quota/privacy errors.
  }
}

/**
 * Synchronous hint indicating whether a saved active document is likely pending
 * IndexedDB (or legacy localStorage) hydration on initial mount.
 */
export function hasStoredDocumentHint(): boolean {
  const ls = getLocalStorage();
  if (!ls) return false;
  try {
    return (
      ls.getItem(HAS_STORED_DOC_HINT_KEY) === '1' || Boolean(ls.getItem(LEGACY_DOC_LS_KEY))
    );
  } catch {
    return false;
  }
}

export async function saveActiveDocument(
  doc: ClarityDocument
): Promise<{ ok: boolean; error?: string }> {
  const idbResult = await idbSet(ACTIVE_DOC_KEY, doc);
  if (idbResult.available) {
    if (idbResult.ok) {
      setStoredDocumentHint(true);
      return { ok: true };
    }
    return { ok: false, error: idbResult.error };
  }

  const ls = getLocalStorage();
  if (!ls) {
    return { ok: false, error: 'Browser storage is unavailable.' };
  }
  try {
    ls.setItem(LEGACY_DOC_LS_KEY, JSON.stringify(doc));
    setStoredDocumentHint(true);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: formatStorageError(err, 'Failed to save document to localStorage.'),
    };
  }
}

export async function loadActiveDocument(): Promise<ClarityDocument | null> {
  const idbResult = await idbGet<ClarityDocument>(ACTIVE_DOC_KEY);
  if (idbResult.available && idbResult.value && typeof idbResult.value === 'object') {
    setStoredDocumentHint(true);
    return idbResult.value;
  }

  const legacyDoc = readLegacyLocalStorageDoc();
  if (legacyDoc) {
    setStoredDocumentHint(true);
    if (idbResult.available) {
      const migrated = await idbSet(ACTIVE_DOC_KEY, legacyDoc);
      if (migrated.ok) {
        try {
          getLocalStorage()?.removeItem(LEGACY_DOC_LS_KEY);
        } catch {
          // Ignore cleanup errors after successful migration.
        }
      }
    }
    return legacyDoc;
  }

  setStoredDocumentHint(false);
  return null;
}

export async function clearActiveDocument(): Promise<void> {
  await idbDelete(ACTIVE_DOC_KEY);
  setStoredDocumentHint(false);
  try {
    getLocalStorage()?.removeItem(LEGACY_DOC_LS_KEY);
  } catch {
    // Ignore localStorage errors.
  }
}

export async function saveChatHistory(
  docId: string,
  messages: StoredChatMessage[]
): Promise<void> {
  const idbKey = `${CHAT_KEY_PREFIX}${docId}`;
  const idbResult = await idbSet(idbKey, messages);
  if (idbResult.available) {
    return;
  }

  const ls = getLocalStorage();
  if (!ls) return;
  try {
    ls.setItem(`${CHAT_LS_PREFIX}${docId}`, JSON.stringify(messages));
  } catch {
    // Ignore localStorage fallback errors for chat history.
  }
}

export async function loadChatHistory(docId: string): Promise<StoredChatMessage[]> {
  const idbKey = `${CHAT_KEY_PREFIX}${docId}`;
  const idbResult = await idbGet<StoredChatMessage[]>(idbKey);
  if (idbResult.available && Array.isArray(idbResult.value)) {
    return idbResult.value;
  }

  const ls = getLocalStorage();
  if (!ls) return [];
  try {
    const raw = ls.getItem(`${CHAT_LS_PREFIX}${docId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const messages = parsed as StoredChatMessage[];
    if (idbResult.available) {
      const migrated = await idbSet(idbKey, messages);
      if (migrated.ok) {
        try {
          ls.removeItem(`${CHAT_LS_PREFIX}${docId}`);
        } catch {
          // Ignore cleanup errors.
        }
      }
    }
    return messages;
  } catch {
    return [];
  }
}
