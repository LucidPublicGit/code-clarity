import { describe, expect, it } from 'vitest';
import { collectMermaidCharts, injectBundleIntoStandaloneTemplate } from '@/lib/exporter';
import type { ClarityDocument } from '@shared/schema';

function makeDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'cl-999',
    title: 'Fix Dash Cooldown',
    summary: 'Clamps dash cooldown across client/server ticks.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'git',
      changelistId: 'CL #999',
      stats: { filesChanged: 1, additions: 3, deletions: 1 },
    },
    files: [
      {
        id: 'file-1',
        path: 'src/dash.ts',
        language: 'typescript',
        status: 'modified',
        additions: 3,
        deletions: 1,
        lines: [
          { lineNumber: 1, text: 'export const MAX_DASH = 3;', change: 'added' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
    ...overrides,
  };
}

const BASE_TEMPLATE = [
  '<!doctype html>',
  '<html>',
  '<head><title>Placeholder Title</title></head>',
  '<body>',
  '<script id="clarity-bundle" type="application/json">__CLARITY_BUNDLE_JSON__</script>',
  '</body>',
  '</html>',
].join('\n');

function extractBundleJson(html: string): string {
  const match = html.match(
    /<script id="clarity-bundle" type="application\/json">([\s\S]*?)<\/script>/
  );
  if (!match) {
    throw new Error('Could not extract clarity-bundle script contents');
  }
  return match[1];
}

describe('injectBundleIntoStandaloneTemplate', () => {
  it('throws when the template is missing the bundle placeholder', () => {
    expect(() =>
      injectBundleIntoStandaloneTemplate('<html><head><title>No placeholder</title></head></html>', makeDoc())
    ).toThrow(/missing its bundle placeholder/i);
  });

  it('escapes HTML special characters in <title> and falls back to changelistId when title is blank', () => {
    const doc = makeDoc({ title: 'A & B <script>alert(1)</script> > C' });
    const html = injectBundleIntoStandaloneTemplate(BASE_TEMPLATE, doc);

    expect(html).toContain(
      '<title>A &amp; B &lt;script&gt;alert(1)&lt;/script&gt; &gt; C — Code Clarity Briefing</title>'
    );

    const blankTitleDoc = makeDoc({ title: '   ' });
    const fallbackHtml = injectBundleIntoStandaloneTemplate(BASE_TEMPLATE, blankTitleDoc);
    expect(fallbackHtml).toContain('<title>CL #999 — Code Clarity Briefing</title>');
  });

  it('neutralizes </script> injection attempts inside serialized bundle fields', () => {
    const payload = '</script><script>alert("xss")</script></SCRIPT>';
    const doc = makeDoc({
      summary: payload,
      files: [
        {
          id: 'file-1',
          path: 'src/xss.ts',
          language: 'typescript',
          status: 'modified',
          additions: 1,
          deletions: 0,
          lines: [{ lineNumber: 1, text: `const s = "${payload}";`, change: 'added' }],
        },
      ],
    });

    const html = injectBundleIntoStandaloneTemplate(BASE_TEMPLATE, doc);
    const rawJson = extractBundleJson(html);

    expect(rawJson.toLowerCase()).not.toContain('</script');
    expect(rawJson).not.toContain('<');
    expect(rawJson).not.toContain('>');
    expect(rawJson).toContain('\\u003c/script\\u003e');

    const roundTripped = JSON.parse(rawJson) as ClarityDocument;
    expect(roundTripped.summary).toBe(payload);
    expect(roundTripped.files[0].lines[0].text).toBe(`const s = "${payload}";`);
  });

  it('preserves $ replacement sequences verbatim without corrupting JSON or title', () => {
    const dollarSummary = 'Price $& $$ $\' $` $1 __CLARITY_BUNDLE_JSON__';
    const dollarTitle = 'Handle $& and $$ in $1';
    const doc = makeDoc({
      title: dollarTitle,
      summary: dollarSummary,
    });

    const html = injectBundleIntoStandaloneTemplate(BASE_TEMPLATE, doc);
    expect(html).toContain('<title>Handle $&amp; and $$ in $1 — Code Clarity Briefing</title>');

    const rawJson = extractBundleJson(html);
    const parsed = JSON.parse(rawJson) as ClarityDocument;
    expect(parsed.title).toBe(dollarTitle);
    expect(parsed.summary).toBe(dollarSummary);
  });

  it('round-trips a full ClarityDocument cleanly via JSON.parse', () => {
    const doc = makeDoc({
      qa: [
        {
          id: 'qa-1',
          question: 'Does `a < b && c > d` hold?',
          askedBy: 'bob',
          role: 'reviewer',
          status: 'answered',
          tags: ['edge-case'],
          answer: 'Yes — guarded before `</script>` boundary.',
          createdAt: '2026-01-01T00:10:00.000Z',
        },
      ],
    });

    const html = injectBundleIntoStandaloneTemplate(BASE_TEMPLATE, doc);
    const parsed = JSON.parse(extractBundleJson(html)) as ClarityDocument;
    expect(parsed).toEqual(doc);
  });

  it('injects preRenderedMermaid SVG map onto window.__CLARITY_MERMAID_SVGS__ with </script> escaping intact', () => {
    const doc = makeDoc();
    const chartKey = 'dark\0flowchart LR\nA-->B';
    const maliciousSvg = '<svg><text>Safe</text><script>alert(1)</script></svg></SCRIPT>';
    const preRendered = {
      [chartKey]: maliciousSvg,
    };

    const html = injectBundleIntoStandaloneTemplate(BASE_TEMPLATE, doc, preRendered);
    const match = html.match(
      /<script>window\.__CLARITY_MERMAID_SVGS__=([\s\S]*?);<\/script>\n<\/body>/
    );
    expect(match).not.toBeNull();

    const rawMermaidJson = match![1];
    expect(rawMermaidJson.toLowerCase()).not.toContain('</script');
    expect(rawMermaidJson).not.toContain('<');
    expect(rawMermaidJson).not.toContain('>');
    expect(rawMermaidJson).toContain('\\u003c/script\\u003e');

    const parsed = JSON.parse(rawMermaidJson) as Record<string, string>;
    expect(parsed[chartKey]).toBe(maliciousSvg);
  });

  it('omits __CLARITY_MERMAID_SVGS__ script when preRenderedMermaid is empty', () => {
    const html = injectBundleIntoStandaloneTemplate(BASE_TEMPLATE, makeDoc(), {});
    expect(html).not.toContain('__CLARITY_MERMAID_SVGS__');
  });

  it('replaces only the #clarity-bundle script slot even when inlined JS earlier in <head> mentions __CLARITY_BUNDLE_JSON__', () => {
    const singleFileTemplate = [
      '<!doctype html>',
      '<html>',
      '<head>',
      '<title>Code Clarity — Standalone Briefing</title>',
      '<script type="module">const PLACEHOLDER = "__CLARITY_BUNDLE_JSON__"; if (raw === "__CLARITY_BUNDLE_JSON__") {}</script>',
      '</head>',
      '<body>',
      '<div id="root"></div>',
      '<script id="clarity-bundle" type="application/json">__CLARITY_BUNDLE_JSON__</script>',
      '</body>',
      '</html>',
    ].join('\n');

    const doc = makeDoc({ title: 'Single-File Safe Injection' });
    const html = injectBundleIntoStandaloneTemplate(singleFileTemplate, doc);

    expect(html).toContain(
      '<script type="module">const PLACEHOLDER = "__CLARITY_BUNDLE_JSON__"; if (raw === "__CLARITY_BUNDLE_JSON__") {}</script>'
    );
    const parsed = JSON.parse(extractBundleJson(html)) as ClarityDocument;
    expect(parsed.title).toBe('Single-File Safe Injection');
  });

  it('collectMermaidCharts collects and deduplicates charts from both concepts and QA answerBlocks', () => {
    const doc = makeDoc({
      concepts: [
        {
          id: 'c-1',
          title: 'Flow',
          category: 'Core',
          difficulty: 'foundational',
          tldr: 'Flow overview',
          whyItMattersHere: 'Important',
          relatedFiles: [],
          blocks: [
            { type: 'mermaid', title: 'Concept Chart', chart: 'flowchart LR\nA-->B' },
            { type: 'mermaid', title: 'Blank Chart', chart: '   ' },
          ],
        },
      ],
      qa: [
        {
          id: 'qa-1',
          question: 'How does retry work?',
          answer: 'See diagram.',
          status: 'answered',
          answerBlocks: [
            { type: 'mermaid', title: 'Duplicate Chart', chart: 'flowchart LR\nA-->B' },
            { type: 'mermaid', title: 'QA Chart', chart: 'sequenceDiagram\nClient->>Server: Retry' },
          ],
        },
      ],
    });

    expect(collectMermaidCharts(doc)).toEqual([
      'flowchart LR\nA-->B',
      'sequenceDiagram\nClient->>Server: Retry',
    ]);
  });
});
