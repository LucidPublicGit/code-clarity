import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseUnifiedDiff } from '@shared/diffParser';
import {
  buildCrossFileImpactGraph,
  findRelatedChangedFiles,
} from '@shared/reviewGuidance';
import {
  buildReviewSummaryJson,
  evaluateMergeReadiness,
  formatReviewSummary,
  type MergeReadinessResult,
  type ReviewSummaryJson,
} from '@shared/reviewSummary';
import { createReviewFeedbackPatch } from '@shared/revisionPatch';
import type {
  ClarityDocument,
  CodeFile,
  FileReviewStatus,
  ReviewFeedbackPatch,
} from '@shared/schema';
import { validateReviewFeedbackPatch } from '@shared/validate';

const execFileAsync = promisify(execFile);
const BIN_PATH = path.resolve(process.cwd(), 'cli/bin.mjs');

async function runCli(
  args: string[]
): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [BIN_PATH, ...args], {
      cwd: process.cwd(),
      timeout: 15000,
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

function makeFile(overrides: Partial<CodeFile> & { id: string; path: string }): CodeFile {
  return {
    language: 'typescript',
    status: 'modified',
    additions: 5,
    deletions: 1,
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
    id: 'doc-cycle3-test',
    title: 'Cycle 3 Readiness & Triage Test',
    summary: 'Synthetic bundle for Cycle 3 shared & CLI verification.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'tester',
    vcs: {
      type: 'git',
      changelistId: 'PR #303',
      branchOrStream: 'feat/cycle3',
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

describe('AC-1: Relative import resolution & buildCrossFileImpactGraph', () => {
  it('resolves ./ and ../ relative imports against sourceDir without cross-directory collisions', () => {
    const fooA = makeFile({
      id: 'f-a-foo',
      path: 'src/a/foo.ts',
      category: 'core',
      lines: [
        { lineNumber: 1, text: "import type { User } from './types';", change: 'added' },
        { lineNumber: 2, text: "import { helper } from './dir';", change: 'added' },
      ],
    });
    const typesA = makeFile({
      id: 'f-a-types',
      path: 'src/a/types.ts',
      category: 'wiring',
    });
    const typesB = makeFile({
      id: 'f-b-types',
      path: 'src/b/types.ts',
      category: 'wiring',
    });
    const dirIndexA = makeFile({
      id: 'f-a-dir-index',
      path: 'src/a/dir/index.ts',
      category: 'wiring',
    });
    const dirIndexB = makeFile({
      id: 'f-b-dir-index',
      path: 'src/b/dir/index.ts',
      category: 'wiring',
    });
    const nestedBar = makeFile({
      id: 'f-a-sub-bar',
      path: 'src/a/sub/bar.ts',
      category: 'core',
      lines: [
        { lineNumber: 1, text: "import { x } from '../types.js';", change: 'added' },
        { lineNumber: 2, text: "import { y } from '../dir';", change: 'added' },
        { lineNumber: 3, text: "import { z } from '../../../../../outside';", change: 'added' },
      ],
    });

    const doc = makeDoc({
      files: [fooA, typesA, typesB, dirIndexA, dirIndexB, nestedBar],
    });

    const relatedToFooA = findRelatedChangedFiles(doc, 'f-a-foo', 10);
    const importsForFooA = relatedToFooA
      .filter((r) => r.relation === 'imports')
      .map((r) => r.file.id);
    expect(importsForFooA).toContain('f-a-types');
    expect(importsForFooA).toContain('f-a-dir-index');
    expect(importsForFooA).not.toContain('f-b-types');
    expect(importsForFooA).not.toContain('f-b-dir-index');

    const relatedToNestedBar = findRelatedChangedFiles(doc, 'f-a-sub-bar', 10);
    const importsForNestedBar = relatedToNestedBar
      .filter((r) => r.relation === 'imports')
      .map((r) => r.file.id);
    expect(importsForNestedBar).toContain('f-a-types');
    expect(importsForNestedBar).toContain('f-a-dir-index');
    expect(importsForNestedBar).not.toContain('f-b-types');
    expect(importsForNestedBar).not.toContain('f-b-dir-index');
  });

  it('preserves non-relative bare and Python dotted import matching', () => {
    const pyMain = makeFile({
      id: 'f-py-main',
      path: 'app/main.py',
      language: 'python',
      category: 'core',
      lines: [{ lineNumber: 1, text: 'from pkg.sub.metrics import record_event', change: 'added' }],
    });
    const pyMetrics = makeFile({
      id: 'f-py-metrics',
      path: 'pkg/sub/metrics.py',
      language: 'python',
      category: 'wiring',
    });

    const doc = makeDoc({ files: [pyMain, pyMetrics] });
    const related = findRelatedChangedFiles(doc, 'f-py-main', 5);
    expect(related).toHaveLength(1);
    expect(related[0].file.id).toBe('f-py-metrics');
    expect(related[0].relation).toBe('imports');
  });

  it('buildCrossFileImpactGraph groups nodes by architectural layer with deduplicated deterministic edges', () => {
    const coreFile = makeFile({
      id: 'f-core',
      path: 'src/core/engine.ts',
      category: 'core',
      additions: 20,
      deletions: 4,
      lines: [{ lineNumber: 1, text: "import { cfg } from '../config/flags';", change: 'added' }],
    });
    const wiringFile = makeFile({
      id: 'f-wiring',
      path: 'src/index.ts',
      category: 'wiring',
      additions: 4,
      deletions: 0,
      lines: [{ lineNumber: 1, text: "import { run } from './core/engine';", change: 'added' }],
    });
    const configFile = makeFile({
      id: 'f-config',
      path: 'src/config/flags.ts',
      category: 'config',
      additions: 2,
      deletions: 0,
    });
    const testFile = makeFile({
      id: 'f-test',
      path: 'tests/engine.test.ts',
      category: 'test',
      additions: 15,
      deletions: 0,
    });

    const doc = makeDoc({
      files: [testFile, configFile, wiringFile, coreFile],
      assumptions: [
        {
          id: 'asm-core-1',
          statement: 'Engine lock is non-reentrant',
          category: 'threading',
          severity: 'high',
          ifViolated: 'Deadlock',
          guardOrMitigation: 'Assert owner thread',
          status: 'flagged',
          anchor: { fileId: 'f-core', startLine: 1, label: 'engine.ts:1' },
        },
      ],
    });

    const graph1 = buildCrossFileImpactGraph(doc);
    const graph2 = buildCrossFileImpactGraph(doc);
    expect(graph1).toEqual(graph2);

    expect(graph1.nodes.map((n) => n.layer)).toEqual(['core', 'wiring', 'config', 'test']);
    expect(graph1.layers.core.map((n) => n.fileId)).toEqual(['f-core']);
    expect(graph1.layers.wiring.map((n) => n.fileId)).toEqual(['f-wiring']);
    expect(graph1.layers.config.map((n) => n.fileId)).toEqual(['f-config']);
    expect(graph1.layers.test.map((n) => n.fileId)).toEqual(['f-test']);
    expect(graph1.layers.core[0].criticalRiskCount).toBe(1);

    // Each undirected pair appears at most once
    const pairKeys = graph1.edges.map((e) => `${e.sourceId}::${e.targetId}`);
    expect(new Set(pairKeys).size).toBe(pairKeys.length);
    expect(
      graph1.edges.some(
        (e) =>
          (e.sourceId === 'f-core' && e.targetId === 'f-test') ||
          (e.sourceId === 'f-test' && e.targetId === 'f-core')
      )
    ).toBe(true);
  });
});

describe('AC-2: Per-file review triage schema, validation, and patch creation', () => {
  const sampleDoc = makeDoc({
    files: [
      makeFile({ id: 'f-1', path: 'src/a.ts', category: 'core' }),
      makeFile({ id: 'f-2', path: 'src/b.ts', category: 'wiring' }),
    ],
  });

  it('supports FileReviewStatus values and validates legacy & triage patches', () => {
    const statuses: FileReviewStatus[] = ['unreviewed', 'reviewed', 'needs-followup'];
    expect(statuses).toHaveLength(3);

    const legacyPatch: ReviewFeedbackPatch = {
      schemaVersion: '1.0',
      kind: 'review-feedback',
      documentId: sampleDoc.id,
      changelistId: sampleDoc.vcs.changelistId,
      reviewer: 'sam',
      createdAt: '2026-01-01T00:00:00.000Z',
      verdict: 'approve',
      reviewerNotes: '',
      checkedFileIds: ['f-1'],
      checkedConceptIds: [],
      qa: [],
    };
    expect(validateReviewFeedbackPatch(legacyPatch).valid).toBe(true);

    const triagePatch: ReviewFeedbackPatch = {
      ...legacyPatch,
      needsFollowUpFileIds: ['f-2'],
    };
    expect(validateReviewFeedbackPatch(triagePatch).valid).toBe(true);

    const invalidPatch = {
      ...legacyPatch,
      needsFollowUpFileIds: [123],
    };
    const invalidRes = validateReviewFeedbackPatch(invalidPatch);
    expect(invalidRes.valid).toBe(false);
    expect(invalidRes.errors.some((e) => e.includes('needsFollowUpFileIds'))).toBe(true);
  });

  it('createReviewFeedbackPatch deduplicates needsFollowUpFileIds, excludes checkedFileIds, and omits when empty', () => {
    const withFollowUp = createReviewFeedbackPatch({
      document: sampleDoc,
      reviewer: 'alex',
      verdict: 'comment',
      checkedFileIds: ['f-1'],
      needsFollowUpFileIds: ['f-1', 'f-2', 'f-2'],
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(withFollowUp.checkedFileIds).toEqual(['f-1']);
    expect(withFollowUp.needsFollowUpFileIds).toEqual(['f-2']);

    const withoutFollowUp = createReviewFeedbackPatch({
      document: sampleDoc,
      reviewer: 'alex',
      verdict: 'approve',
      checkedFileIds: ['f-1', 'f-2'],
      needsFollowUpFileIds: ['f-1'],
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(withoutFollowUp.needsFollowUpFileIds).toBeUndefined();
  });
});

describe('AC-3: Merge-readiness gate engine & summary triage formatting', () => {
  const file1 = makeFile({ id: 'f-1', path: 'src/auth.ts', category: 'core' });
  const file2 = makeFile({ id: 'f-2', path: 'tests/auth.test.ts', category: 'test' });
  const docWithIssues = makeDoc({
    files: [file1, file2],
    assumptions: [
      {
        id: 'asm-crit-1',
        statement: 'Token signature must be verified before decoding claims.',
        category: 'security',
        severity: 'high',
        ifViolated: 'Forged JWT accepted.',
        guardOrMitigation: 'Verify HMAC before parse.',
        status: 'unverified',
      },
      {
        id: 'asm-verified',
        statement: 'Expiry is checked in UTC.',
        category: 'security',
        severity: 'high',
        ifViolated: 'Clock skew.',
        guardOrMitigation: 'Use Date.now().',
        status: 'verified',
      },
    ],
    qa: [
      {
        id: 'qa-1',
        question: 'Should refresh tokens rotate?',
        askedBy: 'reviewer',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['auth'],
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    verification: {
      summary: 'CI suite',
      cases: [
        { id: 'v-pass', name: 'unit tests', kind: 'automated', status: 'pass', result: 'ok' },
        { id: 'v-fail', name: 'fuzz auth', kind: 'automated', status: 'fail', result: 'timeout' },
      ],
    },
  });

  it('surfaces needsFollowUpFileIds in summary JSON and Markdown/Swarm/Slack outputs', () => {
    const base = {
      doc: docWithIssues,
      checkedFileIds: new Set(['f-1']),
      checkedConceptIds: new Set<string>(),
      needsFollowUpFileIds: ['f-2'],
      reviewerNotes: 'Please add edge case test.',
      verdict: 'comment' as const,
    };

    const json = buildReviewSummaryJson(base);
    expect(json.filesNeedsFollowUp).toBe(1);
    expect(json.needsFollowUpFileIds).toEqual(['f-2']);

    const prMd = formatReviewSummary({ ...base, format: 'pr' });
    const swarm = formatReviewSummary({ ...base, format: 'swarm' });
    const slack = formatReviewSummary({ ...base, format: 'slack' });

    expect(prMd).toContain('Files Needing Follow-Up (1)');
    expect(prMd).toContain('tests/auth.test.ts');
    expect(swarm).toContain('Files Needing Follow-Up (1):');
    expect(swarm).toContain('tests/auth.test.ts');
    expect(slack).toContain('*Files Needing Follow-Up (1):*');
    expect(slack).toContain('tests/auth.test.ts');
  });

  it('evaluateMergeReadiness detects all 5 blocker categories and clears when satisfied', () => {
    const blocked = evaluateMergeReadiness(docWithIssues, {
      checkedFileIds: ['f-1'],
      needsFollowUpFileIds: ['f-2'],
      verdict: 'needs-changes',
      maxOpenCritical: 0,
      requireAllReviewed: true,
    });

    expect(blocked.ready).toBe(false);
    expect(blocked.blockers.map((b) => b.kind)).toEqual([
      'open-critical-risks',
      'needs-followup-files',
      'unreviewed-files',
      'verdict-needs-changes',
      'failed-verification',
    ]);
    expect(blocked.metrics).toEqual({
      filesReviewed: 1,
      filesNeedsFollowUp: 1,
      filesTotal: 2,
      openCriticalRisks: 1,
      failedVerifications: 1,
      openQuestions: 1,
      verdict: 'needs-changes',
    });

    const relaxed = evaluateMergeReadiness(docWithIssues, {
      checkedFileIds: ['f-1', 'f-2'],
      needsFollowUpFileIds: [],
      verdict: 'approve',
      maxOpenCritical: 1,
      requireAllReviewed: true,
      failOnFailedVerification: false,
    });
    expect(relaxed.ready).toBe(true);
    expect(relaxed.blockers).toEqual([]);
  });
});

describe('AC-4: CLI summary --json envelope & clarity check subcommand', () => {
  let tmpDir: string;
  let cleanBundlePath: string;
  let riskyBundlePath: string;
  let readyReviewPath: string;
  let blockedReviewPath: string;
  let legacyReviewPath: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-cycle3-cli-'));
    cleanBundlePath = path.join(tmpDir, 'clean.clarity.json');
    riskyBundlePath = path.join(tmpDir, 'risky.clarity.json');
    readyReviewPath = path.join(tmpDir, 'ready.review.json');
    blockedReviewPath = path.join(tmpDir, 'blocked.review.json');
    legacyReviewPath = path.join(tmpDir, 'legacy.review.json');

    const diff = [
      'diff --git a/src/math.ts b/src/math.ts',
      '--- a/src/math.ts',
      '+++ b/src/math.ts',
      '@@ -1,2 +1,3 @@',
      ' export function add(a: number, b: number) {',
      '+  return a + b;',
      ' }',
      'diff --git a/tests/math.test.ts b/tests/math.test.ts',
      '--- a/tests/math.test.ts',
      '+++ b/tests/math.test.ts',
      '@@ -1,2 +1,3 @@',
      ' import { add } from "../src/math";',
      '+expect(add(1, 2)).toBe(3);',
    ].join('\n');

    const cleanDoc = parseUnifiedDiff(diff, {
      title: 'Add Helper',
      changelistId: 'CL #301',
    });
    await fs.writeFile(cleanBundlePath, JSON.stringify(cleanDoc, null, 2), 'utf-8');

    const riskyDoc: ClarityDocument = {
      ...cleanDoc,
      id: 'doc-risky-301',
      assumptions: [
        {
          id: 'asm-high-1',
          statement: 'Inputs are finite numbers.',
          category: 'state',
          severity: 'high',
          ifViolated: 'NaN propagation.',
          guardOrMitigation: 'Check Number.isFinite.',
          status: 'flagged',
        },
      ],
    };
    await fs.writeFile(riskyBundlePath, JSON.stringify(riskyDoc, null, 2), 'utf-8');

    const fileIds = cleanDoc.files.map((f) => f.id);

    const readyReview: ReviewFeedbackPatch = {
      schemaVersion: '1.0',
      kind: 'review-feedback',
      documentId: cleanDoc.id,
      changelistId: cleanDoc.vcs.changelistId,
      reviewer: 'jordan',
      createdAt: '2026-01-03T00:00:00.000Z',
      verdict: 'approve',
      reviewerNotes: 'Clean and verified.',
      checkedFileIds: fileIds,
      checkedConceptIds: [],
      qa: [],
    };
    await fs.writeFile(readyReviewPath, JSON.stringify(readyReview, null, 2), 'utf-8');

    const blockedReview: ReviewFeedbackPatch = {
      ...readyReview,
      verdict: 'needs-changes',
      checkedFileIds: [fileIds[0]],
      needsFollowUpFileIds: [fileIds[1]],
    };
    await fs.writeFile(blockedReviewPath, JSON.stringify(blockedReview, null, 2), 'utf-8');

    // Legacy .review.json explicitly omits needsFollowUpFileIds
    const legacyReview = { ...readyReview };
    delete (legacyReview as Partial<ReviewFeedbackPatch>).needsFollowUpFileIds;
    await fs.writeFile(legacyReviewPath, JSON.stringify(legacyReview, null, 2), 'utf-8');
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('summary --json --format pr|swarm|slack without -o emits a consistent JSON envelope', async () => {
    for (const fmt of ['pr', 'swarm', 'slack'] as const) {
      const res = await runCli([
        'summary',
        cleanBundlePath,
        '--review',
        blockedReviewPath,
        '--format',
        fmt,
        '--json',
      ]);
      expect(res.code, fmt).toBe(0);
      const parsed = JSON.parse(res.stdout) as {
        valid: boolean;
        format: string;
        verdict: string;
        content: string;
        summary: ReviewSummaryJson;
      };
      expect(parsed.valid, fmt).toBe(true);
      expect(parsed.format, fmt).toBe(fmt);
      expect(parsed.verdict, fmt).toBe('needs-changes');
      expect(typeof parsed.content, fmt).toBe('string');
      expect(parsed.content, fmt).toContain('Files Needing Follow-Up (1)');
      expect(parsed.summary.kind, fmt).toBe('review-summary');
      expect(parsed.summary.filesNeedsFollowUp, fmt).toBe(1);
    }
  });

  it('check --help exits 0 and documents options', async () => {
    const res = await runCli(['check', '--help']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('--review');
    expect(res.stdout).toContain('--max-open-critical');
    expect(res.stdout).toContain('--require-all-reviewed');
    expect(res.stdout).toContain('--json');
  });

  it('check exits 0 when ready (with legacy review patch) and exits 1 when blocked', async () => {
    const okRes = await runCli([
      'check',
      cleanBundlePath,
      '--review',
      legacyReviewPath,
      '--require-all-reviewed',
      '--json',
    ]);
    expect(okRes.code).toBe(0);
    const okJson = JSON.parse(okRes.stdout) as MergeReadinessResult & {
      valid: boolean;
      file: string;
      reviewFile?: string;
    };
    expect(okJson.valid).toBe(true);
    expect(okJson.ready).toBe(true);
    expect(okJson.blockers).toEqual([]);
    expect(okJson.file).toBe(cleanBundlePath);
    expect(okJson.reviewFile).toBe(legacyReviewPath);

    const blockedRes = await runCli([
      'check',
      riskyBundlePath,
      '--review',
      blockedReviewPath,
      '--require-all-reviewed',
      '--json',
    ]);
    expect(blockedRes.code).toBe(1);
    const blockedJson = JSON.parse(blockedRes.stdout) as MergeReadinessResult & {
      valid: boolean;
    };
    expect(blockedJson.valid).toBe(true);
    expect(blockedJson.ready).toBe(false);
    expect(blockedJson.blockers.map((b) => b.kind)).toEqual([
      'open-critical-risks',
      'needs-followup-files',
      'unreviewed-files',
      'verdict-needs-changes',
    ]);

    // Allowing 1 open critical risk on risky bundle without review passes
    const allowedRiskRes = await runCli([
      'check',
      riskyBundlePath,
      '--max-open-critical',
      '1',
    ]);
    expect(allowedRiskRes.code).toBe(0);
    expect(allowedRiskRes.stdout).toContain('READY:');
  });

  it('check rejects invalid --max-open-critical and missing --review cleanly with exit 1', async () => {
    for (const badVal of ['-1', 'abc', '1.5']) {
      const res = await runCli([
        'check',
        cleanBundlePath,
        '--max-open-critical',
        badVal,
        '--json',
      ]);
      expect(res.code, badVal).toBe(1);
      const parsed = JSON.parse(res.stdout) as { valid: boolean; errors: string[] };
      expect(parsed.valid, badVal).toBe(false);
      expect(parsed.errors[0], badVal).toContain('max-open-critical');
    }

    const missingReviewRes = await runCli([
      'check',
      cleanBundlePath,
      '--review',
      path.join(tmpDir, 'does-not-exist.review.json'),
      '--json',
    ]);
    expect(missingReviewRes.code).toBe(1);
    const parsedMissing = JSON.parse(missingReviewRes.stdout) as {
      valid: boolean;
      errors: string[];
    };
    expect(parsedMissing.valid).toBe(false);
    expect(parsedMissing.errors[0]).toContain('Failed to read review feedback file');
  });
});
