import { useEffect, useId, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  Sparkles,
  Variable,
} from 'lucide-react';
import type { ClarityDocument, DebugTrace, PresentationSlide, TraceStep } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { RichProse } from '@/lib/markdown';
import { buildTraceStepRecallKey } from '@/lib/recallStore';
import {
  PredictVerifyCard,
  type PredictVerifyPinpointState,
} from '@/components/code/PredictVerifyCard';
import type { PresentationPinpointState } from './TraceStepSlide';

const CALL_STACK_PREVIEW_LIMIT = 5;

export interface TraceStepInspectorProps {
  docId?: string;
  doc: ClarityDocument;
  trace: DebugTrace | null;
  step: TraceStep;
  predictMode?: boolean;
  stepRevealed?: boolean;
  pinpointState?: PresentationPinpointState | null;
  onStartPinpoint?: () => void;
  onRevealPinpoint?: () => void;
  onRetryPinpoint?: () => void;
  onCancelPinpoint?: () => void;
  onRevealStep?: () => void;
  onJumpToRef: (
    kind: PresentationSlide['kind'],
    refId: string,
    targetTraceId?: string
  ) => void;
  onPeekBranch: (traceId: string, stepId?: string) => void;
}

export function TraceStepInspector({
  docId,
  doc,
  trace,
  step,
  predictMode = false,
  stepRevealed = false,
  pinpointState = null,
  onStartPinpoint,
  onRevealPinpoint,
  onRetryPinpoint,
  onCancelPinpoint,
  onRevealStep,
  onJumpToRef,
  onPeekBranch,
}: TraceStepInspectorProps) {
  const resolvedDocId = docId ?? doc.id;
  const panelIdPrefix = useId();
  const watchesPanelId = `${panelIdPrefix}-watches`;
  const callStackPanelId = `${panelIdPrefix}-callstack`;
  const linkedConceptsPanelId = `${panelIdPrefix}-concepts`;
  const [watchesExpanded, setWatchesExpanded] = useState(false);
  const [callStackExpanded, setCallStackExpanded] = useState(false);
  const [linkedConceptsExpanded, setLinkedConceptsExpanded] = useState(false);
  const [showAllCallStack, setShowAllCallStack] = useState(false);

  const isMasked = Boolean(predictMode && !stepRevealed);
  const recallEntryId = trace ? buildTraceStepRecallKey(trace.id, step.id) : '';
  const pinpointTargetLines = useMemo(() => {
    const raw = step.checkPrompt?.pinpoint?.targetLines;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((n) => typeof n === 'number' && Number.isFinite(n))
      .map((n) => Math.floor(n));
  }, [step.checkPrompt?.pinpoint?.targetLines]);
  const hasPinpointCheck = Boolean(step.checkPrompt?.pinpoint && pinpointTargetLines.length > 0);
  const pinpointTargetFile = useMemo(() => {
    const fileRef = step.checkPrompt?.pinpoint?.fileId;
    if (!fileRef) return null;
    return doc.files.find((f) => f.id === fileRef || f.path === fileRef) ?? null;
  }, [doc.files, step.checkPrompt?.pinpoint?.fileId]);
  const isCrossFilePinpoint = Boolean(
    pinpointTargetFile && pinpointTargetFile.id !== step.fileId
  );
  const stepIndexInTrace = trace ? trace.steps.findIndex((s) => s.id === step.id) : -1;
  const stepLabel = trace
    ? `${trace.title} · Step ${stepIndexInTrace >= 0 ? stepIndexInTrace + 1 : 1}: ${step.title}`
    : step.title;

  // Reset transient inspector state when trace step changes
  useEffect(() => {
    setWatchesExpanded(false);
    setCallStackExpanded(false);
    setLinkedConceptsExpanded(false);
    setShowAllCallStack(false);
  }, [step.id, recallEntryId]);

  const handleRevealStepState = () => {
    onRevealStep?.();
  };

  const hasHiddenCallStackFrames = step.callStack.length > CALL_STACK_PREVIEW_LIMIT;
  const remainingCallStackFrames = step.callStack.length - CALL_STACK_PREVIEW_LIMIT;
  const visibleCallStack = showAllCallStack
    ? step.callStack
    : step.callStack.slice(0, CALL_STACK_PREVIEW_LIMIT);
  const mutatedWatchCount = step.watches.filter((w) => w.changed).length;
  const sharedPinpointState: PredictVerifyPinpointState | null =
    hasPinpointCheck && pinpointState?.active
      ? {
          active: pinpointState.active,
          status: pinpointState.status,
          pickedLine: pinpointState.pickedLine,
          targetLines: pinpointTargetLines,
          explanation: step.checkPrompt?.expectedAnswer,
          crossFileLabel:
            isCrossFilePinpoint && pinpointTargetFile
              ? shortName(pinpointTargetFile.path)
              : undefined,
        }
      : null;
  const resolvedLinkedConcepts = useMemo(
    () =>
      (step.linkedConceptIds ?? [])
        .map((cid) => doc.concepts.find((x) => x.id === cid))
        .filter((c): c is NonNullable<typeof c> => Boolean(c)),
    [step.linkedConceptIds, doc.concepts]
  );

  return (
    <aside className="flex flex-col lg:min-h-0 bg-[var(--cc-bg-shell)] lg:overflow-y-auto p-3.5 sm:p-4 space-y-4">
      {/* Step Narrative */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)]">
            {step.phase}
          </span>
          {trace && (
            <span className="text-[11px] text-[var(--cc-text-muted)] truncate">{trace.title}</span>
          )}
        </div>
        <h2 className="font-display text-base sm:text-lg font-semibold text-[var(--cc-text-primary)] leading-snug">
          {step.title}
        </h2>
        <RichProse
          text={step.narrative}
          compact
          className="text-sm text-[var(--cc-text-primary)] leading-relaxed"
        />

        {isMasked ? (
          <div className="rounded-xl border border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] p-3.5 space-y-2.5">
            <div className="font-mono uppercase tracking-wider text-[11px] font-semibold text-[var(--cc-violet)] flex items-center gap-1.5">
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
              Predict Mode · State Masked
            </div>
            <p className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
              Predict the rationale and mutated watch values before revealing them to the room.
            </p>
            <button
              type="button"
              onClick={handleRevealStepState}
              className="cc-btn-primary cc-touch-pill w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs"
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              Reveal Step State
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] p-3 text-xs text-[var(--cc-text-primary)] leading-relaxed">
            <div className="font-semibold text-[var(--cc-accent)] flex items-center gap-1.5 mb-1">
              <Sparkles className="w-3.5 h-3.5" />
              Why This Matters
            </div>
            <RichProse text={step.whyThisMatters} compact />
          </div>
        )}
      </div>

      {/* Live Check Prompt (Free-Text, Diagnostic MCQ, or Code Pinpoint) */}
      {step.checkPrompt && (
        <PredictVerifyCard
          docId={resolvedDocId}
          recallEntryId={recallEntryId}
          recallLabel={stepLabel}
          resetKey={step.id}
          checkPrompt={step.checkPrompt}
          fallbackLine={step.startLine}
          predictMode={predictMode}
          stepRevealed={stepRevealed}
          pinpoint={sharedPinpointState}
          hasPinpointCheck={hasPinpointCheck}
          canRevealBeforePinpoint={true}
          variant="presentation"
          onRevealStep={onRevealStep}
          onStartPinpoint={onStartPinpoint}
          onRevealPinpoint={onRevealPinpoint}
          onRetryPinpoint={onRetryPinpoint}
          onCancelPinpoint={onCancelPinpoint}
        />
      )}

      {/* Collapsible Watch Variables */}
      <div className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] overflow-hidden">
        <div
          className={`px-3 py-2 bg-[var(--cc-bg-elevated)] flex items-center justify-between gap-2 ${
            watchesExpanded ? 'border-b border-[var(--cc-border-subtle)]' : ''
          }`}
        >
          <button
            type="button"
            onClick={() => setWatchesExpanded((v) => !v)}
            aria-expanded={watchesExpanded}
            aria-controls={watchesPanelId}
            className="min-w-0 flex-1 inline-flex items-center gap-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] transition-colors"
          >
            {watchesExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
            )}
            <Variable className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0" />
            <span className="truncate">Watch Variables ({step.watches.length})</span>
            {mutatedWatchCount > 0 && !isMasked && (
              <span className="ml-auto font-mono text-[10px] font-medium normal-case tracking-normal px-1.5 py-0.5 rounded bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[var(--cc-positive)] shrink-0">
                {mutatedWatchCount} changed
              </span>
            )}
          </button>
          {isMasked && mutatedWatchCount > 0 && (
            <button
              type="button"
              onClick={handleRevealStepState}
              className="shrink-0 text-[11px] font-medium text-[var(--cc-violet)] hover:underline inline-flex items-center gap-1"
            >
              <Eye className="w-3 h-3" />
              Reveal ({mutatedWatchCount})
            </button>
          )}
        </div>
        {watchesExpanded && (
          <div id={watchesPanelId}>
            {step.watches.length === 0 ? (
              <div className="p-3.5 text-xs text-[var(--cc-text-muted)]">
                No active watch variables.
              </div>
            ) : (
              <div className="divide-y divide-[var(--cc-border-subtle)]">
                {step.watches.map((w) => {
                  const maskWatchValue = isMasked && Boolean(w.changed);
                  return (
                    <div
                      key={w.name}
                      className={`px-3.5 py-2.5 text-xs font-mono ${
                        w.changed
                          ? maskWatchValue
                            ? 'bg-[var(--cc-violet-soft)]'
                            : 'bg-[var(--cc-positive-soft)]'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--cc-accent)] font-semibold truncate">
                          {w.name}
                        </span>
                        {w.scope && (
                          <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] text-[var(--cc-text-muted)] shrink-0">
                            {w.scope}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-baseline gap-2">
                        {maskWatchValue ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--cc-violet-border)] bg-[var(--cc-bg-shell)] text-[11px] text-[var(--cc-violet)] font-medium">
                            <EyeOff className="w-3 h-3 shrink-0" />
                            Hidden until revealed
                          </span>
                        ) : (
                          <>
                            <span
                              className={
                                w.changed
                                  ? 'text-[var(--cc-positive)] font-semibold'
                                  : 'text-[var(--cc-text-primary)]'
                              }
                            >
                              {w.value}
                            </span>
                            {w.previousValue && w.changed && (
                              <span className="text-[11px] text-[var(--cc-text-muted)] line-through">
                                {w.previousValue}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                      {w.type && (
                        <div className="text-[10px] text-[var(--cc-text-muted)] mt-0.5">
                          {w.type}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Call Stack (default collapsed for live audience focus) */}
      {step.callStack.length > 0 && (
        <div className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] overflow-hidden">
          <button
            type="button"
            onClick={() => setCallStackExpanded((v) => !v)}
            aria-expanded={callStackExpanded}
            aria-controls={callStackPanelId}
            className={`w-full px-3 py-2 bg-[var(--cc-bg-elevated)] hover:bg-[var(--cc-bg-hover)] text-[11px] font-semibold uppercase tracking-wider text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] flex items-center justify-between gap-2 text-left transition-colors ${
              callStackExpanded ? 'border-b border-[var(--cc-border-subtle)]' : ''
            }`}
          >
            <span className="flex items-center gap-1.5 shrink-0">
              {callStackExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
              )}
              <Layers className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0" />
              Call Stack ({step.callStack.length})
            </span>
            {!callStackExpanded && step.callStack[0] && (
              <span className="font-mono text-[10px] font-normal normal-case tracking-normal text-[var(--cc-text-muted)] truncate">
                {step.callStack[0].fn}
              </span>
            )}
          </button>
          {callStackExpanded && (
            <div id={callStackPanelId} className="p-2.5 space-y-1.5">
              {visibleCallStack.map((frame, i) => (
                <div
                  key={`${frame.fn}-${i}`}
                  className={`px-2.5 py-1.5 rounded-lg border font-mono text-[11px] ${
                    i === 0
                      ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-text-primary)]'
                      : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)]'
                  }`}
                >
                  <div className="font-semibold truncate">{frame.fn}</div>
                  <div className="text-[10px] text-[var(--cc-text-muted)] flex items-center justify-between gap-2 mt-0.5">
                    <span className="truncate">
                      {frame.fileName}:{frame.line}
                    </span>
                    {frame.module && (
                      <span className="px-1.5 rounded bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] shrink-0">
                        {frame.module}
                      </span>
                    )}
                  </div>
                </div>
              ))}
              {hasHiddenCallStackFrames && (
                <button
                  type="button"
                  onClick={() => setShowAllCallStack((prev) => !prev)}
                  aria-expanded={showAllCallStack}
                  aria-controls={callStackPanelId}
                  className="w-full mt-1 px-2.5 py-1.5 rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] hover:bg-[var(--cc-bg-hover)] text-[11px] font-medium text-[var(--cc-accent)] transition-colors text-center"
                >
                  {showAllCallStack
                    ? 'Show fewer frames'
                    : `+${remainingCallStackFrames} more frame${remainingCallStackFrames === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* What-If Branches — always Peek in-place; BranchPeekModal offers explicit Jump to Slide */}
      {(step.branches?.length ?? 0) > 0 && (
        <div className="rounded-xl border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] p-3 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--cc-signal)] flex items-center gap-1.5">
            <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
            What-If Branches
          </div>
          {step.branches!.map((br) => (
            <button
              key={br.id}
              type="button"
              onClick={() => {
                if (br.targetTraceId) {
                  onPeekBranch(br.targetTraceId, br.targetStepId);
                } else {
                  onJumpToRef('trace-step', br.targetStepId ?? '', br.targetTraceId);
                }
              }}
              className="w-full flex items-center justify-between gap-2 rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-bg-shell)] hover:border-[var(--cc-signal)] hover:bg-[var(--cc-bg-elevated)] transition-colors p-2.5 text-left text-xs"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-[var(--cc-signal)]">{br.label}</span>
                {br.condition && (
                  <span className="block font-mono text-[10.5px] text-[var(--cc-text-muted)] mt-0.5 truncate">
                    if ({br.condition})
                  </span>
                )}
              </span>
              <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cc-text-secondary)]">
                <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Peek</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Collapsible Linked Concepts (default collapsed for live audience focus) */}
      {resolvedLinkedConcepts.length > 0 && (
        <div className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] overflow-hidden">
          <button
            type="button"
            onClick={() => setLinkedConceptsExpanded((v) => !v)}
            aria-expanded={linkedConceptsExpanded}
            aria-controls={linkedConceptsPanelId}
            className={`w-full px-3 py-2 bg-[var(--cc-bg-elevated)] hover:bg-[var(--cc-bg-hover)] text-[11px] font-semibold uppercase tracking-wider text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] flex items-center justify-between gap-2 text-left transition-colors ${
              linkedConceptsExpanded ? 'border-b border-[var(--cc-border-subtle)]' : ''
            }`}
          >
            <span className="flex items-center gap-1.5">
              {linkedConceptsExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
              )}
              <BookOpen className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
              Linked Concepts ({resolvedLinkedConcepts.length})
            </span>
          </button>
          {linkedConceptsExpanded && (
            <div id={linkedConceptsPanelId} className="p-2.5 flex flex-wrap gap-1.5">
              {resolvedLinkedConcepts.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onJumpToRef('concept', c.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[11px] text-[var(--cc-accent)] hover:opacity-90"
                >
                  <BookOpen className="w-3 h-3" />
                  {c.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
