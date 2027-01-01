import { useState } from 'react';
import { Drawer } from '@base-ui/react/drawer';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ClarityDocument,
  DebugTrace,
  InlineAnnotation,
  StackFrame,
  TraceBranch,
  TraceStep,
  WatchVariable,
} from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import { shortName } from '@shared/pathUtils';
import { cn } from '@/lib/cn';
import { ConfirmDialog } from './readiness/ConfirmDialog';
import {
  createCustomTrace,
  createNextTraceStep,
  duplicateTraceStep,
  getFileLineBounds,
  StepCheckPromptSection,
  StepCoreFieldsSection,
  TraceScenarioSettingsSection,
  useStableListKeys,
} from './debugger/TraceEditorCoreSections';
import {
  CallStackFramesSection,
  InlineAnnotationsSection,
  LinkedReferencesSection,
  WatchVariablesSection,
  WhatIfBranchesSection,
} from './debugger/TraceEditorSubforms';
import { DEFAULT_RECHECK_REASON } from './debugger/types';

export interface TraceStepEditorProps {
  doc: ClarityDocument;
  trace: DebugTrace;
  stepIndex: number;
  onUpdateTrace: (updated: DebugTrace) => void;
  onAddTrace?: (created: DebugTrace) => void;
  onDeleteTrace?: (traceId: string) => void;
  onClose: () => void;
  onSelectStep?: (index: number) => void;
}

type PendingDeleteAction =
  | { kind: 'step'; stepIndex: number; stepTitle: string; isLastStep: boolean }
  | { kind: 'trace'; traceId: string; traceTitle: string };

export function TraceStepEditor({
  doc,
  trace,
  stepIndex,
  onUpdateTrace,
  onAddTrace,
  onDeleteTrace,
  onClose,
  onSelectStep,
}: TraceStepEditorProps) {
  const safeIdx = Math.min(Math.max(0, stepIndex), Math.max(0, trace.steps.length - 1));
  const step = trace.steps[safeIdx] ?? null;

  const [pendingDelete, setPendingDelete] = useState<PendingDeleteAction | null>(null);

  const stepScopeKey = `${trace.id}:${step?.id ?? 'none'}`;
  const watchKeys = useStableListKeys(`${stepScopeKey}:watches`, step?.watches.length ?? 0);
  const frameKeys = useStableListKeys(`${stepScopeKey}:frames`, step?.callStack.length ?? 0);
  const annotationKeys = useStableListKeys(
    `${stepScopeKey}:annotations`,
    step?.inlineAnnotations?.length ?? 0
  );
  const branchFallbackKeys = useStableListKeys(
    `${stepScopeKey}:branches`,
    step?.branches?.length ?? 0
  );

  if (!step) return null;

  const availableTraces = doc.traces.length > 0 ? doc.traces : [trace];
  const fileBounds = getFileLineBounds(doc, step.fileId);

  const patchStep = (patch: Partial<TraceStep>, options?: { clearRecheck?: boolean }) => {
    const touchesLocation =
      patch.fileId !== undefined ||
      patch.startLine !== undefined ||
      patch.endLine !== undefined;
    const shouldClearRecheck = Boolean(options?.clearRecheck || touchesLocation);
    const nextSteps = trace.steps.map((s, idx) =>
      idx === safeIdx
        ? shouldClearRecheck
          ? { ...s, ...patch, needsRecheck: undefined, recheckReason: undefined }
          : { ...s, ...patch }
        : s
    );
    onUpdateTrace({ ...trace, steps: nextSteps });
  };

  const handleMarkChecked = () => {
    patchStep({}, { clearRecheck: true });
  };

  const handleFileChange = (nextFileId: string) => {
    const nextFile = doc.files.find((f) => f.id === nextFileId);
    const bounds = getFileLineBounds(doc, nextFileId);
    const clampedStart = Math.min(bounds.max, Math.max(bounds.min, step.startLine));
    const clampedEnd = Math.max(clampedStart, Math.min(bounds.max, step.endLine));
    const nextCallStack = step.callStack.map((frame, i) =>
      i === 0 && nextFile
        ? {
            ...frame,
            fileId: nextFile.id,
            fileName: shortName(nextFile.path) || nextFile.path,
            line: clampedStart,
          }
        : frame
    );
    patchStep({
      fileId: nextFileId,
      startLine: clampedStart,
      endLine: clampedEnd,
      callStack: nextCallStack,
    });
  };

  const handleCommitStartLine = (nextStart: number) => {
    const startLine = Math.min(fileBounds.max, Math.max(fileBounds.min, nextStart));
    const endLine = Math.min(fileBounds.max, Math.max(startLine, step.endLine));
    patchStep({ startLine, endLine });
  };

  const handleCommitEndLine = (nextEnd: number) => {
    const endLine = Math.min(fileBounds.max, Math.max(step.startLine, nextEnd));
    patchStep({ endLine });
  };

  // Call Stack helpers
  const handleAddFrame = () => {
    const targetFile = doc.files.find((f) => f.id === step.fileId) ?? doc.files[0];
    const nextFrame: StackFrame = {
      fn: 'CallerFunction',
      fileId: targetFile?.id ?? step.fileId,
      fileName: targetFile ? shortName(targetFile.path) || targetFile.path : 'file',
      line: step.startLine,
    };
    frameKeys.addKey();
    patchStep({ callStack: [...step.callStack, nextFrame] });
  };

  const handleUpdateFrame = (idx: number, patch: Partial<StackFrame>) => {
    patchStep({
      callStack: step.callStack.map((f, i) => (i === idx ? { ...f, ...patch } : f)),
    });
  };

  const handleRemoveFrame = (idx: number) => {
    frameKeys.removeKeyAt(idx);
    patchStep({ callStack: step.callStack.filter((_, i) => i !== idx) });
  };

  // Inline Annotation helpers
  const annotations = step.inlineAnnotations ?? [];
  const handleAddAnnotation = () => {
    const next: InlineAnnotation = {
      line: step.startLine,
      label: 'Key state change',
      tone: 'mutated',
    };
    annotationKeys.addKey();
    patchStep({ inlineAnnotations: [...annotations, next] });
  };

  const handleUpdateAnnotation = (idx: number, patch: Partial<InlineAnnotation>) => {
    patchStep({
      inlineAnnotations: annotations.map((a, i) => (i === idx ? { ...a, ...patch } : a)),
    });
  };

  const handleRemoveAnnotation = (idx: number) => {
    annotationKeys.removeKeyAt(idx);
    patchStep({ inlineAnnotations: annotations.filter((_, i) => i !== idx) });
  };

  // Linked concept / Q&A toggles
  const toggleLinkedConcept = (cid: string) => {
    const current = step.linkedConceptIds ?? [];
    patchStep({
      linkedConceptIds: current.includes(cid)
        ? current.filter((x) => x !== cid)
        : [...current, cid],
    });
  };

  const toggleLinkedQa = (qid: string) => {
    const current = step.linkedQaIds ?? [];
    patchStep({
      linkedQaIds: current.includes(qid) ? current.filter((x) => x !== qid) : [...current, qid],
    });
  };

  const handleCreateNewTrace = () => {
    if (!onAddTrace) return;
    onAddTrace(createCustomTrace(doc, step.fileId));
  };

  // Step ordering & lifecycle actions
  const handleAddStepAfter = () => {
    const newStep = createNextTraceStep(doc, step, safeIdx, fileBounds);
    const nextSteps = [
      ...trace.steps.slice(0, safeIdx + 1),
      newStep,
      ...trace.steps.slice(safeIdx + 1),
    ];
    onUpdateTrace({ ...trace, steps: nextSteps });
    onSelectStep?.(safeIdx + 1);
  };

  const handleDuplicateStep = () => {
    const copy = duplicateTraceStep(step);
    const nextSteps = [
      ...trace.steps.slice(0, safeIdx + 1),
      copy,
      ...trace.steps.slice(safeIdx + 1),
    ];
    onUpdateTrace({ ...trace, steps: nextSteps });
    onSelectStep?.(safeIdx + 1);
  };

  const handleMoveStep = (direction: -1 | 1) => {
    const targetIdx = safeIdx + direction;
    if (targetIdx < 0 || targetIdx >= trace.steps.length) return;
    const nextSteps = [...trace.steps];
    const [moved] = nextSteps.splice(safeIdx, 1);
    nextSteps.splice(targetIdx, 0, moved);
    onUpdateTrace({ ...trace, steps: nextSteps });
    onSelectStep?.(targetIdx);
  };

  const executeDeleteStep = (targetIdx: number) => {
    const nextSteps = trace.steps.filter((_, idx) => idx !== targetIdx);
    onUpdateTrace({ ...trace, steps: nextSteps });
    if (nextSteps.length === 0) {
      onClose();
    } else {
      onSelectStep?.(Math.min(targetIdx, nextSteps.length - 1));
    }
  };

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    const action = pendingDelete;
    setPendingDelete(null);
    if (action.kind === 'step') {
      executeDeleteStep(action.stepIndex);
    } else if (action.kind === 'trace' && onDeleteTrace) {
      onDeleteTrace(action.traceId);
      onClose();
    }
  };

  // Watch variable CRUD
  const handleAddWatch = () => {
    const nextWatch: WatchVariable = {
      name: `var${step.watches.length + 1}`,
      value: 'true',
      previousValue: 'false',
      changed: true,
    };
    watchKeys.addKey();
    patchStep({ watches: [...step.watches, nextWatch] });
  };

  const handleUpdateWatch = (idx: number, patch: Partial<WatchVariable>) => {
    const nextWatches = step.watches.map((w, i) => (i === idx ? { ...w, ...patch } : w));
    patchStep({ watches: nextWatches });
  };

  const handleRemoveWatch = (idx: number) => {
    watchKeys.removeKeyAt(idx);
    patchStep({ watches: step.watches.filter((_, i) => i !== idx) });
  };

  // What-If branch CRUD
  const branches = step.branches ?? [];

  const handleAddBranch = () => {
    const alternateTrace = availableTraces.find((t) => t.id !== trace.id) ?? availableTraces[0];
    const newBranch: TraceBranch = {
      id: createUniqueId('branch'),
      label: 'What if this check fails?',
      condition: 'condition == false',
      targetTraceId: alternateTrace.id,
      targetStepId: alternateTrace.steps[0]?.id,
      tone: 'warning',
    };
    branchFallbackKeys.addKey();
    patchStep({ branches: [...branches, newBranch] });
  };

  const handleUpdateBranch = (idx: number, patch: Partial<TraceBranch>) => {
    const nextBranches = branches.map((b, i) => (i === idx ? { ...b, ...patch } : b));
    patchStep({ branches: nextBranches });
  };

  const handleRemoveBranch = (idx: number) => {
    branchFallbackKeys.removeKeyAt(idx);
    const next = branches.filter((_, i) => i !== idx);
    patchStep({ branches: next.length > 0 ? next : undefined });
  };

  return (
    <Drawer.Root
      open={true}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      swipeDirection="right"
    >
      <Drawer.Portal>
        <Drawer.Backdrop className="cc-animate-fade fixed inset-0 z-50 bg-[var(--cc-scrim)]/45" />
        <Drawer.Viewport className="fixed inset-0 z-50 flex justify-end">
          <Drawer.Popup
            className={cn(
              'cc-animate-drawer w-full max-w-lg h-full',
              'bg-[var(--cc-bg-surface)] border-l border-[var(--cc-border-default)] shadow-2xl',
              'flex flex-col overflow-hidden outline-none'
            )}
          >
            <Drawer.Title className="sr-only">Edit Trace and Step</Drawer.Title>
            <Drawer.Content className="flex flex-col flex-1 min-h-0">
              {/* Header */}
              <div className="shrink-0 cc-safe-pt-3 pb-3 px-4 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="cc-eyebrow text-[var(--cc-signal)]">
                    Author Mode · Step {safeIdx + 1} of {trace.steps.length}
                  </div>
                  <div className="text-xs text-[var(--cc-text-secondary)] truncate mt-0.5">
                    {trace.title}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onAddTrace && (
                    <button
                      type="button"
                      onClick={handleCreateNewTrace}
                      className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                    >
                      <Plus className="w-3 h-3 text-[var(--cc-positive)]" />
                      New Trace
                    </button>
                  )}
                  <Drawer.Close
                    title="Close (Esc)"
                    aria-label="Close trace editor"
                    className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </Drawer.Close>
                </div>
              </div>

              {/* Step Lifecycle Action Bar */}
              <div className="shrink-0 px-4 py-2 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleAddStepAfter}
                    className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                  >
                    <Plus className="w-3 h-3 text-[var(--cc-accent)]" />
                    Add After
                  </button>
                  <button
                    type="button"
                    onClick={handleDuplicateStep}
                    className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                  >
                    <Copy className="w-3 h-3 text-[var(--cc-text-muted)]" />
                    Duplicate
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="Move step up"
                    aria-label="Move step up"
                    onClick={() => handleMoveStep(-1)}
                    disabled={safeIdx === 0}
                    className="cc-btn-secondary cc-touch-target p-2 sm:p-1.5 disabled:opacity-35 inline-flex items-center justify-center"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Move step down"
                    aria-label="Move step down"
                    onClick={() => handleMoveStep(1)}
                    disabled={safeIdx >= trace.steps.length - 1}
                    className="cc-btn-secondary cc-touch-target p-2 sm:p-1.5 disabled:opacity-35 inline-flex items-center justify-center"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete step"
                    onClick={() =>
                      setPendingDelete({
                        kind: 'step',
                        stepIndex: safeIdx,
                        stepTitle: step.title || `Step ${safeIdx + 1}`,
                        isLastStep: trace.steps.length <= 1,
                      })
                    }
                    className="cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-xs font-medium text-[var(--cc-danger)] hover:border-[var(--cc-danger)] transition-colors ml-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    Delete
                  </button>
                </div>
              </div>

              {/* Scrollable Form Body */}
              <div className="flex-1 min-h-0 overflow-y-auto cc-overscroll-contain p-4 space-y-4">
                <TraceScenarioSettingsSection
                  trace={trace}
                  canDeleteTrace={Boolean(onDeleteTrace && doc.traces.length > 1)}
                  onUpdateTrace={onUpdateTrace}
                  onRequestDeleteTrace={() =>
                    setPendingDelete({
                      kind: 'trace',
                      traceId: trace.id,
                      traceTitle: trace.title || 'Untitled Scenario',
                    })
                  }
                />

                {step.needsRecheck && (
                  <div
                    role="status"
                    className="flex flex-wrap items-start justify-between gap-2.5 rounded-xl border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-3 py-2.5"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 w-3.5 h-3.5 shrink-0 text-[var(--cc-signal)]"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-semibold text-[var(--cc-signal)]">
                          Needs Re-check
                        </div>
                        <p className="text-xs leading-relaxed text-[var(--cc-text-secondary)]">
                          {step.recheckReason?.trim() || DEFAULT_RECHECK_REASON}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleMarkChecked}
                      className="cc-btn-secondary cc-touch-pill shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 text-xs"
                    >
                      <CheckCircle2
                        aria-hidden="true"
                        className="w-3.5 h-3.5 text-[var(--cc-positive)]"
                      />
                      Mark Checked
                    </button>
                  </div>
                )}

                <StepCoreFieldsSection
                  step={step}
                  files={doc.files}
                  fileBounds={fileBounds}
                  onPatchStep={patchStep}
                  onChangeFile={handleFileChange}
                  onCommitStartLine={handleCommitStartLine}
                  onCommitEndLine={handleCommitEndLine}
                />

                <section
                  aria-labelledby="trace-editor-optional-heading"
                  className="space-y-2 pt-3 border-t border-[var(--cc-border-subtle)]"
                >
                  <div className="flex items-center justify-between gap-2 pb-0.5">
                    <h3
                      id="trace-editor-optional-heading"
                      className="cc-eyebrow text-[var(--cc-text-muted)]"
                    >
                      Optional Step Details
                    </h3>
                    <span className="text-[11px] text-[var(--cc-text-muted)]">
                      Expand as needed
                    </span>
                  </div>

                  <WatchVariablesSection
                    watches={step.watches}
                    keys={watchKeys.keys}
                    onAdd={handleAddWatch}
                    onUpdate={handleUpdateWatch}
                    onRemove={handleRemoveWatch}
                  />

                  <WhatIfBranchesSection
                    branches={branches}
                    fallbackKeys={branchFallbackKeys.keys}
                    availableTraces={availableTraces}
                    onAdd={handleAddBranch}
                    onUpdate={handleUpdateBranch}
                    onRemove={handleRemoveBranch}
                  />

                  <CallStackFramesSection
                    frames={step.callStack}
                    keys={frameKeys.keys}
                    files={doc.files}
                    onAdd={handleAddFrame}
                    onUpdate={handleUpdateFrame}
                    onRemove={handleRemoveFrame}
                  />

                  <InlineAnnotationsSection
                    annotations={annotations}
                    keys={annotationKeys.keys}
                    fileBounds={fileBounds}
                    onAdd={handleAddAnnotation}
                    onUpdate={handleUpdateAnnotation}
                    onRemove={handleRemoveAnnotation}
                  />

                  <StepCheckPromptSection
                    step={step}
                    files={doc.files}
                    onPatchStep={patchStep}
                  />

                  <LinkedReferencesSection
                    concepts={doc.concepts}
                    qa={doc.qa}
                    linkedConceptIds={step.linkedConceptIds ?? []}
                    linkedQaIds={step.linkedQaIds ?? []}
                    onToggleConcept={toggleLinkedConcept}
                    onToggleQa={toggleLinkedQa}
                  />
                </section>
              </div>

              {/* Footer */}
              <div className="shrink-0 px-4 pt-2.5 cc-safe-pb-3 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--cc-text-muted)]">
                  Changes apply live to this trace.
                </span>
                <Drawer.Close className="cc-btn-primary cc-touch-pill px-3.5 py-1.5 text-xs shrink-0">
                  Done
                </Drawer.Close>
              </div>
            </Drawer.Content>

            <ConfirmDialog
              open={Boolean(pendingDelete)}
              title={
                pendingDelete?.kind === 'trace'
                  ? 'Delete trace scenario?'
                  : 'Delete trace step?'
              }
              description={
                pendingDelete?.kind === 'trace'
                  ? `Delete "${pendingDelete.traceTitle}" and all ${trace.steps.length} step${trace.steps.length === 1 ? '' : 's'} in this scenario?`
                  : pendingDelete
                    ? pendingDelete.isLastStep
                      ? `Delete Step ${pendingDelete.stepIndex + 1} ("${pendingDelete.stepTitle}")? This is the last step in "${trace.title}" and will leave the scenario empty.`
                      : `Delete Step ${pendingDelete.stepIndex + 1} ("${pendingDelete.stepTitle}") from "${trace.title}"? This removes its narrative, call stack, watches, and annotations.`
                    : ''
              }
              confirmLabel={pendingDelete?.kind === 'trace' ? 'Delete Scenario' : 'Delete Step'}
              tone="danger"
              onConfirm={handleConfirmDelete}
              onCancel={() => setPendingDelete(null)}
            />
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
