import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { applyAutoDraft } from '@shared/autoDraft';
import { parseUnifiedDiff } from '@shared/diffParser';
import { analyzeDocumentReadability } from '@shared/readability';
import {
  MERMAID_HEADER_RE,
  parseAndValidateClarityDocument,
  validateClarityDocument,
  validateReviewFeedbackPatch,
} from '@shared/validate';
import type { ClarityDocument, LearningBlock, ReviewFeedbackPatch } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { RichProse, isSafeHttpUrl, renderInlineMarkdown } from '@/lib/markdown';

function makeMinimalDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'doc-val-1',
    title: 'Validation Baseline Document',
    summary: 'Minimal schema-valid document used for validator unit tests.',
    createdAt: '2026-01-10T00:00:00.000Z',
    updatedAt: '2026-01-10T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'git',
      changelistId: 'PR #101',
      stats: { filesChanged: 1, additions: 2, deletions: 1 },
    },
    files: [
      {
        id: 'file-main',
        path: 'src/engine/reconcile.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 2,
        deletions: 1,
        lines: [
          { lineNumber: 10, oldLineNumber: 10, text: 'export function reconcile(v: number) {', change: 'context' },
          { lineNumber: 11, oldLineNumber: 11, text: '  return v;', change: 'removed' },
          { lineNumber: 11, text: '  if (!Number.isFinite(v)) return 0;', change: 'added' },
          { lineNumber: 12, text: '  return Math.max(0, v);', change: 'added' },
          { lineNumber: 13, oldLineNumber: 12, text: '}', change: 'context' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [
      {
        id: 'trace-main',
        title: 'Nominal Reconcile',
        badge: 'Happy Path',
        description: 'Walks through reconcile().',
        steps: [
          {
            id: 'step-1',
            title: 'Clamp value',
            phase: 'Entry',
            fileId: 'file-main',
            startLine: 10,
            endLine: 13,
            narrative: 'Validates finiteness and clamps negative values.',
            whyThisMatters: 'Prevents NaN propagation.',
            callStack: [
              { fn: 'reconcile', fileId: 'file-main', fileName: 'reconcile.ts', line: 11 },
            ],
            watches: [{ name: 'v', value: '42', scope: 'local' }],
          },
        ],
      },
    ],
    qa: [],
    ...overrides,
  };
}

function docWithBlocks(blocks: unknown[]): unknown {
  return makeMinimalDoc({
    concepts: [
      {
        id: 'concept-blocks',
        title: 'Learning Blocks Test Concept',
        category: 'Testing',
        difficulty: 'intermediate',
        tldr: 'Tests every learning block validator branch.',
        whyItMattersHere: 'Ensures authored visuals match the schema.',
        relatedFiles: ['src/engine/reconcile.ts'],
        blocks: blocks as LearningBlock[],
      },
    ],
  });
}

describe('shared/validate — validateClarityDocument & parseAndValidateClarityDocument', () => {
  describe('valid documents', () => {
    it('validates SAMPLE_UNREAL_CL with zero errors, zero warnings, and accurate summary counts', () => {
      const result = validateClarityDocument(SAMPLE_UNREAL_CL);

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.issues).toEqual([]);
      expect(result.summary).toMatchObject({
        title: SAMPLE_UNREAL_CL.title,
        changelistId: SAMPLE_UNREAL_CL.vcs.changelistId,
        vcsType: 'perforce',
        files: SAMPLE_UNREAL_CL.files.length,
        concepts: SAMPLE_UNREAL_CL.concepts.length,
        traces: SAMPLE_UNREAL_CL.traces.length,
        qa: SAMPLE_UNREAL_CL.qa.length,
      });
      expect(result.summary?.steps).toBeGreaterThan(0);
      expect(result.summary?.optionalSections).toEqual(
        expect.arrayContaining(['changeMap', 'assumptions', 'decisions', 'verification', 'presentation'])
      );
    });

    it('validates minimal valid documents with empty traces/concepts/proposals/qa', () => {
      const minimal = makeMinimalDoc({ traces: [], concepts: [], conceptProposals: [], qa: [] });
      const result = validateClarityDocument(minimal);

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.summary?.traces).toBe(0);
      expect(result.summary?.steps).toBe(0);
      expect(result.summary?.optionalSections).toEqual([]);

      const roundTripped = parseAndValidateClarityDocument(JSON.stringify(minimal));
      expect('doc' in roundTripped).toBe(true);
      if ('doc' in roundTripped) {
        expect(roundTripped.doc.id).toBe('doc-val-1');
        expect(roundTripped.warnings).toEqual([]);
      }
    });
  });

  describe('missing required fields & malformed roots', () => {
    it('rejects non-object roots (null, primitives, arrays) and invalid JSON strings', () => {
      for (const badRoot of [null, undefined, 'hello', 42, true, []]) {
        const res = validateClarityDocument(badRoot);
        expect(res.valid).toBe(false);
        expect(res.errors).toContain('Root document must be a JSON object.');
        expect(res.summary).toBeUndefined();
      }

      const badJson = parseAndValidateClarityDocument('{"broken":');
      expect('error' in badJson).toBe(true);
      if ('error' in badJson) {
        expect(badJson.error).toMatch(/Invalid JSON/i);
        expect(badJson.errors).toHaveLength(1);
      }
    });

    it('reports errors for missing top-level metadata, invalid schemaVersion, missing vcs, and missing files', () => {
      const result = validateClarityDocument({
        schemaVersion: '2.0',
        id: '   ',
        // title, summary, createdAt, updatedAt, author missing
        // vcs missing
        // files missing
        // conceptProposals, concepts, traces, qa missing
      });

      expect(result.valid).toBe(false);
      for (const expectedPath of [
        'schemaVersion',
        'id',
        'title',
        'summary',
        'createdAt',
        'updatedAt',
        'author',
        'vcs',
        'files',
        'conceptProposals',
        'concepts',
        'traces',
        'qa',
      ]) {
        expect(result.issues.some((i) => i.level === 'error' && i.path === expectedPath)).toBe(true);
      }

      const parsed = parseAndValidateClarityDocument({ schemaVersion: '0.9' });
      expect('error' in parsed).toBe(true);
      if ('error' in parsed) {
        expect(parsed.error).toMatch(/Invalid Clarity document/i);
        expect(parsed.errors.length).toBeGreaterThan(3);
      }
    });

    it('validates vcs fields, stats types, and warns when vcs.stats drifts from files[] totals', () => {
      const badVcs = makeMinimalDoc({
        vcs: {
          type: 'svn' as 'git',
          changelistId: '',
          stats: { filesChanged: -1, additions: 1.5, deletions: -2 },
        },
      });
      const badRes = validateClarityDocument(badVcs);
      expect(badRes.valid).toBe(false);
      expect(badRes.issues.some((i) => i.path === 'vcs.type')).toBe(true);
      expect(badRes.issues.some((i) => i.path === 'vcs.changelistId')).toBe(true);
      expect(badRes.issues.some((i) => i.path === 'vcs.stats.filesChanged')).toBe(true);
      expect(badRes.issues.some((i) => i.path === 'vcs.stats.additions')).toBe(true);
      expect(badRes.issues.some((i) => i.path === 'vcs.stats.deletions')).toBe(true);

      const drifted = makeMinimalDoc({
        vcs: {
          type: 'git',
          changelistId: 'PR #101',
          stats: { filesChanged: 5, additions: 99, deletions: 0 },
        },
      });
      const driftRes = validateClarityDocument(drifted);
      expect(driftRes.valid).toBe(true);
      expect(driftRes.warnings.some((w) => w.includes('vcs.stats') && w.includes('differs from files[]'))).toBe(true);
    });

    it('detects duplicate file IDs and invalid file/line fields', () => {
      const doc = makeMinimalDoc({
        vcs: {
          type: 'git',
          changelistId: 'PR #101',
          stats: { filesChanged: 2, additions: 2, deletions: 1 },
        },
        files: [
          makeMinimalDoc().files[0],
          {
            id: 'file-main', // duplicate
            path: '',
            language: '',
            status: 'copied' as 'modified',
            category: 'unknown' as 'core',
            additions: -1,
            deletions: -1,
            lines: [
              { lineNumber: 0, oldLineNumber: -3, text: 123 as unknown as string, change: 'edited' as 'added' },
            ],
          },
        ],
      });

      const res = validateClarityDocument(doc);
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes('files[1].id') && e.includes('duplicate file id'))).toBe(true);
      expect(res.errors.some((e) => e.includes('files[1].status'))).toBe(true);
      expect(res.errors.some((e) => e.includes('files[1].category'))).toBe(true);
      expect(res.errors.some((e) => e.includes('files[1].lines[0].lineNumber'))).toBe(true);
      expect(res.errors.some((e) => e.includes('files[1].lines[0].oldLineNumber'))).toBe(true);
      expect(res.errors.some((e) => e.includes('files[1].lines[0].text'))).toBe(true);
      expect(res.errors.some((e) => e.includes('files[1].lines[0].change'))).toBe(true);
    });
  });

  describe('invalid file anchors and line ranges across traces, assumptions, and Q&A', () => {
    it('reports errors on trace step unknown fileId, inverted ranges, out-of-bounds lines, and broken callStack/branches', () => {
      const doc = makeMinimalDoc({
        traces: [
          {
            id: 'trace-bad',
            title: 'Broken Trace',
            badge: 'Error',
            description: 'Exercises trace validation errors.',
            steps: [
              {
                id: 's1',
                title: 'Unknown file and bad range',
                phase: 'Entry',
                fileId: 'file-does-not-exist',
                startLine: 15,
                endLine: 10,
                narrative: 'Test.',
                whyThisMatters: 'Test.',
                callStack: [
                  { fn: 'foo', fileId: 'file-missing', fileName: 'missing.ts', line: 0 },
                ],
                watches: [{ name: 'x', value: '1', scope: 'invalid' as 'local' }],
                inlineAnnotations: [{ line: 0, label: '', tone: 'bad-tone' as 'info' }],
                branches: [
                  {
                    id: 'b1',
                    label: 'Jump',
                    condition: 'x > 0',
                    targetTraceId: 'trace-missing',
                    tone: 'fatal' as 'danger',
                  },
                ],
                linkedConceptIds: ['missing-concept'],
                linkedQaIds: ['missing-qa'],
              },
              {
                id: 's2',
                title: 'Out-of-bounds lines on valid file',
                phase: 'Mid',
                fileId: 'file-main',
                startLine: 5, // file-main spans [10, 13]
                endLine: 25,
                narrative: 'Out of range.',
                whyThisMatters: 'Should error.',
                callStack: [],
                watches: [],
                branches: [
                  {
                    id: 'b2',
                    label: 'Bad step target',
                    condition: 'y',
                    targetTraceId: 'trace-bad',
                    targetStepId: 'step-not-in-trace',
                  },
                ],
              },
            ],
          },
        ],
      });

      const res = validateClarityDocument(doc);
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes('traces[0].steps[0].fileId') && e.includes('unknown fileId'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[0]') && e.includes('startLine (15) must be <= endLine (10)'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[0].callStack[0].fileId'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[0].callStack[0].line'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[0].watches[0].scope'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[0].inlineAnnotations[0].tone'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[0].branches[0].targetTraceId'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[0].branches[0].tone'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[1].startLine') && e.includes('outside file "file-main" range [10, 13]'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[1].endLine') && e.includes('outside file "file-main" range [10, 13]'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[1].branches[0].targetStepId') && e.includes('not found in trace'))).toBe(true);

      // Soft-link warnings
      expect(res.warnings.some((w) => w.includes('linkedConceptIds') && w.includes('missing-concept'))).toBe(true);
      expect(res.warnings.some((w) => w.includes('linkedQaIds') && w.includes('missing-qa'))).toBe(true);
    });

    it('reports errors and warnings for invalid assumption anchors and enum values', () => {
      const doc = makeMinimalDoc({
        assumptions: [
          {
            id: 'asm-1',
            statement: 'Unknown file anchor',
            category: 'networking',
            severity: 'high',
            ifViolated: 'Breaks.',
            guardOrMitigation: 'Check.',
            status: 'unverified',
            anchor: {
              fileId: 'file-unknown',
              startLine: 12,
              endLine: 10, // start > end
              traceId: 'trace-ghost',
              stepId: 'step-ghost',
              conceptId: 'concept-ghost',
              label: 'unknown:12-10',
            },
          },
          {
            id: 'asm-2',
            statement: 'Out-of-range anchor on valid file',
            category: 'invalid-cat' as 'state',
            severity: 'critical' as 'high',
            ifViolated: 'Breaks.',
            guardOrMitigation: 'Check.',
            status: 'open' as 'flagged',
            anchor: {
              fileId: 'file-main',
              startLine: 1, // below 10
              endLine: 50, // above 13
              label: 'reconcile.ts:1-50',
            },
          },
        ],
      });

      const res = validateClarityDocument(doc);
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes('assumptions[0].anchor.fileId') && e.includes('unknown fileId'))).toBe(true);
      expect(res.errors.some((e) => e.includes('assumptions[0].anchor') && e.includes('startLine (12) must be <= endLine (10)'))).toBe(true);
      expect(res.errors.some((e) => e.includes('assumptions[1].category'))).toBe(true);
      expect(res.errors.some((e) => e.includes('assumptions[1].severity'))).toBe(true);
      expect(res.errors.some((e) => e.includes('assumptions[1].status'))).toBe(true);
      expect(res.errors.some((e) => e.includes('assumptions[1].anchor.startLine') && e.includes('outside file'))).toBe(true);
      expect(res.errors.some((e) => e.includes('assumptions[1].anchor.endLine') && e.includes('outside file'))).toBe(true);

      expect(res.warnings.some((w) => w.includes('assumptions[0].anchor.traceId'))).toBe(true);
      expect(res.warnings.some((w) => w.includes('assumptions[0].anchor.stepId'))).toBe(true);
      expect(res.warnings.some((w) => w.includes('assumptions[0].anchor.conceptId'))).toBe(true);
    });

    it('reports errors on invalid Q&A anchors, inverted ranges, duplicate IDs, and unknown revision refs', () => {
      const doc = makeMinimalDoc({
        revisions: [
          {
            id: 'rev-1',
            roundLabel: 'Round 1',
            createdAt: '2026-01-10T00:00:00.000Z',
            summary: 'Initial',
            resolvedQaIds: [],
            fileDeltas: [],
          },
        ],
        qa: [
          {
            id: 'qa-1',
            question: 'Valid question with bad anchor',
            askedBy: 'bob',
            role: 'reviewer',
            status: 'unanswered',
            tags: ['check'],
            anchor: {
              fileId: 'file-main',
              startLine: 13,
              endLine: 11,
              label: '',
            },
            resolvedInRevisionId: 'rev-999',
            createdAt: '2026-01-10T01:00:00.000Z',
          },
          {
            id: 'qa-1', // duplicate
            question: 'Unknown file and OOB line',
            askedBy: 'bob',
            role: 'bot' as 'reviewer',
            status: 'closed' as 'answered',
            tags: [],
            anchor: {
              fileId: 'file-nope',
              startLine: 0,
              endLine: -5,
              label: 'nope',
            },
            createdAt: '2026-01-10T01:05:00.000Z',
          },
        ],
      });

      const res = validateClarityDocument(doc);
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes('qa[0].anchor.label'))).toBe(true);
      expect(res.errors.some((e) => e.includes('qa[0].anchor') && e.includes('startLine (13) must be <= endLine (11)'))).toBe(true);
      expect(res.errors.some((e) => e.includes('qa[1].id') && e.includes('duplicate qa id'))).toBe(true);
      expect(res.errors.some((e) => e.includes('qa[1].role'))).toBe(true);
      expect(res.errors.some((e) => e.includes('qa[1].status'))).toBe(true);
      expect(res.errors.some((e) => e.includes('qa[1].anchor.fileId') && e.includes('unknown fileId'))).toBe(true);
      expect(res.errors.some((e) => e.includes('qa[1].anchor.startLine'))).toBe(true);
      expect(res.errors.some((e) => e.includes('qa[1].anchor.endLine'))).toBe(true);
      expect(res.warnings.some((w) => w.includes('qa[0].resolvedInRevisionId') && w.includes('rev-999'))).toBe(true);
    });
  });

  describe('MERMAID_HEADER_RE coverage', () => {
    it.each([
      'C4Dynamic',
      'C4Deployment',
      'C4Context',
      'C4Container',
      'C4Component',
      'radar-beta',
      'zenuml',
      'flowchart-v2',
      'flowchart-v2 TD',
      'flowchart LR',
      'flowchart-elk TB',
      'graph TD',
      'sequenceDiagram',
      'classDiagram',
      'classDiagram-v2',
      'stateDiagram',
      'stateDiagram-v2',
      'erDiagram',
      'journey',
      'gantt',
      'pie',
      'quadrantChart',
      'requirementDiagram',
      'gitGraph',
      'mindmap',
      'timeline',
      'sankey-beta',
      'xychart-beta',
      'block-beta',
      'packet-beta',
      'kanban',
      'architecture-beta',
    ])('accepts recognized Mermaid header: %s', (header) => {
      expect(MERMAID_HEADER_RE.test(header)).toBe(true);

      const res = validateClarityDocument(
        docWithBlocks([
          {
            type: 'mermaid',
            title: `Chart ${header}`,
            chart: `${header}\n  A --> B`,
          },
        ])
      );
      expect(res.valid).toBe(true);
      expect(res.warnings).toEqual([]);
    });

    it('accepts Mermaid charts preceded by comments and YAML frontmatter', () => {
      const chart = [
        '---',
        'title: Network Handshake',
        '---',
        '%% Leading directive comment',
        '',
        'C4Dynamic',
        '  Rel(client, server, "ServerMove")',
      ].join('\n');

      const res = validateClarityDocument(
        docWithBlocks([{ type: 'mermaid', title: 'Frontmatter C4Dynamic', chart }])
      );
      expect(res.valid).toBe(true);
      expect(res.warnings).toEqual([]);
    });

    it.each([
      'invalidDiagram',
      'flowchartx TD',
      'sequenceDiagramV3',
      'C4Unknown',
      'radar-alpha',
      'zenuml2',
      'digraph G {',
      '   flowchart LR',
    ])('rejects unrecognized Mermaid header: %s', (badHeader) => {
      expect(MERMAID_HEADER_RE.test(badHeader)).toBe(false);
    });

    it('warns on unrecognized or comment-only Mermaid headers inside learning blocks', () => {
      const res = validateClarityDocument(
        docWithBlocks([
          { type: 'mermaid', title: 'Invalid Header', chart: 'unknownDiagram\n  A --> B' },
          { type: 'mermaid', title: 'Comments Only', chart: '%% just a comment\n   ' },
        ])
      );
      expect(res.valid).toBe(true);
      expect(res.warnings.filter((w) => w.includes('recognized diagram header'))).toHaveLength(2);
    });
  });

  describe('learning block validation (all 8 block types)', () => {
    it('accepts valid instances of all 8 learning block types with zero errors and zero warnings', () => {
      const allValidBlocks: LearningBlock[] = [
        {
          type: 'mental-model',
          title: 'Double-Buffered State',
          analogy: 'Like writing onto a draft notepad before swapping it to the whiteboard.',
          explanation: 'State updates mutate the staging buffer until validation passes.',
          keyInsight: 'Readers never see half-written state.',
        },
        {
          type: 'mermaid',
          title: 'Call Sequence',
          chart: 'sequenceDiagram\n  Client->>Server: Request\n  Server-->>Client: Ack',
          caption: 'Lockstep acknowledgement',
        },
        {
          type: 'interactive-flow',
          title: 'Pipeline Stages',
          lanes: ['Client', 'Server'],
          stages: [
            {
              id: 'st-1',
              label: 'Input',
              laneIndex: 0,
              summary: 'Captures input frame.',
              stateBadge: 'PREDICT',
              transitionLabel: 'RPC',
              highlight: 'normal',
            },
            {
              id: 'st-2',
              label: 'Validate',
              laneIndex: 1,
              summary: 'Server checks bounds.',
              highlight: 'success',
            },
          ],
        },
        {
          type: 'bar-chart',
          title: 'Frame Budget',
          subtitle: 'Before vs After',
          unit: 'ms',
          baselineIndex: 0,
          targetValue: 16.6,
          targetLabel: '60 FPS',
          higherIsBetter: false,
          showDelta: true,
          items: [
            {
              label: 'Before',
              value: 18,
              tone: 'rose',
              detail: 'Missed frame target',
              segments: [
                { label: 'Physics', value: 10, tone: 'amber' },
                { label: 'Net', value: 8, tone: 'rose' },
              ],
            },
            {
              label: 'After',
              value: 11,
              tone: 'emerald',
            },
          ],
        },
        {
          type: 'comparison',
          title: 'Approach Comparison',
          leftLabel: 'Legacy',
          rightLabel: 'New',
          leftTone: 'danger',
          rightTone: 'positive',
          rows: [{ aspect: 'Memory', left: 'Heap alloc per tick', right: 'Zero alloc' }],
        },
        {
          type: 'code-example',
          title: 'Safe Clamp',
          language: 'typescript',
          code: 'export const clamp = (v: number) => (Number.isFinite(v) ? Math.max(0, v) : 0);',
          caption: 'Pure guard helper',
        },
        {
          type: 'callout',
          variant: 'pitfall',
          title: 'Watch out for NaN',
          body: 'Math.max(0, NaN) returns NaN, so check Number.isFinite first.',
        },
        {
          type: 'image',
          title: 'Flamegraph',
          src: 'https://example.com/flamegraph.png',
          alt: 'CPU flamegraph showing 38% drop in reconcile time',
          caption: 'Captured in Release build',
        },
      ];

      const res = validateClarityDocument(docWithBlocks(allValidBlocks));
      expect(res.valid).toBe(true);
      expect(res.errors).toEqual([]);
      expect(res.warnings).toEqual([]);
    });

    it('rejects unknown block types and non-object blocks', () => {
      const res = validateClarityDocument(
        docWithBlocks([null, { type: 'video', title: 'Unsupported' }])
      );
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes('blocks[0]: must be an object'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[1].type') && e.includes('invalid learning block type'))).toBe(true);
    });

    it('validates mental-model, code-example, callout, and mermaid error branches', () => {
      const res = validateClarityDocument(
        docWithBlocks([
          { type: 'mental-model', title: '', analogy: '', explanation: '', keyInsight: '' },
          { type: 'code-example', title: 'Bad Code', language: '', code: 123 },
          { type: 'callout', title: 'Bad Callout', variant: 'danger', body: '' },
          { type: 'mermaid', title: 'Bad Mermaid', chart: '', caption: 42 },
        ])
      );

      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes('blocks[0].title'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[0].analogy'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[0].explanation'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[0].keyInsight'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[1].language'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[1].code'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[2].variant'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[2].body'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[3].chart'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[3].caption'))).toBe(true);
    });

    it('validates bar-chart errors and quality warnings (zero values, negative+segments, segment sum drift)', () => {
      const invalidChartRes = validateClarityDocument(
        docWithBlocks([
          {
            type: 'bar-chart',
            title: 'Malformed Chart',
            unit: '',
            subtitle: 99,
            targetValue: Number.POSITIVE_INFINITY,
            targetLabel: 123,
            higherIsBetter: 'yes',
            showDelta: 1,
            baselineIndex: 3,
            items: [
              {
                label: '',
                value: Number.NaN,
                detail: 5,
                tone: 'neon',
                segments: [{ label: '', value: -2, tone: 'bad' }],
              },
            ],
          },
          {
            type: 'bar-chart',
            title: 'Empty Items',
            unit: 'ms',
            items: [],
          },
        ])
      );

      expect(invalidChartRes.valid).toBe(false);
      for (const pathFrag of [
        'blocks[0].unit',
        'blocks[0].subtitle',
        'blocks[0].targetValue',
        'blocks[0].targetLabel',
        'blocks[0].higherIsBetter',
        'blocks[0].showDelta',
        'blocks[0].baselineIndex',
        'blocks[0].items[0].label',
        'blocks[0].items[0].value',
        'blocks[0].items[0].detail',
        'blocks[0].items[0].tone',
        'blocks[0].items[0].segments[0].label',
        'blocks[0].items[0].segments[0].value',
        'blocks[0].items[0].segments[0].tone',
        'blocks[1].items',
      ]) {
        expect(invalidChartRes.errors.some((e) => e.includes(pathFrag))).toBe(true);
      }

      const warningChartRes = validateClarityDocument(
        docWithBlocks([
          {
            type: 'bar-chart',
            title: 'Negative + Stacked',
            unit: 'ms',
            items: [
              { label: 'Delta', value: -5 },
              {
                label: 'Total',
                value: 50,
                segments: [
                  { label: 'A', value: 10 },
                  { label: 'B', value: 10 },
                ],
              },
            ],
          },
        ])
      );
      expect(warningChartRes.valid).toBe(true);
      expect(
        warningChartRes.warnings.some((w) => w.includes('negative bar-chart values appear alongside stacked segments'))
      ).toBe(true);
      expect(warningChartRes.warnings.some((w) => w.includes('diverges from item.value'))).toBe(true);
    });

    it('validates interactive-flow, comparison, and image error/warning branches', () => {
      const res = validateClarityDocument(
        docWithBlocks([
          {
            type: 'interactive-flow',
            title: 'Bad Flow',
            lanes: ['OnlyLane'],
            stages: [
              {
                id: 's1',
                label: 'First',
                laneIndex: 2, // out of range [0, 0]
                summary: 'Out of lane range.',
                stateBadge: 123,
                transitionLabel: false,
                highlight: 'critical',
              },
              {
                id: 's1', // duplicate
                label: '',
                laneIndex: 0,
                summary: '',
              },
            ],
          },
          {
            type: 'comparison',
            title: 'Bad Comparison',
            leftLabel: '',
            rightLabel: '',
            leftTone: 'magenta',
            rightTone: 'cyan',
            rows: [{ aspect: '', left: 1, right: 2 }],
          },
          {
            type: 'image',
            title: 'Unsafe Image',
            src: 'javascript:alert(1)',
            alt: 42,
          },
          {
            type: 'image',
            title: 'Empty Alt Image',
            src: '/safe/diagram.png',
            alt: '   ',
          },
        ])
      );

      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes('blocks[0].stages[0].laneIndex'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[0].stages[0].stateBadge'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[0].stages[0].transitionLabel'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[0].stages[0].highlight'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[0].stages[1].id') && e.includes('duplicate stage id'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[1].leftLabel'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[1].rightLabel'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[1].leftTone'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[1].rightTone'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[1].rows[0].aspect'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[2].src') && e.includes('unsafe'))).toBe(true);
      expect(res.errors.some((e) => e.includes('blocks[2].alt'))).toBe(true);
      expect(res.warnings.some((w) => w.includes('blocks[3].alt') && w.includes('empty alt text'))).toBe(true);
    });
  });

  describe('optional sections (changeMap, decisions, verification, presentation)', () => {
    it('validates changeMap boundary fileIds and presentation slide cross-references', () => {
      const doc = makeMinimalDoc({
        changeMap: {
          summary: 'Touches reconcile',
          blastRadius: 'extreme' as 'high',
          subsystems: ['engine'],
          boundaries: [
            {
              id: 'b1',
              from: 'Caller',
              to: 'Reconcile',
              protocol: 'Direct',
              riskNote: 'Check NaN',
              fileIds: ['file-nonexistent'],
            },
          ],
        },
        presentation: [
          { id: 'sl-1', kind: 'decisions', title: 'Decisions', refId: 'dec-missing', enabled: true },
          { id: 'sl-1', kind: 'verification', title: 'Dup Slide', refId: 'ver-missing', enabled: true },
          { id: 'sl-3', kind: 'qa', title: 'QA Slide', refId: 'qa-missing', enabled: true },
        ],
      });

      const res = validateClarityDocument(doc);
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes('changeMap.blastRadius'))).toBe(true);
      expect(res.errors.some((e) => e.includes('changeMap.boundaries[0].fileIds') && e.includes('file-nonexistent'))).toBe(true);
      expect(res.errors.some((e) => e.includes('presentation[1].id') && e.includes('duplicate slide id'))).toBe(true);
      expect(res.warnings.some((w) => w.includes('presentation[0].refId') && w.includes('dec-missing'))).toBe(true);
      expect(res.warnings.some((w) => w.includes('presentation[1].refId') && w.includes('ver-missing'))).toBe(true);
      expect(res.warnings.some((w) => w.includes('presentation[2].refId') && w.includes('qa-missing'))).toBe(true);
    });
  });

  describe('pedagogical schema fields, provenance, advisories & ReviewFeedbackPatch.recallResults', () => {
    it('accepts all valid new pedagogical & provenance fields with zero errors and zero warnings', () => {
      const doc = makeMinimalDoc({
        conceptProposals: [
          {
            id: 'prop-1',
            title: 'Clamping Guard',
            category: 'Core',
            difficulty: 'foundational',
            relevance: 'Explains finite clamping.',
            touchedSymbols: ['reconcile'],
            status: 'pending',
            origin: 'ai',
          },
        ],
        concepts: [
          {
            id: 'concept-1',
            title: 'Finite Clamping',
            category: 'Core',
            difficulty: 'foundational',
            tldr: 'Guards NaN and clamps negatives.',
            whyItMattersHere: 'Prevents corrupt totals.',
            relatedFiles: ['file-main'],
            prerequisites: ['Number.isFinite semantics'],
            estimatedMinutes: 3,
            origin: 'authored',
            blocks: [
              {
                type: 'code-example',
                title: 'Annotated Guard',
                language: 'typescript',
                code: 'export function reconcile(v: number) {\n  if (!Number.isFinite(v)) return 0;\n  return Math.max(0, v);\n}',
                highlightLines: [2, 3],
                callouts: [
                  { line: 2, text: 'Rejects NaN/Infinity early.', tone: 'warning' },
                  { line: 3, text: 'Clamps negative numbers.', tone: 'positive' },
                ],
                anchor: {
                  fileId: 'file-main',
                  startLine: 10,
                  endLine: 13,
                  label: 'reconcile.ts:10-13',
                },
              },
              {
                type: 'callout',
                variant: 'check',
                title: 'Quick Check',
                body: 'What does reconcile(NaN) return?',
                answer: '0, because Number.isFinite(NaN) is false.',
                anchor: {
                  fileId: 'file-main',
                  startLine: 11,
                  endLine: 11,
                  label: 'reconcile.ts:11',
                },
              },
            ],
          },
        ],
        traces: [
          {
            id: 'trace-main',
            title: 'Nominal Reconcile',
            badge: 'Happy Path',
            description: 'Walks through reconcile().',
            origin: 'authored',
            steps: [
              {
                id: 'step-1',
                title: 'Clamp value',
                phase: 'Entry',
                fileId: 'file-main',
                startLine: 10,
                endLine: 13,
                narrative: 'Validates finiteness and clamps negative values.',
                whyThisMatters: 'Prevents NaN propagation.',
                callStack: [
                  { fn: 'reconcile', fileId: 'file-main', fileName: 'reconcile.ts', line: 11 },
                ],
                watches: [{ name: 'v', value: '42', scope: 'local' }],
                checkPrompt: {
                  question: 'What happens if v is -5?',
                  expectedAnswer: 'Math.max(0, -5) returns 0.',
                  hint: 'Inspect line 12.',
                },
              },
            ],
          },
        ],
        changeMap: {
          summary: 'Localized guard update.',
          blastRadius: 'low',
          subsystems: ['engine'],
          origin: 'auto-draft',
          boundaries: [
            {
              id: 'b-1',
              from: 'Caller',
              to: 'Reconcile',
              protocol: 'Direct call',
              riskNote: 'Safe clamp.',
              severity: 'medium',
              fileIds: ['file-main'],
            },
          ],
        },
        assumptions: [
          {
            id: 'asm-1',
            statement: 'Input is numeric.',
            category: 'state',
            severity: 'low',
            ifViolated: 'Returns 0.',
            guardOrMitigation: 'Number.isFinite guard.',
            status: 'verified',
            origin: 'authored',
          },
        ],
        decisions: [
          {
            id: 'dec-1',
            title: 'Return 0 on NaN',
            context: 'NaN propagates silently.',
            chosenApproach: 'Clamp to 0.',
            rationale: 'Predictable fallback.',
            alternatives: [],
            origin: 'ai',
          },
        ],
        verification: {
          summary: 'Unit tested.',
          origin: 'authored',
          cases: [
            {
              id: 'v-1',
              name: 'NaN check',
              kind: 'automated',
              status: 'pass',
              result: 'Passed',
            },
          ],
        },
      });

      const res = validateClarityDocument(doc);
      expect(res.valid).toBe(true);
      expect(res.errors).toEqual([]);
      expect(res.warnings).toEqual([]);
      expect(res.pedagogicalHints).toEqual([]);
    });

    it('rejects invalid origin, prerequisites, estimatedMinutes, code-example annotations, boundary severity, and trace checkPrompt', () => {
      const doc = makeMinimalDoc({
        conceptProposals: [
          {
            id: 'prop-bad',
            title: 'Bad Proposal',
            category: 'Core',
            difficulty: 'foundational',
            relevance: 'Test.',
            touchedSymbols: [],
            status: 'pending',
            origin: 'scraped' as 'ai',
          },
        ],
        concepts: [
          {
            id: 'concept-bad',
            title: 'Bad Concept',
            category: 'Core',
            difficulty: 'foundational',
            tldr: 'Test.',
            whyItMattersHere: 'Test.',
            relatedFiles: ['file-main'],
            origin: 'human' as 'authored',
            prerequisites: ['valid', '   '],
            estimatedMinutes: 0,
            blocks: [
              {
                type: 'code-example',
                title: 'Bad Code Example',
                language: 'ts',
                code: 'const a = 1;\nconst b = 2;',
                highlightLines: [0, 5],
                callouts: [
                  { line: 4, text: '', tone: 'danger' as 'warning' },
                ],
                anchor: {
                  fileId: 'file-missing',
                  startLine: 10,
                  endLine: 11,
                  label: '',
                },
              },
              {
                type: 'callout',
                variant: 'check',
                title: 'Bad Anchor Callout',
                body: 'Question?',
                anchor: {
                  fileId: 'file-main',
                  startLine: 99,
                  endLine: 100,
                  label: 'bad range',
                },
              },
            ],
          },
        ],
        traces: [
          {
            id: 'trace-bad',
            title: 'Bad Trace',
            badge: 'Test',
            description: 'Checks checkPrompt errors.',
            origin: 'manual' as 'authored',
            steps: [
              {
                id: 's1',
                title: 'Step',
                phase: 'Entry',
                fileId: 'file-main',
                startLine: 10,
                endLine: 13,
                narrative: 'Runs.',
                whyThisMatters: 'Matters.',
                callStack: [],
                watches: [],
                checkPrompt: {
                  question: '',
                  expectedAnswer: '   ',
                  hint: 123 as unknown as string,
                },
              },
            ],
          },
        ],
        changeMap: {
          summary: 'Bad map',
          blastRadius: 'low',
          subsystems: ['engine'],
          origin: 'unknown' as 'auto-draft',
          boundaries: [
            {
              id: 'b1',
              from: 'A',
              to: 'B',
              protocol: 'Direct',
              riskNote: 'Risk',
              severity: 'critical' as 'high',
              fileIds: ['file-main'],
            },
          ],
        },
        assumptions: [
          {
            id: 'a1',
            statement: 'Stmt',
            category: 'state',
            severity: 'low',
            ifViolated: 'Bad',
            guardOrMitigation: 'Guard',
            status: 'verified',
            origin: 'bot' as 'ai',
          },
        ],
        decisions: [
          {
            id: 'd1',
            title: 'Dec',
            context: 'Ctx',
            chosenApproach: 'Approach',
            rationale: 'Because',
            alternatives: [],
            origin: 'bot' as 'ai',
          },
        ],
        verification: {
          summary: 'Ver',
          origin: 'bot' as 'ai',
          cases: [],
        },
      });

      const res = validateClarityDocument(doc);
      expect(res.valid).toBe(false);
      for (const frag of [
        'conceptProposals[0].origin',
        'concepts[0].origin',
        'concepts[0].prerequisites[1]',
        'concepts[0].estimatedMinutes',
        'concepts[0].blocks[0].highlightLines[0]',
        'concepts[0].blocks[0].highlightLines[1]',
        'concepts[0].blocks[0].callouts[0].line',
        'concepts[0].blocks[0].callouts[0].text',
        'concepts[0].blocks[0].callouts[0].tone',
        'concepts[0].blocks[0].anchor.label',
        'concepts[0].blocks[0].anchor.fileId',
        'concepts[0].blocks[1].anchor.startLine',
        'traces[0].origin',
        'traces[0].steps[0].checkPrompt.question',
        'traces[0].steps[0].checkPrompt.expectedAnswer',
        'traces[0].steps[0].checkPrompt.hint',
        'changeMap.origin',
        'changeMap.boundaries[0].severity',
        'assumptions[0].origin',
        'decisions[0].origin',
        'verification.origin',
      ]) {
        expect(res.errors.some((e) => e.includes(frag))).toBe(true);
      }
    });

    it('emits non-fatal pedagogicalHints for >5 blocks, missing active-recall check, omitted boundary severity, and missing trace description', () => {
      const sixBlocks: LearningBlock[] = Array.from({ length: 6 }, (_, i) => ({
        type: 'callout',
        variant: 'tip',
        title: `Tip ${i + 1}`,
        body: `Body ${i + 1}`,
      }));

      const doc = makeMinimalDoc({
        concepts: [
          {
            id: 'concept-dense',
            title: 'Dense Concept',
            category: 'Testing',
            difficulty: 'intermediate',
            tldr: 'Too many blocks and no check.',
            whyItMattersHere: 'Tests pedagogical advisories.',
            relatedFiles: ['file-main'],
            blocks: sixBlocks,
          },
        ],
        changeMap: {
          summary: 'Boundary without explicit severity.',
          blastRadius: 'low',
          subsystems: ['engine'],
          boundaries: [
            {
              id: 'b-no-sev',
              from: 'Caller',
              to: 'Reconcile',
              protocol: 'Direct',
              riskNote: 'Check bounds.',
              fileIds: ['file-main'],
            },
          ],
        },
      });

      const res = validateClarityDocument(doc);
      expect(res.valid).toBe(true);
      expect(res.warnings).toEqual([]);
      expect(res.pedagogicalHints?.some((h) => h.includes('concepts[0].blocks') && h.includes('> 5'))).toBe(true);
      expect(res.pedagogicalHints?.some((h) => h.includes('active-recall check'))).toBe(true);
      expect(res.pedagogicalHints?.some((h) => h.includes('changeMap.boundaries[0].severity'))).toBe(true);

      const missingTraceDesc = makeMinimalDoc({
        traces: [
          {
            ...makeMinimalDoc().traces[0],
            description: '   ',
          },
        ],
      });
      const descRes = validateClarityDocument(missingTraceDesc);
      expect(descRes.valid).toBe(false);
      expect(descRes.errors.some((e) => e.includes('traces[0].description'))).toBe(true);
      expect(descRes.pedagogicalHints?.some((h) => h.includes('traces[0].description'))).toBe(false);
    });

    it('validates ReviewFeedbackPatch.recallResults and rejects invalid entries', () => {
      const validPatch: ReviewFeedbackPatch = {
        schemaVersion: '1.0',
        kind: 'review-feedback',
        documentId: 'doc-1',
        changelistId: 'CL #1',
        reviewer: 'jordan',
        createdAt: '2026-12-15T00:00:00Z',
        verdict: 'approve',
        reviewerNotes: 'Looks great.',
        checkedFileIds: ['file-main'],
        checkedConceptIds: ['concept-1'],
        qa: [],
        recallResults: [
          {
            id: 'check-1',
            label: 'Serialize bit budget',
            selfGrade: 'got-it',
            prediction: '1 bit when walking',
            updatedAt: '2026-12-15T00:05:00Z',
          },
          {
            id: 'check-2',
            selfGrade: 'review',
          },
        ],
      };

      const ok = validateReviewFeedbackPatch(validPatch);
      expect(ok.valid).toBe(true);
      expect(ok.errors).toEqual([]);

      const bad = validateReviewFeedbackPatch({
        ...validPatch,
        recallResults: [
          {
            id: 'dup',
            selfGrade: 'passed',
            label: 42,
            prediction: false,
            updatedAt: 999,
          },
          {
            id: 'dup',
            selfGrade: 'got-it',
          },
          {
            id: '',
            selfGrade: 'review',
          },
        ],
      });
      expect(bad.valid).toBe(false);
      expect(bad.errors.some((e) => e.includes('recallResults[0].selfGrade'))).toBe(true);
      expect(bad.errors.some((e) => e.includes('recallResults[0].label'))).toBe(true);
      expect(bad.errors.some((e) => e.includes('recallResults[0].prediction'))).toBe(true);
      expect(bad.errors.some((e) => e.includes('recallResults[0].updatedAt'))).toBe(true);
      expect(bad.errors.some((e) => e.includes('recallResults[1].id') && e.includes('duplicate'))).toBe(true);
      expect(bad.errors.some((e) => e.includes('recallResults[2].id'))).toBe(true);
    });

    it('applyAutoDraft tags heuristic entities with origin="auto-draft" and sets boundary severity', () => {
      const diff = [
        'diff --git a/src/net/sync.ts b/src/net/sync.ts',
        '--- a/src/net/sync.ts',
        '+++ b/src/net/sync.ts',
        '@@ -1,2 +1,5 @@',
        ' export async function syncNet(url: string) {',
        '+  const data = (await fetch(url)) as any;',
        '+  return data;',
        ' }',
        'diff --git a/src/net/sync.h b/src/net/sync.h',
        '--- a/src/net/sync.h',
        '+++ b/src/net/sync.h',
        '@@ -1,1 +1,2 @@',
        ' #pragma once',
        '+struct NetPacket { int id; };',
      ].join('\n');

      const scaffold: ClarityDocument = { ...parseUnifiedDiff(diff), conceptProposals: [] };
      const { doc } = applyAutoDraft(scaffold, { now: '2026-12-15T00:00:00.000Z' });

      expect(doc.changeMap?.origin).toBe('auto-draft');
      expect(doc.changeMap?.boundaries[0]?.severity).toBe('high');
      expect(doc.assumptions?.length).toBeGreaterThan(0);
      expect(doc.assumptions?.every((a) => a.origin === 'auto-draft')).toBe(true);
      expect(doc.decisions?.length).toBeGreaterThan(0);
      expect(doc.decisions?.every((d) => d.origin === 'auto-draft')).toBe(true);
      expect(doc.verification?.origin).toBe('auto-draft');
      expect(doc.conceptProposals.length).toBeGreaterThan(0);
      expect(doc.conceptProposals.every((p) => p.origin === 'auto-draft')).toBe(true);
      expect(doc.traces[0]?.origin).toBe('auto-draft');

      const validation = validateClarityDocument(doc);
      expect(validation.valid).toBe(true);
      expect(validation.errors).toEqual([]);
      expect(validation.warnings).toEqual([]);
    });

    it('renders safe Markdown in src/lib/markdown.tsx without XSS or unsafe link schemes', () => {
      expect(isSafeHttpUrl('https://docs.example.com/guide?a=1')).toBe('https://docs.example.com/guide?a=1');
      expect(isSafeHttpUrl('http://example.com')).toBe('http://example.com/');
      expect(isSafeHttpUrl('javascript:alert(1)')).toBeNull();
      expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
      expect(isSafeHttpUrl('file:///etc/passwd')).toBeNull();

      const inlineHtml = renderToStaticMarkup(
        createElement(
          'div',
          null,
          renderInlineMarkdown(
            'Use `SetMoveFor()` with **bold**, *italic*, [safe](https://example.com/docs), and [bad](javascript:alert(1)) <script>evil()</script>'
          )
        )
      );
      expect(inlineHtml).toContain('<code');
      expect(inlineHtml).toContain('SetMoveFor()');
      expect(inlineHtml).toContain('<strong');
      expect(inlineHtml).toContain('<em');
      expect(inlineHtml).toContain('href="https://example.com/docs"');
      expect(inlineHtml).toContain('rel="noopener noreferrer"');
      expect(inlineHtml).not.toContain('javascript:');
      expect(inlineHtml).not.toContain('<script>evil()</script>');
      expect(inlineHtml).toContain('&lt;script&gt;evil()&lt;/script&gt;');

      const proseHtml = renderToStaticMarkup(
        createElement(RichProse, {
          text: [
            '## Heading',
            '',
            'First line with **emphasis**.',
            '',
            '- Bullet `one`',
            '- Bullet *two*',
            '',
            '1. Step one',
            '2. Step two',
            '',
            '```cpp',
            'int x = 1; // <img onerror=alert(1)>',
            '```',
          ].join('\n'),
        })
      );
      expect(proseHtml).toContain('<h3');
      expect(proseHtml).toContain('<ul');
      expect(proseHtml).toContain('<ol');
      expect(proseHtml).toContain('<pre');
      expect(proseHtml).toContain('<span class="hljs-');
      expect(proseHtml).toContain('&lt;img onerror=alert(1)&gt;');
      expect(proseHtml).not.toContain('<img');
    });

    it('validates MCQ options and pinpoint target bounds on callouts, code examples, and trace steps', () => {
      const badDoc = makeMinimalDoc({
        concepts: [
          {
            id: 'concept-checks',
            title: 'Checks Concept',
            category: 'Testing',
            difficulty: 'intermediate',
            tldr: 'Tests MCQ and pinpoint validation.',
            whyItMattersHere: 'Ensures interactive checks stay schema-valid.',
            relatedFiles: ['file-main'],
            blocks: [
              {
                type: 'callout',
                variant: 'check',
                title: 'Bad MCQ Missing Correct',
                body: 'Pick one.',
                checkKind: 'mcq',
                options: [
                  { id: 'dup-opt', label: 'Choice A', isCorrect: false },
                  { id: 'dup-opt', label: 'Choice B', isCorrect: false },
                ],
              },
              {
                type: 'callout',
                variant: 'check',
                title: 'Missing MCQ Options',
                body: 'Missing options array.',
                checkKind: 'mcq',
              },
              {
                type: 'callout',
                variant: 'check',
                title: 'Out-of-bounds Callout Pinpoint',
                body: 'Click target.',
                checkKind: 'code-pinpoint',
                pinpoint: { fileId: 'file-missing', targetLines: [99], tolerance: -1 },
              },
              {
                type: 'code-example',
                title: 'Snippet With OOB Pinpoint',
                language: 'ts',
                code: 'const a = 1;\nconst b = 2;',
                pinpointCheck: {
                  prompt: 'Find line',
                  targetLines: [5],
                  explanation: 'Line 5 does not exist in a 2-line snippet.',
                },
              },
            ],
          },
        ],
        traces: [
          {
            ...makeMinimalDoc().traces[0],
            steps: [
              {
                ...makeMinimalDoc().traces[0].steps[0],
                checkPrompt: {
                  kind: 'code-pinpoint',
                  question: 'Pinpoint clamp line',
                  expectedAnswer: 'Line 12',
                  pinpoint: {
                    fileId: 'file-main',
                    targetLines: [999],
                  },
                },
              },
            ],
          },
        ],
      });

      const res = validateClarityDocument(badDoc);
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes('concepts[0].blocks[0].options[1].id') && e.includes('duplicate'))).toBe(true);
      expect(res.errors.some((e) => e.includes('concepts[0].blocks[0].options') && e.includes('isCorrect: true'))).toBe(true);
      expect(res.errors.some((e) => e.includes('concepts[0].blocks[1].options') && e.includes('mcq'))).toBe(true);
      expect(res.errors.some((e) => e.includes('concepts[0].blocks[2].pinpoint.fileId'))).toBe(true);
      expect(res.errors.some((e) => e.includes('concepts[0].blocks[2].pinpoint.tolerance'))).toBe(true);
      expect(res.errors.some((e) => e.includes('concepts[0].blocks[3].pinpointCheck.targetLines[0]'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[0].checkPrompt.pinpoint.targetLines[0]') && e.includes('outside file'))).toBe(true);
    });

    it('validates glossary[] duplicate ids, callStack/inlineAnnotations line bounds, and unknown revisions[].resolvedQaIds', () => {
      const doc = makeMinimalDoc({
        glossary: [
          {
            id: 'term-dup',
            term: 'Reconcile',
            definition: 'Clamps numeric inputs safely.',
            conceptId: 'concept-unknown',
          },
          {
            id: 'term-dup',
            term: 'Guard',
            definition: 'Prevents invalid state.',
          },
        ],
        traces: [
          {
            ...makeMinimalDoc().traces[0],
            steps: [
              {
                ...makeMinimalDoc().traces[0].steps[0],
                callStack: [
                  {
                    fn: 'reconcile',
                    fileId: 'file-main',
                    fileName: 'reconcile.ts',
                    line: 500,
                  },
                ],
                inlineAnnotations: [
                  {
                    line: 500,
                    label: 'Out of file bounds',
                    tone: 'warning',
                  },
                ],
              },
            ],
          },
        ],
        revisions: [
          {
            id: 'rev-1',
            roundLabel: 'Round 1',
            createdAt: '2026-01-11T00:00:00Z',
            summary: 'Resolved a nonexistent QA id.',
            resolvedQaIds: ['qa-does-not-exist'],
            fileDeltas: [],
          },
        ],
      });

      const res = validateClarityDocument(doc);
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes('glossary[1].id') && e.includes('duplicate'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[0].callStack[0].line') && e.includes('outside file'))).toBe(true);
      expect(res.errors.some((e) => e.includes('traces[0].steps[0].inlineAnnotations[0].line') && e.includes('outside file'))).toBe(true);
      expect(res.warnings.some((w) => w.includes('glossary[0].conceptId') && w.includes('concept-unknown'))).toBe(true);
      expect(res.warnings.some((w) => w.includes('revisions[0].resolvedQaIds') && w.includes('qa-does-not-exist'))).toBe(true);
    });

    it('attaches analyzeDocumentReadability jargon and sentence metrics to ValidationSummary', () => {
      const denseDoc = makeMinimalDoc({
        traces: [],
        summary:
          'This extraordinarily convoluted explanation intentionally concatenates numerous subordinate clauses regarding ReconcilePipeline, FrameSnapshotBuffer, and StateSynchronizer across multiple layers without pausing so that excessive sentence length and recurring undefined technical terminology reliably trigger readability advisories across every single review pass. Meanwhile ReconcilePipeline coordinates FrameSnapshotBuffer and StateSynchronizer across every deterministic reconciliation tick to preserve lockstep simulation guarantees.',
      });

      const direct = analyzeDocumentReadability(denseDoc);
      expect(direct.totalWords).toBeGreaterThan(30);
      expect(direct.avgSentenceWords).toBeGreaterThan(20);
      expect(direct.longSentenceCount).toBeGreaterThanOrEqual(1);
      expect(direct.undefinedJargonTerms).toEqual(
        expect.arrayContaining(['ReconcilePipeline', 'FrameSnapshotBuffer', 'StateSynchronizer'])
      );
      expect(direct.hints.length).toBeGreaterThan(0);

      const validated = validateClarityDocument(denseDoc);
      expect(validated.valid).toBe(true);
      expect(validated.summary?.readability?.undefinedJargonTerms).toEqual(direct.undefinedJargonTerms);
      expect(validated.pedagogicalHints?.some((h) => h.startsWith('readability:'))).toBe(true);
    });
  });
});
