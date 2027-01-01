import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  FileCode2,
  Flame,
  HelpCircle,
  RefreshCw,
  TrendingDown,
  X,
} from 'lucide-react';
import type {
  ClarityDocument,
  CodeFile,
  QAItem,
  RevisionDelta,
  RevisionFileDelta,
  RevisionRoundMetrics,
} from '@shared/schema';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import type { FileIndex } from './types';
import { baseName, formatShortDate, resolveFileByPath } from './shared';

export interface RevisionMultiplesMatrixProps {
  doc: ClarityDocument;
  revisions: RevisionDelta[];
  fileIndex: FileIndex | Map<string, CodeFile>;
  onJumpToFile: (fileId: string) => void;
  onJumpToQa?: (qaId: string) => void;
}

interface RoundCardModel {
  key: string;
  shortLabel: string;
  label: string;
  dateIso?: string;
  badge: 'BASELINE' | 'CURRENT' | null;
  isCurrent: boolean;
  isBaselineSnapshot: boolean;
  additions: number;
  deletions: number;
  filesChanged: number;
  metrics?: RevisionRoundMetrics;
  summary?: string;
  resolvedQaIds: string[];
}

interface MergedCellDelta {
  status: RevisionFileDelta['status'];
  additions: number;
  deletions: number;
  note?: string;
}

interface FileMatrixRow {
  filePath: string;
  fileName: string;
  dirPath: string;
  matchingFile?: CodeFile;
  cellsByRoundId: Map<string, MergedCellDelta>;
  roundsTouched: number;
  totalAdditions: number;
  totalDeletions: number;
}

const FILE_DELTA_STATUS_STYLE: Record<
  RevisionFileDelta['status'],
  { label: string; dot: string; badge: string }
> = {
  added: {
    label: 'Added',
    dot: 'bg-[var(--cc-positive)]',
    badge:
      'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)]',
  },
  modified: {
    label: 'Modified',
    dot: 'bg-[var(--cc-accent)]',
    badge: 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)]',
  },
  deleted: {
    label: 'Deleted',
    dot: 'bg-[var(--cc-danger)]',
    badge: 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]',
  },
};

function dirName(path: string): string {
  const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  if (idx <= 0) return '';
  return path.slice(0, idx);
}

function lookupCodeFile(
  fileIndex: FileIndex | Map<string, CodeFile>,
  filePath: string,
  docFiles: CodeFile[]
): CodeFile | undefined {
  if (fileIndex instanceof Map) {
    const direct = fileIndex.get(filePath);
    if (direct) return direct;
    const targetBase = baseName(filePath).toLowerCase();
    for (const file of fileIndex.values()) {
      if (file.path === filePath || baseName(file.path).toLowerCase() === targetBase) {
        return file;
      }
    }
  } else {
    const resolved = resolveFileByPath(fileIndex, filePath);
    if (resolved) return resolved;
  }

  const targetBase = baseName(filePath).toLowerCase();
  return (
    docFiles.find((f) => f.path === filePath) ??
    docFiles.find((f) => baseName(f.path).toLowerCase() === targetBase)
  );
}

function computeRecheckBurden(metrics?: RevisionRoundMetrics): {
  total: number;
  steps: number;
  concepts: number;
  anchors: number;
} {
  const steps = metrics?.recheckSteps ?? 0;
  const concepts = metrics?.recheckConcepts ?? 0;
  const anchors = metrics?.recheckAnchors ?? 0;
  return { total: steps + concepts + anchors, steps, concepts, anchors };
}

function formatCompactRoundTag(rev: RevisionDelta, idx: number): string {
  const match = rev.roundLabel.match(/\b(?:round|r)\s*(\d+)\b/i);
  return match ? `R${match[1]}` : `R${idx + 1}`;
}

function DeltaIndicator({
  current,
  previous,
  nonzeroTone = 'signal',
}: {
  current: number;
  previous?: number;
  nonzeroTone?: 'danger' | 'signal';
}) {
  if (previous !== undefined && previous !== current) {
    const improved = current < previous;
    return (
      <span
        className={`font-mono text-[11px] font-semibold tabular-nums ${
          improved ? 'text-[var(--cc-positive)]' : 'text-[var(--cc-danger)]'
        }`}
      >
        {previous} → {current} {improved ? '↓' : '↑'}
      </span>
    );
  }

  const toneClass =
    current === 0
      ? 'text-[var(--cc-positive)]'
      : nonzeroTone === 'danger'
        ? 'text-[var(--cc-danger)]'
        : 'text-[var(--cc-signal)]';

  return (
    <span className={`font-mono text-[11px] font-semibold tabular-nums ${toneClass}`}>
      {current}
    </span>
  );
}

export function RevisionMultiplesMatrix({
  doc,
  revisions,
  fileIndex,
  onJumpToFile,
  onJumpToQa,
}: RevisionMultiplesMatrixProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'hotspots'>('all');
  const [expandedFilePath, setExpandedFilePath] = useState<string | null>(null);
  const [highlightedRoundId, setHighlightedRoundId] = useState<string | null>(null);

  useEffect(() => {
    setExpandedFilePath(null);
    setHighlightedRoundId(null);
    setFilterMode('all');
  }, [doc.id]);

  const qaMap = useMemo(() => {
    const map = new Map<string, QAItem>();
    for (const item of doc.qa) {
      map.set(item.id, item);
    }
    return map;
  }, [doc.qa]);

  // Part A: Build Round-by-Round Progress cards + shared short tags for Part A & Part B
  const {
    roundCards,
    roundTagById,
    hasBaseline,
    maxDeltaChurn,
    convergenceStatus,
    convergenceReason,
  } = useMemo(() => {
    const cards: RoundCardModel[] = [];
    const tagById = new Map<string, string>();
    const firstBaseline = revisions[0]?.baselineMetrics;

    if (firstBaseline) {
      cards.push({
        key: 'round-1-baseline',
        shortLabel: 'R1',
        label: 'Round 1 Baseline',
        dateIso: doc.createdAt,
        badge: 'BASELINE',
        isCurrent: false,
        isBaselineSnapshot: true,
        additions: firstBaseline.additions,
        deletions: firstBaseline.deletions,
        filesChanged: firstBaseline.filesChanged,
        metrics: firstBaseline,
        resolvedQaIds: [],
      });
    }

    revisions.forEach((rev, idx) => {
      const additions = rev.fileDeltas.reduce((sum, fd) => sum + fd.additions, 0);
      const deletions = rev.fileDeltas.reduce((sum, fd) => sum + fd.deletions, 0);
      const isLast = idx === revisions.length - 1;
      const isBaselineCard = !firstBaseline && idx === 0;
      const shortLabel = formatCompactRoundTag(rev, firstBaseline ? idx + 1 : idx);
      tagById.set(rev.id, shortLabel);

      cards.push({
        key: rev.id,
        shortLabel,
        label: rev.roundLabel,
        dateIso: rev.createdAt,
        badge: isLast ? 'CURRENT' : isBaselineCard ? 'BASELINE' : null,
        isCurrent: isLast,
        isBaselineSnapshot: false,
        additions,
        deletions,
        filesChanged: rev.fileDeltas.length,
        metrics: rev.metrics,
        summary: rev.summary,
        resolvedQaIds: rev.resolvedQaIds ?? [],
      });
    });

    // Share churn scale strictly across comparable incremental delta rounds (exclude cumulative baseline snapshot)
    const deltaCards = cards.filter((c) => !c.isBaselineSnapshot);
    const maxChurn = Math.max(1, ...deltaCards.map((c) => c.additions + c.deletions));

    const metricCards = cards.filter(
      (c): c is RoundCardModel & { metrics: RevisionRoundMetrics } => Boolean(c.metrics)
    );

    let status: 'converging' | 'awaiting-checks' | 'failing' | 'churn' = 'churn';
    let reason = 'Tracking multi-round churn';

    if (metricCards.length >= 2) {
      const prevM = metricCards[metricCards.length - 2].metrics;
      const latestM = metricCards[metricCards.length - 1].metrics;
      const prevRechecks = computeRecheckBurden(prevM).total;
      const latestRechecks = computeRecheckBurden(latestM).total;

      if (latestM.verificationFail > 0) {
        status = 'failing';
        reason = `${latestM.verificationFail} verification check${
          latestM.verificationFail === 1 ? '' : 's'
        } failing in the latest round`;
      } else {
        const highRiskOk = latestM.highRiskOpen <= prevM.highRiskOpen;
        const openQaOk = latestM.openQa <= prevM.openQa;
        const recheckOk = latestRechecks <= prevRechecks;

        if (highRiskOk && openQaOk && recheckOk) {
          if (latestM.verificationPass === 0 && latestM.verificationPending > 0) {
            status = 'awaiting-checks';
            reason = `${latestM.verificationPending} verification check${
              latestM.verificationPending === 1 ? '' : 's'
            } pending with 0 executed passes`;
          } else {
            status = 'converging';
            reason =
              'High risks, open Q&As, and items to re-check are non-increasing with 0 verification failures';
          }
        } else {
          status = 'churn';
          const blockers: string[] = [];
          if (!highRiskOk) blockers.push('high-risk items increased');
          if (!openQaOk) blockers.push('open Q&As increased');
          if (!recheckOk) blockers.push('items to re-check increased');
          reason =
            blockers.length > 0
              ? `Active churn: ${blockers.join(', ')}`
              : 'High risks, open Q&As, or rechecks are not converging';
        }
      }
    } else if (metricCards.length === 1) {
      const onlyM = metricCards[0].metrics;
      if (onlyM.verificationFail > 0) {
        status = 'failing';
        reason = `${onlyM.verificationFail} verification check${
          onlyM.verificationFail === 1 ? '' : 's'
        } failing`;
      } else if (onlyM.verificationPass === 0 && onlyM.verificationPending > 0) {
        status = 'awaiting-checks';
        reason = `${onlyM.verificationPending} verification check${
          onlyM.verificationPending === 1 ? '' : 's'
        } pending with 0 executed passes`;
      }
    } else if (deltaCards.length >= 2) {
      const prevChurn =
        deltaCards[deltaCards.length - 2].additions + deltaCards[deltaCards.length - 2].deletions;
      const lastChurn =
        deltaCards[deltaCards.length - 1].additions + deltaCards[deltaCards.length - 1].deletions;
      if (lastChurn === 0 || lastChurn <= prevChurn) {
        status = 'converging';
        reason = 'Per-round diff churn is narrowing toward sign-off';
      } else {
        status = 'churn';
        reason = 'Recent round churn is larger than the previous round';
      }
    }

    return {
      roundCards: cards,
      roundTagById: tagById,
      hasBaseline: Boolean(firstBaseline),
      maxDeltaChurn: maxChurn,
      convergenceStatus: status,
      convergenceReason: reason,
    };
  }, [doc.createdAt, revisions]);

  // Part B: Build File Changes Across Rounds matrix
  const { allRows, hotspotRows, maxCellChurn } = useMemo(() => {
    const rowMap = new Map<string, FileMatrixRow>();
    let globalMaxCell = 1;

    for (const rev of revisions) {
      for (const fd of rev.fileDeltas) {
        let row = rowMap.get(fd.filePath);
        if (!row) {
          row = {
            filePath: fd.filePath,
            fileName: baseName(fd.filePath),
            dirPath: dirName(fd.filePath),
            matchingFile: lookupCodeFile(fileIndex, fd.filePath, doc.files),
            cellsByRoundId: new Map(),
            roundsTouched: 0,
            totalAdditions: 0,
            totalDeletions: 0,
          };
          rowMap.set(fd.filePath, row);
        }

        const existing = row.cellsByRoundId.get(rev.id);
        if (existing) {
          existing.additions += fd.additions;
          existing.deletions += fd.deletions;
          existing.status = fd.status;
          if (fd.note) {
            existing.note = existing.note ? `${existing.note} · ${fd.note}` : fd.note;
          }
        } else {
          row.cellsByRoundId.set(rev.id, {
            status: fd.status,
            additions: fd.additions,
            deletions: fd.deletions,
            note: fd.note,
          });
        }
      }
    }

    const rows = Array.from(rowMap.values()).map((row) => {
      let totalAdditions = 0;
      let totalDeletions = 0;
      for (const cell of row.cellsByRoundId.values()) {
        totalAdditions += cell.additions;
        totalDeletions += cell.deletions;
        const cellChurn = cell.additions + cell.deletions;
        if (cellChurn > globalMaxCell) {
          globalMaxCell = cellChurn;
        }
      }
      return {
        ...row,
        roundsTouched: row.cellsByRoundId.size,
        totalAdditions,
        totalDeletions,
      };
    });

    // Sort multi-round hotspots first, then by total churn descending, then path ascending
    rows.sort((a, b) => {
      if (b.roundsTouched !== a.roundsTouched) return b.roundsTouched - a.roundsTouched;
      const churnDiff = b.totalAdditions + b.totalDeletions - (a.totalAdditions + a.totalDeletions);
      if (churnDiff !== 0) return churnDiff;
      return a.filePath.localeCompare(b.filePath);
    });

    return {
      allRows: rows,
      hotspotRows: rows.filter((r) => r.roundsTouched >= 2),
      maxCellChurn: globalMaxCell,
    };
  }, [revisions, fileIndex, doc.files]);

  if (revisions.length === 0) {
    return null;
  }

  const canFilterHotspots = revisions.length >= 2;
  const visibleRows = canFilterHotspots && filterMode === 'hotspots' ? hotspotRows : allRows;

  const handleToggleRow = (filePath: string, roundId?: string) => {
    setExpandedFilePath((prev) => {
      if (prev === filePath && (!roundId || highlightedRoundId === roundId)) {
        setHighlightedRoundId(null);
        return null;
      }
      setHighlightedRoundId(roundId ?? null);
      return filePath;
    });
  };

  return (
    <div className="space-y-4">
      {/* Part A — Round-by-Round Progress Strip */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--cc-text-secondary)]">
              Round-by-Round Progress
            </h3>
            <ClarityTooltip label={convergenceReason}>
              <span
                tabIndex={0}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold focus-visible:outline-2 focus-visible:outline-[var(--cc-focus-ring)] ${
                  convergenceStatus === 'converging'
                    ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                    : convergenceStatus === 'failing'
                      ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)]'
                      : convergenceStatus === 'awaiting-checks'
                        ? 'border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)]'
                        : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                }`}
              >
                {convergenceStatus === 'converging' ? (
                  <>
                    <TrendingDown className="w-3 h-3" />
                    Converging
                  </>
                ) : convergenceStatus === 'failing' ? (
                  <>
                    <AlertTriangle className="w-3 h-3" />
                    Verification failing
                  </>
                ) : convergenceStatus === 'awaiting-checks' ? (
                  <>
                    <Clock className="w-3 h-3" />
                    Awaiting checks
                  </>
                ) : (
                  <>
                    <Activity className="w-3 h-3" />
                    Active churn
                  </>
                )}
              </span>
            </ClarityTooltip>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-[var(--cc-text-muted)]">
            Consistent scale: 0–{maxDeltaChurn} lines
          </span>
        </div>

        <div
          data-scroll-ignore="true"
          className="overflow-x-auto cc-scroll-thin pb-1"
        >
          <div
            className="grid gap-2.5 min-w-max"
            style={{
              gridTemplateColumns: `repeat(${roundCards.length}, minmax(220px, 1fr))`,
            }}
          >
            {roundCards.map((card, cardIdx) => {
              const prevMetrics = cardIdx > 0 ? roundCards[cardIdx - 1]?.metrics : undefined;
              const addPct = (card.additions / maxDeltaChurn) * 100;
              const delPct = (card.deletions / maxDeltaChurn) * 100;
              const m = card.metrics;
              const verifTotal = m
                ? m.verificationPass + m.verificationFail + m.verificationPending
                : 0;
              const verifPassPct =
                m && verifTotal > 0 ? (m.verificationPass / verifTotal) * 100 : 0;
              const verifFailPct =
                m && verifTotal > 0 ? (m.verificationFail / verifTotal) * 100 : 0;
              const recheck = computeRecheckBurden(m);

              return (
                <article
                  key={card.key}
                  aria-label={`${card.label} convergence summary`}
                  className={`rounded-lg border p-3 space-y-2.5 flex flex-col justify-between ${
                    card.isCurrent
                      ? 'border-[var(--cc-accent-border)] bg-[var(--cc-bg-code)]'
                      : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]'
                  }`}
                >
                  {/* Round header */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <span className="shrink-0 px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] font-mono text-[10px] font-semibold text-[var(--cc-text-primary)]">
                          {card.shortLabel}
                        </span>
                        <ClarityTooltip label={card.label}>
                          <span
                            tabIndex={0}
                            className="text-xs font-semibold text-[var(--cc-text-primary)] truncate rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--cc-focus-ring)]"
                          >
                            {card.label}
                          </span>
                        </ClarityTooltip>
                      </span>
                      {card.badge === 'CURRENT' && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] text-[10px] font-mono font-semibold">
                          CURRENT
                        </span>
                      )}
                      {card.badge === 'BASELINE' && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] text-[10px] font-mono font-semibold">
                          BASELINE
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[var(--cc-text-muted)]">
                      <span>{card.dateIso ? formatShortDate(card.dateIso) : '—'}</span>
                      <span className="tabular-nums">
                        {card.filesChanged} {card.filesChanged === 1 ? 'file' : 'files'}
                      </span>
                    </div>
                  </div>

                  {/* Baseline initial scope vs shared-scale incremental delta churn bar (Lie Factor = 1.0) */}
                  {card.isBaselineSnapshot ? (
                    <div className="space-y-1 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)]/70 px-2 py-1.5">
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] font-mono text-[var(--cc-text-muted)]">
                          Baseline snapshot
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[var(--cc-text-secondary)]">
                        Initial scope:{' '}
                        <span className="text-[var(--cc-positive)] font-semibold">
                          +{card.additions}
                        </span>{' '}
                        /{' '}
                        <span className="text-[var(--cc-danger)] font-semibold">
                          -{card.deletions}
                        </span>{' '}
                        ({card.filesChanged} {card.filesChanged === 1 ? 'file' : 'files'})
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="text-[var(--cc-text-muted)] uppercase tracking-wider font-mono">
                          Lines Changed
                        </span>
                        <span className="font-mono tabular-nums font-semibold">
                          <span className="text-[var(--cc-positive)]">+{card.additions}</span>{' '}
                          <span className="text-[var(--cc-danger)]">-{card.deletions}</span>
                        </span>
                      </div>
                      <div
                        className="h-2 w-full rounded-full bg-[var(--cc-bg-elevated)] overflow-hidden flex"
                        role="img"
                        aria-label={`Delta churn +${card.additions} additions, -${card.deletions} deletions out of ${maxDeltaChurn} max lines`}
                      >
                        {card.additions > 0 && (
                          <div
                            className="h-full bg-[var(--cc-positive)]"
                            style={{ width: `${addPct}%` }}
                          />
                        )}
                        {card.deletions > 0 && (
                          <div
                            className="h-full bg-[var(--cc-danger)]"
                            style={{ width: `${delPct}%` }}
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {/* Convergence indicators when metrics present */}
                  {m ? (
                    <div className="space-y-1.5 pt-1.5 border-t border-[var(--cc-border-subtle)] text-[11px]">
                      <div className="space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[var(--cc-text-muted)]">Open Critical Risks</span>
                          <DeltaIndicator
                            current={m.highRiskOpen}
                            previous={prevMetrics?.highRiskOpen}
                            nonzeroTone={
                              typeof m.flaggedAssumptions === 'number' &&
                              m.flaggedAssumptions === 0
                                ? 'signal'
                                : 'danger'
                            }
                          />
                        </div>
                        {(typeof m.flaggedAssumptions === 'number' ||
                          typeof m.unverifiedAssumptions === 'number' ||
                          typeof m.verifiedAssumptions === 'number') && (
                          <div className="flex flex-wrap items-center justify-end gap-1.5 text-[10px] font-mono tabular-nums text-[var(--cc-text-muted)]">
                            {typeof m.flaggedAssumptions === 'number' && (
                              <span
                                className={
                                  m.flaggedAssumptions > 0
                                    ? 'text-[var(--cc-danger)] font-medium'
                                    : undefined
                                }
                              >
                                {m.flaggedAssumptions} TODO
                              </span>
                            )}
                            {typeof m.unverifiedAssumptions === 'number' && (
                              <>
                                {typeof m.flaggedAssumptions === 'number' && (
                                  <span aria-hidden="true">·</span>
                                )}
                                <span
                                  className={
                                    m.unverifiedAssumptions > 0
                                      ? 'text-[var(--cc-signal)] font-medium'
                                      : undefined
                                  }
                                >
                                  {m.unverifiedAssumptions} check
                                </span>
                              </>
                            )}
                            {typeof m.verifiedAssumptions === 'number' && (
                              <>
                                {(typeof m.flaggedAssumptions === 'number' ||
                                  typeof m.unverifiedAssumptions === 'number') && (
                                  <span aria-hidden="true">·</span>
                                )}
                                <span
                                  className={
                                    m.verifiedAssumptions > 0
                                      ? 'text-[var(--cc-positive)]'
                                      : undefined
                                  }
                                >
                                  {m.verifiedAssumptions} handled
                                </span>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--cc-text-muted)]">Open Q&amp;As</span>
                        <DeltaIndicator current={m.openQa} previous={prevMetrics?.openQa} />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[var(--cc-text-muted)]">Verification</span>
                          <span className="font-mono text-[11px] tabular-nums text-[var(--cc-text-primary)]">
                            {m.verificationPass}/{verifTotal}
                            {m.verificationFail > 0 && (
                              <span className="text-[var(--cc-danger)] ml-1">
                                ({m.verificationFail} fail)
                              </span>
                            )}
                          </span>
                        </div>
                        <div
                          className="h-1.5 w-full rounded-full bg-[var(--cc-bg-elevated)] overflow-hidden flex"
                          role="img"
                          aria-label={`Verification ${m.verificationPass} passed, ${m.verificationFail} failed, ${m.verificationPending} pending out of ${verifTotal}`}
                        >
                          {m.verificationPass > 0 && (
                            <div
                              className="h-full bg-[var(--cc-positive)]"
                              style={{ width: `${verifPassPct}%` }}
                            />
                          )}
                          {m.verificationFail > 0 && (
                            <div
                              className="h-full bg-[var(--cc-danger)]"
                              style={{ width: `${verifFailPct}%` }}
                            />
                          )}
                        </div>
                      </div>

                      {recheck.total > 0 && (
                        <ClarityTooltip
                          label={`${recheck.steps} steps · ${recheck.concepts} concepts · ${recheck.anchors} anchors`}
                        >
                          <div
                            tabIndex={0}
                            role="note"
                            aria-label={`Items to Re-check: ${recheck.total} total (${recheck.steps} steps, ${recheck.concepts} concepts, ${recheck.anchors} anchors)`}
                            className="flex items-center justify-between gap-2 pt-0.5 rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--cc-focus-ring)]"
                          >
                            <span className="inline-flex items-center gap-1 text-[var(--cc-signal)]">
                              <RefreshCw className="w-3 h-3" />
                              Items to Re-check
                            </span>
                            <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--cc-signal)]">
                              {recheck.total}
                            </span>
                          </div>
                        </ClarityTooltip>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5 pt-1.5 border-t border-[var(--cc-border-subtle)] text-[11px]">
                      {card.summary && (
                        <p className="text-[var(--cc-text-secondary)] line-clamp-2 leading-snug">
                          {card.summary}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Clickable resolved Q&A badges if present */}
                  {card.resolvedQaIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-1">
                      {card.resolvedQaIds.map((qaId) => {
                        const qa = qaMap.get(qaId);
                        const shortLabel = qa
                          ? qa.question.length > 26
                            ? `${qa.question.slice(0, 24)}…`
                            : qa.question
                          : qaId;
                        return onJumpToQa ? (
                          <ClarityTooltip key={qaId} label={qa?.question || qaId}>
                            <button
                              type="button"
                              onClick={() => onJumpToQa(qaId)}
                              className="min-h-6 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[10px] text-[var(--cc-positive)] hover:opacity-90 transition-opacity max-w-full"
                            >
                              <HelpCircle className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">{shortLabel}</span>
                            </button>
                          </ClarityTooltip>
                        ) : (
                          <ClarityTooltip key={qaId} label={qa?.question || qaId}>
                            <span
                              tabIndex={0}
                              role="note"
                              aria-label={`Resolved Q&A: ${qa?.question || qaId}`}
                              className="min-h-6 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[10px] text-[var(--cc-positive)] max-w-full focus-visible:outline-2 focus-visible:outline-[var(--cc-focus-ring)]"
                            >
                              <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">{shortLabel}</span>
                            </span>
                          </ClarityTooltip>
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      </div>

      {/* Part B — File Changes Across Rounds */}
      <div className="space-y-2.5 pt-2 border-t border-[var(--cc-border-subtle)]">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--cc-text-secondary)]">
          File Changes Across Rounds
        </h3>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter matrix files">
            <button
              type="button"
              aria-pressed={!canFilterHotspots || filterMode === 'all'}
              onClick={() => setFilterMode('all')}
              className={`cc-touch-pill px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors tabular-nums ${
                !canFilterHotspots || filterMode === 'all'
                  ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                  : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
              }`}
            >
              All touched files ({allRows.length})
            </button>
            {canFilterHotspots && (
              <button
                type="button"
                aria-pressed={filterMode === 'hotspots'}
                onClick={() => setFilterMode('hotspots')}
                className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors tabular-nums ${
                  filterMode === 'hotspots'
                    ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold'
                    : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                Multi-round hotspots ({hotspotRows.length})
              </button>
            )}
          </div>

          {/* Minimal Tufte inline scale & dot legend */}
          <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono text-[var(--cc-text-muted)]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[var(--cc-positive)]" aria-hidden="true" />
              Added
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[var(--cc-accent)]" aria-hidden="true" />
              Modified
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[var(--cc-danger)]" aria-hidden="true" />
              Deleted
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--cc-signal)]" aria-hidden="true" />
              Note
            </span>
            <span className="tabular-nums">Cell max: {maxCellChurn}L</span>
          </div>
        </div>

        {hasBaseline && revisions.length === 1 && (
          <p className="text-[11px] text-[var(--cc-text-muted)]">
            Showing file deltas introduced in R2 relative to the R1 Baseline snapshot.
          </p>
        )}

        <div
          data-scroll-ignore="true"
          className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] overflow-x-auto cc-scroll-thin"
        >
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)]">
                <th
                  scope="col"
                  className="sticky left-0 z-10 bg-[var(--cc-bg-elevated)] px-3 py-2 text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--cc-text-secondary)] border-r border-[var(--cc-border-subtle)] min-w-[200px]"
                >
                  File
                </th>
                {revisions.map((rev, idx) => {
                  const tag = roundTagById.get(rev.id) ?? formatCompactRoundTag(rev, idx);
                  const isLatest = idx === revisions.length - 1;
                  return (
                    <th
                      key={rev.id}
                      scope="col"
                      className="px-2.5 py-2 text-[11px] font-mono font-semibold text-[var(--cc-text-secondary)] min-w-[132px] border-r last:border-r-0 border-[var(--cc-border-subtle)]"
                    >
                      <ClarityTooltip
                        label={`${rev.roundLabel} · ${formatShortDate(rev.createdAt)}`}
                      >
                        <div
                          tabIndex={0}
                          className="flex items-center justify-between gap-1.5 rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--cc-focus-ring)]"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className={
                                isLatest
                                  ? 'text-[var(--cc-accent)] font-bold'
                                  : 'text-[var(--cc-text-primary)]'
                              }
                            >
                              {tag}
                            </span>
                            <span className="text-[10px] font-normal text-[var(--cc-text-muted)] truncate max-w-[90px]">
                              {rev.roundLabel.replace(/^Round\s*\d+\s*/i, '') || rev.roundLabel}
                            </span>
                          </span>
                        </div>
                      </ClarityTooltip>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cc-border-subtle)]">
              {visibleRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={revisions.length + 1}
                    className="px-4 py-6 text-center text-xs text-[var(--cc-text-muted)]"
                  >
                    {filterMode === 'hotspots'
                      ? 'No files were modified across 2 or more rounds — changes stayed localized.'
                      : 'No file deltas recorded across these revision rounds.'}
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const isExpanded = expandedFilePath === row.filePath;
                  const isHotspot = row.roundsTouched >= 2;
                  const touchedRounds = revisions
                    .map((rev, idx) => ({
                      rev,
                      tag: roundTagById.get(rev.id) ?? formatCompactRoundTag(rev, idx),
                      delta: row.cellsByRoundId.get(rev.id),
                    }))
                    .filter(
                      (
                        entry
                      ): entry is {
                        rev: RevisionDelta;
                        tag: string;
                        delta: MergedCellDelta;
                      } => Boolean(entry.delta)
                    );

                  return (
                    <Fragment key={row.filePath}>
                      <tr
                        className={`transition-colors ${
                          isExpanded
                            ? 'bg-[var(--cc-bg-elevated)]/60'
                            : 'hover:bg-[var(--cc-bg-elevated)]/40'
                        }`}
                      >
                        {/* Sticky File column */}
                        <th
                          scope="row"
                          className={`sticky left-0 z-10 px-2.5 py-1.5 border-r border-[var(--cc-border-subtle)] font-normal ${
                            isExpanded ? 'bg-[var(--cc-bg-elevated)]' : 'bg-[var(--cc-bg-code)]'
                          }`}
                        >
                          <ClarityTooltip
                            label={
                              isHotspot
                                ? `${row.filePath} · Touched in ${row.roundsTouched} of ${revisions.length} rounds`
                                : row.filePath
                            }
                          >
                            <button
                              type="button"
                              onClick={() => handleToggleRow(row.filePath)}
                              aria-expanded={isExpanded}
                              className="w-full min-h-[36px] px-1.5 py-1 rounded-md text-left flex items-center justify-between gap-2 hover:bg-[var(--cc-bg-hover)]/60 transition-colors"
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                {isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--cc-accent)]" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                                )}
                                <span className="min-w-0">
                                  <span className="block font-mono text-[11px] font-medium text-[var(--cc-text-primary)] truncate">
                                    {row.fileName}
                                  </span>
                                  {row.dirPath && (
                                    <span className="block font-mono text-[10px] text-[var(--cc-text-muted)] truncate max-w-[180px]">
                                      {row.dirPath}
                                    </span>
                                  )}
                                </span>
                              </span>
                              {isHotspot && (
                                <span
                                  aria-label={`Touched in ${row.roundsTouched} of ${revisions.length} rounds`}
                                  className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] text-[10px] font-mono font-semibold tabular-nums"
                                >
                                  {row.roundsTouched}×
                                </span>
                              )}
                            </button>
                          </ClarityTooltip>
                        </th>

                        {/* Round cells */}
                        {revisions.map((rev) => {
                          const cell = row.cellsByRoundId.get(rev.id);
                          if (!cell) {
                            return (
                              <td
                                key={rev.id}
                                className="px-2 py-1.5 text-center align-middle border-r last:border-r-0 border-[var(--cc-border-subtle)]"
                              >
                                <span
                                  aria-label="Unchanged in this round"
                                  className="inline-flex items-center justify-center min-h-[36px] text-xs font-mono text-[var(--cc-text-faint)] select-none"
                                >
                                  —
                                </span>
                              </td>
                            );
                          }

                          const statusMeta = FILE_DELTA_STATUS_STYLE[cell.status];
                          const addPct = (cell.additions / maxCellChurn) * 100;
                          const delPct = (cell.deletions / maxCellChurn) * 100;
                          const isCellSelected =
                            isExpanded && highlightedRoundId === rev.id;

                          const cellAriaLabel = `${row.fileName}, ${rev.roundLabel}: ${cell.status}, +${cell.additions} additions, -${cell.deletions} deletions${
                            cell.note ? `. Note: ${cell.note}` : ''
                          }`;

                          const cellButton = (
                            <button
                              type="button"
                              onClick={() => handleToggleRow(row.filePath, rev.id)}
                              aria-expanded={isExpanded}
                              aria-label={cellAriaLabel}
                              className={`cc-touch-btn w-full min-h-[36px] px-2 py-1.5 rounded-md border text-left space-y-1 transition-colors focus-visible:outline-2 focus-visible:outline-[var(--cc-focus-ring)] ${
                                isCellSelected
                                  ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)]'
                                  : 'border-transparent hover:border-[var(--cc-border-default)] hover:bg-[var(--cc-bg-elevated)]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="inline-flex items-center gap-1.5 min-w-0">
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 ${statusMeta.dot}`}
                                    aria-hidden="true"
                                  />
                                  <span className="font-mono text-[10px] tabular-nums font-medium">
                                    <span className="text-[var(--cc-positive)]">
                                      +{cell.additions}
                                    </span>{' '}
                                    <span className="text-[var(--cc-danger)]">
                                      -{cell.deletions}
                                    </span>
                                  </span>
                                </span>
                                {cell.note && (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full bg-[var(--cc-signal)] shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                              </div>

                              {/* Globally scaled stacked churn micro-bar */}
                              <div
                                className="h-1.5 w-full rounded-full bg-[var(--cc-bg-elevated)] overflow-hidden flex"
                                aria-hidden="true"
                              >
                                {cell.additions > 0 && (
                                  <div
                                    className="h-full bg-[var(--cc-positive)]"
                                    style={{ width: `${addPct}%` }}
                                  />
                                )}
                                {cell.deletions > 0 && (
                                  <div
                                    className="h-full bg-[var(--cc-danger)]"
                                    style={{ width: `${delPct}%` }}
                                  />
                                )}
                              </div>
                            </button>
                          );

                          return (
                            <td
                              key={rev.id}
                              className="px-1.5 py-1.5 align-middle border-r last:border-r-0 border-[var(--cc-border-subtle)]"
                            >
                              {cell.note ? (
                                <ClarityTooltip label={cell.note}>{cellButton}</ClarityTooltip>
                              ) : (
                                cellButton
                              )}
                            </td>
                          );
                        })}
                      </tr>

                      {/* Inline 1-row comparison drawer directly below expanded file row */}
                      {isExpanded && (
                        <tr className="bg-[var(--cc-bg-surface)]">
                          <td
                            colSpan={revisions.length + 1}
                            className="p-3 sm:p-4 border-t border-[var(--cc-accent-border)]/40"
                          >
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                  <FileCode2 className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
                                  <span className="font-mono text-xs font-semibold text-[var(--cc-text-primary)] break-all">
                                    {row.filePath}
                                  </span>
                                  <span className="text-[11px] font-mono tabular-nums text-[var(--cc-text-muted)]">
                                    ({row.roundsTouched}/{revisions.length} rounds ·{' '}
                                    <span className="text-[var(--cc-positive)]">
                                      +{row.totalAdditions}
                                    </span>{' '}
                                    <span className="text-[var(--cc-danger)]">
                                      -{row.totalDeletions}
                                    </span>
                                    )
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  {row.matchingFile && (
                                    <button
                                      type="button"
                                      onClick={() => onJumpToFile(row.matchingFile!.id)}
                                      className="cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] text-xs font-medium hover:opacity-90 transition-opacity"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                      Open in Diff
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setExpandedFilePath(null);
                                      setHighlightedRoundId(null);
                                    }}
                                    aria-label={`Close round comparison for ${row.fileName}`}
                                    className="cc-touch-target min-w-6 min-h-6 inline-flex items-center justify-center rounded-md text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)] transition-colors"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Side-by-side round notes & status changes */}
                              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                {touchedRounds.map(({ rev, tag, delta }, tIdx) => {
                                  const prevDelta =
                                    tIdx > 0 ? touchedRounds[tIdx - 1].delta : undefined;
                                  const statusChanged =
                                    prevDelta !== undefined && prevDelta.status !== delta.status;
                                  const statusMeta = FILE_DELTA_STATUS_STYLE[delta.status];
                                  const isHighlighted = highlightedRoundId === rev.id;

                                  return (
                                    <div
                                      key={rev.id}
                                      className={`rounded-lg border p-2.5 space-y-2 ${
                                        isHighlighted
                                          ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)]/30'
                                          : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <span className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] font-mono text-[10px] font-semibold text-[var(--cc-text-primary)]">
                                            {tag}
                                          </span>
                                          <ClarityTooltip label={rev.roundLabel}>
                                            <span
                                              tabIndex={0}
                                              className="text-[11px] font-semibold text-[var(--cc-text-primary)] truncate rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--cc-focus-ring)]"
                                            >
                                              {rev.roundLabel}
                                            </span>
                                          </ClarityTooltip>
                                        </div>
                                        <span className="font-mono text-[10px] tabular-nums shrink-0">
                                          <span className="text-[var(--cc-positive)]">
                                            +{delta.additions}
                                          </span>{' '}
                                          <span className="text-[var(--cc-danger)]">
                                            -{delta.deletions}
                                          </span>
                                        </span>
                                      </div>

                                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                                        <div className="flex items-center gap-1.5">
                                          <span
                                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono font-medium ${statusMeta.badge}`}
                                          >
                                            <span
                                              className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`}
                                              aria-hidden="true"
                                            />
                                            {statusMeta.label}
                                          </span>
                                          {statusChanged && prevDelta && (
                                            <span className="text-[10px] font-mono text-[var(--cc-signal)]">
                                              {FILE_DELTA_STATUS_STYLE[prevDelta.status].label} →{' '}
                                              {statusMeta.label}
                                            </span>
                                          )}
                                        </div>
                                        <span className="text-[10px] font-mono text-[var(--cc-text-muted)]">
                                          {formatShortDate(rev.createdAt)}
                                        </span>
                                      </div>

                                      <p
                                        className={`text-[11px] leading-relaxed ${
                                          delta.note
                                            ? 'text-[var(--cc-text-secondary)]'
                                            : 'text-[var(--cc-text-muted)] italic'
                                        }`}
                                      >
                                        {delta.note || 'No per-file note recorded for this round.'}
                                      </p>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
