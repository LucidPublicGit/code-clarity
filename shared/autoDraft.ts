/**
 * Pure, zero-token deterministic heuristic auto-drafter for Code Clarity bundles.
 * Safe for both browser studio and Node CLI/server environments (zero `node:*` imports).
 */

import { inferFileCategory } from './diffParser';
import type {
  AssumptionItem,
  ChangeMap,
  ClarityDocument,
  CodeFile,
  ConceptProposal,
  DebugTrace,
  DesignDecision,
  PresentationSlide,
  TraceStep,
  VerificationCase,
  VerificationReport,
} from './schema';

export interface AutoDraftOptions {
  /** Override ISO timestamp (defaults to `new Date().toISOString()`). */
  now?: string;
}

export interface AutoDraftSummary {
  categorizedFiles: number;
  changeMapAdded: boolean;
  assumptionsAdded: number;
  decisionsAdded: number;
  verificationAdded: boolean;
  conceptProposalsAdded: number;
  tracesDrafted: boolean;
  presentationAdded: boolean;
  sectionsPopulated: string[];
}

export interface AutoDraftResult {
  doc: ClarityDocument;
  summary: AutoDraftSummary;
}

interface CompactHunk {
  startLine: number;
  endLine: number;
  symbol: string;
  preview: string;
  addedCount: number;
  removedCount: number;
}

function shortName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

function getFileLineBounds(file: CodeFile | undefined): { min: number; max: number } | null {
  if (!file || file.lines.length === 0) return null;
  const nonRemoved = file.lines
    .filter((l) => l.change !== 'removed' && Number.isInteger(l.lineNumber) && l.lineNumber >= 1)
    .map((l) => l.lineNumber);
  const candidates =
    nonRemoved.length > 0
      ? nonRemoved
      : file.lines
          .filter((l) => Number.isInteger(l.lineNumber) && l.lineNumber >= 1)
          .map((l) => l.lineNumber);
  if (candidates.length === 0) return { min: 1, max: 1 };
  return {
    min: Math.min(...candidates),
    max: Math.max(...candidates),
  };
}

function clampLine(file: CodeFile | undefined, line: number): number {
  const safeInput = Number.isFinite(line) ? Math.max(1, Math.round(line)) : 1;
  const bounds = getFileLineBounds(file);
  if (!bounds) return safeInput;
  return Math.min(bounds.max, Math.max(bounds.min, safeInput));
}

function clampTraceStepLines(
  step: TraceStep,
  fileMap: Map<string, CodeFile>,
  fallbackFile: CodeFile | undefined
): TraceStep {
  const targetFile = fileMap.get(step.fileId) ?? fallbackFile;
  const startLine = clampLine(targetFile, step.startLine);
  const endLine = Math.max(startLine, clampLine(targetFile, step.endLine));
  return {
    ...step,
    fileId: targetFile?.id ?? step.fileId,
    startLine,
    endLine,
    callStack: (step.callStack ?? []).map((frame) => {
      const frameFile = fileMap.get(frame.fileId) ?? targetFile;
      return {
        ...frame,
        fileId: frameFile?.id ?? frame.fileId,
        fileName: frame.fileName || (frameFile ? shortName(frameFile.path) : 'unknown'),
        line: clampLine(frameFile, frame.line),
      };
    }),
    inlineAnnotations: step.inlineAnnotations?.map((ann) => ({
      ...ann,
      line: clampLine(targetFile, ann.line),
    })),
  };
}

function inferSymbolNear(file: CodeFile, targetLine: number): string {
  for (let i = file.lines.length - 1; i >= 0; i--) {
    const l = file.lines[i];
    if (l.change === 'removed' || l.lineNumber > targetLine) continue;
    const t = l.text.trim();
    const cpp = t.match(/([A-Za-z_]\w*::[A-Za-z_~]\w*)\s*\(/);
    if (cpp) return cpp[1];
    const fn = t.match(/(?:async\s+)?(?:function|def|fn|func)\s+([A-Za-z_]\w*)/);
    if (fn) return fn[1];
    const cls = t.match(/^(?:export\s+)?(?:class|struct|interface|enum)\s+([A-Za-z_]\w*)/);
    if (cls) return cls[1];
    const method = t.match(
      /^(?:public|private|protected|virtual|static|export)?\s*(?:[\w:<>*&\s]+)\s+([A-Za-z_]\w*)\s*\([^;]*$/
    );
    if (method && !/^(if|for|while|switch|catch|return)$/.test(method[1])) return method[1];
  }
  return shortName(file.path);
}

function extractCompactHunks(file: CodeFile): CompactHunk[] {
  const hunks: CompactHunk[] = [];
  let startIdx = -1;

  const pushRange = (from: number, to: number) => {
    const slice = file.lines.slice(from, to + 1);
    const nonRemoved = slice.filter((l) => l.change !== 'removed');
    const first = nonRemoved[0] ?? slice[0];
    const last = nonRemoved[nonRemoved.length - 1] ?? slice[slice.length - 1];
    if (!first || !last) return;
    const added = slice.filter((l) => l.change === 'added');
    const previewLine =
      added.find((l) => {
        const t = l.text.trim();
        return t.length > 0 && !t.startsWith('//') && !t.startsWith('/*') && t !== '{' && t !== '}';
      }) ??
      added[0] ??
      first;
    const startLine = clampLine(file, first.lineNumber);
    const endLine = Math.max(startLine, clampLine(file, last.lineNumber));
    hunks.push({
      startLine,
      endLine,
      symbol: inferSymbolNear(file, startLine),
      preview: previewLine.text.trim().slice(0, 72),
      addedCount: added.length,
      removedCount: slice.filter((l) => l.change === 'removed').length,
    });
  };

  for (let i = 0; i < file.lines.length; i++) {
    const isChanged = file.lines[i].change !== 'context';
    if (isChanged && startIdx === -1) {
      startIdx = i;
    } else if (!isChanged && startIdx !== -1) {
      // Allow 2-line context gap inside same hunk
      const nextChanged =
        (file.lines[i + 1] && file.lines[i + 1].change !== 'context') ||
        (file.lines[i + 2] && file.lines[i + 2].change !== 'context');
      if (!nextChanged) {
        pushRange(startIdx, i - 1);
        startIdx = -1;
      }
    }
  }
  if (startIdx !== -1) pushRange(startIdx, file.lines.length - 1);
  return hunks;
}

const IGNORED_SYMBOLS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'return',
  'catch',
  'sizeof',
  'typeof',
  'new',
  'super',
  'export',
  'import',
  'async',
  'await',
  'const',
  'let',
  'var',
]);

function extractSymbolsFromFile(file: CodeFile, limit = 6): string[] {
  const found = new Set<string>();
  const re =
    /\b(?:function|class|struct|interface|type|enum|def|fn|func)\s+([A-Za-z_][A-Za-z0-9_:]{2,40})|\b([A-Za-z_]\w*::[A-Za-z_~]\w*)\s*\(|\b([A-Za-z_][A-Za-z0-9_]{2,32})\s*\(/g;

  for (const line of file.lines) {
    if (line.change === 'context') continue;
    re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(line.text)) !== null) {
      const sym = (match[1] || match[2] || match[3] || '').trim();
      if (sym && !IGNORED_SYMBOLS.has(sym.toLowerCase())) {
        found.add(sym);
        if (found.size >= limit) return Array.from(found);
      }
    }
  }
  return Array.from(found);
}

const HIGH_RISK_BOUNDARY_RE =
  /\b(net|network|rpc|socket|serialize|netserialize|servermove|auth|security|crypto|token|permission|eval|innerhtml|execfile|spawn|child_process)\b/i;

function inferAutoBoundarySeverity(
  files: CodeFile[],
  isCoreBoundary: boolean
): 'high' | 'medium' | 'low' {
  const touchesSensitive = files.some(
    (f) =>
      HIGH_RISK_BOUNDARY_RE.test(f.path) ||
      f.lines.some((l) => l.change === 'added' && HIGH_RISK_BOUNDARY_RE.test(l.text))
  );
  if (touchesSensitive && (isCoreBoundary || files.some((f) => f.category === 'core'))) {
    return 'high';
  }
  return 'medium';
}

/**
 * Pure, deterministic heuristic auto-drafter.
 * Populates missing `changeMap`, static-check `assumptions`, draft `decisions`,
 * `verification` checklist, pending `conceptProposals`, baseline `traces`, and
 * `presentation` slides without overwriting already-authored content.
 */
export function applyAutoDraft(
  base: ClarityDocument,
  options?: AutoDraftOptions
): AutoDraftResult {
  let categorizedFiles = 0;
  const files: CodeFile[] = base.files.map((f) => {
    if (f.category) return f;
    categorizedFiles += 1;
    return {
      ...f,
      category: inferFileCategory(f.path),
    };
  });

  const subsystems = Array.from(
    new Set(
      files.map((f) => {
        const clean = f.path.replace(/^\/\//, '');
        const parts = clean.split(/[/\\]/).filter(Boolean);
        return parts.length >= 2 ? parts[parts.length - 2] : parts[0] || 'Root';
      })
    )
  ).slice(0, 5);

  const totalDelta = base.vcs.stats.additions + base.vcs.stats.deletions;
  const blastRadius: ChangeMap['blastRadius'] =
    files.length >= 8 || totalDelta >= 400
      ? 'high'
      : files.length >= 3 || totalDelta >= 120
        ? 'medium'
        : 'low';

  const coreFiles = files.filter((f) => f.category === 'core');
  const wiringFiles = files.filter((f) => f.category === 'wiring');
  const testFiles = files.filter((f) => f.category === 'test');
  const configFiles = files.filter((f) => f.category === 'config');
  const orderedFiles = [...coreFiles, ...wiringFiles, ...testFiles, ...configFiles];

  const sectionsPopulated: string[] = [];

  // 1. ChangeMap (only if absent)
  let changeMapAdded = false;
  let changeMap: ChangeMap | undefined = base.changeMap;
  if (!changeMap) {
    const boundaries: ChangeMap['boundaries'] = [];
    if (wiringFiles.length > 0 && coreFiles.length > 0) {
      const boundaryFiles = [wiringFiles[0], coreFiles[0]];
      boundaries.push({
        id: 'bnd-auto-wiring-core',
        from: 'Interfaces / Headers',
        to: 'Core Implementation',
        protocol: 'Contract / Method Signatures',
        riskNote: 'Verify header/interface changes match all callers and serialization rules.',
        severity: inferAutoBoundarySeverity(boundaryFiles, true),
        fileIds: boundaryFiles.map((f) => f.id),
      });
    }
    if (coreFiles.length > 0 && testFiles.length > 0) {
      const boundaryFiles = [coreFiles[0], testFiles[0]];
      boundaries.push({
        id: 'bnd-auto-core-tests',
        from: 'Core Implementation',
        to: 'Automated Tests',
        protocol: 'Test Assertions',
        riskNote: 'Ensure edge cases added in core logic have matching assertions.',
        severity: inferAutoBoundarySeverity(boundaryFiles, false),
        fileIds: boundaryFiles.map((f) => f.id),
      });
    }
    if (boundaries.length === 0 && files.length > 0) {
      const boundaryFiles = files.slice(0, 2);
      boundaries.push({
        id: 'bnd-auto-primary',
        from: subsystems[0] || 'Module Entry',
        to: subsystems[1] || 'State Update',
        protocol: 'Direct Function Flow',
        riskNote: 'Check input assumptions and state cleanup across changed hunks.',
        severity: inferAutoBoundarySeverity(boundaryFiles, true),
        fileIds: boundaryFiles.map((f) => f.id),
      });
    }

    changeMap = {
      summary: `Touches ${files.length} file(s) (+${base.vcs.stats.additions}/-${base.vcs.stats.deletions}) across ${subsystems.join(', ') || 'the repository'}.`,
      blastRadius,
      subsystems,
      boundaries,
      origin: 'auto-draft',
    };
    changeMapAdded = true;
    sectionsPopulated.push('changeMap');
  }

  // 2. Static heuristic assumptions (only if none present)
  const assumptions: AssumptionItem[] = [...(base.assumptions ?? [])];
  let assumptionsAdded = 0;
  if (assumptions.length === 0) {
    const checks: Array<{
      pattern: RegExp;
      category: AssumptionItem['category'];
      severity: AssumptionItem['severity'];
      statement: string;
      ifViolated: string;
      guardOrMitigation: string;
    }> = [
      {
        pattern: /\b(static_cast|reinterpret_cast|as\s+any)\b/,
        category: 'lifetime',
        severity: 'high',
        statement: 'Downcast / type assertion assumes the concrete runtime type always matches.',
        ifViolated: 'Invalid cast causes memory corruption, crash, or silent undefined behavior.',
        guardOrMitigation: 'Check in diff: verify constructor/factory guarantees or replace with a checked cast.',
      },
      {
        pattern: /\b(NetSerialize|Serialize|ServerMove|RPC|fetch\(|socket)\b/i,
        category: 'networking',
        severity: 'high',
        statement: 'Network read/write order and validation remain symmetric under packet loss.',
        ifViolated: 'Malformed or out-of-order packets cause desync or stream errors.',
        guardOrMitigation: 'Check in diff: verify save/load symmetry and test under simulated lag and packet loss.',
      },
      {
        pattern: /\b(mutex|lock|atomic|async|await|Promise|Thread)\b/,
        category: 'threading',
        severity: 'medium',
        statement: 'Concurrent or async access observes consistent shared state.',
        ifViolated: 'Race conditions cause flaky bugs or stale reads under load.',
        guardOrMitigation: 'Check in diff: confirm thread ownership and cancellation/ordering guarantees.',
      },
      {
        pattern: /\b(eval\(|innerHTML|dangerouslySetInnerHTML|execFile|spawn\(|child_process)\b/,
        category: 'security',
        severity: 'high',
        statement: 'Dynamic execution or HTML/shell inputs are strictly validated and escaped.',
        ifViolated: 'Untrusted input can trigger injection, XSS, or arbitrary command execution.',
        guardOrMitigation: 'Check in diff: confirm untrusted inputs are sanitized and safe parameterized APIs are used.',
      },
    ];

    for (const check of checks) {
      for (const file of files) {
        const hit = file.lines.find((l) => l.change === 'added' && check.pattern.test(l.text));
        if (hit) {
          const hitLine = clampLine(file, hit.lineNumber);
          assumptions.push({
            id: `asm-auto-${assumptions.length + 1}`,
            statement: check.statement,
            category: check.category,
            severity: check.severity,
            ifViolated: check.ifViolated,
            guardOrMitigation: check.guardOrMitigation,
            status: 'unverified',
            origin: 'auto-draft',
            anchor: {
              fileId: file.id,
              filePath: file.path,
              startLine: hitLine,
              endLine: hitLine,
              label: `${shortName(file.path)}:${hitLine}`,
            },
          });
          assumptionsAdded += 1;
          break;
        }
      }
    }
    if (assumptionsAdded > 0) {
      sectionsPopulated.push('assumptions');
    }
  }

  // 3. Draft design decisions (only if none present and files exist)
  let decisions: DesignDecision[] | undefined = base.decisions;
  let decisionsAdded = 0;
  if ((!decisions || decisions.length === 0) && files.length > 0) {
    const draftedDecisions: DesignDecision[] = [];
    if (wiringFiles.length > 0 && coreFiles.length > 0) {
      const wiringNames = wiringFiles.slice(0, 2).map((f) => shortName(f.path)).join(', ');
      const coreNames = coreFiles.slice(0, 2).map((f) => shortName(f.path)).join(', ');
      draftedDecisions.push({
        id: 'dec-auto-boundary',
        title: 'Keep Interface Wiring Separated from Core Behavior',
        context: `This changelist modifies both interface/wiring files (${wiringNames}) and core implementation (${coreNames}).`,
        chosenApproach: `Update contract definitions in ${wiringFiles.length} wiring file(s) while confining logic changes to ${coreFiles.length} core file(s).`,
        rationale:
          'Preserves caller clarity and lets reviewers verify signature compatibility independently from behavioral changes.',
        alternatives: [
          {
            name: 'Inline logic directly at call sites',
            summary: 'Avoid updating shared contracts by duplicating handling across callers.',
            pros: ['Avoids touching shared interface files'],
            cons: ['Duplicates edge-case handling and increases drift risk'],
            rejectedBecause: 'Centralizing contract and core logic reduces long-term maintenance bugs.',
          },
        ],
        origin: 'auto-draft',
      });
    } else {
      const primaryArea = subsystems[0] || shortName(files[0].path);
      const topFileNames = orderedFiles.slice(0, 3).map((f) => shortName(f.path)).join(', ');
      draftedDecisions.push({
        id: 'dec-auto-scope',
        title: `Localized Change Scope in ${primaryArea}`,
        context: `Changes touch ${files.length} file(s) (+${base.vcs.stats.additions}/-${base.vcs.stats.deletions}) centered on ${topFileNames}.`,
        chosenApproach: `Apply targeted updates directly within ${topFileNames} (${blastRadius} blast radius).`,
        rationale:
          'Keeps the diff focused and easy to audit without coupling unrelated modules into this review.',
        alternatives: [
          {
            name: 'Broader cross-module refactor',
            summary: 'Restructure adjacent modules alongside this change.',
            pros: ['Could clean up surrounding legacy patterns'],
            cons: ['Larger review footprint and higher regression risk'],
            rejectedBecause: 'Out of scope for a focused, reviewable changelist.',
          },
        ],
        origin: 'auto-draft',
      });
    }
    decisions = draftedDecisions;
    decisionsAdded = draftedDecisions.length;
    sectionsPopulated.push('decisions');
  }

  // 4. Draft verification report (only if absent and files exist)
  let verification: VerificationReport | undefined = base.verification;
  let verificationAdded = false;
  if (!verification && files.length > 0) {
    const cases: VerificationCase[] = [];
    if (testFiles.length > 0) {
      const testList = testFiles.slice(0, 3).map((f) => shortName(f.path)).join(', ');
      cases.push({
        id: 'ver-auto-tests',
        name: `Run automated tests (${testList})`,
        kind: 'automated',
        status: 'pending',
        commandOrSetup: `Execute test suite covering ${testList}`,
        result: 'Pending test run confirmation.',
      });
    }
    const reviewTarget = (coreFiles.length > 0 ? coreFiles : files)
      .slice(0, 3)
      .map((f) => shortName(f.path))
      .join(', ');
    cases.push({
      id: 'ver-auto-walkthrough',
      name: `Verify changed hunks & edge cases (${reviewTarget})`,
      kind: 'manual',
      status: 'pending',
      result: 'Pending reviewer walkthrough and edge-case verification.',
    });

    verification = {
      summary: `Auto-drafted verification checklist covering ${testFiles.length} test file(s) and ${coreFiles.length || files.length} implementation file(s).`,
      cases,
      origin: 'auto-draft',
    };
    verificationAdded = true;
    sectionsPopulated.push('verification');
  }

  // 5. Draft pending concept proposals (only if empty or still on the generic imported placeholder, and no confirmed concepts exist yet)
  let conceptProposals: ConceptProposal[] = base.conceptProposals;
  let conceptProposalsAdded = 0;
  const isDefaultSeededProposals =
    base.conceptProposals.length === 0 ||
    (base.conceptProposals.length === 1 && base.conceptProposals[0].id === 'prop-imported-1');
  if (isDefaultSeededProposals && base.concepts.length === 0 && files.length > 0) {
    const draftedProposals: ConceptProposal[] = [];
    const seenTitles = new Set<string>();

    const candidates = (coreFiles.length > 0 ? coreFiles : orderedFiles).slice(0, 3);
    for (const file of candidates) {
      const symbols = extractSymbolsFromFile(file, 4);
      const fileShort = shortName(file.path);
      const primarySym = symbols[0];
      const title = primarySym
        ? `State & Boundary Contract around ${primarySym}`
        : `Change Flow in ${fileShort}`;
      const key = title.toLowerCase();
      if (seenTitles.has(key)) continue;
      seenTitles.add(key);

      draftedProposals.push({
        id: `prop-auto-${draftedProposals.length + 1}`,
        title,
        category:
          file.category === 'core'
            ? 'Core Logic'
            : file.category === 'wiring'
              ? 'Interfaces & Wiring'
              : file.category === 'test'
                ? 'Verification'
                : 'Configuration',
        difficulty: file.additions + file.deletions >= 60 ? 'deep-dive' : 'intermediate',
        relevance: `Explains how ${fileShort} (+${file.additions}/-${file.deletions}) updates behavior and preserves invariants across callers.`,
        touchedSymbols: symbols.slice(0, 3),
        status: 'pending',
        origin: 'auto-draft',
      });
    }

    if (draftedProposals.length > 0) {
      conceptProposals = draftedProposals;
      conceptProposalsAdded = draftedProposals.length;
      sectionsPopulated.push('conceptProposals');
    }
  }

  // 6. Deterministic baseline traces if only auto-seeded or empty
  const fileMap = new Map(files.map((f) => [f.id, f]));
  let traces: DebugTrace[] = base.traces;
  let tracesDrafted = false;
  const isDefaultSeeded =
    traces.length === 0 || (traces.length === 1 && traces[0].id === 'trace-imported-overview');
  if (isDefaultSeeded && files.length > 0) {
    const pickedHunks: Array<{ file: CodeFile; hunk: CompactHunk }> = [];
    for (const file of orderedFiles) {
      for (const hunk of extractCompactHunks(file).slice(0, 2)) {
        if (pickedHunks.length < 5) pickedHunks.push({ file, hunk });
      }
    }
    if (pickedHunks.length > 0) {
      const steps: TraceStep[] = pickedHunks.map(({ file, hunk }, idx) =>
        clampTraceStepLines(
          {
            id: `step-draft-${idx + 1}`,
            title: `${hunk.symbol} (${shortName(file.path)})`,
            phase:
              idx === 0 ? 'Entry' : idx === pickedHunks.length - 1 ? 'Result' : `Step ${idx + 1}`,
            fileId: file.id,
            startLine: hunk.startLine,
            endLine: hunk.endLine,
            narrative: `Executes updated logic in ${hunk.symbol} (+${hunk.addedCount}/-${hunk.removedCount} lines).`,
            whyThisMatters: 'Verify inputs, side effects, and edge cases in this block.',
            callStack: [
              {
                fn: hunk.symbol,
                fileId: file.id,
                fileName: shortName(file.path),
                line: hunk.startLine,
              },
            ],
            watches: [
              {
                name: 'hunkDelta',
                value: `+${hunk.addedCount}/-${hunk.removedCount}`,
                type: 'lines',
                changed: true,
                scope: 'local',
              },
            ],
          },
          fileMap,
          files[0]
        )
      );
      traces = [
        {
          id: 'trace-auto-draft',
          title: 'Primary Flow (Auto-Drafted)',
          badge: `${steps.length} Steps · Draft`,
          description:
            'Deterministically extracted from changed hunks. Enrich narratives via patch merge or AI.',
          steps,
          origin: 'auto-draft',
        },
      ];
      tracesDrafted = true;
      sectionsPopulated.push('traces');
    } else if (traces.length > 0) {
      traces = traces.map((t) => ({
        ...t,
        steps: t.steps.map((s) => clampTraceStepLines(s, fileMap, files[0])),
      }));
    }
  }

  // 7. Default presentation slides if absent
  let presentationAdded = false;
  let presentation: PresentationSlide[] | undefined = base.presentation;
  if (!presentation) {
    presentation = [
      {
        id: 'slide-overview',
        kind: 'overview',
        title: base.title,
        subtitle: base.vcs.changelistId,
        enabled: true,
      },
      {
        id: 'slide-map',
        kind: 'change-map',
        title: 'Scope & Boundaries',
        subtitle: `${changeMap?.blastRadius ?? blastRadius} blast radius`,
        enabled: true,
      },
      ...(traces[0]?.steps.slice(0, 3).map((s, idx) => ({
        id: `slide-step-${idx + 1}`,
        kind: 'trace-step' as const,
        title: s.title,
        subtitle: `${traces[0].title} · Step ${idx + 1}`,
        traceId: traces[0].id,
        refId: s.id,
        enabled: true,
      })) ?? []),
      { id: 'slide-qa', kind: 'qa', title: 'Questions & Next Steps', enabled: true },
    ];
    presentationAdded = true;
    sectionsPopulated.push('presentation');
  }

  const doc: ClarityDocument = {
    ...base,
    updatedAt: options?.now ?? new Date().toISOString(),
    files,
    conceptProposals,
    changeMap,
    assumptions,
    decisions,
    verification,
    traces,
    presentation,
  };

  return {
    doc,
    summary: {
      categorizedFiles,
      changeMapAdded,
      assumptionsAdded,
      decisionsAdded,
      verificationAdded,
      conceptProposalsAdded,
      tracesDrafted,
      presentationAdded,
      sectionsPopulated,
    },
  };
}

/**
 * Convenience wrapper returning only the auto-drafted `ClarityDocument`.
 */
export function autoDraftBundle(
  base: ClarityDocument,
  options?: AutoDraftOptions
): ClarityDocument {
  return applyAutoDraft(base, options).doc;
}
