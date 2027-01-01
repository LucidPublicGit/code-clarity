import { Dialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import type { ClarityDocument, PresentationSlide } from '@shared/schema';
import { cn } from '@/lib/cn';
import { highlightLine } from '@/lib/highlight';
import { FilePathLabel } from '@/components/ScrollAffordance';
import type { BranchPeekState } from './presentationTypes';

export interface BranchPeekModalProps {
  doc: ClarityDocument;
  branchPeek: BranchPeekState;
  activeSlides: PresentationSlide[];
  onClose: () => void;
  onJumpToSlideId: (slideId: string) => void;
}

export function BranchPeekModal({
  doc,
  branchPeek,
  activeSlides,
  onClose,
  onJumpToSlideId,
}: BranchPeekModalProps) {
  const targetTrace = doc.traces.find((t) => t.id === branchPeek.traceId);
  const targetStep =
    targetTrace?.steps.find((s) => s.id === branchPeek.stepId) ?? targetTrace?.steps[0];
  const targetFile = targetStep ? doc.files.find((f) => f.id === targetStep.fileId) : null;

  if (!targetTrace || !targetStep) return null;

  const relatedSlide =
    activeSlides.find(
      (s) =>
        s.kind === 'trace-step' &&
        s.refId === targetStep.id &&
        (!s.traceId || s.traceId === targetTrace.id)
    ) ??
    activeSlides.find((s) => s.kind === 'trace-step' && s.traceId === targetTrace.id);

  return (
    <Dialog.Root
      open={true}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="cc-animate-fade fixed inset-0 z-[70] bg-[var(--cc-scrim)] backdrop-blur-sm" />
        <Dialog.Popup
          className={cn(
            'cc-animate-modal fixed left-1/2 top-1/2 z-[70] -translate-x-1/2 -translate-y-1/2',
            'w-[calc(100%-2rem)] max-w-3xl max-h-[85dvh] rounded-2xl',
            'border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl',
            'flex flex-col overflow-hidden outline-none'
          )}
        >
          <Dialog.Title className="sr-only">
            What-If branch preview: {targetStep.title}
          </Dialog.Title>
          <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="cc-eyebrow text-[var(--cc-signal)] truncate">
                What-If Branch · {targetTrace.title}
              </div>
              <h3 className="font-display text-sm font-semibold text-[var(--cc-text-primary)] truncate">
                {targetStep.phase}: {targetStep.title}
              </h3>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {relatedSlide && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onJumpToSlideId(relatedSlide.id);
                  }}
                  className="cc-touch-pill px-2.5 py-1 rounded-lg bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-xs font-semibold text-[var(--cc-signal)] hover:opacity-90"
                >
                  Jump to Slide →
                </button>
              )}
              <Dialog.Close
                aria-label="Close branch preview"
                className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </Dialog.Close>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto cc-overscroll-contain p-4 sm:p-5 space-y-4">
            <p className="text-sm text-[var(--cc-text-primary)] leading-relaxed">
              {targetStep.narrative}
            </p>
            <div className="rounded-lg border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] p-3 text-xs text-[var(--cc-text-primary)]">
              <strong className="text-[var(--cc-accent)]">Why it matters: </strong>
              {targetStep.whyThisMatters}
            </div>
            {targetFile && (
              <div className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] overflow-hidden">
                <div className="px-3 py-1.5 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] text-[11px] font-mono text-[var(--cc-text-muted)] flex items-center justify-between gap-2">
                  <FilePathLabel path={targetFile.path} className="text-[11px]" />
                  <span className="shrink-0 text-[var(--cc-signal)] tabular-nums">
                    L{targetStep.startLine}–L{targetStep.endLine}
                  </span>
                </div>
                <div className="py-2 font-mono text-xs overflow-x-auto cc-scroll-thin">
                  <div className="min-w-max">
                    {targetFile.lines
                      .filter(
                        (l) =>
                          l.lineNumber >= targetStep.startLine - 2 &&
                          l.lineNumber <= targetStep.endLine + 2
                      )
                      .map((l, i) => (
                        <div
                          key={`${l.lineNumber}-${i}`}
                          className={cn(
                            'flex px-3 whitespace-pre',
                            l.change !== 'removed' &&
                              l.lineNumber >= targetStep.startLine &&
                              l.lineNumber <= targetStep.endLine
                              ? 'bg-[var(--cc-signal-soft)]'
                              : l.change === 'removed'
                                ? 'bg-[var(--cc-diff-del-bg)] opacity-75'
                                : 'opacity-55'
                          )}
                        >
                          <span className="w-8 shrink-0 text-right pr-2.5 text-[var(--cc-text-muted)] select-none tabular-nums">
                            {l.change === 'removed' ? l.oldLineNumber ?? '' : l.lineNumber}
                          </span>
                          <span
                            dangerouslySetInnerHTML={{
                              __html: highlightLine(l.text, targetFile.language),
                            }}
                          />
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
