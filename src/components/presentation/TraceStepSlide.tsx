import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crosshair,
  Eye,
  FileCode2,
  Flag,
  HelpCircle,
  Info,
  Lightbulb,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  ClarityDocument,
  CodeFile,
  DebugTrace,
  PresentationSlide,
  TraceStep,
} from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { isRiskHandled, isRiskPending } from '@shared/riskSemantics';
import { getScrollBehavior } from '@/lib/motion';
import { renderInlineMarkdown } from '@/lib/markdown';
import {
  buildTraceStepRecallKey,
  loadDocRecallMap,
  saveDocRecallEntry,
} from '@/lib/recallStore';
import { FilePathLabel, ScrollFadeRow } from '@/components/ScrollAffordance';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import {
  buildFileLocalityData,
  formatPinpointDirectionHint,
  isLineWithinPinpointTarget,
} from '@/components/debugger/types';
import {
  buildMeasuredPrefixOffsets,
  estimateTraceRowHeight,
  findRowIndexAtOffset,
  TRACE_BASE_LINE_HEIGHT,
  TRACE_LIST_PADDING_TOP,
  TRACE_VIRTUAL_OVERSCAN,
  TRACE_VIRTUALIZE_THRESHOLD,
} from './presentationUtils';
import { TraceCodeRow } from './TraceCodeRow';
import { TraceStepInspector } from './TraceStepInspector';

export type PresentationPinpointStatus = 'picking' | 'correct' | 'miss' | 'revealed';

export interface PresentationPinpointState {
  active: boolean;
  pickedLine: number | null;
  status: PresentationPinpointStatus;
  attemptCount: number;
}

const INITIAL_PINPOINT_STATE: PresentationPinpointState = {
  active: false,
  pickedLine: null,
  status: 'picking',
  attemptCount: 0,
};

export interface TraceStepSlideProps {
  doc: ClarityDocument;
  trace: DebugTrace | null;
  step: TraceStep | null;
  file: CodeFile | null;
  spotlightEnabled: boolean;
  predictMode?: boolean;
  stepRevealed?: boolean;
  inspectorOpen?: boolean;
  laserLine: number | null;
  onToggleInspector?: () => void;
  onRevealStep?: () => void;
  onToggleLaserLine: (lineNumber: number) => void;
  onClearLaser: () => void;
  onJumpToRef: (
    kind: PresentationSlide['kind'],
    refId: string,
    targetTraceId?: string
  ) => void;
  onPeekBranch: (traceId: string, stepId?: string) => void;
}

export function TraceStepSlide({
  doc,
  trace,
  step,
  file,
  spotlightEnabled,
  predictMode = false,
  stepRevealed = false,
  inspectorOpen,
  laserLine,
  onToggleInspector,
  onRevealStep,
  onToggleLaserLine,
  onClearLaser,
  onJumpToRef,
  onPeekBranch,
}: TraceStepSlideProps) {
  const isMasked = Boolean(predictMode && !stepRevealed);
  const [localInspectorOpen, setLocalInspectorOpen] = useState(true);
  const isInspectorOpen = inspectorOpen ?? localInspectorOpen;
  const handleToggleInspector = useCallback(() => {
    if (onToggleInspector) {
      onToggleInspector();
    } else {
      setLocalInspectorOpen((v) => !v);
    }
  }, [onToggleInspector]);

  const [pinpointState, setPinpointState] = useState<PresentationPinpointState>(
    INITIAL_PINPOINT_STATE
  );
  const [showPinpointBannerHint, setShowPinpointBannerHint] = useState(false);
  const [missingPinpointFileNotice, setMissingPinpointFileNotice] = useState<string | null>(null);

  const pinpointTargetLines = useMemo(() => {
    const raw = step?.checkPrompt?.pinpoint?.targetLines;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((n) => typeof n === 'number' && Number.isFinite(n))
      .map((n) => Math.floor(n));
  }, [step?.checkPrompt?.pinpoint?.targetLines]);

  const pinpointTolerance = step?.checkPrompt?.pinpoint?.tolerance ?? 0;
  const hasPinpointCheck = Boolean(step?.checkPrompt?.pinpoint && pinpointTargetLines.length > 0);
  const pinpointTargetSet = useMemo(() => new Set(pinpointTargetLines), [pinpointTargetLines]);
  const isPinpointPicking = Boolean(
    pinpointState.active &&
      (pinpointState.status === 'picking' || pinpointState.status === 'miss')
  );

  const pinpointFileId = step?.checkPrompt?.pinpoint?.fileId;
  const pinpointFile = useMemo(() => {
    if (!pinpointFileId) return null;
    return (
      doc.files.find((f) => f.id === pinpointFileId || f.path === pinpointFileId) ?? null
    );
  }, [doc.files, pinpointFileId]);
  const isMissingPinpointFile = Boolean(pinpointFileId && !pinpointFile);

  const isCrossFilePinpoint = Boolean(
    pinpointState.active &&
      pinpointFile &&
      (pinpointFile.id !== step?.fileId || (file && pinpointFile.id !== file.id))
  );
  const displayedFile = isCrossFilePinpoint && pinpointFile ? pinpointFile : file;

  const locality = useMemo(
    () => buildFileLocalityData(doc, displayedFile, step),
    [doc, displayedFile, step]
  );
  const { risksByLine, qasByLine } = locality;

  // Reset pinpoint state whenever active trace or step changes
  useEffect(() => {
    setPinpointState(INITIAL_PINPOINT_STATE);
    setShowPinpointBannerHint(false);
    setMissingPinpointFileNotice(null);
  }, [step?.id, trace?.id]);

  useEffect(() => {
    if (!pinpointState.active) {
      setShowPinpointBannerHint(false);
    }
  }, [pinpointState.active]);

  useEffect(() => {
    if (pinpointState.active && isMissingPinpointFile) {
      setPinpointState(INITIAL_PINPOINT_STATE);
      setMissingPinpointFileNotice(
        'Target file for pinpoint check is not present in this changelist.'
      );
    }
  }, [pinpointState.active, isMissingPinpointFile]);

  const recallEntryId = trace && step ? buildTraceStepRecallKey(trace.id, step.id) : '';
  const stepIndexInTrace = trace && step ? trace.steps.findIndex((s) => s.id === step.id) : -1;
  const stepLabel =
    trace && step
      ? `${trace.title} · Step ${stepIndexInTrace >= 0 ? stepIndexInTrace + 1 : 1}: ${step.title}`
      : step?.title ?? '';

  const handleStartPinpoint = useCallback(() => {
    if (!hasPinpointCheck || !step) return;
    if (isMissingPinpointFile) {
      setPinpointState(INITIAL_PINPOINT_STATE);
      setMissingPinpointFileNotice(
        'Target file for pinpoint check is not present in this changelist.'
      );
      return;
    }
    setMissingPinpointFileNotice(null);
    onClearLaser();
    const existingAttempts =
      doc.id && recallEntryId ? (loadDocRecallMap(doc.id)[recallEntryId]?.attemptCount ?? 0) : 0;
    setPinpointState({
      active: true,
      pickedLine: null,
      status: 'picking',
      attemptCount: existingAttempts,
    });
  }, [hasPinpointCheck, step, isMissingPinpointFile, onClearLaser, doc.id, recallEntryId]);

  const handlePinpointLine = useCallback(
    (lineNumber: number) => {
      if (!isPinpointPicking || !hasPinpointCheck || !step) return;
      const isHit = isLineWithinPinpointTarget(lineNumber, pinpointTargetLines, pinpointTolerance);
      const nextAttempts = pinpointState.attemptCount + 1;

      setPinpointState({
        active: true,
        pickedLine: lineNumber,
        status: isHit ? 'correct' : 'miss',
        attemptCount: nextAttempts,
      });

      if (doc.id && recallEntryId) {
        const existing = loadDocRecallMap(doc.id)[recallEntryId];
        saveDocRecallEntry(doc.id, {
          id: recallEntryId,
          label: stepLabel,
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
      }

      if (isHit) {
        onRevealStep?.();
      }
    },
    [
      isPinpointPicking,
      hasPinpointCheck,
      step,
      pinpointTargetLines,
      pinpointTolerance,
      pinpointState.attemptCount,
      doc.id,
      recallEntryId,
      stepLabel,
      onRevealStep,
    ]
  );

  const handleRevealPinpoint = useCallback(() => {
    if (!hasPinpointCheck || !step) return;
    if (isMissingPinpointFile) {
      setPinpointState(INITIAL_PINPOINT_STATE);
      setMissingPinpointFileNotice(
        'Target file for pinpoint check is not present in this changelist.'
      );
      return;
    }
    const firstTarget = pinpointTargetLines[0] ?? step.startLine;
    onClearLaser();
    setPinpointState((prev) => ({
      active: true,
      pickedLine: firstTarget,
      status: 'revealed',
      attemptCount: prev.attemptCount,
    }));

    if (doc.id && recallEntryId) {
      const existing = loadDocRecallMap(doc.id)[recallEntryId];
      saveDocRecallEntry(doc.id, {
        id: recallEntryId,
        label: stepLabel,
        prediction: existing?.prediction || `Revealed L${firstTarget}`,
        selfGrade: 'review',
        selectedLine: firstTarget,
        ...(pinpointState.attemptCount > 0
          ? { attemptCount: pinpointState.attemptCount }
          : existing?.attemptCount !== undefined
            ? { attemptCount: existing.attemptCount }
            : {}),
        updatedAt: new Date().toISOString(),
      });
    }

    onRevealStep?.();
  }, [
    hasPinpointCheck,
    step,
    isMissingPinpointFile,
    pinpointTargetLines,
    onClearLaser,
    doc.id,
    recallEntryId,
    stepLabel,
    pinpointState.attemptCount,
    onRevealStep,
  ]);

  const handleRetryPinpoint = useCallback(() => {
    if (!hasPinpointCheck) return;
    if (isMissingPinpointFile) {
      setPinpointState(INITIAL_PINPOINT_STATE);
      setMissingPinpointFileNotice(
        'Target file for pinpoint check is not present in this changelist.'
      );
      return;
    }
    onClearLaser();
    setPinpointState((prev) => ({
      active: true,
      pickedLine: null,
      status: 'picking',
      attemptCount: prev.attemptCount,
    }));
  }, [hasPinpointCheck, isMissingPinpointFile, onClearLaser]);

  const handleCancelPinpoint = useCallback(() => {
    setPinpointState(INITIAL_PINPOINT_STATE);
  }, []);

  // Capture Escape while pinpoint challenge is active so it cancels pinpoint instead of closing Presentation Mode
  useEffect(() => {
    if (!pinpointState.active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        handleCancelPinpoint();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [pinpointState.active, handleCancelPinpoint]);

  const inlineAnnotationMap = useMemo(() => {
    const map = new Map<number, { label: string; tone?: string }>();
    if (step && !isMasked && !isPinpointPicking && !isCrossFilePinpoint) {
      for (const ann of step.inlineAnnotations ?? []) {
        map.set(ann.line, ann);
      }
    }
    return map;
  }, [step, isMasked, isPinpointPicking, isCrossFilePinpoint]);

  const { todoCount, needsCheckCount, openRiskCount, handledRiskCount } = useMemo(() => {
    let todo = 0;
    let needsCheck = 0;
    let handled = 0;
    risksByLine.forEach((items) => {
      for (const item of items) {
        if (isRiskHandled(item)) {
          handled += 1;
        } else if (isRiskPending(item)) {
          if (item.status === 'flagged') {
            todo += 1;
          } else {
            needsCheck += 1;
          }
        }
      }
    });
    return {
      todoCount: todo,
      needsCheckCount: needsCheck,
      openRiskCount: todo + needsCheck,
      handledRiskCount: handled,
    };
  }, [risksByLine]);

  const anchoredQaCount = useMemo(() => {
    let count = 0;
    qasByLine.forEach((items) => {
      count += items.length;
    });
    return count;
  }, [qasByLine]);

  const lines = displayedFile?.lines ?? [];
  const isVirtualized = lines.length > TRACE_VIRTUALIZE_THRESHOLD;

  const pinpointOutcomeLine =
    pinpointState.active &&
    (pinpointState.status === 'correct' || pinpointState.status === 'revealed')
      ? (pinpointState.pickedLine ?? pinpointTargetLines[0] ?? null)
      : null;

  const interactiveIndices = useMemo(() => {
    const result: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].change !== 'removed') {
        result.push(i);
      }
    }
    return result;
  }, [lines]);

  const pointerIdx = useMemo(() => {
    if (!step || isCrossFilePinpoint) return -1;
    return lines.findIndex(
      (line) => line.change !== 'removed' && line.lineNumber === step.startLine
    );
  }, [lines, step, isCrossFilePinpoint]);

  // Fallback scroll target when step.startLine doesn't match an exact non-removed line:
  // 1) first line inside [step.startLine, step.endLine] (preferring non-removed),
  // 2) nearest line by |line.lineNumber - step.startLine| (preferring non-removed on ties).
  const scrollTargetIdx = useMemo(() => {
    if (!step || lines.length === 0) return -1;
    if (isCrossFilePinpoint) {
      if (
        (pinpointState.status === 'revealed' || pinpointState.status === 'correct') &&
        pinpointOutcomeLine !== null
      ) {
        const idx = lines.findIndex(
          (line) => line.change !== 'removed' && line.lineNumber === pinpointOutcomeLine
        );
        if (idx >= 0) return idx;
      }
      return 0;
    }
    if (pointerIdx >= 0) return pointerIdx;

    const inRangeNonRemovedIdx = lines.findIndex(
      (line) =>
        line.change !== 'removed' &&
        line.lineNumber >= step.startLine &&
        line.lineNumber <= step.endLine
    );
    if (inRangeNonRemovedIdx >= 0) return inRangeNonRemovedIdx;

    const inRangeAnyIdx = lines.findIndex(
      (line) => line.lineNumber >= step.startLine && line.lineNumber <= step.endLine
    );
    if (inRangeAnyIdx >= 0) return inRangeAnyIdx;

    let bestIdx = -1;
    let bestDist = Infinity;
    let bestIsRemoved = true;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const dist = Math.abs(line.lineNumber - step.startLine);
      const isRemoved = line.change === 'removed';
      if (dist < bestDist || (dist === bestDist && bestIsRemoved && !isRemoved)) {
        bestDist = dist;
        bestIdx = i;
        bestIsRemoved = isRemoved;
      }
    }
  return bestIdx;
  }, [lines, step, pointerIdx, isCrossFilePinpoint, pinpointState.status, pinpointOutcomeLine]);

  const defaultFocusIdx =
    pointerIdx >= 0
      ? pointerIdx
      : scrollTargetIdx >= 0 && lines[scrollTargetIdx]?.change !== 'removed'
        ? scrollTargetIdx
        : (interactiveIndices[0] ?? -1);
  const [focusedLineIdx, setFocusedLineIdx] = useState<number>(defaultFocusIdx);

  const codeContentRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLDivElement | null>(null);
  const lineNodesRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const pendingFocusIdxRef = useRef<number | null>(null);

  // Measured per-row heights for drift-free prefix-sum virtualization
  const measuredHeightsRef = useRef<Map<number, number>>(new Map());
  const rowObserverRef = useRef<ResizeObserver | null>(null);
  const observedRowsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const heightsRafRef = useRef<number | null>(null);
  const pendingCenterRef = useRef<boolean>(false);
  const [heightsVersion, setHeightsVersion] = useState(0);

  const scheduleHeightsFlush = useCallback(() => {
    if (heightsRafRef.current !== null) return;
    heightsRafRef.current = window.requestAnimationFrame(() => {
      heightsRafRef.current = null;
      setHeightsVersion((v) => v + 1);
    });
  }, []);

  const [scrollMetrics, setScrollMetrics] = useState<{ scrollTop: number; clientHeight: number }>(
    () => ({
      scrollTop: Math.max(
        0,
        (scrollTargetIdx >= 0 ? scrollTargetIdx : 0) * TRACE_BASE_LINE_HEIGHT - 240
      ),
      clientHeight: 600,
    })
  );

  // Clear cached row measurements when switching source files
  useEffect(() => {
    measuredHeightsRef.current.clear();
    setHeightsVersion((v) => v + 1);
  }, [displayedFile?.id]);

  // Reset roving focus anchor when file or trace step changes
  useEffect(() => {
    setFocusedLineIdx(defaultFocusIdx);
  }, [displayedFile?.id, step?.id, defaultFocusIdx]);

  // Shared ResizeObserver measuring rendered row heights (including sticky annotation/laser sub-rows)
  useEffect(() => {
    if (!isVirtualized || typeof ResizeObserver === 'undefined') {
      return;
    }

    const ro = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const idxAttr = el.dataset.rowIdx;
        if (idxAttr === undefined) continue;
        const idx = Number(idxAttr);
        if (!Number.isFinite(idx)) continue;
        const measured =
          entry.borderBoxSize?.[0]?.blockSize ?? el.getBoundingClientRect().height;
        if (measured > 0) {
          const prev = measuredHeightsRef.current.get(idx);
          if (prev === undefined || Math.abs(prev - measured) >= 0.5) {
            measuredHeightsRef.current.set(idx, measured);
            changed = true;
          }
        }
      }
      if (changed) {
        scheduleHeightsFlush();
      }
    });

    rowObserverRef.current = ro;
    observedRowsRef.current.forEach((node) => ro.observe(node));

    return () => {
      ro.disconnect();
      rowObserverRef.current = null;
      if (heightsRafRef.current !== null) {
        window.cancelAnimationFrame(heightsRafRef.current);
        heightsRafRef.current = null;
      }
    };
  }, [isVirtualized, displayedFile?.id, scheduleHeightsFlush]);

  // Prefix-sum offset table combining ResizeObserver-measured row heights & sub-row-aware estimates
  const prefixOffsets = useMemo(() => {
    if (!isVirtualized) {
      return { offsets: [0], totalHeight: 0 };
    }
    return buildMeasuredPrefixOffsets(lines.length, measuredHeightsRef.current, (idx) => {
      const line = lines[idx];
      if (!line || line.change === 'removed') return estimateTraceRowHeight(false);
      const hasPinpointSubRow = Boolean(
        pinpointState.active &&
          ((pinpointState.status === 'miss' && pinpointState.pickedLine === line.lineNumber) ||
            (pinpointState.status === 'correct' &&
              (pinpointState.pickedLine === line.lineNumber ||
                (pinpointState.pickedLine === null &&
                  pinpointTargetLines[0] === line.lineNumber))) ||
            (pinpointState.status === 'revealed' &&
              (pinpointState.pickedLine === line.lineNumber ||
                pinpointTargetLines[0] === line.lineNumber)))
      );
      const hasSubRow =
        hasPinpointSubRow ||
        inlineAnnotationMap.has(line.lineNumber) ||
        (!isPinpointPicking && laserLine === line.lineNumber) ||
        risksByLine.has(line.lineNumber) ||
        qasByLine.has(line.lineNumber);
      return estimateTraceRowHeight(hasSubRow);
    });
  }, [
    isVirtualized,
    lines,
    inlineAnnotationMap,
    laserLine,
    risksByLine,
    qasByLine,
    heightsVersion,
    pinpointState,
    pinpointTargetLines,
    isPinpointPicking,
  ]);

  const prefixOffsetsRef = useRef(prefixOffsets);
  prefixOffsetsRef.current = prefixOffsets;

  // Observe scroll container for windowed rendering on large files (> 250 lines)
  useEffect(() => {
    if (!isVirtualized) return;
    const scroller = codeContentRef.current?.parentElement;
    if (!scroller) return;

    const updateMetrics = () => {
      setScrollMetrics((prev) => {
        const nextTop = scroller.scrollTop;
        const nextHeight = scroller.clientHeight || 600;
        if (
          Math.abs(prev.scrollTop - nextTop) < 12 &&
          Math.abs(prev.clientHeight - nextHeight) < 12
        ) {
          return prev;
        }
        return { scrollTop: nextTop, clientHeight: nextHeight };
      });
    };

    const cancelPendingCenter = () => {
      pendingCenterRef.current = false;
    };

    updateMetrics();
    scroller.addEventListener('scroll', updateMetrics, { passive: true });
    scroller.addEventListener('wheel', cancelPendingCenter, { passive: true });
    scroller.addEventListener('pointerdown', cancelPendingCenter, { passive: true });
    scroller.addEventListener('touchstart', cancelPendingCenter, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateMetrics);
      ro.observe(scroller);
    }

    return () => {
      scroller.removeEventListener('scroll', updateMetrics);
      scroller.removeEventListener('wheel', cancelPendingCenter);
      scroller.removeEventListener('pointerdown', cancelPendingCenter);
      scroller.removeEventListener('touchstart', cancelPendingCenter);
      ro?.disconnect();
    };
  }, [isVirtualized, displayedFile?.id, step?.id]);

  // Center active execution pointer (or nearest fallback line) when switching slides/steps
  useEffect(() => {
    if (scrollTargetIdx < 0) return;

    if (!isVirtualized) {
      const targetEl =
        (pointerIdx >= 0 ? activeLineRef.current : null) ??
        lineNodesRef.current.get(scrollTargetIdx) ??
        null;
      if (targetEl && typeof targetEl.scrollIntoView === 'function') {
        targetEl.scrollIntoView({
          behavior: getScrollBehavior('smooth'),
          block: 'center',
        });
      }
      return;
    }

    const scroller = codeContentRef.current?.parentElement;
    const viewportHeight = scroller?.clientHeight || 600;
    const { offsets } = prefixOffsetsRef.current;
    const rowTop = offsets[scrollTargetIdx] ?? scrollTargetIdx * TRACE_BASE_LINE_HEIGHT;
    const rowBottom = offsets[scrollTargetIdx + 1] ?? rowTop + TRACE_BASE_LINE_HEIGHT;
    const rowHeight = rowBottom - rowTop;
    const targetTop = Math.max(
      0,
      Math.round(rowTop + TRACE_LIST_PADDING_TOP - viewportHeight / 2 + rowHeight / 2)
    );

    pendingCenterRef.current = true;
    if (scroller) {
      scroller.scrollTop = targetTop;
    }
    setScrollMetrics({ scrollTop: targetTop, clientHeight: viewportHeight });
  }, [isVirtualized, displayedFile?.id, step?.id, pointerIdx, scrollTargetIdx]);

  // Re-center accurately once ResizeObserver measures actual row heights around the target line
  useEffect(() => {
    if (!isVirtualized || !pendingCenterRef.current || scrollTargetIdx < 0) return;
    if (!measuredHeightsRef.current.has(scrollTargetIdx)) return;

    const scroller = codeContentRef.current?.parentElement;
    if (!scroller) return;
    const viewportHeight = scroller.clientHeight || 600;
    const { offsets } = prefixOffsets;
    const rowTop = offsets[scrollTargetIdx] ?? 0;
    const rowBottom = offsets[scrollTargetIdx + 1] ?? rowTop + TRACE_BASE_LINE_HEIGHT;
    const rowHeight = rowBottom - rowTop;
    const targetTop = Math.max(
      0,
      Math.round(rowTop + TRACE_LIST_PADDING_TOP - viewportHeight / 2 + rowHeight / 2)
    );

    pendingCenterRef.current = false;
    if (Math.abs(scroller.scrollTop - targetTop) >= 2) {
      scroller.scrollTop = targetTop;
      setScrollMetrics({ scrollTop: targetTop, clientHeight: viewportHeight });
    }
  }, [isVirtualized, scrollTargetIdx, prefixOffsets, heightsVersion]);

  const { startIdx, endIdx, topSpacerPx, bottomSpacerPx } = useMemo(() => {
    if (!isVirtualized || lines.length === 0) {
      return {
        startIdx: 0,
        endIdx: lines.length,
        topSpacerPx: 0,
        bottomSpacerPx: 0,
      };
    }
    const { offsets, totalHeight } = prefixOffsets;
    const effectiveScrollTop = Math.max(0, scrollMetrics.scrollTop - TRACE_LIST_PADDING_TOP);
    const viewportBottom = effectiveScrollTop + (scrollMetrics.clientHeight || 600);

    const firstVisible = findRowIndexAtOffset(offsets, effectiveScrollTop);
    const lastVisible = findRowIndexAtOffset(offsets, viewportBottom);

    const s = Math.max(0, firstVisible - TRACE_VIRTUAL_OVERSCAN);
    const e = Math.min(lines.length, lastVisible + 1 + TRACE_VIRTUAL_OVERSCAN);
    return {
      startIdx: s,
      endIdx: e,
      topSpacerPx: offsets[s] ?? 0,
      bottomSpacerPx: Math.max(0, totalHeight - (offsets[e] ?? totalHeight)),
    };
  }, [isVirtualized, lines.length, prefixOffsets, scrollMetrics.scrollTop, scrollMetrics.clientHeight]);

  // Complete deferred keyboard focus after virtualized window shifts
  useEffect(() => {
    const pending = pendingFocusIdxRef.current;
    if (pending === null) return;
    const node = lineNodesRef.current.get(pending);
    if (node) {
      pendingFocusIdxRef.current = null;
      node.focus();
      if (typeof node.scrollIntoView === 'function') {
        node.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [startIdx, endIdx, focusedLineIdx]);

  const focusLineAtIndex = useCallback(
    (targetIdx: number) => {
      if (targetIdx < 0 || targetIdx >= lines.length) return;
      setFocusedLineIdx(targetIdx);
      const existing = lineNodesRef.current.get(targetIdx);
      if (existing) {
        pendingFocusIdxRef.current = null;
        existing.focus();
        if (typeof existing.scrollIntoView === 'function') {
          existing.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      if (isVirtualized) {
        pendingFocusIdxRef.current = targetIdx;
        pendingCenterRef.current = false;
        const scroller = codeContentRef.current?.parentElement;
        const viewportHeight = scroller?.clientHeight || 600;
        const { offsets } = prefixOffsetsRef.current;
        const rowTop = offsets[targetIdx] ?? targetIdx * TRACE_BASE_LINE_HEIGHT;
        const rowBottom = offsets[targetIdx + 1] ?? rowTop + TRACE_BASE_LINE_HEIGHT;
        const rowHeight = rowBottom - rowTop;
        const nextTop = Math.max(
          0,
          Math.round(rowTop + TRACE_LIST_PADDING_TOP - viewportHeight / 2 + rowHeight / 2)
        );
        if (scroller) {
          scroller.scrollTop = nextTop;
        }
        setScrollMetrics({ scrollTop: nextTop, clientHeight: viewportHeight });
      }
    },
    [isVirtualized, lines.length]
  );

  const handleViewportKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (interactiveIndices.length === 0) return;

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();

        if (e.key === 'Home') {
          focusLineAtIndex(interactiveIndices[0]);
          return;
        }
        if (e.key === 'End') {
          focusLineAtIndex(interactiveIndices[interactiveIndices.length - 1]);
          return;
        }

        const currentPos = interactiveIndices.indexOf(focusedLineIdx);
        const safePos = currentPos >= 0 ? currentPos : 0;
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextPos = Math.min(
          interactiveIndices.length - 1,
          Math.max(0, safePos + delta)
        );
        focusLineAtIndex(interactiveIndices[nextPos]);
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        const activeLine = lines[focusedLineIdx];
        if (activeLine && activeLine.change !== 'removed') {
          e.preventDefault();
          e.stopPropagation();
          if (isPinpointPicking) {
            handlePinpointLine(activeLine.lineNumber);
          } else {
            onToggleLaserLine(activeLine.lineNumber);
          }
        }
      }
    },
    [
      interactiveIndices,
      focusedLineIdx,
      focusLineAtIndex,
      lines,
      isPinpointPicking,
      handlePinpointLine,
      onToggleLaserLine,
    ]
  );

  const handleRowElementChange = useCallback(
    (idx: number, isPointerLine: boolean, el: HTMLDivElement | null) => {
      const prevObserved = observedRowsRef.current.get(idx);
      if (prevObserved && prevObserved !== el) {
        rowObserverRef.current?.unobserve(prevObserved);
        observedRowsRef.current.delete(idx);
      }

      if (el) {
        lineNodesRef.current.set(idx, el);
        if (isVirtualized) {
          observedRowsRef.current.set(idx, el);
          rowObserverRef.current?.observe(el);
          const measured = el.getBoundingClientRect().height || el.offsetHeight;
          if (measured > 0) {
            const cached = measuredHeightsRef.current.get(idx);
            if (cached === undefined || Math.abs(cached - measured) >= 0.5) {
              measuredHeightsRef.current.set(idx, measured);
              scheduleHeightsFlush();
            }
          }
        }
      } else {
        lineNodesRef.current.delete(idx);
      }

      if (isPointerLine) {
        activeLineRef.current = el;
      }
    },
    [isVirtualized, scheduleHeightsFlush]
  );

  const handleRowFocus = useCallback((idx: number) => {
    setFocusedLineIdx(idx);
  }, []);

  const handleRowToggleLaser = useCallback(
    (idx: number, lineNumber: number) => {
      setFocusedLineIdx(idx);
      if (isPinpointPicking) {
        handlePinpointLine(lineNumber);
      } else {
        onToggleLaserLine(lineNumber);
      }
    },
    [isPinpointPicking, handlePinpointLine, onToggleLaserLine]
  );

  if (!step || !displayedFile) {
    return (
      <div className="h-full flex items-center justify-center p-10 text-[var(--cc-text-muted)] text-sm">
        No trace step or source file available for this slide.
      </div>
    );
  }

  const visibleLines = lines.slice(startIdx, endIdx);

  // Ensure at least one rendered interactive line has tabIndex=0 even if focusedLineIdx scrolled off-screen
  const effectiveFocusIdx =
    focusedLineIdx >= startIdx &&
    focusedLineIdx < endIdx &&
    lines[focusedLineIdx]?.change !== 'removed'
      ? focusedLineIdx
      : (interactiveIndices.find((idx) => idx >= startIdx && idx < endIdx) ?? defaultFocusIdx);

  const pinpointMissHint =
    pinpointState.active &&
    pinpointState.status === 'miss' &&
    pinpointState.pickedLine !== null
      ? formatPinpointDirectionHint(pinpointState.pickedLine, pinpointTargetLines)
      : null;

  return (
    <div
      className={
        isInspectorOpen
          ? 'min-h-full lg:h-full lg:min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_344px] divide-y lg:divide-y-0 lg:divide-x divide-[var(--cc-border-subtle)]'
          : 'min-h-full lg:h-full lg:min-h-0 grid grid-cols-1'
      }
    >
      {/* Left: Focus Lines Code Stage */}
      <section
        className={`flex flex-col min-h-[260px] ${
          isInspectorOpen ? 'max-h-[54dvh] lg:max-h-none' : 'flex-1'
        } lg:min-h-0 bg-[var(--cc-bg-code)] overflow-hidden`}
      >
        {/* Code Header Strip */}
        <div className="shrink-0 px-3 sm:px-4 py-2 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode2 className="w-4 h-4 text-[var(--cc-accent)] shrink-0" aria-hidden="true" />
            <FilePathLabel path={displayedFile.path} className="text-xs" />
            {isPinpointPicking ? (
              <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--cc-violet-soft)] border border-[var(--cc-violet-border)] text-[var(--cc-violet)] font-medium">
                <Crosshair className="w-3 h-3 shrink-0" aria-hidden="true" />
                Pinpoint active
              </span>
            ) : isCrossFilePinpoint && pinpointOutcomeLine !== null ? (
              <span className="shrink-0 text-[11px] font-mono text-[var(--cc-accent)] tabular-nums">
                L{pinpointOutcomeLine}
              </span>
            ) : (
              <span
                data-slide-line-range="true"
                className="shrink-0 text-[11px] font-mono text-[var(--cc-text-muted)] tabular-nums"
              >
                L{step.startLine}
                {step.endLine !== step.startLine ? `–${step.endLine}` : ''}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {(openRiskCount > 0 || handledRiskCount > 0 || anchoredQaCount > 0) && (
              <div className="flex items-center gap-2.5">
                {openRiskCount > 0 && (
                  <span
                    data-slide-open-risks={openRiskCount}
                    className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                      todoCount > 0 ? 'text-[var(--cc-danger)]' : 'text-[var(--cc-signal)]'
                    }`}
                  >
                    {todoCount > 0 ? (
                      <Flag className="w-3 h-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    )}
                    {todoCount > 0 && needsCheckCount > 0
                      ? `${openRiskCount} Open in file`
                      : todoCount > 0
                        ? `${todoCount} TODO in file`
                        : `${needsCheckCount} Check in file`}
                  </span>
                )}
                {handledRiskCount > 0 && (
                  <span
                    data-slide-handled-risks={handledRiskCount}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--cc-positive)]/85 font-medium"
                  >
                    <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                    {handledRiskCount} Handled in file
                  </span>
                )}
                {anchoredQaCount > 0 && (
                  <span
                    data-slide-qa-count={anchoredQaCount}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--cc-text-muted)] font-medium"
                  >
                    <HelpCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                    {anchoredQaCount} Q&amp;A
                  </span>
                )}
                <span
                  aria-hidden="true"
                  className="hidden sm:block w-px h-3.5 bg-[var(--cc-border-subtle)]"
                />
              </div>
            )}
            {!isPinpointPicking && !isCrossFilePinpoint && (
              laserLine !== null ? (
                <button
                  type="button"
                  onClick={onClearLaser}
                  title="Clear pinned line"
                  className="cc-touch-pill inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[var(--cc-accent)] hover:opacity-90 font-mono transition-colors"
                >
                  <Pin className="w-3 h-3 text-[var(--cc-accent)] shrink-0" aria-hidden="true" />
                  Pinned L{laserLine} ×
                </button>
              ) : (
                <span
                  data-pin-line-hint="true"
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--cc-text-muted)] font-sans"
                >
                  <Pin className="w-3 h-3 text-[var(--cc-text-muted)] shrink-0" aria-hidden="true" />
                  <span>Click any line to pin</span>
                </span>
              )
            )}
            <ClarityTooltip
              label={
                isInspectorOpen
                  ? 'Collapse step inspector to expand code full width'
                  : 'Show step inspector panel'
              }
            >
              <button
                type="button"
                onClick={handleToggleInspector}
                aria-pressed={isInspectorOpen}
                aria-label={isInspectorOpen ? 'Hide step inspector' : 'Show step inspector'}
                className={`cc-touch-pill inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border font-medium transition-colors ${
                  isInspectorOpen
                    ? 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                    : 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                }`}
              >
                {isInspectorOpen ? (
                  <PanelRightClose className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <PanelRightOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {isInspectorOpen ? 'Inspector' : 'Show Inspector'}
                </span>
              </button>
            </ClarityTooltip>
          </div>
        </div>

        {/* Missing Pinpoint Target File Notice Banner */}
        {missingPinpointFileNotice && (
          <div
            role="status"
            aria-live="polite"
            className="shrink-0 px-3 sm:px-4 py-1.5 border-b border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-xs text-[var(--cc-text-primary)] flex items-center justify-between gap-2"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Info className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0" aria-hidden="true" />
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

        {/* Slim Spoiler-Free Pinpoint Prompt Banner */}
        {pinpointState.active && step.checkPrompt && (
          <div
            role="status"
            aria-live="polite"
            data-pinpoint-banner="true"
            className="shrink-0 border-b border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] px-3 sm:px-4 py-2 space-y-1.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                <span className="inline-flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--cc-bg-surface)] border border-[var(--cc-violet-border)] text-[var(--cc-violet)] font-semibold shrink-0">
                  <Crosshair className="w-3 h-3 shrink-0" aria-hidden="true" />
                  Pinpoint
                </span>
                {isCrossFilePinpoint && (
                  <span
                    data-pinpoint-target-file={displayedFile.id}
                    className="inline-flex items-center gap-1 text-[11px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] shrink-0"
                  >
                    <FileCode2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                    Target file: {shortName(displayedFile.path)}
                  </span>
                )}
                <span className="text-[var(--cc-text-primary)] font-medium min-w-0">
                  {renderInlineMarkdown(step.checkPrompt.question)}
                </span>
                {pinpointMissHint && (
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] shrink-0">
                    {pinpointMissHint}
                  </span>
                )}
                {pinpointState.status === 'correct' && pinpointOutcomeLine !== null && (
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] shrink-0">
                    Pinpointed L{pinpointOutcomeLine}
                  </span>
                )}
                {pinpointState.status === 'revealed' && pinpointOutcomeLine !== null && (
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] shrink-0">
                    Revealed · L{pinpointOutcomeLine}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {step.checkPrompt.hint && (
                  <button
                    type="button"
                    onClick={() => setShowPinpointBannerHint((v) => !v)}
                    aria-expanded={showPinpointBannerHint}
                    className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                  >
                    <Lightbulb className="w-3 h-3 text-[var(--cc-signal)] shrink-0" />
                    {showPinpointBannerHint ? 'Hide hint' : 'Hint'}
                  </button>
                )}
                {isPinpointPicking && (
                  <button
                    type="button"
                    onClick={handleRevealPinpoint}
                    className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                  >
                    <Eye className="w-3 h-3 text-[var(--cc-accent)] shrink-0" />
                    Reveal
                  </button>
                )}
                {!isPinpointPicking && (
                  <button
                    type="button"
                    onClick={handleRetryPinpoint}
                    className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCancelPinpoint}
                  aria-label="Cancel pinpoint challenge"
                  className="cc-btn-ghost cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[var(--cc-text-secondary)]"
                >
                  <X className="w-3 h-3 shrink-0" />
                  {isPinpointPicking ? 'Cancel' : 'Done'}
                </button>
              </div>
            </div>
            {showPinpointBannerHint && step.checkPrompt.hint && (
              <div className="rounded-md border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-2.5 py-1 text-[11px] text-[var(--cc-text-secondary)] leading-relaxed">
                {renderInlineMarkdown(step.checkPrompt.hint)}
              </div>
            )}
          </div>
        )}

        {/* Interactive Code Lines with Focus Lines & Pin Line */}
        <ScrollFadeRow
          className="flex-1 min-h-0 flex flex-col"
          scrollerClassName="flex-1 min-h-0 overflow-auto font-mono text-[12px] sm:text-[13px] leading-[1.72] py-3"
          fadeFrom="from-[var(--cc-bg-code)]"
          hideLeftFade
          depsKey={`${displayedFile.id}:${step.id}`}
        >
          <div
            ref={codeContentRef}
            data-no-swipe="true"
            onKeyDown={handleViewportKeyDown}
            className="min-w-max"
          >
            {topSpacerPx > 0 && <div style={{ height: topSpacerPx }} aria-hidden="true" />}
            {visibleLines.map((line, offset) => {
              const idx = startIdx + offset;
              const isRemoved = line.change === 'removed';
              const isInActiveRange =
                !isPinpointPicking &&
                !isCrossFilePinpoint &&
                !isRemoved &&
                line.lineNumber >= step.startLine &&
                line.lineNumber <= step.endLine;
              const isPointerLine =
                !isPinpointPicking &&
                !isCrossFilePinpoint &&
                !isRemoved &&
                line.lineNumber === step.startLine;
              const isLaser =
                !isPinpointPicking &&
                !isCrossFilePinpoint &&
                !isRemoved &&
                laserLine === line.lineNumber;
              const isActiveFocusLine = !isRemoved && idx === effectiveFocusIdx;
              const annotation = !isRemoved ? inlineAnnotationMap.get(line.lineNumber) : undefined;
              const lineRisks = !isRemoved ? risksByLine.get(line.lineNumber) : undefined;
              const lineQas = !isRemoved ? qasByLine.get(line.lineNumber) : undefined;
              const isDimmed =
                !isPinpointPicking &&
                !isCrossFilePinpoint &&
                spotlightEnabled &&
                !isInActiveRange &&
                !isLaser &&
                !annotation &&
                !(lineRisks && lineRisks.length > 0) &&
                !(lineQas && lineQas.length > 0);

              let pinpointRowStatus: 'correct' | 'miss' | 'revealed' | undefined;
              let pinpointBadgeLabel: string | undefined;
              let pinpointFeedback: string | undefined;

              if (pinpointState.active && !isRemoved) {
                if (
                  pinpointState.status === 'correct' &&
                  (pinpointTargetSet.has(line.lineNumber) ||
                    pinpointState.pickedLine === line.lineNumber)
                ) {
                  pinpointRowStatus = 'correct';
                  if (pinpointOutcomeLine === line.lineNumber) {
                    pinpointBadgeLabel = `Pinpointed L${line.lineNumber}`;
                    pinpointFeedback = step.checkPrompt?.expectedAnswer;
                  }
                } else if (
                  pinpointState.status === 'miss' &&
                  pinpointState.pickedLine === line.lineNumber
                ) {
                  pinpointRowStatus = 'miss';
                  pinpointFeedback = formatPinpointDirectionHint(
                    line.lineNumber,
                    pinpointTargetLines
                  );
                } else if (
                  pinpointState.status === 'revealed' &&
                  pinpointTargetSet.has(line.lineNumber)
                ) {
                  pinpointRowStatus = 'revealed';
                  if (pinpointOutcomeLine === line.lineNumber) {
                    pinpointBadgeLabel = `Revealed · L${line.lineNumber}`;
                    pinpointFeedback = step.checkPrompt?.expectedAnswer;
                  }
                }
              }

              return (
                <TraceCodeRow
                  key={`${line.lineNumber}-${line.oldLineNumber ?? 'n'}-${idx}`}
                  idx={idx}
                  line={line}
                  language={displayedFile.language}
                  isInActiveRange={isInActiveRange}
                  isPointerLine={isPointerLine}
                  isLaser={isLaser}
                  isActiveFocusLine={isActiveFocusLine}
                  isDimmed={isDimmed}
                  isPinpointPicking={isPinpointPicking}
                  pinpointRowStatus={pinpointRowStatus}
                  pinpointBadgeLabel={pinpointBadgeLabel}
                  pinpointFeedback={pinpointFeedback}
                  annotation={annotation}
                  risks={lineRisks}
                  qas={lineQas}
                  onRowElementChange={handleRowElementChange}
                  onFocusLine={handleRowFocus}
                  onToggleLaserLine={handleRowToggleLaser}
                />
              );
            })}
            {bottomSpacerPx > 0 && <div style={{ height: bottomSpacerPx }} aria-hidden="true" />}
          </div>
        </ScrollFadeRow>
      </section>

      {/* Right: Narrative + Watch Variables + Call Stack + What-If Branches */}
      {isInspectorOpen && (
        <TraceStepInspector
          docId={doc.id}
          doc={doc}
          trace={trace}
          step={step}
          predictMode={predictMode}
          stepRevealed={stepRevealed}
          pinpointState={pinpointState}
          onStartPinpoint={hasPinpointCheck ? handleStartPinpoint : undefined}
          onRevealPinpoint={hasPinpointCheck ? handleRevealPinpoint : undefined}
          onRetryPinpoint={hasPinpointCheck ? handleRetryPinpoint : undefined}
          onCancelPinpoint={hasPinpointCheck ? handleCancelPinpoint : undefined}
          onRevealStep={onRevealStep}
          onJumpToRef={onJumpToRef}
          onPeekBranch={onPeekBranch}
        />
      )}
    </div>
  );
}
