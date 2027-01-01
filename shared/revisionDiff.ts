import { isOpenCriticalRisk } from './riskSemantics';
import type {
  AssumptionItem,
  ChangeMap,
  ClarityDocument,
  CodeFile,
  CodeLine,
  ConceptBreakdown,
  GlossaryTerm,
  LearningBlock,
  QAItem,
  RevisionDelta,
  RevisionFileDelta,
  RevisionRoundMetrics,
  TraceStep,
} from './schema';
import {
  buildFileLineMapping,
  createReviewFeedbackPatch,
  filesAreIdentical,
  getBasename,
  lookupMapping,
  mergeReviewFeedbackPatch,
  normalizePath,
  remapAnchor,
  remapLineNumber,
  remapRange,
  type CreateReviewFeedbackPatchInput,
  type FileLineMapping,
} from './revisionPatch';

export {
  createReviewFeedbackPatch,
  mergeReviewFeedbackPatch,
  type CreateReviewFeedbackPatchInput,
};

export interface RevisionDiffOptions {
  roundLabel?: string;
  summary?: string;
  resolvedQaIds?: string[];
}

function countBlockRecheckAnchors(blocks: LearningBlock[] | undefined): number {
  if (!Array.isArray(blocks)) return 0;
  let count = 0;
  for (const block of blocks) {
    if ((block.type === 'code-example' || block.type === 'callout') && block.anchor?.needsRecheck) {
      count++;
    }
  }
  return count;
}

/**
 * Counts all `needsRecheck` code anchors across Q&A items (including answerBlocks),
 * assumptions, concept learning blocks, and glossary entries.
 */
export function countRecheckAnchors(doc: ClarityDocument): number {
  let count = 0;
  for (const concept of doc.concepts ?? []) {
    count += countBlockRecheckAnchors(concept.blocks);
  }
  for (const item of doc.qa ?? []) {
    if (item.anchor?.needsRecheck) count++;
    count += countBlockRecheckAnchors(item.answerBlocks);
  }
  for (const a of doc.assumptions ?? []) {
    if (a.anchor?.needsRecheck) count++;
  }
  for (const g of doc.glossary ?? []) {
    if (g.anchor?.needsRecheck) count++;
  }
  return count;
}

/**
 * Computes a deterministic snapshot of round-level diff, Q&A, risk, verification,
 * and recheck counts for a ClarityDocument.
 */
export function computeRoundMetrics(
  doc: ClarityDocument,
  recheckCounts?: {
    recheckSteps?: number;
    recheckConcepts?: number;
    recheckAnchors?: number;
  }
): RevisionRoundMetrics {
  const files = Array.isArray(doc.files) ? doc.files : [];
  const qa = Array.isArray(doc.qa) ? doc.qa : [];
  const assumptions = Array.isArray(doc.assumptions) ? doc.assumptions : [];
  const verificationCases = Array.isArray(doc.verification?.cases) ? doc.verification.cases : [];

  const additions = files.reduce((acc, f) => acc + f.additions, 0);
  const deletions = files.reduce((acc, f) => acc + f.deletions, 0);

  let openQa = 0;
  let answeredQa = 0;
  for (const item of qa) {
    if (item.status === 'unanswered') openQa++;
    else if (item.status === 'answered') answeredQa++;
  }

  let highRiskOpen = 0;
  let flaggedAssumptions = 0;
  let unverifiedAssumptions = 0;
  let verifiedAssumptions = 0;
  for (const a of assumptions) {
    if (a.status === 'flagged') flaggedAssumptions++;
    else if (a.status === 'unverified') unverifiedAssumptions++;
    else if (a.status === 'verified') verifiedAssumptions++;
    if (isOpenCriticalRisk(a)) {
      highRiskOpen++;
    }
  }

  let verificationPass = 0;
  let verificationFail = 0;
  let verificationPending = 0;
  for (const c of verificationCases) {
    if (c.status === 'pass') verificationPass++;
    else if (c.status === 'fail') verificationFail++;
    else if (c.status === 'pending') verificationPending++;
  }

  let computedRecheckSteps = 0;
  for (const trace of doc.traces ?? []) {
    for (const step of trace.steps ?? []) {
      if (step.needsRecheck) computedRecheckSteps++;
    }
  }

  let computedRecheckConcepts = 0;
  for (const concept of doc.concepts ?? []) {
    if (concept.needsRecheck) computedRecheckConcepts++;
  }
  const computedRecheckAnchors = countRecheckAnchors(doc);

  return {
    filesChanged: files.length,
    additions,
    deletions,
    totalQa: qa.length,
    openQa,
    answeredQa,
    highRiskOpen,
    flaggedAssumptions,
    unverifiedAssumptions,
    verifiedAssumptions,
    verificationPass,
    verificationFail,
    verificationPending,
    recheckSteps: recheckCounts?.recheckSteps ?? computedRecheckSteps,
    recheckConcepts: recheckCounts?.recheckConcepts ?? computedRecheckConcepts,
    recheckAnchors: recheckCounts?.recheckAnchors ?? computedRecheckAnchors,
  };
}

function remapTargetLines(targetLines: number[], mapping: FileLineMapping): number[] {
  if (mapping.status !== 'modified') return targetLines;
  const remapped: number[] = [];
  const seen = new Set<number>();
  for (const line of targetLines) {
    const next = remapLineNumber(line, mapping);
    if (!seen.has(next)) {
      seen.add(next);
      remapped.push(next);
    }
  }
  return remapped;
}

function remapLearningBlock(
  block: LearningBlock,
  mappingsById: Map<string, FileLineMapping>,
  mappingsByPath: Map<string, FileLineMapping>,
  roundLabel: string
): LearningBlock {
  if (block.type === 'code-example') {
    const nextAnchor = block.anchor
      ? remapAnchor(block.anchor, mappingsById, mappingsByPath, roundLabel)
      : undefined;
    // code-example.pinpointCheck.targetLines are 1-indexed relative to static block.code lines,
    // so never remap them through the full file's FileLineMapping.
    if (nextAnchor === block.anchor) {
      return block;
    }
    return {
      ...block,
      ...(block.anchor !== undefined ? { anchor: nextAnchor } : {}),
    };
  }

  if (block.type === 'callout') {
    const nextAnchor = block.anchor
      ? remapAnchor(block.anchor, mappingsById, mappingsByPath, roundLabel)
      : undefined;
    let nextPinpoint = block.pinpoint;
    if (block.pinpoint) {
      const mapping = lookupMapping(
        block.pinpoint.fileId ?? block.anchor?.fileId,
        block.anchor?.filePath,
        mappingsById,
        mappingsByPath
      );
      if (mapping?.status === 'modified') {
        const nextLines = remapTargetLines(block.pinpoint.targetLines, mapping);
        nextPinpoint = {
          ...block.pinpoint,
          targetLines: nextLines,
        };
      }
    }
    if (nextAnchor === block.anchor && nextPinpoint === block.pinpoint) {
      return block;
    }
    return {
      ...block,
      ...(block.anchor !== undefined ? { anchor: nextAnchor } : {}),
      ...(block.pinpoint !== undefined ? { pinpoint: nextPinpoint } : {}),
    };
  }

  return block;
}

function getComparisonLineTexts(file: CodeFile): string[] {
  const active = file.lines.filter((l) => l.change !== 'removed').map((l) => l.text);
  if (active.length > 0) return active;
  return file.lines.map((l) => l.text);
}

/**
 * Computes line-level similarity between two file snapshots for rename detection.
 * Returns whether the files have an exact line-by-line match and a multiset Jaccard
 * overlap score in [0, 1].
 */
function computeContentSimilarity(
  prevFile: CodeFile,
  updatedFile: CodeFile
): { exactMatch: boolean; overlap: number; sharedLines: number } {
  const prevRaw = getComparisonLineTexts(prevFile);
  const nextRaw = getComparisonLineTexts(updatedFile);

  const exactMatch =
    prevRaw.length > 0 &&
    prevRaw.length === nextRaw.length &&
    prevRaw.every((text, idx) => text === nextRaw[idx]);

  if (exactMatch) {
    return { exactMatch: true, overlap: 1, sharedLines: prevRaw.length };
  }

  const prevNonEmpty = prevRaw.map((t) => t.trim()).filter((t) => t.length > 0);
  const nextNonEmpty = nextRaw.map((t) => t.trim()).filter((t) => t.length > 0);
  const a = prevNonEmpty.length > 0 ? prevNonEmpty : prevRaw;
  const b = nextNonEmpty.length > 0 ? nextNonEmpty : nextRaw;

  if (a.length === 0 || b.length === 0) {
    return { exactMatch: false, overlap: 0, sharedLines: 0 };
  }

  const counts = new Map<string, number>();
  for (const line of a) {
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }

  let intersection = 0;
  for (const line of b) {
    const remaining = counts.get(line) ?? 0;
    if (remaining > 0) {
      intersection++;
      counts.set(line, remaining - 1);
    }
  }

  const union = a.length + b.length - intersection;
  return {
    exactMatch: false,
    overlap: union > 0 ? intersection / union : 0,
    sharedLines: intersection,
  };
}

/**
 * Matches unmatched files from `updatedFiles` against unmatched files from `baseFiles`
 * to detect renames/moves via:
 * - exact content match
 * - matching basename + high content overlap (>= 0.6)
 * - explicit `status === 'renamed'` with content overlap
 * - high content overlap (>= 0.6 with >= 3 shared lines, or >= 0.75) within the same language
 */
function matchRenamedFiles(
  unmatchedBase: CodeFile[],
  unmatchedUpdated: CodeFile[]
): Map<CodeFile, CodeFile> {
  const matches = new Map<CodeFile, CodeFile>();
  if (unmatchedBase.length === 0 || unmatchedUpdated.length === 0) {
    return matches;
  }

  interface RenameCandidate {
    prevFile: CodeFile;
    updatedFile: CodeFile;
    score: number;
  }

  const candidates: RenameCandidate[] = [];
  const singlePair = unmatchedBase.length === 1 && unmatchedUpdated.length === 1;

  for (const updatedFile of unmatchedUpdated) {
    if (updatedFile.status === 'deleted') continue;
    const updatedBase = getBasename(updatedFile.path);

    for (const prevFile of unmatchedBase) {
      const prevBase = getBasename(prevFile.path);
      const sameBasename = prevBase.length > 0 && prevBase === updatedBase;
      const sameLanguage = prevFile.language === updatedFile.language;
      const { exactMatch, overlap, sharedLines } = computeContentSimilarity(prevFile, updatedFile);

      const qualifies =
        exactMatch ||
        (sameBasename && overlap >= 0.6) ||
        (updatedFile.status === 'renamed' &&
          (overlap >= 0.4 ||
            (sameBasename && overlap >= 0.25) ||
            (singlePair && sameLanguage && overlap >= 0.2))) ||
        (sameLanguage && ((overlap >= 0.6 && sharedLines >= 3) || overlap >= 0.75));

      if (!qualifies) continue;

      const score =
        (exactMatch ? 10 : 0) +
        (updatedFile.status === 'renamed' ? 2 : 0) +
        (sameBasename ? 1 : 0) +
        overlap;
      candidates.push({ prevFile, updatedFile, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const usedBase = new Set<CodeFile>();
  const usedUpdated = new Set<CodeFile>();
  for (const candidate of candidates) {
    if (usedBase.has(candidate.prevFile) || usedUpdated.has(candidate.updatedFile)) {
      continue;
    }
    matches.set(candidate.updatedFile, candidate.prevFile);
    usedBase.add(candidate.prevFile);
    usedUpdated.add(candidate.updatedFile);
  }

  return matches;
}

function serializeLine(line: CodeLine): string {
  return `${line.change}\0${line.text}`;
}

/**
 * Computes added/deleted line counts between two snapshots of a file's diff lines.
 * Uses exact LCS for typical files and falls back to a frequency-map diff for very large files.
 */
function computeLineDelta(
  baseLines: CodeLine[],
  updatedLines: CodeLine[]
): { additions: number; deletions: number } {
  const a = baseLines.map(serializeLine);
  const b = updatedLines.map(serializeLine);

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const aSlice = a.slice(prefix, a.length - suffix);
  const bSlice = b.slice(prefix, b.length - suffix);

  if (aSlice.length === 0 && bSlice.length === 0) {
    return { additions: 0, deletions: 0 };
  }

  const m = aSlice.length;
  const n = bSlice.length;

  // Exact LCS when matrix size stays fast and memory-light
  if (m * n <= 250_000) {
    let prev = new Uint32Array(n + 1);
    let curr = new Uint32Array(n + 1);

    for (let i = 1; i <= m; i++) {
      const ai = aSlice[i - 1];
      for (let j = 1; j <= n; j++) {
        if (ai === bSlice[j - 1]) {
          curr[j] = prev[j - 1] + 1;
        } else {
          curr[j] = prev[j] >= curr[j - 1] ? prev[j] : curr[j - 1];
        }
      }
      const swap = prev;
      prev = curr;
      curr = swap;
      curr.fill(0);
    }

    const lcs = prev[n];
    return {
      additions: n - lcs,
      deletions: m - lcs,
    };
  }

  // Linear-time frequency fallback for huge files
  const counts = new Map<string, number>();
  for (const key of aSlice) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let shared = 0;
  for (const key of bSlice) {
    const remaining = counts.get(key) ?? 0;
    if (remaining > 0) {
      shared++;
      counts.set(key, remaining - 1);
    }
  }
  return {
    additions: n - shared,
    deletions: m - shared,
  };
}

function remapTraceStep(
  step: TraceStep,
  mappingsById: Map<string, FileLineMapping>,
  mappingsByPath: Map<string, FileLineMapping>,
  roundLabel: string
): TraceStep {
  const stepMapping = mappingsById.get(step.fileId);

  const remappedCallStack = step.callStack.map((frame) => {
    const frameMapping = lookupMapping(frame.fileId, frame.fileName, mappingsById, mappingsByPath);
    if (!frameMapping || frameMapping.status === 'removed') {
      return frame;
    }

    const isRenamed =
      normalizePath(frameMapping.filePath) !== normalizePath(frameMapping.newFilePath);
    let nextFileName = frame.fileName;
    if (isRenamed) {
      if (normalizePath(frame.fileName) === normalizePath(frameMapping.filePath)) {
        nextFileName = frameMapping.newFilePath;
      } else if (frame.fileName === getBasename(frameMapping.filePath)) {
        nextFileName = getBasename(frameMapping.newFilePath);
      }
    }

    const nextLine =
      frameMapping.status === 'modified'
        ? remapLineNumber(frame.line, frameMapping)
        : frame.line;

    if (nextFileName === frame.fileName && nextLine === frame.line) {
      return frame;
    }
    return {
      ...frame,
      fileName: nextFileName,
      line: nextLine,
    };
  });

  const remappedCheckPrompt = step.checkPrompt?.pinpoint
    ? (() => {
        const pinpointMapping = lookupMapping(
          step.checkPrompt.pinpoint.fileId ?? step.fileId,
          undefined,
          mappingsById,
          mappingsByPath
        );
        if (!pinpointMapping || pinpointMapping.status !== 'modified') {
          return step.checkPrompt;
        }
        return {
          ...step.checkPrompt,
          pinpoint: {
            ...step.checkPrompt.pinpoint,
            targetLines: remapTargetLines(step.checkPrompt.pinpoint.targetLines, pinpointMapping),
          },
        };
      })()
    : step.checkPrompt;

  if (!stepMapping) {
    return {
      ...step,
      callStack: remappedCallStack,
      ...(step.checkPrompt !== undefined ? { checkPrompt: remappedCheckPrompt } : {}),
    };
  }

  const remappedRange = remapRange(step.startLine, step.endLine, stepMapping, roundLabel);
  const remappedAnnotations = step.inlineAnnotations?.map((ann) => ({
    ...ann,
    line:
      stepMapping.status === 'modified'
        ? remapLineNumber(ann.line, stepMapping)
        : ann.line,
  }));

  return {
    ...step,
    startLine: remappedRange.startLine,
    endLine: remappedRange.endLine,
    callStack: remappedCallStack,
    inlineAnnotations: remappedAnnotations,
    ...(step.checkPrompt !== undefined ? { checkPrompt: remappedCheckPrompt } : {}),
    needsRecheck: remappedRange.needsRecheck ? true : step.needsRecheck,
    recheckReason: remappedRange.needsRecheck ? remappedRange.recheckReason : step.recheckReason,
  };
}

function nextRevisionIdentity(existing: RevisionDelta[] | undefined): {
  id: string;
  roundNumber: number;
} {
  const list = existing ?? [];
  const existingIds = new Set(list.map((r) => r.id));
  const roundNumber = list.length + 2;
  let candidateNum = roundNumber;
  let id = `rev-${candidateNum}`;
  while (existingIds.has(id)) {
    candidateNum++;
    id = `rev-${candidateNum}`;
  }
  return { id, roundNumber: candidateNum };
}

function buildAutoSummary(
  fileDeltas: RevisionFileDelta[],
  resolvedQaIds: string[]
): string {
  const added = fileDeltas.filter((d) => d.status === 'added').length;
  const modified = fileDeltas.filter((d) => d.status === 'modified').length;
  const deleted = fileDeltas.filter((d) => d.status === 'deleted').length;
  const totalAdditions = fileDeltas.reduce((acc, d) => acc + d.additions, 0);
  const totalDeletions = fileDeltas.reduce((acc, d) => acc + d.deletions, 0);

  const parts: string[] = [];
  if (modified > 0) parts.push(`${modified} modified`);
  if (added > 0) parts.push(`${added} added`);
  if (deleted > 0) parts.push(`${deleted} removed`);

  const fileSummary =
    parts.length > 0
      ? `Revision updated ${parts.join(', ')} file(s) (+${totalAdditions}/-${totalDeletions} delta lines).`
      : 'No file-level diff changes detected relative to the previous snapshot.';

  if (resolvedQaIds.length > 0) {
    return `${fileSummary} Resolved ${resolvedQaIds.length} Q&A item(s).`;
  }
  return fileSummary;
}

/**
 * Merges a newer VCS/diff snapshot (`updatedDoc`) into an existing `ClarityDocument` (`baseDoc`)
 * as a new review revision round:
 * - Computes per-file deltas (`RevisionDelta`) comparing `baseDoc.files` vs `updatedDoc.files`
 * - Replaces `files` (preserving existing file IDs/summaries/categories when paths match so
 *   traces, concepts, and anchors remain linked) and updates `vcs.stats`
 * - Marks any `resolvedQaIds` on `baseDoc.qa` with `resolvedInRevisionId`
 * - Appends the new `RevisionDelta` to `revisions` while preserving all existing concepts,
 *   conceptProposals, traces, changeMap, assumptions, decisions, verification, presentation, and Q&A.
 */
export function applyRevisionDiff(
  baseDoc: ClarityDocument,
  updatedDoc: ClarityDocument,
  options?: RevisionDiffOptions
): ClarityDocument {
  const beforeMetrics = computeRoundMetrics(baseDoc);
  const now = new Date().toISOString();
  const baseByPath = new Map<string, CodeFile>();
  for (const file of baseDoc.files) {
    baseByPath.set(normalizePath(file.path), file);
  }

  // Pass 1: exact normalized path matches
  const matchedBaseForUpdated = new Map<CodeFile, CodeFile>();
  const matchedBaseFiles = new Set<CodeFile>();
  const unmatchedUpdatedFiles: CodeFile[] = [];

  for (const updatedFile of updatedDoc.files) {
    const prevFile = baseByPath.get(normalizePath(updatedFile.path));
    if (prevFile && !matchedBaseFiles.has(prevFile)) {
      matchedBaseForUpdated.set(updatedFile, prevFile);
      matchedBaseFiles.add(prevFile);
    } else {
      unmatchedUpdatedFiles.push(updatedFile);
    }
  }

  // Pass 2: match renamed/moved files across remaining unmatched files
  const unmatchedBaseFiles = baseDoc.files.filter((file) => !matchedBaseFiles.has(file));
  const renamedMatches = matchRenamedFiles(unmatchedBaseFiles, unmatchedUpdatedFiles);
  for (const [updatedFile, prevFile] of renamedMatches) {
    matchedBaseForUpdated.set(updatedFile, prevFile);
    matchedBaseFiles.add(prevFile);
  }

  const fileDeltas: RevisionFileDelta[] = [];
  const mergedFiles: CodeFile[] = [];
  const usedMergedIds = new Set<string>();
  const mappingsById = new Map<string, FileLineMapping>();
  const mappingsByPath = new Map<string, FileLineMapping>();
  const renamedByNormPath = new Map<string, string>();

  // Track basename frequency in baseDoc so basename-only updates stay unambiguous
  const baseBasenameCounts = new Map<string, number>();
  for (const file of baseDoc.files) {
    const baseName = getBasename(file.path);
    baseBasenameCounts.set(baseName, (baseBasenameCounts.get(baseName) ?? 0) + 1);
  }
  const renamedByBasename = new Map<string, string>();
  const mappingsByBasename = new Map<string, FileLineMapping>();

  // Pre-reserve preserved file IDs so newly added files cannot collide with them
  for (const prevFile of matchedBaseFiles) {
    usedMergedIds.add(prevFile.id);
  }

  for (const updatedFile of updatedDoc.files) {
    const normPath = normalizePath(updatedFile.path);
    const prevFile = matchedBaseForUpdated.get(updatedFile);

    if (!prevFile) {
      let nextId = updatedFile.id;
      if (usedMergedIds.has(nextId)) {
        let suffix = 2;
        while (usedMergedIds.has(`${nextId}-${suffix}`)) {
          suffix++;
        }
        nextId = `${nextId}-${suffix}`;
      }
      usedMergedIds.add(nextId);

      mergedFiles.push({ ...updatedFile, id: nextId });
      fileDeltas.push({
        filePath: updatedFile.path,
        status: updatedFile.status === 'deleted' ? 'deleted' : 'added',
        additions: updatedFile.additions,
        deletions: updatedFile.deletions,
        note:
          updatedFile.status === 'deleted'
            ? 'Marked deleted in this revision'
            : 'Added to changelist in this revision',
      });
      continue;
    }

    const prevNormPath = normalizePath(prevFile.path);
    const isRenamed = prevNormPath !== normPath;

    const mapping = buildFileLineMapping(prevFile, updatedFile);
    mappingsById.set(prevFile.id, mapping);
    mappingsByPath.set(prevNormPath, mapping);
    mappingsByPath.set(normPath, mapping);

    const prevBasename = getBasename(prevFile.path);
    if (baseBasenameCounts.get(prevBasename) === 1) {
      mappingsByBasename.set(prevBasename, mapping);
      if (isRenamed) {
        renamedByBasename.set(prevBasename, getBasename(updatedFile.path));
      }
    }
    if (isRenamed) {
      renamedByNormPath.set(prevNormPath, updatedFile.path);
    }

    // Preserve existing file ID and metadata so existing traces, concepts, and anchors stay connected
    const preservedFile: CodeFile = {
      ...updatedFile,
      id: prevFile.id,
      status: isRenamed && updatedFile.status === 'added' ? 'renamed' : updatedFile.status,
      category: updatedFile.category ?? prevFile.category,
      summary: updatedFile.summary ?? prevFile.summary,
    };
    mergedFiles.push(preservedFile);

    if (isRenamed || !filesAreIdentical(prevFile, updatedFile)) {
      const lineDelta = computeLineDelta(prevFile.lines, updatedFile.lines);
      const status: RevisionFileDelta['status'] =
        updatedFile.status === 'deleted' ? 'deleted' : 'modified';

      const additions =
        lineDelta.additions === 0 && lineDelta.deletions === 0
          ? Math.max(0, updatedFile.additions - prevFile.additions)
          : lineDelta.additions;
      const deletions =
        lineDelta.additions === 0 && lineDelta.deletions === 0
          ? Math.max(0, updatedFile.deletions - prevFile.deletions)
          : lineDelta.deletions;

      const note = isRenamed
        ? `Renamed from ${prevFile.path} → ${updatedFile.path}; diff now +${updatedFile.additions}/-${updatedFile.deletions}`
        : prevFile.status !== updatedFile.status
          ? `Status changed (${prevFile.status} → ${updatedFile.status}); diff now +${updatedFile.additions}/-${updatedFile.deletions}`
          : `Diff updated to +${updatedFile.additions}/-${updatedFile.deletions} (was +${prevFile.additions}/-${prevFile.deletions})`;

      fileDeltas.push({
        filePath: updatedFile.path,
        status,
        additions,
        deletions,
        note,
      });
    }
  }

  for (const prevFile of baseDoc.files) {
    if (!matchedBaseFiles.has(prevFile)) {
      const normPath = normalizePath(prevFile.path);
      const removedMapping: FileLineMapping = {
        fileId: prevFile.id,
        filePath: prevFile.path,
        newFilePath: prevFile.path,
        status: 'removed',
        exactMap: new Map(),
        anchors: [],
        oldLinesPresent: new Set(
          prevFile.lines.filter((l) => l.change !== 'removed').map((l) => l.lineNumber)
        ),
        maxNewLine: 0,
      };
      mappingsById.set(prevFile.id, removedMapping);
      mappingsByPath.set(normPath, removedMapping);
      const prevBasename = getBasename(prevFile.path);
      if (baseBasenameCounts.get(prevBasename) === 1) {
        mappingsByBasename.set(prevBasename, removedMapping);
      }

      fileDeltas.push({
        filePath: prevFile.path,
        status: 'deleted',
        additions: 0,
        deletions: prevFile.additions + prevFile.deletions,
        note: 'Removed from changelist in this revision',
      });
    }
  }

  const { id: revisionId, roundNumber } = nextRevisionIdentity(baseDoc.revisions);

  const uniqueResolvedQaIds = Array.from(
    new Set(
      (options?.resolvedQaIds ?? [])
        .map((id) => id.trim())
        .filter((id) => id.length > 0)
    )
  );
  const resolvedSet = new Set(uniqueResolvedQaIds);

  const roundLabel = options?.roundLabel?.trim() || `Round ${roundNumber}`;

  const updatedTraces = baseDoc.traces.map((trace) => ({
    ...trace,
    steps: trace.steps.map((step) =>
      remapTraceStep(step, mappingsById, mappingsByPath, roundLabel)
    ),
  }));

  const updatedQa = baseDoc.qa.map((item) => {
    const remappedAnchor = item.anchor
      ? remapAnchor(item.anchor, mappingsById, mappingsByPath, roundLabel)
      : undefined;
    const remappedAnswerBlocks = item.answerBlocks
      ? item.answerBlocks.map((block) =>
          remapLearningBlock(block, mappingsById, mappingsByPath, roundLabel)
        )
      : undefined;
    const baseItem: QAItem =
      item.anchor || item.answerBlocks
        ? {
            ...item,
            ...(item.anchor ? { anchor: remappedAnchor } : {}),
            ...(item.answerBlocks ? { answerBlocks: remappedAnswerBlocks } : {}),
          }
        : item;

    if (!resolvedSet.has(item.id)) return baseItem;
    return {
      ...baseItem,
      status: 'answered' as const,
      answer: item.answer?.trim() ? item.answer : `Resolved in ${roundLabel}.`,
      resolvedInRevisionId: revisionId,
    };
  });

  const updatedAssumptions: AssumptionItem[] | undefined = baseDoc.assumptions?.map((assumption) =>
    assumption.anchor
      ? {
          ...assumption,
          anchor: remapAnchor(assumption.anchor, mappingsById, mappingsByPath, roundLabel),
        }
      : assumption
  );

  const updatedGlossary: GlossaryTerm[] | undefined = baseDoc.glossary?.map((entry) =>
    entry.anchor
      ? {
          ...entry,
          anchor: remapAnchor(entry.anchor, mappingsById, mappingsByPath, roundLabel),
        }
      : entry
  );

  const survivingFileIds = new Set(mergedFiles.map((file) => file.id));
  const updatedChangeMap: ChangeMap | undefined = baseDoc.changeMap
    ? {
        ...baseDoc.changeMap,
        boundaries: baseDoc.changeMap.boundaries.map((boundary) => {
          const prunedFileIds = boundary.fileIds.filter((fid) => survivingFileIds.has(fid));
          if (prunedFileIds.length === boundary.fileIds.length) {
            return boundary;
          }
          return {
            ...boundary,
            fileIds: prunedFileIds,
          };
        }),
      }
    : undefined;

  // Update concept.relatedFiles for renamed paths, remap block anchors/pinpoints, and flag concepts affected by modified/removed files
  const affectedConceptIds: string[] = [];
  const updatedConcepts: ConceptBreakdown[] = baseDoc.concepts.map((concept) => {
    const nextRelated: string[] = [];
    const seenRelated = new Set<string>();
    const removedRefs: string[] = [];
    const modifiedRefs: string[] = [];
    let relatedChanged = false;

    for (const ref of concept.relatedFiles) {
      const normRef = normalizePath(ref);
      const mapping =
        mappingsById.get(ref) ??
        mappingsByPath.get(normRef) ??
        mappingsByBasename.get(ref);

      let updatedRef = ref;
      const renamedFull = renamedByNormPath.get(normRef);
      if (renamedFull) {
        updatedRef = renamedFull;
      } else {
        const renamedBase = renamedByBasename.get(ref);
        if (renamedBase) {
          updatedRef = renamedBase;
        }
      }

      if (updatedRef !== ref) {
        relatedChanged = true;
      }

      if (!seenRelated.has(updatedRef)) {
        seenRelated.add(updatedRef);
        nextRelated.push(updatedRef);
      }

      if (mapping?.status === 'removed') {
        removedRefs.push(ref);
      } else if (mapping?.status === 'modified') {
        modifiedRefs.push(updatedRef);
      }
    }

    let blocksChanged = false;
    const remappedBlocks = concept.blocks.map((block) => {
      const nextBlock = remapLearningBlock(block, mappingsById, mappingsByPath, roundLabel);
      if (nextBlock !== block) blocksChanged = true;
      return nextBlock;
    });

    const isAffected = removedRefs.length > 0 || modifiedRefs.length > 0;
    if (isAffected) {
      affectedConceptIds.push(concept.id);
    }

    if (!relatedChanged && !isAffected && !blocksChanged) {
      return concept;
    }

    let nextRecheckReason = concept.recheckReason;
    if (removedRefs.length > 0) {
      nextRecheckReason = `Referenced file(s) removed in ${roundLabel}: ${removedRefs.join(', ')}`;
    } else if (modifiedRefs.length > 0) {
      nextRecheckReason = `Referenced file(s) changed in ${roundLabel}: ${modifiedRefs.join(', ')}`;
    }

    return {
      ...concept,
      relatedFiles: nextRelated,
      blocks: remappedBlocks,
      ...(isAffected
        ? {
            needsRecheck: true,
            recheckReason: nextRecheckReason,
          }
        : {}),
    };
  });

  const summary = options?.summary?.trim() || buildAutoSummary(fileDeltas, uniqueResolvedQaIds);

  const totalAdditions = mergedFiles.reduce((acc, f) => acc + f.additions, 0);
  const totalDeletions = mergedFiles.reduce((acc, f) => acc + f.deletions, 0);

  const nextDocBase: ClarityDocument = {
    ...baseDoc,
    updatedAt: now,
    vcs: {
      ...baseDoc.vcs,
      branchOrStream: baseDoc.vcs.branchOrStream ?? updatedDoc.vcs.branchOrStream,
      commitMessage: baseDoc.vcs.commitMessage ?? updatedDoc.vcs.commitMessage,
      stats: {
        filesChanged: mergedFiles.length,
        additions: totalAdditions,
        deletions: totalDeletions,
      },
    },
    files: mergedFiles,
    concepts: updatedConcepts,
    traces: updatedTraces,
    qa: updatedQa,
    assumptions: updatedAssumptions,
    ...(baseDoc.changeMap !== undefined ? { changeMap: updatedChangeMap } : {}),
    ...(baseDoc.glossary !== undefined ? { glossary: updatedGlossary } : {}),
  };

  const afterMetrics = computeRoundMetrics(nextDocBase);

  const revisionDelta: RevisionDelta = {
    id: revisionId,
    roundLabel,
    createdAt: now,
    summary,
    resolvedQaIds: uniqueResolvedQaIds,
    fileDeltas,
    ...(affectedConceptIds.length > 0 ? { affectedConceptIds } : {}),
    metrics: afterMetrics,
    ...((baseDoc.revisions ?? []).length === 0 ? { baselineMetrics: beforeMetrics } : {}),
  };

  return {
    ...nextDocBase,
    revisions: [...(baseDoc.revisions ?? []), revisionDelta],
  };
}
