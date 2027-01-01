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
  addedAssumptions?: AssumptionItem[];
  baseAssumptionIds?: Iterable<string>;
  baseAssumptions?: AssumptionItem[];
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

const VALID_ASSUMPTION_CATEGORIES = new Set<AssumptionItem['category']>([
  'networking',
  'threading',
  'lifetime',
  'state',
  'security',
  'performance',
]);

const VALID_ASSUMPTION_SEVERITIES = new Set<AssumptionItem['severity']>([
  'high',
  'medium',
  'low',
]);

const VALID_ASSUMPTION_STATUSES = new Set<AssumptionItem['status']>([
  'verified',
  'unverified',
  'flagged',
]);

const VALID_CONTENT_ORIGINS = new Set<NonNullable<AssumptionItem['origin']>>([
  'authored',
  'ai',
  'auto-draft',
]);

function cloneCodeAnchor(anchor: unknown): CodeAnchor | undefined {
  if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) return undefined;
  const raw = anchor as Partial<CodeAnchor>;
  const label = typeof raw.label === 'string' ? raw.label.trim() : '';
  if (!label) return undefined;

  const cloned: CodeAnchor = { label };
  if (typeof raw.fileId === 'string' && raw.fileId.trim()) cloned.fileId = raw.fileId.trim();
  if (typeof raw.filePath === 'string' && raw.filePath.trim()) {
    cloned.filePath = raw.filePath.trim();
  }
  if (typeof raw.startLine === 'number' && Number.isFinite(raw.startLine) && raw.startLine > 0) {
    cloned.startLine = Math.floor(raw.startLine);
  }
  if (
    typeof raw.endLine === 'number' &&
    Number.isFinite(raw.endLine) &&
    raw.endLine > 0 &&
    (cloned.startLine === undefined || Math.floor(raw.endLine) >= cloned.startLine)
  ) {
    cloned.endLine = Math.floor(raw.endLine);
  }
  if (typeof raw.traceId === 'string' && raw.traceId.trim()) cloned.traceId = raw.traceId.trim();
  if (typeof raw.stepId === 'string' && raw.stepId.trim()) cloned.stepId = raw.stepId.trim();
  if (typeof raw.conceptId === 'string' && raw.conceptId.trim()) {
    cloned.conceptId = raw.conceptId.trim();
  }
  if (typeof raw.needsRecheck === 'boolean') cloned.needsRecheck = raw.needsRecheck;
  if (typeof raw.recheckReason === 'string' && raw.recheckReason.trim()) {
    cloned.recheckReason = raw.recheckReason.trim();
  }
  return cloned;
}

function isValidAssumptionCandidate(value: unknown): value is AssumptionItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Partial<AssumptionItem>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.trim().length > 0 &&
    typeof candidate.statement === 'string' &&
    candidate.statement.trim().length > 0
  );
}

function cloneAssumptionItem(item: AssumptionItem): AssumptionItem {
  const anchor = cloneCodeAnchor(item.anchor);
  return {
    id: item.id.trim(),
    statement: item.statement.trim(),
    category: VALID_ASSUMPTION_CATEGORIES.has(item.category) ? item.category : 'state',
    severity: VALID_ASSUMPTION_SEVERITIES.has(item.severity) ? item.severity : 'medium',
    ifViolated: typeof item.ifViolated === 'string' ? item.ifViolated.trim() : '',
    guardOrMitigation:
      typeof item.guardOrMitigation === 'string' ? item.guardOrMitigation.trim() : '',
    status: VALID_ASSUMPTION_STATUSES.has(item.status) ? item.status : 'unverified',
    ...(anchor ? { anchor } : {}),
    ...(item.origin && VALID_CONTENT_ORIGINS.has(item.origin) ? { origin: item.origin } : {}),
  };
}

export function normalizeAddedAssumptions(raw: unknown): AssumptionItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const normalized: AssumptionItem[] = [];
  for (const item of raw) {
    if (!isValidAssumptionCandidate(item)) continue;
    const cloned = cloneAssumptionItem(item);
    if (seen.has(cloned.id)) continue;
    seen.add(cloned.id);
    normalized.push(cloned);
  }
  return normalized;
}

export function normalizeFlaggedAssumptions(
  raw: unknown
): NonNullable<ReviewFeedbackPatch['flaggedAssumptions']> {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const normalized: NonNullable<ReviewFeedbackPatch['flaggedAssumptions']> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const entry = item as {
      id?: unknown;
      status?: unknown;
      note?: unknown;
      guardOrMitigation?: unknown;
    };
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!id || seen.has(id)) continue;
    if (
      typeof entry.status !== 'string' ||
      !VALID_ASSUMPTION_STATUSES.has(entry.status as AssumptionItem['status'])
    ) {
      continue;
    }
    seen.add(id);
    const note =
      typeof entry.note === 'string' && entry.note.trim().length > 0
        ? entry.note.trim()
        : undefined;
    const guardOrMitigation =
      typeof entry.guardOrMitigation === 'string' && entry.guardOrMitigation.trim().length > 0
        ? entry.guardOrMitigation.trim()
        : undefined;
    normalized.push({
      id,
      status: entry.status as AssumptionItem['status'],
      ...(note ? { note } : {}),
      ...(guardOrMitigation ? { guardOrMitigation } : {}),
    });
  }
  return normalized;
}

/**
 * Parses and validates a `.review.json` feedback patch payload (string or object),
 * sanitizing `flaggedAssumptions` (including optional `guardOrMitigation`),
 * `addedAssumptions`, verification updates/cases, and recall results.
 */
export function parseReviewFeedbackPatch(raw: unknown): ReviewFeedbackPatch | null {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

  const candidate = parsed as Record<string, unknown>;
  const hasFilesArray = Array.isArray(candidate.files);
  const looksLikePatch =
    candidate.kind === 'review-feedback' ||
    (!hasFilesArray &&
      (Array.isArray(candidate.qa) ||
        Array.isArray(candidate.flaggedAssumptions) ||
        Array.isArray(candidate.addedAssumptions) ||
        Array.isArray(candidate.verificationUpdates) ||
        Array.isArray(candidate.addedVerificationCases) ||
        Array.isArray(candidate.recallResults)));

  if (!looksLikePatch) return null;

  const checkedFileIds = Array.isArray(candidate.checkedFileIds)
    ? Array.from(
        new Set(candidate.checkedFileIds.filter((id): id is string => typeof id === 'string' && id.length > 0))
      )
    : [];
  const checkedFileIdSet = new Set(checkedFileIds);
  const needsFollowUpFileIds = Array.isArray(candidate.needsFollowUpFileIds)
    ? Array.from(
        new Set(
          candidate.needsFollowUpFileIds.filter(
            (id): id is string =>
              typeof id === 'string' && id.length > 0 && !checkedFileIdSet.has(id)
          )
        )
      )
    : [];
  const checkedConceptIds = Array.isArray(candidate.checkedConceptIds)
    ? Array.from(
        new Set(
          candidate.checkedConceptIds.filter(
            (id): id is string => typeof id === 'string' && id.length > 0
          )
        )
      )
    : [];

  const flaggedAssumptions = Array.isArray(candidate.flaggedAssumptions)
    ? normalizeFlaggedAssumptions(candidate.flaggedAssumptions)
    : undefined;
  const addedAssumptions = Array.isArray(candidate.addedAssumptions)
    ? normalizeAddedAssumptions(candidate.addedAssumptions)
    : undefined;
  const recallResults = Array.isArray(candidate.recallResults)
    ? normalizeRecallResultsForPatch(candidate.recallResults)
    : undefined;

  const verificationUpdates = Array.isArray(candidate.verificationUpdates)
    ? candidate.verificationUpdates
        .filter(
          (entry): entry is VerificationStatusUpdate =>
            Boolean(entry) &&
            typeof entry === 'object' &&
            typeof (entry as Partial<VerificationStatusUpdate>).id === 'string' &&
            (entry as VerificationStatusUpdate).id.trim().length > 0 &&
            VALID_VERIFICATION_STATUSES.has((entry as VerificationStatusUpdate).status)
        )
        .map((entry) => ({
          id: entry.id.trim(),
          status: entry.status,
          ...(typeof entry.result === 'string' && entry.result.trim()
            ? { result: entry.result.trim() }
            : {}),
        }))
    : undefined;

  const addedVerificationCases = Array.isArray(candidate.addedVerificationCases)
    ? (() => {
        const seen = new Set<string>();
        const cases: VerificationCase[] = [];
        for (const item of candidate.addedVerificationCases) {
          if (!isValidVerificationCaseCandidate(item)) continue;
          const cloned = cloneVerificationCase(item);
          if (seen.has(cloned.id)) continue;
          seen.add(cloned.id);
          cases.push(cloned);
        }
        return cases;
      })()
    : undefined;

  const verificationStatusUpdates =
    candidate.verificationStatusUpdates &&
    typeof candidate.verificationStatusUpdates === 'object' &&
    !Array.isArray(candidate.verificationStatusUpdates)
      ? (() => {
          const map: Record<string, VerificationCase['status']> = {};
          for (const [rawId, status] of Object.entries(
            candidate.verificationStatusUpdates as Record<string, unknown>
          )) {
            const id = rawId.trim();
            if (
              id &&
              typeof status === 'string' &&
              VALID_VERIFICATION_STATUSES.has(status as VerificationCase['status'])
            ) {
              map[id] = status as VerificationCase['status'];
            }
          }
          return map;
        })()
      : undefined;

  return {
    schemaVersion: '1.0',
    kind: 'review-feedback',
    documentId: typeof candidate.documentId === 'string' ? candidate.documentId : '',
    changelistId: typeof candidate.changelistId === 'string' ? candidate.changelistId : '',
    reviewer:
      typeof candidate.reviewer === 'string' && candidate.reviewer.trim()
        ? candidate.reviewer.trim()
        : 'Reviewer',
    createdAt:
      typeof candidate.createdAt === 'string' && candidate.createdAt.trim()
        ? candidate.createdAt.trim()
        : new Date().toISOString(),
    verdict:
      candidate.verdict === 'approve' ||
      candidate.verdict === 'needs-changes' ||
      candidate.verdict === 'comment'
        ? candidate.verdict
        : 'comment',
    reviewerNotes: typeof candidate.reviewerNotes === 'string' ? candidate.reviewerNotes : '',
    checkedFileIds,
    ...(needsFollowUpFileIds.length > 0 ? { needsFollowUpFileIds } : {}),
    checkedConceptIds,
    qa: Array.isArray(candidate.qa) ? (candidate.qa as QAItem[]) : [],
    ...(flaggedAssumptions !== undefined ? { flaggedAssumptions } : {}),
    ...(addedAssumptions !== undefined && addedAssumptions.length > 0
      ? { addedAssumptions }
      : {}),
    ...(recallResults !== undefined && recallResults.length > 0 ? { recallResults } : {}),
    ...(verificationUpdates !== undefined ? { verificationUpdates } : {}),
    ...(addedVerificationCases !== undefined ? { addedVerificationCases } : {}),
    ...(verificationStatusUpdates !== undefined ? { verificationStatusUpdates } : {}),
  };
}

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
    if (!id || byId.has(id)) continue;
    if (candidate.selfGrade !== 'got-it' && candidate.selfGrade !== 'review') continue;

    const selectedLine =
      typeof candidate.selectedLine === 'number' &&
      Number.isInteger(candidate.selectedLine) &&
      candidate.selectedLine >= 1
        ? candidate.selectedLine
        : undefined;
    const attemptCount =
      typeof candidate.attemptCount === 'number' &&
      Number.isInteger(candidate.attemptCount) &&
      candidate.attemptCount >= 0
        ? candidate.attemptCount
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

  const docAssumptions = document.assumptions ?? [];
  const baseAssumptionsById = new Map<string, AssumptionItem>();
  if (Array.isArray(input.baseAssumptions)) {
    for (const a of input.baseAssumptions) {
      if (a && typeof a.id === 'string' && a.id.trim()) {
        baseAssumptionsById.set(a.id.trim(), a);
      }
    }
  }
  const baseAssumptionIdSet: Set<string> | null =
    input.baseAssumptionIds !== undefined || input.baseAssumptions !== undefined
      ? new Set<string>([
          ...baseAssumptionsById.keys(),
          ...(input.baseAssumptionIds ?? []),
        ])
      : null;

  const flaggedAssumptions =
    input.flaggedAssumptions !== undefined
      ? normalizeFlaggedAssumptions(input.flaggedAssumptions)
      : (baseAssumptionIdSet
          ? docAssumptions.filter((a) => baseAssumptionIdSet.has(a.id))
          : docAssumptions
        )
          .filter(
            (a) =>
              a.status === 'flagged' || a.status === 'verified' || a.status === 'unverified'
          )
          .map((a) => {
            const baseAsm = baseAssumptionsById.get(a.id);
            const trimmedGuard = a.guardOrMitigation.trim();
            const guardChanged =
              baseAsm !== undefined &&
              trimmedGuard.length > 0 &&
              trimmedGuard !== baseAsm.guardOrMitigation.trim();
            return {
              id: a.id,
              status: a.status,
              ...(guardChanged ? { guardOrMitigation: trimmedGuard } : {}),
            };
          });

  const addedAssumptions =
    input.addedAssumptions !== undefined
      ? normalizeAddedAssumptions(input.addedAssumptions)
      : baseAssumptionIdSet !== null
        ? normalizeAddedAssumptions(
            docAssumptions.filter((a) => !baseAssumptionIdSet.has(a.id))
          )
        : undefined;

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

  if (
    addedAssumptions !== undefined &&
    (addedAssumptions.length > 0 || input.addedAssumptions !== undefined)
  ) {
    patch.addedAssumptions = addedAssumptions;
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
  addedAssumptionsCount: number;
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

  const flaggedMap = new Map<
    string,
    { id: string; status: AssumptionItem['status']; note?: string; guardOrMitigation?: string }
  >();
  for (const entry of normalizeFlaggedAssumptions(patch.flaggedAssumptions)) {
    flaggedMap.set(entry.id, entry);
  }

  let updatedAssumptionsCount = 0;
  const existingAssumptions = doc.assumptions ?? [];
  const existingAssumptionIds = new Set(existingAssumptions.map((a) => a.id));

  const updatedExistingAssumptions: AssumptionItem[] = existingAssumptions.map((assumption) => {
    const update = flaggedMap.get(assumption.id);
    if (!update) return assumption;

    const statusChanged = assumption.status !== update.status;
    const incomingGuard = update.guardOrMitigation?.trim();
    const baseGuard = incomingGuard ? incomingGuard : assumption.guardOrMitigation;

    const note = update.note?.trim();
    const noteSuffix = note ? `[Reviewer note: ${note}]` : '';
    const shouldAppendNote =
      noteSuffix.length > 0 && !baseGuard.includes(noteSuffix);

    const nextGuard = shouldAppendNote
      ? baseGuard.trim()
        ? `${baseGuard.trim()} ${noteSuffix}`
        : noteSuffix
      : baseGuard;
    const guardChanged = nextGuard.trim() !== assumption.guardOrMitigation.trim();

    if (!statusChanged && !guardChanged) {
      return assumption;
    }

    updatedAssumptionsCount++;
    return {
      ...assumption,
      status: update.status,
      guardOrMitigation: nextGuard,
    };
  });

  let addedAssumptionsCount = 0;
  const addedCandidates = normalizeAddedAssumptions(patch.addedAssumptions);
  const mergedAssumptionsList: AssumptionItem[] = [...updatedExistingAssumptions];
  for (const candidate of addedCandidates) {
    if (existingAssumptionIds.has(candidate.id)) {
      continue;
    }
    existingAssumptionIds.add(candidate.id);
    mergedAssumptionsList.push(candidate);
    addedAssumptionsCount++;
  }

  const mergedAssumptions: AssumptionItem[] | undefined =
    doc.assumptions !== undefined || addedAssumptionsCount > 0
      ? mergedAssumptionsList
      : undefined;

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
    addedAssumptionsCount,
    addedVerificationCount,
    updatedVerificationCount,
    recordedSignOff,
  };
}
