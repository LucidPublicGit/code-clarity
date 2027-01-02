import { Sparkles } from 'lucide-react';
import { ScrollFadeRow } from '../ScrollAffordance';

export interface AIQuickActionsProps {
  isAuthorMode: boolean;
  collapsed?: boolean;
  id?: string;
  onScanProposals: () => void;
  onSendPrompt: (prompt: string) => void;
}

export function AIQuickActions({
  isAuthorMode,
  collapsed = false,
  id = 'ai-quick-actions',
  onScanProposals,
  onSendPrompt,
}: AIQuickActionsProps) {
  if (collapsed) return null;

  return (
    <div id={id} role="group" aria-label="Quick prompts" className="cc-animate-fade shrink-0">
      <ScrollFadeRow
        className="border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]"
        scrollerClassName="px-3 py-2 flex items-center gap-1.5"
        fadeFrom="from-[var(--cc-bg-shell)]"
        depsKey={String(isAuthorMode)}
      >
        {isAuthorMode && (
          <button
            type="button"
            onClick={onScanProposals}
            className="cc-btn-ai cc-touch-pill shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 text-xs"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            Propose Concepts
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            onSendPrompt(
              'List the top 3 subtle bugs or edge cases a senior reviewer should double-check in this change.'
            )
          }
          className="cc-touch-pill shrink-0 px-2.5 py-1 rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-xs font-medium text-[var(--cc-text-secondary)] hover:border-[var(--cc-violet-border)] hover:bg-[var(--cc-violet-soft)] hover:text-[var(--cc-violet)] transition-colors motion-reduce:transition-none"
        >
          Find edge cases
        </button>
        <button
          type="button"
          onClick={() =>
            onSendPrompt(
              'Explain this change simply, like I am a teammate who has never worked in this part of the codebase.'
            )
          }
          className="cc-touch-pill shrink-0 px-2.5 py-1 rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-xs font-medium text-[var(--cc-text-secondary)] hover:border-[var(--cc-violet-border)] hover:bg-[var(--cc-violet-soft)] hover:text-[var(--cc-violet)] transition-colors motion-reduce:transition-none"
        >
          Plain-English summary
        </button>
      </ScrollFadeRow>
    </div>
  );
}
