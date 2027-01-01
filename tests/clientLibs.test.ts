import { afterEach, describe, expect, it, vi } from 'vitest';
import hljs from 'highlight.js/lib/core';
import type { AISettings, ClarityDocument } from '@shared/schema';
import { DEFAULT_AI_SETTINGS } from '@/lib/aiClient';
import {
  buildDeterministicTraces,
  generateTracesFromCL,
} from '@/lib/traceGenerator';
import {
  auditAssumptionsWithAI,
  formatReviewSummary,
} from '@/lib/reviewExporter';
import { highlightBlock, highlightLine } from '@/lib/highlight';
import {
  applyTheme,
  DEFAULT_THEME_STORAGE_KEY,
  loadTheme,
} from '@/lib/theme';
import {
  clearActiveDocument,
  hasStoredDocumentHint,
  loadActiveDocument,
  loadChatHistory,
  saveActiveDocument,
  saveChatHistory,
} from '@/lib/storage';

function makeClientDoc(): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'doc-client-1',
    title: 'Clamp Dash Velocity & Sync State',
    summary: 'Guards dash input and updates serialized state.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'perforce',
      changelistId: 'CL #5010',
      branchOrStream: '//Game/Main',
      stats: { filesChanged: 2, additions: 7, deletions: 1 },
    },
    files: [
      {
        id: 'file-core',
        path: 'Source/Movement/DashController.cpp',
        language: 'cpp',
        category: 'core',
        status: 'modified',
        additions: 5,
        deletions: 1,
        lines: [
          { lineNumber: 10, text: 'void UDashController::RequestDash(FVector Dir) {', change: 'context' },
          { lineNumber: 11, text: '  if (bIsCoolingDown || Dir.IsNearlyZero()) {', change: 'added' },
          { lineNumber: 12, text: '    return;', change: 'added' },
          { lineNumber: 13, text: '  }', change: 'added' },
          { lineNumber: 14, text: '  bWantsDash = true;', change: 'added' },
          { lineNumber: 15, text: '  DashVelocity = Dir * 1200.f;', change: 'added' },
          { lineNumber: 16, text: '}', change: 'context' },
        ],
      },
      {
        id: 'file-net',
        path: 'Source/Net/DashNetSync.cpp',
        language: 'cpp',
        category: 'wiring',
        status: 'modified',
        additions: 2,
        deletions: 0,
        lines: [
          { lineNumber: 20, text: 'void FDashPacket::Clear() {', change: 'context' },
          { lineNumber: 21, text: '  bWantsDash = false;', change: 'added' },
          { lineNumber: 22, text: '  NetSerializeCount = 0;', change: 'added' },
          { lineNumber: 23, text: '}', change: 'context' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [
      {
        id: 'c-dash',
        title: 'Dash Guard & Reset',
        category: 'Movement',
        difficulty: 'foundational',
        tldr: 'Prevents invalid dashes.',
        whyItMattersHere: 'Avoids zero-vector launches.',
        relatedFiles: ['DashController.cpp'],
        blocks: [],
      },
    ],
    traces: [],
    assumptions: [
      {
        id: 'asm-high',
        statement: 'DashDirection is normalized before scaling.',
        category: 'state',
        severity: 'high',
        ifViolated: 'Unbounded launch speed.',
        guardOrMitigation: 'Call GetSafeNormal().',
        status: 'flagged',
        anchor: { fileId: 'file-core', startLine: 15, label: 'DashController.cpp:15' },
      },
      {
        id: 'asm-med',
        statement: 'Packet pool calls Clear() before reuse.',
        category: 'lifetime',
        severity: 'medium',
        ifViolated: 'Stale dash trigger.',
        guardOrMitigation: 'Verify pool reset path.',
        status: 'flagged',
        anchor: { fileId: 'file-net', startLine: 20, label: 'DashNetSync.cpp:20' },
      },
    ],
    verification: {
      summary: 'Automated movement suite',
      cases: [
        { id: 'v1', name: 'Zero vector guard', kind: 'automated', status: 'pass', result: 'Passed' },
        { id: 'v2', name: 'Soak test', kind: 'manual', status: 'pending', result: 'Queued' },
      ],
    },
    qa: [
      {
        id: 'qa-open',
        question: 'Should we log rejected zero-vector inputs?',
        askedBy: 'bob',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['logging'],
        anchor: { fileId: 'file-core', startLine: 11, label: 'DashController.cpp:11' },
        createdAt: '2026-01-01T00:05:00.000Z',
      },
      {
        id: 'qa-local',
        question: 'Local reminder: double-check animation notify.',
        askedBy: 'me',
        role: 'local',
        status: 'answered',
        tags: [],
        answer: 'Will verify in editor.',
        createdAt: '2026-01-01T00:06:00.000Z',
      },
    ],
  };
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('src/lib/traceGenerator', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('buildDeterministicTraces generates Happy Path and Edge Case traces with valid line bounds and cross-linked branches', () => {
    const doc = makeClientDoc();
    const traces = buildDeterministicTraces(doc);

    expect(traces).toHaveLength(2);
    const [happy, edge] = traces;
    expect(happy.badge).toBe('Happy Path');
    expect(edge.badge).toBe('Edge Case');
    expect(happy.steps.length).toBeGreaterThan(0);
    expect(edge.steps.length).toBeGreaterThan(0);

    const fileMap = new Map(doc.files.map((f) => [f.id, f]));
    for (const trace of traces) {
      for (const step of trace.steps) {
        const file = fileMap.get(step.fileId);
        expect(file).toBeDefined();
        const lineNums = file!.lines.map((l) => l.lineNumber);
        const minL = Math.min(...lineNums);
        const maxL = Math.max(...lineNums);
        expect(step.startLine).toBeGreaterThanOrEqual(minL);
        expect(step.endLine).toBeLessThanOrEqual(maxL);
        expect(step.endLine).toBeGreaterThanOrEqual(step.startLine);
        expect(step.callStack.length).toBeGreaterThan(0);
      }
    }

    // Happy path has branch targeting Edge Case, and Edge Case links back to Happy Path
    const happyBranch = happy.steps.flatMap((s) => s.branches ?? [])[0];
    expect(happyBranch).toBeDefined();
    expect(happyBranch.targetTraceId).toBe(edge.id);
    expect(happyBranch.targetStepId).toBe(edge.steps[0].id);

    const returnBranch = edge.steps[edge.steps.length - 1].branches?.[0];
    expect(returnBranch?.targetTraceId).toBe(happy.id);

    // Empty files returns []
    expect(buildDeterministicTraces({ ...doc, files: [] })).toEqual([]);
  });

  it('generateTracesFromCL clamps out-of-range AI step/callStack/annotation lines and sanitizes broken branches', async () => {
    const doc = makeClientDoc();
    const aiJson = JSON.stringify([
      {
        id: 't-happy',
        title: 'AI Happy',
        badge: 'Happy Path',
        description: 'Happy flow',
        steps: [
          {
            id: 's1',
            title: 'Request dash',
            phase: 'Entry',
            fileId: 'DashController.cpp', // resolved by basename
            startLine: -5,
            endLine: 999,
            narrative: 'Checks cooldown.',
            whyThisMatters: 'Prevents spam.',
            callStack: [{ fn: 'RequestDash', fileId: 'file-core', fileName: 'DashController.cpp', line: 500 }],
            watches: [{ name: 'bWantsDash', value: 'true', scope: 'member' }],
            inlineAnnotations: [{ line: 1, label: 'clamped low', tone: 'invalid-tone' }],
            branches: [
              { id: 'b-bad', label: 'Broken target', condition: 'x', targetTraceId: 'does-not-exist' },
            ],
          },
        ],
      },
      {
        id: 't-edge',
        title: 'AI Edge',
        badge: 'Edge Case',
        description: 'Edge flow',
        steps: [
          {
            id: 'e1',
            title: 'Zero vector',
            phase: 'Guard',
            fileId: 'file-net',
            startLine: 1,
            endLine: 100,
            narrative: 'Resets packet.',
            whyThisMatters: 'Clears stale state.',
            callStack: [],
            watches: [],
          },
        ],
      },
    ]);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: aiJson } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    const settings: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      provider: 'openai-compatible',
      apiKey: 'sk-test',
      useLocalBridge: false,
    };

    const traces = await generateTracesFromCL({ doc, settings, bridgeOnline: false });
    expect(traces).toHaveLength(2);

    const s1 = traces[0].steps[0];
    expect(s1.fileId).toBe('file-core');
    expect(s1.startLine).toBe(10);
    expect(s1.endLine).toBe(16);
    expect(s1.callStack[0].line).toBe(16);
    expect(s1.inlineAnnotations?.[0]).toEqual({ line: 10, label: 'clamped low', tone: 'info' });
    // Broken branch stripped and replaced with auto-linked branch to second trace
    expect(s1.branches?.[0].targetTraceId).toBe('t-edge');
    expect(s1.branches?.[0].targetStepId).toBe('e1');

    const e1 = traces[1].steps[0];
    expect(e1.startLine).toBe(20);
    expect(e1.endLine).toBe(23);
  });
});

describe('src/lib/reviewExporter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('formats review summaries for Perforce Swarm, GitHub PR, and Slack', () => {
    const doc = makeClientDoc();
    const checkedFiles = new Set(['file-core']);
    const checkedConcepts = new Set(['c-dash']);

    const swarm = formatReviewSummary({
      doc,
      format: 'swarm',
      checkedFileIds: checkedFiles,
      checkedConceptIds: checkedConcepts,
      reviewerNotes: 'Looks clean once normalization is checked.',
      verdict: 'needs-changes',
    });
    expect(swarm).toContain('[NEEDS CHANGES] Code Clarity Review — CL #5010');
    expect(swarm).toContain('Files Reviewed (1/2):');
    expect(swarm).toContain('- [x] DashController.cpp (+5/-1)');
    expect(swarm).toContain('- [ ] DashNetSync.cpp (+2/-0)');
    expect(swarm).toContain('High-Severity / Flagged Assumptions:');
    expect(swarm).toContain('[UNANSWERED] (DashController.cpp:11)');
    expect(swarm).toContain('Looks clean once normalization is checked.');

    const github = formatReviewSummary({
      doc,
      format: 'github',
      checkedFileIds: checkedFiles,
      checkedConceptIds: checkedConcepts,
      reviewerNotes: 'Ship after soak test.',
      verdict: 'approve',
    });
    expect(github).toContain('### ✅ Approved — `CL #5010`: Clamp Dash Velocity & Sync State');
    expect(github).toContain('#### Review Checklist (1/2 files, 1/1 concepts)');
    expect(github).toContain('- [x] Concept: **Dash Guard & Reset**');
    expect(github).toContain('#### ⚠️ Flagged / Unverified Assumptions');
    expect(github).toContain('**Verification Evidence:** 1 passed · 0 failed · 1 pending');

    const slack = formatReviewSummary({
      doc,
      format: 'slack',
      checkedFileIds: checkedFiles,
      checkedConceptIds: checkedConcepts,
      reviewerNotes: 'Quick question on logging.',
      verdict: 'comment',
    });
    expect(slack).toContain(':speech_balloon: *Commented* — `CL #5010`');
    expect(slack).toContain('*Verified Coverage:* 1/2 files · 1/1 concepts');
    expect(slack).toContain('*Flagged / Unverified Risks:*');
    expect(slack).toContain('*Open / Local Q&A:*');
    expect(slack).toContain('Quick question on logging.');
  });

  it('parses and normalizes AI risk audit output from auditAssumptionsWithAI', async () => {
    const doc = makeClientDoc();
    const mockReply =
      'Here are the hidden risks:\n```json\n' +
      JSON.stringify([
        {
          statement: 'Cooldown timer could drift under hitches.',
          category: 'performance',
          severity: 'high',
          ifViolated: 'Players can double-dash.',
          guardOrMitigation: 'Clamp deltaTime.',
          status: 'flagged',
          anchor: { filePath: 'DashController.cpp', startLine: 11 },
        },
        {
          statement: 'Fallback fields normalize invalid enum values.',
          category: 'not-a-real-category',
          severity: 'critical',
          status: 'unknown',
        },
      ]) +
      '\n```';

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: mockReply } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    const results = await auditAssumptionsWithAI({
      doc,
      settings: {
        ...DEFAULT_AI_SETTINGS,
        provider: 'openai-compatible',
        apiKey: 'sk-test',
        useLocalBridge: false,
      },
      bridgeOnline: false,
    });

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      statement: 'Cooldown timer could drift under hitches.',
      category: 'performance',
      severity: 'high',
      status: 'flagged',
      anchor: {
        fileId: 'file-core',
        filePath: 'DashController.cpp',
        startLine: 11,
        endLine: 11,
        label: 'DashController.cpp:11',
      },
    });
    expect(results[1]).toMatchObject({
      category: 'state',
      severity: 'medium',
      status: 'unverified',
    });
  });
});

describe('src/lib/highlight', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('highlights known languages, falls back to escaped HTML for unknown languages, and handles empty lines', () => {
    expect(highlightLine('', 'typescript')).toBe('&nbsp;');

    const tsLine = highlightLine('export const count = 42;', 'typescript');
    expect(tsLine).toContain('hljs-keyword');
    expect(tsLine).toContain('42');

    const unknown = highlightLine('<script>alert("a & b")</script>', 'unknown-lang');
    expect(unknown).toBe('&lt;script&gt;alert("a &amp; b")&lt;/script&gt;');

    const block = highlightBlock('int x = 1 < 2;', 'plaintext');
    expect(block).toBe('int x = 1 &lt; 2;');
  });

  it('evicts cold LRU entries once cache exceeds 8000 entries while keeping hot entries cached', () => {
    const spy = vi.spyOn(hljs, 'highlight');

    const hotLine = 'const lruHotEntry = "stay-cached";';
    const coldLine = 'const lruColdEntry = "evict-me";';

    highlightLine(coldLine, 'typescript');
    highlightLine(hotLine, 'typescript');
    spy.mockClear();

    // Insert 8010 unique lines while periodically touching hotLine so it stays at the MRU end
    for (let i = 0; i < 8010; i++) {
      if (i % 2000 === 0) {
        highlightLine(hotLine, 'typescript');
      }
      highlightLine(`const lruFillerLine_${i} = ${i};`, 'typescript');
    }

    spy.mockClear();

    // Hot entry must be a cache hit (0 hljs.highlight calls)
    highlightLine(hotLine, 'typescript');
    expect(spy).toHaveBeenCalledTimes(0);

    // Cold entry was evicted so it triggers a fresh highlight call (1 call)
    highlightLine(coldLine, 'typescript');
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('src/lib/theme', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads and applies theme across documentElement, localStorage, custom keys, and window events', () => {
    const storage = createMemoryStorage();
    const classes = new Set<string>();
    const fakeRoot = {
      dataset: {} as Record<string, string>,
      style: { colorScheme: '' },
      classList: {
        toggle(name: string, force?: boolean) {
          if (force) classes.add(name);
          else classes.delete(name);
          return classes.has(name);
        },
      },
    };
    const dispatched: Array<{ type: string; detail: unknown }> = [];
    const fakeWindow = {
      dispatchEvent(ev: CustomEvent) {
        dispatched.push({ type: ev.type, detail: ev.detail });
        return true;
      },
    };

    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('document', { documentElement: fakeRoot });
    vi.stubGlobal('window', fakeWindow);

    expect(loadTheme()).toBe('dark');

    applyTheme('light');
    expect(fakeRoot.dataset.theme).toBe('light');
    expect(fakeRoot.style.colorScheme).toBe('light');
    expect(classes.has('light')).toBe(true);
    expect(classes.has('dark')).toBe(false);
    expect(storage.getItem(DEFAULT_THEME_STORAGE_KEY)).toBe('light');
    expect(loadTheme()).toBe('light');
    expect(dispatched).toEqual([{ type: 'code-clarity:theme', detail: 'light' }]);

    // Custom storage key isolation
    applyTheme('dark', 'custom.theme.key');
    expect(fakeRoot.dataset.theme).toBe('dark');
    expect(fakeRoot.style.colorScheme).toBe('dark');
    expect(classes.has('dark')).toBe(true);
    expect(classes.has('light')).toBe(false);
    expect(loadTheme('custom.theme.key')).toBe('dark');
    expect(loadTheme()).toBe('light');
  });
});

describe('src/lib/storage (IndexedDB-unavailable fallback)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('falls back cleanly to localStorage for document and chat persistence and maintains hasStoredDocumentHint', async () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('localStorage', storage);

    expect(hasStoredDocumentHint()).toBe(false);
    expect(await loadActiveDocument()).toBeNull();

    const doc = makeClientDoc();
    const saveRes = await saveActiveDocument(doc);
    expect(saveRes).toEqual({ ok: true });
    expect(hasStoredDocumentHint()).toBe(true);

    const loaded = await loadActiveDocument();
    expect(loaded).toEqual(doc);

    await saveChatHistory(doc.id, [{ id: 'm1', role: 'user', text: 'Hello?' }]);
    expect(await loadChatHistory(doc.id)).toEqual([{ id: 'm1', role: 'user', text: 'Hello?' }]);

    await clearActiveDocument();
    expect(hasStoredDocumentHint()).toBe(false);
    expect(await loadActiveDocument()).toBeNull();
  });

  it('returns an error gracefully when both IndexedDB and localStorage are unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('localStorage', undefined);

    expect(hasStoredDocumentHint()).toBe(false);
    const saveRes = await saveActiveDocument(makeClientDoc());
    expect(saveRes.ok).toBe(false);
    expect(saveRes.error).toMatch(/unavailable/i);
    expect(await loadActiveDocument()).toBeNull();
    expect(await loadChatHistory('doc-1')).toEqual([]);
  });
});

interface MockIndexedDbHandle {
  factory: Pick<IDBFactory, 'open'>;
  stores: Map<string, Map<string, unknown>>;
  closeAll: () => void;
}

function createMemoryIndexedDB(): MockIndexedDbHandle {
  const stores = new Map<string, Map<string, unknown>>();
  const openDbs: Array<{ onclose: (() => void) | null; close: () => void }> = [];

  const factory: Pick<IDBFactory, 'open'> = {
    open() {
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
            error: null as DOMException | null,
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
                    req.onsuccess?.();
                    tx.oncomplete?.();
                  });
                  return req;
                },
                put(value: unknown, key: string) {
                  map.set(key, structuredClone(value));
                  const req = {
                    result: key,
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
    closeAll() {
      for (const db of openDbs) {
        db.close();
      }
      openDbs.length = 0;
    },
  };
}

describe('src/lib/storage (IndexedDB persistence & legacy migration)', () => {
  let mockIdb: MockIndexedDbHandle | null = null;

  afterEach(() => {
    mockIdb?.closeAll();
    mockIdb = null;
    vi.unstubAllGlobals();
  });

  it('persists, loads, and clears active documents in IndexedDB without writing legacy localStorage payload', async () => {
    mockIdb = createMemoryIndexedDB();
    const storage = createMemoryStorage();
    vi.stubGlobal('indexedDB', mockIdb.factory);
    vi.stubGlobal('localStorage', storage);

    const doc = makeClientDoc();
    expect(hasStoredDocumentHint()).toBe(false);
    expect(await loadActiveDocument()).toBeNull();

    const saveRes = await saveActiveDocument(doc);
    expect(saveRes).toEqual({ ok: true });
    expect(hasStoredDocumentHint()).toBe(true);
    expect(storage.getItem('code-clarity.active-doc.v1')).toBeNull();
    expect(mockIdb.stores.get('kv')?.get('active-doc')).toEqual(doc);

    const loaded = await loadActiveDocument();
    expect(loaded).toEqual(doc);

    await clearActiveDocument();
    expect(hasStoredDocumentHint()).toBe(false);
    expect(mockIdb.stores.get('kv')?.has('active-doc')).toBe(false);
    expect(await loadActiveDocument()).toBeNull();
  });

  it('migrates a legacy localStorage active document into IndexedDB and removes the legacy key', async () => {
    mockIdb = createMemoryIndexedDB();
    const storage = createMemoryStorage();
    vi.stubGlobal('indexedDB', mockIdb.factory);
    vi.stubGlobal('localStorage', storage);

    const legacyDoc = makeClientDoc();
    storage.setItem('code-clarity.active-doc.v1', JSON.stringify(legacyDoc));
    expect(hasStoredDocumentHint()).toBe(true);

    const migrated = await loadActiveDocument();
    expect(migrated).toEqual(legacyDoc);

    // Legacy localStorage entry is cleaned up and data now lives in IndexedDB
    expect(storage.getItem('code-clarity.active-doc.v1')).toBeNull();
    expect(hasStoredDocumentHint()).toBe(true);
    expect(mockIdb.stores.get('kv')?.get('active-doc')).toEqual(legacyDoc);

    // Subsequent load reads straight from IndexedDB
    const reloaded = await loadActiveDocument();
    expect(reloaded).toEqual(legacyDoc);
  });
});
