import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { AISettings, ClarityDocument } from '@shared/schema';
import {
  resolveChatDispatch,
  resolveOpenAICompatibleCredentials,
} from '../server/aiProxyUpstream';
import { handleReadBundle, handleSaveBundle } from '../server/bundles';
import { CLI_CHAT_MAX_STDOUT_BYTES, streamCliChat } from '../server/cliRunner';
import { fetchSafeExternal } from '../server/safeFetch';
import { HttpError } from '../server/security';

function makeSampleBundle(id = 'hardening-bundle-1'): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id,
    title: `Hardening Bundle ${id}`,
    summary: 'Fixture bundle for server hardening tests.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'tester',
    vcs: {
      type: 'git',
      changelistId: 'HEAD',
      stats: { filesChanged: 1, additions: 1, deletions: 0 },
    },
    files: [
      {
        id: 'file-1',
        path: 'src/index.ts',
        language: 'typescript',
        status: 'modified',
        additions: 1,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'export const ok = true;', change: 'added' }],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
  };
}

function makeMockJsonRequest(bodyObj: unknown): http.IncomingMessage {
  const payload = JSON.stringify(bodyObj);
  const stream = Readable.from([Buffer.from(payload, 'utf-8')]) as unknown as http.IncomingMessage;
  stream.headers = {
    'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(payload)),
  };
  return stream;
}

function makeMockResponse(): {
  res: http.ServerResponse;
  result: { status: number; body: unknown };
} {
  const result: { status: number; body: unknown } = { status: 0, body: null };
  const res = {
    writableEnded: false,
    writeHead(status: number) {
      result.status = status;
      return this;
    },
    end(chunk?: string | Buffer) {
      this.writableEnded = true;
      if (chunk !== undefined) {
        const text = typeof chunk === 'string' ? chunk : chunk.toString('utf-8');
        try {
          result.body = JSON.parse(text);
        } catch {
          result.body = text;
        }
      }
      return this;
    },
  } as unknown as http.ServerResponse;

  return { res, result };
}

describe('1. Strict provider validation (server/aiProxyUpstream.ts)', () => {
  const baseSettings: AISettings = {
    provider: 'openai-compatible',
    apiKey: 'test-key',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    useLocalBridge: true,
  };

  it('rejects provider "demo" with HttpError(400) instead of falling through to OpenAI', async () => {
    let caught: unknown;
    try {
      await resolveChatDispatch(
        { ...baseSettings, provider: 'demo' },
        'sys',
        [],
        'hello'
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(HttpError);
    expect((caught as HttpError).status).toBe(400);
    expect((caught as HttpError).message).toMatch(/demo/i);
  });

  it('rejects unrecognized providers (including "unknown-provider" and legacy "ollama") with HttpError(400)', async () => {
    for (const invalidProvider of ['unknown-provider', 'ollama', '']) {
      let caught: unknown;
      try {
        await resolveChatDispatch(
          { ...baseSettings, provider: invalidProvider as AISettings['provider'] },
          'sys',
          [],
          'hello'
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(HttpError);
      expect((caught as HttpError).status).toBe(400);
    }

    expect(() =>
      resolveOpenAICompatibleCredentials({ provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1' })
    ).toThrow(HttpError);
    expect(() =>
      resolveOpenAICompatibleCredentials({ provider: 'demo' })
    ).toThrow(HttpError);
  });

  it('routes supported providers ("openai-compatible", "truefoundry", "anthropic", "gemini") cleanly', async () => {
    const oai = await resolveChatDispatch(
      { ...baseSettings, provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:11434/v1' },
      'sys',
      [],
      'hello'
    );
    expect(oai.kind).toBe('openai');
    if (oai.kind === 'openai') {
      expect(oai.allowLoopback).toBe(true);
      expect(oai.isTrueFoundry).toBe(false);
    }

    const tf = await resolveChatDispatch(
      { ...baseSettings, provider: 'truefoundry', baseUrl: 'https://gateway.truefoundry.ai' },
      'sys',
      [],
      'hello'
    );
    expect(tf.kind).toBe('openai');
    if (tf.kind === 'openai') {
      expect(tf.allowLoopback).toBe(false);
      expect(tf.isTrueFoundry).toBe(true);
    }

    const anthropic = await resolveChatDispatch(
      { ...baseSettings, provider: 'anthropic', baseUrl: 'https://api.anthropic.com' },
      'sys',
      [],
      'hello'
    );
    expect(anthropic.kind).toBe('anthropic');

    const gemini = await resolveChatDispatch(
      {
        ...baseSettings,
        provider: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com',
      },
      'sys',
      [],
      'hello'
    );
    expect(gemini.kind).toBe('gemini');
  });
});

describe('2. Validated multi-address fallback (server/safeFetch.ts)', () => {
  let server: http.Server;
  let port: number;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf-8');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, method: req.method, path: req.url, body }));
      });
    });

    await new Promise<void>((resolve) => {
      // Bind strictly to IPv4 loopback so IPv6 ::1 on the same port fails with ECONNREFUSED
      server.listen(0, '127.0.0.1', () => resolve());
    });
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  it('falls back from a failing first validated address (::1) to a succeeding second validated address (127.0.0.1)', async () => {
    const dnsLookupImpl = vi.fn(async () => [
      { address: '::1', family: 6 },
      { address: '127.0.0.1', family: 4 },
    ]);

    const response = await fetchSafeExternal(
      `http://dualstack-fallback.test:${port}/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ping: 'pong' }),
      },
      {
        allowLoopback: true,
        dnsLookupImpl,
        timeoutMs: 5_000,
      }
    );

    expect(response.status).toBe(200);
    const data = (await response.json()) as {
      ok: boolean;
      method: string;
      path: string;
      body: string;
    };
    expect(data.ok).toBe(true);
    expect(data.method).toBe('POST');
    expect(data.path).toBe('/chat');
    expect(JSON.parse(data.body)).toEqual({ ping: 'pong' });
    expect(dnsLookupImpl).toHaveBeenCalledTimes(1);
  });

  it('still rejects hosts when any resolved address is a disallowed private/metadata IP (SSRF protection)', async () => {
    const dnsLookupImpl = vi.fn(async () => [
      { address: '169.254.169.254', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ]);

    await expect(
      fetchSafeExternal(
        `http://mixed-ssrf.test:${port}/chat`,
        { method: 'GET' },
        {
          allowLoopback: true,
          dnsLookupImpl,
          timeoutMs: 5_000,
        }
      )
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('3. Bounded stdout cap in streamCliChat (server/cliRunner.ts)', () => {
  it('enforces stdout byte cap, terminates child process, emits error once, and ends stream cleanly', async () => {
    expect(CLI_CHAT_MAX_STDOUT_BYTES).toBe(10 * 1024 * 1024);

    const events: Array<{ delta?: string; done?: boolean; error?: string }> = [];
    let endCount = 0;
    const eventsAfterEnd: Array<{ delta?: string; done?: boolean; error?: string }> = [];
    const controller = new AbortController();

    // Child script continuously writes 4 KB chunks until terminated
    const script =
      'const chunk = "A".repeat(4096); const iv = setInterval(() => process.stdout.write(chunk), 5);';

    await streamCliChat({
      dispatch: {
        kind: 'cli',
        provider: 'cli-claude',
        bin: process.execPath,
        args: ['-e', script],
        cwd: process.cwd(),
      },
      signal: controller.signal,
      timeoutMs: 10_000,
      maxStdoutBytes: 8_192,
      sendEvent: (payload) => {
        if (endCount > 0) {
          eventsAfterEnd.push(payload);
        }
        events.push(payload);
      },
      endStream: () => {
        endCount += 1;
      },
    });

    // Wait briefly to confirm no late post-close events fire after endStream
    await new Promise((r) => setTimeout(r, 80));

    expect(endCount).toBe(1);
    expect(eventsAfterEnd).toEqual([]);
    expect(events.some((e) => e.done)).toBe(false);
    const errorEvents = events.filter((e) => typeof e.error === 'string');
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0].error).toMatch(/exceeded.*limit/i);
  });

  it('streams normal output under the cap and emits done: true', async () => {
    const events: Array<{ delta?: string; done?: boolean; error?: string }> = [];
    let endCount = 0;
    const controller = new AbortController();

    await streamCliChat({
      dispatch: {
        kind: 'cli',
        provider: 'cli-claude',
        bin: process.execPath,
        args: ['-e', 'process.stdout.write("hello clarity");'],
        cwd: process.cwd(),
      },
      signal: controller.signal,
      timeoutMs: 10_000,
      maxStdoutBytes: 8_192,
      sendEvent: (payload) => events.push(payload),
      endStream: () => {
        endCount += 1;
      },
    });

    expect(endCount).toBe(1);
    expect(events.filter((e) => e.error)).toEqual([]);
    expect(events.map((e) => e.delta ?? '').join('')).toBe('hello clarity');
    expect(events[events.length - 1]).toEqual({ done: true });
  });
});

describe('4. Corrupt-JSON errors & atomic bundle saves (server/bundles.ts)', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-bundle-hardening-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('returns 404 for missing bundle (ENOENT) and 422 for existing corrupt JSON bundle', async () => {
    // 1. Missing bundle -> 404
    const missingMock = makeMockResponse();
    await handleReadBundle(
      'does-not-exist.clarity.json',
      { headers: {} } as http.IncomingMessage,
      missingMock.res,
      undefined,
      tempDir
    );
    expect(missingMock.result.status).toBe(404);
    expect((missingMock.result.body as { error?: string }).error).toMatch(/not found/i);

    // 2. Corrupt JSON on disk -> 422
    const corruptPath = path.join(tempDir, 'corrupt.clarity.json');
    await fs.writeFile(corruptPath, '{ "schemaVersion": "1.0", broken json', 'utf-8');

    const corruptMock = makeMockResponse();
    await handleReadBundle(
      'corrupt.clarity.json',
      { headers: {} } as http.IncomingMessage,
      corruptMock.res,
      undefined,
      tempDir
    );
    expect(corruptMock.result.status).toBe(422);
    expect((corruptMock.result.body as { error?: string }).error).toMatch(/corrupted|invalid json/i);
  });

  it('writes via a sibling temp file and atomically renames into place, leaving no temp files behind', async () => {
    const doc = makeSampleBundle('atomic-save-1');
    const realTempDir = await fs.realpath(tempDir);
    const writeFileSpy = vi.spyOn(fs, 'writeFile');
    const renameSpy = vi.spyOn(fs, 'rename');

    const mockRes = makeMockResponse();
    await handleSaveBundle(
      makeMockJsonRequest({ filename: 'atomic-demo', document: doc }),
      mockRes.res,
      undefined,
      tempDir
    );

    expect(mockRes.result.status).toBe(200);
    const targetPath = path.join(realTempDir, 'atomic-demo.clarity.json');

    expect(writeFileSpy).toHaveBeenCalledTimes(1);
    const writtenTempPath = String(writeFileSpy.mock.calls[0][0]);
    expect(path.dirname(writtenTempPath)).toBe(realTempDir);
    expect(writtenTempPath).not.toBe(targetPath);
    expect(path.basename(writtenTempPath)).toMatch(/^\.atomic-demo\.clarity\.json\.tmp-\d+-[0-9a-f]+$/);

    expect(renameSpy).toHaveBeenCalledTimes(1);
    expect(renameSpy).toHaveBeenCalledWith(writtenTempPath, targetPath);

    // Target file contains valid JSON and no temp files remain
    const saved = JSON.parse(await fs.readFile(targetPath, 'utf-8')) as ClarityDocument;
    expect(saved.id).toBe('atomic-save-1');
    const entries = await fs.readdir(tempDir);
    expect(entries.some((name) => name.includes('.tmp-'))).toBe(false);
  });

  it('cleans up the sibling temp file if atomic rename fails and preserves any existing bundle', async () => {
    const existingDoc = makeSampleBundle('original-doc');
    const targetPath = path.join(tempDir, 'preserve-demo.clarity.json');
    await fs.writeFile(targetPath, JSON.stringify(existingDoc, null, 2), 'utf-8');

    const updatedDoc = makeSampleBundle('updated-doc');
    vi.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('Simulated rename failure'));

    const mockRes = makeMockResponse();
    await expect(
      handleSaveBundle(
        makeMockJsonRequest({ filename: 'preserve-demo', document: updatedDoc }),
        mockRes.res,
        undefined,
        tempDir
      )
    ).rejects.toThrow('Simulated rename failure');

    // Existing bundle on disk is untouched and temp file was cleaned up
    const stillOnDisk = JSON.parse(await fs.readFile(targetPath, 'utf-8')) as ClarityDocument;
    expect(stillOnDisk.id).toBe('original-doc');
    const entries = await fs.readdir(tempDir);
    expect(entries.some((name) => name.includes('.tmp-'))).toBe(false);
  });
});
