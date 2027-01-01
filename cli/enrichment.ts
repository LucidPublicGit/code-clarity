import type {
  AssumptionItem,
  ChangeMap,
  ClarityDocument,
  CodeAnchor,
  CodeFile,
  ConceptBreakdown,
  ConceptProposal,
  DebugTrace,
  DesignDecision,
  FileCategory,
  GlossaryTerm,
  LearningBlock,
  PresentationSlide,
  QAItem,
  TraceStep,
  VerificationReport,
} from '../shared/schema';
import { applyAutoDraft, type AutoDraftOptions } from '../shared/autoDraft';
import { inferFileCategory } from '../shared/diffParser';
import { analyzeDocumentReadability, type ReadabilityReport } from '../shared/readability';
import { summarizeRiskDispositions } from '../shared/riskSemantics';

export interface MergeEnrichmentOptions {
  mode?: 'replace' | 'append';
}

export interface ClarityEnrichmentPatch {
  title?: string;
  summary?: string;
  author?: string;
  fileMeta?: Record<string, { category?: FileCategory; summary?: string }>;
  conceptProposals?: Array<Partial<ConceptProposal> & { title: string; relevance: string }>;
  concepts?: ConceptBreakdown[];
  traces?: DebugTrace[];
  qa?: Array<Partial<QAItem> & { question: string }>;
  changeMap?: ChangeMap;
  assumptions?: AssumptionItem[];
  decisions?: DesignDecision[];
  verification?: VerificationReport;
  presentation?: PresentationSlide[];
  glossary?: GlossaryTerm[];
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

  let checkPrompt = step.checkPrompt;
  if (checkPrompt?.pinpoint) {
    const pinpoint = checkPrompt.pinpoint;
    const pinpointFile = pinpoint.fileId
      ? (fileMap.get(pinpoint.fileId) ?? targetFile)
      : targetFile;
    const clampedTargetLines = Array.isArray(pinpoint.targetLines)
      ? Array.from(
          new Set(pinpoint.targetLines.map((line) => clampLine(pinpointFile, line)))
        )
      : pinpoint.targetLines;
    checkPrompt = {
      ...checkPrompt,
      pinpoint: {
        ...pinpoint,
        ...(pinpoint.fileId !== undefined
          ? { fileId: pinpointFile?.id ?? pinpoint.fileId }
          : {}),
        targetLines: clampedTargetLines,
      },
    };
  }

  return {
    ...step,
    fileId: targetFile?.id ?? step.fileId,
    startLine,
    endLine,
    callStack: Array.isArray(step.callStack)
      ? step.callStack.map((frame) => {
          if (!frame || typeof frame !== 'object') return frame;
          const frameFile = fileMap.get(frame.fileId) ?? targetFile;
          return {
            ...frame,
            fileId: frameFile?.id ?? frame.fileId,
            fileName: frame.fileName || (frameFile ? shortName(frameFile.path) : 'unknown'),
            line: clampLine(frameFile, frame.line),
          };
        })
      : step.callStack === undefined
        ? []
        : step.callStack,
    inlineAnnotations: Array.isArray(step.inlineAnnotations)
      ? step.inlineAnnotations.map((ann) =>
          ann && typeof ann === 'object'
            ? {
                ...ann,
                line: clampLine(targetFile, ann.line),
              }
            : ann
        )
      : step.inlineAnnotations,
    ...(checkPrompt !== undefined ? { checkPrompt } : {}),
  };
}

function clampAnchorToFileBounds(
  anchor: CodeAnchor | undefined,
  fileMap: Map<string, CodeFile>,
  filesByPath: Map<string, CodeFile>
): CodeAnchor | undefined {
  if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) return anchor;
  const targetFile = anchor.fileId
    ? (fileMap.get(anchor.fileId) ?? filesByPath.get(anchor.fileId))
    : anchor.filePath
      ? filesByPath.get(anchor.filePath)
      : undefined;
  let startLine = anchor.startLine;
  let endLine = anchor.endLine;

  if (startLine !== undefined) {
    startLine = clampLine(targetFile, startLine);
  }
  if (endLine !== undefined) {
    endLine = clampLine(targetFile, endLine);
  }
  if (startLine !== undefined && endLine !== undefined && startLine > endLine) {
    endLine = startLine;
  }

  return {
    ...anchor,
    ...(targetFile ? { fileId: targetFile.id } : {}),
    ...(startLine !== undefined ? { startLine } : {}),
    ...(endLine !== undefined ? { endLine } : {}),
  };
}

function clampLearningBlockLines(
  block: LearningBlock,
  fileMap: Map<string, CodeFile>,
  filesByPath: Map<string, CodeFile>,
  fallbackFile: CodeFile | undefined
): LearningBlock {
  if (!block || typeof block !== 'object' || Array.isArray(block)) return block;
  if (block.type === 'code-example') {
    const anchor = clampAnchorToFileBounds(block.anchor, fileMap, filesByPath);
    const snippetLineCount =
      typeof block.code === 'string' && block.code.length > 0
        ? block.code.split(/\r?\n/).length
        : 1;
    const clampSnippetLine = (line: number): number => {
      const safe = Number.isFinite(line) ? Math.round(line) : 1;
      return Math.min(snippetLineCount, Math.max(1, safe));
    };

    const highlightLines = Array.isArray(block.highlightLines)
      ? Array.from(new Set(block.highlightLines.map(clampSnippetLine)))
      : block.highlightLines;

    const callouts = Array.isArray(block.callouts)
      ? block.callouts.map((callout) => ({
          ...callout,
          line: clampSnippetLine(callout.line),
        }))
      : block.callouts;

    let pinpointCheck = block.pinpointCheck;
    if (pinpointCheck && Array.isArray(pinpointCheck.targetLines)) {
      const clampedTargetLines = Array.from(
        new Set(pinpointCheck.targetLines.map(clampSnippetLine))
      );
      pinpointCheck = {
        ...pinpointCheck,
        targetLines: clampedTargetLines,
      };
    }

    return {
      ...block,
      ...(block.anchor !== undefined ? { anchor } : {}),
      ...(block.highlightLines !== undefined ? { highlightLines } : {}),
      ...(block.callouts !== undefined ? { callouts } : {}),
      ...(block.pinpointCheck !== undefined ? { pinpointCheck } : {}),
    };
  }

  if (block.type === 'callout') {
    const anchor = clampAnchorToFileBounds(block.anchor, fileMap, filesByPath);
    let pinpoint = block.pinpoint;
    if (pinpoint) {
      const pinpointFile =
        (pinpoint.fileId
          ? (fileMap.get(pinpoint.fileId) ?? filesByPath.get(pinpoint.fileId))
          : undefined) ??
        (anchor?.fileId ? fileMap.get(anchor.fileId) : undefined) ??
        fallbackFile;
      const clampedTargetLines = Array.isArray(pinpoint.targetLines)
        ? Array.from(new Set(pinpoint.targetLines.map((line) => clampLine(pinpointFile, line))))
        : pinpoint.targetLines;
      pinpoint = {
        ...pinpoint,
        ...(pinpoint.fileId !== undefined ? { fileId: pinpointFile?.id ?? pinpoint.fileId } : {}),
        targetLines: clampedTargetLines,
      };
    }
    return {
      ...block,
      ...(block.anchor !== undefined ? { anchor } : {}),
      ...(block.pinpoint !== undefined ? { pinpoint } : {}),
    };
  }

  return block;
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
    const method = t.match(/^(?:public|private|protected|virtual|static|export)?\s*(?:[\w:<>*&\s]+)\s+([A-Za-z_]\w*)\s*\([^;]*$/);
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
      }) ?? added[0] ?? first;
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

/**
 * Produces an ultra-compact, token-efficient digest of a .clarity.json bundle
 * so coding agents NEVER have to load raw files[].lines JSON into context.
 */
export function formatBundleDigest(
  doc: ClarityDocument,
  readabilityReport?: ReadabilityReport
): string {
  const readability = readabilityReport ?? analyzeDocumentReadability(doc);
  const glossaryCount = doc.glossary?.length ?? 0;
  const riskSummary = summarizeRiskDispositions(doc.assumptions);
  const risksLabel =
    riskSummary.total > 0
      ? `${riskSummary.total} risks (${riskSummary.todoCount} TODO, ${riskSummary.needsCheckCount} check, ${riskSummary.handledCount} handled)`
      : '0 risks';

  const lines: string[] = [
    `CL: ${doc.vcs.changelistId} (${doc.vcs.type}) | ${doc.title}`,
    `Stats: ${doc.files.length} files, +${doc.vcs.stats.additions}/-${doc.vcs.stats.deletions}`,
    `Existing: ${doc.conceptProposals.length} proposals, ${doc.concepts.length} concepts, ${doc.traces.length} traces, ${doc.qa.length} Q&A, ${risksLabel}, ${doc.decisions?.length ?? 0} decisions, ${glossaryCount} glossary`,
  ];

  if (readability.totalWords > 0) {
    lines.push(
      `Readability: ${readability.avgSentenceWords} avg words/sent, FK grade ${readability.fleschKincaidGrade}, jargon ${readability.jargonDensityPct}% (${readability.totalWords} words)`
    );
    if (readability.undefinedJargonTerms.length > 0) {
      lines.push(`Undefined jargon: ${readability.undefinedJargonTerms.join(', ')}`);
    }
  }

  if (doc.glossary && doc.glossary.length > 0) {
    const sampleTerms = doc.glossary.slice(0, 12).map((g) => g.term);
    const suffix = doc.glossary.length > 12 ? `, +${doc.glossary.length - 12} more` : '';
    lines.push(`Glossary (${doc.glossary.length}): ${sampleTerms.join(', ')}${suffix}`);
  }

  lines.push('', 'FILES & CHANGED HUNKS (use exact fileId and Lstart..Lend):');

  for (const file of doc.files) {
    const bounds = getFileLineBounds(file);
    const minL = bounds?.min ?? 1;
    const maxL = bounds?.max ?? 1;
    const cat = file.category ?? inferFileCategory(file.path);
    lines.push(
      `- ${file.id} | ${file.path} [${cat}, +${file.additions}/-${file.deletions}, bounds L${minL}..L${maxL}]`
    );
    const hunks = extractCompactHunks(file);
    for (const h of hunks.slice(0, 6)) {
      lines.push(
        `    L${h.startLine}-L${h.endLine} (${h.symbol}, +${h.addedCount}/-${h.removedCount}): ${h.preview}`
      );
    }
    if (hunks.length > 6) {
      lines.push(`    ... +${hunks.length - 6} more hunk(s)`);
    }
  }

  return lines.join('\n') + '\n';
}

/**
 * Zero-token deterministic pre-filler: infers file categories, ChangeMap,
 * static-check Assumptions, draft Decisions/Verification/Proposals, baseline
 * execution traces, and Presentation slides via the shared `applyAutoDraft` engine.
 */
export function autoDraftBundle(
  base: ClarityDocument,
  options?: AutoDraftOptions
): ClarityDocument {
  return applyAutoDraft(base, options).doc;
}

function allocateId(
  prefix: string,
  index: number,
  usedIds: Set<string>,
  mode: 'replace' | 'append'
): string {
  if (mode === 'replace') {
    const id = `${prefix}-${index + 1}`;
    usedIds.add(id);
    return id;
  }
  let n = index + 1;
  while (usedIds.has(`${prefix}-${n}`)) {
    n++;
  }
  const id = `${prefix}-${n}`;
  usedIds.add(id);
  return id;
}

function mergeById<T extends { id: string }>(
  baseItems: T[],
  patchItems: T[] | undefined,
  mode: 'replace' | 'append'
): T[] {
  if (!patchItems) return baseItems;
  if (!Array.isArray(patchItems)) return patchItems;
  if (mode === 'replace') return patchItems;

  const result = [...baseItems];
  const indexById = new Map<string, number>();
  result.forEach((item, idx) => {
    if (item && typeof item === 'object' && typeof item.id === 'string') {
      indexById.set(item.id, idx);
    }
  });

  for (const item of patchItems) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string') {
      result.push(item);
      continue;
    }
    const existingIdx = indexById.get(item.id);
    if (existingIdx !== undefined) {
      result[existingIdx] = item;
    } else {
      indexById.set(item.id, result.length);
      result.push(item);
    }
  }
  return result;
}

function mergeOptionalById<T extends { id: string }>(
  baseItems: T[] | undefined,
  patchItems: T[] | undefined,
  mode: 'replace' | 'append'
): T[] | undefined {
  if (!patchItems) return baseItems;
  if (!Array.isArray(patchItems)) return patchItems;
  if (mode === 'replace') return patchItems;
  return mergeById(baseItems ?? [], patchItems, 'append');
}

function mergeGlossaryTerms(
  baseGlossary: GlossaryTerm[] | undefined,
  patchGlossary: GlossaryTerm[] | undefined,
  mode: 'replace' | 'append'
): GlossaryTerm[] | undefined {
  if (!patchGlossary) return baseGlossary;
  if (!Array.isArray(patchGlossary)) return patchGlossary;

  const result: GlossaryTerm[] = [];
  const indexByTerm = new Map<string, number>();

  const upsert = (entry: GlossaryTerm) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || typeof entry.term !== 'string') {
      result.push(entry);
      return;
    }
    const cleanTerm = entry.term.trim();
    const key = cleanTerm.toLowerCase();
    const normalized: GlossaryTerm = {
      ...entry,
      term: cleanTerm || entry.term,
    };
    const existingIdx = indexByTerm.get(key);
    if (existingIdx !== undefined) {
      result[existingIdx] = normalized;
    } else {
      indexByTerm.set(key, result.length);
      result.push(normalized);
    }
  };

  if (mode === 'append' && Array.isArray(baseGlossary)) {
    for (const item of baseGlossary) {
      upsert(item);
    }
  }
  for (const item of patchGlossary) {
    upsert(item);
  }

  // Ensure optional ids remain unique across distinct merged glossary entries
  const usedIds = new Set<string>();
  return result.map((entry, idx) => {
    if (!entry || typeof entry !== 'object' || !entry.id) return entry;
    if (!usedIds.has(entry.id)) {
      usedIds.add(entry.id);
      return entry;
    }
    const freshId = allocateId('term', idx, usedIds, 'append');
    return { ...entry, id: freshId };
  });
}

/**
 * Deterministically merges a small enrichment patch into a full .clarity.json
 * without ever asking an AI agent to copy or rewrite files[].lines.
 *
 * Pass `{ mode: 'append' }` to merge `conceptProposals`, `concepts`, `traces`,
 * `qa`, `assumptions`, `decisions`, and `glossary` additively instead of replacing
 * those arrays wholesale.
 */
export function mergeEnrichmentPatch(
  base: ClarityDocument,
  patch: ClarityEnrichmentPatch,
  options?: MergeEnrichmentOptions
): ClarityDocument {
  const mode = options?.mode ?? 'replace';
  const now = new Date().toISOString();
  const fileMap = new Map(base.files.map((f) => [f.id, f]));
  const filesByPath = new Map(base.files.map((f) => [f.path, f]));

  const files: CodeFile[] = base.files.map((f) => {
    const meta = patch.fileMeta?.[f.id];
    if (!meta) return f;
    return {
      ...f,
      category: meta.category ?? f.category,
      summary: meta.summary ?? f.summary,
    };
  });

  const usedProposalIds = new Set(mode === 'append' ? base.conceptProposals.map((p) => p.id) : []);
  const normalizedProposals: ConceptProposal[] | undefined = Array.isArray(patch.conceptProposals)
    ? patch.conceptProposals.map((p, idx) =>
        p && typeof p === 'object' && !Array.isArray(p)
          ? {
              id: p.id || allocateId('prop', idx, usedProposalIds, mode),
              title: p.title,
              category: p.category || 'Core Concept',
              difficulty: p.difficulty || 'intermediate',
              relevance: p.relevance,
              touchedSymbols: Array.isArray(p.touchedSymbols) ? p.touchedSymbols : [],
              status: p.status || 'pending',
            }
          : (p as ConceptProposal)
      )
    : (patch.conceptProposals as ConceptProposal[] | undefined);
  const conceptProposals = mergeById(base.conceptProposals, normalizedProposals, mode);

  const usedTraceIds = new Set(mode === 'append' ? base.traces.map((t) => t.id) : []);
  const normalizedTraces: DebugTrace[] | undefined = Array.isArray(patch.traces)
    ? patch.traces.map((t, tIdx) =>
        t && typeof t === 'object' && !Array.isArray(t)
          ? {
              ...t,
              id: t.id || allocateId('trace', tIdx, usedTraceIds, mode),
              steps: Array.isArray(t.steps)
                ? t.steps.map((s, sIdx) =>
                    s && typeof s === 'object' && !Array.isArray(s)
                      ? clampTraceStepLines(
                          {
                            ...s,
                            id: s.id || `step-${tIdx + 1}-${sIdx + 1}`,
                          },
                          fileMap,
                          files[0]
                        )
                      : s
                  )
                : t.steps,
            }
          : t
      )
    : patch.traces;
  const traces = mergeById(base.traces, normalizedTraces, mode);

  const usedQaIds = new Set(mode === 'append' ? base.qa.map((q) => q.id) : []);
  const normalizedQa: QAItem[] | undefined = Array.isArray(patch.qa)
    ? patch.qa.map((q, idx) =>
        q && typeof q === 'object' && !Array.isArray(q)
          ? {
              id: q.id || allocateId('qa', idx, usedQaIds, mode),
              question: q.question,
              askedBy: q.askedBy || 'Review Checklist',
              role: q.role || 'reviewer',
              status: q.status || (q.answer ? 'answered' : 'unanswered'),
              pinned: q.pinned,
              tags: Array.isArray(q.tags) ? q.tags : [],
              anchor: clampAnchorToFileBounds(q.anchor, fileMap, filesByPath),
              answer: q.answer,
              answerBlocks: Array.isArray(q.answerBlocks)
                ? q.answerBlocks.map((b) => clampLearningBlockLines(b, fileMap, filesByPath, files[0]))
                : q.answerBlocks,
              resolvedInRevisionId: q.resolvedInRevisionId,
              createdAt: q.createdAt || now,
            }
          : (q as QAItem)
      )
    : (patch.qa as QAItem[] | undefined);
  const qa = mergeById(base.qa, normalizedQa, mode);

  const normalizedConcepts: ConceptBreakdown[] | undefined = Array.isArray(patch.concepts)
    ? patch.concepts.map((c) =>
        c && typeof c === 'object' && !Array.isArray(c)
          ? {
              ...c,
              blocks: Array.isArray(c.blocks)
                ? c.blocks.map((b) => clampLearningBlockLines(b, fileMap, filesByPath, files[0]))
                : c.blocks,
            }
          : c
      )
    : patch.concepts;

  const normalizedAssumptions: AssumptionItem[] | undefined = Array.isArray(patch.assumptions)
    ? patch.assumptions.map((a) =>
        a && typeof a === 'object' && !Array.isArray(a)
          ? {
              ...a,
              anchor: clampAnchorToFileBounds(a.anchor, fileMap, filesByPath),
            }
          : a
      )
    : patch.assumptions;

  const normalizedGlossary: GlossaryTerm[] | undefined = Array.isArray(patch.glossary)
    ? patch.glossary.map((g) =>
        g && typeof g === 'object' && !Array.isArray(g)
          ? {
              ...g,
              ...(g.anchor !== undefined
                ? { anchor: clampAnchorToFileBounds(g.anchor, fileMap, filesByPath) }
                : {}),
            }
          : g
      )
    : patch.glossary;
  const glossary = mergeGlossaryTerms(base.glossary, normalizedGlossary, mode);

  return {
    ...base,
    title: patch.title ?? base.title,
    summary: patch.summary ?? base.summary,
    author: patch.author ?? base.author,
    updatedAt: now,
    files,
    conceptProposals,
    concepts: mergeById(base.concepts, normalizedConcepts, mode),
    traces,
    qa,
    changeMap: patch.changeMap ?? base.changeMap,
    assumptions: mergeOptionalById(base.assumptions, normalizedAssumptions, mode),
    decisions: mergeOptionalById(base.decisions, patch.decisions, mode),
    verification: patch.verification ?? base.verification,
    presentation: patch.presentation ?? base.presentation,
    ...(glossary !== undefined ? { glossary } : {}),
  };
}
