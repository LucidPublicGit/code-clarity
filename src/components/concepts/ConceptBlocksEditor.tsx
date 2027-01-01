import { ArrowDown, ArrowUp, Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import type { CodeAnchor, CodeFile, ConceptBreakdown, LearningBlock } from '@shared/schema';
import type { ExternalPinpointRequest } from '@/components/debugger/types';
import { LearningBlockList } from '../LearningBlocks';
import { LearningBlockFieldsEditor } from './LearningBlockFieldsEditor';
import type { StableKeyManager } from './conceptHelpers';

const BLOCK_TYPE_LABELS: Record<LearningBlock['type'], string> = {
  'mental-model': 'Mental Model',
  mermaid: 'Mermaid Diagram',
  'interactive-flow': 'Interactive Flow',
  'code-example': 'Code Example',
  comparison: 'Comparison',
  'bar-chart': 'Bar Chart',
  callout: 'Callout',
  image: 'Image',
};

interface ConceptBlocksEditorProps {
  files?: CodeFile[];
  concept: ConceptBreakdown;
  newBlockKind: LearningBlock['type'];
  previewBlockKeys: Set<string>;
  segmentSectionOverrides: Record<string, boolean>;
  keyManager: StableKeyManager;
  onChangeNewBlockKind: (kind: LearningBlock['type']) => void;
  onAddBlock: () => void;
  onUpdateBlock: (idx: number, nextBlock: LearningBlock) => void;
  onMoveBlock: (idx: number, delta: -1 | 1) => void;
  onDeleteBlock: (idx: number) => void;
  onToggleBlockPreview: (blockKey: string) => void;
  onSetSegmentSectionOpen: (itemKey: string, open: boolean) => void;
  onJumpToAnchor?: (anchor: CodeAnchor) => void;
  onStartPinpoint?: (req: ExternalPinpointRequest) => void;
}

export function ConceptBlocksEditor({
  files = [],
  concept,
  newBlockKind,
  previewBlockKeys,
  segmentSectionOverrides,
  keyManager,
  onChangeNewBlockKind,
  onAddBlock,
  onUpdateBlock,
  onMoveBlock,
  onDeleteBlock,
  onToggleBlockPreview,
  onSetSegmentSectionOpen,
  onJumpToAnchor,
  onStartPinpoint,
}: ConceptBlocksEditorProps) {
  const blockKeys = keyManager.getStableKeys(`blocks:${concept.id}`, concept.blocks.length, 'blk');

  return (
    <section className="rounded-xl border border-[var(--cc-signal-border)] bg-[var(--cc-bg-surface)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--cc-signal)]">
          Edit Learning Blocks ({concept.blocks.length})
        </span>
        <div className="flex items-center gap-1.5">
          <select
            aria-label="New learning block type"
            value={newBlockKind}
            onChange={(e) => onChangeNewBlockKind(e.target.value as LearningBlock['type'])}
            className="cc-input px-2.5 py-1 text-xs"
          >
            <option value="mental-model">Mental Model</option>
            <option value="mermaid">Mermaid Diagram</option>
            <option value="callout">Active-Recall Check / Callout</option>
            <option value="code-example">Code Example</option>
            <option value="interactive-flow">Interactive Flow</option>
            <option value="bar-chart">Bar Chart</option>
            <option value="comparison">Comparison Table</option>
            <option value="image">Image / Visual Proof</option>
          </select>
          <button
            type="button"
            onClick={onAddBlock}
            className="cc-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Block
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {concept.blocks.map((block, idx) => {
          const blockKey = blockKeys[idx];
          const isPreviewing = previewBlockKeys.has(blockKey);
          return (
            <div
              key={blockKey}
              className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-3 space-y-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="cc-meta-tag tabular-nums">
                  #{idx + 1} · {BLOCK_TYPE_LABELS[block.type]}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={isPreviewing}
                    onClick={() => onToggleBlockPreview(blockKey)}
                    className={`cc-touch-pill inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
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
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onMoveBlock(idx, -1)}
                    aria-label={`Move block ${idx + 1} up`}
                    className="cc-btn-secondary cc-touch-target p-2 sm:p-1.5 disabled:opacity-35 inline-flex items-center justify-center"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === concept.blocks.length - 1}
                    onClick={() => onMoveBlock(idx, 1)}
                    aria-label={`Move block ${idx + 1} down`}
                    className="cc-btn-secondary cc-touch-target p-2 sm:p-1.5 disabled:opacity-35 inline-flex items-center justify-center"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteBlock(idx)}
                    aria-label={`Delete block ${idx + 1}`}
                    className="cc-touch-target p-2 sm:p-1.5 rounded-lg border border-[var(--cc-danger-border)] text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)] inline-flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {isPreviewing ? (
                <div className="pt-1">
                  {/* Omit docId so author preview interactions stay ephemeral in-memory and never pollute persisted recall telemetry. */}
                  <LearningBlockList
                    blocks={[block]}
                    scopeKey={`${concept.id}-preview-${blockKey}`}
                    docId={undefined}
                    files={files}
                    onJumpToAnchor={onJumpToAnchor}
                    onStartPinpoint={onStartPinpoint}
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
                  onSetSegmentSectionOpen={onSetSegmentSectionOpen}
                  onUpdate={(nextBlock) => onUpdateBlock(idx, nextBlock)}
                  ariaLabelPrefix="Block"
                  labelProfile="concept"
                  radioGroupPrefix={`Block ${idx + 1}`}
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
