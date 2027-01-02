import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from 'react';
import type { AssumptionItem, CodeFile, CodeLine, QAItem, StackFrame, TraceStep } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { useIsDesktop } from '../shell/useIsDesktop';
import { useScrollEdges } from '../ScrollAffordance';
import { CallChainStrip } from './CallChainStrip';
import { CodeViewportToolbar } from './CodeViewportToolbar';
import type { FileStepLandmarks, StepFlowEntry } from './executionFlow';
import { SplitDiffPane } from './SplitDiffPane';
import { UnifiedDiffPane } from './UnifiedDiffPane';
import { useCodeViewportScroll } from './useCodeViewportScroll';
import {
  computeActiveTabbableRowIdx,
  computeCurrentHunkIndex,
  computeFoldedSplitRows,
  computeHunkRowIndices,
  computeInteractiveRowIndices,
  computeSearchMatches,
  computeSplitHunkRowIndices,
  computeUnifiedHunkHeaders,
  computeUnifiedWordDiffMap,
  computeVisibleLines,
  extractFileHunks,
  findJumpHunkTarget,
  formatHunkRiskAriaLabel,
  hasActiveTextSelection,
  LINE_CLICK_DRAG_THRESHOLD_PX,
  type UnifiedHunkHeader,
} from './codeViewportHelpers';
import {
  buildSplitRows,
  VIRTUALIZE_THRESHOLD,
  type DiffDisplayMode,
  type FocusedLineState,
  type InlineQaDraft,
  type MobilePane,
  type OpenInlineQaHandler,
  type PinpointChallengeState,
} from './types';

export interface CodeViewportNavigationParams {
  activeFile: CodeFile | null;
  currentStep: TraceStep | null;
  focusedLine: FocusedLineState | null;
  selectedLineNumber: number | null;
  diffMode: DiffDisplayMode;
  isPinpointPicking?: boolean;
  searchOpen: boolean;
  searchQuery: string;
  searchMatchingOnly?: boolean;
  risksByLine: Map<number, AssumptionItem[]>;
  qasByLine: Map<number, QAItem[]>;
  onSetFocusedLine: (next: FocusedLineState | null) => void;
  onToggleSearchMatchingOnly?: () => void;
}

export function useCodeViewportNavigation({
  activeFile,
  currentStep,
  focusedLine,
  selectedLineNumber,
  diffMode,
  isPinpointPicking = false,
  searchOpen,
  searchQuery,
  searchMatchingOnly,
  risksByLine,
  qasByLine,
  onSetFocusedLine,
  onToggleSearchMatchingOnly,
}: CodeViewportNavigationParams) {
  const [internalSearchMatchingOnly, setInternalSearchMatchingOnly] = useState(false);
  const [foldSplitUnchanged, setFoldSplitUnchanged] = useState(true);
  const [liveStatus, setLiveStatus] = useState('');
  const hunkNonceRef = useRef(1);

  // Reset "Matching only" filter whenever switching files so users aren't trapped in an empty state
  useEffect(() => {
    setInternalSearchMatchingOnly(false);
  }, [activeFile?.id]);

  const effectiveDiffMode: DiffDisplayMode =
    isPinpointPicking && diffMode === 'diff' ? 'full' : diffMode;

  const isSearchMatchingOnly = searchMatchingOnly ?? internalSearchMatchingOnly;
  const handleToggleSearchMatchingOnly = useCallback(() => {
    if (onToggleSearchMatchingOnly) {
      onToggleSearchMatchingOnly();
    } else {
      setInternalSearchMatchingOnly((prev) => !prev);
    }
  }, [onToggleSearchMatchingOnly]);

  const handleDisableSearchMatchingOnly = useCallback(() => {
    if (onToggleSearchMatchingOnly) {
      if (isSearchMatchingOnly) onToggleSearchMatchingOnly();
    } else {
      setInternalSearchMatchingOnly(false);
    }
  }, [onToggleSearchMatchingOnly, isSearchMatchingOnly]);

  const visibleLines: CodeLine[] = useMemo(
    () => computeVisibleLines(activeFile, effectiveDiffMode, currentStep, focusedLine),
    [activeFile, effectiveDiffMode, currentStep, focusedLine]
  );

  const fileHunks = useMemo(
    () => extractFileHunks(activeFile, visibleLines, risksByLine, qasByLine),
    [activeFile, visibleLines, risksByLine, qasByLine]
  );

  const allSplitRows = useMemo(
    () => (effectiveDiffMode === 'split' && activeFile ? buildSplitRows(activeFile.lines) : []),
    [effectiveDiffMode, activeFile]
  );

  const foldedSplitResult = useMemo(
    () =>
      effectiveDiffMode === 'split' && activeFile
        ? computeFoldedSplitRows(allSplitRows, {
            currentStep,
            activeFileId: activeFile.id,
            file: activeFile,
            focusedLine,
            risksByLine,
            qasByLine,
          })
        : { rows: allSplitRows, headers: new Map(), hiddenLineCount: 0 },
    [effectiveDiffMode, activeFile, allSplitRows, currentStep, focusedLine, risksByLine, qasByLine]
  );

  const canFoldSplit = foldedSplitResult.hiddenLineCount > 0;
  const isSplitFolded = Boolean(
    effectiveDiffMode === 'split' && foldSplitUnchanged && !isPinpointPicking && canFoldSplit
  );
  const splitRows = isSplitFolded ? foldedSplitResult.rows : allSplitRows;
  const splitHunkHeaders = isSplitFolded ? foldedSplitResult.headers : undefined;

  const normalizedSearch = searchOpen ? searchQuery.trim().toLowerCase() : '';
  const searchMatches = useMemo(
    () => computeSearchMatches(normalizedSearch, effectiveDiffMode, splitRows, visibleLines),
    [normalizedSearch, effectiveDiffMode, splitRows, visibleLines]
  );
  const searchMatchSet = useMemo(() => new Set(searchMatches), [searchMatches]);

  // Compute hidden-context / folded-lines matches when in-file search yields 0 visible hits
  const { hiddenSearchMatchCount, hiddenSearchRecoveryKind } = useMemo<{
    hiddenSearchMatchCount: number;
    hiddenSearchRecoveryKind: 'diff' | 'split-fold' | null;
  }>(() => {
    if (!searchOpen || !normalizedSearch || searchMatches.length > 0 || !activeFile) {
      return { hiddenSearchMatchCount: 0, hiddenSearchRecoveryKind: null };
    }
    if (effectiveDiffMode === 'diff') {
      const fullCount = computeSearchMatches(normalizedSearch, 'full', [], activeFile.lines).length;
      return fullCount > 0
        ? { hiddenSearchMatchCount: fullCount, hiddenSearchRecoveryKind: 'diff' }
        : { hiddenSearchMatchCount: 0, hiddenSearchRecoveryKind: null };
    }
    if (effectiveDiffMode === 'split' && isSplitFolded) {
      const fullSplitCount = computeSearchMatches(normalizedSearch, 'split', allSplitRows, []).length;
      return fullSplitCount > 0
        ? { hiddenSearchMatchCount: fullSplitCount, hiddenSearchRecoveryKind: 'split-fold' }
        : { hiddenSearchMatchCount: 0, hiddenSearchRecoveryKind: null };
    }
    return { hiddenSearchMatchCount: 0, hiddenSearchRecoveryKind: null };
  }, [
    searchOpen,
    normalizedSearch,
    searchMatches.length,
    activeFile,
    effectiveDiffMode,
    isSplitFolded,
    allSplitRows,
  ]);
  const isMatchingOnlyActive = Boolean(
    searchOpen && isSearchMatchingOnly && normalizedSearch.length > 0
  );

  const displayUnifiedLines = useMemo(
    () =>
      isMatchingOnlyActive && effectiveDiffMode !== 'split'
        ? searchMatches.map((origIdx) => visibleLines[origIdx]).filter(Boolean)
        : visibleLines,
    [isMatchingOnlyActive, effectiveDiffMode, searchMatches, visibleLines]
  );

  const displaySplitRows = useMemo(
    () =>
      isMatchingOnlyActive && effectiveDiffMode === 'split'
        ? searchMatches.map((origIdx) => splitRows[origIdx]).filter(Boolean)
        : splitRows,
    [isMatchingOnlyActive, effectiveDiffMode, searchMatches, splitRows]
  );

  const hunkRowIndices = useMemo(() => computeHunkRowIndices(visibleLines), [visibleLines]);
  const splitHunkRowIndices = useMemo(() => computeSplitHunkRowIndices(splitRows), [splitRows]);
  const displayHunkRowIndices = useMemo(
    () =>
      isMatchingOnlyActive && effectiveDiffMode !== 'split'
        ? computeHunkRowIndices(displayUnifiedLines)
        : hunkRowIndices,
    [isMatchingOnlyActive, effectiveDiffMode, displayUnifiedLines, hunkRowIndices]
  );
  const displaySplitHunkRowIndices = useMemo(
    () =>
      isMatchingOnlyActive && effectiveDiffMode === 'split'
        ? computeSplitHunkRowIndices(displaySplitRows)
        : splitHunkRowIndices,
    [isMatchingOnlyActive, effectiveDiffMode, displaySplitRows, splitHunkRowIndices]
  );
  const hunkRowIndexSet = useMemo(() => new Set(hunkRowIndices), [hunkRowIndices]);
  const splitHunkRowIndexSet = useMemo(() => new Set(splitHunkRowIndices), [splitHunkRowIndices]);
  const activeHunkIndices = effectiveDiffMode === 'split' ? splitHunkRowIndices : hunkRowIndices;
  const effectiveActiveHunkIndices =
    effectiveDiffMode === 'split' ? displaySplitHunkRowIndices : displayHunkRowIndices;

  const currentHunkIndex = useMemo(
    () =>
      computeCurrentHunkIndex({
        activeFile,
        diffMode: effectiveDiffMode,
        activeHunkIndices: effectiveActiveHunkIndices,
        focusedLine,
        splitRows: isMatchingOnlyActive ? displaySplitRows : splitRows,
        visibleLines: isMatchingOnlyActive ? displayUnifiedLines : visibleLines,
      }),
    [
      activeFile,
      effectiveDiffMode,
      effectiveActiveHunkIndices,
      focusedLine,
      isMatchingOnlyActive,
      displaySplitRows,
      splitRows,
      displayUnifiedLines,
      visibleLines,
    ]
  );

  const jumpToHunkHeader = useCallback(
    (hunk: UnifiedHunkHeader) => {
      if (!activeFile) return;
      const rowsSplit = isMatchingOnlyActive ? displaySplitRows : splitRows;
      const rowsUnified = isMatchingOnlyActive ? displayUnifiedLines : visibleLines;
      let targetLine = hunk.firstChangedLine;
      let targetRowIdx = -1;
      if (effectiveDiffMode === 'split') {
        targetRowIdx = rowsSplit.findIndex(
          (row) =>
            row.right?.lineNumber === targetLine ||
            (row.left?.change === 'removed' &&
              (row.left.oldLineNumber ?? row.left.lineNumber) === targetLine)
        );
        if (targetRowIdx === -1 && isMatchingOnlyActive) {
          targetRowIdx = rowsSplit.findIndex((row) => {
            if (
              row.right &&
              row.right.lineNumber >= hunk.startLine &&
              row.right.lineNumber <= hunk.endLine
            ) {
              return true;
            }
            if (row.left?.change === 'removed') {
              const oldLn = row.left.oldLineNumber ?? row.left.lineNumber;
              return oldLn >= hunk.startLine && oldLn <= hunk.endLine;
            }
            return false;
          });
          if (targetRowIdx >= 0) {
            const matched = rowsSplit[targetRowIdx];
            targetLine =
              matched.right?.lineNumber ??
              matched.left?.oldLineNumber ??
              matched.left?.lineNumber ??
              targetLine;
          }
        }
      } else {
        targetRowIdx = rowsUnified.findIndex(
          (line) =>
            (line.change !== 'removed' && line.lineNumber === targetLine) ||
            (line.change === 'removed' && (line.oldLineNumber ?? line.lineNumber) === targetLine)
        );
        if (targetRowIdx === -1 && isMatchingOnlyActive) {
          targetRowIdx = rowsUnified.findIndex((line) => {
            const ln =
              line.change === 'removed' ? (line.oldLineNumber ?? line.lineNumber) : line.lineNumber;
            return ln >= hunk.startLine && ln <= hunk.endLine;
          });
          if (targetRowIdx >= 0) {
            const matched = rowsUnified[targetRowIdx];
            targetLine =
              matched.change === 'removed'
                ? (matched.oldLineNumber ?? matched.lineNumber)
                : matched.lineNumber;
          }
        }
      }
      hunkNonceRef.current += 1;
      onSetFocusedLine({
        fileId: activeFile.id,
        line: targetLine,
        rowIndex: targetRowIdx >= 0 ? targetRowIdx : undefined,
        mode: effectiveDiffMode,
        nonce: hunkNonceRef.current,
      });
      if (isMatchingOnlyActive && targetRowIdx === -1) {
        setLiveStatus(
          `Hunk ${hunk.hunkIndex + 1} of ${fileHunks.length}${
            hunk.symbolContext ? ` (${hunk.symbolContext})` : ''
          } has no matching lines in current filter`
        );
      } else {
        setLiveStatus(
          `Hunk ${hunk.hunkIndex + 1} of ${fileHunks.length}${
            hunk.symbolContext ? ` (${hunk.symbolContext})` : ''
          }, line ${targetLine}`
        );
      }
    },
    [
      activeFile,
      effectiveDiffMode,
      isMatchingOnlyActive,
      displaySplitRows,
      splitRows,
      displayUnifiedLines,
      visibleLines,
      onSetFocusedLine,
      fileHunks.length,
    ]
  );

  const activeHunkHeaderIndex = useMemo(() => {
    if (!activeFile || fileHunks.length === 0) return null;
    const anchorLine =
      focusedLine && focusedLine.fileId === activeFile.id
        ? focusedLine.line
        : selectedLineNumber;
    if (anchorLine === null || anchorLine === undefined) return null;
    const exact = fileHunks.find(
      (h) => anchorLine >= h.startLine && anchorLine <= h.endLine
    );
    return exact ? exact.hunkIndex : null;
  }, [activeFile, fileHunks, focusedLine, selectedLineNumber]);

  const jumpHunk = useCallback(
    (dir: -1 | 1) => {
      if (!activeFile) return;
      const rowsSplit = isMatchingOnlyActive ? displaySplitRows : splitRows;
      const rowsUnified = isMatchingOnlyActive ? displayUnifiedLines : visibleLines;
      const hunkIndices = effectiveActiveHunkIndices;
      const target = findJumpHunkTarget({
        dir,
        activeFile,
        diffMode: effectiveDiffMode,
        activeHunkIndices: hunkIndices,
        focusedLine,
        currentStep,
        splitRows: rowsSplit,
        visibleLines: rowsUnified,
      });
      if (!target) {
        if (isMatchingOnlyActive) {
          setLiveStatus('No changed lines match current filter');
        }
        return;
      }
      hunkNonceRef.current += 1;
      onSetFocusedLine({
        fileId: activeFile.id,
        line: target.targetLine,
        rowIndex: target.targetRowIdx,
        mode: effectiveDiffMode,
        nonce: hunkNonceRef.current,
      });
      const nextHunkPos = hunkIndices.indexOf(target.targetRowIdx);
      if (nextHunkPos !== -1) {
        setLiveStatus(
          `Hunk ${nextHunkPos + 1} of ${hunkIndices.length}, line ${target.targetLine}`
        );
      }
    },
    [
      activeFile,
      effectiveDiffMode,
      isMatchingOnlyActive,
      effectiveActiveHunkIndices,
      focusedLine,
      currentStep,
      displaySplitRows,
      splitRows,
      displayUnifiedLines,
      visibleLines,
      onSetFocusedLine,
    ]
  );

  const toggleFoldSplit = useCallback(() => setFoldSplitUnchanged((v) => !v), []);
  const expandSplitAll = useCallback(() => setFoldSplitUnchanged(false), []);

  return {
    effectiveDiffMode,
    foldSplitUnchanged,
    canFoldSplit,
    isSplitFolded,
    toggleFoldSplit,
    expandSplitAll,
    isSearchMatchingOnly,
    handleToggleSearchMatchingOnly,
    handleDisableSearchMatchingOnly,
    liveStatus,
    visibleLines,
    fileHunks,
    splitRows,
    splitHunkHeaders,
    normalizedSearch,
    searchMatches,
    searchMatchSet,
    hiddenSearchMatchCount,
    hiddenSearchRecoveryKind,
    isMatchingOnlyActive,
    displayUnifiedLines,
    displaySplitRows,
    hunkRowIndexSet,
    splitHunkRowIndexSet,
    activeHunkIndices,
    currentHunkIndex,
    activeHunkHeaderIndex,
    jumpToHunkHeader,
    jumpHunk,
  };
}

export type CodeViewportNavigation = ReturnType<typeof useCodeViewportNavigation>;

export interface CodeViewportProps {
  activeFile: CodeFile | null;
  activeTraceId: string;
  currentStep: TraceStep | null;
  safeStepIdx: number;
  stepFlowEntry?: StepFlowEntry | null;
  stepCount?: number;
  fileStepLandmarks?: FileStepLandmarks | null;
  manualFileId: string | null;
  focusedLine: FocusedLineState | null;
  diffMode: DiffDisplayMode;
  wrapLines: boolean;
  spotlightEnabled: boolean;
  hideDebuggerControls?: boolean;
  toolbarMode?: 'default' | 'integrated';
  navigation?: CodeViewportNavigation;
  shortcutsDisabled?: boolean;
  pinpointChallenge?: PinpointChallengeState | null;
  mobilePane: MobilePane;
  panelId?: string;
  tabId?: string;
  selectedLineNumber: number | null;
  activeFileReviewed: boolean;
  activeFileNeedsFollowUp?: boolean;
  needsFollowUpCount?: number;
  canToggleFileReviewed: boolean;
  searchOpen: boolean;
  searchQuery: string;
  searchMatchingOnly?: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  inlineAnnotationMap: Map<number, { label: string; tone?: string }>;
  risksByLine: Map<number, AssumptionItem[]>;
  qasByLine: Map<number, QAItem[]>;
  onToggleFileReviewed?: (fileId: string) => void;
  onToggleNeedsFollowUp?: (fileId: string) => void;
  onJumpToActiveStep: () => void;
  onSelectStep?: (stepIndex: number) => void;
  onSelectStackFrame?: (frame: StackFrame) => void;
  onSetFocusedLine: (next: FocusedLineState | null) => void;
  onSetDiffMode: (mode: DiffDisplayMode) => void;
  onToggleWrapLines: () => void;
  onToggleSpotlight: () => void;
  onPinpointLine?: (lineNumber: number) => void;
  onRevealPinpoint?: () => void;
  onCancelPinpoint?: () => void;
  onSelectMobilePane: (pane: MobilePane) => void;
  onSelectLineNumber: (updater: number | null | ((prev: number | null) => number | null)) => void;
  onSetSearchOpen: (updater: boolean | ((prev: boolean) => boolean)) => void;
  onSetSearchQuery: (query: string) => void;
  onToggleSearchMatchingOnly?: () => void;
  onPeekRisk: (riskId: string) => void;
  onPeekQa: (qaId: string) => void;
  onAskAboutCode: (prompt: string, contextLabel: string) => void;
  onOpenInlineQa?: OpenInlineQaHandler;
}

export function CodeViewport(props: CodeViewportProps) {
  if (props.navigation) {
    return <CodeViewportInner {...props} nav={props.navigation} />;
  }
  return <CodeViewportWithOwnNav {...props} />;
}

function CodeViewportWithOwnNav(props: CodeViewportProps) {
  const isPinpointPicking = Boolean(
    props.pinpointChallenge?.active &&
      (props.pinpointChallenge.status === 'picking' || props.pinpointChallenge.status === 'miss')
  );
  const nav = useCodeViewportNavigation({
    activeFile: props.activeFile,
    currentStep: props.currentStep,
    focusedLine: props.focusedLine,
    selectedLineNumber: props.selectedLineNumber,
    diffMode: props.diffMode,
    isPinpointPicking,
    searchOpen: props.searchOpen,
    searchQuery: props.searchQuery,
    searchMatchingOnly: props.searchMatchingOnly,
    risksByLine: props.risksByLine,
    qasByLine: props.qasByLine,
    onSetFocusedLine: props.onSetFocusedLine,
    onToggleSearchMatchingOnly: props.onToggleSearchMatchingOnly,
  });

  return <CodeViewportInner {...props} nav={nav} />;
}

function CodeViewportInner({
  activeFile,
  activeTraceId,
  currentStep,
  safeStepIdx,
  stepFlowEntry = null,
  stepCount = 0,
  fileStepLandmarks = null,
  manualFileId,
  focusedLine,
  wrapLines,
  spotlightEnabled,
  hideDebuggerControls = false,
  toolbarMode = 'default',
  shortcutsDisabled = false,
  pinpointChallenge = null,
  mobilePane,
  panelId = 'debugger-pane-code',
  tabId = 'debugger-pane-tab-code',
  selectedLineNumber,
  activeFileReviewed,
  activeFileNeedsFollowUp = false,
  needsFollowUpCount,
  canToggleFileReviewed,
  searchOpen,
  searchQuery,
  searchInputRef,
  inlineAnnotationMap,
  risksByLine,
  qasByLine,
  onToggleFileReviewed,
  onToggleNeedsFollowUp,
  onJumpToActiveStep,
  onSelectStep,
  onSelectStackFrame,
  onSetDiffMode,
  onToggleWrapLines,
  onToggleSpotlight,
  onPinpointLine,
  onRevealPinpoint,
  onCancelPinpoint,
  onSelectMobilePane,
  onSelectLineNumber,
  onSetSearchOpen,
  onSetSearchQuery,
  onPeekRisk,
  onPeekQa,
  onAskAboutCode,
  onOpenInlineQa,
  nav,
}: CodeViewportProps & { nav: CodeViewportNavigation }) {
  const isDesktop = useIsDesktop();
  const [searchMatchIdx, setSearchMatchIdx] = useState(0);
  const [searchFocusNonce, setSearchFocusNonce] = useState(0);
  const [hoveredRowIdx, setHoveredRowIdx] = useState<number | null>(null);
  const [rovingRowIdx, setRovingRowIdx] = useState<number | null>(null);

  const {
    effectiveDiffMode,
    foldSplitUnchanged,
    canFoldSplit,
    isSplitFolded,
    toggleFoldSplit,
    expandSplitAll,
    isSearchMatchingOnly,
    handleToggleSearchMatchingOnly,
    handleDisableSearchMatchingOnly,
    liveStatus,
    visibleLines,
    fileHunks,
    splitHunkHeaders,
    normalizedSearch,
    searchMatches,
    searchMatchSet,
    hiddenSearchMatchCount,
    hiddenSearchRecoveryKind,
    isMatchingOnlyActive,
    displayUnifiedLines,
    displaySplitRows,
    hunkRowIndexSet,
    splitHunkRowIndexSet,
    activeHunkIndices,
    currentHunkIndex,
    activeHunkHeaderIndex,
    jumpToHunkHeader,
    jumpHunk,
  } = nav;

  const codeScrollRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLElement | null>(null);
  const focusedLineRef = useRef<HTMLElement | null>(null);
  const activeSearchLineRef = useRef<HTMLElement | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);

  const isPinpointPicking = Boolean(
    pinpointChallenge?.active &&
      (pinpointChallenge.status === 'picking' || pinpointChallenge.status === 'miss')
  );

  const handleSetDiffMode = useCallback(
    (mode: DiffDisplayMode) => {
      if (isPinpointPicking && mode === 'diff') return;
      onSetDiffMode(mode);
    },
    [isPinpointPicking, onSetDiffMode]
  );

  const handleRecoverHiddenSearchMatches = useCallback(() => {
    if (hiddenSearchRecoveryKind === 'diff') {
      handleSetDiffMode('full');
    } else if (hiddenSearchRecoveryKind === 'split-fold') {
      expandSplitAll();
    }
  }, [hiddenSearchRecoveryKind, handleSetDiffMode, expandSplitAll]);

  const codeEdges = useScrollEdges(
    codeScrollRef,
    `${activeTraceId}:${safeStepIdx}:${manualFileId ?? ''}:${effectiveDiffMode}:${wrapLines}:${mobilePane}:${foldSplitUnchanged}:${isSearchMatchingOnly}:${searchQuery}:${focusedLine?.fileId ?? ''}:${focusedLine?.line ?? ''}:${focusedLine?.nonce ?? ''}`
  );

  // Reset hover/roving state when switching file or diff mode
  useEffect(() => {
    setHoveredRowIdx(null);
    setRovingRowIdx(null);
  }, [activeFile?.id, effectiveDiffMode]);

  const unifiedWordDiffMap = useMemo(
    () => (effectiveDiffMode === 'split' ? new Map() : computeUnifiedWordDiffMap(visibleLines)),
    [effectiveDiffMode, visibleLines]
  );

  const unifiedHunkHeaders = useMemo(
    () =>
      computeUnifiedHunkHeaders(visibleLines, effectiveDiffMode, {
        file: activeFile,
        risksByLine,
        qasByLine,
      }),
    [visibleLines, effectiveDiffMode, activeFile, risksByLine, qasByLine]
  );

  const effectiveUnifiedHunkHeaders = useMemo(() => {
    if (
      effectiveDiffMode === 'diff' &&
      unifiedHunkHeaders.size === 0 &&
      fileHunks.length === 1 &&
      visibleLines.length > 0
    ) {
      return new Map<number, UnifiedHunkHeader>([[0, fileHunks[0]]]);
    }
    return unifiedHunkHeaders;
  }, [effectiveDiffMode, unifiedHunkHeaders, fileHunks, visibleLines.length]);

  const handleOpenInlineQa = useCallback(
    (draft: InlineQaDraft) => {
      if (!onOpenInlineQa) return;
      if (onOpenInlineQa.length >= 2) {
        (
          onOpenInlineQa as (
            file: CodeFile,
            lineNumber: number,
            options?: { endLine?: number; hunkHeader?: string }
          ) => void
        )(draft.file, draft.lineNumber, {
          endLine: draft.endLine,
          hunkHeader: draft.hunkHeader,
        });
      } else {
        (onOpenInlineQa as (d: InlineQaDraft) => void)(draft);
      }
    },
    [onOpenInlineQa]
  );

  useEffect(() => {
    setSearchMatchIdx(0);
  }, [searchQuery, activeFile?.id, effectiveDiffMode]);

  const safeSearchMatchIdx =
    searchMatches.length > 0
      ? ((searchMatchIdx % searchMatches.length) + searchMatches.length) % searchMatches.length
      : 0;
  const activeSearchRowIdx = searchMatches.length > 0 ? searchMatches[safeSearchMatchIdx] : -1;

  // Keyboard hunk navigation: Alt+ArrowDown (next hunk) / Alt+ArrowUp (previous hunk)
  useEffect(() => {
    if (shortcutsDisabled || activeHunkIndices.length === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;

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

      e.preventDefault();
      jumpHunk(e.key === 'ArrowDown' ? 1 : -1);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsDisabled, activeHunkIndices.length, jumpHunk]);

  // Keyboard shortcut: '/' opens and focuses in-file diff search bar
  useEffect(() => {
    if (shortcutsDisabled || !activeFile) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== '/') return;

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

      e.preventDefault();
      onSetSearchOpen(true);
      setSearchFocusNonce((n) => n + 1);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsDisabled, activeFile, onSetSearchOpen]);

  useEffect(() => {
    if (!searchOpen || searchFocusNonce === 0) return;
    const input = searchInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [searchOpen, searchFocusNonce, searchInputRef]);

  const displaySearchMatchSet = useMemo(() => {
    if (!isMatchingOnlyActive) return searchMatchSet;
    const count =
      effectiveDiffMode === 'split' ? displaySplitRows.length : displayUnifiedLines.length;
    const set = new Set<number>();
    for (let i = 0; i < count; i++) set.add(i);
    return set;
  }, [
    isMatchingOnlyActive,
    searchMatchSet,
    effectiveDiffMode,
    displaySplitRows.length,
    displayUnifiedLines.length,
  ]);

  const displayActiveSearchRowIdx = isMatchingOnlyActive
    ? searchMatches.length > 0
      ? safeSearchMatchIdx
      : -1
    : activeSearchRowIdx;

  const displayUnifiedWordDiffMap = useMemo(() => {
    if (!isMatchingOnlyActive || effectiveDiffMode === 'split') return unifiedWordDiffMap;
    const remapped = new Map<number, Array<[number, number]>>();
    searchMatches.forEach((origIdx, filteredIdx) => {
      const ranges = unifiedWordDiffMap.get(origIdx);
      if (ranges) remapped.set(filteredIdx, ranges);
    });
    return remapped;
  }, [isMatchingOnlyActive, effectiveDiffMode, searchMatches, unifiedWordDiffMap]);

  const displayHunkRowIndexSet = useMemo(() => {
    if (!isMatchingOnlyActive || effectiveDiffMode === 'split') return hunkRowIndexSet;
    const remapped = new Set<number>();
    searchMatches.forEach((origIdx, filteredIdx) => {
      if (hunkRowIndexSet.has(origIdx)) remapped.add(filteredIdx);
    });
    return remapped;
  }, [isMatchingOnlyActive, effectiveDiffMode, searchMatches, hunkRowIndexSet]);

  const displaySplitHunkRowIndexSet = useMemo(() => {
    if (!isMatchingOnlyActive || effectiveDiffMode !== 'split') return splitHunkRowIndexSet;
    const remapped = new Set<number>();
    searchMatches.forEach((origIdx, filteredIdx) => {
      if (splitHunkRowIndexSet.has(origIdx)) remapped.add(filteredIdx);
    });
    return remapped;
  }, [isMatchingOnlyActive, effectiveDiffMode, searchMatches, splitHunkRowIndexSet]);

  const displayTotalRowCount =
    effectiveDiffMode === 'split' ? displaySplitRows.length : displayUnifiedLines.length;
  const displayIsVirtualized = displayTotalRowCount > VIRTUALIZE_THRESHOLD;

  const goToNextSearchMatch = useCallback(() => {
    if (searchMatches.length === 0) return;
    setSearchMatchIdx((i) => (i + 1) % searchMatches.length);
  }, [searchMatches.length]);

  const goToPrevSearchMatch = useCallback(() => {
    if (searchMatches.length === 0) return;
    setSearchMatchIdx((i) => (i - 1 + searchMatches.length) % searchMatches.length);
  }, [searchMatches.length]);

  const interactiveRowIndices = useMemo(
    () => computeInteractiveRowIndices(effectiveDiffMode, displaySplitRows, displayUnifiedLines),
    [effectiveDiffMode, displaySplitRows, displayUnifiedLines]
  );

  const effectiveInlineAnnotationMap = useMemo(
    () => (isPinpointPicking ? new Map<number, { label: string; tone?: string }>() : inlineAnnotationMap),
    [isPinpointPicking, inlineAnnotationMap]
  );

  const effectiveFileStepLandmarks =
    !hideDebuggerControls && !isPinpointPicking ? fileStepLandmarks : undefined;

  const { virtualWindow, handleCodeRowKeyDown: baseHandleCodeRowKeyDown } = useCodeViewportScroll({
    codeScrollRef,
    activeLineRef,
    focusedLineRef,
    activeSearchLineRef,
    activeFile,
    activeTraceId,
    currentStep,
    safeStepIdx,
    manualFileId,
    focusedLine,
    diffMode: effectiveDiffMode,
    wrapLines,
    mobilePane,
    isVirtualized: displayIsVirtualized,
    totalRowCount: displayTotalRowCount,
    splitRows: displaySplitRows,
    visibleLines: displayUnifiedLines,
    inlineAnnotationMap: effectiveInlineAnnotationMap,
    risksByLine,
    qasByLine,
    selectedLineNumber,
    fileStepLandmarks: effectiveFileStepLandmarks,
    searchOpen,
    searchQuery,
    activeSearchRowIdx: displayActiveSearchRowIdx,
    interactiveRowIndices,
    pinpointActive: isPinpointPicking,
    onPinpointLine,
    onSetRovingRowIdx: setRovingRowIdx,
    onSelectLineNumber,
  });

  // Let Alt+ArrowDown / Alt+ArrowUp bubble to window hunk-jump shortcut instead of roving focus
  const handleCodeRowKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLElement>, rowIdx: number, lineNumber: number) => {
      if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        return;
      }
      baseHandleCodeRowKeyDown(e, rowIdx, lineNumber);
    },
    [baseHandleCodeRowKeyDown]
  );

  const renderedUnifiedLines = useMemo(
    () =>
      effectiveDiffMode === 'split'
        ? []
        : displayIsVirtualized
          ? displayUnifiedLines.slice(virtualWindow.startIdx, virtualWindow.endIdx)
          : displayUnifiedLines,
    [
      effectiveDiffMode,
      displayIsVirtualized,
      displayUnifiedLines,
      virtualWindow.startIdx,
      virtualWindow.endIdx,
    ]
  );

  const renderedSplitRows = useMemo(
    () =>
      effectiveDiffMode !== 'split'
        ? []
        : displayIsVirtualized
          ? displaySplitRows.slice(virtualWindow.startIdx, virtualWindow.endIdx)
          : displaySplitRows,
    [
      effectiveDiffMode,
      displayIsVirtualized,
      displaySplitRows,
      virtualWindow.startIdx,
      virtualWindow.endIdx,
    ]
  );

  const isViewingStepFile = Boolean(
    currentStep && activeFile && currentStep.fileId === activeFile.id
  );
  const isFocusedInActiveFile = Boolean(
    activeFile && focusedLine && focusedLine.fileId === activeFile.id
  );
  const isSpotlightActive = Boolean(
    !isPinpointPicking && spotlightEnabled && isViewingStepFile && currentStep && !isFocusedInActiveFile
  );
  const isOffActiveStep = Boolean(
    stepFlowEntry &&
      ((manualFileId && manualFileId !== stepFlowEntry.step.fileId) || Boolean(focusedLine))
  );

  const activeTabbableRowIdx = useMemo(
    () =>
      computeActiveTabbableRowIdx({
        interactiveRowIndices,
        windowStartIdx: virtualWindow.startIdx,
        windowEndIdx: virtualWindow.endIdx,
        rovingRowIdx,
        diffMode: effectiveDiffMode,
        splitRows: displaySplitRows,
        visibleLines: displayUnifiedLines,
        selectedLineNumber,
        isViewingStepFile,
        currentStep,
      }),
    [
      interactiveRowIndices,
      virtualWindow.startIdx,
      virtualWindow.endIdx,
      rovingRowIdx,
      effectiveDiffMode,
      displaySplitRows,
      displayUnifiedLines,
      selectedLineNumber,
      isViewingStepFile,
      currentStep,
    ]
  );

  // Guard line clicks against drag-to-select text gestures
  const handleLinePointerDown = useCallback((x: number, y: number) => {
    pointerDownRef.current = { x, y };
  }, []);

  const handleLineClick = useCallback(
    (e: ReactMouseEvent<HTMLElement>, lineNumber: number) => {
      const down = pointerDownRef.current;
      pointerDownRef.current = null;
      if (down) {
        const dx = e.clientX - down.x;
        const dy = e.clientY - down.y;
        if (Math.hypot(dx, dy) > LINE_CLICK_DRAG_THRESHOLD_PX) {
          return;
        }
      }
      if (hasActiveTextSelection()) {
        return;
      }
      if (isPinpointPicking && onPinpointLine) {
        onPinpointLine(lineNumber);
        return;
      }
      onSelectLineNumber((prev) => (prev === lineNumber ? null : lineNumber));
    },
    [isPinpointPicking, onPinpointLine, onSelectLineNumber]
  );

  return (
    <section
      id={panelId}
      role={isDesktop ? undefined : 'tabpanel'}
      aria-labelledby={isDesktop ? undefined : tabId}
      aria-label={
        isDesktop
          ? activeFile
            ? `Code viewport: ${shortName(activeFile.path) || activeFile.path}`
            : 'Code viewport'
          : undefined
      }
      className={`${
        mobilePane === 'code' ? 'flex' : 'hidden'
      } lg:flex flex-col min-h-0 bg-[var(--cc-bg-code)] overflow-hidden relative`}
    >
      <div aria-live="polite" aria-atomic="true" className="sr-only" data-viewport-status="true">
        {liveStatus}
      </div>
      {toolbarMode === 'integrated' && activeFile && (
        <div className="sr-only" data-viewport-active-file={activeFile.id}>
          Active file: {activeFile.path}
        </div>
      )}

      <CodeViewportToolbar
        activeFile={activeFile}
        currentStep={currentStep}
        safeStepIdx={safeStepIdx}
        manualFileId={manualFileId}
        focusedLine={focusedLine}
        diffMode={effectiveDiffMode}
        wrapLines={wrapLines}
        spotlightEnabled={spotlightEnabled}
        hideDebuggerControls={hideDebuggerControls}
        hideTopBar={toolbarMode === 'integrated'}
        activeFileReviewed={activeFileReviewed}
        activeFileNeedsFollowUp={activeFileNeedsFollowUp}
        needsFollowUpCount={needsFollowUpCount}
        canToggleFileReviewed={canToggleFileReviewed}
        hunkCount={activeHunkIndices.length}
        currentHunkIndex={currentHunkIndex}
        hunks={fileHunks}
        activeHunkHeaderIndex={activeHunkHeaderIndex}
        onJumpToHunkHeader={jumpToHunkHeader}
        foldSplitUnchanged={isSplitFolded}
        canFoldSplit={canFoldSplit}
        onToggleFoldSplit={toggleFoldSplit}
        searchOpen={searchOpen}
        searchQuery={searchQuery}
        normalizedSearch={normalizedSearch}
        searchMatchCount={searchMatches.length}
        safeSearchMatchIdx={safeSearchMatchIdx}
        searchMatchingOnly={isSearchMatchingOnly}
        hiddenSearchMatchCount={hiddenSearchMatchCount}
        hiddenSearchRecoveryKind={hiddenSearchRecoveryKind}
        onRecoverHiddenSearchMatches={
          hiddenSearchRecoveryKind ? handleRecoverHiddenSearchMatches : undefined
        }
        searchInputRef={searchInputRef}
        pinpointChallenge={pinpointChallenge}
        onRevealPinpoint={onRevealPinpoint}
        onCancelPinpoint={onCancelPinpoint}
        onToggleFileReviewed={onToggleFileReviewed}
        onToggleNeedsFollowUp={onToggleNeedsFollowUp}
        onJumpToActiveStep={onJumpToActiveStep}
        onJumpHunk={jumpHunk}
        onSetDiffMode={handleSetDiffMode}
        onToggleWrapLines={onToggleWrapLines}
        onToggleSpotlight={onToggleSpotlight}
        onSelectMobilePane={onSelectMobilePane}
        onSetSearchOpen={onSetSearchOpen}
        onSetSearchQuery={onSetSearchQuery}
        onToggleSearchMatchingOnly={handleToggleSearchMatchingOnly}
        onNextSearchMatch={goToNextSearchMatch}
        onPrevSearchMatch={goToPrevSearchMatch}
      />

      {/* Always-Visible Call-Chain Breadcrumb & Caller Inspection Strip (Debugger mode only) */}
      {!hideDebuggerControls &&
        stepFlowEntry &&
        !isPinpointPicking &&
        !searchOpen && (
          <CallChainStrip
            stepFlowEntry={stepFlowEntry}
            stepCount={stepCount}
            focusedLine={focusedLine}
            isOffActiveStep={isOffActiveStep}
            onSelectStackFrame={onSelectStackFrame}
            onJumpToActiveStep={onJumpToActiveStep}
          />
        )}

      {/* Slim Single-Row Change-Heat Minimap (Diff Browser multi-hunk files only) */}
      {hideDebuggerControls &&
        activeFile &&
        !searchOpen &&
        fileHunks.length > 1 &&
        !isPinpointPicking && (
        <div
          data-testid="hunk-navigation-strip"
          className="shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]/90 px-2.5 sm:px-3 py-0.5 sm:py-1"
        >
          <div
            role="group"
            aria-label="Change heat minimap"
            className="flex items-center gap-1 w-full"
          >
            {fileHunks.map((hunk) => {
              const churn = Math.max(1, hunk.additions + hunk.deletions);
              const isActive = activeHunkHeaderIndex === hunk.hunkIndex;
              const heatColorClass =
                hunk.additions > 0 && hunk.deletions === 0
                  ? 'bg-[var(--cc-minimap-add)] hover:bg-[var(--cc-minimap-add-hover)]'
                  : hunk.deletions > 0 && hunk.additions === 0
                    ? 'bg-[var(--cc-minimap-del)] hover:bg-[var(--cc-minimap-del-hover)]'
                    : 'bg-[var(--cc-minimap-mixed)] hover:bg-[var(--cc-minimap-mixed-hover)]';

              return (
                <button
                  key={`minimap-${hunk.hunkIndex}-${hunk.startLine}`}
                  type="button"
                  style={{ flexGrow: churn, flexBasis: '12px' }}
                  onClick={() => jumpToHunkHeader(hunk)}
                  aria-label={`Hunk ${hunk.hunkIndex + 1} change heat: ${
                    hunk.symbolContext ?? `L${hunk.startLine}-L${hunk.endLine}`
                  }, +${hunk.additions}/-${hunk.deletions}${
                    hunk.riskCount > 0
                      ? `, ${formatHunkRiskAriaLabel(hunk.riskCount, hunk.todoRiskCount)}`
                      : ''
                  }${hunk.noteCount > 0 ? `, ${hunk.noteCount} notes` : ''}`}
                  title={`${hunk.symbolContext ?? `Hunk ${hunk.hunkIndex + 1}`} (L${hunk.startLine}–L${hunk.endLine}) · +${hunk.additions}/-${hunk.deletions}`}
                  className={`relative h-2 sm:h-2.5 rounded-sm transition-all cursor-pointer flex items-center justify-end gap-0.5 px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)] ${heatColorClass} ${
                    isActive
                      ? 'ring-2 ring-[var(--cc-accent)] ring-offset-1 ring-offset-[var(--cc-bg-shell)]'
                      : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  {hunk.riskCount > 0 && (
                    <span
                      aria-hidden="true"
                      data-minimap-risk-tone={hunk.todoRiskCount > 0 ? 'danger' : 'signal'}
                      className={`w-1.5 h-1.5 ring-1 shrink-0 ${
                        hunk.todoRiskCount > 0
                          ? 'rounded-[2px] rotate-45 bg-[var(--cc-minimap-risk-dot)] ring-[var(--cc-minimap-risk-ring)]'
                          : 'rounded-full bg-[var(--cc-signal)] ring-[var(--cc-signal-border)]'
                      }`}
                    />
                  )}
                  {hunk.noteCount > 0 && (
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-[var(--cc-minimap-note-dot)] ring-1 ring-[var(--cc-minimap-note-ring)] shrink-0"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Code Lines (Unified Dual-Gutter OR Pane-Scrollable Split View) */}
      <div className="flex-1 min-h-0 relative flex flex-col overflow-hidden">
        {codeEdges.hasOverflowX && (
          <div
            className="shrink-0 h-1 bg-[var(--cc-bg-shell)] border-b border-[var(--cc-border-subtle)] relative overflow-hidden"
            aria-hidden="true"
          >
            <div
              className="h-full bg-[var(--cc-accent)]/70 rounded-full transition-all duration-100"
              style={{
                width: '32%',
                transform: `translateX(${Math.round(codeEdges.progressX * 212)}%)`,
              }}
            />
          </div>
        )}

        <div
          ref={codeScrollRef}
          data-scroll-primary="true"
          data-scroll-label="Code"
          className="flex-1 min-h-0 overflow-auto scroll-pt-10 scroll-pb-12 font-mono text-[12px] sm:text-[12.5px] leading-[1.5] pb-16 lg:cc-overscroll-contain"
        >
          {isMatchingOnlyActive && searchMatches.length === 0 ? (
            <div
              role="status"
              data-testid="search-matching-empty-state"
              className="flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center font-sans"
            >
              <p className="text-sm font-medium text-[var(--cc-text-primary)]">
                No lines match “{searchQuery.trim()}”
              </p>
              <p className="text-xs text-[var(--cc-text-muted)] max-w-sm">
                Try a different search term or turn off “Matching only” to view the full diff.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleDisableSearchMatchingOnly}
                  className="cc-btn-secondary px-3 py-1.5 text-xs cursor-pointer"
                >
                  Show all lines
                </button>
                <button
                  type="button"
                  onClick={() => onSetSearchQuery('')}
                  className="cc-btn-ghost px-3 py-1.5 text-xs border border-[var(--cc-border-default)] cursor-pointer"
                >
                  Clear search
                </button>
              </div>
            </div>
          ) : effectiveDiffMode === 'split' && activeFile ? (
            <SplitDiffPane
              activeFile={activeFile}
              currentStep={currentStep}
              focusedLine={focusedLine}
              wrapLines={wrapLines}
              isViewingStepFile={isViewingStepFile}
              isSpotlightActive={isSpotlightActive}
              pinpointChallenge={pinpointChallenge}
              canScrollRight={codeEdges.canRight}
              selectedLineNumber={selectedLineNumber}
              activeTabbableRowIdx={activeTabbableRowIdx}
              activeSearchRowIdx={displayActiveSearchRowIdx}
              virtualWindow={virtualWindow}
              renderedSplitRows={renderedSplitRows}
              splitHunkRowIndexSet={displaySplitHunkRowIndexSet}
              splitHunkHeaders={isMatchingOnlyActive ? undefined : splitHunkHeaders}
              onExpandSplitAll={
                isSplitFolded && !isMatchingOnlyActive
                  ? expandSplitAll
                  : undefined
              }
              searchQuery={normalizedSearch}
              searchMatchSet={displaySearchMatchSet}
              inlineAnnotationMap={effectiveInlineAnnotationMap}
              risksByLine={risksByLine}
              qasByLine={qasByLine}
              fileStepLandmarks={effectiveFileStepLandmarks}
              onSelectStep={onSelectStep}
              focusedLineRef={focusedLineRef}
              activeLineRef={activeLineRef}
              activeSearchLineRef={activeSearchLineRef}
              onSetRovingRowIdx={setRovingRowIdx}
              onClearSelectedLine={() => onSelectLineNumber(null)}
              onLinePointerDown={handleLinePointerDown}
              onLineClick={handleLineClick}
              onCodeRowKeyDown={handleCodeRowKeyDown}
              onPeekRisk={onPeekRisk}
              onPeekQa={onPeekQa}
              onAskAboutCode={onAskAboutCode}
              onOpenInlineQa={handleOpenInlineQa}
            />
          ) : (
            <UnifiedDiffPane
              activeFile={activeFile}
              currentStep={currentStep}
              focusedLine={focusedLine}
              diffMode={effectiveDiffMode}
              wrapLines={wrapLines}
              isVirtualized={displayIsVirtualized}
              isViewingStepFile={isViewingStepFile}
              isSpotlightActive={isSpotlightActive}
              pinpointChallenge={pinpointChallenge}
              selectedLineNumber={selectedLineNumber}
              hoveredRowIdx={hoveredRowIdx}
              activeTabbableRowIdx={activeTabbableRowIdx}
              activeSearchRowIdx={displayActiveSearchRowIdx}
              virtualWindow={virtualWindow}
              renderedUnifiedLines={renderedUnifiedLines}
              hunkRowIndexSet={displayHunkRowIndexSet}
              unifiedWordDiffMap={displayUnifiedWordDiffMap}
              unifiedHunkHeaders={isMatchingOnlyActive ? undefined : effectiveUnifiedHunkHeaders}
              onExpandFullFile={
                effectiveDiffMode === 'diff' && !isMatchingOnlyActive
                  ? () => handleSetDiffMode('full')
                  : undefined
              }
              searchQuery={normalizedSearch}
              searchMatchSet={displaySearchMatchSet}
              inlineAnnotationMap={effectiveInlineAnnotationMap}
              risksByLine={risksByLine}
              qasByLine={qasByLine}
              fileStepLandmarks={effectiveFileStepLandmarks}
              onSelectStep={onSelectStep}
              focusedLineRef={focusedLineRef}
              activeLineRef={activeLineRef}
              activeSearchLineRef={activeSearchLineRef}
              onSetHoveredRowIdx={setHoveredRowIdx}
              onSetRovingRowIdx={setRovingRowIdx}
              onLinePointerDown={handleLinePointerDown}
              onLineClick={handleLineClick}
              onCodeRowKeyDown={handleCodeRowKeyDown}
              onPeekRisk={onPeekRisk}
              onPeekQa={onPeekQa}
              onAskAboutCode={onAskAboutCode}
              onOpenInlineQa={onOpenInlineQa ? handleOpenInlineQa : undefined}
            />
          )}
        </div>

        {/* Subtle edge fade cues on right/bottom whenever code is scrollable */}
        {codeEdges.canRight && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[var(--cc-bg-code)] to-transparent z-10"
          />
        )}
        {codeEdges.canDown && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[var(--cc-bg-code)] to-transparent z-10"
          />
        )}
      </div>
    </section>
  );
}
