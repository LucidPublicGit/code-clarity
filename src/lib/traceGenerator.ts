import { CLARITY_WRITING_RULES } from '@shared/writingGuide';
import type {
  AISettings,
  ClarityDocument,
  CodeFile,
  CodeLine,
  DebugTrace,
  InlineAnnotation,
  StackFrame,
  TraceBranch,
  TraceStep,
  WatchVariable,
} from '@shared/schema';
import { extractJsonFromText, runAICompletion } from './aiClient';

export interface GenerateTracesParams {
  doc: ClarityDocument;
  settings: AISettings;
  bridgeOnline: boolean;
}

interface HunkInfo {
  file: CodeFile;
  startLine: number;
  endLine: number;
  lines: CodeLine[];
  symbol: string;
  moduleName: string;
  hasGuard: boolean;
  hasNetwork: boolean;
  hasMutation: boolean;
  guardCondition: string | null;
}

const VALID_ANNOTATION_TONES = new Set(['info', 'mutated', 'warning', 'net']);
const VALID_BRANCH_TONES = new Set(['normal', 'warning', 'danger']);
const VALID_SCOPES = new Set(['local', 'member', 'net', 'global']);

function shortFileName(path: string): string {
  return path.split('/').pop() ?? path;
}

function inferModuleName(path: string): string {
  const parts = path.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return parts[parts.length - 2];
  }
  return 'Core';
}

function inferEnclosingSymbol(file: CodeFile, startLine: number): string {
  const idx = file.lines.findIndex((l) => l.change !== 'removed' && l.lineNumber >= startLine);
  const searchStart = idx >= 0 ? idx : file.lines.length - 1;

  const patterns: RegExp[] = [
    // C++ / Unreal method: ReturnType ClassName::MethodName(
    /(?:^|\s)([A-Za-z_]\w*::[A-Za-z_~]\w*)\s*\(/,
    // TS/JS function declaration
    /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/,
    // TS/JS const/let arrow or fn expression
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/,
    // Python def
    /\bdef\s+([A-Za-z_]\w*)\s*\(/,
    // Go func
    /\bfunc\s+(?:\([^)]+\)\s*)?([A-Za-z_]\w*)\s*\(/,
    // Rust fn
    /\bfn\s+([A-Za-z_]\w*)\s*[<(]/,
    // Generic method definition: [modifiers] name(args) {
    /^\s*(?:public|private|protected|static|async|virtual|override|inline|\w+[\s*&]+)*([A-Za-z_]\w*)\s*\([^;]*\)\s*(?:const\s*)?(?::\s*[\w<>\[\]| ]+)?\s*\{?\s*$/,
  ];

  const ignoredNames = new Set([
    'if',
    'for',
    'while',
    'switch',
    'catch',
    'return',
    'sizeof',
    'check',
    'ensure',
    'else',
  ]);

  for (let i = searchStart; i >= Math.max(0, searchStart - 35); i--) {
    const text = file.lines[i]?.text ?? '';
    for (const pat of patterns) {
      const m = text.match(pat);
      if (m?.[1] && !ignoredNames.has(m[1])) {
        return `${m[1]}()`;
      }
    }
  }

  return `${shortFileName(file.path)}@L${startLine}`;
}

function extractGuardCondition(lines: CodeLine[]): string | null {
  for (const line of lines) {
    const ifMatch = line.text.match(/\bif\s*\(([^)]{1,72})\)/);
    if (ifMatch?.[1]) {
      return ifMatch[1].trim();
    }
    const ensureMatch = line.text.match(/\b(?:check|ensure|assert)\s*\(([^)]{1,72})\)/);
    if (ensureMatch?.[1]) {
      return ensureMatch[1].trim();
    }
  }
  return null;
}

function extractHunks(doc: ClarityDocument): HunkInfo[] {
  const categoryRank: Record<string, number> = {
    core: 0,
    wiring: 1,
    config: 2,
    test: 3,
  };

  const sortedFiles = [...doc.files].sort((a, b) => {
    const rankDiff = (categoryRank[a.category ?? 'core'] ?? 1) - (categoryRank[b.category ?? 'core'] ?? 1);
    if (rankDiff !== 0) return rankDiff;
    return b.additions + b.deletions - (a.additions + a.deletions);
  });

  const hunks: HunkInfo[] = [];

  for (const file of sortedFiles) {
    const validLines = file.lines.filter((l) => l.change !== 'removed');
    if (validLines.length === 0) continue;

    const changedIndices: number[] = [];
    file.lines.forEach((line, idx) => {
      if (line.change !== 'context') changedIndices.push(idx);
    });

    const groups: Array<{ startIdx: number; endIdx: number }> = [];
    for (const idx of changedIndices) {
      const last = groups[groups.length - 1];
      if (last && idx - last.endIdx <= 4) {
        last.endIdx = idx;
      } else {
        groups.push({ startIdx: idx, endIdx: idx });
      }
    }

    if (groups.length === 0) {
      groups.push({ startIdx: 0, endIdx: Math.min(file.lines.length - 1, 8) });
    }

    for (const g of groups.slice(0, 3)) {
      const slice = file.lines.slice(g.startIdx, g.endIdx + 1);
      const nonRemoved = slice.filter((l) => l.change !== 'removed');
      const startLine =
        nonRemoved[0]?.lineNumber ??
        validLines.find((l) => l.lineNumber >= (slice[0]?.lineNumber ?? 1))?.lineNumber ??
        validLines[0].lineNumber;
      const rawEndLine = nonRemoved[nonRemoved.length - 1]?.lineNumber ?? startLine;
      const endLine = Math.max(startLine, Math.min(rawEndLine, startLine + 14));

      const joined = slice.map((l) => l.text).join('\n');
      const guardCondition = extractGuardCondition(slice);
      const hasGuard =
        Boolean(guardCondition) ||
        /\b(if|return\s+false|nullptr|null|undefined|throw|catch|error|reject|guard|valid|canCombine)\b/i.test(
          joined
        );
      const hasNetwork =
        /\b(serialize|net|rpc|server|client|packet|replicate|sync|fetch|request|response|socket)\b/i.test(
          joined
        );
      const hasMutation = /[^=!<>]=[^=]|\+\+|--|\.(push|set|add|clear|reset|assign)\(/i.test(joined);

      hunks.push({
        file,
        startLine,
        endLine,
        lines: nonRemoved.length > 0 ? nonRemoved : slice,
        symbol: inferEnclosingSymbol(file, startLine),
        moduleName: inferModuleName(file.path),
        hasGuard,
        hasNetwork,
        hasMutation,
        guardCondition,
      });
    }
  }

  return hunks;
}

function inferWatchesFromHunk(hunk: HunkInfo, mode: 'happy' | 'edge'): WatchVariable[] {
  const watches: WatchVariable[] = [];
  const seen = new Set<string>();

  const addWatch = (w: WatchVariable) => {
    if (seen.has(w.name) || watches.length >= 4) return;
    seen.add(w.name);
    watches.push(w);
  };

  for (const line of hunk.lines) {
    const text = line.text.trim();
    if (!text || text.startsWith('//') || text.startsWith('/*') || text.startsWith('#')) continue;

    // Assignment pattern: lhs = rhs
    const assignMatch = text.match(
      /(?:(?:const|let|var|auto|bool|int|float|double|uint\d+|F\w+)\s+)?([A-Za-z_][\w.]*)\s*=\s*([^;]+?);?$/
    );
    if (assignMatch) {
      const name = assignMatch[1];
      const rhs = assignMatch[2].trim();
      if (name && !/^(if|for|while|return)$/.test(name)) {
        const isBool = /^b[A-Z]|^(is|has|can|should)[A-Z]/.test(name) || /^(true|false)$/.test(rhs);
        const value =
          mode === 'edge' && isBool
            ? rhs === 'true'
              ? 'false (guard blocked)'
              : 'true (fallback)'
            : rhs.length > 36
              ? `${rhs.slice(0, 33)}...`
              : rhs;
        addWatch({
          name,
          value,
          previousValue: isBool ? (rhs === 'true' ? 'false' : 'true') : 'unset',
          type: isBool ? 'bool' : /^\d+(\.\d+)?f?$/.test(rhs) ? 'number' : undefined,
          changed: true,
          scope: name.includes('.') || /^b[A-Z]/.test(name) ? 'member' : 'local',
        });
      }
    }

    // Condition variable pattern
    const condMatch = text.match(/\bif\s*\(\s*(!?)([A-Za-z_][\w.]*)/);
    if (condMatch) {
      const negated = condMatch[1] === '!';
      const name = condMatch[2];
      if (name && name.length > 1) {
        const happyVal = negated ? 'false' : 'true';
        const edgeVal = negated ? 'true' : 'false';
        addWatch({
          name,
          value: mode === 'happy' ? happyVal : edgeVal,
          previousValue: mode === 'edge' ? happyVal : undefined,
          type: 'bool',
          changed: mode === 'edge',
          scope: hunk.hasNetwork ? 'net' : 'member',
        });
      }
    }
  }

  if (watches.length === 0) {
    addWatch({
      name: hunk.hasNetwork ? 'netPayloadValid' : 'executionState',
      value: mode === 'happy' ? 'READY' : 'FALLBACK_GUARD',
      previousValue: mode === 'edge' ? 'READY' : 'INIT',
      type: 'enum',
      changed: true,
      scope: hunk.hasNetwork ? 'net' : 'local',
    });
    addWatch({
      name: 'activeRange',
      value: `L${hunk.startLine}..L${hunk.endLine}`,
      changed: false,
      scope: 'local',
    });
  }

  return watches;
}

function inferInlineAnnotations(
  hunk: HunkInfo,
  watches: WatchVariable[],
  mode: 'happy' | 'edge'
): InlineAnnotation[] {
  const annotations: InlineAnnotation[] = [];
  const firstWatch = watches[0];

  for (const line of hunk.lines) {
    if (line.change === 'removed') continue;
    const text = line.text.trim();
    if (!text) continue;

    if (annotations.length === 0 && /\bif\s*\(/.test(text)) {
      annotations.push({
        line: line.lineNumber,
        label:
          mode === 'happy'
            ? `branch taken (${hunk.guardCondition ?? 'predicate ok'})`
            : `edge condition tripped (${hunk.guardCondition ?? 'guard failed'})`,
        tone: mode === 'edge' ? 'warning' : 'info',
      });
    } else if (
      annotations.length < 2 &&
      (line.change === 'added' || /[^=!<>]=[^=]/.test(text)) &&
      firstWatch
    ) {
      annotations.push({
        line: line.lineNumber,
        label: `${firstWatch.name} = ${firstWatch.value}`,
        tone: hunk.hasNetwork ? 'net' : mode === 'edge' ? 'warning' : 'mutated',
      });
    }
    if (annotations.length >= 2) break;
  }

  if (annotations.length === 0) {
    annotations.push({
      line: hunk.startLine,
      label: mode === 'happy' ? `executes ${hunk.symbol}` : `edge path enters ${hunk.symbol}`,
      tone: mode === 'edge' ? 'warning' : 'info',
    });
  }

  return annotations;
}

function matchLinkedConcepts(doc: ClarityDocument, hunk: HunkInfo): string[] {
  const fname = shortFileName(hunk.file.path).toLowerCase();
  const sym = hunk.symbol.toLowerCase();
  const ids: string[] = [];
  for (const concept of doc.concepts) {
    const fileMatch = concept.relatedFiles.some(
      (rf) => rf.toLowerCase().includes(fname) || fname.includes(rf.toLowerCase())
    );
    const titleMatch = sym.split(/[^a-z0-9]+/).some((tok) => tok.length > 3 && concept.title.toLowerCase().includes(tok));
    if (fileMatch || titleMatch) {
      ids.push(concept.id);
    }
    if (ids.length >= 2) break;
  }
  return ids;
}

function inferPhaseLabel(hunk: HunkInfo, index: number, total: number, mode: 'happy' | 'edge'): string {
  if (mode === 'edge') {
    if (index === 0) return 'Guard Trigger';
    if (index === total - 1) return 'Recovery / Bailout';
    return hunk.hasNetwork ? 'Desync / Reconcile' : 'Fallback Handling';
  }
  if (hunk.hasNetwork) return 'Serialize & Sync';
  if (index === 0) return 'Entry & Setup';
  if (index === total - 1) return 'Commit State';
  if (hunk.hasGuard) return 'Validate & Dispatch';
  return 'Apply Logic';
}

export function buildDeterministicTraces(doc: ClarityDocument): DebugTrace[] {
  const allHunks = extractHunks(doc);
  if (allHunks.length === 0) return [];

  const ts = Date.now();
  const happyTraceId = `trace-gen-happy-${ts}`;
  const edgeTraceId = `trace-gen-edge-${ts}`;

  // Pick up to 4 diverse hunks for the Happy Path (prefer spreading across files)
  const happyHunks: HunkInfo[] = [];
  const usedFiles = new Set<string>();
  for (const h of allHunks) {
    if (!usedFiles.has(h.file.id)) {
      happyHunks.push(h);
      usedFiles.add(h.file.id);
    }
    if (happyHunks.length >= 4) break;
  }
  for (const h of allHunks) {
    if (happyHunks.length >= 4) break;
    if (!happyHunks.includes(h)) happyHunks.push(h);
  }

  // Pick up to 3 hunks emphasizing guards/network/mutations for the Edge-Case Path
  const edgeCandidates = [...allHunks].sort((a, b) => {
    const scoreA = (a.hasGuard ? 3 : 0) + (a.hasNetwork ? 2 : 0) + (a.hasMutation ? 1 : 0);
    const scoreB = (b.hasGuard ? 3 : 0) + (b.hasNetwork ? 2 : 0) + (b.hasMutation ? 1 : 0);
    return scoreB - scoreA;
  });
  const edgeHunks = edgeCandidates.slice(0, Math.min(3, Math.max(2, edgeCandidates.length)));

  const buildCallStack = (hunks: HunkInfo[], upToIdx: number): StackFrame[] => {
    const frames: StackFrame[] = [];
    for (let i = upToIdx; i >= Math.max(0, upToIdx - 2); i--) {
      const h = hunks[i];
      frames.push({
        fn: h.symbol,
        fileId: h.file.id,
        fileName: shortFileName(h.file.path),
        line: h.startLine,
        module: h.moduleName,
      });
    }
    return frames;
  };

  const edgeSteps: TraceStep[] = edgeHunks.map((hunk, idx) => {
    const stepId = `step-edge-${ts}-${idx + 1}`;
    const watches = inferWatchesFromHunk(hunk, 'edge');
    const annotations = inferInlineAnnotations(hunk, watches, 'edge');
    const fname = shortFileName(hunk.file.path);
    const phase = inferPhaseLabel(hunk, idx, edgeHunks.length, 'edge');
    const condDesc = hunk.guardCondition
      ? `when \`${hunk.guardCondition}\` evaluates to the unexpected/failure side`
      : 'when boundary validation or runtime state diverges from the nominal flow';

    return {
      id: stepId,
      title:
        idx === 0
          ? `Edge condition trips in ${hunk.symbol}`
          : idx === edgeHunks.length - 1
            ? `Safe fallback & state recovery in ${fname}`
            : `Propagate edge-case state across ${fname}`,
      phase,
      fileId: hunk.file.id,
      startLine: hunk.startLine,
      endLine: hunk.endLine,
      narrative: `Execution enters ${hunk.symbol} (${fname}:L${hunk.startLine}–${hunk.endLine}) ${condDesc}. The changed lines ensure state stays bounded instead of leaking invalid mutations downstream.`,
      whyThisMatters:
        hunk.hasNetwork
          ? 'Networked/serialized paths must handle rejected or out-of-order inputs deterministically so client and server never drift.'
          : 'Verifying the failure/edge path confirms early returns and fallback defaults do not leave stale state behind.',
      callStack: buildCallStack(edgeHunks, idx),
      watches,
      inlineAnnotations: annotations,
      linkedConceptIds: matchLinkedConcepts(doc, hunk),
    };
  });

  const happySteps: TraceStep[] = happyHunks.map((hunk, idx) => {
    const stepId = `step-happy-${ts}-${idx + 1}`;
    const watches = inferWatchesFromHunk(hunk, 'happy');
    const annotations = inferInlineAnnotations(hunk, watches, 'happy');
    const fname = shortFileName(hunk.file.path);
    const phase = inferPhaseLabel(hunk, idx, happyHunks.length, 'happy');

    return {
      id: stepId,
      title:
        idx === 0
          ? `Enter ${hunk.symbol} (${fname})`
          : idx === happyHunks.length - 1
            ? `Finalize changed behavior in ${hunk.symbol}`
            : `Step through ${hunk.symbol} in ${fname}`,
      phase,
      fileId: hunk.file.id,
      startLine: hunk.startLine,
      endLine: hunk.endLine,
      narrative: `Under normal execution, control flows into ${hunk.symbol} (${fname}:L${hunk.startLine}–${hunk.endLine}), applying the CL's updated logic cleanly with expected inputs.`,
      whyThisMatters:
        hunk.hasMutation
          ? 'This block mutates core runtime state introduced or revised in this changelist — check invariants before and after.'
          : 'This step connects the modified control flow cleanly to the surrounding subsystem.',
      callStack: buildCallStack(happyHunks, idx),
      watches,
      inlineAnnotations: annotations,
      linkedConceptIds: matchLinkedConcepts(doc, hunk),
    };
  });

  // Wire interactive What-If branches between Happy Path and Edge-Case Path
  const branchOriginIdx = Math.min(
    happySteps.length - 1,
    Math.max(
      0,
      happyHunks.findIndex((h) => h.hasGuard)
    )
  );
  const originHunk = happyHunks[branchOriginIdx];
  if (happySteps[branchOriginIdx] && edgeSteps[0]) {
    const edgeBranch: TraceBranch = {
      id: `branch-to-edge-${ts}`,
      label: originHunk?.guardCondition
        ? `What if (${originHunk.guardCondition}) fails?`
        : 'What if validation or state guard fails?',
      condition: originHunk?.guardCondition
        ? `!(${originHunk.guardCondition})`
        : 'Unexpected input / stale state / rejected frame',
      targetTraceId: edgeTraceId,
      targetStepId: edgeSteps[0].id,
      tone: 'warning',
    };
    happySteps[branchOriginIdx].branches = [edgeBranch];
  }

  // Link Edge-Case final step back to Happy Path so reviewers can compare both flows
  const lastEdgeStep = edgeSteps[edgeSteps.length - 1];
  const resumeHappyStep = happySteps[Math.min(branchOriginIdx, happySteps.length - 1)];
  if (lastEdgeStep && resumeHappyStep) {
    lastEdgeStep.branches = [
      {
        id: `branch-to-happy-${ts}`,
        label: 'Return to nominal Happy Path',
        condition: 'Preconditions satisfied on retry / next tick',
        targetTraceId: happyTraceId,
        targetStepId: resumeHappyStep.id,
        tone: 'normal',
      },
    ];
  }

  return [
    {
      id: happyTraceId,
      title: `${doc.vcs.changelistId}: Nominal Happy Path`,
      badge: 'Happy Path',
      description: `End-to-end walkthrough of the primary changed hunks across ${usedFiles.size} file(s) under valid runtime conditions.`,
      steps: happySteps,
    },
    {
      id: edgeTraceId,
      title: `${doc.vcs.changelistId}: Edge Case & Guard Path`,
      badge: 'Edge Case',
      description: `Failure, boundary-guard, and recovery path exercising defensive checks in ${doc.title}.`,
      steps: edgeSteps,
    },
  ];
}

function resolveFile(doc: ClarityDocument, candidateIdOrPath: unknown): CodeFile {
  if (typeof candidateIdOrPath === 'string' && candidateIdOrPath.trim()) {
    const trimmed = candidateIdOrPath.trim();
    const byId = doc.files.find((f) => f.id === trimmed);
    if (byId) return byId;
    const lower = trimmed.toLowerCase();
    const byPath = doc.files.find(
      (f) => f.path.toLowerCase() === lower || shortFileName(f.path).toLowerCase() === lower
    );
    if (byPath) return byPath;
  }
  return doc.files[0];
}

function clampLineToFile(file: CodeFile, line: unknown, fallback: number): number {
  const validLines = file.lines.filter((l) => l.change !== 'removed').map((l) => l.lineNumber);
  if (validLines.length === 0) return Math.max(1, fallback);
  const minLine = validLines[0];
  const maxLine = validLines[validLines.length - 1];
  const num = typeof line === 'number' && Number.isFinite(line) ? Math.round(line) : fallback;
  return Math.min(maxLine, Math.max(minLine, num));
}

function sanitizeTraces(rawTraces: unknown, doc: ClarityDocument): DebugTrace[] {
  const list = Array.isArray(rawTraces)
    ? rawTraces
    : rawTraces && typeof rawTraces === 'object' && Array.isArray((rawTraces as { traces?: unknown }).traces)
      ? (rawTraces as { traces: unknown[] }).traces
      : null;

  if (!list || list.length === 0 || doc.files.length === 0) return [];

  const ts = Date.now();
  const sanitized: DebugTrace[] = [];

  for (let tIdx = 0; tIdx < list.length; tIdx++) {
    const rawTrace = list[tIdx] as Partial<DebugTrace> | null;
    if (!rawTrace || typeof rawTrace !== 'object' || !Array.isArray(rawTrace.steps) || rawTrace.steps.length === 0) {
      continue;
    }

    const traceId =
      typeof rawTrace.id === 'string' && rawTrace.id.trim()
        ? rawTrace.id.trim()
        : `trace-ai-${ts}-${tIdx + 1}`;

    const steps: TraceStep[] = [];
    for (let sIdx = 0; sIdx < rawTrace.steps.length; sIdx++) {
      const rawStep = rawTrace.steps[sIdx] as Partial<TraceStep> | null;
      if (!rawStep || typeof rawStep !== 'object') continue;

      const file = resolveFile(doc, rawStep.fileId);
      const firstValidLine = file.lines.find((l) => l.change !== 'removed')?.lineNumber ?? 1;
      const startLine = clampLineToFile(file, rawStep.startLine, firstValidLine);
      const endLine = Math.max(startLine, clampLineToFile(file, rawStep.endLine, startLine));

      const callStack: StackFrame[] = Array.isArray(rawStep.callStack)
        ? (rawStep.callStack as unknown[])
            .filter((f): f is Partial<StackFrame> => Boolean(f && typeof f === 'object'))
            .map((f) => {
              const frameFile = resolveFile(doc, f.fileId ?? f.fileName ?? file.id);
              return {
                fn: typeof f.fn === 'string' && f.fn.trim() ? f.fn.trim() : inferEnclosingSymbol(frameFile, startLine),
                fileId: frameFile.id,
                fileName:
                  typeof f.fileName === 'string' && f.fileName.trim()
                    ? f.fileName.trim()
                    : shortFileName(frameFile.path),
                line: clampLineToFile(frameFile, f.line, startLine),
                module: typeof f.module === 'string' && f.module.trim() ? f.module.trim() : undefined,
              };
            })
        : [];

      if (callStack.length === 0) {
        callStack.push({
          fn: inferEnclosingSymbol(file, startLine),
          fileId: file.id,
          fileName: shortFileName(file.path),
          line: startLine,
          module: inferModuleName(file.path),
        });
      }

      const watches: WatchVariable[] = Array.isArray(rawStep.watches)
        ? (rawStep.watches as unknown[])
            .filter((w): w is Partial<WatchVariable> => Boolean(w && typeof w === 'object' && (w as Partial<WatchVariable>).name))
            .map((w) => ({
              name: String(w.name),
              value: w.value !== undefined ? String(w.value) : 'unknown',
              previousValue:
                typeof w.previousValue === 'string' && w.previousValue.length > 0
                  ? w.previousValue
                  : undefined,
              type: typeof w.type === 'string' && w.type.length > 0 ? w.type : undefined,
              changed: Boolean(w.changed),
              scope:
                typeof w.scope === 'string' && VALID_SCOPES.has(w.scope)
                  ? (w.scope as WatchVariable['scope'])
                  : undefined,
            }))
        : [];

      const inlineAnnotations: InlineAnnotation[] | undefined = Array.isArray(rawStep.inlineAnnotations)
        ? (rawStep.inlineAnnotations as unknown[])
            .filter((a): a is Partial<InlineAnnotation> => Boolean(a && typeof a === 'object' && (a as Partial<InlineAnnotation>).label))
            .map((a) => ({
              line: clampLineToFile(file, a.line, startLine),
              label: String(a.label),
              tone:
                typeof a.tone === 'string' && VALID_ANNOTATION_TONES.has(a.tone)
                  ? (a.tone as InlineAnnotation['tone'])
                  : 'info',
            }))
        : undefined;

      const branches: TraceBranch[] | undefined = Array.isArray(rawStep.branches)
        ? (rawStep.branches as unknown[])
            .filter(
              (b): b is Partial<TraceBranch> =>
                Boolean(
                  b &&
                    typeof b === 'object' &&
                    (b as Partial<TraceBranch>).label &&
                    (b as Partial<TraceBranch>).targetTraceId
                )
            )
            .map((b, bIdx) => ({
              id:
                typeof b.id === 'string' && b.id.trim()
                  ? b.id.trim()
                  : `branch-${traceId}-${sIdx}-${bIdx}`,
              label: String(b.label),
              condition: typeof b.condition === 'string' ? b.condition : 'Alternative runtime condition',
              targetTraceId: String(b.targetTraceId),
              targetStepId:
                typeof b.targetStepId === 'string' && b.targetStepId.trim()
                  ? b.targetStepId.trim()
                  : undefined,
              tone:
                typeof b.tone === 'string' && VALID_BRANCH_TONES.has(b.tone)
                  ? (b.tone as TraceBranch['tone'])
                  : 'warning',
            }))
        : undefined;

      const validConceptIds = new Set(doc.concepts.map((c) => c.id));
      const linkedConceptIds = Array.isArray(rawStep.linkedConceptIds)
        ? rawStep.linkedConceptIds
            .filter((cid): cid is string => typeof cid === 'string' && validConceptIds.has(cid))
        : undefined;

      steps.push({
        id:
          typeof rawStep.id === 'string' && rawStep.id.trim()
            ? rawStep.id.trim()
            : `step-${traceId}-${sIdx + 1}`,
        title:
          typeof rawStep.title === 'string' && rawStep.title.trim()
            ? rawStep.title.trim()
            : `Step ${sIdx + 1}: ${shortFileName(file.path)}`,
        phase:
          typeof rawStep.phase === 'string' && rawStep.phase.trim()
            ? rawStep.phase.trim()
            : `Phase ${sIdx + 1}`,
        fileId: file.id,
        startLine,
        endLine,
        narrative:
          typeof rawStep.narrative === 'string' && rawStep.narrative.trim()
            ? rawStep.narrative.trim()
            : `Executes ${shortFileName(file.path)} lines ${startLine}–${endLine}.`,
        whyThisMatters:
          typeof rawStep.whyThisMatters === 'string' && rawStep.whyThisMatters.trim()
            ? rawStep.whyThisMatters.trim()
            : 'Key state transition introduced in this changelist.',
        callStack,
        watches,
        inlineAnnotations: inlineAnnotations && inlineAnnotations.length > 0 ? inlineAnnotations : undefined,
        branches: branches && branches.length > 0 ? branches : undefined,
        linkedConceptIds: linkedConceptIds && linkedConceptIds.length > 0 ? linkedConceptIds : undefined,
      });
    }

    if (steps.length > 0) {
      sanitized.push({
        id: traceId,
        title:
          typeof rawTrace.title === 'string' && rawTrace.title.trim()
            ? rawTrace.title.trim()
            : tIdx === 0
              ? 'Happy Path'
              : 'Edge Case Path',
        badge:
          typeof rawTrace.badge === 'string' && rawTrace.badge.trim()
            ? rawTrace.badge.trim()
            : tIdx === 0
              ? 'Happy Path'
              : 'Edge Case',
        description:
          typeof rawTrace.description === 'string' && rawTrace.description.trim()
            ? rawTrace.description.trim()
            : `Execution trace for ${doc.vcs.changelistId}.`,
        steps,
      });
    }
  }

  // Validate branch targets and ensure cross-linking if 2+ traces exist
  const validTraceMap = new Map<string, DebugTrace>();
  for (const t of sanitized) validTraceMap.set(t.id, t);
  for (const existing of doc.traces) {
    if (!validTraceMap.has(existing.id)) validTraceMap.set(existing.id, existing);
  }

  let hasAnyBranch = false;
  for (const trace of sanitized) {
    for (const step of trace.steps) {
      if (!step.branches) continue;
      step.branches = step.branches
        .filter((b) => validTraceMap.has(b.targetTraceId))
        .map((b) => {
          const targetTrace = validTraceMap.get(b.targetTraceId)!;
          const validStep =
            b.targetStepId && targetTrace.steps.some((s) => s.id === b.targetStepId)
              ? b.targetStepId
              : targetTrace.steps[0]?.id;
          return { ...b, targetStepId: validStep };
        });
      if (step.branches.length === 0) {
        step.branches = undefined;
      } else {
        hasAnyBranch = true;
      }
    }
  }

  if (!hasAnyBranch && sanitized.length >= 2) {
    const primary = sanitized[0];
    const secondary = sanitized[1];
    const pivotIdx = Math.min(1, primary.steps.length - 1);
    if (primary.steps[pivotIdx] && secondary.steps[0]) {
      primary.steps[pivotIdx].branches = [
        {
          id: `branch-auto-${ts}`,
          label: `Explore ${secondary.badge}: ${secondary.title}`,
          condition: 'Alternative / edge-case condition triggered',
          targetTraceId: secondary.id,
          targetStepId: secondary.steps[0].id,
          tone: 'warning',
        },
      ];
    }
  }

  return sanitized;
}

function buildLineNumberedDiffContext(doc: ClarityDocument): string {
  const prioritizedFiles = [...doc.files].sort((a, b) => {
    const score = (f: CodeFile) =>
      (f.category === 'core' ? 1000 : f.category === 'wiring' ? 400 : 0) + f.additions + f.deletions;
    return score(b) - score(a);
  });

  const fileSections = prioritizedFiles.slice(0, 12).map((file) => {
    // Only send changed lines + 2 lines of surrounding context to minimize tokens
    const nonRemoved = file.lines.filter((l) => l.change !== 'removed');
    const keep = new Set<number>();
    nonRemoved.forEach((l, idx) => {
      if (l.change !== 'context') {
        for (let d = -2; d <= 2; d++) {
          const near = idx + d;
          if (near >= 0 && near < nonRemoved.length) keep.add(near);
        }
      }
    });
    const chosen =
      keep.size > 0
        ? nonRemoved.filter((_, idx) => keep.has(idx))
        : nonRemoved.slice(0, 40);
    const lines = chosen
      .slice(0, 65)
      .map((l) => `${l.change === 'added' ? '+' : ' '}L${l.lineNumber}:${l.text.trimEnd()}`)
      .join('\n');
    return `FILE id="${file.id}" path="${file.path}" (+${file.additions}/-${file.deletions})\n${lines}`;
  });

  const conceptList =
    doc.concepts.length > 0
      ? `conceptIds: ${doc.concepts.map((c) => `${c.id} (${c.title})`).join('; ')}`
      : '';

  return [
    `CL: ${doc.vcs.changelistId} — ${doc.title}`,
    `Summary: ${doc.summary}`,
    `fileIds: ${doc.files.map((f) => f.id).join(', ')}`,
    conceptList,
    fileSections.join('\n\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function generateTracesFromCL({
  doc,
  settings,
  bridgeOnline,
}: GenerateTracesParams): Promise<DebugTrace[]> {
  if (doc.files.length === 0) {
    return [];
  }

  if (settings.provider === 'demo') {
    await new Promise((r) => setTimeout(r, 320));
    return buildDeterministicTraces(doc);
  }

  const systemPrompt = `Generate 2 interactive execution traces as a JSON array: [Happy Path (3-5 steps), Edge Case / Error Path (2-4 steps)].
${CLARITY_WRITING_RULES}
Rules:
- Use exact fileIds and real line numbers from the diff.
- narrative: 1-2 short plain sentences; whyThisMatters: 1 impact sentence (never repeat narrative).
- inlineAnnotations: <=6 words; include >=1 branch linking Happy Path to Edge Case (exact targetTraceId/targetStepId).
Schema: [{"id","title","badge","description","steps":[{"id","title","phase","fileId","startLine","endLine","narrative","whyThisMatters","callStack":[{"fn","fileId","fileName","line","module?"}],"watches":[{"name","value","previousValue?","type?","changed?","scope?"}],"inlineAnnotations?":[{"line","label","tone?"}],"branches?":[{"id","label","condition","targetTraceId","targetStepId","tone?"}],"linkedConceptIds?":["conceptId"]}]}]`;

  const userPrompt = `Generate the 2 interactive DebugTrace scenarios (Happy Path + Edge Case / Error Path) for this changelist:\n\n${buildLineNumberedDiffContext(doc)}`;

  const raw = await runAICompletion({
    settings,
    systemPrompt,
    userPrompt,
    doc,
    focus: 'Generate Execution Traces',
    bridgeOnline,
  });

  const parsed = extractJsonFromText<unknown>(raw);
  const sanitized = sanitizeTraces(parsed, doc);
  if (sanitized.length > 0) {
    return sanitized;
  }

  throw new Error(
    'AI trace generator returned output that did not match this changelist’s files or trace schema. Retry or switch models in AI Settings (Offline Demo uses deterministic local trace generation).'
  );
}
