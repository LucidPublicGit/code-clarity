import { Plus, Trash2 } from 'lucide-react';
import type { LearningBlock } from '@shared/schema';
import type { StableKeyManager } from './conceptHelpers';

type ComparisonBlock = Extract<LearningBlock, { type: 'comparison' }>;
type ComparisonTone = 'neutral' | 'accent' | 'positive' | 'danger';

interface ComparisonBlockEditorProps {
  block: ComparisonBlock;
  blockIndex: number;
  blockKey: string;
  keyManager: StableKeyManager;
  onUpdate: (next: ComparisonBlock) => void;
}

export function ComparisonBlockEditor({
  block,
  blockIndex,
  blockKey,
  keyManager,
  onUpdate,
}: ComparisonBlockEditorProps) {
  const rowListId = `${blockKey}:cmp-rows`;
  const rowKeys = keyManager.getStableKeys(rowListId, block.rows.length, 'cmp-row');

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            aria-label={`Block ${blockIndex + 1} left column label`}
            value={block.leftLabel}
            onChange={(e) => onUpdate({ ...block, leftLabel: e.target.value })}
            placeholder="Left column label"
            className="cc-input flex-1 px-2 py-1 text-[var(--cc-text-primary)]"
          />
          <select
            aria-label={`Block ${blockIndex + 1} left column tone`}
            value={block.leftTone ?? 'neutral'}
            onChange={(e) =>
              onUpdate({
                ...block,
                leftTone: e.target.value as ComparisonTone,
              })
            }
            className="cc-input px-2 py-1 shrink-0"
          >
            <option value="neutral">Left: Neutral</option>
            <option value="accent">Left: Accent</option>
            <option value="positive">Left: Positive</option>
            <option value="danger">Left: Danger</option>
          </select>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            aria-label={`Block ${blockIndex + 1} right column label`}
            value={block.rightLabel}
            onChange={(e) => onUpdate({ ...block, rightLabel: e.target.value })}
            placeholder="Right column label"
            className="cc-input flex-1 px-2 py-1 text-[var(--cc-text-primary)]"
          />
          <select
            aria-label={`Block ${blockIndex + 1} right column tone`}
            value={block.rightTone ?? 'accent'}
            onChange={(e) =>
              onUpdate({
                ...block,
                rightTone: e.target.value as ComparisonTone,
              })
            }
            className="cc-input px-2 py-1 shrink-0"
          >
            <option value="neutral">Right: Neutral</option>
            <option value="accent">Right: Accent</option>
            <option value="positive">Right: Positive</option>
            <option value="danger">Right: Danger</option>
          </select>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="cc-eyebrow">Rows ({block.rows.length})</span>
        <button
          type="button"
          onClick={() => {
            keyManager.appendStableKey(rowListId, 'cmp-row');
            onUpdate({
              ...block,
              rows: [...block.rows, { aspect: 'Dimension', left: '', right: '' }],
            });
          }}
          className="cc-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
        >
          <Plus className="w-3 h-3" />
          Add Row
        </button>
      </div>

      {block.rows.map((row, rIdx) => (
        <div
          key={rowKeys[rIdx]}
          className="grid grid-cols-1 sm:grid-cols-10 gap-1.5 items-center bg-[var(--cc-bg-surface)] p-2 rounded-lg border border-[var(--cc-border-subtle)]"
        >
          <input
            type="text"
            aria-label={`Comparison row ${rIdx + 1} aspect`}
            value={row.aspect}
            onChange={(e) =>
              onUpdate({
                ...block,
                rows: block.rows.map((x, j) =>
                  j === rIdx ? { ...x, aspect: e.target.value } : x
                ),
              })
            }
            placeholder="Dimension / Aspect"
            className="cc-input sm:col-span-3 px-2 py-1"
          />
          <input
            type="text"
            aria-label={`Comparison row ${rIdx + 1} left value`}
            value={row.left}
            onChange={(e) =>
              onUpdate({
                ...block,
                rows: block.rows.map((x, j) =>
                  j === rIdx ? { ...x, left: e.target.value } : x
                ),
              })
            }
            placeholder={block.leftLabel || 'Left value'}
            className="cc-input sm:col-span-3 px-2 py-1"
          />
          <input
            type="text"
            aria-label={`Comparison row ${rIdx + 1} right value`}
            value={row.right}
            onChange={(e) =>
              onUpdate({
                ...block,
                rows: block.rows.map((x, j) =>
                  j === rIdx ? { ...x, right: e.target.value } : x
                ),
              })
            }
            placeholder={block.rightLabel || 'Right value'}
            className="cc-input sm:col-span-3 px-2 py-1"
          />
          <button
            type="button"
            disabled={block.rows.length <= 1}
            onClick={() => {
              if (block.rows.length <= 1) return;
              keyManager.removeStableKey(rowListId, rIdx);
              onUpdate({
                ...block,
                rows: block.rows.filter((_, j) => j !== rIdx),
              });
            }}
            aria-label={`Remove comparison row ${rIdx + 1}`}
            className="sm:col-span-1 cc-touch-target p-1.5 rounded-lg border border-[var(--cc-danger-border)] text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)] disabled:opacity-35 inline-flex items-center justify-center"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      ))}
    </div>
  );
}
