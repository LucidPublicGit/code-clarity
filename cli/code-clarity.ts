#!/usr/bin/env tsx
import fs from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUnifiedDiff } from '../shared/diffParser';
import {
  collectMermaidCharts,
  injectBundleIntoStandaloneTemplate,
  injectDefaultThemeHint,
  STANDALONE_BUNDLE_PLACEHOLDER,
} from '../shared/htmlExport';
import {
  applyRevisionDiff,
  countRecheckAnchors,
  mergeReviewFeedbackPatch,
} from '../shared/revisionDiff';
import {
  buildReviewSummaryJson,
  evaluateMergeReadiness,
  formatReviewSummary,
  normalizeSummaryFormat,
  type CliSummaryFormat,
  type ReviewVerdict,
  type SummaryRecallSnapshot,
} from '../shared/reviewSummary';
import {
  validateClarityDocument,
  validateReviewFeedbackPatch,
  type ValidationResult,
} from '../shared/validate';
import type { ClarityDocument, ReviewFeedbackPatch, VcsType } from '../shared/schema';
import {
  runGitDiffDocument,
  runGitHubPrDiffDocument,
  runPerforceDiffDocument,
} from '../server/vcsRunner';
import { sanitizeBundleName } from '../server/bundles';
import { BUNDLES_DIR, DEFAULT_HOST, DEFAULT_PORT, resolveSafeBundlePath } from '../server/security';
import {
  COMMAND_FLAG_SPECS,
  COMMAND_HELP,
  buildAgentPrompt,
  hasHelpFlag,
  parseCliArgs,
  printHelp,
  type CommandFlagSpec,
} from './cliArgs';
import {
  autoDraftBundle,
  formatBundleDigest,
  mergeEnrichmentPatch,
  type ClarityEnrichmentPatch,
} from './enrichment';
import { renderMermaidChartsHeadless } from './mermaidRenderer';

export {
  COMMAND_FLAG_SPECS,
  parseCliArgs,
  validateClarityDocument,
  type CommandFlagSpec,
  type ValidationResult,
};

function formatValidationJson(result: ValidationResult): string {
  return (
    JSON.stringify(
      {
        valid: result.valid,
        errors: result.errors,
        warnings: result.warnings,
        pedagogicalHints: result.pedagogicalHints ?? [],
        issues: result.issues,
        summary: result.summary,
      },
      null,
      2
    ) + '\n'
  );
}

function emitJsonErrorAndExit(message: string, pathLabel = ''): never {
  const errResult: ValidationResult = {
    valid: false,
    errors: [message],
    warnings: [],
    pedagogicalHints: [],
    issues: [{ level: 'error', path: pathLabel, message }],
  };
  process.stdout.write(formatValidationJson(errResult));
  process.exit(1);
}

async function writeDocumentOutput(
  doc: ClarityDocument,
  outPath?: string,
  options?: { autoDrafted?: boolean }
): Promise<void> {
  const json = JSON.stringify(doc, null, 2) + '\n';
  if (outPath) {
    const resolved = path.resolve(outPath);
    await fs.mkdir(path.dirname(resolved), { recursive: true });
    await fs.writeFile(resolved, json, 'utf-8');
    if (options?.autoDrafted) {
      console.log(
        `Wrote ${resolved} [auto-drafted, 0 tokens] (${doc.files.length} file(s), +${doc.vcs.stats.additions}/-${doc.vcs.stats.deletions}, ${doc.changeMap?.boundaries.length ?? 0} boundary(s), ${doc.assumptions?.length ?? 0} risk(s), ${doc.traces[0]?.steps.length ?? 0} trace step(s))`
      );
    } else {
      console.log(
        `Wrote ${resolved} (${doc.files.length} file(s), +${doc.vcs.stats.additions}/-${doc.vcs.stats.deletions}, ${doc.traces[0]?.steps.length ?? 0} seed step(s))`
      );
    }
  } else {
    process.stdout.write(json);
  }
}

function printValidationErrors(resolvedPath: string, result: ValidationResult): void {
  console.error(`Validation FAILED for ${resolvedPath} (${result.errors.length} error(s)):`);
  for (const error of result.errors) {
    console.error(`  - [ERROR] ${error}`);
  }
  for (const warning of result.warnings) {
    console.error(`  - [WARN]  ${warning}`);
  }
}

async function readAndValidateBundle(
  filePath: string,
  asJson = false
): Promise<{ resolved: string; doc: ClarityDocument; validation: ValidationResult }> {
  const resolved = path.resolve(filePath);
  let rawText: string;
  try {
    rawText = await fs.readFile(resolved, 'utf-8');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (asJson) {
      emitJsonErrorAndExit(`Failed to read bundle ${resolved}: ${msg}`);
    }
    throw err;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (asJson) {
      const parseFail: ValidationResult = {
        valid: false,
        errors: [`Invalid JSON in ${resolved}: ${msg}`],
        warnings: [],
        issues: [{ level: 'error', path: '', message: `Invalid JSON: ${msg}` }],
      };
      process.stdout.write(formatValidationJson(parseFail));
    } else {
      console.error(`INVALID JSON in ${resolved}: ${msg}`);
    }
    process.exit(1);
  }

  const validation = validateClarityDocument(parsed);
  if (!validation.valid) {
    if (asJson) {
      process.stdout.write(formatValidationJson(validation));
    } else {
      printValidationErrors(resolved, validation);
    }
    process.exit(1);
  }

  return { resolved, doc: parsed as ClarityDocument, validation };
}

async function loadDiffFileDocument(opts: {
  diffPath: string;
  title?: string;
  author?: string;
}): Promise<ClarityDocument> {
  const resolved = path.resolve(opts.diffPath);
  const rawDiff = await fs.readFile(resolved, 'utf-8');
  if (!rawDiff.trim()) {
    throw new Error(`Diff file "${resolved}" is empty.`);
  }
  const baseName = path.basename(resolved);
  return parseUnifiedDiff(rawDiff, {
    vcsType: 'diff',
    changelistId: baseName,
    title: opts.title || `Diff ${baseName}`,
    author: opts.author,
  });
}

export function deriveDefaultBundleName(doc: ClarityDocument, explicitName?: string): string {
  if (explicitName?.trim()) {
    const clean = sanitizeBundleName(explicitName);
    if (clean) return clean;
  }
  const clId = (doc.vcs?.changelistId || '').trim();
  const numericCl = /^CL\s*#?(\d+)$/i.exec(clId) ?? /^#?(\d+)$/.exec(clId);
  if (numericCl) {
    return `cl-${numericCl[1]}`;
  }
  const prNum = /^PR\s*#?(\d+)$/i.exec(clId);
  if (prNum) {
    return `pr-${prNum[1]}`;
  }
  if (doc.vcs?.type === 'perforce') {
    const repoPart = sanitizeBundleName(doc.vcs.repoName || 'workspace');
    return sanitizeBundleName(`p4-${repoPart}-default`) || 'p4-default';
  }
  return sanitizeBundleName(doc.id || doc.title || 'bundle') || 'bundle';
}

function resolveBridgeBaseUrl(flagValue?: string): string {
  const raw = (flagValue || process.env.CODE_CLARITY_URL || `http://${DEFAULT_HOST}:${DEFAULT_PORT}`)
    .trim()
    .replace(/\/+$/, '');
  return raw;
}

function openExternalTarget(target: string): void {
  if (process.platform === 'darwin') {
    const child = spawn('open', [target], { detached: true, stdio: 'ignore', shell: false });
    child.unref();
  } else if (process.platform === 'win32') {
    const child = spawn('cmd', ['/c', 'start', '', target], {
      detached: true,
      stdio: 'ignore',
      shell: false,
    });
    child.unref();
  } else {
    const child = spawn('xdg-open', [target], { detached: true, stdio: 'ignore', shell: false });
    child.unref();
  }
}

async function saveAndMaybeOpenBundle(
  doc: ClarityDocument,
  options: {
    save: boolean;
    open: boolean;
    bundleName?: string;
    bridgeUrl?: string;
    autoDrafted?: boolean;
  }
): Promise<{ filename: string; url?: string; savedPath?: string; viaBridge: boolean }> {
  const baseName = deriveDefaultBundleName(doc, options.bundleName);
  const bridgeBase = resolveBridgeBaseUrl(options.bridgeUrl);

  // Try saving via the running local Code Clarity bridge first
  let savedFilename = `${baseName}.clarity.json`;
  let savedPath: string | undefined;
  let viaBridge = false;

  try {
    const res = await fetch(`${bridgeBase}/api/bundles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: baseName, document: doc }),
      signal: AbortSignal.timeout(3_500),
    });
    if (res.ok) {
      const data = (await res.json()) as { filename?: string; savedPath?: string };
      if (data.filename) savedFilename = data.filename;
      savedPath = data.savedPath;
      viaBridge = true;
    }
  } catch {
    // Bridge offline — fall back to direct local bundle file write below
  }

  if (!viaBridge) {
    await fs.mkdir(BUNDLES_DIR, { recursive: true });
    const resolved = resolveSafeBundlePath(`${baseName}.clarity.json`, BUNDLES_DIR);
    savedFilename = resolved.safeName;
    savedPath = resolved.fullPath;
    await fs.writeFile(savedPath, JSON.stringify(doc, null, 2) + '\n', 'utf-8');
  }

  const openUrl = `${bridgeBase}/?bundle=${encodeURIComponent(savedFilename)}`;
  const tag = options.autoDrafted ? ' [auto-drafted, 0 tokens]' : '';
  console.log(
    `Saved ${savedFilename}${tag} (${doc.files.length} file(s), +${doc.vcs.stats.additions}/-${doc.vcs.stats.deletions})${viaBridge ? ` via ${bridgeBase}` : ` to ${savedPath}`}`
  );

  if (options.open) {
    if (viaBridge) {
      console.log(`Opening ${openUrl}`);
      openExternalTarget(openUrl);
      return { filename: savedFilename, url: openUrl, savedPath, viaBridge };
    }

    // Bridge offline: fall back to standalone HTML export if template is built
    const cliDir = path.dirname(fileURLToPath(import.meta.url));
    const templatePath = path.resolve(cliDir, '..', 'public', 'standalone-template.html');
    try {
      const templateHtml = await fs.readFile(templatePath, 'utf-8');
      if (templateHtml.includes(STANDALONE_BUNDLE_PLACEHOLDER)) {
        const htmlOut = path.join(BUNDLES_DIR, savedFilename.replace(/\.clarity\.json$/i, '.clarity.html'));
        const html = injectBundleIntoStandaloneTemplate(templateHtml, doc);
        await fs.writeFile(htmlOut, html, 'utf-8');
        console.log(`Bridge offline — exported and opening standalone ${htmlOut}`);
        openExternalTarget(htmlOut);
        return { filename: savedFilename, savedPath: htmlOut, viaBridge: false };
      }
    } catch {
      // Fall through to printing hint
    }

    console.log(
      `Bridge at ${bridgeBase} is not running. Start Code Clarity and open: ${openUrl}`
    );
  }

  return { filename: savedFilename, url: viaBridge ? openUrl : undefined, savedPath, viaBridge };
}

async function emitCapturedDocument(
  doc: ClarityDocument,
  flags: Map<string, string>,
  autoDrafted: boolean
): Promise<void> {
  const outPath = flags.get('out');
  const shouldOpen = flags.get('open') === 'true';
  const shouldSave = flags.get('save') === 'true' || shouldOpen || Boolean(flags.get('bundle-name'));

  if (outPath) {
    await writeDocumentOutput(doc, outPath, { autoDrafted });
  }
  if (shouldSave) {
    await saveAndMaybeOpenBundle(doc, {
      save: shouldSave,
      open: shouldOpen,
      bundleName: flags.get('bundle-name'),
      bridgeUrl: flags.get('bridge'),
      autoDrafted,
    });
  } else if (!outPath) {
    await writeDocumentOutput(doc, undefined, { autoDrafted });
  }
}

async function readStdinText(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf-8');
}

async function runFromGit(args: string[]): Promise<void> {
  const { positionals, flags } = parseCliArgs(args, COMMAND_FLAG_SPECS['from-git'], 'from-git');
  const doc = await runGitDiffDocument({
    repoPath: positionals[0] || process.cwd(),
    target: positionals[1] || 'HEAD',
    title: flags.get('title'),
    author: flags.get('author'),
  });

  const autoDrafted = flags.get('auto-draft') === 'true';
  const outputDoc = autoDrafted ? autoDraftBundle(doc) : doc;
  await emitCapturedDocument(outputDoc, flags, autoDrafted);
}

export async function runFromP4(
  args: string[],
  capture: typeof runPerforceDiffDocument = runPerforceDiffDocument
): Promise<void> {
  const { positionals, flags } = parseCliArgs(args, COMMAND_FLAG_SPECS['from-p4'], 'from-p4');
  const cl = positionals[0] || 'default';
  const client = flags.get('client');
  const doc = await capture({
    changelist: cl,
    cwd: flags.get('cwd') || process.cwd(),
    port: flags.get('port'),
    client,
    user: flags.get('user'),
    title: flags.get('title'),
    author: flags.get('author'),
  });

  const autoDrafted = flags.get('auto-draft') === 'true';
  const outputDoc = autoDrafted ? autoDraftBundle(doc) : doc;
  await emitCapturedDocument(outputDoc, flags, autoDrafted);
}

export async function runFromPr(
  args: string[],
  capture: typeof runGitHubPrDiffDocument = runGitHubPrDiffDocument
): Promise<void> {
  const { positionals, flags } = parseCliArgs(args, COMMAND_FLAG_SPECS['from-pr'], 'from-pr');
  const rawPrRef = (positionals[0] || '').trim();
  if (!rawPrRef) {
    throw new Error(
      'Usage: code-clarity from-pr <pr-url-or-number> [--auto-draft] [-o out.clarity.json] [--repo <dir>] [--title <t>]'
    );
  }
  const doc = await capture({
    prUrlOrNumber: rawPrRef,
    cwd: flags.get('repo') || flags.get('cwd') || process.cwd(),
    title: flags.get('title'),
    author: flags.get('author'),
  });

  const autoDrafted = flags.get('auto-draft') === 'true';
  const outputDoc = autoDrafted ? autoDraftBundle(doc) : doc;
  await emitCapturedDocument(outputDoc, flags, autoDrafted);
}

export async function runFromDiff(args: string[]): Promise<void> {
  const { positionals, flags } = parseCliArgs(args, COMMAND_FLAG_SPECS['from-diff'], 'from-diff');
  const source = (positionals[0] || '').trim();
  if (!source) {
    throw new Error(
      'Usage: code-clarity from-diff <file.diff|-> [--auto-draft] [--vcs perforce|git|diff] [--cl <id>] [--save] [--open] [-o out.clarity.json]'
    );
  }

  const rawDiff =
    source === '-' ? await readStdinText() : await fs.readFile(path.resolve(source), 'utf-8');
  if (!rawDiff.trim()) {
    throw new Error(source === '-' ? 'Stdin diff input is empty.' : `Diff file "${source}" is empty.`);
  }

  const vcsRaw = (flags.get('vcs') || 'diff').trim().toLowerCase();
  const vcsType: VcsType =
    vcsRaw === 'perforce' || vcsRaw === 'p4'
      ? 'perforce'
      : vcsRaw === 'git'
        ? 'git'
        : 'diff';
  const baseName = source === '-' ? 'stdin.diff' : path.basename(source);
  const changelistId = flags.get('cl')?.trim() || baseName;

  const doc = parseUnifiedDiff(rawDiff, {
    vcsType,
    changelistId,
    title: flags.get('title') || (flags.get('cl') ? `${vcsType === 'perforce' ? 'Perforce ' : ''}${changelistId}` : `Diff ${baseName}`),
    author: flags.get('author'),
    repoName: flags.get('repo'),
  });

  const autoDrafted = flags.get('auto-draft') === 'true';
  const outputDoc = autoDrafted ? autoDraftBundle(doc) : doc;
  await emitCapturedDocument(outputDoc, flags, autoDrafted);
}

async function runValidate(args: string[]): Promise<void> {
  let asJson = args.includes('--json');
  try {
    const { positionals, flags } = parseCliArgs(args, COMMAND_FLAG_SPECS.validate, 'validate');
    const filePath = positionals[0];
    asJson = flags.get('json') === 'true';
    if (!filePath) {
      throw new Error('Usage: code-clarity validate <file.clarity.json> [--json]');
    }

    const { resolved, validation: result } = await readAndValidateBundle(filePath, asJson);
    if (asJson) {
      process.stdout.write(formatValidationJson(result));
      return;
    }

    const s = result.summary!;
    console.log(`VALID Code Clarity v1.0 bundle: ${resolved}`);
    console.log(`  Title:       ${s.title}`);
    console.log(`  VCS:         ${s.vcsType} (${s.changelistId})`);
    console.log(`  Files:       ${s.files} file(s), ${s.lines} diff line(s)`);
    console.log(`  Proposals:   ${s.proposals} (${s.pendingProposals} pending human confirmation)`);
    console.log(`  Concepts:    ${s.concepts}`);
    console.log(`  Traces:      ${s.traces} trace(s), ${s.steps} step(s)`);
    console.log(`  Q&A:         ${s.qa} item(s)`);
    if (s.revisions > 0) {
      console.log(`  Revisions:   ${s.revisions} round(s)`);
    }
    if (s.optionalSections.length > 0) {
      console.log(`  Extras:      ${s.optionalSections.join(', ')}`);
    }
    if (s.readability && s.readability.totalWords > 0) {
      const r = s.readability;
      console.log(
        `  Readability: ${r.avgSentenceWords} avg words/sentence, FK grade ${r.fleschKincaidGrade}, jargon density ${r.jargonDensityPct}% (${r.totalWords} words)`
      );
      if (r.undefinedJargonTerms.length > 0) {
        console.log(`  Undefined jargon: ${r.undefinedJargonTerms.join(', ')}`);
      }
    }
    if (result.warnings.length > 0) {
      console.log(`  Warnings (${result.warnings.length}):`);
      for (const warning of result.warnings) {
        console.log(`    - ${warning}`);
      }
    }
    const pedagogicalHints = result.pedagogicalHints ?? [];
    if (pedagogicalHints.length > 0) {
      console.log(`  Clarity Advisories (${pedagogicalHints.length}, non-fatal):`);
      for (const hint of pedagogicalHints) {
        console.log(`    - ${hint}`);
      }
    }
  } catch (err) {
    if (asJson) {
      emitJsonErrorAndExit(err instanceof Error ? err.message : String(err));
    }
    throw err;
  }
}

async function runInspect(args: string[]): Promise<void> {
  const { positionals } = parseCliArgs(args, COMMAND_FLAG_SPECS.inspect, 'inspect');
  const filePath = positionals[0];
  if (!filePath) throw new Error('Usage: code-clarity inspect <file.clarity.json>');
  const { doc, validation } = await readAndValidateBundle(filePath);
  process.stdout.write(formatBundleDigest(doc, validation.summary?.readability));
}

async function runAutoDraft(args: string[]): Promise<void> {
  let asJson = args.includes('--json');
  try {
    const { positionals, flags } = parseCliArgs(
      args,
      COMMAND_FLAG_SPECS['auto-draft'],
      'auto-draft'
    );
    const filePath = positionals[0];
    asJson = flags.get('json') === 'true';
    if (!filePath) {
      throw new Error(
        'Usage: code-clarity auto-draft <file.clarity.json> [-o out.clarity.json] [--json]'
      );
    }
    const { resolved, doc } = await readAndValidateBundle(filePath, asJson);
    const drafted = autoDraftBundle(doc);
    const outPath = path.resolve(flags.get('out') ?? resolved);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, JSON.stringify(drafted, null, 2) + '\n', 'utf-8');

    if (asJson) {
      const validation = validateClarityDocument(drafted);
      process.stdout.write(
        JSON.stringify(
          {
            valid: validation.valid,
            outPath,
            boundaries: drafted.changeMap?.boundaries.length ?? 0,
            assumptions: drafted.assumptions?.length ?? 0,
            steps: drafted.traces[0]?.steps.length ?? 0,
            errors: validation.errors,
            warnings: validation.warnings,
          },
          null,
          2
        ) + '\n'
      );
      return;
    }

    console.log(
      `Auto-drafted ${outPath} (0 tokens): ${drafted.changeMap?.boundaries.length ?? 0} boundary(s), ${drafted.assumptions?.length ?? 0} risk(s), ${drafted.traces[0]?.steps.length ?? 0} trace step(s).`
    );
  } catch (err) {
    if (asJson) {
      emitJsonErrorAndExit(err instanceof Error ? err.message : String(err));
    }
    throw err;
  }
}

async function runMerge(args: string[]): Promise<void> {
  let asJson = args.includes('--json');
  try {
    const { positionals, flags } = parseCliArgs(args, COMMAND_FLAG_SPECS.merge, 'merge');
    const basePath = positionals[0];
    const patchPath = positionals[1];
    asJson = flags.get('json') === 'true';
    const mode = flags.get('append') === 'true' ? 'append' : 'replace';

    if (!basePath || !patchPath) {
      throw new Error(
        'Usage: code-clarity merge <base.clarity.json> <enrichment.json> [-o out.clarity.json] [--append] [--json]'
      );
    }

    // Strictly validate base bundle before merging to avoid raw TypeErrors on malformed inputs.
    const { resolved: resolvedBase, doc: baseDoc } = await readAndValidateBundle(basePath, asJson);
    const resolvedPatch = path.resolve(patchPath);

    let patch: ClarityEnrichmentPatch;
    try {
      const parsedPatch: unknown = JSON.parse(await fs.readFile(resolvedPatch, 'utf-8'));
      if (!parsedPatch || typeof parsedPatch !== 'object' || Array.isArray(parsedPatch)) {
        throw new Error(`Enrichment patch in ${resolvedPatch} must be a JSON object.`);
      }
      patch = parsedPatch as ClarityEnrichmentPatch;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (asJson) {
        emitJsonErrorAndExit(`Invalid JSON input: ${msg}`);
      }
      throw err;
    }

    const merged = mergeEnrichmentPatch(baseDoc, patch, { mode });
    const result = validateClarityDocument(merged);

    if (!result.valid) {
      if (asJson) {
        process.stdout.write(formatValidationJson(result));
      } else {
        console.error(`Merge validation FAILED (${result.errors.length} error(s)):`);
        for (const err of result.errors) console.error(`  - ${err}`);
      }
      process.exit(1);
    }

    const outPath = path.resolve(flags.get('out') ?? resolvedBase);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, JSON.stringify(merged, null, 2) + '\n', 'utf-8');

    if (asJson) {
      process.stdout.write(formatValidationJson(result));
      return;
    }

    const s = result.summary!;
    const modeLabel = mode === 'append' ? ' [append]' : '';
    console.log(
      `Merged${modeLabel} & VALIDATED ${outPath}: ${s.proposals} proposals (${s.pendingProposals} pending), ${s.concepts} concepts, ${s.traces} traces (${s.steps} steps), ${s.qa} Q&A.`
    );
  } catch (err) {
    if (asJson) {
      emitJsonErrorAndExit(err instanceof Error ? err.message : String(err));
    }
    throw err;
  }
}

async function runRevision(args: string[]): Promise<void> {
  let asJson = args.includes('--json');
  try {
    const { positionals, flags } = parseCliArgs(args, COMMAND_FLAG_SPECS.revision, 'revision');
    const basePath = positionals[0];
    asJson = flags.get('json') === 'true';

    if (!basePath) {
      throw new Error(
        'Usage: code-clarity revision <base.clarity.json> --git <repo> [--range <rev>] | --p4 <cl> [--user <u>] | --pr <url|num> [--repo <r>] | --diff <file> [--label <name>] [-o <out.clarity.json>] [--json]'
      );
    }

    const gitRepo = flags.get('git');
    const p4Change = flags.get('p4');
    const prRef = flags.get('pr');
    const diffFile = flags.get('diff');
    const providedSources = [
      gitRepo !== undefined ? '--git' : null,
      p4Change !== undefined ? '--p4' : null,
      prRef !== undefined ? '--pr' : null,
      diffFile !== undefined ? '--diff' : null,
    ].filter((s): s is string => s !== null);

    if (providedSources.length !== 1) {
      throw new Error(
        providedSources.length === 0
          ? 'Missing revision source: specify exactly one of --git <repo>, --p4 <cl>, --pr <url|num>, or --diff <file>.'
          : `Conflicting revision sources (${providedSources.join(', ')}): specify exactly one of --git, --p4, --pr, or --diff.`
      );
    }

    const { resolved: resolvedBase, doc: baseDoc } = await readAndValidateBundle(basePath, asJson);

    let updatedDoc: ClarityDocument;
    if (gitRepo !== undefined) {
      updatedDoc = await runGitDiffDocument({
        repoPath: gitRepo,
        target: flags.get('range') || 'HEAD',
      });
    } else if (p4Change !== undefined) {
      updatedDoc = await runPerforceDiffDocument({
        changelist: p4Change,
        cwd: flags.get('cwd') || process.cwd(),
        port: flags.get('port'),
        client: flags.get('client'),
        user: flags.get('user'),
      });
    } else if (prRef !== undefined) {
      updatedDoc = await runGitHubPrDiffDocument({
        prUrlOrNumber: prRef,
        cwd: flags.get('repo') || flags.get('cwd') || process.cwd(),
      });
    } else {
      updatedDoc = await loadDiffFileDocument({
        diffPath: diffFile!,
      });
    }

    const resolvedQaIds = flags
      .get('resolve-qa')
      ?.split(',')
      .map((id) => id.trim())
      .filter((id) => id.length > 0);

    const revised = applyRevisionDiff(baseDoc, updatedDoc, {
      roundLabel: flags.get('label'),
      summary: flags.get('summary'),
      resolvedQaIds,
    });

    const validation = validateClarityDocument(revised);
    if (!validation.valid) {
      if (asJson) {
        process.stdout.write(formatValidationJson(validation));
      } else {
        console.error(`Revision output validation FAILED (${validation.errors.length} error(s)):`);
        for (const err of validation.errors) {
          console.error(`  - [ERROR] ${err}`);
        }
      }
      process.exit(1);
    }

    const outPath = path.resolve(flags.get('out') ?? resolvedBase);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, JSON.stringify(revised, null, 2) + '\n', 'utf-8');

    const latestRevision = revised.revisions?.[revised.revisions.length - 1];
    const recheckSteps = revised.traces.reduce(
      (sum, trace) => sum + trace.steps.filter((step) => step.needsRecheck).length,
      0
    );
    const recheckConcepts = revised.concepts.filter((c) => c.needsRecheck).length;
    const recheckAnchors = countRecheckAnchors(revised);

    if (asJson) {
      process.stdout.write(
        JSON.stringify(
          {
            valid: validation.valid,
            outPath,
            revision: latestRevision,
            needsRecheck: {
              steps: recheckSteps,
              concepts: recheckConcepts,
              anchors: recheckAnchors,
            },
            errors: validation.errors,
            warnings: validation.warnings,
            issues: validation.issues,
            summary: validation.summary,
          },
          null,
          2
        ) + '\n'
      );
      return;
    }

    console.log(
      `Applied ${latestRevision?.roundLabel ?? 'revision'} (${latestRevision?.id ?? 'rev'}) -> ${outPath}: ${latestRevision?.fileDeltas.length ?? 0} file delta(s), ${revised.files.length} total file(s) (+${revised.vcs.stats.additions}/-${revised.vcs.stats.deletions}).`
    );
    if (recheckSteps > 0 || recheckConcepts > 0 || recheckAnchors > 0) {
      console.log(
        `  Needs recheck: ${recheckSteps} trace step(s), ${recheckConcepts} concept(s), ${recheckAnchors} anchor(s).`
      );
    }
    if (latestRevision?.summary) {
      console.log(`  Summary: ${latestRevision.summary}`);
    }
  } catch (err) {
    if (asJson) {
      emitJsonErrorAndExit(err instanceof Error ? err.message : String(err));
    }
    throw err;
  }
}

function collectMermaidChartTitles(doc: ClarityDocument): Map<string, string> {
  const titles = new Map<string, string>();
  const register = (chart: string, title?: string) => {
    const cleanChart = chart.trim();
    const cleanTitle = title?.trim();
    if (!cleanChart || !cleanTitle) return;
    if (!titles.has(chart)) titles.set(chart, cleanTitle);
    if (!titles.has(cleanChart)) titles.set(cleanChart, cleanTitle);
  };
  for (const concept of doc.concepts) {
    for (const block of concept.blocks) {
      if (block.type === 'mermaid') {
        register(block.chart, block.title || concept.title);
      }
    }
  }
  for (const qa of doc.qa) {
    if (!Array.isArray(qa.answerBlocks)) continue;
    for (const block of qa.answerBlocks) {
      if (block.type === 'mermaid') {
        register(block.chart, block.title || qa.question);
      }
    }
  }
  return titles;
}

async function runExportHtml(args: string[]): Promise<void> {
  let asJson = args.includes('--json');
  try {
    const { positionals, flags } = parseCliArgs(
      args,
      COMMAND_FLAG_SPECS['export-html'],
      'export-html'
    );
    const inputPath = positionals[0];
    asJson = flags.get('json') === 'true';
    const skipMermaidRender = flags.get('no-mermaid-render') === 'true';

    const rawTheme = flags.get('theme');
    let defaultTheme: 'dark' | 'light' | undefined;
    if (rawTheme !== undefined) {
      if (rawTheme !== 'dark' && rawTheme !== 'light') {
        throw new Error(
          `Invalid --theme value "${rawTheme}". Expected "dark" or "light".`
        );
      }
      defaultTheme = rawTheme;
    }

    if (!inputPath) {
      throw new Error(
        'Usage: code-clarity export-html <bundle.clarity.json> [-o out.clarity.html] [--theme dark|light] [--no-mermaid-render] [--json]'
      );
    }

    const { resolved: resolvedInput, doc, validation } = await readAndValidateBundle(
      inputPath,
      asJson
    );

    const cliDir = path.dirname(fileURLToPath(import.meta.url));
    const projectRoot = path.resolve(cliDir, '..');
    const templatePath = path.join(projectRoot, 'public', 'standalone-template.html');

    let templateHtml: string;
    try {
      templateHtml = await fs.readFile(templatePath, 'utf-8');
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        throw new Error(
          `Standalone viewer template not found at ${templatePath}. Run \`npm run build:standalone\` first to generate public/standalone-template.html.`
        );
      }
      throw err;
    }

    if (!templateHtml.includes(STANDALONE_BUNDLE_PLACEHOLDER)) {
      throw new Error(
        `Standalone viewer template at ${templatePath} is missing ${STANDALONE_BUNDLE_PLACEHOLDER}. Run \`npm run build:standalone\` to regenerate public/standalone-template.html.`
      );
    }

    const charts = collectMermaidCharts(doc);
    const mermaidCount = charts.length;
    let preRenderedSvgs: Record<string, string> = {};
    let mermaidRendered = 0;
    let mermaidFailed = 0;
    let mermaidMode: 'headless' | 'unavailable' | 'skipped' = skipMermaidRender
      ? 'skipped'
      : 'headless';

    if (!skipMermaidRender && mermaidCount > 0) {
      const titlesByChart = collectMermaidChartTitles(doc);
      const renderResult = await renderMermaidChartsHeadless(charts, { titlesByChart });
      preRenderedSvgs = renderResult.svgs;
      mermaidRendered = renderResult.renderedCount;
      mermaidFailed = renderResult.failedCount;
      mermaidMode = renderResult.mode;
    }

    let html = injectBundleIntoStandaloneTemplate(
      templateHtml,
      doc,
      Object.keys(preRenderedSvgs).length > 0 ? preRenderedSvgs : undefined
    );
    if (defaultTheme) {
      html = injectDefaultThemeHint(html, defaultTheme);
    }

    const defaultOut = /\.clarity\.json$/i.test(resolvedInput)
      ? resolvedInput.replace(/\.clarity\.json$/i, '.clarity.html')
      : `${resolvedInput.replace(/\.json$/i, '')}.clarity.html`;
    const outPath = path.resolve(flags.get('out') ?? defaultOut);

    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, html, 'utf-8');

    if (asJson) {
      process.stdout.write(
        JSON.stringify(
          {
            valid: validation.valid,
            outPath,
            mermaidBlocks: mermaidCount,
            mermaidRendered,
            mermaidFailed,
            mermaidMode,
            defaultTheme: defaultTheme ?? null,
            errors: validation.errors,
            warnings: validation.warnings,
          },
          null,
          2
        ) + '\n'
      );
      return;
    }

    const themeSuffix = defaultTheme ? ` (default theme: ${defaultTheme})` : '';
    console.log(`Exported standalone HTML briefing: ${outPath}${themeSuffix}`);

    if (mermaidCount > 0) {
      if (mermaidMode === 'skipped') {
        console.log(
          `Mermaid: skipped headless pre-rendering for ${mermaidCount} diagram(s) (--no-mermaid-render); viewers will display copyable Mermaid source.`
        );
      } else if (mermaidMode === 'unavailable') {
        console.log(
          `Mermaid: headless renderer unavailable for ${mermaidCount} diagram(s); viewers will display copyable Mermaid source.`
        );
      } else if (mermaidFailed > 0) {
        console.log(
          `Mermaid: pre-rendered ${mermaidRendered}/${mermaidCount} diagram(s) in dark + light themes (${mermaidFailed} failed and will fall back to copyable source).`
        );
      } else {
        console.log(
          `Mermaid: pre-rendered ${mermaidRendered}/${mermaidCount} diagram(s) in dark + light themes.`
        );
      }
    }
  } catch (err) {
    if (asJson) {
      emitJsonErrorAndExit(err instanceof Error ? err.message : String(err));
    }
    throw err;
  }
}

const VALID_SUMMARY_FORMATS = new Set<CliSummaryFormat>([
  'pr',
  'github',
  'swarm',
  'slack',
  'json',
]);

const VALID_SUMMARY_VERDICTS = new Set<ReviewVerdict>([
  'approve',
  'comment',
  'needs-changes',
]);

function wantsSummaryJsonMode(args: string[]): boolean {
  if (args.includes('--json')) return true;
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '--') break;
    if (token === '--format=json') return true;
    if (token === '--format' && args[i + 1] === 'json') return true;
  }
  return false;
}

export async function runSummary(args: string[]): Promise<void> {
  let asJson = wantsSummaryJsonMode(args);
  try {
    const { positionals, flags } = parseCliArgs(args, COMMAND_FLAG_SPECS.summary, 'summary');
    const jsonFlag = flags.get('json') === 'true';
    const rawFormat = flags.get('format');

    let format: CliSummaryFormat;
    if (rawFormat !== undefined) {
      if (!VALID_SUMMARY_FORMATS.has(rawFormat as CliSummaryFormat)) {
        throw new Error(
          `Invalid --format value "${rawFormat}". Expected one of: pr, github, swarm, slack, json.`
        );
      }
      format = rawFormat as CliSummaryFormat;
    } else {
      format = jsonFlag ? 'json' : 'pr';
    }
    asJson = jsonFlag || format === 'json';

    const rawVerdict = flags.get('verdict');
    let cliVerdict: ReviewVerdict | undefined;
    if (rawVerdict !== undefined) {
      if (!VALID_SUMMARY_VERDICTS.has(rawVerdict as ReviewVerdict)) {
        throw new Error(
          `Invalid --verdict value "${rawVerdict}". Expected one of: approve, comment, needs-changes.`
        );
      }
      cliVerdict = rawVerdict as ReviewVerdict;
    }

    const inputPath = positionals[0];
    if (!inputPath) {
      throw new Error(
        'Usage: code-clarity summary <bundle.clarity.json> [--format pr|github|swarm|slack|json] [--review <file.review.json>] [--verdict approve|comment|needs-changes] [-o <path>] [--json]'
      );
    }

    const { doc: baseDoc } = await readAndValidateBundle(inputPath, asJson);

    let doc = baseDoc;
    let checkedFileIds = new Set<string>();
    let checkedConceptIds = new Set<string>();
    let needsFollowUpFileIds = new Set<string>();
    let reviewerNotes = '';
    let verdict: ReviewVerdict = cliVerdict ?? 'comment';
    let recallSummary: SummaryRecallSnapshot | undefined;

    const reviewPath = flags.get('review');
    if (reviewPath !== undefined) {
      const resolvedReview = path.resolve(reviewPath);
      let rawReviewText: string;
      try {
        rawReviewText = await fs.readFile(resolvedReview, 'utf-8');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Failed to read review feedback file ${resolvedReview}: ${msg}`);
      }

      let parsedReview: unknown;
      try {
        parsedReview = JSON.parse(rawReviewText);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Invalid JSON in review feedback file ${resolvedReview}: ${msg}`);
      }

      const patchValidation = validateReviewFeedbackPatch(parsedReview);
      if (!patchValidation.valid) {
        if (asJson) {
          process.stdout.write(formatValidationJson(patchValidation));
        } else {
          printValidationErrors(resolvedReview, patchValidation);
        }
        process.exit(1);
      }

      const patch = parsedReview as ReviewFeedbackPatch;
      const merged = mergeReviewFeedbackPatch(doc, patch);
      doc = merged.document;
      checkedFileIds = new Set(patch.checkedFileIds);
      checkedConceptIds = new Set(patch.checkedConceptIds);
      needsFollowUpFileIds = new Set(patch.needsFollowUpFileIds ?? []);
      reviewerNotes = patch.reviewerNotes;
      verdict = cliVerdict ?? patch.verdict;

      if (Array.isArray(patch.recallResults) && patch.recallResults.length > 0) {
        const gotIt = patch.recallResults.filter((r) => r.selfGrade === 'got-it').length;
        const needsReview = patch.recallResults.filter((r) => r.selfGrade === 'review').length;
        const total = patch.recallResults.length;
        recallSummary = {
          total,
          gotIt,
          needsReview,
          unanswered: Math.max(0, total - gotIt - needsReview),
        };
      }
    }

    const summaryParams = {
      doc,
      checkedFileIds,
      checkedConceptIds,
      needsFollowUpFileIds,
      reviewerNotes,
      verdict,
      recallSummary,
    };

    const output =
      format === 'json'
        ? JSON.stringify(buildReviewSummaryJson(summaryParams), null, 2) + '\n'
        : formatReviewSummary({
            ...summaryParams,
            format: normalizeSummaryFormat(format),
          }) + '\n';

    const outPathRaw = flags.get('out');
    if (outPathRaw) {
      const outPath = path.resolve(outPathRaw);
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.writeFile(outPath, output, 'utf-8');
      if (jsonFlag) {
        process.stdout.write(
          JSON.stringify(
            {
              valid: true,
              outPath,
              format,
              verdict,
            },
            null,
            2
          ) + '\n'
        );
      } else {
        console.log(`Wrote ${format} review summary (${verdict}) to ${outPath}`);
      }
      return;
    }

    if (jsonFlag && format !== 'json') {
      const summaryJson = buildReviewSummaryJson({
        ...summaryParams,
        format: normalizeSummaryFormat(format),
      });
      process.stdout.write(
        JSON.stringify(
          {
            valid: true,
            format,
            verdict,
            content: output,
            summary: summaryJson,
          },
          null,
          2
        ) + '\n'
      );
      return;
    }

    process.stdout.write(output);
  } catch (err) {
    if (asJson) {
      emitJsonErrorAndExit(err instanceof Error ? err.message : String(err));
    }
    throw err;
  }
}

export async function runCheck(args: string[]): Promise<void> {
  let asJson = args.includes('--json');
  try {
    const { positionals, flags } = parseCliArgs(args, COMMAND_FLAG_SPECS.check, 'check');
    asJson = flags.get('json') === 'true';

    const inputPath = positionals[0];
    if (!inputPath) {
      throw new Error(
        'Usage: code-clarity check <bundle.clarity.json> [--review <file.review.json>] [--max-open-critical 0] [--require-all-reviewed] [--json]'
      );
    }

    const rawMaxOpenCritical = flags.get('max-open-critical');
    let maxOpenCritical = 0;
    if (rawMaxOpenCritical !== undefined) {
      const trimmed = rawMaxOpenCritical.trim();
      if (!/^\d+$/.test(trimmed)) {
        throw new Error(
          `Invalid --max-open-critical value "${rawMaxOpenCritical}". Expected a non-negative integer.`
        );
      }
      maxOpenCritical = Number.parseInt(trimmed, 10);
      if (!Number.isSafeInteger(maxOpenCritical) || maxOpenCritical < 0) {
        throw new Error(
          `Invalid --max-open-critical value "${rawMaxOpenCritical}". Expected a non-negative integer.`
        );
      }
    }

    const requireAllReviewed = flags.get('require-all-reviewed') === 'true';

    const { resolved: resolvedBundle, doc: baseDoc } = await readAndValidateBundle(
      inputPath,
      asJson
    );

    let doc = baseDoc;
    let checkedFileIds: string[] = [];
    let needsFollowUpFileIds: string[] = [];
    let verdict: ReviewVerdict = 'comment';
    let resolvedReview: string | undefined;

    const reviewPath = flags.get('review');
    if (reviewPath !== undefined) {
      resolvedReview = path.resolve(reviewPath);
      let rawReviewText: string;
      try {
        rawReviewText = await fs.readFile(resolvedReview, 'utf-8');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Failed to read review feedback file ${resolvedReview}: ${msg}`);
      }

      let parsedReview: unknown;
      try {
        parsedReview = JSON.parse(rawReviewText);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Invalid JSON in review feedback file ${resolvedReview}: ${msg}`);
      }

      const patchValidation = validateReviewFeedbackPatch(parsedReview);
      if (!patchValidation.valid) {
        if (asJson) {
          process.stdout.write(formatValidationJson(patchValidation));
        } else {
          printValidationErrors(resolvedReview, patchValidation);
        }
        process.exit(1);
      }

      const patch = parsedReview as ReviewFeedbackPatch;
      const merged = mergeReviewFeedbackPatch(doc, patch);
      doc = merged.document;
      checkedFileIds = patch.checkedFileIds;
      needsFollowUpFileIds = patch.needsFollowUpFileIds ?? [];
      verdict = patch.verdict;
    }

    const result = evaluateMergeReadiness(doc, {
      checkedFileIds,
      needsFollowUpFileIds,
      verdict,
      maxOpenCritical,
      requireAllReviewed,
    });

    if (asJson) {
      process.stdout.write(
        JSON.stringify(
          {
            valid: true,
            ready: result.ready,
            blockers: result.blockers,
            metrics: result.metrics,
            file: resolvedBundle,
            ...(resolvedReview ? { reviewFile: resolvedReview } : {}),
          },
          null,
          2
        ) + '\n'
      );
    } else {
      const m = result.metrics;
      const metricsLine = `  Metrics: ${m.filesReviewed}/${m.filesTotal} files reviewed, ${m.filesNeedsFollowUp} needs follow-up, ${m.openCriticalRisks} open critical risk(s), ${m.failedVerifications} failed verification(s), ${m.openQuestions} open question(s), verdict=${m.verdict}`;
      if (result.ready) {
        console.log(`READY: Merge-readiness check passed for ${resolvedBundle}`);
        console.log(metricsLine);
      } else {
        console.error(
          `BLOCKED: Merge-readiness check failed for ${resolvedBundle} (${result.blockers.length} blocker(s))`
        );
        console.error(metricsLine);
        for (const blocker of result.blockers) {
          console.error(`  - [${blocker.kind}] ${blocker.message}`);
          if (blocker.items && blocker.items.length > 0) {
            for (const item of blocker.items) {
              console.error(`      * ${item}`);
            }
          }
        }
      }
    }

    if (!result.ready) {
      process.exit(1);
    }
  } catch (err) {
    if (asJson) {
      emitJsonErrorAndExit(err instanceof Error ? err.message : String(err));
    }
    throw err;
  }
}

async function main(): Promise<void> {
  const [, , cmd, ...rest] = process.argv;

  if (!cmd || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }

  if (cmd === 'help') {
    const sub = rest[0];
    if (sub && COMMAND_HELP[sub]) {
      process.stdout.write(COMMAND_HELP[sub]);
      return;
    }
    printHelp();
    return;
  }

  if (COMMAND_HELP[cmd] && hasHelpFlag(rest, COMMAND_FLAG_SPECS[cmd])) {
    process.stdout.write(COMMAND_HELP[cmd]);
    return;
  }

  switch (cmd) {
    case 'from-git':
      await runFromGit(rest);
      break;
    case 'from-p4':
      await runFromP4(rest);
      break;
    case 'from-pr':
      await runFromPr(rest);
      break;
    case 'from-diff':
      await runFromDiff(rest);
      break;
    case 'auto-draft':
      await runAutoDraft(rest);
      break;
    case 'inspect':
      await runInspect(rest);
      break;
    case 'merge':
      await runMerge(rest);
      break;
    case 'revision':
      await runRevision(rest);
      break;
    case 'validate':
      await runValidate(rest);
      break;
    case 'export-html':
      await runExportHtml(rest);
      break;
    case 'summary':
      await runSummary(rest);
      break;
    case 'check':
      await runCheck(rest);
      break;
    case 'prompt': {
      const { flags } = parseCliArgs(rest, COMMAND_FLAG_SPECS.prompt, 'prompt');
      process.stdout.write(buildAgentPrompt(flags.get('target'), flags.get('out')));
      break;
    }
    default:
      console.error(`Unknown command: "${cmd}"\n`);
      printHelp();
      process.exit(1);
  }
}

// Only execute CLI entrypoint when run directly (including via symlinked bin)
function isDirectEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectEntrypoint()) {
  main().catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    process.exit(1);
  });
}
