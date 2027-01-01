import { CLARITY_WRITING_RULES } from '@shared/writingGuide';
import type {
  AISettings,
  AssumptionItem,
  ClarityDocument,
  CodeAnchor,
  CodeFile,
  RecallResult,
  ReviewFeedbackPatch as BaseReviewFeedbackPatch,
  VerificationCase,
} from '@shared/schema';
import {
  createReviewFeedbackPatch as createBaseReviewFeedbackPatch,
  mergeReviewFeedbackPatch as mergeBaseReviewFeedbackPatch,
  type CreateReviewFeedbackPatchInput as BaseCreateReviewFeedbackPatchInput,
} from '@shared/revisionDiff';
import { parseReviewFeedbackPatch } from '@shared/revisionPatch';
import {
  buildReviewSummaryJson,
  evaluateMergeReadiness,
  formatReviewSummary as formatSharedReviewSummary,
  normalizeSummaryFormat,
  type CliSummaryFormat,
  type FormatReviewSummaryParams,
  type MergeReadinessBlocker,
  type MergeReadinessBlockerKind,
  type MergeReadinessMetrics,
  type MergeReadinessOptions,
  type MergeReadinessResult,
  type ReviewExportFormat,
  type ReviewSummaryJson,
  type ReviewVerdict,
  type SummaryRecallSnapshot,
} from '@shared/reviewSummary';
import { buildDocumentContext, extractJsonFromText, runAICompletion } from './aiClient';
import {
  computeDocRecallSummary,
  exportRecallResults,
  importDocRecallResults,
} from './recallStore';

export {
  buildReviewSummaryJson,
  evaluateMergeReadiness,
  normalizeSummaryFormat,
  parseReviewFeedbackPatch,
  type CliSummaryFormat,
  type FormatReviewSummaryParams,
  type MergeReadinessBlocker,
  type MergeReadinessBlockerKind,
  type MergeReadinessMetrics,
  type MergeReadinessOptions,
  type MergeReadinessResult,
  type ReviewExportFormat,
  type ReviewSummaryJson,
  type ReviewVerdict,
  type SummaryRecallSnapshot,
};

function baseName(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] || path;
}

export function formatReviewSummary(params: FormatReviewSummaryParams): string {
  return formatSharedReviewSummary({
    ...params,
    needsFollowUpFileIds: params.needsFollowUpFileIds,
    recallSummary: params.recallSummary ?? computeDocRecallSummary(params.doc),
  });
}

const VALID_CATEGORIES = new Set<AssumptionItem['category']>([
  'networking',
  'threading',
  'lifetime',
  'state',
  'security',
  'performance',
]);

const VALID_SEVERITIES = new Set<AssumptionItem['severity']>(['high', 'medium', 'low']);
const VALID_STATUSES = new Set<AssumptionItem['status']>(['verified', 'unverified', 'flagged']);

function findLineInFiles(
  files: CodeFile[],
  pattern: RegExp
): { file: CodeFile; lineNumber: number } | null {
  for (const file of files) {
    for (const line of file.lines) {
      if (pattern.test(line.text)) {
        return { file, lineNumber: line.lineNumber };
      }
    }
  }
  return null;
}

function buildOfflineAuditAssumptions(doc: ClarityDocument): AssumptionItem[] {
  const existing = (doc.assumptions ?? []).map((a) => a.statement.toLowerCase());
  const hasSimilar = (keyword: string) =>
    existing.some((stmt) => stmt.includes(keyword.toLowerCase()));

  const stamp = Date.now();
  const candidates: AssumptionItem[] = [];

  const clearMatch = findLineInFiles(doc.files, /Clear\s*\(\s*\)/);
  if (clearMatch && !hasSimilar('clear()')) {
    const fileShort = baseName(clearMatch.file.path);
    candidates.push({
      id: `asm-audit-${stamp}-1`,
      statement: `State reset in ${fileShort}:${clearMatch.lineNumber} (Clear()) clears every newly introduced field or cached handle.`,
      category: 'state',
      severity: 'medium',
      ifViolated:
        'Reused instances or reset lifecycles retain stale state from prior operations, causing subtle cross-request or cross-frame bugs.',
      guardOrMitigation:
        'Audit Clear() alongside all newly added fields in this change and add a reset-cycle unit test.',
      status: 'unverified',
      anchor: {
        fileId: clearMatch.file.id,
        filePath: fileShort,
        startLine: clearMatch.lineNumber,
        endLine: clearMatch.lineNumber,
        label: `${fileShort}:${clearMatch.lineNumber}`,
      },
    });
  }

  if (candidates.length > 0) {
    return candidates;
  }

  // Generic smart fallback for any uploaded changelist
  const primaryFile = doc.files[0];
  const firstAddedLine =
    primaryFile?.lines.find((l) => l.change === 'added')?.lineNumber ?? 1;
  const primaryShort = primaryFile ? baseName(primaryFile.path) : 'diff';

  return [
    {
      id: `asm-audit-${stamp}-g1`,
      statement: `All newly introduced state in ${primaryShort} is cleanly reset across error/retry and teardown lifecycles.`,
      category: 'lifetime',
      severity: 'high',
      ifViolated:
        'Partial state persists after failure or re-entry, leading to non-deterministic behavior on subsequent invocations.',
      guardOrMitigation:
        'Audit constructor, reset/cleanup paths, and early returns to confirm invariants hold on every exit path.',
      status: 'unverified',
      anchor: primaryFile
        ? {
            fileId: primaryFile.id,
            filePath: primaryShort,
            startLine: firstAddedLine,
            endLine: firstAddedLine,
            label: `${primaryShort}:${firstAddedLine}`,
          }
        : undefined,
    },
    {
      id: `asm-audit-${stamp}-g2`,
      statement: `Boundary inputs and untrusted external values touching ${doc.vcs.changelistId} are validated before mutating core state.`,
      category: 'security',
      severity: 'medium',
      ifViolated:
        'Malformed, zero, or out-of-range inputs propagate into core logic and trigger panics or inconsistent state.',
      guardOrMitigation:
        'Verify boundary guards and unit test coverage exist for empty, null, and extreme values.',
      status: 'unverified',
      anchor: primaryFile
        ? {
            fileId: primaryFile.id,
            filePath: primaryShort,
            startLine: firstAddedLine,
            endLine: firstAddedLine,
            label: `${primaryShort}:${firstAddedLine}`,
          }
        : undefined,
    },
  ];
}

export async function auditAssumptionsWithAI(params: {
  doc: ClarityDocument;
  settings: AISettings;
  bridgeOnline: boolean;
}): Promise<AssumptionItem[]> {
  const { doc, settings, bridgeOnline } = params;

  if (settings.provider === 'demo') {
    await new Promise((r) => setTimeout(r, 280));
    return buildOfflineAuditAssumptions(doc);
  }

  const existingSummary = (doc.assumptions ?? [])
    .map((a) => `- [${a.category}/${a.severity}/${a.status}] ${a.statement}`)
    .join('\n');

  const systemPrompt = `You are a practical senior engineer running a pre-merge risk and assumption check on a changelist.
Identify 2 to 4 subtle, high-signal hidden assumptions NOT already listed that could cause bugs, desyncs, memory/lifetime issues, races, or security holes.

Status contract (use exact semantics so reviewers distinguish pending TODOs from safeguards already handled in the diff):
- "flagged": a known bug or missing guard that MUST be fixed before merge ("guardOrMitigation" states the concrete required fix / TODO).
- "unverified": a plausible invariant or edge case that still needs reviewer verification ("guardOrMitigation" states what to check).
- "verified": a safeguard already implemented in this diff ("guardOrMitigation" cites the exact file/line/guard implementing it).

${CLARITY_WRITING_RULES}

Respond with ONLY a valid JSON array matching this exact TypeScript shape:
[
  {
    "statement": "1 plain-English sentence stating the assumption",
    "category": "networking" | "threading" | "lifetime" | "state" | "security" | "performance",
    "severity": "high" | "medium" | "low",
    "ifViolated": "1 concrete sentence on what breaks for users or the system",
    "guardOrMitigation": "1 specific required fix (for flagged), check (for unverified), or cited in-diff guard (for verified)",
    "status": "flagged" | "unverified" | "verified",
    "anchor": {
      "filePath": "Filename.ext",
      "startLine": 42,
      "label": "Filename.ext:42"
    }
  }
]`;

  const userPrompt = [
    'Audit this changelist for hidden assumptions, edge-case bugs, and invariants:',
    existingSummary ? `Already tracked assumptions (do not repeat):\n${existingSummary}` : '',
    buildDocumentContext(doc, 'Hidden Risks & Assumptions Audit'),
  ]
    .filter(Boolean)
    .join('\n\n');

  const raw = await runAICompletion({
    settings,
    systemPrompt,
    userPrompt,
    doc,
    focus: 'AI Risk & Assumptions Audit',
    bridgeOnline,
  });

  const parsed = extractJsonFromText<Array<Partial<AssumptionItem>>>(raw);
  if (!parsed || !Array.isArray(parsed)) {
    throw new Error(
      'AI risk audit did not return a valid JSON array. Retry or switch models in AI Settings (Offline Demo uses local heuristic analysis).'
    );
  }

  const stamp = Date.now();
  const mapped: AssumptionItem[] = parsed
    .filter((item) => typeof item.statement === 'string' && item.statement.trim().length > 0)
    .map((item, idx) => {
      const category =
        item.category && VALID_CATEGORIES.has(item.category) ? item.category : 'state';
      const severity =
        item.severity && VALID_SEVERITIES.has(item.severity) ? item.severity : 'medium';
      const status =
        item.status && VALID_STATUSES.has(item.status) ? item.status : 'unverified';

      let anchor: CodeAnchor | undefined;
      if (item.anchor && (item.anchor.label || item.anchor.filePath)) {
        const matchedFile = doc.files.find(
          (f) =>
            f.id === item.anchor?.fileId ||
            (item.anchor?.filePath &&
              (f.path === item.anchor.filePath ||
                baseName(f.path).toLowerCase() === baseName(item.anchor.filePath).toLowerCase()))
        );
        const label =
          item.anchor.label ||
          `${baseName(matchedFile?.path ?? item.anchor.filePath ?? 'file')}${item.anchor.startLine ? `:${item.anchor.startLine}` : ''}`;
        anchor = {
          fileId: matchedFile?.id ?? item.anchor.fileId,
          filePath: item.anchor.filePath ?? (matchedFile ? baseName(matchedFile.path) : undefined),
          startLine: item.anchor.startLine,
          endLine: item.anchor.endLine ?? item.anchor.startLine,
          label,
        };
      }

      return {
        id: `asm-ai-${stamp}-${idx}`,
        statement: item.statement!.trim(),
        category,
        severity,
        ifViolated: item.ifViolated?.trim() || 'Potential runtime regression or invariant break.',
        guardOrMitigation:
          item.guardOrMitigation?.trim() || 'Verify explicitly during code review and test runs.',
        status,
        anchor,
      };
    });

  if (mapped.length === 0) {
    throw new Error(
      'AI risk audit returned JSON without any valid assumption entries. Retry or adjust your model in AI Settings.'
    );
  }
  return mapped;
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

export interface VerificationStatusUpdate {
  id: string;
  status: VerificationCase['status'];
  result?: string;
}

/**
 * Extended `.review.json` patch shape supporting optional verification case updates
 * and reviewer-added verification cases while staying 100% backwards-compatible
 * with existing `ReviewFeedbackPatch` files that omit verification fields.
 */
export interface ReviewFeedbackPatch extends BaseReviewFeedbackPatch {
  verificationUpdates?: VerificationStatusUpdate[];
  addedVerificationCases?: VerificationCase[];
  verificationStatusUpdates?: Record<string, VerificationCase['status']>;
}

export interface CreateReviewFeedbackPatchInput extends BaseCreateReviewFeedbackPatchInput {
  verificationUpdates?: VerificationStatusUpdate[];
  addedVerificationCases?: VerificationCase[];
  baseVerificationCaseIds?: Iterable<string>;
  recallResults?: RecallResult[];
}

export interface MergeReviewFeedbackResult {
  document: ClarityDocument;
  addedQaCount: number;
  updatedAssumptionsCount: number;
  addedAssumptionsCount: number;
  addedVerificationCount: number;
  updatedVerificationCount: number;
  importedRecallCount: number;
  recallVerifiedCount: number;
  recallNeedsReviewCount: number;
  recordedSignOff: boolean;
  summary: string;
}

export type ReviewFeedbackMergeCounts = Pick<
  MergeReviewFeedbackResult,
  | 'addedQaCount'
  | 'updatedAssumptionsCount'
  | 'addedVerificationCount'
  | 'updatedVerificationCount'
  | 'recordedSignOff'
> &
  Partial<
    Pick<
      MergeReviewFeedbackResult,
      | 'addedAssumptionsCount'
      | 'importedRecallCount'
      | 'recallVerifiedCount'
      | 'recallNeedsReviewCount'
    >
  >;

function normalizeRecallResults(raw: unknown): RecallResult[] {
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

    const normalized: RecallResult = {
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
    };
    byId.set(id, normalized);
  }
  return Array.from(byId.values());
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

/**
 * Creates a portable `.review.json` feedback patch including optional verification
 * status toggles and reviewer-added verification cases.
 */
export function createReviewFeedbackPatch(
  input: CreateReviewFeedbackPatchInput
): ReviewFeedbackPatch {
  const basePatch = createBaseReviewFeedbackPatch({
    ...input,
    needsFollowUpFileIds: input.needsFollowUpFileIds,
  });
  const patch: ReviewFeedbackPatch = { ...basePatch };

  const docCases = input.document.verification?.cases ?? [];
  const baseIdSet =
    input.baseVerificationCaseIds !== undefined
      ? new Set(input.baseVerificationCaseIds)
      : null;

  let verificationUpdates: VerificationStatusUpdate[] | undefined;
  if (input.verificationUpdates !== undefined) {
    verificationUpdates = input.verificationUpdates
      .filter(
        (entry) =>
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
  } else if (docCases.length > 0) {
    const sourceCases = baseIdSet
      ? docCases.filter((c) => baseIdSet.has(c.id))
      : docCases;
    verificationUpdates = sourceCases.map((c) => ({
      id: c.id,
      status: c.status,
      result: c.result,
    }));
  }

  let addedVerificationCases: VerificationCase[] | undefined;
  if (input.addedVerificationCases !== undefined) {
    const seen = new Set<string>();
    addedVerificationCases = [];
    for (const item of input.addedVerificationCases) {
      if (!isValidVerificationCaseCandidate(item)) continue;
      const id = item.id.trim();
      if (seen.has(id)) continue;
      seen.add(id);
      addedVerificationCases.push(cloneVerificationCase(item));
    }
  } else if (baseIdSet && docCases.length > 0) {
    const sourceCases = docCases.filter((c) => !baseIdSet.has(c.id));
    const seen = new Set<string>();
    addedVerificationCases = [];
    for (const item of sourceCases) {
      if (!isValidVerificationCaseCandidate(item)) continue;
      const id = item.id.trim();
      if (seen.has(id)) continue;
      seen.add(id);
      addedVerificationCases.push(cloneVerificationCase(item));
    }
  }

  if (
    verificationUpdates !== undefined &&
    (verificationUpdates.length > 0 || input.verificationUpdates !== undefined)
  ) {
    patch.verificationUpdates = verificationUpdates;
  }

  if (
    addedVerificationCases !== undefined &&
    (addedVerificationCases.length > 0 || input.addedVerificationCases !== undefined)
  ) {
    patch.addedVerificationCases = addedVerificationCases;
  }

  const recallResults =
    input.recallResults !== undefined
      ? normalizeRecallResults(input.recallResults)
      : exportRecallResults(input.document);

  if (recallResults.length > 0 || input.recallResults !== undefined) {
    patch.recallResults = recallResults;
  }

  return patch;
}

export function formatReviewFeedbackMergeSummary(
  result: ReviewFeedbackMergeCounts,
  patch: Pick<ReviewFeedbackPatch, 'verdict' | 'reviewer'>
): string {
  const addedAssumptions = result.addedAssumptionsCount ?? 0;
  const assumptionSummary =
    addedAssumptions > 0 && result.updatedAssumptionsCount > 0
      ? `${addedAssumptions} added / ${result.updatedAssumptionsCount} updated assumption(s)`
      : addedAssumptions > 0
        ? `${addedAssumptions} added assumption(s)`
        : `${result.updatedAssumptionsCount} assumption update(s)`;

  const parts: string[] = [
    `${result.addedQaCount} Q&A item(s)`,
    assumptionSummary,
  ];

  if (result.addedVerificationCount > 0 && result.updatedVerificationCount > 0) {
    parts.push(
      `${result.addedVerificationCount} added / ${result.updatedVerificationCount} updated verification case(s)`
    );
  } else if (result.addedVerificationCount > 0) {
    parts.push(`${result.addedVerificationCount} added verification case(s)`);
  } else if (result.updatedVerificationCount > 0) {
    parts.push(`${result.updatedVerificationCount} updated verification case(s)`);
  }

  const recallVerified = result.recallVerifiedCount ?? 0;
  const recallNeedsReview = result.recallNeedsReviewCount ?? 0;
  const totalRecall = recallVerified + recallNeedsReview;
  if (totalRecall > 0) {
    const recallDetails: string[] = [];
    if (recallVerified > 0) recallDetails.push(`${recallVerified} verified`);
    if (recallNeedsReview > 0) recallDetails.push(`${recallNeedsReview} needs review`);
    parts.push(`${totalRecall} recall check(s) (${recallDetails.join(', ')})`);
  }

  const verdictLabel =
    typeof patch.verdict === 'string' && patch.verdict.trim()
      ? patch.verdict.toUpperCase()
      : 'COMMENT';
  const signOffSummary = result.recordedSignOff
    ? `, and recorded ${verdictLabel} sign-off`
    : '';
  const reviewerName =
    typeof patch.reviewer === 'string' && patch.reviewer.trim()
      ? patch.reviewer.trim()
      : 'Reviewer';

  return `Merged ${parts.join(', ')}${signOffSummary} from ${reviewerName}.`;
}

export interface MergeReviewFeedbackOptions {
  /**
   * When `true` (default), imports `patch.recallResults` into `localStorage` for `doc.id`.
   * Set to `false` inside pure React state updaters (`setDoc(prev => ...)`) and call
   * `importPatchRecallResults(doc.id, patch)` separately outside the updater.
   */
  applyRecallSideEffect?: boolean;
}

export interface PatchRecallImportResult {
  importedRecallCount: number;
  recallVerifiedCount: number;
  recallNeedsReviewCount: number;
}

/**
 * Imports normalized `patch.recallResults` into the document's local recall store.
 * Call this outside React state updaters to avoid impure `localStorage` side-effects.
 */
export function importPatchRecallResults(
  docId: string,
  patch: Pick<ReviewFeedbackPatch, 'recallResults'>
): PatchRecallImportResult {
  const validRecallResults = normalizeRecallResults(patch.recallResults);
  const recallVerifiedCount = validRecallResults.filter((r) => r.selfGrade === 'got-it').length;
  const recallNeedsReviewCount = validRecallResults.filter((r) => r.selfGrade === 'review').length;
  const recallImport =
    validRecallResults.length > 0
      ? importDocRecallResults(docId, validRecallResults)
      : { importedCount: 0, updatedCount: 0 };

  return {
    importedRecallCount: recallImport.importedCount + recallImport.updatedCount,
    recallVerifiedCount,
    recallNeedsReviewCount,
  };
}

/**
 * Pure document merge helper for `.review.json` feedback patches.
 * Safe to invoke inside React `setDoc(prev => ...)` updaters because it performs
 * zero `localStorage` writes or side-effects.
 */
export function applyReviewFeedbackPatchToDocument(
  doc: ClarityDocument,
  patch: ReviewFeedbackPatch
): MergeReviewFeedbackResult {
  return mergeReviewFeedbackPatch(doc, patch, { applyRecallSideEffect: false });
}

/**
 * Merges a `.review.json` feedback patch into a `ClarityDocument`, preserving
 * idempotency and deduplication by ID for Q&A, assumptions, and verification cases.
 * Legacy patches without verification fields are handled with zero regressions.
 */
export function mergeReviewFeedbackPatch(
  doc: ClarityDocument,
  patch: ReviewFeedbackPatch,
  options?: MergeReviewFeedbackOptions
): MergeReviewFeedbackResult {
  const baseResult = mergeBaseReviewFeedbackPatch(doc, patch);
  const applyRecallSideEffect = options?.applyRecallSideEffect ?? true;

  let importedRecallCount = 0;
  let recallVerifiedCount = 0;
  let recallNeedsReviewCount = 0;

  if (applyRecallSideEffect) {
    const recallResult = importPatchRecallResults(doc.id, patch);
    importedRecallCount = recallResult.importedRecallCount;
    recallVerifiedCount = recallResult.recallVerifiedCount;
    recallNeedsReviewCount = recallResult.recallNeedsReviewCount;
  } else {
    const validRecallResults = normalizeRecallResults(patch.recallResults);
    recallVerifiedCount = validRecallResults.filter((r) => r.selfGrade === 'got-it').length;
    recallNeedsReviewCount = validRecallResults.filter((r) => r.selfGrade === 'review').length;
  }

  const counts = {
    addedQaCount: baseResult.addedQaCount,
    updatedAssumptionsCount: baseResult.updatedAssumptionsCount,
    addedAssumptionsCount: baseResult.addedAssumptionsCount,
    addedVerificationCount: baseResult.addedVerificationCount,
    updatedVerificationCount: baseResult.updatedVerificationCount,
    importedRecallCount,
    recallVerifiedCount,
    recallNeedsReviewCount,
    recordedSignOff: baseResult.recordedSignOff,
  };

  return {
    document: baseResult.document,
    ...counts,
    summary: formatReviewFeedbackMergeSummary(counts, patch),
  };
}
