import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  PanelLeftClose,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { ConceptBreakdown, ConceptProposal } from '@shared/schema';
import type { DocRecallSummary } from '@/lib/recallStore';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { ConceptConfirmationGate } from './ConceptConfirmationGate';
import { DIFFICULTY_DOT } from './conceptHelpers';

type ConceptDifficultyFilter =
  | 'all'
  | 'foundational'
  | 'intermediate'
  | 'deep-dive'
  | 'outdated'
  | 'review-quiz';

const DIFFICULTY_ORDER: Record<ConceptBreakdown['difficulty'], number> = {
  foundational: 0,
  intermediate: 1,
  'deep-dive': 2,
};

const DIFFICULTY_LABELS: Record<ConceptBreakdown['difficulty'], string> = {
  foundational: 'Foundational',
  intermediate: 'Intermediate',
  'deep-dive': 'Deep-Dive',
};

interface ConceptRecallStats {
  total: number;
  gotIt: number;
  needsReview: number;
}

export interface ConceptSidebarListProps {
  docId?: string;
  concepts: ConceptBreakdown[];
  pendingProposals: ConceptProposal[];
  activeConceptId: string | null;
  isAuthorMode: boolean;
  generatingProposalId: string | null;
  scanningProposals: boolean;
  checkedConceptIds?: Set<string>;
  understoodCount: number;
  recallSummary?: DocRecallSummary;
  showSidebar?: boolean;
  onHideSidebar?: () => void;
  startWithProposals?: boolean;
  proposalsOpenNonce?: number;
  mobileListOpen: boolean;
  onToggleMobileList: () => void;
  onCloseMobileList: () => void;
  onSelectConcept: (conceptId: string, options?: { preserveFocus?: boolean }) => void;
  onSelectReviewQuiz?: (conceptId: string, recallId: string) => void;
  onApproveProposal: (proposal: ConceptProposal) => void;
  onDismissProposal: (proposalId: string) => void;
  onProposeMoreConcepts: () => void;
  onAddCustomProposal: (title: string, relevance: string) => void;
}

export function ConceptSidebarList({
  docId,
  concepts,
  pendingProposals,
  activeConceptId,
  isAuthorMode,
  generatingProposalId,
  scanningProposals,
  checkedConceptIds,
  understoodCount,
  recallSummary,
  showSidebar = true,
  onHideSidebar,
  startWithProposals = false,
  proposalsOpenNonce = 0,
  mobileListOpen,
  onToggleMobileList,
  onCloseMobileList,
  onSelectConcept,
  onSelectReviewQuiz,
  onApproveProposal,
  onDismissProposal,
  onProposeMoreConcepts,
  onAddCustomProposal,
}: ConceptSidebarListProps) {
  const [difficultyFilter, setDifficultyFilter] = useState<ConceptDifficultyFilter>('all');
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  const [proposalsOpen, setProposalsOpen] = useState<boolean>(
    () => startWithProposals || proposalsOpenNonce > 0 || concepts.length === 0
  );
  const lastProposalsNonceRef = useRef<number>(proposalsOpenNonce);
  const lastDocIdRef = useRef<string | undefined>(docId);
  const lastScrolledConceptIdRef = useRef<string | null>(activeConceptId);

  useEffect(() => {
    const docChanged = lastDocIdRef.current !== docId;
    const nonceChanged =
      proposalsOpenNonce > 0 && proposalsOpenNonce !== lastProposalsNonceRef.current;

    if (docChanged) {
      lastDocIdRef.current = docId;
      lastProposalsNonceRef.current = proposalsOpenNonce;
      setProposalsOpen(startWithProposals || proposalsOpenNonce > 0 || concepts.length === 0);
      return;
    }

    if (nonceChanged) {
      lastProposalsNonceRef.current = proposalsOpenNonce;
      setProposalsOpen(true);
    } else if (concepts.length === 0) {
      setProposalsOpen(true);
    }
  }, [docId, startWithProposals, proposalsOpenNonce, concepts.length]);

  const conceptIdsSignature = useMemo(
    () => concepts.map((c) => c.id).join('\0'),
    [concepts]
  );

  // Reset stale difficulty filter when switching documents (or concept list identity changes)
  // without resetting when editing fields of an existing concept.
  useEffect(() => {
    setDifficultyFilter('all');
    setQuery('');
  }, [docId, conceptIdsSignature]);

  useEffect(() => {
    const conceptChanged = lastScrolledConceptIdRef.current !== activeConceptId;
    lastScrolledConceptIdRef.current = activeConceptId;
    if ((conceptChanged || !proposalsOpen) && (showSidebar || mobileListOpen)) {
      currentRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [activeConceptId, mobileListOpen, showSidebar, proposalsOpen]);

  const sortedConcepts = useMemo(() => {
    return concepts
      .map((concept, index) => ({ concept, index }))
      .sort((a, b) => {
        const rankA = DIFFICULTY_ORDER[a.concept.difficulty] ?? 1;
        const rankB = DIFFICULTY_ORDER[b.concept.difficulty] ?? 1;
        if (rankA !== rankB) return rankA - rankB;
        return a.index - b.index;
      })
      .map((entry) => entry.concept);
  }, [concepts]);

  const recallByConceptId = useMemo(() => {
    const map = new Map<string, ConceptRecallStats>();
    for (const item of recallSummary?.items ?? []) {
      if (item.kind !== 'concept') continue;
      const existing = map.get(item.targetId) ?? { total: 0, gotIt: 0, needsReview: 0 };
      existing.total += 1;
      if (item.selfGrade === 'got-it') existing.gotIt += 1;
      else if (item.selfGrade === 'review') existing.needsReview += 1;
      map.set(item.targetId, existing);
    }
    return map;
  }, [recallSummary]);

  // Keep the Concepts sidebar study queue strictly scoped to Concepts (no cross-tab Trace/Q&A items).
  const conceptReviewQueueItems = useMemo(
    () =>
      (recallSummary?.items ?? []).filter(
        (item) => item.kind === 'concept' && item.selfGrade === 'review'
      ),
    [recallSummary]
  );

  const filterCounts = useMemo(() => {
    let foundational = 0;
    let intermediate = 0;
    let deepDive = 0;
    let outdated = 0;
    let reviewQuiz = 0;
    for (const concept of sortedConcepts) {
      if (concept.difficulty === 'foundational') foundational += 1;
      else if (concept.difficulty === 'intermediate') intermediate += 1;
      else if (concept.difficulty === 'deep-dive') deepDive += 1;
      if (concept.needsRecheck) {
        outdated += 1;
      }
      const stats = recallByConceptId.get(concept.id);
      if ((stats?.needsReview ?? 0) > 0) {
        reviewQuiz += 1;
      }
    }
    return {
      all: sortedConcepts.length,
      foundational,
      intermediate,
      'deep-dive': deepDive,
      outdated,
      'review-quiz': reviewQuiz,
    };
  }, [sortedConcepts, recallByConceptId]);

  const effectiveFilter: ConceptDifficultyFilter =
    concepts.length < 4 ||
    (difficultyFilter !== 'all' && filterCounts[difficultyFilter] === 0)
      ? 'all'
      : difficultyFilter;

  const searchTerm = query.trim().toLowerCase();
  const filteredConcepts = sortedConcepts.filter((concept) => {
    if (effectiveFilter === 'outdated') {
      if (!concept.needsRecheck) return false;
    } else if (effectiveFilter === 'review-quiz') {
      if (!recallByConceptId.get(concept.id)?.needsReview) return false;
    } else if (effectiveFilter !== 'all' && concept.difficulty !== effectiveFilter) {
      return false;
    }
    return !searchTerm || [concept.title, concept.category, concept.tldr, ...concept.relatedFiles]
      .some((value) => value.toLowerCase().includes(searchTerm));
  });
  const activeIndex = sortedConcepts.findIndex((concept) => concept.id === activeConceptId);
  const previous = sortedConcepts[activeIndex - 1];
  const next = sortedConcepts[activeIndex + 1];

  const filterOptions: Array<{
    id: ConceptDifficultyFilter;
    label: string;
    count: number;
    tone?: 'signal';
  }> = [
    { id: 'all', label: 'All', count: filterCounts.all },
    ...(filterCounts.foundational > 0
      ? [{ id: 'foundational' as const, label: 'Foundational', count: filterCounts.foundational }]
      : []),
    ...(filterCounts.intermediate > 0
      ? [{ id: 'intermediate' as const, label: 'Intermediate', count: filterCounts.intermediate }]
      : []),
    ...(filterCounts['deep-dive'] > 0
      ? [{ id: 'deep-dive' as const, label: 'Deep-Dive', count: filterCounts['deep-dive'] }]
      : []),
    ...(filterCounts.outdated > 0
      ? [{ id: 'outdated' as const, label: 'Outdated', count: filterCounts.outdated, tone: 'signal' as const }]
      : []),
    ...(filterCounts['review-quiz'] > 0
      ? [{ id: 'review-quiz' as const, label: 'Review Quiz', count: filterCounts['review-quiz'], tone: 'signal' as const }]
      : []),
  ];

  return (
    <>
      <div className="lg:hidden shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] px-2.5 sm:px-3 py-1.5 flex flex-wrap items-center justify-between gap-1">
        <button
          type="button"
          onClick={onToggleMobileList}
          aria-expanded={mobileListOpen}
          aria-controls="concept-library"
          className={`cc-touch-pill shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
            mobileListOpen
              ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
              : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-primary)]'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5 text-[var(--cc-accent)]" />
          <span>{mobileListOpen ? 'Hide List' : 'All Concepts'}</span>
          {isAuthorMode && pendingProposals.length > 0 && (
            <span
              className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)] tabular-nums leading-none whitespace-nowrap"
              title={`${pendingProposals.length} proposed concept${pendingProposals.length === 1 ? '' : 's'} awaiting confirmation`}
            >
              +{pendingProposals.length}
              <span className="hidden min-[360px]:inline"> proposed</span>
              <span className="sr-only min-[360px]:hidden">
                {' '}
                proposed concept{pendingProposals.length === 1 ? '' : 's'}
              </span>
            </span>
          )}
        </button>

        {activeIndex >= 0 && concepts.length > 1 && !mobileListOpen && (
          <nav aria-label="Concept navigation" className="flex items-center gap-1 text-xs text-[var(--cc-text-secondary)]">
            <button type="button" className="cc-btn-ghost cc-touch-target p-2 disabled:opacity-40"
              aria-label={previous ? `Previous concept: ${previous.title}` : 'Previous concept'}
              disabled={!previous} onClick={() => onSelectConcept(previous.id, { preserveFocus: true })}>
              <ChevronLeft className="size-4" />
            </button>
            <span className="tabular-nums">{activeIndex + 1} of {concepts.length}</span>
            <button type="button" className="cc-btn-ghost cc-touch-target p-2 disabled:opacity-40"
              aria-label={next ? `Next concept: ${next.title}` : 'Next concept'}
              disabled={!next} onClick={() => onSelectConcept(next.id, { preserveFocus: true })}>
              <ChevronRight className="size-4" />
            </button>
          </nav>
        )}
      </div>

      {/* Left Sidebar: Header + Study Queue + Proposals + Learning-Path Concept List */}
      <aside
        id="concept-library"
        aria-label="Concept library"
        data-scroll-primary={mobileListOpen ? 'true' : undefined}
        data-scroll-label="Concepts List"
        className={`${
          mobileListOpen ? 'flex flex-1 min-h-0' : 'hidden'
        } ${
          showSidebar ? 'lg:flex' : 'lg:hidden'
        } lg:flex-none w-full lg:w-80 shrink-0 lg:border-r border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex-col overflow-y-auto pb-16 lg:pb-6 lg:cc-overscroll-contain [overflow-wrap:anywhere]`}
      >
        {/* Sidebar Header with anchored Hide Sidebar toggle */}
        <div className="px-3.5 pt-3 pb-2.5 border-b border-[var(--cc-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[var(--cc-text-primary)] leading-tight">
              Concepts
            </h2>
            {concepts.length > 0 && checkedConceptIds && (
              <p className="text-xs text-[var(--cc-text-muted)] tabular-nums mt-0.5">
                {understoodCount} of {concepts.length} understood
              </p>
            )}
          </div>
          {onHideSidebar && (
            <ClarityTooltip label="Hide concepts sidebar">
              <button
                type="button"
                onClick={onHideSidebar}
                aria-pressed={showSidebar}
                aria-controls="concept-library"
                aria-label="Hide concepts sidebar"
                className="hidden lg:inline-flex cc-btn-ghost cc-touch-pill items-center gap-1.5 px-2 py-1 text-xs border border-[var(--cc-border-subtle)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] shrink-0"
              >
                <PanelLeftClose aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                <span>Hide Sidebar</span>
              </button>
            </ClarityTooltip>
          )}
        </div>

        {/* Concept-Scoped "Needs Review" Study Queue Banner */}
        {conceptReviewQueueItems.length > 0 && (
          <div
            role="region"
            aria-label="Needs Review study queue"
            className="mx-3.5 mt-3 rounded-xl border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--cc-signal)]">
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Needs Review</span>
              </div>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full border border-[var(--cc-signal-border)] bg-[var(--cc-bg-surface)]/80 text-[var(--cc-signal)] tabular-nums">
                {conceptReviewQueueItems.length}
              </span>
            </div>
            <div className="space-y-1">
              {conceptReviewQueueItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (onSelectReviewQuiz) {
                      onSelectReviewQuiz(item.targetId, item.id);
                    } else {
                      onSelectConcept(item.targetId);
                    }
                    onCloseMobileList();
                  }}
                  className="w-full text-left rounded-lg border border-[var(--cc-signal-border)]/50 bg-[var(--cc-bg-surface)]/90 hover:bg-[var(--cc-bg-elevated)] px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs transition-colors"
                >
                  <span className="truncate font-medium text-[var(--cc-text-primary)]">
                    {item.label}
                  </span>
                  <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-mono text-[var(--cc-signal)]">
                    Review Quiz
                    <ArrowUpRight className="w-3 h-3" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {isAuthorMode && (
          <details
            key={docId}
            open={proposalsOpen}
            onToggle={(event) => setProposalsOpen(event.currentTarget.open)}
            className="group/proposals border-b border-[var(--cc-border-subtle)]"
          >
            <summary className="flex items-center gap-2 cursor-pointer px-4 py-3 text-sm font-medium text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] focus-visible:outline-offset-[-3px]">
              <Sparkles className="size-4 text-[var(--cc-signal)]" />
              {pendingProposals.length ? `Proposed concepts (${pendingProposals.length})` : 'Add or scan for concepts'}
              <ChevronDown className="size-4 ml-auto group-open/proposals:rotate-180" />
            </summary>
            <ConceptConfirmationGate
              pendingProposals={pendingProposals}
              generatingProposalId={generatingProposalId}
              scanningProposals={scanningProposals}
              onApproveProposal={onApproveProposal}
              onDismissProposal={onDismissProposal}
              onProposeMoreConcepts={onProposeMoreConcepts}
              onAddCustomProposal={onAddCustomProposal}
            />
          </details>
        )}

        {/* Confirmed Concepts List */}
        <div className="p-3.5 space-y-3">
          {concepts.length > 1 && (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-[var(--cc-text-muted)] pointer-events-none" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                aria-label="Search concepts"
                placeholder="Search concepts or files"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && query) {
                    event.stopPropagation();
                    setQuery('');
                  }
                }}
                className={`cc-input cc-search-input w-full pl-9 py-2 text-base sm:text-sm ${query ? 'pr-12' : 'pr-2'}`}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear concept search"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                  className="cc-touch-target absolute right-1 top-1/2 -translate-y-1/2 inline-flex size-7 items-center justify-center rounded-md text-[var(--cc-text-muted)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)] transition-colors"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Learning-Path Difficulty & Status Filter (shown for 4+ concepts; zero-count chips omitted) */}
          {concepts.length >= 4 && (
            <div
              role="group"
              aria-label="Filter concepts by difficulty"
              className="flex flex-wrap items-center gap-1"
            >
              {filterOptions.map((opt) => {
                const active = effectiveFilter === opt.id;
                const isSignal = opt.tone === 'signal';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDifficultyFilter(opt.id)}
                    className={`cc-touch-pill min-h-7 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-medium transition-colors ${
                      active
                        ? isSignal
                          ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                          : 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                        : isSignal
                          ? 'border-[var(--cc-signal-border)]/60 bg-[var(--cc-bg-surface)] text-[var(--cc-signal)] hover:bg-[var(--cc-signal-soft)]'
                          : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="font-mono text-[11px] tabular-nums">
                      {opt.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div role="status" className="text-xs text-[var(--cc-text-muted)] empty:hidden">
            {(searchTerm || effectiveFilter !== 'all') && `${filteredConcepts.length} of ${concepts.length} concepts shown`}
          </div>
          {concepts.length === 0 ? (
            <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
              {isAuthorMode
                ? 'Confirm a proposed concept above or scan for concepts to build visual explanations.'
                : 'No concept guides are included in this briefing.'}
            </p>
          ) : filteredConcepts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-3 text-center space-y-2">
              <p className="text-xs text-[var(--cc-text-muted)]">
                No matching concepts. Try another term or filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setDifficultyFilter('all');
                  searchRef.current?.focus();
                }}
                className="cc-btn-secondary cc-touch-pill px-2.5 py-1 text-xs"
              >
                Show all concepts
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredConcepts.map((concept) => {
                const selected = activeConceptId === concept.id;
                const done = checkedConceptIds?.has(concept.id);
                const recallStats = recallByConceptId.get(concept.id);
                const isOutdated = Boolean(concept.needsRecheck);
                const hasRecallReview = (recallStats?.needsReview ?? 0) > 0;
                const showSelfChecksBadge = Boolean(
                  recallStats &&
                    recallStats.total > 0 &&
                    (recallStats.gotIt < recallStats.total || hasRecallReview)
                );
                const hasFooterBadges =
                  isOutdated ||
                  hasRecallReview ||
                  showSelfChecksBadge ||
                  concept.origin === 'auto-draft';

                return (
                  <button
                    key={concept.id}
                    ref={selected ? currentRef : undefined}
                    type="button"
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => {
                      onSelectConcept(concept.id);
                      onCloseMobileList();
                    }}
                    className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors ${
                      selected
                        ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] shadow-[inset_3px_0_var(--cc-accent)]'
                        : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] hover:border-[var(--cc-border-default)]'
                    }`}
                  >
                    <div className="text-sm font-semibold text-[var(--cc-text-primary)] leading-snug">
                      {concept.title || 'Untitled concept'}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5">
                      <span className="text-xs text-[var(--cc-text-secondary)] flex items-center gap-1.5 min-w-0">
                        {done && (
                          <CheckCircle2 aria-label="Understood" className="size-3.5 text-[var(--cc-positive)] shrink-0" />
                        )}
                        <span>{concept.category}</span>
                      </span>
                      <span className="inline-flex items-center gap-2 text-[11px] text-[var(--cc-text-muted)] shrink-0">
                        {typeof concept.estimatedMinutes === 'number' &&
                          concept.estimatedMinutes > 0 && (
                            <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                              <Clock className="w-2.5 h-2.5 opacity-75" />
                              ~{concept.estimatedMinutes}m
                            </span>
                          )}
                        <span className="inline-flex items-center gap-1">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              DIFFICULTY_DOT[concept.difficulty] ?? DIFFICULTY_DOT.intermediate
                            }`}
                          />
                          {DIFFICULTY_LABELS[concept.difficulty] ?? concept.difficulty}
                        </span>
                      </span>
                    </div>
                    {hasFooterBadges && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {isOutdated && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]">
                            <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                            Outdated
                          </span>
                        )}
                        {hasRecallReview && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]">
                            <RotateCcw className="w-2.5 h-2.5 shrink-0" />
                            Review Quiz
                          </span>
                        )}
                        {showSelfChecksBadge && recallStats && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] tabular-nums">
                            Self-Checks {recallStats.gotIt}/{recallStats.total}
                          </span>
                        )}
                        {concept.origin === 'auto-draft' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)]">
                            <Sparkles className="w-2.5 h-2.5 shrink-0" />
                            Auto-draft
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
