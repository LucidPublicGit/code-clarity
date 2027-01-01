import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Flag,
  GitBranch,
  HelpCircle,
  Layers,
  Variable,
  X,
} from 'lucide-react';
import type {
  AssumptionItem,
  ClarityDocument,
  QAItem,
  StackFrame,
} from '@shared/schema';
import {
  getRiskStatusMeta,
  sortRisksActionFirst,
} from '@shared/riskSemantics';
import { renderInlineMarkdown } from '@/lib/markdown';
import { useReadingDepth } from '@/lib/readingDepth';
import { WatchScopeBadge } from '../debugger/VariableTimeline';
import type { SelectedStepEntry } from './flowTypes';

const SEVERITY_LABELS: Record<AssumptionItem['severity'], string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

interface ResolvedCallStackTarget {
  traceId: string;
  stepId: string;
  stepIndex: number;
  matchedStep: boolean;
}

export interface StoryStateTabProps {
  doc: ClarityDocument;
  selectedEntry: SelectedStepEntry;
  changedWatchCount: number;
  onSelectBranchTarget: (traceId: string, stepId: string) => void;
  onJumpToConcept: (conceptId: string) => void;
}

export function StoryStateTab({
  doc,
  selectedEntry,
  changedWatchCount,
  onSelectBranchTarget,
  onJumpToConcept,
}: StoryStateTabProps) {
  const [readingDepth] = useReadingDepth();
  const isSkim = readingDepth === 'skim';
  const [whyExpanded, setWhyExpanded] = useState(false);
  const whyPanelId = useId();

  useEffect(() => {
    setWhyExpanded(false);
  }, [selectedEntry.trace.id, selectedEntry.step.id, isSkim]);

  return (
    <div className={isSkim ? 'space-y-2.5' : 'space-y-4'}>
      <div className={isSkim ? 'space-y-1.5' : 'space-y-2.5'}>
        <p
          className={`text-xs text-[var(--cc-text-secondary)] ${
            isSkim ? 'leading-snug line-clamp-2' : 'leading-relaxed'
          }`}
        >
          {renderInlineMarkdown(selectedEntry.step.narrative)}
        </p>
        {selectedEntry.step.whyThisMatters &&
          (isSkim ? (
            <div className="rounded-lg bg-[var(--cc-bg-code)] border-l-2 border-[var(--cc-accent)] border-y border-r border-y-[var(--cc-border-subtle)] border-r-[var(--cc-border-subtle)] overflow-hidden">
              <button
                type="button"
                aria-expanded={whyExpanded}
                aria-controls={whyPanelId}
                onClick={() => setWhyExpanded((v) => !v)}
                className="w-full text-left px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2 hover:bg-[var(--cc-bg-elevated)] transition-colors"
              >
                <span className="font-mono uppercase tracking-wider text-[10px] font-semibold text-[var(--cc-accent)]">
                  Why this matters
                </span>
                {whyExpanded ? (
                  <ChevronDown
                    className="w-3 h-3 text-[var(--cc-text-muted)] shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <ChevronRight
                    className="w-3 h-3 text-[var(--cc-text-muted)] shrink-0"
                    aria-hidden="true"
                  />
                )}
              </button>
              {whyExpanded && (
                <div
                  id={whyPanelId}
                  className="px-2.5 pb-2 pt-1.5 border-t border-[var(--cc-border-subtle)] text-xs text-[var(--cc-text-secondary)] leading-snug"
                >
                  {renderInlineMarkdown(selectedEntry.step.whyThisMatters)}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg bg-[var(--cc-bg-code)] border-l-2 border-[var(--cc-accent)] border-y border-r border-y-[var(--cc-border-subtle)] border-r-[var(--cc-border-subtle)] px-3 py-2 text-xs text-[var(--cc-text-secondary)] space-y-0.5">
              <div className="font-mono uppercase tracking-wider text-[10px] font-semibold text-[var(--cc-accent)]">
                Why this matters
              </div>
              <div className="leading-relaxed">
                {renderInlineMarkdown(selectedEntry.step.whyThisMatters)}
              </div>
            </div>
          ))}
      </div>

      {/* What-If Branch Jumps */}
      {(selectedEntry.step.branches?.length ?? 0) > 0 && (
        <div className={isSkim ? 'space-y-1.5' : 'space-y-2'}>
          <div className="cc-eyebrow text-[var(--cc-signal)] flex items-center gap-1.5">
            <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
            Branches From Here
          </div>
          <div className={isSkim ? 'space-y-1' : 'space-y-1.5'}>
            {selectedEntry.step.branches?.map((br) => (
              <button
                key={br.id}
                type="button"
                onClick={() => {
                  const targetTrace = doc.traces.find((t) => t.id === br.targetTraceId);
                  const targetStepId = br.targetStepId ?? targetTrace?.steps[0]?.id;
                  if (targetTrace && targetStepId) {
                    onSelectBranchTarget(targetTrace.id, targetStepId);
                  }
                }}
                className={`w-full text-left rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] hover:opacity-90 transition-colors ${
                  isSkim ? 'px-2.5 py-1.5 text-[11px]' : 'p-2.5 text-xs'
                }`}
              >
                <div className="font-semibold text-[var(--cc-signal)]">{br.label}</div>
                <div
                  className={`font-mono text-[var(--cc-text-secondary)] mt-0.5 ${
                    isSkim ? 'text-[11px] truncate' : 'text-xs'
                  }`}
                >
                  {br.condition}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Key Watch Changes with Scope Pills */}
      {selectedEntry.step.watches.length > 0 && (
        <div className={isSkim ? 'space-y-1.5' : 'space-y-2'}>
          <div className="flex items-center justify-between gap-2">
            <div className="cc-eyebrow flex items-center gap-1.5">
              <Variable className="w-3.5 h-3.5 text-[var(--cc-positive)]" aria-hidden="true" />
              State Snapshot
            </div>
            {changedWatchCount > 0 && (
              <span className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[var(--cc-positive)] tabular-nums">
                {changedWatchCount} changed
              </span>
            )}
          </div>
          <div className="divide-y divide-[var(--cc-border-subtle)] rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]">
            {selectedEntry.step.watches.map((w, idx) =>
              isSkim ? (
                <div
                  key={`${w.name}-${idx}`}
                  data-watch-density="compact"
                  className={`px-2.5 py-1 font-mono text-[11px] flex items-center justify-between gap-2 ${
                    w.changed ? 'bg-[var(--cc-positive-soft)]/50' : ''
                  }`}
                >
                  <span className="text-[var(--cc-accent)] font-medium truncate max-w-[45%]">
                    {w.name}
                  </span>
                  <span className="flex items-center gap-1 min-w-0 truncate">
                    {w.previousValue && (
                      <>
                        <span className="text-[var(--cc-text-muted)] line-through text-[10px] truncate max-w-[80px]">
                          {w.previousValue}
                        </span>
                        <span className="text-[var(--cc-text-muted)] shrink-0">→</span>
                      </>
                    )}
                    <span
                      className={`truncate ${
                        w.changed
                          ? 'text-[var(--cc-positive)] font-semibold'
                          : 'text-[var(--cc-text-primary)]'
                      }`}
                    >
                      {w.value}
                    </span>
                  </span>
                </div>
              ) : (
                <div
                  key={`${w.name}-${idx}`}
                  className={`px-3 py-2 font-mono text-xs space-y-1 ${
                    w.changed ? 'bg-[var(--cc-positive-soft)]/50' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--cc-accent)] font-medium truncate">
                      {w.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {w.type && (
                        <span className="text-[10px] text-[var(--cc-text-muted)]">
                          {w.type}
                        </span>
                      )}
                      {w.scope && <WatchScopeBadge scope={w.scope} />}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {w.previousValue && (
                      <>
                        <span className="text-[var(--cc-text-muted)] line-through text-[11px]">
                          {w.previousValue}
                        </span>
                        <span className="text-[var(--cc-text-muted)]">→</span>
                      </>
                    )}
                    <span
                      className={
                        w.changed
                          ? 'text-[var(--cc-positive)] font-semibold'
                          : 'text-[var(--cc-text-primary)]'
                      }
                    >
                      {w.value}
                    </span>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* Linked Concepts */}
      {(selectedEntry.step.linkedConceptIds?.length ?? 0) > 0 && (
        <div className={`flex flex-wrap gap-1.5 ${isSkim ? 'pt-0.5' : 'pt-1'}`}>
          {selectedEntry.step.linkedConceptIds?.map((cid) => {
            const c = doc.concepts.find((item) => item.id === cid);
            if (!c) return null;
            return (
              <button
                key={cid}
                type="button"
                onClick={() => onJumpToConcept(cid)}
                className={`cc-btn-secondary ${
                  isSkim ? 'text-[11px] px-2 py-0.5' : 'text-xs px-2.5 py-1'
                }`}
              >
                Concept: {c.title} →
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface CallStackTabProps {
  doc: ClarityDocument;
  selectedEntry: SelectedStepEntry;
  onSelectStep?: (traceId: string, stepId: string) => void;
  onSelectBranchTarget: (traceId: string, stepId: string) => void;
  onJumpToDebugger?: (traceId: string, stepIndex: number) => void;
}

export function CallStackTab({
  doc,
  selectedEntry,
  onSelectStep,
  onSelectBranchTarget,
  onJumpToDebugger,
}: CallStackTabProps) {
  const [readingDepth] = useReadingDepth();
  const isSkim = readingDepth === 'skim';
  const [externalFrameNotice, setExternalFrameNotice] = useState<string | null>(null);

  useEffect(() => {
    setExternalFrameNotice(null);
  }, [selectedEntry.trace.id, selectedEntry.step.id]);

  const fileIdsInDoc = useMemo(() => new Set(doc.files.map((f) => f.id)), [doc.files]);

  const resolveFrameTarget = useCallback(
    (frame: StackFrame): ResolvedCallStackTarget => {
      // 1. Prefer a step in the active trace covering the frame's file & line
      const activeExactIdx = selectedEntry.trace.steps.findIndex(
        (s) => s.fileId === frame.fileId && frame.line >= s.startLine && frame.line <= s.endLine
      );
      if (activeExactIdx !== -1) {
        return {
          traceId: selectedEntry.trace.id,
          stepId: selectedEntry.trace.steps[activeExactIdx].id,
          stepIndex: activeExactIdx,
          matchedStep: true,
        };
      }

      // 2. Next check any trace covering the frame's file & line
      for (const tr of doc.traces) {
        const exactIdx = tr.steps.findIndex(
          (s) => s.fileId === frame.fileId && frame.line >= s.startLine && frame.line <= s.endLine
        );
        if (exactIdx !== -1) {
          return {
            traceId: tr.id,
            stepId: tr.steps[exactIdx].id,
            stepIndex: exactIdx,
            matchedStep: true,
          };
        }
      }

      // 3. Next check any step in the active trace or other traces touching that file
      const activeFileIdx = selectedEntry.trace.steps.findIndex((s) => s.fileId === frame.fileId);
      if (activeFileIdx !== -1) {
        return {
          traceId: selectedEntry.trace.id,
          stepId: selectedEntry.trace.steps[activeFileIdx].id,
          stepIndex: activeFileIdx,
          matchedStep: true,
        };
      }
      for (const tr of doc.traces) {
        const fileIdx = tr.steps.findIndex((s) => s.fileId === frame.fileId);
        if (fileIdx !== -1) {
          return {
            traceId: tr.id,
            stepId: tr.steps[fileIdx].id,
            stepIndex: fileIdx,
            matchedStep: true,
          };
        }
      }

      // 4. Fallback: currently selected trace step when no trace step references this file
      return {
        traceId: selectedEntry.trace.id,
        stepId: selectedEntry.step.id,
        stepIndex: selectedEntry.stepIndex,
        matchedStep: false,
      };
    },
    [doc.traces, selectedEntry]
  );

  const handleClickCallStackFrame = (frame: StackFrame) => {
    const isInChangelist = fileIdsInDoc.has(frame.fileId);
    if (!isInChangelist) {
      setExternalFrameNotice(
        `External frame (${frame.fileName}:${frame.line}${frame.module ? ` · ${frame.module}` : ''}) is outside the modified files in this changelist.`
      );
      return;
    }

    setExternalFrameNotice(null);
    const target = resolveFrameTarget(frame);

    if (target.matchedStep) {
      const selectStep = onSelectStep ?? onSelectBranchTarget;
      selectStep(target.traceId, target.stepId);
      return;
    }

    onJumpToDebugger?.(target.traceId, target.stepIndex);
  };

  return (
    <div className={isSkim ? 'space-y-1.5' : 'space-y-2.5'}>
      <div className="cc-eyebrow flex items-center gap-1.5">
        <Layers className="w-3.5 h-3.5 text-[var(--cc-signal)]" aria-hidden="true" />
        Call Stack (Outer → Active)
      </div>
      {selectedEntry.step.callStack.length > 0 ? (
        <div className={`font-mono ${isSkim ? 'space-y-0.5 text-[11px]' : 'space-y-1 text-xs'}`}>
          {[...selectedEntry.step.callStack].reverse().map((frame, idx, arr) => {
            const isLeaf = idx === arr.length - 1;
            const isInChangelist = fileIdsInDoc.has(frame.fileId);
            const target = isInChangelist ? resolveFrameTarget(frame) : null;
            const frameTitle = !isInChangelist
              ? `External frame: ${frame.fileName}:${frame.line}${frame.module ? ` (${frame.module})` : ''}`
              : target?.matchedStep
                ? `Focus Step ${target.stepIndex + 1} in Flow Graph (${frame.fileName}:${frame.line})`
                : `Jump to ${frame.fileName}:${frame.line}`;

            return (
              <button
                key={`${frame.fn}-${frame.fileId}-${frame.line}-${idx}`}
                type="button"
                onClick={() => handleClickCallStackFrame(frame)}
                style={{ paddingLeft: 8 + idx * (isSkim ? 8 : 10) }}
                title={frameTitle}
                className={`w-full min-w-0 text-left pr-2 rounded-md border border-transparent hover:border-[var(--cc-border-subtle)] hover:bg-[var(--cc-bg-elevated)] transition-colors flex items-center justify-between gap-2 ${
                  isSkim ? 'py-0.5' : 'py-1'
                } ${
                  isLeaf
                    ? 'text-[var(--cc-signal)] font-semibold bg-[var(--cc-signal-soft)]/40'
                    : 'text-[var(--cc-text-secondary)]'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[var(--cc-text-faint)] shrink-0">
                    {idx === 0 ? '●' : '↳'}
                  </span>
                  <span className="truncate">{frame.fn}</span>
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] text-[var(--cc-text-muted)] shrink-0 tabular-nums">
                  <span className="truncate max-w-[140px]">
                    {frame.fileName}:{frame.line}
                  </span>
                  {!isInChangelist && (
                    <ExternalLink
                      className="w-2.5 h-2.5 text-[var(--cc-text-faint)] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] px-3 py-4 text-xs text-[var(--cc-text-muted)] text-center">
          No call stack frames recorded for this step.
        </div>
      )}

      {externalFrameNotice && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-2.5 py-2 text-[11px] text-[var(--cc-text-primary)] flex items-start justify-between gap-2"
        >
          <span className="leading-relaxed">{externalFrameNotice}</span>
          <button
            type="button"
            aria-label="Dismiss external frame notice"
            onClick={() => setExternalFrameNotice(null)}
            className="text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] shrink-0 mt-0.5"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export interface RisksQaTabProps {
  selectedRisks: AssumptionItem[];
  selectedQas: QAItem[];
  expandedRiskIds: Set<string>;
  expandedQaIds: Set<string>;
  onToggleRiskExpanded: (riskId: string) => void;
  onToggleQaExpanded: (qaId: string) => void;
}

export function RisksQaTab({
  selectedRisks,
  selectedQas,
  expandedRiskIds,
  expandedQaIds,
  onToggleRiskExpanded,
  onToggleQaExpanded,
}: RisksQaTabProps) {
  const [readingDepth] = useReadingDepth();
  const isSkim = readingDepth === 'skim';
  const panelIdPrefix = useId();
  const orderedRisks = useMemo(() => sortRisksActionFirst(selectedRisks), [selectedRisks]);

  const riskHeaderToneClass = useMemo(() => {
    if (orderedRisks.some((r) => r.status === 'flagged')) return 'text-[var(--cc-danger)]';
    if (orderedRisks.some((r) => r.status !== 'verified')) return 'text-[var(--cc-signal)]';
    return 'text-[var(--cc-positive)]';
  }, [orderedRisks]);

  if (orderedRisks.length === 0 && selectedQas.length === 0) {
    return (
      <div
        className={`rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-center ${
          isSkim ? 'px-3 py-3.5 space-y-1' : 'px-4 py-5 space-y-1.5'
        }`}
      >
        <p className="text-xs font-medium text-[var(--cc-text-secondary)]">
          No risks or Q&amp;A anchored near this step
        </p>
        {!isSkim && (
          <p className="text-[11px] text-[var(--cc-text-muted)]">
            Use Step in Debugger or Ask AI in the header above to inspect this block further.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={isSkim ? 'space-y-2.5' : 'space-y-4'}>
      {/* Clickable Risks Near This Block */}
      {orderedRisks.length > 0 && (
        <div className={isSkim ? 'space-y-1.5' : 'space-y-2'}>
          <div className={`cc-eyebrow ${riskHeaderToneClass} flex items-center gap-1.5`}>
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            Risks Near This Block ({orderedRisks.length})
          </div>
          {orderedRisks.map((r) => {
            const isExpanded = expandedRiskIds.has(r.id);
            const riskPanelId = `${panelIdPrefix}-risk-${r.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
            const meta = getRiskStatusMeta(r.status);
            const severityLabel = SEVERITY_LABELS[r.severity] ?? r.severity;
            const StatusIcon =
              meta.tone === 'danger' ? Flag : meta.tone === 'signal' ? Clock : CheckCircle2;
            const borderToneClass =
              meta.tone === 'danger'
                ? 'border-l-[var(--cc-danger)]'
                : meta.tone === 'signal'
                  ? 'border-l-[var(--cc-signal)]'
                  : 'border-l-[var(--cc-positive)]';
            const badgeToneClass =
              meta.tone === 'danger'
                ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                : meta.tone === 'signal'
                  ? 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]'
                  : 'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)]';
            const mitigationToneClass =
              meta.tone === 'danger'
                ? 'text-[var(--cc-danger)]'
                : meta.tone === 'signal'
                  ? 'text-[var(--cc-signal)]'
                  : 'text-[var(--cc-positive)]';

            return (
              <div
                key={r.id}
                data-risk-status={r.status}
                className={`rounded-lg bg-[var(--cc-bg-code)] border-l-2 ${borderToneClass} border-y border-r border-y-[var(--cc-border-subtle)] border-r-[var(--cc-border-subtle)] overflow-hidden`}
              >
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-controls={riskPanelId}
                  onClick={() => onToggleRiskExpanded(r.id)}
                  className={`w-full text-left text-xs text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] transition-colors flex items-start justify-between gap-2 ${
                    isSkim ? 'px-2.5 py-1.5' : 'p-2.5'
                  }`}
                >
                  <span className="min-w-0 space-y-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none ${badgeToneClass}`}
                      >
                        <StatusIcon className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        <span>{meta.label}</span>
                      </span>
                      <span className="px-1.5 py-0.5 rounded border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[10px] font-mono text-[var(--cc-text-muted)] leading-none">
                        {severityLabel}
                      </span>
                    </span>
                    <span className={`block text-[var(--cc-text-primary)] ${isSkim ? 'leading-snug' : 'leading-relaxed'}`}>
                      {renderInlineMarkdown(r.statement)}
                    </span>
                  </span>
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                </button>
                {isExpanded && (
                  <div
                    id={riskPanelId}
                    className="px-2.5 pb-2.5 pt-1.5 border-t border-[var(--cc-border-subtle)] space-y-2 text-[11px]"
                  >
                    <div>
                      <span className="font-mono uppercase text-[10px] font-semibold text-[var(--cc-danger)] mr-1">
                        If violated:
                      </span>
                      <span className="text-[var(--cc-text-secondary)] leading-relaxed">
                        {renderInlineMarkdown(r.ifViolated)}
                      </span>
                    </div>
                    <div>
                      <span className={`font-mono uppercase text-[10px] font-semibold ${mitigationToneClass} mr-1`}>
                        {meta.mitigationHeading}:
                      </span>
                      <span className="text-[var(--cc-text-secondary)] leading-relaxed">
                        {renderInlineMarkdown(r.guardOrMitigation)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Clickable Q&A Near This Block */}
      {selectedQas.length > 0 && (
        <div className={isSkim ? 'space-y-1.5' : 'space-y-2'}>
          <div className="cc-eyebrow flex items-center gap-1.5">
            <HelpCircle className="w-3.5 h-3.5 text-[var(--cc-accent)]" aria-hidden="true" />
            Q&amp;A Near This Block ({selectedQas.length})
          </div>
          {selectedQas.map((q) => {
            const isExpanded = expandedQaIds.has(q.id);
            const qaPanelId = `${panelIdPrefix}-qa-${q.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
            const qaStatusLabel = q.status === 'answered' ? 'Answered' : 'Unanswered';
            return (
              <div
                key={q.id}
                className="rounded-lg bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] overflow-hidden"
              >
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-controls={qaPanelId}
                  onClick={() => onToggleQaExpanded(q.id)}
                  className={`w-full text-left text-xs text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] transition-colors space-y-1 ${
                    isSkim ? 'px-2.5 py-1.5' : 'p-2.5'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-[var(--cc-text-primary)] leading-snug">
                      {renderInlineMarkdown(q.question)}
                    </span>
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                  </div>
                  {q.answer && !isExpanded && !isSkim && (
                    <div className="text-[var(--cc-text-muted)] line-clamp-2">
                      {renderInlineMarkdown(q.answer)}
                    </div>
                  )}
                </button>
                {isExpanded && (
                  <div
                    id={qaPanelId}
                    className="px-2.5 pb-2.5 pt-1.5 border-t border-[var(--cc-border-subtle)] space-y-2 text-[11px]"
                  >
                    {q.answer ? (
                      <p className="text-[var(--cc-text-secondary)] leading-relaxed">
                        {renderInlineMarkdown(q.answer)}
                      </p>
                    ) : (
                      <p className="text-[var(--cc-text-muted)] italic">
                        Awaiting answer from author.
                      </p>
                    )}
                    <div className="text-[10px] font-mono text-[var(--cc-text-muted)]">
                      Asked by {q.askedBy} · {qaStatusLabel}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
