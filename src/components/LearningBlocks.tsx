import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import type { CodeAnchor, CodeFile, LearningBlock } from '@shared/schema';
import { renderInlineMarkdown } from '@/lib/markdown';
import { getScrollBehavior } from '@/lib/motion';
import { buildRecallKey } from '@/lib/recallStore';
import type { ExternalPinpointRequest } from './debugger/types';
import { BarChartCard } from './learning/BarChartCard';
import { CodeExampleCard, ComparisonCard } from './learning/CodeAndTableCards';
import { CalloutCard, ImageCard, MentalModelCard } from './learning/ImageAndCalloutCards';
import { InteractiveFlowCard } from './learning/InteractiveFlowCard';
import { MermaidCard, MermaidDiagram } from './learning/MermaidCard';
import { sanitizeImageSrc, sanitizeMermaidSvg } from './learning/mermaidSanitizer';

export {
  BarChartCard,
  CalloutCard,
  CodeExampleCard,
  ComparisonCard,
  ImageCard,
  InteractiveFlowCard,
  MentalModelCard,
  MermaidCard,
  MermaidDiagram,
  sanitizeImageSrc,
  sanitizeMermaidSvg,
};

export type ReadingDepth = 'guided' | 'skim';
export type LearningBlockViewMode = 'all' | 'stepped';

export interface LearningBlockListProps {
  blocks: LearningBlock[];
  scopeKey?: string;
  indexOffset?: number;
  docId?: string;
  files?: CodeFile[];
  onJumpToAnchor?: (anchor: CodeAnchor) => void;
  onStartPinpoint?: (request: ExternalPinpointRequest) => void;
  readingDepth?: ReadingDepth;
  viewMode?: LearningBlockViewMode;
  collapsible?: boolean;
  expandRequest?: { index: number; nonce: number } | null;
  onEndOfConceptAction?: () => void;
  endOfConceptLabel?: string;
}

function formatStepNumber(index: number): string {
  return String(index + 1).padStart(2, '0');
}

function getBlockKindLabel(block: LearningBlock): string {
  switch (block.type) {
    case 'mental-model':
      return 'Mental Model';
    case 'mermaid':
      return 'Diagram';
    case 'interactive-flow':
      return 'Interactive Flow';
    case 'bar-chart':
      return 'Chart';
    case 'comparison':
      return 'Comparison';
    case 'code-example':
      return 'Code Example';
    case 'callout':
      if (block.variant === 'check') return 'Self-Check';
      if (block.variant === 'pitfall') return 'Pitfall';
      if (block.variant === 'warning') return 'Caution';
      return 'Note';
    case 'image':
      return 'Visual';
  }
}

export function LearningBlockList({
  blocks,
  scopeKey = 'blocks',
  indexOffset = 0,
  docId,
  files,
  onJumpToAnchor,
  onStartPinpoint,
  readingDepth = 'guided',
  viewMode = 'all',
  collapsible = false,
  expandRequest = null,
  onEndOfConceptAction,
  endOfConceptLabel,
}: LearningBlockListProps) {
  const safeIndexOffset = Number.isFinite(indexOffset) ? Math.max(0, Math.floor(indexOffset)) : 0;
  const [collapseOverrides, setCollapseOverrides] = useState<Record<string, boolean>>({});
  const [activeBeat, setActiveBeat] = useState(0);
  const lastHandledJumpNonceRef = useRef<number | null>(null);

  useEffect(() => {
    setActiveBeat(0);
  }, [scopeKey]);

  useEffect(() => {
    setCollapseOverrides({});
  }, [scopeKey, readingDepth]);

  useEffect(() => {
    setActiveBeat((prev) => {
      if (blocks.length === 0) return 0;
      return Math.min(prev, blocks.length - 1);
    });
  }, [blocks.length]);

  useEffect(() => {
    if (!expandRequest) return;
    const block = blocks[expandRequest.index];
    if (!block) return;
    const resolvedIndex = safeIndexOffset + expandRequest.index;
    const blockKey = `${scopeKey}-${block.type}-${resolvedIndex}`;
    setCollapseOverrides((prev) => ({ ...prev, [blockKey]: false }));
    if (viewMode === 'stepped') {
      setActiveBeat(expandRequest.index);
    }
  }, [expandRequest, blocks, scopeKey, safeIndexOffset, viewMode]);

  useEffect(() => {
    if (!expandRequest || viewMode === 'stepped') return;
    if (lastHandledJumpNonceRef.current === expandRequest.nonce) return;
    const block = blocks[expandRequest.index];
    if (!block) return;
    const resolvedIndex = safeIndexOffset + expandRequest.index;
    const blockKey = `${scopeKey}-${block.type}-${resolvedIndex}`;
    if (collapseOverrides[blockKey] !== false) return;

    const targetId = `${scopeKey}-block-${resolvedIndex}`;
    const el = document.getElementById(targetId);
    if (!el) return;
    lastHandledJumpNonceRef.current = expandRequest.nonce;
    const heading = el.querySelector<HTMLElement>('h3, h4');
    const focusTarget = heading ?? el;
    focusTarget.tabIndex = -1;
    focusTarget.focus({ preventScroll: true });
    el.scrollIntoView?.({ behavior: getScrollBehavior(), block: 'start' });
  }, [expandRequest, collapseOverrides, blocks, scopeKey, safeIndexOffset, viewMode]);

  const nonMentalModelRanks = blocks.reduce<number[]>((acc, b, idx) => {
    const prev = idx === 0 ? 0 : acc[idx - 1];
    acc.push(b.type === 'mental-model' ? prev : prev + 1);
    return acc;
  }, []);

  const isSkimSecondaryAutoCollapsed = (block: LearningBlock, index: number): boolean =>
    readingDepth === 'skim' &&
    collapsible &&
    viewMode === 'all' &&
    block.type !== 'mental-model' &&
    blocks.length >= 4 &&
    (nonMentalModelRanks[index] ?? 0) > 2;

  const isBlockCollapsed = (block: LearningBlock, index: number, blockKey: string): boolean => {
    if (Object.prototype.hasOwnProperty.call(collapseOverrides, blockKey)) {
      return collapseOverrides[blockKey];
    }
    if (readingDepth === 'skim' && block.type === 'mental-model') {
      return true;
    }
    if (isSkimSecondaryAutoCollapsed(block, index)) {
      return true;
    }
    return false;
  };

  const toggleBlockCollapsed = (block: LearningBlock, index: number, blockKey: string) => {
    const currentlyCollapsed = isBlockCollapsed(block, index, blockKey);
    setCollapseOverrides((prev) => ({
      ...prev,
      [blockKey]: !currentlyCollapsed,
    }));
  };

  const skimAutoCollapsedCount =
    readingDepth === 'skim' && viewMode !== 'stepped'
      ? blocks.reduce(
          (count, block, index) =>
            count +
            (block.type === 'mental-model' || isSkimSecondaryAutoCollapsed(block, index) ? 1 : 0),
          0
        )
      : 0;

  const skimHiddenCount =
    skimAutoCollapsedCount > 0
      ? blocks.reduce((count, block, index) => {
          const resolvedIndex = safeIndexOffset + index;
          const blockKey = `${scopeKey}-${block.type}-${resolvedIndex}`;
          return count + (isBlockCollapsed(block, index, blockKey) ? 1 : 0);
        }, 0)
      : 0;

  const handleExpandAllSkim = () => {
    const next: Record<string, boolean> = {};
    blocks.forEach((block, index) => {
      const resolvedIndex = safeIndexOffset + index;
      next[`${scopeKey}-${block.type}-${resolvedIndex}`] = false;
    });
    setCollapseOverrides(next);
  };

  const handleCollapseExtraSkim = () => {
    setCollapseOverrides({});
  };

  const renderCoreBlock = (
    block: LearningBlock,
    resolvedIndex: number,
    blockKey: string,
    inCollapsibleShell = false
  ): ReactNode => {
    switch (block.type) {
      case 'mental-model':
        return (
          <MentalModelCard
            key={blockKey}
            {...block}
            hideCardTitle={inCollapsibleShell}
          />
        );

      case 'mermaid':
        return (
          <MermaidCard
            key={blockKey}
            title={block.title}
            caption={block.caption}
            chart={block.chart}
            hideCardTitle={inCollapsibleShell}
          />
        );

      case 'interactive-flow':
        return (
          <InteractiveFlowCard
            key={blockKey}
            {...block}
            hideCardTitle={inCollapsibleShell}
          />
        );

      case 'bar-chart':
        return (
          <BarChartCard
            key={blockKey}
            {...block}
            hideCardTitle={inCollapsibleShell}
          />
        );

      case 'comparison':
        return (
          <ComparisonCard
            key={blockKey}
            {...block}
            hideCardTitle={inCollapsibleShell}
          />
        );

      case 'code-example':
        return (
          <CodeExampleCard
            key={blockKey}
            {...block}
            docId={docId}
            scopeKey={scopeKey}
            blockIndex={resolvedIndex}
            onJumpToAnchor={onJumpToAnchor}
            hideCardTitle={inCollapsibleShell}
          />
        );

      case 'callout': {
        const recallId = buildRecallKey(scopeKey, block.title, resolvedIndex);
        return (
          <CalloutCard
            key={blockKey}
            {...block}
            docId={docId}
            files={files}
            recallId={recallId}
            persistKey={recallId}
            onJumpToAnchor={onJumpToAnchor}
            onStartPinpoint={onStartPinpoint}
            hideCardTitle={inCollapsibleShell}
          />
        );
      }

      case 'image':
        return <ImageCard key={blockKey} {...block} hideCardTitle={inCollapsibleShell} />;
    }
  };

  const renderBlockItem = (block: LearningBlock, idx: number): ReactNode => {
    const resolvedIndex = safeIndexOffset + idx;
    const blockKey = `${scopeKey}-${block.type}-${resolvedIndex}`;
    const collapsed = isBlockCollapsed(block, idx, blockKey);

    // Skim mode (when generic collapsible is off or in stepped mode): fold mental-model blocks into a sleek 1-line bar
    if ((!collapsible || viewMode === 'stepped') && readingDepth === 'skim' && block.type === 'mental-model') {
      if (collapsed) {
        return (
          <button
            key={blockKey}
            type="button"
            aria-expanded={false}
            onClick={() => toggleBlockCollapsed(block, idx, blockKey)}
            className="w-full rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] hover:bg-[var(--cc-bg-elevated)] px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors"
          >
            <span className="flex items-center gap-2 min-w-0 text-xs text-[var(--cc-text-secondary)]">
              <Sparkles className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
              <span className="truncate">
                <strong className="font-semibold text-[var(--cc-text-primary)]">
                  Mental Model · {renderInlineMarkdown(block.title, { glossary: false })}
                </strong>
                <span className="text-[var(--cc-text-muted)]"> — Click to expand analogy</span>
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--cc-text-muted)] shrink-0">
              <span>Expand</span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
            </span>
          </button>
        );
      }

      return (
        <div key={blockKey} className="space-y-1.5">
          <div className="flex justify-end px-1">
            <button
              type="button"
              aria-expanded={true}
              onClick={() => toggleBlockCollapsed(block, idx, blockKey)}
              className="cc-touch-pill inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] transition-colors"
            >
              <ChevronDown className="w-3.5 h-3.5" />
              Collapse analogy
            </button>
          </div>
          {renderCoreBlock(block, resolvedIndex, `${blockKey}-card`)}
        </div>
      );
    }

    if (collapsible && viewMode !== 'stepped') {
      const kindLabel = getBlockKindLabel(block);
      const stepNumber = formatStepNumber(resolvedIndex);
      const renderedTitle = block.title.trim()
        ? renderInlineMarkdown(block.title, { glossary: false })
        : kindLabel;

      if (collapsed) {
        return (
          <div
            key={blockKey}
            id={`${scopeKey}-block-${resolvedIndex}`}
            data-block-index={resolvedIndex}
            className="scroll-mt-4 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden"
          >
            <button
              type="button"
              aria-expanded={false}
              onClick={() => toggleBlockCollapsed(block, idx, blockKey)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--cc-bg-elevated)] transition-colors"
            >
              <span className="flex items-baseline gap-2 min-w-0">
                <span className="font-mono text-xs font-medium text-[var(--cc-text-muted)] tabular-nums shrink-0">
                  {stepNumber}
                </span>
                <span aria-hidden="true" className="text-[var(--cc-border-strong)] shrink-0">
                  ·
                </span>
                <span className="text-xs font-semibold text-[var(--cc-text-primary)] truncate">
                  {renderedTitle}
                </span>
              </span>
              <span className="inline-flex items-center gap-2 text-[11px] text-[var(--cc-text-muted)] shrink-0">
                <span>{kindLabel}</span>
                <ChevronRight aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
              </span>
            </button>
          </div>
        );
      }

      const innerCardShellReset =
        block.type === 'callout'
          ? '[&>*]:rounded-none [&>*]:border-t-0 [&>*]:border-r-0 [&>*]:border-b-0 [&>*]:shadow-none [&>*]:bg-transparent'
          : '[&>*]:border-0 [&>*]:rounded-none [&>*]:shadow-none [&>*]:bg-transparent';

      return (
        <div
          key={blockKey}
          id={`${scopeKey}-block-${resolvedIndex}`}
          data-block-index={resolvedIndex}
          className="scroll-mt-4 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden"
        >
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]">
            <h3 className="flex items-baseline gap-2 min-w-0 text-sm font-semibold text-[var(--cc-text-primary)] leading-snug rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)]">
              <span className="font-mono text-xs font-medium text-[var(--cc-text-muted)] tabular-nums shrink-0">
                {stepNumber}
              </span>
              <span aria-hidden="true" className="text-[var(--cc-border-strong)] shrink-0">
                ·
              </span>
              <span className="min-w-0 break-words">{renderedTitle}</span>
            </h3>
            <span className="inline-flex items-center gap-2 shrink-0">
              <span className="text-[11px] text-[var(--cc-text-muted)] hidden sm:inline">
                {kindLabel}
              </span>
              <button
                type="button"
                aria-expanded={true}
                aria-label={`Collapse ${stepNumber} ${block.title || kindLabel}`}
                title="Collapse block"
                onClick={() => toggleBlockCollapsed(block, idx, blockKey)}
                className="cc-touch-pill inline-flex items-center justify-center rounded-md p-1 text-[var(--cc-text-muted)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)] transition-colors shrink-0"
              >
                <ChevronDown aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
              </button>
            </span>
          </div>
          <div className={innerCardShellReset}>
            {renderCoreBlock(block, resolvedIndex, `${blockKey}-card`, true)}
          </div>
        </div>
      );
    }

    return renderCoreBlock(block, resolvedIndex, blockKey);
  };

  if (viewMode === 'stepped' && blocks.length > 0) {
    const safeBeat = Math.max(0, Math.min(activeBeat, blocks.length - 1));
    const currentBlock = blocks[safeBeat];
    const prevBlock = safeBeat > 0 ? blocks[safeBeat - 1] : null;
    const nextBlock = safeBeat < blocks.length - 1 ? blocks[safeBeat + 1] : null;
    const progressPct = Math.round(((safeBeat + 1) / blocks.length) * 100);

    return (
      <div className="space-y-4">
        {blocks.length > 1 && (
          <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-shell)] p-3 space-y-2.5">
            <div
              role="progressbar"
              aria-label={`Concept progress: Step ${safeBeat + 1} of ${blocks.length}`}
              aria-valuemin={1}
              aria-valuemax={blocks.length}
              aria-valuenow={safeBeat + 1}
              className="h-1 w-full rounded-full bg-[var(--cc-bg-elevated)] overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-[var(--cc-accent)] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <nav
              aria-label="Concept guide steps"
              className="flex flex-wrap items-center gap-1.5"
            >
              {blocks.map((block, idx) => {
                const resolvedIndex = safeIndexOffset + idx;
                const isActive = idx === safeBeat;
                return (
                  <button
                    key={`${scopeKey}-beat-${resolvedIndex}`}
                    type="button"
                    aria-current={isActive ? 'step' : undefined}
                    title={`${formatStepNumber(resolvedIndex)}. ${block.title}`}
                    onClick={() => setActiveBeat(idx)}
                    className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border transition-colors max-w-[14rem] ${
                      isActive
                        ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                        : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)]'
                    }`}
                  >
                    <span className="font-mono text-[10px] tabular-nums opacity-80 shrink-0">
                      {formatStepNumber(resolvedIndex)}
                    </span>
                    <span className="truncate">
                      {renderInlineMarkdown(block.title, { glossary: false })}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
        )}

        <div>{renderBlockItem(currentBlock, safeBeat)}</div>

        {blocks.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--cc-border-subtle)]">
            <button
              type="button"
              disabled={!prevBlock}
              title={prevBlock ? `Previous: ${prevBlock.title}` : 'At first step'}
              onClick={() => setActiveBeat((prev) => Math.max(0, prev - 1))}
              className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Previous</span>
            </button>
            <span className="text-[11px] font-mono text-[var(--cc-text-muted)] tabular-nums">
              Step {safeBeat + 1} of {blocks.length}
            </span>
            {nextBlock ? (
              <button
                type="button"
                title={`Next: ${nextBlock.title}`}
                onClick={() => setActiveBeat((prev) => Math.min(blocks.length - 1, prev + 1))}
                className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs max-w-[18rem]"
              >
                <span className="truncate">
                  Next: {renderInlineMarkdown(nextBlock.title, { glossary: false })}
                </span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            ) : onEndOfConceptAction ? (
              <button
                type="button"
                title={endOfConceptLabel || 'Continue'}
                onClick={onEndOfConceptAction}
                className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium max-w-[22rem]"
              >
                <span className="truncate">{endOfConceptLabel || 'Continue'}</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                disabled
                title="Last step reached"
                className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-40 disabled:cursor-not-allowed max-w-[18rem]"
              >
                <span className="truncate">End of Concept</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {skimAutoCollapsedCount > 0 && (
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={skimHiddenCount > 0 ? handleExpandAllSkim : handleCollapseExtraSkim}
            className="cc-btn-ghost cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[var(--cc-accent)]"
          >
            {skimHiddenCount > 0
              ? `Expand all (${skimHiddenCount} hidden)`
              : 'Collapse extra'}
          </button>
        </div>
      )}
      {blocks.map((block, index) => renderBlockItem(block, index))}
    </div>
  );
}
