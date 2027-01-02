import { useEffect, useRef } from 'react';
import { ChevronRight, RotateCcw } from 'lucide-react';
import type { StackFrame } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { getScrollBehavior } from '@/lib/motion';
import {
  findInspectedCallerFrame,
  formatMethodCall,
  type FlowFrameNode,
  type StepFlowEntry,
} from './executionFlow';
import {
  BOUNDARY_SHIFT_BADGE_CLASS,
  FlowTransitionIcon,
  getFlowTransitionVisual,
} from './flowVisuals';
import type { FocusedLineState } from './types';

export interface CallChainStripProps {
  stepFlowEntry: StepFlowEntry;
  stepCount: number;
  focusedLine: FocusedLineState | null;
  isOffActiveStep: boolean;
  onSelectStackFrame?: (frame: StackFrame) => void;
  onJumpToActiveStep: () => void;
}

function buildFrameTitle(node: FlowFrameNode): string {
  const fileLabel = shortName(node.frame.fileName) || node.frame.fileName;
  const parts: string[] = [
    `${node.role}: ${formatMethodCall(node.symbol.full)}`,
    `${fileLabel}:${node.frame.line}`,
  ];
  if (node.frame.module) {
    parts.push(`[${node.frame.module}]`);
  }
  if (node.isExternal) {
    parts.push('External to changelist');
  }
  return parts.join(' · ');
}

export function CallChainStrip({
  stepFlowEntry,
  stepCount,
  focusedLine,
  isOffActiveStep,
  onSelectStackFrame,
  onJumpToActiveStep,
}: CallChainStripProps) {
  const { transition, framesTopDown, activeFrame, stepIndex } = stepFlowEntry;
  const stepNumber = stepIndex + 1;
  const transitionVisual = getFlowTransitionVisual(transition.kind);

  const inspectedCaller = findInspectedCallerFrame(stepFlowEntry, focusedLine);
  const currentFrameRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const el = currentFrameRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({
        inline: 'nearest',
        block: 'nearest',
        behavior: getScrollBehavior('smooth'),
      });
    }
  }, [stepIndex, inspectedCaller?.depthFromRoot, inspectedCaller?.originalIndex, framesTopDown.length]);

  const handleFrameClick = (node: FlowFrameNode) => {
    if (node.isActiveLeaf && isOffActiveStep) {
      onJumpToActiveStep();
      return;
    }
    onSelectStackFrame?.(node.frame);
  };

  const callerFileLabel = inspectedCaller
    ? shortName(inspectedCaller.frame.fileName) || inspectedCaller.frame.fileName
    : '';

  return (
    <div
      role="region"
      data-testid="debugger-call-chain-strip"
      aria-label="Active call chain"
      className="shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]/85"
    >
      <div className="px-2 sm:px-2.5 py-1 flex items-center gap-1.5 min-w-0">
        {/* Step-to-step transition cue */}
        <span
          data-testid="call-chain-transition-badge"
          data-transition-kind={transition.kind}
          title={transition.detail}
          className={`shrink-0 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold leading-tight whitespace-nowrap ${transitionVisual.badgeClassName}`}
        >
          <FlowTransitionIcon kind={transition.kind} className="w-3 h-3 shrink-0" />
          <span>{transitionVisual.label}</span>
        </span>

        {/* Optional module/boundary shift cue */}
        {transition.boundaryShift && (
          <span
            data-testid="call-chain-boundary-shift"
            title={`Boundary shift: ${transition.boundaryShift.from} → ${transition.boundaryShift.to}`}
            className={`shrink-0 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium leading-tight whitespace-nowrap ${BOUNDARY_SHIFT_BADGE_CLASS}`}
          >
            <span>{transition.boundaryShift.from}</span>
            <span aria-hidden="true" className="opacity-70">
              →
            </span>
            <span>{transition.boundaryShift.to}</span>
          </span>
        )}

        {/* Interactive top-down call stack breadcrumb */}
        <nav
          aria-label="Call stack breadcrumb"
          className="min-w-0 flex-1 overflow-x-auto cc-scroll-thin"
        >
          <ol className="flex items-center flex-nowrap gap-0.5 whitespace-nowrap">
            {framesTopDown.map((node, idx) => {
              const isInspected = Boolean(
                inspectedCaller &&
                  inspectedCaller.depthFromRoot === node.depthFromRoot &&
                  inspectedCaller.originalIndex === node.originalIndex
              );
              const isViewingActiveLeaf =
                node.isActiveLeaf && !isOffActiveStep && !inspectedCaller;
              const showLineBadge = node.isActiveLeaf || isInspected;

              let frameClassName =
                'border-transparent bg-transparent text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:border-[var(--cc-border-subtle)] hover:text-[var(--cc-text-primary)]';
              if (isInspected) {
                frameClassName =
                  'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold';
              } else if (isViewingActiveLeaf) {
                frameClassName =
                  'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold';
              } else if (node.isActiveLeaf) {
                frameClassName =
                  'border-[var(--cc-signal-border)]/60 bg-[var(--cc-bg-surface)] text-[var(--cc-signal)] font-medium hover:bg-[var(--cc-signal-soft)] hover:border-[var(--cc-signal-border)]';
              }

              return (
                <li
                  key={`${node.depthFromRoot}-${node.originalIndex}-${node.frame.fileId}-${node.frame.line}`}
                  className="inline-flex items-center gap-0.5 shrink-0"
                >
                  {idx > 0 && (
                    <ChevronRight
                      className="w-3 h-3 shrink-0 text-[var(--cc-text-faint)]"
                      aria-hidden="true"
                    />
                  )}
                  <button
                    ref={
                      isInspected || (!inspectedCaller && node.isActiveLeaf)
                        ? currentFrameRef
                        : undefined
                    }
                    type="button"
                    onClick={() => handleFrameClick(node)}
                    aria-current={
                      isInspected ? 'location' : isViewingActiveLeaf ? 'step' : undefined
                    }
                    title={buildFrameTitle(node)}
                    className={`cc-touch-pill min-h-[24px] shrink-0 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 leading-tight transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)] ${frameClassName}`}
                  >
                    <span className="font-mono text-[11px] whitespace-nowrap">
                      {formatMethodCall(node.symbol.method)}
                    </span>
                    {showLineBadge && (
                      <span className="font-mono text-[10px] opacity-80 tabular-nums whitespace-nowrap">
                        L{node.frame.line}
                      </span>
                    )}
                    {node.isExternal && (
                      <span className="rounded px-1 py-px text-[9px] font-sans font-medium uppercase tracking-wide border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)]">
                        Ext
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      </div>

      {/* Contextual caller-frame inspection banner */}
      {inspectedCaller && (
        <div
          data-testid="caller-frame-inspection-banner"
          role="region"
          aria-label="Inspecting caller frame"
          className="border-t border-[var(--cc-accent-border)]/45 bg-[var(--cc-accent-soft)]/55 px-2 sm:px-2.5 py-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px]"
        >
          <p className="min-w-0 leading-snug text-[var(--cc-text-secondary)]">
            <span className="font-semibold text-[var(--cc-accent)]">Inspecting caller:</span>{' '}
            <span className="font-mono font-medium text-[var(--cc-text-primary)]">
              {formatMethodCall(inspectedCaller.symbol.method)}
            </span>{' '}
            <span aria-hidden="true" className="text-[var(--cc-text-faint)]">
              ·
            </span>{' '}
            <span className="font-mono tabular-nums text-[var(--cc-text-secondary)]">
              {callerFileLabel}:{inspectedCaller.frame.line}
            </span>{' '}
            <span className="text-[var(--cc-text-muted)]">
              — called{' '}
              <span className="font-mono text-[var(--cc-text-primary)]">
                {formatMethodCall(activeFrame.symbol.method)}
              </span>{' '}
              at Step {stepNumber}
            </span>
          </p>
          <button
            type="button"
            onClick={onJumpToActiveStep}
            title={
              stepCount > 0
                ? `Return to Step ${stepNumber} of ${stepCount}`
                : `Return to Step ${stepNumber}`
            }
            className="cc-touch-pill min-h-[24px] shrink-0 inline-flex items-center gap-1 rounded-md border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--cc-signal)] hover:border-[var(--cc-signal)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)]"
          >
            <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Return to Step {stepNumber}</span>
          </button>
        </div>
      )}
    </div>
  );
}
