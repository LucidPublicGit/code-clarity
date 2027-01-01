import { type KeyboardEvent as ReactKeyboardEvent, useId, useRef, useState } from 'react';
import { Compass } from 'lucide-react';
import type { LearningBlock } from '@shared/schema';
import { renderInlineMarkdown } from '@/lib/markdown';
import { ScrollFadeRow } from '../ScrollAffordance';
import {
  computeFlowLayout,
  FLOW_GEOMETRY,
  getFlowStageTone,
  wrapSvgText,
} from './flowLayout';

export function InteractiveFlowCard({
  title,
  caption,
  lanes,
  stages,
  hideCardTitle = false,
}: Extract<LearningBlock, { type: 'interactive-flow' }> & { hideCardTitle?: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [activeIndex, setActiveIndex] = useState(0);
  const [focusedStageIndex, setFocusedStageIndex] = useState<number | null>(null);
  const stageNodeRefs = useRef<Array<SVGGElement | null>>([]);
  const clampedIndex = stages.length > 0 ? Math.min(activeIndex, stages.length - 1) : 0;
  const current = stages[clampedIndex];

  const { effectiveLanes, svgWidth, svgHeight, nodePositions, edges } = computeFlowLayout(
    lanes,
    stages
  );
  const { LANE_LABEL_W, NODE_W, NODE_H, TOP_PAD, LANE_H, NODE_TOP_INSET } = FLOW_GEOMETRY;

  const selectAndFocusStage = (nextIdx: number) => {
    if (stages.length === 0) return;
    const bounded = Math.max(0, Math.min(stages.length - 1, nextIdx));
    setActiveIndex(bounded);
    stageNodeRefs.current[bounded]?.focus();
  };

  const handleStageKeyDown = (e: ReactKeyboardEvent<SVGGElement>, idx: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      selectAndFocusStage((idx + 1) % stages.length);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      selectAndFocusStage((idx - 1 + stages.length) % stages.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectAndFocusStage(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      selectAndFocusStage(stages.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setActiveIndex(idx);
    }
  };

  const markerActiveId = `cc-flow-arrow-active-${uid}`;
  const markerVisitedId = `cc-flow-arrow-visited-${uid}`;
  const markerMutedId = `cc-flow-arrow-muted-${uid}`;
  const markerLoopId = `cc-flow-arrow-loop-${uid}`;

  return (
    <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden">
      {(!hideCardTitle || Boolean(caption) || stages.length > 0) && (
        <div
          className={`px-4 border-b border-[var(--cc-border-subtle)] flex flex-wrap items-center gap-3 ${
            hideCardTitle
              ? `py-1.5 ${caption ? 'justify-between' : 'justify-end'}`
              : 'py-2.5 bg-[var(--cc-bg-shell)] justify-between'
          }`}
        >
          {!hideCardTitle ? (
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-2">
                <Compass className="w-4 h-4 text-[var(--cc-accent)] shrink-0" />
                <span>{renderInlineMarkdown(title, { glossary: false })}</span>
              </h3>
              {caption && (
                <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                  {renderInlineMarkdown(caption, { glossary: false })}
                </p>
              )}
            </div>
          ) : (
            caption && (
              <p className="text-xs text-[var(--cc-text-muted)] min-w-0">
                {renderInlineMarkdown(caption, { glossary: false })}
              </p>
            )
          )}
          {stages.length > 0 && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={clampedIndex === 0}
                onClick={() => setActiveIndex(Math.max(0, clampedIndex - 1))}
                className="cc-btn-secondary cc-touch-pill px-2.5 py-1 text-xs disabled:opacity-35"
              >
                Prev
              </button>
              <span className="text-xs font-mono text-[var(--cc-text-muted)] px-1.5 tabular-nums">
                {clampedIndex + 1}/{stages.length}
              </span>
              <button
                type="button"
                disabled={clampedIndex >= stages.length - 1}
                onClick={() => setActiveIndex(Math.min(stages.length - 1, clampedIndex + 1))}
                className="cc-btn-primary cc-touch-pill px-2.5 py-1 text-xs disabled:opacity-35"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}

      <div className="p-4 space-y-3.5">
        {stages.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] p-6 text-center text-xs text-[var(--cc-text-muted)]">
            No flow stages available.
          </div>
        ) : (
          <ScrollFadeRow
            className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]"
            scrollerClassName="p-2"
            fadeFrom="from-[var(--cc-bg-code)]"
            showChevrons
            depsKey={`${stages.length}:${effectiveLanes.length}:${clampedIndex}`}
          >
            <svg
              role="group"
              aria-label={`${title} swimlane diagram with ${effectiveLanes.length} lanes and ${stages.length} interactive stages`}
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="w-full h-auto block"
              style={{ minWidth: `${svgWidth}px` }}
            >
              <title>{title}</title>
              <desc>
                {`${effectiveLanes.join(', ')} swimlanes showing ${stages
                  .map((s) => s.label)
                  .join(' -> ')}. Use Left and Right arrow keys to step through stages.`}
              </desc>

              <defs>
                <marker
                  id={markerActiveId}
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--cc-accent)" />
                </marker>
                <marker
                  id={markerVisitedId}
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--cc-accent)" fillOpacity="0.72" />
                </marker>
                <marker
                  id={markerLoopId}
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--cc-signal)" />
                </marker>
                <marker
                  id={markerMutedId}
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--cc-text-faint)" />
                </marker>
              </defs>

              {/* Horizontal swimlane bands */}
              {effectiveLanes.map((lane, laneIdx) => {
                const bandY = TOP_PAD + laneIdx * LANE_H + 4;
                const bandH = LANE_H - 8;
                const isLaneActive = current?.laneIndex === laneIdx;
                const laneLines = wrapSvgText(lane, 16, 2);
                const nodeCenterY = bandY + NODE_TOP_INSET + NODE_H / 2;
                const textStartY = nodeCenterY - ((laneLines.length - 1) * 14) / 2 + 4;

                return (
                  <g key={`${lane}-${laneIdx}`}>
                    <rect
                      x={8}
                      y={bandY}
                      width={svgWidth - 16}
                      height={bandH}
                      rx={10}
                      fill={
                        isLaneActive
                          ? 'var(--cc-bg-elevated)'
                          : laneIdx % 2 === 0
                            ? 'var(--cc-bg-surface)'
                            : 'var(--cc-bg-code)'
                      }
                      stroke={
                        isLaneActive ? 'var(--cc-accent-border)' : 'var(--cc-border-subtle)'
                      }
                      strokeWidth={isLaneActive ? 1.25 : 1}
                    />
                    <line
                      x1={LANE_LABEL_W}
                      y1={bandY + 8}
                      x2={LANE_LABEL_W}
                      y2={bandY + bandH - 8}
                      stroke="var(--cc-border-subtle)"
                      strokeWidth={1}
                    />
                    {isLaneActive && (
                      <circle cx={21} cy={nodeCenterY} r={3.5} fill="var(--cc-signal)" />
                    )}
                    <text
                      x={isLaneActive ? 31 : 20}
                      y={textStartY}
                      fill={
                        isLaneActive
                          ? 'var(--cc-text-primary)'
                          : 'var(--cc-text-secondary)'
                      }
                      fontSize={11.5}
                      fontWeight={isLaneActive ? 600 : 500}
                    >
                      {laneLines.map((line, lineIdx) => (
                        <tspan
                          key={lineIdx}
                          x={isLaneActive ? 31 : 20}
                          dy={lineIdx === 0 ? 0 : 14}
                        >
                          {line}
                        </tspan>
                      ))}
                    </text>
                  </g>
                );
              })}

              {/* Curved directional arrows & transition pills */}
              {edges.map((edge, idx) => {
                const isCurrentEdge = idx === clampedIndex - 1;
                const isVisitedEdge = idx < clampedIndex - 1;
                const edgeStroke = isCurrentEdge
                  ? edge.isLoopback
                    ? 'var(--cc-signal)'
                    : 'var(--cc-accent)'
                  : isVisitedEdge
                    ? 'var(--cc-accent)'
                    : edge.isLoopback
                      ? 'var(--cc-signal)'
                      : 'var(--cc-text-faint)';

                const markerEnd = isCurrentEdge
                  ? edge.isLoopback
                    ? `url(#${markerLoopId})`
                    : `url(#${markerActiveId})`
                  : isVisitedEdge
                    ? `url(#${markerVisitedId})`
                    : edge.isLoopback
                      ? `url(#${markerLoopId})`
                      : `url(#${markerMutedId})`;

                return (
                  <g key={`edge-${stages[idx].id}-${stages[idx + 1].id}`}>
                    <path
                      d={edge.pathD}
                      fill="none"
                      stroke={edgeStroke}
                      strokeOpacity={isCurrentEdge ? 1 : isVisitedEdge ? 0.7 : 0.6}
                      strokeWidth={isCurrentEdge ? 2.25 : 1.65}
                      strokeDasharray={
                        edge.isLoopback
                          ? '5 3'
                          : !isCurrentEdge && !isVisitedEdge
                            ? '4 3'
                            : undefined
                      }
                      markerEnd={markerEnd}
                    />
                    {edge.pillText && (
                      <g>
                        <rect
                          x={edge.labelX - edge.pillWidth / 2}
                          y={edge.labelY - 10}
                          width={edge.pillWidth}
                          height={20}
                          rx={10}
                          fill="var(--cc-bg-shell)"
                          stroke={
                            isCurrentEdge
                              ? edge.isLoopback
                                ? 'var(--cc-signal-border)'
                                : 'var(--cc-accent-border)'
                              : 'var(--cc-border-default)'
                          }
                          strokeWidth={1}
                        />
                        <text
                          x={edge.labelX}
                          y={edge.labelY + 3.5}
                          textAnchor="middle"
                          fontSize={10}
                          fontFamily="var(--font-mono)"
                          fill={
                            isCurrentEdge
                              ? edge.isLoopback
                                ? 'var(--cc-signal)'
                                : 'var(--cc-accent)'
                              : 'var(--cc-text-secondary)'
                          }
                        >
                          {edge.pillText.length > 20
                            ? `${edge.pillText.slice(0, 19)}…`
                            : edge.pillText}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Interactive stage nodes */}
              {stages.map((stage, idx) => {
                const pos = nodePositions[idx];
                const isActive = idx === clampedIndex;
                const isVisited = idx < clampedIndex;
                const isUpcoming = idx > clampedIndex;
                const tone = getFlowStageTone(stage.highlight);
                const labelLines = wrapSvgText(stage.label, 19, 2);
                const badgeText = stage.stateBadge?.trim();

                return (
                  <g
                    key={stage.id}
                    ref={(el) => {
                      stageNodeRefs.current[idx] = el;
                    }}
                    role="button"
                    tabIndex={isActive ? 0 : -1}
                    aria-current={isActive ? 'step' : undefined}
                    aria-pressed={isActive}
                    aria-label={`Stage ${idx + 1} of ${stages.length}: ${stage.label} (${effectiveLanes[pos.laneIdx]})${
                      badgeText ? `. ${badgeText}` : ''
                    }`}
                    onClick={() => setActiveIndex(idx)}
                    onKeyDown={(e) => handleStageKeyDown(e, idx)}
                    onFocus={() => setFocusedStageIndex(idx)}
                    onBlur={() =>
                      setFocusedStageIndex((prev) => (prev === idx ? null : prev))
                    }
                    style={{ cursor: 'pointer', outline: 'none' }}
                    opacity={isUpcoming ? 0.72 : 1}
                  >
                    {focusedStageIndex === idx && (
                      <rect
                        x={pos.left - 5}
                        y={pos.top - 5}
                        width={NODE_W + 10}
                        height={NODE_H + 10}
                        rx={13}
                        fill="none"
                        stroke="var(--cc-focus-ring)"
                        strokeWidth={2.2}
                        pointerEvents="none"
                      />
                    )}
                    {isActive && (
                      <rect
                        x={pos.left - 3}
                        y={pos.top - 3}
                        width={NODE_W + 6}
                        height={NODE_H + 6}
                        rx={12}
                        fill="none"
                        stroke={tone.stroke}
                        strokeOpacity={0.28}
                        strokeWidth={5}
                      />
                    )}
                    <rect
                      x={pos.left}
                      y={pos.top}
                      width={NODE_W}
                      height={NODE_H}
                      rx={10}
                      fill={
                        isActive
                          ? tone.soft
                          : isVisited
                            ? 'var(--cc-bg-elevated)'
                            : 'var(--cc-bg-surface)'
                      }
                      stroke={
                        isActive
                          ? tone.stroke
                          : isVisited
                            ? 'var(--cc-border-strong)'
                            : 'var(--cc-border-default)'
                      }
                      strokeWidth={isActive ? 1.8 : 1.1}
                      strokeDasharray={isUpcoming ? '3 3' : undefined}
                    />
                    <circle
                      cx={pos.left + 15}
                      cy={pos.top + 16}
                      r={8}
                      fill={
                        isActive
                          ? tone.stroke
                          : isVisited
                            ? 'var(--cc-positive-soft)'
                            : 'var(--cc-bg-code)'
                      }
                      stroke={
                        isActive
                          ? tone.stroke
                          : isVisited
                            ? 'var(--cc-positive-border)'
                            : 'var(--cc-border-default)'
                      }
                      strokeWidth={1}
                    />
                    <text
                      x={pos.left + 15}
                      y={pos.top + 19.5}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={700}
                      fontFamily="var(--font-mono)"
                      fill={
                        isActive
                          ? 'var(--cc-bg-surface)'
                          : isVisited
                            ? 'var(--cc-positive)'
                            : 'var(--cc-text-muted)'
                      }
                    >
                      {isVisited ? '✓' : idx + 1}
                    </text>
                    <text
                      x={pos.left + 29}
                      y={pos.top + (labelLines.length === 1 ? 20 : 16)}
                      fontSize={11}
                      fontWeight={600}
                      fill={
                        isActive || isVisited
                          ? 'var(--cc-text-primary)'
                          : 'var(--cc-text-secondary)'
                      }
                    >
                      {labelLines.map((line, lineIdx) => (
                        <tspan
                          key={lineIdx}
                          x={pos.left + 29}
                          dy={lineIdx === 0 ? 0 : 13}
                        >
                          {line}
                        </tspan>
                      ))}
                    </text>
                    {badgeText && (
                      <g>
                        <rect
                          x={pos.left + 8}
                          y={pos.bottom - 18}
                          width={NODE_W - 16}
                          height={14}
                          rx={4}
                          fill="var(--cc-bg-code)"
                          stroke={isActive ? tone.border : 'var(--cc-border-subtle)'}
                          strokeWidth={0.8}
                        />
                        <text
                          x={pos.cx}
                          y={pos.bottom - 8}
                          textAnchor="middle"
                          fontSize={9}
                          fontFamily="var(--font-mono)"
                          fill={isActive ? tone.stroke : 'var(--cc-text-muted)'}
                        >
                          {badgeText.length > 24 ? `${badgeText.slice(0, 23)}…` : badgeText}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </ScrollFadeRow>
        )}

        {/* Active explanation with polite live announcements */}
        {current && (
          <div
            aria-live="polite"
            className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-3.5 space-y-1.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)]">
                  {effectiveLanes[Math.max(0, Math.min(effectiveLanes.length - 1, current.laneIndex))]}
                </span>
                <span className="text-[13px] font-semibold text-[var(--cc-text-primary)]">
                  {current.label}
                </span>
              </div>
              {current.stateBadge && (
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--cc-bg-surface)] border border-[var(--cc-border-default)] text-[var(--cc-accent)]">
                  {current.stateBadge}
                </span>
              )}
            </div>
            <p className="text-[13px] text-[var(--cc-text-secondary)] leading-relaxed">
              {current.summary}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
