import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseUnifiedDiff } from '@shared/diffParser';
import type { ReviewSummaryJson } from '@shared/reviewSummary';
import type { ReviewFeedbackPatch } from '@shared/schema';
import { autoDraftBundle } from '../cli/enrichment';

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

const SAMPLE_DIFF = [
  'diff --git a/src/cache/store.ts b/src/cache/store.ts',
  '--- a/src/cache/store.ts',
  '+++ b/src/cache/store.ts',
  '@@ -1,4 +1,7 @@ export function getEntry(key: string) {',
  ' export function getEntry(key: string) {',
  '+  if (!key) return undefined;',
  '+  const item = (globalThis as any).__cache?.[key];',
  '+  return item;',
  ' }',
  'diff --git a/tests/store.test.ts b/tests/store.test.ts',
  '--- a/tests/store.test.ts',
  '+++ b/tests/store.test.ts',
  '@@ -1,2 +1,4 @@',
  ' import { getEntry } from "../src/cache/store";',
  '+expect(getEntry("")).toBeUndefined();',
  '+expect(getEntry("k")).toBeUndefined();',
].join('\n');

describe('cli/code-clarity Cycle 2 summary & structured JSON error paths', () => {
  let tmpDir: string;
  let bundlePath: string;
  let reviewPatchPath: string;
  let malformedReviewPath: string;
  let firstFileId: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-cycle2-cli-'));
    bundlePath = path.join(tmpDir, 'sample.clarity.json');
    reviewPatchPath = path.join(tmpDir, 'feedback.review.json');
    malformedReviewPath = path.join(tmpDir, 'malformed.review.json');

    const doc = autoDraftBundle(
      parseUnifiedDiff(SAMPLE_DIFF, {
        title: 'Cache Store Guard',
        changelistId: 'CL #909',
        branchOrStream: 'main',
      })
    );
    firstFileId = doc.files[0].id;
    await fs.writeFile(bundlePath, JSON.stringify(doc, null, 2), 'utf-8');

    const reviewPatch: ReviewFeedbackPatch = {
      schemaVersion: '1.0',
      kind: 'review-feedback',
      documentId: doc.id,
      changelistId: doc.vcs.changelistId,
      reviewer: 'alex',
      createdAt: '2026-01-02T00:00:00.000Z',
      verdict: 'needs-changes',
      reviewerNotes: 'Please avoid globalThis as any and add TTL bounds.',
      checkedFileIds: [firstFileId],
      checkedConceptIds: [],
      qa: [
        {
          id: 'qa-reviewer-added-1',
          question: 'Should cache keys be normalized to lowercase?',
          askedBy: 'alex',
          role: 'reviewer',
          status: 'unanswered',
          tags: ['cache'],
          createdAt: '2026-01-02T00:00:00.000Z',
        },
      ],
    };
    await fs.writeFile(reviewPatchPath, JSON.stringify(reviewPatch, null, 2), 'utf-8');
    await fs.writeFile(malformedReviewPath, '{ not valid json', 'utf-8');
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('summary --help exits 0 and documents --format, --review, --out, and --json', async () => {
    const res = await runCli(['summary', '--help']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('--format');
    expect(res.stdout).toContain('--review');
    expect(res.stdout).toContain('--out');
    expect(res.stdout).toContain('--json');
  });

  it('summary supports --format pr, swarm, slack, and json with accurate output', async () => {
    const prRes = await runCli(['summary', bundlePath, '--format', 'pr']);
    expect(prRes.code).toBe(0);
    expect(prRes.stdout).toContain('### 💬 Commented — `CL #909`: Cache Store Guard');
    expect(prRes.stdout).toContain('#### Review Checklist (0/2 files');

    const swarmRes = await runCli(['summary', bundlePath, '--format', 'swarm']);
    expect(swarmRes.code).toBe(0);
    expect(swarmRes.stdout).toContain('[COMMENT] Code Clarity Review — CL #909: Cache Store Guard');
    expect(swarmRes.stdout).toContain('Files Reviewed (0/2):');

    const slackRes = await runCli(['summary', bundlePath, '--format', 'slack']);
    expect(slackRes.code).toBe(0);
    expect(slackRes.stdout).toContain(':speech_balloon: *Commented* — `CL #909` *Cache Store Guard*');
    expect(slackRes.stdout).toContain('*Verified Coverage:* 0/2 files');

    const jsonRes = await runCli(['summary', bundlePath, '--format', 'json']);
    expect(jsonRes.code).toBe(0);
    const parsed = JSON.parse(jsonRes.stdout) as ReviewSummaryJson;
    expect(parsed.schemaVersion).toBe('1.0');
    expect(parsed.kind).toBe('review-summary');
    expect(parsed.title).toBe('Cache Store Guard');
    expect(parsed.verdict).toBe('comment');
    expect(parsed.coverage.filesTotal).toBe(2);
    expect(parsed.formattedMarkdown).toContain('Cache Store Guard');
  });

  it('summary merges --review patch, supports --verdict override, and writes cleanly with -o', async () => {
    const mergedRes = await runCli([
      'summary',
      bundlePath,
      '--review',
      reviewPatchPath,
      '--format',
      'json',
    ]);
    expect(mergedRes.code).toBe(0);
    const mergedJson = JSON.parse(mergedRes.stdout) as ReviewSummaryJson;
    expect(mergedJson.verdict).toBe('needs-changes');
    expect(mergedJson.coverage.filesChecked).toBe(1);
    expect(mergedJson.coverage.filesTotal).toBe(2);
    expect(mergedJson.reviewerNotes).toBe(
      'Please avoid globalThis as any and add TTL bounds.'
    );
    // Original seeded Q&A (1) + reviewer-added Q&A (1) = 2 open Q&A items
    expect(mergedJson.qa.total).toBeGreaterThanOrEqual(2);
    expect(mergedJson.formattedMarkdown).toContain(
      'Should cache keys be normalized to lowercase?'
    );

    // Override verdict via --verdict and write to file via -o
    const outPath = path.join(tmpDir, 'out', 'review-summary.md');
    const overrideRes = await runCli([
      'summary',
      bundlePath,
      '--review',
      reviewPatchPath,
      '--verdict',
      'approve',
      '--format',
      'pr',
      '-o',
      outPath,
    ]);
    expect(overrideRes.code).toBe(0);
    expect(overrideRes.stdout).toContain(outPath);

    const written = await fs.readFile(outPath, 'utf-8');
    expect(written).toContain('### ✅ Approved — `CL #909`: Cache Store Guard');
    expect(written).toContain('Please avoid globalThis as any and add TTL bounds.');
    expect(written).toContain('Should cache keys be normalized to lowercase?');
  });

  it('emits structured JSON errors with exit code 1 across validate, auto-draft, and summary error paths', async () => {
    const cases: Array<{ name: string; args: string[] }> = [
      { name: 'validate missing positional', args: ['validate', '--json'] },
      { name: 'auto-draft missing positional', args: ['auto-draft', '--json'] },
      { name: 'summary missing positional', args: ['summary', '--json'] },
      {
        name: 'summary invalid format',
        args: ['summary', bundlePath, '--format', 'invalid', '--json'],
      },
      {
        name: 'summary malformed review json',
        args: ['summary', bundlePath, '--review', malformedReviewPath, '--json'],
      },
    ];

    for (const tc of cases) {
      const res = await runCli(tc.args);
      expect(res.code, tc.name).toBe(1);
      const parsed = JSON.parse(res.stdout) as {
        valid: boolean;
        errors: string[];
      };
      expect(parsed.valid, tc.name).toBe(false);
      expect(Array.isArray(parsed.errors), tc.name).toBe(true);
      expect(parsed.errors.length, tc.name).toBeGreaterThan(0);
    }
  });
});
