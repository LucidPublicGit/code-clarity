import { describe, expect, it } from 'vitest';
import {
  formatHashRoute,
  parseHashRoute,
  type HashRoute,
} from '@/lib/urlHash';

describe('urlHash', () => {
  it('round-trips all supported routes', () => {
    const routes: HashRoute[] = [
      { tab: 'overview' },
      { tab: 'flow' },
      { tab: 'concepts' },
      { tab: 'concepts', conceptId: 'lock-free-ring' },
      { tab: 'debugger' },
      { tab: 'debugger', traceId: 'trace-1' },
      { tab: 'debugger', traceId: 'trace-1', stepIndex: 0 },
      { tab: 'debugger', traceId: 'trace-1', stepIndex: 12 },
      { tab: 'audit' },
      { tab: 'audit', auditSubtab: 'diff' },
      { tab: 'qa' },
      { tab: 'qa', qaId: 'qa-42' },
    ];

    for (const route of routes) {
      const formatted = formatHashRoute(route);
      expect(formatted.startsWith('#/')).toBe(true);
      expect(parseHashRoute(formatted)).toEqual(route);
    }
  });

  it('encodes and decodes special characters in route identifiers', () => {
    const route: HashRoute = {
      tab: 'concepts',
      conceptId: 'c++/raii & move',
    };
    const formatted = formatHashRoute(route);
    expect(formatted).toBe('#/concepts/c%2B%2B%2Fraii%20%26%20move');
    expect(parseHashRoute(formatted)).toEqual(route);
  });

  it('formats specific expected hash strings', () => {
    expect(formatHashRoute({ tab: 'overview' })).toBe('#/overview');
    expect(formatHashRoute({ tab: 'concepts', conceptId: 'c1' })).toBe('#/concepts/c1');
    expect(formatHashRoute({ tab: 'flow' })).toBe('#/flow');
    expect(
      formatHashRoute({ tab: 'debugger', traceId: 't1', stepIndex: 3 })
    ).toBe('#/debugger/t1/3');
    expect(formatHashRoute({ tab: 'audit', auditSubtab: 'checklist' })).toBe(
      '#/audit/checklist'
    );
    expect(formatHashRoute({ tab: 'qa', qaId: 'q7' })).toBe('#/qa/q7');
  });

  it('ignores negative or non-integer stepIndex when formatting debugger routes', () => {
    expect(
      formatHashRoute({ tab: 'debugger', traceId: 't1', stepIndex: -1 })
    ).toBe('#/debugger/t1');
    expect(
      formatHashRoute({ tab: 'debugger', traceId: 't1', stepIndex: 2.5 })
    ).toBe('#/debugger/t1');
  });

  it('returns null for empty, unknown, or malformed hashes', () => {
    expect(parseHashRoute('')).toBeNull();
    expect(parseHashRoute('   ')).toBeNull();
    expect(parseHashRoute('#')).toBeNull();
    expect(parseHashRoute('#/')).toBeNull();
    expect(parseHashRoute('#/unknown')).toBeNull();
    expect(parseHashRoute('#/settings/theme')).toBeNull();
    expect(parseHashRoute('#/debugger/trace-1/not-a-number')).toBeNull();
    expect(parseHashRoute('#/debugger/trace-1/-3')).toBeNull();
    expect(parseHashRoute('#/concepts/%E0%A4%A')).toBeNull();
  });

  it('handles trailing slashes gracefully', () => {
    expect(parseHashRoute('#/overview/')).toEqual({ tab: 'overview' });
    expect(parseHashRoute('#/concepts/abc/')).toEqual({
      tab: 'concepts',
      conceptId: 'abc',
    });
  });
});
