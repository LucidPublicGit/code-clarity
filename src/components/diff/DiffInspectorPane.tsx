import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileCode2,
  Flag,
  GitFork,
  HelpCircle,
  Link2,
  MessageSquarePlus,
  Send,
  Sparkles,
} from 'lucide-react';
import type {
  AssumptionItem,
  ChangeMapBoundary,
  ClarityDocument,
  CodeFile,
  ConceptBreakdown,
  FileCategory,
  QAItem,
} from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { findRelatedChangedFiles, type RelatedFileRelation } from '@shared/reviewGuidance';
import {
  getRiskStatusMeta,
  isOpenCriticalRisk,
  isRiskHandled,
  isRiskPending,
  sortRisksActionFirst,
} from '@shared/riskSemantics';
import { renderInlineMarkdown } from '@/lib/markdown';
import { useReadingDepth } from '@/lib/readingDepth';
import { useIsDesktop } from '../shell/useIsDesktop';
import { DEFAULT_RECHECK_REASON, type MobilePane } from '../debugger/types';

const RELATED_FILE_BADGE_LABELS: Record<RelatedFileRelation, string> = {
  'test-counterpart': 'Test counterpart',
  'header-impl': 'Header / Impl',
  imports: 'Imports',
  'shared-boundary': 'Same boundary',
  'shared-concept': 'Same concept',
  'same-module': 'Same module',
};

const FILE_CATEGORY_LABELS: Record<FileCategory, string> = {
  core: 'Core Logic',
  wiring: 'Wiring',
  test: 'Tests',
  config: 'Config',
};

const FILE_STATUS_LABELS: Record<CodeFile['status'], string> = {
  added: 'Added',
  modified: 'Modified',
  deleted: 'Deleted',
  renamed: 'Renamed',
};

const QA_STATUS_LABELS: Record<QAItem['status'], string> = {
  answered: 'Answered',
  unanswered: 'Unanswered',
};

export interface DiffInspectorPaneProps {
  doc?: ClarityDocument;
  activeFile: CodeFile | null;
  activeFileReviewed: boolean;
  activeFileNeedsFollowUp?: boolean;
  canToggleFileReviewed: boolean;
  aiProviderLabel?: string;
  fileCriticalAssumptions: AssumptionItem[];
  allCriticalAssumptions: AssumptionItem[];
  fileCriticalBoundaries: ChangeMapBoundary[];
  allCriticalBoundaries: ChangeMapBoundary[];
  fileNotes: QAItem[];
  relatedConcepts: ConceptBreakdown[];
  selectedLineNumber: number | null;
  showRightRail: boolean;
  mobilePane: MobilePane;
  panelId?: string;
  tabId?: string;
  onSelectFileId?: (fileId: string) => void;
  onToggleFileReviewed?: (fileId: string) => void;
  onToggleNeedsFollowUp?: (fileId: string) => void;
  onAskAboutCode: (prompt: string, contextLabel: string) => void;
  onSelectCriticalRisk: (risk: AssumptionItem) => void;
  onSelectBoundary: (boundary: ChangeMapBoundary) => void;
  onOpenAuditRisks?: () => void;
  onUpdateRiskStatus?: (riskId: string, status: AssumptionItem['status']) => void;
  onSelectNote: (qa: QAItem) => void;
  onJumpToQa: (qaId: string) => void;
  onAddNoteForActiveFile: () => void;
  onPeekConcept: (conceptId: string) => void;
}

export function DiffInspectorPane({
  doc,
  activeFile,
  activeFileReviewed,
  activeFileNeedsFollowUp = false,
  canToggleFileReviewed,
  aiProviderLabel,
  fileCriticalAssumptions,
  allCriticalAssumptions,
  fileCriticalBoundaries,
  allCriticalBoundaries,
  fileNotes,
  relatedConcepts,
  selectedLineNumber,
  showRightRail,
  mobilePane,
  panelId = 'diff-pane-inspector',
  tabId = 'diff-pane-tab-inspector',
  onSelectFileId,
  onToggleFileReviewed,
  onToggleNeedsFollowUp,
  onAskAboutCode,
  onSelectCriticalRisk,
  onSelectBoundary,
  onOpenAuditRisks,
  onUpdateRiskStatus,
  onSelectNote,
  onJumpToQa,
  onAddNoteForActiveFile,
  onPeekConcept,
}: DiffInspectorPaneProps) {
  const isDesktop = useIsDesktop();
  const [readingDepth] = useReadingDepth();
  const isSkim = readingDepth === 'skim';
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiSuggestionsOpen, setAiSuggestionsOpen] = useState(false);
  const [showAllClCritical, setShowAllClCritical] = useState(false);

  const fileName = activeFile ? shortName(activeFile.path) || activeFile.path : 'this file';

  const sortedFileAssumptions = useMemo(
    () => sortRisksActionFirst(fileCriticalAssumptions),
    [fileCriticalAssumptions]
  );
  const sortedAllAssumptions = useMemo(
    () => sortRisksActionFirst(allCriticalAssumptions),
    [allCriticalAssumptions]
  );

  const filePendingCount = useMemo(
    () => sortedFileAssumptions.filter(isRiskPending).length + fileCriticalBoundaries.length,
    [sortedFileAssumptions, fileCriticalBoundaries.length]
  );
  const allClPendingCount = useMemo(
    () => sortedAllAssumptions.filter(isRiskPending).length + allCriticalBoundaries.length,
    [sortedAllAssumptions, allCriticalBoundaries.length]
  );
  const hasAllClTodo = useMemo(
    () => sortedAllAssumptions.some((a) => a.status === 'flagged'),
    [sortedAllAssumptions]
  );
  const fileHandledCount = useMemo(
    () => sortedFileAssumptions.filter(isRiskHandled).length,
    [sortedFileAssumptions]
  );
  const allClHandledCount = useMemo(
    () => sortedAllAssumptions.filter(isRiskHandled).length,
    [sortedAllAssumptions]
  );

  const fileTotalCount = sortedFileAssumptions.length + fileCriticalBoundaries.length;
  const allClTotalCount = sortedAllAssumptions.length + allCriticalBoundaries.length;
  const hasFileOpenCritical = useMemo(
    () =>
      sortedFileAssumptions.some(isOpenCriticalRisk) || fileCriticalBoundaries.length > 0,
    [sortedFileAssumptions, fileCriticalBoundaries.length]
  );
  // Never auto-open when all risks on the file are already handled (verified);
  // in skim mode auto-open only on open critical risks or high-severity boundaries.
  const shouldAutoOpenCritical = isSkim ? hasFileOpenCritical : filePendingCount > 0;

  const [criticalOpen, setCriticalOpen] = useState<boolean>(() => shouldAutoOpenCritical);
  const [notesOpen, setNotesOpen] = useState<boolean>(() => !isSkim && fileNotes.length > 0);
  const [relatedFilesOpen, setRelatedFilesOpen] = useState(false);
  const [relatedConceptsOpen, setRelatedConceptsOpen] = useState(false);

  const prevFileIdRef = useRef<string | undefined>(activeFile?.id);
  const prevReadingDepthRef = useRef(readingDepth);
  const prevShouldAutoOpenCriticalRef = useRef(shouldAutoOpenCritical);
  const prevNotesCountRef = useRef(fileNotes.length);

  // Reset per-file toggles and draft when switching active file
  useEffect(() => {
    if (prevFileIdRef.current === activeFile?.id) return;
    prevFileIdRef.current = activeFile?.id;
    prevShouldAutoOpenCriticalRef.current = shouldAutoOpenCritical;
    setShowAllClCritical(false);
    setAiQuestion('');
    setAiSuggestionsOpen(false);
    setCriticalOpen(shouldAutoOpenCritical);
    setNotesOpen(!isSkim && fileNotes.length > 0);
    setRelatedFilesOpen(false);
    setRelatedConceptsOpen(false);
  }, [activeFile?.id, isSkim, shouldAutoOpenCritical, fileNotes.length]);

  // Adjust collapsible defaults when reading depth toggles (never hiding open critical risks)
  useEffect(() => {
    if (prevReadingDepthRef.current === readingDepth) return;
    prevReadingDepthRef.current = readingDepth;
    prevShouldAutoOpenCriticalRef.current = shouldAutoOpenCritical;
    if (readingDepth === 'skim') {
      setAiSuggestionsOpen(false);
      setRelatedFilesOpen(false);
      setRelatedConceptsOpen(false);
      setNotesOpen(false);
      setCriticalOpen(hasFileOpenCritical);
    } else {
      setCriticalOpen(filePendingCount > 0);
      setNotesOpen(fileNotes.length > 0);
    }
  }, [readingDepth, hasFileOpenCritical, filePendingCount, shouldAutoOpenCritical, fileNotes.length]);

  // Auto-open Critical & Risks or File Notes when actionable items appear dynamically on the active file
  useEffect(() => {
    if (shouldAutoOpenCritical && !prevShouldAutoOpenCriticalRef.current) {
      setCriticalOpen(true);
    }
    prevShouldAutoOpenCriticalRef.current = shouldAutoOpenCritical;
  }, [shouldAutoOpenCritical]);

  useEffect(() => {
    if (!isSkim && fileNotes.length > 0 && prevNotesCountRef.current === 0) {
      setNotesOpen(true);
    }
    prevNotesCountRef.current = fileNotes.length;
  }, [fileNotes.length, isSkim]);

  const displayedAssumptions = showAllClCritical
    ? sortedAllAssumptions
    : sortedFileAssumptions;
  const displayedBoundaries = showAllClCritical
    ? allCriticalBoundaries
    : fileCriticalBoundaries;
  const displayedPendingCount = showAllClCritical ? allClPendingCount : filePendingCount;
  const displayedHandledCount = showAllClCritical ? allClHandledCount : fileHandledCount;
  const hasDisplayedTodo = useMemo(
    () => displayedAssumptions.some((a) => a.status === 'flagged'),
    [displayedAssumptions]
  );
  const hasNonCriticalOrHandledDisplayed = useMemo(
    () => displayedAssumptions.some((r) => !isOpenCriticalRisk(r)),
    [displayedAssumptions]
  );
  const criticalSectionHeading = showAllClCritical
    ? hasNonCriticalOrHandledDisplayed
      ? 'Critical & Risks (All Files)'
      : 'Critical (All Files)'
    : hasNonCriticalOrHandledDisplayed
      ? 'Critical & Risks'
      : 'Critical';

  const relatedFiles = useMemo(
    () => (doc && activeFile ? findRelatedChangedFiles(doc, activeFile.id, 6) : []),
    [doc, activeFile]
  );

  const handleSubmitAiQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = aiQuestion.trim();
    if (!trimmed || !activeFile) return;
    const contextLabel = selectedLineNumber
      ? `${fileName}:${selectedLineNumber}`
      : fileName;
    const prompt = selectedLineNumber
      ? `In ${activeFile.path} around line ${selectedLineNumber}: ${trimmed}`
      : `In ${activeFile.path}: ${trimmed}`;
    onAskAboutCode(prompt, contextLabel);
    setAiQuestion('');
  };

  const quickPrompts = activeFile
    ? [
        {
          label: 'Explain changes',
          prompt: `Explain the diff in ${activeFile.path} (+${activeFile.additions} / -${activeFile.deletions}) concisely: what changed and why?`,
        },
        {
          label: 'Find edge cases',
          prompt: `Identify subtle edge cases, boundary conditions, or failure modes in the changes to ${activeFile.path}.`,
        },
        {
          label: 'Check risks',
          prompt: `Audit the changes in ${activeFile.path} for concurrency, state, lifetime, security, or regression risks.`,
        },
      ]
    : [];

  return (
    <section
      id={panelId}
      role={isDesktop ? undefined : 'tabpanel'}
      aria-labelledby={isDesktop ? undefined : tabId}
      aria-label={isDesktop ? 'Notes & Critical' : undefined}
      data-scroll-primary={mobilePane === 'inspector' ? 'true' : undefined}
      data-scroll-label="Notes & Critical"
      className={`${
        mobilePane === 'inspector' ? 'flex' : 'hidden'
      } ${showRightRail ? 'lg:flex' : 'lg:hidden'} flex-col min-h-0 bg-[var(--cc-bg-rail)] overflow-hidden`}
    >
      <div
        data-scroll-ignore="true"
        className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--cc-border-subtle)] cc-scroll-thin lg:cc-overscroll-contain pb-16 lg:pb-6"
      >
        {/* 1. File Overview + Ask AI Card */}
        {activeFile && (
          <div className="p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="cc-eyebrow flex items-center gap-1 text-[var(--cc-text-secondary)]">
                    <FileCode2 className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
                    <span className="truncate font-mono normal-case tracking-normal text-xs font-semibold text-[var(--cc-text-primary)]">
                      {fileName}
                    </span>
                  </span>
                  {activeFile.category && (
                    <span className="cc-meta-tag">
                      {FILE_CATEGORY_LABELS[activeFile.category] ?? activeFile.category}
                    </span>
                  )}
                  <span className="cc-meta-tag">
                    {FILE_STATUS_LABELS[activeFile.status] ?? activeFile.status}
                  </span>
                </div>
                {activeFile.summary && (
                  <p
                    className={`text-xs text-[var(--cc-text-secondary)] leading-relaxed ${
                      isSkim ? 'line-clamp-2' : ''
                    }`}
                  >
                    {renderInlineMarkdown(activeFile.summary, { glossary: false })}
                  </p>
                )}
              </div>

              {(canToggleFileReviewed && onToggleFileReviewed) || onToggleNeedsFollowUp ? (
                <div className="flex lg:hidden items-center gap-1 shrink-0">
                  {canToggleFileReviewed && onToggleFileReviewed && (
                    <button
                      type="button"
                      onClick={() => onToggleFileReviewed(activeFile.id)}
                      aria-pressed={activeFileReviewed}
                      className={`cc-touch-pill shrink-0 inline-flex lg:hidden items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                        activeFileReviewed
                          ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] font-semibold'
                          : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      <span>{activeFileReviewed ? 'Reviewed' : 'Mark Reviewed'}</span>
                    </button>
                  )}
                  {onToggleNeedsFollowUp && (
                    <button
                      type="button"
                      onClick={() => onToggleNeedsFollowUp(activeFile.id)}
                      aria-pressed={activeFileNeedsFollowUp}
                      className={`cc-touch-pill shrink-0 inline-flex lg:hidden items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                        activeFileNeedsFollowUp
                          ? 'border-[var(--cc-followup-border)] bg-[var(--cc-followup-soft)] text-[var(--cc-followup)] font-semibold'
                          : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
                      }`}
                    >
                      <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Follow-Up</span>
                    </button>
                  )}
                </div>
              ) : null}
            </div>

            {/* Compact Ask AI Card */}
            <div className="rounded-xl border border-[var(--cc-violet-border)] bg-[var(--cc-bg-surface)] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-xs font-semibold tracking-tight flex items-center gap-1.5 text-[var(--cc-violet)]">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Ask AI
                </span>
                <div className="flex items-center gap-1.5 min-w-0">
                  {aiProviderLabel && (
                    <span className="text-[10px] font-mono text-[var(--cc-text-muted)] truncate">
                      {aiProviderLabel}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setAiSuggestionsOpen((prev) => !prev)}
                    aria-expanded={aiSuggestionsOpen}
                    aria-controls="diff-inspector-ai-prompts"
                    className="cc-btn-ghost cc-touch-pill inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] shrink-0"
                  >
                    {aiSuggestionsOpen ? (
                      <ChevronDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>Prompts</span>
                  </button>
                </div>
              </div>

              <form onSubmit={handleSubmitAiQuestion} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  onFocus={() => {
                    if (!isSkim) setAiSuggestionsOpen(true);
                  }}
                  placeholder={`Ask AI about ${fileName}…`}
                  aria-label={`Ask AI about ${fileName}`}
                  className="cc-input flex-1 min-w-0 px-2.5 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={!aiQuestion.trim()}
                  aria-label="Ask AI"
                  className="cc-btn-ai cc-touch-pill shrink-0 inline-flex items-center justify-center p-1.5 disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>

              {aiSuggestionsOpen && (
                <div id="diff-inspector-ai-prompts" className="flex flex-wrap gap-1.5">
                  {quickPrompts.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => onAskAboutCode(chip.prompt, fileName)}
                      className="cc-touch-pill px-2 py-1 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-rail)] hover:border-[var(--cc-violet-border)] hover:bg-[var(--cc-violet-soft)] hover:text-[var(--cc-violet)] text-[11px] font-medium text-[var(--cc-text-secondary)] transition-colors"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. Critical & Risks Section (Collapsible Accordion) */}
        <div className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setCriticalOpen((prev) => !prev)}
              aria-expanded={criticalOpen}
              aria-controls="diff-inspector-section-critical"
              className="cc-eyebrow flex items-center gap-1.5 min-w-0 flex-wrap text-left hover:text-[var(--cc-text-primary)] transition-colors"
            >
              {criticalOpen ? (
                <ChevronDown
                  className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <ChevronRight
                  className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0"
                  aria-hidden="true"
                />
              )}
              {displayedPendingCount > 0 ? (
                hasDisplayedTodo ? (
                  <Flag
                    data-testid="diff-critical-header-icon"
                    data-tone="danger"
                    className="w-3.5 h-3.5 text-[var(--cc-danger)] shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <Clock
                    data-testid="diff-critical-header-icon"
                    data-tone="signal"
                    className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0"
                    aria-hidden="true"
                  />
                )
              ) : displayedHandledCount > 0 ? (
                <CheckCircle2
                  data-testid="diff-critical-header-icon"
                  data-tone="positive"
                  className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  data-testid="diff-critical-header-icon"
                  data-tone="neutral"
                  className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0"
                  aria-hidden="true"
                />
              )}
              <span className="truncate">{criticalSectionHeading}</span>
              {displayedPendingCount > 0 ? (
                <span
                  data-testid="diff-critical-open-badge"
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold leading-none tabular-nums shrink-0 border ${
                    hasDisplayedTodo
                      ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                      : 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]'
                  }`}
                >
                  {displayedPendingCount}
                </span>
              ) : displayedHandledCount === 0 ? (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold leading-none tabular-nums shrink-0 bg-[var(--cc-bg-surface)] border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)]">
                  0
                </span>
              ) : null}
              {displayedHandledCount > 0 && (
                <span
                  data-testid="diff-critical-handled-badge"
                  className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium leading-none tabular-nums shrink-0 bg-[var(--cc-positive-soft)]/70 border border-[var(--cc-positive-border)]/70 text-[var(--cc-positive)]"
                >
                  {displayedHandledCount} handled
                </span>
              )}
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              {allClTotalCount > 0 && allClTotalCount !== fileTotalCount && (
                <button
                  type="button"
                  onClick={() =>
                    setShowAllClCritical((prev) => {
                      const next = !prev;
                      if (next) setCriticalOpen(true);
                      return next;
                    })
                  }
                  className="text-[11px] font-medium text-[var(--cc-accent)] hover:underline"
                >
                  {showAllClCritical
                    ? 'This file'
                    : allClPendingCount > 0
                      ? `All Files (${allClPendingCount} open)`
                      : `All Files (${allClTotalCount})`}
                </button>
              )}
              {onOpenAuditRisks && (
                <button
                  type="button"
                  onClick={onOpenAuditRisks}
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] transition-colors"
                >
                  <span>All Risks</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {criticalOpen && (
            <div id="diff-inspector-section-critical">
              {displayedAssumptions.length === 0 && displayedBoundaries.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)]/50 px-3 py-3 text-xs text-[var(--cc-text-muted)] space-y-1.5">
                  <p>
                    {showAllClCritical
                      ? 'No high-severity or flagged risks recorded across all files.'
                      : `No critical risks or boundaries anchored to ${fileName}.`}
                  </p>
                  {!showAllClCritical && allClTotalCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAllClCritical(true)}
                      className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2 py-1 text-[11px]"
                    >
                      {allClPendingCount > 0 ? (
                        <>
                          {hasAllClTodo ? (
                            <Flag className="w-3 h-3 text-[var(--cc-danger)]" aria-hidden="true" />
                          ) : (
                            <Clock className="w-3 h-3 text-[var(--cc-signal)]" aria-hidden="true" />
                          )}
                          View All Files ({allClPendingCount} open)
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3 h-3 text-[var(--cc-positive)]" />
                          View All Files ({allClTotalCount})
                        </>
                      )}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {displayedAssumptions.map((risk) => {
                    const meta = getRiskStatusMeta(risk.status);
                    const StatusIcon =
                      meta.tone === 'danger' ? Flag : meta.tone === 'signal' ? Clock : CheckCircle2;
                    const cardToneClass =
                      meta.tone === 'danger'
                        ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] hover:border-[var(--cc-danger)]'
                        : meta.tone === 'signal'
                          ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] hover:border-[var(--cc-signal)]'
                          : 'border-[var(--cc-positive-border)] bg-[var(--cc-bg-surface)] hover:bg-[var(--cc-bg-elevated)] opacity-85 hover:opacity-100';
                    const statusPillClass =
                      meta.tone === 'danger'
                        ? 'border-[var(--cc-danger-border)] bg-[var(--cc-bg-surface)] text-[var(--cc-danger)]'
                        : meta.tone === 'signal'
                          ? 'border-[var(--cc-signal-border)] bg-[var(--cc-bg-surface)] text-[var(--cc-signal)]'
                          : 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]';
                    const statusTextClass =
                      meta.tone === 'danger'
                        ? 'text-[var(--cc-danger)]'
                        : meta.tone === 'signal'
                          ? 'text-[var(--cc-signal)]'
                          : 'text-[var(--cc-positive)]';

                    return (
                      <div key={risk.id} className="space-y-1">
                        <button
                          type="button"
                          data-risk-card="true"
                          data-risk-status={risk.status}
                          onClick={() => onSelectCriticalRisk(risk)}
                          className={`w-full text-left rounded-lg border p-2.5 space-y-1.5 transition-colors ${cardToneClass}`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                            <span className="inline-flex items-center gap-1.5 min-w-0 flex-wrap">
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] uppercase font-semibold leading-none ${statusPillClass}`}
                              >
                                <StatusIcon className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                <span>
                                  {risk.severity} · {meta.shortLabel}
                                </span>
                              </span>
                            </span>
                            {risk.anchor && (
                              <span className="text-[var(--cc-text-muted)] tabular-nums shrink-0 truncate max-w-[130px]">
                                {risk.anchor.label}
                              </span>
                            )}
                          </div>
                          {risk.anchor?.needsRecheck && (
                            <div
                              data-recheck-notice="true"
                              className="pt-1.5 border-t border-[var(--cc-signal-border)]/60 text-[11px] text-[var(--cc-text-secondary)] leading-snug flex items-start gap-1.5"
                            >
                              <AlertTriangle
                                className="w-3 h-3 text-[var(--cc-signal)] shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                              <span className="min-w-0">
                                <span className="font-semibold text-[var(--cc-signal)]">
                                  Outdated · Needs re-check:{' '}
                                </span>
                                {risk.anchor.recheckReason?.trim() || DEFAULT_RECHECK_REASON}
                              </span>
                            </div>
                          )}
                          <div className="text-xs text-[var(--cc-text-primary)] leading-snug">
                            {renderInlineMarkdown(risk.statement, { glossary: false })}
                          </div>
                          {meta.isPending && risk.guardOrMitigation && (
                            <div className="text-[11px] text-[var(--cc-text-secondary)] leading-snug line-clamp-1">
                              <span className={`font-semibold ${statusTextClass}`}>
                                {meta.mitigationHeading}:{' '}
                              </span>
                              {renderInlineMarkdown(risk.guardOrMitigation, { glossary: false })}
                            </div>
                          )}
                        </button>
                        {onUpdateRiskStatus && (
                          <div className="flex items-center justify-end gap-2 px-1">
                            {risk.status !== 'flagged' && (
                              <button
                                type="button"
                                onClick={() => onUpdateRiskStatus(risk.id, 'flagged')}
                                className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--cc-danger)] hover:underline"
                              >
                                <Flag className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>Flag TODO</span>
                              </button>
                            )}
                            {risk.status === 'flagged' && (
                              <button
                                type="button"
                                onClick={() => onUpdateRiskStatus(risk.id, 'unverified')}
                                className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--cc-signal)] hover:underline"
                              >
                                <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>Needs Check</span>
                              </button>
                            )}
                            {meta.isPending ? (
                              <button
                                type="button"
                                onClick={() => onUpdateRiskStatus(risk.id, 'verified')}
                                className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--cc-positive)] hover:underline"
                              >
                                <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>Mark Handled</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onUpdateRiskStatus(risk.id, 'unverified')}
                                className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:underline"
                              >
                                <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>Re-open Check</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {displayedBoundaries.map((boundary) => (
                    <button
                      key={boundary.id}
                      type="button"
                      onClick={() => onSelectBoundary(boundary)}
                      className="w-full text-left rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] hover:border-[var(--cc-signal)] p-2.5 space-y-1.5 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border border-[var(--cc-signal-border)] bg-[var(--cc-bg-surface)] text-[var(--cc-signal)] text-[10px] font-semibold uppercase leading-none">
                          <GitFork className="w-2.5 h-2.5 shrink-0" />
                          Boundary · {boundary.severity ?? 'high'}
                        </span>
                        <span className="text-[var(--cc-text-muted)] truncate max-w-[120px]">
                          {boundary.protocol}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-[var(--cc-text-primary)] leading-snug">
                        {boundary.from} → {boundary.to}
                      </div>
                      <div className="text-[11.5px] text-[var(--cc-text-secondary)] leading-snug">
                        {renderInlineMarkdown(boundary.riskNote, { glossary: false })}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 3. File Notes Section (Collapsible Accordion) */}
        <div className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setNotesOpen((prev) => !prev)}
              aria-expanded={notesOpen}
              aria-controls="diff-inspector-section-notes"
              className="cc-eyebrow flex items-center gap-1.5 min-w-0 text-left hover:text-[var(--cc-text-primary)] transition-colors"
            >
              {notesOpen ? (
                <ChevronDown
                  className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <ChevronRight
                  className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0"
                  aria-hidden="true"
                />
              )}
              <HelpCircle className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" aria-hidden="true" />
              <span className="truncate">Notes</span>
              <span className="px-1.5 py-0.5 rounded bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[10px] font-mono font-semibold text-[var(--cc-accent)] leading-none tabular-nums shrink-0">
                {fileNotes.length}
              </span>
            </button>

            {activeFile && (
              <button
                type="button"
                onClick={onAddNoteForActiveFile}
                className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2 py-1 text-[11px]"
              >
                <MessageSquarePlus className="w-3 h-3 text-[var(--cc-accent)] shrink-0" />
                <span>Add Note</span>
              </button>
            )}
          </div>

          {notesOpen && (
            <div id="diff-inspector-section-notes">
              {fileNotes.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)]/50 px-3 py-3 text-xs text-[var(--cc-text-muted)]">
                  No notes on {fileName} yet. Click any line or use{' '}
                  <span className="text-[var(--cc-text-secondary)] font-medium">Add Note</span> to
                  anchor a question or review note.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {fileNotes.map((qa) => (
                    <div
                      key={qa.id}
                      className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] overflow-hidden transition-colors hover:border-[var(--cc-border-default)]"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectNote(qa)}
                        className="w-full text-left p-2.5 space-y-1 hover:bg-[var(--cc-bg-elevated)] transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                          <span className="inline-flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span
                              className={`cc-meta-tag ${
                                qa.status === 'unanswered'
                                  ? 'text-[var(--cc-signal)] border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)]'
                                  : 'text-[var(--cc-positive)] border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)]'
                              }`}
                            >
                              {QA_STATUS_LABELS[qa.status] ?? qa.status}
                            </span>
                          </span>
                          {qa.anchor && (
                            <span className="text-[var(--cc-text-muted)] tabular-nums shrink-0 truncate max-w-[130px]">
                              {qa.anchor.label}
                            </span>
                          )}
                        </div>
                        {qa.anchor?.needsRecheck && (
                          <div
                            data-recheck-notice="true"
                            className="pt-1.5 border-t border-[var(--cc-signal-border)]/60 text-[11px] text-[var(--cc-text-secondary)] leading-snug flex items-start gap-1.5"
                          >
                            <AlertTriangle
                              className="w-3 h-3 text-[var(--cc-signal)] shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span className="min-w-0">
                              <span className="font-semibold text-[var(--cc-signal)]">
                                Outdated · Needs re-check:{' '}
                              </span>
                              {qa.anchor.recheckReason?.trim() || DEFAULT_RECHECK_REASON}
                            </span>
                          </div>
                        )}
                        <div className="text-xs font-medium text-[var(--cc-text-primary)] leading-snug">
                          {renderInlineMarkdown(qa.question, { glossary: false })}
                        </div>
                        {qa.answer && (
                          <div className="text-[11.5px] text-[var(--cc-text-secondary)] leading-snug line-clamp-2">
                            {renderInlineMarkdown(qa.answer, { glossary: false })}
                          </div>
                        )}
                      </button>
                      <div className="px-2.5 py-1 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]/50 flex items-center justify-between gap-2">
                        <span className="text-[10.5px] text-[var(--cc-text-muted)] truncate">
                          {qa.askedBy}
                        </span>
                        <button
                          type="button"
                          onClick={() => onJumpToQa(qa.id)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--cc-accent)] hover:underline shrink-0"
                        >
                          <span>Open in Q&amp;A</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4. Cross-File Related-Changes Indicator (Collapsible, collapsed by default) */}
        {relatedFiles.length > 0 && (
          <div data-testid="related-changed-files" className="p-3.5 space-y-2">
            <button
              type="button"
              onClick={() => setRelatedFilesOpen((prev) => !prev)}
              aria-expanded={relatedFilesOpen}
              aria-controls="diff-inspector-section-related-files"
              className="w-full flex items-center justify-between gap-2 text-left cc-eyebrow hover:text-[var(--cc-text-primary)] transition-colors"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                {relatedFilesOpen ? (
                  <ChevronDown
                    className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <ChevronRight
                    className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0"
                    aria-hidden="true"
                  />
                )}
                <Link2 className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" aria-hidden="true" />
                <span className="truncate">Related Changed Files</span>
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-surface)] border border-[var(--cc-border-subtle)] text-[10px] font-mono font-semibold text-[var(--cc-text-muted)] leading-none tabular-nums shrink-0">
                {relatedFiles.length}
              </span>
            </button>
            {relatedFilesOpen && (
              <div id="diff-inspector-section-related-files" className="flex flex-wrap gap-1.5">
                {relatedFiles.map((item) => {
                  const relShortName = shortName(item.file.path) || item.file.path;
                  const relationBadge = RELATED_FILE_BADGE_LABELS[item.relation] ?? item.label;
                  return (
                    <button
                      key={item.file.id}
                      type="button"
                      title={`${item.file.path} — ${relationBadge}`}
                      onClick={() => onSelectFileId?.(item.file.id)}
                      className="cc-touch-pill inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] hover:bg-[var(--cc-bg-elevated)] hover:border-[var(--cc-accent-border)] text-[11px] text-[var(--cc-text-primary)] transition-colors max-w-full"
                    >
                      <span className="font-mono font-medium truncate max-w-[140px]">
                        {relShortName}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] text-[9.5px] font-medium text-[var(--cc-text-secondary)] leading-none shrink-0">
                        {relationBadge}
                      </span>
                      <span className="font-mono text-[10px] tabular-nums shrink-0">
                        <span className="text-[var(--cc-positive)]">+{item.file.additions}</span>
                        <span className="text-[var(--cc-border-default)]">/</span>
                        <span className="text-[var(--cc-danger)]">-{item.file.deletions}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 5. Compact Related Concepts Chips (Collapsible, collapsed by default) */}
        {relatedConcepts.length > 0 && (
          <div className="p-3.5 space-y-2">
            <button
              type="button"
              onClick={() => setRelatedConceptsOpen((prev) => !prev)}
              aria-expanded={relatedConceptsOpen}
              aria-controls="diff-inspector-section-related-concepts"
              className="w-full flex items-center justify-between gap-2 text-left cc-eyebrow hover:text-[var(--cc-text-primary)] transition-colors"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                {relatedConceptsOpen ? (
                  <ChevronDown
                    className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <ChevronRight
                    className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0"
                    aria-hidden="true"
                  />
                )}
                <BookOpen className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" aria-hidden="true" />
                <span className="truncate">Related Concepts</span>
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-surface)] border border-[var(--cc-border-subtle)] text-[10px] font-mono font-semibold text-[var(--cc-text-muted)] leading-none tabular-nums shrink-0">
                {relatedConcepts.length}
              </span>
            </button>
            {relatedConceptsOpen && (
              <div id="diff-inspector-section-related-concepts" className="flex flex-wrap gap-1.5">
                {relatedConcepts.map((concept) => (
                  <button
                    key={concept.id}
                    type="button"
                    onClick={() => onPeekConcept(concept.id)}
                    className="cc-touch-pill inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] hover:bg-[var(--cc-bg-elevated)] hover:border-[var(--cc-border-default)] text-[11px] font-medium text-[var(--cc-text-primary)] transition-colors max-w-full"
                  >
                    <BookOpen className="w-3 h-3 text-[var(--cc-accent)] shrink-0" />
                    <span className="truncate">{concept.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
