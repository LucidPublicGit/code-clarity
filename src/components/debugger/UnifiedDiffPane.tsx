import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
} from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Crosshair,
  Eye,
  Flag,
  HelpCircle,
  MessageSquarePlus,
  Sparkles,
} from 'lucide-react';
import type { AssumptionItem, CodeFile, CodeLine, QAItem, TraceStep } from '@shared/schema';
import { highlightLine } from '@/lib/highlight';
import {
  buildLineAskAiPayload,
  buildLineInlineQaDraft,
  LineMetaBadges,
} from './LineMetaBadges';
import { LineCallout } from '../code/LineCallout';
import {
  buildHunkAskAiPayload,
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
  type DiffDisplayMode,
  type FocusedLineState,
  type InlineQaDraft,
  type OpenInlineQaHandler,
  type PinpointChallengeState,
} from './types';
import type {
  FileLineCallerLandmark,
  FileLineStepLandmark,
  FileStepLandmarks,
} from './executionFlow';
import { LineStepLandmarks } from './flowVisuals';

export interface UnifiedDiffPaneProps {
  activeFile: CodeFile | null;
  currentStep: TraceStep | null;
  focusedLine: FocusedLineState | null;
  diffMode: DiffDisplayMode;
  wrapLines: boolean;
  isVirtualized: boolean;
  isViewingStepFile: boolean;
  isSpotlightActive: boolean;
  pinpointChallenge?: PinpointChallengeState | null;
  selectedLineNumber: number | null;
  hoveredRowIdx: number | null;
  activeTabbableRowIdx: number;
  activeSearchRowIdx: number;
  virtualWindow: VirtualWindow;
  renderedUnifiedLines: CodeLine[];
  hunkRowIndexSet: Set<number>;
  unifiedWordDiffMap?: Map<number, Array<[number, number]>>;
  unifiedHunkHeaders?: Map<number, UnifiedHunkHeader>;
  onExpandFullFile?: () => void;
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
  onSetHoveredRowIdx: (idx: number | null) => void;
  onSetRovingRowIdx: (idx: number) => void;
  onLinePointerDown: (x: number, y: number) => void;
  onLineClick: (e: ReactMouseEvent<HTMLElement>, lineNumber: number) => void;
  onCodeRowKeyDown: (
    e: ReactKeyboardEvent<HTMLElement>,
    rowIdx: number,
    lineNumber: number
  ) => void;
  onPeekRisk: (riskId: string) => void;
  onPeekQa: (qaId: string) => void;
  onAskAboutCode?: (prompt: string, contextLabel: string) => void;
  onOpenInlineQa?: OpenInlineQaHandler;
}

export function UnifiedDiffPane({
  activeFile,
  currentStep,
  focusedLine,
  diffMode,
  wrapLines,
  isVirtualized,
  isViewingStepFile,
  isSpotlightActive,
  pinpointChallenge = null,
  selectedLineNumber,
  hoveredRowIdx,
  activeTabbableRowIdx,
  activeSearchRowIdx,
  virtualWindow,
  renderedUnifiedLines,
  hunkRowIndexSet,
  unifiedWordDiffMap,
  unifiedHunkHeaders,
  onExpandFullFile,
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
  onSetHoveredRowIdx,
  onSetRovingRowIdx,
  onLinePointerDown,
  onLineClick,
  onCodeRowKeyDown,
  onPeekRisk,
  onPeekQa,
  onAskAboutCode,
  onOpenInlineQa,
}: UnifiedDiffPaneProps) {
  const [selectedRemovedRowIdx, setSelectedRemovedRowIdx] = useState<number | null>(null);
  const [focusedRowIdx, setFocusedRowIdx] = useState<number | null>(null);
  const removedPointerDownRef = useRef<{ x: number; y: number } | null>(null);

  const triggerOpenInlineQa = (draft: InlineQaDraft) => {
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
  };

  useEffect(() => {
    setSelectedRemovedRowIdx(null);
    setFocusedRowIdx(null);
  }, [activeFile?.id, diffMode]);

  useEffect(() => {
    if (selectedLineNumber !== null) {
      setSelectedRemovedRowIdx(null);
    }
  }, [selectedLineNumber]);

  const firstRemovedSliceOffset =
    activeTabbableRowIdx === -1
      ? renderedUnifiedLines.findIndex((l) => l.change === 'removed')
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

  const handleRemovedLineKeyDown = (
    e: ReactKeyboardEvent<HTMLElement>,
    rowIdx: number,
    oldLineNumber: number
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (isPinpointHidingSpoilers) return;
      if (selectedLineNumber !== null) {
        onCodeRowKeyDown(e, rowIdx, selectedLineNumber);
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
    } else if (
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp' ||
      e.key === 'Home' ||
      e.key === 'End'
    ) {
      onCodeRowKeyDown(e, rowIdx, oldLineNumber);
    }
  };

  const isPinpointActive = Boolean(pinpointChallenge?.active);
  const isPinpointHidingSpoilers = Boolean(
    isPinpointActive &&
      (pinpointChallenge!.status === 'picking' || pinpointChallenge!.status === 'miss')
  );
  const pinpointTargetSet = new Set(pinpointChallenge?.targetLines ?? []);

  return (
    <div className={wrapLines ? 'w-full' : 'min-w-max'}>
      {virtualWindow.topSpacerHeight > 0 && (
        <div style={{ height: virtualWindow.topSpacerHeight }} aria-hidden="true" />
      )}

      {renderedUnifiedLines.map((line, sliceOffset) => {
        const idx = virtualWindow.startIdx + sliceOffset;
        const isRemoved = line.change === 'removed';
        const isAdded = line.change === 'added';
        const oldLn = line.oldLineNumber ?? line.lineNumber;
        const hunkHeader = unifiedHunkHeaders?.get(idx);
        const isInActiveRange =
          !isPinpointHidingSpoilers &&
          isViewingStepFile &&
          !isRemoved &&
          currentStep &&
          line.lineNumber >= currentStep.startLine &&
          line.lineNumber <= currentStep.endLine;
        const isPointerLine =
          !isPinpointHidingSpoilers &&
          isViewingStepFile &&
          !isRemoved &&
          currentStep &&
          line.lineNumber === currentStep.startLine;
        const isPinpointCorrectLine = Boolean(
          isPinpointActive &&
            pinpointChallenge!.status === 'correct' &&
            !isRemoved &&
            (pinpointTargetSet.has(line.lineNumber) ||
              pinpointChallenge!.pickedLine === line.lineNumber)
        );
        const isPinpointRevealedLine = Boolean(
          isPinpointActive &&
            pinpointChallenge!.status === 'revealed' &&
            !isRemoved &&
            (pinpointTargetSet.has(line.lineNumber) ||
              pinpointChallenge!.pickedLine === line.lineNumber)
        );
        const isPinpointMissLine = Boolean(
          isPinpointActive &&
            pinpointChallenge!.status === 'miss' &&
            !isRemoved &&
            pinpointChallenge!.pickedLine === line.lineNumber
        );
        const hasRowFocus =
          activeFile &&
          focusedLine?.fileId === activeFile.id &&
          focusedLine.rowIndex !== undefined &&
          focusedLine.mode === diffMode;
        const isFocused =
          Boolean(activeFile && focusedLine?.fileId === activeFile.id) &&
          (hasRowFocus
            ? idx === focusedLine!.rowIndex
            : !isRemoved && line.lineNumber === focusedLine!.line);
        const isHunkStart = hunkRowIndexSet.has(idx);
        const isSelectedLine = !isRemoved && selectedLineNumber === line.lineNumber;
        const isSelectedRemoved = isRemoved && selectedRemovedRowIdx === idx;
        const isAnySelected = isSelectedLine || isSelectedRemoved;
        const isSearchMatch = searchMatchSet.has(idx);
        const isActiveSearchMatch = idx === activeSearchRowIdx;
        const isHovered = hoveredRowIdx === idx;
        const isHoveredOrFocused = isHovered || focusedRowIdx === idx;
        const isTabbable =
          idx === activeTabbableRowIdx ||
          (isRemoved && activeTabbableRowIdx === -1 && idx === firstRemovedRowIdx);

        const annotation = !isRemoved ? inlineAnnotationMap.get(line.lineNumber) : undefined;
        const lineRisks = !isRemoved ? risksByLine.get(line.lineNumber) : undefined;
        const lineQas = !isRemoved ? qasByLine.get(line.lineNumber) : undefined;
        const lineSteps: FileLineStepLandmark[] | undefined =
          !isRemoved && !isPinpointHidingSpoilers && fileStepLandmarks
            ? fileStepLandmarks.stepsByLine.get(line.lineNumber)
            : undefined;
        const lineCallers: FileLineCallerLandmark[] | undefined =
          !isRemoved && !isPinpointHidingSpoilers && fileStepLandmarks
            ? fileStepLandmarks.callersByLine.get(line.lineNumber)
            : undefined;
        const hasLineMeta = Boolean(lineRisks?.length || lineQas?.length);
        const hasLandmarks = Boolean(lineSteps?.length || lineCallers?.length);
        const rawHighlighted = highlightLine(line.text, activeFile?.language ?? 'plaintext');
        const wordRanges = unifiedWordDiffMap?.get(idx);
        const wordHighlighted =
          wordRanges && wordRanges.length > 0 && (isAdded || isRemoved)
            ? highlightWordDiffInHtml(rawHighlighted, wordRanges, isAdded ? 'added' : 'removed')
            : rawHighlighted;
        const highlighted =
          searchQuery && isSearchMatch
            ? highlightSearchInHtml(wordHighlighted, searchQuery, isActiveSearchMatch)
            : wordHighlighted;
        const isDimmedBySpotlight =
          !isPinpointHidingSpoilers &&
          isSpotlightActive &&
          !isInActiveRange &&
          !isFocused &&
          !isAnySelected &&
          !isSearchMatch;

        const gutterBgClass = isAdded
          ? 'bg-[var(--cc-diff-add-gutter)] text-[var(--cc-diff-add-sign)]/90 border-[var(--cc-positive-border)]/45'
          : isRemoved
            ? 'bg-[var(--cc-diff-del-gutter)] text-[var(--cc-diff-del-sign)]/90 border-[var(--cc-danger-border)]/45'
            : 'bg-[var(--cc-diff-gutter-bg)] text-[var(--cc-text-muted)] border-[var(--cc-border-subtle)]';

        const gutterEdgeClass = isPinpointCorrectLine
          ? 'border-l-2 border-l-[var(--cc-positive)]'
          : isPinpointRevealedLine || isPinpointMissLine || isPointerLine || isInActiveRange
            ? 'border-l-2 border-l-[var(--cc-signal)]'
            : isSelectedLine || isFocused
              ? 'border-l-2 border-l-[var(--cc-accent)]'
              : isSelectedRemoved
                ? 'border-l-2 border-l-[var(--cc-danger)]'
                : 'border-l-2 border-l-transparent';

        return (
          <div key={`${line.lineNumber}-${line.oldLineNumber ?? 'n'}-${idx}`}>
            {hunkHeader && (() => {
              const rawHunkRange = `@@ -${hunkHeader.oldStart},${hunkHeader.oldCount} +${hunkHeader.newStart},${hunkHeader.newCount} @@`;
              const humanLineRange =
                hunkHeader.startLine === hunkHeader.endLine
                  ? `L${hunkHeader.startLine}`
                  : `L${hunkHeader.startLine}–L${hunkHeader.endLine}`;
              return (
              <div
                data-diff-hunk-header="true"
                className="group/hunk flex items-stretch border-y border-[var(--cc-border-subtle)] bg-[var(--cc-diff-hunk-bg)] text-[11px] leading-[22px] select-none"
              >
                <div className="sticky left-0 z-10 w-[56px] sm:w-[92px] shrink-0 flex items-center justify-center border-r border-[var(--cc-border-subtle)] bg-[var(--cc-diff-hunk-gutter)] text-[var(--cc-diff-hunk-text)] font-mono">
                  ···
                </div>
                <div className="flex-1 min-w-0 px-3 py-0.5 flex flex-wrap items-center justify-between gap-2 text-[var(--cc-diff-hunk-text)]">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    {hunkHeader.symbolContext ? (
                      <span
                        className="inline-flex items-center gap-1.5 min-w-0 font-mono text-[11px]"
                        title={`${hunkHeader.symbolContext} (${rawHunkRange})`}
                      >
                        <span className="text-[var(--cc-text-primary)] font-medium truncate max-w-[280px]">
                          {hunkHeader.symbolContext}
                        </span>
                        <span className="text-[var(--cc-diff-hunk-text)] opacity-85 shrink-0 tabular-nums">
                          · {humanLineRange}
                        </span>
                      </span>
                    ) : (
                      <span
                        className="font-mono text-[11px] shrink-0 tabular-nums"
                        title={rawHunkRange}
                      >
                        Hunk {hunkHeader.hunkIndex + 1} · {humanLineRange}
                      </span>
                    )}
                    {(hunkHeader.additions > 0 || hunkHeader.deletions > 0) && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums shrink-0">
                        {hunkHeader.additions > 0 && (
                          <span className="text-[var(--cc-positive)]">+{hunkHeader.additions}</span>
                        )}
                        {hunkHeader.deletions > 0 && (
                          <span className="text-[var(--cc-danger)]">-{hunkHeader.deletions}</span>
                        )}
                      </span>
                    )}
                    {hunkHeader.riskCount > 0 && (
                      <span
                        data-hunk-risk-tone={hunkHeader.todoRiskCount > 0 ? 'danger' : 'signal'}
                        aria-label={formatHunkRiskAriaLabel(
                          hunkHeader.riskCount,
                          hunkHeader.todoRiskCount,
                          ' in this hunk'
                        )}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-sans text-[10px] font-semibold leading-none shrink-0 ${
                          hunkHeader.todoRiskCount > 0
                            ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                            : 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]'
                        }`}
                        title={formatHunkRiskAriaLabel(
                          hunkHeader.riskCount,
                          hunkHeader.todoRiskCount,
                          ' in this hunk'
                        )}
                      >
                        {hunkHeader.todoRiskCount > 0 ? (
                          <Flag className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {formatHunkRiskLabel(hunkHeader.riskCount, hunkHeader.todoRiskCount)}
                        </span>
                      </span>
                    )}
                    {hunkHeader.noteCount > 0 && (
                      <span
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] font-sans text-[10px] font-semibold text-[var(--cc-accent)] leading-none shrink-0"
                        title={`${hunkHeader.noteCount} ${hunkHeader.noteCount === 1 ? 'note' : 'notes'} in this hunk`}
                      >
                        <HelpCircle className="w-2.5 h-2.5" />
                        {hunkHeader.noteCount}
                      </span>
                    )}
                    {hunkHeader.hiddenLines > 0 && (
                      <span className="font-sans opacity-80 truncate">
                        · {hunkHeader.hiddenLines} unchanged{' '}
                        {hunkHeader.hiddenLines === 1 ? 'line' : 'lines'} hidden
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {(onAskAboutCode || onOpenInlineQa) && activeFile && (
                      <div
                        data-hunk-hover-actions="true"
                        className="flex items-center gap-1.5 opacity-100 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/hunk:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within/hunk:opacity-100 transition-opacity"
                      >
                        {onAskAboutCode && (
                          <button
                            type="button"
                            aria-label={`Ask AI about hunk L${hunkHeader.startLine}-L${hunkHeader.endLine}`}
                            onClick={() => {
                              const { prompt, contextLabel } = buildHunkAskAiPayload(
                                activeFile,
                                hunkHeader
                              );
                              onAskAboutCode(prompt, contextLabel);
                            }}
                            className="min-h-[28px] shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded font-sans text-[11px] font-medium bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[var(--cc-accent)] hover:bg-[var(--cc-bg-hover)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)]"
                          >
                            <Sparkles className="w-3 h-3 shrink-0" />
                            Ask AI
                          </button>
                        )}
                        {onOpenInlineQa && (
                          <button
                            type="button"
                            aria-label={`Add hunk note L${hunkHeader.startLine}-L${hunkHeader.endLine}`}
                            title={`Add note for hunk L${hunkHeader.startLine}-L${hunkHeader.endLine}`}
                            onClick={() =>
                              triggerOpenInlineQa({
                                file: activeFile,
                                lineNumber: hunkHeader.startLine,
                                endLine: hunkHeader.endLine,
                                hunkHeader: hunkHeader.symbolContext ?? hunkHeader.headerText,
                                question: '',
                                answer: '',
                              })
                            }
                            className="min-h-[28px] shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded font-sans text-[11px] font-medium bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)]"
                          >
                            <MessageSquarePlus className="w-3 h-3 shrink-0" />
                            Add Note
                          </button>
                        )}
                      </div>
                    )}
                    {onExpandFullFile && hunkHeader.hiddenLines > 0 && (
                      <button
                        type="button"
                        onClick={onExpandFullFile}
                        className="min-h-[28px] min-w-[28px] shrink-0 inline-flex items-center px-1.5 rounded font-sans text-[11px] font-medium text-[var(--cc-accent)] hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)]"
                      >
                        Show full file
                      </button>
                    )}
                  </div>
                </div>
              </div>
              );
            })()}

            <div
              ref={
                isFocused || isPointerLine || isActiveSearchMatch
                  ? (el) => {
                      if (isFocused) focusedLineRef.current = el;
                      if (isPointerLine) activeLineRef.current = el;
                      if (isActiveSearchMatch) activeSearchLineRef.current = el;
                    }
                  : undefined
              }
              onMouseEnter={() => onSetHoveredRowIdx(idx)}
              onMouseLeave={() => {
                if (hoveredRowIdx === idx) onSetHoveredRowIdx(null);
              }}
              title={
                isPinpointMissLine && pinpointChallenge
                  ? formatPinpointDirectionHint(line.lineNumber, pinpointChallenge.targetLines)
                  : undefined
              }
              data-hunk-start={isHunkStart ? 'true' : undefined}
              data-step-active={isPointerLine ? 'true' : undefined}
              data-search-match={isSearchMatch ? 'true' : undefined}
              data-search-active={isActiveSearchMatch ? 'true' : undefined}
              data-spotlight-dimmed={isDimmedBySpotlight ? 'true' : undefined}
              data-pinpoint-status={
                isPinpointCorrectLine
                  ? 'correct'
                  : isPinpointRevealedLine
                    ? 'revealed'
                    : isPinpointMissLine
                      ? 'miss'
                      : undefined
              }
              className={`group transition-colors ${isVirtualized ? 'min-h-[21px]' : ''} ${
                isPinpointCorrectLine
                  ? 'bg-[var(--cc-positive-soft)] ring-1 ring-inset ring-[var(--cc-positive)]'
                  : isPinpointRevealedLine
                    ? 'bg-[var(--cc-signal-soft)] ring-1 ring-inset ring-[var(--cc-signal)]'
                    : isPinpointMissLine
                      ? 'bg-[var(--cc-signal-soft)] ring-1 ring-inset ring-[var(--cc-signal)]'
                      : isActiveSearchMatch
                        ? 'bg-[var(--cc-signal-soft)] ring-1 ring-inset ring-[var(--cc-search-match-active-ring)]'
                        : isSearchMatch
                          ? 'bg-[var(--cc-accent-soft)] ring-1 ring-inset ring-[var(--cc-accent-border)]'
                          : isSelectedLine || isFocused
                            ? 'bg-[var(--cc-accent-soft)] ring-1 ring-inset ring-[var(--cc-accent)]'
                            : isSelectedRemoved
                              ? 'bg-[var(--cc-diff-del-bg)] ring-1 ring-inset ring-[var(--cc-danger)]'
                              : isInActiveRange
                                ? 'bg-[var(--cc-signal-soft)]'
                                : isAdded
                                  ? 'bg-[var(--cc-diff-add-bg)]'
                                  : isRemoved
                                    ? 'bg-[var(--cc-diff-del-bg)] hover:ring-1 hover:ring-inset hover:ring-[var(--cc-danger-border)]'
                                    : isPinpointHidingSpoilers
                                      ? 'hover:bg-[var(--cc-violet-soft)]'
                                      : 'hover:bg-[var(--cc-bg-hover)]/45'
              } ${isDimmedBySpotlight ? 'opacity-55 hover:opacity-100' : ''}`}
            >
              {/* Line-anchored walkthrough callout directly above the code line it explains */}
              {annotation && (
                <div className="sticky left-0 w-fit max-w-[calc(100vw-1rem)] lg:max-w-[680px] pl-16 sm:pl-24 pr-3 pt-2 pb-1 flex flex-wrap items-end gap-1.5">
                  <LineCallout
                    lineNumber={line.lineNumber}
                    label={annotation.label}
                    tone={annotation.tone}
                  />
                </div>
              )}

              <div
                className="flex items-stretch pr-3 sm:pr-4"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setFocusedRowIdx((prev) => (prev === idx ? null : prev));
                  }
                }}
              >
                {/* Clickable & Roving-TabIndex Accessible Code Strip (no nested buttons!) */}
                <div
                  role="button"
                  tabIndex={isTabbable ? 0 : -1}
                  data-code-row-idx={!isRemoved ? idx : undefined}
                  data-removed-row-idx={isRemoved ? idx : undefined}
                  aria-pressed={isAnySelected}
                  aria-label={
                    isRemoved
                      ? `Removed line ${oldLn}: ${line.text.trim().slice(0, 80) || 'blank line'}`
                      : `Line ${line.lineNumber}: ${line.text.trim().slice(0, 80) || 'blank line'}`
                  }
                  onFocus={() => {
                    setFocusedRowIdx(idx);
                    onSetRovingRowIdx(idx);
                  }}
                  onPointerDown={(e) => {
                    if (isRemoved) {
                      removedPointerDownRef.current = { x: e.clientX, y: e.clientY };
                    } else {
                      onLinePointerDown(e.clientX, e.clientY);
                    }
                  }}
                  onMouseDown={(e) => {
                    if (isRemoved) {
                      removedPointerDownRef.current = { x: e.clientX, y: e.clientY };
                    } else {
                      onLinePointerDown(e.clientX, e.clientY);
                    }
                  }}
                  onClick={(e) => {
                    if (!activeFile) return;
                    if (isRemoved) {
                      handleRemovedLineClick(e, idx);
                    } else {
                      onLineClick(e, line.lineNumber);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (isRemoved) {
                      handleRemovedLineKeyDown(e, idx, oldLn);
                    } else {
                      onCodeRowKeyDown(e, idx, line.lineNumber);
                    }
                  }}
                  className="flex items-stretch min-w-0 flex-1 cursor-pointer"
                >
                  {/* Standard Flush Dual-Column Line-Number Gutter (Old | New) */}
                  <div
                    className={`sticky left-0 z-10 w-[56px] sm:w-[92px] shrink-0 select-none flex items-center justify-end pr-2 gap-1 text-[11px] border-r tabular-nums self-stretch ${gutterBgClass} ${gutterEdgeClass}`}
                  >
                    <span className="w-3.5 flex items-center justify-center shrink-0">
                      {isPinpointCorrectLine ? (
                        <CheckCircle2 className="w-3 h-3 text-[var(--cc-positive)]" />
                      ) : isPinpointRevealedLine ? (
                        <Eye className="w-3 h-3 text-[var(--cc-signal)]" />
                      ) : isPinpointMissLine ? (
                        <Crosshair className="w-3 h-3 text-[var(--cc-signal)]" />
                      ) : isPointerLine ? (
                        <ArrowRight className="w-3 h-3 text-[var(--cc-signal)]" />
                      ) : isFocused || isSelectedLine ? (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--cc-accent)]" />
                      ) : isSelectedRemoved ? (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--cc-danger)]" />
                      ) : isInActiveRange ? (
                        <span className="w-1 h-1 rounded-full bg-[var(--cc-signal)]/80" />
                      ) : null}
                    </span>
                    <span className="hidden sm:inline w-8 text-right opacity-75">
                      {isAdded ? '' : oldLn}
                    </span>
                    <span className="w-8 text-right">
                      {isRemoved ? (
                        <span className="sm:hidden opacity-75">{oldLn}</span>
                      ) : (
                        line.lineNumber
                      )}
                    </span>
                  </div>

                  {/* Standard Diff Prefix Sign (+ / - / space) + Highlighted Code */}
                  <div className="flex-1 min-w-0 flex items-start py-[1px]">
                    <div className={`flex items-start min-w-0 ${wrapLines ? 'flex-1' : 'shrink-0'}`}>
                      <span
                        aria-hidden="true"
                        className={`inline-block w-5 text-center shrink-0 select-none font-medium ${
                          isAdded
                            ? 'text-[var(--cc-diff-add-sign)]'
                            : isRemoved
                              ? 'text-[var(--cc-diff-del-sign)]'
                              : 'text-transparent'
                        }`}
                      >
                        {isAdded ? '+' : isRemoved ? '-' : ' '}
                      </span>
                      <span
                        className={`pr-2 ${
                          wrapLines
                            ? 'whitespace-pre-wrap [overflow-wrap:anywhere] min-w-0 flex-1'
                            : 'whitespace-pre'
                        }`}
                        dangerouslySetInnerHTML={{ __html: highlighted }}
                      />
                    </div>
                  </div>
                </div>

              {/* Desktop Hover/Focus Quick Actions: rendered ONLY on hovered or focused row (zero extra Tab stops) */}
              {activeFile &&
                !isAnySelected &&
                !isPinpointHidingSpoilers &&
                isHoveredOrFocused &&
                (onAskAboutCode || onOpenInlineQa) && (
                <span
                  className={`hidden md:inline-flex items-center gap-1 shrink-0 pt-0.5 pl-3 ${
                    !wrapLines ? 'sticky right-2 bg-[var(--cc-bg-code)]/90 rounded' : ''
                  }`}
                >
                  {onAskAboutCode && (
                    <button
                      type="button"
                      tabIndex={-1}
                      title={isRemoved ? 'Why was this line removed?' : undefined}
                      aria-label={
                        isRemoved
                          ? `Ask AI: Why was removed line ${oldLn} deleted?`
                          : undefined
                      }
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        const { prompt, contextLabel } = buildLineAskAiPayload(activeFile, line);
                        onAskAboutCode(prompt, contextLabel);
                      }}
                      className="min-h-[24px] min-w-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-sans font-medium bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[var(--cc-accent)] hover:bg-[var(--cc-bg-hover)] leading-none whitespace-nowrap"
                    >
                      <Sparkles className="w-2.5 h-2.5" />
                      Ask AI
                    </button>
                  )}
                  {onOpenInlineQa && (
                    <button
                      type="button"
                      tabIndex={-1}
                      title={
                        isRemoved
                          ? `Add Note anchored to line ${oldLn} (removed)`
                          : undefined
                      }
                      aria-label={
                        isRemoved ? `Add Note for removed line ${oldLn}` : undefined
                      }
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => triggerOpenInlineQa(buildLineInlineQaDraft(activeFile, line))}
                      className="min-h-[24px] min-w-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-sans font-medium bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] leading-none whitespace-nowrap"
                    >
                      <MessageSquarePlus className="w-2.5 h-2.5" />
                      Add Note
                    </button>
                  )}
                </span>
              )}
            </div>

            {/* Non-overlapping Sticky Sub-Row (step/caller landmarks, risks, notes, and keyboard-accessible selected-line action bar) */}
            {(hasLandmarks || hasLineMeta || isAnySelected) && activeFile && (
              <div className="sticky left-0 w-fit max-w-[calc(100vw-1rem)] lg:max-w-[680px] pl-16 sm:pl-24 pr-3 pb-1.5 pt-0.5 flex flex-wrap items-center gap-1.5">
                {hasLandmarks && (
                  <LineStepLandmarks
                    steps={lineSteps}
                    callers={lineCallers}
                    variant="unified"
                    onSelectStep={onSelectStep}
                  />
                )}
                {(hasLineMeta || isAnySelected) && (
                  <LineMetaBadges
                    file={activeFile}
                    line={line}
                    risks={lineRisks}
                    qas={lineQas}
                    isSelectedLine={isAnySelected}
                    variant="unified"
                    onPeekRisk={onPeekRisk}
                    onPeekQa={onPeekQa}
                    onAskAboutCode={onAskAboutCode ?? (() => {})}
                    onOpenInlineQa={triggerOpenInlineQa}
                  />
                )}
              </div>
            )}
            </div>
          </div>
        );
      })}

      {virtualWindow.bottomSpacerHeight > 0 && (
        <div style={{ height: virtualWindow.bottomSpacerHeight }} aria-hidden="true" />
      )}
    </div>
  );
}
