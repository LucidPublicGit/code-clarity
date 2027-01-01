export type HashTab = 'overview' | 'concepts' | 'flow' | 'diff' | 'debugger' | 'audit' | 'qa';

export interface HashRoute {
  tab: HashTab;
  conceptId?: string;
  fileId?: string;
  traceId?: string;
  stepIndex?: number;
  auditSubtab?: string;
  qaId?: string;
}

const VALID_TABS = new Set<HashTab>([
  'overview',
  'concepts',
  'flow',
  'diff',
  'debugger',
  'audit',
  'qa',
]);

function safeDecode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export function parseHashRoute(hash: string): HashRoute | null {
  const trimmed = hash.trim();
  if (!trimmed || trimmed === '#' || trimmed === '#/') {
    return null;
  }

  const withoutHash = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  const normalized = withoutHash.startsWith('/') ? withoutHash.slice(1) : withoutHash;
  if (!normalized) {
    return null;
  }

  const rawSegments = normalized.split('/').filter((segment) => segment.length > 0);
  if (rawSegments.length === 0) {
    return null;
  }

  const tab = rawSegments[0] as HashTab;
  if (!VALID_TABS.has(tab)) {
    return null;
  }

  switch (tab) {
    case 'overview':
      return { tab: 'overview' };

    case 'flow':
      return { tab: 'flow' };

    case 'diff': {
      if (rawSegments.length < 2) {
        return { tab: 'diff' };
      }
      const fileId = safeDecode(rawSegments[1]);
      if (fileId === null) return null;
      return { tab: 'diff', fileId };
    }

    case 'concepts': {
      if (rawSegments.length < 2) {
        return { tab: 'concepts' };
      }
      const conceptId = safeDecode(rawSegments[1]);
      if (conceptId === null) return null;
      return { tab: 'concepts', conceptId };
    }

    case 'debugger': {
      if (rawSegments.length < 2) {
        return { tab: 'debugger' };
      }
      const traceId = safeDecode(rawSegments[1]);
      if (traceId === null) return null;
      if (rawSegments.length < 3) {
        return { tab: 'debugger', traceId };
      }
      const stepRaw = rawSegments[2];
      if (!/^\d+$/.test(stepRaw)) {
        return null;
      }
      const stepIndex = Number.parseInt(stepRaw, 10);
      return { tab: 'debugger', traceId, stepIndex };
    }

    case 'audit': {
      if (rawSegments.length < 2) {
        return { tab: 'audit' };
      }
      const auditSubtab = safeDecode(rawSegments[1]);
      if (auditSubtab === null) return null;
      return { tab: 'audit', auditSubtab };
    }

    case 'qa': {
      if (rawSegments.length < 2) {
        return { tab: 'qa' };
      }
      const qaId = safeDecode(rawSegments[1]);
      if (qaId === null) return null;
      return { tab: 'qa', qaId };
    }
  }
}

export function parseBundleQueryParam(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('bundle')?.trim();
    if (!raw || raw.includes('/') || raw.includes('\\') || raw.includes('..') || raw.includes('\0')) {
      return null;
    }
    return raw.endsWith('.clarity.json') ? raw : `${raw}.clarity.json`;
  } catch {
    return null;
  }
}

export function formatHashRoute(route: HashRoute): string {
  switch (route.tab) {
    case 'overview':
      return '#/overview';

    case 'flow':
      return '#/flow';

    case 'diff':
      return route.fileId ? `#/diff/${encodeURIComponent(route.fileId)}` : '#/diff';

    case 'concepts':
      return route.conceptId
        ? `#/concepts/${encodeURIComponent(route.conceptId)}`
        : '#/concepts';

    case 'debugger': {
      if (!route.traceId) {
        return '#/debugger';
      }
      const encodedTrace = encodeURIComponent(route.traceId);
      if (
        typeof route.stepIndex === 'number' &&
        Number.isInteger(route.stepIndex) &&
        route.stepIndex >= 0
      ) {
        return `#/debugger/${encodedTrace}/${route.stepIndex}`;
      }
      return `#/debugger/${encodedTrace}`;
    }

    case 'audit':
      return route.auditSubtab
        ? `#/audit/${encodeURIComponent(route.auditSubtab)}`
        : '#/audit';

    case 'qa':
      return route.qaId ? `#/qa/${encodeURIComponent(route.qaId)}` : '#/qa';
  }
}
