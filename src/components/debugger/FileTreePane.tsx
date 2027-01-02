import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileCode2,
  Flag,
  MessageSquare,
} from 'lucide-react';
import type { CodeFile, StackFrame, TraceStep } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { useReadingDepth } from '@/lib/readingDepth';
import { useIsDesktop } from '../shell/useIsDesktop';
import { ExecutionFlowRail } from './ExecutionFlowRail';
import { computeStepFlowEntries, type StepFlowEntry } from './executionFlow';
import type { FocusedLineState, MobilePane } from './types';

export interface FileTreeMeta {
  criticalCount: number;
  notesCount: number;
  hasTodo?: boolean;
  todoCount?: number;
}

export interface FileTreePaneProps {
  files: CodeFile[];
  activeFile: CodeFile | null;
  currentStep: TraceStep | null;
  checkedFileIds?: Set<string>;
  fileMetaById?: Map<string, FileTreeMeta>;
  focusedLine: FocusedLineState | null;
  showLeftRail: boolean;
  mobilePane: MobilePane;
  panelId?: string;
  tabId?: string;
  stepFlowEntries?: readonly StepFlowEntry[];
  safeStepIdx?: number;
  stepCountByFile?: ReadonlyMap<string, number>;
  isPinpointPicking?: boolean;
  predictMode?: boolean;
  onSelectFile: (fileId: string) => void;
  onSelectStackFrame: (frame: StackFrame) => void;
  onSelectStep?: (index: number) => void;
  onJumpToActiveStep?: () => void;
  onOpenFlowGraph?: () => void;
}

export function FileTreePane({
  files,
  activeFile,
  currentStep,
  checkedFileIds,
  fileMetaById,
  focusedLine,
  showLeftRail,
  mobilePane,
  panelId = 'debugger-pane-files',
  tabId = 'debugger-pane-tab-files',
  stepFlowEntries,
  safeStepIdx = 0,
  stepCountByFile,
  isPinpointPicking = false,
  predictMode = false,
  onSelectFile,
  onSelectStackFrame,
  onSelectStep,
  onJumpToActiveStep,
  onOpenFlowGraph,
}: FileTreePaneProps) {
  const isDesktop = useIsDesktop();
  const [readingDepth] = useReadingDepth();
  const isSkim = readingDepth === 'skim';
  const [filesExpanded, setFilesExpanded] = useState(true);
  const reviewedCount = checkedFileIds
    ? files.filter((f) => checkedFileIds.has(f.id)).length
    : 0;
  const fallbackFlowEntries = useMemo(() => {
    if (stepFlowEntries && stepFlowEntries.length > 0) return stepFlowEntries;
    if (!currentStep) return [];
    return computeStepFlowEntries(
      { id: 'single-step-fallback', title: '', badge: '', description: '', steps: [currentStep] },
      files
    );
  }, [stepFlowEntries, currentStep, files]);
  const effectiveFlowIdx =
    stepFlowEntries && stepFlowEntries.length > 0 ? safeStepIdx : 0;
  const useExecutionFirstLayout = Boolean(
    currentStep !== null && fallbackFlowEntries.length > 0
  );

  const renderFileList = () =>
    files.map((file) => {
      const isOpen = activeFile?.id === file.id;
      const isExecutionTarget = currentStep?.fileId === file.id;
      const isReviewed = checkedFileIds?.has(file.id);
      const fileLabel = shortName(file.path) || file.path;
      const meta = fileMetaById?.get(file.id);
      const criticalCount = meta?.criticalCount ?? 0;
      const notesCount = meta?.notesCount ?? 0;
      const stepCount = stepCountByFile?.get(file.id) ?? 0;
      const hasTodo = Boolean(meta?.hasTodo);
      const todoCount = meta?.todoCount;
      const otherOpenCount =
        hasTodo && todoCount !== undefined && todoCount > 0 && todoCount < criticalCount
          ? criticalCount - todoCount
          : 0;
      const fileRiskLabel = hasTodo
        ? otherOpenCount > 0
          ? `${todoCount} TODO · ${otherOpenCount} open`
          : `${criticalCount} TODO`
        : `${criticalCount} open`;
      const fileRiskAriaLabel = hasTodo
        ? otherOpenCount > 0
          ? `${todoCount} ${todoCount === 1 ? 'TODO risk' : 'TODO risks'} and ${otherOpenCount} open ${otherOpenCount === 1 ? 'risk' : 'risks'}`
          : `${criticalCount} ${criticalCount === 1 ? 'TODO risk' : 'TODO risks'}`
        : `${criticalCount} open ${criticalCount === 1 ? 'risk' : 'risks'} to check`;
      const hasRowMetadata = criticalCount > 0 || notesCount > 0;

      return (
        <button
          key={file.id}
          type="button"
          title={file.path}
          aria-current={isOpen ? 'true' : undefined}
          onClick={() => onSelectFile(file.id)}
          className={`cc-touch-pill min-h-[24px] w-full text-left rounded-lg text-xs transition-colors ${
            isSkim ? 'px-2 py-1 space-y-0.5' : 'px-2.5 py-1.5 space-y-1'
          } ${
            isOpen
              ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)] border border-[var(--cc-accent-border)] font-medium'
              : 'text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-surface)] hover:text-[var(--cc-text-primary)] border border-transparent'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              {isReviewed ? (
                <CheckCircle2 className="w-3 h-3 text-[var(--cc-positive)] shrink-0" />
              ) : (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isExecutionTarget
                      ? 'bg-[var(--cc-signal)]'
                      : isOpen
                        ? 'bg-[var(--cc-accent)]'
                        : 'bg-[var(--cc-text-faint)]'
                  }`}
                />
              )}
              <span className="truncate font-mono text-[11.5px]">{fileLabel}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {stepCount > 0 && (
                <span
                  data-file-step-count={stepCount}
                  title={`${stepCount} execution ${stepCount === 1 ? 'step' : 'steps'} in ${fileLabel}`}
                  className="inline-flex items-center px-1 py-px rounded border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-muted)] text-[10px] font-mono leading-none tabular-nums"
                >
                  {stepCount}s
                </span>
              )}
              <span className="text-[11px] font-mono text-[var(--cc-positive)] tabular-nums">
                +{file.additions}
                {file.deletions > 0 && (
                  <span className="text-[var(--cc-danger)] ml-1">-{file.deletions}</span>
                )}
              </span>
            </div>
          </div>

          {hasRowMetadata && (
            <div className="flex items-center justify-end gap-1 pl-3">
              {criticalCount > 0 && (
                <span
                  data-file-risk-tone={hasTodo ? 'danger' : 'signal'}
                  aria-label={fileRiskAriaLabel}
                  title={fileRiskAriaLabel}
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold leading-none tabular-nums ${
                    hasTodo
                      ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)]'
                      : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                  }`}
                >
                  {hasTodo ? (
                    <Flag className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{fileRiskLabel}</span>
                </span>
              )}
              {notesCount > 0 && (
                <span
                  aria-label={`${notesCount} anchored ${notesCount === 1 ? 'note' : 'notes'}`}
                  title={`${notesCount} anchored note${notesCount === 1 ? '' : 's'}`}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] text-[10px] font-mono font-semibold leading-none tabular-nums"
                >
                  <MessageSquare className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  {notesCount}
                </span>
              )}
            </div>
          )}
        </button>
      );
    });

  return (
    <section
      id={panelId}
      role={isDesktop ? undefined : 'tabpanel'}
      aria-labelledby={isDesktop ? undefined : tabId}
      aria-label={
        isDesktop
          ? useExecutionFirstLayout
            ? 'Execution Flow, Call Stack & Files'
            : 'Files & Call Stack'
          : undefined
      }
      data-scroll-primary={mobilePane === 'files' ? 'true' : undefined}
      data-scroll-label={useExecutionFirstLayout ? 'Execution Flow & Files' : 'Files & Call Stack'}
      className={`${
        mobilePane === 'files' ? 'flex' : 'hidden'
      } ${showLeftRail ? 'lg:flex' : 'lg:hidden'} flex-col min-h-0 bg-[var(--cc-bg-rail)] overflow-hidden`}
    >
      {useExecutionFirstLayout ? (
        <>
          <ExecutionFlowRail
            stepFlowEntries={fallbackFlowEntries}
            safeStepIdx={effectiveFlowIdx}
            focusedLine={focusedLine}
            isSkim={isSkim}
            isPinpointPicking={isPinpointPicking}
            predictMode={predictMode}
            bottomClearance={!filesExpanded}
            onSelectStep={onSelectStep ?? (() => {})}
            onSelectStackFrame={onSelectStackFrame}
            onJumpToActiveStep={onJumpToActiveStep}
            onOpenFlowGraph={onOpenFlowGraph}
          />

          {/* Compact Collapsible Files Section */}
          <div
            className={`border-t border-[var(--cc-border-subtle)] flex flex-col shrink-0 overflow-hidden ${
              filesExpanded ? 'max-h-[28%]' : ''
            }`}
          >
            <button
              type="button"
              aria-expanded={filesExpanded}
              aria-controls={`${panelId}-files-list`}
              onClick={() => setFilesExpanded((prev) => !prev)}
              className="cc-touch-pill min-h-[28px] w-full px-3 py-1.5 flex items-center justify-between gap-1.5 text-left hover:bg-[var(--cc-bg-surface)]/70 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--cc-focus-ring)]"
            >
              <span className="cc-eyebrow flex items-center gap-1.5 tabular-nums">
                {filesExpanded ? (
                  <ChevronDown className="w-3 h-3 text-[var(--cc-text-muted)] shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-3 h-3 text-[var(--cc-text-muted)] shrink-0" aria-hidden="true" />
                )}
                <FileCode2 className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" aria-hidden="true" />
                Files ({files.length})
              </span>
              {checkedFileIds && (
                <span className="text-[11px] font-mono text-[var(--cc-positive)] font-medium tabular-nums">
                  {reviewedCount}/{files.length}
                </span>
              )}
            </button>

            {filesExpanded && (
              <div
                id={`${panelId}-files-list`}
                data-scroll-ignore="true"
                className={`p-2 pt-1 pb-16 lg:pb-2 ${
                  isSkim ? 'space-y-0.5' : 'space-y-1'
                } overflow-y-auto cc-scroll-thin lg:cc-overscroll-contain border-t border-[var(--cc-border-subtle)]/60`}
              >
                {renderFileList()}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {/* Changed Files Header */}
          <div className="px-3 py-2 border-b border-[var(--cc-border-subtle)] flex items-center justify-between gap-1.5 shrink-0">
            <span className="cc-eyebrow flex items-center gap-1.5 tabular-nums">
              <FileCode2 className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
              Files ({files.length})
            </span>
            {checkedFileIds && (
              <span className="text-[11px] font-mono text-[var(--cc-positive)] font-medium tabular-nums">
                {reviewedCount}/{files.length}
              </span>
            )}
          </div>

          {/* Changed Files List (zero-trace mode) */}
          <div
            data-scroll-ignore="true"
            className={`p-2 ${isSkim ? 'space-y-0.5' : 'space-y-1'} overflow-y-auto cc-scroll-thin lg:cc-overscroll-contain flex-1 min-h-0 pb-16 lg:pb-3`}
          >
            {renderFileList()}
          </div>
        </>
      )}
    </section>
  );
}
