import {
  BookOpen,
  GitBranch,
  HelpCircle,
  Layers,
  MessageSquare,
  Plus,
  Trash2,
  Variable,
} from 'lucide-react';
import type {
  ClarityDocument,
  CodeFile,
  DebugTrace,
  InlineAnnotation,
  StackFrame,
  TraceBranch,
  WatchVariable,
} from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { LINE_CALLOUT_TONE_META } from '../code/LineCallout';
import { EditorDisclosureSection, NumericLineInput } from './TraceEditorCoreSections';

export { getFileLineBounds, NumericLineInput, useStableListKeys } from './TraceEditorCoreSections';

export interface WatchVariablesSectionProps {
  watches: WatchVariable[];
  keys: string[];
  onAdd: () => void;
  onUpdate: (idx: number, patch: Partial<WatchVariable>) => void;
  onRemove: (idx: number) => void;
}

export function WatchVariablesSection({
  watches,
  keys,
  onAdd,
  onUpdate,
  onRemove,
}: WatchVariablesSectionProps) {
  return (
    <EditorDisclosureSection
      sectionId="watch-variables"
      title="Watch Variables"
      icon={
        <Variable
          aria-hidden="true"
          className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0"
        />
      }
      badge={String(watches.length)}
      badgeActive={watches.length > 0}
      badgeTone="positive"
    >
      {watches.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-[var(--cc-text-muted)]">
            Capture variable values inspected on this step.
          </p>
          <button
            type="button"
            onClick={onAdd}
            className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs shrink-0"
          >
            <Plus className="w-3 h-3 text-[var(--cc-positive)]" aria-hidden="true" />
            Add Watch Variable
          </button>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            {watches.map((w, idx) => (
              <div
                key={keys[idx]}
                className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-2.5 space-y-2"
              >
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    aria-label={`Watch ${idx + 1} variable name`}
                    placeholder="Variable name"
                    value={w.name}
                    onChange={(e) => onUpdate(idx, { name: e.target.value })}
                    className="cc-input px-2 py-1 text-xs font-mono text-[var(--cc-accent)]"
                  />
                  <input
                    type="text"
                    aria-label={`Watch ${idx + 1} current value`}
                    placeholder="Current value"
                    value={w.value}
                    onChange={(e) => onUpdate(idx, { value: e.target.value })}
                    className="cc-input px-2 py-1 text-xs font-mono text-[var(--cc-positive)]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label={`Watch ${idx + 1} scope`}
                    value={w.scope ?? ''}
                    onChange={(e) =>
                      onUpdate(idx, {
                        scope: (e.target.value || undefined) as WatchVariable['scope'],
                      })
                    }
                    className="cc-input px-2 py-1 text-xs"
                  >
                    <option value="">Scope (optional)</option>
                    <option value="local">Local</option>
                    <option value="member">Member</option>
                    <option value="net">Network</option>
                    <option value="global">Global</option>
                  </select>
                  <input
                    type="text"
                    aria-label={`Watch ${idx + 1} type`}
                    placeholder="Type (e.g. string | number)"
                    value={w.type ?? ''}
                    onChange={(e) =>
                      onUpdate(idx, {
                        type: e.target.value || undefined,
                      })
                    }
                    className="cc-input px-2 py-1 text-xs font-mono"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    aria-label={`Watch ${idx + 1} previous value`}
                    placeholder="Previous value (optional)"
                    value={w.previousValue ?? ''}
                    onChange={(e) =>
                      onUpdate(idx, {
                        previousValue: e.target.value || undefined,
                      })
                    }
                    className="cc-input flex-1 min-w-[140px] px-2 py-1 text-xs font-mono"
                  />
                  <label className="shrink-0 inline-flex items-center gap-1.5 text-xs text-[var(--cc-text-secondary)] cursor-pointer select-none px-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(w.changed)}
                      onChange={(e) => onUpdate(idx, { changed: e.target.checked })}
                      className="rounded accent-[var(--cc-positive)]"
                    />
                    Mutated
                  </label>
                  <button
                    type="button"
                    title="Remove watch"
                    aria-label={`Remove watch variable ${w.name || idx + 1}`}
                    onClick={() => onRemove(idx)}
                    className="cc-touch-target p-2 sm:p-1.5 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)] transition-colors inline-flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onAdd}
              className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
            >
              <Plus className="w-3 h-3 text-[var(--cc-positive)]" aria-hidden="true" />
              Add Watch Variable
            </button>
          </div>
        </>
      )}
    </EditorDisclosureSection>
  );
}

export interface WhatIfBranchesSectionProps {
  branches: TraceBranch[];
  fallbackKeys: string[];
  availableTraces: DebugTrace[];
  onAdd: () => void;
  onUpdate: (idx: number, patch: Partial<TraceBranch>) => void;
  onRemove: (idx: number) => void;
}

export function WhatIfBranchesSection({
  branches,
  fallbackKeys,
  availableTraces,
  onAdd,
  onUpdate,
  onRemove,
}: WhatIfBranchesSectionProps) {
  return (
    <EditorDisclosureSection
      sectionId="what-if-branches"
      title="What-If Branches"
      icon={
        <GitBranch
          aria-hidden="true"
          className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0"
        />
      }
      badge={String(branches.length)}
      badgeActive={branches.length > 0}
      badgeTone="signal"
    >
      {branches.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-[var(--cc-text-muted)]">
            Link this step to an alternate trace or path.
          </p>
          <button
            type="button"
            onClick={onAdd}
            className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs shrink-0"
          >
            <Plus className="w-3 h-3 text-[var(--cc-signal)]" aria-hidden="true" />
            Add What-If Branch
          </button>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            {branches.map((branch, idx) => {
              const targetTrace =
                availableTraces.find((t) => t.id === branch.targetTraceId) ?? availableTraces[0];
              return (
                <div
                  key={branch.id || fallbackKeys[idx]}
                  className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <input
                      type="text"
                      aria-label={`Branch ${idx + 1} label`}
                      placeholder="Pill label (e.g. What if guard fails?)"
                      value={branch.label}
                      onChange={(e) => onUpdate(idx, { label: e.target.value })}
                      className="cc-input flex-1 min-w-[150px] px-2 py-1 text-xs"
                    />
                    <select
                      aria-label={`Branch ${idx + 1} tone`}
                      value={branch.tone ?? 'warning'}
                      onChange={(e) =>
                        onUpdate(idx, {
                          tone: e.target.value as TraceBranch['tone'],
                        })
                      }
                      className="cc-input px-1.5 py-1 text-xs"
                    >
                      <option value="normal">Normal</option>
                      <option value="warning">Warning</option>
                      <option value="danger">Danger</option>
                    </select>
                    <button
                      type="button"
                      title="Remove branch"
                      aria-label={`Remove branch ${branch.label || idx + 1}`}
                      onClick={() => onRemove(idx)}
                      className="cc-touch-target p-2 sm:p-1.5 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)] transition-colors inline-flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <input
                    type="text"
                    aria-label={`Branch ${idx + 1} condition`}
                    placeholder="Condition expression (e.g. !isReady || retryCount > 0)"
                    value={branch.condition}
                    onChange={(e) => onUpdate(idx, { condition: e.target.value })}
                    className="cc-input w-full px-2 py-1 text-xs font-mono text-[var(--cc-signal)]"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label={`Branch ${idx + 1} target trace`}
                      value={branch.targetTraceId}
                      onChange={(e) => {
                        const nextTarget = availableTraces.find((t) => t.id === e.target.value);
                        onUpdate(idx, {
                          targetTraceId: e.target.value,
                          targetStepId: nextTarget?.steps[0]?.id,
                        });
                      }}
                      className="cc-input px-2 py-1 text-xs"
                    >
                      {availableTraces.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={`Branch ${idx + 1} target step`}
                      value={branch.targetStepId ?? ''}
                      onChange={(e) =>
                        onUpdate(idx, {
                          targetStepId: e.target.value || undefined,
                        })
                      }
                      className="cc-input px-2 py-1 text-xs"
                    >
                      <option value="">First step</option>
                      {(targetTrace?.steps ?? []).map((s, sIdx) => (
                        <option key={s.id} value={s.id}>
                          Step {sIdx + 1}: {s.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onAdd}
              className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
            >
              <Plus className="w-3 h-3 text-[var(--cc-signal)]" aria-hidden="true" />
              Add What-If Branch
            </button>
          </div>
        </>
      )}
    </EditorDisclosureSection>
  );
}

export interface CallStackFramesSectionProps {
  frames: StackFrame[];
  keys: string[];
  files: CodeFile[];
  onAdd: () => void;
  onUpdate: (idx: number, patch: Partial<StackFrame>) => void;
  onRemove: (idx: number) => void;
}

export function CallStackFramesSection({
  frames,
  keys,
  files,
  onAdd,
  onUpdate,
  onRemove,
}: CallStackFramesSectionProps) {
  return (
    <EditorDisclosureSection
      sectionId="call-stack-frames"
      title="Call Stack Frames"
      icon={
        <Layers
          aria-hidden="true"
          className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0"
        />
      }
      badge={String(frames.length)}
      badgeActive={frames.length > 0}
      badgeTone="accent"
    >
      {frames.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-[var(--cc-text-muted)]">
            Record active stack frames leading into this step.
          </p>
          <button
            type="button"
            onClick={onAdd}
            className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs shrink-0"
          >
            <Plus className="w-3 h-3 text-[var(--cc-accent)]" aria-hidden="true" />
            Add Stack Frame
          </button>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            {frames.map((frame, idx) => (
              <div
                key={keys[idx]}
                className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-2.5 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label={`Call stack frame ${idx + 1} function signature`}
                    placeholder="Function signature"
                    value={frame.fn}
                    onChange={(e) => onUpdate(idx, { fn: e.target.value })}
                    className="cc-input flex-1 min-w-0 px-2 py-1 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => onRemove(idx)}
                    aria-label={`Remove call stack frame ${frame.fn || idx + 1}`}
                    className="cc-touch-target p-1.5 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)] transition-colors inline-flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    aria-label={`Call stack frame ${idx + 1} file`}
                    value={frame.fileId}
                    onChange={(e) => {
                      const f = files.find((x) => x.id === e.target.value);
                      onUpdate(idx, {
                        fileId: e.target.value,
                        fileName: f ? shortName(f.path) || f.path : frame.fileName,
                      });
                    }}
                    className="cc-input col-span-2 px-2 py-1 text-xs font-mono"
                  >
                    {files.map((f) => (
                      <option key={f.id} value={f.id}>
                        {shortName(f.path) || f.path}
                      </option>
                    ))}
                  </select>
                  <NumericLineInput
                    value={frame.line}
                    min={1}
                    ariaLabel={`Call stack frame ${idx + 1} line number`}
                    onCommit={(line) => onUpdate(idx, { line })}
                    className="cc-input px-2 py-1 text-xs font-mono"
                  />
                </div>
                <input
                  type="text"
                  aria-label={`Call stack frame ${idx + 1} module`}
                  placeholder="Module (optional, e.g. core)"
                  value={frame.module ?? ''}
                  onChange={(e) =>
                    onUpdate(idx, {
                      module: e.target.value || undefined,
                    })
                  }
                  className="cc-input w-full px-2 py-1 text-xs font-mono"
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onAdd}
              className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
            >
              <Plus className="w-3 h-3 text-[var(--cc-accent)]" aria-hidden="true" />
              Add Stack Frame
            </button>
          </div>
        </>
      )}
    </EditorDisclosureSection>
  );
}

export interface InlineAnnotationsSectionProps {
  annotations: InlineAnnotation[];
  keys: string[];
  fileBounds: { min: number; max: number };
  onAdd: () => void;
  onUpdate: (idx: number, patch: Partial<InlineAnnotation>) => void;
  onRemove: (idx: number) => void;
}

export function InlineAnnotationsSection({
  annotations,
  keys,
  fileBounds,
  onAdd,
  onUpdate,
  onRemove,
}: InlineAnnotationsSectionProps) {
  return (
    <EditorDisclosureSection
      sectionId="line-callouts"
      title="Line Callouts"
      icon={
        <MessageSquare
          aria-hidden="true"
          className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0"
        />
      }
      badge={String(annotations.length)}
      badgeActive={annotations.length > 0}
      badgeTone="positive"
    >
      {annotations.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-[var(--cc-text-muted)]">
            Attach inline notes to specific code lines.
          </p>
          <button
            type="button"
            onClick={onAdd}
            className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs shrink-0"
          >
            <Plus className="w-3 h-3 text-[var(--cc-positive)]" aria-hidden="true" />
            Add Line Callout
          </button>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            {annotations.map((ann, idx) => (
              <div
                key={keys[idx]}
                className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-2 flex flex-wrap sm:flex-nowrap items-center gap-1.5"
              >
                <NumericLineInput
                  value={ann.line}
                  min={fileBounds.min}
                  max={fileBounds.max}
                  ariaLabel={`Line callout ${idx + 1} line number`}
                  onCommit={(line) => onUpdate(idx, { line })}
                  className="cc-input w-16 px-2 py-1 text-xs font-mono"
                />
                <input
                  type="text"
                  aria-label={`Line callout ${idx + 1} label`}
                  value={ann.label}
                  onChange={(e) => onUpdate(idx, { label: e.target.value })}
                  placeholder="Callout note (e.g. state.updated = true)"
                  className="cc-input flex-1 min-w-[160px] px-2 py-1 text-xs text-[var(--cc-text-primary)]"
                />
                <select
                  aria-label={`Line callout ${idx + 1} tone`}
                  value={ann.tone ?? 'info'}
                  onChange={(e) =>
                    onUpdate(idx, {
                      tone: e.target.value as InlineAnnotation['tone'],
                    })
                  }
                  className="cc-input px-1.5 py-1 text-xs"
                >
                  <option value="info">{LINE_CALLOUT_TONE_META.info.label}</option>
                  <option value="mutated">{LINE_CALLOUT_TONE_META.mutated.label}</option>
                  <option value="warning">{LINE_CALLOUT_TONE_META.warning.label}</option>
                  <option value="net">{LINE_CALLOUT_TONE_META.net.label}</option>
                </select>
                <button
                  type="button"
                  onClick={() => onRemove(idx)}
                  aria-label={`Remove line callout ${idx + 1}`}
                  className="cc-touch-target p-1.5 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)] transition-colors inline-flex items-center justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onAdd}
              className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
            >
              <Plus className="w-3 h-3 text-[var(--cc-positive)]" aria-hidden="true" />
              Add Line Callout
            </button>
          </div>
        </>
      )}
    </EditorDisclosureSection>
  );
}

export interface LinkedReferencesSectionProps {
  concepts: ClarityDocument['concepts'];
  qa: ClarityDocument['qa'];
  linkedConceptIds: string[];
  linkedQaIds: string[];
  onToggleConcept: (conceptId: string) => void;
  onToggleQa: (qaId: string) => void;
}

export function LinkedReferencesSection({
  concepts,
  qa,
  linkedConceptIds,
  linkedQaIds,
  onToggleConcept,
  onToggleQa,
}: LinkedReferencesSectionProps) {
  const linkedCount = linkedConceptIds.length + linkedQaIds.length;

  return (
    <EditorDisclosureSection
      sectionId="linked-references"
      title="Linked References"
      icon={
        <BookOpen
          aria-hidden="true"
          className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0"
        />
      }
      badge={String(linkedCount)}
      badgeActive={linkedCount > 0}
      badgeTone="accent"
    >
      {concepts.length === 0 && qa.length === 0 ? (
        <p className="text-xs text-[var(--cc-text-muted)]">
          No concepts or Q&amp;A threads in this document to link yet.
        </p>
      ) : (
        <div className="space-y-3">
          {concepts.length > 0 && (
            <div className="space-y-1.5">
              <span className="cc-eyebrow flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[var(--cc-accent)]" aria-hidden="true" />
                Linked Concepts
              </span>
              <div className="flex flex-wrap gap-1.5">
                {concepts.map((c) => {
                  const active = linkedConceptIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onToggleConcept(c.id)}
                      className={`text-xs px-2.5 py-1 rounded-lg border transition-colors ${
                        active
                          ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-medium'
                          : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}
                      {c.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {qa.length > 0 && (
            <div className="space-y-1.5">
              <span className="cc-eyebrow flex items-center gap-1.5">
                <HelpCircle className="w-3.5 h-3.5 text-[var(--cc-signal)]" aria-hidden="true" />
                Linked Q&amp;A Threads
              </span>
              <div className="flex flex-wrap gap-1.5">
                {qa.map((q) => {
                  const active = linkedQaIds.includes(q.id);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onToggleQa(q.id)}
                      className={`text-xs px-2.5 py-1 rounded-lg border max-w-full truncate transition-colors ${
                        active
                          ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-medium'
                          : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}
                      {q.question}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </EditorDisclosureSection>
  );
}
