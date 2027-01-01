import { Fragment, useMemo } from 'react';
import { EyeOff } from 'lucide-react';
import type { TraceStep, WatchVariable } from '@shared/schema';

export type WatchScope = NonNullable<WatchVariable['scope']>;

export const WATCH_SCOPE_STYLES: Record<
  WatchScope,
  { label: string; className: string; title: string }
> = {
  local: {
    label: 'local',
    className:
      'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)]',
    title: 'Stack local variable',
  },
  member: {
    label: 'member',
    className:
      'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]',
    title: 'Object / member state',
  },
  net: {
    label: 'net',
    className:
      'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)]',
    title: 'Network wire / replicated field',
  },
  global: {
    label: 'global',
    className:
      'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]',
    title: 'Global / shared state',
  },
};

export function WatchScopeBadge({ scope }: { scope?: WatchVariable['scope'] }) {
  if (!scope) return null;
  const spec = WATCH_SCOPE_STYLES[scope];
  if (!spec) return null;
  return (
    <span
      title={spec.title}
      className={`font-mono text-[9.5px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded border leading-none shrink-0 ${spec.className}`}
    >
      {spec.label}
    </span>
  );
}

export interface VariableTimelineEntry {
  stepIdx: number;
  stepId: string;
  phase: string;
  value: string;
  previousValue?: string;
  changed: boolean;
}

export interface TrackedVariable {
  name: string;
  scope?: WatchVariable['scope'];
  type?: string;
  mutationCount: number;
  entries: VariableTimelineEntry[];
}

export function buildVariableTimeline(steps: TraceStep[]): TrackedVariable[] {
  const byName = new Map<string, TrackedVariable>();
  const ordered: TrackedVariable[] = [];

  steps.forEach((step, stepIdx) => {
    for (const w of step.watches) {
      let tracked = byName.get(w.name);
      if (!tracked) {
        tracked = {
          name: w.name,
          scope: w.scope,
          type: w.type,
          mutationCount: 0,
          entries: [],
        };
        byName.set(w.name, tracked);
        ordered.push(tracked);
      } else {
        if (!tracked.scope && w.scope) tracked.scope = w.scope;
        if (!tracked.type && w.type) tracked.type = w.type;
      }

      const changed = Boolean(w.changed);
      if (changed) tracked.mutationCount += 1;

      tracked.entries.push({
        stepIdx,
        stepId: step.id,
        phase: step.phase,
        value: w.value,
        previousValue: w.previousValue,
        changed,
      });
    }
  });

  return ordered;
}

export interface VariableTimelineProps {
  steps: TraceStep[];
  safeStepIdx: number;
  onSelectStep: (index: number) => void;
  maskCurrentStep?: boolean;
  maskFutureSteps?: boolean;
  onRevealStep?: () => void;
}

export function VariableTimeline({
  steps,
  safeStepIdx,
  onSelectStep,
  maskCurrentStep = false,
  maskFutureSteps = false,
  onRevealStep,
}: VariableTimelineProps) {
  const trackedVars = useMemo(() => buildVariableTimeline(steps), [steps]);

  if (trackedVars.length === 0) {
    return (
      <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] px-3 py-2.5 text-xs text-[var(--cc-text-muted)]">
        No watch variables recorded across Steps 1–{Math.max(1, steps.length)}.
      </div>
    );
  }

  return (
    <div
      className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] divide-y divide-[var(--cc-border-subtle)]"
      aria-label="Variable evolution timeline across trace steps"
    >
      {trackedVars.map((v) => {
        const exactEntry = v.entries.find((e) => e.stepIdx === safeStepIdx) ?? null;
        let activeOrPrior: VariableTimelineEntry | null = exactEntry;
        if (!activeOrPrior) {
          for (let i = v.entries.length - 1; i >= 0; i--) {
            if (v.entries[i].stepIdx <= safeStepIdx) {
              activeOrPrior = v.entries[i];
              break;
            }
          }
        }

        const currentValueMasked = Boolean(
          maskCurrentStep && exactEntry && exactEntry.changed
        );

        return (
          <div key={v.name} className="px-3 py-2.5 space-y-1.5 font-mono text-xs">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[var(--cc-accent)] font-medium truncate" title={v.name}>
                  {v.name}
                </span>
                <WatchScopeBadge scope={v.scope} />
              </div>
              <span className="text-[10.5px] text-[var(--cc-text-muted)] tabular-nums shrink-0">
                {v.mutationCount} Δ
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[var(--cc-text-muted)] shrink-0">
                At S{safeStepIdx + 1}:
              </span>
              {currentValueMasked ? (
                <button
                  type="button"
                  onClick={onRevealStep}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)] text-[10.5px] font-sans font-medium hover:brightness-110 transition-all"
                >
                  <EyeOff className="w-3 h-3 shrink-0" />
                  Predict next value…
                </button>
              ) : activeOrPrior ? (
                <span
                  className={`truncate ${
                    exactEntry?.changed
                      ? 'text-[var(--cc-positive)] font-semibold'
                      : 'text-[var(--cc-text-primary)]'
                  }`}
                  title={activeOrPrior.value}
                >
                  {activeOrPrior.value}
                  {!exactEntry && (
                    <span className="ml-1 text-[10px] text-[var(--cc-text-muted)] font-normal">
                      (S{activeOrPrior.stepIdx + 1})
                    </span>
                  )}
                </span>
              ) : (
                <span className="text-[var(--cc-text-muted)] italic font-sans">
                  Starts at S{v.entries[0].stepIdx + 1}
                </span>
              )}
            </div>

            <div
              className="flex flex-wrap items-center gap-1 pt-0.5"
              role="group"
              aria-label={`${v.name} value history`}
            >
              {v.entries.map((entry, idx) => {
                const isCurrent = entry.stepIdx === safeStepIdx;
                const isEntryMasked =
                  (maskCurrentStep && isCurrent && entry.changed) ||
                  (maskFutureSteps && entry.stepIdx > safeStepIdx);
                const displayVal = isEntryMasked ? '•••' : entry.value;

                const chipClasses = isCurrent
                  ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold'
                  : isEntryMasked
                    ? 'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)]'
                    : entry.changed
                      ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] font-semibold hover:brightness-110'
                      : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:border-[var(--cc-border-default)] hover:text-[var(--cc-text-primary)]';

                const stepLabel = `Step ${entry.stepIdx + 1} (${entry.phase}): ${
                  isEntryMasked
                    ? `${v.name} value masked in Predict Mode`
                    : `${v.name} = ${entry.value}${entry.changed ? ' (mutated)' : ''}`
                }`;

                return (
                  <Fragment key={`${v.name}-${entry.stepId}-${entry.stepIdx}`}>
                    {idx > 0 && (
                      <span
                        aria-hidden="true"
                        className="text-[10px] text-[var(--cc-text-muted)] select-none"
                      >
                        →
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectStep(entry.stepIdx)}
                      aria-current={isCurrent ? 'step' : undefined}
                      aria-label={stepLabel}
                      title={
                        isEntryMasked
                          ? `Jump to Step ${entry.stepIdx + 1} (${entry.phase}) — value masked in Predict Mode`
                          : stepLabel
                      }
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10.5px] leading-tight transition-colors max-w-full ${chipClasses}`}
                    >
                      <span className="opacity-75 tabular-nums shrink-0">
                        S{entry.stepIdx + 1}
                      </span>
                      <span className="truncate max-w-[100px]">{displayVal}</span>
                    </button>
                  </Fragment>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
