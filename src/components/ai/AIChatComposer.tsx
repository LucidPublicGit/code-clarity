import { useEffect, useRef, type RefObject } from 'react';
import { Send, Square } from 'lucide-react';

const MAX_COMPOSER_HEIGHT_PX = 144;

interface AIChatComposerProps {
  input: string;
  contextLabel?: string;
  busy: boolean;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  onChangeInput: (val: string) => void;
  onClearContext: () => void;
  onSubmit: () => void;
  onStop: () => void;
}

export function AIChatComposer({
  input,
  contextLabel,
  busy,
  textareaRef,
  onChangeInput,
  onClearContext,
  onSubmit,
  onStop,
}: AIChatComposerProps) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const activeRef = textareaRef ?? internalRef;

  // Auto-grow textarea height smoothly up to ~6 rows and reset cleanly when cleared/submitted
  useEffect(() => {
    const el = activeRef.current;
    if (!el) return;
    if (!input) {
      el.style.height = '';
      return;
    }
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, MAX_COMPOSER_HEIGHT_PX);
    el.style.height = nextHeight > 0 ? `${nextHeight}px` : '';
  }, [input, activeRef]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="shrink-0 px-3 pt-3 cc-safe-pb-3 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] space-y-2"
    >
      {contextLabel && (
        <div className="flex items-center justify-between text-xs font-mono px-2.5 py-1 rounded-lg bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)]">
          <span className="truncate">Anchored: {contextLabel}</span>
          <button
            type="button"
            onClick={onClearContext}
            aria-label="Clear anchored context"
            className="cc-touch-target text-[var(--cc-signal)] hover:text-[var(--cc-text-primary)] ml-2 px-1.5 inline-flex items-center justify-center"
          >
            ×
          </button>
        </div>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={activeRef}
          rows={2}
          aria-label="Ask AI prompt"
          value={input}
          onChange={(e) => onChangeInput(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              e.keyCode !== 229
            ) {
              e.preventDefault();
              onSubmit();
            }
          }}
          placeholder="Ask about code lines, concepts, edge cases, or request a diagram…"
          className="cc-input flex-1 px-3 py-2 text-[13px] leading-relaxed resize-none max-h-36 overflow-y-auto"
        />
        {busy ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop generating"
            title="Stop generating"
            className="cc-touch-target px-2.5 py-2.5 rounded-lg border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)] hover:opacity-90 transition-opacity inline-flex items-center gap-1.5 text-xs font-medium shrink-0"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Send message to AI"
            title="Send (Enter)"
            className="cc-btn-primary cc-touch-target p-2.5 disabled:opacity-40 inline-flex items-center justify-center"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </div>
    </form>
  );
}
