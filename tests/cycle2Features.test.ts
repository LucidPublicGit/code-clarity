import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '@shared/diffParser';
import {
  computeGuidedReadingPath,
  countFileCriticalRisks,
  estimateFileReadingMinutes,
  findRelatedChangedFiles,
  orderFilesByCategory,
} from '@shared/reviewGuidance';
import {
  buildReviewSummaryJson,
  formatReviewSummary,
} from '@shared/reviewSummary';
import type {
  AssumptionItem,
  ClarityDocument,
  CodeFile,
  CodeLine,
  QAItem,
} from '@shared/schema';
import {
  buildHunkAskAiPayload,
  extractFileHunks,
  inferEnclosingSymbol,
} from '../src/components/debugger/codeViewportHelpers';

function makeFile(overrides: Partial<CodeFile> & { id: string; path: string }): CodeFile {
  return {
    language: 'typescript',
    status: 'modified',
    additions: 10,
    deletions: 2,
    lines: [],
    ...overrides,
  };
}

function makeDoc(overrides?: Partial<ClarityDocument>): ClarityDocument {
  const files = overrides?.files ?? [];
  const additions = files.reduce((sum, f) => sum + f.additions, 0);
  const deletions = files.reduce((sum, f) => sum + f.deletions, 0);
  return {
    schemaVersion: '1.0',
    id: 'doc-cycle2-test',
    title: 'Cycle 2 Feature Test Bundle',
    summary: 'Synthetic bundle for unit testing Cycle 2 modules.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'tester',
    vcs: {
      type: 'git',
      changelistId: 'PR #204',
      branchOrStream: 'feat/cycle2',
      stats: {
        filesChanged: files.length,
        additions,
        deletions,
      },
    },
    files,
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
    ...overrides,
  };
}

describe('shared/reviewGuidance', () => {
  describe('orderFilesByCategory', () => {
    it('stably orders files as core -> wiring -> config -> test -> other without mutating input', () => {
      const fOther1 = makeFile({ id: 'other-1', path: 'docs/notes.md' });
      const fTest1 = makeFile({ id: 'test-1', path: 'tests/a.test.ts', category: 'test' });
      const fConfig1 = makeFile({ id: 'cfg-1', path: 'package.json', category: 'config' });
      const fWiring1 = makeFile({ id: 'wire-1', path: 'src/index.ts', category: 'wiring' });
      const fCore1 = makeFile({ id: 'core-1', path: 'src/engine.ts', category: 'core' });
      const fTest2 = makeFile({ id: 'test-2', path: 'tests/b.test.ts', category: 'test' });
      const fCore2 = makeFile({ id: 'core-2', path: 'src/scheduler.ts', category: 'core' });
      const fOther2 = makeFile({ id: 'other-2', path: 'README.md' });

      const input = [fOther1, fTest1, fConfig1, fWiring1, fCore1, fTest2, fCore2, fOther2];
      const snapshotIds = input.map((f) => f.id);

      const ordered = orderFilesByCategory(input);

      expect(ordered.map((f) => f.id)).toEqual([
        'core-1',
        'core-2',
        'wire-1',
        'cfg-1',
        'test-1',
        'test-2',
        'other-1',
        'other-2',
      ]);
      // Input array order is preserved (non-mutating)
      expect(input.map((f) => f.id)).toEqual(snapshotIds);
    });
  });

  describe('countFileCriticalRisks', () => {
    it('counts high-severity and flagged assumptions by fileId or normalized filePath plus high-severity boundaries', () => {
      const target = makeFile({ id: 'file-auth', path: 'src/auth/Session.ts', category: 'core' });
      const other = makeFile({ id: 'file-other', path: 'src/other.ts', category: 'core' });

      const doc = makeDoc({
        files: [target, other],
        assumptions: [
          {
            id: 'a-high-id',
            statement: 'High severity matched by fileId',
            category: 'security',
            severity: 'high',
            ifViolated: 'Bypass',
            guardOrMitigation: 'Check token',
            status: 'unverified',
            anchor: { fileId: 'file-auth', startLine: 10 },
          },
          {
            id: 'a-flagged-path',
            statement: 'Low severity but flagged, matched by normalized Windows/mixed-case path',
            category: 'state',
            severity: 'low',
            ifViolated: 'Stale cache',
            guardOrMitigation: 'Invalidate',
            status: 'flagged',
            anchor: { filePath: '/SRC\\Auth\\session.ts/', startLine: 20 },
          },
          {
            id: 'a-ignored-med-unverified',
            statement: 'Medium unverified should not count as critical',
            category: 'performance',
            severity: 'medium',
            ifViolated: 'Slower',
            guardOrMitigation: 'Cache',
            status: 'unverified',
            anchor: { fileId: 'file-auth', startLine: 30 },
          },
          {
            id: 'a-other-file',
            statement: 'High severity on another file',
            category: 'threading',
            severity: 'high',
            ifViolated: 'Race',
            guardOrMitigation: 'Lock',
            status: 'flagged',
            anchor: { fileId: 'file-other', startLine: 5 },
          },
        ],
        changeMap: {
          summary: 'Auth boundary',
          blastRadius: 'high',
          subsystems: ['auth'],
          boundaries: [
            {
              id: 'b-high',
              from: 'client',
              to: 'auth',
              protocol: 'HTTPS',
              riskNote: 'Token verification boundary',
              severity: 'high',
              fileIds: ['file-auth'],
            },
            {
              id: 'b-med',
              from: 'auth',
              to: 'metrics',
              protocol: 'UDP',
              riskNote: 'Telemetry only',
              severity: 'medium',
              fileIds: ['file-auth'],
            },
          ],
        },
      });

      expect(countFileCriticalRisks(doc, target)).toBe(3);
      expect(countFileCriticalRisks(doc, other)).toBe(1);
    });
  });

  describe('estimateFileReadingMinutes', () => {
    it('enforces a 1-minute floor for 0-change files, scales with churn, and weights critical risks', () => {
      const zeroFile = makeFile({ id: 'f0', path: 'a.ts', additions: 0, deletions: 0 });
      expect(estimateFileReadingMinutes(zeroFile, 0)).toBe(1);
      expect(estimateFileReadingMinutes(zeroFile, 2)).toBe(4);

      const smallFile = makeFile({ id: 'f1', path: 'b.ts', additions: 7, deletions: 3 });
      expect(estimateFileReadingMinutes(smallFile, 0)).toBe(1);

      const mediumFile = makeFile({ id: 'f2', path: 'c.ts', additions: 25, deletions: 6 });
      // ceil(31 / 10) = 4, plus 2 * 2 = 8
      expect(estimateFileReadingMinutes(mediumFile, 0)).toBe(4);
      expect(estimateFileReadingMinutes(mediumFile, 2)).toBe(8);
    });
  });

  describe('computeGuidedReadingPath', () => {
    it('orders by category -> critical risks desc -> churn desc -> index stability and tracks budget & next files', () => {
      const coreLowChurn = makeFile({ id: 'core-a', path: 'src/a.ts', category: 'core', additions: 5, deletions: 5 });
      const coreHighRisk = makeFile({ id: 'core-risk', path: 'src/risk.ts', category: 'core', additions: 2, deletions: 0 });
      const coreSameChurn1 = makeFile({ id: 'core-tie-1', path: 'src/tie1.ts', category: 'core', additions: 30, deletions: 0 });
      const coreSameChurn2 = makeFile({ id: 'core-tie-2', path: 'src/tie2.ts', category: 'core', additions: 20, deletions: 10 });
      const wiringBig = makeFile({ id: 'wire-big', path: 'src/index.ts', category: 'wiring', additions: 500, deletions: 100 });
      const testFile = makeFile({ id: 'test-1', path: 'tests/a.test.ts', category: 'test', additions: 40, deletions: 0 });

      const doc = makeDoc({
        files: [testFile, coreLowChurn, coreSameChurn1, coreSameChurn2, coreHighRisk, wiringBig],
        assumptions: [
          {
            id: 'asm-1',
            statement: 'Critical invariant in risk.ts',
            category: 'security',
            severity: 'high',
            ifViolated: 'Privilege escalation',
            guardOrMitigation: 'Validate',
            status: 'flagged',
            anchor: { fileId: 'core-risk', startLine: 1 },
          },
        ],
      });

      const initial = computeGuidedReadingPath(doc);
      expect(initial.steps.map((s) => s.file.id)).toEqual([
        'core-risk',
        'core-tie-1',
        'core-tie-2',
        'core-a',
        'wire-big',
        'test-1',
      ]);
      expect(initial.steps.map((s) => s.order)).toEqual([1, 2, 3, 4, 5, 6]);
      // wiringBig alone is 60 min; total > 60 min
      expect(initial.totalMinutes).toBeGreaterThan(60);
      expect(initial.isOverCognitiveBudget).toBe(true);
      expect(initial.isRemainingOverBudget).toBe(true);
      expect(initial.unreviewedCriticalCount).toBe(1);
      expect(initial.nextRecommendedFile?.file.id).toBe('core-risk');
      expect(initial.nextUnreviewedCriticalFile?.file.id).toBe('core-risk');

      // After checking off wiringBig, total is still > 60, but remaining drops <= 60
      const partial = computeGuidedReadingPath(doc, new Set(['wire-big']));
      expect(partial.isOverCognitiveBudget).toBe(true);
      expect(partial.isRemainingOverBudget).toBe(false);
      expect(partial.reviewedCount).toBe(1);

      // When first file is checked off, nextRecommendedFile advances and nextUnreviewedCriticalFile becomes null
      const afterCritical = computeGuidedReadingPath(doc, new Set(['core-risk']));
      expect(afterCritical.unreviewedCriticalCount).toBe(0);
      expect(afterCritical.nextUnreviewedCriticalFile).toBeNull();
      expect(afterCritical.nextRecommendedFile?.file.id).toBe('core-tie-1');

      // All-reviewed state
      const allReviewed = computeGuidedReadingPath(
        doc,
        new Set(doc.files.map((f) => f.id))
      );
      expect(allReviewed.reviewedCount).toBe(allReviewed.totalCount);
      expect(allReviewed.remainingMinutes).toBe(0);
      expect(allReviewed.unreviewedCriticalCount).toBe(0);
      expect(allReviewed.isRemainingOverBudget).toBe(false);
      expect(allReviewed.nextRecommendedFile).toBeNull();
      expect(allReviewed.nextUnreviewedCriticalFile).toBeNull();
    });

    it('handles empty files cleanly', () => {
      const empty = computeGuidedReadingPath(makeDoc({ files: [] }));
      expect(empty.steps).toEqual([]);
      expect(empty.totalCount).toBe(0);
      expect(empty.reviewedCount).toBe(0);
      expect(empty.totalMinutes).toBe(0);
      expect(empty.remainingMinutes).toBe(0);
      expect(empty.unreviewedCriticalCount).toBe(0);
      expect(empty.isOverCognitiveBudget).toBe(false);
      expect(empty.isRemainingOverBudget).toBe(false);
      expect(empty.nextRecommendedFile).toBeNull();
      expect(empty.nextUnreviewedCriticalFile).toBeNull();
    });
  });

  describe('findRelatedChangedFiles', () => {
    it('detects all 6 relation types, deduplicates highest-priority relation, excludes activeFileId, and respects limit', () => {
      const active = makeFile({
        id: 'f-active',
        path: 'src/core/Engine.cpp',
        language: 'cpp',
        category: 'core',
        additions: 20,
        deletions: 5,
        lines: [
          { lineNumber: 1, text: '#include "Engine.h"', change: 'context' },
          { lineNumber: 2, text: '#include "net/SocketClient.h"', change: 'added' },
        ],
      });
      const testCounterpart = makeFile({
        id: 'f-test',
        path: 'src/core/Engine.test.cpp', // also same directory -> should deduplicate to test-counterpart (100)
        language: 'cpp',
        category: 'test',
        additions: 15,
        deletions: 0,
      });
      const headerImpl = makeFile({
        id: 'f-header',
        path: 'src/core/Engine.h', // also imported & same dir -> should deduplicate to header-impl (95)
        language: 'cpp',
        category: 'wiring',
        additions: 8,
        deletions: 1,
      });
      const imported = makeFile({
        id: 'f-import',
        path: 'src/net/SocketClient.h',
        language: 'cpp',
        category: 'wiring',
        additions: 12,
        deletions: 2,
      });
      const boundaryPeer = makeFile({
        id: 'f-boundary',
        path: 'src/render/Pipeline.cpp',
        language: 'cpp',
        category: 'core',
        additions: 30,
        deletions: 4,
      });
      const conceptPeer = makeFile({
        id: 'f-concept',
        path: 'src/physics/Solver.cpp',
        language: 'cpp',
        category: 'core',
        additions: 18,
        deletions: 3,
      });
      const sameModule = makeFile({
        id: 'f-same-dir',
        path: 'src/core/MemoryPool.cpp',
        language: 'cpp',
        category: 'core',
        additions: 6,
        deletions: 1,
      });
      const unrelated = makeFile({
        id: 'f-unrelated',
        path: 'scripts/deploy.sh',
        language: 'bash',
        category: 'config',
        additions: 4,
        deletions: 0,
      });

      const doc = makeDoc({
        files: [
          active,
          testCounterpart,
          headerImpl,
          imported,
          boundaryPeer,
          conceptPeer,
          sameModule,
          unrelated,
        ],
        changeMap: {
          summary: 'Engine <-> Render',
          blastRadius: 'medium',
          subsystems: ['core', 'render'],
          boundaries: [
            {
              id: 'b1',
              from: 'core',
              to: 'render',
              protocol: 'command-queue',
              riskNote: 'Frame sync',
              severity: 'high',
              fileIds: ['f-active', 'f-boundary'],
            },
          ],
        },
        concepts: [
          {
            id: 'c1',
            title: 'Tick Scheduling',
            category: 'Architecture',
            difficulty: 'intermediate',
            summary: 'Connects engine tick to physics solver.',
            relatedFiles: ['f-active', 'f-concept'],
            blocks: [],
          },
        ],
      });

      const allRelated = findRelatedChangedFiles(doc, 'f-active', 10);
      expect(allRelated.map((r) => ({ id: r.file.id, relation: r.relation }))).toEqual([
        { id: 'f-test', relation: 'test-counterpart' },
        { id: 'f-header', relation: 'header-impl' },
        { id: 'f-import', relation: 'imports' },
        { id: 'f-boundary', relation: 'shared-boundary' },
        { id: 'f-concept', relation: 'shared-concept' },
        { id: 'f-same-dir', relation: 'same-module' },
      ]);
      // Active file and unrelated file are excluded
      expect(allRelated.some((r) => r.file.id === 'f-active')).toBe(false);
      expect(allRelated.some((r) => r.file.id === 'f-unrelated')).toBe(false);

      // Deduplication guarantees each candidate appears at most once
      const uniqueIds = new Set(allRelated.map((r) => r.file.id));
      expect(uniqueIds.size).toBe(allRelated.length);

      // Respects limit
      const top3 = findRelatedChangedFiles(doc, 'f-active', 3);
      expect(top3.map((r) => r.file.id)).toEqual(['f-test', 'f-header', 'f-import']);
      expect(findRelatedChangedFiles(doc, 'f-active', 0)).toEqual([]);
      expect(findRelatedChangedFiles(doc, 'does-not-exist', 5)).toEqual([]);
    });
  });
});

describe('shared/diffParser hunkSymbols', () => {
  it('populates hunkSymbols from @@ headers, deduplicates same line numbers, and omits hunkSymbols when absent', () => {
    const rawDiff = [
      'diff --git a/src/service.ts b/src/service.ts',
      '--- a/src/service.ts',
      '+++ b/src/service.ts',
      '@@ -10,3 +10,4 @@ export function loadUser(id: string) {',
      '   const u = cache.get(id);',
      '+  if (u) return u;',
      '   return null;',
      '@@ -10,2 +10,2 @@ duplicateLineContext()',
      '   return null;',
      '@@ -50,2 +51,3 @@ export async function saveUser(user: User) {',
      '   await db.put(user);',
      '+  cache.set(user.id, user);',
      'diff --git a/src/plain.ts b/src/plain.ts',
      '--- a/src/plain.ts',
      '+++ b/src/plain.ts',
      '@@ -1,2 +1,3 @@',
      ' export const VERSION = 1;',
      '+export const REVISION = 2;',
    ].join('\n');

    const doc = parseUnifiedDiff(rawDiff);
    expect(doc.files).toHaveLength(2);

    const serviceFile = doc.files[0];
    expect(serviceFile.hunkSymbols).toEqual([
      { lineNumber: 10, symbol: 'export function loadUser(id: string) {' },
      { lineNumber: 51, symbol: 'export async function saveUser(user: User) {' },
    ]);

    const plainFile = doc.files[1];
    expect(plainFile.hunkSymbols).toBeUndefined();
  });
});

describe('shared/reviewSummary', () => {
  const fileA = makeFile({ id: 'f-a', path: 'src/core/sync.ts', category: 'core', additions: 14, deletions: 3 });
  const fileB = makeFile({ id: 'f-b', path: 'tests/sync.test.ts', category: 'test', additions: 22, deletions: 0 });
  const sampleDoc = makeDoc({
    id: 'doc-summary-1',
    title: 'Harden Sync Retry Queue',
    files: [fileA, fileB],
    concepts: [
      {
        id: 'c-backoff',
        title: 'Exponential Backoff',
        category: 'Resilience',
        difficulty: 'intermediate',
        summary: 'Caps retry delay with jitter.',
        relatedFiles: ['f-a'],
        blocks: [],
      },
    ],
    assumptions: [
      {
        id: 'asm-1',
        statement: 'Retry queue is bounded to 100 entries.',
        category: 'performance',
        severity: 'high',
        ifViolated: 'Unbounded memory growth.',
        guardOrMitigation: 'Evict oldest entry.',
        status: 'flagged',
        anchor: { fileId: 'f-a', filePath: 'src/core/sync.ts', startLine: 42 },
      },
      {
        id: 'asm-2',
        statement: 'Clock is monotonic.',
        category: 'state',
        severity: 'medium',
        ifViolated: 'Negative delta.',
        guardOrMitigation: 'Use performance.now().',
        status: 'unverified',
      },
    ],
    qa: [
      {
        id: 'qa-open',
        question: 'Should we persist pending retries across reloads?',
        askedBy: 'Reviewer',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['durability'],
        anchor: { fileId: 'f-a', filePath: 'src/core/sync.ts', startLine: 18 },
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'qa-answered',
        question: 'What is max retry count?',
        askedBy: 'Author',
        role: 'author',
        status: 'answered',
        answer: '5 retries.',
        tags: ['config'],
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    verification: {
      summary: 'Unit suite',
      cases: [
        { id: 'v1', name: 'retry cap', kind: 'automated', status: 'pass', result: 'ok' },
        { id: 'v2', name: 'offline recovery', kind: 'manual', status: 'pending', result: '' },
      ],
    },
  });

  const baseParams = {
    doc: sampleDoc,
    checkedFileIds: new Set(['f-a']),
    checkedConceptIds: new Set(['c-backoff']),
    reviewerNotes: 'Looks solid overall; please cap the queue before merging.',
    verdict: 'approve' as const,
    recallSummary: { total: 2, gotIt: 1, needsReview: 1 },
  };

  it('formats pr, github, swarm, and slack summaries with pr matching github identically', () => {
    const prOut = formatReviewSummary({ ...baseParams, format: 'pr' });
    const githubOut = formatReviewSummary({ ...baseParams, format: 'github' });
    const swarmOut = formatReviewSummary({ ...baseParams, format: 'swarm' });
    const slackOut = formatReviewSummary({ ...baseParams, format: 'slack' });

    expect(prOut).toBe(githubOut);
    expect(githubOut).toContain('### ✅ Approved — `PR #204`: Harden Sync Retry Queue');
    expect(githubOut).toContain('#### Review Checklist (1/2 files, 1/1 concepts)');
    expect(githubOut).toContain('- [x] `sync.ts`');
    expect(githubOut).toContain('- [ ] `sync.test.ts`');
    expect(githubOut).toContain('#### ⚠️ Flagged / Unverified Assumptions');
    expect(githubOut).toContain('Looks solid overall; please cap the queue before merging.');

    expect(swarmOut).toContain('[APPROVED] Code Clarity Review — PR #204: Harden Sync Retry Queue');
    expect(swarmOut).toContain('Files Reviewed (1/2):');
    expect(swarmOut).toContain('- [x] sync.ts (+14/-3)');
    expect(swarmOut).toContain('High-Severity / Flagged Assumptions:');

    expect(slackOut).toContain(':white_check_mark: *Approved* — `PR #204` *Harden Sync Retry Queue*');
    expect(slackOut).toContain('*Verified Coverage:* 1/2 files · 1/1 concepts');
    expect(slackOut).toContain('*Flagged / Unverified Risks:*');
  });

  it('buildReviewSummaryJson returns deterministic structured JSON', () => {
    const json1 = buildReviewSummaryJson(baseParams);
    const json2 = buildReviewSummaryJson(baseParams);

    expect(json1).toEqual(json2);
    expect(json1.schemaVersion).toBe('1.0');
    expect(json1.kind).toBe('review-summary');
    expect(json1.documentId).toBe('doc-summary-1');
    expect(json1.verdict).toBe('approve');
    expect(json1.coverage).toEqual({
      filesChecked: 1,
      filesTotal: 2,
      conceptsChecked: 1,
      conceptsTotal: 1,
    });
    expect(json1.recall).toEqual({
      total: 2,
      gotIt: 1,
      needsReview: 1,
      unanswered: 0,
    });
    expect(json1.risks).toEqual({
      flagged: 1,
      unverified: 1,
      handled: 0,
      total: 2,
    });
    expect(json1.qa).toEqual({
      open: 1,
      answered: 1,
      total: 2,
    });
    expect(json1.verification).toEqual({
      passed: 1,
      failed: 0,
      pending: 1,
      total: 2,
    });
    expect(json1.formattedMarkdown).toBe(
      formatReviewSummary({ ...baseParams, format: 'github' })
    );
  });
});

describe('src/components/debugger/codeViewportHelpers', () => {
  describe('inferEnclosingSymbol', () => {
    it('prefers file.hunkSymbols within 25 lines and falls back to TS, C++, and Python declarations', () => {
      const tsFile = makeFile({
        id: 'f-ts',
        path: 'src/worker.ts',
        hunkSymbols: [{ lineNumber: 10, symbol: 'export async function runWorker()' }],
        lines: [
          { lineNumber: 8, text: 'export function outerHelper() {', change: 'context' },
          { lineNumber: 10, text: '  const x = 1;', change: 'context' },
          { lineNumber: 14, text: '  return x + 1;', change: 'added' },
          { lineNumber: 45, text: 'export class JobRunner {', change: 'context' },
          { lineNumber: 48, text: '  run() {', change: 'context' },
          { lineNumber: 49, text: '    this.execute();', change: 'added' },
        ],
      });

      // Within 25 lines of hunkSymbol at L10 -> prefers hunkSymbol
      expect(inferEnclosingSymbol(tsFile, 14)).toBe('export async function runWorker()');
      // At L49, hunkSymbol L10 is > 25 lines away -> falls back to TS class declaration
      expect(inferEnclosingSymbol(tsFile, 49)).toBe('JobRunner');

      const cppFile = makeFile({
        id: 'f-cpp',
        path: 'src/Actor.cpp',
        language: 'cpp',
        lines: [
          { lineNumber: 100, text: 'void AMyActor::Tick(float DeltaTime) {', change: 'context' },
          { lineNumber: 101, text: '  ElapsedSeconds += DeltaTime;', change: 'context' },
          { lineNumber: 102, text: '  UpdateVelocity(DeltaTime);', change: 'added' },
        ],
      });
      expect(inferEnclosingSymbol(cppFile, 102)).toBe('AMyActor::Tick');

      const pyFile = makeFile({
        id: 'f-py',
        path: 'scripts/train.py',
        language: 'python',
        lines: [
          { lineNumber: 20, text: 'async def process_batch(items):', change: 'context' },
          { lineNumber: 21, text: '    return [x * 2 for x in items]', change: 'added' },
        ],
      });
      expect(inferEnclosingSymbol(pyFile, 21)).toBe('def process_batch');
    });
  });

  describe('extractFileHunks & buildHunkAskAiPayload', () => {
    it('extracts structured hunks for single-hunk files with additions, deletions, risks, notes, and symbolContext', () => {
      const lines: CodeLine[] = [
        { lineNumber: 1, oldLineNumber: 1, text: 'export function computeScore(n: number) {', change: 'context' },
        { lineNumber: 2, oldLineNumber: 2, text: '  const base = n * 2;', change: 'removed' },
        { lineNumber: 2, text: '  const base = Math.max(0, n * 2);', change: 'added' },
        { lineNumber: 3, text: '  const bonus = base > 10 ? 5 : 0;', change: 'added' },
        { lineNumber: 4, oldLineNumber: 3, text: '  return base + bonus;', change: 'context' },
      ];
      const file = makeFile({
        id: 'f-score',
        path: 'src/scoring/score.ts',
        additions: 2,
        deletions: 1,
        lines,
      });

      const risksByLine = new Map<number, AssumptionItem[]>([
        [
          2,
          [
            {
              id: 'r1',
              statement: 'n is finite',
              category: 'state',
              severity: 'high',
              ifViolated: 'NaN',
              guardOrMitigation: 'Check Number.isFinite',
              status: 'flagged',
            },
          ],
        ],
      ]);
      const qasByLine = new Map<number, QAItem[]>([
        [
          3,
          [
            {
              id: 'q1',
              question: 'Why threshold 10?',
              askedBy: 'Reviewer',
              role: 'reviewer',
              status: 'unanswered',
              tags: [],
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        ],
      ]);

      const hunks = extractFileHunks(file, file.lines, risksByLine, qasByLine);
      expect(hunks).toHaveLength(1);
      const hunk = hunks[0];
      expect(hunk.hunkIndex).toBe(0);
      expect(hunk.additions).toBe(2);
      expect(hunk.deletions).toBe(1);
      expect(hunk.riskCount).toBe(1);
      expect(hunk.noteCount).toBe(1);
      expect(hunk.symbolContext).toBe('function computeScore');
      expect(hunk.startLine).toBe(1);
      expect(hunk.endLine).toBe(4);

      const payload = buildHunkAskAiPayload(file, hunk);
      expect(payload.contextLabel).toBe('score.ts:L1-4 (function computeScore)');
      expect(payload.prompt).toContain('`src/scoring/score.ts`');
      expect(payload.prompt).toContain('L1-L4');
      expect(payload.prompt).toContain('`function computeScore`');
      expect(payload.prompt).toContain('+2/-1');
      expect(payload.prompt).toContain('```diff');
      expect(payload.prompt).toContain('-  const base = n * 2;');
      expect(payload.prompt).toContain('+  const base = Math.max(0, n * 2);');
    });
  });
});
