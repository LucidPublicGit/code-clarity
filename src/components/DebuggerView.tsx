import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileCode2, Info, Upload, X } from 'lucide-react';
import type { AssumptionItem, CodeAnchor, QAItem, StackFrame, TraceBranch } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { countFileCriticalRisks, fileHasFlaggedTodo } from '@shared/reviewGuidance';
import {
  buildTraceStepRecallKey,
  loadDocRecallMap,
  saveDocRecallEntry,
} from '@/lib/recallStore';
import { TraceStepEditor } from './TraceStepEditor';
import { DebuggerControlBar } from './debugger/DebuggerControlBar';
import { FileTreePane } from './debugger/FileTreePane';
import { CodeViewport, useCodeViewportNavigation } from './debugger/CodeViewport';
import { InspectorPane } from './debugger/InspectorPane';
import { DebuggerModals } from './debugger/DebuggerModals';
import {
  buildFileStepLandmarks,
  computeStepFlowEntries,
  countStepsByFile,
  findInspectedCallerFrame,
  formatMethodCall,
  parseStackSymbol,
} from './debugger/executionFlow';
import { useCompactRailCollapse, useIsDesktop } from './shell/useIsDesktop';
import {
  buildFileLocalityData,
  fileMatchesAnchor,
  isLineWithinPinpointTarget,
  type DebuggerTarget,
  type DebuggerViewProps as BaseDebuggerViewProps,
  type DiffDisplayMode,
  type ExternalPinpointRequest,
  type FocusedLineState,
  type InlineQaDraft,
  type MobilePane,
  type PinpointChallengeState,
} from './debugger/types';

export interface DebuggerViewProps extends BaseDebuggerViewProps {
  onUpdateRiskStatus?: (riskId: string, status: AssumptionItem['status']) => void;
  onUpdateRiskMitigation?: (riskId: string, guardOrMitigation: string) => void;
}

export type { DebuggerTarget, ExternalPinpointRequest };

export function DebuggerView({
  doc,
  activeTraceId,
  activeStepIndex,
  debuggerTarget,
  externalPinpoint = null,
  onClearExternalPinpoint,
  shortcutsDisabled = false,
  onOverlayChange,
  checkedFileIds,
  aiProviderLabel,
  onToggleFileReviewed,
  onSelectTrace,
  onSelectStep,
  onJumpToConcept,
  onJumpToQa,
  onOpenAuditRisks,
  onOpenFlowGraph,
  onUpdateRiskStatus,
  onUpdateRiskMitigation,
  onOpenInDiff,
  onAskAboutCode,
  onAddQaAtLine,
  onCreateQaInline,
  isAuthorMode = false,
  generatingTraces = false,
  onGenerateTraces,
  onUpdateTrace,
  onAddTrace,
  onDeleteTrace,
  onJumpToBranch,
  onOpenImport,
}: DebuggerViewProps) {
  const activeTrace =
    doc.traces.find((t) => t.id === activeTraceId) ?? doc.traces[0] ?? null;
  const steps = activeTrace?.steps ?? [];
  const safeStepIdx = Math.min(Math.max(0, activeStepIndex), Math.max(0, steps.length - 1));
  const currentStep = steps[safeStepIdx] ?? null;
  const isDesktop = useIsDesktop();

  const [manualFileId, setManualFileId] = useState<string | null>(null);
  const [focusedLine, setFocusedLine] = useState<FocusedLineState | null>(null);
  const [diffMode, setDiffMode] = useState<DiffDisplayMode>('full');
  const [wrapLines, setWrapLines] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [spotlightEnabled, setSpotlightEnabled] = useState(true);
  const [editingStep, setEditingStep] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState<0.5 | 1 | 1.5>(1);
  const [predictMode, setPredictMode] = useState(false);
  const [stepRevealed, setStepRevealed] = useState(false);
  const [showLeftRail, setShowLeftRail] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [showRightRail, setShowRightRail] = useState(true);
  const [mobilePane, setMobilePane] = useState<MobilePane>('code');
  const [selectedLineNumber, setSelectedLineNumber] = useState<number | null>(null);
  const [pinpointChallenge, setPinpointChallenge] = useState<PinpointChallengeState | null>(null);

  // In-file search state (⌘F / Ctrl+F)
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // In-place locality overlays (no tab hopping)
  const [peekConceptId, setPeekConceptId] = useState<string | null>(null);
  const [peekQaId, setPeekQaId] = useState<string | null>(null);
  const [peekRiskId, setPeekRiskId] = useState<string | null>(null);
  const [inlineQaDraft, setInlineQaDraft] = useState<InlineQaDraft | null>(null);
  const [externalFrameNotice, setExternalFrameNotice] = useState<string | null>(null);
  const [missingPinpointFileNotice, setMissingPinpointFileNotice] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const lastTargetNonceRef = useRef<number>(-1);
  const lastExternalPinpointIdRef = useRef<string | null>(null);
  const prevStepKeyRef = useRef<string>(`${activeTraceId}:${safeStepIdx}`);
  const prevPinpointStepKeyRef = useRef<string>(
    `${activeTrace?.id ?? ''}:${currentStep?.id ?? ''}:${safeStepIdx}`
  );
  const prevAnnouncedStepKeyRef = useRef<string>(
    `${activeTrace?.id ?? ''}:${currentStep?.id ?? ''}:${safeStepIdx}`
  );
  const prevDocIdRef = useRef<string>(doc.id);
  const restartingPlaybackRef = useRef<boolean>(false);
  const focusNonceRef = useRef<number>(1);

  const nextFocusNonce = useCallback(() => {
    focusNonceRef.current += 1;
    return focusNonceRef.current;
  }, []);

  const activeFile = useMemo(() => {
    const targetId = manualFileId ?? currentStep?.fileId ?? doc.files[0]?.id;
    return doc.files.find((f) => f.id === targetId) ?? doc.files[0] ?? null;
  }, [manualFileId, currentStep?.fileId, doc.files]);

  const stepFlowEntries = useMemo(
    () => computeStepFlowEntries(activeTrace, doc.files),
    [activeTrace, doc.files]
  );
  const currentFlowEntry = stepFlowEntries[safeStepIdx] ?? null;
  const fileStepLandmarks = useMemo(
    () => buildFileStepLandmarks(stepFlowEntries, safeStepIdx, activeFile?.id ?? null),
    [stepFlowEntries, safeStepIdx, activeFile?.id]
  );
  const stepCountByFile = useMemo(() => countStepsByFile(activeTrace), [activeTrace]);
  const inspectedCallerFrame = useMemo(
    () => findInspectedCallerFrame(currentFlowEntry, focusedLine),
    [currentFlowEntry, focusedLine]
  );

  const handleJumpToActiveStep = useCallback(() => {
    if (manualFileId && currentStep && manualFileId !== currentStep.fileId) {
      setPinpointChallenge(null);
      onClearExternalPinpoint?.();
    }
    setManualFileId(null);
    setFocusedLine(null);
    setExternalFrameNotice(null);
    setMobilePane('code');
    if (currentStep && currentFlowEntry) {
      const methodLabel = formatMethodCall(currentFlowEntry.activeFrame.symbol.method);
      setLiveAnnouncement(
        `Returned to Step ${safeStepIdx + 1}: ${methodLabel} (line ${currentStep.startLine})`
      );
    }
  }, [manualFileId, currentStep, currentFlowEntry, safeStepIdx, onClearExternalPinpoint]);

  const handleSelectStackFrame = useCallback(
    (frame: StackFrame) => {
      const activeLeaf = currentFlowEntry?.activeFrame.frame ?? null;
      if (
        activeLeaf &&
        !currentFlowEntry?.activeFrame.isExternal &&
        activeLeaf.fileId === frame.fileId &&
        activeLeaf.line === frame.line &&
        activeLeaf.fn === frame.fn
      ) {
        handleJumpToActiveStep();
        return;
      }
      const targetFile = doc.files.find((f) => f.id === frame.fileId);
      if (!targetFile) {
        const frameFileLabel = shortName(frame.fileName || frame.fileId) || 'External file';
        setExternalFrameNotice(
          `External frame (${frameFileLabel}:${frame.line}) is outside the modified files in this changelist.`
        );
        return;
      }
      setExternalFrameNotice(null);
      setManualFileId(targetFile.id);
      setFocusedLine({
        fileId: targetFile.id,
        line: frame.line,
        nonce: nextFocusNonce(),
      });
      setMobilePane('code');
      const callerMethodLabel = formatMethodCall(parseStackSymbol(frame.fn).method);
      setLiveAnnouncement(
        `Inspecting caller frame: ${callerMethodLabel} (${shortName(targetFile.path)}, line ${frame.line})`
      );
    },
    [currentFlowEntry, handleJumpToActiveStep, doc.files, nextFocusNonce]
  );

  const toggleLeftRail = useCallback(() => {
    setShowLeftRail((prev) => {
      const next = !prev;
      if (next && typeof window !== 'undefined' && window.innerWidth < 1280) {
        setShowRightRail(false);
      }
      return next;
    });
  }, []);

  const toggleRightRail = useCallback(() => {
    setShowRightRail((prev) => {
      const next = !prev;
      if (next && typeof window !== 'undefined' && window.innerWidth < 1280) {
        setShowLeftRail(false);
      }
      return next;
    });
  }, []);

  const collapseLeftRail = useCallback(() => setShowLeftRail(false), []);
  useCompactRailCollapse(showLeftRail, showRightRail, collapseLeftRail);

  // Notify parent when any internal Debugger overlay/editor is open (prevents global 'P' shortcut)
  const hasInternalOverlay = Boolean(
    editingStep || peekConceptId || peekRiskId || peekQaId || inlineQaDraft
  );
  useEffect(() => {
    onOverlayChange?.(hasInternalOverlay);
    return () => onOverlayChange?.(false);
  }, [hasInternalOverlay, onOverlayChange]);

  // Reset transient overlays, playback, search, predict mode, and manual file state when switching documents
  useEffect(() => {
    if (prevDocIdRef.current === doc.id) return;
    prevDocIdRef.current = doc.id;
    setManualFileId(null);
    setFocusedLine(null);
    setPredictMode(false);
    setStepRevealed(false);
    setPeekConceptId(null);
    setPeekQaId(null);
    setPeekRiskId(null);
    setInlineQaDraft(null);
    setSearchOpen(false);
    setSearchQuery('');
    setSelectedLineNumber(null);
    setPinpointChallenge(null);
    lastExternalPinpointIdRef.current = null;
    onClearExternalPinpoint?.();
    setExternalFrameNotice(null);
    setMissingPinpointFileNotice(null);
    setEditingStep(false);
    setIsPlaying(false);
    restartingPlaybackRef.current = false;
  }, [doc.id, onClearExternalPinpoint]);

  // Sync viewed file ONLY when the user steps to a different trace/step (never clobbering external debuggerTarget)
  useEffect(() => {
    const nextStepKey = `${activeTraceId}:${safeStepIdx}`;
    const hasNewExternalTarget = Boolean(
      debuggerTarget && debuggerTarget.nonce !== lastTargetNonceRef.current
    );

    if (hasNewExternalTarget && debuggerTarget) {
      lastTargetNonceRef.current = debuggerTarget.nonce;
      prevStepKeyRef.current = nextStepKey;
      setManualFileId(debuggerTarget.fileId);
      setFocusedLine(
        debuggerTarget.line
          ? { fileId: debuggerTarget.fileId, line: debuggerTarget.line, nonce: debuggerTarget.nonce }
          : null
      );
      return;
    }

    if (nextStepKey !== prevStepKeyRef.current) {
      prevStepKeyRef.current = nextStepKey;
      setManualFileId(null);
      setFocusedLine(null);
      setExternalFrameNotice(null);
      setMissingPinpointFileNotice(null);
    }
  }, [activeTraceId, safeStepIdx, debuggerTarget]);

  // Auto-dismiss external stack frame notice after 5 seconds
  useEffect(() => {
    if (!externalFrameNotice) return;
    const timer = window.setTimeout(() => {
      setExternalFrameNotice(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [externalFrameNotice]);

  const handleTogglePlaying = useCallback(() => {
    if (steps.length <= 1) return;
    if (isPlaying) {
      restartingPlaybackRef.current = false;
      setIsPlaying(false);
      setLiveAnnouncement('Auto-play paused');
      return;
    }
    if (predictMode) {
      setLiveAnnouncement('Auto-play is disabled while Predict Mode is active');
      return;
    }
    if (safeStepIdx >= steps.length - 1) {
      restartingPlaybackRef.current = true;
      onSelectStep(0);
    }
    setIsPlaying(true);
    setLiveAnnouncement('Auto-play started');
  }, [isPlaying, predictMode, safeStepIdx, steps.length, onSelectStep]);

  // Close step editor if author mode turns off or trace becomes unavailable
  useEffect(() => {
    if (!isAuthorMode || !activeTrace || !currentStep) {
      setEditingStep(false);
    }
  }, [isAuthorMode, activeTrace, currentStep]);

  // Announce active trace step transitions to assistive technologies
  useEffect(() => {
    const nextKey = `${activeTrace?.id ?? ''}:${currentStep?.id ?? ''}:${safeStepIdx}`;
    if (nextKey === prevAnnouncedStepKeyRef.current) return;
    prevAnnouncedStepKeyRef.current = nextKey;
    if (!currentStep) return;
    const stepFile = doc.files.find((f) => f.id === currentStep.fileId);
    const fileLabel = shortName(stepFile?.path ?? currentStep.fileId);
    const lineRange =
      currentStep.startLine === currentStep.endLine
        ? `line ${currentStep.startLine}`
        : `lines ${currentStep.startLine} to ${currentStep.endLine}`;
    const activeMethod = currentFlowEntry?.activeFrame.symbol.method;
    const methodSuffix =
      activeMethod && activeMethod !== 'anonymous' && activeMethod !== currentStep.title.trim()
        ? ` — ${formatMethodCall(activeMethod)}`
        : '';
    setLiveAnnouncement(
      `Step ${safeStepIdx + 1} of ${steps.length}: ${currentStep.title}${methodSuffix} (${fileLabel}, ${lineRange})`
    );
  }, [activeTrace?.id, currentStep, currentFlowEntry, safeStepIdx, steps.length, doc.files]);

  // Re-mask predictive step state and reset pinpoint challenge whenever advancing/navigating to a different trace or step
  useEffect(() => {
    const nextKey = `${activeTrace?.id ?? ''}:${currentStep?.id ?? ''}:${safeStepIdx}`;
    if (nextKey === prevPinpointStepKeyRef.current) return;
    prevPinpointStepKeyRef.current = nextKey;
    setStepRevealed(false);
    setPinpointChallenge(null);
    onClearExternalPinpoint?.();
  }, [activeTrace?.id, currentStep?.id, safeStepIdx, onClearExternalPinpoint]);

  // Arm spoiler-free pinpoint challenge from an external callout request (Concepts / Q&A)
  useEffect(() => {
    if (!externalPinpoint) {
      lastExternalPinpointIdRef.current = null;
      return;
    }
    if (lastExternalPinpointIdRef.current === externalPinpoint.id) return;
    lastExternalPinpointIdRef.current = externalPinpoint.id;

    const targetFile =
      doc.files.find(
        (f) => f.id === externalPinpoint.fileId || f.path === externalPinpoint.fileId
      ) ?? null;

    if (!targetFile) {
      setPinpointChallenge(null);
      setMissingPinpointFileNotice(
        'Target file for pinpoint check is not present in this changelist.'
      );
      onClearExternalPinpoint?.();
      return;
    }

    setMissingPinpointFileNotice(null);
    setManualFileId(targetFile.id);

    const targetLines = Array.isArray(externalPinpoint.targetLines)
      ? externalPinpoint.targetLines
          .filter((n) => typeof n === 'number' && Number.isFinite(n))
          .map((n) => Math.floor(n))
      : [];

    setDiffMode((prev) => (prev === 'diff' ? 'full' : prev));
    setIsPlaying(false);
    setSearchOpen(false);
    setFocusedLine(null);
    setSelectedLineNumber(null);
    setExternalFrameNotice(null);
    setMobilePane('code');

    const existingAttempts =
      loadDocRecallMap(doc.id)[externalPinpoint.recallKey]?.attemptCount ?? 0;

    setPinpointChallenge({
      active: true,
      prompt: externalPinpoint.prompt,
      pickedLine: null,
      status: 'picking',
      targetLines,
      tolerance: externalPinpoint.tolerance ?? 0,
      explanation: externalPinpoint.explanation,
      hint: externalPinpoint.hint,
      attemptCount: existingAttempts,
      recallKey: externalPinpoint.recallKey,
      label: externalPinpoint.label,
    });
  }, [externalPinpoint, doc.files, doc.id, onClearExternalPinpoint]);

  const handleTogglePredictMode = useCallback(() => {
    setPredictMode((prev) => {
      const next = !prev;
      if (next) {
        setIsPlaying(false);
        setStepRevealed(false);
        setLiveAnnouncement('Predict Mode enabled. Auto-play paused.');
      } else {
        setLiveAnnouncement('Predict Mode disabled.');
      }
      return next;
    });
  }, []);

  // Keyboard shortcuts (cleanly suppressed when modals/overlays/inputs or interactive buttons are focused)
  useEffect(() => {
    if (
      shortcutsDisabled ||
      editingStep ||
      Boolean(inlineQaDraft) ||
      Boolean(peekConceptId) ||
      Boolean(peekRiskId) ||
      Boolean(peekQaId)
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        setMobilePane('code');
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
        return;
      }
      if (e.key === 'Escape' && searchOpen) {
        e.preventDefault();
        setSearchOpen(false);
        return;
      }
      if (e.key === 'Escape' && pinpointChallenge?.active) {
        e.preventDefault();
        setPinpointChallenge(null);
        onClearExternalPinpoint?.();
        return;
      }
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        e.key === 'Escape' &&
        inspectedCallerFrame &&
        !searchOpen &&
        !pinpointChallenge?.active
      ) {
        e.preventDefault();
        handleJumpToActiveStep();
        return;
      }
      if (
        (e.key === '[' || e.key === ']') &&
        !e.altKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !searchOpen &&
        !pinpointChallenge?.active
      ) {
        const frames = currentFlowEntry?.framesTopDown ?? [];
        if (frames.length > 1) {
          const curIdx = inspectedCallerFrame
            ? inspectedCallerFrame.depthFromRoot
            : frames.length - 1;
          let targetIdx = curIdx;
          if (e.key === '[') {
            if (curIdx > 0) {
              let foundIdx = -1;
              for (let i = curIdx - 1; i >= 0; i--) {
                if (!frames[i].isExternal) {
                  foundIdx = i;
                  break;
                }
              }
              targetIdx = foundIdx !== -1 ? foundIdx : curIdx - 1;
            }
          } else if (curIdx < frames.length - 1) {
            for (let i = curIdx + 1; i < frames.length; i++) {
              if (!frames[i].isExternal || i === frames.length - 1) {
                targetIdx = i;
                break;
              }
            }
          }
          if (targetIdx !== curIdx) {
            e.preventDefault();
            if (e.key === ']' && targetIdx === frames.length - 1) {
              handleJumpToActiveStep();
            } else {
              handleSelectStackFrame(frames[targetIdx].frame);
            }
          }
          return;
        }
      }
      if (
        (e.key === 'ArrowRight' || e.key === 'F10') &&
        !e.altKey &&
        !e.metaKey &&
        !e.ctrlKey
      ) {
        if (
          e.key === 'ArrowRight' &&
          typeof target?.closest === 'function' &&
          target.closest('[role="tab"], [role="tablist"]')
        ) {
          return;
        }
        e.preventDefault();
        setIsPlaying(false);
        onSelectStep(Math.min(steps.length - 1, safeStepIdx + 1));
      } else if (e.key === 'ArrowLeft' && !e.altKey && !e.metaKey && !e.ctrlKey) {
        if (
          typeof target?.closest === 'function' &&
          target.closest('[role="tab"], [role="tablist"]')
        ) {
          return;
        }
        e.preventDefault();
        setIsPlaying(false);
        onSelectStep(Math.max(0, safeStepIdx - 1));
      } else if (e.key === ' ' && !e.metaKey && !e.ctrlKey) {
        if (
          typeof target?.closest === 'function' &&
          target.closest('button, a, [role="button"], [role="tab"]')
        ) {
          return;
        }
        e.preventDefault();
        if (predictMode) {
          setLiveAnnouncement('Auto-play is disabled while Predict Mode is active');
          return;
        }
        handleTogglePlaying();
      } else if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setIsPlaying(false);
        onSelectStep(0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutsDisabled,
    editingStep,
    inlineQaDraft,
    peekConceptId,
    peekRiskId,
    peekQaId,
    searchOpen,
    pinpointChallenge,
    onClearExternalPinpoint,
    currentFlowEntry,
    inspectedCallerFrame,
    handleJumpToActiveStep,
    handleSelectStackFrame,
    safeStepIdx,
    steps.length,
    onSelectStep,
    predictMode,
    handleTogglePlaying,
  ]);

  // Auto-play stepping timer with configurable speed
  useEffect(() => {
    if (!isPlaying || steps.length <= 1 || shortcutsDisabled) {
      restartingPlaybackRef.current = false;
      return;
    }
    if (safeStepIdx >= steps.length - 1) {
      if (restartingPlaybackRef.current) {
        return;
      }
      setIsPlaying(false);
      return;
    }
    restartingPlaybackRef.current = false;
    const intervalMs = playSpeed === 0.5 ? 3800 : playSpeed === 1.5 ? 1500 : 2400;
    const timer = window.setTimeout(() => {
      onSelectStep(safeStepIdx + 1);
    }, intervalMs);
    return () => window.clearTimeout(timer);
  }, [isPlaying, playSpeed, safeStepIdx, steps.length, shortcutsDisabled, onSelectStep]);

  const { inlineAnnotationMap, fileAssumptions, fileQas, risksByLine, qasByLine } = useMemo(
    () => buildFileLocalityData(doc, activeFile, currentStep),
    [doc, activeFile, currentStep]
  );

  // Per-file risk/note badges for the Debugger left rail (matching DiffFileTreePane)
  const fileMetaById = useMemo(() => {
    const map = new Map<
      string,
      { criticalCount: number; notesCount: number; hasTodo?: boolean; todoCount?: number }
    >();
    for (const file of doc.files) {
      const notesCount = doc.qa.filter((q) => fileMatchesAnchor(file, q.anchor)).length;
      const todoCount = (doc.assumptions ?? []).filter(
        (a) => a.status === 'flagged' && fileMatchesAnchor(file, a.anchor)
      ).length;
      map.set(file.id, {
        criticalCount: countFileCriticalRisks(doc, file),
        notesCount,
        hasTodo: todoCount > 0 || fileHasFlaggedTodo(doc, file),
        todoCount,
      });
    }
    return map;
  }, [doc]);

  const preferredDiffLine = useMemo(() => {
    if (!activeFile) return undefined;
    if (selectedLineNumber !== null) return selectedLineNumber;
    if (focusedLine && focusedLine.fileId === activeFile.id) return focusedLine.line;
    if (currentStep && currentStep.fileId === activeFile.id) return currentStep.startLine;
    return undefined;
  }, [activeFile, selectedLineNumber, focusedLine, currentStep]);

  const isPinpointPicking = Boolean(
    pinpointChallenge?.active &&
      (pinpointChallenge.status === 'picking' || pinpointChallenge.status === 'miss')
  );

  // Shared viewport navigation connecting the unified DebuggerControlBar and CodeViewport
  const viewportNavigation = useCodeViewportNavigation({
    activeFile,
    currentStep,
    focusedLine,
    selectedLineNumber,
    diffMode,
    isPinpointPicking,
    searchOpen,
    searchQuery,
    risksByLine,
    qasByLine,
    onSetFocusedLine: setFocusedLine,
  });

  const handleSetSearchOpen = useCallback(
    (updater: boolean | ((prev: boolean) => boolean)) => {
      const next = typeof updater === 'function' ? updater(searchOpen) : updater;
      setSearchOpen(next);
      if (next) {
        setMobilePane('code');
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      }
    },
    [searchOpen]
  );

  const isOffActiveStep = Boolean(
    currentStep && ((manualFileId && manualFileId !== currentStep.fileId) || focusedLine)
  );

  const visibleInlineAnnotationMap = useMemo(
    () => (predictMode && !stepRevealed ? new Map() : inlineAnnotationMap),
    [predictMode, stepRevealed, inlineAnnotationMap]
  );

  const activeFileReviewed = Boolean(activeFile && checkedFileIds?.has(activeFile.id));
  const peekConcept = peekConceptId
    ? doc.concepts.find((c) => c.id === peekConceptId) ?? null
    : null;
  const peekQa = peekQaId ? doc.qa.find((q) => q.id === peekQaId) ?? null : null;
  const peekRisk = peekRiskId
    ? (doc.assumptions ?? []).find((a) => a.id === peekRiskId) ?? null
    : null;

  const handleSelectTrace = useCallback(
    (traceId: string) => {
      setIsPlaying(false);
      onSelectTrace(traceId);
    },
    [onSelectTrace]
  );

  const handleSelectStep = useCallback(
    (idx: number) => {
      setIsPlaying(false);
      onSelectStep(idx);
    },
    [onSelectStep]
  );

  const handleSelectFile = useCallback(
    (fileId: string) => {
      setExternalFrameNotice(null);
      setMissingPinpointFileNotice(null);
      setManualFileId(fileId);
      setFocusedLine(null);
      setSelectedLineNumber(null);
      setPinpointChallenge(null);
      onClearExternalPinpoint?.();
      setMobilePane('code');
    },
    [onClearExternalPinpoint]
  );

  const handleSetDiffMode = useCallback(
    (mode: DiffDisplayMode) => {
      if (
        mode === 'diff' &&
        pinpointChallenge?.active &&
        (pinpointChallenge.status === 'picking' || pinpointChallenge.status === 'miss')
      ) {
        return;
      }
      setDiffMode(mode);
    },
    [pinpointChallenge]
  );

  const handleStartPinpoint = useCallback(() => {
    const checkPrompt = currentStep?.checkPrompt;
    const pinpoint = checkPrompt?.pinpoint;
    if (!activeTrace || !currentStep || !checkPrompt || !pinpoint) return;

    const targetLines =
      Array.isArray(pinpoint.targetLines) && pinpoint.targetLines.length > 0
        ? pinpoint.targetLines
            .filter((n) => typeof n === 'number' && Number.isFinite(n))
            .map((n) => Math.floor(n))
        : [currentStep.startLine];

    const matchedPinpointFile = pinpoint.fileId
      ? doc.files.find((f) => f.id === pinpoint.fileId || f.path === pinpoint.fileId)
      : undefined;
    const targetFileId = matchedPinpointFile?.id ?? currentStep.fileId;

    if (targetFileId && targetFileId !== activeFile?.id) {
      setManualFileId(targetFileId);
    }

    if (diffMode === 'diff') {
      setDiffMode('full');
    }

    onClearExternalPinpoint?.();
    setIsPlaying(false);
    setSearchOpen(false);
    setFocusedLine(null);
    setSelectedLineNumber(null);
    setMobilePane('code');

    const recallId = buildTraceStepRecallKey(activeTrace.id, currentStep.id);
    const existingAttempts = loadDocRecallMap(doc.id)[recallId]?.attemptCount ?? 0;

    setPinpointChallenge({
      active: true,
      prompt: checkPrompt.question,
      pickedLine: null,
      status: 'picking',
      targetLines,
      tolerance: pinpoint.tolerance ?? 0,
      explanation: checkPrompt.expectedAnswer,
      hint: checkPrompt.hint,
      attemptCount: existingAttempts,
      recallKey: recallId,
      label: `${activeTrace.title} · Step ${safeStepIdx + 1}: ${currentStep.title}`,
    });
  }, [
    activeTrace,
    currentStep,
    doc.files,
    doc.id,
    activeFile?.id,
    diffMode,
    onClearExternalPinpoint,
    safeStepIdx,
  ]);

  const handlePinpointLine = useCallback(
    (lineNumber: number) => {
      if (!pinpointChallenge?.active) return;
      const recallId =
        pinpointChallenge.recallKey ??
        (activeTrace && currentStep
          ? buildTraceStepRecallKey(activeTrace.id, currentStep.id)
          : null);
      if (!recallId) return;

      const isHit = isLineWithinPinpointTarget(
        lineNumber,
        pinpointChallenge.targetLines,
        pinpointChallenge.tolerance
      );
      const nextAttempts = pinpointChallenge.attemptCount + 1;

      setPinpointChallenge((prev) =>
        prev
          ? {
              ...prev,
              pickedLine: lineNumber,
              status: isHit ? 'correct' : 'miss',
              attemptCount: nextAttempts,
            }
          : null
      );

      if (isHit) {
        setShowRightRail(true);
      }

      if (isHit && predictMode && !stepRevealed) {
        setStepRevealed(true);
      }

      const existing = loadDocRecallMap(doc.id)[recallId];
      const recallLabel =
        pinpointChallenge.label ??
        (activeTrace && currentStep && !pinpointChallenge.recallKey
          ? `${activeTrace.title} · Step ${safeStepIdx + 1}: ${currentStep.title}`
          : pinpointChallenge.prompt);

      saveDocRecallEntry(doc.id, {
        id: recallId,
        label: recallLabel,
        prediction: `Line ${lineNumber}`,
        selfGrade: isHit
          ? 'got-it'
          : existing?.selfGrade === 'got-it'
            ? 'got-it'
            : 'review',
        selectedLine: lineNumber,
        attemptCount: nextAttempts,
        updatedAt: new Date().toISOString(),
      });
    },
    [
      pinpointChallenge,
      activeTrace,
      currentStep,
      predictMode,
      stepRevealed,
      doc.id,
      safeStepIdx,
    ]
  );

  const handleRevealPinpoint = useCallback(() => {
    if (!pinpointChallenge?.active) return;
    const recallId =
      pinpointChallenge.recallKey ??
      (activeTrace && currentStep
        ? buildTraceStepRecallKey(activeTrace.id, currentStep.id)
        : null);
    if (!recallId) return;

    const firstTarget = pinpointChallenge.targetLines[0] ?? currentStep?.startLine ?? 1;

    setPinpointChallenge((prev) =>
      prev
        ? {
            ...prev,
            pickedLine: firstTarget,
            status: 'revealed',
          }
        : null
    );

    if (activeFile && firstTarget) {
      setFocusedLine({
        fileId: activeFile.id,
        line: firstTarget,
        nonce: nextFocusNonce(),
      });
    }

    setShowRightRail(true);

    if (predictMode && !stepRevealed) {
      setStepRevealed(true);
    }

    const existing = loadDocRecallMap(doc.id)[recallId];
    const recallLabel =
      pinpointChallenge.label ??
      (activeTrace && currentStep && !pinpointChallenge.recallKey
        ? `${activeTrace.title} · Step ${safeStepIdx + 1}: ${currentStep.title}`
        : pinpointChallenge.prompt);

    saveDocRecallEntry(doc.id, {
      id: recallId,
      label: recallLabel,
      prediction: existing?.prediction || `Revealed L${firstTarget}`,
      selfGrade: 'review',
      selectedLine: firstTarget,
      ...(pinpointChallenge.attemptCount > 0
        ? { attemptCount: pinpointChallenge.attemptCount }
        : existing?.attemptCount !== undefined
          ? { attemptCount: existing.attemptCount }
          : {}),
      updatedAt: new Date().toISOString(),
    });
  }, [
    pinpointChallenge,
    activeTrace,
    currentStep,
    activeFile,
    nextFocusNonce,
    predictMode,
    stepRevealed,
    doc.id,
    safeStepIdx,
  ]);

  const handleRetryPinpoint = useCallback(() => {
    setFocusedLine(null);
    setSelectedLineNumber(null);
    setPinpointChallenge((prev) =>
      prev
        ? {
            ...prev,
            pickedLine: null,
            status: 'picking',
          }
        : null
    );
  }, []);

  const handleCancelPinpoint = useCallback(() => {
    setPinpointChallenge(null);
    onClearExternalPinpoint?.();
  }, [onClearExternalPinpoint]);

  const handleMarkStepVerified = useCallback(() => {
    if (!activeTrace || !onUpdateTrace) return;
    const nextSteps = activeTrace.steps.map((s, idx) =>
      idx === safeStepIdx ? { ...s, needsRecheck: undefined, recheckReason: undefined } : s
    );
    onUpdateTrace({ ...activeTrace, steps: nextSteps });
  }, [activeTrace, onUpdateTrace, safeStepIdx]);

  const handleJumpToBranch = useCallback(
    (branch: TraceBranch) => {
      setIsPlaying(false);
      setManualFileId(null);
      setFocusedLine(null);
      if (onJumpToBranch) {
        onJumpToBranch(branch.targetTraceId, branch.targetStepId);
        return;
      }
      onSelectTrace(branch.targetTraceId);
      const targetTrace = doc.traces.find((t) => t.id === branch.targetTraceId);
      if (targetTrace && branch.targetStepId) {
        const targetIdx = targetTrace.steps.findIndex((s) => s.id === branch.targetStepId);
        onSelectStep(targetIdx >= 0 ? targetIdx : 0);
      } else {
        onSelectStep(0);
      }
    },
    [doc.traces, onJumpToBranch, onSelectTrace, onSelectStep]
  );

  const handleJumpToAnchor = useCallback(
    (anchor: CodeAnchor) => {
      setPeekConceptId(null);
      setIsPlaying(false);
      setExternalFrameNotice(null);

      if (anchor.stepId) {
        const preferredTrace = anchor.traceId
          ? doc.traces.find((t) => t.id === anchor.traceId)
          : undefined;
        const candidateTraces = preferredTrace
          ? [preferredTrace, ...doc.traces.filter((t) => t.id !== preferredTrace.id)]
          : doc.traces;
        for (const trace of candidateTraces) {
          const stepIdx = trace.steps.findIndex((s) => s.id === anchor.stepId);
          if (stepIdx !== -1) {
            const resolvedFile = doc.files.find((f) => fileMatchesAnchor(f, anchor));
            if (resolvedFile && anchor.startLine) {
              prevStepKeyRef.current = `${trace.id}:${stepIdx}`;
              setManualFileId(resolvedFile.id);
              setFocusedLine({
                fileId: resolvedFile.id,
                line: anchor.startLine,
                nonce: nextFocusNonce(),
              });
              setSelectedLineNumber(anchor.startLine);
            } else {
              setManualFileId(null);
              setFocusedLine(null);
            }
            if (onJumpToBranch) {
              onJumpToBranch(trace.id, anchor.stepId);
            } else {
              onSelectTrace(trace.id);
              onSelectStep(stepIdx);
            }
            setMobilePane('code');
            return;
          }
        }
      }

      const resolvedFile = doc.files.find((f) => fileMatchesAnchor(f, anchor));
      if (resolvedFile) {
        setManualFileId(resolvedFile.id);
        setFocusedLine(
          anchor.startLine
            ? {
                fileId: resolvedFile.id,
                line: anchor.startLine,
                nonce: nextFocusNonce(),
              }
            : null
        );
        setSelectedLineNumber(anchor.startLine ?? null);
        setMobilePane('code');
        return;
      }

      if (anchor.conceptId) {
        onJumpToConcept(anchor.conceptId);
      }
    },
    [
      doc.files,
      doc.traces,
      nextFocusNonce,
      onJumpToBranch,
      onJumpToConcept,
      onSelectStep,
      onSelectTrace,
    ]
  );

  const handleFocusLineAndPeekRisk = useCallback(
    (risk: AssumptionItem) => {
      if (activeFile && risk.anchor?.startLine) {
        setFocusedLine({
          fileId: activeFile.id,
          line: risk.anchor.startLine,
          nonce: nextFocusNonce(),
        });
      }
      setPeekRiskId(risk.id);
    },
    [activeFile, nextFocusNonce]
  );

  const handleFocusLineAndPeekQa = useCallback(
    (qa: QAItem) => {
      if (activeFile && qa.anchor?.startLine) {
        setFocusedLine({
          fileId: activeFile.id,
          line: qa.anchor.startLine,
          nonce: nextFocusNonce(),
        });
      }
      setPeekQaId(qa.id);
    },
    [activeFile, nextFocusNonce]
  );

  const handleSaveInlineQa = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!inlineQaDraft || !inlineQaDraft.question.trim()) return;
      if (onCreateQaInline) {
        const trimmedAnswer = isAuthorMode ? inlineQaDraft.answer.trim() : '';
        const hasHunkRange =
          typeof inlineQaDraft.endLine === 'number' &&
          inlineQaDraft.endLine > inlineQaDraft.lineNumber;
        onCreateQaInline({
          question: inlineQaDraft.question.trim(),
          askedBy: isAuthorMode ? doc.author : 'Reviewer',
          role: isAuthorMode ? 'author' : 'local',
          status: trimmedAnswer ? 'answered' : 'unanswered',
          tags: hasHunkRange ? ['code-anchored', 'hunk-anchored'] : ['code-anchored'],
          anchor: {
            fileId: inlineQaDraft.file.id,
            filePath: inlineQaDraft.file.path,
            startLine: inlineQaDraft.lineNumber,
            ...(hasHunkRange ? { endLine: inlineQaDraft.endLine } : {}),
            traceId: activeTraceId,
            stepId: currentStep?.id,
            label: hasHunkRange
              ? `${shortName(inlineQaDraft.file.path)}:L${inlineQaDraft.lineNumber}-${inlineQaDraft.endLine}`
              : `${shortName(inlineQaDraft.file.path)}:${inlineQaDraft.lineNumber}`,
          },
          answer: trimmedAnswer || undefined,
        });
      } else {
        onAddQaAtLine(inlineQaDraft.file, inlineQaDraft.lineNumber, currentStep ?? undefined);
      }
      setInlineQaDraft(null);
    },
    [inlineQaDraft, onCreateQaInline, isAuthorMode, doc.author, activeTraceId, currentStep, onAddQaAtLine]
  );

  const workbenchGridClass =
    showLeftRail && showRightRail
      ? 'lg:grid-cols-[248px_minmax(0,1fr)_316px] xl:grid-cols-[264px_minmax(0,1fr)_332px]'
      : showLeftRail
        ? 'lg:grid-cols-[248px_minmax(0,1fr)] xl:grid-cols-[264px_minmax(0,1fr)]'
        : showRightRail
          ? 'lg:grid-cols-[minmax(0,1fr)_316px] xl:grid-cols-[minmax(0,1fr)_332px]'
          : 'lg:grid-cols-1';

  if (doc.files.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-8 bg-[var(--cc-bg-canvas)] text-center">
        <div className="max-w-md space-y-3">
          <div className="w-11 h-11 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] flex items-center justify-center mx-auto">
            <FileCode2 className="w-5 h-5 text-[var(--cc-text-muted)]" />
          </div>
          <h2 className="font-display text-base font-semibold text-[var(--cc-text-primary)]">
            No files loaded in this changelist
          </h2>
          <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
            {onOpenImport
              ? 'Load a Git, Perforce, or GitHub PR diff to step through execution traces and inspect variable state.'
              : 'This briefing does not include any files for the interactive debugger.'}
          </p>
          {onOpenImport && (
            <button
              type="button"
              onClick={onOpenImport}
              className="cc-btn-primary cc-touch-pill inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              Load Changelist
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[var(--cc-bg-canvas)] overflow-hidden relative">
      <div
        aria-live="polite"
        aria-atomic="true"
        data-testid="debugger-live-region"
        className="sr-only"
      >
        {liveAnnouncement}
      </div>
      <DebuggerControlBar
        traces={doc.traces}
        activeTrace={activeTrace}
        steps={steps}
        safeStepIdx={safeStepIdx}
        currentStep={currentStep}
        activeFile={activeFile}
        fileCount={doc.files.length}
        showLeftRail={showLeftRail}
        showRightRail={showRightRail}
        mobilePane={mobilePane}
        isPlaying={isPlaying}
        playSpeed={playSpeed}
        isAuthorMode={isAuthorMode}
        generatingTraces={generatingTraces}
        aiProviderLabel={aiProviderLabel}
        canGenerateTraces={Boolean(onGenerateTraces)}
        canEditStep={Boolean(activeTrace && currentStep && onUpdateTrace)}
        predictMode={predictMode}
        preferredDiffLine={preferredDiffLine}
        stepFlowEntries={stepFlowEntries}
        viewportToolbar={{
          activeFileReviewed,
          canToggleFileReviewed: Boolean(onToggleFileReviewed),
          onToggleFileReviewed,
          diffMode: viewportNavigation.effectiveDiffMode,
          wrapLines,
          spotlightEnabled,
          isPinpointPicking,
          isOffActiveStep: Boolean(
            isOffActiveStep &&
              !(
                inspectedCallerFrame &&
                !searchOpen &&
                !isPinpointPicking &&
                (isDesktop || mobilePane === 'code')
              )
          ),
          hunkCount: viewportNavigation.activeHunkIndices.length,
          currentHunkIndex: viewportNavigation.currentHunkIndex,
          hunks: viewportNavigation.fileHunks,
          activeHunkHeaderIndex: viewportNavigation.activeHunkHeaderIndex,
          onJumpToHunkHeader: viewportNavigation.jumpToHunkHeader,
          searchOpen,
          searchInputRef,
          onJumpToActiveStep: handleJumpToActiveStep,
          onJumpHunk: viewportNavigation.jumpHunk,
          onSetDiffMode: handleSetDiffMode,
          onToggleWrapLines: () => setWrapLines((v) => !v),
          onToggleSpotlight: () => setSpotlightEnabled((v) => !v),
          onSetSearchOpen: handleSetSearchOpen,
        }}
        onTogglePredictMode={handleTogglePredictMode}
        onToggleLeftRail={toggleLeftRail}
        onToggleRightRail={toggleRightRail}
        onSelectMobilePane={setMobilePane}
        onSelectTrace={handleSelectTrace}
        onSelectStep={handleSelectStep}
        onTogglePlaying={handleTogglePlaying}
        onCyclePlaySpeed={() => setPlaySpeed((s) => (s === 0.5 ? 1 : s === 1 ? 1.5 : 0.5))}
        onGenerateTraces={
          onGenerateTraces
            ? () => {
                setIsPlaying(false);
                onGenerateTraces();
              }
            : undefined
        }
        onEditStep={() => {
          setIsPlaying(false);
          setEditingStep(true);
        }}
        onOpenInDiff={
          onOpenInDiff
            ? (fileId, line) => {
                setIsPlaying(false);
                onOpenInDiff(fileId, line ?? preferredDiffLine);
              }
            : undefined
        }
        onOpenFlowGraph={onOpenFlowGraph}
      />

      {/* Missing External Pinpoint File Notice Banner */}
      {missingPinpointFileNotice && (
        <div
          role="status"
          aria-live="polite"
          className="shrink-0 px-3 py-1.5 border-b border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-xs text-[var(--cc-text-primary)] flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Info className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0" />
            <span className="truncate">{missingPinpointFileNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setMissingPinpointFileNotice(null)}
            aria-label="Dismiss missing pinpoint file notice"
            className="cc-btn-ghost min-w-6 min-h-6 inline-flex items-center justify-center p-1 rounded shrink-0 text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* External Stack Frame Notice Banner */}
      {externalFrameNotice && (
        <div
          role="status"
          aria-live="polite"
          className="shrink-0 px-3 py-1.5 border-b border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-xs text-[var(--cc-text-primary)] flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Info className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0" />
            <span className="truncate">{externalFrameNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setExternalFrameNotice(null)}
            aria-label="Dismiss external stack frame notice"
            className="cc-btn-ghost min-w-6 min-h-6 inline-flex items-center justify-center p-1 rounded shrink-0 text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Collapsible 3-Pane IDE Workbench */}
      <div
        className={`flex-1 min-h-0 grid grid-cols-1 ${workbenchGridClass} lg:divide-x divide-[var(--cc-border-subtle)] overflow-hidden`}
      >
        <FileTreePane
          files={doc.files}
          activeFile={activeFile}
          currentStep={currentStep}
          checkedFileIds={checkedFileIds}
          fileMetaById={fileMetaById}
          focusedLine={focusedLine}
          showLeftRail={showLeftRail}
          mobilePane={mobilePane}
          panelId="debugger-pane-files"
          tabId="debugger-pane-tab-files"
          stepFlowEntries={stepFlowEntries}
          safeStepIdx={safeStepIdx}
          stepCountByFile={stepCountByFile}
          isPinpointPicking={isPinpointPicking}
          predictMode={predictMode}
          onSelectFile={handleSelectFile}
          onSelectStackFrame={handleSelectStackFrame}
          onSelectStep={handleSelectStep}
          onJumpToActiveStep={handleJumpToActiveStep}
          onOpenFlowGraph={onOpenFlowGraph}
        />

        <CodeViewport
          activeFile={activeFile}
          activeTraceId={activeTraceId}
          currentStep={currentStep}
          safeStepIdx={safeStepIdx}
          stepFlowEntry={currentFlowEntry}
          stepCount={steps.length}
          fileStepLandmarks={fileStepLandmarks}
          manualFileId={manualFileId}
          focusedLine={focusedLine}
          diffMode={diffMode}
          wrapLines={wrapLines}
          spotlightEnabled={spotlightEnabled}
          toolbarMode="integrated"
          navigation={viewportNavigation}
          shortcutsDisabled={shortcutsDisabled || hasInternalOverlay}
          pinpointChallenge={pinpointChallenge}
          mobilePane={mobilePane}
          panelId="debugger-pane-code"
          tabId="debugger-pane-tab-code"
          selectedLineNumber={selectedLineNumber}
          activeFileReviewed={activeFileReviewed}
          canToggleFileReviewed={Boolean(onToggleFileReviewed)}
          searchOpen={searchOpen}
          searchQuery={searchQuery}
          searchInputRef={searchInputRef}
          inlineAnnotationMap={visibleInlineAnnotationMap}
          risksByLine={risksByLine}
          qasByLine={qasByLine}
          onToggleFileReviewed={onToggleFileReviewed}
          onJumpToActiveStep={handleJumpToActiveStep}
          onSelectStep={handleSelectStep}
          onSelectStackFrame={handleSelectStackFrame}
          onSetFocusedLine={setFocusedLine}
          onSetDiffMode={handleSetDiffMode}
          onToggleWrapLines={() => setWrapLines((v) => !v)}
          onToggleSpotlight={() => setSpotlightEnabled((v) => !v)}
          onPinpointLine={handlePinpointLine}
          onRevealPinpoint={handleRevealPinpoint}
          onCancelPinpoint={handleCancelPinpoint}
          onSelectMobilePane={setMobilePane}
          onSelectLineNumber={setSelectedLineNumber}
          onSetSearchOpen={handleSetSearchOpen}
          onSetSearchQuery={setSearchQuery}
          onPeekRisk={setPeekRiskId}
          onPeekQa={setPeekQaId}
          onAskAboutCode={onAskAboutCode}
          onOpenInlineQa={setInlineQaDraft}
        />

        <InspectorPane
          docId={doc.id}
          traces={doc.traces}
          concepts={doc.concepts}
          activeTrace={activeTrace}
          currentStep={currentStep}
          safeStepIdx={safeStepIdx}
          activeFile={activeFile}
          fileAssumptions={fileAssumptions}
          fileQas={fileQas}
          isAuthorMode={isAuthorMode}
          canUpdateTrace={Boolean(onUpdateTrace)}
          generatingTraces={generatingTraces}
          showLeftRail={showLeftRail}
          showRightRail={showRightRail}
          mobilePane={mobilePane}
          predictMode={predictMode}
          stepRevealed={stepRevealed}
          pinpointChallenge={pinpointChallenge}
          stepFlowEntries={stepFlowEntries}
          focusedLine={focusedLine}
          panelId="debugger-pane-inspector"
          tabId="debugger-pane-tab-inspector"
          onGenerateTraces={
            onGenerateTraces
              ? () => {
                  setIsPlaying(false);
                  onGenerateTraces();
                }
              : undefined
          }
          onOpenInDiff={
            onOpenInDiff
              ? (fileId, line) => {
                  setIsPlaying(false);
                  onOpenInDiff(fileId, line);
                }
              : undefined
          }
          onRevealStep={() => setStepRevealed(true)}
          onStartPinpoint={handleStartPinpoint}
          onRevealPinpoint={handleRevealPinpoint}
          onRetryPinpoint={handleRetryPinpoint}
          onCancelPinpoint={handleCancelPinpoint}
          onSelectStep={handleSelectStep}
          onSelectStackFrame={handleSelectStackFrame}
          onOpenFlowGraph={onOpenFlowGraph}
          onMarkStepVerified={handleMarkStepVerified}
          onEditStep={() => {
            setIsPlaying(false);
            setEditingStep(true);
          }}
          onAskAboutCode={onAskAboutCode}
          onJumpToBranch={handleJumpToBranch}
          onOpenAuditRisks={onOpenAuditRisks}
          onUpdateRiskStatus={onUpdateRiskStatus}
          onFocusLineAndPeekRisk={handleFocusLineAndPeekRisk}
          onFocusLineAndPeekQa={handleFocusLineAndPeekQa}
          onPeekConcept={setPeekConceptId}
        />
      </div>

      <DebuggerModals
        docId={doc.id}
        isAuthorMode={isAuthorMode}
        peekConcept={peekConcept}
        peekRisk={peekRisk}
        peekQa={peekQa}
        inlineQaDraft={inlineQaDraft}
        onCloseConcept={() => setPeekConceptId(null)}
        onCloseRisk={() => setPeekRiskId(null)}
        onCloseQa={() => setPeekQaId(null)}
        onCloseInlineQa={() => setInlineQaDraft(null)}
        onChangeInlineQa={setInlineQaDraft}
        onSaveInlineQa={handleSaveInlineQa}
        onJumpToConcept={onJumpToConcept}
        onJumpToQa={onJumpToQa}
        onJumpToAnchor={handleJumpToAnchor}
        onOpenAuditRisks={onOpenAuditRisks}
        onUpdateRiskStatus={onUpdateRiskStatus}
        onUpdateRiskMitigation={onUpdateRiskMitigation}
      />

      {editingStep && isAuthorMode && activeTrace && onUpdateTrace && (
        <TraceStepEditor
          doc={doc}
          trace={activeTrace}
          stepIndex={safeStepIdx}
          onUpdateTrace={onUpdateTrace}
          onAddTrace={onAddTrace}
          onDeleteTrace={onDeleteTrace}
          onSelectStep={onSelectStep}
          onClose={() => setEditingStep(false)}
        />
      )}
    </div>
  );
}
