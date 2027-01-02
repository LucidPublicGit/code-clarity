import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ClipboardCheck,
  Clock,
  Flag,
  Network,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { summarizeRiskDispositions } from '@shared/riskSemantics';
import { handleTablistKeyDown } from '@/lib/workspaceShell';
import { ScrollFadeRow } from './ScrollAffordance';
import type {
  ReadinessTab,
  ReviewReadinessViewProps as BaseReviewReadinessViewProps,
} from './readiness/types';
import { BLAST_RADIUS_STYLES, buildFileIndex } from './readiness/shared';
import { BlastRadiusTab } from './readiness/BlastRadiusTab';
import { AssumptionsTab } from './readiness/AssumptionsTab';
import { DecisionsTab } from './readiness/DecisionsTab';
import { VerificationTab } from './readiness/VerificationTab';
import { RevisionsTab, type ReadinessNavigationTab } from './readiness/RevisionsTab';

export type { ReadinessTab, ReviewSessionState } from './readiness/types';
export type { ReadinessNavigationTab } from './readiness/RevisionsTab';

export interface ReviewReadinessViewProps extends BaseReviewReadinessViewProps {
  highlightedAssumptionId?: string | null;
  onJumpToTab?: (tab: ReadinessNavigationTab) => void;
}

export function ReviewReadinessView({
  doc,
  isAuthorMode,
  auditingRisks,
  aiProviderLabel,
  reviewSession,
  subtabRequest,
  highlightedAssumptionId,
  onActiveSubtabChange,
  onUpdateReviewSession,
  onUpdateDoc,
  onRunAiRiskAudit,
  onJumpToAnchor,
  onJumpToFile,
  onJumpToQa,
  onJumpToTab,
  onRequestRevisionUpload,
  onShowToast,
  onUndo,
  baseAssumptions,
  onFeedbackExported,
}: ReviewReadinessViewProps) {
  const [activeTab, setActiveTab] = useState<ReadinessTab>(subtabRequest?.subtab ?? 'change-map');
  const tabButtonRefs = useRef<Partial<Record<ReadinessTab, HTMLButtonElement | null>>>({});

  const requestedSubtab = subtabRequest?.subtab;
  const requestedNonce = subtabRequest?.nonce;

  useEffect(() => {
    if (requestedSubtab && requestedNonce !== undefined) {
      setActiveTab(requestedSubtab);
    }
  }, [requestedSubtab, requestedNonce]);

  const fileIndex = useMemo(() => buildFileIndex(doc.files), [doc.files]);

  const checkedFileIds = useMemo(
    () => new Set(reviewSession.checkedFileIds),
    [reviewSession.checkedFileIds]
  );
  const needsFollowUpFileIds = useMemo(
    () => new Set(reviewSession.needsFollowUpFileIds ?? []),
    [reviewSession.needsFollowUpFileIds]
  );

  const qaMap = useMemo(() => new Map(doc.qa.map((q) => [q.id, q])), [doc.qa]);

  const summaryStats = useMemo(() => {
    const assumptions = doc.assumptions ?? [];
    const decisions = doc.decisions ?? [];
    const verificationCases = doc.verification?.cases ?? [];
    const revisions = doc.revisions ?? [];

    const riskSummary = summarizeRiskDispositions(assumptions);

    const passCount = verificationCases.filter((c) => c.status === 'pass').length;
    const failCount = verificationCases.filter((c) => c.status === 'fail').length;
    const pendingVerCount = verificationCases.filter((c) => c.status === 'pending').length;

    const openQaCount = doc.qa.filter((q) => q.status === 'unanswered').length;

    return {
      assumptionsCount: riskSummary.total,
      decisionsCount: decisions.length,
      verificationCount: verificationCases.length,
      revisionsCount: revisions.length,
      riskSummary,
      flaggedAssumptionsCount: riskSummary.todoCount,
      verifiedAssumptionsCount: riskSummary.handledCount,
      passCount,
      failCount,
      pendingVerCount,
      openQaCount,
    };
  }, [doc.assumptions, doc.decisions, doc.verification, doc.revisions, doc.qa]);

  const blastRadius =
    doc.changeMap?.blastRadius ??
    (doc.files.length > 5 ? 'high' : doc.files.length > 2 ? 'medium' : 'low');
  const blastMeta = BLAST_RADIUS_STYLES[blastRadius];

  const tabs: Array<{
    id: ReadinessTab;
    label: string;
    icon: typeof Network;
    badge?: string;
    badgeTone?: 'danger' | 'signal';
  }> = [
    {
      id: 'change-map',
      label: 'Change Map',
      icon: Network,
      badge: `${doc.files.length}`,
    },
    {
      id: 'assumptions',
      label: 'Risks & Assumptions',
      icon: ShieldAlert,
      badge:
        summaryStats.riskSummary.todoCount > 0 && summaryStats.riskSummary.needsCheckCount > 0
          ? `${summaryStats.riskSummary.todoCount} TODO · ${summaryStats.riskSummary.needsCheckCount} check`
          : summaryStats.riskSummary.todoCount > 0
            ? `${summaryStats.riskSummary.todoCount} TODO`
            : summaryStats.riskSummary.needsCheckCount > 0
              ? `${summaryStats.riskSummary.needsCheckCount} check`
              : summaryStats.riskSummary.handledCount > 0
                ? `${summaryStats.riskSummary.handledCount} handled`
                : '0',
      badgeTone:
        summaryStats.riskSummary.todoCount > 0
          ? 'danger'
          : summaryStats.riskSummary.needsCheckCount > 0
            ? 'signal'
            : undefined,
    },
    {
      id: 'decisions',
      label: 'Decisions',
      icon: Scale,
      badge: `${summaryStats.decisionsCount}`,
    },
    {
      id: 'verification',
      label: 'Verification',
      icon: ShieldCheck,
      badge: summaryStats.verificationCount
        ? `${summaryStats.passCount}/${summaryStats.verificationCount}`
        : '0',
      badgeTone: summaryStats.failCount > 0 ? 'danger' : undefined,
    },
    {
      id: 'sign-off',
      label: 'Revisions & Sign-Off',
      icon: ClipboardCheck,
      badge: summaryStats.revisionsCount ? `R${summaryStats.revisionsCount}` : 'Export',
    },
  ];

  const tabIds = tabs.map((t) => t.id);

  const selectTab = (nextTab: ReadinessTab) => {
    setActiveTab(nextTab);
    onActiveSubtabChange?.(nextTab);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    handleTablistKeyDown(e, tabIds, currentIndex, selectTab, (nextTab) => {
      tabButtonRefs.current[nextTab]?.focus();
    });
  };

  return (
    <div className="h-full flex flex-col bg-[var(--cc-bg-canvas)] text-[var(--cc-text-primary)] overflow-hidden">
      {/* Compact Top Readiness Bar + Sub-Tab Strip (single row on lg+) */}
      <div className="shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] px-3 sm:px-4 lg:px-8 py-2">
        <div className="max-w-6xl mx-auto flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 lg:gap-4">
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <h1 className="font-display text-base sm:text-lg font-semibold text-[var(--cc-text-primary)] tracking-[-0.02em] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[var(--cc-accent)]" />
              Audit &amp; Review
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${blastMeta.pill}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${blastMeta.dot}`} />
              {blastMeta.label}
            </span>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-[var(--cc-text-muted)] font-mono tabular-nums">
              <span className="text-[var(--cc-positive)]">+{doc.vcs.stats.additions}</span>
              <span className="text-[var(--cc-danger)]">-{doc.vcs.stats.deletions}</span>
              <span>
                · {doc.files.length} {doc.files.length === 1 ? 'file' : 'files'}
              </span>
            </span>
          </div>

          {/* Sub-Tabs with WAI-ARIA Tablist keyboard navigation & horizontal scroll fade */}
          <ScrollFadeRow
            className="min-w-0"
            scrollerClassName="flex items-center gap-1"
            fadeFrom="from-[var(--cc-bg-shell)]"
            role="tablist"
            ariaLabel="Audit and Review sections"
            depsKey={activeTab}
          >
          {tabs.map((tab, index) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabButtonRefs.current[tab.id] = el;
                }}
                id={`readiness-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`readiness-panel-${tab.id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => selectTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={`cc-touch-pill shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border ${
                  active
                    ? 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)] font-semibold'
                    : 'bg-transparent border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)]/60'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 ${
                    active ? 'text-[var(--cc-accent)]' : 'text-[var(--cc-text-muted)]'
                  }`}
                />
                {tab.label}
                {tab.badge && (
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] leading-none font-mono font-semibold tabular-nums ${
                      tab.badgeTone === 'danger'
                        ? 'bg-[var(--cc-danger-soft)] text-[var(--cc-danger)] border border-[var(--cc-danger-border)]'
                        : tab.badgeTone === 'signal'
                          ? 'bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] border border-[var(--cc-signal-border)]'
                          : active
                            ? 'bg-[var(--cc-bg-shell)]/80 text-[var(--cc-accent)] border border-[var(--cc-accent-border)]'
                            : 'bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)]'
                    }`}
                  >
                    {tab.badgeTone === 'danger' &&
                      (tab.id === 'verification' ? (
                        <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Flag className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                      ))}
                    {tab.badgeTone === 'signal' && (
                      <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{tab.badge}</span>
                  </span>
                )}
              </button>
            );
          })}
          </ScrollFadeRow>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div
        data-scroll-primary="true"
        data-scroll-label="Audit & Review"
        className="flex-1 min-h-0 overflow-y-auto cc-ambient-canvas px-3 py-4 pb-16 sm:px-4 sm:py-5 lg:px-8 lg:py-6"
      >
        <div
          role="tabpanel"
          id={`readiness-panel-${activeTab}`}
          aria-labelledby={`readiness-tab-${activeTab}`}
          className="max-w-6xl mx-auto space-y-6"
        >
          {activeTab === 'change-map' && (
            <BlastRadiusTab
              doc={doc}
              isAuthorMode={isAuthorMode}
              fileIndex={fileIndex}
              checkedFileIds={checkedFileIds}
              needsFollowUpFileIds={needsFollowUpFileIds}
              onUpdateDoc={onUpdateDoc}
              onJumpToFile={onJumpToFile}
              onShowToast={onShowToast}
              onUndo={onUndo}
            />
          )}

          {activeTab === 'assumptions' && (
            <AssumptionsTab
              doc={doc}
              isAuthorMode={isAuthorMode}
              auditingRisks={auditingRisks}
              aiProviderLabel={aiProviderLabel}
              fileIndex={fileIndex}
              highlightedAssumptionId={highlightedAssumptionId}
              highlightNonce={subtabRequest?.nonce}
              onUpdateDoc={onUpdateDoc}
              onRunAiRiskAudit={onRunAiRiskAudit}
              onJumpToAnchor={onJumpToAnchor}
              onShowToast={onShowToast}
              onUndo={onUndo}
            />
          )}

          {activeTab === 'decisions' && (
            <DecisionsTab
              doc={doc}
              isAuthorMode={isAuthorMode}
              onUpdateDoc={onUpdateDoc}
              onShowToast={onShowToast}
              onUndo={onUndo}
            />
          )}

          {activeTab === 'verification' && (
            <VerificationTab
              doc={doc}
              isAuthorMode={isAuthorMode}
              passCount={summaryStats.passCount}
              failCount={summaryStats.failCount}
              pendingVerCount={summaryStats.pendingVerCount}
              onUpdateDoc={onUpdateDoc}
              onShowToast={onShowToast}
              onUndo={onUndo}
            />
          )}

          {activeTab === 'sign-off' && (
            <RevisionsTab
              doc={doc}
              isAuthorMode={isAuthorMode}
              reviewSession={reviewSession}
              fileIndex={fileIndex}
              qaMap={qaMap}
              openQaCount={summaryStats.openQaCount}
              onUpdateReviewSession={onUpdateReviewSession}
              onUpdateDoc={onUpdateDoc}
              onJumpToFile={onJumpToFile}
              onJumpToQa={onJumpToQa}
              onSelectSubtab={selectTab}
              onJumpToTab={onJumpToTab}
              onRequestRevisionUpload={onRequestRevisionUpload}
              baseAssumptions={baseAssumptions}
              onFeedbackExported={onFeedbackExported}
            />
          )}
        </div>
      </div>
    </div>
  );
}
