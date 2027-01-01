import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import type { LearningBlock } from '@shared/schema';
import { BAR_TONES, roundClean, type BarTone, type StableKeyManager } from './conceptHelpers';
import { NumericDraftInput } from './NumericDraftInput';

type BarChartBlock = Extract<LearningBlock, { type: 'bar-chart' }>;

interface BarChartBlockEditorProps {
  block: BarChartBlock;
  blockIndex: number;
  blockKey: string;
  keyManager: StableKeyManager;
  segmentSectionOverrides: Record<string, boolean>;
  onSetSegmentSectionOpen: (itemKey: string, open: boolean) => void;
  onUpdate: (next: BarChartBlock) => void;
}

export function BarChartBlockEditor({
  block,
  blockIndex,
  blockKey,
  keyManager,
  segmentSectionOverrides,
  onSetSegmentSectionOpen,
  onUpdate,
}: BarChartBlockEditorProps) {
  const itemListId = `${blockKey}:bar-items`;
  const itemKeys = keyManager.getStableKeys(itemListId, block.items.length, 'bar-item');

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
        <input
          type="text"
          aria-label={`Block ${blockIndex + 1} chart subtitle`}
          value={block.subtitle ?? ''}
          onChange={(e) =>
            onUpdate({
              ...block,
              subtitle: e.target.value || undefined,
            })
          }
          placeholder="Subtitle (optional)"
          className="cc-input sm:col-span-2 px-2.5 py-1"
        />
        <input
          type="text"
          aria-label={`Block ${blockIndex + 1} chart unit`}
          value={block.unit}
          onChange={(e) => onUpdate({ ...block, unit: e.target.value })}
          placeholder="Unit (e.g. bits, ms)"
          className="cc-input px-2.5 py-1 font-mono"
        />
      </div>

      {/* Optional Chart Metadata Controls */}
      <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
        <div className="sm:col-span-3 space-y-0.5">
          <label
            htmlFor={`${blockKey}-baseline`}
            className="block text-[10px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]"
          >
            Baseline Item
          </label>
          <select
            id={`${blockKey}-baseline`}
            value={block.baselineIndex !== undefined ? String(block.baselineIndex) : ''}
            onChange={(e) =>
              onUpdate({
                ...block,
                baselineIndex: e.target.value === '' ? undefined : Number(e.target.value),
              })
            }
            className="cc-input w-full px-2 py-1"
          >
            <option value="">None</option>
            {block.items.map((it, itemIdx) => (
              <option key={itemKeys[itemIdx]} value={itemIdx}>
                #{itemIdx + 1}: {it.label || `Item ${itemIdx + 1}`}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-3 space-y-0.5">
          <label
            htmlFor={`${blockKey}-direction`}
            className="block text-[10px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]"
          >
            Direction
          </label>
          <select
            id={`${blockKey}-direction`}
            value={block.higherIsBetter ? 'higher' : 'lower'}
            onChange={(e) =>
              onUpdate({
                ...block,
                higherIsBetter: e.target.value === 'higher',
              })
            }
            className="cc-input w-full px-2 py-1"
          >
            <option value="lower">Lower is better</option>
            <option value="higher">Higher is better</option>
          </select>
        </div>

        <div className="sm:col-span-2 space-y-0.5">
          <label
            htmlFor={`${blockKey}-target-val`}
            className="block text-[10px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]"
          >
            Target Value
          </label>
          <NumericDraftInput
            id={`${blockKey}-target-val`}
            allowUndefined
            value={block.targetValue}
            onCommit={(nextVal) => onUpdate({ ...block, targetValue: nextVal })}
            placeholder="e.g. 16"
            className="cc-input w-full px-2 py-1 font-mono"
          />
        </div>

        <div className="sm:col-span-2 space-y-0.5">
          <label
            htmlFor={`${blockKey}-target-label`}
            className="block text-[10px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]"
          >
            Target Label
          </label>
          <input
            id={`${blockKey}-target-label`}
            type="text"
            value={block.targetLabel ?? ''}
            onChange={(e) =>
              onUpdate({
                ...block,
                targetLabel: e.target.value || undefined,
              })
            }
            placeholder="Budget"
            className="cc-input w-full px-2 py-1"
          />
        </div>

        <div className="sm:col-span-2 flex items-center sm:justify-end pt-3 sm:pt-4">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--cc-text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={
                block.showDelta === true ||
                (block.showDelta !== false && block.baselineIndex !== undefined)
              }
              onChange={(e) => {
                const checked = e.target.checked;
                onUpdate({
                  ...block,
                  showDelta: checked,
                  baselineIndex:
                    checked && block.items.length >= 3 && block.baselineIndex === undefined
                      ? 0
                      : block.baselineIndex,
                });
              }}
              className="rounded border-[var(--cc-border-default)] accent-[var(--cc-accent)]"
            />
            Show Δ Badge
          </label>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="cc-eyebrow">Items ({block.items.length})</span>
        <button
          type="button"
          onClick={() => {
            keyManager.appendStableKey(itemListId, 'bar-item');
            onUpdate({
              ...block,
              items: [
                ...block.items,
                {
                  label: `Metric ${block.items.length + 1}`,
                  value: 10,
                  detail: undefined,
                  tone: 'sky',
                },
              ],
            });
          }}
          className="cc-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
        >
          <Plus className="w-3 h-3" />
          Add Item
        </button>
      </div>

      {block.items.map((item, iIdx) => {
        const moveBarItem = (delta: -1 | 1) => {
          const targetIdx = iIdx + delta;
          if (targetIdx < 0 || targetIdx >= block.items.length) return;
          keyManager.swapStableKeys(itemListId, iIdx, targetIdx);
          const nextItems = [...block.items];
          [nextItems[iIdx], nextItems[targetIdx]] = [nextItems[targetIdx], nextItems[iIdx]];
          let nextBaseline = block.baselineIndex;
          if (nextBaseline === iIdx) {
            nextBaseline = targetIdx;
          } else if (nextBaseline === targetIdx) {
            nextBaseline = iIdx;
          }
          onUpdate({
            ...block,
            baselineIndex: nextBaseline,
            items: nextItems,
          });
        };

        const itemKey = itemKeys[iIdx];
        const segments = item.segments ?? [];
        const segListId = `${itemKey}:segments`;
        const segKeys = keyManager.getStableKeys(segListId, segments.length, 'bar-seg');
        const isSegmentsOpen = segmentSectionOverrides[itemKey] ?? segments.length > 0;
        const segmentSum = roundClean(
          segments.reduce(
            (acc, seg) => acc + (Number.isFinite(seg.value) ? seg.value : 0),
            0
          )
        );
        const totalMatchesSegments = Math.abs(item.value - segmentSum) < 1e-6;

        const addSegment = () => {
          keyManager.appendStableKey(segListId, 'bar-seg');
          const lastTone =
            segments.length > 0
              ? segments[segments.length - 1].tone ?? item.tone ?? 'sky'
              : null;
          const nextTone: BarTone = lastTone
            ? BAR_TONES[(BAR_TONES.indexOf(lastTone) + 1) % BAR_TONES.length]
            : item.tone ?? 'sky';
          const defaultValue =
            segments.length === 0
              ? item.value > 0
                ? item.value
                : 1
              : (() => {
                  const remaining = roundClean(item.value - segmentSum);
                  return remaining > 0 ? remaining : 1;
                })();

          onSetSegmentSectionOpen(itemKey, true);
          onUpdate({
            ...block,
            items: block.items.map((x, j) =>
              j === iIdx
                ? {
                    ...x,
                    segments: [
                      ...segments,
                      {
                        label: `Segment ${segments.length + 1}`,
                        value: defaultValue,
                        tone: nextTone,
                      },
                    ],
                  }
                : x
            ),
          });
        };

        return (
          <div
            key={itemKey}
            className="bg-[var(--cc-bg-surface)] p-2 rounded-lg border border-[var(--cc-border-subtle)] space-y-2"
          >
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
              <input
                type="text"
                aria-label={`Bar chart item ${iIdx + 1} label`}
                value={item.label}
                onChange={(e) =>
                  onUpdate({
                    ...block,
                    items: block.items.map((x, j) =>
                      j === iIdx ? { ...x, label: e.target.value } : x
                    ),
                  })
                }
                placeholder="Label"
                className="cc-input sm:col-span-3 px-2 py-1"
              />
              <NumericDraftInput
                aria-label={`Bar chart item ${iIdx + 1} value`}
                value={item.value}
                onCommit={(nextVal) => {
                  if (nextVal !== undefined) {
                    onUpdate({
                      ...block,
                      items: block.items.map((x, j) =>
                        j === iIdx ? { ...x, value: nextVal } : x
                      ),
                    });
                  }
                }}
                placeholder="Value"
                className="cc-input sm:col-span-2 px-2 py-1 font-mono"
              />
              <select
                aria-label={`Bar chart item ${iIdx + 1} tone`}
                value={item.tone ?? 'sky'}
                onChange={(e) =>
                  onUpdate({
                    ...block,
                    items: block.items.map((x, j) =>
                      j === iIdx ? { ...x, tone: e.target.value as BarTone } : x
                    ),
                  })
                }
                className="cc-input sm:col-span-2 px-2 py-1"
              >
                <option value="sky">Blue</option>
                <option value="emerald">Green</option>
                <option value="amber">Amber</option>
                <option value="rose">Red</option>
                <option value="violet">Violet</option>
              </select>
              <input
                type="text"
                aria-label={`Bar chart item ${iIdx + 1} detail`}
                value={item.detail ?? ''}
                onChange={(e) =>
                  onUpdate({
                    ...block,
                    items: block.items.map((x, j) =>
                      j === iIdx ? { ...x, detail: e.target.value || undefined } : x
                    ),
                  })
                }
                placeholder="Detail (optional)"
                className="cc-input sm:col-span-3 px-2 py-1"
              />
              <div className="sm:col-span-2 flex items-center justify-end gap-1">
                <button
                  type="button"
                  disabled={iIdx === 0}
                  onClick={() => moveBarItem(-1)}
                  aria-label={`Move bar chart item ${iIdx + 1} up`}
                  className="cc-btn-secondary p-1 disabled:opacity-35 inline-flex items-center justify-center"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={iIdx === block.items.length - 1}
                  onClick={() => moveBarItem(1)}
                  aria-label={`Move bar chart item ${iIdx + 1} down`}
                  className="cc-btn-secondary p-1 disabled:opacity-35 inline-flex items-center justify-center"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={block.items.length <= 1}
                  onClick={() => {
                    if (block.items.length <= 1) return;
                    keyManager.deleteKeyList(segListId);
                    keyManager.removeStableKey(itemListId, iIdx);
                    let nextBaseline = block.baselineIndex;
                    if (nextBaseline === iIdx) {
                      nextBaseline = undefined;
                    } else if (nextBaseline !== undefined && nextBaseline > iIdx) {
                      nextBaseline -= 1;
                    }
                    onUpdate({
                      ...block,
                      baselineIndex: nextBaseline,
                      items: block.items.filter((_, j) => j !== iIdx),
                    });
                  }}
                  aria-label={`Remove bar chart item ${iIdx + 1}`}
                  className="p-1 rounded-lg border border-[var(--cc-danger-border)] text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)] disabled:opacity-35 inline-flex items-center justify-center"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Collapsible Segments (Stacked Breakdown) editor */}
            <div className="border-t border-[var(--cc-border-subtle)] pt-2 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  aria-expanded={isSegmentsOpen}
                  onClick={() => onSetSegmentSectionOpen(itemKey, !isSegmentsOpen)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]"
                >
                  {isSegmentsOpen ? (
                    <ChevronDown className="w-3 h-3 text-[var(--cc-text-muted)]" />
                  ) : (
                    <ChevronRight className="w-3 h-3 text-[var(--cc-text-muted)]" />
                  )}
                  <span>Segments (Stacked Breakdown)</span>
                  {segments.length > 0 && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] tabular-nums">
                      {segments.length}
                    </span>
                  )}
                </button>
                <div className="flex flex-wrap items-center gap-1.5">
                  {segments.length > 0 && (
                    <>
                      <span
                        className={`text-[10px] font-mono tabular-nums ${
                          totalMatchesSegments
                            ? 'text-[var(--cc-text-muted)]'
                            : 'text-[var(--cc-signal)]'
                        }`}
                      >
                        Sum: {segmentSum} / {item.value}
                        {block.unit ? ` ${block.unit}` : ''}
                      </span>
                      <button
                        type="button"
                        disabled={totalMatchesSegments}
                        onClick={() =>
                          onUpdate({
                            ...block,
                            items: block.items.map((x, j) =>
                              j === iIdx ? { ...x, value: segmentSum } : x
                            ),
                          })
                        }
                        className="cc-btn-secondary px-1.5 py-0.5 text-[10px] font-mono disabled:opacity-40"
                      >
                        Sync total
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={addSegment}
                    aria-label={`Add segment to bar chart item ${iIdx + 1}`}
                    className="cc-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                  >
                    <Plus className="w-3 h-3" />
                    Add Segment
                  </button>
                </div>
              </div>

              {isSegmentsOpen && (
                <div className="space-y-1.5 pl-3 border-l border-[var(--cc-border-subtle)]">
                  {segments.length === 0 ? (
                    <p className="text-[11px] text-[var(--cc-text-muted)]">
                      No stacked segments yet. Add segments to show a color-coded breakdown inside
                      this bar.
                    </p>
                  ) : (
                    segments.map((seg, sIdx) => (
                      <div
                        key={segKeys[sIdx]}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center"
                      >
                        <input
                          type="text"
                          aria-label={`Bar chart item ${iIdx + 1} segment ${sIdx + 1} label`}
                          value={seg.label}
                          onChange={(e) =>
                            onUpdate({
                              ...block,
                              items: block.items.map((x, j) =>
                                j === iIdx
                                  ? {
                                      ...x,
                                      segments: segments.map((s, k) =>
                                        k === sIdx ? { ...s, label: e.target.value } : s
                                      ),
                                    }
                                  : x
                              ),
                            })
                          }
                          placeholder="Segment label"
                          className="cc-input sm:col-span-5 px-2 py-1"
                        />
                        <NumericDraftInput
                          aria-label={`Bar chart item ${iIdx + 1} segment ${sIdx + 1} value`}
                          value={seg.value}
                          onCommit={(nextVal) => {
                            if (nextVal === undefined) return;
                            const nextSegments = segments.map((s, k) =>
                              k === sIdx ? { ...s, value: nextVal } : s
                            );
                            const nextSum = roundClean(
                              nextSegments.reduce(
                                (acc, s) => acc + (Number.isFinite(s.value) ? s.value : 0),
                                0
                              )
                            );
                            onUpdate({
                              ...block,
                              items: block.items.map((x, j) =>
                                j === iIdx
                                  ? {
                                      ...x,
                                      value: totalMatchesSegments ? nextSum : x.value,
                                      segments: nextSegments,
                                    }
                                  : x
                              ),
                            });
                          }}
                          placeholder="Value"
                          className="cc-input sm:col-span-3 px-2 py-1 font-mono"
                        />
                        <select
                          aria-label={`Bar chart item ${iIdx + 1} segment ${sIdx + 1} tone`}
                          value={seg.tone ?? item.tone ?? 'sky'}
                          onChange={(e) =>
                            onUpdate({
                              ...block,
                              items: block.items.map((x, j) =>
                                j === iIdx
                                  ? {
                                      ...x,
                                      segments: segments.map((s, k) =>
                                        k === sIdx
                                          ? { ...s, tone: e.target.value as BarTone }
                                          : s
                                      ),
                                    }
                                  : x
                              ),
                            })
                          }
                          className="cc-input sm:col-span-3 px-2 py-1"
                        >
                          <option value="sky">Blue</option>
                          <option value="emerald">Green</option>
                          <option value="amber">Amber</option>
                          <option value="rose">Red</option>
                          <option value="violet">Violet</option>
                        </select>
                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              keyManager.removeStableKey(segListId, sIdx);
                              const nextSegments = segments.filter((_, k) => k !== sIdx);
                              onUpdate({
                                ...block,
                                items: block.items.map((x, j) =>
                                  j === iIdx
                                    ? {
                                        ...x,
                                        segments:
                                          nextSegments.length > 0 ? nextSegments : undefined,
                                      }
                                    : x
                                ),
                              });
                            }}
                            aria-label={`Remove bar chart item ${iIdx + 1} segment ${sIdx + 1}`}
                            className="p-1 rounded-lg border border-[var(--cc-danger-border)] text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)] inline-flex items-center justify-center"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
