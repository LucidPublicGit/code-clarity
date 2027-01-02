import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
} from 'react';
import { ArrowRight, CheckCircle2, Clock, Crosshair, Eye, Flag, MessageSquarePlus, Sparkles } from 'lucide-react';
import type { AssumptionItem, CodeFile, CodeLine, QAItem, TraceStep } from '@shared/schema';
import { highlightLine } from '@/lib/highlight';
import { renderInlineMarkdown } from '@/lib/markdown';
import {
  buildLineAskAiPayload,
  buildLineInlineQaDraft,
  LineMetaBadges,
} from './LineMetaBadges';
import { LineCallout } from '../code/LineCallout';
import {
  computeWordDiffRanges,
  formatHunkRiskAriaLabel,
  formatHunkRiskLabel,
  hasActiveTextSelection,
  highlightSearchInHtml,
  highlightWordDiffInHtml,
  LINE_CLICK_DRAG_THRESHOLD_PX,
  type UnifiedHunkHeader,
  type VirtualWindow,
} from './codeViewportHelpers';
import {
  formatPinpointDirectionHint,
  type FocusedLineState,
  type InlineQaDraft,
  type PinpointChallengeState,
  type SplitRow,
} from './types';
import type {
  FileLineCallerLandmark,
  FileLineStepLandmark,
  FileStepLandmarks,
} from './executionFlow';
import { LineStepLandmarks } from './flowVisuals';

export interface SplitDiffPaneProps {
  activeFile: CodeFile;
  currentStep: TraceStep | null;
  focusedLine: FocusedLineState | null;
  wrapLines: boolean;
  isViewingStepFile: boolean;
  isSpotlightActive: boolean;
  pinpointChallenge?: PinpointChallengeState | null;
  canScrollRight: boolean;
  selectedLineNumber: number | null;
  activeTabbableRowIdx: number;
  activeSearchRowIdx: number;
  virtualWindow: VirtualWindow;
  renderedSplitRows: SplitRow[];
  splitHunkRowIndexSet: Set<number>;
  splitHunkHeaders?: Map<number, UnifiedHunkHeader>;
  onExpandSplitAll?: () => void;
  searchQuery?: string;
  searchMatchSet: Set<number>;
  inlineAnnotationMap: Map<number, { label: string; tone?: string }>;
  risksByLine: Map<number, AssumptionItem[]>;
  qasByLine: Map<number, QAItem[]>;
  fileStepLandmarks?: FileStepLandmarks | null;
  onSelectStep?: (stepIndex: number) => void;
  focusedLineRef: MutableRefObject<HTMLElement | null>;
  activeLineRef: MutableRefObject<HTMLElement | null>;
  activeSearchLineRef: MutableRefObject<HTMLElement | null>;
  onSetRovingRowIdx: (idx: number) => void;
  onClearSelectedLine?: () => void;
  onLinePointerDown: (x: number, y: number) => void;
  onLineClick: (e: ReactMouseEvent<HTMLElement>, lineNumber: number) => void;
  onCodeRowKeyDown: (
    e: ReactKeyboardEvent<HTMLElement>,
    rowIdx: number,
    lineNumber: number
  ) => void;
  onPeekRisk: (riskId: string) => void;
  onPeekQa: (qaId: string) => void;
  onAskAboutCode: (prompt: string, contextLabel: string) => void;
  onOpenInlineQa: (draft: InlineQaDraft) => void;
}

interface SplitRowViewModel {
  idx: number;
  l: CodeLine | null;
  r: CodeLine | null;
  isInActiveRange: boolean;
  isPointerLine: boolean;
  isFocused: boolean;
  isHunkStart: boolean;
  rAnnotation: { label: string; tone?: string } | undefined;
  rRisks: AssumptionItem[] | undefined;
  rQas: QAItem[] | undefined;
  rStepLandmarks: FileLineStepLandmark[] | undefined;
  rCallerLandmarks: FileLineCallerLandmark[] | undefined;
  isSelectedLine: boolean;
  isSelectedRemoved: boolean;
  isSearchMatch: boolean;
  isActiveSearchMatch: boolean;
  hasRightLineMeta: boolean;
  hasRightMeta: boolean;
  isTabbable: boolean;
  isLeftTabbable: boolean;
  isDimmedBySpotlight: boolean;
  isPinpointCorrectLine: boolean;
  isPinpointRevealedLine: boolean;
  isPinpointMissLine: boolean;
  rowHighlightBg: string;
  rowHighlightRing: string;
  leftHtml: string;
  rightHtml: string;
}

export function SplitDiffPane({
  activeFile,
  currentStep,
  focusedLine,
  wrapLines,
  isViewingStepFile,
  isSpotlightActive,
  pinpointChallenge = null,
  canScrollRight,
  selectedLineNumber,
  activeTabbableRowIdx,
  activeSearchRowIdx,
  virtualWindow,
  renderedSplitRows,
  splitHunkRowIndexSet,
  splitHunkHeaders,
  onExpandSplitAll,
  searchQuery = '',
  searchMatchSet,
  inlineAnnotationMap,
  risksByLine,
  qasByLine,
  fileStepLandmarks = null,
  onSelectStep,
  focusedLineRef,
  activeLineRef,
  activeSearchLineRef,
  onSetRovingRowIdx,
  onClearSelectedLine,
  onLinePointerDown,
  onLineClick,
  onCodeRowKeyDown,
  onPeekRisk,
  onPeekQa,
  onAskAboutCode,
  onOpenInlineQa,
}: SplitDiffPaneProps) {
  const leftRowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const rightRowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const leftPaneRef = useRef<HTMLDivElement | null>(null);
  const rightPaneRef = useRef<HTMLDivElement | null>(null);
  const removedPointerDownRef = useRef<{ x: number; y: number } | null>(null);

  const [hoveredRightRowIdx, setHoveredRightRowIdx] = useState<number | null>(null);
  const [focusedRightRowIdx, setFocusedRightRowIdx] = useState<number | null>(null);
  const [hoveredLeftRowIdx, setHoveredLeftRowIdx] = useState<number | null>(null);
  const [focusedLeftRowIdx, setFocusedLeftRowIdx] = useState<number | null>(null);
  const [selectedRemovedRowIdx, setSelectedRemovedRowIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoveredRightRowIdx(null);
    setFocusedRightRowIdx(null);
    setHoveredLeftRowIdx(null);
    setFocusedLeftRowIdx(null);
    setSelectedRemovedRowIdx(null);
  }, [activeFile.id]);

  useEffect(() => {
    if (selectedLineNumber !== null) {
      setSelectedRemovedRowIdx(null);
    }
  }, [selectedLineNumber]);

  // Keep paired Left/Right rows strictly aligned in unwrapped 50/50 split mode
  // whenever right-side annotations, risk/Q&A badges, or selected-line actions change row height.
  useLayoutEffect(() => {
    if (wrapLines) return;

    const syncRowHeights = () => {
      const leftMap = leftRowRefs.current;
      const rightMap = rightRowRefs.current;

      for (const el of leftMap.values()) {
        if (el.style.height) el.style.height = '';
      }
      for (const el of rightMap.values()) {
        if (el.style.height) el.style.height = '';
      }

      const adjustments: Array<{
        left: HTMLTableRowElement;
        right: HTMLTableRowElement;
        height: number;
      }> = [];

      for (const [idx, rightEl] of rightMap.entries()) {
        const leftEl = leftMap.get(idx);
        if (!leftEl) continue;
        const lh = leftEl.getBoundingClientRect().height;
        const rh = rightEl.getBoundingClientRect().height;
        if (lh > 0 && rh > 0 && Math.abs(lh - rh) > 0.5) {
          adjustments.push({
            left: leftEl,
            right: rightEl,
            height: Math.ceil(Math.max(lh, rh)),
          });
        }
      }

      for (const { left, right, height } of adjustments) {
        const px = `${height}px`;
        left.style.height = px;
        right.style.height = px;
      }
    };

    syncRowHeights();

    const leftPaneEl = leftPaneRef.current;
    const rightPaneEl = rightPaneRef.current;
    if ((!leftPaneEl && !rightPaneEl) || typeof ResizeObserver === 'undefined') return;

    let rafId: number | null = null;
    const ro = new ResizeObserver(() => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          syncRowHeights();
        });
      }
    });
    if (leftPaneEl) ro.observe(leftPaneEl);
    if (rightPaneEl) ro.observe(rightPaneEl);

    return () => {
      ro.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [
    wrapLines,
    renderedSplitRows,
    splitHunkHeaders,
    virtualWindow.startIdx,
    selectedLineNumber,
    selectedRemovedRowIdx,
    inlineAnnotationMap,
    risksByLine,
    qasByLine,
    fileStepLandmarks,
    searchQuery,
    pinpointChallenge,
  ]);

  const firstRemovedSliceOffset =
    activeTabbableRowIdx === -1
      ? renderedSplitRows.findIndex((row) => row.left?.change === 'removed')
      : -1;
  const firstRemovedRowIdx =
    firstRemovedSliceOffset >= 0 ? virtualWindow.startIdx + firstRemovedSliceOffset : -1;

  const handleRemovedLineClick = (e: ReactMouseEvent<HTMLElement>, rowIdx: number) => {
    const down = removedPointerDownRef.current;
    removedPointerDownRef.current = null;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > LINE_CLICK_DRAG_THRESHOLD_PX) {
      return;
    }
    if (hasActiveTextSelection()) {
      return;
    }
    if (selectedLineNumber !== null) {
      onLineClick(e, selectedLineNumber);
    }
    setSelectedRemovedRowIdx((prev) => (prev === rowIdx ? null : rowIdx));
  };

  const isPinpointActive = Boolean(pinpointChallenge?.active);
  const isPinpointHidingSpoilers = Boolean(
    isPinpointActive &&
      (pinpointChallenge!.status === 'picking' || pinpointChallenge!.status === 'miss')
  );
  const isPinpointResolved = Boolean(
    isPinpointActive &&
      (pinpointChallenge!.status === 'correct' || pinpointChallenge!.status === 'revealed')
  );
  const pinpointTargetSet = new Set(pinpointChallenge?.targetLines ?? []);
  const pinpointExplanationLine = isPinpointResolved
    ? (pinpointChallenge!.pickedLine ??
        pinpointChallenge!.targetLines[pinpointChallenge!.targetLines.length - 1] ??
        null)
    : null;

  const handleRemovedLineKeyDown = (
    e: ReactKeyboardEvent<HTMLElement>,
    rowIdx: number,
    oldLineNumber: number,
    hasRightLine: boolean
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (isPinpointHidingSpoilers) return;
      if (selectedLineNumber !== null) {
        if (onClearSelectedLine) {
          onClearSelectedLine();
        } else if (!isPinpointActive) {
          onCodeRowKeyDown(e, rowIdx, selectedLineNumber);
        }
      }
      setSelectedRemovedRowIdx((prev) => (prev === rowIdx ? null : rowIdx));
    } else if (e.key === 'Escape') {
      if (selectedRemovedRowIdx !== null) {
        e.preventDefault();
        e.stopPropagation();
        setSelectedRemovedRowIdx(null);
      } else if (selectedLineNumber !== null) {
        onCodeRowKeyDown(e, rowIdx, oldLineNumber);
      }
    } else if (e.key === 'ArrowRight' && hasRightLine) {
      e.preventDefault();
      e.stopPropagation();
      const scrollRoot = e.currentTarget.closest<HTMLElement>('[data-scroll-primary="true"]');
      scrollRoot?.querySelector<HTMLElement>(`[data-code-row-idx="${rowIdx}"]`)?.focus();
    } else if (
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp' ||
      e.key === 'Home' ||
      e.key === 'End'
    ) {
      onCodeRowKeyDown(e, rowIdx, oldLineNumber);
    }
  };

  const rowModels: SplitRowViewModel[] = renderedSplitRows.map((row, sliceOffset) => {
    const idx = virtualWindow.startIdx + sliceOffset;
    const r = row.right;
    const l = row.left;
    const isLeftRemoved = l?.change === 'removed';
    const isInActiveRange = Boolean(
      !isPinpointHidingSpoilers &&
        r &&
        isViewingStepFile &&
        currentStep &&
        r.lineNumber >= currentStep.startLine &&
        r.lineNumber <= currentStep.endLine
    );
    const isPointerLine = Boolean(
      !isPinpointHidingSpoilers &&
        r &&
        isViewingStepFile &&
        currentStep &&
        r.lineNumber === currentStep.startLine
    );
    const isPinpointCorrectLine = Boolean(
      isPinpointActive &&
        pinpointChallenge!.status === 'correct' &&
        r &&
        (pinpointTargetSet.has(r.lineNumber) || pinpointChallenge!.pickedLine === r.lineNumber)
    );
    const isPinpointRevealedLine = Boolean(
      isPinpointActive &&
        pinpointChallenge!.status === 'revealed' &&
        r &&
        (pinpointTargetSet.has(r.lineNumber) || pinpointChallenge!.pickedLine === r.lineNumber)
    );
    const isPinpointMissLine = Boolean(
      isPinpointActive &&
        pinpointChallenge!.status === 'miss' &&
        r &&
        pinpointChallenge!.pickedLine === r.lineNumber
    );
    const hasRowFocus =
      focusedLine?.fileId === activeFile.id &&
      focusedLine.rowIndex !== undefined &&
      focusedLine.mode === 'split';
    const isFocused = Boolean(
      focusedLine?.fileId === activeFile.id &&
        (hasRowFocus
          ? idx === focusedLine.rowIndex
          : Boolean(r) && r!.lineNumber === focusedLine.line)
    );
    const isHunkStart = splitHunkRowIndexSet.has(idx);
    const rAnnotation = r ? inlineAnnotationMap.get(r.lineNumber) : undefined;
    const rRisks = r ? risksByLine.get(r.lineNumber) : undefined;
    const rQas = r ? qasByLine.get(r.lineNumber) : undefined;
    const rStepLandmarks: FileLineStepLandmark[] | undefined =
      r && !isPinpointHidingSpoilers && fileStepLandmarks
        ? fileStepLandmarks.stepsByLine.get(r.lineNumber)
        : undefined;
    const rCallerLandmarks: FileLineCallerLandmark[] | undefined =
      r && !isPinpointHidingSpoilers && fileStepLandmarks
        ? fileStepLandmarks.callersByLine.get(r.lineNumber)
        : undefined;
    const isSelectedLine = Boolean(r && selectedLineNumber === r.lineNumber);
    const isSelectedRemoved = Boolean(isLeftRemoved && selectedRemovedRowIdx === idx);
    const isSearchMatch = searchMatchSet.has(idx);
    const isActiveSearchMatch = idx === activeSearchRowIdx;
    const hasRightLineMeta = Boolean(rRisks?.length || rQas?.length || isSelectedLine);
    const hasRightMeta = Boolean(
      hasRightLineMeta || rStepLandmarks?.length || rCallerLandmarks?.length
    );
    const isPureDeletion = Boolean(isLeftRemoved && !r);
    const isTabbable = Boolean(r && idx === activeTabbableRowIdx);
    const isLeftTabbable = Boolean(
      isLeftRemoved &&
        (isSelectedRemoved ||
          (isPureDeletion && idx === activeTabbableRowIdx) ||
          (activeTabbableRowIdx === -1 && idx === firstRemovedRowIdx))
    );
    const isDimmedBySpotlight =
      !isPinpointHidingSpoilers &&
      isSpotlightActive &&
      !isInActiveRange &&
      !isFocused &&
      !isSelectedLine &&
      !isSelectedRemoved &&
      !isSearchMatch;

    const rowHighlightBg = isActiveSearchMatch
      ? 'bg-[var(--cc-signal-soft)]'
      : isSearchMatch
        ? 'bg-[var(--cc-accent-soft)]'
        : '';

    const rowHighlightRing = isActiveSearchMatch
      ? 'shadow-[inset_0_1px_0_0_var(--cc-search-match-active-ring),inset_0_-1px_0_0_var(--cc-search-match-active-ring)]'
      : isSearchMatch
        ? 'shadow-[inset_0_1px_0_0_var(--cc-accent-border),inset_0_-1px_0_0_var(--cc-accent-border)]'
        : isFocused
          ? 'shadow-[inset_0_1px_0_0_var(--cc-accent),inset_0_-1px_0_0_var(--cc-accent)]'
          : '';

    const rawLeftHtml = l ? highlightLine(l.text, activeFile.language) : '&nbsp;';
    const rawRightHtml = r ? highlightLine(r.text, activeFile.language) : '&nbsp;';

    // Standard intra-line word-diff emphasis for paired removed <-> added modifications
    let wordLeftHtml = rawLeftHtml;
    let wordRightHtml = rawRightHtml;
    if (l?.change === 'removed' && r?.change === 'added') {
      const { oldRanges, newRanges } = computeWordDiffRanges(l.text, r.text);
      if (oldRanges.length > 0) {
        wordLeftHtml = highlightWordDiffInHtml(rawLeftHtml, oldRanges, 'removed');
      }
      if (newRanges.length > 0) {
        wordRightHtml = highlightWordDiffInHtml(rawRightHtml, newRanges, 'added');
      }
    }

    const leftHtml =
      l && searchQuery && isSearchMatch
        ? highlightSearchInHtml(wordLeftHtml, searchQuery, isActiveSearchMatch)
        : wordLeftHtml;

    const rightHtml =
      r && searchQuery && isSearchMatch
        ? highlightSearchInHtml(wordRightHtml, searchQuery, isActiveSearchMatch)
        : wordRightHtml;

    return {
      idx,
      l,
      r,
      isInActiveRange,
      isPointerLine,
      isFocused,
      isHunkStart,
      rAnnotation,
      rRisks,
      rQas,
      rStepLandmarks,
      rCallerLandmarks,
      isSelectedLine,
      isSelectedRemoved,
      isSearchMatch,
      isActiveSearchMatch,
      hasRightLineMeta,
      hasRightMeta,
      isTabbable,
      isLeftTabbable,
      isDimmedBySpotlight,
      isPinpointCorrectLine,
      isPinpointRevealedLine,
      isPinpointMissLine,
      rowHighlightBg,
      rowHighlightRing,
      leftHtml,
      rightHtml,
    };
  });

  const renderLeftCell = (vm: SplitRowViewModel) => {
    const isLeftRemoved = vm.l?.change === 'removed';
    const isPureDeletion = Boolean(isLeftRemoved && !vm.r);
    const oldLn = vm.l ? (vm.l.oldLineNumber ?? vm.l.lineNumber) : 0;
    const isLeftFocused = focusedLeftRowIdx === vm.idx;
    const showLeftQuickActions = Boolean(
      isLeftRemoved &&
        vm.l &&
        !vm.isSelectedRemoved &&
        !isPinpointHidingSpoilers &&
        (hoveredLeftRowIdx === vm.idx || isLeftFocused)
    );
    const isLeftQuickActionsTabbable = Boolean(
      isLeftFocused || vm.isSelectedRemoved || vm.isLeftTabbable
    );

    const isLeftEmpty = !vm.l;
    const leftGutterClass = isLeftRemoved
      ? 'bg-[var(--cc-diff-del-gutter)] text-[var(--cc-diff-del-sign)]/90 border-[var(--cc-danger-border)]/45'
      : isLeftEmpty
        ? 'bg-[var(--cc-diff-empty-bg)] text-transparent border-[var(--cc-border-subtle)]'
        : 'bg-[var(--cc-diff-gutter-bg)] text-[var(--cc-text-muted)] border-[var(--cc-border-subtle)]';

    return (
      <td
        onMouseEnter={isLeftRemoved ? () => setHoveredLeftRowIdx(vm.idx) : undefined}
        onMouseLeave={
          isLeftRemoved
            ? () => setHoveredLeftRowIdx((prev) => (prev === vm.idx ? null : prev))
            : undefined
        }
        className={`${
          vm.rAnnotation && !vm.hasRightMeta && !vm.isSelectedRemoved ? 'align-bottom' : 'align-top'
        } p-0 ${
          wrapLines
            ? 'w-1/2 min-w-[320px] border-r border-r-[var(--cc-border-subtle)] overflow-hidden'
            : 'w-full'
        } ${
          !vm.rowHighlightBg
            ? isLeftRemoved
              ? 'bg-[var(--cc-diff-del-bg)]'
              : isLeftEmpty
                ? 'cc-diff-empty-hatch'
                : ''
            : ''
        } ${
          vm.rowHighlightRing ||
          (vm.isSelectedRemoved
            ? 'shadow-[inset_0_1px_0_0_var(--cc-danger),inset_0_-1px_0_0_var(--cc-danger)]'
            : '')
        }`}
      >
        <div
          className="min-w-0"
          onBlur={
            isLeftRemoved
              ? (e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setFocusedLeftRowIdx((prev) => (prev === vm.idx ? null : prev));
                  }
                }
              : undefined
          }
        >
          {isLeftRemoved && vm.l ? (
            <div className="flex items-stretch justify-between gap-2 min-w-0">
              <div
                role="button"
                tabIndex={vm.isLeftTabbable ? 0 : -1}
                data-code-row-idx={isPureDeletion ? vm.idx : undefined}
                data-removed-row-idx={vm.idx}
                aria-pressed={vm.isSelectedRemoved}
                aria-label={`Removed line ${oldLn}: ${vm.l.text.trim().slice(0, 80) || 'blank line'}`}
                onFocus={() => {
                  onSetRovingRowIdx(vm.idx);
                  setFocusedLeftRowIdx(vm.idx);
                }}
                onPointerDown={(e) => {
                  removedPointerDownRef.current = { x: e.clientX, y: e.clientY };
                }}
                onMouseDown={(e) => {
                  removedPointerDownRef.current = { x: e.clientX, y: e.clientY };
                }}
                onClick={(e) => handleRemovedLineClick(e, vm.idx)}
                onKeyDown={(e) => handleRemovedLineKeyDown(e, vm.idx, oldLn, Boolean(vm.r))}
                className="flex items-stretch min-w-0 flex-1 cursor-pointer"
              >
                <span
                  className={`w-11 shrink-0 text-right pr-2 pl-1 text-[11px] border-r select-none tabular-nums flex items-center justify-end self-stretch ${leftGutterClass}`}
                >
                  {oldLn}
                </span>
                <span className="w-5 text-center shrink-0 text-[var(--cc-diff-del-sign)] font-medium select-none py-[1px]">
                  -
                </span>
                <span
                  className={`pr-2 py-[1px] ${
                    wrapLines
                      ? 'min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]'
                      : 'whitespace-pre'
                  }`}
                  dangerouslySetInnerHTML={{
                    __html: vm.leftHtml,
                  }}
                />
              </div>

              {showLeftQuickActions && (
                <span
                  className={`hidden md:inline-flex items-center gap-1 shrink-0 py-0.5 pr-1.5 pl-1 ${
                    !wrapLines ? 'sticky right-1 bg-[var(--cc-bg-code)]/90 rounded' : ''
                  }`}
                >
                  <button
                    type="button"
                    tabIndex={isLeftQuickActionsTabbable ? undefined : -1}
                    title="Why was this line removed?"
                    aria-label={`Ask AI: Why was removed line ${oldLn} deleted?`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation();
                      const { prompt, contextLabel } = buildLineAskAiPayload(activeFile, vm.l!);
                      onAskAboutCode(prompt, contextLabel);
                    }}
                    className="min-h-[24px] min-w-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-sans font-medium bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[var(--cc-accent)] hover:bg-[var(--cc-bg-hover)] leading-none whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)]"
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                    Ask AI
                  </button>
                  <button
                    type="button"
                    tabIndex={isLeftQuickActionsTabbable ? undefined : -1}
                    title={`Add Note anchored to line ${oldLn} (removed)`}
                    aria-label={`Add Note for removed line ${oldLn}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenInlineQa(buildLineInlineQaDraft(activeFile, vm.l!));
                    }}
                    className="min-h-[24px] min-w-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-sans font-medium bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] leading-none whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)]"
                  >
                    <MessageSquarePlus className="w-2.5 h-2.5" />
                    Add Note
                  </button>
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-stretch min-w-0">
              <span
                className={`w-11 shrink-0 text-right pr-2 pl-1 text-[11px] border-r select-none tabular-nums flex items-center justify-end self-stretch ${leftGutterClass}`}
              >
                {vm.l ? oldLn : ''}
              </span>
              <span className="w-5 text-center shrink-0 select-none py-[1px]"> </span>
              <span
                className={`pr-2 py-[1px] ${
                  wrapLines
                    ? 'min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]'
                    : 'whitespace-pre'
                }`}
                dangerouslySetInnerHTML={{
                  __html: vm.leftHtml,
                }}
              />
            </div>
          )}

          {vm.isSelectedRemoved && vm.l && (
            <div
              className={`mt-1 pl-14 pr-2 pb-1 flex flex-wrap items-center gap-1.5 ${
                !wrapLines ? 'sticky left-0 w-fit max-w-[min(460px,calc(50vw-2rem))]' : ''
              }`}
            >
              <LineMetaBadges
                file={activeFile}
                line={vm.l}
                isSelectedLine={true}
                variant="split"
                onPeekRisk={onPeekRisk}
                onPeekQa={onPeekQa}
                onAskAboutCode={onAskAboutCode}
                onOpenInlineQa={onOpenInlineQa}
              />
            </div>
          )}
        </div>
      </td>
    );
  };

  const renderRightCell = (vm: SplitRowViewModel) => {
    const showRightQuickActions = Boolean(
      vm.r &&
        !vm.isSelectedLine &&
        !isPinpointHidingSpoilers &&
        (hoveredRightRowIdx === vm.idx || focusedRightRowIdx === vm.idx)
    );

    const pinpointCellRing = vm.isPinpointCorrectLine
      ? 'shadow-[inset_0_1px_0_0_var(--cc-positive),inset_0_-1px_0_0_var(--cc-positive)]'
      : vm.isPinpointRevealedLine || vm.isPinpointMissLine
        ? 'shadow-[inset_0_1px_0_0_var(--cc-signal),inset_0_-1px_0_0_var(--cc-signal)]'
        : '';

    const isRightAdded = vm.r?.change === 'added';
    const isRightEmpty = !vm.r;
    const rightGutterClass = isRightAdded
      ? 'bg-[var(--cc-diff-add-gutter)] text-[var(--cc-diff-add-sign)]/90 border-[var(--cc-positive-border)]/45'
      : isRightEmpty
        ? 'bg-[var(--cc-diff-empty-bg)] text-transparent border-[var(--cc-border-subtle)]'
        : 'bg-[var(--cc-diff-gutter-bg)] text-[var(--cc-text-muted)] border-[var(--cc-border-subtle)]';

    const rightGutterEdge = vm.isPinpointCorrectLine
      ? 'border-l-2 border-l-[var(--cc-positive)]'
      : vm.isPinpointRevealedLine || vm.isPinpointMissLine || vm.isPointerLine || vm.isInActiveRange
        ? 'border-l-2 border-l-[var(--cc-signal)]'
        : vm.isSelectedLine || vm.isFocused
          ? 'border-l-2 border-l-[var(--cc-accent)]'
          : 'border-l-2 border-l-transparent';

    return (
      <td
        data-pinpoint-status={
          vm.isPinpointCorrectLine
            ? 'correct'
            : vm.isPinpointRevealedLine
              ? 'revealed'
              : vm.isPinpointMissLine
                ? 'miss'
                : undefined
        }
        onMouseEnter={vm.r ? () => setHoveredRightRowIdx(vm.idx) : undefined}
        onMouseLeave={
          vm.r
            ? () => setHoveredRightRowIdx((prev) => (prev === vm.idx ? null : prev))
            : undefined
        }
        className={`align-top p-0 ${
          wrapLines ? 'w-1/2 min-w-[320px] overflow-hidden' : 'w-full'
        } ${
          vm.isPinpointCorrectLine
            ? 'bg-[var(--cc-positive-soft)]'
            : vm.isPinpointRevealedLine || vm.isPinpointMissLine
              ? 'bg-[var(--cc-signal-soft)]'
              : !vm.rowHighlightBg
                ? vm.isSelectedLine
                  ? 'bg-[var(--cc-accent-soft)]'
                  : vm.isInActiveRange
                    ? 'bg-[var(--cc-signal-soft)]'
                    : isRightAdded
                      ? 'bg-[var(--cc-diff-add-bg)]'
                      : isRightEmpty
                        ? 'cc-diff-empty-hatch'
                        : isPinpointHidingSpoilers
                          ? 'hover:bg-[var(--cc-violet-soft)]'
                          : 'hover:bg-[var(--cc-bg-hover)]/45'
                : ''
        } ${pinpointCellRing || vm.rowHighlightRing}`}
      >
        <div
          className="min-w-0"
          onBlur={
            vm.r
              ? (e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setFocusedRightRowIdx((prev) => (prev === vm.idx ? null : prev));
                  }
                }
              : undefined
          }
        >
          {vm.rAnnotation && vm.r && (
            <div
              className={`pt-2 pl-14 pr-2 pb-1 flex flex-wrap items-end gap-1.5 ${
                !wrapLines ? 'sticky left-0 w-fit max-w-[min(460px,calc(50vw-2rem))]' : ''
              }`}
            >
              <LineCallout
                lineNumber={vm.r.lineNumber}
                label={vm.rAnnotation.label}
                tone={vm.rAnnotation.tone}
                compact
              />
            </div>
          )}

          {vm.r ? (
            <div className="flex items-stretch justify-between gap-2 min-w-0">
              <div
                role="button"
                tabIndex={vm.isTabbable ? 0 : -1}
                data-code-row-idx={vm.idx}
                aria-pressed={vm.isSelectedLine}
                aria-label={`Line ${vm.r.lineNumber}: ${vm.r.text.trim().slice(0, 80) || 'blank line'}`}
                onFocus={() => {
                  onSetRovingRowIdx(vm.idx);
                  setFocusedRightRowIdx(vm.idx);
                }}
                onPointerDown={(e) => onLinePointerDown(e.clientX, e.clientY)}
                onMouseDown={(e) => onLinePointerDown(e.clientX, e.clientY)}
                onClick={(e) => onLineClick(e, vm.r!.lineNumber)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft' && vm.l?.change === 'removed') {
                    e.preventDefault();
                    e.stopPropagation();
                    const scrollRoot = e.currentTarget.closest<HTMLElement>(
                      '[data-scroll-primary="true"]'
                    );
                    scrollRoot
                      ?.querySelector<HTMLElement>(`[data-removed-row-idx="${vm.idx}"]`)
                      ?.focus();
                    return;
                  }
                  onCodeRowKeyDown(e, vm.idx, vm.r!.lineNumber);
                }}
                className="flex items-stretch min-w-0 flex-1 cursor-pointer"
              >
                <span
                  className={`w-12 shrink-0 text-right pr-2 pl-1 text-[11px] border-r select-none tabular-nums flex items-center justify-end gap-0.5 self-stretch ${rightGutterClass} ${rightGutterEdge}`}
                >
                  {vm.isPointerLine && (
                    <ArrowRight className="w-2.5 h-2.5 text-[var(--cc-signal)] shrink-0" />
                  )}
                  <span>{vm.r.lineNumber}</span>
                </span>
                <span
                  className={`w-5 text-center shrink-0 font-medium select-none py-[1px] ${
                    isRightAdded ? 'text-[var(--cc-diff-add-sign)]' : 'text-transparent'
                  }`}
                >
                  {isRightAdded ? '+' : ' '}
                </span>
                <span
                  className={`py-[1px] ${
                    wrapLines
                      ? 'min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere] pr-2'
                      : 'whitespace-pre pr-2'
                  }`}
                  dangerouslySetInnerHTML={{
                    __html: vm.rightHtml,
                  }}
                />
              </div>

              {showRightQuickActions && (
                <span
                  className={`hidden md:inline-flex items-center gap-1 shrink-0 py-0.5 pr-1.5 pl-1 ${
                    !wrapLines ? 'sticky right-1 bg-[var(--cc-bg-code)]/90 rounded' : ''
                  }`}
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation();
                      const { prompt, contextLabel } = buildLineAskAiPayload(activeFile, vm.r!);
                      onAskAboutCode(prompt, contextLabel);
                    }}
                    className="min-h-[24px] min-w-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-sans font-medium bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[var(--cc-accent)] hover:bg-[var(--cc-bg-hover)] leading-none whitespace-nowrap"
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                    Ask AI
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    title={`Add Note anchored to line ${vm.r!.lineNumber}`}
                    aria-label={`Add Note for line ${vm.r!.lineNumber}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenInlineQa(buildLineInlineQaDraft(activeFile, vm.r!));
                    }}
                    className="min-h-[24px] min-w-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-sans font-medium bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] leading-none whitespace-nowrap"
                  >
                    <MessageSquarePlus className="w-2.5 h-2.5" />
                    Add Note
                  </button>
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-stretch min-w-0">
              <span
                className={`w-12 shrink-0 text-right pr-2 pl-1 text-[11px] border-r select-none self-stretch ${rightGutterClass} border-l-2 border-l-transparent`}
              />
              <span className="w-5 shrink-0 select-none py-[1px]"> </span>
              <span className="min-w-0 flex-1 py-[1px]">&nbsp;</span>
            </div>
          )}

          {vm.isPinpointMissLine && vm.r && pinpointChallenge && (
            <div
              data-pinpoint-feedback="miss"
              className={`mt-1 pl-14 pr-2 pb-1 font-sans text-[11.5px] text-[var(--cc-signal)] flex items-center gap-1.5 ${
                !wrapLines ? 'sticky left-0 w-fit max-w-[min(460px,calc(50vw-2rem))]' : ''
              }`}
            >
              <Crosshair className="w-3.5 h-3.5 shrink-0" />
              <span>
                {formatPinpointDirectionHint(vm.r.lineNumber, pinpointChallenge.targetLines)}
              </span>
            </div>
          )}

          {(vm.isPinpointCorrectLine || vm.isPinpointRevealedLine) &&
            vm.r &&
            pinpointChallenge &&
            pinpointExplanationLine === vm.r.lineNumber &&
            pinpointChallenge.explanation && (
              <div
                data-pinpoint-feedback={vm.isPinpointRevealedLine ? 'revealed' : 'correct'}
                className={`mt-1 pl-14 pr-2 pb-1 font-sans text-[11.5px] text-[var(--cc-text-primary)] flex items-start gap-1.5 ${
                  !wrapLines ? 'sticky left-0 w-fit max-w-[min(460px,calc(50vw-2rem))]' : ''
                }`}
              >
                {vm.isPinpointRevealedLine ? (
                  <Eye className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0 mt-0.5" />
                )}
                <span className="leading-relaxed">
                  {renderInlineMarkdown(pinpointChallenge.explanation)}
                </span>
              </div>
            )}

          {vm.hasRightMeta && vm.r && (
            <div
              className={`mt-1 pl-14 pr-2 pb-1 flex flex-wrap items-center gap-1.5 ${
                !wrapLines ? 'sticky left-0 w-fit max-w-[min(460px,calc(50vw-2rem))]' : ''
              }`}
            >
              {(vm.rStepLandmarks?.length || vm.rCallerLandmarks?.length) ? (
                <LineStepLandmarks
                  steps={vm.rStepLandmarks}
                  callers={vm.rCallerLandmarks}
                  variant="split"
                  onSelectStep={onSelectStep}
                />
              ) : null}
              {vm.hasRightLineMeta && (
                <LineMetaBadges
                  file={activeFile}
                  line={vm.r}
                  risks={vm.rRisks}
                  qas={vm.rQas}
                  isSelectedLine={vm.isSelectedLine}
                  variant="split"
                  onPeekRisk={onPeekRisk}
                  onPeekQa={onPeekQa}
                  onAskAboutCode={onAskAboutCode}
                  onOpenInlineQa={onOpenInlineQa}
                />
              )}
            </div>
          )}
        </div>
      </td>
    );
  };

  // Wrapped mode: single fixed 50/50 table guarantees natural row alignment for multi-line wrapped rows
  if (wrapLines) {
    return (
      <div className="min-w-[640px] sm:min-w-[740px] w-full" data-split-layout="wrapped">
        <table className="border-separate border-spacing-0 w-full table-fixed">
          <colgroup>
            <col className="w-1/2" />
            <col className="w-1/2" />
          </colgroup>
          <thead className="sticky top-0 z-20 bg-[var(--cc-bg-shell)]">
            <tr className="text-[11px] font-sans font-medium text-left">
              <th
                scope="col"
                className="w-1/2 min-w-[320px] px-3 py-1.5 border-b border-r border-[var(--cc-border-subtle)] text-[var(--cc-text-secondary)] font-medium"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <span>Before (Old)</span>
                    {activeFile.deletions > 0 && (
                      <span className="font-mono text-[10.5px] text-[var(--cc-diff-del-sign)] tabular-nums">
                        -{activeFile.deletions}
                      </span>
                    )}
                  </span>
                  {canScrollRight && (
                    <span className="sm:hidden text-[10px] font-sans normal-case text-[var(--cc-accent)]">
                      Swipe → for After
                    </span>
                  )}
                </div>
              </th>
              <th
                scope="col"
                className="w-1/2 min-w-[320px] px-3 py-1.5 border-b border-[var(--cc-border-subtle)] text-[var(--cc-text-secondary)] font-medium"
              >
                <span className="inline-flex items-center gap-2">
                  <span>After (New)</span>
                  {activeFile.additions > 0 && (
                    <span className="font-mono text-[10.5px] text-[var(--cc-diff-add-sign)] tabular-nums">
                      +{activeFile.additions}
                    </span>
                  )}
                </span>
              </th>
            </tr>
          </thead>

          <tbody>
            {virtualWindow.topSpacerHeight > 0 && (
              <tr aria-hidden="true">
                <td colSpan={2} className="p-0" style={{ height: virtualWindow.topSpacerHeight }} />
              </tr>
            )}

            {rowModels.map((vm) => {
              const foldHeader = splitHunkHeaders?.get(vm.idx);
              const rawFoldRange = foldHeader
                ? `@@ -${foldHeader.oldStart},${foldHeader.oldCount} +${foldHeader.newStart},${foldHeader.newCount} @@`
                : '';
              const humanFoldRange = foldHeader
                ? foldHeader.startLine === foldHeader.endLine
                  ? `L${foldHeader.startLine}`
                  : `L${foldHeader.startLine}–L${foldHeader.endLine}`
                : '';
              return (
                <Fragment key={vm.idx}>
                  {foldHeader && (
                    <tr data-split-fold-header="true" data-split-fold-idx={vm.idx}>
                      <td colSpan={2} className="p-0">
                        <div className="flex items-stretch border-y border-[var(--cc-border-subtle)] bg-[var(--cc-diff-hunk-bg)] text-[11px] min-h-[24px] leading-[24px] select-none">
                          <div className="w-11 shrink-0 flex items-center justify-center border-r border-[var(--cc-border-subtle)] bg-[var(--cc-diff-hunk-gutter)] text-[var(--cc-diff-hunk-text)] font-mono">
                            ···
                          </div>
                          <div className="flex-1 min-w-0 px-3 flex flex-wrap items-center justify-between gap-2 text-[var(--cc-diff-hunk-text)]">
                            <span className="font-mono inline-flex flex-wrap items-center gap-2 min-w-0">
                              {foldHeader.symbolContext ? (
                                <span
                                  data-split-fold-symbol="true"
                                  title={`${foldHeader.symbolContext} (${rawFoldRange})`}
                                  className="inline-flex items-center gap-1.5 min-w-0"
                                >
                                  <span className="text-[var(--cc-text-primary)] font-medium truncate max-w-[260px]">
                                    {foldHeader.symbolContext}
                                  </span>
                                  <span className="opacity-85 shrink-0 tabular-nums">
                                    · {humanFoldRange}
                                  </span>
                                </span>
                              ) : (
                                <span
                                  title={rawFoldRange}
                                  className="shrink-0 tabular-nums"
                                >
                                  Hunk {foldHeader.hunkIndex + 1} · {humanFoldRange}
                                </span>
                              )}
                              {(foldHeader.additions > 0 || foldHeader.deletions > 0) && (
                                <span
                                  data-split-fold-churn="true"
                                  className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums shrink-0"
                                >
                                  {foldHeader.additions > 0 && (
                                    <span className="text-[var(--cc-positive)]">
                                      +{foldHeader.additions}
                                    </span>
                                  )}
                                  {foldHeader.deletions > 0 && (
                                    <span className="text-[var(--cc-danger)]">
                                      -{foldHeader.deletions}
                                    </span>
                                  )}
                                </span>
                              )}
                              <span className="font-sans opacity-80 truncate">
                                · {foldHeader.hiddenLines} unchanged{' '}
                                {foldHeader.hiddenLines === 1 ? 'line' : 'lines'} hidden
                              </span>
                              {foldHeader.riskCount > 0 && (
                                <span
                                  data-split-hunk-risk-tone={
                                    foldHeader.todoRiskCount > 0 ? 'danger' : 'signal'
                                  }
                                  title={formatHunkRiskAriaLabel(
                                    foldHeader.riskCount,
                                    foldHeader.todoRiskCount
                                  )}
                                  className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-sans font-semibold leading-none ${
                                    foldHeader.todoRiskCount > 0
                                      ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                                      : 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]'
                                  }`}
                                >
                                  {foldHeader.todoRiskCount > 0 ? (
                                    <Flag className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                  ) : (
                                    <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                  )}
                                  {formatHunkRiskLabel(
                                    foldHeader.riskCount,
                                    foldHeader.todoRiskCount
                                  )}
                                </span>
                              )}
                            </span>
                            {onExpandSplitAll && (
                              <button
                                type="button"
                                onClick={onExpandSplitAll}
                                className="min-h-[24px] min-w-[24px] shrink-0 inline-flex items-center px-1.5 font-sans text-[11px] font-medium text-[var(--cc-accent)] hover:underline cursor-pointer"
                              >
                                Show all
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                  <tr
                    ref={
                      vm.isFocused || vm.isPointerLine || vm.isActiveSearchMatch
                        ? (el) => {
                            if (vm.isFocused) focusedLineRef.current = el;
                            if (vm.isPointerLine) activeLineRef.current = el;
                            if (vm.isActiveSearchMatch) activeSearchLineRef.current = el;
                          }
                        : undefined
                    }
                    data-hunk-start={vm.isHunkStart ? 'true' : undefined}
                    data-step-active={vm.isPointerLine ? 'true' : undefined}
                    data-search-match={vm.isSearchMatch ? 'true' : undefined}
                    data-search-active={vm.isActiveSearchMatch ? 'true' : undefined}
                    data-spotlight-dimmed={vm.isDimmedBySpotlight ? 'true' : undefined}
                    className={`group transition-opacity ${vm.rowHighlightBg} ${
                      vm.isDimmedBySpotlight ? 'opacity-55 hover:opacity-100' : ''
                    }`}
                  >
                    {renderLeftCell(vm)}
                    {renderRightCell(vm)}
                  </tr>
                </Fragment>
              );
            })}

            {virtualWindow.bottomSpacerHeight > 0 && (
              <tr aria-hidden="true">
                <td
                  colSpan={2}
                  className="p-0"
                  style={{ height: virtualWindow.bottomSpacerHeight }}
                />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  }

  // Unwrapped mode: balanced 50/50 side-by-side panes, each with ONE pane-level horizontal scroll
  // container so a long Left line never pushes Right offscreen, with zero per-line scrollbars.
  return (
    <div className="min-w-[640px] sm:min-w-[740px] w-full" data-split-layout="balanced">
      {/* Sticky 50/50 Column Header */}
      <div className="sticky top-0 z-20 grid grid-cols-2 bg-[var(--cc-bg-shell)] border-b border-[var(--cc-border-subtle)] text-[11px] font-sans font-medium text-left">
        <div className="min-w-0 px-3 py-1.5 border-r border-[var(--cc-border-subtle)] text-[var(--cc-text-secondary)]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <span>Before (Old)</span>
              {activeFile.deletions > 0 && (
                <span className="font-mono text-[10.5px] text-[var(--cc-diff-del-sign)] tabular-nums">
                  -{activeFile.deletions}
                </span>
              )}
            </span>
            {canScrollRight && (
              <span className="sm:hidden text-[10px] font-sans normal-case text-[var(--cc-accent)]">
                Swipe → for After
              </span>
            )}
          </div>
        </div>
        <div className="min-w-0 px-3 py-1.5 text-[var(--cc-text-secondary)]">
          <span className="inline-flex items-center gap-2">
            <span>After (New)</span>
            {activeFile.additions > 0 && (
              <span className="font-mono text-[10.5px] text-[var(--cc-diff-add-sign)] tabular-nums">
                +{activeFile.additions}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Balanced 50/50 Side-by-Side Scrollable Panes */}
      <div className="grid grid-cols-2 w-full">
        {/* Left Pane: Before (strictly 50% width, single pane-level horizontal scroll) */}
        <div
          ref={leftPaneRef}
          data-split-pane="left"
          className="min-w-0 w-full border-r border-[var(--cc-border-subtle)] pb-3"
          style={{ overflowX: 'auto', overflowY: 'hidden', overscrollBehaviorX: 'contain' }}
        >
          <table className="border-separate border-spacing-0 min-w-max w-full table-auto">
            <tbody>
              {virtualWindow.topSpacerHeight > 0 && (
                <tr aria-hidden="true">
                  <td className="p-0" style={{ height: virtualWindow.topSpacerHeight }} />
                </tr>
              )}

              {rowModels.map((vm) => {
                const foldHeader = splitHunkHeaders?.get(vm.idx);
                const rawFoldRange = foldHeader
                  ? `@@ -${foldHeader.oldStart},${foldHeader.oldCount} +${foldHeader.newStart},${foldHeader.newCount} @@`
                  : '';
                const humanFoldRange = foldHeader
                  ? foldHeader.startLine === foldHeader.endLine
                    ? `L${foldHeader.startLine}`
                    : `L${foldHeader.startLine}–L${foldHeader.endLine}`
                  : '';
                return (
                  <Fragment key={vm.idx}>
                    {foldHeader && (
                      <tr
                        ref={(el) => {
                          const key = `fold-${vm.idx}`;
                          if (el) leftRowRefs.current.set(key, el);
                          else leftRowRefs.current.delete(key);
                        }}
                        data-split-fold-header="true"
                        data-split-fold-idx={vm.idx}
                      >
                        <td className="p-0">
                          <div className="flex items-stretch border-y border-[var(--cc-border-subtle)] bg-[var(--cc-diff-hunk-bg)] text-[11px] min-h-[24px] leading-[24px] select-none">
                            <div className="w-11 shrink-0 flex items-center justify-center border-r border-[var(--cc-border-subtle)] bg-[var(--cc-diff-hunk-gutter)] text-[var(--cc-diff-hunk-text)] font-mono">
                              ···
                            </div>
                            <div className="flex-1 min-w-0 px-3 flex items-center gap-2 text-[var(--cc-diff-hunk-text)]">
                              <span className="font-mono inline-flex items-center gap-2 min-w-0">
                                {foldHeader.symbolContext ? (
                                  <span
                                    data-split-fold-symbol="true"
                                    title={`${foldHeader.symbolContext} (${rawFoldRange})`}
                                    className="inline-flex items-center gap-1.5 min-w-0"
                                  >
                                    <span className="text-[var(--cc-text-primary)] font-medium truncate max-w-[220px]">
                                      {foldHeader.symbolContext}
                                    </span>
                                    <span className="opacity-85 shrink-0 tabular-nums">
                                      · {humanFoldRange}
                                    </span>
                                  </span>
                                ) : (
                                  <span title={rawFoldRange} className="shrink-0 tabular-nums">
                                    Hunk {foldHeader.hunkIndex + 1} · {humanFoldRange}
                                  </span>
                                )}
                                {(foldHeader.additions > 0 || foldHeader.deletions > 0) && (
                                  <span
                                    data-split-fold-churn="true"
                                    className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums shrink-0"
                                  >
                                    {foldHeader.additions > 0 && (
                                      <span className="text-[var(--cc-positive)]">
                                        +{foldHeader.additions}
                                      </span>
                                    )}
                                    {foldHeader.deletions > 0 && (
                                      <span className="text-[var(--cc-danger)]">
                                        -{foldHeader.deletions}
                                      </span>
                                    )}
                                  </span>
                                )}
                                <span className="font-sans opacity-80 truncate">
                                  · {foldHeader.hiddenLines} unchanged{' '}
                                  {foldHeader.hiddenLines === 1 ? 'line' : 'lines'} hidden
                                </span>
                                {foldHeader.riskCount > 0 && (
                                  <span
                                    data-split-hunk-risk-tone={
                                      foldHeader.todoRiskCount > 0 ? 'danger' : 'signal'
                                    }
                                    title={formatHunkRiskAriaLabel(
                                      foldHeader.riskCount,
                                      foldHeader.todoRiskCount
                                    )}
                                    className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-sans font-semibold leading-none ${
                                      foldHeader.todoRiskCount > 0
                                        ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                                        : 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]'
                                    }`}
                                  >
                                    {foldHeader.todoRiskCount > 0 ? (
                                      <Flag className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                    ) : (
                                      <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                    )}
                                    {formatHunkRiskLabel(
                                      foldHeader.riskCount,
                                      foldHeader.todoRiskCount
                                    )}
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    <tr
                      ref={(el) => {
                        const key = `row-${vm.idx}`;
                        if (el) leftRowRefs.current.set(key, el);
                        else leftRowRefs.current.delete(key);
                      }}
                      data-split-row-idx={vm.idx}
                      data-hunk-start={vm.isHunkStart ? 'true' : undefined}
                      data-step-active={vm.isPointerLine ? 'true' : undefined}
                      data-search-match={vm.isSearchMatch ? 'true' : undefined}
                      data-search-active={vm.isActiveSearchMatch ? 'true' : undefined}
                      data-spotlight-dimmed={vm.isDimmedBySpotlight ? 'true' : undefined}
                      className={`group transition-opacity ${vm.rowHighlightBg} ${
                        vm.isDimmedBySpotlight ? 'opacity-55 hover:opacity-100' : ''
                      }`}
                    >
                      {renderLeftCell(vm)}
                    </tr>
                  </Fragment>
                );
              })}

              {virtualWindow.bottomSpacerHeight > 0 && (
                <tr aria-hidden="true">
                  <td className="p-0" style={{ height: virtualWindow.bottomSpacerHeight }} />
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Right Pane: After (strictly 50% width, single pane-level horizontal scroll) */}
        <div
          ref={rightPaneRef}
          data-split-pane="right"
          className="min-w-0 w-full pb-3"
          style={{ overflowX: 'auto', overflowY: 'hidden', overscrollBehaviorX: 'contain' }}
        >
          <table className="border-separate border-spacing-0 min-w-max w-full table-auto">
            <tbody>
              {virtualWindow.topSpacerHeight > 0 && (
                <tr aria-hidden="true">
                  <td className="p-0" style={{ height: virtualWindow.topSpacerHeight }} />
                </tr>
              )}

              {rowModels.map((vm) => {
                const foldHeader = splitHunkHeaders?.get(vm.idx);
                return (
                  <Fragment key={vm.idx}>
                    {foldHeader && (
                      <tr
                        ref={(el) => {
                          const key = `fold-${vm.idx}`;
                          if (el) rightRowRefs.current.set(key, el);
                          else rightRowRefs.current.delete(key);
                        }}
                        data-split-fold-header-right="true"
                        data-split-fold-idx={vm.idx}
                      >
                        <td className="p-0">
                          <div className="flex items-stretch justify-end border-y border-[var(--cc-border-subtle)] bg-[var(--cc-diff-hunk-bg)] text-[11px] min-h-[24px] leading-[24px] select-none px-3">
                            {onExpandSplitAll ? (
                              <button
                                type="button"
                                onClick={onExpandSplitAll}
                                className="min-h-[24px] min-w-[24px] shrink-0 inline-flex items-center px-1.5 font-sans text-[11px] font-medium text-[var(--cc-accent)] hover:underline cursor-pointer"
                              >
                                Show all
                              </button>
                            ) : (
                              <span>&nbsp;</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                    <tr
                      ref={(el) => {
                        const key = `row-${vm.idx}`;
                        if (el) rightRowRefs.current.set(key, el);
                        else rightRowRefs.current.delete(key);
                        if (vm.isFocused) focusedLineRef.current = el;
                        if (vm.isPointerLine) activeLineRef.current = el;
                        if (vm.isActiveSearchMatch) activeSearchLineRef.current = el;
                      }}
                      data-split-row-idx={vm.idx}
                      data-hunk-start={vm.isHunkStart ? 'true' : undefined}
                      data-step-active={vm.isPointerLine ? 'true' : undefined}
                      data-search-match={vm.isSearchMatch ? 'true' : undefined}
                      data-search-active={vm.isActiveSearchMatch ? 'true' : undefined}
                      data-spotlight-dimmed={vm.isDimmedBySpotlight ? 'true' : undefined}
                      className={`group transition-opacity ${vm.rowHighlightBg} ${
                        vm.isDimmedBySpotlight ? 'opacity-55 hover:opacity-100' : ''
                      }`}
                    >
                      {renderRightCell(vm)}
                    </tr>
                  </Fragment>
                );
              })}

              {virtualWindow.bottomSpacerHeight > 0 && (
                <tr aria-hidden="true">
                  <td className="p-0" style={{ height: virtualWindow.bottomSpacerHeight }} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
