import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  CornerDownRight,
  Crosshair,
  Eye,
  EyeOff,
  FileCode2,
  FileDiff,
  Flag,
  GitBranch,
  HelpCircle,
  Layers,
  Lightbulb,
  Loader2,
  Pencil,
  RotateCcw,
  Sparkles,
  Variable,
  Workflow,
  X,
} from 'lucide-react';
import type {
  AssumptionItem,
  CodeFile,
  ConceptBreakdown,
  DebugTrace,
  QAItem,
  StackFrame,
  TraceBranch,
  TraceStep,
} from '@shared/schema';
import {
  getRiskStatusMeta,
  isOpenCriticalRisk,
  isRiskHandled,
  isRiskPending,
  sortRisksActionFirst,
} from '@shared/riskSemantics';
import { RichProse, renderInlineMarkdown } from '@/lib/markdown';
import { useReadingDepth } from '@/lib/readingDepth';
import {
  buildTraceStepRecallKey,
  loadDocRecallMap,
  saveDocRecallEntry,
  subscribeRecallChanges,
} from '@/lib/recallStore';
import {
  PredictVerifyCard,
  type PredictVerifyPinpointState,
} from '../code/PredictVerifyCard';
import { useIsDesktop } from '../shell/useIsDesktop';
import {
  DEFAULT_RECHECK_REASON,
  formatPinpointDirectionHint,
  type FocusedLineState,
  type MobilePane,
  type PinpointChallengeState,
} from './types';
import {
  computeStepFlowEntries,
  findInspectedCallerFrame,
  formatMethodCall,
  type StepFlowEntry,
} from './executionFlow';
import {
  BOUNDARY_SHIFT_BADGE_CLASS,
  FlowTransitionIcon,
  getFlowTransitionVisual,
} from './flowVisuals';
import { VariableTimeline, WatchScopeBadge } from './VariableTimeline';

export interface InspectorPaneProps {
  docId?: string;
  traces: DebugTrace[];
  concepts: ConceptBreakdown[];
  activeTrace: DebugTrace | null;
  currentStep: TraceStep | null;
  safeStepIdx: number;
  activeFile: CodeFile | null;
  fileAssumptions: AssumptionItem[];
  fileQas: QAItem[];
  isAuthorMode: boolean;
  canUpdateTrace: boolean;
  generatingTraces?: boolean;
  showLeftRail?: boolean;
  showRightRail: boolean;
  mobilePane: MobilePane;
  predictMode?: boolean;
  stepRevealed?: boolean;
  pinpointChallenge?: PinpointChallengeState | null;
  stepFlowEntries?: readonly StepFlowEntry[];
  focusedLine?: FocusedLineState | null;
  panelId?: string;
  tabId?: string;
  onGenerateTraces?: () => void;
  onOpenInDiff?: (fileId: string, line?: number) => void;
  onRevealStep?: () => void;
  onStartPinpoint?: () => void;
  onRevealPinpoint?: () => void;
  onRetryPinpoint?: () => void;
  onCancelPinpoint?: () => void;
  onSelectStep?: (index: number) => void;
  onSelectStackFrame?: (frame: StackFrame) => void;
  onOpenFlowGraph?: () => void;
  onMarkStepVerified: () => void;
  onEditStep: () => void;
  onAskAboutCode: (prompt: string, contextLabel: string) => void;
  onJumpToBranch: (branch: TraceBranch) => void;
  onOpenAuditRisks?: () => void;
  onUpdateRiskStatus?: (riskId: string, status: AssumptionItem['status']) => void;
  onFocusLineAndPeekRisk: (risk: AssumptionItem) => void;
  onFocusLineAndPeekQa: (qa: QAItem) => void;
  onPeekConcept: (conceptId: string) => void;
}

export function InspectorPane({
  docId = '',
  traces,
  concepts,
  activeTrace,
  currentStep,
  safeStepIdx,
  activeFile,
  fileAssumptions,
  fileQas,
  isAuthorMode,
  canUpdateTrace,
  generatingTraces = false,
  showLeftRail = true,
  showRightRail,
  mobilePane,
  predictMode = false,
  stepRevealed = false,
  pinpointChallenge = null,
  stepFlowEntries,
  focusedLine = null,
  panelId = 'debugger-pane-inspector',
  tabId = 'debugger-pane-tab-inspector',
  onGenerateTraces,
  onOpenInDiff,
  onRevealStep,
  onStartPinpoint,
  onRevealPinpoint,
  onRetryPinpoint,
  onCancelPinpoint,
  onSelectStep,
  onSelectStackFrame,
  onOpenFlowGraph,
  onMarkStepVerified,
  onEditStep,
  onAskAboutCode,
  onJumpToBranch,
  onOpenAuditRisks,
  onUpdateRiskStatus,
  onFocusLineAndPeekRisk,
  onFocusLineAndPeekQa,
  onPeekConcept,
}: InspectorPaneProps) {
  const isDesktop = useIsDesktop();
  const [readingDepth] = useReadingDepth();
  const isSkimMode = readingDepth === 'skim';
  const hasOpenCriticalRisk = useMemo(
    () => fileAssumptions.some(isOpenCriticalRisk),
    [fileAssumptions]
  );
  const hasUnansweredQa = useMemo(
    () => fileQas.some((q) => q.status === 'unanswered'),
    [fileQas]
  );

  const recallEntryId =
    activeTrace && currentStep ? buildTraceStepRecallKey(activeTrace.id, currentStep.id) : '';
  const stepKey = `${activeTrace?.id ?? ''}:${currentStep?.id ?? ''}:${safeStepIdx}`;
  const isMasked = Boolean(predictMode && !stepRevealed);
  const traceSteps = activeTrace?.steps ?? [];
  const effectiveFlowEntries = useMemo(
    () =>
      stepFlowEntries ?? computeStepFlowEntries(activeTrace, activeFile ? [activeFile] : []),
    [stepFlowEntries, activeTrace, activeFile]
  );
  const currentFlowEntry = effectiveFlowEntries[safeStepIdx] ?? null;
  const nextFlowEntry = effectiveFlowEntries[safeStepIdx + 1] ?? null;
  const inspectedCallerFrame = useMemo(
    () => findInspectedCallerFrame(currentFlowEntry, focusedLine),
    [currentFlowEntry, focusedLine]
  );
  const hasPinpointCheck = Boolean(currentStep?.checkPrompt?.pinpoint);
  const isStepPinpointActive = Boolean(
    hasPinpointCheck &&
      pinpointChallenge?.active &&
      (!pinpointChallenge.recallKey ||
        (Boolean(recallEntryId) && pinpointChallenge.recallKey === recallEntryId))
  );
  const isExternalPinpointActive = Boolean(pinpointChallenge?.active && !isStepPinpointActive);
  const externalPinpointRecallKey = isExternalPinpointActive
    ? (pinpointChallenge?.recallKey ?? '')
    : '';
  const isExternalPinpointResolved = Boolean(
    isExternalPinpointActive &&
      (pinpointChallenge!.status === 'correct' || pinpointChallenge!.status === 'revealed')
  );

  const [watchViewMode, setWatchViewMode] = useState<'current' | 'timeline'>('current');
  const [whyExpanded, setWhyExpanded] = useState(false);
  const [quickPrediction, setQuickPrediction] = useState('');
  const [showExternalPinpointHint, setShowExternalPinpointHint] = useState(false);
  const [externalSavedGrade, setExternalSavedGrade] = useState<'got-it' | 'review' | null>(null);
  const [checkResolved, setCheckResolved] = useState(false);

  const hasActiveUnrevealedCheck = Boolean(
    isMasked ||
      (currentStep?.checkPrompt && !checkResolved) ||
      (isExternalPinpointActive && !isExternalPinpointResolved)
  );
  const stepStartsWithUnrevealedCheck = Boolean(
    isMasked ||
      Boolean(currentStep?.checkPrompt) ||
      (isExternalPinpointActive && !isExternalPinpointResolved)
  );

  const [openSections, setOpenSections] = useState(() => ({
    branches: !isSkimMode && !hasActiveUnrevealedCheck,
    watch: !isMasked,
    risks: fileAssumptions.some(isOpenCriticalRisk),
    qa: !isSkimMode && fileQas.some((q) => q.status === 'unanswered'),
    concepts: false,
  }));
  const prevActiveFileIdRef = useRef<string | undefined>(activeFile?.id);
  const prevHasOpenCriticalRef = useRef<boolean>(hasOpenCriticalRisk);
  const prevHasUnansweredQaRef = useRef<boolean>(hasUnansweredQa);
  useEffect(() => {
    const fileChanged = prevActiveFileIdRef.current !== activeFile?.id;
    const prevCritical = prevHasOpenCriticalRef.current;
    const prevUnanswered = prevHasUnansweredQaRef.current;

    prevActiveFileIdRef.current = activeFile?.id;
    prevHasOpenCriticalRef.current = hasOpenCriticalRisk;
    prevHasUnansweredQaRef.current = hasUnansweredQa;

    if (fileChanged) {
      setOpenSections((prev) => ({
        ...prev,
        risks: hasOpenCriticalRisk,
        qa: !isSkimMode && hasUnansweredQa,
      }));
      return;
    }

    const shouldExpandRisks = !prevCritical && hasOpenCriticalRisk;
    const shouldExpandQa = !isSkimMode && !prevUnanswered && hasUnansweredQa;
    if (shouldExpandRisks || shouldExpandQa) {
      setOpenSections((prev) => {
        const nextRisks = shouldExpandRisks ? true : prev.risks;
        const nextQa = shouldExpandQa ? true : prev.qa;
        if (nextRisks === prev.risks && nextQa === prev.qa) return prev;
        return { ...prev, risks: nextRisks, qa: nextQa };
      });
    }
  }, [activeFile?.id, hasOpenCriticalRisk, hasUnansweredQa, isSkimMode]);

  const prevStepKeyRef = useRef<string>(stepKey);
  const prevReadingDepthRef = useRef(readingDepth);
  const prevIsMaskedRef = useRef<boolean>(isMasked);
  const prevHasActiveCheckRef = useRef<boolean>(hasActiveUnrevealedCheck);
  useEffect(() => {
    const stepChanged = prevStepKeyRef.current !== stepKey;
    const depthChanged = prevReadingDepthRef.current !== readingDepth;
    const maskedChanged = prevIsMaskedRef.current !== isMasked;
    const checkActivated = !prevHasActiveCheckRef.current && hasActiveUnrevealedCheck;

    prevStepKeyRef.current = stepKey;
    prevReadingDepthRef.current = readingDepth;
    prevIsMaskedRef.current = isMasked;
    prevHasActiveCheckRef.current = hasActiveUnrevealedCheck;

    if (!stepChanged && !depthChanged && !maskedChanged && !checkActivated) {
      return;
    }

    setOpenSections((prev) => {
      let nextBranches = prev.branches;
      let nextWatch = prev.watch;
      let nextQa = prev.qa;

      if (stepChanged) {
        nextBranches = !isSkimMode && !stepStartsWithUnrevealedCheck;
        nextWatch = !isMasked;
        if (!isSkimMode && hasUnansweredQa) {
          nextQa = true;
        }
      } else {
        if (depthChanged) {
          nextBranches = !isSkimMode && !hasActiveUnrevealedCheck;
          nextQa = !isSkimMode && hasUnansweredQa;
        }
        if (maskedChanged) {
          nextWatch = !isMasked;
          if (isMasked) {
            nextBranches = false;
          }
        }
        if (checkActivated) {
          nextBranches = false;
        }
      }

      if (nextBranches === prev.branches && nextWatch === prev.watch && nextQa === prev.qa) {
        return prev;
      }
      return {
        ...prev,
        branches: nextBranches,
        watch: nextWatch,
        qa: nextQa,
      };
    });
  }, [
    stepKey,
    readingDepth,
    isSkimMode,
    isMasked,
    hasActiveUnrevealedCheck,
    stepStartsWithUnrevealedCheck,
    hasUnansweredQa,
  ]);

  const syncExternalSavedRecall = useCallback(() => {
    if (!docId || !externalPinpointRecallKey) {
      setExternalSavedGrade(null);
      return;
    }
    const existingExt = loadDocRecallMap(docId)[externalPinpointRecallKey];
    setExternalSavedGrade(
      existingExt && (existingExt.selfGrade === 'got-it' || existingExt.selfGrade === 'review')
        ? existingExt.selfGrade
        : null
    );
  }, [docId, externalPinpointRecallKey]);

  useEffect(() => {
    setShowExternalPinpointHint(false);
    syncExternalSavedRecall();
  }, [docId, externalPinpointRecallKey, isExternalPinpointActive, syncExternalSavedRecall]);

  useEffect(() => {
    setQuickPrediction('');
    setCheckResolved(false);
  }, [docId, stepKey]);

  useEffect(() => {
    setWhyExpanded(false);
  }, [stepKey, isSkimMode]);

  useEffect(() => {
    return subscribeRecallChanges(syncExternalSavedRecall);
  }, [syncExternalSavedRecall]);

  const toggleSection = useCallback((section: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [section]: !prev[section] }));
  }, []);

  const handleRevealStepState = useCallback(() => {
    onRevealStep?.();
  }, [onRevealStep]);

  const handleExternalPinpointSelfGrade = useCallback(
    (grade: 'got-it' | 'review') => {
      setExternalSavedGrade(grade);
      if (!docId || !externalPinpointRecallKey || !pinpointChallenge) return;
      const existing = loadDocRecallMap(docId)[externalPinpointRecallKey];
      const resolvedLine =
        pinpointChallenge.pickedLine ?? pinpointChallenge.targetLines[0] ?? existing?.selectedLine;
      saveDocRecallEntry(docId, {
        id: externalPinpointRecallKey,
        label: pinpointChallenge.label || 'Code Pinpoint Check',
        prediction:
          existing?.prediction || (resolvedLine !== undefined ? `Line ${resolvedLine}` : ''),
        selfGrade: grade,
        ...(existing?.selectedOptionId ? { selectedOptionId: existing.selectedOptionId } : {}),
        ...(resolvedLine !== undefined ? { selectedLine: resolvedLine } : {}),
        ...(pinpointChallenge.attemptCount > 0
          ? { attemptCount: pinpointChallenge.attemptCount }
          : existing?.attemptCount !== undefined
            ? { attemptCount: existing.attemptCount }
            : {}),
        updatedAt: new Date().toISOString(),
      });
    },
    [docId, externalPinpointRecallKey, pinpointChallenge]
  );

  const linkedConcepts = useMemo(() => {
    const ids = currentStep?.linkedConceptIds ?? [];
    return ids
      .map((cid) => concepts.find((c) => c.id === cid))
      .filter((c): c is ConceptBreakdown => Boolean(c));
  }, [currentStep?.linkedConceptIds, concepts]);

  const sortedFileAssumptions = useMemo(
    () => sortRisksActionFirst(fileAssumptions),
    [fileAssumptions]
  );
  const todoRiskCount = useMemo(
    () => sortedFileAssumptions.filter((r) => r.status === 'flagged').length,
    [sortedFileAssumptions]
  );
  const needsCheckRiskCount = useMemo(
    () => sortedFileAssumptions.filter((r) => r.status === 'unverified').length,
    [sortedFileAssumptions]
  );
  const pendingRiskCount = useMemo(
    () => sortedFileAssumptions.filter(isRiskPending).length,
    [sortedFileAssumptions]
  );
  const handledRiskCount = useMemo(
    () => sortedFileAssumptions.filter(isRiskHandled).length,
    [sortedFileAssumptions]
  );

  const mutatedWatchCount = currentStep
    ? currentStep.watches.filter((w) => w.changed).length
    : 0;

  const timelineVarCount = useMemo(() => {
    const names = new Set<string>();
    for (const s of traceSteps) {
      for (const w of s.watches) {
        names.add(w.name);
      }
    }
    return names.size;
  }, [traceSteps]);

  const stepPinpointState: PredictVerifyPinpointState | null =
    isStepPinpointActive && pinpointChallenge
      ? {
          active: pinpointChallenge.active,
          status: pinpointChallenge.status,
          pickedLine: pinpointChallenge.pickedLine,
          targetLines: pinpointChallenge.targetLines,
          explanation: pinpointChallenge.explanation,
        }
      : null;

  const isStepPinpointPicking = Boolean(
    isStepPinpointActive &&
      (pinpointChallenge?.status === 'picking' || pinpointChallenge?.status === 'miss')
  );
  const isExternalPinpointPicking = Boolean(
    isExternalPinpointActive &&
      (pinpointChallenge?.status === 'picking' || pinpointChallenge?.status === 'miss')
  );
  const isAnyPinpointPicking = isStepPinpointPicking || isExternalPinpointPicking;
  const externalPinpointLine =
    isExternalPinpointActive && pinpointChallenge
      ? (pinpointChallenge.pickedLine ?? pinpointChallenge.targetLines[0] ?? null)
      : null;
  const externalPinpointMissHint =
    isExternalPinpointActive &&
    pinpointChallenge?.status === 'miss' &&
    pinpointChallenge.pickedLine !== null
      ? formatPinpointDirectionHint(pinpointChallenge.pickedLine, pinpointChallenge.targetLines)
      : null;

  return (
    <section
      id={panelId}
      role={isDesktop ? undefined : 'tabpanel'}
      aria-labelledby={isDesktop ? undefined : tabId}
      aria-label={isDesktop ? 'Step inspector' : undefined}
      data-scroll-primary={mobilePane === 'inspector' ? 'true' : undefined}
      data-scroll-label="Inspector"
      data-reading-depth={readingDepth}
      className={`${
        mobilePane === 'inspector' ? 'flex' : 'hidden'
      } ${showRightRail ? 'lg:flex' : 'lg:hidden'} flex-col min-h-0 bg-[var(--cc-bg-rail)] overflow-y-auto pb-16 lg:pb-6 lg:cc-overscroll-contain`}
    >
      <div className="divide-y divide-[var(--cc-border-subtle)]">
        {/* External Callout Pinpoint Check Card */}
        {isExternalPinpointActive && pinpointChallenge && (
          <div
            className={`${!isExternalPinpointResolved ? 'lg:hidden ' : ''}p-4`}
            data-external-pinpoint-card="true"
          >
            <div
              className={`rounded-lg border p-3 space-y-2.5 text-xs transition-colors ${
                pinpointChallenge.status === 'correct'
                  ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)]'
                  : pinpointChallenge.status === 'revealed'
                    ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)]'
                    : 'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="font-display text-xs font-semibold tracking-tight text-[var(--cc-violet)] inline-flex items-center gap-1">
                    <Crosshair className="w-3.5 h-3.5 shrink-0" />
                    Pinpoint Check
                  </span>
                  <span
                    data-pinpoint-status={
                      pinpointChallenge.status === 'correct'
                        ? 'correct'
                        : pinpointChallenge.status === 'revealed'
                          ? 'revealed'
                          : undefined
                    }
                    className={`font-mono text-[10px] uppercase tracking-wider font-semibold tabular-nums px-1.5 py-0.5 rounded-full border leading-none ${
                      isExternalPinpointResolved ? 'inline-flex' : 'inline-flex lg:hidden'
                    } items-center gap-1 ${
                      pinpointChallenge.status === 'correct'
                        ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                        : pinpointChallenge.status === 'revealed' ||
                            pinpointChallenge.status === 'miss'
                          ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                          : 'border-[var(--cc-violet-border)] bg-[var(--cc-bg-surface)] text-[var(--cc-violet)]'
                    }`}
                  >
                    {pinpointChallenge.status === 'correct'
                      ? `Matched · L${externalPinpointLine}`
                      : pinpointChallenge.status === 'revealed'
                        ? `Revealed · L${externalPinpointLine}`
                        : pinpointChallenge.status === 'miss'
                          ? 'Miss'
                          : 'Picking'}
                  </span>
                </div>
                {onCancelPinpoint && (
                  <button
                    type="button"
                    onClick={onCancelPinpoint}
                    aria-label="Close pinpoint check"
                    className={`cc-btn-ghost min-w-6 min-h-6 ${
                      isExternalPinpointResolved ? 'inline-flex' : 'inline-flex lg:hidden'
                    } items-center justify-center p-1 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] shrink-0`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <h3 className="font-display text-sm font-semibold text-[var(--cc-text-primary)] leading-snug">
                  {renderInlineMarkdown(pinpointChallenge.label || 'Code Pinpoint Check')}
                </h3>
                <p
                  className={`${
                    isExternalPinpointResolved ? '' : 'lg:hidden '
                  }text-xs text-[var(--cc-text-secondary)] leading-relaxed`}
                >
                  {renderInlineMarkdown(pinpointChallenge.prompt)}
                </p>
              </div>

              {pinpointChallenge.hint && !isExternalPinpointResolved && (
                <div className="lg:hidden space-y-1">
                  <button
                    type="button"
                    onClick={() => setShowExternalPinpointHint((v) => !v)}
                    aria-expanded={showExternalPinpointHint}
                    aria-controls="inspector-external-pinpoint-hint"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] transition-colors"
                  >
                    <Lightbulb className="w-3 h-3 text-[var(--cc-signal)] shrink-0" />
                    {showExternalPinpointHint ? 'Hide hint' : 'Hint'}
                  </button>
                  {showExternalPinpointHint && (
                    <div
                      id="inspector-external-pinpoint-hint"
                      className="border-t border-[var(--cc-signal-border)]/60 pt-1.5 text-[11px] text-[var(--cc-text-secondary)] leading-relaxed"
                    >
                      {renderInlineMarkdown(pinpointChallenge.hint)}
                    </div>
                  )}
                </div>
              )}

              {externalPinpointMissHint && (
                <p className="lg:hidden text-[11px] font-mono tabular-nums text-[var(--cc-signal)] leading-snug">
                  {externalPinpointMissHint}
                </p>
              )}

              {isExternalPinpointResolved && pinpointChallenge.explanation && (
                <div
                  className={`pt-2 border-t text-[11.5px] text-[var(--cc-text-primary)] leading-relaxed ${
                    pinpointChallenge.status === 'revealed'
                      ? 'border-[var(--cc-signal-border)]/60'
                      : 'border-[var(--cc-positive-border)]/60'
                  }`}
                >
                  <RichProse text={pinpointChallenge.explanation} compact />
                </div>
              )}

              {isExternalPinpointResolved && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleExternalPinpointSelfGrade('got-it')}
                    aria-pressed={externalSavedGrade === 'got-it'}
                    className={`cc-touch-pill flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                      externalSavedGrade === 'got-it'
                        ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] font-semibold'
                        : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)]'
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    Got it
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExternalPinpointSelfGrade('review')}
                    aria-pressed={externalSavedGrade === 'review'}
                    className={`cc-touch-pill flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                      externalSavedGrade === 'review'
                        ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold'
                        : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)]'
                    }`}
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    Review again
                  </button>
                </div>
              )}

              <div
                className={`${
                  isExternalPinpointResolved ? 'flex' : 'flex lg:hidden'
                } items-center gap-1.5`}
              >
                {isExternalPinpointPicking && onRevealPinpoint && (
                  <button
                    type="button"
                    onClick={onRevealPinpoint}
                    className="cc-btn-secondary cc-touch-pill flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px]"
                  >
                    <Eye className="w-3 h-3 text-[var(--cc-accent)] shrink-0" />
                    Reveal Answer
                  </button>
                )}
                {pinpointChallenge.status !== 'picking' && onRetryPinpoint && (
                  <button
                    type="button"
                    onClick={onRetryPinpoint}
                    className="cc-btn-secondary cc-touch-pill flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px]"
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    Retry
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {!currentStep && (
          <div className="p-4">
            <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-4 space-y-3">
              <div className="space-y-1">
                <h2 className="font-display text-sm font-semibold text-[var(--cc-text-primary)] leading-snug">
                  No execution trace yet
                </h2>
                <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
                  Traces walk line-by-line through how state changes across files.
                </p>
              </div>
              {((isAuthorMode && onGenerateTraces) || (activeFile && onOpenInDiff)) && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {isAuthorMode && onGenerateTraces && (
                    <button
                      type="button"
                      onClick={onGenerateTraces}
                      disabled={generatingTraces}
                      className="cc-btn-ai cc-touch-pill inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-50"
                    >
                      {generatingTraces ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      )}
                      {generatingTraces ? 'Generating…' : 'Generate AI Traces'}
                    </button>
                  )}
                  {activeFile && onOpenInDiff && (
                    <button
                      type="button"
                      onClick={() => onOpenInDiff(activeFile.id)}
                      className="cc-btn-secondary cc-touch-pill inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs"
                    >
                      <FileDiff className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
                      View Diff
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {currentStep && (
          <>
            {/* Step Narrative */}
            <div className={isSkimMode ? 'p-3 space-y-2' : 'p-4 space-y-2.5'}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-mono text-[10.5px] font-semibold tabular-nums leading-none">
                    Step {safeStepIdx + 1} · {currentStep.phase}
                  </span>
                </div>
                {!isAnyPinpointPicking && (
                  <span className="text-xs font-mono text-[var(--cc-text-muted)] tabular-nums">
                    L{currentStep.startLine}–L{currentStep.endLine}
                  </span>
                )}
              </div>

              {currentFlowEntry && !isAnyPinpointPicking && (() => {
                const { transition, activeFrame } = currentFlowEntry;
                const transitionVisual = getFlowTransitionVisual(transition.kind);
                const activeMethodLabel = formatMethodCall(activeFrame.symbol.method);

                return (
                  <div
                    data-testid="inspector-flow-transition"
                    className={`rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] flex flex-wrap items-center gap-1.5 text-[11px] leading-snug ${
                      isSkimMode ? 'px-2 py-1' : 'px-2.5 py-1.5'
                    }`}
                  >
                    {transition.fromStepIndex !== null ? (
                      <>
                        <button
                          type="button"
                          disabled={!onSelectStep}
                          onClick={() => onSelectStep?.(transition.fromStepIndex!)}
                          title={
                            transition.fromMethod
                              ? `Return to Step ${transition.fromStepIndex + 1} (${formatMethodCall(transition.fromMethod)})`
                              : `Return to Step ${transition.fromStepIndex + 1}`
                          }
                          className="cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] font-mono text-[10.5px] font-semibold tabular-nums text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-accent-border)] hover:bg-[var(--cc-accent-soft)] disabled:opacity-70 disabled:cursor-default transition-colors shrink-0"
                        >
                          <span>From S{transition.fromStepIndex + 1}</span>
                        </button>
                        <span className="inline-flex items-center gap-1 min-w-0">
                          <FlowTransitionIcon kind={transition.kind} />
                          <span className={`${transitionVisual.textClassName} shrink-0`}>
                            {transition.label}
                          </span>
                          <span
                            className="font-mono text-[11px] font-semibold text-[var(--cc-text-primary)] truncate"
                            title={activeFrame.symbol.full}
                          >
                            {activeMethodLabel}
                          </span>
                        </span>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <FlowTransitionIcon kind={transition.kind} />
                        <span
                          className={`font-mono text-[10.5px] font-medium ${transitionVisual.textClassName} shrink-0`}
                        >
                          Entry ·
                        </span>
                        <span
                          className="font-mono text-[11px] font-semibold text-[var(--cc-text-primary)] truncate"
                          title={activeFrame.symbol.full}
                        >
                          {activeMethodLabel}
                        </span>
                      </span>
                    )}

                    {transition.boundaryShift && (
                      <span
                        data-testid="inspector-boundary-shift"
                        title={`Execution boundary shift: ${transition.boundaryShift.from} → ${transition.boundaryShift.to}`}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border ${BOUNDARY_SHIFT_BADGE_CLASS} font-mono text-[10px] font-semibold leading-none max-w-full truncate`}
                      >
                        <span className="truncate">
                          {transition.boundaryShift.from} → {transition.boundaryShift.to}
                        </span>
                      </span>
                    )}

                    {transition.fileChanged && (
                      <span
                        title={`Switched file to ${currentFlowEntry.fileLabel}`}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-muted)] font-mono text-[10px] font-medium leading-none shrink-0"
                      >
                        <FileCode2 className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        <span>File jump</span>
                      </span>
                    )}
                  </div>
                );
              })()}

              {currentStep.needsRecheck && (
                <div
                  role="status"
                  data-recheck-notice="true"
                  className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-2.5 py-2 text-xs"
                >
                  <div className="flex items-start gap-1.5 min-w-0 flex-1">
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] font-semibold text-[var(--cc-signal)] leading-snug">
                        Outdated · Needs re-check
                      </div>
                      <p className="text-[11.5px] text-[var(--cc-text-secondary)] leading-snug">
                        {renderInlineMarkdown(
                          currentStep.recheckReason?.trim() || DEFAULT_RECHECK_REASON,
                          { glossary: false }
                        )}
                      </p>
                    </div>
                  </div>
                  {isAuthorMode && activeTrace && canUpdateTrace && (
                    <button
                      type="button"
                      onClick={onMarkStepVerified}
                      title="Clear re-check warning on this step"
                      className="cc-touch-pill shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[10.5px] font-semibold text-[var(--cc-positive)] hover:brightness-110 leading-tight transition-all"
                    >
                      <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                      Mark verified
                    </button>
                  )}
                </div>
              )}

              <h2 className="font-display text-base font-semibold tracking-tight text-[var(--cc-text-primary)] leading-snug">
                {currentStep.title}
              </h2>

              {isSkimMode ? (
                <p className="text-xs text-[var(--cc-text-secondary)] leading-snug line-clamp-2">
                  {renderInlineMarkdown(currentStep.narrative)}
                </p>
              ) : (
                <RichProse
                  text={currentStep.narrative}
                  compact
                  className="text-xs text-[var(--cc-text-secondary)] leading-relaxed"
                />
              )}

              {(!showLeftRail || !isDesktop) &&
                currentFlowEntry &&
                currentFlowEntry.framesTopDown.length > 0 &&
                !isAnyPinpointPicking && (
                <nav
                  aria-label="Call chain"
                  data-testid="inspector-compact-call-chain"
                  className={`rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] flex flex-wrap items-center gap-1 ${
                    isSkimMode ? 'px-2 py-1' : 'px-2.5 py-1.5'
                  }`}
                >
                  <span
                    className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)] mr-0.5 shrink-0"
                    title="Execution call chain (entry to active frame)"
                  >
                    <Layers className="w-3 h-3 text-[var(--cc-signal)] shrink-0" aria-hidden="true" />
                    <span>Chain</span>
                  </span>
                  {currentFlowEntry.framesTopDown.map((node, idx) => {
                    const isInspected = inspectedCallerFrame === node;
                    const methodLabel = formatMethodCall(node.symbol.method);
                    const frameTitle = `${node.role}: ${node.symbol.full} (${node.frame.fileName}:${node.frame.line})${
                      node.isExternal ? ' — external to changelist' : ''
                    }`;
                    return (
                      <span
                        key={`${node.frame.fileId}:${node.frame.line}:${node.fnKey}:${node.originalIndex}`}
                        className="inline-flex items-center gap-1 min-w-0 max-w-full"
                      >
                        {idx > 0 && (
                          <ChevronRight
                            className="w-2.5 h-2.5 text-[var(--cc-text-faint)] shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <button
                          type="button"
                          disabled={!onSelectStackFrame}
                          onClick={() => onSelectStackFrame?.(node.frame)}
                          aria-current={
                            isInspected
                              ? 'location'
                              : node.isActiveLeaf && !inspectedCallerFrame
                                ? 'step'
                                : undefined
                          }
                          title={frameTitle}
                          className={`cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[10.5px] leading-none transition-colors max-w-[160px] disabled:cursor-default ${
                            isInspected
                              ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                              : node.isActiveLeaf
                                ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-text-primary)] font-semibold'
                                : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)] hover:bg-[var(--cc-bg-hover)]'
                          } ${node.isExternal ? 'border-dashed opacity-80' : ''}`}
                        >
                          {node.isActiveLeaf && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-[var(--cc-signal)] shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate">{methodLabel}</span>
                        </button>
                      </span>
                    );
                  })}
                </nav>
              )}

              {isMasked && !currentStep.checkPrompt ? (
                <div className="rounded-lg border border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono uppercase tracking-wider text-[10.5px] font-semibold text-[var(--cc-violet)] inline-flex items-center gap-1.5">
                      <EyeOff className="w-3.5 h-3.5 shrink-0" />
                      Predict Mode · State Masked
                    </span>
                  </div>
                  <p className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
                    Predict how state mutates and why this step matters before revealing.
                  </p>
                  <input
                    type="text"
                    value={quickPrediction}
                    onChange={(e) => setQuickPrediction(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleRevealStepState();
                      }
                    }}
                    aria-label="Optional prediction before revealing step state"
                    placeholder="Optional prediction (press Enter to reveal)…"
                    className="cc-input w-full px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleRevealStepState}
                    className="cc-btn-primary cc-touch-pill w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs"
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    Reveal Step State
                  </button>
                </div>
              ) : !isMasked && currentStep.whyThisMatters ? (
                isSkimMode ? (
                  <div className="rounded-lg border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] overflow-hidden">
                    <button
                      type="button"
                      aria-expanded={whyExpanded}
                      aria-controls="inspector-step-why"
                      onClick={() => setWhyExpanded((v) => !v)}
                      className="cc-touch-pill w-full text-left px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2 hover:bg-[var(--cc-bg-hover)]/40 transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-wider text-[10px] font-semibold text-[var(--cc-accent)]">
                        <Lightbulb className="w-3 h-3 shrink-0" aria-hidden="true" />
                        Why this matters
                      </span>
                      {whyExpanded ? (
                        <ChevronDown
                          className="w-3 h-3 text-[var(--cc-text-muted)] shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronRight
                          className="w-3 h-3 text-[var(--cc-text-muted)] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                    {whyExpanded && (
                      <div
                        id="inspector-step-why"
                        className="px-2.5 pb-2 pt-1.5 border-t border-[var(--cc-accent-border)]/60 text-xs text-[var(--cc-text-secondary)] leading-snug"
                      >
                        <RichProse text={currentStep.whyThisMatters} compact />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] px-3 py-2 text-xs text-[var(--cc-text-secondary)] leading-relaxed space-y-1">
                    <div className="inline-flex items-center gap-1 font-mono uppercase tracking-wider text-[10px] font-semibold text-[var(--cc-accent)]">
                      <Lightbulb className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Why</span>
                    </div>
                    <RichProse text={currentStep.whyThisMatters} compact />
                  </div>
                )
              ) : null}

              {/* Predict & Verify Self-Test Card (when step defines checkPrompt) */}
              {currentStep.checkPrompt && (
                <PredictVerifyCard
                  docId={docId}
                  recallEntryId={recallEntryId}
                  recallLabel={
                    activeTrace
                      ? `${activeTrace.title} · Step ${safeStepIdx + 1}: ${currentStep.title}`
                      : currentStep.title
                  }
                  resetKey={stepKey}
                  checkPrompt={currentStep.checkPrompt}
                  fallbackLine={currentStep.startLine}
                  predictMode={predictMode}
                  stepRevealed={stepRevealed}
                  pinpoint={stepPinpointState}
                  hasPinpointCheck={hasPinpointCheck}
                  variant="debugger"
                  onRevealStep={onRevealStep}
                  onStartPinpoint={onStartPinpoint}
                  onRevealPinpoint={onRevealPinpoint}
                  onRetryPinpoint={onRetryPinpoint}
                  onCancelPinpoint={onCancelPinpoint}
                  onResolvedChange={setCheckResolved}
                />
              )}

              {/* Clickable Next Step / End of Trace Flow Footer */}
              {onSelectStep && traceSteps.length > 1 && (
                nextFlowEntry ? (
                  isMasked ? (
                    <button
                      type="button"
                      data-testid="inspector-next-step-preview"
                      data-predict-masked="true"
                      aria-label={`Advance to Step ${nextFlowEntry.stepIndex + 1} (details hidden in Predict Mode)`}
                      onClick={() => onSelectStep(nextFlowEntry.stepIndex)}
                      className={`w-full text-left rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] hover:bg-[var(--cc-bg-elevated)] hover:border-[var(--cc-violet-border)] transition-colors group min-h-[24px] flex items-center justify-between gap-2 ${
                        isSkimMode ? 'px-2.5 py-1.5' : 'px-3 py-2'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] leading-snug">
                          <span className="font-mono font-semibold tabular-nums text-[var(--cc-violet)] shrink-0">
                            Next · S{nextFlowEntry.stepIndex + 1}
                          </span>
                        </div>
                        <div className="text-xs text-[var(--cc-text-muted)] group-hover:text-[var(--cc-text-secondary)] truncate transition-colors inline-flex items-center gap-1.5 max-w-full">
                          <EyeOff
                            className="w-3 h-3 text-[var(--cc-violet)] shrink-0"
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            Hidden in Predict Mode — click to advance
                          </span>
                        </div>
                      </div>
                      <ArrowRight
                        className="w-3.5 h-3.5 text-[var(--cc-text-muted)] group-hover:text-[var(--cc-violet)] group-hover:translate-x-0.5 transition-all shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    (() => {
                      const nextTransitionVisual = getFlowTransitionVisual(
                        nextFlowEntry.transition.kind
                      );
                      const nextMethodLabel = formatMethodCall(
                        nextFlowEntry.activeFrame.symbol.method
                      );
                      return (
                        <button
                          type="button"
                          data-testid="inspector-next-step-preview"
                          onClick={() => onSelectStep(nextFlowEntry.stepIndex)}
                          className={`w-full text-left rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] hover:bg-[var(--cc-bg-elevated)] hover:border-[var(--cc-accent-border)] transition-colors group min-h-[24px] flex items-center justify-between gap-2 ${
                            isSkimMode ? 'px-2.5 py-1.5' : 'px-3 py-2'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] leading-snug">
                              <span className="font-mono font-semibold tabular-nums text-[var(--cc-accent)] shrink-0">
                                Next · S{nextFlowEntry.stepIndex + 1}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 shrink-0 ${nextTransitionVisual.textClassName}`}
                              >
                                <FlowTransitionIcon kind={nextFlowEntry.transition.kind} />
                                <span>{nextFlowEntry.transition.label}</span>
                              </span>
                              <span className="font-mono font-medium text-[var(--cc-text-primary)] truncate">
                                {nextMethodLabel}
                              </span>
                            </div>
                            <div className="text-xs text-[var(--cc-text-secondary)] group-hover:text-[var(--cc-text-primary)] truncate transition-colors">
                              {nextFlowEntry.step.title}
                            </div>
                          </div>
                          <ArrowRight
                            className="w-3.5 h-3.5 text-[var(--cc-text-muted)] group-hover:text-[var(--cc-accent)] group-hover:translate-x-0.5 transition-all shrink-0"
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })()
                  )
                ) : safeStepIdx > 0 ? (
                  <div
                    data-testid="inspector-end-of-trace"
                    className={`rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] flex flex-wrap items-center justify-between gap-2 ${
                      isSkimMode ? 'px-2.5 py-1.5' : 'px-3 py-2'
                    }`}
                  >
                    <span className="font-mono text-[11px] font-medium text-[var(--cc-text-muted)] inline-flex items-center gap-1.5">
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0"
                        aria-hidden="true"
                      />
                      <span>End of trace</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectStep(0)}
                        className="cc-btn-secondary cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium"
                      >
                        <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>Restart S1</span>
                      </button>
                      {onOpenFlowGraph && (
                        <button
                          type="button"
                          onClick={onOpenFlowGraph}
                          className="cc-btn-secondary cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium"
                        >
                          <Workflow
                            className="w-3 h-3 text-[var(--cc-accent)] shrink-0"
                            aria-hidden="true"
                          />
                          <span>Open Flow Graph</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : null
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onAskAboutCode(
                      `Break down Step ${safeStepIdx + 1} ("${currentStep.title}") in simpler terms and explain what would break if this code were changed.`,
                      `Step ${safeStepIdx + 1}: ${currentStep.title}`
                    )
                  }
                  className="cc-btn-ai flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  Ask AI about this step
                </button>
                {isAuthorMode && activeTrace && canUpdateTrace && (
                  <button
                    type="button"
                    onClick={onEditStep}
                    title="Edit this step in Author Mode"
                    aria-label="Edit this step"
                    className="cc-btn-secondary shrink-0 inline-flex lg:hidden items-center gap-1 px-2.5 py-1.5 text-xs"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[var(--cc-signal)]" />
                    Edit
                  </button>
                )}
              </div>
            </div>

            {/* Collapsible What-If Branches */}
            {(currentStep.branches?.length ?? 0) > 0 && (
              <div className="p-4 space-y-2">
                <button
                  type="button"
                  onClick={() => toggleSection('branches')}
                  aria-expanded={openSections.branches}
                  aria-controls="inspector-section-branches"
                  className="w-full flex items-center justify-between gap-2 text-left group rounded py-0.5"
                >
                  <span className="cc-eyebrow text-[var(--cc-signal)] flex items-center gap-1.5 min-w-0 group-hover:text-[var(--cc-text-primary)] transition-colors">
                    {openSections.branches ? (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                    )}
                    <GitBranch className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">What-If Branches</span>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[10px] font-mono font-semibold text-[var(--cc-signal)] leading-none tabular-nums shrink-0">
                      {currentStep.branches!.length}
                    </span>
                  </span>
                  <span className="text-[11px] text-[var(--cc-text-muted)] shrink-0">
                    {openSections.branches ? 'Select to jump' : 'Show'}
                  </span>
                </button>
                {openSections.branches && (
                  <div id="inspector-section-branches" className="space-y-1.5">
                    {currentStep.branches!.map((branch) => {
                      const targetTrace = traces.find((t) => t.id === branch.targetTraceId);
                      const targetStepIdx =
                        targetTrace && branch.targetStepId
                          ? targetTrace.steps.findIndex((s) => s.id === branch.targetStepId)
                          : 0;
                      const toneClasses =
                        branch.tone === 'danger'
                          ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] hover:border-[var(--cc-danger)]'
                          : branch.tone === 'warning'
                            ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] hover:border-[var(--cc-signal)]'
                            : 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] hover:border-[var(--cc-accent)]';
                      const accentTextClass =
                        branch.tone === 'danger'
                          ? 'text-[var(--cc-danger)]'
                          : branch.tone === 'warning'
                            ? 'text-[var(--cc-signal)]'
                            : 'text-[var(--cc-accent)]';
                      return (
                        <button
                          key={branch.id}
                          type="button"
                          onClick={() => onJumpToBranch(branch)}
                          className={`w-full text-left rounded-lg border px-3 py-2 transition-colors text-[var(--cc-text-primary)] ${toneClasses}`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <CornerDownRight className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                              <span className="truncate">{branch.label}</span>
                            </span>
                            <ArrowRight className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                          </div>
                          {branch.condition && (
                            <div className={`mt-1 font-mono text-[11px] font-medium truncate ${accentTextClass}`}>
                              if ({branch.condition})
                            </div>
                          )}
                          {targetTrace && (
                            <div className="mt-1 text-[11px] text-[var(--cc-text-secondary)] truncate">
                              → {targetTrace.title}
                              {targetStepIdx >= 0 ? ` · Step ${targetStepIdx + 1}` : ''}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Collapsible Watch / State Section (open by default) */}
            <div className="p-4 space-y-2.5">
              <button
                type="button"
                onClick={() => toggleSection('watch')}
                aria-expanded={openSections.watch}
                aria-controls="inspector-section-watch"
                className="w-full flex items-center justify-between gap-2 text-left group rounded py-0.5"
              >
                <span className="cc-eyebrow flex items-center gap-1.5 min-w-0 group-hover:text-[var(--cc-text-primary)] transition-colors">
                  {openSections.watch ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                  )}
                  <Variable className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0" />
                  <span>Watch / State</span>
                  <span className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[10px] font-mono text-[var(--cc-text-secondary)] leading-none tabular-nums">
                    {watchViewMode === 'timeline' ? timelineVarCount : currentStep.watches.length}
                  </span>
                </span>
                <span
                  className={`text-[11px] font-mono font-medium tabular-nums shrink-0 ${
                    isMasked && mutatedWatchCount > 0
                      ? 'text-[var(--cc-violet)]'
                      : 'text-[var(--cc-positive)]'
                  }`}
                >
                  {isMasked && mutatedWatchCount > 0
                    ? `${mutatedWatchCount} masked`
                    : `${mutatedWatchCount} mutated`}
                </span>
              </button>

              {openSections.watch && (
                <div id="inspector-section-watch" className="space-y-2">
                  {/* Snapshot vs Cross-Step Timeline Toggle */}
                  <div
                    role="group"
                    aria-label="Watch display mode"
                    className="grid grid-cols-2 gap-1 p-0.5 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)]"
                  >
                    <button
                      type="button"
                      onClick={() => setWatchViewMode('current')}
                      aria-pressed={watchViewMode === 'current'}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                        watchViewMode === 'current'
                          ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] border border-[var(--cc-accent-border)] font-semibold'
                          : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                      }`}
                    >
                      Current Step
                    </button>
                    <button
                      type="button"
                      onClick={() => setWatchViewMode('timeline')}
                      aria-pressed={watchViewMode === 'timeline'}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium tabular-nums transition-colors ${
                        watchViewMode === 'timeline'
                          ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] border border-[var(--cc-accent-border)] font-semibold'
                          : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                      }`}
                    >
                      Timeline (1..{Math.max(1, traceSteps.length)})
                    </button>
                  </div>

                  {watchViewMode === 'timeline' ? (
                    <VariableTimeline
                      steps={traceSteps}
                      safeStepIdx={safeStepIdx}
                      onSelectStep={onSelectStep ?? (() => {})}
                      maskCurrentStep={isMasked}
                      maskFutureSteps={Boolean(predictMode)}
                      onRevealStep={handleRevealStepState}
                    />
                  ) : currentStep.watches.length === 0 ? (
                    <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] px-3 py-2.5 text-xs text-[var(--cc-text-muted)]">
                      No watch variables recorded on this step.
                    </div>
                  ) : (
                    <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] divide-y divide-[var(--cc-border-subtle)]">
                      {currentStep.watches.map((w, idx) => {
                        const valueMasked = Boolean(isMasked && w.changed);
                        return isSkimMode ? (
                          <div
                            key={`${w.name}-${idx}`}
                            data-watch-density="compact"
                            className={`px-2.5 py-1 font-mono text-[11px] flex items-center justify-between gap-2 ${
                              valueMasked
                                ? 'bg-[var(--cc-violet-soft)]'
                                : w.changed
                                  ? 'bg-[var(--cc-positive-soft)]'
                                  : ''
                            }`}
                          >
                            <span className="text-[var(--cc-accent)] font-medium truncate max-w-[45%]">
                              {w.name}
                            </span>
                            <span className="flex items-center gap-1 min-w-0 truncate tabular-nums">
                              {w.previousValue && (
                                <>
                                  <span className="text-[var(--cc-text-muted)] line-through text-[10px] truncate max-w-[80px]">
                                    {w.previousValue}
                                  </span>
                                  <span className="text-[var(--cc-text-muted)] shrink-0">→</span>
                                </>
                              )}
                              {valueMasked ? (
                                <button
                                  type="button"
                                  onClick={handleRevealStepState}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--cc-violet-border)] bg-[var(--cc-bg-surface)] text-[var(--cc-violet)] font-sans text-[10.5px] font-medium hover:brightness-110 transition-all"
                                >
                                  <EyeOff className="w-3 h-3 shrink-0" />
                                  Predict next value…
                                </button>
                              ) : (
                                <span
                                  className={`truncate ${
                                    w.changed
                                      ? 'text-[var(--cc-positive)] font-semibold'
                                      : 'text-[var(--cc-text-primary)]'
                                  }`}
                                >
                                  {w.value}
                                </span>
                              )}
                            </span>
                          </div>
                        ) : (
                          <div
                            key={`${w.name}-${idx}`}
                            className={`px-3 py-2 font-mono text-xs ${
                              valueMasked
                                ? 'bg-[var(--cc-violet-soft)]'
                                : w.changed
                                  ? 'bg-[var(--cc-positive-soft)]'
                                  : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[var(--cc-accent)] font-medium truncate">
                                  {w.name}
                                </span>
                                <WatchScopeBadge scope={w.scope} />
                              </div>
                              {w.type && (
                                <span className="text-[11px] text-[var(--cc-text-muted)] shrink-0">
                                  {w.type}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 flex-wrap tabular-nums">
                              {w.previousValue && (
                                <>
                                  <span className="text-[var(--cc-text-muted)] line-through text-[11px]">
                                    {w.previousValue}
                                  </span>
                                  <span className="text-[var(--cc-text-muted)]">→</span>
                                </>
                              )}
                              {valueMasked ? (
                                <button
                                  type="button"
                                  onClick={handleRevealStepState}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--cc-violet-border)] bg-[var(--cc-bg-surface)] text-[var(--cc-violet)] font-sans text-[11px] font-medium hover:brightness-110 transition-all"
                                >
                                  <EyeOff className="w-3 h-3 shrink-0" />
                                  Predict next value…
                                </button>
                              ) : (
                                <span
                                  className={
                                    w.changed
                                      ? 'text-[var(--cc-positive)] font-semibold'
                                      : 'text-[var(--cc-text-primary)]'
                                  }
                                >
                                  {w.value}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* Collapsible Anchored Risks */}
        {sortedFileAssumptions.length > 0 && (
          <div className="p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => toggleSection('risks')}
                aria-expanded={openSections.risks}
                aria-controls="inspector-section-risks"
                className="flex-1 min-w-0 flex items-center gap-1.5 text-left group rounded py-0.5 flex-wrap"
              >
                {openSections.risks ? (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                )}
                <span
                  className={`cc-eyebrow flex items-center gap-1.5 min-w-0 ${
                    todoRiskCount > 0
                      ? 'text-[var(--cc-danger)]'
                      : needsCheckRiskCount > 0
                        ? 'text-[var(--cc-signal)]'
                        : 'text-[var(--cc-positive)]'
                  }`}
                >
                  {todoRiskCount > 0 ? (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  ) : needsCheckRiskCount > 0 ? (
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">Anchored Risks</span>
                </span>
                {pendingRiskCount > 0 && (
                  <span
                    data-testid="inspector-risks-open-badge"
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold leading-none tabular-nums shrink-0 ${
                      todoRiskCount > 0
                        ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                        : 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]'
                    }`}
                  >
                    {pendingRiskCount} open
                  </span>
                )}
                {handledRiskCount > 0 && (
                  <span
                    data-testid="inspector-risks-handled-badge"
                    className="px-1.5 py-0.5 rounded bg-[var(--cc-positive-soft)]/70 border border-[var(--cc-positive-border)]/70 text-[10px] font-mono font-medium text-[var(--cc-positive)] leading-none tabular-nums shrink-0"
                  >
                    {handledRiskCount} handled
                  </span>
                )}
              </button>
              {onOpenAuditRisks && (
                <button
                  type="button"
                  onClick={onOpenAuditRisks}
                  className={`text-xs font-medium hover:underline shrink-0 ${
                    todoRiskCount > 0
                      ? 'text-[var(--cc-danger)]'
                      : needsCheckRiskCount > 0
                        ? 'text-[var(--cc-signal)]'
                        : 'text-[var(--cc-text-secondary)]'
                  }`}
                >
                  All Risks →
                </button>
              )}
            </div>
            {openSections.risks && (
              <div id="inspector-section-risks" className="space-y-1.5">
                {sortedFileAssumptions.map((risk) => {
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
                        onClick={() => onFocusLineAndPeekRisk(risk)}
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
                            <span className="text-[var(--cc-text-muted)] tabular-nums shrink-0">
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
              </div>
            )}
          </div>
        )}

        {/* Collapsible Anchored Q&A */}
        {fileQas.length > 0 && (
          <div className="p-4 space-y-2">
            <button
              type="button"
              onClick={() => toggleSection('qa')}
              aria-expanded={openSections.qa}
              aria-controls="inspector-section-qa"
              className="w-full flex items-center justify-between gap-2 text-left group rounded py-0.5"
            >
              <span className="cc-eyebrow flex items-center gap-1.5 min-w-0 group-hover:text-[var(--cc-text-primary)] transition-colors">
                {openSections.qa ? (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                )}
                <HelpCircle className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
                <span className="truncate">Notes</span>
                <span className="px-1.5 py-0.5 rounded bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[10px] font-mono font-semibold text-[var(--cc-accent)] leading-none tabular-nums shrink-0">
                  {fileQas.length}
                </span>
              </span>
            </button>
            {openSections.qa && (
              <div id="inspector-section-qa" className="space-y-1.5">
                {fileQas.map((qa) => (
                  <button
                    key={qa.id}
                    type="button"
                    onClick={() => onFocusLineAndPeekQa(qa)}
                    className="w-full text-left rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] hover:bg-[var(--cc-bg-elevated)] p-2.5 space-y-1 transition-colors"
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
                          {qa.status === 'unanswered' ? 'Unanswered' : 'Answered'}
                        </span>
                      </span>
                      {qa.anchor && (
                        <span className="text-[var(--cc-text-muted)] tabular-nums shrink-0">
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
                    <div className="text-xs text-[var(--cc-text-primary)] leading-snug">
                      {renderInlineMarkdown(qa.question, { glossary: false })}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Linked Concepts */}
        {linkedConcepts.length > 0 && (
          <div className="p-4 space-y-2">
            <button
              type="button"
              onClick={() => toggleSection('concepts')}
              aria-expanded={openSections.concepts}
              aria-controls="inspector-section-concepts"
              className="w-full flex items-center justify-between gap-2 text-left group rounded py-0.5"
            >
              <span className="cc-eyebrow flex items-center gap-1.5 min-w-0 group-hover:text-[var(--cc-text-primary)] transition-colors">
                {openSections.concepts ? (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                )}
                <BookOpen className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
                <span className="truncate">Linked Concepts</span>
                <span className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[10px] font-mono text-[var(--cc-text-secondary)] leading-none tabular-nums shrink-0">
                  {linkedConcepts.length}
                </span>
              </span>
            </button>
            {openSections.concepts && (
              <div id="inspector-section-concepts" className="space-y-1.5">
                {linkedConcepts.map((concept) => (
                  <button
                    key={concept.id}
                    type="button"
                    onClick={() => onPeekConcept(concept.id)}
                    className="w-full text-left rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] hover:bg-[var(--cc-bg-elevated)] hover:border-[var(--cc-border-default)] p-2.5 flex items-start gap-2 transition-colors"
                  >
                    <BookOpen className="w-4 h-4 text-[var(--cc-accent)] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--cc-text-primary)] leading-snug">
                        {concept.title}
                      </div>
                      <div className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                        Peek mental model &amp; diagrams →
                      </div>
                    </div>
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
