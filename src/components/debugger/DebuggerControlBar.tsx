import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import {
  AlertTriangle,
  Brain,
  ChevronDown,
  ChevronUp,
  FileDiff,
  GitFork,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import type { CodeFile, DebugTrace, TraceStep } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { renderInlineMarkdown } from '@/lib/markdown';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { FilePathLabel } from '../ScrollAffordance';
import { FileTriageControls, ViewportToolsCluster } from './CodeViewportToolbar';
import type { UnifiedHunkHeader } from './codeViewportHelpers';
import {
  computeStepFlowEntries,
  formatMethodCall,
  type FlowTransitionKind,
  type StepFlowEntry,
} from './executionFlow';
import {
  BOUNDARY_SHIFT_BADGE_CLASS,
  FlowTransitionIcon,
  getFlowTransitionVisual,
} from './flowVisuals';
import { DEFAULT_RECHECK_REASON, type DiffDisplayMode, type MobilePane } from './types';

export interface DebuggerUnifiedViewportToolbarProps {
  activeFileReviewed?: boolean;
  canToggleFileReviewed?: boolean;
  diffMode: DiffDisplayMode;
  wrapLines: boolean;
  spotlightEnabled: boolean;
  isPinpointPicking?: boolean;
  isOffActiveStep: boolean;
  hunkCount: number;
  currentHunkIndex?: number | null;
  hunks?: UnifiedHunkHeader[];
  activeHunkHeaderIndex?: number | null;
  searchOpen: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onToggleFileReviewed?: (fileId: string) => void;
  onJumpToActiveStep: () => void;
  onJumpHunk: (dir: -1 | 1) => void;
  onJumpToHunkHeader?: (hunk: UnifiedHunkHeader) => void;
  onSetDiffMode: (mode: DiffDisplayMode) => void;
  onToggleWrapLines: () => void;
  onToggleSpotlight: () => void;
  onSetSearchOpen: (updater: boolean | ((prev: boolean) => boolean)) => void;
}

export interface DebuggerControlBarProps {
  traces: DebugTrace[];
  activeTrace: DebugTrace | null;
  steps: TraceStep[];
  safeStepIdx: number;
  currentStep: TraceStep | null;
  activeFile: CodeFile | null;
  fileCount: number;
  showLeftRail: boolean;
  showRightRail: boolean;
  mobilePane: MobilePane;
  isPlaying: boolean;
  playSpeed: 0.5 | 1 | 1.5;
  isAuthorMode: boolean;
  generatingTraces: boolean;
  aiProviderLabel?: string;
  canGenerateTraces: boolean;
  canEditStep: boolean;
  predictMode?: boolean;
  preferredDiffLine?: number;
  viewportToolbar?: DebuggerUnifiedViewportToolbarProps;
  stepFlowEntries?: readonly StepFlowEntry[];
  onTogglePredictMode?: () => void;
  onToggleLeftRail: () => void;
  onToggleRightRail: () => void;
  onSelectMobilePane: (pane: MobilePane) => void;
  onSelectTrace: (traceId: string) => void;
  onSelectStep: (index: number) => void;
  onTogglePlaying: () => void;
  onCyclePlaySpeed: () => void;
  onGenerateTraces?: () => void;
  onEditStep: () => void;
  onOpenInDiff?: (fileId: string, line?: number) => void;
  onOpenFlowGraph?: () => void;
}

export function DebuggerControlBar({
  traces,
  activeTrace,
  steps,
  safeStepIdx,
  currentStep,
  activeFile,
  fileCount,
  showLeftRail,
  showRightRail,
  mobilePane,
  isPlaying,
  playSpeed,
  isAuthorMode,
  generatingTraces,
  aiProviderLabel,
  canGenerateTraces,
  canEditStep,
  predictMode = false,
  preferredDiffLine,
  viewportToolbar,
  stepFlowEntries,
  onTogglePredictMode,
  onToggleLeftRail,
  onToggleRightRail,
  onSelectMobilePane,
  onSelectTrace,
  onSelectStep,
  onTogglePlaying,
  onCyclePlaySpeed,
  onGenerateTraces,
  onEditStep,
  onOpenInDiff,
  onOpenFlowGraph,
}: DebuggerControlBarProps) {
  const [goalExpanded, setGoalExpanded] = useState(false);
  const [stepPickerOpen, setStepPickerOpen] = useState(false);
  const stepPickerContainerRef = useRef<HTMLDivElement | null>(null);
  const stepPickerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const stepPickerPopoverRef = useRef<HTMLDivElement | null>(null);
  const stepPickerFocusFirstRef = useRef(false);
  const stepPickerMenuId = useId();
  const resolvedFlowEntries = useMemo(
    () => stepFlowEntries ?? computeStepFlowEntries(activeTrace, activeFile ? [activeFile] : []),
    [stepFlowEntries, activeTrace, activeFile]
  );

  useEffect(() => {
    setGoalExpanded(false);
    setStepPickerOpen(false);
  }, [activeTrace?.id, steps.length]);

  useEffect(() => {
    if (!stepPickerOpen) return;

    const focusFirst = stepPickerFocusFirstRef.current;
    stepPickerFocusFirstRef.current = false;
    const rafId = requestAnimationFrame(() => {
      const popover = stepPickerPopoverRef.current;
      if (!popover) return;
      const target = focusFirst
        ? popover.querySelector<HTMLButtonElement>('button[data-step-picker-item="true"]')
        : popover.querySelector<HTMLButtonElement>(
            'button[data-step-picker-item="true"][aria-current="step"]'
          ) ?? popover.querySelector<HTMLButtonElement>('button[data-step-picker-item="true"]');
      target?.focus();
    });

    const onPointerDown = (e: MouseEvent | PointerEvent) => {
      if (
        stepPickerContainerRef.current &&
        !stepPickerContainerRef.current.contains(e.target as Node)
      ) {
        setStepPickerOpen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setStepPickerOpen(false);
        stepPickerTriggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [stepPickerOpen]);

  const isPinpointPicking = Boolean(viewportToolbar?.isPinpointPicking);
  const traceDescription = activeTrace?.description?.trim() ?? '';
  const hasScenarioGoal = Boolean(activeTrace && traceDescription);
  const hasAnyStepRecheck = steps.some((step) => step.needsRecheck);
  // On desktop when zero traces exist and the Inspector rail is open, the Inspector empty state
  // already presents prominent "Generate AI Traces" and "View File in Diff Browser" CTAs.
  const hideDesktopZeroTraceDupes = steps.length === 0 && showRightRail;
  const showPredictAction = Boolean(steps.length > 0 && onTogglePredictMode);
  const showDiffAction = Boolean(activeFile && onOpenInDiff);
  const showGenerateTracesAction = Boolean(isAuthorMode && canGenerateTraces && onGenerateTraces);
  const showEditAction = Boolean(isAuthorMode && canEditStep);
  const hasSecondaryActions =
    showPredictAction || showDiffAction || showGenerateTracesAction || showEditAction;
  const hideSecondaryGroupOnDesktop =
    hideDesktopZeroTraceDupes && !showPredictAction && !showEditAction;
  const isPlayBlockedByPredict = Boolean(predictMode && !isPlaying);
  const isPlayDisabled = steps.length <= 1 || isPlayBlockedByPredict;
  const playTooltipLabel = isPlayBlockedByPredict
    ? 'Turn off Predict Mode to auto-play'
    : !isPlaying && steps.length > 1 && safeStepIdx >= steps.length - 1
      ? 'Replay from Step 1'
      : isPlaying
        ? 'Pause Auto-Play'
        : 'Auto-Play';
  const playAriaLabel = isPlayBlockedByPredict
    ? 'Turn off Predict Mode to auto-play'
    : isPlaying
      ? 'Pause auto-play'
      : steps.length > 1 && safeStepIdx >= steps.length - 1
        ? 'Replay auto-play from step 1'
        : 'Start auto-play';

  return (
    <div
      data-testid="debugger-control-bar"
      className="shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]"
    >
      {/* Unified Single-Row Desktop Debugger Toolbar */}
      <div
        data-testid={viewportToolbar ? 'code-viewport-toolbar' : undefined}
        data-unified-debugger-toolbar={viewportToolbar ? 'true' : undefined}
        className="relative px-2 sm:px-2.5 py-1 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-1.5 gap-y-1"
      >
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <ClarityTooltip
            label={showLeftRail ? 'Hide Files & Call Stack rail' : 'Show Files & Call Stack rail'}
          >
            <button
              type="button"
              onClick={onToggleLeftRail}
              aria-label={showLeftRail ? 'Hide Files & Call Stack rail' : 'Show Files & Call Stack rail'}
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

          {traces.length > 0 && (
            <select
              value={activeTrace?.id ?? ''}
              aria-label="Select execution trace scenario"
              onChange={(e) => onSelectTrace(e.target.value)}
              className="cc-input cc-select-compact text-xs font-medium px-2 py-0.5 flex-1 sm:flex-none min-w-0 max-w-full sm:max-w-[168px] lg:max-w-[144px] xl:max-w-[184px] 2xl:max-w-[232px] truncate"
            >
              {traces.map((trace) => (
                <option key={trace.id} value={trace.id}>
                  {trace.title} ({trace.badge})
                </option>
              ))}
            </select>
          )}

          {hasScenarioGoal && (
            <ClarityTooltip
              label={goalExpanded ? 'Hide scenario goal' : `Scenario Goal: ${traceDescription}`}
            >
              <button
                type="button"
                onClick={() => setGoalExpanded((prev) => !prev)}
                aria-label={goalExpanded ? 'Hide scenario goal' : 'Scenario goal'}
                aria-expanded={goalExpanded}
                aria-controls="cc-debugger-scenario-goal"
                className={`cc-touch-pill min-h-[24px] min-w-[24px] shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                  goalExpanded
                    ? 'border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                    : 'cc-btn-ghost text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <Target className="w-3 h-3 shrink-0" />
                <span className="hidden 2xl:inline">Goal</span>
                {goalExpanded ? (
                  <ChevronUp className="w-3 h-3 shrink-0" />
                ) : (
                  <ChevronDown className="w-3 h-3 shrink-0" />
                )}
              </button>
            </ClarityTooltip>
          )}

          {viewportToolbar && activeFile && (
            <div
              data-testid="debugger-toolbar-file-label"
              className={`${
                mobilePane === 'code' ? 'block' : 'hidden lg:block'
              } min-w-0 flex-1 max-w-[160px] lg:max-w-[136px] xl:max-w-[180px] 2xl:max-w-[228px]`}
            >
              <FilePathLabel
                path={activeFile.path}
                className="text-[11.5px]"
                nameClassName="text-[var(--cc-text-primary)] font-semibold"
              />
            </div>
          )}

          {viewportToolbar &&
            activeFile &&
            viewportToolbar.canToggleFileReviewed &&
            viewportToolbar.onToggleFileReviewed && (
              <div
                className={`${
                  mobilePane === 'code' ? 'inline-flex' : 'hidden lg:inline-flex'
                } shrink-0`}
              >
                <FileTriageControls
                  activeFile={activeFile}
                  activeFileReviewed={Boolean(viewportToolbar.activeFileReviewed)}
                  canToggleFileReviewed={Boolean(viewportToolbar.canToggleFileReviewed)}
                  onToggleFileReviewed={viewportToolbar.onToggleFileReviewed}
                  compactLabels={true}
                />
              </div>
            )}

          {viewportToolbar?.isOffActiveStep && (
            <ClarityTooltip label="Return to current execution step">
              <button
                type="button"
                onClick={viewportToolbar.onJumpToActiveStep}
                className="cc-touch-pill min-h-[24px] min-w-[24px] shrink-0 text-[11px] px-1.5 py-0.5 rounded-md bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-semibold hover:border-[var(--cc-signal)] transition-colors leading-tight whitespace-nowrap"
              >
                Active step
              </button>
            </ClarityTooltip>
          )}

          {!viewportToolbar && currentStep && (
            <span className="hidden xl:inline-flex items-center gap-1.5 min-w-0 text-xs text-[var(--cc-text-muted)] truncate">
              <span className="cc-meta-tag shrink-0">{currentStep.phase}</span>
              <span className="truncate text-[var(--cc-text-secondary)]">{currentStep.title}</span>
            </span>
          )}
        </div>

        {/* Primary Transport + Inline Step Picker + Secondary Actions + Viewport Tools + Right Rail Toggle */}
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-1 shrink-0">
          {steps.length > 0 && (
            <div
              role="group"
              aria-label="Step transport controls"
              className="inline-flex items-center gap-1"
            >
              <ClarityTooltip label="Restart trace" shortcut="R">
                <button
                  type="button"
                  aria-label="Restart trace"
                  onClick={() => onSelectStep(0)}
                  disabled={safeStepIdx === 0}
                  className="cc-btn-ghost cc-touch-pill min-h-[24px] min-w-[24px] p-1 disabled:opacity-35 inline-flex items-center justify-center"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </ClarityTooltip>
              <ClarityTooltip label="Step Back" shortcut="←">
                <button
                  type="button"
                  aria-label="Step back"
                  onClick={() => onSelectStep(Math.max(0, safeStepIdx - 1))}
                  disabled={safeStepIdx === 0}
                  className="cc-btn-ghost cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center justify-center gap-1 px-1.5 py-0.5 text-[11px] font-medium disabled:opacity-35"
                >
                  <SkipBack className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden 2xl:inline">Back</span>
                </button>
              </ClarityTooltip>
              <ClarityTooltip
                label={playTooltipLabel}
                shortcut={isPlayBlockedByPredict ? undefined : 'Space'}
              >
                <span className="inline-flex">
                  <button
                    type="button"
                    aria-label={playAriaLabel}
                    title={isPlayBlockedByPredict ? 'Turn off Predict Mode to auto-play' : undefined}
                    aria-pressed={isPlaying}
                    onClick={onTogglePlaying}
                    disabled={isPlayDisabled}
                    className={`cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                      isPlaying
                        ? 'border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold'
                        : 'cc-btn-ghost text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
                    }`}
                  >
                    {isPlaying ? (
                      <Pause className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Play className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="hidden 2xl:inline">{isPlaying ? 'Pause' : 'Play'}</span>
                  </button>
                </span>
              </ClarityTooltip>
              {isPlaying && (
                <ClarityTooltip label="Toggle auto-play speed">
                  <button
                    type="button"
                    aria-label={`Auto-play speed ${playSpeed}x`}
                    onClick={onCyclePlaySpeed}
                    className="hidden sm:inline-flex cc-btn-ghost min-h-[24px] px-1.5 py-0.5 text-[10.5px] font-mono tabular-nums items-center"
                  >
                    {playSpeed}×
                  </button>
                </ClarityTooltip>
              )}
              <ClarityTooltip label="Next step" shortcut="→ / F10">
                <button
                  type="button"
                  aria-label="Next Step"
                  onClick={() => onSelectStep(Math.min(steps.length - 1, safeStepIdx + 1))}
                  disabled={safeStepIdx >= steps.length - 1}
                  className="cc-btn-primary cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-2 py-0.5 text-[11px] whitespace-nowrap disabled:opacity-35"
                >
                  <span className="hidden sm:inline">Next Step</span>
                  <span className="sm:hidden">Next</span>
                  <SkipForward className="w-3.5 h-3.5 shrink-0" />
                </button>
              </ClarityTooltip>

              {/* Compact Inline Step X / N ▾ Step-Picker Popover */}
              <div ref={stepPickerContainerRef} className="static sm:relative inline-flex">
                <ClarityTooltip label="Jump to any execution step">
                  <button
                    ref={stepPickerTriggerRef}
                    type="button"
                    data-testid="debugger-step-picker-trigger"
                    aria-haspopup="true"
                    aria-expanded={stepPickerOpen}
                    aria-controls={stepPickerOpen ? stepPickerMenuId : undefined}
                    aria-label={`Step ${safeStepIdx + 1} of ${steps.length}${
                      currentStep ? `: ${currentStep.phase} — ${currentStep.title}` : ''
                    } — browse execution steps`}
                    onClick={() => setStepPickerOpen((prev) => !prev)}
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowDown') return;
                      e.preventDefault();
                      e.stopPropagation();
                      if (!stepPickerOpen) {
                        stepPickerFocusFirstRef.current = true;
                        setStepPickerOpen(true);
                      } else {
                        stepPickerPopoverRef.current
                          ?.querySelector<HTMLButtonElement>('button[data-step-picker-item="true"]')
                          ?.focus();
                      }
                    }}
                    className={`cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-mono tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                      stepPickerOpen
                        ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                        : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:border-[var(--cc-border-default)] hover:text-[var(--cc-text-primary)]'
                    }`}
                  >
                    <span>
                      <span className="hidden 2xl:inline">Step </span>
                      <span className="text-[var(--cc-text-primary)] font-semibold">
                        {safeStepIdx + 1}
                      </span>
                      <span className="text-[var(--cc-text-muted)]"> / {steps.length}</span>
                    </span>
                    {hasAnyStepRecheck && (
                      <span
                        data-testid="debugger-step-picker-recheck-dot"
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full bg-[var(--cc-signal)] shrink-0"
                      />
                    )}
                    <ChevronDown
                      aria-hidden="true"
                      className={`w-3 h-3 shrink-0 opacity-75 transition-transform ${
                        stepPickerOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </ClarityTooltip>

                {stepPickerOpen && (
                  <div
                    ref={stepPickerPopoverRef}
                    id={stepPickerMenuId}
                    role="region"
                    aria-label="Execution steps"
                    data-testid="debugger-step-picker-popover"
                    onBlur={(e) => {
                      const nextTarget = e.relatedTarget as Node | null;
                      if (!nextTarget || !stepPickerContainerRef.current?.contains(nextTarget)) {
                        setStepPickerOpen(false);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Tab') {
                        setStepPickerOpen(false);
                        return;
                      }
                      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                        e.stopPropagation();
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
                          'button[data-step-picker-item="true"]'
                        )
                      );
                      if (buttons.length === 0) return;
                      const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
                      e.preventDefault();
                      e.stopPropagation();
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
                    className="cc-animate-fade absolute inset-x-3 sm:inset-x-auto sm:right-0 top-full mt-1 z-40 sm:w-[min(26rem,calc(100vw-1.5rem))] max-h-[min(60dvh,24rem)] overflow-y-auto rounded-lg border border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)] shadow-xl p-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 px-2 py-1 mb-1 border-b border-[var(--cc-border-subtle)]">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--cc-text-muted)] truncate">
                        Execution Steps ({steps.length})
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onOpenFlowGraph && (
                          <button
                            type="button"
                            data-testid="step-picker-open-flow-graph"
                            onClick={() => {
                              setStepPickerOpen(false);
                              onOpenFlowGraph();
                            }}
                            className="cc-touch-pill inline-flex items-center gap-1 min-h-[24px] px-1.5 py-0.5 rounded border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[10.5px] font-medium text-[var(--cc-accent)] hover:border-[var(--cc-accent)] hover:bg-[var(--cc-bg-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)]"
                          >
                            <GitFork className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            <span>Flow Graph</span>
                          </button>
                        )}
                        <span className="text-[10px] font-mono text-[var(--cc-text-muted)] tabular-nums">
                          ↑/↓ · Esc
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      {steps.map((step, idx) => {
                        const active = idx === safeStepIdx;
                        const passed = idx < safeStepIdx;
                        const entry = resolvedFlowEntries[idx];
                        const depth = entry?.depth ?? 0;
                        const cappedDepth = Math.min(depth, 3);
                        const transitionKind: FlowTransitionKind =
                          entry?.transition.kind ?? (idx === 0 ? 'start' : 'same-fn');
                        const transitionVisual = getFlowTransitionVisual(transitionKind);
                        const transitionLabel =
                          entry?.transition.label ?? (idx === 0 ? 'Entry' : 'Continues');
                        const transitionDetail = entry?.transition.detail ?? step.title;
                        const methodName = entry?.activeFrame.symbol.method;
                        const ownerName = entry?.activeFrame.symbol.owner ?? null;
                        const fullSymbol = entry?.activeFrame.symbol.full;
                        const fileLabel = entry
                          ? entry.fileExists
                            ? entry.fileLabel
                            : shortName(entry.activeFrame.frame.fileName) || entry.fileLabel
                          : shortName(step.fileId) || step.fileId;
                        const boundaryShift = entry?.transition.boundaryShift ?? null;

                        return (
                          <button
                            key={step.id}
                            type="button"
                            data-step-picker-item="true"
                            data-step-depth={depth}
                            data-transition-kind={transitionKind}
                            aria-current={active ? 'step' : undefined}
                            style={{ paddingLeft: `${8 + cappedDepth * 12}px` }}
                            onClick={() => {
                              onSelectStep(idx);
                              setStepPickerOpen(false);
                              requestAnimationFrame(() => stepPickerTriggerRef.current?.focus());
                            }}
                            className={`relative w-full text-left rounded-md pr-2 py-1.5 border transition-colors cursor-pointer space-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)] ${
                              active
                                ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)] font-semibold'
                                : passed
                                  ? 'border-transparent bg-[var(--cc-bg-surface)]/50 text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                                  : 'border-transparent bg-transparent text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                            }`}
                          >
                            {cappedDepth > 0 && (
                              <span
                                aria-hidden="true"
                                data-step-depth-connector="true"
                                style={{ left: `${cappedDepth * 12}px` }}
                                className={`pointer-events-none absolute top-1.5 bottom-1.5 w-[2px] rounded-full ${
                                  active
                                    ? 'bg-[var(--cc-accent)]/70'
                                    : 'bg-[var(--cc-border-strong)]/60'
                                }`}
                              />
                            )}
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 flex-1 flex items-center gap-1.5">
                                <span
                                  className={`font-mono text-[10.5px] tabular-nums shrink-0 ${
                                    active
                                      ? 'text-[var(--cc-accent)] font-semibold'
                                      : 'text-[var(--cc-text-muted)]'
                                  }`}
                                >
                                  {idx + 1}.
                                </span>
                                <span
                                  title={transitionDetail}
                                  aria-hidden="true"
                                  className="inline-flex items-center justify-center shrink-0"
                                >
                                  <FlowTransitionIcon
                                    kind={transitionKind}
                                    className={
                                      transitionKind === 'start'
                                        ? 'w-2.5 h-2.5 fill-current shrink-0'
                                        : 'w-3 h-3 shrink-0'
                                    }
                                  />
                                </span>
                                <span className="text-xs truncate">{step.title}</span>
                              </div>
                              <span className="cc-meta-tag text-[10px] shrink-0">{step.phase}</span>
                            </div>
                            <div className="flex items-center gap-1.5 pl-4 min-w-0 text-[10.5px] font-normal">
                              <span
                                className={`text-[10px] font-medium shrink-0 ${transitionVisual.textClassName}`}
                                title={transitionDetail}
                              >
                                {transitionLabel}
                              </span>
                              {methodName && (
                                <span
                                  title={ownerName ? `${ownerName} · ${fullSymbol}` : fullSymbol}
                                  className={`font-mono font-semibold truncate max-w-[11rem] ${
                                    active
                                      ? 'text-[var(--cc-accent)]'
                                      : 'text-[var(--cc-text-primary)]'
                                  }`}
                                >
                                  {formatMethodCall(methodName)}
                                </span>
                              )}
                              <span className="font-mono text-[10px] text-[var(--cc-text-muted)] tabular-nums truncate">
                                {isPinpointPicking ? fileLabel : `${fileLabel}:L${step.startLine}`}
                              </span>
                              {boundaryShift && (
                                <span
                                  data-step-boundary-shift="true"
                                  title={`Module boundary: ${boundaryShift.from} → ${boundaryShift.to}`}
                                  className={`ml-auto shrink-0 px-1 py-px rounded border ${BOUNDARY_SHIFT_BADGE_CLASS} font-mono text-[9.5px] leading-tight`}
                                >
                                  {boundaryShift.to}
                                </span>
                              )}
                            </div>
                            {step.needsRecheck && (
                              <div className="flex items-start gap-1 text-[10.5px] text-[var(--cc-signal)] leading-snug pl-4">
                                <AlertTriangle
                                  className="w-3 h-3 shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                                <span className="min-w-0">
                                  <span className="font-semibold">Outdated · Needs re-check: </span>
                                  <span className="text-[var(--cc-text-secondary)] font-normal">
                                    {step.recheckReason?.trim() || DEFAULT_RECHECK_REASON}
                                  </span>
                                </span>
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {hasSecondaryActions && (
            <div
              role="group"
              aria-label="Debugger actions"
              className={`${
                hideSecondaryGroupOnDesktop ? 'inline-flex lg:hidden' : 'inline-flex'
              } items-center gap-1${
                steps.length > 0 ? ' pl-1.5 border-l border-[var(--cc-border-subtle)]' : ''
              }`}
            >
              {showPredictAction && onTogglePredictMode && (
                <ClarityTooltip
                  label={
                    predictMode
                      ? 'Show variable changes and explanations immediately'
                      : 'Test yourself: hide variable changes and explanations until you click Reveal'
                  }
                >
                  <button
                    type="button"
                    onClick={onTogglePredictMode}
                    aria-pressed={predictMode}
                    className={`cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                      predictMode
                        ? 'border border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)] font-semibold'
                        : 'cc-btn-ghost text-[var(--cc-text-secondary)] hover:text-[var(--cc-violet)] hover:bg-[var(--cc-violet-soft)]'
                    }`}
                  >
                    <Brain className="w-3.5 h-3.5 shrink-0 text-[var(--cc-violet)]" />
                    <span className="sr-only 2xl:not-sr-only">Predict</span>
                  </button>
                </ClarityTooltip>
              )}

              {showDiffAction && activeFile && onOpenInDiff && (
                <ClarityTooltip
                  label={`View ${shortName(activeFile.path) || activeFile.path} in Diff Browser`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      onOpenInDiff(
                        activeFile.id,
                        preferredDiffLine ??
                          (currentStep && currentStep.fileId === activeFile.id
                            ? currentStep.startLine
                            : undefined)
                      )
                    }
                    aria-label="View Diff"
                    className={`cc-btn-ghost cc-touch-pill min-h-[24px] min-w-[24px] ${
                      hideDesktopZeroTraceDupes ? 'inline-flex lg:hidden' : 'inline-flex'
                    } items-center justify-center gap-1 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap`}
                  >
                    <FileDiff className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
                    <span className="hidden 2xl:inline">View Diff</span>
                  </button>
                </ClarityTooltip>
              )}

              {showGenerateTracesAction && onGenerateTraces && (
                <ClarityTooltip label="Generate AI execution traces">
                  <button
                    type="button"
                    onClick={onGenerateTraces}
                    disabled={generatingTraces}
                    aria-label={generatingTraces ? 'Generating AI traces' : 'AI Traces'}
                    className={`cc-btn-ai cc-touch-pill min-h-[24px] min-w-[24px] ${
                      hideDesktopZeroTraceDupes ? 'inline-flex lg:hidden' : 'inline-flex'
                    } items-center justify-center gap-1 px-1.5 py-0.5 text-[11px] whitespace-nowrap disabled:opacity-50`}
                  >
                    {generatingTraces ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="hidden 2xl:inline">
                      {generatingTraces
                        ? 'Generating…'
                        : `AI Traces${aiProviderLabel ? ` (${aiProviderLabel})` : ''}`}
                    </span>
                  </button>
                </ClarityTooltip>
              )}

              {showEditAction && (
                <ClarityTooltip label="Edit current trace step">
                  <button
                    type="button"
                    onClick={onEditStep}
                    aria-label="Edit current trace step"
                    className={`cc-btn-ghost cc-touch-pill min-h-[24px] min-w-[24px] ${
                      mobilePane === 'inspector' ? 'hidden lg:inline-flex' : 'inline-flex'
                    } items-center justify-center gap-1 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap`}
                  >
                    <Pencil className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0" />
                    <span className="hidden 2xl:inline">Edit</span>
                  </button>
                </ClarityTooltip>
              )}
            </div>
          )}

          {viewportToolbar && (
            <>
              <span
                aria-hidden="true"
                className="hidden lg:block h-3.5 w-px bg-[var(--cc-border-subtle)] mx-0.5"
              />
              <ViewportToolsCluster
                activeFile={activeFile}
                diffMode={viewportToolbar.diffMode}
                wrapLines={viewportToolbar.wrapLines}
                spotlightEnabled={viewportToolbar.spotlightEnabled}
                hideDebuggerControls={false}
                isPinpointPicking={viewportToolbar.isPinpointPicking}
                hunkCount={viewportToolbar.hunkCount}
                currentHunkIndex={viewportToolbar.currentHunkIndex}
                hunks={viewportToolbar.hunks}
                activeHunkHeaderIndex={viewportToolbar.activeHunkHeaderIndex}
                onJumpToHunkHeader={viewportToolbar.onJumpToHunkHeader}
                searchOpen={viewportToolbar.searchOpen}
                searchInputRef={viewportToolbar.searchInputRef}
                onJumpHunk={viewportToolbar.onJumpHunk}
                onSetDiffMode={viewportToolbar.onSetDiffMode}
                onToggleWrapLines={viewportToolbar.onToggleWrapLines}
                onToggleSpotlight={viewportToolbar.onToggleSpotlight}
                onSetSearchOpen={viewportToolbar.onSetSearchOpen}
                compactLabels={true}
                hiddenOnMobile={mobilePane !== 'code'}
              />
            </>
          )}

          <ClarityTooltip
            label={showRightRail ? 'Hide Inspector rail' : 'Show Inspector rail'}
          >
            <button
              type="button"
              onClick={onToggleRightRail}
              aria-label={showRightRail ? 'Hide Inspector rail' : 'Show Inspector rail'}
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

      {/* Ultra-Compact Mobile (< lg) Pane Switcher ONLY — desktop (1024px+) stays strictly 1 row */}
      <div
        data-testid="debugger-mobile-pane-bar"
        className="lg:hidden border-t border-[var(--cc-border-subtle)] px-2 py-1 flex items-center justify-between gap-2 bg-[var(--cc-bg-rail)]"
      >
        <div
          role="tablist"
          aria-label="Debugger panes"
          className="inline-flex items-center gap-0.5 bg-[var(--cc-bg-canvas)] p-0.5 rounded-md border border-[var(--cc-border-subtle)] shrink-0"
        >
          {(
            [
              ['code', 'Code', activeFile ? shortName(activeFile.path) : undefined],
              ['inspector', 'Inspector', currentStep ? `S${safeStepIdx + 1}` : undefined],
              [
                'files',
                steps.length > 0 ? 'Flow & Files' : 'Files',
                steps.length > 0 ? String(steps.length) : String(fileCount),
              ],
            ] as const
          ).map(([paneId, label, badge], idx, arr) => {
            const active = mobilePane === paneId;
            return (
              <button
                key={paneId}
                id={`debugger-pane-tab-${paneId}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`debugger-pane-${paneId}`}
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
                  document.getElementById(`debugger-pane-tab-${nextPane}`)?.focus();
                }}
                className={`cc-touch-pill min-h-[26px] inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] border border-[var(--cc-accent-border)] font-semibold'
                    : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <span>{label}</span>
                {badge && paneId !== 'code' && (
                  <span className="text-[10px] font-mono px-1 py-0.5 rounded bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] leading-none tabular-nums">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* On-Demand Scenario Goal Strip (collapsed by default to keep Debugger chrome calm) */}
      {hasScenarioGoal && goalExpanded && activeTrace && (
        <div
          id="cc-debugger-scenario-goal"
          aria-label="Scenario goal"
          className="border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)]/70 px-2.5 sm:px-3 py-1.5 flex items-start sm:items-center justify-between gap-2 text-xs"
        >
          <div className="flex-1 min-w-0 flex items-start sm:items-center gap-1.5 text-left">
            <Target className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0 mt-0.5 sm:mt-0" />
            <span className="font-mono text-[10px] uppercase tracking-wider font-semibold text-[var(--cc-accent)] shrink-0 mt-0.5 sm:mt-0">
              Scenario Goal
            </span>
            <span className="text-[var(--cc-text-secondary)] leading-relaxed">
              {renderInlineMarkdown(traceDescription, { glossary: false })}
            </span>
          </div>
          <ClarityTooltip label="Hide scenario goal">
            <button
              type="button"
              onClick={() => setGoalExpanded(false)}
              aria-label="Hide scenario goal"
              className="cc-btn-ghost cc-touch-target min-w-6 min-h-6 inline-flex items-center justify-center p-1 rounded shrink-0 text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </ClarityTooltip>
        </div>
      )}
    </div>
  );
}
