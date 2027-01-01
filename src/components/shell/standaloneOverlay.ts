import type {
  AssumptionItem,
  ClarityDocument,
  QAItem,
  VerificationCase,
  VerificationReport,
} from '@shared/schema';
import {
  createReviewFeedbackPatch,
  type ReviewFeedbackPatch,
} from '@/lib/reviewExporter';
import { clearDocRecallMap, exportRecallResults } from '@/lib/recallStore';
import { clearReviewSession } from '@/lib/workspaceShell';
import type { ReviewSessionState } from '@/components/ReviewReadinessView';

export const OVERLAY_STORAGE_PREFIX = 'code-clarity.standalone.overlay.v1:';

export interface StandaloneReviewerOverlay {
  qa: QAItem[];
  assumptions?: AssumptionItem[];
  verification?: VerificationReport;
}

export function hasStoredReviewerOverlay(docId: string): boolean {
  try {
    return localStorage.getItem(`${OVERLAY_STORAGE_PREFIX}${docId}`) !== null;
  } catch {
    return false;
  }
}

export function clearStoredReviewerOverlay(docId: string): void {
  try {
    localStorage.removeItem(`${OVERLAY_STORAGE_PREFIX}${docId}`);
  } catch {
    // Ignore storage errors in restricted environments
  }
  clearDocRecallMap(docId);
  clearReviewSession(docId);
}

export function saveReviewerOverlay(doc: ClarityDocument): boolean {
  try {
    const overlay: StandaloneReviewerOverlay = {
      qa: doc.qa,
      assumptions: doc.assumptions,
      verification: doc.verification,
    };
    localStorage.setItem(`${OVERLAY_STORAGE_PREFIX}${doc.id}`, JSON.stringify(overlay));
    return true;
  } catch {
    return false;
  }
}

export function mergeVerificationOverlay(
  base: VerificationReport | undefined,
  saved: VerificationReport | undefined
): VerificationReport | undefined {
  if (!saved || typeof saved !== 'object' || !Array.isArray(saved.cases)) {
    return base;
  }
  if (!base) {
    return {
      summary: typeof saved.summary === 'string' ? saved.summary : 'Verification evidence',
      ...(typeof saved.environment === 'string' && saved.environment
        ? { environment: saved.environment }
        : {}),
      cases: saved.cases,
    };
  }

  const savedById = new Map<string, VerificationCase>();
  for (const item of saved.cases) {
    if (item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim()) {
      savedById.set(item.id, item);
    }
  }

  const mergedCases: VerificationCase[] = base.cases.map((baseCase) => {
    const updated = savedById.get(baseCase.id);
    if (!updated) return baseCase;
    savedById.delete(baseCase.id);
    return { ...baseCase, ...updated };
  });

  for (const addedCase of savedById.values()) {
    mergedCases.push(addedCase);
  }

  return {
    summary: saved.summary || base.summary,
    ...(saved.environment ?? base.environment
      ? { environment: saved.environment ?? base.environment }
      : {}),
    cases: mergedCases,
  };
}

export function applyReviewerOverlay(base: ClarityDocument): ClarityDocument {
  try {
    const raw = localStorage.getItem(`${OVERLAY_STORAGE_PREFIX}${base.id}`);
    if (!raw) return base;
    const overlay = JSON.parse(raw) as Partial<StandaloneReviewerOverlay>;
    if (!overlay || typeof overlay !== 'object') return base;
    return {
      ...base,
      qa: Array.isArray(overlay.qa) ? overlay.qa : base.qa,
      assumptions: Array.isArray(overlay.assumptions) ? overlay.assumptions : base.assumptions,
      verification: mergeVerificationOverlay(base.verification, overlay.verification),
    };
  } catch {
    return base;
  }
}

export function exportStandaloneReviewFeedbackPatch(
  doc: ClarityDocument,
  baseDoc: ClarityDocument,
  reviewSession: ReviewSessionState
): { filename: string; patch: ReviewFeedbackPatch; summary: string } {
  const slug = doc.id.replace(/[^a-zA-Z0-9._-]+/g, '-').toLowerCase() || 'changelist';
  const reviewerQa = doc.qa.filter((item) => item.role === 'reviewer' || item.role === 'local');
  const inferredReviewer =
    reviewerQa.find((item) => item.askedBy.trim().length > 0)?.askedBy.trim() || 'Reviewer';
  const baseVerificationCaseIds = (baseDoc.verification?.cases ?? []).map((c) => c.id);
  const recallResults = exportRecallResults(doc);

  const patch = createReviewFeedbackPatch({
    document: doc,
    reviewer: inferredReviewer,
    verdict: reviewSession.verdict,
    reviewerNotes: reviewSession.reviewerNotes,
    checkedFileIds: reviewSession.checkedFileIds,
    needsFollowUpFileIds: reviewSession.needsFollowUpFileIds ?? [],
    checkedConceptIds: reviewSession.checkedConceptIds,
    qa: reviewerQa,
    baseAssumptions: baseDoc.assumptions ?? [],
    baseVerificationCaseIds,
    ...(recallResults.length > 0 ? { recallResults } : {}),
  });

  const filename = `${slug}.review.json`;
  const blob = new Blob([JSON.stringify(patch, null, 2) + '\n'], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  const riskUpdatedCount = patch.flaggedAssumptions?.length ?? 0;
  const riskAddedCount = patch.addedAssumptions?.length ?? 0;
  const riskSummary =
    riskAddedCount > 0 && riskUpdatedCount > 0
      ? `${riskUpdatedCount} risk status(es), ${riskAddedCount} new risk(s)`
      : riskAddedCount > 0
        ? `${riskAddedCount} new risk(s)`
        : `${riskUpdatedCount} risk status(es)`;
  const verUpdated = patch.verificationUpdates?.length ?? 0;
  const verAdded = patch.addedVerificationCases?.length ?? 0;
  const verParts: string[] = [];
  if (verUpdated > 0) verParts.push(`${verUpdated} updated`);
  if (verAdded > 0) verParts.push(`${verAdded} added`);
  const verSummary = verParts.length > 0 ? `, verification (${verParts.join(' / ')})` : '';
  const recallCount = patch.recallResults?.length ?? 0;
  const recallSummary = recallCount > 0 ? `, ${recallCount} recall check(s)` : '';

  return {
    filename,
    patch,
    summary: `Exported ${filename} (${patch.qa.length} Q&A, ${riskSummary}${verSummary}${recallSummary}).`,
  };
}
