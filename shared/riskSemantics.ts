/**
 * Canonical risk disposition semantics shared across Overview, Diff Browser,
 * Debugger, Audit & Review, Presentation Mode, and Review Summary Exports.
 *
 * Pure and dependency-free (safe for browser, server, and CLI targets).
 * Preserves 100% compatibility with v1.0 schema `AssumptionItem['status']`
 * (`'flagged' | 'unverified' | 'verified'`).
 */

import type { AssumptionItem } from './schema';

export type RiskStatus = AssumptionItem['status'];
export type RiskTone = 'danger' | 'signal' | 'positive';

export interface RiskStatusMeta {
  status: RiskStatus;
  /** Short badge label (e.g. "TODO", "Needs Check", "Handled"). */
  shortLabel: string;
  /** Plain-English disposition label (e.g. "Action Needed (TODO)", "Needs Check", "Handled in Diff"). */
  label: string;
  /** Concise column subtitle for the Severity x Status matrix. */
  columnSubtitle: string;
  /** Context-aware heading for `guardOrMitigation` based on status. */
  mitigationHeading: string;
  /** Semantic tone token for visual hierarchy. */
  tone: RiskTone;
  /** Action-first sort priority: 0 = flagged (TODO), 1 = unverified (Check), 2 = verified (Handled). */
  sortRank: number;
  /** True when code work or reviewer verification is still pending. */
  isPending: boolean;
  /** True when the safeguard/fix is already verified in the diff. */
  isHandled: boolean;
}

export const RISK_STATUS_META: Record<RiskStatus, RiskStatusMeta> = {
  flagged: {
    status: 'flagged',
    shortLabel: 'TODO',
    label: 'Action Needed (TODO)',
    columnSubtitle: 'Fix pending',
    mitigationHeading: 'Required Fix (TODO)',
    tone: 'danger',
    sortRank: 0,
    isPending: true,
    isHandled: false,
  },
  unverified: {
    status: 'unverified',
    shortLabel: 'Needs Check',
    label: 'Needs Check',
    columnSubtitle: 'Unverified',
    mitigationHeading: 'Guard / Check Needed',
    tone: 'signal',
    sortRank: 1,
    isPending: true,
    isHandled: false,
  },
  verified: {
    status: 'verified',
    shortLabel: 'Handled',
    label: 'Handled in Diff',
    columnSubtitle: 'Mitigated',
    mitigationHeading: 'Handled in Changes',
    tone: 'positive',
    sortRank: 2,
    isPending: false,
    isHandled: true,
  },
};

const SEVERITY_RANK: Record<AssumptionItem['severity'], number> = {
  high: 0,
  medium: 1,
  low: 2,
};

const SEVERITY_SHORT_LABEL: Record<AssumptionItem['severity'], string> = {
  high: 'High',
  medium: 'Med',
  low: 'Low',
};

export function getRiskStatusMeta(status: RiskStatus): RiskStatusMeta {
  return RISK_STATUS_META[status] ?? RISK_STATUS_META.unverified;
}

export function isRiskPending(item: Pick<AssumptionItem, 'status'>): boolean {
  return item.status !== 'verified';
}

export function isRiskHandled(item: Pick<AssumptionItem, 'status'>): boolean {
  return item.status === 'verified';
}

/**
 * Returns true when an assumption represents an open critical/actionable risk:
 * - Any `flagged` item (explicit TODO / fix pending), OR
 * - Any `high`-severity `unverified` item (high-impact invariant still needing verification).
 *
 * Already `verified` (Handled in Diff) safeguards return `false`.
 */
export function isOpenCriticalRisk(
  item: Pick<AssumptionItem, 'severity' | 'status'>
): boolean {
  return item.status === 'flagged' || (item.severity === 'high' && item.status === 'unverified');
}

/**
 * Stably sorts risks action-first:
 * 1. Status priority (`flagged` TODO -> `unverified` Needs Check -> `verified` Handled)
 * 2. Severity (`high` -> `medium` -> `low`)
 * 3. Original array order (stable tie-breaker)
 */
export function sortRisksActionFirst<
  T extends Pick<AssumptionItem, 'severity' | 'status'>,
>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      statusRank: getRiskStatusMeta(item.status).sortRank,
      severityRank: SEVERITY_RANK[item.severity] ?? 1,
    }))
    .sort(
      (a, b) =>
        a.statusRank - b.statusRank ||
        a.severityRank - b.severityRank ||
        a.index - b.index
    )
    .map((entry) => entry.item);
}

export interface RiskDispositionSummary {
  total: number;
  /** Count of `flagged` risks (explicit TODO / fix pending). */
  todoCount: number;
  /** Count of `unverified` risks (still need reviewer verification). */
  needsCheckCount: number;
  /** Count of `verified` risks (already handled/mitigated in the diff). */
  handledCount: number;
  /** Total pending risks (`todoCount + needsCheckCount`). */
  pendingCount: number;
  /** Open critical risks (`flagged` or `high` + `unverified`). */
  openCriticalCount: number;
  /** High-severity risks that are not yet verified (`high` + `flagged|unverified`). */
  highPendingCount: number;
}

export function summarizeRiskDispositions(
  items: readonly Pick<AssumptionItem, 'severity' | 'status'>[] | undefined
): RiskDispositionSummary {
  const list = items ?? [];
  let todoCount = 0;
  let needsCheckCount = 0;
  let handledCount = 0;
  let openCriticalCount = 0;
  let highPendingCount = 0;

  for (const item of list) {
    if (item.status === 'flagged') {
      todoCount += 1;
    } else if (item.status === 'verified') {
      handledCount += 1;
    } else {
      needsCheckCount += 1;
    }

    if (isOpenCriticalRisk(item)) {
      openCriticalCount += 1;
    }
    if (item.severity === 'high' && item.status !== 'verified') {
      highPendingCount += 1;
    }
  }

  return {
    total: list.length,
    todoCount,
    needsCheckCount,
    handledCount,
    pendingCount: todoCount + needsCheckCount,
    openCriticalCount,
    highPendingCount,
  };
}

/**
 * Formats a concise, WCAG-friendly inline risk badge label that always pairs
 * disposition status with severity so pending TODOs stand out and handled
 * safeguards visually recede.
 */
export function formatInlineRiskBadgeLabel(
  severity: AssumptionItem['severity'],
  status: RiskStatus
): string {
  const sev = SEVERITY_SHORT_LABEL[severity] ?? 'Med';
  if (status === 'flagged') return `${sev} · TODO`;
  if (status === 'unverified') return `${sev} · Check`;
  return 'Handled';
}
