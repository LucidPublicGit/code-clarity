import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  Pencil,
  Plus,
  X,
} from 'lucide-react';
import type { CodeFile, LearningBlock } from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import { sanitizeImageSrc } from '@shared/jsonUtils';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { LearningBlockList } from '../LearningBlocks';
import {
  createDefaultLearningBlock,
  LearningBlockFieldsEditor,
} from '../concepts/LearningBlockFieldsEditor';
import { useStableKeyManager } from '../concepts/conceptHelpers';

type AuthorableBlockKind = LearningBlock['type'];

export const BLOCK_TYPE_LABELS: Record<LearningBlock['type'], string> = {
  callout: 'Callout / Check',
  'code-example': 'Code Snippet',
  mermaid: 'Mermaid Diagram',
  comparison: 'Comparison',
  'mental-model': 'Mental Model',
  'interactive-flow': 'Interactive Flow',
  'bar-chart': 'Bar Chart',
  image: 'Image',
};

export function cloneLearningBlocks(blocks: LearningBlock[]): LearningBlock[] {
  if (typeof structuredClone === 'function') {
    return structuredClone(blocks);
  }
  return JSON.parse(JSON.stringify(blocks)) as LearningBlock[];
}

export function sanitizeAnswerBlocks(blocks: LearningBlock[]): LearningBlock[] | undefined {
  if (blocks.length === 0) return undefined;

  const cleaned: LearningBlock[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case 'callout': {
        const title = block.title.trim() || 'Callout';
        const body = block.body.trim();
        const isCheck = block.variant === 'check';
        const answer = block.answer?.trim();
        const hint = isCheck ? block.hint?.trim() : undefined;
        const cleanedOptions = isCheck
          ? block.options
              ?.map((opt) => ({
                ...opt,
                label: opt.label.trim(),
                ...(opt.explanation?.trim()
                  ? { explanation: opt.explanation.trim() }
                  : { explanation: undefined }),
              }))
              .filter((opt) => opt.label.length > 0)
          : undefined;
        const cleanedPinpoint =
          isCheck &&
          block.checkKind === 'code-pinpoint' &&
          block.pinpoint &&
          block.pinpoint.targetLines.length > 0
            ? {
                ...(block.pinpoint.fileId?.trim() ? { fileId: block.pinpoint.fileId.trim() } : {}),
                targetLines: block.pinpoint.targetLines.filter(
                  (ln) => Number.isInteger(ln) && ln >= 1
                ),
                ...(typeof block.pinpoint.tolerance === 'number' &&
                Number.isInteger(block.pinpoint.tolerance) &&
                block.pinpoint.tolerance >= 0
                  ? { tolerance: block.pinpoint.tolerance }
                  : {}),
              }
            : undefined;
        const validPinpoint =
          cleanedPinpoint && cleanedPinpoint.targetLines.length > 0 ? cleanedPinpoint : undefined;
        if (!body && !answer && !(cleanedOptions && cleanedOptions.length > 0) && !validPinpoint) {
          continue;
        }
        const {
          answer: _oldAnswer,
          hint: _oldHint,
          options: _oldOptions,
          checkKind: _oldCheckKind,
          pinpoint: _oldPinpoint,
          ...rest
        } = block;
        cleaned.push({
          ...rest,
          title,
          body: body || title,
          ...(isCheck && block.checkKind ? { checkKind: block.checkKind } : {}),
          ...(answer ? { answer } : {}),
          ...(hint ? { hint } : {}),
          ...(cleanedOptions && cleanedOptions.length > 0 ? { options: cleanedOptions } : {}),
          ...(validPinpoint ? { pinpoint: validPinpoint } : {}),
        });
        break;
      }
      case 'code-example': {
        const title = block.title.trim() || 'Code Snippet';
        const language = block.language.trim() || 'text';
        const caption = block.caption?.trim();
        const lineCount = block.code.length > 0 ? block.code.split(/\r?\n/).length : 0;
        const highlightLines =
          block.highlightLines && lineCount > 0
            ? block.highlightLines.filter((ln) => ln >= 1 && ln <= lineCount)
            : [];
        const callouts =
          block.callouts && lineCount > 0
            ? block.callouts
                .map((c) => ({ ...c, text: c.text.trim() }))
                .filter((c) => c.text.length > 0 && c.line >= 1 && c.line <= lineCount)
            : [];
        const rawPinpoint = block.pinpointCheck;
        const cleanedPinpointTargets =
          rawPinpoint && lineCount > 0
            ? rawPinpoint.targetLines.filter((ln) => ln >= 1 && ln <= lineCount)
            : rawPinpoint?.targetLines ?? [];
        const cleanedPinpoint =
          rawPinpoint && rawPinpoint.prompt.trim().length > 0 && cleanedPinpointTargets.length > 0
            ? {
                prompt: rawPinpoint.prompt.trim(),
                targetLines: cleanedPinpointTargets,
                explanation: rawPinpoint.explanation.trim(),
                ...(rawPinpoint.hint?.trim() ? { hint: rawPinpoint.hint.trim() } : {}),
              }
            : undefined;
        const {
          caption: _oldCaption,
          highlightLines: _oldHighlightLines,
          callouts: _oldCallouts,
          pinpointCheck: _oldPinpointCheck,
          ...rest
        } = block;
        cleaned.push({
          ...rest,
          title,
          language,
          ...(caption ? { caption } : {}),
          ...(highlightLines.length > 0 ? { highlightLines } : {}),
          ...(callouts.length > 0 ? { callouts } : {}),
          ...(cleanedPinpoint ? { pinpointCheck: cleanedPinpoint } : {}),
        });
        break;
      }
      case 'mermaid': {
        const title = block.title.trim() || 'Flow Diagram';
        const chart = block.chart.trim();
        const caption = block.caption?.trim();
        if (!chart) continue;
        const { caption: _oldCaption, ...rest } = block;
        cleaned.push({
          ...rest,
          title,
          chart,
          ...(caption ? { caption } : {}),
        });
        break;
      }
      case 'comparison': {
        const title = block.title.trim() || 'Comparison';
        const leftLabel = block.leftLabel.trim() || 'Before';
        const rightLabel = block.rightLabel.trim() || 'After';
        const rows = block.rows
          .map((row) => ({
            aspect: row.aspect.trim(),
            left: row.left.trim(),
            right: row.right.trim(),
          }))
          .filter((row) => row.aspect || row.left || row.right)
          .map((row) => ({
            aspect: row.aspect || 'Aspect',
            left: row.left,
            right: row.right,
          }));
        if (rows.length === 0) continue;
        cleaned.push({
          ...block,
          title,
          leftLabel,
          rightLabel,
          rows,
        });
        break;
      }
      case 'mental-model': {
        const title = block.title.trim() || 'Mental Model';
        const rawAnalogy = block.analogy.trim();
        const rawExplanation = block.explanation.trim();
        const rawKeyInsight = block.keyInsight.trim();
        if (!rawAnalogy && !rawExplanation && !rawKeyInsight) continue;
        cleaned.push({
          type: 'mental-model',
          title,
          analogy: rawAnalogy || rawExplanation || rawKeyInsight,
          explanation: rawExplanation || rawAnalogy || rawKeyInsight,
          keyInsight: rawKeyInsight || rawAnalogy || rawExplanation,
        });
        break;
      }
      case 'interactive-flow': {
        const title = block.title.trim() || 'Interactive Flow';
        const caption = block.caption?.trim();
        const lanes = block.lanes.map((lane) => lane.trim()).filter(Boolean);
        if (lanes.length === 0) continue;
        const stages = block.stages
          .map((st, sIdx) => {
            const label = st.label.trim();
            const summary = st.summary.trim();
            const stateBadge = st.stateBadge?.trim();
            const transitionLabel = st.transitionLabel?.trim();
            const rawLane = Number.isFinite(st.laneIndex) ? Math.floor(st.laneIndex) : 0;
            const laneIndex = Math.min(Math.max(0, rawLane), lanes.length - 1);
            return {
              id: st.id.trim() || createUniqueId(`stage-${sIdx + 1}`),
              label,
              laneIndex,
              summary,
              ...(stateBadge ? { stateBadge } : {}),
              ...(transitionLabel ? { transitionLabel } : {}),
              ...(st.highlight ? { highlight: st.highlight } : {}),
            };
          })
          .filter((st) => st.label.length > 0 || st.summary.length > 0)
          .map((st, sIdx) => ({
            ...st,
            label: st.label || `Stage ${sIdx + 1}`,
            summary: st.summary || st.label || `Stage ${sIdx + 1}`,
          }));
        if (stages.length === 0) continue;
        cleaned.push({
          type: 'interactive-flow',
          title,
          ...(caption ? { caption } : {}),
          lanes,
          stages,
        });
        break;
      }
      case 'bar-chart': {
        const title = block.title.trim() || 'Bar Chart';
        const unit = block.unit.trim() || 'units';
        const subtitle = block.subtitle?.trim();
        const targetLabel = block.targetLabel?.trim();
        const items = block.items
          .map((item) => {
            const label = item.label.trim();
            const detail = item.detail?.trim();
            const cleanedSegments = item.segments
              ?.map((seg) => ({
                label: seg.label.trim(),
                value: Number.isFinite(seg.value) && seg.value >= 0 ? seg.value : 0,
                ...(seg.tone ? { tone: seg.tone } : {}),
              }))
              .filter((seg) => seg.label.length > 0);
            return {
              label,
              value: Number.isFinite(item.value) ? item.value : 0,
              ...(detail ? { detail } : {}),
              ...(item.tone ? { tone: item.tone } : {}),
              ...(cleanedSegments && cleanedSegments.length > 0
                ? { segments: cleanedSegments }
                : {}),
            };
          })
          .filter((item) => item.label.length > 0);
        if (items.length === 0) continue;
        const validBaseline =
          typeof block.baselineIndex === 'number' &&
          Number.isInteger(block.baselineIndex) &&
          block.baselineIndex >= 0 &&
          block.baselineIndex < items.length
            ? block.baselineIndex
            : undefined;
        cleaned.push({
          type: 'bar-chart',
          title,
          unit,
          ...(subtitle ? { subtitle } : {}),
          ...(typeof block.targetValue === 'number' && Number.isFinite(block.targetValue)
            ? { targetValue: block.targetValue }
            : {}),
          ...(targetLabel ? { targetLabel } : {}),
          ...(block.higherIsBetter !== undefined ? { higherIsBetter: block.higherIsBetter } : {}),
          ...(block.showDelta !== undefined ? { showDelta: block.showDelta } : {}),
          ...(validBaseline !== undefined ? { baselineIndex: validBaseline } : {}),
          items,
        });
        break;
      }
      case 'image': {
        const title = block.title.trim() || 'Image';
        const src = block.src.trim();
        const alt = block.alt.trim();
        const caption = block.caption?.trim();
        if (!src || sanitizeImageSrc(src) === null) continue;
        cleaned.push({
          type: 'image',
          title,
          src,
          alt: alt || title,
          ...(caption ? { caption } : {}),
        });
        break;
      }
    }
  }

  return cleaned.length > 0 ? cleaned : undefined;
}

export interface AnswerBlocksAuthoringSectionProps {
  scopeId: string;
  blocks: LearningBlock[];
  files: CodeFile[];
  defaultLanguage: string;
  isAuthorMode?: boolean;
  onChange: (nextBlocks: LearningBlock[]) => void;
}

export function AnswerBlocksAuthoringSection({
  scopeId,
  blocks,
  files,
  defaultLanguage,
  isAuthorMode = true,
  onChange,
}: AnswerBlocksAuthoringSectionProps) {
  const keyManager = useStableKeyManager();
  const [pickerExpanded, setPickerExpanded] = useState(blocks.length > 0);
  const [newBlockKind, setNewBlockKind] = useState<AuthorableBlockKind>('callout');
  const [previewBlockKeys, setPreviewBlockKeys] = useState<Set<string>>(() => new Set());
  const [segmentSectionOverrides, setSegmentSectionOverrides] = useState<Record<string, boolean>>(
    {}
  );

  useEffect(() => {
    setPickerExpanded(blocks.length > 0);
    setPreviewBlockKeys(new Set());
  }, [scopeId]);

  if (!isAuthorMode) {
    return null;
  }
  const listId = `qa-blocks:${scopeId}`;
  const blockKeys = keyManager.getStableKeys(listId, blocks.length, 'qablk');
  const isPickerOpen = pickerExpanded || blocks.length > 0;
  const pickerPanelId = `qa-visual-picker-${scopeId.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

  const toggleBlockPreview = (blockKey: string) => {
    setPreviewBlockKeys((prev) => {
      const next = new Set(prev);
      if (next.has(blockKey)) {
        next.delete(blockKey);
      } else {
        next.add(blockKey);
      }
      return next;
    });
  };

  const handleAdd = (kind: AuthorableBlockKind) => {
    setPickerExpanded(true);
    keyManager.appendStableKey(listId, 'qablk');
    onChange([...blocks, createDefaultLearningBlock(kind, defaultLanguage)]);
  };

  const handleUpdate = (idx: number, nextBlock: LearningBlock) => {
    onChange(blocks.map((blk, i) => (i === idx ? nextBlock : blk)));
  };

  const handleMove = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= blocks.length) return;
    keyManager.swapStableKeys(listId, idx, target);
    const next = [...blocks];
    [next[idx], next[target]] = [next[target], next[idx]];
    onChange(next);
  };

  const handleRemove = (idx: number) => {
    keyManager.removeStableKey(listId, idx);
    onChange(blocks.filter((_, i) => i !== idx));
  };

  return (
    <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]/60 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {blocks.length === 0 ? (
          <button
            type="button"
            aria-expanded={isPickerOpen}
            aria-controls={pickerPanelId}
            onClick={() => setPickerExpanded((v) => !v)}
            className="cc-touch-pill inline-flex items-center gap-1.5 text-xs font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] transition-colors"
          >
            {isPickerOpen ? (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
            )}
            + Attach Visual Block (optional)
          </button>
        ) : (
          <span className="cc-eyebrow text-[var(--cc-text-secondary)]">
            Attach Visual Block ({blocks.length})
          </span>
        )}
        {isPickerOpen && (
          <div id={pickerPanelId} className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Visual block type"
              value={newBlockKind}
              onChange={(e) => setNewBlockKind(e.target.value as AuthorableBlockKind)}
              className="cc-input px-2.5 py-1 text-xs"
            >
              <option value="callout">Callout / Check</option>
              <option value="code-example">Code Snippet</option>
              <option value="mermaid">Mermaid Diagram</option>
              <option value="comparison">Comparison</option>
              <option value="mental-model">Mental Model</option>
              <option value="interactive-flow">Interactive Flow</option>
              <option value="bar-chart">Bar Chart</option>
              <option value="image">Image</option>
            </select>
            <button
              type="button"
              onClick={() => handleAdd(newBlockKind)}
              className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Block
            </button>
          </div>
        )}
      </div>

      {blocks.length > 0 && (
        <div className="space-y-2.5">
          {blocks.map((block, idx) => {
            const blockKey = blockKeys[idx];
            const isPreviewing = previewBlockKeys.has(blockKey);
            return (
              <div
                key={blockKey}
                className="rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-2.5 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase text-[var(--cc-accent)]">
                    #{idx + 1} · {BLOCK_TYPE_LABELS[block.type]}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-pressed={isPreviewing}
                      onClick={() => toggleBlockPreview(blockKey)}
                      className={`cc-touch-pill min-h-[24px] inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors ${
                        isPreviewing
                          ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                          : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
                      }`}
                    >
                      {isPreviewing ? (
                        <>
                          <Pencil className="w-3 h-3" />
                          Edit
                        </>
                      ) : (
                        <>
                          <Eye className="w-3 h-3" />
                          Preview
                        </>
                      )}
                    </button>
                    {blocks.length > 1 && (
                      <>
                        <ClarityTooltip label="Move up">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMove(idx, -1)}
                            aria-label={`Move visual block ${idx + 1} up`}
                            className="min-w-6 min-h-6 inline-flex items-center justify-center rounded border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] disabled:opacity-35"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                        </ClarityTooltip>
                        <ClarityTooltip label="Move down">
                          <button
                            type="button"
                            disabled={idx === blocks.length - 1}
                            onClick={() => handleMove(idx, 1)}
                            aria-label={`Move visual block ${idx + 1} down`}
                            className="min-w-6 min-h-6 inline-flex items-center justify-center rounded border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] disabled:opacity-35"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </ClarityTooltip>
                      </>
                    )}
                    <ClarityTooltip label="Remove visual block">
                      <button
                        type="button"
                        onClick={() => handleRemove(idx)}
                        aria-label={`Remove visual block ${idx + 1}`}
                        className="min-w-6 min-h-6 inline-flex items-center justify-center rounded border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:border-[var(--cc-danger-border)] transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </ClarityTooltip>
                  </div>
                </div>

                {isPreviewing ? (
                  <div className="pt-1">
                    <LearningBlockList
                      blocks={[block]}
                      scopeKey={`${scopeId}-preview-${blockKey}`}
                      docId={undefined}
                      files={files}
                    />
                  </div>
                ) : (
                  <LearningBlockFieldsEditor
                    block={block}
                    blockIndex={idx}
                    blockKey={blockKey}
                    files={files}
                    keyManager={keyManager}
                    segmentSectionOverrides={segmentSectionOverrides}
                    onSetSegmentSectionOpen={(itemKey, open) =>
                      setSegmentSectionOverrides((prev) => ({
                        ...prev,
                        [itemKey]: open,
                      }))
                    }
                    onUpdate={(nextBlock) => handleUpdate(idx, nextBlock)}
                    ariaLabelPrefix="Block"
                    labelProfile="qa"
                    radioGroupPrefix={`${scopeId}-${blockKey}`}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
