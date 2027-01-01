import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  Brain,
  ChevronLeft,
  ChevronRight,
  Focus,
  HelpCircle,
  ListOrdered,
  MessageSquarePlus,
  Moon,
  Pause,
  Play,
  Presentation,
  RotateCcw,
  SlidersHorizontal,
  StickyNote,
  Sun,
  X,
} from 'lucide-react';
import type { PresentationSlide } from '@shared/schema';
import type { ThemeMode } from '@/lib/theme';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { SLIDE_KIND_META } from './presentationTypes';
import { estimateDeckMinutes, formatWalkthroughDuration } from './presentationUtils';

type PopoverOpenListener = (openedInstanceId: string) => void;
const presenterPopoverListeners = new Set<PopoverOpenListener>();

function notifyPresenterPopoverOpened(openedInstanceId: string) {
  for (const listener of presenterPopoverListeners) {
    listener(openedInstanceId);
  }
}

interface PresenterPopoverProps {
  id: string;
  regionLabel: string;
  title: string;
  closeLabel: string;
  wrapperClassName?: string;
  panelClassName: string;
  headerClassName?: string;
  renderTrigger: (args: {
    triggerRef: RefObject<HTMLButtonElement | null>;
    open: boolean;
    toggle: () => void;
    triggerProps: {
      'aria-expanded': boolean;
      'aria-controls': string;
      'aria-haspopup': 'true';
    };
  }) => ReactNode;
  children: (args: { close: (restoreFocus?: boolean) => void }) => ReactNode;
}

function PresenterPopover({
  id,
  regionLabel,
  title,
  closeLabel,
  wrapperClassName,
  panelClassName,
  headerClassName = 'pb-2',
  renderTrigger,
  children,
}: PresenterPopoverProps) {
  const instanceId = useId();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        notifyPresenterPopoverOpened(instanceId);
      }
      return next;
    });
  };

  useEffect(() => {
    if (!open) return;

    const handleOtherOpened: PopoverOpenListener = (openedId) => {
      if (openedId !== instanceId) {
        setOpen(false);
      }
    };
    const handleOutsidePointer = (e: Event) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    presenterPopoverListeners.add(handleOtherOpened);
    window.addEventListener('pointerdown', handleOutsidePointer);
    window.addEventListener('mousedown', handleOutsidePointer);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      presenterPopoverListeners.delete(handleOtherOpened);
      window.removeEventListener('pointerdown', handleOutsidePointer);
      window.removeEventListener('mousedown', handleOutsidePointer);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [instanceId, open]);

  return (
    <div ref={containerRef} className={wrapperClassName ? `relative ${wrapperClassName}` : 'relative'}>
      {renderTrigger({
        triggerRef,
        open,
        toggle,
        triggerProps: {
          'aria-expanded': open,
          'aria-controls': id,
          'aria-haspopup': 'true',
        },
      })}
      {open && (
        <div id={id} role="region" aria-label={regionLabel} className={panelClassName}>
          <div
            className={`flex items-center justify-between gap-2 border-b border-[var(--cc-border-subtle)] ${headerClassName}`}
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--cc-text-primary)]">
              {title}
            </span>
            <button
              type="button"
              onClick={() => close(true)}
              aria-label={closeLabel}
              className="cc-btn-ghost min-w-6 min-h-6 p-1 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] inline-flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {children({ close })}
        </div>
      )}
    </div>
  );
}

export interface PresenterHeaderProps {
  currentSlide: PresentationSlide;
  activeSlides: PresentationSlide[];
  safeIndex: number;
  isCodeSlide: boolean;
  spotlightEnabled: boolean;
  predictMode?: boolean;
  showNotes: boolean;
  showStoryRail: boolean;
  elapsedSeconds?: number;
  timerRunning?: boolean;
  targetMinutes?: number;
  stageTheme?: ThemeMode;
  onSelectIndex: (index: number) => void;
  onToggleSpotlight: () => void;
  onTogglePredict?: () => void;
  onToggleNotes: () => void;
  onOpenQuestionCapture: () => void;
  onToggleStoryRail: () => void;
  onToggleTimer?: () => void;
  onResetTimer?: () => void;
  onToggleStageTheme?: () => void;
  onClose: () => void;
}

export function PresenterHeader({
  currentSlide,
  activeSlides,
  safeIndex,
  isCodeSlide,
  spotlightEnabled,
  predictMode = false,
  showNotes,
  showStoryRail,
  elapsedSeconds = 0,
  timerRunning = false,
  targetMinutes,
  stageTheme = 'dark',
  onSelectIndex,
  onToggleSpotlight,
  onTogglePredict,
  onToggleNotes,
  onOpenQuestionCapture,
  onToggleStoryRail,
  onToggleTimer,
  onResetTimer,
  onToggleStageTheme,
  onClose,
}: PresenterHeaderProps) {
  const totalSlides = activeSlides.length;
  const showDotStrip = totalSlides <= 8;
  const progressPct =
    totalSlides > 0 ? Math.round(((safeIndex + 1) / totalSlides) * 100) : 100;
  const kindMeta = SLIDE_KIND_META[currentSlide.kind];
  const resolvedTargetMinutes = targetMinutes ?? estimateDeckMinutes(totalSlides);
  const formattedTime = formatWalkthroughDuration(elapsedSeconds);
  const isOverPacing = elapsedSeconds > resolvedTargetMinutes * 60;

  return (
    <header className="relative z-30 shrink-0 cc-safe-pt-header border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]/95 backdrop-blur-md">
      <div className="px-2.5 sm:px-4 py-2 flex items-center justify-between gap-2 sm:gap-3">
        {/* Left: Slide identity */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="hidden xl:flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[var(--cc-text-secondary)] text-[11px] font-mono font-medium tracking-wider shrink-0">
            <Presentation className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" aria-hidden="true" />
            PRESENT
          </div>
          <span className="hidden sm:inline-flex shrink-0 items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)]">
            <span className={`w-1.5 h-1.5 rounded-full ${kindMeta.dotClass}`} />
            {kindMeta.label}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-sm sm:text-base font-semibold text-[var(--cc-text-primary)] truncate">
              {currentSlide.title}
            </h1>
            {currentSlide.subtitle && (
              <p className="text-xs text-[var(--cc-text-muted)] truncate hidden lg:block">
                {currentSlide.subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Center: Progress dots (<= 8 slides) or clickable Slide X / N counter pill (> 8 slides) */}
        <div className="hidden lg:flex items-center gap-2 shrink-0">
          {showDotStrip ? (
            <>
              <div className="flex items-center gap-0.5">
                {activeSlides.map((slide, idx) => {
                  const active = idx === safeIndex;
                  const visited = idx < safeIndex;
                  return (
                    <ClarityTooltip key={slide.id} label={`${idx + 1}. ${slide.title}`}>
                      <button
                        type="button"
                        aria-label={`Jump to slide ${idx + 1}: ${slide.title}`}
                        aria-current={active ? 'step' : undefined}
                        onClick={() => onSelectIndex(idx)}
                        className="group min-w-6 min-h-6 inline-flex items-center justify-center rounded-full"
                      >
                        <span
                          aria-hidden="true"
                          className={`rounded-full transition-all ${
                            active
                              ? 'w-5 h-1.5 bg-[var(--cc-text-primary)]'
                              : visited
                                ? 'w-2 h-1.5 bg-[var(--cc-text-muted)] group-hover:bg-[var(--cc-text-primary)]'
                                : 'w-1.5 h-1.5 bg-[var(--cc-border-default)] group-hover:bg-[var(--cc-border-strong)]'
                          }`}
                        />
                      </button>
                    </ClarityTooltip>
                  );
                })}
              </div>
              <span className="text-xs font-mono text-[var(--cc-text-muted)] tabular-nums pl-1">
                <span className="text-[var(--cc-text-primary)] font-semibold">{safeIndex + 1}</span>{' '}
                / {totalSlides}
              </span>
            </>
          ) : (
            <ClarityTooltip label="Open Slides panel to jump directly" shortcut="G">
              <button
                type="button"
                onClick={onToggleStoryRail}
                aria-expanded={showStoryRail}
                aria-label={`Slide ${safeIndex + 1} of ${totalSlides} — open slide deck`}
                data-slide-counter-pill="true"
                className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono tabular-nums transition-colors ${
                  showStoryRail
                    ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                    : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <span>Slide</span>
                <span className="text-[var(--cc-text-primary)] font-semibold">{safeIndex + 1}</span>
                <span>/</span>
                <span>{totalSlides}</span>
              </button>
            </ClarityTooltip>
          )}
        </div>

        {/* Right: Calm 4-Action Controls + Subtle Active-Mode Indicators */}
        <div
          data-presenter-actions="true"
          className="flex items-center gap-1.5 shrink-0"
        >
          <span className="lg:hidden text-[11px] sm:text-xs font-mono text-[var(--cc-text-muted)] tabular-nums mr-0.5">
            {safeIndex + 1}/{totalSlides}
          </span>

          {/* Subtle status pills rendered ONLY when an active stage mode is turned ON */}
          {isCodeSlide && predictMode && (
            <span
              data-stage-indicator="predict"
              className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[11px] font-medium text-[var(--cc-violet)]"
            >
              <Brain className="w-3 h-3 shrink-0" aria-hidden="true" />
              Predict
            </span>
          )}
          {timerRunning && (
            <span
              data-stage-indicator="timer"
              className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-mono tabular-nums ${
                isOverPacing
                  ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                  : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-1.5 h-1.5 rounded-full ${
                  isOverPacing ? 'bg-[var(--cc-signal)]' : 'bg-[var(--cc-positive)]'
                }`}
              />
              {formattedTime}
            </span>
          )}

          {/* 1. Slides */}
          <ClarityTooltip label="Slides" shortcut="G">
            <button
              type="button"
              onClick={onToggleStoryRail}
              aria-expanded={showStoryRail}
              className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                showStoryRail
                  ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                  : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
              }`}
            >
              <ListOrdered className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Slides</span>
              <kbd
                aria-hidden="true"
                className="cc-desktop-kbd hidden xl:inline text-[10px] font-mono opacity-70"
              >
                G
              </kbd>
            </button>
          </ClarityTooltip>

          {/* 2. Capture Q */}
          <ClarityTooltip label="Capture Live Question" shortcut="Q">
            <button
              type="button"
              onClick={onOpenQuestionCapture}
              className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 text-xs"
            >
              <MessageSquarePlus
                className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]"
                aria-hidden="true"
              />
              <span className="sr-only sm:not-sr-only">Capture Q</span>
              <kbd
                aria-hidden="true"
                className="cc-desktop-kbd hidden xl:inline text-[10px] font-mono opacity-70"
              >
                Q
              </kbd>
            </button>
          </ClarityTooltip>

          {/* 3. Stage Tools Popover */}
          <PresenterPopover
            id="presenter-stage-tools-popover"
            regionLabel="Stage Tools"
            title="Stage Tools"
            closeLabel="Close Stage Tools"
            panelClassName="cc-animate-modal absolute top-full right-0 mt-2 z-50 w-[min(20rem,calc(100vw-1.5rem))] sm:w-80 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] shadow-2xl p-3 space-y-3"
            renderTrigger={({ triggerRef, open, toggle, triggerProps }) => (
              <ClarityTooltip label="Stage Tools — timer, theme, notes, and code stage modes">
                <button
                  ref={triggerRef}
                  type="button"
                  onClick={toggle}
                  {...triggerProps}
                  className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                    open
                      ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                      : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">Stage Tools</span>
                </button>
              </ClarityTooltip>
            )}
          >
            {() => (
              <>
                {/* Walkthrough Timer */}
                {onToggleTimer && (
                  <div className="space-y-2 pb-2.5 border-b border-[var(--cc-border-subtle)]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]">
                        Walkthrough Timer
                      </span>
                      <span className="text-[11px] font-mono text-[var(--cc-text-muted)] tabular-nums">
                        ~{resolvedTargetMinutes} min target
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-2.5 py-2">
                      <span
                        data-stage-timer-readout="true"
                        className={`text-sm font-mono font-semibold tabular-nums ${
                          isOverPacing
                            ? 'text-[var(--cc-signal)]'
                            : 'text-[var(--cc-text-primary)]'
                        }`}
                      >
                        {formattedTime}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={onToggleTimer}
                          aria-pressed={timerRunning}
                          aria-label={
                            timerRunning
                              ? `Pause walkthrough timer (${formattedTime})`
                              : `Start walkthrough timer (${formattedTime})`
                          }
                          className={`cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                            timerRunning
                              ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                              : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)]'
                          }`}
                        >
                          {timerRunning ? (
                            <Pause className="w-3 h-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <Play className="w-3 h-3 shrink-0" aria-hidden="true" />
                          )}
                          <span>{timerRunning ? 'Pause' : 'Play'}</span>
                        </button>
                        {onResetTimer && (
                          <button
                            type="button"
                            onClick={onResetTimer}
                            aria-label="Reset walkthrough timer"
                            className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2 py-1 text-xs text-[var(--cc-text-secondary)]"
                          >
                            <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>Reset</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Appearance / Theme */}
                {onToggleStageTheme && (
                  <div className="space-y-1.5 pb-2.5 border-b border-[var(--cc-border-subtle)]">
                    <div className="text-[10.5px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]">
                      Theme
                    </div>
                    <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Stage theme">
                      <button
                        type="button"
                        aria-pressed={stageTheme === 'dark'}
                        onClick={() => {
                          if (stageTheme !== 'dark') onToggleStageTheme();
                        }}
                        className={`cc-touch-pill inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                          stageTheme === 'dark'
                            ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                            : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                        }`}
                      >
                        <Moon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Dark Theme</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={stageTheme === 'light'}
                        onClick={() => {
                          if (stageTheme !== 'light') onToggleStageTheme();
                        }}
                        className={`cc-touch-pill inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                          stageTheme === 'light'
                            ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                            : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                        }`}
                      >
                        <Sun className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Light / Projector Theme</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Stage Toggles: Notes + Code Slide Modes */}
                <div className="space-y-1.5">
                  <div className="text-[10.5px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]">
                    Stage Controls
                  </div>

                  <button
                    type="button"
                    onClick={onToggleNotes}
                    aria-pressed={showNotes}
                    className={`w-full cc-touch-pill flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg border text-left transition-colors ${
                      showNotes
                        ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)]'
                        : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <StickyNote
                        className={`w-3.5 h-3.5 shrink-0 ${
                          showNotes ? 'text-[var(--cc-accent)]' : 'text-[var(--cc-text-muted)]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-medium truncate">Presenter Notes</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-mono text-[var(--cc-text-muted)]">
                        {showNotes ? 'On' : 'Off'}
                      </span>
                      <kbd
                        aria-hidden="true"
                        className="cc-desktop-kbd text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)]"
                      >
                        N
                      </kbd>
                    </span>
                  </button>

                  {isCodeSlide && (
                    <>
                      <button
                        type="button"
                        onClick={onToggleSpotlight}
                        aria-pressed={spotlightEnabled}
                        className={`w-full cc-touch-pill flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg border text-left transition-colors ${
                          spotlightEnabled
                            ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)]'
                            : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                        }`}
                      >
                        <span className="flex items-start gap-2 min-w-0">
                          <Focus
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              spotlightEnabled
                                ? 'text-[var(--cc-accent)]'
                                : 'text-[var(--cc-text-muted)]'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="min-w-0">
                            <span className="block text-xs font-medium">Focus Lines</span>
                            <span className="block text-[11px] text-[var(--cc-text-muted)]">
                              Dim lines outside the active step
                            </span>
                          </span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] font-mono text-[var(--cc-text-muted)]">
                            {spotlightEnabled ? 'On' : 'Off'}
                          </span>
                          <kbd
                            aria-hidden="true"
                            className="cc-desktop-kbd text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)]"
                          >
                            S
                          </kbd>
                        </span>
                      </button>

                      {onTogglePredict && (
                        <button
                          type="button"
                          onClick={onTogglePredict}
                          aria-pressed={predictMode}
                          className={`w-full cc-touch-pill flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg border text-left transition-colors ${
                            predictMode
                              ? 'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-text-primary)]'
                              : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                          }`}
                        >
                          <span className="flex items-start gap-2 min-w-0">
                            <Brain
                              className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                predictMode
                                  ? 'text-[var(--cc-violet)]'
                                  : 'text-[var(--cc-text-muted)]'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="min-w-0">
                              <span className="block text-xs font-medium">Predict Mode</span>
                              <span className="block text-[11px] text-[var(--cc-text-muted)]">
                                Mask rationale &amp; mutated watches until revealed
                              </span>
                            </span>
                          </span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[11px] font-mono text-[var(--cc-text-muted)]">
                              {predictMode ? 'On' : 'Off'}
                            </span>
                            <kbd
                              aria-hidden="true"
                              className="cc-desktop-kbd text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)]"
                            >
                              V
                            </kbd>
                          </span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </PresenterPopover>

          <span
            aria-hidden="true"
            className="hidden sm:block w-px h-4 bg-[var(--cc-border-subtle)]"
          />

          {/* 4. Exit */}
          <ClarityTooltip label="Exit Presentation" shortcut="Esc">
            <button
              type="button"
              onClick={onClose}
              className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold"
            >
              <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Exit</span>
            </button>
          </ClarityTooltip>
        </div>
      </div>

      {/* Slim top progress bar */}
      <div className="h-[2px] w-full bg-[var(--cc-bg-code)]">
        <div
          className="h-full bg-[var(--cc-accent)] transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </header>
  );
}

export interface PresenterNotesDrawerProps {
  safeIndex: number;
  presenterNotes?: string;
  isAuthorMode: boolean;
  onUpdateNotes: (notes: string) => void;
  onHide: () => void;
}

export function PresenterNotesDrawer({
  safeIndex,
  presenterNotes,
  isAuthorMode,
  onUpdateNotes,
  onHide,
}: PresenterNotesDrawerProps) {
  return (
    <div className="shrink-0 border-t border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] px-5 py-3 select-text">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--cc-text-secondary)] flex items-center gap-1.5">
            <StickyNote className="w-3.5 h-3.5 text-[var(--cc-accent)]" aria-hidden="true" />
            Presenter Notes — Slide {safeIndex + 1}
          </span>
          <button
            type="button"
            onClick={onHide}
            className="cc-touch-pill text-[11px] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] px-2 py-0.5"
          >
            Hide<span className="cc-desktop-kbd hidden lg:inline"> (N)</span>
          </button>
        </div>
        <p className="text-[11px] text-[var(--cc-text-muted)] mb-2">
          Visible on screen — hide before sharing if notes are private
        </p>
        {isAuthorMode ? (
          <textarea
            aria-label={`Presenter notes for slide ${safeIndex + 1}`}
            value={presenterNotes ?? ''}
            onChange={(e) => onUpdateNotes(e.target.value)}
            rows={2}
            placeholder="Add talking points, timing cues, or edge cases to mention on this slide…"
            className="w-full rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] px-3 py-2 text-xs text-[var(--cc-text-primary)] placeholder:text-[var(--cc-text-muted)] focus:border-[var(--cc-accent)] resize-none leading-relaxed"
          />
        ) : (
          <p className="text-xs sm:text-sm text-[var(--cc-text-primary)] whitespace-pre-wrap leading-relaxed max-h-28 overflow-y-auto cc-overscroll-contain">
            {presenterNotes?.trim() || 'No presenter notes recorded for this slide.'}
          </p>
        )}
      </div>
    </div>
  );
}

export interface PresenterFooterProps {
  safeIndex: number;
  totalSlides: number;
  isCodeSlide: boolean;
  changelistId: string;
  targetMinutes?: number;
  onPrev: () => void;
  onNext: () => void;
}

const PRESENTER_SHORTCUTS: Array<{ keys: string; label: string; codeOnly?: boolean }> = [
  { keys: '← / → / Space', label: 'Navigate slides' },
  { keys: 'Click line', label: 'Pin Line on code slide', codeOnly: true },
  { keys: 'S', label: 'Toggle Focus Lines', codeOnly: true },
  { keys: 'V', label: 'Toggle Predict Mode', codeOnly: true },
  { keys: 'N', label: 'Presenter Notes' },
  { keys: 'Q', label: 'Capture Live Question' },
  { keys: 'G', label: 'Toggle Slides' },
  { keys: 'Esc', label: 'Close overlay / Exit' },
];

export function PresenterFooter({
  safeIndex,
  totalSlides,
  isCodeSlide,
  changelistId,
  targetMinutes,
  onPrev,
  onNext,
}: PresenterFooterProps) {
  const resolvedTargetMinutes = targetMinutes ?? estimateDeckMinutes(totalSlides);

  return (
    <footer className="shrink-0 px-3 sm:px-4 pt-2 cc-safe-pb-2 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-2 sm:gap-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={safeIndex === 0}
          onClick={onPrev}
          className="cc-btn-secondary cc-touch-btn inline-flex items-center gap-1 px-3 py-1.5 text-xs disabled:opacity-35"
        >
          <ChevronLeft className="w-4 h-4" />
          <span className="hidden sm:inline">Previous</span>
          <span className="sm:hidden">Prev</span>
        </button>
        <span className="lg:hidden text-xs font-mono text-[var(--cc-text-muted)] tabular-nums px-1.5">
          <span className="text-[var(--cc-text-primary)] font-semibold">{safeIndex + 1}</span> /{' '}
          {totalSlides}
        </span>
        <button
          type="button"
          disabled={safeIndex >= totalSlides - 1}
          onClick={onNext}
          className="cc-btn-primary cc-touch-btn inline-flex items-center gap-1 px-3.5 py-1.5 text-xs disabled:opacity-35 transition-colors"
        >
          <span className="hidden sm:inline">Next Slide</span>
          <span className="sm:hidden">Next</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-2 text-[11px] font-mono text-[var(--cc-text-muted)] shrink-0">
        <PresenterPopover
          id="presenter-shortcuts-popover"
          regionLabel="Presentation keyboard shortcuts"
          title="Keyboard Shortcuts"
          closeLabel="Close keyboard shortcuts"
          wrapperClassName="cc-desktop-kbd hidden md:block"
          panelClassName="cc-animate-fade absolute bottom-full right-0 mb-2 z-40 w-72 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] shadow-2xl p-3 font-sans"
          headerClassName="pb-2 mb-2"
          renderTrigger={({ triggerRef, open, toggle, triggerProps }) => (
            <button
              ref={triggerRef}
              type="button"
              onClick={toggle}
              {...triggerProps}
              className={`cc-touch-pill inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-sans font-medium transition-colors ${
                open
                  ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                  : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Shortcuts</span>
            </button>
          )}
        >
          {() => (
            <dl className="space-y-1.5 text-xs">
              {PRESENTER_SHORTCUTS.map((item) => (
                <div
                  key={item.keys}
                  className={`flex items-center justify-between gap-3 ${
                    item.codeOnly && !isCodeSlide ? 'opacity-50' : ''
                  }`}
                >
                  <dt className="text-[var(--cc-text-secondary)]">{item.label}</dt>
                  <dd className="font-mono text-[11px] px-1.5 py-0.5 rounded border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-primary)] shrink-0">
                    {item.keys}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </PresenterPopover>

        <span className="hidden sm:inline tabular-nums text-[var(--cc-text-secondary)]">
          ~{resolvedTargetMinutes} min deck
        </span>
        <span className="hidden sm:inline text-[var(--cc-border-strong)]">·</span>
        <span className="truncate max-w-[110px] sm:max-w-[160px]">{changelistId}</span>
      </div>
    </footer>
  );
}
