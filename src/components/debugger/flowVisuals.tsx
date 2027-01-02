import {
  ArrowDown,
  ArrowRightLeft,
  CornerDownRight,
  CornerUpLeft,
  Play,
} from 'lucide-react';
import {
  FLOW_TRANSITION_LABELS,
  formatMethodCall,
  type FileLineCallerLandmark,
  type FileLineStepLandmark,
  type FlowTransitionKind,
} from './executionFlow';

export interface FlowTransitionVisual {
  label: string;
  iconClassName: string;
  badgeClassName: string;
  textClassName: string;
}

export const BOUNDARY_SHIFT_BADGE_CLASS =
  'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)]';

const FLOW_TRANSITION_VISUALS: Record<FlowTransitionKind, FlowTransitionVisual> = {
  start: {
    label: FLOW_TRANSITION_LABELS.start,
    iconClassName: 'text-[var(--cc-accent)]',
    badgeClassName:
      'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]',
    textClassName: 'text-[var(--cc-accent)]',
  },
  'call-in': {
    label: FLOW_TRANSITION_LABELS['call-in'],
    iconClassName: 'text-[var(--cc-accent)]',
    badgeClassName:
      'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]',
    textClassName: 'text-[var(--cc-accent)]',
  },
  return: {
    label: FLOW_TRANSITION_LABELS.return,
    iconClassName: 'text-[var(--cc-positive)]',
    badgeClassName:
      'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]',
    textClassName: 'text-[var(--cc-positive)]',
  },
  'same-fn': {
    label: FLOW_TRANSITION_LABELS['same-fn'],
    iconClassName: 'text-[var(--cc-text-muted)]',
    badgeClassName:
      'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)]',
    textClassName: 'text-[var(--cc-text-muted)]',
  },
  switch: {
    label: FLOW_TRANSITION_LABELS.switch,
    iconClassName: 'text-[var(--cc-violet)]',
    badgeClassName:
      'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)]',
    textClassName: 'text-[var(--cc-violet)]',
  },
};

export function getFlowTransitionVisual(kind: FlowTransitionKind): FlowTransitionVisual {
  return FLOW_TRANSITION_VISUALS[kind];
}

export interface FlowTransitionIconProps {
  kind: FlowTransitionKind;
  className?: string;
}

export function FlowTransitionIcon({ kind, className }: FlowTransitionIconProps) {
  const { iconClassName } = FLOW_TRANSITION_VISUALS[kind];
  const mergedClassName = className
    ? `${iconClassName} ${className}`
    : `${iconClassName} w-3 h-3 shrink-0`;

  switch (kind) {
    case 'start':
      return <Play className={mergedClassName} aria-hidden="true" />;
    case 'call-in':
      return <CornerDownRight className={mergedClassName} aria-hidden="true" />;
    case 'return':
      return <CornerUpLeft className={mergedClassName} aria-hidden="true" />;
    case 'same-fn':
      return <ArrowDown className={mergedClassName} aria-hidden="true" />;
    case 'switch':
      return <ArrowRightLeft className={mergedClassName} aria-hidden="true" />;
  }
}

export interface LineStepLandmarksProps {
  steps?: readonly FileLineStepLandmark[];
  callers?: readonly FileLineCallerLandmark[];
  variant: 'unified' | 'split';
  onSelectStep?: (stepIndex: number) => void;
}

export function LineStepLandmarks({
  steps,
  callers,
  variant,
  onSelectStep,
}: LineStepLandmarksProps) {
  const stepMaxW = variant === 'split' ? 'max-w-[140px]' : 'max-w-[160px]';
  const callerMaxW = variant === 'split' ? 'max-w-[180px]' : 'max-w-[200px]';

  return (
    <>
      {steps?.map((lm) => (
        <button
          key={`${lm.stepId}-${lm.stepIndex}`}
          type="button"
          data-step-landmark={lm.stepIndex + 1}
          aria-current={lm.isActiveStep ? 'step' : undefined}
          aria-label={`Jump to Step ${lm.stepIndex + 1}: ${lm.title} (${lm.phase})`}
          title={`Step ${lm.stepIndex + 1} · ${lm.phase} — ${lm.title}`}
          onClick={() => onSelectStep?.(lm.stepIndex)}
          className={`cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10.5px] font-sans leading-none whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)] ${
            lm.isActiveStep
              ? 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-semibold'
              : 'bg-[var(--cc-bg-elevated)] border-[var(--cc-border-subtle)] text-[var(--cc-text-secondary)] hover:border-[var(--cc-accent-border)] hover:text-[var(--cc-accent)] font-medium'
          }`}
        >
          <span className="font-mono tabular-nums font-semibold">S{lm.stepIndex + 1}</span>
          <span aria-hidden="true" className="opacity-60">
            {' · '}
          </span>
          <span className={`${stepMaxW} truncate`}>
            {lm.isActiveStep ? lm.phase : formatMethodCall(lm.method)}
          </span>
        </button>
      ))}
      {callers?.map((caller) => (
        <span
          key={`${caller.frame.fn}-${caller.frame.line}-${caller.depthFromRoot}`}
          data-caller-landmark="true"
          title={`${caller.role}: ${caller.symbol.full} (line ${caller.frame.line})`}
          className="min-h-[22px] inline-flex items-center px-1.5 py-0.5 rounded border text-[10.5px] font-mono font-medium leading-none whitespace-nowrap bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)]"
        >
          <span className={`${callerMaxW} truncate`}>
            <span aria-hidden="true">↑ </span>
            {caller.role}: {formatMethodCall(caller.symbol.method)}
          </span>
        </span>
      ))}
    </>
  );
}
