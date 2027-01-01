import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronRight, Layers } from 'lucide-react';
import { useScrollEdges } from '../ScrollAffordance';
import { flattenVisibleTreeEntries, getFirstDescendantStep } from './flowTreeData';
import type { CallTreeNode, FlowSelection } from './flowTypes';

export interface FlowTreeViewProps {
  callTree: CallTreeNode[];
  collapsedKeys: Set<string>;
  onToggleCollapse: (key: string) => void;
  onSetCollapsed: (key: string, collapsed: boolean) => void;
  selected: FlowSelection;
  onSelect: (selection: FlowSelection) => void;
  traceFilter: string;
  inspectorOpen: boolean;
}

export function FlowTreeView({
  callTree,
  collapsedKeys,
  onToggleCollapse,
  onSetCollapsed,
  selected,
  onSelect,
  traceFilter,
  inspectorOpen,
}: FlowTreeViewProps) {
  const treeUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const sectionRef = useRef<HTMLElement | null>(null);
  const treeItemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  const sectionEdges = useScrollEdges(sectionRef, `tree:${traceFilter}:${collapsedKeys.size}`);

  const visibleTreeEntries = useMemo(
    () => flattenVisibleTreeEntries(callTree, collapsedKeys),
    [callTree, collapsedKeys]
  );

  // Single roving tabIndex target across all visible treeitems
  const activeTreeKey = useMemo(() => {
    if (visibleTreeEntries.length === 0) return null;
    if (focusedKey && visibleTreeEntries.some((e) => e.node.key === focusedKey)) {
      return focusedKey;
    }
    const selectedVisible = visibleTreeEntries.find((e) =>
      e.node.steps.some((s) => s.trace.id === selected.traceId && s.step.id === selected.stepId)
    );
    return selectedVisible?.node.key ?? visibleTreeEntries[0].node.key;
  }, [visibleTreeEntries, focusedKey, selected.traceId, selected.stepId]);

  const focusTreeItem = useCallback((key: string) => {
    setFocusedKey(key);
    treeItemRefs.current.get(key)?.focus();
  }, []);

  const activateNodeSelection = useCallback(
    (node: CallTreeNode) => {
      if (node.steps.length > 0) {
        const currentIdx = node.steps.findIndex(
          (s) => s.trace.id === selected.traceId && s.step.id === selected.stepId
        );
        const nextEntry =
          currentIdx >= 0 && node.steps.length > 1
            ? node.steps[(currentIdx + 1) % node.steps.length]
            : node.steps[0];
        onSelect({ traceId: nextEntry.trace.id, stepId: nextEntry.step.id });
        return;
      }
      const primaryStep = getFirstDescendantStep(node);
      if (primaryStep) {
        onSelect({ traceId: primaryStep.trace.id, stepId: primaryStep.step.id });
      }
    },
    [onSelect, selected.stepId, selected.traceId]
  );

  const handleTreeItemKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>, node: CallTreeNode) => {
      // Ignore bubbled events coming from nested child treeitems
      if (
        e.target instanceof Element &&
        e.target.closest('[role="treeitem"]') !== e.currentTarget
      ) {
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        // Let inner native buttons handle their own activation if clicked/focused directly
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        e.stopPropagation();
        activateNodeSelection(node);
        return;
      }

      if (
        e.key !== 'ArrowDown' &&
        e.key !== 'ArrowUp' &&
        e.key !== 'ArrowRight' &&
        e.key !== 'ArrowLeft' &&
        e.key !== 'Home' &&
        e.key !== 'End'
      ) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      const idx = visibleTreeEntries.findIndex((entry) => entry.node.key === node.key);
      if (idx === -1) return;
      const entry = visibleTreeEntries[idx];

      if (e.key === 'ArrowDown') {
        const next = visibleTreeEntries[idx + 1];
        if (next) focusTreeItem(next.node.key);
      } else if (e.key === 'ArrowUp') {
        const prev = visibleTreeEntries[idx - 1];
        if (prev) focusTreeItem(prev.node.key);
      } else if (e.key === 'Home') {
        const first = visibleTreeEntries[0];
        if (first) focusTreeItem(first.node.key);
      } else if (e.key === 'End') {
        const last = visibleTreeEntries[visibleTreeEntries.length - 1];
        if (last) focusTreeItem(last.node.key);
      } else if (e.key === 'ArrowRight') {
        if (!entry.hasChildren) return;
        if (entry.isCollapsed) {
          onSetCollapsed(node.key, false);
        } else {
          const firstChild = entry.node.children[0];
          if (firstChild) focusTreeItem(firstChild.key);
        }
      } else if (e.key === 'ArrowLeft') {
        if (entry.hasChildren && !entry.isCollapsed) {
          onSetCollapsed(node.key, true);
        } else if (entry.parentKey) {
          focusTreeItem(entry.parentKey);
        }
      }
    },
    [activateNodeSelection, focusTreeItem, onSetCollapsed, visibleTreeEntries]
  );

  let labelSeq = 0;

  const renderTreeNode = (node: CallTreeNode, depth: number) => {
    const isCollapsed = collapsedKeys.has(node.key);
    const hasChildren = node.children.length > 0;
    const isNodeSelected = node.steps.some(
      (s) => s.trace.id === selected.traceId && s.step.id === selected.stepId
    );
    const isActiveTabStop = activeTreeKey === node.key;
    const primaryStep = getFirstDescendantStep(node);
    const itemSeq = labelSeq++;
    const labelId = `${treeUid}-item-${itemSeq}`;
    const hasMultipleSteps = node.steps.length > 1;
    const stepCycleHintId = hasMultipleSteps ? `${treeUid}-hint-${itemSeq}` : undefined;
    const stepCycleHint = hasMultipleSteps
      ? `${node.steps.length} trace steps in this frame; press Enter or Space repeatedly to cycle steps.`
      : undefined;

    return (
      <div
        key={node.key}
        ref={(el) => {
          if (el) treeItemRefs.current.set(node.key, el);
          else treeItemRefs.current.delete(node.key);
        }}
        role="treeitem"
        tabIndex={isActiveTabStop ? 0 : -1}
        aria-labelledby={labelId}
        aria-describedby={stepCycleHintId}
        aria-expanded={hasChildren ? !isCollapsed : undefined}
        aria-selected={isNodeSelected}
        aria-level={depth + 1}
        onFocus={(e) => {
          if (
            e.target instanceof Element &&
            e.target.closest('[role="treeitem"]') === e.currentTarget
          ) {
            setFocusedKey(node.key);
          }
        }}
        onKeyDown={(e) => handleTreeItemKeyDown(e, node)}
        className="select-none outline-none [&:focus-visible>div:first-child]:ring-2 [&:focus-visible>div:first-child]:ring-[var(--cc-focus-ring)]"
      >
        <div
          className={`group flex items-start gap-2 rounded-xl border px-2.5 sm:px-3 py-2.5 mb-2 transition-colors ${
            isNodeSelected
              ? 'border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)]'
              : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] hover:border-[var(--cc-border-default)]'
          }`}
        >
          <button
            type="button"
            tabIndex={-1}
            disabled={!hasChildren}
            onClick={(e) => {
              e.stopPropagation();
              setFocusedKey(node.key);
              if (hasChildren) onToggleCollapse(node.key);
            }}
            className={`cc-touch-target -ml-1 -mt-0.5 p-1.5 rounded text-[var(--cc-text-muted)] inline-flex items-center justify-center shrink-0 ${
              hasChildren
                ? 'hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
                : 'opacity-30 cursor-default'
            }`}
            aria-label={hasChildren ? (isCollapsed ? `Expand ${node.fn}` : `Collapse ${node.fn}`) : undefined}
            aria-hidden={!hasChildren || undefined}
          >
            {hasChildren ? (
              isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )
            ) : (
              <span className="inline-block w-3.5 h-3.5 text-center text-[10px]">•</span>
            )}
          </button>

          <div className="flex-1 min-w-0">
            <button
              id={labelId}
              type="button"
              tabIndex={-1}
              onClick={() => {
                setFocusedKey(node.key);
                if (primaryStep) {
                  onSelect({ traceId: primaryStep.trace.id, stepId: primaryStep.step.id });
                }
              }}
              className="w-full text-left flex flex-wrap items-center gap-2 hover:text-[var(--cc-accent)] transition-colors"
            >
              <span className="font-mono text-xs font-semibold text-[var(--cc-text-primary)] break-all">
                {node.fn}
              </span>
              {node.module && (
                <span className="cc-meta-tag">
                  {node.module}
                </span>
              )}
              <span className="text-[11px] font-mono text-[var(--cc-text-muted)]">
                {node.fileName}:{node.line}
              </span>
            </button>

            {stepCycleHint && stepCycleHintId && (
              <span id={stepCycleHintId} className="sr-only">
                {stepCycleHint}
              </span>
            )}

            {node.steps.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {node.steps.map(({ trace, step, stepIndex }) => {
                  const active =
                    selected.traceId === trace.id && selected.stepId === step.id;
                  return (
                    <button
                      key={`${trace.id}-${step.id}`}
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFocusedKey(node.key);
                        onSelect({ traceId: trace.id, stepId: step.id });
                      }}
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs border transition-colors ${
                        active
                          ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold'
                          : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] hover:border-[var(--cc-border-strong)]'
                      }`}
                    >
                      <span className="font-mono text-[11px] text-[var(--cc-signal)]">
                        #{stepIndex + 1}
                      </span>
                      <span className="truncate max-w-[200px]">{step.title}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {hasChildren && !isCollapsed && (
          <div
            role="group"
            className={`border-l border-[var(--cc-border-subtle)] ${
              depth < 4 ? 'ml-2.5 sm:ml-4 pl-2 sm:pl-3' : 'ml-1.5 pl-1.5'
            }`}
          >
            {node.children.map((child) => renderTreeNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <section
        ref={sectionRef}
        data-scroll-primary={!inspectorOpen ? 'true' : undefined}
        data-scroll-label="Call Tree"
        className="flex-1 min-h-0 overflow-auto relative pb-16 lg:pb-6 lg:cc-overscroll-contain bg-[var(--cc-bg-canvas)]"
      >
        <div className="p-3 sm:p-5 max-w-4xl">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[var(--cc-accent)]" aria-hidden="true" />
                Caller → Callee Execution Tree
              </h2>
              <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                Outermost caller down to each code block — select any frame or step to inspect.
              </p>
            </div>
          </div>
          <div role="tree" aria-label="Caller to callee execution tree">
            {callTree.map((root) => renderTreeNode(root, 0))}
          </div>
        </div>
      </section>

      {sectionEdges.canRight && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--cc-bg-canvas)] to-transparent z-10"
        />
      )}
      {sectionEdges.canDown && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[var(--cc-bg-canvas)] to-transparent z-10"
        />
      )}
    </>
  );
}
