import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  FileCode2,
  Flag,
  GitCommitHorizontal,
  HelpCircle,
  Layers,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { AssumptionItem, ClarityDocument, QAItem } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { summarizeRiskDispositions } from '@shared/riskSemantics';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useReadingDepth } from '@/lib/readingDepth';
import { useDocRecallSummary } from '@/lib/recallStore';
import {
  applyReviewFeedbackPatchToDocument,
  createReviewFeedbackPatch,
  formatReviewFeedbackMergeSummary,
  formatReviewSummary,
  importPatchRecallResults,
  type ReviewExportFormat,
  type ReviewFeedbackPatch,
  type ReviewVerdict,
} from '@/lib/reviewExporter';
import { detectDroppedReviewFeedbackPatch } from '../shell/reviewPatchImport';
import { mergeReviewSessionFeedbackPatch } from '@/lib/workspaceShell';
import type { FileIndex, ReadinessTab, ReviewSessionState } from './types';
import { formatShortDate, resolveFileByPath } from './shared';
import { ConfirmDialog } from './ConfirmDialog';
import { RevisionMultiplesMatrix } from './RevisionMultiplesMatrix';

export type ReadinessNavigationTab = 'overview' | 'concepts' | 'debugger' | 'qa' | 'readiness';

export interface RevisionsTabProps {
  doc: ClarityDocument;
  isAuthorMode: boolean;
  reviewSession: ReviewSessionState;
  fileIndex: FileIndex;
  qaMap: Map<string, QAItem>;
  openQaCount: number;
  baseVerificationCaseIds?: Iterable<string>;
  baseAssumptions?: AssumptionItem[];
  onFeedbackExported?: () => void;
  onUpdateReviewSession: (updater: (prev: ReviewSessionState) => ReviewSessionState) => void;
  onUpdateDoc: (updater: (prev: ClarityDocument) => ClarityDocument) => void;
  onJumpToFile: (fileId: string) => void;
  onJumpToQa?: (qaId: string) => void;
  onSelectSubtab?: (subtab: ReadinessTab) => void;
  onJumpToTab?: (tab: ReadinessNavigationTab) => void;
  onRequestRevisionUpload?: () => void;
}

function GateCard({
  className,
  onClick,
  title,
  ariaLabel,
  children,
}: {
  className: string;
  onClick?: () => void;
  title?: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        aria-label={ariaLabel}
        className={`${className} w-full text-left cursor-pointer transition-colors hover:border-[var(--cc-accent-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-accent)]`}
      >
        {children}
      </button>
    );
  }
  return <div className={className}>{children}</div>;
}

export function RevisionsTab({
  doc,
  isAuthorMode,
  reviewSession,
  fileIndex,
  qaMap,
  openQaCount,
  baseVerificationCaseIds,
  baseAssumptions,
  onFeedbackExported,
  onUpdateReviewSession,
  onUpdateDoc,
  onJumpToFile,
  onJumpToQa,
  onSelectSubtab,
  onJumpToTab,
  onRequestRevisionUpload,
}: RevisionsTabProps) {
  const notesId = useId();
  const matrixPanelId = useId();
  const checklistsPanelId = useId();
  const canUploadRevision = isAuthorMode && Boolean(onRequestRevisionUpload);
  const [readingDepth] = useReadingDepth();

  const [matrixExpanded, setMatrixExpanded] = useState(false);
  const [checklistsExpanded, setChecklistsExpanded] = useState(false);

  useEffect(() => {
    if (readingDepth === 'skim') {
      setMatrixExpanded(false);
      setChecklistsExpanded(false);
    }
  }, [readingDepth]);

  useEffect(() => {
    setChecklistsExpanded(false);
  }, [doc.id]);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copyAnnouncement, setCopyAnnouncement] = useState('');
  const copyTimerRef = useRef<number | null>(null);
  const feedbackInputRef = useRef<HTMLInputElement | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingMergePatch, setPendingMergePatch] = useState<ReviewFeedbackPatch | null>(null);
  const baselineVerificationIdsByDocRef = useRef<Map<string, string[]>>(new Map());
  const baselineAssumptionsByDocRef = useRef<Map<string, AssumptionItem[]>>(new Map());

  if (!baselineVerificationIdsByDocRef.current.has(doc.id)) {
    baselineVerificationIdsByDocRef.current.set(
      doc.id,
      (doc.verification?.cases ?? []).map((c) => c.id)
    );
  }
  if (!baselineAssumptionsByDocRef.current.has(doc.id)) {
    baselineAssumptionsByDocRef.current.set(
      doc.id,
      (doc.assumptions ?? []).map((a) => ({ ...a }))
    );
  }

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const revisions = doc.revisions ?? [];
  const hasRevisions = revisions.length > 0;
  const isPerforce = doc.vcs.type === 'perforce';
  const isGit = doc.vcs.type === 'git';
  const exporterHeading = isPerforce
    ? 'Reviewer Sign-Off & Swarm Comment Exporter'
    : isGit
      ? 'Reviewer Sign-Off & PR Comment Exporter'
      : 'Reviewer Sign-Off & Review Comment Exporter';
  const swarmOptionLabel = isPerforce ? 'Perforce Swarm' : 'Swarm';
  const exportFormatOptions = isPerforce
    ? ([
        { id: 'swarm', label: swarmOptionLabel },
        { id: 'github', label: 'GitHub PR' },
        { id: 'slack', label: 'Slack' },
      ] as const)
    : ([
        { id: 'github', label: 'GitHub PR' },
        { id: 'swarm', label: swarmOptionLabel },
        { id: 'slack', label: 'Slack' },
      ] as const);
  const riskSummary = useMemo(
    () => summarizeRiskDispositions(doc.assumptions),
    [doc.assumptions]
  );
  const recallSummary = useDocRecallSummary(doc);

  const checkedFileIds = useMemo(
    () => new Set(reviewSession.checkedFileIds),
    [reviewSession.checkedFileIds]
  );
  const needsFollowUpFileIds = useMemo(
    () => new Set((reviewSession.needsFollowUpFileIds ?? []).filter((id) => !checkedFileIds.has(id))),
    [reviewSession.needsFollowUpFileIds, checkedFileIds]
  );
  const checkedConceptIds = useMemo(
    () => new Set(reviewSession.checkedConceptIds),
    [reviewSession.checkedConceptIds]
  );

  const filesCheckedCount = useMemo(
    () => doc.files.filter((f) => checkedFileIds.has(f.id)).length,
    [doc.files, checkedFileIds]
  );
  const followUpFiles = useMemo(
    () => doc.files.filter((f) => needsFollowUpFileIds.has(f.id)),
    [doc.files, needsFollowUpFileIds]
  );
  const conceptsCheckedCount = useMemo(
    () => doc.concepts.filter((c) => checkedConceptIds.has(c.id)).length,
    [doc.concepts, checkedConceptIds]
  );

  const unreviewedFiles = useMemo(
    () => doc.files.filter((f) => !checkedFileIds.has(f.id) && !needsFollowUpFileIds.has(f.id)),
    [doc.files, checkedFileIds, needsFollowUpFileIds]
  );

  // Unified Merge-Readiness Gate computation (4 required gates; +1 when optional self-checks exist)
  const verificationCases = doc.verification?.cases ?? [];
  const passedChecks = verificationCases.filter((c) => c.status === 'pass').length;
  const failedChecks = verificationCases.filter((c) => c.status === 'fail').length;
  const totalChecks = verificationCases.length;
  const unrunChecks = Math.max(0, totalChecks - passedChecks - failedChecks);

  const filesGateClear =
    (doc.files.length === 0 || filesCheckedCount >= doc.files.length) &&
    followUpFiles.length === 0;
  const conceptsGateClear =
    doc.concepts.length === 0 || conceptsCheckedCount >= doc.concepts.length;
  const hasSelfChecks = recallSummary.total > 0;
  const recallGateClear =
    !hasSelfChecks ||
    (recallSummary.gotIt === recallSummary.total && recallSummary.needsReview === 0);
  const risksGateClear = riskSummary.openCriticalCount === 0;
  const verificationAndQaGateClear =
    failedChecks === 0 &&
    (totalChecks === 0 || passedChecks === totalChecks) &&
    openQaCount === 0;

  const requiredGates = hasSelfChecks
    ? [
        filesGateClear,
        conceptsGateClear,
        recallGateClear,
        risksGateClear,
        verificationAndQaGateClear,
      ]
    : [
        filesGateClear,
        conceptsGateClear,
        risksGateClear,
        verificationAndQaGateClear,
      ];
  const totalRequiredGates = requiredGates.length;
  const clearedGateCount = requiredGates.filter(Boolean).length;
  const allGatesClear = clearedGateCount === totalRequiredGates;

  const verdict = reviewSession.verdict;
  const exportFormat = reviewSession.exportFormat;
  const reviewerNotes = reviewSession.reviewerNotes;

  const setVerdict = (next: ReviewVerdict) =>
    onUpdateReviewSession((prev) => ({ ...prev, verdict: next }));
  const setExportFormat = (next: ReviewExportFormat) =>
    onUpdateReviewSession((prev) => ({ ...prev, exportFormat: next }));
  const setReviewerNotes = (next: string) =>
    onUpdateReviewSession((prev) => ({ ...prev, reviewerNotes: next }));

  const toggleCheckedFile = (fileId: string) => {
    onUpdateReviewSession((prev) => {
      const has = prev.checkedFileIds.includes(fileId);
      if (has) {
        return {
          ...prev,
          checkedFileIds: prev.checkedFileIds.filter((id) => id !== fileId),
        };
      }
      return {
        ...prev,
        checkedFileIds: [...prev.checkedFileIds, fileId],
        needsFollowUpFileIds: (prev.needsFollowUpFileIds ?? []).filter((id) => id !== fileId),
      };
    });
  };

  const toggleNeedsFollowUpFile = (fileId: string) => {
    onUpdateReviewSession((prev) => {
      const current = prev.needsFollowUpFileIds ?? [];
      const has = current.includes(fileId);
      if (has) {
        return {
          ...prev,
          needsFollowUpFileIds: current.filter((id) => id !== fileId),
        };
      }
      return {
        ...prev,
        checkedFileIds: prev.checkedFileIds.filter((id) => id !== fileId),
        needsFollowUpFileIds: [...current, fileId],
      };
    });
  };

  const toggleCheckedConcept = (conceptId: string) => {
    onUpdateReviewSession((prev) => {
      const has = prev.checkedConceptIds.includes(conceptId);
      return {
        ...prev,
        checkedConceptIds: has
          ? prev.checkedConceptIds.filter((id) => id !== conceptId)
          : [...prev.checkedConceptIds, conceptId],
      };
    });
  };

  const formattedSummary = useMemo(
    () =>
      formatReviewSummary({
        doc,
        format: exportFormat,
        checkedFileIds,
        needsFollowUpFileIds,
        checkedConceptIds,
        reviewerNotes,
        verdict,
        recallSummary,
      }),
    [
      doc,
      exportFormat,
      checkedFileIds,
      needsFollowUpFileIds,
      checkedConceptIds,
      reviewerNotes,
      verdict,
      recallSummary,
    ]
  );

  const handleCopySummary = async () => {
    const result = await copyTextToClipboard(formattedSummary);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (result.ok) {
      setCopiedSummary(true);
      setCopyAnnouncement('Copied review summary to clipboard.');
      setFeedbackBanner((cur) => (cur?.tone === 'error' ? null : cur));
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedSummary(false);
        copyTimerRef.current = null;
      }, 1800);
    } else {
      setCopiedSummary(false);
      setCopyAnnouncement('');
      setFeedbackBanner({
        tone: 'error',
        message: 'Copy failed — select and copy manually.',
      });
    }
  };

  const handleExportFeedback = () => {
    const slug = doc.id.replace(/[^a-zA-Z0-9._-]+/g, '-').toLowerCase() || 'changelist';
    const reviewerQa = doc.qa.filter((item) => item.role === 'reviewer' || item.role === 'local');
    const inferredReviewer =
      reviewerQa.find((item) => item.askedBy.trim().length > 0)?.askedBy.trim() || 'Reviewer';

    const resolvedBaseVerificationCaseIds =
      baseVerificationCaseIds ??
      baselineVerificationIdsByDocRef.current.get(doc.id) ??
      (doc.verification?.cases ?? []).map((c) => c.id);

    const patch =
      baseAssumptions !== undefined
        ? createReviewFeedbackPatch({
            document: doc,
            reviewer: inferredReviewer,
            verdict,
            reviewerNotes,
            checkedFileIds: reviewSession.checkedFileIds,
            needsFollowUpFileIds: reviewSession.needsFollowUpFileIds ?? [],
            checkedConceptIds: reviewSession.checkedConceptIds,
            qa: reviewerQa,
            baseAssumptions,
            baseVerificationCaseIds: resolvedBaseVerificationCaseIds,
          })
        : (() => {
            const fallbackBase = baselineAssumptionsByDocRef.current.get(doc.id) ?? [];
            const fallbackBaseIds = new Set(fallbackBase.map((a) => a.id));
            const docAssumptions = doc.assumptions ?? [];
            const existingUpdates = docAssumptions
              .filter((a) => fallbackBaseIds.has(a.id))
              .map((a) => {
                const trimmedGuard = a.guardOrMitigation.trim();
                return {
                  id: a.id,
                  status: a.status,
                  ...(trimmedGuard ? { guardOrMitigation: trimmedGuard } : {}),
                };
              });
            const addedRisks = docAssumptions.filter((a) => !fallbackBaseIds.has(a.id));
            return createReviewFeedbackPatch({
              document: doc,
              reviewer: inferredReviewer,
              verdict,
              reviewerNotes,
              checkedFileIds: reviewSession.checkedFileIds,
              needsFollowUpFileIds: reviewSession.needsFollowUpFileIds ?? [],
              checkedConceptIds: reviewSession.checkedConceptIds,
              qa: reviewerQa,
              flaggedAssumptions: existingUpdates,
              ...(addedRisks.length > 0 ? { addedAssumptions: addedRisks } : {}),
              baseVerificationCaseIds: resolvedBaseVerificationCaseIds,
            });
          })();

    const blob = new Blob([JSON.stringify(patch, null, 2) + '\n'], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.review.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onFeedbackExported?.();

    const riskStatusCount = patch.flaggedAssumptions?.length ?? 0;
    const addedRiskCount = patch.addedAssumptions?.length ?? 0;
    const riskSummaryText =
      addedRiskCount > 0 && riskStatusCount > 0
        ? `${riskStatusCount} risk status(es), ${addedRiskCount} new risk(s)`
        : addedRiskCount > 0
          ? `${addedRiskCount} new risk(s)`
          : `${riskStatusCount} risk status(es)`;
    const verificationUpdatedCount = patch.verificationUpdates?.length ?? 0;
    const verificationAddedCount = patch.addedVerificationCases?.length ?? 0;
    const verificationSummary =
      verificationAddedCount > 0 && verificationUpdatedCount > 0
        ? `, ${verificationUpdatedCount} updated & ${verificationAddedCount} added verification case(s)`
        : verificationAddedCount > 0
          ? `, ${verificationAddedCount} added verification case(s)`
          : verificationUpdatedCount > 0
            ? `, ${verificationUpdatedCount} verification case(s)`
            : '';
    const recallCount = patch.recallResults?.length ?? 0;
    const recallSummaryText =
      recallCount > 0 ? `, ${recallCount} self-check(s)` : '';

    setFeedbackBanner({
      tone: 'success',
      message: `Exported ${slug}.review.json (${patch.qa.length} Q&A item(s), ${riskSummaryText}${verificationSummary}${recallSummaryText}).`,
    });
  };

  const applyFeedbackPatch = (patch: ReviewFeedbackPatch) => {
    const previewResult = applyReviewFeedbackPatchToDocument(doc, patch);
    const recallResult = importPatchRecallResults(doc.id, patch);
    const combinedResult = {
      ...previewResult,
      ...recallResult,
    };

    onUpdateDoc((prev) => applyReviewFeedbackPatchToDocument(prev, patch).document);
    onUpdateReviewSession((prev) => mergeReviewSessionFeedbackPatch(prev, patch));

    setFeedbackBanner({
      tone: 'success',
      message: formatReviewFeedbackMergeSummary(combinedResult, patch),
    });
  };

  const handleMergeFeedbackFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const rawText = await file.text();
      const parsed: unknown = JSON.parse(rawText);
      const detected = detectDroppedReviewFeedbackPatch(file.name, parsed);
      if (detected.kind !== 'patch') {
        setFeedbackBanner({
          tone: 'error',
          message:
            detected.kind === 'invalid-patch'
              ? detected.error
              : 'Invalid feedback file: expected a .review.json patch with kind "review-feedback" and Q&A, assumption, or verification feedback.',
        });
        return;
      }
      const patch = detected.patch;

      if (
        patch.documentId &&
        patch.documentId !== doc.id &&
        patch.changelistId &&
        patch.changelistId !== doc.vcs.changelistId
      ) {
        setPendingMergePatch(patch);
        return;
      }

      applyFeedbackPatch(patch);
    } catch (err) {
      setFeedbackBanner({
        tone: 'error',
        message: `Failed to read feedback file: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  return (
    <>
      <div className="space-y-5">
        {/* Unified Merge-Readiness Gate */}
        <section
          aria-label="Merge-Readiness Checklist"
          className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck
                className={`w-4 h-4 ${
                  allGatesClear ? 'text-[var(--cc-positive)]' : 'text-[var(--cc-accent)]'
                }`}
              />
              <h2 className="text-sm font-semibold text-[var(--cc-text-primary)]">
                Merge-Readiness Checklist
              </h2>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${
                allGatesClear
                  ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                  : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
              }`}
            >
              {allGatesClear ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {clearedGateCount}/{totalRequiredGates} Gates Clear
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {clearedGateCount}/{totalRequiredGates} Gates Clear
                </>
              )}
            </span>
          </div>

          {(() => {
            const targetFile =
              followUpFiles[0] ??
              doc.files.find((f) => !checkedFileIds.has(f.id)) ??
              doc.files[0];
            const onFilesGateClick = () => {
              if (targetFile) {
                onJumpToFile(targetFile.id);
              } else if (onSelectSubtab) {
                onSelectSubtab('change-map');
              } else {
                setChecklistsExpanded(true);
              }
            };

            const onConceptsGateClick = onJumpToTab
              ? () => {
                  onJumpToTab('concepts');
                }
              : () => {
                  setChecklistsExpanded(true);
                };

            const firstUnmasteredRecall = recallSummary.items.find(
              (item) => item.selfGrade !== 'got-it'
            );
            const recallTargetTab: ReadinessNavigationTab =
              firstUnmasteredRecall?.kind === 'trace-step'
                ? 'debugger'
                : firstUnmasteredRecall?.kind === 'qa'
                  ? 'qa'
                  : 'concepts';
            const onRecallGateClick = onJumpToTab
              ? () => onJumpToTab(recallTargetTab)
              : undefined;

            const onRisksGateClick = onSelectSubtab
              ? () => onSelectSubtab('assumptions')
              : undefined;

            const firstOpenQa = doc.qa.find((q) => q.status === 'unanswered');
            const hasIncompleteChecks =
              failedChecks > 0 || (totalChecks > 0 && passedChecks < totalChecks);
            const onChecksAndQaGateClick =
              hasIncompleteChecks && onSelectSubtab
                ? () => onSelectSubtab('verification')
                : firstOpenQa && onJumpToQa
                  ? () => onJumpToQa(firstOpenQa.id)
                  : onSelectSubtab
                    ? () => onSelectSubtab('verification')
                    : onJumpToTab
                      ? () => onJumpToTab('qa')
                      : undefined;

            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                {/* 1. Files Reviewed */}
                <GateCard
                  onClick={onFilesGateClick}
                  title={
                    targetFile
                      ? `Open ${shortName(targetFile.path) || targetFile.path}`
                      : 'Open Change Map'
                  }
                  className={`rounded-lg border p-3 space-y-1 ${
                    followUpFiles.length > 0
                      ? 'border-[var(--cc-followup-border)] bg-[var(--cc-followup-soft)]/50'
                      : filesGateClear
                        ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)]/50'
                        : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-[var(--cc-text-secondary)]">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <FileCode2 className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                      Files Reviewed
                    </span>
                    {followUpFiles.length > 0 ? (
                      <Flag className="w-3.5 h-3.5 shrink-0 text-[var(--cc-followup)]" />
                    ) : filesGateClear ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[var(--cc-positive)]" />
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-mono font-semibold tabular-nums text-[var(--cc-text-primary)]">
                      {filesCheckedCount}/{doc.files.length}
                    </span>
                    {followUpFiles.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--cc-followup-border)] bg-[var(--cc-followup-soft)] text-[10px] font-semibold text-[var(--cc-followup)]">
                        {followUpFiles.length} follow-up
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--cc-text-muted)]">
                    {followUpFiles.length > 0
                      ? `${followUpFiles.length} file${followUpFiles.length === 1 ? '' : 's'} flagged for follow-up`
                      : filesGateClear
                        ? 'All changed files checked'
                        : `${doc.files.length - filesCheckedCount} remaining`}
                  </div>
                </GateCard>

                {/* 2. Concepts Understood */}
                <GateCard
                  onClick={onConceptsGateClick}
                  title="Jump to Concepts"
                  className={`rounded-lg border p-3 space-y-1 ${
                    conceptsGateClear
                      ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)]/50'
                      : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-[var(--cc-text-secondary)]">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <BookOpen className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                      Concepts Understood
                    </span>
                    {conceptsGateClear && (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[var(--cc-positive)]" />
                    )}
                  </div>
                  <div className="text-sm font-mono font-semibold tabular-nums text-[var(--cc-text-primary)]">
                    {conceptsCheckedCount}/{doc.concepts.length}
                  </div>
                  <div className="text-[11px] text-[var(--cc-text-muted)]">
                    {doc.concepts.length === 0
                      ? 'No concepts attached'
                      : conceptsGateClear
                        ? 'All concepts verified'
                        : `${doc.concepts.length - conceptsCheckedCount} unverified`}
                  </div>
                </GateCard>

                {/* 3. Self-Checks */}
                <GateCard
                  onClick={recallSummary.total > 0 ? onRecallGateClick : undefined}
                  title={
                    recallSummary.total > 0
                      ? 'Jump to Self-Checks'
                      : 'No self-checks included in this briefing'
                  }
                  className={`rounded-lg border p-3 space-y-1 ${
                    recallSummary.total === 0
                      ? 'border-dashed border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]/50 opacity-75'
                      : recallSummary.needsReview > 0
                        ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)]/50'
                        : recallGateClear
                          ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)]/50'
                          : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-[var(--cc-text-secondary)]">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Brain className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                      Self-Checks
                    </span>
                    {recallSummary.needsReview > 0 ? (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[var(--cc-signal)]" />
                    ) : recallGateClear && recallSummary.total > 0 ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[var(--cc-positive)]" />
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-mono font-semibold tabular-nums text-[var(--cc-text-primary)]">
                      {recallSummary.total === 0
                        ? 'Optional'
                        : `${recallSummary.gotIt}/${recallSummary.total}`}
                    </span>
                    {recallSummary.needsReview > 0 && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[10px] font-semibold text-[var(--cc-signal)]">
                        {recallSummary.needsReview} needs review
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--cc-text-muted)]">
                    {recallSummary.total === 0
                      ? 'Quick comprehension checks — none in this briefing'
                      : recallSummary.unanswered > 0
                        ? `Tracks concept, trace & Q&A checks · ${recallSummary.unanswered} unanswered`
                        : recallSummary.needsReview > 0
                          ? 'Tracks concept, trace & Q&A checks · revisit flagged'
                          : 'All concept, trace & Q&A checks completed'}
                  </div>
                </GateCard>

                {/* 4. Open Critical Risks */}
                {(() => {
                  const hasOpenCritical = riskSummary.openCriticalCount > 0;
                  const hasTodo = riskSummary.todoCount > 0;
                  const hasNonCriticalChecks =
                    !hasOpenCritical && riskSummary.needsCheckCount > 0;
                  const openDetailParts: string[] = [];
                  if (riskSummary.todoCount > 0) {
                    openDetailParts.push(`${riskSummary.todoCount} TODO`);
                  }
                  if (riskSummary.needsCheckCount > 0) {
                    openDetailParts.push(`${riskSummary.needsCheckCount} check`);
                  }
                  const primaryText = hasOpenCritical
                    ? `${riskSummary.openCriticalCount} open`
                    : riskSummary.total === 0
                      ? '0 risks'
                      : 'All Clear';
                  const subDetailText = hasOpenCritical
                    ? openDetailParts.join(' · ')
                    : hasNonCriticalChecks
                      ? `${riskSummary.needsCheckCount} minor check${riskSummary.needsCheckCount === 1 ? '' : 's'} left · ${riskSummary.handledCount}/${riskSummary.total} handled`
                      : riskSummary.total === 0
                        ? 'No risks logged'
                        : 'All handled in diff';
                  return (
                    <GateCard
                      onClick={onRisksGateClick}
                      title="Jump to Risks & Assumptions"
                      ariaLabel={
                        hasOpenCritical
                          ? `Open Critical Risks — ${primaryText}, ${subDetailText} (High Risks Verified gate not cleared)`
                          : `High Risks Verified: Open Critical Risks — ${primaryText}, ${subDetailText}`
                      }
                      className={`rounded-lg border p-3 space-y-1 ${
                        hasOpenCritical
                          ? hasTodo
                            ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)]/40'
                            : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)]/40'
                          : 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-[var(--cc-text-secondary)]">
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                          Open Critical Risks
                        </span>
                        {hasOpenCritical ? (
                          hasTodo ? (
                            <Flag className="w-3.5 h-3.5 shrink-0 text-[var(--cc-danger)]" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 shrink-0 text-[var(--cc-signal)]" />
                          )
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[var(--cc-positive)]" />
                        )}
                      </div>
                      <div
                        className={`text-sm font-mono font-semibold tabular-nums ${
                          hasOpenCritical
                            ? hasTodo
                              ? 'text-[var(--cc-danger)]'
                              : 'text-[var(--cc-signal)]'
                            : 'text-[var(--cc-positive)]'
                        }`}
                      >
                        {primaryText}
                      </div>
                      <div className="text-[11px] text-[var(--cc-text-muted)]">
                        {subDetailText}
                      </div>
                    </GateCard>
                  );
                })()}

                {/* 5. Verification Checks & Open Q&A */}
                <GateCard
                  onClick={onChecksAndQaGateClick}
                  title={
                    hasIncompleteChecks && onSelectSubtab
                      ? 'Jump to Verification Checks'
                      : firstOpenQa && onJumpToQa
                        ? 'Jump to Open Q&A'
                        : 'Jump to Verification Checks'
                  }
                  className={`rounded-lg border p-3 space-y-1 ${
                    verificationAndQaGateClear
                      ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)]/50'
                      : failedChecks > 0
                        ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)]/40'
                        : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-[var(--cc-text-secondary)]">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <ClipboardCheck className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                      Checks &amp; Q&amp;A
                    </span>
                    {verificationAndQaGateClear ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[var(--cc-positive)]" />
                    ) : (
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          failedChecks > 0 ? 'text-[var(--cc-danger)]' : 'text-[var(--cc-signal)]'
                        }`}
                      />
                    )}
                  </div>
                  <div className="text-sm font-mono font-semibold tabular-nums text-[var(--cc-text-primary)]">
                    {passedChecks}/{totalChecks} pass
                  </div>
                  <div className="text-[11px] text-[var(--cc-text-muted)]">
                    {openQaCount === 0
                      ? '0 open Q&A'
                      : `${openQaCount} open Q&A`}
                    {failedChecks > 0 ? ` · ${failedChecks} failed` : ''}
                  </div>
                </GateCard>
              </div>
            );
          })()}

          {followUpFiles.length > 0 && (
            <div
              data-testid="merge-readiness-followup-callout"
              role="region"
              aria-label="Needs Follow-Up blockers"
              className="rounded-lg border border-[var(--cc-followup-border)] bg-[var(--cc-followup-soft)] px-3.5 py-2.5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--cc-followup)]">
                  <Flag className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Needs Follow-Up Blocker ({followUpFiles.length}{' '}
                    {followUpFiles.length === 1 ? 'file' : 'files'})
                  </span>
                </span>
                <span className="text-[11px] text-[var(--cc-text-secondary)]">
                  Resolve or mark reviewed before final merge sign-off
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {followUpFiles.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() => onJumpToFile(file.id)}
                    title={`Jump to ${file.path}`}
                    className="cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--cc-followup-border)] bg-[var(--cc-bg-surface)] hover:bg-[var(--cc-bg-elevated)] text-[11px] font-mono text-[var(--cc-text-primary)] transition-colors"
                  >
                    <Flag className="w-3 h-3 text-[var(--cc-followup)] shrink-0" />
                    <span>{shortName(file.path) || file.path}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Round-by-Round Comparison (when >= 2 revision rounds or Round 1 baseline + Round 2 exist) */}
        {(revisions.length >= 2 ||
          (revisions.length === 1 && Boolean(revisions[0]?.baselineMetrics))) &&
          (() => {
            const comparisonRoundCount = revisions[0]?.baselineMetrics
              ? revisions.length + 1
              : revisions.length;
            return (
              <section
                aria-label="Round-by-Round Comparison"
                className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[var(--cc-accent)]" />
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--cc-text-primary)]">
                        Round-by-Round Comparison
                      </h2>
                      <p className="text-[11px] text-[var(--cc-text-muted)]">
                        Consistent-scale progress and per-file changes across{' '}
                        {comparisonRoundCount} revision rounds.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-expanded={matrixExpanded}
                    aria-controls={matrixPanelId}
                    onClick={() => setMatrixExpanded((prev) => !prev)}
                    className="cc-touch-pill cc-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                  >
                    {matrixExpanded ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5" />
                        Hide Comparison
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" />
                        Compare Rounds ({comparisonRoundCount})
                      </>
                    )}
                  </button>
                </div>

                <div id={matrixPanelId} hidden={!matrixExpanded}>
                  {matrixExpanded && (
                    <RevisionMultiplesMatrix
                      doc={doc}
                      revisions={revisions}
                      fileIndex={fileIndex}
                      onJumpToFile={onJumpToFile}
                      onJumpToQa={onJumpToQa}
                    />
                  )}
                </div>
              </section>
            );
          })()}

        <div className={hasRevisions ? 'grid grid-cols-1 xl:grid-cols-12 gap-5' : undefined}>
        {/* Left Column: Revision Rounds Timeline (only rendered when multi-round revisions exist) */}
        {hasRevisions && (
        <section className="xl:col-span-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-2">
              <GitCommitHorizontal className="w-4 h-4 text-[var(--cc-accent)]" />
              Revision Rounds ({revisions.length})
            </h2>
            {canUploadRevision && (
              <button
                type="button"
                onClick={onRequestRevisionUpload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[var(--cc-accent)] font-medium text-xs hover:opacity-90 transition-opacity"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload Revision Round
              </button>
            )}
          </div>

          <div className="relative pl-4 space-y-4 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-px before:bg-[var(--cc-border-default)]">
              {revisions.map((rev, idx) => {
                const isLatest = idx === revisions.length - 1;
                return (
                  <div
                    key={rev.id}
                    className={`relative rounded-xl border bg-[var(--cc-bg-surface)] p-4 space-y-3 ${
                      isLatest
                        ? 'border-[var(--cc-accent-border)]'
                        : 'border-[var(--cc-border-subtle)]'
                    }`}
                  >
                    <span
                      className={`absolute -left-[13px] top-5 w-2.5 h-2.5 rounded-full border-2 border-[var(--cc-bg-canvas)] ${
                        isLatest ? 'bg-[var(--cc-accent)]' : 'bg-[var(--cc-text-muted)]'
                      }`}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--cc-text-primary)]">
                          {rev.roundLabel}
                        </span>
                        {isLatest && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[var(--cc-accent)] text-[10px] font-mono font-semibold">
                            CURRENT
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-[var(--cc-text-muted)]">
                        {formatShortDate(rev.createdAt)}
                      </span>
                    </div>

                    <p className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
                      {rev.summary}
                    </p>

                    {/* Resolved Q&A Badges (clickable with readable question preview!) */}
                    {rev.resolvedQaIds.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {rev.resolvedQaIds.map((qaId) => {
                          const qa = qaMap.get(qaId);
                          const label = qa
                            ? qa.question.length > 48
                              ? `${qa.question.slice(0, 46)}…`
                              : qa.question
                            : qaId;
                          return (
                            <button
                              key={qaId}
                              type="button"
                              onClick={() => onJumpToQa?.(qaId)}
                              title={qa?.question || qaId}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[10px] text-[var(--cc-positive)] hover:opacity-90 transition-opacity max-w-full"
                            >
                              <HelpCircle className="w-3 h-3 shrink-0" />
                              <span className="truncate">Resolved: {label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* File Deltas */}
                    {rev.fileDeltas.length > 0 && (
                      <div className="space-y-1.5 pt-1 border-t border-[var(--cc-border-subtle)]">
                        {rev.fileDeltas.map((fd, fdIdx) => {
                          const matchingFile = resolveFileByPath(fileIndex, fd.filePath);
                          return (
                            <div
                              key={`${rev.id}-fd-${fdIdx}`}
                              className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] px-2.5 py-2 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                {matchingFile ? (
                                  <button
                                    type="button"
                                    onClick={() => onJumpToFile(matchingFile.id)}
                                    className="font-mono text-[11px] text-[var(--cc-accent)] hover:underline truncate text-left"
                                  >
                                    {shortName(fd.filePath) || fd.filePath}
                                  </button>
                                ) : (
                                  <span className="font-mono text-[11px] text-[var(--cc-text-primary)] truncate">
                                    {shortName(fd.filePath) || fd.filePath}
                                  </span>
                                )}
                                <span className="font-mono text-[10px] shrink-0 tabular-nums">
                                  <span className="text-[var(--cc-positive)]">+{fd.additions}</span>{' '}
                                  <span className="text-[var(--cc-danger)]">-{fd.deletions}</span>
                                </span>
                              </div>
                              {fd.note && (
                                <p className="text-[11px] text-[var(--cc-text-muted)] leading-snug">
                                  {fd.note}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
        </section>
        )}

        {/* Right / Full-Width Column: Interactive Reviewer Sign-Off Checklist & Exporter */}
        <section
          className={`${
            hasRevisions ? 'xl:col-span-7 ' : ''
          }rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-5 space-y-4`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[var(--cc-positive)]" />
                {exporterHeading}
              </h2>
              <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                Check off reviewed files and concepts to generate a grounded review comment for this
                change.
              </p>
            </div>
            {!hasRevisions && canUploadRevision && (
              <button
                type="button"
                onClick={onRequestRevisionUpload}
                className="cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[var(--cc-accent)] font-medium text-xs hover:opacity-90 transition-opacity shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload Round 2 Revision
              </button>
            )}
          </div>

          {/* Collapsible File & Concept Checklists (summary counts live in Merge-Readiness Gate above) */}
          <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] overflow-hidden">
            <button
              type="button"
              aria-expanded={checklistsExpanded}
              aria-controls={checklistsPanelId}
              onClick={() => setChecklistsExpanded((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--cc-bg-elevated)] transition-colors"
            >
              <span className="inline-flex items-center gap-2 min-w-0 text-xs font-medium text-[var(--cc-text-primary)]">
                <ClipboardCheck className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
                <span>Edit File &amp; Concept Checklists</span>
                <span className="hidden sm:inline text-[11px] font-normal text-[var(--cc-text-muted)] truncate">
                  · Toggle reviewed files, follow-up flags, and verified concepts
                </span>
              </span>
              {checklistsExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
              )}
            </button>

            <div id={checklistsPanelId} hidden={!checklistsExpanded}>
              {checklistsExpanded && (
                <div className="p-3 pt-2.5 border-t border-[var(--cc-border-subtle)] grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Files Checked */}
                  <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--cc-text-secondary)]">
                        Files ({filesCheckedCount}/{doc.files.length})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateReviewSession((prev) => ({
                            ...prev,
                            checkedFileIds:
                              filesCheckedCount === doc.files.length
                                ? []
                                : doc.files.map((f) => f.id),
                            ...(filesCheckedCount === doc.files.length
                              ? {}
                              : { needsFollowUpFileIds: [] }),
                          }))
                        }
                        className="cc-touch-pill px-2 py-1 text-[11px] text-[var(--cc-accent)] hover:underline"
                      >
                        {filesCheckedCount === doc.files.length ? 'Clear' : 'Check all'}
                      </button>
                    </div>
                    <div
                      data-scroll-ignore="true"
                      className="space-y-1.5 max-h-40 overflow-y-auto pr-1"
                    >
                      {doc.files.map((file) => {
                        const checked = checkedFileIds.has(file.id);
                        const needsFollowUp = needsFollowUpFileIds.has(file.id);
                        const fileLabel = shortName(file.path) || file.path;
                        return (
                          <div
                            key={file.id}
                            className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-[var(--cc-bg-elevated)]"
                          >
                            <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleCheckedFile(file.id)}
                                className="rounded accent-[var(--cc-accent)]"
                              />
                              <span className="font-mono text-[11px] text-[var(--cc-text-primary)] truncate">
                                {fileLabel}
                              </span>
                            </label>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                aria-pressed={needsFollowUp}
                                aria-label={`Flag ${fileLabel} as Needs Follow-Up`}
                                onClick={() => toggleNeedsFollowUpFile(file.id)}
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-medium transition-colors ${
                                  needsFollowUp
                                    ? 'border-[var(--cc-followup-border)] bg-[var(--cc-followup-soft)] text-[var(--cc-followup)] font-semibold'
                                    : 'border-transparent text-[var(--cc-text-muted)] hover:border-[var(--cc-followup-border)] hover:text-[var(--cc-followup)]'
                                }`}
                              >
                                <Flag className="w-2.5 h-2.5 shrink-0" />
                                {needsFollowUp ? 'Follow-Up' : null}
                              </button>
                              <span className="font-mono text-[10px] shrink-0 tabular-nums">
                                <span className="text-[var(--cc-positive)]">+{file.additions}</span>{' '}
                                <span className="text-[var(--cc-danger)]">-{file.deletions}</span>
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Concepts Checked */}
                  <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--cc-text-secondary)]">
                        Concepts ({conceptsCheckedCount}/{doc.concepts.length})
                      </span>
                      {doc.concepts.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateReviewSession((prev) => ({
                              ...prev,
                              checkedConceptIds:
                                conceptsCheckedCount === doc.concepts.length
                                  ? []
                                  : doc.concepts.map((c) => c.id),
                            }))
                          }
                          className="cc-touch-pill px-2 py-1 text-[11px] text-[var(--cc-accent)] hover:underline"
                        >
                          {conceptsCheckedCount === doc.concepts.length ? 'Clear' : 'Check all'}
                        </button>
                      )}
                    </div>
                    {doc.concepts.length === 0 ? (
                      <div className="text-[11px] text-[var(--cc-text-muted)] py-2">
                        No concepts attached.
                      </div>
                    ) : (
                      <div
                        data-scroll-ignore="true"
                        className="space-y-1.5 max-h-40 overflow-y-auto pr-1"
                      >
                        {doc.concepts.map((concept) => {
                          const checked = checkedConceptIds.has(concept.id);
                          return (
                            <label
                              key={concept.id}
                              className="flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-[var(--cc-bg-elevated)] cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleCheckedConcept(concept.id)}
                                className="mt-0.5 rounded accent-[var(--cc-accent)]"
                              />
                              <span className="text-[11px] text-[var(--cc-text-primary)] leading-snug">
                                {concept.title}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Verdict + Export Format */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[var(--cc-text-secondary)]">
                Review Verdict
              </div>
              <div role="group" aria-label="Review verdict" className="flex flex-wrap gap-1.5">
                {(
                  [
                    {
                      id: 'approve',
                      label: 'Approve',
                      activeCls:
                        'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)]',
                    },
                    {
                      id: 'comment',
                      label: 'Comment',
                      activeCls:
                        'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)]',
                    },
                    {
                      id: 'needs-changes',
                      label: 'Needs Changes',
                      activeCls:
                        'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]',
                    },
                  ] as const
                ).map((v) => {
                  const isSelected = verdict === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setVerdict(v.id)}
                      className={`cc-touch-pill flex-1 min-w-[100px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        isSelected
                          ? v.activeCls
                          : 'bg-[var(--cc-bg-code)] border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                      }`}
                    >
                      {v.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[var(--cc-text-secondary)]">
                Export Format
              </div>
              <div role="group" aria-label="Export format" className="flex flex-wrap gap-1.5">
                {exportFormatOptions.map((fmt) => {
                  const isSelected = exportFormat === fmt.id;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setExportFormat(fmt.id)}
                      className={`cc-touch-pill flex-1 min-w-[100px] px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                        isSelected
                          ? 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)] font-semibold'
                          : 'bg-[var(--cc-bg-code)] border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {verdict === 'approve' &&
            (riskSummary.openCriticalCount > 0 ||
              openQaCount > 0 ||
              failedChecks > 0 ||
              unrunChecks > 0 ||
              followUpFiles.length > 0 ||
              (doc.files.length > 0 && filesCheckedCount < doc.files.length)) &&
            (() => {
              const firstOpenQa = doc.qa.find((q) => q.status === 'unanswered');
              const approveBlockers: Array<{
                id: string;
                label: string;
                actionLabel?: string;
                onAction?: () => void;
              }> = [];

              if (riskSummary.openCriticalCount > 0) {
                approveBlockers.push({
                  id: 'risks',
                  label: `${riskSummary.openCriticalCount} open critical risk(s)`,
                  actionLabel: 'Review Risks',
                  onAction: onSelectSubtab ? () => onSelectSubtab('assumptions') : undefined,
                });
              }
              if (failedChecks > 0) {
                approveBlockers.push({
                  id: 'verification',
                  label: `${failedChecks} failed verification check${failedChecks === 1 ? '' : 's'}`,
                  actionLabel: 'View Verification',
                  onAction: onSelectSubtab ? () => onSelectSubtab('verification') : undefined,
                });
              }
              if (unrunChecks > 0) {
                approveBlockers.push({
                  id: 'verification-unrun',
                  label: `${unrunChecks} verification check${unrunChecks === 1 ? '' : 's'} not run yet`,
                  actionLabel: failedChecks > 0 ? undefined : 'View Verification',
                  onAction:
                    failedChecks > 0
                      ? undefined
                      : onSelectSubtab
                        ? () => onSelectSubtab('verification')
                        : undefined,
                });
              }
              if (openQaCount > 0) {
                approveBlockers.push({
                  id: 'qa',
                  label: `${openQaCount} open Q&A item(s)`,
                  actionLabel: 'Open Q&A',
                  onAction:
                    firstOpenQa && onJumpToQa
                      ? () => onJumpToQa(firstOpenQa.id)
                      : onJumpToTab
                        ? () => onJumpToTab('qa')
                        : undefined,
                });
              }
              if (followUpFiles.length > 0) {
                approveBlockers.push({
                  id: 'follow-up',
                  label: `${followUpFiles.length} file${followUpFiles.length === 1 ? '' : 's'} flagged Needs Follow-Up`,
                  actionLabel: 'Inspect Follow-Up',
                  onAction: () => onJumpToFile(followUpFiles[0].id),
                });
              }
              if (unreviewedFiles.length > 0) {
                approveBlockers.push({
                  id: 'unreviewed',
                  label: `${unreviewedFiles.length} unreviewed file${unreviewedFiles.length === 1 ? '' : 's'}`,
                  actionLabel: 'Review Files',
                  onAction: () => onJumpToFile(unreviewedFiles[0].id),
                });
              }

              const labels = approveBlockers.map((b) => b.label);
              const formattedBlockers =
                labels.length <= 1
                  ? labels[0] ?? ''
                  : labels.length === 2
                    ? `${labels[0]} and ${labels[1]}`
                    : `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]}`;
              const quickJumps = approveBlockers.filter(
                (b): b is { id: string; label: string; actionLabel: string; onAction: () => void } =>
                  Boolean(b.actionLabel && b.onAction)
              );

              return (
                <div
                  role="alert"
                  data-testid="approve-verdict-warning"
                  className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-3.5 py-2.5 text-xs text-[var(--cc-text-primary)] space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[var(--cc-signal)] shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-[var(--cc-signal)]">Heads up:</strong>{' '}
                      {formattedBlockers} still need attention before approving. They will be cited
                      in your exported comment.
                    </span>
                  </div>
                  {quickJumps.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pl-6">
                      {quickJumps.map((blocker) => (
                        <button
                          key={blocker.id}
                          type="button"
                          onClick={blocker.onAction}
                          className="cc-touch-pill inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-[var(--cc-signal-border)] bg-[var(--cc-bg-surface)] hover:bg-[var(--cc-bg-elevated)] text-[11px] font-medium text-[var(--cc-text-primary)] transition-colors"
                        >
                          {blocker.actionLabel}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

          <div>
            <label
              htmlFor={notesId}
              className="block text-xs font-semibold text-[var(--cc-text-secondary)] mb-1.5"
            >
              Optional Reviewer Notes
            </label>
            <textarea
              id={notesId}
              rows={2}
              value={reviewerNotes}
              onChange={(e) => setReviewerNotes(e.target.value)}
              placeholder="Add final sign-off remarks, nits, or follow-up items…"
              className="cc-input w-full px-3 py-2 text-xs"
            />
          </div>

          {/* Live Markdown Preview + One-Click Copy & Feedback Round-Trip */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]">
                Live{' '}
                {exportFormat === 'swarm'
                  ? swarmOptionLabel
                  : exportFormat === 'github'
                    ? 'GitHub PR'
                    : 'Slack'}{' '}
                Preview
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportFeedback}
                  className="cc-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors"
                  title="Export reviewer Q&A, verdict, checklist, risk statuses, verification cases, and self-checks as a .review.json patch"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Feedback (.review.json)
                </button>
                {isAuthorMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => feedbackInputRef.current?.click()}
                      className="cc-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors"
                      title="Merge a reviewer's .review.json feedback patch into this briefing"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Merge Feedback (.review.json)
                    </button>
                    <input
                      ref={feedbackInputRef}
                      type="file"
                      accept=".json"
                      aria-label="Upload reviewer feedback JSON file"
                      onChange={handleMergeFeedbackFile}
                      className="hidden"
                    />
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopySummary()}
                  className="cc-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  {copiedSummary ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Markdown
                    </>
                  )}
                </button>
              </div>
            </div>

            <div
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className={
                feedbackBanner
                  ? `rounded-lg border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                      feedbackBanner.tone === 'success'
                        ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-text-primary)]'
                        : 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-text-primary)]'
                    }`
                  : 'sr-only'
              }
            >
              {feedbackBanner ? (
                <>
                  <span className="flex items-center gap-2">
                    {feedbackBanner.tone === 'success' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-[var(--cc-danger)] shrink-0" />
                    )}
                    {feedbackBanner.message}
                  </span>
                  <button
                    type="button"
                    onClick={() => setFeedbackBanner(null)}
                    className="cc-touch-target min-w-6 min-h-6 inline-flex items-center justify-center rounded text-[13px] leading-none text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)] transition-colors shrink-0"
                    aria-label="Dismiss feedback banner"
                  >
                    ×
                  </button>
                </>
              ) : null}
            </div>
            <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
              {copyAnnouncement}
            </p>

            <pre className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-3.5 text-[11px] font-mono text-[var(--cc-text-primary)] whitespace-pre-wrap break-words max-h-72 overflow-y-auto leading-relaxed">
              {formattedSummary}
            </pre>
          </div>
        </section>
      </div>
      </div>

      {/* Accessible confirmation dialog replacing window.confirm for mismatched feedback merges */}
      <ConfirmDialog
        open={Boolean(pendingMergePatch)}
        title="Feedback Bundle Mismatch"
        description={
          pendingMergePatch
            ? `This feedback patch targets "${pendingMergePatch.documentId}" (${pendingMergePatch.changelistId}), which does not match the current bundle "${doc.id}" (${doc.vcs.changelistId}). Merge it into this document anyway?`
            : ''
        }
        confirmLabel="Merge Anyway"
        cancelLabel="Cancel"
        tone="warning"
        onConfirm={() => {
          if (pendingMergePatch) {
            applyFeedbackPatch(pendingMergePatch);
          }
          setPendingMergePatch(null);
        }}
        onCancel={() => setPendingMergePatch(null)}
      />
    </>
  );
}
