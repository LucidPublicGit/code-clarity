import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { CodeAnchor, PresentationSlide } from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import { shortName } from '@shared/pathUtils';
import { cn } from '@/lib/cn';
import {
  applyTheme,
  DEFAULT_THEME_STORAGE_KEY,
  loadTheme,
  STANDALONE_THEME_STORAGE_KEY,
  type ThemeMode,
} from '@/lib/theme';
import { ConfirmDialog } from './readiness/ConfirmDialog';
import { useToast } from './shell/ToastBanner';
import {
  SLIDE_KIND_META,
  type BranchPeekState,
  type PresentationModeProps,
} from './presentation/presentationTypes';
import {
  buildDefaultSlides,
  estimateDeckMinutes,
  resolveRefJump,
  resolveTraceAndStep,
  type OmittedTraceStep,
} from './presentation/presentationUtils';
import {
  ChangeMapSlide,
  ConceptSlide,
  FlowGraphSlide,
  OverviewSlide,
} from './presentation/DeckSlideViews';
import {
  DecisionsSlide,
  QaSlide,
  VerificationSlide,
} from './presentation/ReadinessAndQaSlides';
import { TraceStepSlide } from './presentation/TraceStepSlide';
import { StoryRailPanel } from './presentation/StoryRailPanel';
import { BranchPeekModal } from './presentation/BranchPeekModal';
import { QuickQuestionModal } from './presentation/QuickQuestionModal';
import {
  PresenterFooter,
  PresenterHeader,
  PresenterNotesDrawer,
} from './presentation/PresenterChrome';
import {
  useIsMobileViewport,
  usePresentationKeyboard,
  useStageFocusTrap,
} from './presentation/usePresentationA11y';

export type { PresentationModeProps };
export { buildDefaultSlides };

function readCurrentStageTheme(): ThemeMode {
  if (typeof document !== 'undefined' && document.documentElement) {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'light' || attr === 'dark') {
      return attr;
    }
    const isStandalone = Boolean(document.getElementById('clarity-bundle'));
    return loadTheme(isStandalone ? STANDALONE_THEME_STORAGE_KEY : DEFAULT_THEME_STORAGE_KEY);
  }
  return loadTheme();
}

export function PresentationMode({
  open,
  doc,
  isAuthorMode,
  onClose,
  onUpdateSlides,
  onCaptureQuestion,
}: PresentationModeProps) {
  const autoSlides = useMemo(() => buildDefaultSlides(doc), [doc]);
  const hasCustomDeck = Boolean(doc.presentation && doc.presentation.length > 0);
  const deckSlides = hasCustomDeck ? (doc.presentation as PresentationSlide[]) : autoSlides;

  const activeSlides = useMemo(() => {
    const enabled = deckSlides.filter((s) => s.enabled !== false);
    return enabled.length > 0 ? enabled : deckSlides.slice(0, 1);
  }, [deckSlides]);

  const { showToast } = useToast();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showNotes, setShowNotes] = useState(false);
  const [spotlightEnabled, setSpotlightEnabled] = useState(true);
  const [predictMode, setPredictMode] = useState(false);
  const [stepRevealed, setStepRevealed] = useState(false);
  const [showStoryRail, setShowStoryRail] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [laserLine, setLaserLine] = useState<number | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  // Live walkthrough timer & in-stage projector theme state (opt-in start so viewers aren't greeted by a ticking clock)
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [stageTheme, setStageTheme] = useState<ThemeMode>(() => readCurrentStageTheme());

  // Quick Question Capture modal state
  const [showQuestionModal, setShowQuestionModal] = useState(false);
  const [questionText, setQuestionText] = useState('');
  const [askedBy, setAskedBy] = useState('Live Reviewer');
  const [customAnchorLabel, setCustomAnchorLabel] = useState('');

  // Story Rail & Branch Peek state
  const [editingSlideId, setEditingSlideId] = useState<string | null>(null);
  const [pendingDeleteSlide, setPendingDeleteSlide] = useState<PresentationSlide | null>(null);
  const [newSlideKind, setNewSlideKind] = useState<PresentationSlide['kind']>('qa');
  const [branchPeek, setBranchPeek] = useState<BranchPeekState | null>(null);

  const questionInputRef = useRef<HTMLInputElement | null>(null);
  const stageDialogRef = useRef<HTMLDivElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; ignore: boolean } | null>(null);
  const prevAnnouncedSlideKeyRef = useRef<string | null>(null);

  const safeIndex = Math.min(Math.max(0, currentIndex), Math.max(0, activeSlides.length - 1));
  const currentSlide = activeSlides[safeIndex] ?? null;

  // Reset transient state when opened
  useEffect(() => {
    if (open) {
      setLaserLine(null);
      setStepRevealed(false);
      setInspectorOpen(true);
      setShowQuestionModal(false);
      setPendingDeleteSlide(null);
      setElapsedSeconds(0);
      setTimerRunning(false);
      setStageTheme(readCurrentStageTheme());
    }
  }, [open]);

  // Live walkthrough timer tick
  useEffect(() => {
    if (!open || !timerRunning) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, timerRunning]);

  // Sync in-stage theme toggle with global 'code-clarity:theme' events
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleThemeEvent = (e: Event) => {
      const detail = (e as CustomEvent<ThemeMode>).detail;
      if (detail === 'dark' || detail === 'light') {
        setStageTheme(detail);
      } else {
        setStageTheme(readCurrentStageTheme());
      }
    };
    window.addEventListener('code-clarity:theme', handleThemeEvent);
    return () => window.removeEventListener('code-clarity:theme', handleThemeEvent);
  }, []);

  // Clear laser highlight & reset predict reveal when changing slides, and announce slide changes
  useEffect(() => {
    setLaserLine(null);
    setStepRevealed(false);
    if (!open || !currentSlide) {
      prevAnnouncedSlideKeyRef.current = null;
      return;
    }
    const nextKey = `${safeIndex}:${currentSlide.id}`;
    if (prevAnnouncedSlideKeyRef.current !== nextKey) {
      prevAnnouncedSlideKeyRef.current = nextKey;
      setLiveAnnouncement(
        `Slide ${safeIndex + 1} of ${activeSlides.length}: ${currentSlide.title}`
      );
    }
  }, [open, safeIndex, currentSlide, activeSlides.length]);

  // Keep index in bounds when slides are toggled/reordered
  useEffect(() => {
    if (currentIndex !== safeIndex) {
      setCurrentIndex(safeIndex);
    }
  }, [currentIndex, safeIndex]);

  // Resolve trace step if on a trace-step slide
  const traceContext = useMemo(() => {
    if (!currentSlide || currentSlide.kind !== 'trace-step') {
      return { trace: null, step: null, file: null };
    }
    return resolveTraceAndStep(doc, currentSlide);
  }, [doc, currentSlide]);

  // Compute contextual anchor label for Quick Question Capture
  const defaultAnchorLabel = useMemo(() => {
    if (!currentSlide) return undefined;
    if (currentSlide.kind === 'trace-step' && traceContext.file) {
      const name = shortName(traceContext.file.path);
      if (laserLine !== null) return `${name}:${laserLine}`;
      if (traceContext.step) {
        return traceContext.step.startLine === traceContext.step.endLine
          ? `${name}:${traceContext.step.startLine}`
          : `${name}:${traceContext.step.startLine}-${traceContext.step.endLine}`;
      }
      return name;
    }
    return `${SLIDE_KIND_META[currentSlide.kind].label} · ${currentSlide.title}`;
  }, [currentSlide, traceContext.file, traceContext.step, laserLine]);

  const openQuestionCapture = useCallback(() => {
    setQuestionText('');
    setCustomAnchorLabel(defaultAnchorLabel ?? '');
    setShowQuestionModal(true);
    window.setTimeout(() => {
      questionInputRef.current?.focus();
    }, 20);
  }, [defaultAnchorLabel]);

  const handleSubmitQuestion = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      const trimmed = questionText.trim();
      if (!trimmed) return;
      const label = customAnchorLabel.trim() || defaultAnchorLabel || '';
      let structuredAnchor: CodeAnchor | undefined;
      if (currentSlide?.kind === 'trace-step' && traceContext.file) {
        structuredAnchor = {
          fileId: traceContext.file.id,
          filePath: traceContext.file.path,
          startLine: laserLine ?? traceContext.step?.startLine,
          endLine: laserLine ?? traceContext.step?.endLine,
          traceId: traceContext.trace?.id,
          stepId: traceContext.step?.id,
          label: label || shortName(traceContext.file.path),
        };
      } else if (currentSlide?.kind === 'concept' && currentSlide.refId) {
        structuredAnchor = {
          conceptId: currentSlide.refId,
          label: label || currentSlide.title,
        };
      } else if (label) {
        structuredAnchor = { label };
      }

      onCaptureQuestion(trimmed, askedBy.trim() || 'Live Reviewer', structuredAnchor);
      setShowQuestionModal(false);
      setQuestionText('');
      showToast('Question captured to Q&A with code anchor', 'success');
    },
    [
      questionText,
      askedBy,
      customAnchorLabel,
      defaultAnchorLabel,
      currentSlide,
      traceContext.file,
      traceContext.step,
      traceContext.trace,
      laserLine,
      onCaptureQuestion,
      showToast,
    ]
  );

  const goNext = useCallback(() => {
    setCurrentIndex((i) => Math.min(activeSlides.length - 1, i + 1));
  }, [activeSlides.length]);

  const goPrev = useCallback(() => {
    setCurrentIndex((i) => Math.max(0, i - 1));
  }, []);

  const jumpToSlideId = useCallback(
    (slideId: string) => {
      const idx = activeSlides.findIndex((s) => s.id === slideId);
      if (idx >= 0) {
        setBranchPeek(null);
        setCurrentIndex(idx);
      }
    },
    [activeSlides]
  );

  const closeBranchPeek = useCallback(() => setBranchPeek(null), []);
  const closeQuestionModal = useCallback(() => setShowQuestionModal(false), []);
  const closeStoryRail = useCallback(() => setShowStoryRail(false), []);
  const toggleNotes = useCallback(() => setShowNotes((v) => !v), []);
  const toggleSpotlight = useCallback(() => {
    setSpotlightEnabled((v) => {
      const next = !v;
      setLiveAnnouncement(next ? 'Focus Lines enabled' : 'Focus Lines disabled');
      return next;
    });
  }, []);
  const togglePredict = useCallback(() => {
    setPredictMode((prev) => {
      const next = !prev;
      if (next) setStepRevealed(false);
      setLiveAnnouncement(next ? 'Predict Mode enabled' : 'Predict Mode disabled');
      return next;
    });
  }, []);
  const handleToggleLaserLine = useCallback((lineNumber: number) => {
    setLaserLine((prev) => {
      const next = prev === lineNumber ? null : lineNumber;
      setLiveAnnouncement(next !== null ? `Pinned line ${next}` : 'Pinned line cleared');
      return next;
    });
  }, []);
  const handleClearLaser = useCallback(() => {
    setLaserLine(null);
    setLiveAnnouncement('Pinned line cleared');
  }, []);
  const revealStep = useCallback(() => setStepRevealed(true), []);
  const toggleStoryRail = useCallback(() => setShowStoryRail((v) => !v), []);
  const toggleInspector = useCallback(() => {
    setInspectorOpen((v) => {
      const next = !v;
      setLiveAnnouncement(next ? 'Step inspector shown' : 'Step inspector hidden');
      return next;
    });
  }, []);
  const toggleTimer = useCallback(() => setTimerRunning((v) => !v), []);
  const resetTimer = useCallback(() => setElapsedSeconds(0), []);
  const toggleStageTheme = useCallback(() => {
    const next: ThemeMode = stageTheme === 'dark' ? 'light' : 'dark';
    const isStandalone =
      typeof document !== 'undefined' && Boolean(document.getElementById('clarity-bundle'));
    const storageKey = isStandalone
      ? STANDALONE_THEME_STORAGE_KEY
      : DEFAULT_THEME_STORAGE_KEY;
    applyTheme(next, storageKey);
    setStageTheme(next);
  }, [stageTheme]);

  const isCodeSlide = currentSlide?.kind === 'trace-step';

  usePresentationKeyboard({
    open: open && !pendingDeleteSlide,
    isCodeSlide,
    hasBranchPeek: Boolean(branchPeek),
    showQuestionModal,
    showStoryRail,
    onCloseBranchPeek: closeBranchPeek,
    onCloseQuestionModal: closeQuestionModal,
    onCloseStoryRail: closeStoryRail,
    onCloseStage: onClose,
    onNext: goNext,
    onPrev: goPrev,
    onToggleNotes: toggleNotes,
    onToggleSpotlight: toggleSpotlight,
    onTogglePredict: togglePredict,
    onOpenQuestionCapture: openQuestionCapture,
    onToggleStoryRail: toggleStoryRail,
  });

  // Author Mode slide deck mutations
  const handleAddSlide = () => {
    if (!isAuthorMode) return;
    const firstTrace = doc.traces[0];
    const firstStep = firstTrace?.steps[0];
    const firstConcept = doc.concepts[0];
    const created: PresentationSlide = {
      id: createUniqueId('slide-custom'),
      kind: newSlideKind,
      title:
        newSlideKind === 'qa'
          ? 'Open Reviewer Q&A'
          : newSlideKind === 'flow-graph'
            ? 'Execution Flow & Call Tree'
            : newSlideKind === 'concept'
              ? firstConcept?.title ?? 'Concept Deep Dive'
              : newSlideKind === 'trace-step'
                ? firstStep?.title ?? 'Trace Walkthrough'
                : SLIDE_KIND_META[newSlideKind].label,
      subtitle: 'Custom slide',
      refId:
        newSlideKind === 'concept'
          ? firstConcept?.id
          : newSlideKind === 'trace-step'
            ? firstStep?.id
            : undefined,
      traceId:
        newSlideKind === 'trace-step' || newSlideKind === 'flow-graph'
          ? firstTrace?.id
          : undefined,
      enabled: true,
    };
    onUpdateSlides([...deckSlides, created]);
  };

  const handleDeleteSlide = (slideId: string) => {
    if (!isAuthorMode || deckSlides.length <= 1) return;
    const target = deckSlides.find((s) => s.id === slideId) ?? null;
    if (target) setPendingDeleteSlide(target);
  };

  const confirmDeleteSlide = () => {
    if (!pendingDeleteSlide || !isAuthorMode || deckSlides.length <= 1) {
      setPendingDeleteSlide(null);
      return;
    }
    onUpdateSlides(deckSlides.filter((s) => s.id !== pendingDeleteSlide.id));
    if (editingSlideId === pendingDeleteSlide.id) {
      setEditingSlideId(null);
    }
    setPendingDeleteSlide(null);
  };

  const handlePatchSlide = (slideId: string, patch: Partial<PresentationSlide>) => {
    if (!isAuthorMode) return;
    onUpdateSlides(deckSlides.map((s) => (s.id === slideId ? { ...s, ...patch } : s)));
  };

  const handleToggleSlideEnabled = (slideId: string) => {
    if (!isAuthorMode) return;
    const currentId = currentSlide?.id;
    const enabledCount = deckSlides.filter((s) => s.enabled !== false).length;
    const target = deckSlides.find((s) => s.id === slideId);
    if (target && target.enabled !== false && enabledCount <= 1) {
      return;
    }
    const nextDeck = deckSlides.map((s) =>
      s.id === slideId ? { ...s, enabled: s.enabled === false ? true : false } : s
    );
    onUpdateSlides(nextDeck);
    if (currentId) {
      const nextActive = nextDeck.filter((s) => s.enabled !== false);
      const nextIdx = nextActive.findIndex((s) => s.id === currentId);
      if (nextIdx >= 0) setCurrentIndex(nextIdx);
    }
  };

  const handleMoveSlide = (slideIndex: number, direction: -1 | 1) => {
    if (!isAuthorMode) return;
    const targetIndex = slideIndex + direction;
    if (targetIndex < 0 || targetIndex >= deckSlides.length) return;
    const currentId = currentSlide?.id;
    const nextDeck = [...deckSlides];
    const [moved] = nextDeck.splice(slideIndex, 1);
    nextDeck.splice(targetIndex, 0, moved);
    onUpdateSlides(nextDeck);
    if (currentId) {
      const nextActive = nextDeck.filter((s) => s.enabled !== false);
      const nextIdx = nextActive.findIndex((s) => s.id === currentId);
      if (nextIdx >= 0) setCurrentIndex(nextIdx);
    }
  };

  const handleUpdateCurrentNotes = (notes: string) => {
    if (!isAuthorMode || !currentSlide) return;
    onUpdateSlides(
      deckSlides.map((s) => (s.id === currentSlide.id ? { ...s, presenterNotes: notes } : s))
    );
  };

  const handleResetAutoDeck = () => {
    if (!isAuthorMode) return;
    onUpdateSlides(autoSlides);
    setCurrentIndex(0);
  };

  const handleAddOmittedTraceSteps = useCallback(
    (items: OmittedTraceStep[]) => {
      if (!isAuthorMode || items.length === 0) return;

      let reEnabledCount = 0;
      const nextDeck = [...deckSlides];
      const slidesToInsert: PresentationSlide[] = [];

      for (const item of items) {
        const existingIdx = nextDeck.findIndex(
          (s) =>
            s.kind === 'trace-step' &&
            s.refId === item.stepId &&
            (!s.traceId || s.traceId === item.traceId)
        );
        if (existingIdx >= 0) {
          if (nextDeck[existingIdx].enabled === false) {
            nextDeck[existingIdx] = { ...nextDeck[existingIdx], enabled: true };
            reEnabledCount++;
          }
          continue;
        }

        const trace = doc.traces.find((t) => t.id === item.traceId);
        const step = trace?.steps.find((s) => s.id === item.stepId);
        if (!trace || !step) continue;

        const isPrimary = doc.traces[0]?.id === trace.id;
        slidesToInsert.push({
          id: createUniqueId(`slide-trace-${trace.id}-${step.id}`),
          kind: 'trace-step',
          title: isPrimary ? step.title : `${trace.title}: ${step.title}`,
          subtitle: `${trace.title} · ${step.phase}`,
          traceId: trace.id,
          refId: step.id,
          presenterNotes: step.whyThisMatters || step.narrative,
          enabled: true,
        });
      }

      const addedCount = slidesToInsert.length + reEnabledCount;
      if (addedCount === 0) return;

      if (slidesToInsert.length > 0) {
        let lastTraceIdx = -1;
        for (let i = nextDeck.length - 1; i >= 0; i--) {
          if (nextDeck[i].kind === 'trace-step') {
            lastTraceIdx = i;
            break;
          }
        }

        let insertAt: number;
        if (lastTraceIdx >= 0) {
          insertAt = lastTraceIdx + 1;
        } else {
          const trailingIdx = nextDeck.findIndex(
            (s) => s.kind === 'decisions' || s.kind === 'verification' || s.kind === 'qa'
          );
          insertAt = trailingIdx >= 0 ? trailingIdx : nextDeck.length;
        }

        nextDeck.splice(insertAt, 0, ...slidesToInsert);
      }

      onUpdateSlides(nextDeck);
      showToast(
        `Included ${addedCount} trace step${addedCount === 1 ? '' : 's'} in presentation deck`,
        'success'
      );
    },
    [isAuthorMode, deckSlides, doc.traces, onUpdateSlides, showToast]
  );

  const isMobileViewport = useIsMobileViewport();
  const isMobileStoryRailOpen = open && showStoryRail && isMobileViewport;

  useStageFocusTrap(
    open,
    stageDialogRef,
    Boolean(showQuestionModal || branchPeek || isMobileStoryRailOpen || pendingDeleteSlide)
  );

  const handleJumpToRef = useCallback(
    (kind: PresentationSlide['kind'], refId: string, targetTraceId?: string) => {
      const resolution = resolveRefJump(activeSlides, kind, refId, targetTraceId);
      if (resolution.action === 'jump') {
        jumpToSlideId(resolution.slideId);
      } else if (resolution.action === 'peek') {
        setBranchPeek({ traceId: resolution.traceId, stepId: resolution.stepId });
      }
    },
    [activeSlides, jumpToSlideId]
  );

  const handlePeekBranch = useCallback((traceId: string, stepId?: string) => {
    setBranchPeek({ traceId, stepId });
  }, []);

  if (!open || !currentSlide) return null;

  const targetMinutes = estimateDeckMinutes(activeSlides.length);

  return (
    <div
      ref={stageDialogRef}
      tabIndex={-1}
      className="cc-animate-fade fixed inset-0 z-50 flex flex-col cc-stage-vignette text-[var(--cc-text-primary)] antialiased select-none overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Guided Presentation Mode"
    >
      <div
        aria-live="polite"
        aria-atomic="true"
        data-testid="presentation-live-region"
        className="sr-only"
      >
        {liveAnnouncement}
      </div>
      <PresenterHeader
        currentSlide={currentSlide}
        activeSlides={activeSlides}
        safeIndex={safeIndex}
        isCodeSlide={isCodeSlide}
        spotlightEnabled={spotlightEnabled}
        predictMode={predictMode}
        showNotes={showNotes}
        showStoryRail={showStoryRail}
        elapsedSeconds={elapsedSeconds}
        timerRunning={timerRunning}
        targetMinutes={targetMinutes}
        stageTheme={stageTheme}
        onSelectIndex={setCurrentIndex}
        onToggleSpotlight={toggleSpotlight}
        onTogglePredict={togglePredict}
        onToggleNotes={toggleNotes}
        onOpenQuestionCapture={openQuestionCapture}
        onToggleStoryRail={toggleStoryRail}
        onToggleTimer={toggleTimer}
        onResetTimer={resetTimer}
        onToggleStageTheme={toggleStageTheme}
        onClose={onClose}
      />

      {/* Main Slide Canvas + Optional Story Rail Drawer */}
      <div
        className="relative flex-1 min-h-0 flex overflow-hidden"
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          const target = e.target as HTMLElement | null;
          const ignore = Boolean(target?.closest('[data-no-swipe="true"], input, textarea, select'));
          swipeStartRef.current = {
            x: e.touches[0].clientX,
            y: e.touches[0].clientY,
            ignore,
          };
        }}
        onTouchEnd={(e) => {
          const start = swipeStartRef.current;
          swipeStartRef.current = null;
          if (!start || start.ignore || e.changedTouches.length !== 1) return;
          const dx = e.changedTouches[0].clientX - start.x;
          const dy = e.changedTouches[0].clientY - start.y;
          if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            if (dx < 0) goNext();
            else goPrev();
          }
        }}
      >
        <section
          aria-label={`Slide ${safeIndex + 1} of ${activeSlides.length}: ${currentSlide.title}`}
          className={cn(
            'flex-1 min-w-0 min-h-0 select-text',
            currentSlide.kind === 'flow-graph'
              ? 'overflow-hidden flex flex-col'
              : 'overflow-y-auto cc-scroll-thin cc-overscroll-contain'
          )}
        >
          {currentSlide.kind === 'overview' && <OverviewSlide doc={doc} />}

          {currentSlide.kind === 'change-map' && <ChangeMapSlide doc={doc} />}

          {currentSlide.kind === 'flow-graph' && (
            <FlowGraphSlide
              doc={doc}
              preferredTraceId={currentSlide.traceId}
              onJumpToDebugger={(traceId, stepIndex) => {
                const targetTrace = doc.traces.find((t) => t.id === traceId);
                const targetStep = targetTrace?.steps[stepIndex];
                if (targetStep) {
                  const exact = activeSlides.find(
                    (s) =>
                      s.kind === 'trace-step' &&
                      s.refId === targetStep.id &&
                      (!s.traceId || s.traceId === traceId)
                  );
                  if (exact) {
                    jumpToSlideId(exact.id);
                    return;
                  }
                  setBranchPeek({ traceId, stepId: targetStep.id });
                  return;
                }
                const byTrace = activeSlides.find(
                  (s) => s.kind === 'trace-step' && s.traceId === traceId
                );
                if (byTrace) {
                  jumpToSlideId(byTrace.id);
                }
              }}
              onJumpToConcept={(conceptId) => {
                const conceptSlide = activeSlides.find(
                  (s) => s.kind === 'concept' && s.refId === conceptId
                );
                if (conceptSlide) {
                  jumpToSlideId(conceptSlide.id);
                }
              }}
              onAskAboutBlock={(_prompt, contextLabel) => {
                setQuestionText('');
                setCustomAnchorLabel(contextLabel);
                setShowQuestionModal(true);
                window.setTimeout(() => {
                  questionInputRef.current?.focus();
                }, 20);
              }}
            />
          )}

          {currentSlide.kind === 'concept' && (
            <ConceptSlide
              concept={
                doc.concepts.find((c) => c.id === currentSlide.refId) ??
                doc.concepts[0] ??
                null
              }
              doc={doc}
            />
          )}

          {currentSlide.kind === 'trace-step' && (
            <TraceStepSlide
              doc={doc}
              trace={traceContext.trace}
              step={traceContext.step}
              file={traceContext.file}
              spotlightEnabled={spotlightEnabled}
              predictMode={predictMode}
              stepRevealed={stepRevealed}
              inspectorOpen={inspectorOpen}
              laserLine={laserLine}
              onToggleInspector={toggleInspector}
              onRevealStep={revealStep}
              onToggleLaserLine={handleToggleLaserLine}
              onClearLaser={handleClearLaser}
              onJumpToRef={handleJumpToRef}
              onPeekBranch={handlePeekBranch}
            />
          )}

          {currentSlide.kind === 'decisions' && (
            <DecisionsSlide doc={doc} isAuthorMode={isAuthorMode} />
          )}

          {currentSlide.kind === 'verification' && (
            <VerificationSlide doc={doc} isAuthorMode={isAuthorMode} />
          )}

          {currentSlide.kind === 'qa' && (
            <QaSlide doc={doc} onCaptureClick={openQuestionCapture} />
          )}
        </section>

        {showStoryRail && (
          <div
            className="contents"
            style={{ '--cc-bg-shell': 'var(--cc-bg-rail)' } as CSSProperties}
          >
            <StoryRailPanel
              doc={doc}
              deckSlides={deckSlides}
              activeSlides={activeSlides}
              currentSlide={currentSlide}
              isAuthorMode={isAuthorMode}
              hasCustomDeck={hasCustomDeck}
              mobileOpen={isMobileStoryRailOpen}
              editingSlideId={editingSlideId}
              newSlideKind={newSlideKind}
              onClose={closeStoryRail}
              onResetAutoDeck={handleResetAutoDeck}
              onChangeNewSlideKind={setNewSlideKind}
              onAddSlide={handleAddSlide}
              onAddOmittedTraceSteps={handleAddOmittedTraceSteps}
              onPatchSlide={handlePatchSlide}
              onToggleSlideEnabled={handleToggleSlideEnabled}
              onDeleteSlide={handleDeleteSlide}
              onMoveSlide={handleMoveSlide}
              onSetEditingSlideId={setEditingSlideId}
              onJumpToSlideId={jumpToSlideId}
            />
          </div>
        )}
      </div>

      {showNotes && (
        <PresenterNotesDrawer
          safeIndex={safeIndex}
          presenterNotes={currentSlide.presenterNotes}
          isAuthorMode={isAuthorMode}
          onUpdateNotes={handleUpdateCurrentNotes}
          onHide={() => setShowNotes(false)}
        />
      )}

      {branchPeek && (
        <BranchPeekModal
          doc={doc}
          branchPeek={branchPeek}
          activeSlides={activeSlides}
          onClose={closeBranchPeek}
          onJumpToSlideId={jumpToSlideId}
        />
      )}

      <PresenterFooter
        safeIndex={safeIndex}
        totalSlides={activeSlides.length}
        isCodeSlide={isCodeSlide}
        changelistId={doc.vcs.changelistId}
        targetMinutes={targetMinutes}
        onPrev={goPrev}
        onNext={goNext}
      />

      {showQuestionModal && (
        <QuickQuestionModal
          questionInputRef={questionInputRef}
          questionText={questionText}
          askedBy={askedBy}
          customAnchorLabel={customAnchorLabel}
          onChangeQuestionText={setQuestionText}
          onChangeAskedBy={setAskedBy}
          onChangeCustomAnchorLabel={setCustomAnchorLabel}
          onSubmit={handleSubmitQuestion}
          onClose={closeQuestionModal}
        />
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteSlide)}
        tone="danger"
        title="Delete slide?"
        description={
          pendingDeleteSlide
            ? `Remove "${pendingDeleteSlide.title || SLIDE_KIND_META[pendingDeleteSlide.kind].label}" from this presentation deck? You can restore it with Undo.`
            : ''
        }
        confirmLabel="Delete Slide"
        cancelLabel="Cancel"
        onCancel={() => setPendingDeleteSlide(null)}
        onConfirm={confirmDeleteSlide}
      />
    </div>
  );
}
