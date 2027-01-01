import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseUnifiedDiff } from '@shared/diffParser';
import { validateClarityDocument } from '@shared/validate';
import {
  autoDraftBundle,
  formatBundleDigest,
  mergeEnrichmentPatch,
} from '../cli/enrichment';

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
  'diff --git a/src/net/sync.ts b/src/net/sync.ts',
  '--- a/src/net/sync.ts',
  '+++ b/src/net/sync.ts',
  '@@ -10,5 +10,9 @@ export async function syncState(url: string) {',
  ' export async function syncState(url: string) {',
  '+  const payload = (await fetch(url)) as any;',
  '+  const parsed = await Promise.resolve(payload);',
  '+  return parsed;',
  ' }',
  'diff --git a/src/net/types.h b/src/net/types.h',
  '--- a/src/net/types.h',
  '+++ b/src/net/types.h',
  '@@ -1,2 +1,3 @@',
  ' #pragma once',
  '+struct SyncPacket { int seq; };',
  ' ',
].join('\n');

const DELETED_ONLY_DIFF = [
  'diff --git a/src/legacy/Removed.cpp b/src/legacy/Removed.cpp',
  'deleted file mode 100644',
  '--- a/src/legacy/Removed.cpp',
  '+++ /dev/null',
  '@@ -1,2 +0,0 @@',
  '-void OldEntry() {}',
  '-void OldExit() {}',
].join('\n');

describe('cli/enrichment', () => {
  it('autoDraftBundle populates changeMap, heuristic assumptions, traces, and slides and validates cleanly', () => {
    const base = parseUnifiedDiff(SAMPLE_DIFF);
    const drafted = autoDraftBundle(base);

    expect(drafted.changeMap).toBeDefined();
    expect(drafted.changeMap?.boundaries.length).toBeGreaterThan(0);
    // Triggers static-check assumptions for `as any`, `fetch(`, and `async`/`Promise`
    expect(drafted.assumptions?.length).toBeGreaterThanOrEqual(3);
    expect(drafted.traces[0]?.id).toBe('trace-auto-draft');
    expect(drafted.traces[0]?.steps.length).toBeGreaterThan(0);
    expect(drafted.presentation?.length).toBeGreaterThan(0);

    const validation = validateClarityDocument(drafted);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);
  });

  it('autoDraftBundle handles deleted-file diffs with startLine >= 1 and passes validateClarityDocument', () => {
    const base = parseUnifiedDiff(DELETED_ONLY_DIFF);
    const drafted = autoDraftBundle(base);

    expect(drafted.traces.length).toBeGreaterThan(0);
    for (const trace of drafted.traces) {
      for (const step of trace.steps) {
        expect(step.startLine).toBeGreaterThanOrEqual(1);
        expect(step.endLine).toBeGreaterThanOrEqual(step.startLine);
      }
    }

    const validation = validateClarityDocument(drafted);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);
  });

  it('formatBundleDigest produces a compact digest containing fileIds, bounds, and hunks', () => {
    const base = parseUnifiedDiff(SAMPLE_DIFF, { title: 'Sync Cleanup', changelistId: 'CL #77' });
    const digest = formatBundleDigest(base);

    expect(digest).toContain('CL: CL #77 (git) | Sync Cleanup');
    expect(digest).toContain('FILES & CHANGED HUNKS');
    expect(digest).toContain('file-src-net-sync-ts | src/net/sync.ts');
    expect(digest).toContain('bounds L10..L14');
    expect(digest).toContain('syncState');
  });

  it('mergeEnrichmentPatch replaces arrays in default mode and clamps out-of-range lines on traces, callStack, annotations, qa, and assumptions', () => {
    const base = autoDraftBundle(parseUnifiedDiff(SAMPLE_DIFF));
    const syncFileId = base.files[0].id;

    const merged = mergeEnrichmentPatch(base, {
      title: 'Enriched Sync Patch',
      traces: [
        {
          id: 'trace-custom',
          title: 'Custom Flow',
          badge: 'Happy Path',
          description: 'Tests line clamping.',
          steps: [
            {
              id: 's1',
              title: 'Out of bounds step',
              phase: 'Entry',
              fileId: syncFileId,
              startLine: 1, // below file min line 10
              endLine: 999, // above file max line 14
              narrative: 'Calls syncState.',
              whyThisMatters: 'Checks bounds clamping.',
              callStack: [
                { fn: 'syncState', fileId: syncFileId, fileName: 'sync.ts', line: 500 },
              ],
              watches: [],
              inlineAnnotations: [{ line: 2, label: 'too low', tone: 'info' }],
            },
          ],
        },
      ],
      qa: [
        {
          id: 'qa-clamped',
          question: 'Are anchor lines clamped?',
          anchor: {
            fileId: syncFileId,
            startLine: 999,
            endLine: 5,
            label: 'sync.ts:999',
          },
        },
      ],
      assumptions: [
        {
          id: 'asm-clamped',
          statement: 'Payload shape is validated before use.',
          category: 'security',
          severity: 'high',
          ifViolated: 'Runtime crash.',
          guardOrMitigation: 'Parse with schema validator.',
          status: 'flagged',
          anchor: {
            fileId: syncFileId,
            startLine: 1,
            endLine: 888,
            label: 'sync.ts:1',
          },
        },
      ],
    });

    expect(merged.title).toBe('Enriched Sync Patch');
    expect(merged.traces).toHaveLength(1);
    const step = merged.traces[0].steps[0];
    expect(step.startLine).toBe(10);
    expect(step.endLine).toBe(14);
    expect(step.callStack[0].line).toBe(14);
    expect(step.inlineAnnotations?.[0].line).toBe(10);

    // QA anchor clamped to [10, 14] and startLine <= endLine
    expect(merged.qa).toHaveLength(1);
    expect(merged.qa[0].anchor?.startLine).toBe(14);
    expect(merged.qa[0].anchor?.endLine).toBe(14);

    // Assumption anchor clamped to [10, 14]
    expect(merged.assumptions).toHaveLength(1);
    expect(merged.assumptions?.[0].anchor?.startLine).toBe(10);
    expect(merged.assumptions?.[0].anchor?.endLine).toBe(14);

    const validation = validateClarityDocument(merged);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);
  });

  it('mergeEnrichmentPatch in append mode merges by id without dropping existing entries', () => {
    const base = autoDraftBundle(parseUnifiedDiff(SAMPLE_DIFF));
    const origQaCount = base.qa.length;
    const origTraceCount = base.traces.length;

    const merged = mergeEnrichmentPatch(
      base,
      {
        qa: [
          {
            id: base.qa[0].id,
            question: 'Updated existing QA question?',
            answer: 'Updated answer.',
          },
          {
            question: 'Brand new appended QA without explicit id?',
          },
        ],
        traces: [
          {
            id: 'trace-edge-appended',
            title: 'Edge Trace',
            badge: 'Edge Case',
            description: 'Appended trace.',
            steps: [
              {
                id: 'edge-1',
                title: 'Failure path',
                phase: 'Fallback',
                fileId: base.files[0].id,
                startLine: 11,
                endLine: 12,
                narrative: 'Handles fetch failure.',
                whyThisMatters: 'Avoids unhandled rejection.',
                callStack: [
                  { fn: 'syncState', fileId: base.files[0].id, fileName: 'sync.ts', line: 11 },
                ],
                watches: [],
              },
            ],
          },
        ],
      },
      { mode: 'append' }
    );

    expect(merged.qa).toHaveLength(origQaCount + 1);
    expect(merged.qa[0].question).toBe('Updated existing QA question?');
    expect(merged.qa[0].answer).toBe('Updated answer.');
    expect(merged.qa[origQaCount].id).toMatch(/^qa-/);

    expect(merged.traces).toHaveLength(origTraceCount + 1);
    expect(merged.traces.map((t) => t.id)).toContain('trace-edge-appended');
    expect(validateClarityDocument(merged).valid).toBe(true);
  });
});

describe('cli/code-clarity subprocess flags & commands', () => {
  let tmpDir: string;
  let validFile: string;
  let invalidFile: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-cli-test-'));
    validFile = path.join(tmpDir, 'valid.clarity.json');
    invalidFile = path.join(tmpDir, 'invalid.clarity.json');

    const validDoc = autoDraftBundle(parseUnifiedDiff(SAMPLE_DIFF));
    await fs.writeFile(validFile, JSON.stringify(validDoc, null, 2), 'utf-8');
    await fs.writeFile(invalidFile, JSON.stringify({ schemaVersion: '1.0', title: '' }), 'utf-8');
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('prints top-level and subcommand help cleanly', async () => {
    const topHelp = await runCli(['--help']);
    expect(topHelp.code).toBe(0);
    expect(topHelp.stdout).toContain('Code Clarity CLI');
    expect(topHelp.stdout).toContain('from-git');

    const gitHelp = await runCli(['from-git', '--help']);
    expect(gitHelp.code).toBe(0);
    expect(gitHelp.stdout).toContain('code-clarity from-git');
  });

  it('runs validate --json on valid and invalid temp files with accurate exit codes', async () => {
    const okRes = await runCli(['validate', '--json', validFile]);
    expect(okRes.code).toBe(0);
    const okJson = JSON.parse(okRes.stdout) as { valid: boolean; errors: string[] };
    expect(okJson.valid).toBe(true);
    expect(okJson.errors).toEqual([]);

    const badRes = await runCli(['validate', '--json', invalidFile]);
    expect(badRes.code).toBe(1);
    const badJson = JSON.parse(badRes.stdout) as { valid: boolean; errors: string[] };
    expect(badJson.valid).toBe(false);
    expect(badJson.errors.length).toBeGreaterThan(0);
  });

  it('rejects leading "-" arguments in from-git, from-p4, and from-pr', async () => {
    const gitRes = await runCli(['from-git', '.', '--', '--output=/tmp/pwned']);
    expect(gitRes.code).toBe(1);
    expect(gitRes.stderr).toMatch(/cannot start with "-"/i);

    const p4Res = await runCli(['from-p4', '-s']);
    expect(p4Res.code).toBe(1);
    expect(p4Res.stderr).toMatch(/Invalid Perforce changelist number/i);

    const prRes = await runCli(['from-pr', '-42']);
    expect(prRes.code).toBe(1);
    expect(prRes.stderr).toMatch(/cannot start with "-"/i);
  });
});
