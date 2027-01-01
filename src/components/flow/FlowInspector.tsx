import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BugPlay,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import type { ClarityDocument, CodeFile } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { useReadingDepth } from '@/lib/readingDepth';
import { handleTablistKeyDown } from '@/lib/workspaceShell';
import { useIsDesktop } from '../shell/useIsDesktop';
import { FlowCodePanel } from './FlowCodePanel';
import { CallStackTab, RisksQaTab, StoryStateTab } from './FlowInspectorTabs';
import type {
  FlowCodeContextMode,
  FlowInspectorDock,
  FlowViewMode,
  SelectedStepEntry,
} from './flowTypes';

type InspectorDetailsTab = 'story' | 'stack' | 'risks';

const DETAILS_TAB_IDS: readonly InspectorDetailsTab[] = ['story', 'stack', 'risks'] as const;
const TREE_MODE_TAB_IDS: readonly InspectorDetailsTab[] = ['story', 'risks'] as const;

export interface FlowInspectorProps {
  doc: ClarityDocument;
  selectedEntry: SelectedStepEntry | null;
  selectedFile: CodeFile | undefined;
  viewMode?: FlowViewMode;
  dock: FlowInspectorDock;
  contextMode: FlowCodeContextMode;
  onChangeContextMode: (mode: FlowCodeContextMode) => void;
  wrapLines: boolean;
  onToggleWrapLines: () => void;
  canPrevStep: boolean;
  canNextStep: boolean;
  onPrevStep: () => void;
  onNextStep: () => void;
  onCloseInspector: () => void;
  onSelectStep?: (traceId: string, stepId: string) => void;
  onSelectBranchTarget: (traceId: string, stepId: string) => void;
  onJumpToDebugger: (traceId: string, stepIndex: number) => void;
  onJumpToConcept: (conceptId: string) => void;
  onAskAboutBlock: (prompt: string, contextLabel: string) => void;
}

export function FlowInspector({
  doc,
  selectedEntry,
  selectedFile,
  viewMode = 'graph',
  dock,
  contextMode,
  onChangeContextMode,
  wrapLines,
  onToggleWrapLines,
  canPrevStep,
  canNextStep,
  onPrevStep,
  onNextStep,
  onCloseInspector,
  onSelectStep,
  onSelectBranchTarget,
  onJumpToDebugger,
  onJumpToConcept,
  onAskAboutBlock,
}: FlowInspectorProps) {
  const isDesktop = useIsDesktop();
  const [readingDepth] = useReadingDepth();
  const isSkim = readingDepth === 'skim';
  const idPrefix = useId();
  const [activeTab, setActiveTab] = useState<InspectorDetailsTab>('story');
  const [expandedRiskIds, setExpandedRiskIds] = useState<Set<string>>(() => new Set());
  const [expandedQaIds, setExpandedQaIds] = useState<Set<string>>(() => new Set());

  const tabButtonRefs = useRef<Partial<Record<InspectorDetailsTab, HTMLButtonElement | null>>>({});
  const prevStepBtnRef = useRef<HTMLButtonElement | null>(null);
  const nextStepBtnRef = useRef<HTMLButtonElement | null>(null);

  const hideCallStackTab = viewMode === 'tree';

  useEffect(() => {
    setExpandedRiskIds(new Set());
    setExpandedQaIds(new Set());
  }, [selectedEntry?.trace.id, selectedEntry?.step.id]);

  useEffect(() => {
    if (hideCallStackTab && activeTab === 'stack') {
      setActiveTab('story');
    }
  }, [hideCallStackTab, activeTab]);

  const selectedRisks = useMemo(() => {
    if (!selectedEntry || !selectedFile) return [];
    const base = shortName(selectedFile.path).toLowerCase();
    return (doc.assumptions ?? []).filter((a) => {
      if (!a.anchor) return false;
      const matchesFile =
        a.anchor.fileId === selectedFile.id ||
        (a.anchor.filePath && shortName(a.anchor.filePath).toLowerCase() === base);
      if (!matchesFile) return false;
      if (!a.anchor.startLine) return true;
      return (
        a.anchor.startLine >= selectedEntry.step.startLine - 8 &&
        a.anchor.startLine <= selectedEntry.step.endLine + 8
      );
    });
  }, [doc.assumptions, selectedEntry, selectedFile]);

  const selectedQas = useMemo(() => {
    if (!selectedEntry || !selectedFile) return [];
    const base = shortName(selectedFile.path).toLowerCase();
    return doc.qa.filter((q) => {
      if (selectedEntry.step.linkedQaIds?.includes(q.id)) return true;
      if (!q.anchor) return false;
      const matchesFile =
        q.anchor.fileId === selectedFile.id ||
        (q.anchor.filePath && shortName(q.anchor.filePath).toLowerCase() === base);
      if (!matchesFile) return false;
      if (!q.anchor.startLine) return true;
      return (
        q.anchor.startLine >= selectedEntry.step.startLine - 8 &&
        q.anchor.startLine <= selectedEntry.step.endLine + 8
      );
    });
  }, [doc.qa, selectedEntry, selectedFile]);

  const changedWatchCount = useMemo(
    () => (selectedEntry ? selectedEntry.step.watches.filter((w) => w.changed).length : 0),
    [selectedEntry]
  );

  const focusTab = useCallback((tab: InspectorDetailsTab) => {
    tabButtonRefs.current[tab]?.focus();
  }, []);

  const handleClickPrev = useCallback(() => {
    if (!selectedEntry) return;
    const willHitStart = selectedEntry.stepIndex <= 1;
    onPrevStep();
    if (willHitStart && selectedEntry.trace.steps.length > 1) {
      requestAnimationFrame(() => nextStepBtnRef.current?.focus());
    }
  }, [onPrevStep, selectedEntry]);

  const handleClickNext = useCallback(() => {
    if (!selectedEntry) return;
    const willHitEnd = selectedEntry.stepIndex >= selectedEntry.trace.steps.length - 2;
    onNextStep();
    if (willHitEnd && selectedEntry.trace.steps.length > 1) {
      requestAnimationFrame(() => prevStepBtnRef.current?.focus());
    }
  }, [onNextStep, selectedEntry]);

  const handleAskAboutStep = useCallback(() => {
    if (!selectedEntry) return;
    onAskAboutBlock(
      `Explain this code block in plain English: "${selectedEntry.step.title}" (${selectedFile ? shortName(selectedFile.path) : ''}:${selectedEntry.step.startLine}-${selectedEntry.step.endLine}).`,
      `${selectedFile ? shortName(selectedFile.path) : selectedEntry.step.fileId}:${selectedEntry.step.startLine}`
    );
  }, [onAskAboutBlock, selectedEntry, selectedFile]);

  const toggleRiskExpanded = (riskId: string) => {
    setExpandedRiskIds((prev) => {
      const next = new Set(prev);
      if (next.has(riskId)) next.delete(riskId);
      else next.add(riskId);
      return next;
    });
  };

  const toggleQaExpanded = (qaId: string) => {
    setExpandedQaIds((prev) => {
      const next = new Set(prev);
      if (next.has(qaId)) next.delete(qaId);
      else next.add(qaId);
      return next;
    });
  };

  if (!selectedEntry) {
    return (
      <aside
        data-scroll-primary="true"
        data-scroll-label="Flow Inspector"
        className="flex-1 flex flex-col items-center justify-center gap-2 px-4 py-3 min-h-0 min-w-0 bg-[var(--cc-bg-shell)] text-xs text-[var(--cc-text-muted)] lg:cc-overscroll-contain"
      >
        <p className="text-center">Select a node to inspect its details</p>
        <button
          type="button"
          onClick={onCloseInspector}
          aria-label="Back to Flow"
          className="lg:hidden cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Flow</span>
        </button>
      </aside>
    );
  }

  const effectiveActiveTab: InspectorDetailsTab =
    hideCallStackTab && activeTab === 'stack' ? 'story' : activeTab;
  const visibleTabIds = hideCallStackTab ? TREE_MODE_TAB_IDS : DETAILS_TAB_IDS;
  const stackCount = selectedEntry.step.callStack.length;
  const risksAndQaCount = selectedRisks.length + selectedQas.length;
  const tabId = (tab: InspectorDetailsTab) => `${idPrefix}-tab-${tab}`;
  const panelId = (tab: InspectorDetailsTab) => `${idPrefix}-panel-${tab}`;

  const detailsTabs: { id: InspectorDetailsTab; label: string; count?: number }[] = hideCallStackTab
    ? [
        { id: 'story', label: 'Story & State' },
        { id: 'risks', label: 'Risks & Q&A', count: risksAndQaCount },
      ]
    : [
        { id: 'story', label: 'Story & State' },
        { id: 'stack', label: 'Call Stack', count: stackCount },
        { id: 'risks', label: 'Risks & Q&A', count: risksAndQaCount },
      ];

  const detailsTablist = (
    <div
      role="tablist"
      aria-label="Step details"
      className={`shrink-0 flex items-center gap-1 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] overflow-x-auto ${
        isSkim ? 'px-2.5 py-1' : 'px-3 py-1.5'
      }`}
    >
      {detailsTabs.map((tab, index) => {
        const isSelected = effectiveActiveTab === tab.id;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabButtonRefs.current[tab.id] = el;
            }}
            id={tabId(tab.id)}
            type="button"
            role="tab"
            aria-selected={isSelected}
            aria-controls={panelId(tab.id)}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(e) =>
              handleTablistKeyDown(e, visibleTabIds, index, setActiveTab, focusTab)
            }
            className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
              isSelected
                ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-default)]'
                : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-surface)]'
            }`}
          >
            <span>{tab.label}</span>
            {typeof tab.count === 'number' && (
              <span
                className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] leading-none tabular-nums ${
                  isSelected
                    ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                    : 'bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)]'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  const detailsPanelContent =
    effectiveActiveTab === 'story' ? (
      <StoryStateTab
        doc={doc}
        selectedEntry={selectedEntry}
        changedWatchCount={changedWatchCount}
        onSelectBranchTarget={onSelectBranchTarget}
        onJumpToConcept={onJumpToConcept}
      />
    ) : effectiveActiveTab === 'stack' ? (
      <CallStackTab
        doc={doc}
        selectedEntry={selectedEntry}
        onSelectStep={onSelectStep}
        onSelectBranchTarget={onSelectBranchTarget}
        onJumpToDebugger={onJumpToDebugger}
      />
    ) : (
      <RisksQaTab
        selectedRisks={selectedRisks}
        selectedQas={selectedQas}
        expandedRiskIds={expandedRiskIds}
        expandedQaIds={expandedQaIds}
        onToggleRiskExpanded={toggleRiskExpanded}
        onToggleQaExpanded={toggleQaExpanded}
      />
    );

  const isWideBottomWorkbench = dock === 'bottom' && isDesktop;

  return (
    <aside
      data-scroll-primary="true"
      data-scroll-label="Flow Inspector"
      data-reading-depth={readingDepth}
      className="flex-1 flex flex-col min-h-0 min-w-0 bg-[var(--cc-bg-shell)] overflow-hidden lg:cc-overscroll-contain"
    >
      {/* Compact Top Workbench Header Bar */}
      <div
        className={`shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex flex-wrap items-center justify-between ${
          isSkim ? 'px-2.5 sm:px-3 py-1 gap-1.5' : 'px-3 sm:px-4 py-1.5 gap-2'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onCloseInspector}
            aria-label="Back to Flow"
            className="lg:hidden cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2 py-1 text-xs shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Flow</span>
          </button>

          <div className="inline-flex items-center gap-1 shrink-0">
            <button
              ref={prevStepBtnRef}
              type="button"
              aria-label="Previous step"
              title="Previous step"
              disabled={!canPrevStep}
              onClick={handleClickPrev}
              className="cc-touch-pill p-1 rounded border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span className="font-mono text-[11px] font-semibold text-[var(--cc-signal)] px-1.5 tabular-nums">
              Step {selectedEntry.stepIndex + 1} / {selectedEntry.trace.steps.length}
            </span>
            <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] font-mono text-[10px] uppercase tracking-wider text-[var(--cc-signal)]">
              {selectedEntry.step.phase}
            </span>
            <button
              ref={nextStepBtnRef}
              type="button"
              aria-label="Next step"
              title="Next step"
              disabled={!canNextStep}
              onClick={handleClickNext}
              className="cc-touch-pill p-1 rounded border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <h2
            className="font-display text-sm font-semibold text-[var(--cc-text-primary)] truncate min-w-0"
            title={selectedEntry.step.title}
          >
            {selectedEntry.step.title}
          </h2>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onJumpToDebugger(selectedEntry.trace.id, selectedEntry.stepIndex)}
            className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
          >
            <BugPlay className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Step in Debugger</span>
          </button>
          <button
            type="button"
            onClick={handleAskAboutStep}
            title="Ask AI about this code block"
            aria-label="Ask AI about this code block"
            className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2 py-1.5 text-xs"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--cc-accent)]" aria-hidden="true" />
            <span className="hidden xl:inline">Ask AI</span>
          </button>
        </div>
      </div>

      {/* Body Layout */}
      {isWideBottomWorkbench ? (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(300px,1fr)] lg:divide-x divide-[var(--cc-border-subtle)] overflow-hidden">
          {/* Left Column: Full-height Code Panel */}
          <div className="flex flex-col min-h-0 min-w-0 overflow-hidden bg-[var(--cc-bg-code)]">
            <FlowCodePanel
              file={selectedFile}
              step={selectedEntry.step}
              traceId={selectedEntry.trace.id}
              contextMode={contextMode}
              onChangeContextMode={onChangeContextMode}
              wrapLines={wrapLines}
              onToggleWrapLines={onToggleWrapLines}
              className="flex-1 min-h-0"
            />
          </div>

          {/* Right Column: Tabbed Step Details */}
          <div className="flex flex-col min-h-0 min-w-0 overflow-hidden bg-[var(--cc-bg-shell)]">
            {detailsTablist}
            <div
              role="tabpanel"
              id={panelId(effectiveActiveTab)}
              aria-labelledby={tabId(effectiveActiveTab)}
              tabIndex={0}
              className={`flex-1 min-h-0 overflow-y-auto cc-scroll-thin ${
                isSkim ? 'p-2.5 sm:p-3 space-y-2.5' : 'p-3.5 sm:p-4 space-y-4'
              }`}
            >
              {detailsPanelContent}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <FlowCodePanel
            file={selectedFile}
            step={selectedEntry.step}
            traceId={selectedEntry.trace.id}
            contextMode={contextMode}
            onChangeContextMode={onChangeContextMode}
            wrapLines={wrapLines}
            onToggleWrapLines={onToggleWrapLines}
            className="flex-1 min-h-[180px] max-h-[50%] border-b border-[var(--cc-border-subtle)]"
          />
          <div className="flex-1 min-h-0 flex flex-col min-w-0 overflow-hidden bg-[var(--cc-bg-shell)]">
            {detailsTablist}
            <div
              role="tabpanel"
              id={panelId(effectiveActiveTab)}
              aria-labelledby={tabId(effectiveActiveTab)}
              tabIndex={0}
              className={`flex-1 min-h-0 overflow-y-auto cc-scroll-thin ${
                isSkim
                  ? 'p-2.5 sm:p-3 space-y-2.5 pb-12 lg:pb-4'
                  : 'p-3.5 sm:p-4 space-y-4 pb-16 lg:pb-6'
              }`}
            >
              {detailsPanelContent}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
