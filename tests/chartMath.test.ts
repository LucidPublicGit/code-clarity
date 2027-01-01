import { describe, expect, it } from 'vitest';
import {
  computeBarGeometry,
  computeChartDelta,
  computeNiceDomain,
  formatChartValue,
} from '@/lib/chartMath';

describe('src/lib/chartMath', () => {
  describe('computeNiceDomain', () => {
    it('computes clean 1-2-5 ticks for normal positive integer datasets', () => {
      const domain = computeNiceDomain([1, 81, 129]);

      expect(domain.min).toBe(0);
      expect(domain.max).toBeGreaterThanOrEqual(129);
      expect(domain.zeroPct).toBe(0);
      expect(domain.hasNegative).toBe(false);
      expect(domain.isAllZero).toBe(false);
      expect(domain.ticks[0]).toBe(0);
      expect(domain.ticks[domain.ticks.length - 1]).toBe(domain.max);
      expect(domain.ticks.length).toBeGreaterThanOrEqual(3);
      expect(domain.ticks.length).toBeLessThanOrEqual(9);

      // Verify uniform 1-2-5 step size
      const step = domain.ticks[1] - domain.ticks[0];
      expect(step).toBeGreaterThan(0);
      for (let i = 1; i < domain.ticks.length; i++) {
        expect(domain.ticks[i] - domain.ticks[i - 1]).toBeCloseTo(step, 10);
      }
      const normalizedMantissa = step / Math.pow(10, Math.floor(Math.log10(step)));
      expect([1, 2, 5]).toContain(Number(normalizedMantissa.toPrecision(6)));
    });

    it('preserves sub-1 decimal ceilings without crushing small values to 1', () => {
      const domain = computeNiceDomain([0.05, 0.2]);

      expect(domain.min).toBe(0);
      expect(domain.max).toBeGreaterThanOrEqual(0.2);
      expect(domain.max).toBeLessThanOrEqual(0.25);
      expect(domain.zeroPct).toBe(0);
      expect(domain.hasNegative).toBe(false);
      expect(domain.isAllZero).toBe(false);
      expect(domain.ticks[0]).toBe(0);
      expect(domain.ticks[domain.ticks.length - 1]).toBe(domain.max);

      // Very small decimals also scale proportionally
      const tinyDomain = computeNiceDomain([0.002, 0.008]);
      expect(tinyDomain.min).toBe(0);
      expect(tinyDomain.max).toBeGreaterThanOrEqual(0.008);
      expect(tinyDomain.max).toBeLessThanOrEqual(0.01);
    });

    it('handles diverging positive and negative datasets with accurate zeroPct and 0 tick', () => {
      const domain = computeNiceDomain([-40, 20, 80]);

      expect(domain.min).toBeLessThanOrEqual(-40);
      expect(domain.max).toBeGreaterThanOrEqual(80);
      expect(domain.hasNegative).toBe(true);
      expect(domain.isAllZero).toBe(false);
      expect(domain.ticks).toContain(0);
      expect(domain.zeroPct).toBeGreaterThan(0);
      expect(domain.zeroPct).toBeLessThan(100);

      const expectedZeroPct = ((0 - domain.min) / (domain.max - domain.min)) * 100;
      expect(domain.zeroPct).toBeCloseTo(expectedZeroPct, 6);
    });

    it('anchors all-negative datasets at max === 0 with zeroPct === 100', () => {
      const domain = computeNiceDomain([-50, -10]);

      expect(domain.max).toBe(0);
      expect(domain.min).toBeLessThanOrEqual(-50);
      expect(domain.zeroPct).toBe(100);
      expect(domain.hasNegative).toBe(true);
      expect(domain.isAllZero).toBe(false);
      expect(domain.ticks[domain.ticks.length - 1]).toBe(0);
    });

    it('handles empty, all-zero, and non-finite datasets gracefully', () => {
      for (const dataset of [[], [0, 0, 0], [Number.NaN, Number.POSITIVE_INFINITY]]) {
        const domain = computeNiceDomain(dataset);
        expect(domain.isAllZero).toBe(true);
        expect(domain.min).toBe(0);
        expect(domain.max).toBe(1);
        expect(domain.zeroPct).toBe(0);
        expect(domain.hasNegative).toBe(false);
        expect(domain.ticks).toEqual([0, 0.5, 1]);
      }
    });

    it('expands domain bounds to contain optional targetValue without clipping', () => {
      const expandedMax = computeNiceDomain([10, 20], 50);
      expect(expandedMax.min).toBe(0);
      expect(expandedMax.max).toBeGreaterThanOrEqual(50);
      expect(expandedMax.hasNegative).toBe(false);

      const expandedNeg = computeNiceDomain([10, 20], -15);
      expect(expandedNeg.min).toBeLessThanOrEqual(-15);
      expect(expandedNeg.max).toBeGreaterThanOrEqual(20);
      expect(expandedNeg.hasNegative).toBe(true);
      expect(expandedNeg.ticks).toContain(0);

      // All-zero bars with a positive target still expand scale for the reference line
      const zeroBarsWithTarget = computeNiceDomain([0, 0], 10);
      expect(zeroBarsWithTarget.isAllZero).toBe(true);
      expect(zeroBarsWithTarget.max).toBeGreaterThanOrEqual(10);
    });
  });

  describe('formatChartValue', () => {
    it('formats integers with thousand separators, sub-1 decimals, zero, and negatives', () => {
      expect(formatChartValue(1280)).toBe('1,280');
      expect(formatChartValue(1000000)).toBe('1,000,000');
      expect(formatChartValue(0.05)).toBe('0.05');
      expect(formatChartValue(0.125)).toBe('0.125');
      expect(formatChartValue(0.0005)).toBe('0.0005');
      expect(formatChartValue(0)).toBe('0');
      expect(formatChartValue(-0)).toBe('0');
      expect(formatChartValue(-42)).toBe('-42');
      expect(formatChartValue(-1280.5)).toBe('-1,280.5');
      expect(formatChartValue(Number.NaN)).toBe('0');
      expect(formatChartValue(Number.POSITIVE_INFINITY)).toBe('0');
    });

    it('appends optional units cleanly with special handling for %', () => {
      expect(formatChartValue(1280, 'bits')).toBe('1,280 bits');
      expect(formatChartValue(0.4, 'corrections/min')).toBe('0.4 corrections/min');
      expect(formatChartValue(95, '%')).toBe('95%');
      expect(formatChartValue(-12.5, '%')).toBe('-12.5%');
      expect(formatChartValue(42, '   ')).toBe('42');
    });
  });

  describe('computeBarGeometry', () => {
    it('returns exact zero width and isZero === true for value === 0 (never inflated to 2%)', () => {
      const positiveDomain = computeNiceDomain([0, 100]);
      const zeroGeom = computeBarGeometry(0, positiveDomain);
      expect(zeroGeom).toEqual({
        startPct: 0,
        widthPct: 0,
        isZero: true,
        isNegative: false,
      });

      const divergingDomain = computeNiceDomain([-50, 50]);
      const divergingZero = computeBarGeometry(0, divergingDomain);
      expect(divergingZero.widthPct).toBe(0);
      expect(divergingZero.isZero).toBe(true);
      expect(divergingZero.isNegative).toBe(false);
      expect(divergingZero.startPct).toBe(divergingDomain.zeroPct);
    });

    it('extends negative bars leftward from zeroPct so startPct + widthPct === zeroPct', () => {
      const domain = computeNiceDomain([-40, 20, 80]);
      const negGeom = computeBarGeometry(-40, domain);

      expect(negGeom.isNegative).toBe(true);
      expect(negGeom.isZero).toBe(false);
      expect(negGeom.widthPct).toBeGreaterThan(0);
      expect(negGeom.startPct + negGeom.widthPct).toBeCloseTo(domain.zeroPct, 6);

      const expectedWidth = (40 / (domain.max - domain.min)) * 100;
      expect(negGeom.widthPct).toBeCloseTo(expectedWidth, 6);
    });

    it('anchors positive bars at zeroPct with proportional widthPct', () => {
      const domain = computeNiceDomain([-40, 20, 80]);
      const posGeom = computeBarGeometry(80, domain);

      expect(posGeom.isNegative).toBe(false);
      expect(posGeom.isZero).toBe(false);
      expect(posGeom.startPct).toBe(domain.zeroPct);

      const expectedWidth = (80 / (domain.max - domain.min)) * 100;
      expect(posGeom.widthPct).toBeCloseTo(expectedWidth, 6);

      // Non-finite input degrades safely to zero
      const nanGeom = computeBarGeometry(Number.NaN, domain);
      expect(nanGeom.isZero).toBe(true);
      expect(nanGeom.widthPct).toBe(0);
    });
  });

  describe('computeChartDelta', () => {
    it('returns null for multi-item categorical charts without explicit baselineIndex or showDelta', () => {
      const categoricalItems = [
        { label: 'Walking', value: 1 },
        { label: 'Dash', value: 81 },
        { label: 'Unconditional', value: 129 },
      ];

      expect(computeChartDelta(categoricalItems, { unit: 'bits' })).toBeNull();
      // Even with showDelta: true, 3+ items without baselineIndex must NOT guess last - first
      expect(computeChartDelta(categoricalItems, { unit: 'bits', showDelta: true })).toBeNull();
      // 2 items without showDelta or baselineIndex also returns null
      expect(
        computeChartDelta(
          [
            { label: 'A', value: 10 },
            { label: 'B', value: 20 },
          ],
          { unit: 'ms' }
        )
      ).toBeNull();
    });

    it('computes improved negative delta with explicit baselineIndex: 0 and higherIsBetter: false', () => {
      const items = [
        { label: 'Naive Unconditional', value: 129 },
        { label: 'CL Dash Frame', value: 81 },
        { label: 'CL Walking Frame', value: 1 },
      ];
      const delta = computeChartDelta(items, {
        unit: 'bits',
        baselineIndex: 0,
        higherIsBetter: false,
      });

      expect(delta).not.toBeNull();
      expect(delta?.diff).toBe(-128);
      expect(delta?.pct).toBe(-99);
      expect(delta?.formattedDiff).toBe('-128 bits');
      expect(delta?.formattedPct).toBe('-99%');
      expect(delta?.label).toBe('-128 bits (-99%)');
      expect(delta?.sentiment).toBe('improved');
      expect(delta?.baselineLabel).toBe('Naive Unconditional');
      expect(delta?.comparedLabel).toBe('CL Walking Frame');
    });

    it('computes improved positive delta when higherIsBetter: true', () => {
      const delta = computeChartDelta(
        [
          { label: 'Before', value: 10 },
          { label: 'After', value: 25 },
        ],
        {
          unit: 'ops/s',
          baselineIndex: 0,
          higherIsBetter: true,
        }
      );

      expect(delta).not.toBeNull();
      expect(delta?.diff).toBe(15);
      expect(delta?.pct).toBe(150);
      expect(delta?.formattedPct).toBe('+150%');
      expect(delta?.sentiment).toBe('improved');
    });

    it('detects regressions accurately for both lower-is-better and higher-is-better metrics', () => {
      const latencyRegression = computeChartDelta(
        [
          { label: 'Before', value: 10 },
          { label: 'After', value: 20 },
        ],
        {
          unit: 'ms',
          baselineIndex: 0,
          higherIsBetter: false,
        }
      );
      expect(latencyRegression?.diff).toBe(10);
      expect(latencyRegression?.pct).toBe(100);
      expect(latencyRegression?.sentiment).toBe('regressed');

      const throughputRegression = computeChartDelta(
        [
          { label: 'Before', value: 20 },
          { label: 'After', value: 10 },
        ],
        {
          unit: 'fps',
          baselineIndex: 0,
          higherIsBetter: true,
        }
      );
      expect(throughputRegression?.diff).toBe(-10);
      expect(throughputRegression?.pct).toBe(-50);
      expect(throughputRegression?.sentiment).toBe('regressed');
    });

    it('handles zero baseline without producing Infinity or NaN, and respects showDelta: false', () => {
      const zeroBase = computeChartDelta(
        [
          { label: 'Baseline', value: 0 },
          { label: 'New', value: 5 },
        ],
        {
          unit: 'ms',
          showDelta: true,
          higherIsBetter: false,
        }
      );

      expect(zeroBase).not.toBeNull();
      expect(zeroBase?.diff).toBe(5);
      expect(zeroBase?.pct).toBeNull();
      expect(zeroBase?.formattedPct).toBeNull();
      expect(zeroBase?.label).toBe('+5 ms');
      expect(zeroBase?.label).not.toContain('Infinity');
      expect(zeroBase?.label).not.toContain('NaN');

      // Explicit showDelta: false suppresses delta even with valid baselineIndex
      expect(
        computeChartDelta(
          [
            { label: 'Before', value: 10 },
            { label: 'After', value: 5 },
          ],
          { unit: 'ms', baselineIndex: 0, showDelta: false }
        )
      ).toBeNull();

      // Equal values yield neutral sentiment
      const unchanged = computeChartDelta(
        [
          { label: 'Before', value: 10 },
          { label: 'After', value: 10 },
        ],
        { unit: 'ms', showDelta: true }
      );
      expect(unchanged?.diff).toBe(0);
      expect(unchanged?.pct).toBe(0);
      expect(unchanged?.sentiment).toBe('neutral');
    });
  });
});
