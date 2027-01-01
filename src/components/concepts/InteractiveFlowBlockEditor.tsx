import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { LearningBlock } from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import type { StableKeyManager } from './conceptHelpers';

type InteractiveFlowBlock = Extract<LearningBlock, { type: 'interactive-flow' }>;

interface InteractiveFlowBlockEditorProps {
  block: InteractiveFlowBlock;
  blockIndex: number;
  blockKey: string;
  keyManager: StableKeyManager;
  onUpdate: (next: InteractiveFlowBlock) => void;
}

export function InteractiveFlowBlockEditor({
  block,
  blockIndex,
  blockKey,
  keyManager,
  onUpdate,
}: InteractiveFlowBlockEditorProps) {
  const laneListId = `${blockKey}:lanes`;
  const laneKeys = keyManager.getStableKeys(laneListId, block.lanes.length, 'lane');

  return (
    <div className="space-y-3">
      <input
        type="text"
        aria-label={`Block ${blockIndex + 1} interactive flow caption`}
        value={block.caption ?? ''}
        onChange={(e) =>
          onUpdate({
            ...block,
            caption: e.target.value || undefined,
          })
        }
        placeholder="Caption (optional)"
        className="cc-input w-full px-2.5 py-1"
      />

      {/* Lanes editor */}
      <div className="space-y-1.5 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="cc-eyebrow">Lanes ({block.lanes.length})</span>
          <button
            type="button"
            onClick={() => {
              keyManager.appendStableKey(laneListId, 'lane');
              onUpdate({
                ...block,
                lanes: [...block.lanes, `Lane ${block.lanes.length + 1}`],
              });
            }}
            className="cc-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
          >
            <Plus className="w-3 h-3" />
            Add Lane
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {block.lanes.map((lane, lIdx) => (
            <div key={laneKeys[lIdx]} className="flex items-center gap-1.5">
              <input
                type="text"
                aria-label={`Block ${blockIndex + 1} lane ${lIdx + 1} name`}
                value={lane}
                onChange={(e) =>
                  onUpdate({
                    ...block,
                    lanes: block.lanes.map((existing, j) =>
                      j === lIdx ? e.target.value : existing
                    ),
                  })
                }
                placeholder={`Lane ${lIdx + 1}`}
                className="cc-input flex-1 px-2 py-1"
              />
              <button
                type="button"
                disabled={block.lanes.length <= 1}
                onClick={() => {
                  if (block.lanes.length <= 1) return;
                  keyManager.removeStableKey(laneListId, lIdx);
                  const nextLanes = block.lanes.filter((_, j) => j !== lIdx);
                  const nextStages = block.stages.map((st) => ({
                    ...st,
                    laneIndex:
                      st.laneIndex > lIdx
                        ? st.laneIndex - 1
                        : Math.min(st.laneIndex, nextLanes.length - 1),
                  }));
                  onUpdate({
                    ...block,
                    lanes: nextLanes,
                    stages: nextStages,
                  });
                }}
                aria-label={`Remove lane ${lIdx + 1}`}
                className="cc-touch-target p-1.5 rounded-lg border border-[var(--cc-danger-border)] text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)] disabled:opacity-35 inline-flex items-center justify-center"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Stages editor */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="cc-eyebrow">Stages ({block.stages.length})</span>
          <button
            type="button"
            onClick={() => {
              const newStage = {
                id: createUniqueId('stage'),
                label: `Stage ${block.stages.length + 1}`,
                laneIndex: 0,
                summary: '',
                stateBadge: undefined,
                highlight: 'normal' as const,
              };
              onUpdate({
                ...block,
                stages: [...block.stages, newStage],
              });
            }}
            className="cc-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
          >
            <Plus className="w-3 h-3" />
            Add Stage
          </button>
        </div>

        {block.stages.map((st, sIdx) => (
          <div
            key={st.id}
            className="space-y-1.5 bg-[var(--cc-bg-surface)] p-2.5 rounded-lg border border-[var(--cc-border-subtle)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-[var(--cc-text-muted)]">
                Stage {sIdx + 1}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={sIdx === 0}
                  onClick={() => {
                    if (sIdx === 0) return;
                    const nextStages = [...block.stages];
                    [nextStages[sIdx], nextStages[sIdx - 1]] = [
                      nextStages[sIdx - 1],
                      nextStages[sIdx],
                    ];
                    onUpdate({ ...block, stages: nextStages });
                  }}
                  aria-label={`Move stage ${sIdx + 1} up`}
                  className="cc-btn-secondary p-1 disabled:opacity-35 inline-flex items-center justify-center"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={sIdx === block.stages.length - 1}
                  onClick={() => {
                    if (sIdx >= block.stages.length - 1) return;
                    const nextStages = [...block.stages];
                    [nextStages[sIdx], nextStages[sIdx + 1]] = [
                      nextStages[sIdx + 1],
                      nextStages[sIdx],
                    ];
                    onUpdate({ ...block, stages: nextStages });
                  }}
                  aria-label={`Move stage ${sIdx + 1} down`}
                  className="cc-btn-secondary p-1 disabled:opacity-35 inline-flex items-center justify-center"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={block.stages.length <= 1}
                  onClick={() => {
                    if (block.stages.length <= 1) return;
                    onUpdate({
                      ...block,
                      stages: block.stages.filter((_, j) => j !== sIdx),
                    });
                  }}
                  aria-label={`Remove stage ${sIdx + 1}`}
                  className="p-1 rounded-lg border border-[var(--cc-danger-border)] text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)] disabled:opacity-35 inline-flex items-center justify-center"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              <input
                type="text"
                aria-label={`Stage ${sIdx + 1} label`}
                value={st.label}
                onChange={(e) =>
                  onUpdate({
                    ...block,
                    stages: block.stages.map((x, j) =>
                      j === sIdx ? { ...x, label: e.target.value } : x
                    ),
                  })
                }
                placeholder="Stage label"
                className="cc-input px-2 py-1"
              />
              <select
                aria-label={`Stage ${sIdx + 1} lane`}
                value={Math.min(st.laneIndex, Math.max(0, block.lanes.length - 1))}
                onChange={(e) =>
                  onUpdate({
                    ...block,
                    stages: block.stages.map((x, j) =>
                      j === sIdx ? { ...x, laneIndex: Number(e.target.value) } : x
                    ),
                  })
                }
                className="cc-input px-2 py-1"
              >
                {block.lanes.map((laneName, laneIdx) => (
                  <option key={laneKeys[laneIdx]} value={laneIdx}>
                    Lane: {laneName || `#${laneIdx + 1}`}
                  </option>
                ))}
              </select>
              <select
                aria-label={`Stage ${sIdx + 1} highlight tone`}
                value={st.highlight ?? 'normal'}
                onChange={(e) =>
                  onUpdate({
                    ...block,
                    stages: block.stages.map((x, j) =>
                      j === sIdx
                        ? {
                            ...x,
                            highlight: e.target.value as 'normal' | 'warning' | 'success',
                          }
                        : x
                    ),
                  })
                }
                className="cc-input px-2 py-1"
              >
                <option value="normal">Highlight: Normal</option>
                <option value="warning">Highlight: Warning</option>
                <option value="success">Highlight: Success</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <input
                type="text"
                aria-label={`Stage ${sIdx + 1} state badge`}
                value={st.stateBadge ?? ''}
                onChange={(e) =>
                  onUpdate({
                    ...block,
                    stages: block.stages.map((x, j) =>
                      j === sIdx ? { ...x, stateBadge: e.target.value || undefined } : x
                    ),
                  })
                }
                placeholder="State badge (optional)"
                className="cc-input px-2 py-1 font-mono"
              />
              <input
                type="text"
                aria-label={`Stage ${sIdx + 1} transition label`}
                value={st.transitionLabel ?? ''}
                onChange={(e) =>
                  onUpdate({
                    ...block,
                    stages: block.stages.map((x, j) =>
                      j === sIdx ? { ...x, transitionLabel: e.target.value || undefined } : x
                    ),
                  })
                }
                placeholder="Transition label (e.g. ServerMove RPC)"
                className="cc-input px-2 py-1 font-mono"
              />
            </div>

            <input
              type="text"
              aria-label={`Stage ${sIdx + 1} summary`}
              value={st.summary}
              onChange={(e) =>
                onUpdate({
                  ...block,
                  stages: block.stages.map((x, j) =>
                    j === sIdx ? { ...x, summary: e.target.value } : x
                  ),
                })
              }
              placeholder="Stage summary"
              className="cc-input w-full px-2 py-1"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
