import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Columns2,
  Crosshair,
  Eye,
  Filter,
  Flag,
  Focus,
  FoldVertical,
  GitCompare,
  Lightbulb,
  Search,
  UnfoldVertical,
  WrapText,
  X,
} from 'lucide-react';
import type { CodeFile, TraceStep } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { renderInlineMarkdown } from '@/lib/markdown';
import { formatShortcut } from '@/lib/workspaceShell';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { FilePathLabel } from '../ScrollAffordance';
import {
  formatHunkRiskAriaLabel,
  formatHunkRiskLabel,
  type UnifiedHunkHeader,
} from './codeViewportHelpers';
import {
  DEFAULT_RECHECK_REASON,
  formatPinpointDirectionHint,
  type DiffDisplayMode,
  type FocusedLineState,
  type MobilePane,
  type PinpointChallengeState,
} from './types';

export interface FileTriageControlsProps {
  activeFile: CodeFile;
  activeFileReviewed: boolean;
  activeFileNeedsFollowUp?: boolean;
  needsFollowUpCount?: number;
  canToggleFileReviewed: boolean;
  onToggleFileReviewed?: (fileId: string) => void;
  onToggleNeedsFollowUp?: (fileId: string) => void;
  compactLabels?: boolean;
  showShortcuts?: boolean;
}

export function FileTriageControls({
  activeFile,
  activeFileReviewed,
  activeFileNeedsFollowUp = false,
  needsFollowUpCount,
  canToggleFileReviewed,
  onToggleFileReviewed,
  onToggleNeedsFollowUp,
  compactLabels = false,
  showShortcuts = false,
}: FileTriageControlsProps) {
  if (!((canToggleFileReviewed && onToggleFileReviewed) || onToggleNeedsFollowUp)) {
    return null;
  }
  const activeFileName = shortName(activeFile.path) || activeFile.path;

  return (
    <div
      role="group"
      aria-label="File review status"
      data-testid="file-triage-controls"
      className="inline-flex items-center gap-1 shrink-0"
    >
      {canToggleFileReviewed && onToggleFileReviewed && (
        <ClarityTooltip
          label={
            activeFileReviewed
              ? `Mark ${activeFileName} as unreviewed`
              : `Mark ${activeFileName} as reviewed`
          }
          shortcut={showShortcuts ? 'V' : undefined}
        >
          <button
            type="button"
            onClick={() => onToggleFileReviewed(activeFile.id)}
            aria-label={activeFileReviewed ? 'Reviewed' : 'Mark Reviewed'}
            aria-pressed={activeFileReviewed}
            className={`cc-touch-pill min-h-[24px] min-w-[24px] shrink-0 inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-md border transition-colors leading-tight whitespace-nowrap ${
              activeFileReviewed
                ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] font-semibold'
                : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
            }`}
          >
            <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
            {compactLabels ? (
              <>
                <span className="hidden 2xl:inline">
                  {activeFileReviewed ? 'Reviewed' : 'Mark Reviewed'}
                </span>
                <span className="hidden sm:inline 2xl:hidden">
                  {activeFileReviewed ? 'Reviewed' : 'Review'}
                </span>
                <span className="sm:hidden">{activeFileReviewed ? 'Done' : 'Mark'}</span>
              </>
            ) : (
              <>
                <span className="hidden sm:inline">
                  {activeFileReviewed ? 'Reviewed' : 'Mark Reviewed'}
                </span>
                <span className="sm:hidden">{activeFileReviewed ? 'Done' : 'Mark'}</span>
              </>
            )}
          </button>
        </ClarityTooltip>
      )}
      {onToggleNeedsFollowUp && (
        <ClarityTooltip
          label={
            activeFileNeedsFollowUp
              ? `Clear Needs Follow-Up flag on ${activeFileName}${
                  needsFollowUpCount ? ` (${needsFollowUpCount} across all files)` : ''
                }`
              : `Flag ${activeFileName} as Needs Follow-Up${
                  needsFollowUpCount ? ` (${needsFollowUpCount} across all files)` : ''
                }`
          }
          shortcut={showShortcuts ? 'F' : undefined}
        >
          <button
            type="button"
            aria-label="Needs Follow-Up"
            aria-pressed={activeFileNeedsFollowUp}
            onClick={() => onToggleNeedsFollowUp(activeFile.id)}
            className={`cc-touch-pill min-h-[24px] min-w-[24px] shrink-0 inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-md border transition-colors leading-tight whitespace-nowrap ${
              activeFileNeedsFollowUp
                ? 'border-[var(--cc-followup-border)] bg-[var(--cc-followup-soft)] text-[var(--cc-followup)] font-semibold'
                : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-followup-border)]'
            }`}
          >
            <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">
              <span className={compactLabels ? 'hidden 2xl:inline' : 'hidden xl:inline'}>
                Needs{' '}
              </span>
              Follow-Up
            </span>
          </button>
        </ClarityTooltip>
      )}
    </div>
  );
}

export interface ViewportToolsClusterProps {
  activeFile: CodeFile | null;
  diffMode: DiffDisplayMode;
  wrapLines: boolean;
  spotlightEnabled?: boolean;
  hideDebuggerControls?: boolean;
  isPinpointPicking?: boolean;
  hunkCount: number;
  currentHunkIndex?: number | null;
  hunks?: UnifiedHunkHeader[];
  activeHunkHeaderIndex?: number | null;
  onJumpToHunkHeader?: (hunk: UnifiedHunkHeader) => void;
  foldSplitUnchanged?: boolean;
  canFoldSplit?: boolean;
  onToggleFoldSplit?: () => void;
  searchOpen: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onJumpHunk: (dir: -1 | 1) => void;
  onSetDiffMode: (mode: DiffDisplayMode) => void;
  onToggleWrapLines: () => void;
  onToggleSpotlight?: () => void;
  onSetSearchOpen: (updater: boolean | ((prev: boolean) => boolean)) => void;
  compactLabels?: boolean;
  hiddenOnMobile?: boolean;
}

export function ViewportToolsCluster({
  activeFile,
  diffMode,
  wrapLines,
  spotlightEnabled = false,
  hideDebuggerControls = false,
  isPinpointPicking = false,
  hunkCount,
  currentHunkIndex = null,
  hunks = [],
  activeHunkHeaderIndex = null,
  onJumpToHunkHeader,
  foldSplitUnchanged = false,
  canFoldSplit = false,
  onToggleFoldSplit,
  searchOpen,
  searchInputRef,
  onJumpHunk,
  onSetDiffMode,
  onToggleWrapLines,
  onToggleSpotlight,
  onSetSearchOpen,
  compactLabels = false,
  hiddenOnMobile = false,
}: ViewportToolsClusterProps) {
  const [hunkMenuOpen, setHunkMenuOpen] = useState(false);
  const hunkMenuContainerRef = useRef<HTMLDivElement | null>(null);
  const hunkTriggerRef = useRef<HTMLButtonElement | null>(null);
  const hunkPopoverRef = useRef<HTMLDivElement | null>(null);
  const hunkFocusFirstOnOpenRef = useRef(false);
  const hunkMenuId = useId();

  const canOpenHunkMenu = Boolean(hunks.length > 0 && onJumpToHunkHeader && !isPinpointPicking);

  useEffect(() => {
    setHunkMenuOpen(false);
  }, [activeFile?.id, isPinpointPicking, hunks.length]);

  useEffect(() => {
    if (!hunkMenuOpen) return;

    const focusFirst = hunkFocusFirstOnOpenRef.current;
    hunkFocusFirstOnOpenRef.current = false;
    const rafId = requestAnimationFrame(() => {
      const popover = hunkPopoverRef.current;
      if (!popover) return;
      const target = focusFirst
        ? popover.querySelector<HTMLButtonElement>('button[data-hunk-item="true"]')
        : popover.querySelector<HTMLButtonElement>(
            'button[data-hunk-item="true"][aria-pressed="true"]'
          ) ?? popover.querySelector<HTMLButtonElement>('button[data-hunk-item="true"]');
      target?.focus();
    });

    const onPointerDown = (e: MouseEvent | PointerEvent) => {
      if (
        hunkMenuContainerRef.current &&
        !hunkMenuContainerRef.current.contains(e.target as Node)
      ) {
        setHunkMenuOpen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setHunkMenuOpen(false);
        hunkTriggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [hunkMenuOpen]);

  const hunkCounterLabel =
    currentHunkIndex !== null
      ? `${currentHunkIndex} / ${hunkCount} hunk${hunkCount === 1 ? '' : 's'}`
      : `${hunkCount} hunk${hunkCount === 1 ? '' : 's'}`;

  const viewModeOptions = hideDebuggerControls
    ? ([
        ['full', 'Full', 'Full file with inline diff'],
        ['diff', 'Diff', 'Changed hunks only (unified diff)'],
        ['split', 'Split', 'Side-by-side split diff'],
      ] as const)
    : ([
        ['full', 'Full', 'Full file with execution trace'],
        ['diff', 'Diff', 'Changed hunks only'],
      ] as const);

  return (
    <div
      className={`shrink-0 ${hiddenOnMobile ? 'hidden lg:flex' : 'flex'} flex-wrap sm:flex-nowrap items-center gap-1`}
    >
      {/* Search & Hunk Navigation */}
      <ClarityTooltip label="Find in file" shortcut={`${formatShortcut('⌘F')} or /`}>
        <button
          type="button"
          onClick={() => {
            onSetSearchOpen((prev) => {
              const next = !prev;
              if (next) {
                requestAnimationFrame(() => {
                  searchInputRef.current?.focus();
                  searchInputRef.current?.select();
                });
              }
              return next;
            });
          }}
          aria-label="Find in file"
          aria-pressed={searchOpen}
          className={`cc-touch-pill min-h-[24px] min-w-[24px] shrink-0 inline-flex items-center justify-center gap-1 text-[11px] px-1.5 py-0.5 rounded-md border transition-colors leading-tight ${
            searchOpen
              ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
              : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)]'
          }`}
        >
          <Search className="w-3 h-3 shrink-0" />
          <span className="hidden 2xl:inline">Find</span>
        </button>
      </ClarityTooltip>

      {hunkCount > 0 && (
        <div
          ref={hunkMenuContainerRef}
          className="relative inline-flex items-center rounded-md border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)]"
        >
          <ClarityTooltip label="Previous diff hunk" shortcut="Alt+↑">
            <button
              type="button"
              onClick={() => onJumpHunk(-1)}
              aria-label="Previous diff hunk"
              className="cc-touch-pill min-h-[24px] min-w-[24px] rounded-l-[5px] px-1.5 py-0.5 text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] inline-flex items-center justify-center focus-visible:relative focus-visible:z-10"
            >
              <ChevronUp className="w-3 h-3" />
            </button>
          </ClarityTooltip>
          {canOpenHunkMenu ? (
            <ClarityTooltip label="Jump to diff hunk or symbol">
              <button
                ref={hunkTriggerRef}
                type="button"
                data-hunk-counter="true"
                aria-haspopup="true"
                aria-expanded={hunkMenuOpen}
                aria-controls={hunkMenuOpen ? hunkMenuId : undefined}
                aria-label={`${hunkCounterLabel} — browse hunks and symbols`}
                onClick={() => setHunkMenuOpen((prev) => !prev)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowDown') return;
                  e.preventDefault();
                  if (!hunkMenuOpen) {
                    hunkFocusFirstOnOpenRef.current = true;
                    setHunkMenuOpen(true);
                  } else {
                    hunkPopoverRef.current
                      ?.querySelector<HTMLButtonElement>('button[data-hunk-item="true"]')
                      ?.focus();
                  }
                }}
                className={`cc-touch-pill min-h-[24px] px-1.5 py-0.5 text-[10.5px] font-mono border-x border-[var(--cc-border-subtle)] tabular-nums leading-tight inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap focus-visible:relative focus-visible:z-10 ${
                  hunkMenuOpen
                    ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                    : 'text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <span>{hunkCounterLabel}</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`w-2.5 h-2.5 shrink-0 opacity-75 transition-transform ${
                    hunkMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </ClarityTooltip>
          ) : (
            <span
              data-hunk-counter="true"
              className="px-1.5 text-[10.5px] font-mono text-[var(--cc-text-muted)] border-x border-[var(--cc-border-subtle)] tabular-nums leading-tight whitespace-nowrap"
            >
              {hunkCounterLabel}
            </span>
          )}
          <ClarityTooltip label="Next diff hunk" shortcut="Alt+↓">
            <button
              type="button"
              onClick={() => onJumpHunk(1)}
              aria-label="Next diff hunk"
              className="cc-touch-pill min-h-[24px] min-w-[24px] rounded-r-[5px] px-1.5 py-0.5 text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] inline-flex items-center justify-center focus-visible:relative focus-visible:z-10"
            >
              <ChevronDown className="w-3 h-3" />
            </button>
          </ClarityTooltip>

          {hunkMenuOpen && canOpenHunkMenu && (
            <div
              ref={hunkPopoverRef}
              id={hunkMenuId}
              role="region"
              aria-label="Diff hunks and symbols"
              data-testid="hunk-jump-popover"
              onBlur={(e) => {
                const nextTarget = e.relatedTarget as Node | null;
                if (!nextTarget || !hunkMenuContainerRef.current?.contains(nextTarget)) {
                  setHunkMenuOpen(false);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Tab') {
                  setHunkMenuOpen(false);
                  return;
                }
                if (
                  e.key !== 'ArrowDown' &&
                  e.key !== 'ArrowUp' &&
                  e.key !== 'Home' &&
                  e.key !== 'End'
                ) {
                  return;
                }
                const buttons = Array.from(
                  e.currentTarget.querySelectorAll<HTMLButtonElement>(
                    'button[data-hunk-item="true"]'
                  )
                );
                if (buttons.length === 0) return;
                const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
                e.preventDefault();
                if (e.key === 'Home') {
                  buttons[0]?.focus();
                  return;
                }
                if (e.key === 'End') {
                  buttons[buttons.length - 1]?.focus();
                  return;
                }
                if (idx === -1) {
                  buttons[0]?.focus();
                  return;
                }
                const nextIdx =
                  e.key === 'ArrowDown'
                    ? (idx + 1) % buttons.length
                    : (idx - 1 + buttons.length) % buttons.length;
                buttons[nextIdx]?.focus();
              }}
              className="cc-animate-fade absolute right-0 top-full mt-1 z-40 w-[min(22rem,calc(100vw-1.5rem))] max-h-[min(60dvh,22rem)] overflow-y-auto rounded-lg border border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)] shadow-xl p-1.5"
            >
              <div className="flex items-center justify-between gap-2 px-2 py-1 mb-1 border-b border-[var(--cc-border-subtle)]">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--cc-text-muted)]">
                  Hunks &amp; Symbols
                </span>
                <span className="text-[10px] font-mono text-[var(--cc-text-muted)] tabular-nums">
                  Alt+↑/↓ · Esc
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                {hunks.map((hunk) => {
                  const isActive = activeHunkHeaderIndex === hunk.hunkIndex;
                  const label = hunk.symbolContext ?? `Hunk ${hunk.hunkIndex + 1}`;
                  const rangeLabel =
                    hunk.startLine === hunk.endLine
                      ? `L${hunk.startLine}`
                      : `L${hunk.startLine}–L${hunk.endLine}`;
                  const ariaLabel = `Jump to hunk ${hunk.hunkIndex + 1}: ${label}, L${hunk.startLine}-L${hunk.endLine}, +${hunk.additions}/-${hunk.deletions}${
                    hunk.riskCount > 0
                      ? `, ${formatHunkRiskAriaLabel(hunk.riskCount, hunk.todoRiskCount)}`
                      : ''
                  }${
                    hunk.noteCount > 0
                      ? `, ${hunk.noteCount} ${hunk.noteCount === 1 ? 'note' : 'notes'}`
                      : ''
                  }`;

                  return (
                    <button
                      key={`hunk-popover-${hunk.hunkIndex}-${hunk.startLine}`}
                      type="button"
                      data-hunk-item="true"
                      aria-pressed={isActive}
                      aria-label={ariaLabel}
                      onClick={() => {
                        onJumpToHunkHeader?.(hunk);
                        setHunkMenuOpen(false);
                        requestAnimationFrame(() => hunkTriggerRef.current?.focus());
                      }}
                      className={`w-full min-h-[30px] text-left rounded-md px-2 py-1.5 border transition-colors cursor-pointer flex items-center justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)] ${
                        isActive
                          ? 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-text-primary)] font-semibold'
                          : 'bg-transparent border-transparent text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-1.5">
                        <span className="font-mono text-[11px] truncate">{label}</span>
                        <span className="font-mono text-[10px] text-[var(--cc-text-muted)] tabular-nums shrink-0">
                          {rangeLabel}
                        </span>
                      </div>
                      <div className="shrink-0 flex items-center gap-1.5">
                        <span className="font-mono text-[10px] tabular-nums inline-flex items-center gap-1">
                          {hunk.additions > 0 && (
                            <span className="text-[var(--cc-positive)]">+{hunk.additions}</span>
                          )}
                          {hunk.deletions > 0 && (
                            <span className="text-[var(--cc-danger)]">-{hunk.deletions}</span>
                          )}
                        </span>
                        {hunk.riskCount > 0 && (
                          <span
                            data-pill-risk-tone={hunk.todoRiskCount > 0 ? 'danger' : 'signal'}
                            aria-label={formatHunkRiskAriaLabel(
                              hunk.riskCount,
                              hunk.todoRiskCount
                            )}
                            title={formatHunkRiskAriaLabel(hunk.riskCount, hunk.todoRiskCount)}
                            className={`inline-flex items-center justify-center gap-0.5 min-w-[16px] h-4 px-1.5 rounded-full border text-[9.5px] font-semibold tabular-nums leading-none ${
                              hunk.todoRiskCount > 0
                                ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                                : 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]'
                            }`}
                          >
                            {hunk.todoRiskCount > 0 ? (
                              <Flag className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            )}
                            <span>{formatHunkRiskLabel(hunk.riskCount, hunk.todoRiskCount)}</span>
                          </span>
                        )}
                        {hunk.noteCount > 0 && (
                          <span
                            aria-label={`${hunk.noteCount} ${hunk.noteCount === 1 ? 'note' : 'notes'}`}
                            className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[9.5px] font-semibold text-[var(--cc-accent)] tabular-nums leading-none"
                          >
                            {hunk.noteCount}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {hideDebuggerControls &&
        diffMode === 'split' &&
        hunkCount > 0 &&
        canFoldSplit &&
        !isPinpointPicking &&
        onToggleFoldSplit && (
          <ClarityTooltip
            label={
              foldSplitUnchanged
                ? 'Show all unchanged context lines in split view'
                : 'Fold unchanged context lines in split view'
            }
          >
            <button
              type="button"
              onClick={onToggleFoldSplit}
              aria-pressed={foldSplitUnchanged}
              aria-label={
                foldSplitUnchanged
                  ? 'Show all lines in split diff'
                  : 'Fold unchanged lines in split diff'
              }
              className={`cc-touch-pill min-h-[24px] min-w-[24px] shrink-0 inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-md border transition-colors leading-tight ${
                foldSplitUnchanged
                  ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                  : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)]'
              }`}
            >
              {foldSplitUnchanged ? (
                <UnfoldVertical className="w-3 h-3 shrink-0" />
              ) : (
                <FoldVertical className="w-3 h-3 shrink-0" />
              )}
              <span className={compactLabels ? 'hidden 2xl:inline' : 'hidden md:inline'}>
                {foldSplitUnchanged ? 'Show all' : 'Fold unchanged'}
              </span>
            </button>
          </ClarityTooltip>
        )}

      <span
        aria-hidden="true"
        className="hidden sm:block h-3.5 w-px bg-[var(--cc-border-subtle)] mx-0.5"
      />

      {/* Consolidated Display Toggles (Wrap + Focus Lines) */}
      <div
        role="group"
        aria-label="Editor display options"
        className="inline-flex items-center rounded-md border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] p-0.5 gap-0.5 text-[11px]"
      >
        <ClarityTooltip
          label={wrapLines ? 'Disable line wrapping' : 'Wrap long lines to fit viewport'}
        >
          <button
            type="button"
            onClick={onToggleWrapLines}
            aria-label="Wrap"
            aria-pressed={wrapLines}
            className={`cc-touch-pill min-h-[24px] min-w-[24px] shrink-0 inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded transition-colors leading-tight ${
              wrapLines
                ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)]'
            }`}
          >
            <WrapText className="w-3 h-3 shrink-0" />
            <span className={compactLabels ? 'hidden 2xl:inline' : 'hidden xl:inline'}>Wrap</span>
          </button>
        </ClarityTooltip>

        {!hideDebuggerControls && onToggleSpotlight && (
          <ClarityTooltip label="Dim lines outside the current execution step">
            <button
              type="button"
              data-testid="focus-step-toggle"
              onClick={onToggleSpotlight}
              aria-label="Focus Lines"
              aria-pressed={spotlightEnabled}
              className={`cc-touch-pill min-h-[24px] min-w-[24px] shrink-0 inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded transition-colors leading-tight ${
                spotlightEnabled
                  ? 'bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold'
                  : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)]'
              }`}
            >
              <Focus className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className={compactLabels ? 'hidden 2xl:inline' : 'hidden xl:inline'}>
                Focus Lines
              </span>
            </button>
          </ClarityTooltip>
        )}
      </div>

      <span
        aria-hidden="true"
        className="hidden sm:block h-3.5 w-px bg-[var(--cc-border-subtle)] mx-0.5"
      />

      {/* Diff View Mode Switcher */}
      <div
        role="group"
        aria-label="Diff view mode"
        className="inline-flex rounded-md border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] p-0.5 text-[11px]"
      >
        {viewModeOptions.map(([m, label, tooltipText]) => {
          const isDiffDisabled = m === 'diff' && isPinpointPicking;
          const btn = (
            <button
              key={m}
              type="button"
              disabled={isDiffDisabled}
              aria-disabled={isDiffDisabled || undefined}
              aria-pressed={diffMode === m}
              onClick={() => {
                if (isDiffDisabled) return;
                onSetDiffMode(m);
              }}
              className={`cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded transition-colors leading-tight ${
                isDiffDisabled
                  ? 'opacity-40 cursor-not-allowed text-[var(--cc-text-muted)]'
                  : diffMode === m
                    ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] font-semibold'
                    : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
              }`}
            >
              {m === 'split' && (
                <Columns2
                  className={`w-3 h-3 hidden ${compactLabels ? '2xl:inline' : 'xl:inline'} shrink-0`}
                />
              )}
              {m === 'diff' && (
                <GitCompare
                  className={`w-3 h-3 hidden ${compactLabels ? '2xl:inline' : 'xl:inline'} shrink-0`}
                />
              )}
              {label}
            </button>
          );

          if (isDiffDisabled) {
            return (
              <ClarityTooltip
                key={m}
                label="Full file view is required while pinpointing a line"
              >
                <span className="inline-flex">{btn}</span>
              </ClarityTooltip>
            );
          }
          return (
            <ClarityTooltip key={m} label={tooltipText}>
              {btn}
            </ClarityTooltip>
          );
        })}
      </div>
    </div>
  );
}

export interface CodeViewportToolbarProps {
  activeFile: CodeFile | null;
  currentStep: TraceStep | null;
  safeStepIdx: number;
  manualFileId: string | null;
  focusedLine: FocusedLineState | null;
  diffMode: DiffDisplayMode;
  wrapLines: boolean;
  spotlightEnabled: boolean;
  hideDebuggerControls?: boolean;
  hideTopBar?: boolean;
  activeFileReviewed: boolean;
  activeFileNeedsFollowUp?: boolean;
  needsFollowUpCount?: number;
  canToggleFileReviewed: boolean;
  hunkCount: number;
  currentHunkIndex?: number | null;
  hunks?: UnifiedHunkHeader[];
  activeHunkHeaderIndex?: number | null;
  onJumpToHunkHeader?: (hunk: UnifiedHunkHeader) => void;
  foldSplitUnchanged?: boolean;
  canFoldSplit?: boolean;
  onToggleFoldSplit?: () => void;
  searchOpen: boolean;
  searchQuery: string;
  normalizedSearch: string;
  searchMatchCount: number;
  safeSearchMatchIdx: number;
  searchMatchingOnly?: boolean;
  hiddenSearchMatchCount?: number;
  hiddenSearchRecoveryKind?: 'diff' | 'split-fold' | null;
  onRecoverHiddenSearchMatches?: () => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  pinpointChallenge?: PinpointChallengeState | null;
  onRevealPinpoint?: () => void;
  onCancelPinpoint?: () => void;
  onToggleFileReviewed?: (fileId: string) => void;
  onToggleNeedsFollowUp?: (fileId: string) => void;
  onJumpToActiveStep: () => void;
  onJumpHunk: (dir: -1 | 1) => void;
  onSetDiffMode: (mode: DiffDisplayMode) => void;
  onToggleWrapLines: () => void;
  onToggleSpotlight: () => void;
  onSelectMobilePane: (pane: MobilePane) => void;
  onSetSearchOpen: (updater: boolean | ((prev: boolean) => boolean)) => void;
  onSetSearchQuery: (query: string) => void;
  onToggleSearchMatchingOnly?: () => void;
  onNextSearchMatch: () => void;
  onPrevSearchMatch: () => void;
}

export function CodeViewportToolbar({
  activeFile,
  currentStep,
  safeStepIdx,
  manualFileId,
  focusedLine,
  diffMode,
  wrapLines,
  spotlightEnabled,
  hideDebuggerControls = false,
  hideTopBar = false,
  activeFileReviewed,
  activeFileNeedsFollowUp = false,
  needsFollowUpCount,
  canToggleFileReviewed,
  hunkCount,
  currentHunkIndex = null,
  hunks = [],
  activeHunkHeaderIndex = null,
  onJumpToHunkHeader,
  foldSplitUnchanged = false,
  canFoldSplit = false,
  onToggleFoldSplit,
  searchOpen,
  searchQuery,
  normalizedSearch,
  searchMatchCount,
  safeSearchMatchIdx,
  searchMatchingOnly = false,
  hiddenSearchMatchCount = 0,
  hiddenSearchRecoveryKind = null,
  onRecoverHiddenSearchMatches,
  searchInputRef,
  pinpointChallenge = null,
  onRevealPinpoint,
  onCancelPinpoint,
  onToggleFileReviewed,
  onToggleNeedsFollowUp,
  onJumpToActiveStep,
  onJumpHunk,
  onSetDiffMode,
  onToggleWrapLines,
  onToggleSpotlight,
  onSelectMobilePane,
  onSetSearchOpen,
  onSetSearchQuery,
  onToggleSearchMatchingOnly,
  onNextSearchMatch,
  onPrevSearchMatch,
}: CodeViewportToolbarProps) {
  const [showPinpointHint, setShowPinpointHint] = useState(false);

  useEffect(() => {
    setShowPinpointHint(false);
  }, [pinpointChallenge?.active, pinpointChallenge?.prompt]);

  const isPinpointPicking = Boolean(
    pinpointChallenge?.active &&
      (pinpointChallenge.status === 'picking' || pinpointChallenge.status === 'miss')
  );
  const isPinpointResolved = Boolean(
    pinpointChallenge?.active &&
      (pinpointChallenge.status === 'correct' || pinpointChallenge.status === 'revealed')
  );

  const pinpointMissHint =
    pinpointChallenge?.active &&
    pinpointChallenge.status === 'miss' &&
    pinpointChallenge.pickedLine !== null
      ? formatPinpointDirectionHint(pinpointChallenge.pickedLine, pinpointChallenge.targetLines)
      : null;

  return (
    <>
      {/* Streamlined Single-Row Editor Toolbar (suppressed when integrated into unified DiffControlBar) */}
      {!hideTopBar && (
        <div
          data-testid="code-viewport-toolbar"
          className="shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-2 sm:px-2.5 py-1 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-2 gap-y-1"
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1 max-w-full">
            {activeFile && (
              <FilePathLabel
                path={activeFile.path}
                className="text-[11.5px]"
                nameClassName="text-[var(--cc-text-primary)] font-semibold"
              />
            )}
            {activeFile && (
              <FileTriageControls
                activeFile={activeFile}
                activeFileReviewed={activeFileReviewed}
                activeFileNeedsFollowUp={activeFileNeedsFollowUp}
                needsFollowUpCount={needsFollowUpCount}
                canToggleFileReviewed={canToggleFileReviewed}
                onToggleFileReviewed={onToggleFileReviewed}
                onToggleNeedsFollowUp={onToggleNeedsFollowUp}
              />
            )}
            {!hideDebuggerControls &&
            currentStep &&
            ((manualFileId && manualFileId !== currentStep.fileId) || focusedLine) ? (
              <button
                type="button"
                onClick={onJumpToActiveStep}
                className="cc-touch-pill min-h-[24px] min-w-[24px] shrink-0 text-[11px] px-1.5 py-0.5 rounded-md bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-semibold hover:border-[var(--cc-signal)] transition-colors leading-tight"
              >
                Active step
              </button>
            ) : null}
          </div>

          <ViewportToolsCluster
            activeFile={activeFile}
            diffMode={diffMode}
            wrapLines={wrapLines}
            spotlightEnabled={spotlightEnabled}
            hideDebuggerControls={hideDebuggerControls}
            isPinpointPicking={isPinpointPicking}
            hunkCount={hunkCount}
            currentHunkIndex={currentHunkIndex}
            hunks={hunks}
            activeHunkHeaderIndex={activeHunkHeaderIndex}
            onJumpToHunkHeader={onJumpToHunkHeader}
            foldSplitUnchanged={foldSplitUnchanged}
            canFoldSplit={canFoldSplit}
            onToggleFoldSplit={onToggleFoldSplit}
            searchOpen={searchOpen}
            searchInputRef={searchInputRef}
            onJumpHunk={onJumpHunk}
            onSetDiffMode={onSetDiffMode}
            onToggleWrapLines={onToggleWrapLines}
            onToggleSpotlight={onToggleSpotlight}
            onSetSearchOpen={onSetSearchOpen}
          />
        </div>
      )}

      {/* Toggleable In-File Search Bar (⌘F / Ctrl+F / /) */}
      {searchOpen && (
        <div
          role="search"
          aria-label="Find in current file"
          className="shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] px-2 sm:px-2.5 py-1 flex flex-wrap sm:flex-nowrap items-center gap-1.5 text-xs"
        >
          <div className="relative flex-1 min-w-[160px] max-w-md flex items-center">
            <Search className="w-3.5 h-3.5 text-[var(--cc-text-muted)] absolute left-2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSetSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.shiftKey) {
                    onPrevSearchMatch();
                  } else {
                    onNextSearchMatch();
                  }
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onSetSearchOpen(false);
                }
              }}
              placeholder="Find in file… (Enter / Shift+Enter)"
              aria-label="Find in current file"
              className={`cc-input w-full pl-7 ${searchQuery ? 'pr-7' : 'pr-2'} py-0.5 text-[11.5px] font-mono`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  onSetSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear search query"
                className="absolute right-0.5 min-h-[24px] min-w-[24px] inline-flex items-center justify-center rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
          <span
            aria-live="polite"
            data-search-counter="true"
            className="font-mono text-[11px] text-[var(--cc-text-muted)] tabular-nums shrink-0 min-w-[44px] text-right"
          >
            {normalizedSearch
              ? searchMatchCount > 0
                ? `${safeSearchMatchIdx + 1} / ${searchMatchCount}`
                : '0 / 0'
              : ''}
          </span>
          {normalizedSearch &&
            searchMatchCount === 0 &&
            hiddenSearchMatchCount > 0 &&
            hiddenSearchRecoveryKind &&
            onRecoverHiddenSearchMatches && (
              <button
                type="button"
                data-testid="search-hidden-context-recovery"
                onClick={onRecoverHiddenSearchMatches}
                className="cc-touch-pill min-h-[24px] shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] hover:brightness-105 text-[11px] font-sans font-medium transition-all leading-tight cursor-pointer"
              >
                {hiddenSearchRecoveryKind === 'diff'
                  ? `${hiddenSearchMatchCount} ${hiddenSearchMatchCount === 1 ? 'match' : 'matches'} in hidden context — Show full file`
                  : `${hiddenSearchMatchCount} ${hiddenSearchMatchCount === 1 ? 'match' : 'matches'} in folded lines — Unfold all`}
              </button>
            )}
          <div className="inline-flex items-center rounded-md border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] shrink-0">
            <ClarityTooltip label="Previous match" shortcut={formatShortcut('⇧↵')}>
              <button
                type="button"
                onClick={onPrevSearchMatch}
                disabled={searchMatchCount === 0}
                aria-label="Previous match"
                className="cc-touch-pill min-h-[24px] min-w-[24px] rounded-l-[5px] px-1.5 py-0.5 text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] disabled:opacity-35 inline-flex items-center justify-center focus-visible:relative focus-visible:z-10"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
            </ClarityTooltip>
            <ClarityTooltip label="Next match" shortcut="↵">
              <button
                type="button"
                onClick={onNextSearchMatch}
                disabled={searchMatchCount === 0}
                aria-label="Next match"
                className="cc-touch-pill min-h-[24px] min-w-[24px] rounded-r-[5px] px-1.5 py-0.5 text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] border-l border-[var(--cc-border-subtle)] disabled:opacity-35 inline-flex items-center justify-center focus-visible:relative focus-visible:z-10"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </ClarityTooltip>
          </div>
          {onToggleSearchMatchingOnly && (
            <ClarityTooltip
              label={
                searchMatchingOnly
                  ? 'Show all lines in the file'
                  : 'Show only lines matching your search'
              }
            >
              <button
                type="button"
                onClick={onToggleSearchMatchingOnly}
                aria-pressed={searchMatchingOnly}
                aria-label="Show matching lines only"
                className={`cc-touch-pill min-h-[24px] shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-sans transition-colors leading-tight cursor-pointer ${
                  searchMatchingOnly
                    ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                    : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <Filter className="w-3 h-3 shrink-0" />
                <span>Matching only</span>
              </button>
            </ClarityTooltip>
          )}
          <ClarityTooltip label="Close search" shortcut="Esc">
            <button
              type="button"
              onClick={() => onSetSearchOpen(false)}
              aria-label="Close search"
              className="cc-btn-ghost cc-touch-target min-w-[24px] min-h-[24px] p-1 inline-flex items-center justify-center shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </ClarityTooltip>
        </div>
      )}

      {/* Pinpoint Challenge Prompt Banner (active picking only; mutually exclusive with Search) */}
      {isPinpointPicking && pinpointChallenge && !searchOpen && (
        <div
          role="status"
          aria-live="polite"
          data-pinpoint-banner="true"
          className="shrink-0 border-b border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] px-2.5 py-1.5 space-y-1 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
              <span className="inline-flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--cc-bg-surface)] border border-[var(--cc-violet-border)] text-[var(--cc-violet)] font-semibold shrink-0">
                <Crosshair className="w-3 h-3 shrink-0" />
                Pinpoint
              </span>
              <span className="text-[var(--cc-text-primary)] font-medium min-w-0">
                {renderInlineMarkdown(pinpointChallenge.prompt)}
              </span>
              {pinpointMissHint && (
                <span className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] shrink-0">
                  {pinpointMissHint}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {pinpointChallenge.hint && (
                <button
                  type="button"
                  onClick={() => setShowPinpointHint((v) => !v)}
                  aria-expanded={showPinpointHint}
                  className="cc-btn-secondary cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                >
                  <Lightbulb className="w-3 h-3 text-[var(--cc-signal)] shrink-0" />
                  {showPinpointHint ? 'Hide hint' : 'Hint'}
                </button>
              )}
              {onRevealPinpoint && (
                <button
                  type="button"
                  onClick={onRevealPinpoint}
                  className="cc-btn-secondary cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                >
                  <Eye className="w-3 h-3 text-[var(--cc-accent)] shrink-0" />
                  Reveal
                </button>
              )}
              {onCancelPinpoint && (
                <button
                  type="button"
                  onClick={onCancelPinpoint}
                  aria-label="Cancel pinpoint challenge"
                  className="cc-btn-ghost cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[var(--cc-text-secondary)]"
                >
                  <X className="w-3 h-3 shrink-0" />
                  Cancel
                </button>
              )}
            </div>
          </div>
          {showPinpointHint && pinpointChallenge.hint && (
            <div className="rounded-md border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-2.5 py-1 text-[11px] text-[var(--cc-text-secondary)] leading-relaxed">
              {renderInlineMarkdown(pinpointChallenge.hint)}
            </div>
          )}
        </div>
      )}

      {/* Mobile-only compact jump strip after a pinpoint is resolved (desktop shows single resolved card in Inspector) */}
      {isPinpointResolved && pinpointChallenge && !searchOpen && (
        <div
          role="status"
          aria-live="polite"
          className="lg:hidden shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] px-2.5 py-1 flex items-center justify-between gap-2 text-xs"
        >
          <button
            type="button"
            onClick={() => onSelectMobilePane('inspector')}
            className="min-w-0 flex-1 flex items-center justify-between gap-2 text-left"
          >
            <span
              className={`text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded border shrink-0 ${
                pinpointChallenge.status === 'correct'
                  ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                  : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
              }`}
            >
              {pinpointChallenge.status === 'correct'
                ? `Matched · L${pinpointChallenge.pickedLine ?? pinpointChallenge.targetLines[0]}`
                : `Revealed · L${pinpointChallenge.pickedLine ?? pinpointChallenge.targetLines[0]}`}
            </span>
            <span className="text-[11px] font-mono text-[var(--cc-accent)] shrink-0">
              View explanation →
            </span>
          </button>
          {onCancelPinpoint && (
            <button
              type="button"
              onClick={onCancelPinpoint}
              aria-label="Close pinpoint summary"
              className="cc-btn-ghost min-w-[24px] min-h-[24px] p-0.5 inline-flex items-center justify-center shrink-0 text-[var(--cc-text-muted)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Mobile Compact Active-Step Banner */}
      {!hideDebuggerControls && currentStep && !searchOpen && !pinpointChallenge?.active && (
        <button
          type="button"
          onClick={() => onSelectMobilePane('inspector')}
          className="cc-landscape-hide lg:hidden shrink-0 w-full text-left border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] px-2.5 py-1 flex items-center justify-between gap-2 hover:bg-[var(--cc-bg-surface)] transition-colors"
        >
          <div className="min-w-0 flex items-center gap-1.5 text-xs">
            <span className="shrink-0 font-mono text-[10.5px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-semibold">
              S{safeStepIdx + 1} · {currentStep.phase}
            </span>
            {currentStep.needsRecheck && (
              <span
                title={currentStep.recheckReason || DEFAULT_RECHECK_REASON}
                className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[10px] font-semibold text-[var(--cc-signal)] leading-none"
              >
                Needs re-check
              </span>
            )}
            <span className="truncate font-medium text-[var(--cc-text-primary)]">
              {currentStep.title}
            </span>
          </div>
          <span className="shrink-0 text-[11px] font-mono text-[var(--cc-accent)]">
            Details · Tap line →
          </span>
        </button>
      )}
    </>
  );
}
