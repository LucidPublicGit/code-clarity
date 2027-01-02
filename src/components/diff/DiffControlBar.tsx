import type { RefObject } from 'react';
import {
  ArrowRight,
  BugPlay,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
} from 'lucide-react';
import type { CodeFile } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { formatFileRiskCountLabel } from '@shared/reviewGuidance';
import { useReadingDepth } from '@/lib/readingDepth';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { FilePathLabel } from '../ScrollAffordance';
import {
  FileTriageControls,
  ViewportToolsCluster,
} from '../debugger/CodeViewportToolbar';
import type { UnifiedHunkHeader } from '../debugger/codeViewportHelpers';
import type { DiffDisplayMode, MobilePane } from '../debugger/types';

export type DiffSmartNextTarget =
  | {
      kind: 'critical';
      fileId: string;
      fileName: string;
      riskCount: number;
      hasTodo: boolean;
    }
  | {
      kind: 'recommended';
      fileId: string;
      fileName: string;
      estimatedMinutes: number;
    }
  | {
      kind: 'unreviewed';
      fileId: string;
      fileName: string;
    };

export interface DiffGuidedReviewSummary {
  totalCount: number;
  remainingMinutes: number;
  isRemainingOverBudget: boolean;
  activeStepOrder?: number;
  activeStepMinutes?: number;
  smartNext: DiffSmartNextTarget | null;
  allReviewed: boolean;
}

export interface DiffUnifiedViewportToolbarProps {
  activeFileReviewed: boolean;
  activeFileNeedsFollowUp?: boolean;
  needsFollowUpCount?: number;
  canToggleFileReviewed: boolean;
  diffMode: DiffDisplayMode;
  wrapLines: boolean;
  hunkCount: number;
  currentHunkIndex?: number | null;
  hunks?: UnifiedHunkHeader[];
  activeHunkHeaderIndex?: number | null;
  foldSplitUnchanged?: boolean;
  canFoldSplit?: boolean;
  searchOpen: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onToggleFileReviewed?: (fileId: string) => void;
  onToggleNeedsFollowUp?: (fileId: string) => void;
  onJumpHunk: (dir: -1 | 1) => void;
  onJumpToHunkHeader?: (hunk: UnifiedHunkHeader) => void;
  onToggleFoldSplit?: () => void;
  onSetDiffMode: (mode: DiffDisplayMode) => void;
  onToggleWrapLines: () => void;
  onSetSearchOpen: (updater: boolean | ((prev: boolean) => boolean)) => void;
}

export interface DiffControlBarProps {
  activeFile: CodeFile | null;
  activeFileIndex: number;
  fileCount: number;
  totalAdditions: number;
  totalDeletions: number;
  reviewedCount?: number;
  criticalCount: number;
  todoCount?: number;
  hasTodo?: boolean;
  activeFileCriticalCount: number;
  activeFileNotesCount: number;
  aiProviderLabel?: string;
  showLeftRail: boolean;
  showRightRail: boolean;
  mobilePane: MobilePane;
  guidedReview?: DiffGuidedReviewSummary | null;
  viewportToolbar?: DiffUnifiedViewportToolbarProps;
  onToggleLeftRail: () => void;
  onToggleRightRail: () => void;
  onSelectMobilePane: (pane: MobilePane) => void;
  onPrevFile: () => void;
  onNextFile: () => void;
  onSelectFile?: (fileId: string) => void;
  traceTarget?: { traceId: string; stepIndex: number; traceTitle?: string } | null;
  onStepInDebugger?: (traceId: string, stepIndex: number) => void;
  onFocusCritical: () => void;
  onAskAboutActiveFile: () => void;
}

export function DiffControlBar({
  activeFile,
  activeFileIndex,
  fileCount,
  totalAdditions,
  totalDeletions,
  reviewedCount,
  criticalCount,
  todoCount,
  hasTodo = false,
  activeFileCriticalCount,
  activeFileNotesCount,
  aiProviderLabel,
  showLeftRail,
  showRightRail,
  mobilePane,
  guidedReview,
  viewportToolbar,
  onToggleLeftRail,
  onToggleRightRail,
  onSelectMobilePane,
  onPrevFile,
  onNextFile,
  onSelectFile,
  traceTarget,
  onStepInDebugger,
  onFocusCritical,
  onAskAboutActiveFile,
}: DiffControlBarProps) {
  const [readingDepth] = useReadingDepth();
  const isSkim = readingDepth === 'skim';
  const activeFileName = activeFile ? shortName(activeFile.path) || activeFile.path : 'this file';
  const hasMatches = fileCount > 0;
  const isOutsideFilter = hasMatches && activeFileIndex < 0;
  const canPrev = hasMatches && (isOutsideFilter || activeFileIndex > 0);
  const canNext = hasMatches && (isOutsideFilter || activeFileIndex < fileCount - 1);
  const prevButtonLabel = isOutsideFilter
    ? 'Previous file (jump to last match)'
    : 'Previous file';
  const nextButtonLabel = isOutsideFilter
    ? 'Next file (jump to first match)'
    : 'Next file';
  const notesAndCriticalBadge = activeFileCriticalCount + activeFileNotesCount;

  return (
    <div
      data-testid="diff-control-bar"
      className="shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]"
    >
      {/* Unified Single-Row Desktop Diff Toolbar (file nav + triage + guided next + viewport controls) */}
      <div
        data-testid={viewportToolbar ? 'code-viewport-toolbar' : undefined}
        data-unified-diff-toolbar={viewportToolbar ? 'true' : undefined}
        className="px-2 sm:px-2.5 py-1 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-1.5 gap-y-1"
      >
        {/* Left: Rail toggle, Prev/Next File, Active Filename, File Triage, Guided Next CTA */}
        <div className="flex items-center gap-1.5 min-w-0 flex-1 flex-wrap lg:flex-nowrap">
          <ClarityTooltip
            label={
              showLeftRail
                ? 'Hide Files rail'
                : reviewedCount !== undefined
                  ? `Show Files rail (Reviewed ${reviewedCount}/${fileCount})`
                  : 'Show Files rail'
            }
          >
            <button
              type="button"
              onClick={onToggleLeftRail}
              aria-label={showLeftRail ? 'Hide Files rail' : 'Show Files rail'}
              aria-pressed={showLeftRail}
              className="hidden lg:inline-flex items-center justify-center cc-btn-ghost p-1 text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] shrink-0"
            >
              {showLeftRail ? (
                <PanelLeftClose className="w-3.5 h-3.5" />
              ) : (
                <PanelLeftOpen className="w-3.5 h-3.5" />
              )}
            </button>
          </ClarityTooltip>

          <div
            role="group"
            aria-label="File navigation"
            className="inline-flex items-center rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] shrink-0"
          >
            <ClarityTooltip label={prevButtonLabel} shortcut="[">
              <button
                type="button"
                aria-label={prevButtonLabel}
                onClick={onPrevFile}
                disabled={!canPrev}
                className="cc-touch-pill min-h-[24px] min-w-[24px] rounded-l-[5px] inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)] disabled:opacity-35 transition-colors focus-visible:relative focus-visible:z-10"
              >
                <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden 2xl:inline">Prev</span>
              </button>
            </ClarityTooltip>

            <span
              title={
                !hasMatches
                  ? 'No files match the current filter'
                  : isOutsideFilter
                    ? `Current file is outside the active filter (${fileCount} ${fileCount === 1 ? 'match' : 'matches'})`
                    : undefined
              }
              className="px-1.5 py-0.5 text-[11px] font-mono text-[var(--cc-text-muted)] border-x border-[var(--cc-border-subtle)] tabular-nums leading-tight whitespace-nowrap"
            >
              {!hasMatches ? (
                <span>No matches</span>
              ) : isOutsideFilter ? (
                <>
                  <span className="hidden sm:inline">Outside filter · </span>
                  <span className="sm:hidden">Out · </span>
                  <span className="text-[var(--cc-text-primary)] font-semibold">{fileCount}</span>
                  <span className="hidden sm:inline">
                    {' '}
                    {fileCount === 1 ? 'match' : 'matches'}
                  </span>
                </>
              ) : (
                <>
                  <span className="hidden sm:inline">File </span>
                  <span className="text-[var(--cc-text-primary)] font-semibold">
                    {activeFileIndex + 1}
                  </span>
                  <span className="hidden sm:inline"> of </span>
                  <span className="sm:hidden">/</span>
                  {fileCount}
                </>
              )}
            </span>

            <ClarityTooltip label={nextButtonLabel} shortcut="]">
              <button
                type="button"
                aria-label={nextButtonLabel}
                onClick={onNextFile}
                disabled={!canNext}
                className="cc-touch-pill min-h-[24px] min-w-[24px] rounded-r-[5px] inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)] disabled:opacity-35 transition-colors focus-visible:relative focus-visible:z-10"
              >
                <span className="hidden 2xl:inline">Next</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </ClarityTooltip>
          </div>

          {viewportToolbar && activeFile && (
            <div
              data-testid="diff-toolbar-file-cluster"
              className={`${
                mobilePane === 'code' ? 'inline-flex' : 'hidden lg:inline-flex'
              } items-center gap-1.5 min-w-0`}
            >
              <div className="min-w-0 flex-1 max-w-[180px] lg:max-w-[168px] xl:max-w-[220px] 2xl:max-w-[280px]">
                <FilePathLabel
                  path={activeFile.path}
                  className="text-[11.5px]"
                  nameClassName="text-[var(--cc-text-primary)] font-semibold"
                />
              </div>
              <FileTriageControls
                activeFile={activeFile}
                activeFileReviewed={viewportToolbar.activeFileReviewed}
                activeFileNeedsFollowUp={viewportToolbar.activeFileNeedsFollowUp}
                needsFollowUpCount={viewportToolbar.needsFollowUpCount}
                canToggleFileReviewed={viewportToolbar.canToggleFileReviewed}
                onToggleFileReviewed={viewportToolbar.onToggleFileReviewed}
                onToggleNeedsFollowUp={viewportToolbar.onToggleNeedsFollowUp}
                compactLabels={true}
                showShortcuts={true}
              />
            </div>
          )}

          {/* Integrated Guided Review Cluster: single smart progression CTA + compact time remaining */}
          {guidedReview && guidedReview.totalCount > 0 && (
            <div
              data-testid="diff-guided-review-bar"
              aria-label="Guided review reading path"
              className="inline-flex items-center gap-1 min-w-0 shrink-0"
            >
              {guidedReview.smartNext?.kind === 'critical' ? (
                <ClarityTooltip
                  label={`Jump to ${guidedReview.smartNext.hasTodo ? 'TODO' : 'open risk'} file (${guidedReview.smartNext.fileName})`}
                >
                  <button
                    type="button"
                    data-testid="diff-next-critical-btn"
                    data-critical-tone={guidedReview.smartNext.hasTodo ? 'danger' : 'signal'}
                    aria-label={`Jump to critical file ${guidedReview.smartNext.fileName} (${guidedReview.smartNext.riskCount} ${guidedReview.smartNext.hasTodo ? 'TODO' : 'open'})`}
                    onClick={() => onSelectFile?.(guidedReview.smartNext!.fileId)}
                    className={`cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border hover:brightness-105 text-[11px] font-semibold transition-all shrink-0 whitespace-nowrap ${
                      guidedReview.smartNext.hasTodo
                        ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)]'
                        : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                    }`}
                  >
                    {guidedReview.smartNext.hasTodo ? (
                      <Flag className="w-3 h-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {guidedReview.smartNext.hasTodo ? 'Next TODO File' : 'Next Open Risk File'}
                    </span>
                    <span className="hidden 2xl:inline font-mono text-[10.5px] truncate max-w-[116px] opacity-90">
                      {guidedReview.smartNext.fileName}
                    </span>
                    <span className="font-mono text-[10px] px-1 py-0.5 rounded bg-[var(--cc-bg-canvas)]/40 leading-none tabular-nums">
                      {guidedReview.smartNext.riskCount}
                    </span>
                    <ArrowRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </button>
                </ClarityTooltip>
              ) : guidedReview.smartNext?.kind === 'recommended' ? (
                <ClarityTooltip
                  label={`Jump to next recommended file (${guidedReview.smartNext.fileName}, ~${guidedReview.smartNext.estimatedMinutes}m)`}
                >
                  <button
                    type="button"
                    data-testid="diff-next-recommended-btn"
                    onClick={() => onSelectFile?.(guidedReview.smartNext!.fileId)}
                    className="cc-btn-secondary cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] shrink-0 whitespace-nowrap"
                  >
                    <span>Next Recommended</span>
                    <span className="hidden 2xl:inline font-mono text-[10.5px] truncate max-w-[116px] text-[var(--cc-text-primary)]">
                      {guidedReview.smartNext.fileName}
                    </span>
                    <ArrowRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </button>
                </ClarityTooltip>
              ) : guidedReview.smartNext?.kind === 'unreviewed' ? (
                <ClarityTooltip
                  label={`Jump to next unreviewed file (${guidedReview.smartNext.fileName})`}
                >
                  <button
                    type="button"
                    data-testid="diff-next-unreviewed-btn"
                    onClick={() => onSelectFile?.(guidedReview.smartNext!.fileId)}
                    className="cc-btn-secondary cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] shrink-0 whitespace-nowrap"
                  >
                    <span>Next Unreviewed</span>
                    <ArrowRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </button>
                </ClarityTooltip>
              ) : guidedReview.allReviewed ? (
                <span
                  data-testid="diff-all-reviewed-badge"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] text-[11px] font-semibold shrink-0 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>All reviewed</span>
                </span>
              ) : null}

              {!isSkim && (
                <span
                  title={
                    guidedReview.activeStepOrder
                      ? `Step ${guidedReview.activeStepOrder} of ${guidedReview.totalCount}${
                          guidedReview.activeStepMinutes
                            ? ` (~${guidedReview.activeStepMinutes}m this file)`
                            : ''
                        } · ~${guidedReview.remainingMinutes} min remaining`
                      : `~${guidedReview.remainingMinutes} min remaining`
                  }
                  className="hidden 2xl:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] font-mono text-[10.5px] text-[var(--cc-text-muted)] tabular-nums shrink-0 whitespace-nowrap"
                >
                  <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>~{guidedReview.remainingMinutes} min left</span>
                </span>
              )}

              {!isSkim && guidedReview.isRemainingOverBudget && (
                <span
                  title="Remaining review exceeds the ~60 minute cognitive focus budget — consider splitting into multiple sessions"
                  className="hidden 2xl:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-mono text-[10px] font-semibold leading-none tabular-nums shrink-0"
                >
                  &gt;60m
                </span>
              )}
            </div>
          )}

          {reviewedCount !== undefined && !showLeftRail && (
            <span className="hidden 2xl:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] font-mono text-[10.5px] tabular-nums shrink-0 whitespace-nowrap">
              <span className="text-[var(--cc-text-muted)]">Reviewed</span>
              <span
                className={
                  reviewedCount === fileCount && fileCount > 0
                    ? 'text-[var(--cc-positive)] font-semibold'
                    : 'text-[var(--cc-text-primary)] font-semibold'
                }
              >
                {reviewedCount}/{fileCount}
              </span>
            </span>
          )}
        </div>

        {/* Right: Viewport Tools (Find, Hunks, Wrap, Full/Diff/Split), Critical badge, Step in Debugger, Ask AI, Right-rail toggle */}
        <div className="flex items-center gap-1 shrink-0 flex-wrap sm:flex-nowrap">
          {viewportToolbar && (
            <ViewportToolsCluster
              activeFile={activeFile}
              diffMode={viewportToolbar.diffMode}
              wrapLines={viewportToolbar.wrapLines}
              hideDebuggerControls={true}
              hunkCount={viewportToolbar.hunkCount}
              currentHunkIndex={viewportToolbar.currentHunkIndex}
              hunks={viewportToolbar.hunks}
              activeHunkHeaderIndex={viewportToolbar.activeHunkHeaderIndex}
              onJumpToHunkHeader={viewportToolbar.onJumpToHunkHeader}
              foldSplitUnchanged={viewportToolbar.foldSplitUnchanged}
              canFoldSplit={viewportToolbar.canFoldSplit}
              onToggleFoldSplit={viewportToolbar.onToggleFoldSplit}
              searchOpen={viewportToolbar.searchOpen}
              searchInputRef={viewportToolbar.searchInputRef}
              onJumpHunk={viewportToolbar.onJumpHunk}
              onSetDiffMode={viewportToolbar.onSetDiffMode}
              onToggleWrapLines={viewportToolbar.onToggleWrapLines}
              onSetSearchOpen={viewportToolbar.onSetSearchOpen}
              compactLabels={true}
              hiddenOnMobile={mobilePane !== 'code'}
            />
          )}

          {criticalCount > 0 && guidedReview?.smartNext?.kind !== 'critical' && (() => {
            const effectiveTodoCount =
              typeof todoCount === 'number' ? todoCount : hasTodo ? criticalCount : 0;
            const effectiveHasTodo = effectiveTodoCount > 0 || hasTodo;
            const riskLabel = formatFileRiskCountLabel(criticalCount, effectiveTodoCount);
            return (
              <ClarityTooltip
                label={
                  activeFileCriticalCount > 0
                    ? `${activeFileCriticalCount} critical in ${activeFileName} (${riskLabel} across all files)`
                    : `${riskLabel} across all files`
                }
              >
                <button
                  type="button"
                  data-critical-tone={effectiveHasTodo ? 'danger' : 'signal'}
                  onClick={onFocusCritical}
                  className={`cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-semibold hover:brightness-105 transition-all whitespace-nowrap ${
                    effectiveHasTodo
                      ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)]'
                      : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                  }`}
                >
                  {effectiveHasTodo ? (
                    <Flag className="w-3 h-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                  )}
                  <span className="font-mono tabular-nums">{riskLabel}</span>
                </button>
              </ClarityTooltip>
            );
          })()}

          {traceTarget && onStepInDebugger && (
            <ClarityTooltip
              label={`Step through ${activeFileName} in Debugger${
                traceTarget.traceTitle
                  ? ` (${traceTarget.traceTitle}, Step ${traceTarget.stepIndex + 1})`
                  : ` (Step ${traceTarget.stepIndex + 1})`
              }`}
            >
              <button
                type="button"
                onClick={() => onStepInDebugger(traceTarget.traceId, traceTarget.stepIndex)}
                aria-label="Step in Debugger"
                className="cc-btn-ghost cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center justify-center gap-1 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap"
              >
                <BugPlay className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
                <span className="hidden 2xl:inline">Step in Debugger</span>
              </button>
            </ClarityTooltip>
          )}

          {activeFile && (
            <ClarityTooltip
              label={`Ask AI about ${activeFileName}${aiProviderLabel ? ` (${aiProviderLabel})` : ''}`}
            >
              <button
                type="button"
                onClick={onAskAboutActiveFile}
                className={`cc-btn-ai cc-touch-pill min-h-[24px] ${
                  mobilePane === 'inspector'
                    ? 'hidden'
                    : showRightRail
                      ? 'inline-flex lg:hidden'
                      : 'inline-flex'
                } items-center gap-1 px-2 py-0.5 text-[11px] whitespace-nowrap`}
              >
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>Ask AI</span>
              </button>
            </ClarityTooltip>
          )}

          <ClarityTooltip
            label={showRightRail ? 'Hide Notes & Critical rail' : 'Show Notes & Critical rail'}
          >
            <button
              type="button"
              onClick={onToggleRightRail}
              aria-label={
                showRightRail ? 'Hide Notes & Critical rail' : 'Show Notes & Critical rail'
              }
              aria-pressed={showRightRail}
              className="hidden lg:inline-flex items-center justify-center cc-btn-ghost p-1 text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]"
            >
              {showRightRail ? (
                <PanelRightClose className="w-3.5 h-3.5" />
              ) : (
                <PanelRightOpen className="w-3.5 h-3.5" />
              )}
            </button>
          </ClarityTooltip>
        </div>
      </div>

      {/* Ultra-Compact Mobile (< lg) 3-Tab Switcher: Files | Diff | Notes */}
      <div className="lg:hidden border-t border-[var(--cc-border-subtle)] px-2 py-1 flex items-center justify-between gap-2 bg-[var(--cc-bg-rail)]">
        <div
          role="tablist"
          aria-label="Diff browser panes"
          className="inline-flex items-center gap-0.5 bg-[var(--cc-bg-canvas)] p-0.5 rounded-md border border-[var(--cc-border-subtle)]"
        >
          {(
            [
              ['files', 'Files', String(fileCount)],
              ['code', 'Diff', undefined],
              [
                'inspector',
                'Notes',
                notesAndCriticalBadge > 0 ? String(notesAndCriticalBadge) : undefined,
              ],
            ] as const
          ).map(([paneId, label, badge], idx, arr) => {
            const active = mobilePane === paneId;
            return (
              <button
                key={paneId}
                id={`diff-pane-tab-${paneId}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`diff-pane-${paneId}`}
                tabIndex={active ? 0 : -1}
                onClick={() => onSelectMobilePane(paneId)}
                onKeyDown={(e) => {
                  let nextIdx = idx;
                  if (e.key === 'ArrowRight') nextIdx = (idx + 1) % arr.length;
                  else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + arr.length) % arr.length;
                  else if (e.key === 'Home') nextIdx = 0;
                  else if (e.key === 'End') nextIdx = arr.length - 1;
                  else return;
                  e.preventDefault();
                  const nextPane = arr[nextIdx][0];
                  onSelectMobilePane(nextPane);
                  document.getElementById(`diff-pane-tab-${nextPane}`)?.focus();
                }}
                className={`cc-touch-pill min-h-[26px] inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] border border-[var(--cc-accent-border)] font-semibold'
                    : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <span>{label}</span>
                {badge && (
                  <span className="text-[10px] font-mono px-1 py-0.5 rounded bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] leading-none tabular-nums">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <span className="text-[10.5px] font-mono tabular-nums text-[var(--cc-text-muted)] shrink-0">
          <span className="text-[var(--cc-positive)]">+{totalAdditions}</span>
          <span className="mx-0.5">/</span>
          <span className="text-[var(--cc-danger)]">-{totalDeletions}</span>
        </span>
      </div>
    </div>
  );
}
