import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
  type RefObject,
} from 'react';
import type { AssumptionItem, CodeFile, CodeLine, QAItem, TraceStep } from '@shared/schema';
import { getScrollBehavior } from '@/lib/motion';
import {
  computeViewportPrefixOffsets,
  computeVirtualWindow,
  type VirtualWindow,
} from './codeViewportHelpers';
import type { FileStepLandmarks } from './executionFlow';
import type { DiffDisplayMode, FocusedLineState, MobilePane, SplitRow } from './types';

export interface UseCodeViewportScrollParams {
  codeScrollRef: RefObject<HTMLDivElement | null>;
  activeLineRef: MutableRefObject<HTMLElement | null>;
  focusedLineRef: MutableRefObject<HTMLElement | null>;
  activeSearchLineRef: MutableRefObject<HTMLElement | null>;
  activeFile: CodeFile | null;
  activeTraceId: string;
  currentStep: TraceStep | null;
  safeStepIdx: number;
  manualFileId: string | null;
  focusedLine: FocusedLineState | null;
  diffMode: DiffDisplayMode;
  wrapLines: boolean;
  mobilePane: MobilePane;
  isVirtualized: boolean;
  totalRowCount: number;
  splitRows: SplitRow[];
  visibleLines: CodeLine[];
  inlineAnnotationMap: Map<number, { label: string; tone?: string }>;
  risksByLine: Map<number, AssumptionItem[]>;
  qasByLine: Map<number, QAItem[]>;
  selectedLineNumber: number | null;
  fileStepLandmarks?: FileStepLandmarks | null;
  searchOpen: boolean;
  searchQuery: string;
  activeSearchRowIdx: number;
  interactiveRowIndices: number[];
  pinpointActive?: boolean;
  onPinpointLine?: (lineNumber: number) => void;
  onSetRovingRowIdx: (idx: number) => void;
  onSelectLineNumber: (updater: number | null | ((prev: number | null) => number | null)) => void;
}

export interface UseCodeViewportScrollResult {
  virtualWindow: VirtualWindow;
  handleCodeRowKeyDown: (
    e: ReactKeyboardEvent<HTMLElement>,
    rowIdx: number,
    lineNumber: number
  ) => void;
}

export function useCodeViewportScroll({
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
  diffMode,
  wrapLines,
  mobilePane,
  isVirtualized,
  totalRowCount,
  splitRows,
  visibleLines,
  inlineAnnotationMap,
  risksByLine,
  qasByLine,
  selectedLineNumber,
  fileStepLandmarks,
  searchOpen,
  searchQuery,
  activeSearchRowIdx,
  interactiveRowIndices,
  pinpointActive = false,
  onPinpointLine,
  onSetRovingRowIdx,
  onSelectLineNumber,
}: UseCodeViewportScrollParams): UseCodeViewportScrollResult {
  const [viewportMetrics, setViewportMetrics] = useState<{
    scrollTop: number;
    height: number;
    width: number;
  }>({
    scrollTop: 0,
    height: 600,
    width: 900,
  });

  // Track scroll position & viewport dimensions for dynamic prefix-sum virtualization
  useEffect(() => {
    if (!isVirtualized) return;
    const el = codeScrollRef.current;
    if (!el) return;

    let rafId: number | null = null;
    const syncMetrics = () => {
      rafId = null;
      const nextTop = el.scrollTop;
      const nextHeight = el.clientHeight || 600;
      const nextWidth = el.clientWidth || 900;
      setViewportMetrics((prev) =>
        Math.abs(prev.scrollTop - nextTop) >= 12 ||
        prev.height !== nextHeight ||
        Math.abs(prev.width - nextWidth) >= 24
          ? { scrollTop: nextTop, height: nextHeight, width: nextWidth }
          : prev
      );
    };

    const onScrollOrResize = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(syncMetrics);
      }
    };

    syncMetrics();
    el.addEventListener('scroll', onScrollOrResize, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onScrollOrResize);
      ro.observe(el);
    }

    return () => {
      el.removeEventListener('scroll', onScrollOrResize);
      if (ro) ro.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [codeScrollRef, isVirtualized, activeFile?.id, diffMode, mobilePane, wrapLines]);

  const prefixOffsets = useMemo(
    () =>
      computeViewportPrefixOffsets({
        isVirtualized,
        diffMode,
        splitRows,
        visibleLines,
        wrapLines,
        viewportWidth: viewportMetrics.width,
        inlineAnnotationMap,
        risksByLine,
        qasByLine,
        selectedLineNumber,
        fileStepLandmarks,
      }),
    [
      isVirtualized,
      diffMode,
      splitRows,
      visibleLines,
      wrapLines,
      viewportMetrics.width,
      inlineAnnotationMap,
      risksByLine,
      qasByLine,
      selectedLineNumber,
      fileStepLandmarks,
    ]
  );

  const virtualWindow = useMemo(
    () =>
      computeVirtualWindow({
        isVirtualized,
        totalRowCount,
        prefixOffsets,
        wrapLines,
        diffMode,
        scrollTop: viewportMetrics.scrollTop,
        viewportHeight: viewportMetrics.height,
      }),
    [
      isVirtualized,
      totalRowCount,
      prefixOffsets,
      wrapLines,
      diffMode,
      viewportMetrics.scrollTop,
      viewportMetrics.height,
    ]
  );

  const scrollToRowIndex = useCallback(
    (rowIdx: number, behavior: ScrollBehavior = 'smooth') => {
      if (rowIdx < 0 || rowIdx >= totalRowCount) return;
      const el = codeScrollRef.current;
      if (!el) return;
      const viewportH = el.clientHeight || 600;
      const rowTop = prefixOffsets.offsets[rowIdx] ?? 0;
      const rowBottom = prefixOffsets.offsets[rowIdx + 1] ?? rowTop + 24;
      const rowHeight = rowBottom - rowTop;
      const headerOffset = diffMode === 'split' ? 32 : 8;
      const targetTop = Math.max(0, rowTop + headerOffset - viewportH / 2 + rowHeight / 2);
      if (typeof el.scrollTo === 'function') {
        el.scrollTo({ top: targetTop, behavior: getScrollBehavior(behavior) });
      } else {
        el.scrollTop = targetTop;
      }
      setViewportMetrics((prev) => ({
        scrollTop: targetTop,
        height: viewportH || prev.height,
        width: el.clientWidth || prev.width,
      }));
    },
    [codeScrollRef, totalRowCount, prefixOffsets.offsets, diffMode]
  );

  // Smoothly scroll focused line or active execution step into view (respecting prefers-reduced-motion)
  useEffect(() => {
    const smoothBehavior = getScrollBehavior('smooth');
    if (focusedLine && activeFile && focusedLine.fileId === activeFile.id) {
      if (isVirtualized) {
        let idx =
          focusedLine.rowIndex !== undefined &&
          focusedLine.mode === diffMode &&
          focusedLine.rowIndex >= 0 &&
          focusedLine.rowIndex < totalRowCount
            ? focusedLine.rowIndex
            : -1;
        if (idx < 0) {
          idx =
            diffMode === 'split'
              ? splitRows.findIndex((row) => row.right?.lineNumber === focusedLine.line)
              : visibleLines.findIndex(
                  (l) => l.change !== 'removed' && l.lineNumber === focusedLine.line
                );
        }
        if (idx < 0) {
          idx =
            diffMode === 'split'
              ? splitRows.findIndex(
                  (row) =>
                    row.left?.change === 'removed' &&
                    (row.left.oldLineNumber ?? row.left.lineNumber) === focusedLine.line
                )
              : visibleLines.findIndex(
                  (l) =>
                    l.change === 'removed' &&
                    (l.oldLineNumber ?? l.lineNumber) === focusedLine.line
                );
        }
        if (idx >= 0 && idx < totalRowCount) {
          scrollToRowIndex(idx, smoothBehavior);
        }
        return;
      }
      if (focusedLineRef.current) {
        focusedLineRef.current.scrollIntoView({ behavior: smoothBehavior, block: 'center' });
      }
      return;
    }

    if (!pinpointActive && !manualFileId && currentStep && activeFile && currentStep.fileId === activeFile.id) {
      if (isVirtualized) {
        const idx =
          diffMode === 'split'
            ? splitRows.findIndex((row) => row.right?.lineNumber === currentStep.startLine)
            : visibleLines.findIndex(
                (l) => l.change !== 'removed' && l.lineNumber === currentStep.startLine
              );
        if (idx >= 0) {
          scrollToRowIndex(idx, smoothBehavior);
        }
        return;
      }
      if (activeLineRef.current) {
        activeLineRef.current.scrollIntoView({ behavior: smoothBehavior, block: 'center' });
      }
    }
  }, [
    pinpointActive,
    safeStepIdx,
    activeTraceId,
    manualFileId,
    focusedLine,
    activeFile,
    currentStep,
    diffMode,
    isVirtualized,
    visibleLines,
    splitRows,
    totalRowCount,
    scrollToRowIndex,
    focusedLineRef,
    activeLineRef,
  ]);

  // Scroll active search match into view (respecting prefers-reduced-motion)
  useEffect(() => {
    if (!searchOpen || activeSearchRowIdx < 0) return;
    const smoothBehavior = getScrollBehavior('smooth');
    if (isVirtualized) {
      scrollToRowIndex(activeSearchRowIdx, smoothBehavior);
      return;
    }
    if (activeSearchLineRef.current) {
      activeSearchLineRef.current.scrollIntoView({ behavior: smoothBehavior, block: 'center' });
    }
  }, [
    searchOpen,
    activeSearchRowIdx,
    searchQuery,
    activeFile?.id,
    diffMode,
    isVirtualized,
    scrollToRowIndex,
    activeSearchLineRef,
  ]);

  const findFocusableCodeRow = (root: HTMLElement, targetRowIdx: number): HTMLElement | null =>
    root.querySelector<HTMLElement>(`[data-code-row-idx="${targetRowIdx}"]`) ??
    root.querySelector<HTMLElement>(`[data-removed-row-idx="${targetRowIdx}"]`);

  const focusCodeRowByIdx = useCallback(
    (targetRowIdx: number) => {
      onSetRovingRowIdx(targetRowIdx);
      const container = codeScrollRef.current;
      const needsVirtualScroll =
        isVirtualized &&
        (targetRowIdx < virtualWindow.startIdx + 2 || targetRowIdx >= virtualWindow.endIdx - 2);
      if (needsVirtualScroll) {
        scrollToRowIndex(targetRowIdx, 'auto');
      } else if (container) {
        const immediateEl = findFocusableCodeRow(container, targetRowIdx);
        if (immediateEl) {
          immediateEl.focus({ preventScroll: false });
          return;
        }
      }
      window.requestAnimationFrame(() => {
        const el = codeScrollRef.current;
        if (!el) return;
        const targetEl = findFocusableCodeRow(el, targetRowIdx);
        if (targetEl) {
          targetEl.focus({ preventScroll: false });
        }
      });
    },
    [
      codeScrollRef,
      onSetRovingRowIdx,
      isVirtualized,
      virtualWindow.startIdx,
      virtualWindow.endIdx,
      scrollToRowIndex,
    ]
  );

  const handleCodeRowKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLElement>, rowIdx: number, lineNumber: number) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        const pos = interactiveRowIndices.indexOf(rowIdx);
        if (pos >= 0 && pos < interactiveRowIndices.length - 1) {
          focusCodeRowByIdx(interactiveRowIndices[pos + 1]);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        const pos = interactiveRowIndices.indexOf(rowIdx);
        if (pos > 0) {
          focusCodeRowByIdx(interactiveRowIndices[pos - 1]);
        }
      } else if (e.key === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        if (interactiveRowIndices.length > 0) {
          focusCodeRowByIdx(interactiveRowIndices[0]);
        }
      } else if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        if (interactiveRowIndices.length > 0) {
          focusCodeRowByIdx(interactiveRowIndices[interactiveRowIndices.length - 1]);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (pinpointActive && onPinpointLine) {
          onPinpointLine(lineNumber);
          return;
        }
        onSelectLineNumber((prev) => (prev === lineNumber ? null : lineNumber));
      } else if (e.key === 'Escape' && selectedLineNumber !== null) {
        e.preventDefault();
        e.stopPropagation();
        onSelectLineNumber(null);
      }
    },
    [
      interactiveRowIndices,
      focusCodeRowByIdx,
      pinpointActive,
      onPinpointLine,
      onSelectLineNumber,
      selectedLineNumber,
    ]
  );

  return { virtualWindow, handleCodeRowKeyDown };
}
