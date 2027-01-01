import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ChangeMapBoundary } from '@shared/schema';
import {
  buildBoundaryGraphLayout,
  normalizeSubsystemKey,
  resolveBoundaryRiskSignal,
  truncateGraphLabel,
  type SubsystemRole,
} from './blastRadiusHelpers';

export interface BlastRadiusGraphProps {
  boundaries: ChangeMapBoundary[];
  blastRadius?: 'low' | 'medium' | 'high';
  selectedSubsystem?: string | null;
  selectedBoundaryId?: string | null;
  onSelectSubsystem?: (subsystem: string | null) => void;
  onSelectBoundary?: (boundaryId: string | null) => void;
}

const TONE_COLOR = {
  danger: 'var(--cc-danger)',
  signal: 'var(--cc-signal)',
  accent: 'var(--cc-accent)',
} as const;

const TONE_BORDER = {
  danger: 'var(--cc-danger-border)',
  signal: 'var(--cc-signal-border)',
  accent: 'var(--cc-accent-border)',
} as const;

const TONE_SOFT = {
  danger: 'var(--cc-danger-soft)',
  signal: 'var(--cc-signal-soft)',
  accent: 'var(--cc-accent-soft)',
} as const;

export function BlastRadiusGraph({
  boundaries,
  blastRadius = 'medium',
  selectedSubsystem,
  selectedBoundaryId,
  onSelectSubsystem,
  onSelectBoundary,
}: BlastRadiusGraphProps) {
  const svgIdPrefix = useId().replace(/:/g, '');
  const [localSubsystem, setLocalSubsystem] = useState<string | null>(null);
  const [localBoundaryId, setLocalBoundaryId] = useState<string | null>(null);
  const [hoveredNodeKey, setHoveredNodeKey] = useState<string | null>(null);
  const [focusedNodeKey, setFocusedNodeKey] = useState<string | null>(null);
  const [hoveredBoundaryId, setHoveredBoundaryId] = useState<string | null>(null);
  const [focusedBoundaryId, setFocusedBoundaryId] = useState<string | null>(null);
  const [rovingFocusId, setRovingFocusId] = useState<string | null>(null);
  const interactiveRefs = useRef<Map<string, SVGGElement>>(new Map());

  const isSubsystemControlled = selectedSubsystem !== undefined;
  const isBoundaryControlled = selectedBoundaryId !== undefined;
  const activeSubsystem = isSubsystemControlled ? selectedSubsystem : localSubsystem;
  const activeBoundaryId = isBoundaryControlled ? selectedBoundaryId : localBoundaryId;
  const isStandalone = !onSelectSubsystem && !onSelectBoundary;

  const boundaryGraph = useMemo(() => buildBoundaryGraphLayout(boundaries), [boundaries]);

  const { svgWidth, svgHeight, columns: graphCols, nodes: graphNodes, edges: graphEdges } =
    boundaryGraph;

  const activeSubsystemKey = activeSubsystem ? normalizeSubsystemKey(activeSubsystem) : null;
  const activeSubsystemInGraph = Boolean(
    activeSubsystemKey && graphNodes.some((n) => n.key === activeSubsystemKey)
  );
  const selectedBoundary = useMemo(
    () => (activeBoundaryId ? boundaries.find((b) => b.id === activeBoundaryId) ?? null : null),
    [activeBoundaryId, boundaries]
  );

  const hasSelection = Boolean(activeSubsystemInGraph || selectedBoundary);

  const focusableIds = useMemo(
    () => [
      ...graphNodes.map((n) => `node:${n.key}`),
      ...graphEdges.map((e) => `pill:${e.boundary.id}`),
    ],
    [graphNodes, graphEdges]
  );

  const activeFocusId =
    rovingFocusId && focusableIds.includes(rovingFocusId)
      ? rovingFocusId
      : activeBoundaryId && focusableIds.includes(`pill:${activeBoundaryId}`)
        ? `pill:${activeBoundaryId}`
        : activeSubsystemKey && focusableIds.includes(`node:${activeSubsystemKey}`)
          ? `node:${activeSubsystemKey}`
          : (focusableIds[0] ?? null);

  const { connectedNodeKeys, connectedBoundaryIds } = useMemo(() => {
    const nodeKeys = new Set<string>();
    const edgeIds = new Set<string>();

    if (selectedBoundary) {
      edgeIds.add(selectedBoundary.id);
      nodeKeys.add(normalizeSubsystemKey(selectedBoundary.from));
      nodeKeys.add(normalizeSubsystemKey(selectedBoundary.to));
    } else if (activeSubsystemKey) {
      nodeKeys.add(activeSubsystemKey);
      for (const bnd of boundaries) {
        const sk = normalizeSubsystemKey(bnd.from);
        const tk = normalizeSubsystemKey(bnd.to);
        if (sk === activeSubsystemKey || tk === activeSubsystemKey) {
          edgeIds.add(bnd.id);
          nodeKeys.add(sk);
          nodeKeys.add(tk);
        }
      }
    }

    return { connectedNodeKeys: nodeKeys, connectedBoundaryIds: edgeIds };
  }, [activeSubsystemKey, boundaries, selectedBoundary]);

  const handleToggleSubsystem = (label: string) => {
    const next =
      activeSubsystemKey && activeSubsystemKey === normalizeSubsystemKey(label) ? null : label;
    if (!isSubsystemControlled) setLocalSubsystem(next);
    if (!isBoundaryControlled) setLocalBoundaryId(null);
    onSelectSubsystem?.(next);
    if (next !== null && activeBoundaryId !== null) {
      onSelectBoundary?.(null);
    }
  };

  const handleToggleBoundary = (boundaryId: string) => {
    const next = activeBoundaryId === boundaryId ? null : boundaryId;
    if (!isBoundaryControlled) setLocalBoundaryId(next);
    if (!isSubsystemControlled) setLocalSubsystem(null);
    onSelectBoundary?.(next);
    if (next !== null && activeSubsystem !== null) {
      onSelectSubsystem?.(null);
    }
  };

  const handleClearSelection = () => {
    if (!isSubsystemControlled) setLocalSubsystem(null);
    if (!isBoundaryControlled) setLocalBoundaryId(null);
    if (activeSubsystem !== null) onSelectSubsystem?.(null);
    if (activeBoundaryId !== null) onSelectBoundary?.(null);
  };

  const handleKeyActivate = (
    e: KeyboardEvent<SVGGElement>,
    focusId: string,
    action: () => void
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      action();
      return;
    }

    if (focusableIds.length === 0) return;
    const currentIndex = focusableIds.indexOf(focusId);
    if (currentIndex === -1) return;

    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % focusableIds.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + focusableIds.length) % focusableIds.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = focusableIds.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      e.stopPropagation();
      const nextId = focusableIds[nextIndex];
      setRovingFocusId(nextId);
      interactiveRefs.current.get(nextId)?.focus();
    }
  };

  const markerIds = {
    danger: `${svgIdPrefix}-arrow-danger`,
    signal: `${svgIdPrefix}-arrow-signal`,
    accent: `${svgIdPrefix}-arrow-accent`,
  };

  const nodeStyleByRole: Record<
    SubsystemRole,
    { border: string; accent: string; maxChars: number; roleLabel: string }
  > = {
    source: {
      border: 'var(--cc-accent-border)',
      accent: 'var(--cc-accent)',
      maxChars: graphCols.length === 3 ? 23 : 28,
      roleLabel: 'Source',
    },
    hub: {
      border: 'var(--cc-signal-border)',
      accent: 'var(--cc-signal)',
      maxChars: graphCols.length === 3 ? 23 : 28,
      roleLabel: 'Hub',
    },
    target: {
      border: 'var(--cc-positive-border)',
      accent: 'var(--cc-positive)',
      maxChars: graphCols.length === 3 ? 23 : 28,
      roleLabel: 'Target',
    },
  };

  return (
    <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-4 space-y-2.5 overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="cc-eyebrow">Subsystem Boundary Flow</span>
          <span className="font-mono text-[10px] text-[var(--cc-text-muted)]">
            {graphNodes.length} subsystem{graphNodes.length === 1 ? '' : 's'} ·{' '}
            {boundaries.length} crossing{boundaries.length === 1 ? '' : 's'}
          </span>
          {isStandalone && hasSelection ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[10.5px] font-mono text-[var(--cc-accent)]">
              <span>
                Isolated:{' '}
                {activeSubsystem ??
                  (selectedBoundary
                    ? `${selectedBoundary.from} → ${selectedBoundary.to}`
                    : '')}
              </span>
              <button
                type="button"
                onClick={handleClearSelection}
                className="underline hover:opacity-80 font-semibold"
              >
                Clear
              </button>
            </span>
          ) : (
            <span className="text-[10.5px] text-[var(--cc-text-muted)] hidden sm:inline">
              · Click a subsystem or protocol to isolate
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[var(--cc-text-muted)]">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[var(--cc-danger)]" />
            High Risk
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[var(--cc-signal)]" />
            Guarded Contract
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[var(--cc-accent)]" />
            Standard API
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        role="group"
        aria-label={`Subsystem boundary crossings diagram with ${boundaries.length} crossing${boundaries.length === 1 ? '' : 's'}`}
        className="w-full min-w-[620px] h-auto block"
        onClick={(e) => {
          if (e.target === e.currentTarget && hasSelection) {
            handleClearSelection();
          }
        }}
      >
        <title>
          {`Subsystem Boundary Crossings (${boundaries.length}): ${boundaries
            .map((b) => `${b.from} to ${b.to} via ${b.protocol}`)
            .join('; ')}`}
        </title>
        <defs>
          {(['danger', 'signal', 'accent'] as const).map((tone) => (
            <marker
              key={tone}
              id={markerIds[tone]}
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={TONE_COLOR[tone]} />
            </marker>
          ))}
        </defs>

        {/* Column headers */}
        {graphCols.map((col) => (
          <text
            key={`${col.role}-${col.centerX}`}
            x={col.centerX}
            y={16}
            textAnchor="middle"
            fill="var(--cc-text-muted)"
            fontSize="10"
            fontFamily="var(--font-mono)"
            letterSpacing="0.08em"
          >
            {col.title}
          </text>
        ))}
        {graphCols.length === 2 && (
          <text
            x={(graphCols[0].centerX + graphCols[1].centerX) / 2}
            y={16}
            textAnchor="middle"
            fill="var(--cc-text-muted)"
            fontSize="10"
            fontFamily="var(--font-mono)"
            letterSpacing="0.08em"
          >
            CONTRACT / PROTOCOL
          </text>
        )}

        {/* Directional Connectors Layer (underneath nodes & protocol pills) */}
        {graphEdges.map((edge) => {
          const riskSignal = resolveBoundaryRiskSignal(edge.boundary, blastRadius);
          const tone = riskSignal.tone;
          const arrowColor = TONE_COLOR[tone];
          const isSelected = activeBoundaryId === edge.boundary.id;
          const isHovered =
            hoveredBoundaryId === edge.boundary.id || focusedBoundaryId === edge.boundary.id;
          const isConnected = !hasSelection || connectedBoundaryIds.has(edge.boundary.id);
          const edgeOpacity = hasSelection && !isConnected ? 0.28 : 1;

          return (
            <g
              key={`edge-${edge.boundary.id}`}
              data-boundary-edge={edge.boundary.id}
              data-risk-tone={tone}
              className="cursor-pointer"
              opacity={edgeOpacity}
              style={{ transition: 'opacity 150ms ease' }}
              onClick={(e) => {
                e.stopPropagation();
                handleToggleBoundary(edge.boundary.id);
              }}
              onMouseEnter={() => setHoveredBoundaryId(edge.boundary.id)}
              onMouseLeave={() =>
                setHoveredBoundaryId((cur) => (cur === edge.boundary.id ? null : cur))
              }
            >
              <title>{`${edge.boundary.from} → ${edge.boundary.to}: ${edge.boundary.protocol} — ${edge.boundary.riskNote}`}</title>
              {/* Wide transparent hit target for effortless pointer selection */}
              {edge.straightLine ? (
                <line
                  x1={edge.straightLine.x1}
                  y1={edge.straightLine.y1}
                  x2={edge.straightLine.x2}
                  y2={edge.straightLine.y2}
                  stroke="transparent"
                  strokeWidth="14"
                />
              ) : (
                <path d={edge.pathD} fill="none" stroke="transparent" strokeWidth="14" />
              )}
              {edge.straightLine ? (
                <line
                  x1={edge.straightLine.x1}
                  y1={edge.straightLine.y1}
                  x2={edge.straightLine.x2}
                  y2={edge.straightLine.y2}
                  stroke={arrowColor}
                  strokeWidth={isSelected || isHovered ? '2.75' : '2'}
                  strokeDasharray={tone === 'danger' ? '6 3' : undefined}
                  markerEnd={`url(#${markerIds[tone]})`}
                />
              ) : (
                <path
                  d={edge.pathD}
                  fill="none"
                  stroke={arrowColor}
                  strokeWidth={isSelected || isHovered ? '2.75' : '2'}
                  strokeDasharray={tone === 'danger' ? '6 3' : undefined}
                  markerEnd={`url(#${markerIds[tone]})`}
                />
              )}
            </g>
          );
        })}

        {/* Deduplicated Subsystem Nodes Layer */}
        {graphNodes.map((node) => {
          const style = nodeStyleByRole[node.role];
          const degreeMeta =
            node.inDegree > 0 && node.outDegree > 0
              ? `${node.inDegree} in · ${node.outDegree} out`
              : node.outDegree > 0
                ? `${node.outDegree} out`
                : `${node.inDegree} in`;
          const isSelected = activeSubsystemKey === node.key;
          const isHovered = hoveredNodeKey === node.key;
          const isFocused = focusedNodeKey === node.key;
          const isConnected = !hasSelection || connectedNodeKeys.has(node.key);
          const nodeOpacity = hasSelection && !isConnected ? 0.28 : 1;

          const focusId = `node:${node.key}`;

          return (
            <g
              key={node.key}
              ref={(el) => {
                if (el) interactiveRefs.current.set(focusId, el);
                else interactiveRefs.current.delete(focusId);
              }}
              role="button"
              tabIndex={activeFocusId === focusId ? 0 : -1}
              aria-pressed={isSelected}
              aria-label={`Filter subsystem ${node.label} (${style.roleLabel}, ${degreeMeta})`}
              data-subsystem-node={node.key}
              data-node-role={node.role}
              data-selected={isSelected ? 'true' : undefined}
              className="cursor-pointer outline-none"
              opacity={nodeOpacity}
              style={{ transition: 'opacity 150ms ease' }}
              onClick={(e) => {
                e.stopPropagation();
                setRovingFocusId(focusId);
                handleToggleSubsystem(node.label);
              }}
              onKeyDown={(e) =>
                handleKeyActivate(e, focusId, () => handleToggleSubsystem(node.label))
              }
              onMouseEnter={() => setHoveredNodeKey(node.key)}
              onMouseLeave={() => setHoveredNodeKey((cur) => (cur === node.key ? null : cur))}
              onFocus={() => {
                setRovingFocusId(focusId);
                setFocusedNodeKey(node.key);
              }}
              onBlur={() => setFocusedNodeKey((cur) => (cur === node.key ? null : cur))}
            >
              <title>{`${node.label} (${style.roleLabel} · ${degreeMeta}) — Click to filter`}</title>
              {(isFocused || isSelected || isHovered) && (
                <rect
                  x={node.x - 3}
                  y={node.y - 3}
                  width={node.w + 6}
                  height={node.h + 6}
                  rx={12}
                  fill="none"
                  stroke={isFocused ? 'var(--cc-focus-ring)' : style.accent}
                  strokeWidth={isFocused || isSelected ? '2' : '1.25'}
                  opacity={isFocused || isSelected ? 0.95 : 0.6}
                />
              )}
              <rect
                x={node.x}
                y={node.y}
                width={node.w}
                height={node.h}
                rx={10}
                fill={isSelected || isHovered ? 'var(--cc-bg-elevated)' : 'var(--cc-bg-code)'}
                stroke={isSelected || isHovered ? style.accent : style.border}
                strokeWidth={isSelected ? '2' : '1.25'}
              />
              {(node.role === 'source' || node.role === 'hub') && (
                <rect
                  x={node.x}
                  y={node.y}
                  width={4}
                  height={node.h}
                  rx={2}
                  fill={style.accent}
                />
              )}
              {(node.role === 'target' || node.role === 'hub') && (
                <rect
                  x={node.x + node.w - 4}
                  y={node.y}
                  width={4}
                  height={node.h}
                  rx={2}
                  fill={style.accent}
                />
              )}
              <text
                x={node.x + node.w / 2}
                y={node.role === 'hub' ? node.cy - 1 : node.cy + 4}
                textAnchor="middle"
                fill="var(--cc-text-primary)"
                fontSize="12"
                fontWeight="600"
                fontFamily="var(--font-sans)"
              >
                {truncateGraphLabel(node.label, style.maxChars)}
              </text>
              {node.role === 'hub' && (
                <text
                  x={node.x + node.w / 2}
                  y={node.cy + 13}
                  textAnchor="middle"
                  fill="var(--cc-text-muted)"
                  fontSize="9.5"
                  fontFamily="var(--font-mono)"
                >
                  {degreeMeta}
                </text>
              )}
            </g>
          );
        })}

        {/* Protocol Label Pills Layer (rendered above curves for crisp legibility) */}
        {graphEdges.map((edge) => {
          const riskSignal = resolveBoundaryRiskSignal(edge.boundary, blastRadius);
          const tone = riskSignal.tone;
          const arrowColor = TONE_COLOR[tone];
          const isSelected = activeBoundaryId === edge.boundary.id;
          const isHovered = hoveredBoundaryId === edge.boundary.id;
          const isFocused = focusedBoundaryId === edge.boundary.id;
          const isConnected = !hasSelection || connectedBoundaryIds.has(edge.boundary.id);
          const pillOpacity = hasSelection && !isConnected ? 0.28 : 1;

          const focusId = `pill:${edge.boundary.id}`;

          return (
            <g
              key={`pill-${edge.boundary.id}`}
              ref={(el) => {
                if (el) interactiveRefs.current.set(focusId, el);
                else interactiveRefs.current.delete(focusId);
              }}
              role="button"
              tabIndex={activeFocusId === focusId ? 0 : -1}
              aria-pressed={isSelected}
              aria-label={`Filter boundary ${edge.boundary.from} to ${edge.boundary.to} via ${edge.boundary.protocol} (${riskSignal.severity} risk)`}
              data-boundary-pill={edge.boundary.id}
              data-selected={isSelected ? 'true' : undefined}
              className="cursor-pointer outline-none"
              opacity={pillOpacity}
              style={{ transition: 'opacity 150ms ease' }}
              onClick={(e) => {
                e.stopPropagation();
                setRovingFocusId(focusId);
                handleToggleBoundary(edge.boundary.id);
              }}
              onKeyDown={(e) =>
                handleKeyActivate(e, focusId, () => handleToggleBoundary(edge.boundary.id))
              }
              onMouseEnter={() => setHoveredBoundaryId(edge.boundary.id)}
              onMouseLeave={() =>
                setHoveredBoundaryId((cur) => (cur === edge.boundary.id ? null : cur))
              }
              onFocus={() => {
                setRovingFocusId(focusId);
                setFocusedBoundaryId(edge.boundary.id);
              }}
              onBlur={() =>
                setFocusedBoundaryId((cur) => (cur === edge.boundary.id ? null : cur))
              }
            >
              <title>{`${edge.boundary.protocol} (${riskSignal.severity} risk${riskSignal.explicit ? '' : ', inferred'}) — ${edge.boundary.riskNote}`}</title>
              {(isFocused || isSelected || isHovered) && (
                <rect
                  x={edge.pillX - edge.pillW / 2 - 3}
                  y={edge.pillY - 16}
                  width={edge.pillW + 6}
                  height={32}
                  rx={15}
                  fill="none"
                  stroke={isFocused ? 'var(--cc-focus-ring)' : arrowColor}
                  strokeWidth={isFocused || isSelected ? '2' : '1.25'}
                  opacity={isFocused || isSelected ? 0.95 : 0.6}
                />
              )}
              <rect
                x={edge.pillX - edge.pillW / 2}
                y={edge.pillY - 13}
                width={edge.pillW}
                height={26}
                rx={13}
                fill={isSelected || isHovered ? 'var(--cc-bg-elevated)' : 'var(--cc-bg-surface)'}
                stroke={isSelected || isHovered ? arrowColor : TONE_BORDER[tone]}
                strokeWidth={isSelected ? '2' : '1.25'}
              />
              <rect
                x={edge.pillX - edge.pillW / 2}
                y={edge.pillY - 13}
                width={edge.pillW}
                height={26}
                rx={13}
                fill={TONE_SOFT[tone]}
              />
              <text
                x={edge.pillX}
                y={edge.pillY + 4}
                textAnchor="middle"
                fill={arrowColor}
                fontSize="10.5"
                fontWeight="600"
                fontFamily="var(--font-mono)"
              >
                {edge.displayProtocol}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
