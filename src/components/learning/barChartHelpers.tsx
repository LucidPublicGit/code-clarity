import type { LearningBlock } from '@shared/schema';
import { formatChartValue } from '@/lib/chartMath';

export type BarChartItem = Extract<LearningBlock, { type: 'bar-chart' }>['items'][number];
export type BarTone = 'sky' | 'emerald' | 'amber' | 'rose' | 'violet';

const BAR_TONES: Record<
  BarTone,
  { fill: string; soft: string; border: string; swatchClass: string }
> = {
  sky: {
    fill: 'var(--cc-accent)',
    soft: 'var(--cc-accent-soft)',
    border: 'var(--cc-accent-border)',
    swatchClass: 'bg-[var(--cc-accent)]',
  },
  emerald: {
    fill: 'var(--cc-positive)',
    soft: 'var(--cc-positive-soft)',
    border: 'var(--cc-positive-border)',
    swatchClass: 'bg-[var(--cc-positive)]',
  },
  amber: {
    fill: 'var(--cc-signal)',
    soft: 'var(--cc-signal-soft)',
    border: 'var(--cc-signal-border)',
    swatchClass: 'bg-[var(--cc-signal)]',
  },
  rose: {
    fill: 'var(--cc-danger)',
    soft: 'var(--cc-danger-soft)',
    border: 'var(--cc-danger-border)',
    swatchClass: 'bg-[var(--cc-danger)]',
  },
  violet: {
    fill: 'var(--cc-violet)',
    soft: 'var(--cc-violet-soft)',
    border: 'var(--cc-violet-border)',
    swatchClass: 'bg-[var(--cc-violet)]',
  },
};

export function getBarTone(tone?: BarTone) {
  return BAR_TONES[tone ?? 'sky'] ?? BAR_TONES.sky;
}

const VALUE_CHAR_PX = 7.6;
const LABEL_CHAR_PX = 7.6;
const BASELINE_BADGE_PX = 78;
const HEADER_COLLISION_PAD = 18;

/**
 * Computes a collision-safe label string for a bar chart row given the exact plot width,
 * formatted value width, and optional `[baseline]` badge width.
 */
export function fitBarRowLabel(
  label: string,
  formattedValue: string,
  unit: string,
  isBaseline: boolean,
  plotWidth: number
): { text: string; truncated: boolean } {
  const fullValueText = unit ? `${formattedValue} ${unit}` : formattedValue;
  const valueLabelWidth = Math.ceil(fullValueText.length * VALUE_CHAR_PX) + 12;
  const baselineWidth = isBaseline ? BASELINE_BADGE_PX : 0;
  const availableLabelPx = Math.max(
    84,
    plotWidth - valueLabelWidth - baselineWidth - HEADER_COLLISION_PAD
  );
  const maxLabelChars = Math.max(10, Math.floor(availableLabelPx / LABEL_CHAR_PX));
  const truncated = label.length > maxLabelChars;
  const text = truncated ? `${label.slice(0, Math.max(1, maxLabelChars - 1)).trimEnd()}…` : label;
  return { text, truncated };
}

export function BarChartLegend({
  entries,
}: {
  entries: Array<{ label: string; tone: BarTone }>;
}) {
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-[var(--cc-border-subtle)] text-[11px] text-[var(--cc-text-secondary)]">
      <span className="font-mono uppercase tracking-wider text-[10px] text-[var(--cc-text-muted)]">
        Breakdown
      </span>
      {entries.map((entry) => (
        <span key={entry.label} className="inline-flex items-center gap-1.5">
          <span
            className={`w-2.5 h-2.5 rounded-sm shrink-0 ${getBarTone(entry.tone).swatchClass}`}
            aria-hidden="true"
          />
          <span>{entry.label}</span>
        </span>
      ))}
    </div>
  );
}

export function BarChartComparisonStrip({
  activeItem,
  baselineItem,
  isBaselineSelected,
  peakAbsValue,
  unit,
}: {
  activeItem: BarChartItem;
  baselineItem: BarChartItem | null;
  isBaselineSelected: boolean;
  peakAbsValue: number;
  unit: string;
}) {
  const activeVsBaseline =
    baselineItem && !isBaselineSelected
      ? (() => {
          const diff = activeItem.value - baselineItem.value;
          const pct =
            baselineItem.value !== 0
              ? Math.round((diff / Math.abs(baselineItem.value)) * 100)
              : null;
          const sign = diff > 0 ? '+' : diff < 0 ? '-' : '';
          const diffLabel = `${sign}${formatChartValue(Math.abs(diff), unit)}`;
          const ratio =
            activeItem.value > 0 && baselineItem.value > 0
              ? baselineItem.value / activeItem.value
              : null;
          const ratioLabel =
            ratio && ratio >= 1.5
              ? `${formatChartValue(ratio)}× lower`
              : ratio && ratio <= 0.67
                ? `${formatChartValue(1 / ratio)}× higher`
                : null;
          return {
            diffLabel,
            pctLabel: pct !== null ? `${pct > 0 ? '+' : ''}${pct}%` : null,
            ratioLabel,
          };
        })()
      : null;

  return (
    <div
      aria-live="polite"
      className="rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] px-3 py-2 text-xs space-y-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-[var(--cc-text-primary)]">{activeItem.label}</span>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
          <span className="text-[var(--cc-text-primary)] font-semibold">
            {formatChartValue(activeItem.value, unit)}
          </span>
          {peakAbsValue > 0 && (
            <span className="text-[var(--cc-text-muted)]">
              {Math.round((Math.abs(activeItem.value) / peakAbsValue) * 100)}% of peak
            </span>
          )}
          {activeVsBaseline && baselineItem && (
            <span className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[var(--cc-accent)]">
              vs {baselineItem.label}: {activeVsBaseline.diffLabel}
              {activeVsBaseline.pctLabel ? ` (${activeVsBaseline.pctLabel})` : ''}
              {activeVsBaseline.ratioLabel ? ` · ${activeVsBaseline.ratioLabel}` : ''}
            </span>
          )}
        </div>
      </div>
      {activeItem.segments && activeItem.segments.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-[var(--cc-text-secondary)]">
          {activeItem.segments.map((seg, segIdx) => (
            <span key={`${seg.label}-${segIdx}`} className="inline-flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-xs ${getBarTone(seg.tone ?? activeItem.tone).swatchClass}`}
                aria-hidden="true"
              />
              <span>
                {seg.label}: {formatChartValue(seg.value, unit)}
              </span>
            </span>
          ))}
        </div>
      )}
      {activeItem.detail && (
        <p className="text-[11px] text-[var(--cc-text-muted)] leading-relaxed">
          {activeItem.detail}
        </p>
      )}
    </div>
  );
}
