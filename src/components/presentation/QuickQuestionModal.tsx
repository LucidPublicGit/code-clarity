import type { FormEvent, RefObject } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { MessageSquarePlus, X } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface QuickQuestionModalProps {
  questionInputRef: RefObject<HTMLInputElement | null>;
  questionText: string;
  askedBy: string;
  customAnchorLabel: string;
  onChangeQuestionText: (value: string) => void;
  onChangeAskedBy: (value: string) => void;
  onChangeCustomAnchorLabel: (value: string) => void;
  onSubmit: (e?: FormEvent) => void;
  onClose: () => void;
}

export function QuickQuestionModal({
  questionInputRef,
  questionText,
  askedBy,
  customAnchorLabel,
  onChangeQuestionText,
  onChangeAskedBy,
  onChangeCustomAnchorLabel,
  onSubmit,
  onClose,
}: QuickQuestionModalProps) {
  return (
    <Dialog.Root
      open={true}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="cc-animate-fade fixed inset-0 z-[60] bg-[var(--cc-scrim)] backdrop-blur-sm" />
        <Dialog.Popup
          initialFocus={questionInputRef}
          className={cn(
            'cc-animate-modal fixed left-1/2 top-1/2 z-[60] -translate-x-1/2 -translate-y-1/2',
            'w-[calc(100%-1.5rem)] sm:w-[calc(100%-2rem)] max-w-xl max-h-[88dvh]',
            'rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl',
            'flex flex-col overflow-hidden select-text outline-none'
          )}
        >
          <form onSubmit={onSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="shrink-0 px-4 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-2">
              <Dialog.Title className="flex items-center gap-2 font-display text-sm font-semibold text-[var(--cc-text-primary)]">
                <MessageSquarePlus className="w-4 h-4 text-[var(--cc-accent)]" aria-hidden="true" />
                Capture Live Question
              </Dialog.Title>
              <Dialog.Close
                aria-label="Close live question modal"
                className="cc-btn-ghost cc-touch-target p-1.5 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </Dialog.Close>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto cc-overscroll-contain p-4 space-y-3">
              <div>
                <label htmlFor="cc-present-question" className="cc-eyebrow block mb-1.5">
                  Question
                </label>
                <input
                  id="cc-present-question"
                  ref={questionInputRef}
                  type="text"
                  value={questionText}
                  onChange={(e) => onChangeQuestionText(e.target.value)}
                  placeholder="Type reviewer question and save straight into Q&A…"
                  className="cc-input w-full px-3 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cc-present-askedby" className="cc-eyebrow block mb-1.5">
                    Asked By
                  </label>
                  <input
                    id="cc-present-askedby"
                    type="text"
                    value={askedBy}
                    onChange={(e) => onChangeAskedBy(e.target.value)}
                    placeholder="Reviewer name"
                    className="cc-input w-full px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="cc-present-anchor" className="cc-eyebrow block mb-1.5">
                    Anchor Context
                  </label>
                  <input
                    id="cc-present-anchor"
                    type="text"
                    value={customAnchorLabel}
                    onChange={(e) => onChangeCustomAnchorLabel(e.target.value)}
                    placeholder="Optional file/line or slide anchor"
                    className="cc-input w-full px-3 py-1.5 text-xs font-mono text-[var(--cc-text-primary)]"
                  />
                </div>
              </div>
            </div>

            <div className="shrink-0 px-4 pt-3 cc-safe-pb-3 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-[var(--cc-text-muted)]">
                Saves directly to document Q&amp;A
              </span>
              <div className="flex items-center gap-2 ml-auto">
                <Dialog.Close className="cc-btn-secondary cc-touch-pill px-3 py-1.5 text-xs">
                  Cancel
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={!questionText.trim()}
                  className="cc-btn-primary cc-touch-pill px-3.5 py-1.5 text-xs disabled:opacity-40"
                >
                  Save to Q&amp;A
                </button>
              </div>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
