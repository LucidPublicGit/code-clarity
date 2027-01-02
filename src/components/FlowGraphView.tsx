import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { BugPlay, GitFork, Sparkles } from 'lucide-react';
import { getScrollBehavior } from '@/lib/motion';
import { useReadingDepth } from '@/lib/readingDepth';
import { FlowGraphCanvas } from './flow/FlowGraphCanvas';
import { FlowInspector } from './flow/FlowInspector';
import { FlowSplitter } from './flow/FlowSplitter';
import { FlowToolbar } from './flow/FlowToolbar';
import { FlowTreeView } from './flow/FlowTreeView';
import { computeFlowGraphLayout } from './flow/flowLayout';
import {
  FLOW_LAYOUT_PREFS_STORAGE_KEY,
  clampBottomHeightPct,
  clampRightWidthPx,
  loadFlowLayoutPrefs,
  saveFlowLayoutPrefs,
  type FlowLayoutPrefs,
} from './flow/flowLayoutPrefs';
import { buildCallStackTree, collectExpandableTreeKeys } from './flow/flowTreeData';
import {
  DEFAULT_BOTTOM_HEIGHT_PCT,
  DEFAULT_RIGHT_WIDTH_PX,
  MAX_BOTTOM_HEIGHT_PCT,
  MAX_RIGHT_WIDTH_PX,
  MAX_ZOOM,
  MIN_BOTTOM_HEIGHT_PCT,
  MIN_RIGHT_WIDTH_PX,
  MIN_ZOOM,
  type FlowCodeContextMode,
  type FlowGraphViewProps,
  type FlowInspectorDock,
  type FlowSelection,
  type FlowViewMode,
  type SelectedStepEntry,
} from './flow/flowTypes';
import { useIsDesktop } from './shell/useIsDesktop';

export type { FlowGraphViewProps };

const MIN_CANVAS_WIDTH_PX = 320;
const SKIM_DEFAULT_BOTTOM_HEIGHT_PCT = 32;
const OVERLAY_DIALOG_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [data-cc-nested-lightbox="true"]';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable ||
    Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
  );
}

function hasOpenOverlayDialog(): boolean {
  if (typeof document === 'undefined') return false;
  const overlays = document.querySelectorAll(OVERLAY_DIALOG_SELECTOR);
  for (const el of overlays) {
    if (el instanceof HTMLElement && el.hidden) continue;
    if (el.getAttribute('aria-hidden') === 'true') continue;
    return true;
  }
  return false;
}

function hasSavedBottomHeightPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(FLOW_LAYOUT_PREFS_STORAGE_KEY);
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      typeof (parsed as Record<string, unknown>).bottomHeightPct === 'number' &&
      Number.isFinite((parsed as Record<string, unknown>).bottomHeightPct)
    );
  } catch {
    return false;
  }
}

export function FlowGraphView({
  doc,
  activeTraceId,
  activeStepIndex,
  onJumpToDebugger,
  onJumpToConcept,
  onAskAboutBlock,
  onOpenDebugger,
  onAutoDraft,
}: FlowGraphViewProps) {
  const isDesktop = useIsDesktop();
  const [readingDepth] = useReadingDepth();
  const isSkim = readingDepth === 'skim';
  const rawPanelId = useId();
  const inspectorPanelId = `flow-inspector-${rawPanelId.replace(/:/g, '')}`;

  const [viewMode, setViewMode] = useState<FlowViewMode>('graph');
  const [traceFilter, setTraceFilter] = useState<string>('all');
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [showInlineCode, setShowInlineCode] = useState<boolean>(() =>
    readingDepth === 'skim'
      ? false
      : typeof window !== 'undefined'
        ? window.innerWidth < 1024
        : false
  );
  const [layoutPrefs, setLayoutPrefs] = useState<FlowLayoutPrefs>(() => loadFlowLayoutPrefs());
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [zoom, setZoom] = useState<number>(1);
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(() => new Set());
  const canvasRef = useRef<HTMLElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomPctRemainderRef = useRef<number>(0);
  const hasCustomBottomHeightRef = useRef<boolean>(hasSavedBottomHeightPref());
  const hasUserMutatedLayoutRef = useRef<boolean>(false);
  const prevReadingDepthRef = useRef(readingDepth);

  useEffect(() => {
    if (prevReadingDepthRef.current !== readingDepth) {
      prevReadingDepthRef.current = readingDepth;
      if (readingDepth === 'skim') {
        setShowInlineCode(false);
      }
    }
  }, [readingDepth]);

  useEffect(() => {
    if (!hasUserMutatedLayoutRef.current) return;
    saveFlowLayoutPrefs(layoutPrefs, {
      includeBottomHeight: hasCustomBottomHeightRef.current,
    });
  }, [layoutPrefs]);

  const hasTraces = doc.traces.length > 0;

  useEffect(() => {
    const el = splitContainerRef.current;
    if (!el) return;

    const updateWidth = () => {
      setContainerWidth(el.clientWidth);
    };
    updateWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (entry) {
          setContainerWidth(Math.round(entry.contentRect.width));
        } else {
          updateWidth();
        }
      });
      observer.observe(el);
      return () => observer.disconnect();
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }
    return undefined;
  }, [hasTraces]);

  const maxAllowedRightWidthPx = useMemo(() => {
    if (containerWidth <= 0) return MAX_RIGHT_WIDTH_PX;
    return Math.max(
      MIN_RIGHT_WIDTH_PX,
      Math.min(MAX_RIGHT_WIDTH_PX, containerWidth - MIN_CANVAS_WIDTH_PX)
    );
  }, [containerWidth]);

  const defaultBottomHeightPct = isSkim
    ? SKIM_DEFAULT_BOTTOM_HEIGHT_PCT
    : DEFAULT_BOTTOM_HEIGHT_PCT;
  const bottomHeightPct = hasCustomBottomHeightRef.current
    ? clampBottomHeightPct(layoutPrefs.bottomHeightPct)
    : defaultBottomHeightPct;
  const effectiveRightWidthPx = clampRightWidthPx(
    layoutPrefs.rightWidthPx,
    maxAllowedRightWidthPx
  );

  // Keep selected node synced with the active debugger trace/step on mount or trace change
  const [selected, setSelected] = useState<FlowSelection>(() => {
    const t = doc.traces.find((tr) => tr.id === activeTraceId) ?? doc.traces[0];
    const s = t?.steps[activeStepIndex] ?? t?.steps[0];
    return { traceId: t?.id ?? '', stepId: s?.id ?? '' };
  });

  useEffect(() => {
    const t = doc.traces.find((tr) => tr.id === activeTraceId) ?? doc.traces[0];
    const s = t?.steps[activeStepIndex] ?? t?.steps[0];
    if (t && s) {
      setSelected({ traceId: t.id, stepId: s.id });
    }
  }, [doc.id, activeTraceId, activeStepIndex, doc.traces]);

  const fileById = useMemo(() => new Map(doc.files.map((f) => [f.id, f])), [doc.files]);

  const visibleTraces = useMemo(() => {
    if (traceFilter === 'all') return doc.traces;
    return doc.traces.filter((t) => t.id === traceFilter);
  }, [doc.traces, traceFilter]);

  const layout = useMemo(
    () => computeFlowGraphLayout(visibleTraces, showInlineCode),
    [visibleTraces, showInlineCode]
  );

  const callTree = useMemo(() => buildCallStackTree(visibleTraces), [visibleTraces]);
  const allExpandableTreeKeys = useMemo(() => collectExpandableTreeKeys(callTree), [callTree]);

  const selectedEntry = useMemo<SelectedStepEntry | null>(() => {
    for (const trace of doc.traces) {
      if (trace.id === selected.traceId) {
        const idx = trace.steps.findIndex((s) => s.id === selected.stepId);
        if (idx !== -1) return { trace, step: trace.steps[idx], stepIndex: idx };
      }
    }
    const fallbackTrace = doc.traces[0];
    const fallbackStep = fallbackTrace?.steps[0];
    return fallbackTrace && fallbackStep
      ? { trace: fallbackTrace, step: fallbackStep, stepIndex: 0 }
      : null;
  }, [doc.traces, selected]);

  const selectedFile = selectedEntry ? fileById.get(selectedEntry.step.fileId) : undefined;

  const canPrevStep = Boolean(selectedEntry && selectedEntry.stepIndex > 0);
  const canNextStep = Boolean(
    selectedEntry && selectedEntry.stepIndex < selectedEntry.trace.steps.length - 1
  );

  const handlePrevStep = useCallback(() => {
    if (!selectedEntry || selectedEntry.stepIndex <= 0) return;
    const prevStep = selectedEntry.trace.steps[selectedEntry.stepIndex - 1];
    if (prevStep) {
      setSelected({ traceId: selectedEntry.trace.id, stepId: prevStep.id });
    }
  }, [selectedEntry]);

  const handleNextStep = useCallback(() => {
    if (!selectedEntry || selectedEntry.stepIndex >= selectedEntry.trace.steps.length - 1) return;
    const nextStep = selectedEntry.trace.steps[selectedEntry.stepIndex + 1];
    if (nextStep) {
      setSelected({ traceId: selectedEntry.trace.id, stepId: nextStep.id });
    }
  }, [selectedEntry]);

  const handleInspectorDockChange = useCallback((dock: FlowInspectorDock) => {
    setInspectorOpen(true);
    hasUserMutatedLayoutRef.current = true;
    setLayoutPrefs((prev) => ({ ...prev, dock }));
  }, []);

  const handleSetBottomHeightPct = useCallback((nextPct: number) => {
    bottomPctRemainderRef.current = 0;
    hasCustomBottomHeightRef.current = true;
    hasUserMutatedLayoutRef.current = true;
    setLayoutPrefs((prev) => ({
      ...prev,
      bottomHeightPct: clampBottomHeightPct(nextPct),
    }));
  }, []);

  const handleResizeBottomByDelta = useCallback(
    (deltaPx: number) => {
      const containerHeight = splitContainerRef.current?.clientHeight || 600;
      const rawDeltaPct = (deltaPx / containerHeight) * 100 + bottomPctRemainderRef.current;
      const wholeDeltaPct = Math.trunc(rawDeltaPct);
      bottomPctRemainderRef.current = rawDeltaPct - wholeDeltaPct;
      if (wholeDeltaPct === 0) return;
      hasUserMutatedLayoutRef.current = true;
      setLayoutPrefs((prev) => {
        const basePct = hasCustomBottomHeightRef.current
          ? prev.bottomHeightPct
          : defaultBottomHeightPct;
        hasCustomBottomHeightRef.current = true;
        return {
          ...prev,
          bottomHeightPct: clampBottomHeightPct(basePct + wholeDeltaPct),
        };
      });
    },
    [defaultBottomHeightPct]
  );

  const handleSetRightWidthPx = useCallback(
    (nextPx: number) => {
      hasUserMutatedLayoutRef.current = true;
      setLayoutPrefs((prev) => ({
        ...prev,
        rightWidthPx: clampRightWidthPx(nextPx, maxAllowedRightWidthPx),
      }));
    },
    [maxAllowedRightWidthPx]
  );

  const handleResizeRightByDelta = useCallback(
    (deltaPx: number) => {
      hasUserMutatedLayoutRef.current = true;
      setLayoutPrefs((prev) => {
        const currentVisible = Math.min(prev.rightWidthPx, maxAllowedRightWidthPx);
        return {
          ...prev,
          rightWidthPx: clampRightWidthPx(currentVisible + deltaPx, maxAllowedRightWidthPx),
        };
      });
    },
    [maxAllowedRightWidthPx]
  );

  const handleChangeContextMode = useCallback((contextMode: FlowCodeContextMode) => {
    hasUserMutatedLayoutRef.current = true;
    setLayoutPrefs((prev) => ({ ...prev, contextMode }));
  }, []);

  const handleToggleWrapLines = useCallback(() => {
    hasUserMutatedLayoutRef.current = true;
    setLayoutPrefs((prev) => ({ ...prev, wrapLines: !prev.wrapLines }));
  }, []);

  const handleCloseInspector = useCallback(() => {
    setInspectorOpen(false);
  }, []);

  const scrollCanvasToSelected = useCallback(
    (targetZoom: number, immediate = false): boolean => {
      const el = canvasRef.current;
      if (!el) return false;
      const targetNode = layout.nodes.find(
        (n) => n.trace.id === selected.traceId && n.step.id === selected.stepId
      );
      if (!targetNode) return false;

      const centerX = (targetNode.x + targetNode.w / 2) * targetZoom;
      const centerY = (targetNode.y + targetNode.h / 2) * targetZoom;
      const nextLeft = Math.max(0, Math.round(centerX - el.clientWidth / 2));
      const nextTop = Math.max(0, Math.round(centerY - el.clientHeight / 2));

      if (immediate) {
        el.scrollLeft = nextLeft;
        el.scrollTop = nextTop;
      } else if (typeof el.scrollTo === 'function') {
        el.scrollTo({
          left: nextLeft,
          top: nextTop,
          behavior: getScrollBehavior('smooth'),
        });
      } else {
        el.scrollLeft = nextLeft;
        el.scrollTop = nextTop;
      }
      return true;
    },
    [layout.nodes, selected.stepId, selected.traceId]
  );

  const handleCenterSelectedStep = useCallback(() => {
    scrollCanvasToSelected(zoom, false);
  }, [scrollCanvasToSelected, zoom]);

  const handleFitToView = useCallback(() => {
    const el = canvasRef.current;
    if (!el || layout.width <= 0 || layout.height <= 0) return;
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    const fitScale = Math.min((vw - 48) / layout.width, (vh - 48) / layout.height, 1);
    const clamped = Math.min(1, Math.max(MIN_ZOOM, Number(fitScale.toFixed(2))));
    setZoom(clamped);

    const applyScroll = () => {
      const currentEl = canvasRef.current;
      if (!currentEl) return;
      if (fitScale <= MIN_ZOOM && scrollCanvasToSelected(clamped, true)) {
        return;
      }
      currentEl.scrollLeft = 0;
      currentEl.scrollTop = 0;
    };

    applyScroll();
    requestAnimationFrame(applyScroll);
  }, [layout.height, layout.width, scrollCanvasToSelected]);

  const handleZoomOut = useCallback(() => {
    setZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.15).toFixed(2))));
  }, []);

  const handleZoomIn = useCallback(() => {
    setZoom((z) => Math.min(MAX_ZOOM, Number((z + 0.15).toFixed(2))));
  }, []);

  const handleZoomReset = useCallback(() => {
    setZoom(1);
  }, []);

  useEffect(() => {
    if (!hasTraces || viewMode !== 'graph' || typeof window === 'undefined') {
      return;
    }

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (
        isEditableElement(e.target) ||
        isEditableElement(document.activeElement) ||
        hasOpenOverlayDialog()
      ) {
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        e.stopPropagation();
        handleZoomIn();
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        e.stopPropagation();
        handleZoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        e.stopPropagation();
        handleZoomReset();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        e.stopPropagation();
        handleFitToView();
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        e.stopPropagation();
        handleCenterSelectedStep();
      }
    };

    window.addEventListener('keydown', handleWindowKeyDown);
    return () => window.removeEventListener('keydown', handleWindowKeyDown);
  }, [
    handleCenterSelectedStep,
    handleFitToView,
    handleZoomIn,
    handleZoomOut,
    handleZoomReset,
    hasTraces,
    viewMode,
  ]);

  const handleToggleCollapse = useCallback((key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const handleSetCollapsed = useCallback((key: string, collapsed: boolean) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (collapsed) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const handleExpandAllTree = useCallback(() => {
    setCollapsedKeys(new Set());
  }, []);

  const handleCollapseAllTree = useCallback(() => {
    setCollapsedKeys(new Set(allExpandableTreeKeys));
  }, [allExpandableTreeKeys]);

  const handleSelectBranchTarget = useCallback((traceId: string, stepId: string) => {
    setTraceFilter('all');
    setSelected({ traceId, stepId });
  }, []);

  const handleSelectStep = useCallback((traceId: string, stepId: string) => {
    setTraceFilter((current) =>
      current === 'all' || current === traceId ? current : 'all'
    );
    setSelected({ traceId, stepId });
  }, []);

  const handleTraceFilterChange = useCallback(
    (nextFilter: string) => {
      setTraceFilter(nextFilter);
      if (nextFilter !== 'all' && selected.traceId !== nextFilter) {
        const targetTrace = doc.traces.find((t) => t.id === nextFilter);
        const firstStep = targetTrace?.steps[0];
        if (targetTrace && firstStep) {
          setSelected({ traceId: targetTrace.id, stepId: firstStep.id });
        }
      }
    },
    [doc.traces, selected.traceId]
  );

  if (doc.traces.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-8 text-center cc-ambient-canvas">
        <div className="max-w-md space-y-4">
          <div className="w-11 h-11 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] flex items-center justify-center mx-auto">
            <GitFork className="w-5 h-5 text-[var(--cc-text-muted)]" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--cc-text-primary)]">
              No execution traces yet
            </h2>
            <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
              Execution traces map how this change runs step by step across files.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {onAutoDraft && (
              <button
                type="button"
                onClick={onAutoDraft}
                className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Auto-Draft Starter Trace</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => (onOpenDebugger ? onOpenDebugger() : onJumpToDebugger('', 0))}
              className={`${
                onAutoDraft ? 'cc-btn-secondary' : 'cc-btn-primary'
              } cc-touch-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-xs`}
            >
              <BugPlay className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Open Debugger</span>
            </button>
          </div>
          {onAutoDraft && (
            <p className="text-[11px] text-[var(--cc-text-muted)]">
              Instant local starter trace — no AI required.
            </p>
          )}
        </div>
      </div>
    );
  }

  const isBottomDock = layoutPrefs.dock === 'bottom';

  return (
    <div className="h-full flex flex-col bg-[var(--cc-bg-canvas)] overflow-hidden">
      <FlowToolbar
        traces={doc.traces}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        traceFilter={traceFilter}
        onTraceFilterChange={handleTraceFilterChange}
        showInlineCode={showInlineCode}
        onToggleInlineCode={() => setShowInlineCode((v) => !v)}
        zoom={zoom}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onZoomReset={handleZoomReset}
        onFitToView={handleFitToView}
        canExpandAllTree={collapsedKeys.size > 0}
        canCollapseAllTree={
          allExpandableTreeKeys.length > 0 &&
          !allExpandableTreeKeys.every((k) => collapsedKeys.has(k))
        }
        onExpandAllTree={handleExpandAllTree}
        onCollapseAllTree={handleCollapseAllTree}
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
        inspectorDock={layoutPrefs.dock}
        onInspectorDockChange={handleInspectorDockChange}
      />

      {/* Main Split: Graph/Tree Canvas + Resizable Code Workbench (single-pane toggle on < lg; Bottom or Right split on lg+) */}
      <div
        ref={splitContainerRef}
        className={`flex-1 min-h-0 flex overflow-hidden relative ${
          isBottomDock ? 'flex-col lg:flex-col' : 'flex-col lg:flex-row'
        }`}
      >
        {/* Graph / Call Tree Canvas */}
        <div
          className={`${
            inspectorOpen ? 'hidden lg:flex' : 'flex'
          } flex-1 min-h-0 min-w-0 flex-col relative overflow-hidden`}
        >
          {viewMode === 'graph' ? (
            <FlowGraphCanvas
              canvasRef={canvasRef}
              layout={layout}
              zoom={zoom}
              onZoomChange={setZoom}
              selected={selected}
              selectedEntry={selectedEntry}
              onSelect={setSelected}
              fileById={fileById}
              showInlineCode={showInlineCode}
              traceFilter={traceFilter}
              inspectorOpen={inspectorOpen}
            />
          ) : (
            <FlowTreeView
              callTree={callTree}
              collapsedKeys={collapsedKeys}
              onToggleCollapse={handleToggleCollapse}
              onSetCollapsed={handleSetCollapsed}
              selected={selected}
              onSelect={setSelected}
              traceFilter={traceFilter}
              inspectorOpen={inspectorOpen}
            />
          )}

          {/* Compact mobile quick-inspect bar when a node is selected and inspector is collapsed */}
          {selectedEntry && !inspectorOpen && (
            <button
              type="button"
              onClick={() => setInspectorOpen(true)}
              className="lg:hidden shrink-0 border-t border-[var(--cc-border-default)] bg-[var(--cc-bg-shell)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--cc-bg-surface)] transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[10.5px] font-mono uppercase text-[var(--cc-signal)]">
                  Step {selectedEntry.stepIndex + 1} · {selectedEntry.step.phase}
                </div>
                <div className="text-xs font-semibold text-[var(--cc-text-primary)] truncate">
                  {selectedEntry.step.title}
                </div>
              </div>
              <span className="shrink-0 text-xs font-medium text-[var(--cc-accent)]">
                Inspect →
              </span>
            </button>
          )}
        </div>

        {/* Resizable Splitter + Flow Code Workbench */}
        {inspectorOpen && (
          <>
            {isBottomDock ? (
              <FlowSplitter
                orientation="horizontal"
                value={bottomHeightPct}
                min={MIN_BOTTOM_HEIGHT_PCT}
                max={MAX_BOTTOM_HEIGHT_PCT}
                defaultValue={defaultBottomHeightPct}
                controlsId={inspectorPanelId}
                ariaLabel="Resize flow inspector panel"
                valueText={`${Math.round(bottomHeightPct)}% height`}
                onChange={handleSetBottomHeightPct}
                onResizeByDelta={handleResizeBottomByDelta}
                className="hidden lg:flex"
              />
            ) : (
              <FlowSplitter
                orientation="vertical"
                value={effectiveRightWidthPx}
                min={MIN_RIGHT_WIDTH_PX}
                max={maxAllowedRightWidthPx}
                defaultValue={DEFAULT_RIGHT_WIDTH_PX}
                controlsId={inspectorPanelId}
                ariaLabel="Resize flow inspector panel"
                valueText={`${Math.round(effectiveRightWidthPx)} pixels wide`}
                onChange={handleSetRightWidthPx}
                onResizeByDelta={handleResizeRightByDelta}
                className="hidden lg:flex"
              />
            )}

            <div
              id={inspectorPanelId}
              style={
                isDesktop
                  ? isBottomDock
                    ? { height: `${bottomHeightPct}%` }
                    : { width: `${effectiveRightWidthPx}px` }
                  : undefined
              }
              className="flex-1 lg:flex-none min-h-0 min-w-0 lg:shrink-0 flex flex-col overflow-hidden bg-[var(--cc-bg-shell)] border-t border-[var(--cc-border-default)] lg:border-t-0"
            >
              <FlowInspector
                doc={doc}
                selectedEntry={selectedEntry}
                selectedFile={selectedFile}
                viewMode={viewMode}
                dock={layoutPrefs.dock}
                contextMode={layoutPrefs.contextMode}
                onChangeContextMode={handleChangeContextMode}
                wrapLines={layoutPrefs.wrapLines}
                onToggleWrapLines={handleToggleWrapLines}
                canPrevStep={canPrevStep}
                canNextStep={canNextStep}
                onPrevStep={handlePrevStep}
                onNextStep={handleNextStep}
                onCloseInspector={handleCloseInspector}
                onSelectStep={handleSelectStep}
                onSelectBranchTarget={handleSelectBranchTarget}
                onJumpToDebugger={onJumpToDebugger}
                onJumpToConcept={onJumpToConcept}
                onAskAboutBlock={onAskAboutBlock}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
