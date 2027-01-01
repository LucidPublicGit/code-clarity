import { ArrowRight, CheckCircle2, FileCode2, Layers } from 'lucide-react';
import type { CodeFile, StackFrame, TraceStep } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { useReadingDepth } from '@/lib/readingDepth';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { useIsDesktop } from '../shell/useIsDesktop';
import type { FocusedLineState, MobilePane } from './types';

export interface FileTreePaneProps {
  files: CodeFile[];
  activeFile: CodeFile | null;
  currentStep: TraceStep | null;
  checkedFileIds?: Set<string>;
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
      } ${showLeftRail ? 'lg:flex' : 'lg:hidden'} flex-col min-h-0 bg-[var(--cc-bg-shell)] overflow-hidden`}
    >
      {/* Changed Files Header */}
      <div className="px-3 py-2 border-b border-[var(--cc-border-subtle)] flex items-center justify-between gap-1.5 shrink-0">
        <span className="cc-eyebrow flex items-center gap-1.5">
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
          return (
            <button
              key={file.id}
              type="button"
              aria-current={isOpen ? 'true' : undefined}
              onClick={() => onSelectFile(file.id)}
              className={`cc-touch-pill w-full text-left rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                isSkim ? 'px-2 py-1' : 'px-2.5 py-1.5'
              } ${
                isOpen
                  ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-default)] font-medium'
                  : 'text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-surface)] border border-transparent'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                {isReviewed ? (
                  <CheckCircle2 className="w-3 h-3 text-[var(--cc-positive)] shrink-0" />
                ) : (
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      isExecutionTarget ? 'bg-[var(--cc-signal)]' : 'bg-[var(--cc-text-faint)]'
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
                          : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:border-[var(--cc-border-default)]'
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
