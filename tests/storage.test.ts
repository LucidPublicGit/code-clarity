// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClarityDocument } from '@shared/schema';
import type { StoredChatMessage } from '@/lib/storage';

type StorageModule = typeof import('@/lib/storage');

const LEGACY_DOC_LS_KEY = 'code-clarity.active-doc.v1';
const HAS_STORED_DOC_HINT_KEY = 'code-clarity.has-active-doc.v1';
const CHAT_LS_PREFIX = 'code-clarity.chat.v1:';

function makeDraftDoc(id = 'doc-storage-1', title = 'Storage Test Draft'): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id,
    title,
    summary: 'Draft document used for storage persistence tests.',
    createdAt: '2026-02-01T00:00:00.000Z',
    updatedAt: '2026-02-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'git',
      changelistId: 'PR #42',
      stats: { filesChanged: 1, additions: 3, deletions: 0 },
    },
    files: [
      {
        id: 'f1',
        path: 'src/storage-target.ts',
        language: 'typescript',
        status: 'modified',
        additions: 3,
        deletions: 0,
        lines: [
          { lineNumber: 1, text: 'export const version = 1;', change: 'added' },
          { lineNumber: 2, text: 'export const ready = true;', change: 'added' },
          { lineNumber: 3, text: 'export default ready;', change: 'added' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
  };
}

interface MockIndexedDbOptions {
  failOpenMode?: 'error' | 'blocked' | 'throw';
  putError?: DOMException | Error;
  getError?: boolean;
}

interface MockIndexedDbHandle {
  factory: Pick<IDBFactory, 'open'>;
  stores: Map<string, Map<string, unknown>>;
  setPutError: (err: DOMException | Error | undefined) => void;
  closeAll: () => void;
}

function createMockIndexedDB(options: MockIndexedDbOptions = {}): MockIndexedDbHandle {
  const stores = new Map<string, Map<string, unknown>>();
  const openDbs: Array<{ onclose: (() => void) | null; close: () => void }> = [];
  let activePutError = options.putError;

  const factory: Pick<IDBFactory, 'open'> = {
    open() {
      if (options.failOpenMode === 'throw') {
        throw new Error('IndexedDB open blocked by security policy');
      }

      const request: {
        result: unknown;
        error: DOMException | null;
        onupgradeneeded: (() => void) | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
        onblocked: (() => void) | null;
      } = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };

      if (options.failOpenMode === 'error' || options.failOpenMode === 'blocked') {
        queueMicrotask(() => {
          if (options.failOpenMode === 'error') {
            request.onerror?.();
          } else {
            request.onblocked?.();
          }
        });
        return request as unknown as IDBOpenDBRequest;
      }

      const db = {
        onversionchange: null as (() => void) | null,
        onclose: null as (() => void) | null,
        objectStoreNames: {
          contains(name: string) {
            return stores.has(name);
          },
        },
        createObjectStore(name: string) {
          if (!stores.has(name)) {
            stores.set(name, new Map());
          }
          return {};
        },
        close() {
          db.onclose?.();
        },
        transaction(storeName: string) {
          const map = stores.get(storeName) ?? new Map<string, unknown>();
          const tx = {
            error: null as DOMException | Error | null,
            oncomplete: null as (() => void) | null,
            onabort: null as (() => void) | null,
            onerror: null as (() => void) | null,
            objectStore() {
              return {
                get(key: string) {
                  const req = {
                    result: map.get(key),
                    error: null as DOMException | null,
                    onsuccess: null as (() => void) | null,
                    onerror: null as (() => void) | null,
                  };
                  queueMicrotask(() => {
                    if (options.getError) {
                      req.onerror?.();
                    } else {
                      req.onsuccess?.();
                      tx.oncomplete?.();
                    }
                  });
                  return req;
                },
                put(value: unknown, key: string) {
                  const req = {
                    result: key,
                    error: null as DOMException | Error | null,
                    onsuccess: null as (() => void) | null,
                    onerror: null as (() => void) | null,
                  };
                  if (activePutError) {
                    const err = activePutError;
                    req.error = err;
                    tx.error = err;
                    queueMicrotask(() => {
                      tx.onabort?.();
                    });
                    return req;
                  }
                  map.set(key, structuredClone(value));
                  queueMicrotask(() => {
                    req.onsuccess?.();
                    tx.oncomplete?.();
                  });
                  return req;
                },
                delete(key: string) {
                  map.delete(key);
                  const req = {
                    result: undefined,
                    error: null as DOMException | null,
                    onsuccess: null as (() => void) | null,
                    onerror: null as (() => void) | null,
                  };
                  queueMicrotask(() => {
                    req.onsuccess?.();
                    tx.oncomplete?.();
                  });
                  return req;
                },
              };
            },
          };
          return tx;
        },
      };

      openDbs.push(db);
      request.result = db;

      queueMicrotask(() => {
        if (!stores.has('kv')) {
          request.onupgradeneeded?.();
        }
        request.onsuccess?.();
      });

      return request as unknown as IDBOpenDBRequest;
    },
  };

  return {
    factory,
    stores,
    setPutError(err) {
      activePutError = err;
    },
    closeAll() {
      for (const db of openDbs) {
        db.close();
      }
      openDbs.length = 0;
    },
  };
}

describe('src/lib/storage', () => {
  let mockIdb: MockIndexedDbHandle | null = null;
  let storageMod: StorageModule;

  beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    storageMod = await import('@/lib/storage');
  });

  afterEach(() => {
    mockIdb?.closeAll();
    mockIdb = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  describe('IndexedDB persistence lifecycle', () => {
    it('saves, updates, loads, and clears active documents in IndexedDB while maintaining the sync hint', async () => {
      mockIdb = createMockIndexedDB();
      vi.stubGlobal('indexedDB', mockIdb.factory);

      expect(storageMod.hasStoredDocumentHint()).toBe(false);
      expect(await storageMod.loadActiveDocument()).toBeNull();

      const draftV1 = makeDraftDoc('doc-1', 'Draft v1');
      expect(await storageMod.saveActiveDocument(draftV1)).toEqual({ ok: true });
      expect(storageMod.hasStoredDocumentHint()).toBe(true);
      expect(localStorage.getItem(HAS_STORED_DOC_HINT_KEY)).toBe('1');
      expect(localStorage.getItem(LEGACY_DOC_LS_KEY)).toBeNull();
      expect(await storageMod.loadActiveDocument()).toEqual(draftV1);

      // Overwrite with updated draft
      const draftV2 = makeDraftDoc('doc-1', 'Draft v2');
      expect(await storageMod.saveActiveDocument(draftV2)).toEqual({ ok: true });
      expect(await storageMod.loadActiveDocument()).toEqual(draftV2);

      // Clear removes IndexedDB key, hint, and any stale legacy key
      localStorage.setItem(LEGACY_DOC_LS_KEY, 'stale-data');
      await storageMod.clearActiveDocument();
      expect(storageMod.hasStoredDocumentHint()).toBe(false);
      expect(localStorage.getItem(HAS_STORED_DOC_HINT_KEY)).toBeNull();
      expect(localStorage.getItem(LEGACY_DOC_LS_KEY)).toBeNull();
      expect(mockIdb.stores.get('kv')?.has('active-doc')).toBe(false);
      expect(await storageMod.loadActiveDocument()).toBeNull();
    });

    it('persists and isolates chat histories per docId in IndexedDB', async () => {
      mockIdb = createMockIndexedDB();
      vi.stubGlobal('indexedDB', mockIdb.factory);

      const chatA: StoredChatMessage[] = [
        { id: 'm1', role: 'user', text: 'Why is this clamped?' },
        { id: 'm2', role: 'assistant', text: 'To prevent overflow.', contextLabel: 'file:f1' },
      ];
      const chatB: StoredChatMessage[] = [{ id: 'm3', role: 'user', text: 'Other doc question' }];

      await storageMod.saveChatHistory('doc-a', chatA);
      await storageMod.saveChatHistory('doc-b', chatB);

      expect(await storageMod.loadChatHistory('doc-a')).toEqual(chatA);
      expect(await storageMod.loadChatHistory('doc-b')).toEqual(chatB);
      expect(await storageMod.loadChatHistory('doc-missing')).toEqual([]);
      expect(localStorage.getItem(`${CHAT_LS_PREFIX}doc-a`)).toBeNull();
    });

    it('surfaces a friendly QuotaExceededError message when IndexedDB write aborts on quota', async () => {
      mockIdb = createMockIndexedDB({
        putError: new DOMException('Disk quota exceeded', 'QuotaExceededError'),
      });
      vi.stubGlobal('indexedDB', mockIdb.factory);

      const res = await storageMod.saveActiveDocument(makeDraftDoc());
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/storage quota exceeded/i);
      expect(storageMod.hasStoredDocumentHint()).toBe(false);
    });
  });

  describe('fallback to localStorage when IndexedDB is unavailable', () => {
    it('falls back to localStorage for drafts and chat history when indexedDB is undefined', async () => {
      vi.stubGlobal('indexedDB', undefined);

      const doc = makeDraftDoc('doc-ls-1', 'LocalStorage Fallback Draft');
      expect(await storageMod.saveActiveDocument(doc)).toEqual({ ok: true });
      expect(storageMod.hasStoredDocumentHint()).toBe(true);
      expect(localStorage.getItem(LEGACY_DOC_LS_KEY)).toBe(JSON.stringify(doc));
      expect(await storageMod.loadActiveDocument()).toEqual(doc);

      const msgs: StoredChatMessage[] = [{ id: 'c1', role: 'user', text: 'Fallback chat' }];
      await storageMod.saveChatHistory(doc.id, msgs);
      expect(localStorage.getItem(`${CHAT_LS_PREFIX}${doc.id}`)).toBe(JSON.stringify(msgs));
      expect(await storageMod.loadChatHistory(doc.id)).toEqual(msgs);

      await storageMod.clearActiveDocument();
      expect(storageMod.hasStoredDocumentHint()).toBe(false);
      expect(localStorage.getItem(LEGACY_DOC_LS_KEY)).toBeNull();
      expect(await storageMod.loadActiveDocument()).toBeNull();
    });

    it.each(['error', 'blocked', 'throw'] as const)(
      'falls back to localStorage when indexedDB.open fails via %s',
      async (mode) => {
        mockIdb = createMockIndexedDB({ failOpenMode: mode });
        vi.stubGlobal('indexedDB', mockIdb.factory);

        const doc = makeDraftDoc(`doc-fail-${mode}`);
        const saveRes = await storageMod.saveActiveDocument(doc);
        expect(saveRes).toEqual({ ok: true });
        expect(localStorage.getItem(LEGACY_DOC_LS_KEY)).toBe(JSON.stringify(doc));
        expect(await storageMod.loadActiveDocument()).toEqual(doc);
      }
    );

    it('returns a structured error when both IndexedDB and localStorage are unavailable', async () => {
      vi.stubGlobal('indexedDB', undefined);
      vi.stubGlobal('localStorage', undefined);

      expect(storageMod.hasStoredDocumentHint()).toBe(false);
      const res = await storageMod.saveActiveDocument(makeDraftDoc());
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/unavailable/i);
      expect(await storageMod.loadActiveDocument()).toBeNull();
      expect(await storageMod.loadChatHistory('doc-none')).toEqual([]);
    });

    it('surfaces QuotaExceededError when localStorage.setItem throws in fallback mode', async () => {
      vi.stubGlobal('indexedDB', undefined);
      const throwingStorage: Storage = {
        length: 0,
        clear() {},
        getItem() {
          return null;
        },
        key() {
          return null;
        },
        removeItem() {},
        setItem() {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        },
      };
      vi.stubGlobal('localStorage', throwingStorage);

      const res = await storageMod.saveActiveDocument(makeDraftDoc());
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/storage quota exceeded/i);
    });
  });

  describe('migration from legacy localStorage keys', () => {
    it('migrates legacy active document from localStorage into IndexedDB and deletes the legacy key', async () => {
      mockIdb = createMockIndexedDB();
      vi.stubGlobal('indexedDB', mockIdb.factory);

      const legacyDoc = makeDraftDoc('doc-legacy', 'Legacy LocalStorage Draft');
      localStorage.setItem(LEGACY_DOC_LS_KEY, JSON.stringify(legacyDoc));

      expect(storageMod.hasStoredDocumentHint()).toBe(true);

      const loaded = await storageMod.loadActiveDocument();
      expect(loaded).toEqual(legacyDoc);

      // Migrated to IndexedDB, legacy key removed, sync hint preserved
      expect(localStorage.getItem(LEGACY_DOC_LS_KEY)).toBeNull();
      expect(localStorage.getItem(HAS_STORED_DOC_HINT_KEY)).toBe('1');
      expect(mockIdb.stores.get('kv')?.get('active-doc')).toEqual(legacyDoc);

      // Subsequent loads read directly from IndexedDB
      expect(await storageMod.loadActiveDocument()).toEqual(legacyDoc);
    });

    it('migrates legacy chat history from localStorage into IndexedDB and cleans up the legacy key', async () => {
      mockIdb = createMockIndexedDB();
      vi.stubGlobal('indexedDB', mockIdb.factory);

      const legacyMsgs: StoredChatMessage[] = [
        { id: 'lm1', role: 'user', text: 'Legacy question' },
        { id: 'lm2', role: 'assistant', text: 'Legacy answer' },
      ];
      localStorage.setItem(`${CHAT_LS_PREFIX}doc-chat-mig`, JSON.stringify(legacyMsgs));

      const loaded = await storageMod.loadChatHistory('doc-chat-mig');
      expect(loaded).toEqual(legacyMsgs);
      expect(localStorage.getItem(`${CHAT_LS_PREFIX}doc-chat-mig`)).toBeNull();
      expect(mockIdb.stores.get('kv')?.get('chat:doc-chat-mig')).toEqual(legacyMsgs);
    });

    it('preserves the legacy localStorage key if migration write into IndexedDB fails', async () => {
      mockIdb = createMockIndexedDB();
      vi.stubGlobal('indexedDB', mockIdb.factory);
      mockIdb.setPutError(new DOMException('Quota exceeded', 'QuotaExceededError'));

      const legacyDoc = makeDraftDoc('doc-preserve', 'Keep Legacy On Migration Error');
      localStorage.setItem(LEGACY_DOC_LS_KEY, JSON.stringify(legacyDoc));

      const loaded = await storageMod.loadActiveDocument();
      expect(loaded).toEqual(legacyDoc);
      // Because IDB put failed, legacy localStorage copy must remain intact
      expect(localStorage.getItem(LEGACY_DOC_LS_KEY)).toBe(JSON.stringify(legacyDoc));
    });
  });

  describe('graceful recovery from corrupt or malformed stored data', () => {
    it('returns null and clears hint when legacy active document JSON is malformed or non-object', async () => {
      vi.stubGlobal('indexedDB', undefined);

      for (const badPayload of ['{corrupt json', '"just-a-string"', '12345', 'null', '']) {
        localStorage.clear();
        localStorage.setItem(HAS_STORED_DOC_HINT_KEY, '1');
        localStorage.setItem(LEGACY_DOC_LS_KEY, badPayload);

        const loaded = await storageMod.loadActiveDocument();
        expect(loaded).toBeNull();
        expect(localStorage.getItem(HAS_STORED_DOC_HINT_KEY)).toBeNull();
      }
    });

    it('returns empty array when stored chat history JSON is corrupt or not an array', async () => {
      vi.stubGlobal('indexedDB', undefined);

      for (const badChat of ['{not valid json', '{"role":"user"}', '"hello"', '42']) {
        localStorage.setItem(`${CHAT_LS_PREFIX}doc-corrupt`, badChat);
        expect(await storageMod.loadChatHistory('doc-corrupt')).toEqual([]);
      }
    });

    it('recovers cleanly when IndexedDB holds corrupt non-object/non-array entries or read errors', async () => {
      mockIdb = createMockIndexedDB();
      vi.stubGlobal('indexedDB', mockIdb.factory);

      // Initialize store then inject corrupt entries directly
      await storageMod.saveActiveDocument(makeDraftDoc());
      mockIdb.stores.get('kv')?.set('active-doc', 'corrupt-string-not-an-object');
      mockIdb.stores.get('kv')?.set('chat:doc-1', { notAnArray: true });

      expect(await storageMod.loadActiveDocument()).toBeNull();
      expect(storageMod.hasStoredDocumentHint()).toBe(false);
      expect(await storageMod.loadChatHistory('doc-1')).toEqual([]);
    });

    it('falls back to legacy localStorage if IndexedDB get request fires onerror', async () => {
      mockIdb = createMockIndexedDB({ getError: true });
      vi.stubGlobal('indexedDB', mockIdb.factory);

      const fallbackDoc = makeDraftDoc('doc-err-fallback');
      localStorage.setItem(LEGACY_DOC_LS_KEY, JSON.stringify(fallbackDoc));

      const loaded = await storageMod.loadActiveDocument();
      expect(loaded).toEqual(fallbackDoc);
    });
  });
});
