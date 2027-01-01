import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, Plus, Settings2, Trash2 } from 'lucide-react';
import type {
  ClarityDocument,
  CodeFile,
  DebugTrace,
  McqOption,
  TraceStep,
  TraceStepCheckPrompt,
} from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import { shortName } from '@shared/pathUtils';

export function getFileLineBounds(
  doc: ClarityDocument,
  fileId: string
): { min: number; max: number } {
  const file = doc.files.find((f) => f.id === fileId);
  if (!file) return { min: 1, max: 9999 };
  const valid = file.lines.filter((l) => l.change !== 'removed').map((l) => l.lineNumber);
  if (valid.length === 0) return { min: 1, max: 9999 };
  return { min: valid[0], max: valid[valid.length - 1] };
}

export function createCustomTrace(doc: ClarityDocument, fallbackFileId: string): DebugTrace {
  const firstFile = doc.files[0];
  const firstFileName = firstFile ? shortName(firstFile.path) || firstFile.path : 'file';
  const firstLine = firstFile?.lines.find((l) => l.change !== 'removed')?.lineNumber ?? 1;
  const targetFileId = firstFile?.id ?? fallbackFileId;
  return {
    id: createUniqueId('trace-custom'),
    title: `Custom Scenario ${doc.traces.length + 1}`,
    badge: '1 Step · Custom',
    description: 'Author-curated execution walkthrough.',
    steps: [
      {
        id: createUniqueId('step-custom'),
        title: 'Entry Point',
        phase: 'Entry',
        fileId: targetFileId,
        startLine: firstLine,
        endLine: Math.min(firstLine + 3, getFileLineBounds(doc, targetFileId).max),
        narrative: 'Explain how execution enters this scenario.',
        whyThisMatters: 'Explain why this path matters to reviewers.',
        callStack: [
          {
            fn: firstFile ? `${firstFileName}:${firstLine}` : 'Entry',
            fileId: targetFileId,
            fileName: firstFileName,
            line: firstLine,
          },
        ],
        watches: [],
      },
    ],
  };
}

export function createNextTraceStep(
  doc: ClarityDocument,
  step: TraceStep,
  safeIdx: number,
  fileBounds: { min: number; max: number }
): TraceStep {
  const nextStart = Math.min(fileBounds.max, step.endLine + 1);
  const nextEnd = Math.min(fileBounds.max, nextStart + 3);
  const targetFile = doc.files.find((f) => f.id === step.fileId) ?? doc.files[0];
  const fileName = targetFile ? shortName(targetFile.path) || targetFile.path : 'file';
  return {
    id: createUniqueId('step'),
    title: `New Step ${safeIdx + 2}`,
    phase: 'Execution',
    fileId: step.fileId,
    startLine: nextStart,
    endLine: Math.max(nextStart, nextEnd),
    narrative: 'Describe what happens during this execution step.',
    whyThisMatters: 'Explain why reviewers should inspect this block.',
    callStack: [
      {
        fn: step.callStack[0]?.fn ?? `${fileName}@L${nextStart}`,
        fileId: step.fileId,
        fileName,
        line: nextStart,
        module: step.callStack[0]?.module,
      },
    ],
    watches: [],
  };
}

export function duplicateTraceStep(step: TraceStep): TraceStep {
  return {
    ...step,
    id: createUniqueId('step'),
    title: `${step.title} (Copy)`,
    callStack: step.callStack.map((f) => ({ ...f })),
    watches: step.watches.map((w) => ({ ...w })),
    inlineAnnotations: step.inlineAnnotations?.map((a) => ({ ...a })),
    branches: step.branches?.map((b) => ({ ...b, id: createUniqueId('branch') })),
    linkedConceptIds: step.linkedConceptIds ? [...step.linkedConceptIds] : undefined,
    linkedQaIds: step.linkedQaIds ? [...step.linkedQaIds] : undefined,
    checkPrompt: step.checkPrompt
      ? {
          ...step.checkPrompt,
          options: step.checkPrompt.options?.map((o) => ({ ...o })),
          pinpoint: step.checkPrompt.pinpoint
            ? {
                ...step.checkPrompt.pinpoint,
                targetLines: [...step.checkPrompt.pinpoint.targetLines],
              }
            : undefined,
        }
      : undefined,
  };
}

/**
 * Maintains stable monotonic local React keys for editable lists whose schema items
 * do not carry a persistent `id` field (watches, callStack frames, inlineAnnotations).
 * Keys stay stable across keystrokes, insertions, deletions, and reorders without
 * leaking client-only fields into the persisted ClarityDocument schema.
 */
export function useStableListKeys(scopeKey: string, length: number) {
  const counterRef = useRef(0);
  const scopeRef = useRef(scopeKey);
  const keysRef = useRef<string[]>([]);

  const nextKey = () => {
    counterRef.current += 1;
    return `item-${counterRef.current}`;
  };

  if (scopeRef.current !== scopeKey) {
    scopeRef.current = scopeKey;
    keysRef.current = Array.from({ length }, () => nextKey());
  } else if (keysRef.current.length < length) {
    while (keysRef.current.length < length) {
      keysRef.current.push(nextKey());
    }
  } else if (keysRef.current.length > length) {
    keysRef.current = keysRef.current.slice(0, length);
  }

  return {
    keys: keysRef.current,
    addKey: () => {
      keysRef.current = [...keysRef.current, nextKey()];
    },
    removeKeyAt: (idx: number) => {
      keysRef.current = keysRef.current.filter((_, i) => i !== idx);
    },
  };
}

export interface NumericLineInputProps {
  value: number;
  min: number;
  max?: number;
  ariaLabel: string;
  className?: string;
  showValidationHint?: boolean;
  onCommit: (next: number) => void;
}

/**
 * Allows natural multi-digit typing without mid-keystroke clamping or overwriting.
 * Shows live min/max range validation feedback while typing and clamps/commits on blur or Enter.
 */
export function NumericLineInput({
  value,
  min,
  max,
  ariaLabel,
  className = '',
  showValidationHint = false,
  onCommit,
}: NumericLineInputProps) {
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  const trimmed = text.trim();
  const isStrictInt = /^-?\d+$/.test(trimmed);
  const parsedValue = isStrictInt ? Number.parseInt(trimmed, 10) : Number.NaN;
  const isInvalid =
    trimmed !== '' &&
    (!isStrictInt ||
      Number.isNaN(parsedValue) ||
      parsedValue < min ||
      (max !== undefined && parsedValue > max));

  const rangeLabel = max !== undefined ? `${min}–${max}` : `≥ ${min}`;

  const commit = () => {
    const parsed = isStrictInt ? parsedValue : Number.parseInt(trimmed, 10);
    if (Number.isNaN(parsed)) {
      setText(String(value));
      return;
    }
    const clampedMin = Math.max(min, parsed);
    const clamped = max !== undefined ? Math.min(max, clampedMin) : clampedMin;
    setText(String(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  const inputEl = (
    <input
      type="text"
      inputMode="numeric"
      aria-label={ariaLabel}
      aria-invalid={isInvalid ? 'true' : undefined}
      title={isInvalid ? `Line must be between ${rangeLabel}` : undefined}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        }
      }}
      className={`${className} ${
        isInvalid ? 'border-[var(--cc-danger)] focus:border-[var(--cc-danger)]' : ''
      }`.trim()}
    />
  );

  if (!showValidationHint) {
    return inputEl;
  }

  return (
    <div>
      {inputEl}
      {isInvalid && (
        <span
          role="status"
          aria-live="polite"
          className="block mt-0.5 text-[10px] font-mono text-[var(--cc-danger)] tabular-nums"
        >
          Range: {rangeLabel}
        </span>
      )}
    </div>
  );
}

export interface EditorDisclosureSectionProps {
  title: string;
  icon: ReactNode;
  badge: string;
  badgeActive?: boolean;
  badgeTone?: 'positive' | 'signal' | 'accent' | 'neutral';
  sectionId?: string;
  children: ReactNode;
}

export function EditorDisclosureSection({
  title,
  icon,
  badge,
  badgeActive = false,
  badgeTone = 'neutral',
  sectionId,
  children,
}: EditorDisclosureSectionProps) {
  const activeBadgeClass =
    badgeTone === 'positive'
      ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
      : badgeTone === 'signal'
        ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
        : badgeTone === 'accent'
          ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
          : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)]';

  return (
    <details
      data-editor-section={sectionId}
      className="group rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-xs"
    >
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden px-3 py-2.5 font-semibold text-[var(--cc-text-primary)] flex items-center justify-between gap-2 select-none hover:bg-[var(--cc-bg-elevated)]/40 rounded-xl transition-colors">
        <span className="inline-flex items-center gap-2 min-w-0">
          {icon}
          <span className="truncate">{title}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          <span
            data-section-badge={sectionId}
            className={`cc-meta-tag tabular-nums ${badgeActive ? activeBadgeClass : ''}`.trim()}
          >
            {badge}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="w-3.5 h-3.5 text-[var(--cc-text-muted)] transition-transform group-open:rotate-180"
          />
        </span>
      </summary>
      <div className="px-3 pb-3 pt-2.5 border-t border-[var(--cc-border-subtle)] space-y-2.5">
        {children}
      </div>
    </details>
  );
}

export interface TraceScenarioSettingsSectionProps {
  trace: DebugTrace;
  canDeleteTrace: boolean;
  onUpdateTrace: (updated: DebugTrace) => void;
  onRequestDeleteTrace: () => void;
}

export function TraceScenarioSettingsSection({
  trace,
  canDeleteTrace,
  onUpdateTrace,
  onRequestDeleteTrace,
}: TraceScenarioSettingsSectionProps) {
  const stepCountLabel = `${trace.steps.length} ${trace.steps.length === 1 ? 'step' : 'steps'}`;

  return (
    <details
      data-editor-section="scenario-settings"
      className="group rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-xs"
    >
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden px-3 py-2.5 font-semibold text-[var(--cc-text-primary)] flex items-center justify-between gap-2 select-none hover:bg-[var(--cc-bg-elevated)]/40 rounded-xl transition-colors">
        <span className="inline-flex items-center gap-2 min-w-0">
          <Settings2
            aria-hidden="true"
            className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0"
          />
          <span className="truncate">Trace Scenario Settings</span>
        </span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          <span className="cc-meta-tag tabular-nums">{stepCountLabel}</span>
          <ChevronDown
            aria-hidden="true"
            className="w-3.5 h-3.5 text-[var(--cc-text-muted)] transition-transform group-open:rotate-180"
          />
        </span>
      </summary>
      <div className="px-3 pb-3 pt-2.5 border-t border-[var(--cc-border-subtle)] space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <label className="sm:col-span-2 block space-y-1">
            <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">
              Trace Title
            </span>
            <input
              type="text"
              value={trace.title}
              onChange={(e) => onUpdateTrace({ ...trace, title: e.target.value })}
              placeholder="Trace title"
              className="cc-input w-full px-2.5 py-1.5"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">Badge</span>
            <input
              type="text"
              value={trace.badge}
              onChange={(e) => onUpdateTrace({ ...trace, badge: e.target.value })}
              placeholder="Badge"
              className="cc-input w-full px-2.5 py-1.5"
            />
          </label>
        </div>
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">Description</span>
          <textarea
            rows={2}
            value={trace.description}
            onChange={(e) => onUpdateTrace({ ...trace, description: e.target.value })}
            placeholder="Trace description"
            className="cc-input w-full px-2.5 py-1.5"
          />
        </label>
        {canDeleteTrace && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onRequestDeleteTrace}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-xs font-medium text-[var(--cc-danger)] hover:border-[var(--cc-danger)] transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              Delete Trace Scenario
            </button>
          </div>
        )}
      </div>
    </details>
  );
}

export interface StepCoreFieldsSectionProps {
  step: TraceStep;
  files: CodeFile[];
  fileBounds: { min: number; max: number };
  onPatchStep: (patch: Partial<TraceStep>) => void;
  onChangeFile: (fileId: string) => void;
  onCommitStartLine: (nextStart: number) => void;
  onCommitEndLine: (nextEnd: number) => void;
}

export function StepCoreFieldsSection({
  step,
  files,
  fileBounds,
  onPatchStep,
  onChangeFile,
  onCommitStartLine,
  onCommitEndLine,
}: StepCoreFieldsSectionProps) {
  const lineRangeLabel =
    step.endLine > step.startLine
      ? `L${step.startLine}–L${step.endLine}`
      : `L${step.startLine}`;

  return (
    <section
      aria-labelledby="trace-editor-core-heading"
      data-editor-section="core-step-details"
      className="space-y-3 pt-1"
    >
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--cc-border-subtle)]">
        <h3
          id="trace-editor-core-heading"
          className="cc-eyebrow text-[var(--cc-text-secondary)]"
        >
          Core Step Details
        </h3>
        <span className="cc-meta-tag tabular-nums">{lineRangeLabel}</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <label className="sm:col-span-2 block space-y-1">
          <span className="text-xs font-medium text-[var(--cc-text-muted)]">Step Title</span>
          <input
            type="text"
            value={step.title}
            onChange={(e) => onPatchStep({ title: e.target.value })}
            className="cc-input w-full px-2.5 py-1.5 text-xs"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-[var(--cc-text-muted)]">Phase</span>
          <input
            type="text"
            value={step.phase}
            onChange={(e) => onPatchStep({ phase: e.target.value })}
            className="cc-input w-full px-2.5 py-1.5 text-xs"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
        <label className="sm:col-span-2 block space-y-1">
          <span className="text-xs font-medium text-[var(--cc-text-muted)]">Target File</span>
          <select
            value={step.fileId}
            onChange={(e) => onChangeFile(e.target.value)}
            className="cc-input w-full px-2 py-1.5 text-xs font-mono"
          >
            {files.map((f) => (
              <option key={f.id} value={f.id}>
                {shortName(f.path) || f.path}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-[var(--cc-text-muted)]">
            Start ({fileBounds.min}–{fileBounds.max})
          </span>
          <NumericLineInput
            value={step.startLine}
            min={fileBounds.min}
            max={fileBounds.max}
            ariaLabel={`Start line (${fileBounds.min}–${fileBounds.max})`}
            showValidationHint
            onCommit={onCommitStartLine}
            className="cc-input w-full px-2.5 py-1.5 text-xs font-mono"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-[var(--cc-text-muted)]">End Line</span>
          <NumericLineInput
            value={step.endLine}
            min={step.startLine}
            max={fileBounds.max}
            ariaLabel="End line"
            showValidationHint
            onCommit={onCommitEndLine}
            className="cc-input w-full px-2.5 py-1.5 text-xs font-mono"
          />
        </label>
      </div>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-[var(--cc-text-muted)]">Narrative</span>
        <textarea
          rows={3}
          value={step.narrative}
          onChange={(e) => onPatchStep({ narrative: e.target.value })}
          className="cc-input w-full px-2.5 py-1.5 text-xs leading-relaxed resize-y"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-[var(--cc-text-muted)]">Why This Matters</span>
        <textarea
          rows={2}
          value={step.whyThisMatters}
          onChange={(e) => onPatchStep({ whyThisMatters: e.target.value })}
          className="cc-input w-full px-2.5 py-1.5 text-xs leading-relaxed resize-y"
        />
      </label>
    </section>
  );
}

function parsePositiveLinesCsv(raw: string): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const n = Number.parseInt(trimmed, 10);
    if (Number.isFinite(n) && n >= 1 && !seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out.sort((a, b) => a - b);
}

function TracePinpointLinesInput({
  value,
  onChange,
}: {
  value: number[];
  onChange: (next: number[]) => void;
}) {
  const serialized = value.join(', ');
  const [text, setText] = useState(serialized);

  useEffect(() => {
    if (parsePositiveLinesCsv(text).join(', ') !== serialized) {
      setText(serialized);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serialized]);

  return (
    <input
      type="text"
      aria-label="Comprehension check pinpoint target lines"
      value={text}
      onChange={(e) => {
        const nextText = e.target.value;
        setText(nextText);
        onChange(parsePositiveLinesCsv(nextText));
      }}
      onBlur={() => {
        setText(parsePositiveLinesCsv(text).join(', '));
      }}
      placeholder="Target lines (e.g. 12, 14)"
      className="cc-input w-full px-2 py-1 text-xs font-mono"
    />
  );
}

export interface StepCheckPromptSectionProps {
  step: TraceStep;
  files: CodeFile[];
  onPatchStep: (patch: Partial<TraceStep>) => void;
}

export function StepCheckPromptSection({
  step,
  files,
  onPatchStep,
}: StepCheckPromptSectionProps) {
  const check = step.checkPrompt;
  const enabled = Boolean(check);
  const kind = check?.kind ?? 'free-text';

  const updateCheck = (patch: Partial<TraceStepCheckPrompt>) => {
    if (!check) return;
    onPatchStep({ checkPrompt: { ...check, ...patch } });
  };

  const handleToggleEnabled = (nextEnabled: boolean) => {
    if (!nextEnabled) {
      onPatchStep({ checkPrompt: undefined });
      return;
    }
    onPatchStep({
      checkPrompt: {
        question: '',
        expectedAnswer: '',
        kind: 'free-text',
      },
    });
  };

  const options = check?.options ?? [];

  const handleAddOption = () => {
    const nextOpt: McqOption = {
      id: createUniqueId('opt'),
      label: '',
      isCorrect: options.length === 0,
    };
    updateCheck({ options: [...options, nextOpt] });
  };

  const handleUpdateOption = (idx: number, patch: Partial<McqOption>) => {
    updateCheck({
      options: options.map((opt, i) => (i === idx ? { ...opt, ...patch } : opt)),
    });
  };

  const handleSelectCorrectOption = (targetId: string) => {
    updateCheck({
      options: options.map((opt) => ({ ...opt, isCorrect: opt.id === targetId })),
    });
  };

  const handleRemoveOption = (idx: number) => {
    const next = options.filter((_, i) => i !== idx);
    updateCheck({ options: next.length > 0 ? next : undefined });
  };

  const kindLabel =
    kind === 'mcq' ? 'MCQ' : kind === 'code-pinpoint' ? 'Pinpoint' : 'Free-Text';

  return (
    <EditorDisclosureSection
      sectionId="comprehension-check"
      title="Comprehension Check"
      icon={
        <CheckCircle2
          aria-hidden="true"
          className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0"
        />
      }
      badge={enabled ? `On · ${kindLabel}` : 'Off'}
      badgeActive={enabled}
      badgeTone="positive"
    >
      <div className="space-y-2.5">
        <label className="inline-flex items-center gap-2 text-xs text-[var(--cc-text-secondary)] cursor-pointer select-none">
          <input
            type="checkbox"
            aria-label="Enable comprehension check"
            checked={enabled}
            onChange={(e) => handleToggleEnabled(e.target.checked)}
            className="rounded accent-[var(--cc-positive)]"
          />
          Enable active-recall comprehension check on this step
        </label>

        {check && (
          <div className="space-y-2.5 pt-1 border-t border-[var(--cc-border-subtle)]">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">
                Check Kind
              </span>
              <select
                aria-label="Comprehension check kind"
                value={kind}
                onChange={(e) => {
                  const nextKind = e.target.value as 'free-text' | 'mcq' | 'code-pinpoint';
                  if (nextKind === 'free-text') {
                    updateCheck({
                      kind: 'free-text',
                      options: undefined,
                      pinpoint: undefined,
                    });
                    return;
                  }
                  if (nextKind === 'mcq') {
                    const existing = check.options ?? [];
                    const seededOptions: McqOption[] =
                      existing.length >= 2
                        ? existing
                        : [
                            ...existing,
                            ...Array.from({ length: 2 - existing.length }, (_, i) => ({
                              id: createUniqueId('opt'),
                              label: '',
                              isCorrect: existing.length === 0 && i === 0,
                              explanation: '',
                            })),
                          ];
                    updateCheck({
                      kind: 'mcq',
                      options: seededOptions,
                      pinpoint: undefined,
                    });
                    return;
                  }
                  const defaultFileId = check.pinpoint?.fileId ?? step.fileId ?? files[0]?.id;
                  const nextPinpoint =
                    check.pinpoint && check.pinpoint.targetLines.length > 0
                      ? check.pinpoint
                      : {
                          fileId: defaultFileId,
                          targetLines: [step.startLine > 0 ? step.startLine : 1],
                          tolerance: check.pinpoint?.tolerance ?? 0,
                        };
                  updateCheck({
                    kind: 'code-pinpoint',
                    options: undefined,
                    pinpoint: nextPinpoint,
                  });
                }}
                className="cc-input w-full px-2 py-1.5 text-xs"
              >
                <option value="free-text">Free-Text Prediction</option>
                <option value="mcq">Multiple Choice (MCQ)</option>
                <option value="code-pinpoint">Code Pinpoint</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">Question</span>
              <textarea
                rows={2}
                aria-label="Comprehension check question"
                value={check.question}
                onChange={(e) => updateCheck({ question: e.target.value })}
                placeholder="Ask reviewers to predict state or a key behavior or check at this step…"
                className="cc-input w-full px-2.5 py-1.5 text-xs"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">
                Expected Answer
              </span>
              <textarea
                rows={2}
                aria-label="Comprehension check expected answer"
                value={check.expectedAnswer}
                onChange={(e) => updateCheck({ expectedAnswer: e.target.value })}
                placeholder="Concise explanation revealed after reviewer responds…"
                className="cc-input w-full px-2.5 py-1.5 text-xs"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">
                Hint (optional)
              </span>
              <input
                type="text"
                aria-label="Comprehension check hint"
                value={check.hint ?? ''}
                onChange={(e) => updateCheck({ hint: e.target.value || undefined })}
                placeholder="Gentle nudge shown before revealing the answer"
                className="cc-input w-full px-2.5 py-1.5 text-xs"
              />
            </label>

            {(kind === 'mcq' || options.length > 0) && (
              <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">
                    MCQ Options ({options.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddOption}
                    className="cc-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                  >
                    <Plus className="w-3 h-3" />
                    Add Option
                  </button>
                </div>
                <div className="space-y-1.5">
                  {options.map((opt, idx) => (
                    <div
                      key={opt.id}
                      className="rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-2 space-y-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <label className="inline-flex items-center gap-1 text-[11px] text-[var(--cc-text-secondary)] shrink-0 cursor-pointer">
                          <input
                            type="radio"
                            name={`trace-check-${step.id}-correct`}
                            aria-label={`Comprehension check option ${idx + 1} correct`}
                            checked={opt.isCorrect}
                            onChange={() => handleSelectCorrectOption(opt.id)}
                            className="accent-[var(--cc-positive)]"
                          />
                          Correct
                        </label>
                        <input
                          type="text"
                          aria-label={`Comprehension check option ${idx + 1} label`}
                          value={opt.label}
                          onChange={(e) => handleUpdateOption(idx, { label: e.target.value })}
                          placeholder={`Choice ${idx + 1}`}
                          className="cc-input flex-1 px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveOption(idx)}
                          aria-label={`Remove comprehension check option ${idx + 1}`}
                          className="min-w-6 min-h-6 inline-flex items-center justify-center rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <input
                        type="text"
                        aria-label={`Comprehension check option ${idx + 1} explanation`}
                        value={opt.explanation ?? ''}
                        onChange={(e) =>
                          handleUpdateOption(idx, {
                            explanation: e.target.value || undefined,
                          })
                        }
                        placeholder="Diagnostic explanation (optional)"
                        className="cc-input w-full px-2 py-1 text-[11px]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {kind === 'code-pinpoint' && (
              <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-2.5 space-y-2">
                <span className="text-[11px] font-medium text-[var(--cc-text-muted)] block">
                  Pinpoint Target
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    aria-label="Comprehension check pinpoint file"
                    value={check.pinpoint?.fileId ?? step.fileId}
                    onChange={(e) =>
                      updateCheck({
                        pinpoint: {
                          fileId: e.target.value || undefined,
                          targetLines: check.pinpoint?.targetLines ?? [],
                          tolerance: check.pinpoint?.tolerance,
                        },
                      })
                    }
                    className="cc-input px-2 py-1 text-xs font-mono"
                  >
                    {files.map((f) => (
                      <option key={f.id} value={f.id}>
                        {shortName(f.path) || f.path}
                      </option>
                    ))}
                  </select>
                  <TracePinpointLinesInput
                    value={check.pinpoint?.targetLines ?? []}
                    onChange={(targetLines) =>
                      updateCheck({
                        pinpoint: {
                          fileId: check.pinpoint?.fileId ?? step.fileId,
                          targetLines,
                          tolerance: check.pinpoint?.tolerance,
                        },
                      })
                    }
                  />
                  <input
                    type="number"
                    min={0}
                    aria-label="Comprehension check pinpoint tolerance"
                    value={check.pinpoint?.tolerance ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
                      updateCheck({
                        pinpoint: {
                          fileId: check.pinpoint?.fileId ?? step.fileId,
                          targetLines: check.pinpoint?.targetLines ?? [],
                          tolerance:
                            Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined,
                        },
                      });
                    }}
                    placeholder="Tolerance (±lines)"
                    className="cc-input px-2 py-1 text-xs font-mono"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </EditorDisclosureSection>
  );
}
