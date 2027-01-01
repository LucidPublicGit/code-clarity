import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  FileCode2,
  Filter,
  Flag,
  GitBranch,
  GitFork,
  Layers,
  ListOrdered,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { ClarityDocument, CodeFile, ConceptBreakdown } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import {
  getRiskStatusMeta,
  isRiskHandled,
  isRiskPending,
  sortRisksActionFirst,
  summarizeRiskDispositions,
} from '@shared/riskSemantics';
import { highlightLine } from '@/lib/highlight';
import { renderInlineMarkdown, RichProse } from '@/lib/markdown';
import { useReadingDepth } from '@/lib/readingDepth';
import { handleTablistKeyDown } from '@/lib/workspaceShell';
import { LearningBlockList } from '@/components/LearningBlocks';
import { FlowGraphView } from '@/components/FlowGraphView';
import { FilePathLabel } from '@/components/ScrollAffordance';
import { BlastRadiusGraph } from '@/components/readiness/BlastRadiusGraph';
import {
  computeLayerChurn,
  normalizeSubsystemKey,
  resolveBoundaryRiskSignal,
} from '@/components/readiness/blastRadiusHelpers';
import {
  BLAST_RADIUS_STYLES,
  classifyFileGroup,
  FILE_STATUS_BADGE,
} from '@/components/readiness/shared';

const DIFF_PEEK_MAX_LINES = 10;

const CONCEPT_DIFFICULTY_LABELS: Record<ConceptBreakdown['difficulty'], string> = {
  foundational: 'Foundational',
  intermediate: 'Intermediate',
  'deep-dive': 'Deep-Dive',
};

export function OverviewSlide({ doc }: { doc: ClarityDocument }) {
  const impactMeta = doc.changeMap ? BLAST_RADIUS_STYLES[doc.changeMap.blastRadius] : null;

  return (
    <div className="max-w-5xl mx-auto px-3.5 py-6 sm:px-6 sm:py-10 lg:py-12 space-y-6 sm:space-y-10">
      {/* Bespoke Projector-Grade Keynote Hero */}
      <div className="space-y-6 border-b border-[var(--cc-border-subtle)] pb-10">
        <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[var(--cc-text-primary)] font-semibold">
            <GitBranch className="w-3.5 h-3.5 text-[var(--cc-accent)]" />
            {doc.vcs.changelistId}
          </span>
          {doc.vcs.branchOrStream && (
            <span className="text-[var(--cc-text-muted)]">{doc.vcs.branchOrStream}</span>
          )}
          {impactMeta && (
            <span className="inline-flex items-center gap-1.5 uppercase tracking-wider text-[var(--cc-text-secondary)]">
              <span className={`w-2 h-2 rounded-full ${impactMeta.dot}`} />
              {impactMeta.label}
            </span>
          )}
        </div>

        <h2 className="font-display text-2xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-[var(--cc-text-primary)] leading-[1.15]">
          {doc.title}
        </h2>

        <RichProse
          text={doc.summary}
          className="text-base sm:text-lg lg:text-xl text-[var(--cc-text-secondary)] leading-relaxed max-w-4xl"
        />

        <div className="pt-1 flex flex-wrap items-center gap-4 text-sm text-[var(--cc-text-muted)]">
          <span>
            Author: <strong className="text-[var(--cc-text-primary)] font-medium">{doc.author}</strong>
          </span>
          {doc.vcs.repoName && (
            <>
              <span className="text-[var(--cc-border-strong)]">·</span>
              <span className="font-mono">{doc.vcs.repoName}</span>
            </>
          )}
          <span className="text-[var(--cc-border-strong)]">·</span>
          <span className="uppercase font-mono">{doc.vcs.type}</span>
        </div>
      </div>

      {/* Restrained Monochrome Hairline KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-[var(--cc-border-subtle)] rounded-xl border border-[var(--cc-border-default)] overflow-hidden">
        <MetricTile label="Files" value={String(doc.vcs.stats.filesChanged)} tone="neutral" />
        <MetricTile label="Additions" value={`+${doc.vcs.stats.additions}`} tone="positive" />
        <MetricTile label="Deletions" value={`-${doc.vcs.stats.deletions}`} tone="danger" />
        <MetricTile label="Concepts" value={String(doc.concepts.length)} tone="neutral" />
        <MetricTile label="Traces" value={String(doc.traces.length)} tone="neutral" />
        <MetricTile label="Q&A" value={String(doc.qa.length)} tone="neutral" />
      </div>

      {/* File Snapshot */}
      {doc.files.length > 0 && (
        <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden">
          <div className="px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between">
            <span className="cc-eyebrow flex items-center gap-2">
              <FileCode2 className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
              Changelist Footprint ({doc.files.length} files)
            </span>
          </div>
          <div className="divide-y divide-[var(--cc-border-subtle)]">
            {doc.files.slice(0, 8).map((file) => (
              <div
                key={file.id}
                className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  {file.category && (
                    <span className="cc-meta-tag shrink-0 uppercase">
                      {file.category}
                    </span>
                  )}
                  <FilePathLabel path={file.path} />
                </div>
                <span className="font-mono shrink-0 tabular-nums">
                  <span className="text-[var(--cc-positive)]">+{file.additions}</span>{' '}
                  <span className="text-[var(--cc-danger)]">-{file.deletions}</span>
                </span>
              </div>
            ))}
            {doc.files.length > 8 && (
              <div className="px-5 py-2.5 text-xs text-[var(--cc-text-muted)]">
                + {doc.files.length - 8} more files
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function MetricTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'neutral' | 'positive' | 'danger';
}) {
  const valueColor =
    tone === 'positive'
      ? 'text-[var(--cc-positive)]'
      : tone === 'danger'
        ? 'text-[var(--cc-danger)]'
        : 'text-[var(--cc-text-primary)]';

  return (
    <div className="px-4 py-3.5 sm:py-4 bg-[var(--cc-bg-surface)]">
      <div className="cc-eyebrow">{label}</div>
      <div className={`text-xl sm:text-2xl font-semibold font-mono mt-1 tabular-nums ${valueColor}`}>
        {value}
      </div>
    </div>
  );
}

type ChangeMapBeatId = 'architecture' | 'files' | 'risks';
type FileLayerFilter = 'all' | 'core' | 'wiring' | 'tests-config';

const CHANGE_MAP_BEAT_IDS: readonly ChangeMapBeatId[] = [
  'architecture',
  'files',
  'risks',
] as const;

export function ChangeMapSlide({ doc }: { doc: ClarityDocument }) {
  const tabIdPrefix = useId();
  const [activeBeat, setActiveBeat] = useState<ChangeMapBeatId>('architecture');
  const [selectedSubsystem, setSelectedSubsystem] = useState<string | null>(null);
  const [selectedBoundaryId, setSelectedBoundaryId] = useState<string | null>(null);
  const [fileLayerFilter, setFileLayerFilter] = useState<FileLayerFilter>('all');
  const tabRefs = useRef<Partial<Record<ChangeMapBeatId, HTMLButtonElement | null>>>({});

  const focusTab = useCallback((id: ChangeMapBeatId) => {
    tabRefs.current[id]?.focus();
  }, []);

  useEffect(() => {
    setActiveBeat('architecture');
    setSelectedSubsystem(null);
    setSelectedBoundaryId(null);
    setFileLayerFilter('all');
  }, [doc.id]);

  const changeMap = doc.changeMap;
  const boundaries = useMemo(() => changeMap?.boundaries ?? [], [changeMap?.boundaries]);

  const allAssumptions = useMemo(() => doc.assumptions ?? [], [doc.assumptions]);

  const riskSummary = useMemo(
    () => summarizeRiskDispositions(allAssumptions),
    [allAssumptions]
  );

  const openRisks = useMemo(
    () => sortRisksActionFirst(allAssumptions.filter(isRiskPending)),
    [allAssumptions]
  );

  const handledRisks = useMemo(
    () => allAssumptions.filter(isRiskHandled),
    [allAssumptions]
  );

  const groupedFiles = useMemo(() => {
    const groups: Record<'core' | 'wiring' | 'tests-config', CodeFile[]> = {
      core: [],
      wiring: [],
      'tests-config': [],
    };
    for (const file of doc.files) {
      groups[classifyFileGroup(file)].push(file);
    }
    return groups;
  }, [doc.files]);

  const layerChurn = useMemo(() => computeLayerChurn(groupedFiles), [groupedFiles]);

  const selectedBoundary = useMemo(
    () => (selectedBoundaryId ? boundaries.find((b) => b.id === selectedBoundaryId) ?? null : null),
    [boundaries, selectedBoundaryId]
  );

  const activeSubsystemKey = selectedSubsystem ? normalizeSubsystemKey(selectedSubsystem) : null;
  const filteredBoundaries = useMemo(() => {
    if (selectedBoundary) return [selectedBoundary];
    if (activeSubsystemKey) {
      return boundaries.filter(
        (b) =>
          normalizeSubsystemKey(b.from) === activeSubsystemKey ||
          normalizeSubsystemKey(b.to) === activeSubsystemKey
      );
    }
    return boundaries;
  }, [activeSubsystemKey, boundaries, selectedBoundary]);

  const filteredFiles = useMemo(() => {
    if (fileLayerFilter === 'all') return doc.files;
    return groupedFiles[fileLayerFilter];
  }, [doc.files, fileLayerFilter, groupedFiles]);

  const blastRadius = changeMap?.blastRadius ?? 'medium';
  const impactMeta = BLAST_RADIUS_STYLES[blastRadius];

  const risksTabLabel =
    openRisks.length > 0
      ? `Risks (${openRisks.length} open)`
      : handledRisks.length > 0
        ? `Risks (${handledRisks.length} handled)`
        : 'Risks (0)';

  const tabs: Array<{ id: ChangeMapBeatId; label: string }> = [
    { id: 'architecture', label: 'Architecture & Graph' },
    { id: 'files', label: `Files (${doc.files.length})` },
    { id: 'risks', label: risksTabLabel },
  ];

  const handleSelectSubsystem = (sub: string | null) => {
    setSelectedSubsystem(sub);
    if (sub !== null) setSelectedBoundaryId(null);
  };

  const handleSelectBoundary = (bndId: string | null) => {
    setSelectedBoundaryId(bndId);
    if (bndId !== null) setSelectedSubsystem(null);
  };

  return (
    <div className="max-w-6xl mx-auto px-3.5 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-5">
      {/* Compact Projector Beat Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] px-3 py-2">
        <div role="tablist" aria-label="Change Map views" className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab, idx) => {
            const isSelected = activeBeat === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`${tabIdPrefix}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`${tabIdPrefix}-panel-${tab.id}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveBeat(tab.id)}
                onKeyDown={(e) =>
                  handleTablistKeyDown(e, CHANGE_MAP_BEAT_IDS, idx, setActiveBeat, focusTab)
                }
                className={`cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                  isSelected
                    ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                    : 'border-transparent text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <span className="font-mono text-[10px] opacity-70">{idx + 1}.</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <span
          className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold uppercase tracking-wider shrink-0 ${impactMeta.pill}`}
        >
          {impactMeta.label}
        </span>
      </div>

      {/* Beat 1: Architecture & Graph */}
      {activeBeat === 'architecture' && (
        <div
          id={`${tabIdPrefix}-panel-architecture`}
          role="tabpanel"
          aria-labelledby={`${tabIdPrefix}-tab-architecture`}
          className="space-y-4"
        >
          <div className="rounded-2xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[var(--cc-accent)] text-xs font-semibold uppercase tracking-wider">
                <Compass className="w-4 h-4" />
                Architectural Impact
              </div>
              <span className="text-xs font-mono text-[var(--cc-text-muted)] tabular-nums">
                {doc.files.length} file{doc.files.length === 1 ? '' : 's'} · +
                {doc.vcs.stats.additions}/-{doc.vcs.stats.deletions}
              </span>
            </div>

            <RichProse
              text={changeMap?.summary ?? doc.summary}
              compact
              className="text-sm sm:text-base text-[var(--cc-text-primary)] leading-relaxed"
            />

            {/* Layer-Churn Distribution Bar */}
            {layerChurn.total > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-[11px] text-[var(--cc-text-muted)]">
                  <span className="cc-eyebrow flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" />
                    Layer Churn Distribution
                  </span>
                  <span className="font-mono tabular-nums">{layerChurn.total} changed lines</span>
                </div>
                <div
                  role="img"
                  aria-label={`Layer churn: ${layerChurn.segments
                    .map((s) => `${s.label} ${s.pct}%`)
                    .join(', ')}`}
                  className="flex h-2.5 w-full rounded-full overflow-hidden bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)]"
                >
                  {layerChurn.segments.map((seg) =>
                    seg.churn > 0 ? (
                      <div
                        key={seg.key}
                        className={`h-full ${seg.barClass} transition-all duration-300`}
                        style={{ width: `${seg.widthPct}%` }}
                        title={`${seg.label}: ${seg.churn} lines (${seg.pct}%) across ${seg.fileCount} file(s)`}
                      />
                    ) : null
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums">
                  {layerChurn.segments.map((seg) => (
                    <span
                      key={seg.key}
                      className="inline-flex items-center gap-1.5 text-[var(--cc-text-secondary)]"
                    >
                      <span className={`w-2 h-2 rounded-full ${seg.dotClass} shrink-0`} />
                      <span>{seg.label}</span>
                      <span className="text-[var(--cc-text-muted)]">
                        {seg.churn}L ({seg.pct}%)
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {changeMap && changeMap.subsystems.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-xs text-[var(--cc-text-muted)] mr-1">Subsystems:</span>
                {changeMap.subsystems.map((sub) => {
                  const isActive =
                    activeSubsystemKey !== null &&
                    activeSubsystemKey === normalizeSubsystemKey(sub);
                  return (
                    <button
                      key={sub}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleSelectSubsystem(isActive ? null : sub)}
                      className={`cc-touch-pill px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                        isActive
                          ? 'bg-[var(--cc-accent)] border-[var(--cc-accent)] text-[var(--cc-bg-canvas)] font-semibold'
                          : 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)] hover:opacity-90'
                      }`}
                    >
                      {sub}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Interactive Subsystem Boundary Flow Graph */}
          {boundaries.length > 0 ? (
            <div data-no-swipe="true" className="space-y-3">
              <BlastRadiusGraph
                boundaries={boundaries}
                blastRadius={blastRadius}
                selectedSubsystem={selectedSubsystem}
                selectedBoundaryId={selectedBoundaryId}
                onSelectSubsystem={handleSelectSubsystem}
                onSelectBoundary={handleSelectBoundary}
              />

              {(selectedSubsystem || selectedBoundary) && (
                <div className="rounded-xl border border-[var(--cc-accent-border)] bg-[var(--cc-bg-surface)] p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--cc-accent)]">
                      <Filter className="w-3.5 h-3.5" />
                      {selectedBoundary
                        ? `Contract: ${selectedBoundary.from} → ${selectedBoundary.to}`
                        : `Subsystem: ${selectedSubsystem} (${filteredBoundaries.length} crossing${filteredBoundaries.length === 1 ? '' : 's'})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSubsystem(null);
                        setSelectedBoundaryId(null);
                      }}
                      className="cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--cc-border-default)] text-[11px] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]"
                    >
                      <X className="w-3 h-3" />
                      Clear focus
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {filteredBoundaries.slice(0, 4).map((b) => (
                      <div
                        key={b.id}
                        className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-3 space-y-1.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[var(--cc-text-primary)]">
                          <span>{b.from}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
                          <span>{b.to}</span>
                          <span className="ml-auto font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[var(--cc-accent)]">
                            {b.protocol}
                          </span>
                        </div>
                        <p className="text-[var(--cc-text-secondary)] leading-relaxed">
                          {renderInlineMarkdown(b.riskNote)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-6 text-center text-xs text-[var(--cc-text-muted)]">
              No cross-boundary contracts mapped yet. Switch to{' '}
              <strong className="text-[var(--cc-text-primary)]">Files ({doc.files.length})</strong>{' '}
              to inspect changed layers.
            </div>
          )}
        </div>
      )}

      {/* Beat 2: Files (N) */}
      {activeBeat === 'files' && (
        <div
          id={`${tabIdPrefix}-panel-files`}
          role="tabpanel"
          aria-labelledby={`${tabIdPrefix}-tab-files`}
          className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-elevated)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${doc.files.length})` },
                  { id: 'core', label: `Core Logic (${groupedFiles.core.length})` },
                  { id: 'wiring', label: `Wiring & Headers (${groupedFiles.wiring.length})` },
                  {
                    id: 'tests-config',
                    label: `Tests & Config (${groupedFiles['tests-config'].length})`,
                  },
                ] as const
              ).map((pill) => {
                const active = fileLayerFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFileLayerFilter(pill.id)}
                    className={`cc-touch-pill px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                        : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            <span className="font-mono text-[11px] text-[var(--cc-text-muted)] tabular-nums">
              {filteredFiles.length} file{filteredFiles.length === 1 ? '' : 's'}
            </span>
          </div>

          {filteredFiles.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--cc-text-muted)]">
              No files in this architectural layer.
            </div>
          ) : (
            <div className="divide-y divide-[var(--cc-border-subtle)]">
              {filteredFiles.map((file) => (
                <div
                  key={file.id}
                  className="px-4 py-3 flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <FilePathLabel path={file.path} className="text-xs" />
                      {file.category && (
                        <span className="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] border border-[var(--cc-accent-border)]">
                          {file.category}
                        </span>
                      )}
                      <span
                        className={`text-[10px] uppercase font-mono px-1.5 py-0.5 rounded border ${FILE_STATUS_BADGE[file.status]}`}
                      >
                        {file.status}
                      </span>
                    </div>
                    {file.summary && (
                      <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
                        {renderInlineMarkdown(file.summary)}
                      </p>
                    )}
                  </div>
                  <span className="font-mono text-xs shrink-0 tabular-nums">
                    <span className="text-[var(--cc-positive)]">+{file.additions}</span>{' '}
                    <span className="text-[var(--cc-danger)]">-{file.deletions}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Beat 3: Action Needed Risks & Handled Safeguards */}
      {activeBeat === 'risks' && (
        <div
          id={`${tabIdPrefix}-panel-risks`}
          role="tabpanel"
          aria-labelledby={`${tabIdPrefix}-tab-risks`}
          className="space-y-4"
        >
          {openRisks.length > 0 ? (
            <div
              className={`rounded-xl border p-4 sm:p-5 space-y-3 ${
                riskSummary.todoCount > 0
                  ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)]'
                  : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className={`text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5 ${
                    riskSummary.todoCount > 0
                      ? 'text-[var(--cc-danger)]'
                      : 'text-[var(--cc-signal)]'
                  }`}
                >
                  <ShieldAlert className="w-4 h-4" />
                  {riskSummary.todoCount > 0
                    ? `Action Needed / Open Risks (${openRisks.length})`
                    : `Needs Verification (${openRisks.length})`}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {openRisks.map((a) => {
                  const meta = getRiskStatusMeta(a.status);
                  const isDanger = meta.tone === 'danger';
                  return (
                    <div
                      key={a.id}
                      className={`rounded-lg border bg-[var(--cc-bg-shell)] p-3.5 text-xs space-y-1.5 ${
                        isDanger
                          ? 'border-[var(--cc-danger-border)]'
                          : 'border-[var(--cc-signal-border)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 uppercase font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                            isDanger
                              ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                              : 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]'
                          }`}
                        >
                          {isDanger ? (
                            <Flag className="w-3 h-3 shrink-0" />
                          ) : (
                            <Clock className="w-3 h-3 shrink-0" />
                          )}
                          {a.severity} · {meta.shortLabel}
                        </span>
                        {a.anchor && (
                          <span className="font-mono text-[10.5px] text-[var(--cc-text-muted)]">
                            {a.anchor.label}
                          </span>
                        )}
                      </div>
                      <div className="font-semibold text-[var(--cc-text-primary)] leading-snug">
                        {renderInlineMarkdown(a.statement)}
                      </div>
                      <div className="text-[var(--cc-text-secondary)] leading-relaxed">
                        <strong
                          className={
                            isDanger ? 'text-[var(--cc-danger)]' : 'text-[var(--cc-signal)]'
                          }
                        >
                          {meta.mitigationHeading}:
                        </strong>{' '}
                        {renderInlineMarkdown(a.guardOrMitigation)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] p-5 flex items-center gap-3 text-sm text-[var(--cc-text-primary)]">
              <CheckCircle2 className="w-5 h-5 text-[var(--cc-positive)] shrink-0" />
              <div>
                <div className="font-semibold">No open TODOs or critical risks</div>
                <p className="text-xs text-[var(--cc-text-secondary)] mt-0.5">
                  {allAssumptions.length === 0
                    ? 'No risks or assumptions recorded yet.'
                    : 'All recorded risks are handled in this diff.'}
                </p>
              </div>
            </div>
          )}

          {handledRisks.length > 0 && (
            <div className="rounded-xl border border-[var(--cc-positive-border)]/60 bg-[var(--cc-bg-surface)] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--cc-positive)] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  Safeguards Handled in This Change ({handledRisks.length})
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {handledRisks.map((a) => {
                  const meta = getRiskStatusMeta(a.status);
                  return (
                    <div
                      key={a.id}
                      className="rounded-lg border border-[var(--cc-positive-border)]/50 bg-[var(--cc-bg-surface)] p-3.5 text-xs space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1 uppercase font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--cc-positive-soft)]/70 border border-[var(--cc-positive-border)]/60 text-[var(--cc-positive)]">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          {a.severity} · {meta.shortLabel}
                        </span>
                        {a.anchor && (
                          <span className="font-mono text-[10.5px] text-[var(--cc-text-muted)]">
                            {a.anchor.label}
                          </span>
                        )}
                      </div>
                      <div className="font-medium text-[var(--cc-text-primary)] leading-snug">
                        {renderInlineMarkdown(a.statement)}
                      </div>
                      <div className="text-[var(--cc-text-secondary)] leading-relaxed">
                        <strong className="text-[var(--cc-positive)]">
                          {meta.mitigationHeading}:
                        </strong>{' '}
                        {renderInlineMarkdown(a.guardOrMitigation)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {boundaries.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--cc-text-muted)]">
                Cross-Boundary Risk Contracts ({boundaries.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {boundaries.map((b) => {
                  const signal = resolveBoundaryRiskSignal(b, blastRadius);
                  const badgeCls =
                    signal.tone === 'danger'
                      ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                      : signal.tone === 'signal'
                        ? 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]'
                        : 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)]';
                  return (
                    <div
                      key={b.id}
                      className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--cc-text-primary)]">
                        <span className="px-2 py-0.5 rounded bg-[var(--cc-bg-elevated)] text-[var(--cc-accent)]">
                          {b.from}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
                        <span className="px-2 py-0.5 rounded bg-[var(--cc-bg-elevated)] text-[var(--cc-positive)]">
                          {b.to}
                        </span>
                        <span
                          className={`ml-auto text-[10px] uppercase font-mono px-1.5 py-0.5 rounded border ${badgeCls}`}
                        >
                          {signal.severity}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[var(--cc-accent)] bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] rounded px-2 py-0.5 inline-block">
                        {b.protocol}
                      </div>
                      <p className="text-xs text-[var(--cc-text-secondary)] leading-relaxed flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0 mt-0.5" />
                        <span>{renderInlineMarkdown(b.riskNote)}</span>
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function FlowGraphSlide({
  doc,
  preferredTraceId,
  onJumpToDebugger,
  onJumpToConcept,
  onAskAboutBlock,
}: {
  doc: ClarityDocument;
  preferredTraceId?: string;
  onJumpToDebugger: (traceId: string, stepIndex: number) => void;
  onJumpToConcept: (conceptId: string) => void;
  onAskAboutBlock: (prompt: string, contextLabel: string) => void;
}) {
  if (doc.traces.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-10 text-center space-y-2">
        <GitFork className="w-8 h-8 text-[var(--cc-text-faint)]" />
        <h2 className="text-lg font-semibold text-[var(--cc-text-primary)]">
          No Execution Traces Available
        </h2>
        <p className="text-sm text-[var(--cc-text-muted)] max-w-md">
          Add at least one walkthrough trace to visualize call graphs and What-If branches here.
        </p>
      </div>
    );
  }

  const initialTraceId =
    preferredTraceId && doc.traces.some((t) => t.id === preferredTraceId)
      ? preferredTraceId
      : doc.traces[0].id;

  return (
    <div data-no-swipe="true" className="flex-1 min-h-0 h-full flex flex-col overflow-hidden">
      <FlowGraphView
        doc={doc}
        activeTraceId={initialTraceId}
        activeStepIndex={0}
        onJumpToDebugger={onJumpToDebugger}
        onJumpToConcept={onJumpToConcept}
        onAskAboutBlock={onAskAboutBlock}
      />
    </div>
  );
}

function resolveRelatedFile(files: CodeFile[] | undefined, ref: string): CodeFile | null {
  if (!files || files.length === 0) return null;
  const trimmed = ref.trim();
  if (!trimmed) return null;
  const byIdOrPath = files.find((f) => f.id === trimmed || f.path === trimmed);
  if (byIdOrPath) return byIdOrPath;
  const targetBase = shortName(trimmed).toLowerCase();
  return files.find((f) => shortName(f.path).toLowerCase() === targetBase) ?? null;
}

function selectCompactDiffLines(file: CodeFile) {
  const lines = file.lines;
  if (lines.length <= DIFF_PEEK_MAX_LINES) return lines;
  const firstChanged = lines.findIndex((l) => l.change !== 'context');
  if (firstChanged < 0) return lines.slice(0, DIFF_PEEK_MAX_LINES);
  const start = Math.max(0, firstChanged - 2);
  return lines.slice(start, start + DIFF_PEEK_MAX_LINES);
}

export function ConceptSlide({
  concept,
  doc,
}: {
  concept: ConceptBreakdown | null;
  doc?: ClarityDocument;
}) {
  const [readingDepth] = useReadingDepth();
  const canStep = (concept?.blocks.length ?? 0) >= 3;
  const [beatIndex, setBeatIndex] = useState(0);
  const [showAll, setShowAll] = useState(true);
  const [peekedFileRef, setPeekedFileRef] = useState<string | null>(null);

  useEffect(() => {
    setBeatIndex(0);
    setShowAll(true);
    setPeekedFileRef(null);
  }, [concept?.id, concept?.blocks.length]);

  if (!concept) {
    return (
      <div className="h-full flex items-center justify-center p-10 text-[var(--cc-text-muted)] text-sm">
        No concept content attached to this slide.
      </div>
    );
  }

  const totalBeats = 1 + concept.blocks.length;
  const safeBeat = Math.min(Math.max(0, beatIndex), Math.max(0, totalBeats - 1));
  const activeBlock = safeBeat > 0 ? concept.blocks[safeBeat - 1] ?? null : null;
  const peekedFile = peekedFileRef ? resolveRelatedFile(doc?.files, peekedFileRef) : null;
  const peekedLines = peekedFile ? selectCompactDiffLines(peekedFile) : [];

  const renderOverviewCard = () => (
    <div className="rounded-2xl border border-[var(--cc-accent-border)] bg-[var(--cc-bg-surface)] p-5 sm:p-6 space-y-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-md bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[var(--cc-accent)]">
          <BookOpen className="w-3.5 h-3.5" />
          {concept.category}
        </span>
        <span className="cc-meta-tag">
          {CONCEPT_DIFFICULTY_LABELS[concept.difficulty] ?? concept.difficulty}
        </span>
        {concept.estimatedMinutes && (
          <span className="text-xs font-mono text-[var(--cc-text-muted)]">
            ~{concept.estimatedMinutes} min
          </span>
        )}
      </div>

      <h2 className="font-display text-xl sm:text-3xl font-semibold text-[var(--cc-text-primary)]">
        {concept.title}
      </h2>

      <RichProse
        text={concept.tldr}
        compact
        className="text-sm sm:text-base text-[var(--cc-text-primary)] leading-relaxed"
      />

      <div className="rounded-xl border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-4 py-3 text-xs sm:text-sm text-[var(--cc-text-primary)] leading-relaxed space-y-1">
        <div className="font-semibold text-[var(--cc-signal)]">Why it matters in this change</div>
        <RichProse text={concept.whyItMattersHere} compact />
      </div>

      {concept.relatedFiles.length > 0 && (
        <div className="space-y-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--cc-text-muted)] mr-1">Related files:</span>
            {concept.relatedFiles.map((fileRef) => {
              const matched = resolveRelatedFile(doc?.files, fileRef);
              const isOpen = peekedFileRef === fileRef;
              if (!matched) {
                return (
                  <span
                    key={fileRef}
                    className="text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--cc-bg-code)] border border-[var(--cc-border-default)] text-[var(--cc-text-secondary)]"
                  >
                    {fileRef}
                  </span>
                );
              }
              return (
                <button
                  key={fileRef}
                  type="button"
                  aria-pressed={isOpen}
                  onClick={() => setPeekedFileRef((cur) => (cur === fileRef ? null : fileRef))}
                  className={`cc-touch-pill inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded border transition-colors ${
                    isOpen
                      ? 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)] font-semibold'
                      : 'bg-[var(--cc-bg-code)] border-[var(--cc-border-default)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-accent-border)]'
                  }`}
                >
                  <FileCode2 className="w-3 h-3 shrink-0" />
                  <span>{shortName(matched.path)}</span>
                  <span className="text-[10px] opacity-80">
                    +{matched.additions}/-{matched.deletions}
                  </span>
                </button>
              );
            })}
          </div>

          {peekedFile && (
            <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] overflow-hidden">
              <div className="px-3 py-2 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <FileCode2 className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
                  <FilePathLabel path={peekedFile.path} className="text-xs" />
                  <span className="font-mono text-[11px] shrink-0 tabular-nums">
                    <span className="text-[var(--cc-positive)]">+{peekedFile.additions}</span>{' '}
                    <span className="text-[var(--cc-danger)]">-{peekedFile.deletions}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPeekedFileRef(null)}
                  aria-label={`Close diff preview for ${shortName(peekedFile.path)}`}
                  className="cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]"
                >
                  <X className="w-3 h-3" />
                  Close
                </button>
              </div>
              <div className="overflow-x-auto py-2 font-mono text-[11.5px] leading-[1.65]">
                {peekedLines.map((line, idx) => {
                  const isAdded = line.change === 'added';
                  const isRemoved = line.change === 'removed';
                  const highlighted = highlightLine(line.text, peekedFile.language);
                  return (
                    <div
                      key={`${peekedFile.id}-peek-${idx}-${line.lineNumber}`}
                      className={`px-3 flex items-start gap-2.5 whitespace-pre ${
                        isAdded
                          ? 'bg-[var(--cc-positive-soft)]'
                          : isRemoved
                            ? 'bg-[var(--cc-danger-soft)]'
                            : ''
                      }`}
                    >
                      <span className="w-8 shrink-0 text-right text-[10.5px] text-[var(--cc-text-muted)] tabular-nums select-none">
                        {isRemoved ? line.oldLineNumber ?? '' : line.lineNumber}
                      </span>
                      <span
                        className={`w-3 shrink-0 select-none ${
                          isAdded
                            ? 'text-[var(--cc-positive)]'
                            : isRemoved
                              ? 'text-[var(--cc-danger)]'
                              : 'text-transparent'
                        }`}
                      >
                        {isAdded ? '+' : isRemoved ? '-' : ' '}
                      </span>
                      <span
                        className={isRemoved ? 'line-through decoration-[var(--cc-danger)]/50' : ''}
                        dangerouslySetInnerHTML={{ __html: highlighted }}
                      />
                    </div>
                  );
                })}
                {peekedFile.lines.length > peekedLines.length && (
                  <div className="px-3 pt-1.5 text-[11px] font-sans text-[var(--cc-text-muted)]">
                    Showing {peekedLines.length} of {peekedFile.lines.length} diff lines
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-5xl mx-auto px-3.5 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-5">
      {/* Pacing Switcher & Single Compact Stepper Row (offered for concepts with >= 3 learning blocks) */}
      {canStep && (
        <div
          data-concept-slide-pacing="true"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <div
            role="group"
            aria-label="Concept pacing mode"
            className="inline-flex flex-wrap items-center rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={showAll}
              onClick={() => setShowAll(true)}
              className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                showAll
                  ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                  : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>All Blocks</span>
            </button>
            <button
              type="button"
              aria-pressed={!showAll}
              onClick={() => setShowAll(false)}
              className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                !showAll
                  ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                  : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
              }`}
            >
              <ListOrdered className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Step-by-Step</span>
              <span className="font-mono text-[10px] opacity-75 tabular-nums">
                ({concept.blocks.length})
              </span>
            </button>
          </div>

          {!showAll && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="cc-meta-tag tabular-nums">
                Step {safeBeat + 1} of {totalBeats}
              </span>
              <span className="text-xs font-medium text-[var(--cc-text-secondary)] truncate max-w-[14rem] hidden sm:inline">
                {safeBeat === 0 ? 'Overview' : activeBlock?.title ?? ''}
              </span>
              <button
                type="button"
                disabled={safeBeat === 0}
                onClick={() => setBeatIndex((b) => Math.max(0, b - 1))}
                className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Prev
              </button>
              <button
                type="button"
                disabled={safeBeat >= totalBeats - 1}
                onClick={() => setBeatIndex((b) => Math.min(totalBeats - 1, b + 1))}
                className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-40"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Slide Content */}
      {showAll || !canStep ? (
        <>
          {renderOverviewCard()}
          {concept.blocks.length > 0 && (
            <LearningBlockList
              blocks={concept.blocks}
              scopeKey={concept.id}
              docId={doc?.id}
              readingDepth={readingDepth}
              collapsible
            />
          )}
        </>
      ) : safeBeat === 0 ? (
        renderOverviewCard()
      ) : activeBlock ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[var(--cc-accent)] shrink-0">
                {concept.category}
              </span>
              <h2 className="font-display text-base sm:text-lg font-semibold text-[var(--cc-text-primary)] truncate">
                {concept.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setBeatIndex(0)}
              className="cc-touch-pill text-xs text-[var(--cc-accent)] hover:underline shrink-0"
            >
              Back to Overview
            </button>
          </div>
          <LearningBlockList
            blocks={[activeBlock]}
            scopeKey={concept.id}
            docId={doc?.id}
            readingDepth="guided"
            indexOffset={safeBeat - 1}
          />
        </div>
      ) : null}
    </div>
  );
}
