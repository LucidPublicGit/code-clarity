import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import type { CodeFile } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { highlightLine } from '@/lib/highlight';
import { renderHighlightedTokens } from '@/lib/markdown';
import { getScrollBehavior } from '@/lib/motion';
import { useScrollEdges } from '../ScrollAffordance';
import { FlowEdgeLayer } from './FlowEdgeLayer';
import { getFileSnippetLines } from './flowTreeData';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  type FlowGraphLayout,
  type FlowSelection,
  type PositionedNode,
  type SelectedStepEntry,
} from './flowTypes';

export interface FlowGraphCanvasProps {
  canvasRef: RefObject<HTMLElement | null>;
  layout: FlowGraphLayout;
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  selected: FlowSelection;
  selectedEntry: SelectedStepEntry | null;
  onSelect: (selection: FlowSelection) => void;
  fileById: Map<string, CodeFile>;
  showInlineCode: boolean;
  traceFilter: string;
  inspectorOpen: boolean;
}

export function FlowGraphCanvas({
  canvasRef,
  layout,
  zoom,
  onZoomChange,
  selected,
  selectedEntry,
  onSelect,
  fileById,
  showInlineCode,
  traceFilter,
  inspectorOpen,
}: FlowGraphCanvasProps) {
  const [isPanning, setIsPanning] = useState(false);
  const [hoveredBranchId, setHoveredBranchId] = useState<string | null>(null);

  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const nodeButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });

  const canvasEdges = useScrollEdges(
    canvasRef,
    `graph:${traceFilter}:${zoom}:${showInlineCode}`
  );

  // Non-passive 2-finger pinch-to-zoom & Ctrl/Cmd+Wheel smooth cursor-anchored zoom
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchRef.current) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        if (pinchRef.current.dist > 10) {
          const ratio = dist / pinchRef.current.dist;
          const nextZoom = Math.min(
            MAX_ZOOM,
            Math.max(MIN_ZOOM, Number((pinchRef.current.startZoom * ratio).toFixed(3)))
          );
          onZoomChange(nextZoom);
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const prevZoom = zoomRef.current;
      const clampedDelta = Math.max(-50, Math.min(50, -e.deltaY));
      const factor = Math.exp(clampedDelta * 0.003);
      const nextZoom = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, Number((prevZoom * factor).toFixed(3)))
      );
      if (Math.abs(nextZoom - prevZoom) < 0.0005) return;

      const rect = el.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;
      const graphX = (el.scrollLeft + cursorX) / prevZoom;
      const graphY = (el.scrollTop + cursorY) / prevZoom;

      onZoomChange(nextZoom);
      requestAnimationFrame(() => {
        el.scrollLeft = Math.max(0, graphX * nextZoom - cursorX);
        el.scrollTop = Math.max(0, graphY * nextZoom - cursorY);
      });
    };

    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('wheel', onWheel);
    };
  }, [canvasRef, onZoomChange]);

  // Smoothly scroll the graph viewport to reveal/center the selected node whenever selection changes
  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      const el = canvasRef.current;
      if (!el) return;
      const targetNode = layoutRef.current.nodes.find(
        (n) => n.trace.id === selected.traceId && n.step.id === selected.stepId
      );
      if (!targetNode) return;

      const z = zoomRef.current;
      const nodeLeft = targetNode.x * z;
      const nodeRight = (targetNode.x + targetNode.w) * z;
      const nodeTop = targetNode.y * z;
      const nodeBottom = (targetNode.y + targetNode.h) * z;

      const margin = 32;
      const viewLeft = el.scrollLeft;
      const viewRight = viewLeft + el.clientWidth;
      const viewTop = el.scrollTop;
      const viewBottom = viewTop + el.clientHeight;

      const outsideX = nodeLeft < viewLeft + margin || nodeRight > viewRight - margin;
      const outsideY = nodeTop < viewTop + margin || nodeBottom > viewBottom - margin;

      if (!outsideX && !outsideY) return;

      const nextLeft = outsideX
        ? Math.max(0, (nodeLeft + nodeRight) / 2 - el.clientWidth / 2)
        : viewLeft;
      const nextTop = outsideY
        ? Math.max(0, (nodeTop + nodeBottom) / 2 - el.clientHeight / 2)
        : viewTop;

      if (typeof el.scrollTo === 'function') {
        el.scrollTo({
          left: nextLeft,
          top: nextTop,
          behavior: getScrollBehavior('smooth'),
        });
      } else {
        el.scrollLeft = nextLeft;
        el.scrollTop = nextTop;
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [canvasRef, selected.traceId, selected.stepId, traceFilter]);

  const handleJumpToBranchTarget = useCallback(
    (traceId: string, stepId: string) => {
      const targetKey = `${traceId}:${stepId}`;
      onSelect({ traceId, stepId });
      requestAnimationFrame(() => {
        nodeButtonRefs.current.get(targetKey)?.focus({ preventScroll: true });
      });
    },
    [onSelect]
  );

  const handleNodeKeyDown = useCallback(
    (e: KeyboardEvent<HTMLButtonElement>, node: PositionedNode) => {
      let targetTraceIndex = node.traceIndex;
      let targetStepIndex = node.stepIndex;

      switch (e.key) {
        case 'ArrowRight':
          targetStepIndex = Math.min(node.trace.steps.length - 1, node.stepIndex + 1);
          break;
        case 'ArrowLeft':
          targetStepIndex = Math.max(0, node.stepIndex - 1);
          break;
        case 'ArrowDown':
          targetTraceIndex = Math.min(layout.lanes.length - 1, node.traceIndex + 1);
          break;
        case 'ArrowUp':
          targetTraceIndex = Math.max(0, node.traceIndex - 1);
          break;
        case 'Home':
          targetStepIndex = 0;
          break;
        case 'End':
          targetStepIndex = node.trace.steps.length - 1;
          break;
        default:
          return;
      }

      e.preventDefault();
      e.stopPropagation();

      const targetLane = layout.lanes[targetTraceIndex];
      if (!targetLane || targetLane.trace.steps.length === 0) return;

      const clampedStepIndex = Math.min(targetStepIndex, targetLane.trace.steps.length - 1);
      const targetStep = targetLane.trace.steps[clampedStepIndex];
      if (!targetStep) return;
      if (targetLane.trace.id === node.trace.id && targetStep.id === node.step.id) return;

      onSelect({ traceId: targetLane.trace.id, stepId: targetStep.id });
      const targetKey = `${targetLane.trace.id}:${targetStep.id}`;
      nodeButtonRefs.current.get(targetKey)?.focus({ preventScroll: true });
    },
    [layout.lanes, onSelect]
  );

  const hasSelectedVisibleNode = layout.nodes.some(
    (n) => n.trace.id === selected.traceId && n.step.id === selected.stepId
  );

  // Cross-lane causality: trace backward from the selected step across incoming cross-lane branch forks
  const {
    causalOriginNodeKeys,
    causalUpstreamNodeKeys,
    causalBranchEdgeIds,
    causalSeqEdgeIds,
  } = useMemo(() => {
    const originNodeKeys = new Set<string>();
    const upstreamNodeKeys = new Set<string>();
    const branchEdgeIds = new Set<string>();
    const seqEdgeIds = new Set<string>();

    if (!selectedEntry) {
      return {
        causalOriginNodeKeys: originNodeKeys,
        causalUpstreamNodeKeys: upstreamNodeKeys,
        causalBranchEdgeIds: branchEdgeIds,
        causalSeqEdgeIds: seqEdgeIds,
      };
    }

    const visitedTraces = new Set<string>([selectedEntry.trace.id]);
    const queue: Array<{ traceId: string; maxStepIndex: number }> = [
      { traceId: selectedEntry.trace.id, maxStepIndex: selectedEntry.stepIndex },
    ];

    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const edge of layout.branchEdges) {
        if (edge.from.trace.id === edge.to.trace.id) continue;
        if (edge.to.trace.id !== current.traceId) continue;
        if (edge.to.stepIndex > current.maxStepIndex) continue;
        if (visitedTraces.has(edge.from.trace.id)) continue;

        branchEdgeIds.add(edge.id);
        const originKey = `${edge.from.trace.id}:${edge.from.step.id}`;
        originNodeKeys.add(originKey);

        for (
          let idx = 0;
          idx <= edge.from.stepIndex && idx < edge.from.trace.steps.length;
          idx += 1
        ) {
          upstreamNodeKeys.add(`${edge.from.trace.id}:${edge.from.trace.steps[idx].id}`);
        }
        for (const seq of layout.seqEdges) {
          if (
            seq.traceId === edge.from.trace.id &&
            seq.to.stepIndex <= edge.from.stepIndex
          ) {
            seqEdgeIds.add(seq.id);
          }
        }

        visitedTraces.add(edge.from.trace.id);
        queue.push({ traceId: edge.from.trace.id, maxStepIndex: edge.from.stepIndex });
      }
    }

    return {
      causalOriginNodeKeys: originNodeKeys,
      causalUpstreamNodeKeys: upstreamNodeKeys,
      causalBranchEdgeIds: branchEdgeIds,
      causalSeqEdgeIds: seqEdgeIds,
    };
  }, [layout.branchEdges, layout.seqEdges, selectedEntry]);

  const hoveredBranchEdge = useMemo(
    () =>
      hoveredBranchId
        ? layout.branchEdges.find((e) => e.id === hoveredBranchId) ?? null
        : null,
    [hoveredBranchId, layout.branchEdges]
  );
  const hoveredSourceKey = hoveredBranchEdge
    ? `${hoveredBranchEdge.from.trace.id}:${hoveredBranchEdge.from.step.id}`
    : null;
  const hoveredTargetKey = hoveredBranchEdge
    ? `${hoveredBranchEdge.to.trace.id}:${hoveredBranchEdge.to.step.id}`
    : null;

  const { hasAnyMutations, hasAnyBranches, hasAnyCausalOrigin } = useMemo(() => {
    let mutations = false;
    let branches = false;
    let causalOrigin = false;

    for (const node of layout.nodes) {
      const key = `${node.trace.id}:${node.step.id}`;
      const isSelectedNode =
        selected.traceId === node.trace.id && selected.stepId === node.step.id;
      if (!mutations && node.step.watches.some((w) => w.changed)) {
        mutations = true;
      }
      if (!causalOrigin && causalOriginNodeKeys.has(key) && !isSelectedNode) {
        causalOrigin = true;
      }
      if (
        !branches &&
        (node.step.branches?.length ?? 0) > 0 &&
        !causalOriginNodeKeys.has(key)
      ) {
        branches = true;
      }
    }

    return {
      hasAnyMutations: mutations,
      hasAnyBranches: branches,
      hasAnyCausalOrigin: causalOrigin,
    };
  }, [causalOriginNodeKeys, layout.nodes, selected.stepId, selected.traceId]);

  const showCanvasLegend = hasAnyMutations || hasAnyBranches || hasAnyCausalOrigin;

  return (
    <>
      <section
        ref={canvasRef}
        data-scroll-primary={!inspectorOpen ? 'true' : undefined}
        data-scroll-label="Flow Graph"
        style={{ touchAction: 'pan-x pan-y' }}
        onMouseDown={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest('button, a, input, select, [data-graph-interactive="true"]')) return;
          const el = canvasRef.current;
          if (!el) return;
          panStateRef.current = {
            active: true,
            startX: e.clientX,
            startY: e.clientY,
            scrollLeft: el.scrollLeft,
            scrollTop: el.scrollTop,
          };
          setIsPanning(true);
        }}
        onMouseMove={(e) => {
          if (!panStateRef.current.active || !canvasRef.current) return;
          canvasRef.current.scrollLeft =
            panStateRef.current.scrollLeft - (e.clientX - panStateRef.current.startX);
          canvasRef.current.scrollTop =
            panStateRef.current.scrollTop - (e.clientY - panStateRef.current.startY);
        }}
        onMouseUp={() => {
          panStateRef.current.active = false;
          setIsPanning(false);
        }}
        onMouseLeave={() => {
          panStateRef.current.active = false;
          setIsPanning(false);
        }}
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            pinchRef.current = { dist: Math.hypot(dx, dy), startZoom: zoom };
          }
        }}
        onTouchEnd={() => {
          pinchRef.current = null;
        }}
        onTouchCancel={() => {
          pinchRef.current = null;
        }}
        className={`flex-1 min-h-0 overflow-auto relative pb-16 lg:pb-6 lg:cc-overscroll-contain cc-dot-grid ${
          isPanning ? 'cursor-grabbing select-none' : 'cursor-grab'
        }`}
      >
        <div
          className="relative origin-top-left"
          style={{
            width: Math.round(layout.width * zoom),
            height: Math.round(layout.height * zoom),
          }}
        >
          <div
            className="relative origin-top-left"
            style={{
              width: layout.width,
              height: layout.height,
              transform: `scale(${zoom})`,
            }}
          >
            {/* Scenario Swimlane Backdrops */}
            {layout.lanes.map((lane, idx) => (
              <div
                key={lane.trace.id}
                style={{
                  left: 16,
                  top: lane.y,
                  width: lane.width,
                  height: lane.height,
                }}
                className={`absolute rounded-xl border ${
                  idx === 0
                    ? 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-rail)]/80'
                    : 'border-[var(--cc-violet-border)]/50 bg-[var(--cc-bg-rail)]/75'
                }`}
              >
                <div className="h-[42px] px-4 border-b border-[var(--cc-border-subtle)] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        idx === 0 ? 'bg-[var(--cc-accent)]' : 'bg-[var(--cc-violet)]'
                      }`}
                    />
                    <span className="font-display text-xs font-semibold tracking-[-0.01em] text-[var(--cc-text-primary)] truncate shrink-0 max-w-[260px]">
                      {lane.trace.title}
                    </span>
                    <span className="cc-meta-tag shrink-0">
                      {lane.trace.badge}
                    </span>
                    {lane.trace.description && (
                      <span
                        title={lane.trace.description}
                        className="text-[11px] text-[var(--cc-text-muted)] truncate min-w-0"
                      >
                        — {lane.trace.description}
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-mono text-[var(--cc-text-muted)] truncate hidden sm:inline shrink-0">
                    {lane.trace.steps.length} blocks · left → right
                  </span>
                </div>
              </div>
            ))}

            {/* SVG Edges Layer */}
            <FlowEdgeLayer
              layout={layout}
              selected={selected}
              selectedEntry={selectedEntry}
              onJumpToBranchTarget={handleJumpToBranchTarget}
              causalBranchEdgeIds={causalBranchEdgeIds}
              causalSeqEdgeIds={causalSeqEdgeIds}
              hoveredBranchId={hoveredBranchId}
              onHoverBranchChange={setHoveredBranchId}
            />

            {/* Interactive Code Block Nodes */}
            {layout.nodes.map((node, nodeIdx) => {
              const nodeKey = `${node.trace.id}:${node.step.id}`;
              const isSelected =
                selected.traceId === node.trace.id && selected.stepId === node.step.id;
              const isTabStop = isSelected || (!hasSelectedVisibleNode && nodeIdx === 0);
              const isUpstream =
                selectedEntry &&
                selectedEntry.trace.id === node.trace.id &&
                node.stepIndex < selectedEntry.stepIndex;
              const isCausalOrigin = causalOriginNodeKeys.has(nodeKey);
              const isCausalUpstream = causalUpstreamNodeKeys.has(nodeKey);
              const hoveredEndpointRole =
                nodeKey === hoveredSourceKey
                  ? 'source'
                  : nodeKey === hoveredTargetKey
                    ? 'target'
                    : undefined;
              const file = fileById.get(node.step.fileId);
              const previewLines = showInlineCode
                ? getFileSnippetLines(file, node.step.startLine, node.step.endLine, 3)
                : [];
              const mutatedCount = node.step.watches.filter((w) => w.changed).length;
              const leafFn = node.step.callStack[0]?.fn ?? node.step.title;

              return (
                <button
                  key={`${node.trace.id}-${node.step.id}`}
                  ref={(el) => {
                    if (el) nodeButtonRefs.current.set(nodeKey, el);
                    else nodeButtonRefs.current.delete(nodeKey);
                  }}
                  type="button"
                  tabIndex={isTabStop ? 0 : -1}
                  aria-current={isSelected ? 'step' : undefined}
                  aria-pressed={isSelected}
                  data-causal-origin={isCausalOrigin ? 'true' : undefined}
                  data-causal-upstream={isCausalUpstream ? 'true' : undefined}
                  data-branch-endpoint={hoveredEndpointRole}
                  aria-label={`Step ${node.stepIndex + 1} of ${node.trace.steps.length}: ${node.step.title} in ${node.trace.title}`}
                  onClick={() =>
                    onSelect({ traceId: node.trace.id, stepId: node.step.id })
                  }
                  onKeyDown={(e) => handleNodeKeyDown(e, node)}
                  style={{
                    left: node.x,
                    top: node.y,
                    width: node.w,
                    height: node.h,
                  }}
                  className={`absolute z-[3] text-left rounded-xl border p-3.5 flex flex-col justify-between transition-colors ${
                    isSelected
                      ? 'border-[var(--cc-accent)] bg-[var(--cc-bg-elevated)] ring-2 ring-[var(--cc-accent)]/35'
                      : hoveredEndpointRole
                        ? 'border-[var(--cc-violet)] bg-[var(--cc-bg-elevated)] ring-2 ring-[var(--cc-violet)]/35'
                        : isCausalOrigin
                          ? 'border-[var(--cc-signal)] bg-[var(--cc-bg-elevated)] ring-1 ring-[var(--cc-signal)]/40'
                          : isCausalUpstream
                            ? 'border-[var(--cc-accent-border)] bg-[var(--cc-bg-surface)] hover:border-[var(--cc-accent)]'
                            : isUpstream
                              ? 'border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface)] hover:border-[var(--cc-accent-border)]'
                              : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] hover:border-[var(--cc-border-strong)] hover:bg-[var(--cc-bg-elevated)]/60'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center justify-between gap-1.5 text-[11px]">
                      <span className="font-mono font-semibold text-[var(--cc-signal)] truncate">
                        {node.stepIndex + 1}. {node.step.phase}
                      </span>
                      <span className="font-mono text-[var(--cc-text-muted)] shrink-0 tabular-nums">
                        L{node.step.startLine}–{node.step.endLine}
                      </span>
                    </div>
                    <div className="font-display text-xs font-semibold tracking-[-0.01em] text-[var(--cc-text-primary)] line-clamp-1">
                      {node.step.title}
                    </div>
                    <div
                      className="text-[11px] font-mono text-[var(--cc-accent)] truncate"
                      title={leafFn}
                    >
                      {leafFn}
                    </div>
                  </div>

                  {showInlineCode && previewLines.length > 0 && (
                    <div className="my-1.5 rounded-md bg-[var(--cc-bg-code)] px-2 py-1.5 font-mono text-[10.5px] leading-[1.45] overflow-hidden">
                      {previewLines.map((l, idx) => (
                        <div
                          key={`${l.change}-${l.oldLineNumber ?? 'n'}-${l.lineNumber}-${idx}`}
                          className="truncate text-[var(--cc-text-secondary)]"
                        >
                          <span>
                            {renderHighlightedTokens(
                              highlightLine(l.text.trim(), file?.language ?? 'plaintext'),
                              `flow-node-${nodeKey}-${idx}`
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className="font-mono text-[var(--cc-text-muted)] truncate"
                      title={file ? file.path : node.step.fileId}
                    >
                      {file ? shortName(file.path) : node.step.fileId}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {mutatedCount > 0 && (
                        <span
                          title={`${mutatedCount} ${mutatedCount === 1 ? 'variable' : 'variables'} changed in this step`}
                          aria-label={`${mutatedCount} ${mutatedCount === 1 ? 'variable' : 'variables'} changed in this step`}
                          className="px-1.5 py-0.5 rounded bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[var(--cc-positive)] font-mono text-[10px] leading-none"
                        >
                          {mutatedCount} {mutatedCount === 1 ? 'var' : 'vars'} changed
                        </span>
                      )}
                      {isCausalOrigin && !isSelected && (
                        <span
                          title="Upstream branch source leading to the selected step"
                          aria-label="Upstream branch source leading to the selected step"
                          className="px-1.5 py-0.5 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-mono text-[10px] font-semibold leading-none"
                        >
                          branch source
                        </span>
                      )}
                      {(node.step.branches?.length ?? 0) > 0 && !isCausalOrigin && (
                        <span
                          title={`${node.step.branches!.length} conditional ${node.step.branches!.length === 1 ? 'branch' : 'branches'} from this step`}
                          aria-label={`${node.step.branches!.length} conditional ${node.step.branches!.length === 1 ? 'branch' : 'branches'} from this step`}
                          className="px-1.5 py-0.5 rounded bg-[var(--cc-violet-soft)] border border-[var(--cc-violet-border)] text-[var(--cc-violet)] font-mono text-[10px] leading-none"
                        >
                          branches
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Compact muted canvas legend (only when badges are present) */}
      {showCanvasLegend && (
        <div
          aria-label="Flow node badge legend"
          className="pointer-events-none hidden sm:flex items-center gap-2.5 absolute bottom-3 right-3 z-10 px-2.5 py-1 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]/90 backdrop-blur-sm text-[10.5px] text-[var(--cc-text-muted)]"
        >
          {hasAnyMutations && (
            <span className="inline-flex items-center gap-1">
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-sm bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)]"
              />
              <span>vars changed = state updated</span>
            </span>
          )}
          {hasAnyCausalOrigin && (
            <span className="inline-flex items-center gap-1">
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-sm bg-[var(--cc-signal-soft)] border border-[var(--cc-signal)]"
              />
              <span>branch source = upstream trigger</span>
            </span>
          )}
          {hasAnyBranches && (
            <span className="inline-flex items-center gap-1">
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-sm bg-[var(--cc-violet-soft)] border border-[var(--cc-violet-border)]"
              />
              <span>branches = alternate path</span>
            </span>
          )}
        </div>
      )}

      {/* Subtle scroll edge fades on canvas */}
      {canvasEdges.canRight && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--cc-bg-canvas)] to-transparent z-10"
        />
      )}
      {canvasEdges.canDown && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[var(--cc-bg-canvas)] to-transparent z-10"
        />
      )}
    </>
  );
}
