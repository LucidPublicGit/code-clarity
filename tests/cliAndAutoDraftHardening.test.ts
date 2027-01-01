import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { applyAutoDraft } from '@shared/autoDraft';
import { parseUnifiedDiff } from '@shared/diffParser';
import { analyzeDocumentReadability, splitIntoSentences } from '@shared/readability';
import type { ClarityDocument } from '@shared/schema';
import { validateClarityDocument } from '@shared/validate';
import { validateLearningBlock } from '@shared/validateBlocks';
import { mergeEnrichmentPatch, type ClarityEnrichmentPatch } from '../cli/enrichment';
import { renderMermaidChartsHeadless } from '../cli/mermaidRenderer';

const execFileAsync = promisify(execFile);
const BIN_PATH = path.resolve(process.cwd(), 'cli/bin.mjs');

async function runCli(
  args: string[]
): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [BIN_PATH, ...args], {
      cwd: process.cwd(),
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

const IMPORTED_DIFF = [
  'diff --git a/src/engine/reconcile.ts b/src/engine/reconcile.ts',
  '--- a/src/engine/reconcile.ts',
  '+++ b/src/engine/reconcile.ts',
  '@@ -1,4 +1,9 @@',
  ' export function reconcileState(snapshot: number) {',
  '+  const normalized = clampSnapshot(snapshot);',
  '+  return applyDelta(normalized);',
  ' }',
  '+export function clampSnapshot(value: number) {',
  '+  return Math.max(0, value);',
  '+}',
].join('\n');

describe('1. Auto-draft symbol-aware conceptProposals replacement', () => {
  it('replaces generic prop-imported-1 placeholder on an imported diff with symbol-aware proposals', () => {
    const imported = parseUnifiedDiff(IMPORTED_DIFF);
    expect(imported.conceptProposals).toHaveLength(1);
    expect(imported.conceptProposals[0].id).toBe('prop-imported-1');

    const { doc, summary } = applyAutoDraft(imported, { now: '2026-12-22T00:00:00Z' });
    expect(summary.conceptProposalsAdded).toBeGreaterThan(0);
    expect(summary.sectionsPopulated).toContain('conceptProposals');
    expect(doc.conceptProposals[0].id).toBe('prop-auto-1');
    expect(doc.conceptProposals[0].origin).toBe('auto-draft');
    expect(doc.conceptProposals[0].touchedSymbols.length).toBeGreaterThan(0);
    expect(doc.conceptProposals[0].title).toContain(doc.conceptProposals[0].touchedSymbols[0]);

    const validation = validateClarityDocument(doc);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
  });

  it('preserves user-authored conceptProposals and skips drafting when concepts already exist', () => {
    const imported = parseUnifiedDiff(IMPORTED_DIFF);
    const withAuthored: ClarityDocument = {
      ...imported,
      conceptProposals: [
        {
          id: 'prop-custom-1',
          title: 'Custom Authored Proposal',
          category: 'Architecture',
          difficulty: 'intermediate',
          relevance: 'Hand-authored proposal should not be overwritten.',
          touchedSymbols: ['reconcileState'],
          status: 'pending',
        },
      ],
    };

    const resAuthored = applyAutoDraft(withAuthored);
    expect(resAuthored.summary.conceptProposalsAdded).toBe(0);
    expect(resAuthored.doc.conceptProposals).toHaveLength(1);
    expect(resAuthored.doc.conceptProposals[0].id).toBe('prop-custom-1');

    const withExistingConcept: ClarityDocument = {
      ...imported,
      concepts: [
        {
          id: 'concept-1',
          title: 'Reconcile State',
          category: 'Core',
          difficulty: 'intermediate',
          tldr: 'Clamps and applies snapshots.',
          whyItMattersHere: 'Prevents invalid state.',
          relatedFiles: ['src/engine/reconcile.ts'],
          blocks: [],
        },
      ],
    };
    const resConcepts = applyAutoDraft(withExistingConcept);
    expect(resConcepts.summary.conceptProposalsAdded).toBe(0);
    expect(resConcepts.doc.conceptProposals[0].id).toBe('prop-imported-1');
  });
});

describe('2. Crash-safe mergeEnrichmentPatch & CLI --json error contract', () => {
  let tmpDir: string;
  let validBundlePath: string;
  let malformedPatchPath: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-hardening-'));
    validBundlePath = path.join(tmpDir, 'base.clarity.json');
    malformedPatchPath = path.join(tmpDir, 'malformed.patch.json');

    const baseDoc = applyAutoDraft(parseUnifiedDiff(IMPORTED_DIFF)).doc;
    await fs.writeFile(validBundlePath, JSON.stringify(baseDoc, null, 2), 'utf-8');
    await fs.writeFile(
      malformedPatchPath,
      JSON.stringify({
        traces: [{ id: 'trace-bad', title: 'Bad Trace', badge: 'Broken', description: 'No array', steps: 'not-an-array' }],
        glossary: [{ term: 123, definition: 'Non-string term' }, null],
      }),
      'utf-8'
    );
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('mergeEnrichmentPatch does not throw TypeError on malformed steps or glossary entries', () => {
    const base = applyAutoDraft(parseUnifiedDiff(IMPORTED_DIFF)).doc;
    const malformedPatch = {
      traces: [
        {
          id: 'trace-bad',
          title: 'Malformed Trace',
          badge: 'Broken',
          description: 'steps is not an array',
          steps: 'not-an-array',
        },
      ],
      glossary: [{ term: 42, definition: 'numeric term' }, null, { definition: 'missing term' }],
    } as unknown as ClarityEnrichmentPatch;

    expect(() => mergeEnrichmentPatch(base, malformedPatch)).not.toThrow();
    const merged = mergeEnrichmentPatch(base, malformedPatch);
    const validation = validateClarityDocument(merged);
    expect(validation.valid).toBe(false);
    expect(validation.errors.length).toBeGreaterThan(0);
  });

  it('CLI merge --json emits structured JSON with non-zero exit on malformed patches and precondition errors', async () => {
    const badPatchRes = await runCli(['merge', validBundlePath, malformedPatchPath, '--json']);
    expect(badPatchRes.code).toBe(1);
    const badPatchJson = JSON.parse(badPatchRes.stdout) as { valid: boolean; errors: string[]; issues: unknown[] };
    expect(badPatchJson.valid).toBe(false);
    expect(badPatchJson.errors.length).toBeGreaterThan(0);
    expect(Array.isArray(badPatchJson.issues)).toBe(true);

    const missingArgsRes = await runCli(['merge', '--json']);
    expect(missingArgsRes.code).toBe(1);
    const missingArgsJson = JSON.parse(missingArgsRes.stdout) as { valid: boolean; errors: string[] };
    expect(missingArgsJson.valid).toBe(false);
    expect(missingArgsJson.errors[0]).toMatch(/Usage: code-clarity merge/);

    const missingFileRes = await runCli([
      'merge',
      path.join(tmpDir, 'does-not-exist.clarity.json'),
      malformedPatchPath,
      '--json',
    ]);
    expect(missingFileRes.code).toBe(1);
    const missingFileJson = JSON.parse(missingFileRes.stdout) as { valid: boolean; errors: string[] };
    expect(missingFileJson.valid).toBe(false);
    expect(missingFileJson.errors.length).toBeGreaterThan(0);
  });

  it('CLI revision --json and export-html --json emit structured JSON on precondition errors', async () => {
    const revMissingSource = await runCli(['revision', validBundlePath, '--json']);
    expect(revMissingSource.code).toBe(1);
    const revJson = JSON.parse(revMissingSource.stdout) as { valid: boolean; errors: string[] };
    expect(revJson.valid).toBe(false);
    expect(revJson.errors[0]).toMatch(/Missing revision source/);

    const exportBadTheme = await runCli([
      'export-html',
      validBundlePath,
      '--theme',
      'sepia',
      '--json',
    ]);
    expect(exportBadTheme.code).toBe(1);
    const exportThemeJson = JSON.parse(exportBadTheme.stdout) as { valid: boolean; errors: string[] };
    expect(exportThemeJson.valid).toBe(false);
    expect(exportThemeJson.errors[0]).toMatch(/Invalid --theme value/);

    const exportMissingInput = await runCli(['export-html', '--json']);
    expect(exportMissingInput.code).toBe(1);
    const exportMissingJson = JSON.parse(exportMissingInput.stdout) as { valid: boolean; errors: string[] };
    expect(exportMissingJson.valid).toBe(false);
    expect(exportMissingJson.errors[0]).toMatch(/Usage: code-clarity export-html/);
  });
});

describe('3. Headless Mermaid renderer accessibility & XSS sanitization', () => {
  it('renders dark and light SVGs with role="img", aria-label, and <title> and strips unsafe payloads', async () => {
    const chart =
      'flowchart LR\n  A[Client] --> B[Reconciler]\n  B --> C[State]\n  click A "javascript:alert(1)" "xss"';
    const defaultResult = await renderMermaidChartsHeadless([chart]);

    expect(defaultResult.mode).toBe('headless');
    expect(defaultResult.renderedCount).toBe(1);
    expect(defaultResult.failedCount).toBe(0);

    const darkSvg = defaultResult.svgs[`dark\0${chart}`];
    const lightSvg = defaultResult.svgs[`light\0${chart}`];
    expect(darkSvg).toBeDefined();
    expect(lightSvg).toBeDefined();

    for (const svg of [darkSvg, lightSvg]) {
      expect(svg).toMatch(/\brole="img"/);
      expect(svg).toMatch(/\baria-label="Architecture diagram"/);
      expect(svg).toMatch(/<title>Architecture diagram<\/title>/);
      expect(svg.toLowerCase()).not.toContain('javascript:');
      expect(svg.toLowerCase()).not.toContain('<script');
    }

    const titledResult = await renderMermaidChartsHeadless([chart], {
      titlesByChart: new Map([[chart, 'Reconcile Pipeline Flow']]),
    });
    expect(titledResult.renderedCount).toBe(1);
    const titledSvg = titledResult.svgs[`dark\0${chart}`];
    expect(titledSvg).toMatch(/\brole="img"/);
    expect(titledSvg).toMatch(/\baria-label="Reconcile Pipeline Flow"/);
    expect(titledSvg).toMatch(/<title>Reconcile Pipeline Flow<\/title>/);
  });
});

describe('4. Readability abbreviation handling', () => {
  it('preserves e.g., i.e., vs., and etc. without artificially splitting sentences', () => {
    const prose =
      'Use a bounded cache, e.g. an LRU map, to avoid leaks. ' +
      'The check is idempotent, i.e. repeated runs are safe. ' +
      'Compare dark vs. light themes before shipping. ' +
      'Supports Git, Perforce, PRs, etc. without extra setup.';

    const sentences = splitIntoSentences(prose);
    expect(sentences).toHaveLength(4);
    expect(sentences[0]).toContain('e.g. an LRU map');
    expect(sentences[1]).toContain('i.e. repeated runs');
    expect(sentences[2]).toContain('dark vs. light');
    expect(sentences[3]).toContain('PRs, etc. without extra setup.');

    const base = applyAutoDraft(parseUnifiedDiff(IMPORTED_DIFF)).doc;
    const doc: ClarityDocument = {
      ...base,
      summary: 'Compare dark vs. light mode, e.g. in standalone HTML, i.e. offline briefings, etc. cleanly.',
      concepts: [],
      traces: [],
      qa: [],
      changeMap: undefined,
      assumptions: [],
      decisions: [],
    };
    const report = analyzeDocumentReadability(doc);
    // Single sentence with ~14 words instead of being split into 5 tiny fragments
    expect(report.avgSentenceWords).toBeGreaterThanOrEqual(12);
  });
});

describe('5. Empty code-example block line-reference validation', () => {
  it('flags highlightLines, callouts[].line, and pinpointCheck.targetLines when code is empty', () => {
    const errors: Array<{ path: string; message: string }> = [];
    const warnings: Array<{ path: string; message: string }> = [];

    validateLearningBlock(
      {
        type: 'code-example',
        title: 'Empty Snippet',
        language: 'typescript',
        code: '',
        highlightLines: [1],
        callouts: [{ line: 2, text: 'Points at nonexistent line' }],
        pinpointCheck: {
          prompt: 'Select line 1',
          targetLines: [1],
          explanation: 'Should fail because code has 0 lines.',
        },
      },
      'concepts[0].blocks[0]',
      (p, m) => errors.push({ path: p, message: m }),
      (p, m) => warnings.push({ path: p, message: m })
    );

    expect(errors.some((e) => e.path === 'concepts[0].blocks[0].highlightLines[0]' && e.message.includes('(0)'))).toBe(true);
    expect(errors.some((e) => e.path === 'concepts[0].blocks[0].callouts[0].line' && e.message.includes('(0)'))).toBe(true);
    expect(errors.some((e) => e.path === 'concepts[0].blocks[0].pinpointCheck.targetLines[0]' && e.message.includes('(0)'))).toBe(true);
  });
});
