export interface ChartDomain {
  min: number;
  max: number;
  ticks: number[];
  zeroPct: number;
  hasNegative: boolean;
  isAllZero: boolean;
}

export interface BarGeometry {
  startPct: number;
  widthPct: number;
  isZero: boolean;
  isNegative: boolean;
}

export interface ChartDeltaItem {
  label: string;
  value: number;
}

export interface ChartDeltaOptions {
  unit: string;
  baselineIndex?: number;
  higherIsBetter?: boolean;
  showDelta?: boolean;
}

export interface ChartDeltaResult {
  diff: number;
  pct: number | null;
  formattedDiff: string;
  formattedPct: string | null;
  label: string;
  sentiment: 'improved' | 'regressed' | 'neutral';
  baselineLabel: string;
  comparedLabel: string;
}

function cleanFloat(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const rounded = Number(value.toPrecision(12));
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Computes a nice 1-2-5 chart domain anchored at zero (so horizontal bars stay proportional),
 * supporting sub-1 decimals, negative/diverging datasets, all-zero/empty datasets, and
 * optional reference target values so target lines never clip off-chart.
 */
export function computeNiceDomain(values: readonly number[], targetValue?: number): ChartDomain {
  const finiteValues = values.filter((v) => Number.isFinite(v));
  const hasFiniteTarget = typeof targetValue === 'number' && Number.isFinite(targetValue);
  const allPoints = hasFiniteTarget ? [...finiteValues, targetValue] : finiteValues;

  const isAllZero = finiteValues.length === 0 || finiteValues.every((v) => v === 0);

  if (allPoints.length === 0 || allPoints.every((v) => v === 0)) {
    return {
      min: 0,
      max: 1,
      ticks: [0, 0.5, 1],
      zeroPct: 0,
      hasNegative: false,
      isAllZero: true,
    };
  }

  const rawMin = Math.min(0, ...allPoints);
  const rawMax = Math.max(0, ...allPoints);
  const span = rawMax - rawMin;
  const hasNegative = rawMin < 0;

  if (span <= 0) {
    return {
      min: 0,
      max: 1,
      ticks: [0, 0.5, 1],
      zeroPct: 0,
      hasNegative: false,
      isAllZero: true,
    };
  }

  const baseExp = Math.floor(Math.log10(span / 4));
  const niceMultipliers = [1, 2, 5];

  interface Candidate {
    step: number;
    minSteps: number;
    maxSteps: number;
    intervals: number;
    score: number;
  }

  let best: Candidate | null = null;

  for (let exp = baseExp - 1; exp <= baseExp + 2; exp++) {
    const scale = Math.pow(10, exp);
    for (const mult of niceMultipliers) {
      const step = cleanFloat(mult * scale);
      if (step <= 0 || !Number.isFinite(step)) continue;

      let minSteps = rawMin < 0 ? Math.floor(rawMin / step + 1e-9) : 0;
      let maxSteps = rawMax > 0 ? Math.ceil(rawMax / step - 1e-9) : 0;

      // Guarantee strict containment despite floating-point rounding
      if (cleanFloat(minSteps * step) > rawMin) minSteps -= 1;
      if (cleanFloat(maxSteps * step) < rawMax) maxSteps += 1;

      const intervals = maxSteps - minSteps;
      if (intervals < 2 || intervals > 8) continue;

      const coveredSpan = intervals * step;
      const wasteRatio = (coveredSpan - span) / span;
      // Prefer 3-5 intervals (4-6 ticks), penalize excess intervals or excessive empty headroom
      const intervalPenalty =
        intervals >= 3 && intervals <= 5
          ? Math.abs(intervals - 4) * 0.12
          : Math.abs(intervals - 4) * 0.45;
      const score = intervalPenalty + wasteRatio * 0.8;

      if (!best || score < best.score) {
        best = { step, minSteps, maxSteps, intervals, score };
      }
    }
  }

  // Fallback (should never trigger for finite non-zero spans, but keeps type & runtime airtight)
  const chosen: Candidate = best ?? (() => {
    const fallbackStep = cleanFloat(Math.pow(10, Math.floor(Math.log10(span))));
    const minSteps = rawMin < 0 ? Math.floor(rawMin / fallbackStep) : 0;
    const maxSteps = rawMax > 0 ? Math.ceil(rawMax / fallbackStep) : 0;
    return {
      step: fallbackStep,
      minSteps,
      maxSteps,
      intervals: Math.max(1, maxSteps - minSteps),
      score: 0,
    };
  })();

  const ticks: number[] = [];
  for (let i = chosen.minSteps; i <= chosen.maxSteps; i++) {
    ticks.push(cleanFloat(i * chosen.step));
  }

  const min = ticks[0];
  const max = ticks[ticks.length - 1];
  const range = max - min;
  const zeroPct = range > 0 ? cleanFloat(((0 - min) / range) * 100) : 0;

  return {
    min,
    max,
    ticks,
    zeroPct,
    hasNegative,
    isAllZero,
  };
}

/**
 * Formats numeric chart values cleanly with locale thousand separators and adaptive
 * fractional precision so sub-1 decimals preserve significant digits without trailing noise.
 */
export function formatChartValue(value: number, unit?: string): string {
  const normalized = Number.isFinite(value) ? cleanFloat(value) : 0;
  const abs = Math.abs(normalized);

  let maximumFractionDigits = 0;
  if (abs === 0) {
    maximumFractionDigits = 0;
  } else if (abs >= 100) {
    maximumFractionDigits = 1;
  } else if (abs >= 1) {
    maximumFractionDigits = 2;
  } else if (abs >= 0.01) {
    maximumFractionDigits = 3;
  } else {
    maximumFractionDigits = Math.min(6, Math.max(4, Math.ceil(-Math.log10(abs)) + 2));
  }

  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits,
  }).format(normalized);

  const trimmedUnit = unit?.trim();
  if (!trimmedUnit) return formatted;
  if (trimmedUnit === '%') return `${formatted}%`;
  return `${formatted} ${trimmedUnit}`;
}

/**
 * Computes exact proportional bar start/width percentages against a ChartDomain.
 * Zero always has widthPct === 0 (never inflated), and negative bars extend left from zeroPct.
 */
export function computeBarGeometry(value: number, domain: ChartDomain): BarGeometry {
  const safeVal = Number.isFinite(value) ? value : 0;
  if (safeVal === 0) {
    return {
      startPct: domain.zeroPct,
      widthPct: 0,
      isZero: true,
      isNegative: false,
    };
  }

  const range = domain.max - domain.min;
  if (range <= 0) {
    return {
      startPct: domain.zeroPct,
      widthPct: 0,
      isZero: true,
      isNegative: false,
    };
  }

  const rawPct = ((safeVal - domain.min) / range) * 100;
  const clampedPct = Math.max(0, Math.min(100, rawPct));

  if (safeVal < 0) {
    return {
      startPct: clampedPct,
      widthPct: Math.max(0, domain.zeroPct - clampedPct),
      isZero: false,
      isNegative: true,
    };
  }

  return {
    startPct: domain.zeroPct,
    widthPct: Math.max(0, clampedPct - domain.zeroPct),
    isZero: false,
    isNegative: false,
  };
}

/**
 * Computes a truthful chart delta ONLY when comparison intent is explicit:
 * 1. `baselineIndex` is a valid index with another item to compare against, OR
 * 2. `showDelta === true` AND `items.length === 2` (explicit 2-item Before → After comparison).
 * Never computes arbitrary `last - first` across 3+ categorical items without `baselineIndex`.
 */
export function computeChartDelta(
  items: readonly ChartDeltaItem[],
  options: ChartDeltaOptions
): ChartDeltaResult | null {
  if (items.length < 2) return null;
  if (options.showDelta === false) return null;

  const hasValidBaseline =
    typeof options.baselineIndex === 'number' &&
    Number.isInteger(options.baselineIndex) &&
    options.baselineIndex >= 0 &&
    options.baselineIndex < items.length;

  let baseIdx: number;
  let compIdx: number;

  if (hasValidBaseline) {
    baseIdx = options.baselineIndex as number;
    compIdx = baseIdx !== items.length - 1 ? items.length - 1 : 0;
  } else if (options.showDelta === true && items.length === 2) {
    baseIdx = 0;
    compIdx = 1;
  } else {
    return null;
  }

  const baselineItem = items[baseIdx];
  const comparedItem = items[compIdx];
  if (!Number.isFinite(baselineItem.value) || !Number.isFinite(comparedItem.value)) {
    return null;
  }

  const diff = cleanFloat(comparedItem.value - baselineItem.value);
  const rawPct =
    baselineItem.value !== 0
      ? Math.round((diff / Math.abs(baselineItem.value)) * 100)
      : null;
  const pct = rawPct !== null && Object.is(rawPct, -0) ? 0 : rawPct;

  const sign = diff > 0 ? '+' : diff < 0 ? '-' : '';
  const formattedDiff = `${sign}${formatChartValue(Math.abs(diff), options.unit)}`;
  const formattedPct = pct !== null ? `${pct > 0 ? '+' : ''}${pct}%` : null;
  const label = formattedPct !== null ? `${formattedDiff} (${formattedPct})` : formattedDiff;

  const higherIsBetter = options.higherIsBetter === true;
  let sentiment: ChartDeltaResult['sentiment'] = 'neutral';
  if (diff !== 0) {
    sentiment = higherIsBetter
      ? diff > 0
        ? 'improved'
        : 'regressed'
      : diff < 0
        ? 'improved'
        : 'regressed';
  }

  return {
    diff,
    pct,
    formattedDiff,
    formattedPct,
    label,
    sentiment,
    baselineLabel: baselineItem.label,
    comparedLabel: comparedItem.label,
  };
}
