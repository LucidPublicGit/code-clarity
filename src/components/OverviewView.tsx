import { useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  BugPlay,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileCode2,
  FileDiff,
  Flag,
  HelpCircle,
  Pencil,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { ClarityDocument, CodeAnchor } from '@shared/schema';
import {
  getRiskStatusMeta,
  isOpenCriticalRisk,
  sortRisksActionFirst,
  summarizeRiskDispositions,
} from '@shared/riskSemantics';
import { shortName } from '@shared/pathUtils';
import { computeGuidedReadingPath } from '@shared/reviewGuidance';
import { renderInlineMarkdown, RichProse } from '@/lib/markdown';
import { useReadingDepth } from '@/lib/readingDepth';
import { useDocRecallSummary } from '@/lib/recallStore';
import type { TabId } from '@/lib/workspaceShell';
import type { ReviewSessionState } from '@/components/ReviewReadinessView';
import { BLAST_RADIUS_STYLES } from '@/components/readiness/shared';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { VcsBadge } from '@/components/shell';
import type { ShowToastFn } from '@/components/shell/ToastBanner';
import { OverviewGlossarySection } from '@/components/overview/OverviewGlossarySection';
import { OverviewFootprintCard } from '@/components/overview/OverviewFootprintCard';
import { DIFFICULTY_DOT } from '@/components/concepts/conceptHelpers';

export type AuditSubtabId =
  | 'change-map'
  | 'assumptions'
  | 'decisions'
  | 'verification'
  | 'revisions'
  | 'sign-off';

export interface OverviewViewProps {
  doc: ClarityDocument;
  isAuthorMode: boolean;
  isSampleDoc?: boolean;
  visibleTabIds?: readonly TabId[];
  reviewSession?: ReviewSessionState;
  glossaryTarget?: { termKey: string; nonce: number } | null;
  onStartTrace: (traceId: string) => void;
  onJumpToTraceStep?: (traceId: string, stepIndex: number) => void;
  onJumpToFile?: (fileId: string) => void;
  onOpenFile?: (fileId: string, line?: number) => void;
  onJumpToAnchor?: (anchor: CodeAnchor) => void;
  onOpenConcepts: (conceptId?: string, options?: { openProposals?: boolean }) => void;
  onOpenFlowGraph: () => void;
  onOpenDiff?: (fileId?: string) => void;
  onOpenAudit: (subtab?: AuditSubtabId, targetRiskId?: string) => void;
  onOpenPresentation?: () => void;
  onOpenExport?: () => void;
  onOpenQa: (qaId?: string) => void;
  onOpenAi: (seedPrompt?: string) => void;
  onOpenImport?: () => void;
  onUpdateDocMeta?: (patch: { title?: string; summary?: string; author?: string }) => void;
  onUpdateDoc?: (updater: (prev: ClarityDocument) => ClarityDocument) => void;
  onShowToast?: ShowToastFn;
}

const INITIAL_ATTENTION_LIMIT = 4;
const INITIAL_CONCEPTS_LIMIT = 3;
const OVERVIEW_LINK = 'cc-btn-ghost cc-touch-pill inline-flex min-h-8 items-center gap-1.5 px-2 py-1 text-xs font-medium';

export function OverviewView({
  doc,
  isAuthorMode,
  isSampleDoc = false,
  visibleTabIds,
  reviewSession,
  glossaryTarget = null,
  onStartTrace,
  onJumpToTraceStep,
  onJumpToFile,
  onOpenFile,
  onJumpToAnchor,
  onOpenConcepts,
  onOpenFlowGraph,
  onOpenDiff,
  onOpenAudit,
  onOpenPresentation,
  onOpenExport,
  onOpenQa,
  onOpenAi,
  onOpenImport,
  onUpdateDocMeta,
  onUpdateDoc,
  onShowToast,
}: OverviewViewProps) {
  const nextActionHintId = useId();
  const [editingMeta, setEditingMeta] = useState(false);
  const [draftTitle, setDraftTitle] = useState(doc.title);
  const [draftSummary, setDraftSummary] = useState(doc.summary);
  const [draftAuthor, setDraftAuthor] = useState(doc.author);
  const [showAllAttention, setShowAllAttention] = useState(false);
  const [showAllConcepts, setShowAllConcepts] = useState(false);

  const recallSummary = useDocRecallSummary(doc);
  const [readingDepth] = useReadingDepth();
  const [reviewGuideExpanded, setReviewGuideExpanded] = useState(false);

  useEffect(() => {
    if (readingDepth === 'skim') {
      setReviewGuideExpanded(false);
    }
  }, [readingDepth]);

  useEffect(() => {
    setEditingMeta(false);
    setShowAllAttention(false);
    setShowAllConcepts(false);
  }, [doc.id]);

  const checkedConceptSet = useMemo(
    () => new Set(reviewSession?.checkedConceptIds ?? []),
    [reviewSession?.checkedConceptIds]
  );
  const checkedFileSet = useMemo(
    () => new Set(reviewSession?.checkedFileIds ?? []),
    [reviewSession?.checkedFileIds]
  );
  const needsFollowUpFileSet = useMemo(
    () => new Set(reviewSession?.needsFollowUpFileIds ?? []),
    [reviewSession?.needsFollowUpFileIds]
  );

  const understoodConceptsCount = useMemo(
    () => doc.concepts.filter((c) => checkedConceptSet.has(c.id)).length,
    [doc.concepts, checkedConceptSet]
  );
  const reviewedFilesCount = useMemo(
    () =>
      doc.files.filter((f) => checkedFileSet.has(f.id) && !needsFollowUpFileSet.has(f.id)).length,
    [doc.files, checkedFileSet, needsFollowUpFileSet]
  );

  const guidedPath = useMemo(
    () => computeGuidedReadingPath(doc, checkedFileSet),
    [doc, checkedFileSet]
  );

  const followUpSteps = useMemo(
    () => guidedPath.steps.filter((step) => needsFollowUpFileSet.has(step.file.id)),
    [guidedPath.steps, needsFollowUpFileSet]
  );

  const remainingSteps = useMemo(
    () =>
      guidedPath.steps.filter(
        (step) => !step.reviewed && !needsFollowUpFileSet.has(step.file.id)
      ),
    [guidedPath.steps, needsFollowUpFileSet]
  );

  const nextRemainingStep = useMemo(
    () =>
      remainingSteps.find((step) => step.criticalRiskCount > 0) ??
      remainingSteps[0] ??
      null,
    [remainingSteps]
  );

  const riskSummary = useMemo(
    () => summarizeRiskDispositions(doc.assumptions),
    [doc.assumptions]
  );

  const attentionRisks = useMemo(
    () => sortRisksActionFirst((doc.assumptions ?? []).filter(isOpenCriticalRisk)),
    [doc.assumptions]
  );

  const firstNeedsReview = useMemo(
    () => recallSummary.items.find((item) => item.selfGrade === 'review') ?? null,
    [recallSummary.items]
  );

  const autoDraftSections = useMemo(() => {
    const sections: string[] = [];
    if (doc.changeMap?.origin === 'auto-draft') sections.push('Change Map');
    if (
      doc.concepts.some((c) => c.origin === 'auto-draft') ||
      doc.conceptProposals.some((p) => p.origin === 'auto-draft')
    ) {
      sections.push('Concepts');
    }
    if (doc.traces.some((t) => t.origin === 'auto-draft')) sections.push('Traces');
    if ((doc.assumptions ?? []).some((a) => a.origin === 'auto-draft')) sections.push('Risks');
    if ((doc.decisions ?? []).some((d) => d.origin === 'auto-draft')) sections.push('Decisions');
    if (doc.verification?.origin === 'auto-draft') sections.push('Verification');
    return sections;
  }, [doc]);

  const foundationalConcepts = useMemo(
    () => doc.concepts.filter((c) => c.difficulty === 'foundational'),
    [doc.concepts]
  );
  const preTrainingTargetConcept = useMemo(() => {
    if (doc.concepts.length === 0) return null;
    if (foundationalConcepts.length > 0) {
      return foundationalConcepts.find((c) => !checkedConceptSet.has(c.id)) ?? null;
    }
    return doc.concepts.find((c) => !checkedConceptSet.has(c.id)) ?? null;
  }, [doc.concepts, foundationalConcepts, checkedConceptSet]);

  const pendingProposals = isAuthorMode
    ? doc.conceptProposals.filter((p) => p.status === 'pending')
    : [];
  const unansweredQa = doc.qa.filter((q) => q.status === 'unanswered');
  const verificationCases = doc.verification?.cases ?? [];
  const passCount = verificationCases.filter((c) => c.status === 'pass').length;
  const failCount = verificationCases.filter((c) => c.status === 'fail').length;
  const pendingCount = verificationCases.filter((c) => c.status === 'pending').length;
  const totalCases = verificationCases.length;
  const passRatio = totalCases > 0 ? Math.round((passCount / totalCases) * 100) : 0;
  const passWidthPct = totalCases > 0 ? (passCount / totalCases) * 100 : 0;
  const failWidthPct = totalCases > 0 ? (failCount / totalCases) * 100 : 0;
  const pendingWidthPct = totalCases > 0 ? (pendingCount / totalCases) * 100 : 0;
  const blastRadius = doc.changeMap?.blastRadius;
  const verificationOutcomes = [
    { label: 'Passed', count: passCount, dot: 'bg-[var(--cc-positive)]' },
    { label: 'Failed', count: failCount, dot: 'bg-[var(--cc-danger)]' },
    { label: 'Pending', count: pendingCount, dot: 'bg-[var(--cc-signal)]' },
  ];
  const progressMetrics = [
    {
      label: 'Files reviewed',
      done: reviewedFilesCount,
      total: doc.files.length,
      barClass: 'bg-[var(--cc-accent)]',
    },
    {
      label: 'Concepts understood',
      done: understoodConceptsCount,
      total: doc.concepts.length,
      barClass: 'bg-[var(--cc-violet)]',
    },
    ...(recallSummary.total > 0
      ? [
          {
            label: 'Self-checks marked Got it',
            done: recallSummary.gotIt,
            total: recallSummary.total,
            barClass: 'bg-[var(--cc-positive)]',
          },
        ]
      : []),
  ].filter(({ total }) => total > 0);

  const totalProgressDone = progressMetrics.reduce((sum, item) => sum + item.done, 0);
  const totalProgressTarget = progressMetrics.reduce((sum, item) => sum + item.total, 0);
  const overallProgressPct =
    totalProgressTarget > 0 ? Math.round((totalProgressDone / totalProgressTarget) * 100) : 0;

  const nextGuidedFileId = followUpSteps[0]?.file.id ?? nextRemainingStep?.file.id ?? null;
  const visibleVerificationCases = verificationCases.slice(0, 4);
  const hiddenVerificationCount = Math.max(0, verificationCases.length - 4);

  const attentionItems = useMemo(() => {
    type AttentionEntry =
      | { kind: 'risk'; key: string; risk: (typeof attentionRisks)[number] }
      | { kind: 'qa'; key: string; item: (typeof unansweredQa)[number] }
      | { kind: 'proposals'; key: string; proposals: typeof pendingProposals };

    const items: AttentionEntry[] = [
      ...attentionRisks.map((risk) => ({
        kind: 'risk' as const,
        key: `risk-${risk.id}`,
        risk,
      })),
      ...unansweredQa.map((item) => ({
        kind: 'qa' as const,
        key: `qa-${item.id}`,
        item,
      })),
    ];
    if (pendingProposals.length > 0) {
      items.push({
        kind: 'proposals',
        key: 'pending-proposals',
        proposals: pendingProposals,
      });
    }
    return items;
  }, [attentionRisks, unansweredQa, pendingProposals]);

  const hasActionItems = attentionItems.length > 0;
  const visibleAttentionItems = showAllAttention
    ? attentionItems
    : attentionItems.slice(0, INITIAL_ATTENTION_LIMIT);
  const hiddenAttentionCount = Math.max(0, attentionItems.length - INITIAL_ATTENTION_LIMIT);

  const visibleTabSet = useMemo(
    () => (visibleTabIds ? new Set<TabId>(visibleTabIds) : null),
    [visibleTabIds]
  );

  const handleOpenDebugger = () => {
    onStartTrace(doc.traces[0]?.id ?? '');
  };

  const handleOpenGuidedFile = (fileId: string) => {
    if (onJumpToFile) {
      onJumpToFile(fileId);
    } else if (onOpenFile) {
      onOpenFile(fileId);
    } else if (onOpenDiff) {
      onOpenDiff(fileId);
    } else {
      handleOpenDebugger();
    }
  };

  const primaryNextAction = (() => {
    if (doc.files.length === 0) {
      if (doc.traces.length > 0) {
        return {
          label: 'Walk Through Code',
          hint: 'No changed files · start with the execution trace',
          icon: BugPlay,
          onClick: handleOpenDebugger,
        };
      }
      if (doc.concepts.length > 0) {
        const targetConcept = preTrainingTargetConcept ?? doc.concepts[0];
        return {
          label: 'Review Concepts',
          hint: 'No changed files · start with core concepts',
          icon: BookOpen,
          onClick: () => onOpenConcepts(targetConcept.id),
        };
      }
      if (unansweredQa.length > 0) {
        return {
          label: 'Review Open Q&A',
          hint:
            unansweredQa.length === 1
              ? 'No changed files · 1 open question'
              : `No changed files · ${unansweredQa.length} open questions`,
          icon: HelpCircle,
          onClick: () => onOpenQa(unansweredQa[0].id),
        };
      }
      if (onOpenImport) {
        return {
          label: 'Import Changes',
          hint: 'No files in this briefing yet',
          icon: Upload,
          onClick: onOpenImport,
        };
      }
      return {
        label: 'Go to Sign-Off',
        hint: 'No changed files · review audit & sign-off',
        icon: ShieldCheck,
        onClick: () => onOpenAudit('sign-off'),
      };
    }

    if (followUpSteps.length > 0) {
      const nextFollowUp = followUpSteps[0];
      const targetName = shortName(nextFollowUp.file.path) || nextFollowUp.file.path;
      return {
        label: 'Review Follow-Up',
        hint:
          followUpSteps.length === 1
            ? `1 follow-up file · ${targetName}`
            : `${followUpSteps.length} follow-up files · next: ${targetName}`,
        icon: RotateCcw,
        onClick: () => handleOpenGuidedFile(nextFollowUp.file.id),
      };
    }

    if (nextRemainingStep) {
      const targetName = shortName(nextRemainingStep.file.path) || nextRemainingStep.file.path;
      if (reviewedFilesCount > 0) {
        return {
          label: 'Continue File Review',
          hint: `${remainingSteps.length} of ${doc.files.length} file${doc.files.length === 1 ? '' : 's'} left · next: ${targetName}`,
          icon: FileDiff,
          onClick: () => handleOpenGuidedFile(nextRemainingStep.file.id),
        };
      }
      return {
        label: doc.traces.length === 0 ? 'Inspect Code Diff' : 'Start File Review',
        hint: `${doc.files.length} file${doc.files.length === 1 ? '' : 's'} to review · start with ${targetName}`,
        icon: FileDiff,
        onClick: () => handleOpenGuidedFile(nextRemainingStep.file.id),
      };
    }

    return {
      label: 'Go to Sign-Off',
      hint: `All ${doc.files.length} file${doc.files.length === 1 ? '' : 's'} reviewed · review your verdict`,
      icon: ShieldCheck,
      onClick: () => onOpenAudit('sign-off'),
    };
  })();

  const PrimaryNextActionIcon = primaryNextAction.icon;
  const showWalkthroughSecondary =
    doc.traces.length > 0 && primaryNextAction.label !== 'Walk Through Code';

  const handleJumpToNeedsReview = () => {
    if (!firstNeedsReview) {
      onOpenConcepts();
      return;
    }
    const itemKind = firstNeedsReview.kind as 'concept' | 'trace-step' | 'qa';
    if (itemKind === 'qa') {
      onOpenQa(firstNeedsReview.targetId);
      return;
    }
    if (itemKind === 'concept') {
      onOpenConcepts(firstNeedsReview.targetId);
      return;
    }
    if (
      itemKind === 'trace-step' &&
      firstNeedsReview.traceId !== undefined &&
      firstNeedsReview.stepIndex !== undefined
    ) {
      if (onJumpToTraceStep) {
        onJumpToTraceStep(firstNeedsReview.traceId, firstNeedsReview.stepIndex);
      } else {
        onStartTrace(firstNeedsReview.traceId);
      }
      return;
    }
    handleOpenDebugger();
  };

  const hasSubsystems = Boolean(doc.changeMap?.subsystems && doc.changeMap.subsystems.length > 0);
  const hasConcepts = doc.concepts.length > 0;
  const hasReadinessBody = hasSubsystems || hasConcepts;
  const difficultyOrder: Record<string, number> = { foundational: 0, intermediate: 1, 'deep-dive': 2 };
  const sortedConcepts = [...doc.concepts].sort(
    (a, b) => (difficultyOrder[a.difficulty] ?? 1) - (difficultyOrder[b.difficulty] ?? 1)
  );
  const visibleConcepts = showAllConcepts
    ? sortedConcepts
    : sortedConcepts.slice(0, INITIAL_CONCEPTS_LIMIT);
  const hiddenConceptsCount = Math.max(0, sortedConcepts.length - INITIAL_CONCEPTS_LIMIT);

  const startEdit = () => {
    setDraftTitle(doc.title);
    setDraftSummary(doc.summary);
    setDraftAuthor(doc.author);
    setEditingMeta(true);
  };

  const saveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateDocMeta) return;
    onUpdateDocMeta({
      title: draftTitle.trim() || doc.title,
      summary: draftSummary.trim() || doc.summary,
      author: draftAuthor.trim() || doc.author,
    });
    setEditingMeta(false);
  };

  const isTabVisible = (tabId: TabId) => (visibleTabSet ? visibleTabSet.has(tabId) : true);
  const showGuideConcepts = isTabVisible('concepts');
  const showGuideFlow = isTabVisible('flow');
  const showGuideDebugger = isTabVisible('debugger') && doc.traces.length > 0;
  const orientDetail =
    showGuideConcepts && (showGuideFlow || showGuideDebugger)
      ? 'Skim core concepts and trace the call path.'
      : showGuideConcepts
        ? 'Skim core concepts before reading the diff.'
        : 'Trace the execution flow and call path.';

  const rawReviewGuideSteps: Array<{
    title: string;
    detail: string;
    actions: Array<{ tabId: TabId; label: string; onClick: () => void }>;
  }> = [
    {
      title: 'Orient',
      detail: orientDetail,
      actions: [
        ...(showGuideConcepts
          ? [
              {
                tabId: 'concepts' as const,
                label: 'Concepts',
                onClick: () =>
                  onOpenConcepts(
                    undefined,
                    doc.concepts.length === 0 && pendingProposals.length > 0
                      ? { openProposals: true }
                      : undefined
                  ),
              },
            ]
          : []),
        ...(showGuideFlow
          ? [
              {
                tabId: 'flow' as const,
                label: 'Flow Graph',
                onClick: onOpenFlowGraph,
              },
            ]
          : []),
        ...(showGuideDebugger
          ? [{ tabId: 'debugger' as const, label: 'Debugger', onClick: handleOpenDebugger }]
          : []),
      ],
    },
    {
      title: 'Inspect',
      detail: 'Walk changed files in guided order and verify open risks & tests.',
      actions: [
        {
          tabId: 'diff',
          label: 'Diff Browser',
          onClick: () =>
            onOpenDiff
              ? onOpenDiff()
              : doc.files[0] && onJumpToFile
                ? onJumpToFile(doc.files[0].id)
                : handleOpenDebugger(),
        },
        {
          tabId: 'audit',
          label: 'Audit & Review',
          onClick: () =>
            onOpenAudit(riskSummary.pendingCount > 0 ? 'assumptions' : 'change-map'),
        },
      ],
    },
    {
      title: 'Resolve & Sign Off',
      detail: 'Check open questions and record your review verdict.',
      actions: [
        { tabId: 'qa', label: 'Q&A', onClick: () => onOpenQa() },
        { tabId: 'audit', label: 'Sign-Off', onClick: () => onOpenAudit('sign-off') },
      ],
    },
  ];

  const reviewGuideSteps = rawReviewGuideSteps
    .map((step) => ({
      ...step,
      actions: step.actions.filter((action) => isTabVisible(action.tabId)),
    }))
    .filter((step) => step.actions.length > 0)
    .map((step, index) => ({
      ...step,
      num: String(index + 1).padStart(2, '0'),
    }));

  const hasFiles = doc.files.length > 0;
  const hasArchitectureSection = Boolean(hasReadinessBody || blastRadius);
  const hasGlossarySection =
    (doc.glossary?.length ?? 0) > 0 || (isAuthorMode && Boolean(onUpdateDoc));
  const useTwoColGlossaryWrapper = !hasFiles && hasArchitectureSection && hasGlossarySection;

  return (
    <div
      data-scroll-primary="true"
      data-scroll-label="Overview"
      className="h-full overflow-y-auto cc-ambient-canvas"
    >
      <div className="min-h-full max-w-[1440px] mx-auto grid grid-cols-1 xl:grid-cols-[minmax(0,1.52fr)_minmax(340px,1fr)]">
        {/* Left Primary Briefing Column */}
        <div className="min-w-0 px-4 py-5 sm:px-7 sm:py-7 xl:px-10 xl:py-8 xl:border-r border-[var(--cc-border-subtle)] space-y-7 pb-10 xl:pb-16">
          {/* Unboxed Editorial Hero */}
          <section data-scroll-landmark="Summary" className="min-w-0 space-y-4">
            {editingMeta ? (
              <form
                onSubmit={saveEdit}
                className="space-y-3 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-4 sm:p-5 text-xs"
              >
                <div className="space-y-1">
                  <label
                    htmlFor="cc-overview-title"
                    className="block text-xs font-medium text-[var(--cc-text-secondary)]"
                  >
                    Briefing Title
                  </label>
                  <input
                    id="cc-overview-title"
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="Briefing title"
                    className="cc-input w-full px-3 py-2 font-display text-base font-semibold"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="cc-overview-summary"
                    className="block text-xs font-medium text-[var(--cc-text-secondary)]"
                  >
                    Plain-English Summary
                  </label>
                  <textarea
                    id="cc-overview-summary"
                    rows={3}
                    value={draftSummary}
                    onChange={(e) => setDraftSummary(e.target.value)}
                    placeholder="Plain-English summary for reviewers"
                    className="cc-input w-full px-3 py-2 text-sm leading-relaxed"
                  />
                </div>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="w-full max-w-64 space-y-1">
                    <label
                      htmlFor="cc-overview-author"
                      className="block text-xs font-medium text-[var(--cc-text-secondary)]"
                    >
                      Author
                    </label>
                    <input
                      id="cc-overview-author"
                      type="text"
                      value={draftAuthor}
                      onChange={(e) => setDraftAuthor(e.target.value)}
                      placeholder="Author"
                      className="cc-input w-full px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingMeta(false)}
                      className="cc-btn-secondary cc-touch-pill inline-flex min-h-8 items-center gap-1 px-3 py-1.5 text-xs"
                    >
                      <X className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="cc-btn-primary cc-touch-pill inline-flex min-h-8 items-center gap-1 px-3.5 py-1.5 text-xs"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Save Details
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <>
                <div className="space-y-3 [overflow-wrap:anywhere]">
                  <h1 className="font-display text-2xl sm:text-[31px] font-semibold tracking-[-0.025em] leading-[1.15] text-[var(--cc-text-primary)]">
                    {doc.title}
                  </h1>
                  <RichProse
                    text={doc.summary}
                    compact
                    className="max-w-[65ch] text-sm sm:text-[15px] leading-relaxed text-[var(--cc-text-secondary)]"
                  />
                </div>

                {/* Quiet Inline Metadata Strip */}
                <div className="space-y-1.5 text-xs leading-relaxed text-[var(--cc-text-muted)] [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-mono font-medium">
                      <VcsBadge type={doc.vcs.type} />
                      <span className="text-[var(--cc-text-primary)]">{doc.vcs.changelistId}</span>
                    </span>
                    {doc.vcs.branchOrStream && (
                      <span className="min-w-0 font-mono text-[var(--cc-text-secondary)]">
                        {doc.vcs.branchOrStream}
                      </span>
                    )}
                    {doc.author && <span className="min-w-0">By {doc.author}</span>}
                    <span className="inline-flex flex-wrap items-center gap-x-2 tabular-nums">
                      <span>
                        {doc.vcs.stats.filesChanged} changed{' '}
                        {doc.vcs.stats.filesChanged === 1 ? 'file' : 'files'}
                      </span>
                      <span
                        role="group"
                        aria-label={`${doc.vcs.stats.additions} additions, ${doc.vcs.stats.deletions} deletions`}
                        className="space-x-1 font-mono"
                      >
                        <span className="text-[var(--cc-positive)]">+{doc.vcs.stats.additions}</span>
                        <span className="text-[var(--cc-danger)]">−{doc.vcs.stats.deletions}</span>
                      </span>
                    </span>
                  </div>
                  {autoDraftSections.length > 0 && (
                    <p className="flex items-start gap-1.5 text-[var(--cc-text-secondary)]">
                      <Sparkles
                        aria-hidden="true"
                        className="mt-0.5 size-3.5 shrink-0 text-[var(--cc-violet)]"
                      />
                      <span>
                        <strong className="font-semibold">Auto-draft:</strong>{' '}
                        {autoDraftSections.join(', ')}. Verify against source code.
                      </span>
                    </p>
                  )}
                </div>

                {/* Primary & Secondary Action Bar */}
                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="overview-primary-next-action"
                      aria-describedby={nextActionHintId}
                      onClick={primaryNextAction.onClick}
                      className="cc-btn-primary inline-flex min-h-11 max-w-full items-center gap-2 px-4 py-2 text-left text-sm"
                    >
                      <PrimaryNextActionIcon aria-hidden="true" className="w-4 h-4 shrink-0" />
                      <span>{primaryNextAction.label}</span>
                      <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                    </button>

                    {showWalkthroughSecondary && (
                      <button
                        type="button"
                        onClick={handleOpenDebugger}
                        className="cc-btn-secondary cc-touch-pill inline-flex min-h-10 items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                      >
                        <BugPlay aria-hidden="true" className="size-3.5 shrink-0 text-[var(--cc-accent)]" />
                        Walk Through Code
                      </button>
                    )}

                    {preTrainingTargetConcept && doc.files.length > 0 && isTabVisible('concepts') && (
                      <button
                        type="button"
                        data-testid="overview-preread-concept-btn"
                        onClick={() => onOpenConcepts(preTrainingTargetConcept.id)}
                        className="cc-btn-secondary cc-touch-pill inline-flex min-h-10 max-w-full items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]"
                      >
                        <BookOpen
                          aria-hidden="true"
                          className="w-3.5 h-3.5 text-[var(--cc-violet)] shrink-0"
                        />
                        <span className="truncate max-w-[18rem]">
                          Pre-read: {preTrainingTargetConcept.title}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        onOpenAi(
                          'Give me a plain-English 30-second summary I can read out loud to introduce this change to teammates.'
                        )
                      }
                      className={OVERVIEW_LINK}
                    >
                      <Sparkles
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-[var(--cc-violet)]"
                      />
                      30s Pitch
                    </button>

                    {isAuthorMode && onUpdateDocMeta && (
                      <button type="button" onClick={startEdit} className={OVERVIEW_LINK}>
                        <Pencil aria-hidden="true" className="size-3.5 shrink-0" />
                        Edit Summary
                      </button>
                    )}
                  </div>

                  <p
                    id={nextActionHintId}
                    data-testid="overview-next-action-hint"
                    className="min-w-0 text-xs sm:text-sm text-[var(--cc-text-secondary)] break-words"
                  >
                    {primaryNextAction.hint}
                  </p>
                </div>
              </>
            )}

            {/* Slim Hairline-Separated Sample CL Strip */}
            {isSampleDoc && onOpenImport && (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-[var(--cc-border-subtle)] pt-3 text-xs text-[var(--cc-text-secondary)]">
                <p className="min-w-0 leading-relaxed">
                  Exploring the sample changelist — drop any{' '}
                  <code className="cc-inline-code">.diff</code> or{' '}
                  <code className="cc-inline-code">.clarity.json</code> file here to load your own.
                </p>
                <button type="button" onClick={onOpenImport} className={OVERVIEW_LINK}>
                  <Upload className="w-3 h-3 shrink-0" />
                  Load Your Own Changes
                </button>
              </div>
            )}
          </section>

          {/* Unboxed Hairline-Ruled Needs Attention Feed */}
          <section
            data-scroll-landmark="Triage"
            className="min-w-0 border-t border-[var(--cc-border-subtle)] pt-6 space-y-2"
          >
            <div className="pb-2.5 border-b border-[var(--cc-border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-2">
                {hasActionItems ? (
                  <AlertTriangle
                    aria-hidden="true"
                    className="w-4 h-4 shrink-0 text-[var(--cc-signal)]"
                  />
                ) : (
                  <CheckCircle2
                    aria-hidden="true"
                    className="w-4 h-4 shrink-0 text-[var(--cc-positive)]"
                  />
                )}
                {hasActionItems
                  ? 'Needs Attention Before Merge'
                  : onOpenImport
                    ? 'Ready to Review & Share'
                    : 'Ready to Review'}
              </h2>
              <div className="flex flex-wrap items-center gap-1.5">
                {riskSummary.handledCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenAudit('assumptions')}
                    className={OVERVIEW_LINK}
                  >
                    <CheckCircle2 className="w-3 h-3 text-[var(--cc-positive)] shrink-0" />
                    <span>
                      {riskSummary.handledCount} safeguard
                      {riskSummary.handledCount === 1 ? '' : 's'} handled in diff
                    </span>
                  </button>
                )}
                {doc.revisions && doc.revisions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenAudit('revisions')}
                    className={`${OVERVIEW_LINK} min-w-0 text-left [overflow-wrap:anywhere]`}
                  >
                    {doc.revisions[doc.revisions.length - 1].roundLabel}
                  </button>
                )}
              </div>
            </div>

            {hasActionItems ? (
              <>
                <div className="divide-y divide-[var(--cc-border-subtle)]">
                  {visibleAttentionItems.map((entry) => {
                    if (entry.kind === 'risk') {
                      const { risk } = entry;
                      const meta = getRiskStatusMeta(risk.status);
                      const isDanger = meta.tone === 'danger';
                      const StatusIcon = isDanger ? Flag : Clock;
                      const pillClasses = isDanger
                        ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)]'
                        : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]';
                      const previewText = risk.guardOrMitigation?.trim();
                      const anchorLabel =
                        risk.anchor?.label || risk.anchor?.filePath || risk.anchor?.fileId;
                      const canJumpToCode = Boolean(risk.anchor && onJumpToAnchor);
                      return (
                        <div
                          key={entry.key}
                          className="flex flex-wrap items-start hover:bg-[var(--cc-bg-hover)]/45 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenAudit('assumptions', risk.id)}
                            className="flex min-w-0 basis-[16rem] flex-1 items-start justify-between gap-3 px-2 py-3 text-left focus-visible:-outline-offset-2"
                          >
                            <div className="min-w-0 space-y-1.5 [overflow-wrap:anywhere]">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${pillClasses}`}
                                >
                                  <StatusIcon aria-hidden="true" className="size-3 shrink-0" />
                                  <span>{meta.label}</span>
                                </span>
                                {anchorLabel && (
                                  <span className="min-w-0 font-mono text-[11px] text-[var(--cc-text-muted)]">
                                    {anchorLabel}
                                  </span>
                                )}
                              </div>
                              <div className="text-[13.5px] font-medium text-[var(--cc-text-primary)] leading-snug">
                                {renderInlineMarkdown(risk.statement, { glossary: false })}
                              </div>
                              {previewText && (
                                <p className="text-xs text-[var(--cc-text-secondary)] line-clamp-1 leading-snug">
                                  <span
                                    className={`font-medium ${
                                      isDanger
                                        ? 'text-[var(--cc-danger)]'
                                        : 'text-[var(--cc-signal)]'
                                    }`}
                                  >
                                    {meta.mitigationHeading}:
                                  </span>{' '}
                                  {renderInlineMarkdown(previewText, { glossary: false })}
                                </p>
                              )}
                            </div>
                            {!canJumpToCode && (
                              <ArrowRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0 mt-1" />
                            )}
                          </button>
                          {canJumpToCode && (
                            <div className="px-2 pb-2 sm:py-2.5 shrink-0">
                              <button
                                type="button"
                                title={
                                  anchorLabel ? `Jump to ${anchorLabel}` : 'Jump to anchored code'
                                }
                                aria-label={
                                  anchorLabel ? `Jump to ${anchorLabel}` : 'Jump to anchored code'
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onJumpToAnchor!(risk.anchor!);
                                }}
                                className={OVERVIEW_LINK}
                              >
                                <FileCode2 className="w-3 h-3 shrink-0" />
                                <span>Code</span>
                                <ArrowUpRight className="w-3 h-3 shrink-0" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (entry.kind === 'qa') {
                      const { item } = entry;
                      return (
                        <button
                          key={entry.key}
                          type="button"
                          onClick={() => onOpenQa(item.id)}
                          className="w-full px-2 py-3 flex items-start justify-between gap-3 text-left hover:bg-[var(--cc-bg-hover)]/45 transition-colors [overflow-wrap:anywhere] focus-visible:-outline-offset-2"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[11px] font-semibold text-[var(--cc-violet)]">
                                Open Question
                              </span>
                              <span className="min-w-0 font-mono text-[11px] text-[var(--cc-text-muted)]">
                                {item.askedBy}
                              </span>
                            </div>
                            <div className="text-[13.5px] font-medium text-[var(--cc-text-primary)] leading-snug">
                              {renderInlineMarkdown(item.question, { glossary: false })}
                            </div>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0 mt-1" />
                        </button>
                      );
                    }

                    return (
                      <button
                        key={entry.key}
                        type="button"
                        onClick={() => onOpenConcepts(undefined, { openProposals: true })}
                        className="w-full px-2 py-3 flex items-start justify-between gap-3 text-left hover:bg-[var(--cc-bg-hover)]/45 transition-colors [overflow-wrap:anywhere] focus-visible:-outline-offset-2"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[11px] font-semibold text-[var(--cc-accent)]">
                              Concepts Awaiting Confirmation
                            </span>
                          </div>
                          <div className="text-[13.5px] font-medium text-[var(--cc-text-primary)] leading-snug">
                            {entry.proposals.map((p) => p.title).join(' · ')}
                          </div>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0 mt-1" />
                      </button>
                    );
                  })}
                </div>
                {hiddenAttentionCount > 0 && (
                  <div className="border-t border-[var(--cc-border-subtle)] pt-2">
                    <button
                      type="button"
                      onClick={() => setShowAllAttention((prev) => !prev)}
                      aria-expanded={showAllAttention}
                      className="cc-touch-pill w-full inline-flex items-center justify-center gap-1.5 py-1 text-xs font-medium text-[var(--cc-accent)] hover:underline"
                    >
                      {showAllAttention ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          Show less
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          Show all {attentionItems.length} (+{hiddenAttentionCount} more)
                        </>
                      )}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-2 py-2 text-sm text-[var(--cc-text-secondary)]">
                <p>
                  No open critical risks or unanswered questions
                  {isAuthorMode ? ', and no concepts awaiting confirmation' : ''}.
                </p>
                {(onOpenPresentation || onOpenExport) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onOpenPresentation && (
                      <button type="button" onClick={onOpenPresentation} className={OVERVIEW_LINK}>
                        Present
                        <kbd aria-hidden="true" className="cc-kbd cc-desktop-kbd hidden lg:inline">
                          P
                        </kbd>
                      </button>
                    )}
                    {onOpenExport && (
                      <button type="button" onClick={onOpenExport} className={OVERVIEW_LINK}>
                        {onOpenImport ? 'Share' : 'Export'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Inline "How to Review This Change" Disclosure */}
          {reviewGuideSteps.length > 0 && (
            <section className="min-w-0 border-t border-[var(--cc-border-subtle)] pt-5 space-y-3">
              <button
                type="button"
                aria-expanded={reviewGuideExpanded}
                aria-controls="cc-overview-review-guide"
                onClick={() => setReviewGuideExpanded((prev) => !prev)}
                className="cc-touch-pill inline-flex min-h-8 items-center gap-2 text-sm font-semibold text-[var(--cc-text-primary)] hover:text-[var(--cc-accent)] transition-colors"
              >
                <span>How to Review This Change</span>
                {reviewGuideExpanded ? (
                  <ChevronUp className="w-4 h-4 text-[var(--cc-text-muted)]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[var(--cc-text-muted)]" />
                )}
              </button>

              {reviewGuideExpanded && (
                <div
                  id="cc-overview-review-guide"
                  aria-label="How to review this change"
                  className="pt-1"
                >
                  <ol
                    className={`grid grid-cols-1 gap-4 md:gap-5 ${
                      reviewGuideSteps.length === 1
                        ? 'md:grid-cols-1'
                        : reviewGuideSteps.length === 2
                          ? 'md:grid-cols-2'
                          : 'md:grid-cols-3'
                    }`}
                  >
                    {reviewGuideSteps.map((step) => (
                      <li
                        key={step.num}
                        className="min-w-0 border-t border-[var(--cc-border-subtle)] pt-3 space-y-1.5"
                      >
                        <div className="flex items-baseline gap-1.5 text-xs">
                          <span className="font-mono font-semibold text-[var(--cc-accent)]">
                            {step.num}
                          </span>
                          <span className="font-semibold text-[var(--cc-text-primary)]">
                            {step.title}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
                          {step.detail}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5">
                          {step.actions.map((action) => (
                            <button
                              key={action.label}
                              type="button"
                              onClick={action.onClick}
                              className="cc-touch-pill inline-flex min-h-6 items-center gap-0.5 text-[11px] font-medium text-[var(--cc-accent)] hover:underline"
                            >
                              {action.label}
                              <ArrowRight aria-hidden="true" className="w-3 h-3 shrink-0" />
                            </button>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </section>
          )}

          {/* Unboxed Key Terms / Domain Glossary */}
          {hasGlossarySection && (
            <div className={useTwoColGlossaryWrapper ? 'grid grid-cols-1 lg:grid-cols-2' : undefined}>
              <section
                aria-label="Key terms and domain glossary"
                className={`${
                  useTwoColGlossaryWrapper ? 'lg:col-span-2 ' : ''
                }min-w-0 border-t border-[var(--cc-border-subtle)] pt-5`}
              >
                <OverviewGlossarySection
                  doc={doc}
                  isAuthorMode={isAuthorMode}
                  readingDepth={readingDepth}
                  glossaryTarget={glossaryTarget}
                  variant="unboxed"
                  onOpenConcepts={onOpenConcepts}
                  onJumpToFile={onJumpToFile}
                  onOpenFile={onOpenFile}
                  onJumpToAnchor={onJumpToAnchor}
                  onUpdateDoc={onUpdateDoc}
                  onShowToast={onShowToast}
                />
              </section>
            </div>
          )}
        </div>

        {/* Right Persistent Briefing Inspector Column */}
        <aside className="min-w-0 bg-[var(--cc-bg-rail)]/70 border-t xl:border-t-0 border-[var(--cc-border-subtle)] px-4 py-5 sm:px-7 sm:py-6 xl:px-7 xl:py-8 space-y-7 pb-16">
          {/* Review Readiness Telemetry */}
          <section aria-label="Comprehension and review progress" className="min-w-0 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--cc-border-subtle)]">
              <h2 className="text-sm font-semibold text-[var(--cc-text-primary)]">
                Review Progress
              </h2>
              {progressMetrics.length > 0 && (
                <span className="font-mono text-xs font-semibold tabular-nums text-[var(--cc-accent)]">
                  {overallProgressPct}%
                </span>
              )}
            </div>

            {progressMetrics.length > 0 ? (
              <dl className="space-y-3 text-xs">
                {progressMetrics.map(({ label, done, total, barClass }) => {
                  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
                  return (
                    <div key={label} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-[var(--cc-text-secondary)]">{label}</dt>
                        <dd className="font-mono font-semibold tabular-nums text-[var(--cc-text-primary)]">
                          {done} of {total}
                        </dd>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--cc-bg-elevated)]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${barClass}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}

                {followUpSteps.length > 0 && (
                  <div className="flex items-baseline justify-between gap-2 pt-1 border-t border-[var(--cc-border-subtle)]">
                    <dt className="text-[var(--cc-text-secondary)]">Follow-ups</dt>
                    <dd className="font-mono font-semibold tabular-nums text-[var(--cc-signal)]">
                      {followUpSteps.length}
                    </dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="text-xs text-[var(--cc-text-secondary)]">
                No files, concepts, or self-checks to track in this briefing.
              </p>
            )}

            {recallSummary.needsReview > 0 && (
              <div className="pt-0.5">
                <ClarityTooltip
                  label={
                    firstNeedsReview
                      ? `Jump to check needing review: ${firstNeedsReview.label}`
                      : 'Jump to check needing review'
                  }
                >
                  <button
                    type="button"
                    onClick={handleJumpToNeedsReview}
                    className={OVERVIEW_LINK}
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    <span>
                      {recallSummary.needsReview}{' '}
                      {recallSummary.needsReview === 1 ? 'quiz' : 'quizzes'} to review →
                    </span>
                  </button>
                </ClarityTooltip>
              </div>
            )}
          </section>

          {/* Signature Move: Architectural Layer Churn Bar + Guided File Queue */}
          {hasFiles && (
            <OverviewFootprintCard
              doc={doc}
              checkedFileSet={checkedFileSet}
              needsFollowUpFileSet={needsFollowUpFileSet}
              readingDepth={readingDepth}
              onOpenFile={handleOpenGuidedFile}
              onOpenChangeMap={() => onOpenAudit('change-map')}
              variant="inspector"
              nextActionFileId={nextGuidedFileId}
            />
          )}

          {/* Verification Breakdown */}
          <section
            aria-label="Verification"
            className="min-w-0 border-t border-[var(--cc-border-subtle)] pt-6 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--cc-border-subtle)]">
              <h2 className="text-sm font-semibold text-[var(--cc-text-primary)] truncate">
                Verification Breakdown
              </h2>
              {doc.verification && (
                <button
                  type="button"
                  onClick={() => onOpenAudit('verification')}
                  className="cc-touch-pill inline-flex min-h-7 items-center gap-1 px-1.5 py-0.5 text-xs font-medium text-[var(--cc-accent)] hover:underline shrink-0"
                >
                  View verification
                  <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
                </button>
              )}
            </div>

            {totalCases > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--cc-text-secondary)]">
                    {totalCases} recorded {totalCases === 1 ? 'check' : 'checks'}
                  </span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-full border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]">
                    {passCount}/{totalCases} · {passRatio}% passed
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={passRatio}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Verification progress: ${passCount} passed, ${failCount} failed, ${pendingCount} pending`}
                  className="flex h-2 w-full overflow-hidden rounded-full border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-elevated)]"
                >
                  {passCount > 0 && (
                    <div
                      className="h-full bg-[var(--cc-positive)] transition-all duration-300"
                      style={{ width: `${passWidthPct}%` }}
                    />
                  )}
                  {failCount > 0 && (
                    <div
                      className="h-full bg-[var(--cc-danger)] transition-all duration-300"
                      style={{ width: `${failWidthPct}%` }}
                    />
                  )}
                  {pendingCount > 0 && (
                    <div
                      className="h-full bg-[var(--cc-signal)] transition-all duration-300"
                      style={{ width: `${pendingWidthPct}%` }}
                    />
                  )}
                </div>

                <dl className="grid grid-cols-3 gap-2 text-xs text-[var(--cc-text-secondary)]">
                  {verificationOutcomes.map(({ label, count, dot }) => (
                    <div key={label} className="min-w-0 [overflow-wrap:anywhere]">
                      <dt className="flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className={`size-2 shrink-0 rounded-full ${
                            count > 0 ? dot : 'bg-[var(--cc-border-strong)]'
                          }`}
                        />
                        <span className="min-w-0">{label}</span>
                      </dt>
                      <dd className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--cc-text-primary)]">
                        {count}
                      </dd>
                    </div>
                  ))}
                </dl>

                {/* Concise Proof Check Rows (up to 4) */}
                {visibleVerificationCases.length > 0 && (
                  <ul className="divide-y divide-[var(--cc-border-subtle)] border-t border-[var(--cc-border-subtle)] pt-1">
                    {visibleVerificationCases.map((testCase) => {
                      const statusLabel =
                        testCase.status === 'pass'
                          ? 'PASS'
                          : testCase.status === 'fail'
                            ? 'FAIL'
                            : 'PENDING';
                      const statusTone =
                        testCase.status === 'pass'
                          ? 'text-[var(--cc-positive)]'
                          : testCase.status === 'fail'
                            ? 'text-[var(--cc-danger)]'
                            : 'text-[var(--cc-signal)]';
                      return (
                        <li
                          key={testCase.id}
                          className="flex items-center justify-between gap-2 py-1.5 text-xs"
                        >
                          <span className="min-w-0 truncate text-[var(--cc-text-secondary)]">
                            {testCase.name}
                          </span>
                          <span
                            className={`font-mono text-[10px] font-semibold tracking-wider shrink-0 ${statusTone}`}
                          >
                            {statusLabel}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {hiddenVerificationCount > 0 && doc.verification && (
                  <button
                    type="button"
                    onClick={() => onOpenAudit('verification')}
                    className="cc-touch-pill inline-flex items-center gap-1 text-xs font-medium text-[var(--cc-accent)] hover:underline"
                  >
                    +{hiddenVerificationCount} more{' '}
                    {hiddenVerificationCount === 1 ? 'check' : 'checks'}
                    <ArrowUpRight aria-hidden="true" className="w-3 h-3" />
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--cc-text-secondary)]">
                No verification cases recorded.
              </p>
            )}
          </section>

          {/* Architecture & Core Concepts Index */}
          {hasArchitectureSection && (
            <section className="min-w-0 border-t border-[var(--cc-border-subtle)] pt-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--cc-border-subtle)]">
                <h2 className="text-sm font-semibold text-[var(--cc-text-primary)]">
                  Architecture &amp; Readiness
                </h2>
                {blastRadius && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--cc-text-secondary)]">
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${BLAST_RADIUS_STYLES[blastRadius].dot}`}
                    />
                    {BLAST_RADIUS_STYLES[blastRadius].label}
                  </span>
                )}
              </div>

              {hasSubsystems && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[var(--cc-text-muted)]">
                    Touched Subsystems
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {doc.changeMap!.subsystems.map((sub) => (
                      <span
                        key={sub}
                        className="min-w-0 px-2.5 py-1 rounded-md text-xs font-mono bg-[var(--cc-bg-surface)] border border-[var(--cc-border-subtle)] text-[var(--cc-text-secondary)] [overflow-wrap:anywhere]"
                      >
                        {sub}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {hasConcepts && (
                <div
                  className={`space-y-2 ${
                    hasSubsystems ? 'pt-3 border-t border-[var(--cc-border-subtle)]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--cc-text-muted)]">
                      Core Concepts
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenConcepts()}
                      className="cc-touch-pill inline-flex min-h-7 items-center px-1.5 py-0.5 text-xs font-medium text-[var(--cc-accent)] hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  <div className="divide-y divide-[var(--cc-border-subtle)]">
                    {visibleConcepts.map((concept) => {
                      const isUnderstood = checkedConceptSet.has(concept.id);
                      const diffDot =
                        DIFFICULTY_DOT[concept.difficulty] ?? DIFFICULTY_DOT.intermediate;
                      return (
                        <button
                          key={concept.id}
                          type="button"
                          onClick={() => onOpenConcepts(concept.id)}
                          className="cc-touch-pill min-h-9 w-full text-left px-2 py-2 hover:bg-[var(--cc-bg-hover)]/55 rounded-md transition-colors flex items-center justify-between gap-2"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              role="img"
                              title={`Difficulty: ${concept.difficulty}`}
                              aria-label={`Difficulty: ${concept.difficulty}`}
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${diffDot}`}
                            />
                            <span className="min-w-0 text-xs font-medium text-[var(--cc-text-primary)] [overflow-wrap:anywhere]">
                              {concept.title}
                            </span>
                          </span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            {typeof concept.estimatedMinutes === 'number' &&
                              concept.estimatedMinutes > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-[11px] font-mono text-[var(--cc-text-muted)] tabular-nums">
                                  <Clock className="w-3 h-3 text-[var(--cc-text-faint)]" />
                                  {concept.estimatedMinutes}m
                                </span>
                              )}
                            {isUnderstood && (
                              <CheckCircle2
                                className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0"
                                aria-label="Understood"
                              />
                            )}
                            <ArrowRight className="w-3 h-3 text-[var(--cc-text-muted)] shrink-0" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {hiddenConceptsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAllConcepts((prev) => !prev)}
                      aria-expanded={showAllConcepts}
                      className="cc-touch-pill w-full inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium text-[var(--cc-accent)] hover:underline"
                    >
                      {showAllConcepts ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          Show less
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          Show all {doc.concepts.length} (+{hiddenConceptsCount} more)
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
