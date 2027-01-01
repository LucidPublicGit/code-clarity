import { useMemo, useRef, useState } from 'react';
import type { LearningBlock } from '@shared/schema';
import { renderInlineMarkdown } from '@/lib/markdown';
import {
  computeBarGeometry,
  computeChartDelta,
  computeNiceDomain,
  formatChartValue,
} from '@/lib/chartMath';
import { ScrollFadeRow } from '../ScrollAffordance';
import {
  BarChartComparisonStrip,
  BarChartLegend,
  type BarTone,
  fitBarRowLabel,
  getBarTone,
} from './barChartHelpers';

const DETAIL_CHAR_PX = 6.5;

export function BarChartCard({
  title,
  subtitle,
  unit,
  baselineIndex,
  targetValue,
  targetLabel,
  higherIsBetter,
  showDelta,
  items,
  hideCardTitle = false,
}: Extract<LearningBlock, { type: 'bar-chart' }> & { hideCardTitle?: boolean }) {
  const [rovingIdx, setRovingIdx] = useState<number>(0);
  const [hoveredRowIdx, setHoveredRowIdx] = useState<number | null>(null);
  const [selectedRowIdx, setSelectedRowIdx] = useState<number | null>(null);
  const [focusedBarIndex, setFocusedBarIndex] = useState<number | null>(null);
  const [focusDismissed, setFocusDismissed] = useState<boolean>(false);
  const barGroupRefs = useRef<Map<number, SVGGElement>>(new Map());

  const safeRovingIdx = items.length > 0 ? Math.min(rovingIdx, items.length - 1) : 0;
  const safeSelectedRowIdx =
    selectedRowIdx !== null && selectedRowIdx < items.length ? selectedRowIdx : null;
  const safeHoveredRowIdx =
    hoveredRowIdx !== null && hoveredRowIdx < items.length ? hoveredRowIdx : null;
  const safeFocusedBarIndex =
    focusedBarIndex !== null && focusedBarIndex < items.length ? focusedBarIndex : null;

  const activeRowIdx =
    safeHoveredRowIdx ??
    safeSelectedRowIdx ??
    (safeFocusedBarIndex !== null && !focusDismissed ? safeFocusedBarIndex : null);

  const domain = useMemo(
    () =>
      computeNiceDomain(
        items.map((item) => item.value),
        targetValue
      ),
    [items, targetValue]
  );

  const delta = useMemo(
    () =>
      computeChartDelta(items, {
        unit,
        baselineIndex,
        higherIsBetter,
        showDelta,
      }),
    [items, unit, baselineIndex, higherIsBetter, showDelta]
  );

  const segmentLegend = useMemo(() => {
    const seen = new Map<string, BarTone>();
    for (const item of items) {
      if (item.value <= 0 || !item.segments) continue;
      for (const seg of item.segments) {
        if (!seen.has(seg.label)) {
          seen.set(seg.label, seg.tone ?? item.tone ?? 'sky');
        }
      }
    }
    return Array.from(seen.entries()).map(([label, tone]) => ({ label, tone }));
  }, [items]);

  const peakAbsValue = useMemo(
    () => items.reduce((max, item) => Math.max(max, Math.abs(item.value)), 0),
    [items]
  );

  const hasValidBaseline =
    typeof baselineIndex === 'number' &&
    Number.isInteger(baselineIndex) &&
    baselineIndex >= 0 &&
    baselineIndex < items.length;
  const baselineItem = hasValidBaseline ? items[baselineIndex] : null;

  const deltaBadgeClass =
    delta?.sentiment === 'improved'
      ? 'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)]'
      : delta?.sentiment === 'regressed'
        ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
        : 'bg-[var(--cc-bg-elevated)] border-[var(--cc-border-subtle)] text-[var(--cc-text-secondary)]';

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden">
        {!hideCardTitle ? (
          <div className="px-4 py-2.5 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]">
            <h3 className="text-sm font-semibold text-[var(--cc-text-primary)]">
              {renderInlineMarkdown(title, { glossary: false })}
            </h3>
            {subtitle && (
              <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                {renderInlineMarkdown(subtitle, { glossary: false })}
              </p>
            )}
          </div>
        ) : (
          subtitle && (
            <div className="px-4 py-1.5 border-b border-[var(--cc-border-subtle)]">
              <p className="text-xs text-[var(--cc-text-muted)]">
                {renderInlineMarkdown(subtitle, { glossary: false })}
              </p>
            </div>
          )
        )}
        <div className="p-6 text-center text-xs text-[var(--cc-text-muted)]">
          No chart data points available.
        </div>
      </div>
    );
  }

  const SVG_W = 640;
  const PLOT_LEFT = 16;
  const PLOT_RIGHT = 624;
  const PLOT_W = PLOT_RIGHT - PLOT_LEFT;
  const hasTargetLine = typeof targetValue === 'number' && Number.isFinite(targetValue);
  const TOP_MARGIN = hasTargetLine ? 34 : 10;
  const ROW_GAP = 6;
  const AXIS_H = 26;

  const domainRange = domain.max - domain.min;
  const valueToX = (val: number) => {
    if (domainRange <= 0) return PLOT_LEFT;
    return PLOT_LEFT + ((val - domain.min) / domainRange) * PLOT_W;
  };
  const zeroX = PLOT_LEFT + (domain.zeroPct / 100) * PLOT_W;

  let cursorY = TOP_MARGIN;
  const rowLayouts = items.map((item) => {
    const rowH = item.detail ? 62 : 46;
    const layout = { y: cursorY, h: rowH };
    cursorY += rowH + ROW_GAP;
    return layout;
  });

  const axisY = cursorY + 2;
  const svgHeight = axisY + AXIS_H;

  const targetX = hasTargetLine ? valueToX(targetValue) : 0;
  const targetPillText = hasTargetLine
    ? targetLabel?.trim() || `Target: ${formatChartValue(targetValue, unit)}`
    : '';
  const targetPillW = hasTargetLine
    ? Math.min(PLOT_W - 8, Math.max(88, targetPillText.length * 6.3 + 18))
    : 0;
  const targetPillX = hasTargetLine
    ? Math.max(PLOT_LEFT, Math.min(PLOT_RIGHT - targetPillW, targetX - targetPillW / 2))
    : 0;

  const activeItem = activeRowIdx !== null ? items[activeRowIdx] : null;
  const maxDetailChars = Math.max(24, Math.floor(PLOT_W / DETAIL_CHAR_PX));

  return (
    <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden">
      {!hideCardTitle ? (
        <div className="px-4 py-2.5 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[var(--cc-text-primary)]">
              {renderInlineMarkdown(title, { glossary: false })}
            </h3>
            {subtitle && (
              <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                {renderInlineMarkdown(subtitle, { glossary: false })}
              </p>
            )}
          </div>
          {delta && (
            <span
              title={`${delta.baselineLabel} → ${delta.comparedLabel}`}
              className={`text-xs font-mono px-2.5 py-0.5 rounded-md border tabular-nums shrink-0 ${deltaBadgeClass}`}
            >
              Δ {delta.label}
            </span>
          )}
        </div>
      ) : (
        (subtitle || delta) && (
          <div
            className={`px-4 py-1.5 border-b border-[var(--cc-border-subtle)] flex flex-wrap items-center gap-2 ${
              subtitle ? 'justify-between' : 'justify-end'
            }`}
          >
            {subtitle && (
              <p className="text-xs text-[var(--cc-text-muted)] min-w-0">
                {renderInlineMarkdown(subtitle, { glossary: false })}
              </p>
            )}
            {delta && (
              <span
                title={`${delta.baselineLabel} → ${delta.comparedLabel}`}
                className={`text-xs font-mono px-2.5 py-0.5 rounded-md border tabular-nums shrink-0 ${deltaBadgeClass}`}
              >
                Δ {delta.label}
              </span>
            )}
          </div>
        )
      )}

      <div className="p-4 space-y-3">
        <ScrollFadeRow
          fadeFrom="from-[var(--cc-bg-surface)]"
          showChevrons
          depsKey={`${items.length}:${unit}`}
        >
          <svg
            role="group"
            aria-label={`${title} bar chart (${unit})`}
            viewBox={`0 0 ${SVG_W} ${svgHeight}`}
            className="w-full min-w-[520px] h-auto block overflow-visible"
          >
            <title>{title}</title>
            <desc>
              {items
                .map((item) => `${item.label}: ${formatChartValue(item.value, unit)}`)
                .join('; ')}
            </desc>

            {/* Multi-tick vertical gridlines aligned exactly with domain.ticks */}
            {domain.ticks.map((tick, tickIdx) => {
              const x = valueToX(tick);
              const isZeroLine = tick === 0 && domain.hasNegative;
              return (
                <line
                  key={`grid-${tickIdx}`}
                  x1={x}
                  y1={TOP_MARGIN}
                  x2={x}
                  y2={axisY}
                  stroke={isZeroLine ? 'var(--cc-border-strong)' : 'var(--cc-border-subtle)'}
                  strokeWidth={isZeroLine ? 1.5 : 1}
                  strokeDasharray={isZeroLine ? undefined : '2 3'}
                />
              );
            })}

            {/* Horizontal baseline axis */}
            <line
              x1={PLOT_LEFT}
              y1={axisY}
              x2={PLOT_RIGHT}
              y2={axisY}
              stroke="var(--cc-border-default)"
              strokeWidth={1}
            />

            {/* Interactive SVG rows */}
            {items.map((item, itemIdx) => {
              const { y, h } = rowLayouts[itemIdx];
              const geom = computeBarGeometry(item.value, domain);
              const tone = getBarTone(item.tone);
              const isSelected = safeSelectedRowIdx === itemIdx;
              const isHovered = activeRowIdx === itemIdx;
              const isBaseline = hasValidBaseline && baselineIndex === itemIdx;
              const trackY = y + 22;
              const trackH = 14;

              const exactBarPx = (geom.widthPct / 100) * PLOT_W;
              const renderedBarPx = geom.isZero ? 0 : Math.max(2, exactBarPx);
              const barStartX = geom.isNegative
                ? Math.max(PLOT_LEFT, zeroX - renderedBarPx)
                : Math.min(PLOT_RIGHT - renderedBarPx, PLOT_LEFT + (geom.startPct / 100) * PLOT_W);

              const positiveSegments =
                item.segments?.filter((s) => Number.isFinite(s.value) && s.value > 0) ?? [];
              const segmentSum = positiveSegments.reduce((sum, s) => sum + s.value, 0);

              const formattedVal = formatChartValue(item.value);
              const fittedLabel = fitBarRowLabel(
                item.label,
                formattedVal,
                unit,
                isBaseline,
                PLOT_W
              );

              const isDetailTruncated = Boolean(item.detail && item.detail.length > maxDetailChars);
              const truncatedDetail =
                item.detail && isDetailTruncated
                  ? `${item.detail.slice(0, Math.max(1, maxDetailChars - 1)).trimEnd()}…`
                  : item.detail;

              return (
                <g
                  key={`${item.label}-${itemIdx}`}
                  ref={(el) => {
                    if (el) barGroupRefs.current.set(itemIdx, el);
                    else barGroupRefs.current.delete(itemIdx);
                  }}
                  tabIndex={itemIdx === safeRovingIdx ? 0 : -1}
                  role="graphics-symbol"
                  data-selected={isSelected ? 'true' : undefined}
                  aria-label={`${item.label}: ${formatChartValue(item.value, unit)}${
                    isBaseline ? ' (Baseline)' : ''
                  }`}
                  onMouseEnter={() => {
                    setHoveredRowIdx(itemIdx);
                    setFocusDismissed(false);
                  }}
                  onMouseLeave={() =>
                    setHoveredRowIdx((prev) => (prev === itemIdx ? null : prev))
                  }
                  onClick={() => {
                    setRovingIdx(itemIdx);
                    if (safeSelectedRowIdx === itemIdx) {
                      setSelectedRowIdx(null);
                      setHoveredRowIdx(null);
                      setFocusDismissed(true);
                    } else {
                      setSelectedRowIdx(itemIdx);
                      setFocusDismissed(false);
                    }
                  }}
                  onFocus={() => {
                    setRovingIdx(itemIdx);
                    setFocusedBarIndex(itemIdx);
                    setFocusDismissed(false);
                  }}
                  onBlur={() => {
                    setFocusedBarIndex((prev) => (prev === itemIdx ? null : prev));
                    setFocusDismissed(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      const nextIdx = Math.min(items.length - 1, itemIdx + 1);
                      setRovingIdx(nextIdx);
                      setFocusDismissed(false);
                      barGroupRefs.current.get(nextIdx)?.focus();
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      const prevIdx = Math.max(0, itemIdx - 1);
                      setRovingIdx(prevIdx);
                      setFocusDismissed(false);
                      barGroupRefs.current.get(prevIdx)?.focus();
                    } else if (e.key === 'Home') {
                      e.preventDefault();
                      setRovingIdx(0);
                      setFocusDismissed(false);
                      barGroupRefs.current.get(0)?.focus();
                    } else if (e.key === 'End') {
                      e.preventDefault();
                      const lastIdx = items.length - 1;
                      setRovingIdx(lastIdx);
                      setFocusDismissed(false);
                      barGroupRefs.current.get(lastIdx)?.focus();
                    } else if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setRovingIdx(itemIdx);
                      if (safeSelectedRowIdx === itemIdx) {
                        setSelectedRowIdx(null);
                        setHoveredRowIdx(null);
                        setFocusDismissed(true);
                      } else {
                        setSelectedRowIdx(itemIdx);
                        setFocusDismissed(false);
                      }
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelectedRowIdx(null);
                      setHoveredRowIdx(null);
                      setFocusDismissed(true);
                    }
                  }}
                  style={{ cursor: 'pointer', outline: 'none' }}
                >
                  {/* Hover/focus highlight backdrop */}
                  <rect
                    x={6}
                    y={y}
                    width={SVG_W - 12}
                    height={h}
                    rx={8}
                    fill={isHovered ? 'var(--cc-bg-elevated)' : 'transparent'}
                    stroke={
                      isSelected
                        ? 'var(--cc-accent-border)'
                        : isHovered
                          ? 'var(--cc-border-default)'
                          : 'transparent'
                    }
                    strokeWidth={1}
                  />
                  {/* Explicit keyboard focus ring */}
                  {safeFocusedBarIndex === itemIdx && (
                    <rect
                      x={5}
                      y={y - 1}
                      width={SVG_W - 10}
                      height={h + 2}
                      rx={6}
                      fill="none"
                      stroke="var(--cc-focus-ring)"
                      strokeWidth={1.75}
                      pointerEvents="none"
                    />
                  )}

                  {/* Row Label + Value */}
                  <text
                    x={PLOT_LEFT}
                    y={y + 15}
                    fontSize={12}
                    fontWeight={600}
                    fill="var(--cc-text-primary)"
                  >
                    {fittedLabel.truncated && (
                      <title>{`${item.label}${isBaseline ? ' [baseline]' : ''}`}</title>
                    )}
                    {fittedLabel.text}
                    {isBaseline && (
                      <tspan
                        dx={8}
                        fontSize={10}
                        fontFamily="var(--font-mono)"
                        fontWeight={500}
                        fill="var(--cc-text-muted)"
                      >
                        [baseline]
                      </tspan>
                    )}
                  </text>
                  <text
                    x={PLOT_RIGHT}
                    y={y + 15}
                    textAnchor="end"
                    fontSize={12}
                    fontWeight={600}
                    fontFamily="var(--font-mono)"
                    fill="var(--cc-text-primary)"
                  >
                    {formattedVal}{' '}
                    <tspan fontWeight={400} fill="var(--cc-text-muted)">
                      {unit}
                    </tspan>
                  </text>

                  {/* Bar track */}
                  <rect
                    x={PLOT_LEFT}
                    y={trackY}
                    width={PLOT_W}
                    height={trackH}
                    rx={4}
                    fill="var(--cc-bg-code)"
                    stroke="var(--cc-border-subtle)"
                    strokeWidth={1}
                  />

                  {/* Zero-anchor pip OR proportional bar / segmented stacked bar */}
                  {geom.isZero ? (
                    <g>
                      <circle
                        cx={zeroX}
                        cy={trackY + trackH / 2}
                        r={3.5}
                        fill="var(--cc-bg-surface)"
                        stroke={tone.fill}
                        strokeWidth={2}
                      />
                      <title>{`${item.label}: 0 ${unit}`}</title>
                    </g>
                  ) : !geom.isNegative && positiveSegments.length > 0 && segmentSum > 0 ? (
                    (() => {
                      const segCount = positiveSegments.length;
                      const gapPx = renderedBarPx >= segCount * 4 ? 1 : 0;
                      const totalGaps = gapPx * (segCount - 1);
                      const usableW = Math.max(0, renderedBarPx - totalGaps);
                      const minSegW = Math.min(1.5, usableW / segCount);
                      let remainingWidth = usableW;
                      let remainingCount = segCount;
                      let segCursorX = barStartX;

                      return positiveSegments.map((seg, segIdx) => {
                        const isLast = segIdx === segCount - 1;
                        const reserveForRest = (remainingCount - 1) * minSegW;
                        const maxAllowedW = Math.max(0, remainingWidth - reserveForRest);
                        const rawSegW = (seg.value / segmentSum) * usableW;
                        const segW = isLast
                          ? Math.max(0, remainingWidth)
                          : Math.max(minSegW, Math.min(maxAllowedW, rawSegW));
                        const segX = segCursorX;
                        segCursorX += segW + gapPx;
                        remainingWidth = Math.max(0, remainingWidth - segW);
                        remainingCount -= 1;
                        const segTone = getBarTone(seg.tone ?? item.tone);

                        return (
                          <rect
                            key={`${seg.label}-${segIdx}`}
                            x={segX}
                            y={trackY + 1}
                            width={segW}
                            height={trackH - 2}
                            rx={segCount === 1 ? 3 : 2}
                            fill={segTone.fill}
                            fillOpacity={isHovered ? 1 : 0.9}
                          >
                            <title>{`${seg.label}: ${formatChartValue(seg.value, unit)}`}</title>
                          </rect>
                        );
                      });
                    })()
                  ) : (
                    <rect
                      x={barStartX}
                      y={trackY + 1}
                      width={renderedBarPx}
                      height={trackH - 2}
                      rx={renderedBarPx >= 4 ? 3 : 1}
                      fill={tone.fill}
                      fillOpacity={isHovered ? 1 : 0.9}
                    >
                      <title>{`${item.label}: ${formatChartValue(item.value, unit)}`}</title>
                    </rect>
                  )}

                  {/* Optional item detail */}
                  {truncatedDetail && (
                    <text x={PLOT_LEFT} y={y + 52} fontSize={11} fill="var(--cc-text-muted)">
                      {isDetailTruncated && item.detail && <title>{item.detail}</title>}
                      {truncatedDetail}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Optional Target / Budget Reference Line */}
            {hasTargetLine && (
              <g pointerEvents="none">
                <line
                  x1={targetX}
                  y1={24}
                  x2={targetX}
                  y2={axisY}
                  stroke="var(--cc-signal)"
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                />
                <rect
                  x={targetPillX}
                  y={4}
                  width={targetPillW}
                  height={20}
                  rx={10}
                  fill="var(--cc-signal-soft)"
                  stroke="var(--cc-signal-border)"
                  strokeWidth={1}
                />
                <text
                  x={targetPillX + targetPillW / 2}
                  y={17.5}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                  fill="var(--cc-signal)"
                >
                  {targetPillText}
                </text>
              </g>
            )}

            {/* X-axis tick labels */}
            {domain.ticks.map((tick, tickIdx) => {
              const x = valueToX(tick);
              const isFirst = tickIdx === 0;
              const isLast = tickIdx === domain.ticks.length - 1;
              const anchor = isFirst ? 'start' : isLast ? 'end' : 'middle';
              return (
                <text
                  key={`tick-label-${tickIdx}`}
                  x={x}
                  y={axisY + 16}
                  textAnchor={anchor}
                  fontSize={10.5}
                  fontFamily="var(--font-mono)"
                  fill="var(--cc-text-muted)"
                >
                  {isLast ? formatChartValue(tick, unit) : formatChartValue(tick)}
                </text>
              );
            })}
          </svg>
        </ScrollFadeRow>

        <BarChartLegend entries={segmentLegend} />

        {activeItem && (
          <BarChartComparisonStrip
            activeItem={activeItem}
            baselineItem={baselineItem}
            isBaselineSelected={activeRowIdx === baselineIndex}
            peakAbsValue={peakAbsValue}
            unit={unit}
          />
        )}
      </div>
    </div>
  );
}
