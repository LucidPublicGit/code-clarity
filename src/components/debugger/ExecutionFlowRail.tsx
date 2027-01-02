import { useEffect, useRef } from 'react';
import {
  CornerDownRight,
  EyeOff,
  GitFork,
  Layers,
  Workflow,
} from 'lucide-react';
import type { StackFrame } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import {
  findInspectedCallerFrame,
  formatMethodCall,
  type FlowFrameNode,
  type StepFlowEntry,
} from './executionFlow';
import { BOUNDARY_SHIFT_BADGE_CLASS, FlowTransitionIcon } from './flowVisuals';
import type { FocusedLineState } from './types';

export interface ExecutionFlowRailProps {
  stepFlowEntries: readonly StepFlowEntry[];
  safeStepIdx: number;
  focusedLine: FocusedLineState | null;
  isSkim: boolean;
  isPinpointPicking?: boolean;
  predictMode?: boolean;
  bottomClearance?: boolean;
  onSelectStep: (index: number) => void;
  onSelectStackFrame: (frame: StackFrame) => void;
  onJumpToActiveStep?: () => void;
  onOpenFlowGraph?: () => void;
}

function getRoleBadgeClass(role: FlowFrameNode['role']): string {
  switch (role) {
    case 'Active':
      return 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]';
    case 'Entry':
      return 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]';
    case 'Caller':
    default:
      return 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-muted)]';
  }
}

export function ExecutionFlowRail({
  stepFlowEntries,
  safeStepIdx,
  focusedLine,
  isSkim,
  isPinpointPicking = false,
  predictMode = false,
  bottomClearance = false,
  onSelectStep,
  onSelectStackFrame,
  onJumpToActiveStep,
  onOpenFlowGraph,
}: ExecutionFlowRailProps) {
  const activeStepBtnRef = useRef<HTMLButtonElement | null>(null);
  const activeEntry = stepFlowEntries[safeStepIdx] ?? stepFlowEntries[0] ?? null;
  const framesTopDown = activeEntry?.framesTopDown ?? [];
  const inspectedCaller = findInspectedCallerFrame(activeEntry, focusedLine);

  useEffect(() => {
    const el = activeStepBtnRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [safeStepIdx]);

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Section 1: Execution Flow (Steps 1..N) */}
      <div
        data-testid="debugger-execution-flow"
        className="flex-[1.2] min-h-0 flex flex-col overflow-hidden"
      >
        <div className="px-3 py-1.5 border-b border-[var(--cc-border-subtle)] flex items-center justify-between gap-1.5 shrink-0">
          <span className="cc-eyebrow flex items-center gap-1.5 tabular-nums truncate">
            <Workflow className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" aria-hidden="true" />
            <span className="truncate">Execution Flow ({stepFlowEntries.length})</span>
          </span>
          {onOpenFlowGraph && (
            <ClarityTooltip label="Open full execution flow graph">
              <button
                type="button"
                data-testid="rail-open-flow-graph"
                onClick={onOpenFlowGraph}
                className="cc-btn-ghost cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-accent)] shrink-0 cursor-pointer"
              >
                <GitFork className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Flow</span>
              </button>
            </ClarityTooltip>
          )}
        </div>

        <div
          data-scroll-ignore="true"
          className={`flex-1 min-h-0 overflow-y-auto p-2 ${
            isSkim ? 'space-y-0.5' : 'space-y-1'
          } cc-scroll-thin lg:cc-overscroll-contain`}
        >
          {stepFlowEntries.map((entry) => {
            const isActive = entry.stepIndex === safeStepIdx;
            const isVisited = entry.stepIndex < safeStepIdx;
            const isFutureMasked = Boolean(predictMode && entry.stepIndex > safeStepIdx);
            const cappedDepth = isFutureMasked ? 0 : Math.min(entry.depth, 3);
            const methodCall = formatMethodCall(entry.activeFrame.symbol.method);
            const stepAriaLabel = isFutureMasked
              ? `Step ${entry.stepIndex + 1} of ${stepFlowEntries.length} (details hidden in Predict Mode)`
              : `Step ${entry.stepIndex + 1} of ${stepFlowEntries.length}: ${methodCall} — ${entry.step.title} (${entry.transition.label})`;

            return (
              <button
                key={entry.step.id}
                ref={isActive ? activeStepBtnRef : undefined}
                type="button"
                data-flow-step-idx={entry.stepIndex}
                data-predict-masked={isFutureMasked ? 'true' : undefined}
                aria-current={isActive ? 'step' : undefined}
                aria-label={stepAriaLabel}
                style={{ paddingLeft: `${8 + cappedDepth * 10}px` }}
                onClick={() => onSelectStep(entry.stepIndex)}
                className={`cc-touch-pill relative min-h-[24px] w-full text-left rounded-lg border pr-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)] ${
                  isSkim ? 'py-1 space-y-0.5' : 'py-1.5 space-y-0.5'
                } ${
                  isActive
                    ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-text-primary)]'
                    : isVisited
                      ? 'border-transparent bg-[var(--cc-bg-surface)]/55 text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-surface)] hover:border-[var(--cc-border-subtle)] hover:text-[var(--cc-text-primary)]'
                      : 'border-transparent bg-transparent text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-surface)] hover:border-[var(--cc-border-subtle)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                {cappedDepth > 0 && (
                  <span
                    aria-hidden="true"
                    style={{ left: `${4 + (cappedDepth - 1) * 10}px` }}
                    className={`pointer-events-none absolute top-1.5 bottom-1.5 w-[2px] rounded-full ${
                      isActive
                        ? 'bg-[var(--cc-signal)]/60'
                        : isVisited
                          ? 'bg-[var(--cc-positive)]/35'
                          : 'bg-[var(--cc-border-strong)]/50'
                    }`}
                  />
                )}

                {isFutureMasked ? (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full shrink-0 bg-[var(--cc-violet)]/60"
                    />
                    <span className="font-mono text-[10px] font-semibold tabular-nums px-1 py-px rounded border border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)] leading-none shrink-0">
                      S{entry.stepIndex + 1}
                    </span>
                    <EyeOff
                      className="w-3 h-3 text-[var(--cc-violet)] shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-[11px] text-[var(--cc-text-muted)] truncate min-w-0">
                      Hidden in Predict Mode
                    </span>
                  </div>
                ) : (
                  <>
                    {/* Row 1: status dot + S{n} pill + transition icon + prominent method() */}
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          isActive
                            ? 'bg-[var(--cc-signal)]'
                            : isVisited
                              ? 'bg-[var(--cc-positive)]/75'
                              : 'bg-[var(--cc-border-strong)]'
                        }`}
                      />
                      <span
                        className={`font-mono text-[10px] font-semibold tabular-nums px-1 py-px rounded border leading-none shrink-0 ${
                          isActive
                            ? 'border-[var(--cc-signal-border)] bg-[var(--cc-bg-elevated)] text-[var(--cc-signal)]'
                            : isVisited
                              ? 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-elevated)]/80 text-[var(--cc-text-secondary)]'
                              : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)]'
                        }`}
                      >
                        S{entry.stepIndex + 1}
                      </span>
                      <span
                        title={entry.transition.detail}
                        aria-hidden="true"
                        className="inline-flex items-center justify-center shrink-0"
                      >
                        <FlowTransitionIcon
                          kind={entry.transition.kind}
                          className={
                            entry.transition.kind === 'start' ? 'w-2.5 h-2.5 fill-current' : 'w-3 h-3'
                          }
                        />
                      </span>
                      <span
                        title={entry.activeFrame.symbol.full}
                        className={`font-mono text-[11.5px] font-semibold truncate min-w-0 ${
                          isActive
                            ? 'text-[var(--cc-text-primary)]'
                            : 'text-[var(--cc-text-primary)]/90'
                        }`}
                      >
                        {methodCall}
                      </span>
                    </div>

                    {/* Row 2: step title + optional file/boundary shift badges */}
                    <div className="flex items-center justify-between gap-1.5 pl-3 min-w-0">
                      <span className="text-[11px] text-[var(--cc-text-muted)] truncate min-w-0 flex-1 leading-snug">
                        {entry.step.title}
                      </span>
                      {(entry.transition.fileChanged || entry.transition.boundaryShift) && (
                        <span className="flex items-center gap-1 shrink-0">
                          {entry.transition.fileChanged && (
                            <span
                              title={`Switched file to ${entry.fileLabel}`}
                              className="cc-meta-tag text-[9.5px] max-w-[76px] truncate"
                            >
                              {entry.fileLabel}
                            </span>
                          )}
                          {entry.transition.boundaryShift && (
                            <span
                              title={`Module boundary: ${entry.transition.boundaryShift.from} → ${entry.transition.boundaryShift.to}`}
                              className={`px-1 py-px rounded border ${BOUNDARY_SHIFT_BADGE_CLASS} font-mono text-[9.5px] leading-tight shrink-0`}
                            >
                              {entry.transition.boundaryShift.to}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 2: Hierarchical Call Stack (Entry → Active) */}
      <div
        data-testid="debugger-call-stack"
        className="flex-1 min-h-0 flex flex-col border-t border-[var(--cc-border-subtle)] overflow-hidden"
      >
        <div className="px-3 py-1.5 border-b border-[var(--cc-border-subtle)] flex items-center justify-between gap-1.5 shrink-0">
          <span className="cc-eyebrow flex items-center gap-1.5 tabular-nums truncate">
            <Layers className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0" aria-hidden="true" />
            <span className="truncate">
              {isPinpointPicking ? 'Call Stack' : `Call Stack (${framesTopDown.length})`}
            </span>
          </span>
          <span className="text-[10.5px] font-mono text-[var(--cc-text-muted)] shrink-0">
            {isPinpointPicking ? 'Hidden' : 'Entry → Active'}
          </span>
        </div>

        <div
          data-scroll-ignore="true"
          className={`flex-1 min-h-0 overflow-y-auto p-2 ${
            bottomClearance ? 'pb-16 lg:pb-2' : ''
          } ${isSkim ? 'space-y-0.5' : 'space-y-1'} cc-scroll-thin lg:cc-overscroll-contain`}
        >
          {isPinpointPicking ? (
            <div
              data-testid="call-stack-pinpoint-masked"
              className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-2.5 py-2 text-[11px] leading-relaxed text-[var(--cc-text-muted)]"
            >
              Call stack hidden during Pinpoint Check to avoid spoiling the target line.
            </div>
          ) : (
            framesTopDown.map((node) => {
            const isInspected = Boolean(
              inspectedCaller && inspectedCaller.depthFromRoot === node.depthFromRoot
            );
            const isActiveHighlight = !isInspected && node.isActiveLeaf;
            const cappedDepth = Math.min(node.depthFromRoot, 3);
            const methodCall = formatMethodCall(node.symbol.method);
            const fileShort = shortName(node.frame.fileName) || node.frame.fileName;

            const tooltipParts = [
              `${node.role}: ${node.frame.fn}`,
              `${node.frame.fileName}:${node.frame.line}`,
            ];
            if (node.frame.module) {
              tooltipParts.push(`[${node.frame.module}]`);
            }
            if (node.isExternal) {
              tooltipParts.push('External — outside modified changelist files');
            }
            const frameTooltip = tooltipParts.join(' — ');

            const frameAriaLabel = `${node.role} frame: ${node.frame.fn} (${node.frame.fileName}:${node.frame.line})${
              node.isExternal ? ', external' : ''
            }`;

            const relatedStepLabel =
              node.relatedStepIndices.length > 1
                ? `Steps ${node.relatedStepIndices.map((idx) => idx + 1).join(', ')}`
                : '';

            const handleFrameClick = () => {
              if (node.isActiveLeaf && inspectedCaller && onJumpToActiveStep) {
                onJumpToActiveStep();
                return;
              }
              onSelectStackFrame(node.frame);
            };

            return (
              <ClarityTooltip
                key={`${node.frame.fileId}:${node.frame.line}:${node.frame.fn}:${node.depthFromRoot}:${node.originalIndex}`}
                label={frameTooltip}
                side="right"
              >
                <button
                  type="button"
                  aria-label={frameAriaLabel}
                  aria-current={
                    isInspected
                      ? 'location'
                      : node.isActiveLeaf && !inspectedCaller
                        ? 'step'
                        : undefined
                  }
                  style={{ paddingLeft: `${8 + cappedDepth * 12}px` }}
                  onClick={handleFrameClick}
                  className={`cc-touch-pill min-h-[24px] w-full text-left rounded-lg border pr-2 text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)] ${
                    isSkim ? 'py-1 space-y-0.5' : 'py-1.5 space-y-0.5'
                  } ${
                    isInspected
                      ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)]'
                      : isActiveHighlight
                        ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-text-primary)]'
                        : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:border-[var(--cc-border-default)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                  }`}
                >
                  {/* Line 1: optional tree connector + bold method() + role pill + optional New pill */}
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1 min-w-0 flex-1">
                      {node.depthFromRoot > 0 && (
                        <CornerDownRight
                          className="w-3 h-3 text-[var(--cc-text-faint)] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span className="font-mono text-[11.5px] font-semibold text-[var(--cc-text-primary)] truncate">
                        {methodCall}
                      </span>
                    </div>
                    <span className="flex items-center gap-1 shrink-0">
                      {node.isNewFrame && (
                        <span
                          data-frame-new="true"
                          className="px-1 py-px rounded border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] font-mono text-[9.5px] font-semibold leading-none"
                        >
                          New
                        </span>
                      )}
                      <span
                        className={`px-1 py-px rounded border font-mono text-[9.5px] font-semibold leading-none ${getRoleBadgeClass(node.role)}`}
                      >
                        {node.role}
                      </span>
                    </span>
                  </div>

                  {/* Line 2: subtle owner + file:line + compact tags */}
                  <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-0.5 text-[10.5px] text-[var(--cc-text-muted)] font-mono">
                    <span className="min-w-0 flex-1 flex items-center gap-1">
                      {node.symbol.owner && (
                        <>
                          <span className="truncate min-w-0 text-[var(--cc-text-secondary)]/85">
                            {node.symbol.owner}
                          </span>
                          <span aria-hidden="true" className="shrink-0 text-[var(--cc-text-faint)]">
                            ·
                          </span>
                        </>
                      )}
                      <span className="min-w-0 inline-flex items-center tabular-nums">
                        <span className="truncate">{fileShort}</span>
                        <span className="shrink-0">:{node.frame.line}</span>
                      </span>
                    </span>
                    {(node.isExternal || node.frame.module || node.relatedStepIndices.length > 1) && (
                      <span className="flex items-center gap-1 shrink-0">
                        {node.isExternal && (
                          <span className="cc-meta-tag text-[10px]">External</span>
                        )}
                        {node.frame.module && (
                          <span className="cc-meta-tag text-[10px]">{node.frame.module}</span>
                        )}
                        {node.relatedStepIndices.length > 1 && (
                          <span
                            title={relatedStepLabel}
                            className="cc-meta-tag text-[10px] tabular-nums"
                          >
                            {node.relatedStepIndices.length} steps
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                </button>
              </ClarityTooltip>
            );
          })
          )}
        </div>
      </div>
    </div>
  );
}
