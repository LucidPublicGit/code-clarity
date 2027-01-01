import { describe, expect, it } from 'vitest';
import {
  escapeHtmlText,
  escapeScriptJson,
  sanitizeImageSrc,
  tryExtractJson,
} from '@shared/jsonUtils';
import {
  assertSafeGithubPr,
  assertSafeP4Change,
  assertSafeVcsRef,
  isSafeGithubPr,
  isSafeP4Change,
  isSafeVcsRef,
} from '@shared/vcsArgs';
import {
  parseAndValidateClarityDocument,
  validateClarityDocument,
} from '@shared/validate';
import type { ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';

function makeMinimalValidDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'doc-minimal-1',
    title: 'Minimal Valid Doc',
    summary: 'Concise valid summary.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'git',
      changelistId: 'HEAD',
      stats: { filesChanged: 1, additions: 2, deletions: 0 },
    },
    files: [
      {
        id: 'file-1',
        path: 'src/app.ts',
        language: 'typescript',
        status: 'modified',
        additions: 2,
        deletions: 0,
        lines: [
          { lineNumber: 1, text: 'export function run() {', change: 'context' },
          { lineNumber: 2, text: '  return 42;', change: 'added' },
          { lineNumber: 3, text: '}', change: 'added' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [
      {
        id: 'trace-1',
        title: 'Main Trace',
        badge: 'Happy Path',
        description: 'Walks through run().',
        steps: [
          {
            id: 'step-1',
            title: 'Return constant',
            phase: 'Entry',
            fileId: 'file-1',
            startLine: 1,
            endLine: 3,
            narrative: 'Returns 42.',
            whyThisMatters: 'Verifies entry point.',
            callStack: [{ fn: 'run', fileId: 'file-1', fileName: 'app.ts', line: 2 }],
            watches: [],
          },
        ],
      },
    ],
    qa: [],
    ...overrides,
  };
}

describe('shared/jsonUtils', () => {
  describe('tryExtractJson', () => {
    it('extracts raw JSON, fenced JSON/jsonc, and prose-wrapped JSON with escaped quotes/braces', () => {
      expect(tryExtractJson('{"a": 1}')).toEqual({ a: 1 });
      expect(tryExtractJson('```json\n[{"k": "v"}]\n```')).toEqual([{ k: 'v' }]);
      expect(tryExtractJson('```jsonc\n{"ok": true}\n```')).toEqual({ ok: true });
      expect(
        tryExtractJson(
          'Preamble {not valid json} then {"text": "escaped \\"quote\\" and {brace}", "n": 7} trailing'
        )
      ).toEqual({
        text: 'escaped "quote" and {brace}',
        n: 7,
      });
    });

    it('returns null for empty, whitespace, or unparseable text', () => {
      expect(tryExtractJson('')).toBeNull();
      expect(tryExtractJson('   \n\t ')).toBeNull();
      expect(tryExtractJson('plain text without json')).toBeNull();
      expect(tryExtractJson('{broken: json')).toBeNull();
    });
  });

  describe('sanitizeImageSrc', () => {
    it('allows safe https, http, relative paths, and raster base64 data URLs', () => {
      expect(sanitizeImageSrc('https://cdn.example.com/shot.png')).toBe(
        'https://cdn.example.com/shot.png'
      );
      expect(sanitizeImageSrc('http://example.com/img.jpg?v=2')).toBe(
        'http://example.com/img.jpg?v=2'
      );
      expect(sanitizeImageSrc('/img.png')).toBe('/img.png');
      expect(sanitizeImageSrc('./assets/preview.webp')).toBe('./assets/preview.webp');
      expect(sanitizeImageSrc('data:image/png;base64,iVBORw0KGgo=')).toBe(
        'data:image/png;base64,iVBORw0KGgo='
      );
      expect(sanitizeImageSrc('data:image/webp;base64,UklGRh4=')).toBe(
        'data:image/webp;base64,UklGRh4='
      );
    });

    it('blocks javascript:, vbscript:, data:text/html, data:image/svg+xml, path traversal, and protocol-relative URLs', () => {
      const blocked = [
        undefined,
        '',
        '   ',
        'javascript:alert(1)',
        'JAVASCRIPT:alert(1)',
        'vbscript:msgbox(1)',
        'data:text/html,<script>alert(1)</script>',
        'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        'data:image/svg+xml,<svg onload=alert(1)>',
        '../secret.png',
        'assets/../../etc/passwd',
        '%2e%2e/secret.png',
        '//evil.com/tracker.png',
        '\\\\evil.com\\share\\img.png',
        'https://example.com/a\nb.png',
      ];
      for (const bad of blocked) {
        expect(sanitizeImageSrc(bad)).toBeNull();
      }
    });
  });

  describe('escapeScriptJson & escapeHtmlText', () => {
    it('escapes HTML-significant characters and line separators in script JSON', () => {
      const payload = { html: '</script><!--&-->', sep: '\u2028\u2029' };
      const escaped = escapeScriptJson(payload);

      expect(escaped).not.toContain('<');
      expect(escaped).not.toContain('>');
      expect(escaped).not.toContain('&');
      expect(escaped).not.toContain('\u2028');
      expect(escaped).not.toContain('\u2029');
      expect(escaped).toContain('\\u003c/script\\u003e');
      expect(escaped).toContain('\\u0026');
      expect(escaped).toContain('\\u2028');
      expect(escaped).toContain('\\u2029');
      expect(JSON.parse(escaped)).toEqual(payload);
    });

    it('escapes &, <, >, ", and \' in HTML text', () => {
      expect(escapeHtmlText(`Tom & Jerry <"1" '2'>`)).toBe(
        'Tom &amp; Jerry &lt;&quot;1&quot; &#39;2&#39;&gt;'
      );
    });
  });
});

describe('shared/vcsArgs', () => {
  it('validates Git refs and revision ranges with isSafeVcsRef / assertSafeVcsRef', () => {
    for (const ok of ['HEAD', 'main', 'feature/dash-fix_2', 'HEAD~1..HEAD', 'origin/main...HEAD', 'v1.2.3']) {
      expect(isSafeVcsRef(ok)).toBe(true);
      expect(assertSafeVcsRef(`  ${ok}  `)).toBe(ok);
    }

    for (const bad of [
      '',
      '-p',
      '--upload-pack=evil',
      '../etc/passwd',
      'foo/../../bar',
      'a..b..c',
      'a....b',
      'HEAD; rm -rf /',
      'ref with spaces',
      'bad\nref',
      'a'.repeat(257),
    ]) {
      expect(isSafeVcsRef(bad)).toBe(false);
      expect(() => assertSafeVcsRef(bad)).toThrow();
    }
  });

  it('validates Perforce changelist identifiers with isSafeP4Change / assertSafeP4Change', () => {
    for (const ok of ['1', '48219', '123456789012', 'default', 'DEFAULT']) {
      expect(isSafeP4Change(ok)).toBe(true);
      expect(assertSafeP4Change(` ${ok} `)).toBe(ok);
    }

    for (const bad of ['', '-s', '--help', '123abc', '1234567890123', 'default;id']) {
      expect(isSafeP4Change(bad)).toBe(false);
      expect(() => assertSafeP4Change(bad)).toThrow(/Invalid Perforce changelist number/i);
    }
  });

  it('validates GitHub PR numbers and URLs with isSafeGithubPr / assertSafeGithubPr', () => {
    for (const ok of [
      '42',
      'https://github.com/octocat/hello-world/pull/42',
      'https://github.com/my-org/my.repo/pull/1234/files',
      'https://github.com/my-org/my.repo/pull/1234/files#diff-1',
      'https://github.com/org/repo/pull/7/commits',
      'https://github.com/org/repo/pull/7/checks',
    ]) {
      expect(isSafeGithubPr(ok)).toBe(true);
      expect(assertSafeGithubPr(` ${ok} `)).toBe(ok);
    }

    for (const bad of [
      '',
      '-42',
      '--repo=evil',
      'http://github.com/octocat/hello-world/pull/42',
      'https://github.com/octocat/hello-world/issues/42',
      'https://github.com/../repo/pull/42',
      '42;whoami',
    ]) {
      expect(isSafeGithubPr(bad)).toBe(false);
      expect(() => assertSafeGithubPr(bad)).toThrow();
    }
  });
});

describe('shared/validate', () => {
  it('validates SAMPLE_UNREAL_CL with zero errors and zero warnings', () => {
    const result = validateClarityDocument(SAMPLE_UNREAL_CL);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.summary?.files).toBe(SAMPLE_UNREAL_CL.files.length);
  });

  it('validates a minimal ClarityDocument and round-trips via parseAndValidateClarityDocument', () => {
    const doc = makeMinimalValidDoc();
    const parsed = parseAndValidateClarityDocument(JSON.stringify(doc));
    expect('doc' in parsed).toBe(true);
    if ('doc' in parsed) {
      expect(parsed.doc.id).toBe('doc-minimal-1');
    }
  });

  it('rejects malformed JSON and missing required fields cleanly', () => {
    const badJson = parseAndValidateClarityDocument('{not valid json');
    expect('error' in badJson).toBe(true);
    if ('error' in badJson) {
      expect(badJson.error).toMatch(/Invalid JSON/i);
    }

    const missingFields = validateClarityDocument({ schemaVersion: '2.0' });
    expect(missingFields.valid).toBe(false);
    expect(missingFields.errors.some((e) => e.includes('schemaVersion'))).toBe(true);
    expect(missingFields.errors.some((e) => e.includes('title'))).toBe(true);
    expect(missingFields.errors.some((e) => e.includes('vcs'))).toBe(true);
  });

  it('reports errors on out-of-range line anchors', () => {
    const doc = makeMinimalValidDoc({
      qa: [
        {
          id: 'qa-oob',
          question: 'Out of bounds anchor?',
          askedBy: 'bob',
          role: 'reviewer',
          status: 'unanswered',
          tags: [],
          anchor: {
            fileId: 'file-1',
            startLine: 99,
            endLine: 105,
            label: 'app.ts:99',
          },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });

    const result = validateClarityDocument(doc);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('qa[0].anchor.startLine') && e.includes('outside file'))).toBe(true);
  });

  it('warns on broken PresentationSlide refId and traceId references', () => {
    const doc = makeMinimalValidDoc({
      presentation: [
        {
          id: 'slide-1',
          kind: 'trace-step',
          title: 'Broken trace ref',
          traceId: 'trace-does-not-exist',
          refId: 'step-missing',
          enabled: true,
        },
        {
          id: 'slide-2',
          kind: 'concept',
          title: 'Broken concept ref',
          refId: 'concept-missing',
          enabled: true,
        },
      ],
    });

    const result = validateClarityDocument(doc);
    expect(result.valid).toBe(true);
    expect(result.warnings.some((w) => w.includes('presentation[0].traceId'))).toBe(true);
    expect(result.warnings.some((w) => w.includes('presentation[0].refId'))).toBe(true);
    expect(result.warnings.some((w) => w.includes('presentation[1].refId'))).toBe(true);
  });

  it('rejects unsafe VerificationCase.imageSrc and image learning block src URLs', () => {
    const doc = makeMinimalValidDoc({
      concepts: [
        {
          id: 'c-img',
          title: 'Unsafe image concept',
          category: 'Security',
          difficulty: 'foundational',
          tldr: 'Tests image sanitization.',
          whyItMattersHere: 'Prevents XSS.',
          relatedFiles: ['src/app.ts'],
          blocks: [
            {
              type: 'image',
              title: 'Bad SVG',
              src: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
              alt: 'bad',
            },
          ],
        },
      ],
      verification: {
        summary: 'Has unsafe verification image',
        cases: [
          {
            id: 'v-1',
            name: 'Screenshot check',
            kind: 'visual',
            status: 'pass',
            result: 'Captured',
            imageSrc: 'javascript:alert(1)',
          },
        ],
      },
    });

    const result = validateClarityDocument(doc);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('concepts[0].blocks[0].src') && e.includes('unsafe'))).toBe(true);
    expect(result.errors.some((e) => e.includes('verification.cases[0].imageSrc') && e.includes('unsafe'))).toBe(true);
  });

  it('validates deleted files with positive lineNumbers cleanly', () => {
    const doc = makeMinimalValidDoc({
      vcs: {
        type: 'git',
        changelistId: 'HEAD',
        stats: { filesChanged: 1, additions: 0, deletions: 2 },
      },
      files: [
        {
          id: 'file-del',
          path: 'src/old.ts',
          language: 'typescript',
          status: 'deleted',
          additions: 0,
          deletions: 2,
          lines: [
            { lineNumber: 1, oldLineNumber: 1, text: 'export const legacy = 1;', change: 'removed' },
            { lineNumber: 2, oldLineNumber: 2, text: 'export const old = 2;', change: 'removed' },
          ],
        },
      ],
      traces: [
        {
          id: 'trace-del',
          title: 'Deleted File Walkthrough',
          badge: 'Deleted',
          description: 'Reviews removed code.',
          steps: [
            {
              id: 'step-del-1',
              title: 'Inspect removed exports',
              phase: 'Entry',
              fileId: 'file-del',
              startLine: 1,
              endLine: 2,
              narrative: 'Removed legacy exports.',
              whyThisMatters: 'Ensure no callers remain.',
              callStack: [{ fn: 'old.ts:1', fileId: 'file-del', fileName: 'old.ts', line: 1 }],
              watches: [],
            },
          ],
        },
      ],
    });

    const result = validateClarityDocument(doc);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('validates new visual block fields and flow-graph presentation slides with zero errors or warnings', () => {
    const doc = makeMinimalValidDoc({
      concepts: [
        {
          id: 'concept-visuals',
          title: 'Visual Semantics',
          category: 'Visualization',
          difficulty: 'intermediate',
          tldr: 'Validates all new chart, flow, and comparison fields.',
          whyItMattersHere: 'Ensures schema and validator stay in lockstep.',
          relatedFiles: ['src/app.ts'],
          blocks: [
            {
              type: 'bar-chart',
              title: 'Packet Budget',
              subtitle: 'Before vs After',
              unit: 'bits',
              baselineIndex: 0,
              targetValue: 32,
              targetLabel: 'Budget (32b)',
              higherIsBetter: false,
              showDelta: true,
              items: [
                {
                  label: 'Legacy',
                  value: 129,
                  tone: 'rose',
                  segments: [
                    { label: 'Flag', value: 1, tone: 'violet' },
                    { label: 'Vector', value: 96, tone: 'rose' },
                    { label: 'Cooldown', value: 32, tone: 'amber' },
                  ],
                },
                {
                  label: 'Optimized',
                  value: 1,
                  tone: 'emerald',
                  segments: [{ label: 'Flag', value: 1, tone: 'emerald' }],
                },
              ],
            },
            {
              type: 'comparison',
              title: 'Transport Trade-offs',
              leftLabel: 'Old RPC',
              rightLabel: 'MoveData Stream',
              leftTone: 'danger',
              rightTone: 'positive',
              rows: [
                { aspect: 'Ordering', left: 'Out of band', right: 'Lockstep timestamp' },
              ],
            },
            {
              type: 'interactive-flow',
              title: 'Prediction Cycle',
              lanes: ['Client', 'Server'],
              stages: [
                {
                  id: 's1',
                  label: 'Predict',
                  laneIndex: 0,
                  summary: 'Local physics step.',
                  transitionLabel: 'ServerMove RPC',
                  highlight: 'normal',
                },
                {
                  id: 's2',
                  label: 'Verify',
                  laneIndex: 1,
                  summary: 'Server validates position.',
                  highlight: 'success',
                },
              ],
            },
            {
              type: 'mermaid',
              title: 'Sequence Diagram',
              chart: 'sequenceDiagram\n  Client->>Server: Move\n  Server-->>Client: Ack',
            },
            {
              type: 'image',
              title: 'Profiler Capture',
              src: 'https://example.com/profiler.png',
              alt: 'Frame-time profiler capture showing zero spikes',
            },
          ],
        },
      ],
      presentation: [
        {
          id: 'slide-fg',
          kind: 'flow-graph',
          title: 'Execution Flow & Call Tree',
          traceId: 'trace-1',
          enabled: true,
        },
      ],
    });

    const result = validateClarityDocument(doc);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('reports errors on out-of-range baselineIndex, duplicate interactive-flow stage.id, and invalid leftTone', () => {
    const doc = makeMinimalValidDoc({
      concepts: [
        {
          id: 'concept-invalid-visuals',
          title: 'Invalid Visual Blocks',
          category: 'Validation',
          difficulty: 'foundational',
          tldr: 'Triggers visual schema errors.',
          whyItMattersHere: 'Catches author mistakes early.',
          relatedFiles: ['src/app.ts'],
          blocks: [
            {
              type: 'bar-chart',
              title: 'Bad Baseline',
              unit: 'ms',
              baselineIndex: 5,
              items: [
                { label: 'Before', value: 20 },
                { label: 'After', value: 10 },
              ],
            },
            {
              type: 'interactive-flow',
              title: 'Duplicate Stage IDs',
              lanes: ['Client', 'Server'],
              stages: [
                { id: 'dup-id', label: 'Stage 1', laneIndex: 0, summary: 'First stage.' },
                { id: 'dup-id', label: 'Stage 2', laneIndex: 1, summary: 'Second stage.' },
              ],
            },
            {
              type: 'comparison',
              title: 'Invalid Tone',
              leftLabel: 'A',
              rightLabel: 'B',
              // Runtime malformed payload cast to exercise validator boundary
              leftTone: 'neon-pink' as 'neutral',
              rows: [{ aspect: 'Speed', left: 'Fast', right: 'Faster' }],
            },
          ],
        },
      ],
    });

    const result = validateClarityDocument(doc);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('blocks[0].baselineIndex'))).toBe(true);
    expect(
      result.errors.some(
        (e) => e.includes('blocks[1].stages[1].id') && e.includes('duplicate stage id "dup-id"')
      )
    ).toBe(true);
    expect(
      result.errors.some((e) => e.includes('blocks[2].leftTone') && e.includes('invalid tone'))
    ).toBe(true);
  });

  it('emits warnings for unrecognized Mermaid header, empty image.alt, all-zero bar-chart, and diverging segment sum', () => {
    const doc = makeMinimalValidDoc({
      concepts: [
        {
          id: 'concept-visual-warnings',
          title: 'Visual Warnings',
          category: 'Validation',
          difficulty: 'foundational',
          tldr: 'Exercises non-fatal visual quality warnings.',
          whyItMattersHere: 'Guides authors toward clear, accessible visuals.',
          relatedFiles: ['src/app.ts'],
          blocks: [
            {
              type: 'mermaid',
              title: 'Unrecognized Header',
              chart: 'customGraph LR\n  A --> B',
            },
            {
              type: 'image',
              title: 'Missing Alt Text',
              src: 'https://example.com/diagram.png',
              alt: '   ',
            },
            {
              type: 'bar-chart',
              title: 'All Zero Chart',
              unit: 'ms',
              items: [
                { label: 'Run A', value: 0 },
                { label: 'Run B', value: 0 },
              ],
            },
            {
              type: 'bar-chart',
              title: 'Diverging Segments',
              unit: 'bits',
              items: [
                {
                  label: 'Packet',
                  value: 100,
                  segments: [
                    { label: 'Header', value: 20, tone: 'sky' },
                    { label: 'Payload', value: 20, tone: 'emerald' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    const result = validateClarityDocument(doc);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(
      result.warnings.some(
        (w) => w.includes('blocks[0].chart') && w.includes('recognized diagram header')
      )
    ).toBe(true);
    expect(
      result.warnings.some((w) => w.includes('blocks[1].alt') && w.includes('empty alt text'))
    ).toBe(true);
    expect(
      result.warnings.some(
        (w) => w.includes('blocks[2].items') && w.includes('all bar-chart values are 0')
      )
    ).toBe(true);
    expect(
      result.warnings.some(
        (w) => w.includes('blocks[3].items[0].segments') && w.includes('diverges from item.value')
      )
    ).toBe(true);
  });
});
