/**
 * LCS line-remapping helpers (anchors & trace steps) and portable `.review.json`
 * feedback patch creation/merging for Code Clarity documents.
 */

import type {
  AssumptionItem,
  ClarityDocument,
  CodeAnchor,
  CodeFile,
  QAItem,
  RecallResult,
  ReviewFeedbackPatch,
  VerificationCase,
  VerificationStatusUpdate,
} from './schema';

export interface CreateReviewFeedbackPatchInput {
  document: ClarityDocument;
  reviewer: string;
  verdict: ReviewFeedbackPatch['verdict'];
  reviewerNotes?: string;
  checkedFileIds?: string[];
  needsFollowUpFileIds?: string[];
  checkedConceptIds?: string[];
  qa?: QAItem[];
  flaggedAssumptions?: ReviewFeedbackPatch['flaggedAssumptions'];
  verificationUpdates?: VerificationStatusUpdate[];
  addedVerificationCases?: VerificationCase[];
  verificationStatusUpdates?: Record<string, VerificationCase['status']>;
  recallResults?: RecallResult[];
  createdAt?: string;
}

export interface FileLineMapping {
  fileId: string;
  filePath: string;
  newFilePath: string;
  status: 'unchanged' | 'modified' | 'removed';
  exactMap: Map<number, number>;
  anchors: Array<{ oldLine: number; newLine: number }>;
  oldLinesPresent: Set<number>;
  maxNewLine: number;
}

export function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/').trim();
}

export function getBasename(filePath: string): string {
  const norm = normalizePath(filePath);
  const slash = norm.lastIndexOf('/');
  return slash === -1 ? norm : norm.slice(slash + 1);
}

export function filesAreIdentical(a: CodeFile, b: CodeFile): boolean {
  if (a.status !== b.status) return false;
  if (a.additions !== b.additions || a.deletions !== b.deletions) return false;
  if (a.lines.length !== b.lines.length) return false;
  for (let i = 0; i < a.lines.length; i++) {
    const la = a.lines[i];
    const lb = b.lines[i];
    if (la.change !== lb.change || la.text !== lb.text || la.lineNumber !== lb.lineNumber) {
      return false;
    }
  }
  return true;
}

/**
 * Builds an old-line-number -> new-line-number alignment between two snapshots of a file
 * using LCS on the text of non-removed lines.
 */
export function buildFileLineMapping(
  prevFile: CodeFile,
  updatedFile: CodeFile
): FileLineMapping {
  const prevActive = prevFile.lines.filter((l) => l.change !== 'removed');
  const nextActive = updatedFile.lines.filter((l) => l.change !== 'removed');
  const oldLinesPresent = new Set(prevActive.map((l) => l.lineNumber));
  const maxNewLine = nextActive.reduce((max, l) => Math.max(max, l.lineNumber), 0);

  if (updatedFile.status === 'deleted') {
    return {
      fileId: prevFile.id,
      filePath: prevFile.path,
      newFilePath: updatedFile.path,
      status: 'removed',
      exactMap: new Map(),
      anchors: [],
      oldLinesPresent,
      maxNewLine,
    };
  }

  const activeLinesIdentical =
    prevActive.length === nextActive.length &&
    prevActive.every(
      (line, idx) =>
        line.lineNumber === nextActive[idx].lineNumber && line.text === nextActive[idx].text
    );

  if (filesAreIdentical(prevFile, updatedFile) || activeLinesIdentical) {
    const exactMap = new Map<number, number>();
    const anchors: Array<{ oldLine: number; newLine: number }> = [];
    for (const line of prevActive) {
      exactMap.set(line.lineNumber, line.lineNumber);
      anchors.push({ oldLine: line.lineNumber, newLine: line.lineNumber });
    }
    return {
      fileId: prevFile.id,
      filePath: prevFile.path,
      newFilePath: updatedFile.path,
      status: 'unchanged',
      exactMap,
      anchors,
      oldLinesPresent,
      maxNewLine,
    };
  }

  const m = prevActive.length;
  const n = nextActive.length;

  let prefix = 0;
  while (prefix < m && prefix < n && prevActive[prefix].text === nextActive[prefix].text) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < m - prefix &&
    suffix < n - prefix &&
    prevActive[m - 1 - suffix].text === nextActive[n - 1 - suffix].text
  ) {
    suffix++;
  }

  const anchors: Array<{ oldLine: number; newLine: number }> = [];

  for (let i = 0; i < prefix; i++) {
    anchors.push({
      oldLine: prevActive[i].lineNumber,
      newLine: nextActive[i].lineNumber,
    });
  }

  const aMid = prevActive.slice(prefix, m - suffix);
  const bMid = nextActive.slice(prefix, n - suffix);
  const mMid = aMid.length;
  const nMid = bMid.length;

  if (mMid > 0 && nMid > 0) {
    if (mMid * nMid <= 250_000) {
      const cols = nMid + 1;
      const dp = new Uint32Array((mMid + 1) * cols);

      for (let i = 1; i <= mMid; i++) {
        const ai = aMid[i - 1].text;
        const rowOffset = i * cols;
        const prevRowOffset = (i - 1) * cols;
        for (let j = 1; j <= nMid; j++) {
          if (ai === bMid[j - 1].text) {
            dp[rowOffset + j] = dp[prevRowOffset + j - 1] + 1;
          } else {
            const up = dp[prevRowOffset + j];
            const left = dp[rowOffset + j - 1];
            dp[rowOffset + j] = up >= left ? up : left;
          }
        }
      }

      const midPairs: Array<{ oldLine: number; newLine: number }> = [];
      let i = mMid;
      let j = nMid;
      while (i > 0 && j > 0) {
        if (aMid[i - 1].text === bMid[j - 1].text) {
          midPairs.push({
            oldLine: aMid[i - 1].lineNumber,
            newLine: bMid[j - 1].lineNumber,
          });
          i--;
          j--;
        } else if (dp[(i - 1) * cols + j] >= dp[i * cols + (j - 1)]) {
          i--;
        } else {
          j--;
        }
      }
      midPairs.reverse();
      anchors.push(...midPairs);
    } else {
      // Monotonic greedy fallback for very large files
      const positionsByText = new Map<string, number[]>();
      for (let j = 0; j < nMid; j++) {
        const text = bMid[j].text;
        const list = positionsByText.get(text);
        if (list) {
          list.push(j);
        } else {
          positionsByText.set(text, [j]);
        }
      }
      let minNextIdx = 0;
      for (let i = 0; i < mMid; i++) {
        const list = positionsByText.get(aMid[i].text);
        if (!list) continue;
        let lo = 0;
        let hi = list.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (list[mid] < minNextIdx) lo = mid + 1;
          else hi = mid;
        }
        if (lo < list.length) {
          const matchedJ = list[lo];
          anchors.push({
            oldLine: aMid[i].lineNumber,
            newLine: bMid[matchedJ].lineNumber,
          });
          minNextIdx = matchedJ + 1;
        }
      }
    }
  }

  for (let k = 0; k < suffix; k++) {
    anchors.push({
      oldLine: prevActive[m - suffix + k].lineNumber,
      newLine: nextActive[n - suffix + k].lineNumber,
    });
  }

  const exactMap = new Map<number, number>();
  for (const pair of anchors) {
    exactMap.set(pair.oldLine, pair.newLine);
  }

  return {
    fileId: prevFile.id,
    filePath: prevFile.path,
    newFilePath: updatedFile.path,
    status: 'modified',
    exactMap,
    anchors,
    oldLinesPresent,
    maxNewLine,
  };
}

export function remapLineNumber(oldLine: number, mapping: FileLineMapping): number {
  if (mapping.status !== 'modified') {
    return oldLine;
  }

  const exact = mapping.exactMap.get(oldLine);
  if (exact !== undefined) {
    return exact;
  }

  const { anchors } = mapping;
  if (anchors.length === 0) {
    if (mapping.oldLinesPresent.has(oldLine) && mapping.maxNewLine > 0) {
      return Math.max(1, Math.min(oldLine, mapping.maxNewLine));
    }
    return Math.max(1, oldLine);
  }

  let lo = 0;
  let hi = anchors.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid].oldLine < oldLine) lo = mid + 1;
    else hi = mid;
  }

  const prevAnchor = lo > 0 ? anchors[lo - 1] : undefined;
  const nextAnchor = lo < anchors.length ? anchors[lo] : undefined;

  let estimated: number;
  if (prevAnchor) {
    estimated = oldLine + (prevAnchor.newLine - prevAnchor.oldLine);
    if (nextAnchor) {
      estimated = Math.max(prevAnchor.newLine, Math.min(estimated, nextAnchor.newLine));
    }
  } else if (nextAnchor) {
    estimated = oldLine + (nextAnchor.newLine - nextAnchor.oldLine);
  } else {
    estimated = oldLine;
  }

  if (mapping.oldLinesPresent.has(oldLine) && mapping.maxNewLine > 0) {
    estimated = Math.min(estimated, mapping.maxNewLine);
  }

  return Math.max(1, estimated);
}

export function remapRange(
  startLine: number,
  endLine: number,
  mapping: FileLineMapping,
  roundLabel: string
): {
  startLine: number;
  endLine: number;
  needsRecheck: boolean;
  recheckReason?: string;
} {
  if (mapping.status === 'removed') {
    return {
      startLine,
      endLine,
      needsRecheck: true,
      recheckReason: `File removed in ${roundLabel}`,
    };
  }

  if (mapping.status === 'unchanged') {
    return {
      startLine,
      endLine,
      needsRecheck: false,
    };
  }

  const newStart = remapLineNumber(startLine, mapping);
  const rawNewEnd = remapLineNumber(endLine, mapping);
  const newEnd = Math.max(newStart, rawNewEnd);

  let targetChanged = false;
  const rangeStart = Math.min(startLine, endLine);
  const rangeEnd = Math.max(startLine, endLine);

  for (let ln = rangeStart; ln <= rangeEnd; ln++) {
    if (mapping.oldLinesPresent.has(ln) && !mapping.exactMap.has(ln)) {
      targetChanged = true;
      break;
    }
  }

  // Also flag if new lines were inserted strictly inside the target range
  if (
    !targetChanged &&
    rangeEnd > rangeStart &&
    mapping.exactMap.has(rangeStart) &&
    mapping.exactMap.has(rangeEnd)
  ) {
    const oldSpan = rangeEnd - rangeStart;
    const newSpan = mapping.exactMap.get(rangeEnd)! - mapping.exactMap.get(rangeStart)!;
    if (newSpan !== oldSpan) {
      targetChanged = true;
    }
  }

  return {
    startLine: newStart,
    endLine: newEnd,
    needsRecheck: targetChanged,
    recheckReason: targetChanged ? `Target lines changed in ${roundLabel}` : undefined,
  };
}

export function lookupMapping(
  fileId: string | undefined,
  filePath: string | undefined,
  mappingsById: Map<string, FileLineMapping>,
  mappingsByPath: Map<string, FileLineMapping>
): FileLineMapping | undefined {
  if (fileId) {
    const byId = mappingsById.get(fileId);
    if (byId) return byId;
  }
  if (filePath) {
    const byPath = mappingsByPath.get(normalizePath(filePath));
    if (byPath) return byPath;
  }
  return undefined;
}

function updateAnchorLabel(
  label: string,
  oldStart: number | undefined,
  oldEnd: number | undefined,
  newStart: number | undefined,
  newEnd: number | undefined,
  oldPath?: string,
  newPath?: string
): string {
  let updated = label;

  if (oldPath && newPath && normalizePath(oldPath) !== normalizePath(newPath)) {
    const oldNorm = normalizePath(oldPath);
    const newNorm = normalizePath(newPath);
    const oldBase = getBasename(oldNorm);
    const newBase = getBasename(newNorm);

    if (updated === oldNorm) {
      updated = newNorm;
    } else if (updated.startsWith(`${oldNorm}:`)) {
      updated = `${newNorm}${updated.slice(oldNorm.length)}`;
    } else if (oldBase && newBase && oldBase !== newBase) {
      if (updated === oldBase) {
        updated = newBase;
      } else if (updated.startsWith(`${oldBase}:`)) {
        updated = `${newBase}${updated.slice(oldBase.length)}`;
      }
    }
  }

  if (oldStart !== undefined && newStart !== undefined) {
    if (oldEnd !== undefined) {
      const rangeSuffix = `:${oldStart}-${oldEnd}`;
      if (updated.endsWith(rangeSuffix)) {
        const targetEnd = newEnd ?? newStart;
        return `${updated.slice(0, -rangeSuffix.length)}:${newStart}-${targetEnd}`;
      }
    }
    const singleSuffix = `:${oldStart}`;
    if (updated.endsWith(singleSuffix)) {
      return `${updated.slice(0, -singleSuffix.length)}:${newStart}`;
    }
  }

  return updated;
}

export function remapAnchor(
  anchor: CodeAnchor,
  mappingsById: Map<string, FileLineMapping>,
  mappingsByPath: Map<string, FileLineMapping>,
  roundLabel: string
): CodeAnchor {
  const mapping = lookupMapping(anchor.fileId, anchor.filePath, mappingsById, mappingsByPath);
  if (!mapping) return anchor;

  if (mapping.status === 'removed') {
    return {
      ...anchor,
      needsRecheck: true,
      recheckReason: `File removed in ${roundLabel}`,
    };
  }

  const isRenamed = normalizePath(mapping.filePath) !== normalizePath(mapping.newFilePath);
  const nextFilePath =
    anchor.filePath !== undefined && isRenamed ? mapping.newFilePath : anchor.filePath;

  if (anchor.startLine === undefined) {
    if (!isRenamed) return anchor;
    return {
      ...anchor,
      filePath: nextFilePath,
      label: updateAnchorLabel(
        anchor.label,
        undefined,
        undefined,
        undefined,
        undefined,
        mapping.filePath,
        mapping.newFilePath
      ),
    };
  }

  const origEnd = anchor.endLine ?? anchor.startLine;
  const remapped = remapRange(anchor.startLine, origEnd, mapping, roundLabel);
  const nextEndLine = anchor.endLine !== undefined ? remapped.endLine : undefined;
  const nextLabel = updateAnchorLabel(
    anchor.label,
    anchor.startLine,
    anchor.endLine,
    remapped.startLine,
    nextEndLine,
    mapping.filePath,
    mapping.newFilePath
  );

  return {
    ...anchor,
    filePath: nextFilePath,
    startLine: remapped.startLine,
    endLine: nextEndLine,
    label: nextLabel,
    needsRecheck: remapped.needsRecheck ? true : anchor.needsRecheck,
    recheckReason: remapped.needsRecheck ? remapped.recheckReason : anchor.recheckReason,
  };
}

const VALID_VERIFICATION_KINDS = new Set<VerificationCase['kind']>([
  'automated',
  'manual',
  'benchmark',
  'visual',
]);

const VALID_VERIFICATION_STATUSES = new Set<VerificationCase['status']>([
  'pass',
  'fail',
  'pending',
]);

function isValidVerificationCaseCandidate(value: unknown): value is VerificationCase {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<VerificationCase>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.trim().length > 0 &&
    typeof candidate.name === 'string' &&
    candidate.name.trim().length > 0 &&
    typeof candidate.result === 'string' &&
    candidate.result.trim().length > 0
  );
}

function cloneVerificationCase(item: VerificationCase): VerificationCase {
  const cloned: VerificationCase = {
    id: item.id.trim(),
    name: item.name.trim(),
    kind: VALID_VERIFICATION_KINDS.has(item.kind) ? item.kind : 'manual',
    status: VALID_VERIFICATION_STATUSES.has(item.status) ? item.status : 'pending',
    result: item.result.trim(),
  };
  if (typeof item.commandOrSetup === 'string' && item.commandOrSetup.trim()) {
    cloned.commandOrSetup = item.commandOrSetup.trim();
  }
  if (typeof item.imageSrc === 'string' && item.imageSrc.trim()) {
    cloned.imageSrc = item.imageSrc.trim();
  }
  return cloned;
}

function normalizeRecallResultsForPatch(raw: unknown): RecallResult[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, RecallResult>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<RecallResult>;
    const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
    if (!id) continue;
    if (candidate.selfGrade !== 'got-it' && candidate.selfGrade !== 'review') continue;

    const selectedLine =
      typeof candidate.selectedLine === 'number' &&
      Number.isFinite(candidate.selectedLine) &&
      Math.floor(candidate.selectedLine) > 0
        ? Math.floor(candidate.selectedLine)
        : undefined;
    const attemptCount =
      typeof candidate.attemptCount === 'number' &&
      Number.isFinite(candidate.attemptCount) &&
      Math.floor(candidate.attemptCount) >= 0
        ? Math.floor(candidate.attemptCount)
        : undefined;

    byId.set(id, {
      id,
      selfGrade: candidate.selfGrade,
      ...(typeof candidate.label === 'string' && candidate.label.trim()
        ? { label: candidate.label.trim() }
        : {}),
      ...(typeof candidate.prediction === 'string' && candidate.prediction.trim()
        ? { prediction: candidate.prediction.trim() }
        : {}),
      ...(typeof candidate.updatedAt === 'string' && candidate.updatedAt.trim()
        ? { updatedAt: candidate.updatedAt.trim() }
        : {}),
      ...(typeof candidate.selectedOptionId === 'string' && candidate.selectedOptionId.trim()
        ? { selectedOptionId: candidate.selectedOptionId.trim() }
        : {}),
      ...(selectedLine !== undefined ? { selectedLine } : {}),
      ...(attemptCount !== undefined ? { attemptCount } : {}),
    });
  }
  return Array.from(byId.values());
}

/**
 * Creates a portable reviewer feedback patch from a reviewer's session state so it can be
 * shared back with the author and merged into the canonical ClarityDocument.
 */
export function createReviewFeedbackPatch(
  input: CreateReviewFeedbackPatchInput
): ReviewFeedbackPatch {
  const { document } = input;
  const qa = (
    input.qa ?? document.qa.filter((item) => item.role === 'reviewer' || item.role === 'local')
  ).map((item) => ({
    ...item,
    tags: [...item.tags],
    anchor: item.anchor ? { ...item.anchor } : undefined,
  }));

  const flaggedAssumptions =
    input.flaggedAssumptions !== undefined
      ? input.flaggedAssumptions.map((entry) => ({ ...entry }))
      : (document.assumptions ?? [])
          .filter(
            (a) =>
              a.status === 'flagged' || a.status === 'verified' || a.status === 'unverified'
          )
          .map((a) => ({ id: a.id, status: a.status }));

  const checkedFileIds = Array.from(new Set(input.checkedFileIds ?? []));
  const checkedFileIdSet = new Set(checkedFileIds);
  const needsFollowUpFileIds = Array.from(new Set(input.needsFollowUpFileIds ?? [])).filter(
    (id) => !checkedFileIdSet.has(id)
  );

  const patch: ReviewFeedbackPatch = {
    schemaVersion: '1.0',
    kind: 'review-feedback',
    documentId: document.id,
    changelistId: document.vcs.changelistId,
    reviewer: input.reviewer.trim() || 'Reviewer',
    createdAt: input.createdAt ?? new Date().toISOString(),
    verdict: input.verdict,
    reviewerNotes: input.reviewerNotes?.trim() ?? '',
    checkedFileIds,
    ...(needsFollowUpFileIds.length > 0 ? { needsFollowUpFileIds } : {}),
    checkedConceptIds: Array.from(new Set(input.checkedConceptIds ?? [])),
    qa,
  };

  if (flaggedAssumptions.length > 0 || input.flaggedAssumptions !== undefined) {
    patch.flaggedAssumptions = flaggedAssumptions;
  }

  if (input.verificationStatusUpdates !== undefined) {
    const normalizedStatusUpdates: Record<string, VerificationCase['status']> = {};
    for (const [rawId, status] of Object.entries(input.verificationStatusUpdates)) {
      const id = rawId.trim();
      if (!id || !VALID_VERIFICATION_STATUSES.has(status)) continue;
      normalizedStatusUpdates[id] = status;
    }
    patch.verificationStatusUpdates = normalizedStatusUpdates;
  }

  if (input.verificationUpdates !== undefined) {
    patch.verificationUpdates = input.verificationUpdates
      .filter(
        (entry) =>
          Boolean(entry) &&
          typeof entry.id === 'string' &&
          entry.id.trim().length > 0 &&
          VALID_VERIFICATION_STATUSES.has(entry.status)
      )
      .map((entry) => ({
        id: entry.id.trim(),
        status: entry.status,
        ...(typeof entry.result === 'string' && entry.result.trim()
          ? { result: entry.result.trim() }
          : {}),
      }));
  }

  if (input.addedVerificationCases !== undefined) {
    const seen = new Set<string>();
    const normalizedAdded: VerificationCase[] = [];
    for (const item of input.addedVerificationCases) {
      if (!isValidVerificationCaseCandidate(item)) continue;
      const id = item.id.trim();
      if (seen.has(id)) continue;
      seen.add(id);
      normalizedAdded.push(cloneVerificationCase(item));
    }
    patch.addedVerificationCases = normalizedAdded;
  }

  if (input.recallResults !== undefined) {
    patch.recallResults = normalizeRecallResultsForPatch(input.recallResults);
  }

  return patch;
}

/**
 * Merges a reviewer's feedback patch into a ClarityDocument:
 * - Appends new Q&A items while deduplicating by `id` or normalized `question` text
 * - Updates matching verification cases and appends non-duplicate added verification cases
 * - Records reviewer sign-off verdict, notes, and checklist progress idempotently
 * - Updates matching assumption statuses (and appends optional reviewer notes)
 */
export function mergeReviewFeedbackPatch(
  doc: ClarityDocument,
  patch: ReviewFeedbackPatch
): {
  document: ClarityDocument;
  addedQaCount: number;
  updatedAssumptionsCount: number;
  addedVerificationCount: number;
  updatedVerificationCount: number;
  recordedSignOff: boolean;
} {
  const existingQaIds = new Set(doc.qa.map((item) => item.id));
  const existingQuestions = new Set(
    doc.qa.map((item) => item.question.trim().toLowerCase()).filter((q) => q.length > 0)
  );

  const mergedQa: QAItem[] = [...doc.qa];
  let addedQaCount = 0;

  for (const item of Array.isArray(patch.qa) ? patch.qa : []) {
    if (!item || typeof item.question !== 'string' || !item.question.trim()) {
      continue;
    }
    const normalizedQuestion = item.question.trim().toLowerCase();
    if (existingQaIds.has(item.id) || existingQuestions.has(normalizedQuestion)) {
      continue;
    }

    const normalizedTags = Array.isArray(item.tags)
      ? item.tags.filter((t): t is string => typeof t === 'string')
      : [];

    mergedQa.push({
      ...item,
      tags: normalizedTags,
      anchor: item.anchor ? { ...item.anchor } : undefined,
    });
    existingQaIds.add(item.id);
    existingQuestions.add(normalizedQuestion);
    addedQaCount++;
  }

  // Merge verification status updates, structured updates, and added cases into doc.verification
  const verificationUpdateMap = new Map<
    string,
    { status: VerificationCase['status']; result?: string }
  >();

  if (patch.verificationStatusUpdates && typeof patch.verificationStatusUpdates === 'object') {
    for (const [rawId, rawStatus] of Object.entries(patch.verificationStatusUpdates)) {
      const id = rawId.trim();
      if (!id || !VALID_VERIFICATION_STATUSES.has(rawStatus)) continue;
      verificationUpdateMap.set(id, { status: rawStatus });
    }
  }

  if (Array.isArray(patch.verificationUpdates)) {
    for (const entry of patch.verificationUpdates) {
      if (!entry || typeof entry !== 'object') continue;
      const id = typeof entry.id === 'string' ? entry.id.trim() : '';
      if (!id || !VALID_VERIFICATION_STATUSES.has(entry.status)) continue;
      const trimmedResult =
        typeof entry.result === 'string' && entry.result.trim()
          ? entry.result.trim()
          : undefined;
      verificationUpdateMap.set(id, { status: entry.status, result: trimmedResult });
    }
  }

  const existingCases = doc.verification?.cases ?? [];
  const existingCaseIndexById = new Map<string, number>();
  let updatedVerificationCount = 0;
  let addedVerificationCount = 0;

  const mergedVerificationCases: VerificationCase[] = existingCases.map((existing, idx) => {
    existingCaseIndexById.set(existing.id, idx);
    const update = verificationUpdateMap.get(existing.id);
    if (!update) return existing;

    const statusChanged = existing.status !== update.status;
    const resultChanged = update.result !== undefined && update.result !== existing.result;

    if (!statusChanged && !resultChanged) {
      return existing;
    }

    updatedVerificationCount++;
    return {
      ...existing,
      status: update.status,
      ...(resultChanged && update.result !== undefined ? { result: update.result } : {}),
    };
  });

  if (Array.isArray(patch.addedVerificationCases)) {
    for (const candidate of patch.addedVerificationCases) {
      if (!isValidVerificationCaseCandidate(candidate)) continue;
      const cloned = cloneVerificationCase(candidate);
      const existingIdx = existingCaseIndexById.get(cloned.id);

      if (existingIdx !== undefined) {
        // Deduplicate by ID: if no explicit update already handled this ID, apply status/result change cleanly.
        if (!verificationUpdateMap.has(cloned.id)) {
          const current = mergedVerificationCases[existingIdx];
          const statusChanged = current.status !== cloned.status;
          const resultChanged = current.result !== cloned.result;
          if (statusChanged || resultChanged) {
            mergedVerificationCases[existingIdx] = {
              ...current,
              status: cloned.status,
              result: cloned.result,
            };
            updatedVerificationCount++;
          }
        }
        continue;
      }

      existingCaseIndexById.set(cloned.id, mergedVerificationCases.length);
      mergedVerificationCases.push(cloned);
      addedVerificationCount++;
    }
  }

  const mergedVerification =
    addedVerificationCount > 0 || updatedVerificationCount > 0
      ? {
          summary:
            doc.verification?.summary || `Verification evidence for ${doc.vcs.changelistId}`,
          ...(doc.verification?.environment
            ? { environment: doc.verification.environment }
            : {}),
          cases: mergedVerificationCases,
        }
      : doc.verification;

  let recordedSignOff = false;
  const reviewerName =
    typeof patch.reviewer === 'string' && patch.reviewer.trim()
      ? patch.reviewer.trim()
      : 'Reviewer';
  const reviewerNotes =
    typeof patch.reviewerNotes === 'string' ? patch.reviewerNotes.trim() : '';
  const verdict: ReviewFeedbackPatch['verdict'] =
    patch.verdict === 'approve' || patch.verdict === 'needs-changes' || patch.verdict === 'comment'
      ? patch.verdict
      : 'comment';
  const checkedFilesCount = Array.isArray(patch.checkedFileIds) ? patch.checkedFileIds.length : 0;
  const checkedConceptsCount = Array.isArray(patch.checkedConceptIds)
    ? patch.checkedConceptIds.length
    : 0;

  if (reviewerNotes.length > 0 || verdict !== 'comment') {
    const reviewerSlug =
      reviewerName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'reviewer';
    const createdAtKey =
      typeof patch.createdAt === 'string' && patch.createdAt.trim()
        ? patch.createdAt.trim()
        : 'unknown';
    const signOffId = `qa-feedback-${createdAtKey}-${reviewerSlug}`;

    if (!existingQaIds.has(signOffId)) {
      const summaryLines: string[] = [
        reviewerNotes || 'No additional notes.',
        '',
        `Checklist: ${checkedFilesCount}/${doc.files.length} files · ${checkedConceptsCount}/${doc.concepts.length} concepts verified.`,
      ];

      if (Array.isArray(patch.recallResults) && patch.recallResults.length > 0) {
        let gotItCount = 0;
        let reviewCount = 0;
        for (const entry of patch.recallResults) {
          if (!entry || typeof entry !== 'object') continue;
          if (entry.selfGrade === 'got-it') gotItCount++;
          else if (entry.selfGrade === 'review') reviewCount++;
        }
        const totalRecall = gotItCount + reviewCount;
        if (totalRecall > 0) {
          summaryLines.push(
            `Active Recall: ${gotItCount}/${totalRecall} mastered (${reviewCount} needs review).`
          );
        }
      }

      if (mergedVerificationCases.length > 0) {
        let passCount = 0;
        let failCount = 0;
        let pendingCount = 0;
        for (const c of mergedVerificationCases) {
          if (c.status === 'pass') passCount++;
          else if (c.status === 'fail') failCount++;
          else pendingCount++;
        }
        summaryLines.push(
          `Verification: ${passCount} pass · ${failCount} fail · ${pendingCount} pending.`
        );
      }

      mergedQa.push({
        id: signOffId,
        question: `[Review Sign-Off: ${verdict.toUpperCase()}] Feedback from ${reviewerName}`,
        askedBy: reviewerName,
        role: 'reviewer',
        status: verdict === 'needs-changes' ? 'unanswered' : 'answered',
        tags: ['review-signoff', verdict],
        answer: summaryLines.join('\n'),
        createdAt:
          typeof patch.createdAt === 'string' && patch.createdAt.trim()
            ? patch.createdAt.trim()
            : new Date().toISOString(),
      });
      existingQaIds.add(signOffId);
      recordedSignOff = true;
    }
  }

  const VALID_ASSUMPTION_STATUSES = new Set<AssumptionItem['status']>([
    'verified',
    'unverified',
    'flagged',
  ]);
  const flaggedMap = new Map<
    string,
    { id: string; status: AssumptionItem['status']; note?: string }
  >();
  for (const entry of patch.flaggedAssumptions ?? []) {
    if (
      typeof entry.id === 'string' &&
      entry.id.trim().length > 0 &&
      VALID_ASSUMPTION_STATUSES.has(entry.status)
    ) {
      flaggedMap.set(entry.id, entry);
    }
  }

  let updatedAssumptionsCount = 0;
  const mergedAssumptions: AssumptionItem[] | undefined = doc.assumptions?.map((assumption) => {
    const update = flaggedMap.get(assumption.id);
    if (!update) return assumption;

    const note = update.note?.trim();
    const noteSuffix = note ? `[Reviewer note: ${note}]` : '';
    const statusChanged = assumption.status !== update.status;
    const shouldAppendNote =
      noteSuffix.length > 0 && !assumption.guardOrMitigation.includes(noteSuffix);

    if (!statusChanged && !shouldAppendNote) {
      return assumption;
    }

    updatedAssumptionsCount++;
    const nextGuard = shouldAppendNote
      ? assumption.guardOrMitigation.trim()
        ? `${assumption.guardOrMitigation.trim()} ${noteSuffix}`
        : noteSuffix
      : assumption.guardOrMitigation;

    return {
      ...assumption,
      status: update.status,
      guardOrMitigation: nextGuard,
    };
  });

  const document: ClarityDocument = {
    ...doc,
    updatedAt: new Date().toISOString(),
    qa: mergedQa,
    assumptions: mergedAssumptions,
    verification: mergedVerification,
  };

  return {
    document,
    addedQaCount,
    updatedAssumptionsCount,
    addedVerificationCount,
    updatedVerificationCount,
    recordedSignOff,
  };
}
