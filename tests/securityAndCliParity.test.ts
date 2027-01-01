import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Window } from 'happy-dom';
import { parseUnifiedDiff } from '@shared/diffParser';
import type { ClarityDocument, ConceptProposal } from '@shared/schema';
import { validateClarityDocument } from '@shared/validate';
import { parseGitHubPrUrl } from '@shared/vcsArgs';
import {
  DEFAULT_AI_SETTINGS,
  discoverGatewayModels,
  generateConceptBreakdown,
  proposeConceptsFromCL,
  runAICompletion,
  streamAICompletion,
} from '@/lib/aiClient';
import { fitBarRowLabel } from '@/components/learning/barChartHelpers';
import {
  computeFlowLayout,
  type InteractiveFlowStage,
} from '@/components/learning/flowLayout';
import { sanitizeMermaidSvg } from '@/components/learning/mermaidSanitizer';
import { createBridgeServer } from '../server/index';
import {
  HttpError,
  isLoopbackHostHeader,
  isPrivateOrLinkLocalIp,
  validateExternalBaseUrl,
  validateHostHeader,
} from '../server/security';
import { COMMAND_FLAG_SPECS, parseCliArgs } from '../cli/code-clarity';

const execFileAsync = promisify(execFile);
const BIN_PATH = path.resolve(process.cwd(), 'cli/bin.mjs');

function makeSampleBundle(id = 'sec-bundle-1'): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id,
    title: `Security Parity Bundle ${id}`,
    summary: 'Fixture bundle for security, AI, and CLI parity tests.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'tester',
    vcs: {
      type: 'git',
      changelistId: 'HEAD',
      stats: { filesChanged: 1, additions: 2, deletions: 0 },
    },
    files: [
      {
        id: 'file-src-app-ts',
        path: 'src/app.ts',
        language: 'typescript',
        status: 'modified',
        additions: 2,
        deletions: 0,
        lines: [
          { lineNumber: 1, text: 'export function run(x: number) {', change: 'context' },
          { lineNumber: 2, text: '  const clamped = Math.max(0, x);', change: 'added' },
          { lineNumber: 3, text: '  return clamped * 2;', change: 'added' },
          { lineNumber: 4, text: '}', change: 'context' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [
      {
        id: 'trace-main',
        title: 'Main Path',
        badge: 'Happy Path',
        description: 'Basic execution trace.',
        steps: [
          {
            id: 'step-1',
            title: 'Clamp input',
            phase: 'Guard',
            fileId: 'file-src-app-ts',
            startLine: 2,
            endLine: 3,
            narrative: 'Clamps negative numbers before doubling.',
            whyThisMatters: 'Prevents negative outputs.',
            callStack: [
              { fn: 'run', fileId: 'file-src-app-ts', fileName: 'app.ts', line: 2 },
            ],
            watches: [],
          },
        ],
      },
    ],
    qa: [
      {
        id: 'qa-1',
        question: 'Should NaN also be guarded?',
        askedBy: 'Reviewer',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['edge-case'],
        anchor: {
          fileId: 'file-src-app-ts',
          startLine: 2,
          endLine: 3,
          label: 'app.ts:2-3',
        },
      },
    ],
  };
}

function makeFakeReq(host: string | undefined): http.IncomingMessage {
  return {
    headers: host === undefined ? {} : { host },
  } as http.IncomingMessage;
}

function sendRawHttpRequest(
  port: number,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: string;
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

    req.on('error', reject);
    if (options.body !== undefined) {
      req.end(options.body);
    } else {
      req.end();
    }
  });
}

async function runCli(
  args: string[],
  cwd: string = process.cwd()
): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [BIN_PATH, ...args], {
      cwd,
      timeout: 20_000,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return {
      code: typeof e.code === 'number' ? e.code : 1,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? '',
    };
  }
}

function rectsOverlap(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number }
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

describe('1. Server security, DNS rebinding, SSRF, and VCS URL hardening', () => {
  describe('IP range blocking (isPrivateOrLinkLocalIp & validateExternalBaseUrl)', () => {
    it('blocks CGNAT, multicast, reserved IPv4, IPv6 multicast, and IPv4-mapped IPv6 CGNAT while allowing public IPs', () => {
      // CGNAT 100.64.0.0/10
      expect(isPrivateOrLinkLocalIp('100.64.0.1')).toBe(true);
      expect(isPrivateOrLinkLocalIp('100.127.255.254')).toBe(true);
      // Adjacent public IPs outside 100.64.0.0/10 remain permitted
      expect(isPrivateOrLinkLocalIp('100.63.255.255')).toBe(false);
      expect(isPrivateOrLinkLocalIp('100.128.0.1')).toBe(false);

      // Multicast 224.0.0.0/4 & Reserved 240.0.0.0/4
      expect(isPrivateOrLinkLocalIp('224.0.0.1')).toBe(true);
      expect(isPrivateOrLinkLocalIp('239.255.255.255')).toBe(true);
      expect(isPrivateOrLinkLocalIp('240.0.0.1')).toBe(true);
      expect(isPrivateOrLinkLocalIp('255.255.255.255')).toBe(true);

      // IPv6 multicast ff00::/8 & IPv4-mapped IPv6 CGNAT/multicast
      expect(isPrivateOrLinkLocalIp('ff02::1')).toBe(true);
      expect(isPrivateOrLinkLocalIp('::ffff:100.64.0.1')).toBe(true);
      expect(isPrivateOrLinkLocalIp('::ffff:224.0.0.1')).toBe(true);
      expect(isPrivateOrLinkLocalIp('::ffff:240.0.0.1')).toBe(true);

      // Public IPv4 & IPv6 addresses are permitted
      expect(isPrivateOrLinkLocalIp('93.184.216.34')).toBe(false);
      expect(isPrivateOrLinkLocalIp('1.1.1.1')).toBe(false);
      expect(isPrivateOrLinkLocalIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
    });

    it('rejects CGNAT, multicast, reserved, and IPv4-mapped IPv6 URLs in validateExternalBaseUrl while permitting public IP URLs', () => {
      for (const blockedUrl of [
        'http://100.64.0.1/v1',
        'http://100.127.255.254:8080/v1',
        'http://224.0.0.1/v1',
        'http://240.0.0.1/v1',
        'http://[ff02::1]/v1',
        'http://[::ffff:100.64.0.1]/v1',
      ]) {
        expect(() => validateExternalBaseUrl(blockedUrl)).toThrow(HttpError);
      }

      expect(validateExternalBaseUrl('https://93.184.216.34/v1/')).toBe('https://93.184.216.34/v1');
    });
  });

  describe('Host header validation (validateHostHeader)', () => {
    it('accepts loopback Host headers (localhost, 127.0.0.1, [::1])', () => {
      for (const host of [
        'localhost:4318',
        '127.0.0.1:4318',
        '[::1]:4318',
        'localhost',
        '127.0.0.1',
        '[::1]',
      ]) {
        expect(isLoopbackHostHeader(host)).toBe(true);
        expect(() => validateHostHeader(makeFakeReq(host))).not.toThrow();
      }
    });

    it('rejects non-loopback and spoofed Host headers with 403 HttpError', () => {
      for (const host of [
        'evil.com',
        'attacker.local:4318',
        'localhost.evil.com',
        '127.0.0.1.evil.com:4318',
        'localhost:99999',
        '',
        undefined,
      ]) {
        expect(isLoopbackHostHeader(host)).toBe(false);
        let caught: unknown;
        try {
          validateHostHeader(makeFakeReq(host));
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(HttpError);
        expect((caught as HttpError).status).toBe(403);
      }
    });

    it('accepts explicitly allowlisted reverse-proxy Host headers (e.g. Tailscale Serve) and rejects port mismatches', () => {
      const allowed = new Set([
        'https://dev-box.example.ts.net:8445',
        'https://clarity.example.ts.net',
      ]);
      expect(() =>
        validateHostHeader(makeFakeReq('dev-box.example.ts.net:8445'), allowed)
      ).not.toThrow();
      expect(() =>
        validateHostHeader(makeFakeReq('clarity.example.ts.net'), allowed)
      ).not.toThrow();
      expect(() =>
        validateHostHeader(makeFakeReq('clarity.example.ts.net:443'), allowed)
      ).not.toThrow();

      for (const badHost of [
        'dev-box.example.ts.net:9999',
        'dev-box.example.ts.net',
        'evil.example.ts.net:8445',
      ]) {
        expect(() => validateHostHeader(makeFakeReq(badHost), allowed)).toThrow(HttpError);
      }
    });
  });

  describe('Live bridge server DNS rebinding & revision validation', () => {
    let server: http.Server;
    let port: number;
    let tempRoot: string;

    beforeAll(async () => {
      tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-sec-bridge-'));
      const bundlesDir = path.join(tempRoot, 'bundles');
      const distDir = path.join(tempRoot, 'dist');
      await fs.mkdir(bundlesDir, { recursive: true });
      await fs.mkdir(distDir, { recursive: true });

      server = createBridgeServer({ bundlesDir, distDir });
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve());
      });
      port = (server.address() as AddressInfo).port;
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      await fs.rm(tempRoot, { recursive: true, force: true });
    });

    it('blocks DNS rebinding: GET /api/bundles with Host: attacker.example returns HTTP 403', async () => {
      const blocked = await sendRawHttpRequest(port, {
        method: 'GET',
        path: '/api/bundles',
        headers: { Host: 'attacker.example' },
      });
      expect(blocked.status).toBe(403);
      const blockedJson = JSON.parse(blocked.body) as { error?: string };
      expect(blockedJson.error).toMatch(/Host header/i);

      // Positive control: loopback Host succeeds
      const ok = await sendRawHttpRequest(port, {
        method: 'GET',
        path: '/api/bundles',
        headers: { Host: `127.0.0.1:${port}` },
      });
      expect(ok.status).toBe(200);
    });

    it('POST /api/vcs/revision with malformed baseDocument returns HTTP 400 with structured validation errors', async () => {
      const malformedRes = await sendRawHttpRequest(port, {
        method: 'POST',
        path: '/api/vcs/revision',
        headers: {
          Host: `127.0.0.1:${port}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source: 'diff',
          baseDocument: {
            schemaVersion: '1.0',
            id: 'broken-rev-base',
            title: '',
            files: 'not-an-array',
          },
          rawDiff: 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n',
        }),
      });

      expect(malformedRes.status).toBe(400);
      const data = JSON.parse(malformedRes.body) as { error?: string; errors?: string[] };
      expect(data.error).toMatch(/Invalid baseDocument/i);
      expect(Array.isArray(data.errors)).toBe(true);
      expect((data.errors ?? []).length).toBeGreaterThan(0);
    });
  });

  describe('parseGitHubPrUrl validation (shared/vcsArgs.ts)', () => {
    it('accepts valid HTTPS github.com PR URLs and rejects HTTP, non-github hosts, and traversal paths', () => {
      expect(parseGitHubPrUrl('https://github.com/org/repo/pull/42')).toEqual({
        owner: 'org',
        repo: 'repo',
        number: '42',
      });
      expect(parseGitHubPrUrl('https://github.com/org/repo/pull/42/files')).toEqual({
        owner: 'org',
        repo: 'repo',
        number: '42',
      });

      // Rejected: insecure HTTP, non-github hosts, traversal paths, and invalid paths
      expect(parseGitHubPrUrl('http://github.com/org/repo/pull/42')).toBeNull();
      expect(parseGitHubPrUrl('https://evil.example/org/repo/pull/42')).toBeNull();
      expect(parseGitHubPrUrl('https://github.com.evil.com/org/repo/pull/42')).toBeNull();
      expect(parseGitHubPrUrl('https://notgithub.com/org/repo/pull/42')).toBeNull();
      expect(parseGitHubPrUrl('https://github.com/../repo/pull/42')).toBeNull();
      expect(parseGitHubPrUrl('https://github.com/org/../pull/42')).toBeNull();
      expect(parseGitHubPrUrl('https://github.com/org/repo/pull/42/../../etc/passwd')).toBeNull();
      expect(parseGitHubPrUrl('https://github.com/./repo/pull/42')).toBeNull();
    });
  });
});

describe('2. AI client hardening (AbortSignal & gateway URL validation)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('demo mode runAICompletion, streamAICompletion, generateConceptBreakdown, and proposeConceptsFromCL honor AbortSignal with AbortError', async () => {
    const doc = makeSampleBundle('abort-doc');
    const demoSettings = { ...DEFAULT_AI_SETTINGS, provider: 'demo' as const };

    // 1. Mid-flight abort on runAICompletion
    const ac1 = new AbortController();
    const start1 = Date.now();
    const pending1 = runAICompletion({
      settings: demoSettings,
      systemPrompt: 'sys',
      userPrompt: 'Explain edge cases',
      doc,
      bridgeOnline: false,
      signal: ac1.signal,
    });
    setTimeout(() => ac1.abort(), 20);
    await expect(pending1).rejects.toMatchObject({ name: 'AbortError' });
    expect(Date.now() - start1).toBeLessThan(180);

    // 2. Pre-aborted signal on runAICompletion rejects immediately
    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      runAICompletion({
        settings: demoSettings,
        systemPrompt: 'sys',
        userPrompt: 'Explain',
        doc,
        bridgeOnline: false,
        signal: preAborted.signal,
      })
    ).rejects.toMatchObject({ name: 'AbortError' });

    // 3. Mid-flight abort on streamAICompletion
    const ac2 = new AbortController();
    let chunks = 0;
    const pending2 = streamAICompletion({
      settings: demoSettings,
      systemPrompt: 'sys',
      userPrompt: 'Stream demo',
      doc,
      bridgeOnline: false,
      signal: ac2.signal,
      onDelta: () => {
        chunks += 1;
        if (chunks === 1) ac2.abort();
      },
    });
    await expect(pending2).rejects.toMatchObject({ name: 'AbortError' });

    // 4. Pre-aborted signal on generateConceptBreakdown & proposeConceptsFromCL
    const proposal: ConceptProposal = {
      id: 'prop-1',
      title: 'Input Clamping',
      category: 'Core Logic',
      difficulty: 'foundational',
      relevance: 'Clamps inputs before doubling.',
      touchedSymbols: ['run'],
      status: 'pending',
    };
    await expect(
      generateConceptBreakdown({
        proposal,
        doc,
        settings: demoSettings,
        bridgeOnline: false,
        signal: preAborted.signal,
      })
    ).rejects.toMatchObject({ name: 'AbortError' });

    await expect(
      proposeConceptsFromCL({
        doc,
        settings: demoSettings,
        bridgeOnline: false,
        signal: preAborted.signal,
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('discoverGatewayModels rejects file:, javascript:, and embedded-credential URLs without calling fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await expect(
      discoverGatewayModels({
        baseUrl: 'file:///etc/passwd',
        apiKey: '',
        provider: 'openai-compatible',
        bridgeOnline: false,
      })
    ).rejects.toThrow(/Unsupported gateway URL protocol/i);

    await expect(
      discoverGatewayModels({
        baseUrl: 'javascript:alert(1)',
        apiKey: '',
        provider: 'openai-compatible',
        bridgeOnline: false,
      })
    ).rejects.toThrow(/Unsupported gateway URL protocol/i);

    await expect(
      discoverGatewayModels({
        baseUrl: 'https://user:pass@example.com/v1',
        apiKey: '',
        provider: 'openai-compatible',
        bridgeOnline: false,
      })
    ).rejects.toThrow(/embedded credentials/i);

    await expect(
      discoverGatewayModels({
        baseUrl: 'https://tokenonly@example.com/v1',
        apiKey: '',
        provider: 'truefoundry',
        bridgeOnline: false,
      })
    ).rejects.toThrow(/embedded credentials/i);

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('3. SVG sanitizer & visual layout invariants', () => {
  describe('sanitizeMermaidSvg (happy-dom DOMParser/XMLSerializer)', () => {
    const happyWindow = new Window();
    const origDOMParser = globalThis.DOMParser;
    const origXMLSerializer = globalThis.XMLSerializer;

    beforeAll(() => {
      globalThis.DOMParser = happyWindow.DOMParser as unknown as typeof DOMParser;
      globalThis.XMLSerializer = happyWindow.XMLSerializer as unknown as typeof XMLSerializer;
    });

    afterAll(async () => {
      if (origDOMParser === undefined) {
        delete (globalThis as { DOMParser?: typeof DOMParser }).DOMParser;
      } else {
        globalThis.DOMParser = origDOMParser;
      }
      if (origXMLSerializer === undefined) {
        delete (globalThis as { XMLSerializer?: typeof XMLSerializer }).XMLSerializer;
      } else {
        globalThis.XMLSerializer = origXMLSerializer;
      }
      await happyWindow.close();
    });

    it('strips external <use>, <image>, and <feImage> references while preserving local <use href="#arrow">', () => {
      const rawSvg = [
        '<svg id="m-sec" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">',
        '  <defs>',
        '    <path id="arrow" d="M0 0 L10 5 L0 10 Z" />',
        '    <filter id="f1"><feImage href="https://evil.example/x.png" width="10" height="10" /></filter>',
        '  </defs>',
        '  <use href="https://evil.example/x.svg#a" />',
        '  <use xlink:href="//evil.example/x.svg#a" />',
        '  <use href="#arrow" />',
        '  <image href="https://tracker.example/p.png" width="1" height="1" />',
        '  <image href="data:image/png;base64,iVBORw0KGgo=" width="16" height="16" />',
        '</svg>',
      ].join('\n');

      const sanitized = sanitizeMermaidSvg(rawSvg, 'm-sec');
      expect(sanitized).not.toBe('');
      expect(sanitized).not.toContain('evil.example');
      expect(sanitized).not.toContain('tracker.example');

      const parsed = new happyWindow.DOMParser().parseFromString(sanitized, 'image/svg+xml');
      const uses = Array.from(parsed.querySelectorAll('use'));
      expect(uses.some((el) => el.getAttribute('href') === '#arrow')).toBe(true);
      for (const useEl of uses) {
        const href = useEl.getAttribute('href');
        const xlinkHref = useEl.getAttribute('xlink:href');
        if (href !== null) expect(href).toBe('#arrow');
        expect(xlinkHref).toBeNull();
      }

      const feImage = parsed.querySelector('feImage');
      expect(feImage?.getAttribute('href')).toBeNull();

      const images = Array.from(parsed.querySelectorAll('image'));
      expect(images.some((img) => img.getAttribute('href') === 'data:image/png;base64,iVBORw0KGgo=')).toBe(
        true
      );
      expect(images.every((img) => !(img.getAttribute('href') ?? '').includes('tracker.example'))).toBe(
        true
      );
    });

    it('strips javascript: links inside <foreignObject> and hardens safe https:// links with rel="noopener noreferrer"', () => {
      const rawSvg = [
        '<svg id="m-links" xmlns="http://www.w3.org/2000/svg">',
        '  <foreignObject width="240" height="80">',
        '    <div xmlns="http://www.w3.org/1999/xhtml">',
        '      <a id="bad-link" href="javascript:alert(1)">XSS</a>',
        '      <a id="good-link" href="https://docs.example.com/guide">Docs</a>',
        '    </div>',
        '  </foreignObject>',
        '</svg>',
      ].join('\n');

      const sanitized = sanitizeMermaidSvg(rawSvg, 'm-links');
      expect(sanitized).not.toBe('');
      expect(sanitized.toLowerCase()).not.toContain('javascript:');

      const parsed = new happyWindow.DOMParser().parseFromString(sanitized, 'image/svg+xml');
      const badLink = parsed.querySelector('#bad-link');
      expect(badLink).not.toBeNull();
      expect(badLink?.getAttribute('href')).toBeNull();

      const goodLink = parsed.querySelector('#good-link');
      expect(goodLink).not.toBeNull();
      expect(goodLink?.getAttribute('href')).toBe('https://docs.example.com/guide');
      expect(goodLink?.getAttribute('rel')).toBe('noopener noreferrer');
      expect(goodLink?.getAttribute('target')).toBe('_blank');
    });
  });

  describe('computeFlowLayout geometry invariants', () => {
    it('guarantees zero bounding-box overlap between same-lane/cross-lane/loopback transition pills and every stage node', () => {
      const lanes = ['Autonomous Client', 'Server Authority', 'Simulated Proxy'];
      const stages: InteractiveFlowStage[] = [
        {
          id: 'st-1',
          label: '1. Capture Input',
          laneIndex: 0,
          summary: 'Client samples dash direction.',
          transitionLabel: 'Same-lane clamp & validate',
          highlight: 'normal',
        },
        {
          id: 'st-2',
          label: '2. Predict Locally',
          laneIndex: 0,
          summary: 'Applies predicted impulse locally.',
          transitionLabel: 'NetSerialize RPC ->',
          highlight: 'normal',
        },
        {
          id: 'st-3',
          label: '3. Validate Move',
          laneIndex: 1,
          summary: 'Server verifies cooldown & velocity.',
          transitionLabel: 'Replicate state',
          highlight: 'warning',
        },
        {
          id: 'st-4',
          label: '4. Broadcast Cosmetic',
          laneIndex: 2,
          summary: 'Simulated proxies play trail VFX.',
          transitionLabel: 'ClientAdjustPosition loopback',
          highlight: 'normal',
        },
        {
          id: 'st-5',
          label: '5. Reconcile Client',
          laneIndex: 0,
          summary: 'Replays unacknowledged moves.',
          transitionLabel: 'Complete',
          highlight: 'success',
        },
        {
          id: 'st-6',
          label: '6. Steady State',
          laneIndex: 0,
          summary: 'Cooldown ticks to zero.',
          highlight: 'success',
        },
      ];

      const layout = computeFlowLayout(lanes, stages);
      expect(layout.nodePositions).toHaveLength(stages.length);
      expect(layout.edges).toHaveLength(stages.length - 1);

      const labeledEdges = layout.edges.filter((edge) => Boolean(edge.pillText));
      expect(labeledEdges.length).toBe(5);
      // Confirm we exercised same-lane, cross-lane forward, and cross-lane loopback
      expect(layout.edges.some((e) => e.isLoopback)).toBe(true);

      const PILL_HALF_H = 10; // InteractiveFlowCard renders rect y = labelY - 10, height = 20
      for (const edge of labeledEdges) {
        const pillBox = {
          left: edge.labelX - edge.pillWidth / 2,
          right: edge.labelX + edge.pillWidth / 2,
          top: edge.labelY - PILL_HALF_H,
          bottom: edge.labelY + PILL_HALF_H,
        };

        // Pill remains within SVG canvas bounds
        expect(pillBox.left).toBeGreaterThanOrEqual(0);
        expect(pillBox.right).toBeLessThanOrEqual(layout.svgWidth);
        expect(pillBox.top).toBeGreaterThanOrEqual(0);
        expect(pillBox.bottom).toBeLessThanOrEqual(layout.svgHeight);

        // Zero overlap against every stage node rectangle
        for (const node of layout.nodePositions) {
          expect(rectsOverlap(pillBox, node)).toBe(false);
        }
      }
    });
  });

  describe('fitBarRowLabel width invariant', () => {
    it('truncates long labels so label + value + optional baseline badge fit inside PLOT_W without colliding', () => {
      const PLOT_W = 608; // Matches BarChartCard PLOT_RIGHT (624) - PLOT_LEFT (16)
      const CHAR_PX = 7.6;
      const BASELINE_BADGE_PX = 78;

      const cases = [
        {
          label:
            'Extremely Long Unreal Character Movement Quantized Network Serialization Packet Header Overhead Breakdown',
          formattedValue: '12,480.5',
          unit: 'bytes/sec',
          isBaseline: true,
        },
        {
          label:
            'Another Very Long Bar Chart Row Label That Would Definitely Collide With Right-Aligned Value Text',
          formattedValue: '99.95%',
          unit: '',
          isBaseline: false,
        },
        {
          label: 'Baseline serialized payload including quantized FVector_NetQuantizeNormal & flags',
          formattedValue: '96',
          unit: 'bits',
          isBaseline: true,
        },
      ];

      for (const c of cases) {
        const fitted = fitBarRowLabel(c.label, c.formattedValue, c.unit, c.isBaseline, PLOT_W);
        expect(fitted.truncated).toBe(true);
        expect(fitted.text.endsWith('…')).toBe(true);

        const fullValueText = c.unit ? `${c.formattedValue} ${c.unit}` : c.formattedValue;
        const estimatedValueW = Math.ceil(fullValueText.length * CHAR_PX) + 12;
        const estimatedBaselineW = c.isBaseline ? BASELINE_BADGE_PX : 0;
        const estimatedLabelW = fitted.text.length * CHAR_PX;

        expect(estimatedLabelW + estimatedValueW + estimatedBaselineW).toBeLessThanOrEqual(PLOT_W);
      }

      // Short label is preserved intact
      const short = fitBarRowLabel('Compact', '24', 'bits', false, PLOT_W);
      expect(short).toEqual({ text: 'Compact', truncated: false });
    });
  });
});

describe('4. CLI parity & subprocess hardening', () => {
  let tmpDir: string;
  let validBundlePath: string;
  let badSyntaxJsonPath: string;
  let badSchemaJsonPath: string;
  let v2DiffPath: string;
  let tempRepoDir: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-cli-parity-'));
    validBundlePath = path.join(tmpDir, 'base.clarity.json');
    badSyntaxJsonPath = path.join(tmpDir, 'malformed-syntax.clarity.json');
    badSchemaJsonPath = path.join(tmpDir, 'malformed-schema.clarity.json');
    v2DiffPath = path.join(tmpDir, 'v2.diff');
    tempRepoDir = path.join(tmpDir, 'mini-repo');

    const baseDiff = [
      'diff --git a/src/app.ts b/src/app.ts',
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -1,3 +1,5 @@',
      ' export function run(x: number) {',
      '+  const clamped = Math.max(0, x);',
      '+  return clamped * 2;',
      ' }',
      '',
    ].join('\n');

    const v2Diff = [
      'diff --git a/src/app.ts b/src/app.ts',
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -1,3 +1,6 @@',
      ' export function run(x: number) {',
      '+  if (!Number.isFinite(x)) return 0;',
      '+  const clamped = Math.max(0, x);',
      '+  return clamped * 2;',
      ' }',
      'diff --git a/src/guard.ts b/src/guard.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/guard.ts',
      '@@ -0,0 +1,3 @@',
      '+export function isValidInput(n: number): boolean {',
      '+  return Number.isFinite(n) && n >= 0;',
      '+}',
      '',
    ].join('\n');

    const baseDoc = parseUnifiedDiff(baseDiff, {
      vcsType: 'git',
      changelistId: 'HEAD~1',
      title: 'Initial clamping change',
    });
    await fs.writeFile(validBundlePath, JSON.stringify(baseDoc, null, 2), 'utf-8');
    await fs.writeFile(badSyntaxJsonPath, '{ not valid json', 'utf-8');
    await fs.writeFile(
      badSchemaJsonPath,
      JSON.stringify({ schemaVersion: '1.0', title: '', files: 'oops' }),
      'utf-8'
    );
    await fs.writeFile(v2DiffPath, v2Diff, 'utf-8');

    // Create a minimal local git repo to test from-git subprocess with --title="-1 fix"
    await fs.mkdir(tempRepoDir, { recursive: true });
    await execFileAsync('git', ['init'], { cwd: tempRepoDir });
    await execFileAsync('git', ['config', 'user.email', 'test@example.com'], { cwd: tempRepoDir });
    await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: tempRepoDir });
    await fs.writeFile(path.join(tempRepoDir, 'sample.ts'), 'export const v = 1;\n', 'utf-8');
    await execFileAsync('git', ['add', 'sample.ts'], { cwd: tempRepoDir });
    await execFileAsync('git', ['commit', '-m', 'init'], { cwd: tempRepoDir });
    await fs.writeFile(path.join(tempRepoDir, 'sample.ts'), 'export const v = -1;\n', 'utf-8');
    await execFileAsync('git', ['add', 'sample.ts'], { cwd: tempRepoDir });
    await execFileAsync('git', ['commit', '-m', 'adjust v'], { cwd: tempRepoDir });
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('parseCliArgs handles --title="-1 fix" and --title "-1 fix" without misparsing -1 as a flag', () => {
    const eqForm = parseCliArgs(
      ['.', 'HEAD', '--title=-1 fix', '-o', 'out.clarity.json'],
      COMMAND_FLAG_SPECS['from-git'],
      'from-git'
    );
    expect(eqForm.positionals).toEqual(['.', 'HEAD']);
    expect(eqForm.flags.get('title')).toBe('-1 fix');
    expect(eqForm.flags.get('out')).toBe('out.clarity.json');

    const spaceForm = parseCliArgs(
      ['.', 'HEAD', '--title', '-1 fix'],
      COMMAND_FLAG_SPECS['from-git'],
      'from-git'
    );
    expect(spaceForm.flags.get('title')).toBe('-1 fix');

    expect(() =>
      parseCliArgs(['--bogus', 'file.json'], COMMAND_FLAG_SPECS.validate, 'validate')
    ).toThrow(/Unknown flag "--bogus"/i);
  });

  it('from-git subprocess handles --title="-1 fix" cleanly', async () => {
    const outFile = path.join(tmpDir, 'git-out', 'neg-title.clarity.json');
    const res = await runCli(['from-git', tempRepoDir, 'HEAD', '--title=-1 fix', '-o', outFile]);
    expect(res.code).toBe(0);

    const written = JSON.parse(await fs.readFile(outFile, 'utf-8')) as ClarityDocument;
    expect(written.title).toBe('-1 fix');
    expect(validateClarityDocument(written).valid).toBe(true);
  });

  it('revision --help exits 0 with usage instructions', async () => {
    const res = await runCli(['revision', '--help']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('code-clarity revision');
    expect(res.stdout).toContain('--diff');
    expect(res.stdout).toContain('--git');
    expect(res.stdout).toContain('--label');
  });

  it('validate --bogus file.json exits non-zero rejecting the unknown flag', async () => {
    const res = await runCli(['validate', '--bogus', validBundlePath]);
    expect(res.code).not.toBe(0);
    expect(res.stderr).toMatch(/Unknown flag "--bogus"/i);
  });

  it('auto-draft with -o nested/sub/dir/out.clarity.json creates parent directories and writes valid JSON', async () => {
    const nestedOut = path.join(tmpDir, 'nested', 'sub', 'dir', 'out.clarity.json');
    const res = await runCli(['auto-draft', validBundlePath, '-o', nestedOut, '--json']);
    expect(res.code).toBe(0);

    const summary = JSON.parse(res.stdout) as { valid: boolean; outPath: string };
    expect(summary.valid).toBe(true);
    expect(summary.outPath).toBe(nestedOut);

    const written = JSON.parse(await fs.readFile(nestedOut, 'utf-8')) as ClarityDocument;
    const validation = validateClarityDocument(written);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
    expect(written.changeMap).toBeDefined();
    expect(written.traces.length).toBeGreaterThan(0);
  });

  it('export-html, inspect, and auto-draft reject invalid JSON bundles with non-zero exit', async () => {
    const commands: Array<{ cmd: string; args: (file: string) => string[] }> = [
      {
        cmd: 'export-html',
        args: (file) => ['export-html', file, '-o', path.join(tmpDir, 'never.clarity.html')],
      },
      {
        cmd: 'inspect',
        args: (file) => ['inspect', file],
      },
      {
        cmd: 'auto-draft',
        args: (file) => ['auto-draft', file, '-o', path.join(tmpDir, 'never.clarity.json')],
      },
    ];

    for (const { args } of commands) {
      const syntaxRes = await runCli(args(badSyntaxJsonPath));
      expect(syntaxRes.code).not.toBe(0);

      const schemaRes = await runCli(args(badSchemaJsonPath));
      expect(schemaRes.code).not.toBe(0);
    }
  });

  it('revision <base.clarity.json> --diff <v2.diff> --label "Round 2" -o <out.clarity.json> --json updates bundle end-to-end', async () => {
    const revisedOut = path.join(tmpDir, 'rev-out', 'round2.clarity.json');
    const res = await runCli([
      'revision',
      validBundlePath,
      '--diff',
      v2DiffPath,
      '--label',
      'Round 2',
      '-o',
      revisedOut,
      '--json',
    ]);

    expect(res.code).toBe(0);
    const jsonSummary = JSON.parse(res.stdout) as {
      valid: boolean;
      outPath: string;
      revision?: { roundLabel?: string; fileDeltas?: Array<{ filePath: string; status: string }> };
      needsRecheck?: { steps: number; concepts: number; anchors: number };
      errors: string[];
    };

    expect(jsonSummary.valid).toBe(true);
    expect(jsonSummary.errors).toEqual([]);
    expect(jsonSummary.outPath).toBe(revisedOut);
    expect(jsonSummary.revision?.roundLabel).toBe('Round 2');
    expect(jsonSummary.revision?.fileDeltas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ filePath: 'src/guard.ts', status: 'added' }),
      ])
    );
    expect(jsonSummary.needsRecheck).toBeDefined();

    const written = JSON.parse(await fs.readFile(revisedOut, 'utf-8')) as ClarityDocument;
    expect(validateClarityDocument(written).valid).toBe(true);
    expect(written.files.map((f) => f.path)).toEqual(
      expect.arrayContaining(['src/app.ts', 'src/guard.ts'])
    );
    expect(written.revisions?.[written.revisions.length - 1]?.roundLabel).toBe('Round 2');
  });
});
