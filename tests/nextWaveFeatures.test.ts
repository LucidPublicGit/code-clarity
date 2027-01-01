import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { analyzeDocumentReadability } from '@shared/readability';
import { applyRevisionDiff, computeRoundMetrics, countRecheckAnchors } from '@shared/revisionDiff';
import type { ClarityDocument, CodeFile } from '@shared/schema';
import { validateClarityDocument, validateReviewFeedbackPatch } from '@shared/validate';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import {
  buildRecallKey,
  buildTraceStepRecallKey,
  clearDocRecallMap,
  computeDocRecallSummary,
  exportRecallResults,
  importDocRecallResults,
  loadDocRecallMap,
  saveDocRecallEntry,
} from '@/lib/recallStore';
import { createReviewFeedbackPatch, formatReviewSummary } from '@/lib/reviewExporter';
import { loadTheme } from '@/lib/theme';
import {
  detectDroppedReviewFeedbackPatch,
  parseDroppedWorkspaceFile,
} from '@/components/shell/reviewPatchImport';
import { mergeEnrichmentPatch } from '../cli/enrichment';
import { renderMermaidChartsHeadless } from '../cli/mermaidRenderer';

const execFileAsync = promisify(execFile);
const BIN_PATH = path.resolve(process.cwd(), 'cli/bin.mjs');

function makeMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeBaseDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  const coreFile: CodeFile = {
    id: 'file-core',
    path: 'src/movement/dash.ts',
    language: 'typescript',
    category: 'core',
    status: 'modified',
    additions: 3,
    deletions: 1,
    lines: [
      { lineNumber: 1, oldLineNumber: 1, text: 'export function applyDash(vel: number, cooldown: number) {', change: 'context' },
      { lineNumber: 2, oldLineNumber: 2, text: '  const clamped = Math.max(0, cooldown);', change: 'added' },
      { lineNumber: 3, oldLineNumber: 2, text: '  if (clamped > 0) return vel;', change: 'added' },
      { lineNumber: 4, oldLineNumber: 3, text: '  return vel + 1800;', change: 'added' },
      { lineNumber: 5, oldLineNumber: 4, text: '}', change: 'context' },
    ],
  };

  const helperFile: CodeFile = {
    id: 'file-helper',
    path: 'src/movement/helper.ts',
    language: 'typescript',
    category: 'wiring',
    status: 'modified',
    additions: 1,
    deletions: 0,
    lines: [
      { lineNumber: 1, oldLineNumber: 1, text: 'export const MAX_DASH = 1800;', change: 'added' },
    ],
  };

  return {
    schemaVersion: '1.0',
    id: 'doc-next-wave-1',
    title: 'Dash Movement Sync',
    summary: 'Keeps predicted dashes in sync with server updates.',
    createdAt: '2026-12-20T00:00:00Z',
    updatedAt: '2026-12-20T00:00:00Z',
    author: 'alex',
    vcs: {
      type: 'git',
      changelistId: 'PR #77',
      branchOrStream: 'main',
      stats: { filesChanged: 2, additions: 4, deletions: 1 },
    },
    files: [coreFile, helperFile],
    conceptProposals: [],
    concepts: [
      {
        id: 'concept-1',
        title: 'Dash Sync Pipeline',
        category: 'Networking',
        difficulty: 'intermediate',
        tldr: 'Packs dash state into movement packets.',
        whyItMattersHere: 'Prevents rubber-banding under latency.',
        relatedFiles: ['src/movement/dash.ts'],
        blocks: [
          {
            type: 'code-example',
            title: 'Cooldown Guard',
            language: 'ts',
            code: 'const clamped = Math.max(0, cooldown);\nif (clamped > 0) return vel;',
            anchor: {
              fileId: 'file-core',
              filePath: 'src/movement/dash.ts',
              startLine: 2,
              endLine: 3,
              label: 'dash.ts:2-3',
            },
            pinpointCheck: {
              prompt: 'Pick the cooldown clamp line.',
              targetLines: [2],
              explanation: 'Line 2 clamps negative cooldowns to 0.',
            },
          },
          {
            type: 'callout',
            variant: 'check',
            title: 'Cooldown Clamp Check',
            body: 'Why clamp cooldown to >= 0?',
            answer: 'Negative cooldowns should not skip the active cooldown check.',
            anchor: {
              fileId: 'file-core',
              filePath: 'src/movement/dash.ts',
              startLine: 2,
              endLine: 2,
              label: 'dash.ts:2',
            },
          },
        ],
      },
    ],
    traces: [
      {
        id: 'trace-1',
        title: 'Dash Flow',
        badge: 'Happy Path',
        description: 'Steps through applyDash.',
        steps: [
          {
            id: 'step-1',
            title: 'Clamp cooldown',
            phase: 'Guard',
            fileId: 'file-core',
            startLine: 2,
            endLine: 3,
            narrative: 'Clamps cooldown before applying dash burst.',
            whyThisMatters: 'Prevents negative cooldown exploits.',
            callStack: [
              { fn: 'applyDash', fileId: 'file-core', fileName: 'dash.ts', line: 2 },
            ],
            watches: [{ name: 'clamped', value: '0', changed: true, scope: 'local' }],
            checkPrompt: {
              kind: 'code-pinpoint',
              question: 'Pinpoint the clamp line.',
              expectedAnswer: 'Line 2 clamps cooldown.',
              pinpoint: { fileId: 'file-core', targetLines: [2], tolerance: 0 },
            },
          },
        ],
      },
    ],
    qa: [
      {
        id: 'qa-1',
        question: 'Can a negative cooldown trigger a burst?',
        askedBy: 'Sam',
        role: 'reviewer',
        status: 'answered',
        tags: ['guard'],
        answer: 'No, Math.max(0, cooldown) clamps it first.',
        answerBlocks: [
          {
            type: 'callout',
            variant: 'check',
            title: 'QA Recall Check',
            body: 'What does Math.max(0, -1) return?',
            answer: '0',
          },
        ],
        createdAt: '2026-12-20T00:05:00Z',
      },
      {
        id: 'qa-2',
        question: 'Should MAX_DASH be configurable?',
        askedBy: 'Jordan',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['config'],
        createdAt: '2026-12-20T00:06:00Z',
      },
    ],
    changeMap: {
      summary: 'Updates dash movement guard.',
      blastRadius: 'low',
      subsystems: ['Movement'],
      boundaries: [
        {
          id: 'bnd-1',
          from: 'Client',
          to: 'Movement',
          protocol: 'Direct',
          riskNote: 'Verify cooldown clamping.',
          severity: 'high',
          fileIds: ['file-core', 'file-helper'],
        },
      ],
    },
    assumptions: [
      {
        id: 'asm-1',
        statement: 'Cooldown is never negative after clamping.',
        category: 'security',
        severity: 'high',
        ifViolated: 'Allows instant dash spam.',
        guardOrMitigation: 'Math.max(0, cooldown).',
        status: 'flagged',
      },
      {
        id: 'asm-2',
        statement: 'Velocity stays finite.',
        category: 'state',
        severity: 'medium',
        ifViolated: 'NaN position.',
        guardOrMitigation: 'Input validation.',
        status: 'verified',
      },
    ],
    verification: {
      summary: 'Unit tested dash clamp.',
      cases: [
        {
          id: 'ver-1',
          name: 'Clamp test',
          kind: 'automated',
          status: 'pass',
          result: 'Passed',
        },
        {
          id: 'ver-2',
          name: 'Lag test',
          kind: 'manual',
          status: 'pending',
          result: 'Queued',
        },
      ],
    },
    ...overrides,
  };
}

describe('Next-Wave Features — Unit, CLI & Pipeline Suite', () => {
  describe('shared/readability — analyzeDocumentReadability', () => {
    it('measures sentence length, Flesch-Kincaid grade, recurring jargon, glossary suppression, and hints', () => {
      const longSentence =
        'When the autonomous subsystem orchestrates FramePacketEncoder alongside StateReconciler and DeltaCompressor across asynchronous serialization boundaries without intermediate checkpoints or clear fallback invariants, unfamiliar code reviewers must trace every single low-level state transformation carefully before approving production deployment.';
      const repeatSentence =
        'During high-latency reconciliation bursts, FramePacketEncoder invokes StateReconciler and DeltaCompressor on each tick while FramePacketEncoder simultaneously validates StateReconciler checksums and DeltaCompressor bitstreams across every buffered network frame.';

      const base = makeBaseDoc({
        summary: `${longSentence} ${repeatSentence}`,
        concepts: [],
        traces: [],
        qa: [],
        changeMap: undefined,
        assumptions: undefined,
        decisions: undefined,
      });

      const report = analyzeDocumentReadability(base);
      expect(report.totalWords).toBeGreaterThan(40);
      expect(report.avgSentenceWords).toBeGreaterThan(24);
      expect(report.longSentenceCount).toBeGreaterThanOrEqual(1);
      expect(report.fleschKincaidGrade).toBeGreaterThan(14.5);
      expect(report.jargonDensityPct).toBeGreaterThan(0);
      expect(report.undefinedJargonTerms).toEqual(
        expect.arrayContaining(['FramePacketEncoder', 'StateReconciler', 'DeltaCompressor'])
      );
      expect(report.definedGlossaryTerms).toEqual([]);
      expect(report.hints.some((h) => h.includes('average'))).toBe(true);
      expect(report.hints.some((h) => h.includes('lack glossary definitions'))).toBe(true);
      expect(report.hints.some((h) => h.includes('Flesch-Kincaid'))).toBe(true);

      // Adding glossary entries suppresses those terms from undefinedJargonTerms
      const withGlossary = makeBaseDoc({
        ...base,
        glossary: [
          {
            id: 'g-1',
            term: 'FramePacketEncoder',
            definition: 'Packs frame payloads into wire buffers.',
          },
          {
            id: 'g-2',
            term: 'StateReconciler',
            aliases: ['DeltaCompressor'],
            definition: 'Aligns client state with server authority.',
          },
        ],
      });

      const suppressed = analyzeDocumentReadability(withGlossary);
      expect(suppressed.definedGlossaryTerms).toEqual([
        'FramePacketEncoder',
        'StateReconciler',
      ]);
      expect(suppressed.undefinedJargonTerms).not.toContain('FramePacketEncoder');
      expect(suppressed.undefinedJargonTerms).not.toContain('StateReconciler');
      expect(suppressed.undefinedJargonTerms).not.toContain('DeltaCompressor');
      expect(suppressed.hints.some((h) => h.includes('lack glossary definitions'))).toBe(false);
    });

    it('detects Unreal/C++ jargon symbols and prose across changeMap, assumptions, and decisions', () => {
      const unrealDoc = makeBaseDoc({
        summary: '',
        concepts: [],
        traces: [],
        qa: [],
        changeMap: {
          summary:
            'Updates UActionCharacterMovementComponent to inspect bWantsDash via getSafeNormal2D over TArray buffers.',
          blastRadius: 'medium',
          subsystems: ['Movement'],
          boundaries: [
            {
              id: 'b-1',
              from: 'Client',
              to: 'Server',
              protocol: 'RPC',
              riskNote:
                'UActionCharacterMovementComponent replicates bWantsDash before calling getSafeNormal2D.',
              severity: 'high',
              fileIds: ['file-core'],
            },
          ],
        },
        assumptions: [
          {
            id: 'a-1',
            statement: 'Each TArray entry matches the pending move snapshot.',
            category: 'state',
            severity: 'medium',
            ifViolated: 'Stale TArray entries cause desync in bWantsDash replay.',
            guardOrMitigation: 'Normalize vector with getSafeNormal2D first.',
            status: 'unverified',
          },
        ],
        decisions: [
          {
            id: 'd-1',
            title: 'Store dash flags inside UActionCharacterMovementComponent',
            context: 'Needed deterministic replay for bWantsDash without extra RPCs.',
            chosenApproach: 'Pack state alongside TArray saved moves.',
            rationale: 'Avoids ordering drift when getSafeNormal2D runs on replay.',
            alternatives: [
              {
                name: 'Separate RPC',
                summary: 'Send a standalone reliable RPC whenever dash is triggered.',
                pros: ['Simple signature'],
                cons: ['Out-of-order arrival under packet loss'],
                rejectedBecause: 'Arrives out of order relative to UActionCharacterMovementComponent.',
              },
            ],
          },
        ],
      });

      const report = analyzeDocumentReadability(unrealDoc);
      expect(report.totalWords).toBeGreaterThan(40);
      expect(report.jargonDensityPct).toBeGreaterThan(0);
      expect(report.undefinedJargonTerms).toEqual(
        expect.arrayContaining([
          'UActionCharacterMovementComponent',
          'bWantsDash',
          'getSafeNormal2D',
          'TArray',
        ])
      );

      const multiUpperPrefixDoc = makeBaseDoc({
        summary:
          'Parses FIPv4Address endpoints for UUIWidget overlays in UE5 ASAP using SQLite caching. Validates FIPv4Address bindings before UUIWidget renders UE5 diagnostics ASAP from SQLite.',
        concepts: [],
        traces: [],
        qa: [],
        changeMap: undefined,
        assumptions: undefined,
        decisions: undefined,
      });

      const multiUpperReport = analyzeDocumentReadability(multiUpperPrefixDoc);
      expect(multiUpperReport.undefinedJargonTerms).toEqual(
        expect.arrayContaining(['FIPv4Address', 'UUIWidget'])
      );
      expect(multiUpperReport.undefinedJargonTerms).not.toContain('UE5');
      expect(multiUpperReport.undefinedJargonTerms).not.toContain('ASAP');
      expect(multiUpperReport.undefinedJargonTerms).not.toContain('SQLite');
    });
  });

  describe('cli/mermaidRenderer — renderMermaidChartsHeadless', () => {
    it('renders flowchart LR and sequenceDiagram in dark + light themes with XSS sanitization and zero leaked globals', async () => {
      const flowChart = `flowchart LR
    A["Client Input <script>alert(1)</script>"] --> B["Server <img src=x onerror=alert(1)>"]`;
      const seqChart = `sequenceDiagram
    participant C as Client
    participant S as Server
    C->>S: ServerMove
    S-->>C: ClientAckGoodMove`;

      const hadWindowBefore = 'window' in globalThis;
      const hadDomParserBefore = 'DOMParser' in globalThis;

      const result = await renderMermaidChartsHeadless([flowChart, seqChart]);

      // Verify zero leaked DOM globals after teardown
      expect('window' in globalThis).toBe(hadWindowBefore);
      expect('DOMParser' in globalThis).toBe(hadDomParserBefore);

      expect(result.mode).toBe('headless');
      expect(result.renderedCount).toBe(2);
      expect(result.failedCount).toBe(0);

      for (const chart of [flowChart, seqChart]) {
        const darkSvg = result.svgs[`dark\0${chart}`];
        const lightSvg = result.svgs[`light\0${chart}`];
        const fallbackSvg = result.svgs[chart];

        expect(darkSvg).toBeDefined();
        expect(lightSvg).toBeDefined();
        expect(fallbackSvg).toBe(darkSvg);

        for (const svg of [darkSvg, lightSvg]) {
          expect(svg).toMatch(/<svg\b/i);
          expect(svg).not.toMatch(/<script\b/i);
          expect(svg).not.toMatch(/\bonerror\s*=/i);

          const vbMatch = svg.match(/viewBox="([^"]+)"/i);
          expect(vbMatch).not.toBeNull();
          const parts = vbMatch![1].trim().split(/[\s,]+/).map(Number);
          expect(parts).toHaveLength(4);
          expect(parts.every((n) => Number.isFinite(n))).toBe(true);
          expect(parts[2]).toBeGreaterThan(0);
          expect(parts[3]).toBeGreaterThan(0);
        }
      }
    }, 30_000);
  });

  describe('CLI export-html subprocess', () => {
    let tmpDir: string;
    let bundlePath: string;

    beforeAll(async () => {
      tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-next-wave-cli-'));
      bundlePath = path.join(tmpDir, 'sample.clarity.json');
      const docWithMermaid = makeBaseDoc({
        concepts: [
          {
            id: 'c-mermaid',
            title: 'Mermaid Diagram Concept',
            category: 'Architecture',
            difficulty: 'foundational',
            tldr: 'Diagram showcase.',
            whyItMattersHere: 'Verifies headless CLI SVG rendering.',
            relatedFiles: ['src/movement/dash.ts'],
            blocks: [
              {
                type: 'mermaid',
                title: 'Simple Flow',
                chart: 'flowchart LR\n  Start --> Finish',
              },
            ],
          },
        ],
      });
      await fs.writeFile(bundlePath, JSON.stringify(docWithMermaid, null, 2), 'utf-8');
    });

    afterAll(async () => {
      if (tmpDir) {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });

    it('exports HTML with --theme light and pre-rendered window.__CLARITY_MERMAID_SVGS__', async () => {
      const outPath = path.join(tmpDir, 'light.clarity.html');
      const { stdout } = await execFileAsync(process.execPath, [
        BIN_PATH,
        'export-html',
        bundlePath,
        '-o',
        outPath,
        '--theme',
        'light',
        '--json',
      ]);

      const report = JSON.parse(stdout) as {
        valid: boolean;
        mermaidBlocks: number;
        mermaidRendered: number;
        mermaidMode: string;
        defaultTheme: string;
      };
      expect(report.valid).toBe(true);
      expect(report.mermaidBlocks).toBe(1);
      expect(report.mermaidRendered).toBe(1);
      expect(report.mermaidMode).toBe('headless');
      expect(report.defaultTheme).toBe('light');

      const html = await fs.readFile(outPath, 'utf-8');
      expect(html).toContain('data-default-theme="light"');
      expect(html).toContain('window.__CLARITY_MERMAID_SVGS__=');
      const mermaidMatch = html.match(/window\.__CLARITY_MERMAID_SVGS__=(\{[\s\S]*?\});<\/script>/);
      expect(mermaidMatch).not.toBeNull();
      const preRendered = JSON.parse(mermaidMatch![1]) as Record<string, string>;
      expect(Object.values(preRendered).some((svg) => /<svg\b/i.test(svg))).toBe(true);
    }, 30_000);

    it('skips Mermaid pre-rendering when --no-mermaid-render is passed', async () => {
      const outPath = path.join(tmpDir, 'no-mermaid.clarity.html');
      const { stdout } = await execFileAsync(process.execPath, [
        BIN_PATH,
        'export-html',
        bundlePath,
        '-o',
        outPath,
        '--no-mermaid-render',
        '--json',
      ]);

      const report = JSON.parse(stdout) as {
        valid: boolean;
        mermaidRendered: number;
        mermaidMode: string;
      };
      expect(report.valid).toBe(true);
      expect(report.mermaidRendered).toBe(0);
      expect(report.mermaidMode).toBe('skipped');

      const html = await fs.readFile(outPath, 'utf-8');
      expect(html).not.toContain('window.__CLARITY_MERMAID_SVGS__=');
    }, 20_000);

    it('rejects invalid --theme values with non-zero exit code', async () => {
      const outPath = path.join(tmpDir, 'bad-theme.clarity.html');
      await expect(
        execFileAsync(process.execPath, [
          BIN_PATH,
          'export-html',
          bundlePath,
          '-o',
          outPath,
          '--theme',
          'sepia',
        ])
      ).rejects.toMatchObject({
        code: expect.any(Number),
      });
    }, 20_000);
  });

  describe('shared/revisionDiff — metrics, anchor/pinpoint remapping, and boundary pruning', () => {
    it('computes round metrics, captures baselineMetrics on Round 2, remaps full-file anchors/callout pinpoints without corrupting snippet-relative code-example pinpointCheck lines, and prunes deleted fileIds from changeMap.boundaries', () => {
      const baseTemplate = makeBaseDoc();
      const base: ClarityDocument = {
        ...baseTemplate,
        concepts: [
          {
            ...baseTemplate.concepts[0],
            blocks: [
              baseTemplate.concepts[0].blocks[0],
              {
                type: 'callout',
                variant: 'check',
                checkKind: 'code-pinpoint',
                title: 'Cooldown Clamp Check',
                body: 'Pinpoint the line in dash.ts that clamps cooldown to >= 0.',
                answer: 'Line 2 clamps negative cooldowns to 0.',
                anchor: {
                  fileId: 'file-core',
                  filePath: 'src/movement/dash.ts',
                  startLine: 2,
                  endLine: 2,
                  label: 'dash.ts:2',
                },
                pinpoint: {
                  fileId: 'file-core',
                  targetLines: [2],
                  tolerance: 0,
                },
              },
            ],
          },
        ],
      };
      const beforeMetrics = computeRoundMetrics(base);
      expect(beforeMetrics).toMatchObject({
        filesChanged: 2,
        additions: 4,
        deletions: 1,
        totalQa: 2,
        openQa: 1,
        answeredQa: 1,
        highRiskOpen: 1,
        flaggedAssumptions: 1,
        verifiedAssumptions: 1,
        verificationPass: 1,
        verificationPending: 1,
      });

      // Updated doc inserts 2 lines at the top of file-core (shifting lines 2..3 -> 4..5)
      // and deletes file-helper altogether.
      const updatedFileCore: CodeFile = {
        ...base.files[0],
        additions: 5,
        deletions: 1,
        lines: [
          { lineNumber: 1, text: '// Header comment 1', change: 'added' },
          { lineNumber: 2, text: '// Header comment 2', change: 'added' },
          { lineNumber: 3, oldLineNumber: 1, text: 'export function applyDash(vel: number, cooldown: number) {', change: 'context' },
          { lineNumber: 4, oldLineNumber: 2, text: '  const clamped = Math.max(0, cooldown);', change: 'added' },
          { lineNumber: 5, oldLineNumber: 2, text: '  if (clamped > 0) return vel;', change: 'added' },
          { lineNumber: 6, oldLineNumber: 3, text: '  return vel + 1800;', change: 'added' },
          { lineNumber: 7, oldLineNumber: 4, text: '}', change: 'context' },
        ],
      };

      const updatedDoc: ClarityDocument = {
        ...base,
        files: [updatedFileCore],
        vcs: {
          ...base.vcs,
          stats: { filesChanged: 1, additions: 5, deletions: 1 },
        },
      };

      const revised = applyRevisionDiff(base, updatedDoc, {
        roundLabel: 'Round 2 (Cleanup)',
        resolvedQaIds: ['qa-2'],
      });

      expect(revised.revisions).toHaveLength(1);
      const rev = revised.revisions![0];
      expect(rev.baselineMetrics).toEqual(beforeMetrics);
      expect(rev.metrics).toBeDefined();
      expect(rev.metrics!.filesChanged).toBe(1);
      expect(rev.metrics!.openQa).toBe(0);
      expect(rev.metrics!.answeredQa).toBe(2);

      // Block anchor shifts by +2 (line 2 -> line 4), while snippet-relative pinpointCheck.targetLines stays [2]
      const codeBlock = revised.concepts[0].blocks[0];
      expect(codeBlock.type).toBe('code-example');
      if (codeBlock.type === 'code-example') {
        expect(codeBlock.anchor?.startLine).toBe(4);
        expect(codeBlock.anchor?.endLine).toBe(5);
        expect(codeBlock.pinpointCheck?.targetLines).toEqual([2]);
      }

      // Full-file callout anchor AND callout.pinpoint.targetLines both remap (+2 -> line 4)
      const calloutBlock = revised.concepts[0].blocks[1];
      expect(calloutBlock.type).toBe('callout');
      if (calloutBlock.type === 'callout') {
        expect(calloutBlock.anchor?.startLine).toBe(4);
        expect(calloutBlock.pinpoint?.targetLines).toEqual([4]);
      }

      // Deleted file-helper pruned from changeMap.boundaries[0].fileIds
      expect(revised.changeMap?.boundaries[0].fileIds).toEqual(['file-core']);

      const validated = validateClarityDocument(revised);
      expect(validated.valid).toBe(true);
    });

    it('counts needsRecheck anchors across qa, qa.answerBlocks, concepts.blocks, assumptions, and glossary in both countRecheckAnchors and reviewExporter', () => {
      const base = makeBaseDoc();
      const recheckAnchor = {
        fileId: 'file-core',
        filePath: 'src/movement/dash.ts',
        startLine: 2,
        endLine: 3,
        label: 'dash.ts:2-3',
        needsRecheck: true,
        recheckReason: 'Shifted in Round 2',
      };

      const docWithRechecks: ClarityDocument = {
        ...base,
        concepts: [
          {
            ...base.concepts[0],
            needsRecheck: true,
            blocks: [
              {
                ...(base.concepts[0].blocks[0] as Extract<ClarityDocument['concepts'][0]['blocks'][0], { type: 'code-example' }>),
                anchor: { ...recheckAnchor },
              },
              {
                ...(base.concepts[0].blocks[1] as Extract<ClarityDocument['concepts'][0]['blocks'][0], { type: 'callout' }>),
                anchor: { ...recheckAnchor },
              },
            ],
          },
        ],
        traces: [
          {
            ...base.traces[0],
            steps: [
              {
                ...base.traces[0].steps[0],
                needsRecheck: true,
              },
            ],
          },
        ],
        qa: [
          {
            ...base.qa[0],
            anchor: { ...recheckAnchor },
            answerBlocks: [
              {
                type: 'callout',
                variant: 'check',
                title: 'QA Recall Check',
                body: 'What does Math.max(0, -1) return?',
                answer: '0',
                anchor: { ...recheckAnchor },
              },
              {
                type: 'code-example',
                title: 'QA Snippet',
                language: 'ts',
                code: 'const clamped = Math.max(0, cooldown);',
                anchor: { ...recheckAnchor },
              },
            ],
          },
        ],
        assumptions: [
          {
            ...base.assumptions![0],
            anchor: { ...recheckAnchor },
          },
        ],
        glossary: [
          {
            id: 'term-clamp',
            term: 'CooldownClamp',
            definition: 'Prevents negative cooldown exploits.',
            anchor: { ...recheckAnchor },
          },
        ],
      };

      // 2 concept blocks + 1 qa.anchor + 2 qa.answerBlocks + 1 assumption.anchor + 1 glossary.anchor = 7
      expect(countRecheckAnchors(docWithRechecks)).toBe(7);

      const metrics = computeRoundMetrics(docWithRechecks);
      expect(metrics.recheckAnchors).toBe(7);
      expect(metrics.recheckConcepts).toBe(1);
      expect(metrics.recheckSteps).toBe(1);

      // reviewExporter.countUnresolvedRechecks combines all 7 anchor rechecks + 1 concept + 1 trace step = 9
      const summary = formatReviewSummary({
        doc: docWithRechecks,
        format: 'github',
        checkedFileIds: new Set(['file-core']),
        checkedConceptIds: new Set(),
        reviewerNotes: '',
        verdict: 'comment',
        recallSummary: { total: 0, gotIt: 0, needsReview: 0, unanswered: 0, items: [] },
      });
      expect(summary).toContain('9 needs re-check');
    });
  });

  describe('src/lib/recallStore — unified enumeration & persistence', () => {
    let originalDescriptor: PropertyDescriptor | undefined;

    beforeEach(() => {
      originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      Object.defineProperty(globalThis, 'localStorage', {
        value: makeMemoryStorage(),
        configurable: true,
        writable: true,
      });
    });

    afterEach(() => {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
      } else {
        delete (globalThis as Record<string, unknown>).localStorage;
      }
    });

    it('enumerates concept callout checks, concept code-example pinpointChecks, trace step checkPrompts, and Q&A answerBlocks, and round-trips MCQ/pinpoint metadata', () => {
      const doc = makeBaseDoc();
      const initial = computeDocRecallSummary(doc);
      // 1 code-example pinpoint + 1 concept callout check + 1 trace step checkPrompt + 1 Q&A answerBlock check
      expect(initial.total).toBe(4);
      expect(initial.unanswered).toBe(4);
      expect(initial.items.map((i) => i.kind)).toEqual([
        'concept',
        'concept',
        'trace-step',
        'qa',
      ]);

      const calloutId = buildRecallKey('concept-1', 'Cooldown Clamp Check', 1);
      const stepId = buildTraceStepRecallKey('trace-1', 'step-1');

      saveDocRecallEntry(doc.id, {
        id: calloutId,
        label: 'Cooldown Clamp Check',
        prediction: 'Option A',
        selfGrade: 'got-it',
        selectedOptionId: 'opt-a',
        attemptCount: 2,
        updatedAt: '2026-12-20T01:00:00Z',
      });

      saveDocRecallEntry(doc.id, {
        id: stepId,
        label: 'Clamp cooldown',
        prediction: 'Line 2',
        selfGrade: 'review',
        selectedLine: 2,
        attemptCount: 3,
        updatedAt: '2026-12-20T01:02:00Z',
      });

      const loaded = loadDocRecallMap(doc.id);
      expect(loaded[calloutId]).toMatchObject({
        selectedOptionId: 'opt-a',
        attemptCount: 2,
        selfGrade: 'got-it',
      });
      expect(loaded[stepId]).toMatchObject({
        selectedLine: 2,
        attemptCount: 3,
        selfGrade: 'review',
      });

      const exported = exportRecallResults(doc);
      expect(exported).toHaveLength(2);
      expect(exported.find((r) => r.id === calloutId)).toMatchObject({
        selectedOptionId: 'opt-a',
        attemptCount: 2,
      });
      expect(exported.find((r) => r.id === stepId)).toMatchObject({
        selectedLine: 2,
        attemptCount: 3,
      });

      clearDocRecallMap(doc.id);
      expect(Object.keys(loadDocRecallMap(doc.id))).toHaveLength(0);

      const imported = importDocRecallResults(doc.id, exported);
      expect(imported.importedCount).toBe(2);
      expect(imported.map[calloutId]?.selectedOptionId).toBe('opt-a');
      expect(imported.map[stepId]?.selectedLine).toBe(2);
      expect(imported.map[stepId]?.attemptCount).toBe(3);

      const updatedSummary = computeDocRecallSummary(doc);
      expect(updatedSummary.gotIt).toBe(1);
      expect(updatedSummary.needsReview).toBe(1);
      expect(updatedSummary.unanswered).toBe(2);
    });
  });

  describe('src/lib/reviewExporter — recall/revision lines & non-duplicating feedback patches', () => {
    it('includes Active Recall mastery and revision/recheck lines across slack, swarm, and github formats', () => {
      const doc = makeBaseDoc({
        concepts: [
          {
            ...makeBaseDoc().concepts[0],
            needsRecheck: true,
            recheckReason: 'Modified in Round 2',
          },
        ],
        revisions: [
          {
            id: 'rev-2',
            roundLabel: 'Round 2 (Post-Review)',
            createdAt: '2026-12-20T02:00:00Z',
            summary: 'Fixed clamp guard.',
            resolvedQaIds: ['qa-1'],
            fileDeltas: [],
          },
        ],
      });

      const recallSummary = {
        total: 4,
        gotIt: 3,
        needsReview: 1,
        unanswered: 0,
        items: [],
      };

      const common = {
        doc,
        checkedFileIds: new Set(['file-core']),
        checkedConceptIds: new Set(['concept-1']),
        reviewerNotes: 'Ready once re-check clears.',
        verdict: 'comment' as const,
        recallSummary,
      };

      const slack = formatReviewSummary({ ...common, format: 'slack' });
      expect(slack).toContain('Active recall: 3/4 mastered (1 needs review)');
      expect(slack).toContain('Revision: Round 2 (Post-Review) · 1 needs re-check');

      const swarm = formatReviewSummary({ ...common, format: 'swarm' });
      expect(swarm).toContain('Active recall: 3/4 mastered, 1 needs review');
      expect(swarm).toContain('Revision: Round 2 (Post-Review) | 1 needs re-check');

      const github = formatReviewSummary({ ...common, format: 'github' });
      expect(github).toContain('**Active recall:** 3/4 mastered · 1 needs review');
      expect(github).toContain('**Revision:** `Round 2 (Post-Review)` · 1 needs re-check');
    });

    it('does NOT duplicate verification cases into addedVerificationCases when baseVerificationCaseIds is omitted', () => {
      const doc = makeBaseDoc();
      const patch = createReviewFeedbackPatch({
        document: doc,
        reviewer: 'jordan',
        verdict: 'approve',
        reviewerNotes: 'All good.',
        checkedFileIds: ['file-core'],
        checkedConceptIds: ['concept-1'],
      });

      expect(patch.verificationUpdates).toHaveLength(2);
      expect(patch.addedVerificationCases).toBeUndefined();
    });

    it('preserves selectedOptionId, selectedLine, and attemptCount (including 0) through .review.json drop/import and passes validateReviewFeedbackPatch', () => {
      const rawPatch = {
        schemaVersion: '1.0',
        kind: 'review-feedback',
        documentId: 'doc-next-wave-1',
        changelistId: 'PR #77',
        reviewer: 'sam',
        createdAt: '2026-12-21T00:00:00Z',
        verdict: 'comment',
        reviewerNotes: 'Checked active recall items.',
        checkedFileIds: ['file-core'],
        checkedConceptIds: ['concept-1'],
        qa: [],
        recallResults: [
          {
            id: 'concept-1:mcq:0',
            label: 'MCQ Check',
            prediction: 'Option A',
            selfGrade: 'got-it',
            selectedOptionId: 'opt-a',
            attemptCount: 2,
            updatedAt: '2026-12-21T00:01:00Z',
          },
          {
            id: 'trace-1:step-1',
            label: 'Pinpoint Reveal',
            prediction: 'Revealed L2',
            selfGrade: 'review',
            selectedLine: 2,
            attemptCount: 0,
            updatedAt: '2026-12-21T00:02:00Z',
          },
        ],
      };

      const detected = detectDroppedReviewFeedbackPatch('pr-77.review.json', rawPatch);
      expect(detected.kind).toBe('patch');
      if (detected.kind === 'patch') {
        expect(detected.patch.recallResults).toEqual([
          expect.objectContaining({
            id: 'concept-1:mcq:0',
            selectedOptionId: 'opt-a',
            attemptCount: 2,
          }),
          expect.objectContaining({
            id: 'trace-1:step-1',
            selectedLine: 2,
            attemptCount: 0,
          }),
        ]);
      }

      const parsedDrop = parseDroppedWorkspaceFile('pr-77.review.json', JSON.stringify(rawPatch));
      expect(parsedDrop.kind).toBe('review-patch');
      if (parsedDrop.kind === 'review-patch') {
        expect(parsedDrop.patch.recallResults?.[1]).toMatchObject({
          id: 'trace-1:step-1',
          selectedLine: 2,
          attemptCount: 0,
        });
      }

      const validation = validateReviewFeedbackPatch(rawPatch);
      expect(validation.valid).toBe(true);
      expect(validation.errors).toEqual([]);

      const invalidValidation = validateReviewFeedbackPatch({
        ...rawPatch,
        recallResults: [
          {
            id: 'trace-1:step-1',
            selfGrade: 'review',
            attemptCount: -1,
          },
        ],
      });
      expect(invalidValidation.valid).toBe(false);
    });
  });

  describe('cli/enrichment — glossary deduplication & pinpoint line clamping', () => {
    it('deduplicates glossary terms case-insensitively and clamps checkPrompt.pinpoint.targetLines to file bounds', () => {
      const base = makeBaseDoc({
        glossary: [
          {
            id: 'term-1',
            term: 'SavedMove',
            definition: 'Initial definition.',
          },
        ],
      });

      const merged = mergeEnrichmentPatch(
        base,
        {
          glossary: [
            {
              id: 'term-1',
              term: 'savedmove',
              definition: 'Updated case-insensitive definition.',
            },
            {
              id: 'term-1',
              term: 'MoveAutonomous',
              definition: 'Server authoritative physics entry point.',
            },
          ],
          traces: [
            {
              id: 'trace-clamped',
              title: 'Clamped Trace',
              badge: 'Check',
              description: 'Ensures out-of-range pinpoint lines clamp to file bounds.',
              steps: [
                {
                  id: 'step-clamped-1',
                  title: 'Out-of-range pinpoint',
                  phase: 'Verify',
                  fileId: 'file-core',
                  startLine: 1,
                  endLine: 99,
                  narrative: 'Narrative.',
                  whyThisMatters: 'Why.',
                  callStack: [
                    { fn: 'applyDash', fileId: 'file-core', fileName: 'dash.ts', line: 999 },
                  ],
                  watches: [],
                  checkPrompt: {
                    kind: 'code-pinpoint',
                    question: 'Find the return line.',
                    expectedAnswer: 'Line 5.',
                    pinpoint: {
                      fileId: 'file-core',
                      targetLines: [0, 999, 1000],
                      tolerance: 0,
                    },
                  },
                },
              ],
            },
          ],
        },
        { mode: 'append' }
      );

      // Glossary deduplicated case-insensitively (SavedMove updated, MoveAutonomous added with fresh unique id)
      expect(merged.glossary).toHaveLength(2);
      expect(merged.glossary![0].definition).toBe('Updated case-insensitive definition.');
      expect(merged.glossary![1].term).toBe('MoveAutonomous');
      expect(merged.glossary![1].id).not.toBe(merged.glossary![0].id);

      // Pinpoint lines clamped to file-core bounds [1..5] and deduplicated
      const clampedTrace = merged.traces.find((t) => t.id === 'trace-clamped')!;
      expect(clampedTrace.steps[0].endLine).toBe(5);
      expect(clampedTrace.steps[0].callStack[0].line).toBe(5);
      expect(clampedTrace.steps[0].checkPrompt?.pinpoint?.targetLines).toEqual([1, 5]);

      const validation = validateClarityDocument(merged);
      expect(validation.valid).toBe(true);
      expect(validation.errors).toEqual([]);
    });

    it('clamps concepts[].blocks and qa[].answerBlocks anchors to file bounds and pinpointCheck.targetLines against snippet line counts', () => {
      const base = makeBaseDoc();
      const merged = mergeEnrichmentPatch(
        base,
        {
          concepts: [
            {
              id: 'concept-clamped',
              title: 'Clamped Concept Blocks',
              category: 'Guard',
              difficulty: 'foundational',
              tldr: 'Tests anchor and snippet pinpoint clamping.',
              whyItMattersHere: 'Prevents out-of-range block anchors or snippet lines.',
              relatedFiles: ['src/movement/dash.ts'],
              blocks: [
                {
                  type: 'code-example',
                  title: 'Two-Line Snippet',
                  language: 'ts',
                  code: 'const clamped = Math.max(0, cooldown);\nif (clamped > 0) return vel;',
                  anchor: {
                    fileId: 'file-core',
                    filePath: 'src/movement/dash.ts',
                    startLine: 0,
                    endLine: 99,
                    label: 'dash.ts:0-99',
                  },
                  pinpointCheck: {
                    prompt: 'Pick the return guard.',
                    // File has 5 lines, but snippet only has 2 lines -> must clamp against snippet (1..2)
                    targetLines: [0, 4, 99],
                    explanation: 'Line 2 returns early.',
                  },
                },
                {
                  type: 'callout',
                  variant: 'check',
                  checkKind: 'code-pinpoint',
                  title: 'Clamped Callout Pinpoint',
                  body: 'Locate the clamp line in dash.ts.',
                  answer: 'Line 2.',
                  anchor: {
                    fileId: 'file-core',
                    filePath: 'src/movement/dash.ts',
                    startLine: 80,
                    endLine: 120,
                    label: 'dash.ts:80-120',
                  },
                  pinpoint: {
                    fileId: 'file-core',
                    targetLines: [0, 77],
                    tolerance: 0,
                  },
                },
              ],
            },
          ],
          qa: [
            {
              id: 'qa-clamped',
              question: 'Where is the dash burst returned?',
              askedBy: 'Alex',
              role: 'author',
              status: 'answered',
              tags: ['clamp'],
              answer: 'At the end of applyDash.',
              answerBlocks: [
                {
                  type: 'code-example',
                  title: 'QA Three-Line Snippet',
                  language: 'ts',
                  code: 'line1();\nline2();\nline3();',
                  anchor: {
                    fileId: 'file-core',
                    filePath: 'src/movement/dash.ts',
                    startLine: 1,
                    endLine: 50,
                    label: 'dash.ts:1-50',
                  },
                  pinpointCheck: {
                    prompt: 'Pick line 3.',
                    targetLines: [-5, 5, 10],
                    explanation: 'Clamped to 1..3.',
                  },
                },
                {
                  type: 'callout',
                  variant: 'check',
                  checkKind: 'code-pinpoint',
                  title: 'QA Callout Pinpoint',
                  body: 'Find return vel + 1800.',
                  answer: 'Line 4.',
                  anchor: {
                    fileId: 'file-core',
                    filePath: 'src/movement/dash.ts',
                    startLine: 0,
                    endLine: 42,
                    label: 'dash.ts:0-42',
                  },
                  pinpoint: {
                    fileId: 'file-core',
                    targetLines: [999],
                    tolerance: 0,
                  },
                },
              ],
            },
          ],
        },
        { mode: 'append' }
      );

      const clampedConcept = merged.concepts.find((c) => c.id === 'concept-clamped')!;
      const conceptCode = clampedConcept.blocks[0];
      expect(conceptCode.type).toBe('code-example');
      if (conceptCode.type === 'code-example') {
        expect(conceptCode.anchor?.startLine).toBe(1);
        expect(conceptCode.anchor?.endLine).toBe(5);
        expect(conceptCode.pinpointCheck?.targetLines).toEqual([1, 2]);
      }

      const conceptCallout = clampedConcept.blocks[1];
      expect(conceptCallout.type).toBe('callout');
      if (conceptCallout.type === 'callout') {
        expect(conceptCallout.anchor?.startLine).toBe(5);
        expect(conceptCallout.anchor?.endLine).toBe(5);
        expect(conceptCallout.pinpoint?.targetLines).toEqual([1, 5]);
      }

      const clampedQa = merged.qa.find((q) => q.id === 'qa-clamped')!;
      const qaCode = clampedQa.answerBlocks![0];
      expect(qaCode.type).toBe('code-example');
      if (qaCode.type === 'code-example') {
        expect(qaCode.anchor?.startLine).toBe(1);
        expect(qaCode.anchor?.endLine).toBe(5);
        expect(qaCode.pinpointCheck?.targetLines).toEqual([1, 3]);
      }

      const qaCallout = clampedQa.answerBlocks![1];
      expect(qaCallout.type).toBe('callout');
      if (qaCallout.type === 'callout') {
        expect(qaCallout.anchor?.startLine).toBe(1);
        expect(qaCallout.anchor?.endLine).toBe(5);
        expect(qaCallout.pinpoint?.targetLines).toEqual([5]);
      }

      const validation = validateClarityDocument(merged);
      expect(validation.valid).toBe(true);
      expect(validation.errors).toEqual([]);
    });
  });

  describe('standalone.html passive boot & src/lib/theme loadTheme fallback', () => {
    it('standalone.html does not write data-default-theme to localStorage on passive boot', async () => {
      const standaloneHtml = await fs.readFile(
        path.resolve(process.cwd(), 'standalone.html'),
        'utf-8'
      );
      const inlineBootMatch = standaloneHtml.match(/<head>[\s\S]*?<script>([\s\S]*?)<\/script>/i);
      expect(inlineBootMatch).not.toBeNull();
      const bootScript = inlineBootMatch![1];

      expect(bootScript).toContain('data-default-theme');
      expect(bootScript).toContain('localStorage.getItem');
      expect(bootScript).not.toContain('localStorage.setItem');
    });

    it('loadTheme() falls back to document.documentElement.dataset.defaultTheme when localStorage.getItem throws', () => {
      const origStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      const origDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

      try {
        Object.defineProperty(globalThis, 'localStorage', {
          value: {
            getItem() {
              throw new Error('SecurityError: storage blocked');
            },
          },
          configurable: true,
          writable: true,
        });

        Object.defineProperty(globalThis, 'document', {
          value: {
            documentElement: {
              dataset: { defaultTheme: 'light' },
            },
          },
          configurable: true,
          writable: true,
        });

        expect(loadTheme()).toBe('light');

        (globalThis.document as unknown as { documentElement: { dataset: Record<string, string> } })
          .documentElement.dataset.defaultTheme = 'dark';
        expect(loadTheme()).toBe('dark');
      } finally {
        if (origStorage) {
          Object.defineProperty(globalThis, 'localStorage', origStorage);
        } else {
          delete (globalThis as Record<string, unknown>).localStorage;
        }
        if (origDocument) {
          Object.defineProperty(globalThis, 'document', origDocument);
        } else {
          delete (globalThis as Record<string, unknown>).document;
        }
      }
    });
  });

  describe('SAMPLE_UNREAL_CL strict validation & showcase parity', () => {
    it('validates SAMPLE_UNREAL_CL with valid: true, 0 errors, and 0 warnings', () => {
      const result = validateClarityDocument(SAMPLE_UNREAL_CL);
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);

      // Verify showcase features are wired in SAMPLE_UNREAL_CL
      expect(SAMPLE_UNREAL_CL.glossary?.length).toBeGreaterThanOrEqual(6);
      expect(SAMPLE_UNREAL_CL.revisions?.length).toBe(3);

      const rewindConcept = SAMPLE_UNREAL_CL.concepts.find((c) => c.id === 'concept-rewind-ringbuffer');
      expect(rewindConcept?.blocks.some((b) => b.type === 'code-example' && Boolean(b.pinpointCheck))).toBe(true);
      expect(
        rewindConcept?.blocks.some(
          (b) => b.type === 'callout' && b.variant === 'check' && b.checkKind === 'mcq' && (b.options?.length ?? 0) >= 3
        )
      ).toBe(true);

      const happySteps = SAMPLE_UNREAL_CL.traces.find((t) => t.id === 'trace-happy-path')?.steps ?? [];
      expect(happySteps.find((s) => s.id === 'step-hp-6')?.checkPrompt?.kind).toBe('mcq');
      expect(happySteps.find((s) => s.id === 'step-hp-7')?.checkPrompt?.kind).toBe('code-pinpoint');
      expect(happySteps.find((s) => s.id === 'step-hp-7')?.checkPrompt?.pinpoint?.targetLines).toEqual([73]);

      const qa1 = SAMPLE_UNREAL_CL.qa.find((q) => q.id === 'qa-1');
      expect(qa1?.answer).toContain('```cpp');
      expect(qa1?.answerBlocks?.some((b) => b.type === 'code-example')).toBe(true);
      expect(qa1?.answerBlocks?.some((b) => b.type === 'callout' && b.variant === 'check')).toBe(true);
    });
  });

  describe('Fix Pass 2 regressions — readability interactive prose, acronym exclusions & enrichment snippet clamping', () => {
    it('scans interactive check prose and excludes ordinary abbreviations (UE5, ASAP, SQLite) from undefined jargon', () => {
      const doc = makeBaseDoc({
        summary: 'In UE5 we ship ASAP with SQLite storage and zero drift.',
        concepts: [
          {
            id: 'c-check',
            title: 'Check Prose Concept',
            category: 'Networking',
            difficulty: 'foundational',
            tldr: 'Short summary.',
            whyItMattersHere: 'Short reason.',
            relatedFiles: ['file-core'],
            blocks: [
              {
                type: 'callout',
                variant: 'check',
                title: 'Net check',
                body: 'Verify packet framing.',
                answer: 'NetSerializerGuard validates NetSerializerGuard every tick.',
                hint: 'Inspect NetSerializerGuard.',
              },
            ],
          },
        ],
        traces: [],
        qa: [],
        changeMap: undefined,
        assumptions: undefined,
        decisions: undefined,
      });

      const report = analyzeDocumentReadability(doc);
      expect(report.undefinedJargonTerms).toContain('NetSerializerGuard');
      expect(report.undefinedJargonTerms).not.toContain('UE5');
      expect(report.undefinedJargonTerms).not.toContain('ASAP');
      expect(report.undefinedJargonTerms).not.toContain('SQLite');
    });

    it('clamps code-example highlightLines and callouts[].line to snippet bounds in mergeEnrichmentPatch', () => {
      const base = makeBaseDoc({ concepts: [] });
      const merged = mergeEnrichmentPatch(base, {
        concepts: [
          {
            id: 'c-clamped-snippet',
            title: 'Snippet Bounds',
            category: 'Core',
            difficulty: 'foundational',
            tldr: 'Clamps snippet lines.',
            whyItMattersHere: 'Prevents out-of-range highlights.',
            relatedFiles: ['file-core'],
            blocks: [
              {
                type: 'code-example',
                title: 'Two-line snippet',
                language: 'cpp',
                code: 'int a = 1;\nint b = 2;',
                highlightLines: [0, 1, 2, 99, 2],
                callouts: [
                  { line: 0, text: 'Too low' },
                  { line: 42, text: 'Too high' },
                ],
              },
            ],
          },
        ],
      });

      const block = merged.concepts[0].blocks[0];
      expect(block.type).toBe('code-example');
      if (block.type === 'code-example') {
        expect(block.highlightLines).toEqual([1, 2]);
        expect(block.callouts?.map((c) => c.line)).toEqual([1, 2]);
      }
      expect(validateClarityDocument(merged).valid).toBe(true);
    });
  });
});
