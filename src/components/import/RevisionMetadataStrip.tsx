import type { QAItem } from '@shared/schema';

interface RevisionMetadataStripProps {
  roundLabel: string;
  revisionSummary: string;
  openQaItems: QAItem[];
  resolvedQaIds: string[];
  onChangeRoundLabel: (val: string) => void;
  onChangeRevisionSummary: (val: string) => void;
  onToggleResolvedQa: (qaId: string) => void;
}

export function RevisionMetadataStrip({
  roundLabel,
  revisionSummary,
  openQaItems,
  resolvedQaIds,
  onChangeRoundLabel,
  onChangeRevisionSummary,
  onToggleResolvedQa,
}: RevisionMetadataStripProps) {
  return (
    <div className="px-5 py-3.5 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] space-y-2.5 text-xs">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <label htmlFor="cc-imp-round-label" className="text-xs text-[var(--cc-text-muted)] block">
            Revision Round Label
          </label>
          <input
            id="cc-imp-round-label"
            type="text"
            value={roundLabel}
            onChange={(e) => onChangeRoundLabel(e.target.value)}
            className="cc-input w-full px-2.5 py-1.5"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="cc-imp-rev-summary" className="text-xs text-[var(--cc-text-muted)] block">
            Summary of Changes Since Last Round
          </label>
          <input
            id="cc-imp-rev-summary"
            type="text"
            placeholder="e.g. Addressed review comments on error handling"
            value={revisionSummary}
            onChange={(e) => onChangeRevisionSummary(e.target.value)}
            className="cc-input w-full px-2.5 py-1.5"
          />
        </div>
      </div>
      {openQaItems.length > 0 && (
        <div className="space-y-1.5">
          <span className="text-xs text-[var(--cc-text-muted)] block">
            Mark Q&amp;A items resolved by this revision:
          </span>
          <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto cc-scroll-thin">
            {openQaItems.map((q) => {
              const checked = resolvedQaIds.includes(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onToggleResolvedQa(q.id)}
                  className={`text-xs px-2 py-0.5 rounded-md border transition-colors max-w-xs truncate ${
                    checked
                      ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                      : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
                  }`}
                >
                  {checked ? '✓ ' : '+ '}
                  {q.question}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
