import type { AutoDraftSummary } from '@shared/autoDraft';
import { parseUnifiedDiff } from '@shared/diffParser';
import type { ClarityDocument, RecallResult } from '@shared/schema';
import { parseAndValidateClarityDocument } from '@shared/validate';
import type { ReviewFeedbackPatch } from '@/lib/reviewExporter';

function normalizeDroppedRecallResults(raw: unknown): RecallResult[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seenIds = new Set<string>();
  const normalized: RecallResult[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!id || seenIds.has(id)) continue;
    if (entry.selfGrade !== 'got-it' && entry.selfGrade !== 'review') continue;
    seenIds.add(id);

    const label =
      typeof entry.label === 'string' && entry.label.trim().length > 0
        ? entry.label.trim()
        : undefined;
    const prediction =
      typeof entry.prediction === 'string' && entry.prediction.trim().length > 0
        ? entry.prediction.trim()
        : undefined;
    const updatedAt =
      typeof entry.updatedAt === 'string' && entry.updatedAt.trim().length > 0
        ? entry.updatedAt.trim()
        : undefined;
    const selectedOptionId =
      typeof entry.selectedOptionId === 'string' && entry.selectedOptionId.trim().length > 0
        ? entry.selectedOptionId.trim()
        : undefined;
    const selectedLine =
      typeof entry.selectedLine === 'number' &&
      Number.isInteger(entry.selectedLine) &&
      entry.selectedLine >= 1
        ? entry.selectedLine
        : undefined;
    const attemptCount =
      typeof entry.attemptCount === 'number' &&
      Number.isInteger(entry.attemptCount) &&
      entry.attemptCount >= 0
        ? entry.attemptCount
        : undefined;

    normalized.push({
      id,
      selfGrade: entry.selfGrade,
      ...(label ? { label } : {}),
      ...(prediction ? { prediction } : {}),
      ...(updatedAt ? { updatedAt } : {}),
      ...(selectedOptionId ? { selectedOptionId } : {}),
      ...(selectedLine !== undefined ? { selectedLine } : {}),
      ...(attemptCount !== undefined ? { attemptCount } : {}),
    });
  }
  return normalized.length > 0 ? normalized : undefined;
}

export type ReviewPatchDetectionResult =
  | { kind: 'patch'; patch: ReviewFeedbackPatch }
  | { kind: 'invalid-patch'; error: string }
  | { kind: 'not-patch' };

export type DroppedWorkspaceFileResult =
  | { kind: 'review-patch'; patch: ReviewFeedbackPatch }
  | { kind: 'document'; doc: ClarityDocument; warnings: string[]; source: 'json' | 'diff' }
  | { kind: 'error'; message: string };

/**
 * Detects whether a dropped `.json` payload is a reviewer feedback patch (`.review.json`)
 * before attempting full `ClarityDocument` validation.
 */
export function detectDroppedReviewFeedbackPatch(
  fileName: string,
  parsed: unknown
): ReviewPatchDetectionResult {
  const isReviewFilename = fileName.toLowerCase().endsWith('.review.json');

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return isReviewFilename
      ? {
          kind: 'invalid-patch',
          error: 'Invalid .review.json feedback file: expected a JSON object.',
        }
      : { kind: 'not-patch' };
  }

  const candidate = parsed as Record<string, unknown>;
  const hasFilesArray = Array.isArray(candidate.files);
  const looksLikePatch =
    candidate.kind === 'review-feedback' ||
    (!hasFilesArray &&
      (Array.isArray(candidate.qa) ||
        Array.isArray(candidate.flaggedAssumptions) ||
        Array.isArray(candidate.verificationUpdates) ||
        Array.isArray(candidate.addedVerificationCases) ||
        Array.isArray(candidate.recallResults)));

  if (!isReviewFilename && !looksLikePatch) {
    return { kind: 'not-patch' };
  }

  if (
    candidate.kind !== 'review-feedback' &&
    !Array.isArray(candidate.qa) &&
    !Array.isArray(candidate.flaggedAssumptions) &&
    !Array.isArray(candidate.verificationUpdates) &&
    !Array.isArray(candidate.addedVerificationCases) &&
    !Array.isArray(candidate.recallResults)
  ) {
    return {
      kind: 'invalid-patch',
      error:
        'Invalid .review.json patch: expected kind "review-feedback" with Q&A, assumption, verification, or recall feedback.',
    };
  }

  const normalizedRecallResults = normalizeDroppedRecallResults(candidate.recallResults);

  const normalizedPatch: ReviewFeedbackPatch = {
    schemaVersion: '1.0',
    kind: 'review-feedback',
    documentId: typeof candidate.documentId === 'string' ? candidate.documentId : '',
    changelistId: typeof candidate.changelistId === 'string' ? candidate.changelistId : '',
    reviewer: typeof candidate.reviewer === 'string' ? candidate.reviewer : 'Reviewer',
    createdAt:
      typeof candidate.createdAt === 'string' ? candidate.createdAt : new Date().toISOString(),
    verdict:
      candidate.verdict === 'approve' ||
      candidate.verdict === 'needs-changes' ||
      candidate.verdict === 'comment'
        ? candidate.verdict
        : 'comment',
    reviewerNotes: typeof candidate.reviewerNotes === 'string' ? candidate.reviewerNotes : '',
    checkedFileIds: Array.isArray(candidate.checkedFileIds)
      ? candidate.checkedFileIds.filter((id): id is string => typeof id === 'string')
      : [],
    ...(Array.isArray(candidate.needsFollowUpFileIds)
      ? {
          needsFollowUpFileIds: candidate.needsFollowUpFileIds.filter(
            (id): id is string => typeof id === 'string'
          ),
        }
      : {}),
    checkedConceptIds: Array.isArray(candidate.checkedConceptIds)
      ? candidate.checkedConceptIds.filter((id): id is string => typeof id === 'string')
      : [],
    qa: Array.isArray(candidate.qa) ? (candidate.qa as ReviewFeedbackPatch['qa']) : [],
    flaggedAssumptions: Array.isArray(candidate.flaggedAssumptions)
      ? (candidate.flaggedAssumptions as ReviewFeedbackPatch['flaggedAssumptions'])
      : undefined,
    verificationUpdates: Array.isArray(candidate.verificationUpdates)
      ? (candidate.verificationUpdates as ReviewFeedbackPatch['verificationUpdates'])
      : undefined,
    addedVerificationCases: Array.isArray(candidate.addedVerificationCases)
      ? (candidate.addedVerificationCases as ReviewFeedbackPatch['addedVerificationCases'])
      : undefined,
    verificationStatusUpdates:
      candidate.verificationStatusUpdates &&
      typeof candidate.verificationStatusUpdates === 'object' &&
      !Array.isArray(candidate.verificationStatusUpdates)
        ? (candidate.verificationStatusUpdates as ReviewFeedbackPatch['verificationStatusUpdates'])
        : undefined,
    ...(normalizedRecallResults ? { recallResults: normalizedRecallResults } : {}),
  };

  return { kind: 'patch', patch: normalizedPatch };
}

/**
 * Formats a concise human-readable toast summary for an `applyAutoDraft` run.
 * Returns `null` when nothing new was drafted.
 */
export function formatAutoDraftSummaryToast(summary: AutoDraftSummary): string | null {
  const parts: string[] = [];
  if (summary.categorizedFiles > 0) {
    parts.push(`${summary.categorizedFiles} file categor${summary.categorizedFiles === 1 ? 'y' : 'ies'}`);
  }
  if (summary.changeMapAdded) parts.push('change map');
  if (summary.assumptionsAdded > 0) parts.push(`${summary.assumptionsAdded} risk(s)`);
  if (summary.decisionsAdded > 0) parts.push(`${summary.decisionsAdded} decision(s)`);
  if (summary.verificationAdded) parts.push('verification checklist');
  if (summary.conceptProposalsAdded > 0) {
    parts.push(`${summary.conceptProposalsAdded} concept proposal(s)`);
  }
  if (summary.tracesDrafted) parts.push('execution trace');
  if (summary.presentationAdded) parts.push('presentation slides');

  if (parts.length === 0) return null;
  return `Auto-drafted ${parts.join(', ')} (undoable with ⌘Z).`;
}

/**
 * Parses a dropped workspace file (`.review.json`, `.clarity.json`, `.diff`, or `.patch`),
 * prioritizing reviewer feedback patch detection before full `ClarityDocument` validation.
 */
export function parseDroppedWorkspaceFile(
  fileName: string,
  text: string
): DroppedWorkspaceFileResult {
  if (fileName.toLowerCase().endsWith('.json')) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(text);
    } catch {
      return { kind: 'error', message: 'Dropped file is not valid JSON.' };
    }

    const patchCheck = detectDroppedReviewFeedbackPatch(fileName, parsedJson);
    if (patchCheck.kind === 'invalid-patch') {
      return { kind: 'error', message: patchCheck.error };
    }
    if (patchCheck.kind === 'patch') {
      return { kind: 'review-patch', patch: patchCheck.patch };
    }

    const result = parseAndValidateClarityDocument(parsedJson);
    if ('error' in result) {
      return { kind: 'error', message: result.error };
    }
    return { kind: 'document', doc: result.doc, warnings: result.warnings, source: 'json' };
  }

  const parsedDiff = parseUnifiedDiff(text, { title: fileName });
  return { kind: 'document', doc: parsedDiff, warnings: [], source: 'diff' };
}
