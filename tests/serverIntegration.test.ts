import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { ClarityDocument } from '@shared/schema';
import { createBridgeServer } from '../server/index';

function makeSampleBundle(id = 'bundle-1'): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id,
    title: `Bundle ${id}`,
    summary: 'Integration test bundle.',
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
        lines: [{ lineNumber: 1, text: 'export const x = 1;', change: 'added' }],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
  };
}

function sendRawRequest(
  port: number,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: string | Buffer;
  }
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: options.method,
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        });
      }
    );

    req.on('error', (err) => {
      // If server replied early (e.g. 413) and closed socket while writing, let response finish
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EPIPE' || code === 'ECONNRESET') return;
      reject(err);
    });

    if (options.body !== undefined) {
      req.end(options.body);
    } else {
      req.end();
    }
  });
}

describe('Bridge server live HTTP integration', () => {
  let server: http.Server;
  let port: number;
  let baseUrl: string;
  let tempRoot: string;
  let bundlesDir: string;
  let distDir: string;
  let outsideDir: string;

  beforeAll(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-bridge-int-'));
    bundlesDir = path.join(tempRoot, 'bundles');
    distDir = path.join(tempRoot, 'dist');
    outsideDir = path.join(tempRoot, 'outside-secret');

    await fs.mkdir(bundlesDir, { recursive: true });
    await fs.mkdir(distDir, { recursive: true });
    await fs.mkdir(outsideDir, { recursive: true });

    await fs.writeFile(path.join(distDir, 'index.html'), '<html><body>Bridge OK</body></html>', 'utf-8');
    await fs.writeFile(
      path.join(outsideDir, 'secret.clarity.json'),
      JSON.stringify(makeSampleBundle('secret-outside')),
      'utf-8'
    );
    await fs.writeFile(path.join(outsideDir, 'secret.txt'), 'TOP SECRET', 'utf-8');

    // Symlinks escaping bundlesDir and distDir
    await fs.symlink(
      path.join(outsideDir, 'secret.clarity.json'),
      path.join(bundlesDir, 'escape.clarity.json')
    );
    await fs.symlink(
      path.join(outsideDir, 'secret.txt'),
      path.join(distDir, 'escape.txt')
    );

    server = createBridgeServer({ bundlesDir, distDir });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('GET /api/health returns 200 with ok: true, tools.gh boolean, and hardened security headers', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const data = (await res.json()) as {
      ok: boolean;
      service: string;
      tools: { git: boolean; p4: boolean; gh: boolean };
    };
    expect(data.ok).toBe(true);
    expect(data.service).toBe('code-clarity-bridge');
    expect(typeof data.tools.gh).toBe('boolean');
  });

  describe('Security / CSRF / Origin / Content-Type guards', () => {
    it('rejects cross-site or disallowed-Origin GET /api/bundles requests with 403', async () => {
      const badOriginGet = await sendRawRequest(port, {
        method: 'GET',
        path: '/api/bundles',
        headers: {
          Origin: 'https://evil.example',
        },
      });
      expect(badOriginGet.status).toBe(403);

      const crossSiteGet = await sendRawRequest(port, {
        method: 'GET',
        path: '/api/bundles',
        headers: {
          'Sec-Fetch-Site': 'cross-site',
        },
      });
      expect(crossSiteGet.status).toBe(403);
    });

    it('rejects POST /api/bundles with disallowed Origin, cross-site Sec-Fetch-Site, or non-JSON Content-Type', async () => {
      const badOrigin = await sendRawRequest(port, {
        method: 'POST',
        path: '/api/bundles',
        headers: {
          Origin: 'https://evil.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ filename: 'test', document: makeSampleBundle() }),
      });
      expect(badOrigin.status).toBe(403);

      const crossSite = await sendRawRequest(port, {
        method: 'POST',
        path: '/api/bundles',
        headers: {
          'Sec-Fetch-Site': 'cross-site',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ filename: 'test', document: makeSampleBundle() }),
      });
      expect(crossSite.status).toBe(403);

      const textPlain = await sendRawRequest(port, {
        method: 'POST',
        path: '/api/bundles',
        headers: {
          'Content-Type': 'text/plain',
        },
        body: JSON.stringify({ filename: 'test', document: makeSampleBundle() }),
      });
      expect(textPlain.status).toBe(415);
    });

    it('rejects POST /api/ai/cli-setup with evil Origin (403) or text/plain Content-Type (415)', async () => {
      const badOrigin = await sendRawRequest(port, {
        method: 'POST',
        path: '/api/ai/cli-setup',
        headers: {
          Origin: 'https://evil.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ provider: 'cli-gemini', action: 'login' }),
      });
      expect(badOrigin.status).toBe(403);

      const badContentType = await sendRawRequest(port, {
        method: 'POST',
        path: '/api/ai/cli-setup',
        headers: {
          'Content-Type': 'text/plain',
        },
        body: JSON.stringify({ provider: 'cli-gemini', action: 'login' }),
      });
      expect(badContentType.status).toBe(415);
    });

    it('rejects OPTIONS preflight with disallowed Origin (403) and allows loopback server origin (204)', async () => {
      const disallowed = await sendRawRequest(port, {
        method: 'OPTIONS',
        path: '/api/bundles',
        headers: { Origin: 'http://localhost:9999' },
      });
      expect(disallowed.status).toBe(403);

      const allowed = await sendRawRequest(port, {
        method: 'OPTIONS',
        path: '/api/bundles',
        headers: { Origin: `http://127.0.0.1:${port}` },
      });
      expect(allowed.status).toBe(204);
      expect(allowed.headers['access-control-allow-origin']).toBe(`http://127.0.0.1:${port}`);
    });
  });

  describe('Bundles CRUD & symlink escape prevention', () => {
    it('supports save -> list -> read -> rename -> delete lifecycle', async () => {
      const doc = makeSampleBundle('crud-1');

      // Save
      const saveRes = await fetch(`${baseUrl}/api/bundles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: 'crud-demo', document: doc }),
      });
      expect(saveRes.status).toBe(200);
      const saveData = (await saveRes.json()) as { filename: string };
      expect(saveData.filename).toBe('crud-demo.clarity.json');

      // List (should include crud-demo and omit escaping symlink)
      const listRes = await fetch(`${baseUrl}/api/bundles`);
      expect(listRes.status).toBe(200);
      const listData = (await listRes.json()) as { bundles: string[] };
      expect(listData.bundles).toContain('crud-demo.clarity.json');
      expect(listData.bundles).not.toContain('escape.clarity.json');

      // Read
      const readRes = await fetch(`${baseUrl}/api/bundles/crud-demo.clarity.json`);
      expect(readRes.status).toBe(200);
      const readData = (await readRes.json()) as { document: ClarityDocument };
      expect(readData.document.id).toBe('crud-1');

      // Rename
      const renameRes = await fetch(`${baseUrl}/api/bundles/crud-demo.clarity.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newFilename: 'crud-renamed' }),
      });
      expect(renameRes.status).toBe(200);
      const renameData = (await renameRes.json()) as { renamed: boolean; filename: string };
      expect(renameData).toMatchObject({ renamed: true, filename: 'crud-renamed.clarity.json' });

      // Delete
      const delRes = await fetch(`${baseUrl}/api/bundles/crud-renamed.clarity.json`, {
        method: 'DELETE',
      });
      expect(delRes.status).toBe(200);

      // Confirm removed
      const missingRes = await fetch(`${baseUrl}/api/bundles/crud-renamed.clarity.json`);
      expect(missingRes.status).toBe(404);
    });

    it('rejects an invalid/malformed Clarity document schema on POST /api/bundles with 400', async () => {
      const invalidDoc = {
        schemaVersion: '1.0',
        id: 'broken-doc',
        // Missing required title, summary, vcs, files, etc.
        files: 'not-an-array',
      };

      const res = await fetch(`${baseUrl}/api/bundles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: 'invalid-bundle', document: invalidDoc }),
      });
      expect(res.status).toBe(400);
      const data = (await res.json()) as { error?: string };
      expect(data.error).toBeTruthy();
    });

    it('blocks symlink escape reads from bundlesDir and distDir with 403', async () => {
      const bundleEscape = await fetch(`${baseUrl}/api/bundles/escape.clarity.json`);
      expect(bundleEscape.status).toBe(403);

      const staticEscape = await fetch(`${baseUrl}/escape.txt`);
      expect(staticEscape.status).toBe(403);

      // Legitimate file inside distDir still serves 200 with no-cache for index.html
      const okStatic = await fetch(`${baseUrl}/index.html`);
      expect(okStatic.status).toBe(200);
      expect(okStatic.headers.get('cache-control')).toBe('no-cache');
      expect(await okStatic.text()).toContain('Bridge OK');

      // Missing hashed JS asset must return 404 (not SPA index.html 200)
      const missingChunk = await fetch(`${baseUrl}/assets/DiffBrowserView-OLDHASH.js`);
      expect(missingChunk.status).toBe(404);
      expect(missingChunk.headers.get('content-type')).toContain('text/plain');
      expect(missingChunk.headers.get('cache-control')).toBe('no-store');
    });
  });

  describe('SSRF protection & TRUEFOUNDRY_API_KEY isolation', () => {
    it('rejects cloud metadata SSRF targets on /api/ai/discover-models with 400', async () => {
      const res = await fetch(`${baseUrl}/api/ai/discover-models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'openai-compatible',
          baseUrl: 'http://169.254.169.254/latest/meta-data',
        }),
      });
      expect(res.status).toBe(400);
      const data = (await res.json()) as { error: string };
      expect(data.error).toMatch(/Blocked base URL host/i);
    });

    it('refuses to leak process.env.TRUEFOUNDRY_API_KEY to an untrusted custom TrueFoundry baseUrl', async () => {
      const prevKey = process.env.TRUEFOUNDRY_API_KEY;
      const prevBase = process.env.TRUEFOUNDRY_BASE_URL;
      process.env.TRUEFOUNDRY_API_KEY = 'secret-test-key';
      delete process.env.TRUEFOUNDRY_BASE_URL;

      try {
        const res = await fetch(`${baseUrl}/api/ai/discover-models`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'truefoundry',
            baseUrl: 'https://untrusted.example.com/v1',
          }),
        });
        expect(res.status).toBe(400);
        const data = (await res.json()) as { error: string };
        expect(data.error).toMatch(/explicit API key is required/i);
      } finally {
        if (prevKey === undefined) delete process.env.TRUEFOUNDRY_API_KEY;
        else process.env.TRUEFOUNDRY_API_KEY = prevKey;
        if (prevBase === undefined) delete process.env.TRUEFOUNDRY_BASE_URL;
        else process.env.TRUEFOUNDRY_BASE_URL = prevBase;
      }
    });
  });

  describe('Payload size enforcement', () => {
    it('returns 413 Payload Too Large when JSON request exceeds 10 MB limit', async () => {
      const oversized = Buffer.concat([
        Buffer.from('{"pad":"'),
        Buffer.alloc(10 * 1024 * 1024 + 128, 0x61),
        Buffer.from('"}'),
      ]);

      const res = await sendRawRequest(port, {
        method: 'POST',
        path: '/api/bundles',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(oversized.length),
        },
        body: oversized,
      });

      expect(res.status).toBe(413);
      expect(res.body).toMatch(/10 MB limit/i);
    });
  });

  describe('VCS revision diff endpoint', () => {
    it('POST /api/vcs/revision with source="diff" applies a unified diff and returns updated document + revision delta', async () => {
      const baseDoc = makeSampleBundle('rev-base-1');
      const rawDiff = [
        'diff --git a/src/index.ts b/src/index.ts',
        '--- a/src/index.ts',
        '+++ b/src/index.ts',
        '@@ -1,1 +1,2 @@',
        ' export const x = 1;',
        '+export const y = 2;',
        'diff --git a/src/extra.ts b/src/extra.ts',
        'new file mode 100644',
        '--- /dev/null',
        '+++ b/src/extra.ts',
        '@@ -0,0 +1,1 @@',
        '+export const extra = true;',
        '',
      ].join('\n');

      const res = await fetch(`${baseUrl}/api/vcs/revision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'diff',
          baseDocument: baseDoc,
          rawDiff,
          roundLabel: 'Round 2',
          summary: 'Added y export and extra module.',
        }),
      });

      expect(res.status).toBe(200);
      const data = (await res.json()) as { document: ClarityDocument };
      expect(data.document.files.map((f) => f.path)).toEqual(
        expect.arrayContaining(['src/index.ts', 'src/extra.ts'])
      );
      expect(data.document.revisions).toBeDefined();
      expect(data.document.revisions!.length).toBeGreaterThanOrEqual(1);
      const latestRev = data.document.revisions![data.document.revisions!.length - 1];
      expect(latestRev.roundLabel).toBe('Round 2');
      expect(latestRev.summary).toContain('Added y export');
      expect(latestRev.fileDeltas).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ filePath: 'src/extra.ts', status: 'added' }),
        ])
      );
    });
  });

  describe('AI chat-stream SSE, redirect-SSRF blocking, and mid-stream error handling', () => {
    let mockAiServer: http.Server;
    let mockAiBaseUrl: string;
    let mockMode: 'stream-ok' | 'redirect-ssrf' | 'mid-stream-error' = 'stream-ok';
    let receivedRequests = 0;

    function parseSseEvents(raw: string): Array<{ delta?: string; done?: boolean; error?: string }> {
      return raw
        .split('\n\n')
        .map((frame) => frame.trim())
        .filter((frame) => frame.startsWith('data:'))
        .map((frame) => JSON.parse(frame.slice(5).trim()) as { delta?: string; done?: boolean; error?: string });
    }

    beforeAll(async () => {
      mockAiServer = http.createServer((req, res) => {
        receivedRequests += 1;
        // Drain request body before replying
        req.resume();
        req.on('end', () => {
          if (mockMode === 'redirect-ssrf') {
            res.writeHead(302, {
              Location: 'http://169.254.169.254/latest/meta-data',
            });
            res.end();
            return;
          }

          if (mockMode === 'mid-stream-error') {
            res.writeHead(200, {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache',
            });
            res.write('data: {"choices":[{"delta":{"content":"Partial "}}]}\n\n');
            // Destroy upstream connection mid-stream to simulate an abrupt upstream failure
            setTimeout(() => {
              res.destroy(new Error('upstream reset'));
            }, 10);
            return;
          }

          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
          });
          res.write('data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n');
          res.write('data: {"choices":[{"delta":{"content":"world!"}}]}\n\n');
          res.write('data: [DONE]\n\n');
          res.end();
        });
      });

      await new Promise<void>((resolve) => {
        mockAiServer.listen(0, '127.0.0.1', () => resolve());
      });
      const mockPort = (mockAiServer.address() as AddressInfo).port;
      mockAiBaseUrl = `http://127.0.0.1:${mockPort}/v1`;
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => {
        mockAiServer.close(() => resolve());
      });
    });

    it('streams valid OpenAI SSE chunks and emits { delta } events followed by { done: true }', async () => {
      mockMode = 'stream-ok';
      const res = await fetch(`${baseUrl}/api/ai/chat-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: {
            provider: 'openai-compatible',
            baseUrl: mockAiBaseUrl,
            apiKey: 'test-key',
            model: 'mock-gpt',
            useLocalBridge: true,
          },
          systemPrompt: 'You are a helpful reviewer.',
          userPrompt: 'Say hello.',
        }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      const events = parseSseEvents(await res.text());
      const deltas = events.filter((e) => typeof e.delta === 'string').map((e) => e.delta);
      expect(deltas.join('')).toBe('Hello world!');
      expect(events[events.length - 1]).toEqual({ done: true });
      expect(events.some((e) => Boolean(e.error))).toBe(false);
    });

    it('blocks 302 redirects to cloud metadata IP on /api/ai/chat-stream without emitting { done: true }', async () => {
      mockMode = 'redirect-ssrf';
      const beforeCount = receivedRequests;

      const res = await fetch(`${baseUrl}/api/ai/chat-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: {
            provider: 'openai-compatible',
            baseUrl: mockAiBaseUrl,
            apiKey: 'test-key',
            model: 'mock-gpt',
            useLocalBridge: true,
          },
          systemPrompt: 'Test redirect blocking.',
          userPrompt: 'Trigger redirect.',
        }),
      });

      expect(receivedRequests).toBe(beforeCount + 1);
      if (res.status === 502) {
        const data = (await res.json()) as { error?: string };
        expect(data.error).toMatch(/redirect/i);
      } else {
        expect(res.status).toBe(200);
        const events = parseSseEvents(await res.text());
        expect(events.some((e) => typeof e.error === 'string' && /redirect/i.test(e.error))).toBe(
          true
        );
        expect(events.some((e) => e.done === true)).toBe(false);
      }
    });

    it('emits { error } without trailing { done: true } when mock upstream aborts mid-stream', async () => {
      mockMode = 'mid-stream-error';
      const res = await fetch(`${baseUrl}/api/ai/chat-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: {
            provider: 'openai-compatible',
            baseUrl: mockAiBaseUrl,
            apiKey: 'test-key',
            model: 'mock-gpt',
            useLocalBridge: true,
          },
          systemPrompt: 'Test mid-stream abort.',
          userPrompt: 'Trigger abort.',
        }),
      });

      expect(res.status).toBe(200);
      const events = parseSseEvents(await res.text());
      expect(events.some((e) => typeof e.error === 'string' && e.error.length > 0)).toBe(true);
      expect(events.some((e) => e.done === true)).toBe(false);
    });
  });
});
