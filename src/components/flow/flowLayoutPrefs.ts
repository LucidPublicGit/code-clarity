import {
  DEFAULT_BOTTOM_HEIGHT_PCT,
  DEFAULT_RIGHT_WIDTH_PX,
  MAX_BOTTOM_HEIGHT_PCT,
  MAX_RIGHT_WIDTH_PX,
  MIN_BOTTOM_HEIGHT_PCT,
  MIN_RIGHT_WIDTH_PX,
  type FlowCodeContextMode,
  type FlowInspectorDock,
} from './flowTypes';

export interface FlowLayoutPrefs {
  dock: FlowInspectorDock;
  bottomHeightPct: number;
  rightWidthPx: number;
  wrapLines: boolean;
  contextMode: FlowCodeContextMode;
}

export const FLOW_LAYOUT_PREFS_STORAGE_KEY = 'code-clarity.flow-layout-prefs.v1';

export const DEFAULT_FLOW_LAYOUT_PREFS: FlowLayoutPrefs = {
  dock: 'bottom',
  bottomHeightPct: DEFAULT_BOTTOM_HEIGHT_PCT,
  rightWidthPx: DEFAULT_RIGHT_WIDTH_PX,
  wrapLines: true,
  contextMode: 'step',
};

function isValidDock(value: unknown): value is FlowInspectorDock {
  return value === 'bottom' || value === 'right';
}

function isValidContextMode(value: unknown): value is FlowCodeContextMode {
  return value === 'step' || value === 'expanded' || value === 'full';
}

export function clampBottomHeightPct(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_BOTTOM_HEIGHT_PCT;
  }
  return Math.round(
    Math.min(MAX_BOTTOM_HEIGHT_PCT, Math.max(MIN_BOTTOM_HEIGHT_PCT, value))
  );
}

export function clampRightWidthPx(value: number, maxAllowed?: number): number {
  const upperBound =
    typeof maxAllowed === 'number' && Number.isFinite(maxAllowed) && maxAllowed > 0
      ? Math.min(MAX_RIGHT_WIDTH_PX, Math.floor(maxAllowed))
      : MAX_RIGHT_WIDTH_PX;
  const lowerBound = Math.min(MIN_RIGHT_WIDTH_PX, upperBound);
  const candidate = Number.isFinite(value) ? value : DEFAULT_RIGHT_WIDTH_PX;
  return Math.round(Math.min(upperBound, Math.max(lowerBound, candidate)));
}

export function loadFlowLayoutPrefs(): FlowLayoutPrefs {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_FLOW_LAYOUT_PREFS };
  }

  try {
    const raw = window.localStorage.getItem(FLOW_LAYOUT_PREFS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_FLOW_LAYOUT_PREFS };
    }

    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ...DEFAULT_FLOW_LAYOUT_PREFS };
    }

    const record = parsed as Record<string, unknown>;

    const dock: FlowInspectorDock = isValidDock(record.dock)
      ? record.dock
      : DEFAULT_FLOW_LAYOUT_PREFS.dock;

    const bottomHeightPct =
      typeof record.bottomHeightPct === 'number' && Number.isFinite(record.bottomHeightPct)
        ? clampBottomHeightPct(record.bottomHeightPct)
        : DEFAULT_FLOW_LAYOUT_PREFS.bottomHeightPct;

    const rightWidthPx =
      typeof record.rightWidthPx === 'number' && Number.isFinite(record.rightWidthPx)
        ? clampRightWidthPx(record.rightWidthPx)
        : DEFAULT_FLOW_LAYOUT_PREFS.rightWidthPx;

    const wrapLines =
      typeof record.wrapLines === 'boolean'
        ? record.wrapLines
        : DEFAULT_FLOW_LAYOUT_PREFS.wrapLines;

    const contextMode: FlowCodeContextMode = isValidContextMode(record.contextMode)
      ? record.contextMode
      : DEFAULT_FLOW_LAYOUT_PREFS.contextMode;

    return {
      dock,
      bottomHeightPct,
      rightWidthPx,
      wrapLines,
      contextMode,
    };
  } catch {
    return { ...DEFAULT_FLOW_LAYOUT_PREFS };
  }
}

export function saveFlowLayoutPrefs(
  prefs: FlowLayoutPrefs,
  options: { includeBottomHeight?: boolean } = {}
): void {
  if (typeof window === 'undefined') {
    return;
  }

  const { includeBottomHeight = true } = options;
  const sanitized: Partial<FlowLayoutPrefs> = {
    dock: isValidDock(prefs.dock) ? prefs.dock : DEFAULT_FLOW_LAYOUT_PREFS.dock,
    ...(includeBottomHeight
      ? { bottomHeightPct: clampBottomHeightPct(prefs.bottomHeightPct) }
      : {}),
    rightWidthPx: clampRightWidthPx(prefs.rightWidthPx),
    wrapLines:
      typeof prefs.wrapLines === 'boolean'
        ? prefs.wrapLines
        : DEFAULT_FLOW_LAYOUT_PREFS.wrapLines,
    contextMode: isValidContextMode(prefs.contextMode)
      ? prefs.contextMode
      : DEFAULT_FLOW_LAYOUT_PREFS.contextMode,
  };

  try {
    window.localStorage.setItem(FLOW_LAYOUT_PREFS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota or private-browsing security errors.
  }
}
