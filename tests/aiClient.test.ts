import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildDocumentContext,
  DEFAULT_AI_SETTINGS,
  discoverGatewayModels,
  extractJsonFromText,
  getProviderDisplayLabel,
  isDemoProvider,
  runAICompletion,
  streamAICompletion,
} from '@/lib/aiClient';
import type { AIProviderKind, AISettings, ClarityDocument } from '@shared/schema';

function makeSettings(overrides: Partial<AISettings> = {}): AISettings {
  return {
    ...DEFAULT_AI_SETTINGS,
    ...overrides,
  };
}

function makeRichDoc(): ClarityDocument {
  const helperLines = Array.from({ length: 40 }, (_, i) => ({
    lineNumber: i + 1,
    text: `export const line_${i + 1} = ${i + 1};`,
    change: i + 1 === 25 ? ('added' as const) : ('context' as const),
  }));

  return {
    schemaVersion: '1.0',
    id: 'doc-ctx-1',
    title: 'Reconcile Networked Dash',
    summary: 'Adds deterministic cooldown clamping and rollback checks.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'perforce',
      changelistId: 'CL #48219',
      stats: { filesChanged: 2, additions: 12, deletions: 3 },
    },
    files: [
      {
        id: 'file-core',
        path: 'src/core/movement.ts',
        language: 'typescript',
        status: 'modified',
        category: 'core',
        summary: 'Primary movement tick logic',
        additions: 10,
        deletions: 2,
        lines: [
          { lineNumber: 1, text: 'export function tickMove(dt: number) {', change: 'context' },
          { lineNumber: 2, text: '  const clamped = Math.max(0, dt);', change: 'added' },
          { lineNumber: 3, text: '  const oldVal = dt;', change: 'removed' },
          { lineNumber: 4, text: '  return clamped;', change: 'context' },
          { lineNumber: 5, text: '}', change: 'context' },
        ],
      },
      {
        id: 'file-helper',
        path: 'src/utils/helper.ts',
        language: 'typescript',
        status: 'modified',
        category: 'test',
        summary: 'Helper utilities',
        additions: 2,
        deletions: 1,
        lines: helperLines,
      },
    ],
    conceptProposals: [],
    concepts: [
      {
        id: 'c-1',
        title: 'Client-Side Prediction',
        category: 'Networking',
        difficulty: 'intermediate',
        tldr: 'Predicts moves locally.',
        whyItMattersHere: 'Prevents rubber-banding.',
        relatedFiles: ['movement.ts'],
        blocks: [],
      },
    ],
    traces: [
      {
        id: 't-1',
        title: 'Dash Happy Path',
        badge: 'Happy Path',
        description: 'Normal dash execution',
        steps: [
          {
            id: 's-1',
            title: 'Validate input',
            phase: 'Entry',
            fileId: 'file-core',
            startLine: 1,
            endLine: 4,
            narrative: 'Checks cooldown.',
            whyThisMatters: 'Prevents double-dash.',
            callStack: [],
            watches: [],
          },
          {
            id: 's-2',
            title: 'Apply impulse',
            phase: 'Commit',
            fileId: 'file-core',
            startLine: 2,
            endLine: 4,
            narrative: 'Applies velocity.',
            whyThisMatters: 'Moves character.',
            callStack: [],
            watches: [],
          },
        ],
      },
    ],
    assumptions: [
      {
        id: 'asm-1',
        statement: 'dt is always non-negative',
        category: 'state',
        severity: 'high',
        ifViolated: 'Cooldown increases instead of decreasing',
        guardOrMitigation: 'Clamped with Math.max(0, dt)',
        status: 'flagged',
        anchor: { fileId: 'file-core', startLine: 2, label: 'movement.ts:2' },
      },
    ],
    decisions: [
      {
        id: 'dec-1',
        title: 'Clamp vs Reject Negative dt',
        context: 'Clock skew edge case',
        chosenApproach: 'Clamp to 0',
        rationale: 'Avoids dropping the entire movement frame',
        alternatives: [],
      },
    ],
    verification: {
      summary: 'Unit + soak tests passing',
      cases: [
        { id: 'v-1', name: 'Cooldown unit test', kind: 'automated', status: 'pass', result: 'OK' },
        { id: 'v-2', name: 'Packet loss soak', kind: 'manual', status: 'pending', result: 'Queued' },
      ],
    },
    qa: [
      {
        id: 'qa-1',
        question: 'Does clamping hide upstream clock bugs?',
        askedBy: 'bob',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['clock'],
        anchor: { fileId: 'file-core', startLine: 2, label: 'movement.ts:2' },
        createdAt: '2026-01-01T00:05:00.000Z',
      },
    ],
  };
}

describe('isDemoProvider', () => {
  it('returns true only when provider is demo', () => {
    expect(isDemoProvider(makeSettings({ provider: 'demo' }))).toBe(true);

    const nonDemoProviders: AIProviderKind[] = [
      'truefoundry',
      'openai-compatible',
      'anthropic',
      'gemini',
      'cli-claude',
      'cli-codex',
      'cli-gemini',
    ];
    for (const provider of nonDemoProviders) {
      expect(isDemoProvider(makeSettings({ provider }))).toBe(false);
    }
  });
});

describe('getProviderDisplayLabel', () => {
  it('formats labels for every provider kind with and without model', () => {
    expect(getProviderDisplayLabel(makeSettings({ provider: 'demo' }))).toBe('Offline Demo');
    expect(getProviderDisplayLabel(makeSettings({ provider: 'cli-gemini' }))).toBe('Gemini CLI');
    expect(getProviderDisplayLabel(makeSettings({ provider: 'cli-codex' }))).toBe('Codex CLI');
    expect(getProviderDisplayLabel(makeSettings({ provider: 'cli-claude' }))).toBe('Claude Code');

    expect(
      getProviderDisplayLabel(makeSettings({ provider: 'truefoundry', model: 'openai-main/gpt-4o' }))
    ).toBe('TrueFoundry (openai-main/gpt-4o)');
    expect(getProviderDisplayLabel(makeSettings({ provider: 'truefoundry', model: '' }))).toBe(
      'TrueFoundry'
    );

    expect(
      getProviderDisplayLabel(makeSettings({ provider: 'openai-compatible', model: 'llama3' }))
    ).toBe('llama3');
    expect(
      getProviderDisplayLabel(makeSettings({ provider: 'openai-compatible', model: '' }))
    ).toBe('OpenAI-Compatible');

    expect(
      getProviderDisplayLabel(makeSettings({ provider: 'anthropic', model: 'claude-sonnet-4' }))
    ).toBe('claude-sonnet-4');
    expect(getProviderDisplayLabel(makeSettings({ provider: 'anthropic', model: '' }))).toBe(
      'Anthropic'
    );

    expect(
      getProviderDisplayLabel(makeSettings({ provider: 'gemini', model: 'gemini-2.5-pro' }))
    ).toBe('gemini-2.5-pro');
    expect(getProviderDisplayLabel(makeSettings({ provider: 'gemini', model: '' }))).toBe(
      'Gemini API'
    );
  });
});

describe('buildDocumentContext', () => {
  it('includes CL metadata, concepts, traces, assumptions, decisions, verification, Q&A, and diff lines', () => {
    const ctx = buildDocumentContext(makeRichDoc());

    expect(ctx).toContain('CL: CL #48219 (perforce) — Reconcile Networked Dash');
    expect(ctx).toContain('Summary: Adds deterministic cooldown clamping and rollback checks.');
    expect(ctx).toContain('Stats: 2 file(s), +12/-3');
    expect(ctx).toContain('Concepts: Client-Side Prediction (Networking)');
    expect(ctx).toContain('Traces: Dash Happy Path [2 steps: Entry -> Commit]');
    expect(ctx).toContain('[HIGH/flagged @ movement.ts:2] dt is always non-negative');
    expect(ctx).toContain('Design Decisions: Clamp vs Reject Negative dt: chose Clamp to 0');
    expect(ctx).toContain('Verification: 1/2 passed — Unit + soak tests passing');
    expect(ctx).toContain('[unanswered @ movement.ts:2] Does clamping hide upstream clock bugs?');
    expect(ctx).toContain('+2:  const clamped = Math.max(0, dt);');
    expect(ctx).toContain('-3:  const oldVal = dt;');
  });

  it('prioritizes focused file and includes surrounding context lines around the focused line number', () => {
    const ctx = buildDocumentContext(makeRichDoc(), 'helper.ts:25');

    const helperIdx = ctx.indexOf('FILE helper.ts');
    const coreIdx = ctx.indexOf('FILE movement.ts');
    expect(helperIdx).toBeGreaterThan(-1);
    expect(coreIdx).toBeGreaterThan(-1);
    expect(helperIdx).toBeLessThan(coreIdx);

    // Focused around line 25 (±15 lines => lines 10..40)
    expect(ctx).toContain('Focus: helper.ts:25');
    expect(ctx).toContain('+25:export const line_25 = 25;');
    expect(ctx).toContain(' 24:export const line_24 = 24;');
    expect(ctx).not.toContain(' 5:export const line_5 = 5;');
  });

  it('respects maxFiles and maxChars truncation budget', () => {
    const oneFileCtx = buildDocumentContext(makeRichDoc(), undefined, { maxFiles: 1 });
    expect(oneFileCtx).toContain('FILE movement.ts');
    expect(oneFileCtx).not.toContain('FILE helper.ts');

    const longDoc = makeRichDoc();
    longDoc.files[0].lines = Array.from({ length: 20 }, (_, i) => ({
      lineNumber: i + 1,
      text: `export const veryLongLineIdentifier_${i + 1} = "${'x'.repeat(40)}";`,
      change: 'added' as const,
    }));
    const tightCtx = buildDocumentContext(longDoc, undefined, { maxChars: 950 });
    expect(tightCtx).toContain('...(truncated)');
  });
});

function createSseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

describe('extractJsonFromText', () => {
  it('parses raw JSON objects and arrays', () => {
    expect(extractJsonFromText<{ ok: boolean }>('{"ok":true}')).toEqual({ ok: true });
    expect(extractJsonFromText<number[]>('  [1, 2, 3]  ')).toEqual([1, 2, 3]);
  });

  it('extracts JSON from fenced markdown blocks', () => {
    const fenced = 'Here is the result:\n```json\n{"title": "Dash Fix", "steps": [1, 2]}\n```\nDone.';
    expect(extractJsonFromText<{ title: string; steps: number[] }>(fenced)).toEqual({
      title: 'Dash Fix',
      steps: [1, 2],
    });
  });

  it('extracts JSON surrounded by prose and handles escaped quotes and braces inside strings', () => {
    const wrapped =
      'Sure! Note {not json} here, actual payload: {"msg": "say \\"hi {world}\\" [ok]", "nested": {"x": 42}} — hope that helps!';
    expect(
      extractJsonFromText<{ msg: string; nested: { x: number } }>(wrapped)
    ).toEqual({
      msg: 'say "hi {world}" [ok]',
      nested: { x: 42 },
    });
  });

  it('returns null for empty or invalid JSON input', () => {
    expect(extractJsonFromText('')).toBeNull();
    expect(extractJsonFromText('   ')).toBeNull();
    expect(extractJsonFromText('No JSON payload here at all')).toBeNull();
    expect(extractJsonFromText('{unclosed: true')).toBeNull();
  });
});

describe('runAICompletion & streamAICompletion (mocked fetch)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends Gemini API key in x-goog-api-key header and NOT in URL query params for runAICompletion', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Gemini reply text' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const reply = await runAICompletion({
      settings: makeSettings({
        provider: 'gemini',
        apiKey: 'gem-secret-123',
        baseUrl: 'https://generativelanguage.googleapis.com',
        model: 'gemini-2.5-flash',
        useLocalBridge: false,
      }),
      systemPrompt: 'System instructions',
      userPrompt: 'Explain this CL',
      doc: makeRichDoc(),
      bridgeOnline: false,
    });

    expect(reply).toBe('Gemini reply text');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
    );
    expect(String(url)).not.toContain('key=');
    const headers = init?.headers as Record<string, string>;
    expect(headers['x-goog-api-key']).toBe('gem-secret-123');
  });

  it('streams Gemini SSE chunks with x-goog-api-key header and NOT ?key= in URL', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      createSseResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"Gemini"}]}}]}\n\n',
        'data: [DONE]\n\n',
      ])
    );
    vi.stubGlobal('fetch', fetchMock);

    const deltas: string[] = [];
    const result = await streamAICompletion({
      settings: makeSettings({
        provider: 'gemini',
        apiKey: 'gem-stream-secret',
        baseUrl: 'https://generativelanguage.googleapis.com',
        model: 'gemini-2.5-pro',
        useLocalBridge: false,
      }),
      systemPrompt: 'System',
      userPrompt: 'Stream please',
      doc: makeRichDoc(),
      bridgeOnline: false,
      onDelta: (chunk) => deltas.push(chunk),
    });

    expect(result).toBe('Hello Gemini');
    expect(deltas).toEqual(['Hello ', 'Gemini']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse'
    );
    expect(String(url)).not.toContain('key=');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('gem-stream-secret');
  });

  it('parses direct Anthropic SSE content_block_delta events and stops on message_stop', async () => {
    const fetchMock = vi.fn(async () =>
      createSseResponse([
        'event: message_start\ndata: {"type":"message_start"}\n\n',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Anthropic "}}\n',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"stream!"}}\n',
        'data: {"type":"message_stop"}\n',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ignored"}}\n',
      ])
    );
    vi.stubGlobal('fetch', fetchMock);

    const deltas: string[] = [];
    const result = await streamAICompletion({
      settings: makeSettings({
        provider: 'anthropic',
        apiKey: 'ant-key',
        baseUrl: 'https://api.anthropic.com',
        model: 'claude-sonnet-4-20250514',
        useLocalBridge: false,
      }),
      systemPrompt: 'System',
      userPrompt: 'Hi',
      doc: makeRichDoc(),
      bridgeOnline: false,
      onDelta: (chunk) => deltas.push(chunk),
    });

    expect(result).toBe('Anthropic stream!');
    expect(deltas).toEqual(['Anthropic ', 'stream!']);
  });

  it('parses direct OpenAI-compatible SSE chunks across split frames and handles abort cancellation', async () => {
    const fetchMock = vi.fn(async () =>
      createSseResponse([
        'data: {"choices":[{"delta":{"content":"Part 1"}}]}\n\n',
        'data: {"choices":[{"delta":{"con',
        'tent":" + Part 2"}}]}\n\ndata: [DONE]\n\n',
      ])
    );
    vi.stubGlobal('fetch', fetchMock);

    const deltas: string[] = [];
    const result = await streamAICompletion({
      settings: makeSettings({
        provider: 'openai-compatible',
        apiKey: 'sk-test',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
        useLocalBridge: false,
      }),
      systemPrompt: 'System',
      userPrompt: 'Hi',
      doc: makeRichDoc(),
      bridgeOnline: false,
      onDelta: (chunk) => deltas.push(chunk),
    });

    expect(result).toBe('Part 1 + Part 2');
    expect(deltas).toEqual(['Part 1', ' + Part 2']);

    // Verify abort cancellation halts mid-stream with AbortError
    const controller = new AbortController();
    const encoder = new TextEncoder();
    const abortStream = new ReadableStream<Uint8Array>({
      start(streamCtrl) {
        streamCtrl.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"First"}}]}\n\n'));
        // Leave stream open until cancelled
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(abortStream, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          })
      )
    );

    const abortedDeltas: string[] = [];
    await expect(
      streamAICompletion({
        settings: makeSettings({
          provider: 'openai-compatible',
          apiKey: 'sk-test',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-4o-mini',
          useLocalBridge: false,
        }),
        systemPrompt: 'System',
        userPrompt: 'Abort test',
        doc: makeRichDoc(),
        bridgeOnline: false,
        signal: controller.signal,
        onDelta: (chunk) => {
          abortedDeltas.push(chunk);
          controller.abort();
        },
      })
    ).rejects.toThrow(/abort/i);
    expect(abortedDeltas).toEqual(['First']);
  });
});

describe('discoverGatewayModels', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('falls back from /models to /v1/models and parses data.data format', async () => {
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.endsWith('/v1/models')) {
        return new Response(
          JSON.stringify({
            data: [{ id: 'gpt-4o' }, { id: 'claude-3-7' }, { id: 'gpt-4o' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const models = await discoverGatewayModels({
      baseUrl: 'https://gateway.example.com/',
      apiKey: 'gw-token',
      provider: 'truefoundry',
      bridgeOnline: false,
    });

    expect(requestedUrls).toEqual([
      'https://gateway.example.com/models',
      'https://gateway.example.com/v1/models',
    ]);
    expect(models).toEqual([
      { id: 'claude-3-7', label: 'claude-3-7' },
      { id: 'gpt-4o', label: 'gpt-4o' },
    ]);
  });

  it('parses data.models format (e.g. Ollama / custom gateways)', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          models: [{ name: 'llama3.2' }, { model: 'qwen2.5-coder' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const models = await discoverGatewayModels({
      baseUrl: 'http://localhost:11434/v1',
      apiKey: '',
      provider: 'openai-compatible',
      bridgeOnline: false,
    });

    expect(models).toEqual([
      { id: 'llama3.2', label: 'llama3.2' },
      { id: 'qwen2.5-coder', label: 'qwen2.5-coder' },
    ]);
  });
});
