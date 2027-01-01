import { useId, useState } from 'react';
import type {
  FlowGraphLayout,
  FlowSelection,
  SelectedStepEntry,
} from './flowTypes';

export interface FlowEdgeLayerProps {
  layout: FlowGraphLayout;
  selected: FlowSelection;
  selectedEntry: SelectedStepEntry | null;
  onJumpToBranchTarget: (traceId: string, stepId: string) => void;
  causalBranchEdgeIds?: ReadonlySet<string>;
  causalSeqEdgeIds?: ReadonlySet<string>;
  hoveredBranchId?: string | null;
  onHoverBranchChange?: (edgeId: string | null) => void;
}

export function FlowEdgeLayer({
  layout,
  selected,
  selectedEntry,
  onJumpToBranchTarget,
  causalBranchEdgeIds,
  causalSeqEdgeIds,
  hoveredBranchId: controlledHoveredBranchId,
  onHoverBranchChange,
}: FlowEdgeLayerProps) {
  const markerUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [localHoveredBranchId, setLocalHoveredBranchId] = useState<string | null>(null);
  const [focusedBranchId, setFocusedBranchId] = useState<string | null>(null);

  const activeHoveredBranchId =
    controlledHoveredBranchId !== undefined ? controlledHoveredBranchId : localHoveredBranchId;

  const setHovered = (nextId: string | null) => {
    if (controlledHoveredBranchId === undefined) {
      setLocalHoveredBranchId(nextId);
    }
    onHoverBranchChange?.(nextId);
  };

  return (
    <svg
      width={layout.width}
      height={layout.height}
      className="absolute inset-0 pointer-events-none z-[2]"
      role="group"
      aria-label="Execution flow connections"
    >
      <title>Execution flow connections</title>
      <desc>
        Sequential step transitions and interactive what-if branch jumps between execution scenarios.
      </desc>
      <defs>
        <marker
          id={`${markerUid}-arrow-seq`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--cc-text-muted)" />
        </marker>
        <marker
          id={`${markerUid}-arrow-active`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--cc-accent)" />
        </marker>
        <marker
          id={`${markerUid}-arrow-branch-warning`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--cc-signal)" />
        </marker>
        <marker
          id={`${markerUid}-arrow-branch-danger`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--cc-danger)" />
        </marker>
        <marker
          id={`${markerUid}-arrow-branch-normal`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--cc-accent)" />
        </marker>
      </defs>

      {/* Sequential Arrows */}
      <g aria-hidden="true">
        {layout.seqEdges.map((edge) => {
          const x1 = edge.from.x + edge.from.w;
          const y1 = edge.from.y + edge.from.h / 2;
          const x2 = edge.to.x;
          const y2 = edge.to.y + edge.to.h / 2;
          const isOnSelectedPath =
            selectedEntry &&
            selectedEntry.trace.id === edge.traceId &&
            edge.to.stepIndex <= selectedEntry.stepIndex;
          const isOnCausalPath = Boolean(causalSeqEdgeIds?.has(edge.id));
          const isHighlightedPath = Boolean(isOnSelectedPath || isOnCausalPath);

          return (
            <path
              key={edge.id}
              data-causal-edge={isOnCausalPath ? 'true' : undefined}
              d={`M ${x1} ${y1} L ${x2 - 4} ${y2}`}
              fill="none"
              stroke={isHighlightedPath ? 'var(--cc-accent)' : 'var(--cc-border-strong)'}
              strokeWidth={isHighlightedPath ? 2.2 : 1.6}
              markerEnd={
                isHighlightedPath
                  ? `url(#${markerUid}-arrow-active)`
                  : `url(#${markerUid}-arrow-seq)`
              }
            />
          );
        })}
      </g>

      {/* Interactive Cross-Scenario What-If Branch Forks */}
      {layout.branchEdges.map((edge) => {
        const isFocused = focusedBranchId === edge.id;
        const isHovered = activeHoveredBranchId === edge.id || isFocused;
        const isCausalBranch = Boolean(causalBranchEdgeIds?.has(edge.id));
        const isRelatedToSelected =
          isCausalBranch ||
          (edge.from.trace.id === selected.traceId && edge.from.step.id === selected.stepId) ||
          (edge.to.trace.id === selected.traceId && edge.to.step.id === selected.stepId);
        const strokeColor =
          edge.tone === 'danger'
            ? 'var(--cc-danger)'
            : edge.tone === 'warning'
              ? 'var(--cc-signal)'
              : 'var(--cc-accent)';
        const markerId =
          edge.tone === 'danger'
            ? `url(#${markerUid}-arrow-branch-danger)`
            : edge.tone === 'warning'
              ? `url(#${markerUid}-arrow-branch-warning)`
              : `url(#${markerUid}-arrow-branch-normal)`;
        const fullTooltip = edge.condition
          ? `${edge.label} — ${edge.condition}`
          : edge.label;

        const jumpToTarget = () => {
          onJumpToBranchTarget(edge.to.trace.id, edge.to.step.id);
        };

        const hasFocusOrHover = Boolean(activeHoveredBranchId || focusedBranchId);
        const edgeOpacity = hasFocusOrHover && !isHovered && !isCausalBranch ? 0.55 : 1;

        return (
          <g
            key={edge.id}
            role="button"
            tabIndex={-1}
            data-graph-interactive="true"
            data-causal-branch={isCausalBranch ? 'true' : undefined}
            aria-label={`Jump to branch target: ${edge.label} (${edge.to.trace.title}, Step ${edge.to.stepIndex + 1}: ${edge.to.step.title})`}
            className="pointer-events-auto cursor-pointer outline-none"
            onClick={(e) => {
              e.stopPropagation();
              jumpToTarget();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                jumpToTarget();
              }
            }}
            onMouseEnter={() => setHovered(edge.id)}
            onMouseLeave={() => {
              if (activeHoveredBranchId === edge.id) {
                setHovered(focusedBranchId);
              }
            }}
            onFocus={() => {
              setFocusedBranchId(edge.id);
              setHovered(edge.id);
            }}
            onBlur={() => {
              setFocusedBranchId((curr) => (curr === edge.id ? null : curr));
              if (activeHoveredBranchId === edge.id) {
                setHovered(null);
              }
            }}
            opacity={edgeOpacity}
          >
            <title>{fullTooltip}</title>
            {/* Wide invisible hit target for easy hover & click on dashed lines */}
            <path
              d={edge.pathD}
              fill="none"
              stroke="transparent"
              strokeWidth={16}
            />
            <path
              d={edge.pathD}
              fill="none"
              stroke={strokeColor}
              strokeWidth={isHovered ? 3.2 : isCausalBranch ? 2.75 : isRelatedToSelected ? 2.4 : 2}
              strokeDasharray={isHovered || isCausalBranch ? '7 3' : '5 4'}
              markerEnd={markerId}
            />
            <g transform={`translate(${edge.labelX}, ${edge.labelY})`}>
              {(isFocused || isCausalBranch) && (
                <rect
                  x={-edge.pillW / 2 - 3}
                  y="-15"
                  width={edge.pillW + 6}
                  height="30"
                  rx="8"
                  fill="none"
                  stroke={isFocused ? 'var(--cc-focus-ring)' : strokeColor}
                  strokeWidth={isFocused ? '2' : '1.4'}
                  opacity={isFocused ? 1 : 0.65}
                />
              )}
              <rect
                x={-edge.pillW / 2}
                y="-12"
                width={edge.pillW}
                height="24"
                rx="6"
                fill={
                  isHovered || isCausalBranch
                    ? 'var(--cc-bg-elevated)'
                    : 'var(--cc-bg-surface)'
                }
                stroke={strokeColor}
                strokeWidth={isHovered ? 2 : isCausalBranch ? 1.8 : isRelatedToSelected ? 1.5 : 1.2}
              />
              <text
                textAnchor="middle"
                dy="4"
                fill={strokeColor}
                fontSize="11.5"
                fontFamily="var(--font-sans)"
                fontWeight="600"
              >
                {edge.displayLabel}
              </text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
