import type { AutoDraftSummary } from '@shared/autoDraft';
import { parseUnifiedDiff } from '@shared/diffParser';
import { parseReviewFeedbackPatch } from '@shared/revisionPatch';
import type { ClarityDocument } from '@shared/schema';
import { parseAndValidateClarityDocument } from '@shared/validate';
import type { ReviewFeedbackPatch } from '@/lib/reviewExporter';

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
 * before attempting full `ClarityDocument` validation, delegating patch normalization
 * directly to the canonical `parseReviewFeedbackPatch` parser.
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
        Array.isArray(candidate.addedAssumptions) ||
        Array.isArray(candidate.verificationUpdates) ||
        Array.isArray(candidate.addedVerificationCases) ||
        Array.isArray(candidate.recallResults)));

  if (!isReviewFilename && !looksLikePatch) {
    return { kind: 'not-patch' };
  }

  const normalizedPatch = parseReviewFeedbackPatch(candidate);
  if (!normalizedPatch) {
    return {
      kind: 'invalid-patch',
      error:
        'Invalid .review.json patch: expected kind "review-feedback" with Q&A, assumption, verification, or recall feedback.',
    };
  }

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
