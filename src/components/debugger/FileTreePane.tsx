import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FileCode2,
  Flag,
  Layers,
  MessageSquare,
} from 'lucide-react';
import type { CodeFile, StackFrame, TraceStep } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { useReadingDepth } from '@/lib/readingDepth';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { useIsDesktop } from '../shell/useIsDesktop';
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
  onSelectFile: (fileId: string) => void;
  onSelectStackFrame: (frame: StackFrame) => void;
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
  onSelectFile,
  onSelectStackFrame,
}: FileTreePaneProps) {
  const isDesktop = useIsDesktop();
  const [readingDepth] = useReadingDepth();
  const isSkim = readingDepth === 'skim';
  const reviewedCount = checkedFileIds
    ? files.filter((f) => checkedFileIds.has(f.id)).length
    : 0;
  const fileIdSet = new Set(files.map((f) => f.id));

  return (
    <section
      id={panelId}
      role={isDesktop ? undefined : 'tabpanel'}
      aria-labelledby={isDesktop ? undefined : tabId}
      aria-label={isDesktop ? 'Files & Call Stack' : undefined}
      data-scroll-primary={mobilePane === 'files' ? 'true' : undefined}
      data-scroll-label="Files & Call Stack"
      className={`${
        mobilePane === 'files' ? 'flex' : 'hidden'
      } ${showLeftRail ? 'lg:flex' : 'lg:hidden'} flex-col min-h-0 bg-[var(--cc-bg-rail)] overflow-hidden`}
    >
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

      {/* Changed Files List */}
      <div
        data-scroll-ignore="true"
        className={`p-2 ${isSkim ? 'space-y-0.5' : 'space-y-1'} overflow-y-auto cc-scroll-thin lg:cc-overscroll-contain ${
          currentStep !== null ? 'max-h-[45%]' : 'flex-1 min-h-0 pb-16 lg:pb-3'
        }`}
      >
        {files.map((file) => {
          const isOpen = activeFile?.id === file.id;
          const isExecutionTarget = currentStep?.fileId === file.id;
          const isReviewed = checkedFileIds?.has(file.id);
          const fileLabel = shortName(file.path) || file.path;
          const meta = fileMetaById?.get(file.id);
          const criticalCount = meta?.criticalCount ?? 0;
          const notesCount = meta?.notesCount ?? 0;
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
              className={`cc-touch-pill w-full text-left rounded-lg text-xs transition-colors ${
                isSkim ? 'px-2 py-1 space-y-0.5' : 'px-2.5 py-1.5 space-y-1'
              } ${
                isOpen
                  ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)] border border-[var(--cc-accent-border)] font-medium'
                  : 'text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-surface)] hover:text-[var(--cc-text-primary)] border border-transparent'
              }`}
            >
              <div className="flex items-center justify-between gap-2 min-w-0">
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
                <span className="text-[11px] font-mono shrink-0 text-[var(--cc-positive)] tabular-nums">
                  +{file.additions}
                  {file.deletions > 0 && (
                    <span className="text-[var(--cc-danger)] ml-1">-{file.deletions}</span>
                  )}
                </span>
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
        })}
      </div>

      {/* Call Stack */}
      {currentStep !== null && (
        <>
          <div className="px-3 py-2 border-y border-[var(--cc-border-subtle)] flex items-center justify-between gap-1.5 shrink-0">
            <span className="cc-eyebrow flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[var(--cc-signal)]" />
              Call Stack
            </span>
            <span className="text-[11px] text-[var(--cc-text-muted)]">Tap frame</span>
          </div>

          <div
            data-scroll-ignore="true"
            className={`flex-1 min-h-0 overflow-y-auto p-2 pb-16 lg:pb-3 ${
              isSkim ? 'space-y-0.5' : 'space-y-1'
            } cc-scroll-thin lg:cc-overscroll-contain`}
          >
            {(currentStep.callStack ?? []).map((frame, idx) => {
              const isFocusedFrame =
                focusedLine?.fileId === frame.fileId && focusedLine?.line === frame.line;
              const isExternalFrame = !fileIdSet.has(frame.fileId);
              const frameTooltip = isExternalFrame
                ? `External frame (${frame.fileName}:${frame.line}) — not in modified changelist files`
                : `${frame.fn} — ${frame.fileName}:${frame.line}`;
              return (
                <ClarityTooltip
                  key={`${frame.fileId}:${frame.line}:${frame.fn}:${idx}`}
                  label={frameTooltip}
                  side="right"
                >
                  <button
                    type="button"
                    onClick={() => onSelectStackFrame(frame)}
                    className={`w-full text-left rounded-lg border text-xs transition-colors ${
                      isSkim ? 'px-2 py-1' : 'px-2.5 py-1.5'
                    } ${
                      isFocusedFrame
                        ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)]'
                        : idx === 0
                          ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-text-primary)]'
                          : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:border-[var(--cc-border-default)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-mono text-[11.5px] font-semibold truncate">
                      {idx === 0 && <ArrowRight className="w-3 h-3 text-[var(--cc-signal)] shrink-0" />}
                      <span className="truncate">{frame.fn}</span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[11px] text-[var(--cc-text-muted)] font-mono">
                      <span className="truncate tabular-nums">
                        {frame.fileName}:{frame.line}
                      </span>
                      <span className="flex items-center gap-1 shrink-0 ml-1">
                        {isExternalFrame && (
                          <span className="cc-meta-tag text-[10px]">
                            External
                          </span>
                        )}
                        {frame.module && (
                          <span className="cc-meta-tag text-[10px]">
                            {frame.module}
                          </span>
                        )}
                      </span>
                    </div>
                  </button>
                </ClarityTooltip>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
