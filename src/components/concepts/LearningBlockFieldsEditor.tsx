import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Plus, Trash2 } from 'lucide-react';
import type {
  CodeAnchor,
  CodeExampleCallout,
  CodeFile,
  LearningBlock,
  McqOption,
} from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import { sanitizeImageSrc } from '@shared/jsonUtils';
import { shortName } from '@shared/pathUtils';
import { BarChartBlockEditor } from './BarChartBlockEditor';
import { ComparisonBlockEditor } from './ComparisonBlockEditor';
import { InteractiveFlowBlockEditor } from './InteractiveFlowBlockEditor';
import {
  checkMermaidHeader,
  createDefaultLearningBlock,
  MERMAID_TEMPLATES,
  type StableKeyManager,
} from './conceptHelpers';

export { createDefaultLearningBlock };

export type CalloutBlock = Extract<LearningBlock, { type: 'callout' }>;
export type CalloutCheckKind = NonNullable<CalloutBlock['checkKind']>;
export type BlockAriaLabelProfile = 'concept' | 'qa';

export function parseLineNumbersCsv(raw: string): number[] {
  const seen = new Set<number>();
  const result: number[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const parsed = Number.parseInt(trimmed, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && !seen.has(parsed)) {
      seen.add(parsed);
      result.push(parsed);
    }
  }
  return result.sort((a, b) => a - b);
}

function formatLinesCsv(lines?: number[]): string {
  if (!lines || lines.length === 0) return '';
  return lines.join(', ');
}

export function stripNonCheckCalloutFields(
  block: CalloutBlock,
  nextVariant: CalloutBlock['variant']
): CalloutBlock {
  if (nextVariant !== 'check') {
    return {
      ...block,
      variant: nextVariant,
      checkKind: undefined,
      options: undefined,
      pinpoint: undefined,
      hint: undefined,
      ...(block.variant === 'check' ? { answer: undefined } : {}),
    };
  }
  return {
    ...block,
    variant: nextVariant,
  };
}

export function changeCalloutCheckKind(
  block: CalloutBlock,
  nextKind: CalloutCheckKind,
  files: CodeFile[] = []
): CalloutBlock {
  if (nextKind === 'free-text') {
    return {
      ...block,
      checkKind: 'free-text',
      options: undefined,
      pinpoint: undefined,
    };
  }
  if (nextKind === 'mcq') {
    const existing = block.options ?? [];
    const seededOptions: McqOption[] =
      existing.length >= 2
        ? existing
        : [
            ...existing,
            ...Array.from({ length: 2 - existing.length }, (_, i) => ({
              id: createUniqueId('opt'),
              label: '',
              isCorrect: existing.length === 0 && i === 0,
              explanation: '',
            })),
          ];
    return {
      ...block,
      checkKind: 'mcq',
      options: seededOptions,
      pinpoint: undefined,
    };
  }
  const defaultFileId = block.pinpoint?.fileId ?? block.anchor?.fileId ?? files[0]?.id;
  const nextPinpoint =
    block.pinpoint && block.pinpoint.targetLines.length > 0
      ? block.pinpoint
      : {
          fileId: defaultFileId,
          targetLines: [1],
          tolerance: block.pinpoint?.tolerance ?? 0,
        };
  return {
    ...block,
    checkKind: 'code-pinpoint',
    options: undefined,
    pinpoint: nextPinpoint,
  };
}

export function LineNumbersCsvInput({
  value,
  ariaLabel,
  placeholder,
  onChange,
}: {
  value?: number[];
  ariaLabel: string;
  placeholder?: string;
  onChange: (next: number[]) => void;
}) {
  const serialized = formatLinesCsv(value);
  const [text, setText] = useState(serialized);

  useEffect(() => {
    const parsedLocal = parseLineNumbersCsv(text).join(', ');
    if (parsedLocal !== serialized) {
      setText(serialized);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serialized]);

  return (
    <input
      type="text"
      aria-label={ariaLabel}
      value={text}
      onChange={(e) => {
        const nextText = e.target.value;
        setText(nextText);
        onChange(parseLineNumbersCsv(nextText));
      }}
      onBlur={() => {
        const cleaned = parseLineNumbersCsv(text);
        setText(formatLinesCsv(cleaned));
      }}
      placeholder={placeholder ?? 'e.g. 2, 5, 8'}
      className="cc-input w-full px-2.5 py-1 font-mono text-xs"
    />
  );
}

function buildAnchorLabel(filePath: string, startLine?: number, endLine?: number): string {
  const base = shortName(filePath) || filePath;
  if (startLine && endLine && endLine > startLine) {
    return `${base}:${startLine}-${endLine}`;
  }
  if (startLine) {
    return `${base}:${startLine}`;
  }
  return base;
}

export function AnchorEditorSubform({
  anchor,
  files,
  labelPrefix,
  onChange,
  bare = false,
}: {
  anchor?: CodeAnchor;
  files: CodeFile[];
  labelPrefix: string;
  onChange: (next: CodeAnchor | undefined) => void;
  bare?: boolean;
}) {
  const selectedFile =
    files.find(
      (f) =>
        (anchor?.fileId && f.id === anchor.fileId) ||
        (anchor?.filePath && f.path === anchor.filePath)
    ) ?? null;

  const handleSelectFile = (fileId: string) => {
    if (!fileId) {
      onChange(undefined);
      return;
    }
    const file = files.find((f) => f.id === fileId);
    if (!file) return;
    const startLine = anchor?.startLine ?? 1;
    const endLine = anchor?.endLine && anchor.endLine >= startLine ? anchor.endLine : undefined;
    onChange({
      ...anchor,
      fileId: file.id,
      filePath: file.path,
      startLine,
      endLine,
      label: buildAnchorLabel(file.path, startLine, endLine),
    });
  };

  const handleLineChange = (field: 'startLine' | 'endLine', raw: string) => {
    if (!anchor) return;
    const trimmed = raw.trim();
    const parsed = trimmed ? Number.parseInt(trimmed, 10) : Number.NaN;
    const valid = Number.isFinite(parsed) && parsed >= 1 ? parsed : undefined;
    const nextStart = field === 'startLine' ? valid : anchor.startLine;
    let nextEnd = field === 'endLine' ? valid : anchor.endLine;
    if (nextStart && nextEnd && nextEnd < nextStart) {
      nextEnd = nextStart;
    }
    const pathRef = selectedFile?.path ?? anchor.filePath ?? anchor.label;
    onChange({
      ...anchor,
      startLine: nextStart,
      endLine: nextEnd,
      label: pathRef ? buildAnchorLabel(pathRef, nextStart, nextEnd) : anchor.label,
    });
  };

  const fieldsGrid = (
    <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5">
      {files.length > 0 ? (
        <select
          aria-label={`${labelPrefix} anchor file`}
          value={selectedFile?.id ?? ''}
          onChange={(e) => handleSelectFile(e.target.value)}
          className="cc-input sm:col-span-2 px-2 py-1 text-xs font-mono"
        >
          <option value="">No code anchor</option>
          {files.map((f) => (
            <option key={f.id} value={f.id}>
              {shortName(f.path) || f.path}
            </option>
          ))}
        </select>
      ) : (
        <input
          type="text"
          aria-label={`${labelPrefix} anchor file path`}
          value={anchor?.filePath ?? ''}
          onChange={(e) => {
            const path = e.target.value;
            if (!path.trim()) {
              onChange(undefined);
              return;
            }
            onChange({
              ...anchor,
              filePath: path,
              label: buildAnchorLabel(path, anchor?.startLine, anchor?.endLine),
            });
          }}
          placeholder="File path (optional)"
          className="cc-input sm:col-span-2 px-2 py-1 text-xs font-mono"
        />
      )}
      <input
        type="number"
        min={1}
        aria-label={`${labelPrefix} anchor start line`}
        disabled={!anchor}
        value={anchor?.startLine ?? ''}
        onChange={(e) => handleLineChange('startLine', e.target.value)}
        placeholder="Start L"
        className="cc-input px-2 py-1 text-xs font-mono disabled:opacity-45"
      />
      <input
        type="number"
        min={anchor?.startLine ?? 1}
        aria-label={`${labelPrefix} anchor end line`}
        disabled={!anchor}
        value={anchor?.endLine ?? ''}
        onChange={(e) => handleLineChange('endLine', e.target.value)}
        placeholder="End L"
        className="cc-input px-2 py-1 text-xs font-mono disabled:opacity-45"
      />
    </div>
  );

  if (bare) {
    return fieldsGrid;
  }

  return (
    <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)]/70 p-2 space-y-1.5">
      <div className="text-[11px] font-medium text-[var(--cc-text-muted)]">
        Code Anchor (optional)
      </div>
      {fieldsGrid}
    </div>
  );
}

function CodeExampleDisclosure({
  sectionId,
  title,
  badge,
  badgeActive,
  initialOpen,
  children,
}: {
  sectionId: string;
  title: string;
  badge: string;
  badgeActive: boolean;
  initialOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initialOpen);

  useEffect(() => {
    if (initialOpen) {
      setOpen(true);
    }
  }, [initialOpen]);

  return (
    <details
      data-code-editor-section={sectionId}
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="group rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)]/70"
    >
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden px-2.5 py-1.5 flex items-center justify-between gap-2 select-none text-[11px] font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)]/40 rounded-lg transition-colors">
        <span className="truncate">{title}</span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          <span
            data-section-badge={sectionId}
            className={
              badgeActive
                ? 'cc-meta-tag tabular-nums border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                : 'cc-meta-tag tabular-nums'
            }
          >
            {badge}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="w-3.5 h-3.5 text-[var(--cc-text-muted)] transition-transform group-open:rotate-180"
          />
        </span>
      </summary>
      <div className="px-2.5 pb-2.5 pt-2 border-t border-[var(--cc-border-subtle)] space-y-2">
        {children}
      </div>
    </details>
  );
}

function McqOptionsEditor({
  options,
  labelBase,
  radioGroupName,
  isQaProfile,
  onChange,
}: {
  options: McqOption[];
  labelBase: string;
  radioGroupName: string;
  isQaProfile: boolean;
  onChange: (next: McqOption[]) => void;
}) {
  const lowerBase = labelBase.toLowerCase();

  const handleAdd = () => {
    const nextOpt: McqOption = {
      id: createUniqueId('opt'),
      label: '',
      isCorrect: options.length === 0,
    };
    onChange([...options, nextOpt]);
  };

  const handleSelectCorrect = (targetId: string) => {
    onChange(options.map((opt) => ({ ...opt, isCorrect: opt.id === targetId })));
  };

  const handleUpdate = (idx: number, patch: Partial<McqOption>) => {
    onChange(options.map((opt, i) => (i === idx ? { ...opt, ...patch } : opt)));
  };

  const handleRemove = (idx: number) => {
    onChange(options.filter((_, i) => i !== idx));
  };

  return (
    <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)]/70 p-2 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">
          MCQ Options ({options.length})
        </span>
        <button
          type="button"
          onClick={handleAdd}
          className="cc-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
        >
          <Plus className="w-3 h-3" />
          Add Option
        </button>
      </div>
      {options.length === 0 ? (
        <p className="text-[11px] text-[var(--cc-text-muted)]">
          Add 2–4 choices and mark the correct option.
        </p>
      ) : (
        <div className="space-y-1.5">
          {options.map((opt, oIdx) => (
            <div
              key={opt.id}
              className="rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-2 space-y-1.5"
            >
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1 text-[11px] text-[var(--cc-text-secondary)] shrink-0 cursor-pointer">
                  <input
                    type="radio"
                    name={radioGroupName}
                    aria-label={
                      isQaProfile
                        ? `${labelBase} MCQ option ${oIdx + 1} correct`
                        : `${labelBase} option ${oIdx + 1} correct`
                    }
                    checked={opt.isCorrect}
                    onChange={() => handleSelectCorrect(opt.id)}
                    className="accent-[var(--cc-positive)]"
                  />
                  Correct
                </label>
                <input
                  type="text"
                  aria-label={
                    isQaProfile
                      ? `${labelBase} MCQ option ${oIdx + 1} label`
                      : `${labelBase} option ${oIdx + 1} label`
                  }
                  value={opt.label}
                  onChange={(e) => handleUpdate(oIdx, { label: e.target.value })}
                  placeholder={`Choice ${oIdx + 1}`}
                  className="cc-input flex-1 px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleRemove(oIdx)}
                  aria-label={
                    isQaProfile
                      ? `Remove ${lowerBase} MCQ option ${oIdx + 1}`
                      : `Remove ${labelBase} option ${oIdx + 1}`
                  }
                  className="min-w-6 min-h-6 inline-flex items-center justify-center rounded border border-[var(--cc-danger-border)] text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)]"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              <input
                type="text"
                aria-label={
                  isQaProfile
                    ? `${labelBase} MCQ option ${oIdx + 1} explanation`
                    : `${labelBase} option ${oIdx + 1} diagnostic explanation`
                }
                value={opt.explanation ?? ''}
                onChange={(e) =>
                  handleUpdate(oIdx, {
                    explanation: e.target.value || undefined,
                  })
                }
                placeholder="Diagnostic explanation when this option is picked (optional)"
                className="cc-input w-full px-2 py-1 text-[11px]"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function getTitleAriaLabel(
  labelBase: string,
  type: LearningBlock['type'],
  isQaProfile: boolean
): string {
  if (!isQaProfile) return `${labelBase} title`;
  switch (type) {
    case 'callout':
      return `${labelBase} callout title`;
    case 'code-example':
      return `${labelBase} code snippet title`;
    case 'mermaid':
      return `${labelBase} mermaid title`;
    case 'comparison':
      return `${labelBase} comparison title`;
    case 'mental-model':
      return `${labelBase} mental model title`;
    case 'interactive-flow':
      return `${labelBase} interactive flow title`;
    case 'bar-chart':
      return `${labelBase} bar chart title`;
    case 'image':
      return `${labelBase} image title`;
  }
}

export interface LearningBlockFieldsEditorProps {
  block: LearningBlock;
  blockIndex: number;
  blockKey: string;
  files?: CodeFile[];
  keyManager: StableKeyManager;
  segmentSectionOverrides: Record<string, boolean>;
  onSetSegmentSectionOpen: (itemKey: string, open: boolean) => void;
  onUpdate: (nextBlock: LearningBlock) => void;
  ariaLabelPrefix?: string;
  labelProfile?: BlockAriaLabelProfile;
  radioGroupPrefix?: string;
}

export function LearningBlockFieldsEditor({
  block,
  blockIndex,
  blockKey,
  files = [],
  keyManager,
  segmentSectionOverrides,
  onSetSegmentSectionOpen,
  onUpdate,
  ariaLabelPrefix = 'Block',
  labelProfile = 'concept',
  radioGroupPrefix,
}: LearningBlockFieldsEditorProps) {
  const isQaProfile = labelProfile === 'qa';
  const labelBase = `${ariaLabelPrefix} ${blockIndex + 1}`;
  const lowerBase = labelBase.toLowerCase();
  const radioName = `${radioGroupPrefix ?? blockKey}-correct-opt`;

  return (
    <>
      <input
        type="text"
        aria-label={getTitleAriaLabel(labelBase, block.type, isQaProfile)}
        value={block.title}
        onChange={(e) => onUpdate({ ...block, title: e.target.value })}
        placeholder="Block title"
        className="cc-input w-full px-2.5 py-1"
      />

      {block.type === 'mental-model' && (
        <>
          <textarea
            rows={2}
            aria-label={isQaProfile ? `${labelBase} mental model analogy` : `${labelBase} analogy`}
            value={block.analogy}
            onChange={(e) => onUpdate({ ...block, analogy: e.target.value })}
            placeholder="Analogy"
            className="cc-input w-full px-2.5 py-1"
          />
          <textarea
            rows={2}
            aria-label={
              isQaProfile ? `${labelBase} mental model explanation` : `${labelBase} explanation`
            }
            value={block.explanation}
            onChange={(e) => onUpdate({ ...block, explanation: e.target.value })}
            placeholder="Explanation"
            className="cc-input w-full px-2.5 py-1"
          />
          <input
            type="text"
            aria-label={
              isQaProfile ? `${labelBase} mental model key insight` : `${labelBase} key insight`
            }
            value={block.keyInsight}
            onChange={(e) => onUpdate({ ...block, keyInsight: e.target.value })}
            placeholder="Key insight"
            className="cc-input w-full px-2.5 py-1"
          />
        </>
      )}

      {block.type === 'mermaid' &&
        (() => {
          const headerCheck = checkMermaidHeader(block.chart);
          return (
            <div className="space-y-2">
              <input
                type="text"
                aria-label={
                  isQaProfile ? `${labelBase} mermaid caption` : `${labelBase} diagram caption`
                }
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

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[var(--cc-text-muted)]">Templates:</span>
                  {MERMAID_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => onUpdate({ ...block, chart: tpl.chart })}
                      className="min-h-6 inline-flex items-center px-2 py-0.5 rounded-md border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[11px] text-[var(--cc-text-secondary)] hover:border-[var(--cc-accent-border)] hover:text-[var(--cc-accent)] transition-colors"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>

                <span
                  role="status"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-mono ${
                    headerCheck.valid
                      ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                      : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                  }`}
                >
                  {headerCheck.valid ? (
                    <>
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      Header: {headerCheck.keyword}
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      Add diagram header (e.g. flowchart LR)
                    </>
                  )}
                </span>
              </div>

              <textarea
                rows={5}
                aria-label={
                  isQaProfile ? `${labelBase} mermaid source` : `${labelBase} Mermaid chart source`
                }
                value={block.chart}
                onChange={(e) => onUpdate({ ...block, chart: e.target.value })}
                placeholder="Mermaid diagram syntax"
                className="cc-input w-full px-2.5 py-1.5 font-mono text-xs"
              />
            </div>
          );
        })()}

      {block.type === 'callout' && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <select
              aria-label={`${labelBase} callout variant`}
              value={block.variant}
              onChange={(e) =>
                onUpdate(
                  stripNonCheckCalloutFields(block, e.target.value as CalloutBlock['variant'])
                )
              }
              className="cc-input px-2.5 py-1"
            >
              <option value="tip">Tip / Note</option>
              <option value="warning">Warning / Caution</option>
              <option value="pitfall">Pitfall</option>
              <option value="check">Active-Recall Check</option>
            </select>

            {block.variant === 'check' && (
              <select
                aria-label={
                  isQaProfile ? `${labelBase} callout check kind` : `${labelBase} check kind`
                }
                value={block.checkKind ?? 'free-text'}
                onChange={(e) =>
                  onUpdate(
                    changeCalloutCheckKind(block, e.target.value as CalloutCheckKind, files)
                  )
                }
                className="cc-input px-2.5 py-1"
              >
                <option value="free-text">Check: Free-Text Prediction</option>
                <option value="mcq">Check: Multiple Choice (MCQ)</option>
                <option value="code-pinpoint">Check: Code Pinpoint</option>
              </select>
            )}
          </div>

          <textarea
            rows={2}
            aria-label={`${labelBase} callout body`}
            value={block.body}
            onChange={(e) => onUpdate({ ...block, body: e.target.value })}
            placeholder="Prompt / callout body"
            className="cc-input w-full px-2.5 py-1"
          />

          {(!isQaProfile || block.variant === 'check' || Boolean(block.answer)) && (
            <textarea
              rows={2}
              aria-label={
                isQaProfile ? `${labelBase} callout answer` : `${labelBase} revealable answer`
              }
              value={block.answer ?? ''}
              onChange={(e) =>
                onUpdate({
                  ...block,
                  answer: e.target.value || undefined,
                })
              }
              placeholder="Optional revealable answer"
              className="cc-input w-full px-2.5 py-1"
            />
          )}

          {block.variant === 'check' && (
            <>
              <input
                type="text"
                aria-label={
                  isQaProfile ? `${labelBase} callout hint` : `${labelBase} check hint`
                }
                value={block.hint ?? ''}
                onChange={(e) =>
                  onUpdate({
                    ...block,
                    hint: e.target.value || undefined,
                  })
                }
                placeholder="Optional hint (shown on request before answer reveal)"
                className="cc-input w-full px-2.5 py-1"
              />

              {(block.checkKind === 'mcq' || (block.options?.length ?? 0) > 0) && (
                <McqOptionsEditor
                  options={block.options ?? []}
                  labelBase={labelBase}
                  radioGroupName={radioName}
                  isQaProfile={isQaProfile}
                  onChange={(nextOptions) =>
                    onUpdate({
                      ...block,
                      options: nextOptions.length > 0 ? nextOptions : undefined,
                    })
                  }
                />
              )}

              {block.checkKind === 'code-pinpoint' && (
                <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)]/70 p-2 space-y-1.5">
                  <div className="text-[11px] font-medium text-[var(--cc-text-muted)]">
                    Code Pinpoint Target
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    {files.length > 0 ? (
                      <select
                        aria-label={
                          isQaProfile
                            ? `${labelBase} callout pinpoint file`
                            : `${labelBase} pinpoint file`
                        }
                        value={block.pinpoint?.fileId ?? ''}
                        onChange={(e) =>
                          onUpdate({
                            ...block,
                            pinpoint: {
                              fileId: e.target.value || undefined,
                              targetLines: block.pinpoint?.targetLines ?? [],
                              tolerance: block.pinpoint?.tolerance,
                            },
                          })
                        }
                        className="cc-input px-2 py-1 text-xs font-mono"
                      >
                        <option value="">Any / anchored file</option>
                        {files.map((f) => (
                          <option key={f.id} value={f.id}>
                            {shortName(f.path) || f.path}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        aria-label={
                          isQaProfile
                            ? `${labelBase} callout pinpoint file id`
                            : `${labelBase} pinpoint file id`
                        }
                        value={block.pinpoint?.fileId ?? ''}
                        onChange={(e) =>
                          onUpdate({
                            ...block,
                            pinpoint: {
                              fileId: e.target.value || undefined,
                              targetLines: block.pinpoint?.targetLines ?? [],
                              tolerance: block.pinpoint?.tolerance,
                            },
                          })
                        }
                        placeholder="File ID (optional)"
                        className="cc-input px-2 py-1 text-xs font-mono"
                      />
                    )}
                    <LineNumbersCsvInput
                      value={block.pinpoint?.targetLines}
                      ariaLabel={
                        isQaProfile
                          ? `${labelBase} callout pinpoint target lines`
                          : `${labelBase} pinpoint target lines`
                      }
                      placeholder="Target lines (e.g. 12, 13)"
                      onChange={(targetLines) =>
                        onUpdate({
                          ...block,
                          pinpoint: {
                            fileId: block.pinpoint?.fileId,
                            targetLines,
                            tolerance: block.pinpoint?.tolerance,
                          },
                        })
                      }
                    />
                    <input
                      type="number"
                      min={0}
                      aria-label={
                        isQaProfile
                          ? `${labelBase} callout pinpoint tolerance`
                          : `${labelBase} pinpoint line tolerance`
                      }
                      value={block.pinpoint?.tolerance ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
                        onUpdate({
                          ...block,
                          pinpoint: {
                            fileId: block.pinpoint?.fileId,
                            targetLines: block.pinpoint?.targetLines ?? [],
                            tolerance: Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined,
                          },
                        });
                      }}
                      placeholder="Tolerance (±lines)"
                      className="cc-input px-2 py-1 text-xs font-mono"
                    />
                  </div>
                </div>
              )}
            </>
          )}

          <AnchorEditorSubform
            anchor={block.anchor}
            files={files}
            labelPrefix={`${labelBase} callout`}
            onChange={(nextAnchor) => onUpdate({ ...block, anchor: nextAnchor })}
          />
        </div>
      )}

      {block.type === 'code-example' &&
        (() => {
          const callouts = block.callouts ?? [];
          const calloutListId = `${blockKey}:code-callouts`;
          const calloutKeys = keyManager.getStableKeys(
            calloutListId,
            callouts.length,
            'ccallout'
          );

          const handleAddCallout = () => {
            keyManager.appendStableKey(calloutListId, 'ccallout');
            const next: CodeExampleCallout = {
              line: 1,
              text: '',
              tone: 'info',
            };
            onUpdate({ ...block, callouts: [...callouts, next] });
          };

          const handleUpdateCallout = (cIdx: number, patch: Partial<CodeExampleCallout>) => {
            onUpdate({
              ...block,
              callouts: callouts.map((c, i) => (i === cIdx ? { ...c, ...patch } : c)),
            });
          };

          const handleRemoveCallout = (cIdx: number) => {
            keyManager.removeStableKey(calloutListId, cIdx);
            const next = callouts.filter((_, i) => i !== cIdx);
            onUpdate({
              ...block,
              callouts: next.length > 0 ? next : undefined,
            });
          };

          const highlightCount = block.highlightLines?.length ?? 0;
          const hasAnnotations = highlightCount > 0 || callouts.length > 0;
          const annotationsBadge =
            highlightCount > 0 && callouts.length > 0
              ? `${highlightCount} L · ${callouts.length} ${callouts.length === 1 ? 'callout' : 'callouts'}`
              : highlightCount > 0
                ? `${highlightCount} ${highlightCount === 1 ? 'line' : 'lines'}`
                : callouts.length > 0
                  ? `${callouts.length} ${callouts.length === 1 ? 'callout' : 'callouts'}`
                  : 'Optional';

          const hasAnchor = Boolean(block.anchor);
          const anchorBadge = block.anchor
            ? block.anchor.label || shortName(block.anchor.filePath ?? '') || 'Linked'
            : 'Optional';

          const hasPinpoint = Boolean(block.pinpointCheck);
          const pinpointTargetCount = (block.pinpointCheck?.targetLines ?? []).length;
          const pinpointBadge = block.pinpointCheck
            ? `On · ${pinpointTargetCount} ${pinpointTargetCount === 1 ? 'line' : 'lines'}`
            : 'Off';

          return (
            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <input
                  type="text"
                  aria-label={
                    isQaProfile ? `${labelBase} code snippet language` : `${labelBase} code language`
                  }
                  value={block.language}
                  onChange={(e) => onUpdate({ ...block, language: e.target.value })}
                  placeholder="Language (e.g. ts, cpp)"
                  className="cc-input px-2.5 py-1 font-mono"
                />
                <input
                  type="text"
                  aria-label={
                    isQaProfile ? `${labelBase} code snippet caption` : `${labelBase} code caption`
                  }
                  value={block.caption ?? ''}
                  onChange={(e) =>
                    onUpdate({
                      ...block,
                      caption: e.target.value || undefined,
                    })
                  }
                  placeholder="Caption (optional)"
                  className="cc-input sm:col-span-2 px-2.5 py-1"
                />
              </div>
              <textarea
                rows={4}
                aria-label={
                  isQaProfile ? `${labelBase} code snippet source` : `${labelBase} code snippet`
                }
                value={block.code}
                onChange={(e) => onUpdate({ ...block, code: e.target.value })}
                placeholder="Code snippet"
                className="cc-input w-full px-2.5 py-1 font-mono text-xs"
              />

              <CodeExampleDisclosure
                key={`${blockKey}:annotations`}
                sectionId="annotations"
                title="Highlight Lines & Inline Callouts"
                badge={annotationsBadge}
                badgeActive={hasAnnotations}
                initialOpen={hasAnnotations}
              >
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-[var(--cc-text-muted)] block">
                    Highlight Lines (comma-separated, 1-indexed)
                  </span>
                  <LineNumbersCsvInput
                    value={block.highlightLines}
                    ariaLabel={
                      isQaProfile
                        ? `${labelBase} code snippet highlight lines`
                        : `${labelBase} highlight lines`
                    }
                    placeholder="e.g. 2, 4, 7"
                    onChange={(lines) =>
                      onUpdate({
                        ...block,
                        highlightLines: lines.length > 0 ? lines : undefined,
                      })
                    }
                  />
                </div>

                <div className="space-y-1.5 pt-1 border-t border-[var(--cc-border-subtle)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">
                      Inline Callouts ({callouts.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleAddCallout}
                      className="cc-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                    >
                      <Plus className="w-3 h-3" />
                      Add Callout
                    </button>
                  </div>
                  {callouts.map((c, cIdx) => (
                    <div
                      key={calloutKeys[cIdx]}
                      className="grid grid-cols-1 sm:grid-cols-[4.5rem_1fr_auto_auto] gap-1.5 items-center"
                    >
                      <input
                        type="number"
                        min={1}
                        aria-label={
                          isQaProfile
                            ? `${labelBase} code callout ${cIdx + 1} line`
                            : `${labelBase} callout ${cIdx + 1} line`
                        }
                        value={c.line}
                        onChange={(e) => {
                          const parsed = Number.parseInt(e.target.value, 10);
                          handleUpdateCallout(cIdx, {
                            line: Number.isFinite(parsed) && parsed >= 1 ? parsed : 1,
                          });
                        }}
                        className="cc-input px-2 py-1 text-xs font-mono"
                      />
                      <input
                        type="text"
                        aria-label={
                          isQaProfile
                            ? `${labelBase} code callout ${cIdx + 1} text`
                            : `${labelBase} callout ${cIdx + 1} text`
                        }
                        value={c.text}
                        onChange={(e) => handleUpdateCallout(cIdx, { text: e.target.value })}
                        placeholder="Inline explanation for this line"
                        className="cc-input px-2 py-1 text-xs"
                      />
                      <select
                        aria-label={
                          isQaProfile
                            ? `${labelBase} code callout ${cIdx + 1} tone`
                            : `${labelBase} callout ${cIdx + 1} tone`
                        }
                        value={c.tone ?? 'info'}
                        onChange={(e) =>
                          handleUpdateCallout(cIdx, {
                            tone: e.target.value as CodeExampleCallout['tone'],
                          })
                        }
                        className="cc-input px-1.5 py-1 text-xs"
                      >
                        <option value="info">Info</option>
                        <option value="warning">Warning</option>
                        <option value="positive">Positive</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRemoveCallout(cIdx)}
                        aria-label={
                          isQaProfile
                            ? `Remove ${lowerBase} code callout ${cIdx + 1}`
                            : `Remove ${lowerBase} callout ${cIdx + 1}`
                        }
                        className="min-w-6 min-h-6 inline-flex items-center justify-center rounded border border-[var(--cc-danger-border)] text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)] justify-self-end"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </CodeExampleDisclosure>

              <CodeExampleDisclosure
                key={`${blockKey}:anchor`}
                sectionId="anchor"
                title="Code Anchor"
                badge={anchorBadge}
                badgeActive={hasAnchor}
                initialOpen={hasAnchor}
              >
                <AnchorEditorSubform
                  anchor={block.anchor}
                  files={files}
                  labelPrefix={isQaProfile ? `${labelBase} code snippet` : `${labelBase} code`}
                  onChange={(nextAnchor) => onUpdate({ ...block, anchor: nextAnchor })}
                  bare
                />
              </CodeExampleDisclosure>

              <CodeExampleDisclosure
                key={`${blockKey}:pinpoint`}
                sectionId="pinpoint"
                title="Interactive Pinpoint Check"
                badge={pinpointBadge}
                badgeActive={hasPinpoint}
                initialOpen={hasPinpoint}
              >
                <label className="inline-flex items-center gap-2 text-[11px] font-medium text-[var(--cc-text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(block.pinpointCheck)}
                    onChange={(e) =>
                      onUpdate({
                        ...block,
                        pinpointCheck: e.target.checked
                          ? {
                              prompt: 'Click the line that guards against invalid input.',
                              targetLines: [1],
                              explanation: '',
                            }
                          : undefined,
                      })
                    }
                    className="rounded accent-[var(--cc-accent)]"
                  />
                  Enable Interactive Pinpoint Check
                </label>
                {block.pinpointCheck && (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      aria-label={
                        isQaProfile
                          ? `${labelBase} code snippet pinpoint prompt`
                          : `${labelBase} pinpoint prompt`
                      }
                      value={block.pinpointCheck.prompt}
                      onChange={(e) =>
                        onUpdate({
                          ...block,
                          pinpointCheck: {
                            ...block.pinpointCheck!,
                            prompt: e.target.value,
                          },
                        })
                      }
                      placeholder="Pinpoint question prompt"
                      className="cc-input w-full px-2.5 py-1 text-xs"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <LineNumbersCsvInput
                        value={block.pinpointCheck.targetLines}
                        ariaLabel={
                          isQaProfile
                            ? `${labelBase} code snippet pinpoint target lines`
                            : `${labelBase} pinpoint check target lines`
                        }
                        placeholder="Target lines (e.g. 2, 3)"
                        onChange={(targetLines) =>
                          onUpdate({
                            ...block,
                            pinpointCheck: {
                              ...block.pinpointCheck!,
                              targetLines,
                            },
                          })
                        }
                      />
                      <input
                        type="text"
                        aria-label={
                          isQaProfile
                            ? `${labelBase} code snippet pinpoint hint`
                            : `${labelBase} pinpoint hint`
                        }
                        value={block.pinpointCheck.hint ?? ''}
                        onChange={(e) =>
                          onUpdate({
                            ...block,
                            pinpointCheck: {
                              ...block.pinpointCheck!,
                              hint: e.target.value || undefined,
                            },
                          })
                        }
                        placeholder="Hint (optional)"
                        className="cc-input px-2.5 py-1 text-xs"
                      />
                    </div>
                    <textarea
                      rows={2}
                      aria-label={
                        isQaProfile
                          ? `${labelBase} code snippet pinpoint explanation`
                          : `${labelBase} pinpoint explanation`
                      }
                      value={block.pinpointCheck.explanation}
                      onChange={(e) =>
                        onUpdate({
                          ...block,
                          pinpointCheck: {
                            ...block.pinpointCheck!,
                            explanation: e.target.value,
                          },
                        })
                      }
                      placeholder="Explanation shown after answering"
                      className="cc-input w-full px-2.5 py-1 text-xs"
                    />
                  </div>
                )}
              </CodeExampleDisclosure>
            </div>
          );
        })()}

      {block.type === 'interactive-flow' && (
        <InteractiveFlowBlockEditor
          block={block}
          blockIndex={blockIndex}
          blockKey={blockKey}
          keyManager={keyManager}
          onUpdate={(next) => onUpdate(next)}
        />
      )}

      {block.type === 'bar-chart' && (
        <BarChartBlockEditor
          block={block}
          blockIndex={blockIndex}
          blockKey={blockKey}
          keyManager={keyManager}
          segmentSectionOverrides={segmentSectionOverrides}
          onSetSegmentSectionOpen={onSetSegmentSectionOpen}
          onUpdate={(next) => onUpdate(next)}
        />
      )}

      {block.type === 'comparison' && (
        <ComparisonBlockEditor
          block={block}
          blockIndex={blockIndex}
          blockKey={blockKey}
          keyManager={keyManager}
          onUpdate={(next) => onUpdate(next)}
        />
      )}

      {block.type === 'image' &&
        (() => {
          const hasUnsafeSrc =
            block.src.trim().length > 0 && sanitizeImageSrc(block.src) === null;
          return (
            <div className="space-y-1.5">
              <input
                type="text"
                aria-label={`${labelBase} image URL`}
                value={block.src}
                onChange={(e) => onUpdate({ ...block, src: e.target.value })}
                placeholder="Image URL (https://..., relative path, or raster data:image/...)"
                className="cc-input w-full px-2.5 py-1 font-mono"
              />
              {hasUnsafeSrc && (
                <div
                  role="alert"
                  className="flex items-start gap-1.5 rounded-lg border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] px-2.5 py-1.5 text-[11px] text-[var(--cc-danger)]"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Unsafe or unsupported image URL. Only http(s) URLs, safe relative paths (no
                    &quot;..&quot;), and base64 raster data URIs (png/jpeg/gif/webp/avif) are
                    rendered.
                  </span>
                </div>
              )}
              <input
                type="text"
                aria-label={`${labelBase} image alt text`}
                value={block.alt}
                onChange={(e) => onUpdate({ ...block, alt: e.target.value })}
                placeholder="Alt text (required for accessibility)"
                className="cc-input w-full px-2.5 py-1"
              />
              <input
                type="text"
                aria-label={`${labelBase} image caption`}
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
            </div>
          );
        })()}
    </>
  );
}
