import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  FileDiff,
  Layers,
  ListOrdered,
  PanelLeftOpen,
  Sparkles,
} from 'lucide-react';
import type {
  ClarityDocument,
  CodeAnchor,
  ConceptBreakdown,
  ConceptProposal,
  LearningBlock,
} from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { renderInlineMarkdown } from '@/lib/markdown';
import { useReadingDepth } from '@/lib/readingDepth';
import { useIsDesktop } from './shell/useIsDesktop';
import { buildRecallKey, useDocRecallSummary } from '@/lib/recallStore';
import type { TabId } from '@/lib/workspaceShell';
import type { ExternalPinpointRequest } from '@/components/debugger/types';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { LearningBlockList, type LearningBlockViewMode } from './LearningBlocks';
import { ConfirmDialog } from './readiness/ConfirmDialog';
import { ConceptBlocksEditor } from './concepts/ConceptBlocksEditor';
import {
  ConceptDetailPanel,
  type ConceptReviewQuizCue,
  type PeekTraceStepInfo,
} from './concepts/ConceptDetailPanel';
import { ConceptSidebarList } from './concepts/ConceptSidebarList';
import {
  createDefaultLearningBlock,
  useStableKeyManager,
} from './concepts/conceptHelpers';

const BLOCK_TYPE_LABELS: Record<LearningBlock['type'], string> = {
  'mental-model': 'Mental Model',
  mermaid: 'Mermaid Diagram',
  'interactive-flow': 'Interactive Flow',
  'bar-chart': 'Bar Chart',
  comparison: 'Comparison',
  'code-example': 'Code Example',
  callout: 'Callout',
  image: 'Image',
};

function findBlockIndexForRecallItem(
  concept: ConceptBreakdown,
  recallId: string
): number | undefined {
  for (let blockIdx = 0; blockIdx < concept.blocks.length; blockIdx++) {
    const block = concept.blocks[blockIdx];
    if (block.type === 'callout' && block.variant === 'check') {
      if (buildRecallKey(concept.id, block.title, blockIdx) === recallId) {
        return blockIdx;
      }
    } else if (block.type === 'code-example' && block.pinpointCheck) {
      if (buildRecallKey(concept.id, `pinpoint:${block.title}`, blockIdx) === recallId) {
        return blockIdx;
      }
    }
  }
  return undefined;
}

export interface ConceptsViewProps {
  doc: ClarityDocument;
  selectedConceptId: string | null;
  startWithProposals?: boolean;
  proposalsOpenNonce?: number;
  isAuthorMode: boolean;
  generatingProposalId: string | null;
  scanningProposals?: boolean;
  checkedConceptIds?: Set<string>;
  onToggleConceptChecked?: (conceptId: string) => void;
  onSelectConcept: (conceptId: string) => void;
  onApproveProposal: (proposal: ConceptProposal) => void;
  onDismissProposal: (proposalId: string) => void;
  onProposeMoreConcepts: () => void;
  onAddCustomProposal: (title: string, relevance: string) => void;
  onUpdateConcept?: (updated: ConceptBreakdown) => void;
  onDeleteConcept?: (conceptId: string) => void;
  onJumpToTraceStep: (stepId: string) => void;
  onOpenFileInDiff?: (fileId: string, line?: number) => void;
  onOpenFileInDebugger?: (fileId: string, line?: number) => void;
  onSwitchTab?: (tab: TabId) => void;
  onAskAboutConcept: (prompt: string, contextLabel: string) => void;
  onStartPinpoint?: (req: ExternalPinpointRequest) => void;
}

export function ConceptsView({
  doc,
  selectedConceptId,
  startWithProposals = false,
  proposalsOpenNonce = 0,
  isAuthorMode,
  generatingProposalId,
  scanningProposals = false,
  checkedConceptIds,
  onToggleConceptChecked,
  onSelectConcept,
  onApproveProposal,
  onDismissProposal,
  onProposeMoreConcepts,
  onAddCustomProposal,
  onUpdateConcept,
  onDeleteConcept,
  onJumpToTraceStep,
  onOpenFileInDiff,
  onOpenFileInDebugger,
  onSwitchTab,
  onAskAboutConcept,
  onStartPinpoint,
}: ConceptsViewProps) {
  // Inline code & trace step scaffolding peek state
  const [peekFileId, setPeekFileId] = useState<string | null>(null);
  const [peekStepId, setPeekStepId] = useState<string | null>(null);

  // Author mode concept & block editor state
  const [editing, setEditing] = useState(false);
  const [pendingDeleteConcept, setPendingDeleteConcept] = useState<ConceptBreakdown | null>(null);
  const [pendingDeleteBlock, setPendingDeleteBlock] = useState<{
    conceptId: string;
    idx: number;
    title: string;
    type: LearningBlock['type'];
  } | null>(null);
  const [newBlockKind, setNewBlockKind] = useState<LearningBlock['type']>('callout');
  const [previewBlockKeys, setPreviewBlockKeys] = useState<Set<string>>(() => new Set());
  const [segmentSectionOverrides, setSegmentSectionOverrides] = useState<Record<string, boolean>>(
    {}
  );
  const isDesktop = useIsDesktop();
  const [listRequested, setMobileListOpen] = useState(() =>
    !isDesktop && isAuthorMode && (startWithProposals || doc.concepts.length === 0)
  );
  const mobileListOpen = !isDesktop && listRequested;
  const detailsRef = useRef<HTMLElement>(null);
  const outlineRef = useRef<HTMLDetailsElement>(null);
  const [showSidebar, setShowSidebar] = useState(true);
  const [readingDepth] = useReadingDepth();
  const [viewMode, setViewMode] = useState<LearningBlockViewMode>('all');
  const [expandRequest, setExpandRequest] = useState<{ index: number; nonce: number } | null>(null);
  const [selectionNonce, setSelectionNonce] = useState(0);
  const expandNonceRef = useRef(0);
  const pendingQuizJumpRef = useRef<{ conceptId: string; recallId: string } | null>(null);

  const recallSummary = useDocRecallSummary(doc);
  const keyManager = useStableKeyManager();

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

  const pendingProposals = doc.conceptProposals.filter((p) => p.status === 'pending');
  const activeConcept =
    doc.concepts.find((c) => c.id === selectedConceptId) ?? doc.concepts[0] ?? null;
  const activeConceptRef = useRef(activeConcept);
  activeConceptRef.current = activeConcept;
  const activeId = activeConcept?.id;
  const previousId = useRef(activeId);
  const focusRequested = useRef(false);
  const preserveFocusRef = useRef(false);

  const selectConcept = useCallback(
    (conceptId: string, options?: { preserveFocus?: boolean }) => {
      preserveFocusRef.current = Boolean(options?.preserveFocus);
      focusRequested.current = !options?.preserveFocus;
      setMobileListOpen(false);
      setSelectionNonce((n) => n + 1);
      onSelectConcept(conceptId);
    },
    [onSelectConcept]
  );

  useEffect(() => {
    if (!isAuthorMode || proposalsOpenNonce <= 0) return;
    if (isDesktop) {
      setShowSidebar(true);
    } else {
      setMobileListOpen(true);
    }
  }, [isAuthorMode, isDesktop, proposalsOpenNonce]);

  useLayoutEffect(() => {
    const idChanged = previousId.current !== activeId;
    if (idChanged) {
      previousId.current = activeId;
      if (!preserveFocusRef.current) {
        focusRequested.current = true;
      }
      setMobileListOpen(false);
      setEditing(false);
    }
    if (isDesktop) setMobileListOpen(false);
    if (mobileListOpen || !detailsRef.current) return;
    const details = detailsRef.current;
    if (idChanged || focusRequested.current) {
      details.scrollTop = 0;
    }
    if (preserveFocusRef.current) {
      preserveFocusRef.current = false;
      focusRequested.current = false;
      return;
    }
    if (!focusRequested.current) return;
    focusRequested.current = false;
    const heading = details.querySelector('h1');
    const target = heading ?? details;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, [activeId, mobileListOpen, isDesktop, selectionNonce]);

  useEffect(() => {
    setPeekFileId(null);
    setPeekStepId(null);
    setPreviewBlockKeys(new Set());
    setSegmentSectionOverrides({});
    setPendingDeleteConcept(null);
    setPendingDeleteBlock(null);
    if (!isAuthorMode) setEditing(false);

    const currentConcept = activeConceptRef.current;
    const pendingJump = pendingQuizJumpRef.current;
    if (currentConcept && pendingJump && pendingJump.conceptId === currentConcept.id) {
      pendingQuizJumpRef.current = null;
      const targetIndex = findBlockIndexForRecallItem(currentConcept, pendingJump.recallId);
      if (typeof targetIndex === 'number') {
        expandNonceRef.current += 1;
        setExpandRequest({ index: targetIndex, nonce: expandNonceRef.current });
        return;
      }
    }
    setExpandRequest(null);
  }, [activeId, isAuthorMode]);

  const handleJumpToAnchor = useCallback(
    (anchor: CodeAnchor) => {
      if (anchor.stepId) {
        onJumpToTraceStep(anchor.stepId);
        return;
      }
      const openFile = onOpenFileInDiff ?? onOpenFileInDebugger;
      if (anchor.fileId && openFile) {
        openFile(anchor.fileId, anchor.startLine);
        return;
      }
      if (anchor.filePath && openFile) {
        const lower = anchor.filePath.toLowerCase();
        const file = doc.files.find(
          (f) =>
            f.path.toLowerCase() === lower ||
            f.path.toLowerCase().endsWith(lower) ||
            shortName(f.path).toLowerCase() === shortName(anchor.filePath!).toLowerCase()
        );
        if (file) {
          openFile(file.id, anchor.startLine);
          return;
        }
      }
      if (anchor.conceptId) {
        selectConcept(anchor.conceptId);
      }
    },
    [doc.files, onJumpToTraceStep, onOpenFileInDiff, onOpenFileInDebugger, selectConcept]
  );

  const handleQuickJumpBlock = useCallback(
    (index: number) => {
      if (!activeConcept) return;
      if (outlineRef.current) outlineRef.current.open = false;
      expandNonceRef.current += 1;
      setExpandRequest({ index, nonce: expandNonceRef.current });
    },
    [activeConcept]
  );

  const handleSelectReviewQuiz = useCallback(
    (conceptId: string, recallId: string) => {
      if (activeConcept && activeConcept.id === conceptId) {
        const targetIndex = findBlockIndexForRecallItem(activeConcept, recallId);
        if (typeof targetIndex === 'number') {
          handleQuickJumpBlock(targetIndex);
          return;
        }
      }
      pendingQuizJumpRef.current = { conceptId, recallId };
      selectConcept(conceptId);
    },
    [activeConcept, handleQuickJumpBlock, selectConcept]
  );

  const activeReviewQuizItems = useMemo<ConceptReviewQuizCue[]>(() => {
    if (!activeConcept) return [];
    return recallSummary.items
      .filter(
        (item) =>
          item.kind === 'concept' &&
          item.targetId === activeConcept.id &&
          item.selfGrade === 'review'
      )
      .map((item) => ({
        id: item.id,
        label: item.label,
        blockIndex: findBlockIndexForRecallItem(activeConcept, item.id),
      }));
  }, [activeConcept, recallSummary.items]);

  const relatedCodeFiles = useMemo(() => {
    if (!activeConcept) return [];
    return activeConcept.relatedFiles
      .map((name) => {
        const lower = name.toLowerCase();
        return doc.files.find(
          (f) =>
            f.path.toLowerCase().endsWith(lower) ||
            shortName(f.path).toLowerCase() === lower
        );
      })
      .filter((f): f is NonNullable<typeof f> => Boolean(f));
  }, [activeConcept, doc.files]);

  const peekFile = useMemo(
    () => (peekFileId ? doc.files.find((f) => f.id === peekFileId) ?? null : null),
    [peekFileId, doc.files]
  );

  const peekStep = useMemo<PeekTraceStepInfo | null>(() => {
    if (!peekStepId) return null;
    for (const t of doc.traces) {
      const s = t.steps.find((st) => st.id === peekStepId);
      if (s) {
        const file = doc.files.find((f) => f.id === s.fileId) ?? null;
        return { trace: t, step: s, file };
      }
    }
    return null;
  }, [peekStepId, doc.traces, doc.files]);

  const patchConcept = (patch: Partial<ConceptBreakdown>) => {
    if (!activeConcept || !onUpdateConcept) return;
    onUpdateConcept({ ...activeConcept, ...patch });
  };

  const updateBlock = (idx: number, nextBlock: LearningBlock) => {
    if (!activeConcept || !onUpdateConcept) return;
    const nextBlocks = activeConcept.blocks.map((b, i) => (i === idx ? nextBlock : b));
    onUpdateConcept({ ...activeConcept, blocks: nextBlocks });
  };

  const moveBlock = (idx: number, delta: -1 | 1) => {
    if (!activeConcept || !onUpdateConcept) return;
    const target = idx + delta;
    if (target < 0 || target >= activeConcept.blocks.length) return;
    keyManager.swapStableKeys(`blocks:${activeConcept.id}`, idx, target);
    const next = [...activeConcept.blocks];
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdateConcept({ ...activeConcept, blocks: next });
  };

  const requestDeleteBlock = (idx: number) => {
    if (!activeConcept || !onUpdateConcept) return;
    const block = activeConcept.blocks[idx];
    if (!block) return;
    setPendingDeleteBlock({
      conceptId: activeConcept.id,
      idx,
      title: block.title?.trim() || `Block #${idx + 1}`,
      type: block.type,
    });
  };

  const deleteBlock = (idx: number) => {
    if (!activeConcept || !onUpdateConcept) return;
    keyManager.removeStableKey(`blocks:${activeConcept.id}`, idx);
    onUpdateConcept({
      ...activeConcept,
      blocks: activeConcept.blocks.filter((_, i) => i !== idx),
    });
  };

  const addBlock = () => {
    if (!activeConcept || !onUpdateConcept) return;
    const block = createDefaultLearningBlock(newBlockKind, doc.files[0]?.language || 'ts');
    keyManager.appendStableKey(`blocks:${activeConcept.id}`, 'blk');
    onUpdateConcept({ ...activeConcept, blocks: [...activeConcept.blocks, block] });
  };

  const isUnderstood = Boolean(activeConcept && checkedConceptIds?.has(activeConcept.id));
  const understoodCount = doc.concepts.filter((c) => checkedConceptIds?.has(c.id)).length;
  const activeConceptIndex = activeConcept
    ? doc.concepts.findIndex((c) => c.id === activeConcept.id)
    : -1;
  const prevConcept =
    activeConceptIndex > 0 ? doc.concepts[activeConceptIndex - 1] : null;
  const nextConcept =
    activeConceptIndex >= 0 && activeConceptIndex < doc.concepts.length - 1
      ? doc.concepts[activeConceptIndex + 1]
      : null;

  const canOpenDiff = Boolean(
    onSwitchTab || (onOpenFileInDiff && (relatedCodeFiles[0] || doc.files[0]))
  );
  const handleOpenDiffBrowser = useCallback(() => {
    if (onSwitchTab) {
      onSwitchTab('diff');
      return;
    }
    const targetFile = relatedCodeFiles[0] ?? doc.files[0];
    if (onOpenFileInDiff && targetFile) {
      onOpenFileInDiff(targetFile.id);
    }
  }, [doc.files, onOpenFileInDiff, onSwitchTab, relatedCodeFiles]);

  let endOfConceptLabel: string | undefined;
  let onEndOfConceptAction: (() => void) | undefined;

  if (activeConcept) {
    if (nextConcept) {
      const shouldMark = !isUnderstood && Boolean(onToggleConceptChecked);
      endOfConceptLabel = shouldMark
        ? `Mark Understood & Next: ${nextConcept.title}`
        : `Next: ${nextConcept.title}`;
      onEndOfConceptAction = () => {
        if (shouldMark) {
          onToggleConceptChecked?.(activeConcept.id);
        }
        selectConcept(nextConcept.id);
      };
    } else if (canOpenDiff) {
      const shouldMark = !isUnderstood && Boolean(onToggleConceptChecked);
      endOfConceptLabel = shouldMark
        ? 'Mark Understood & Open Diff Browser'
        : 'Continue to Diff Browser';
      onEndOfConceptAction = () => {
        if (shouldMark) {
          onToggleConceptChecked?.(activeConcept.id);
        }
        handleOpenDiffBrowser();
      };
    }
  }

  const showPacingSwitcher = Boolean(activeConcept && activeConcept.blocks.length >= 3);
  const effectiveViewMode: LearningBlockViewMode = showPacingSwitcher ? viewMode : 'all';
  const showQuickJumpOutline = Boolean(
    activeConcept && effectiveViewMode === 'all' && activeConcept.blocks.length >= 4
  );
  const showLivePreviewHeading = Boolean(
    editing && isAuthorMode && onUpdateConcept && activeConcept && activeConcept.blocks.length > 0
  );
  const showDisplayControlBar =
    showLivePreviewHeading || showPacingSwitcher || showQuickJumpOutline;

  return (
    <div className="h-full flex flex-col lg:flex-row overflow-hidden bg-[var(--cc-bg-canvas)] relative">
      <ConceptSidebarList
        docId={doc.id}
        concepts={doc.concepts}
        pendingProposals={pendingProposals}
        activeConceptId={activeConcept?.id ?? null}
        isAuthorMode={isAuthorMode}
        generatingProposalId={generatingProposalId}
        scanningProposals={scanningProposals}
        checkedConceptIds={checkedConceptIds}
        understoodCount={understoodCount}
        recallSummary={recallSummary}
        showSidebar={showSidebar}
        onHideSidebar={() => setShowSidebar(false)}
        startWithProposals={startWithProposals}
        proposalsOpenNonce={proposalsOpenNonce}
        mobileListOpen={mobileListOpen}
        onToggleMobileList={() => setMobileListOpen((v) => !v)}
        onCloseMobileList={() => setMobileListOpen(false)}
        onSelectConcept={selectConcept}
        onSelectReviewQuiz={handleSelectReviewQuiz}
        onApproveProposal={onApproveProposal}
        onDismissProposal={onDismissProposal}
        onProposeMoreConcepts={onProposeMoreConcepts}
        onAddCustomProposal={onAddCustomProposal}
      />

      {!showSidebar && (
        <div className="hidden lg:flex shrink-0 flex-col items-center border-r border-[var(--cc-border-subtle)] bg-[var(--cc-bg-rail)] px-1.5 py-3">
          <ClarityTooltip label={`Show concepts sidebar (${doc.concepts.length})`}>
            <button
              type="button"
              onClick={() => setShowSidebar(true)}
              aria-pressed={false}
              aria-controls="concept-library"
              aria-label="Show concepts sidebar"
              className="cc-btn-ghost cc-touch-pill inline-flex flex-col items-center gap-1.5 px-1.5 py-2 text-xs text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]"
            >
              <PanelLeftOpen aria-hidden="true" className="w-4 h-4 shrink-0" />
              <span className="sr-only">Show Sidebar</span>
              {doc.concepts.length > 0 && (
                <span className="font-mono text-[10px] px-1 py-0.5 rounded bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] tabular-nums leading-none">
                  {doc.concepts.length}
                </span>
              )}
            </button>
          </ClarityTooltip>
        </div>
      )}

      {/* Main Concept Breakdown Canvas */}
      <section
        ref={detailsRef}
        aria-label="Concept details"
        data-scroll-primary={!mobileListOpen ? 'true' : undefined}
        data-scroll-label="Concept"
        className={`${
          mobileListOpen ? 'hidden lg:block' : 'block'
        } flex-1 min-h-0 min-w-0 overflow-y-auto cc-ambient-canvas px-3 py-3 pb-16 sm:px-5 sm:py-4 lg:px-7 lg:cc-overscroll-contain [overflow-wrap:anywhere]`}
      >
        {activeConcept ? (
          <div className={`${showSidebar ? 'max-w-4xl' : 'max-w-5xl'} mx-auto`}>
            <ConceptDetailPanel
              doc={doc}
              concept={activeConcept}
              allConcepts={doc.concepts}
              allFiles={doc.files}
              allTraces={doc.traces}
              isAuthorMode={isAuthorMode}
              editing={editing}
              isUnderstood={isUnderstood}
              checkedConceptIds={checkedConceptIds}
              canUpdate={Boolean(onUpdateConcept)}
              canDelete={Boolean(onDeleteConcept)}
              relatedCodeFiles={relatedCodeFiles}
              peekFileId={peekFileId}
              peekFile={peekFile}
              peekStepId={peekStepId}
              peekStep={peekStep}
              reviewQuizItems={activeReviewQuizItems}
              previousConcept={prevConcept}
              nextConcept={nextConcept}
              endOfConceptLabel={endOfConceptLabel}
              onEndOfConceptAction={onEndOfConceptAction}
              onOpenDiffBrowser={canOpenDiff ? handleOpenDiffBrowser : undefined}
              onSelectConcept={selectConcept}
              onJumpToQuizBlock={handleQuickJumpBlock}
              onToggleConceptChecked={onToggleConceptChecked}
              onToggleEditing={() => setEditing((v) => !v)}
              onPatchConcept={patchConcept}
              onRequestDeleteConcept={() => setPendingDeleteConcept(activeConcept)}
              onTogglePeekFile={(fileId) => {
                setPeekStepId(null);
                setPeekFileId((cur) => (cur === fileId ? null : fileId));
              }}
              onClosePeekFile={() => setPeekFileId(null)}
              onTogglePeekStep={(stepId) => {
                setPeekFileId(null);
                setPeekStepId((cur) => (cur === stepId ? null : stepId));
              }}
              onClosePeekStep={() => setPeekStepId(null)}
              onClosePeek={() => {
                setPeekFileId(null);
                setPeekStepId(null);
              }}
              onJumpToTraceStep={onJumpToTraceStep}
              onOpenFileInDiff={onOpenFileInDiff}
              onOpenFileInDebugger={onOpenFileInDebugger}
              onAskAboutConcept={onAskAboutConcept}
              onStartPinpoint={onStartPinpoint}
            >
            {editing && isAuthorMode && onUpdateConcept && (
              <ConceptBlocksEditor
                files={doc.files}
                concept={activeConcept}
                newBlockKind={newBlockKind}
                previewBlockKeys={previewBlockKeys}
                segmentSectionOverrides={segmentSectionOverrides}
                keyManager={keyManager}
                onChangeNewBlockKind={setNewBlockKind}
                onAddBlock={addBlock}
                onUpdateBlock={updateBlock}
                onMoveBlock={moveBlock}
                onDeleteBlock={requestDeleteBlock}
                onToggleBlockPreview={toggleBlockPreview}
                onSetSegmentSectionOpen={(itemKey, open) =>
                  setSegmentSectionOverrides((prev) => ({
                    ...prev,
                    [itemKey]: open,
                  }))
                }
                onJumpToAnchor={handleJumpToAnchor}
                onStartPinpoint={onStartPinpoint}
              />
            )}

            {/* Display Control Bar: Pacing (only for >= 3 blocks) & Quick-Jump Outline */}
            {showDisplayControlBar && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 ${
                  showLivePreviewHeading
                    ? 'border-t border-[var(--cc-border-subtle)] pt-4'
                    : ''
                }`}
              >
                {showLivePreviewHeading && (
                  <h2 className="w-full text-xs font-semibold text-[var(--cc-text-muted)]">
                    Live Preview
                  </h2>
                )}
                {showPacingSwitcher && (
                  <div
                    role="group"
                    aria-label="Concept pacing mode"
                    className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] p-0.5"
                  >
                    <button
                      type="button"
                      aria-pressed={effectiveViewMode === 'all'}
                      onClick={() => setViewMode('all')}
                      className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                        effectiveViewMode === 'all'
                          ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                          : 'border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)]/60'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <span>All Blocks</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={effectiveViewMode === 'stepped'}
                      onClick={() => setViewMode('stepped')}
                      className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                        effectiveViewMode === 'stepped'
                          ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                          : 'border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)]/60'
                      }`}
                    >
                      <ListOrdered className="w-3.5 h-3.5 shrink-0" />
                      <span>Step-by-Step</span>
                      <span className="font-mono text-[10px] opacity-75 tabular-nums">
                        ({activeConcept.blocks.length})
                      </span>
                    </button>
                  </div>
                )}
                {showQuickJumpOutline && (
                  <details ref={outlineRef} key={activeConcept.id} className="group/outline open:w-full">
                    <summary className="cc-touch-pill flex w-fit items-center gap-2 cursor-pointer py-1.5 px-2 text-sm font-medium text-[var(--cc-accent)] rounded-md hover:bg-[var(--cc-accent-soft)]">
                      Jump to a block
                      <ChevronDown className="size-4 group-open/outline:rotate-180" />
                    </summary>
                    <nav aria-label="Quick-jump block outline" className="mt-1 grid divide-y divide-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] rounded-lg border border-[var(--cc-border-default)]">
                      {activeConcept.blocks.map((block, index) => (
                        <button
                          key={index}
                          type="button"
                          onClick={() => handleQuickJumpBlock(index)}
                          className="cc-touch-pill flex items-baseline gap-2.5 px-3 py-2 text-left text-sm text-[var(--cc-text-secondary)] hover:bg-[var(--cc-accent-soft)] hover:text-[var(--cc-text-primary)]"
                        >
                          <span className="font-mono text-xs text-[var(--cc-accent)] tabular-nums">
                            {index + 1}.
                          </span>
                          <span>
                            {block.title
                              ? renderInlineMarkdown(block.title, { glossary: false })
                              : BLOCK_TYPE_LABELS[block.type]}
                          </span>
                        </button>
                      ))}
                    </nav>
                  </details>
                )}
              </div>
            )}

            {/* Visual Learning Blocks */}
            <LearningBlockList
              blocks={activeConcept.blocks}
              files={doc.files}
              scopeKey={activeConcept.id}
              docId={doc.id}
              readingDepth={readingDepth}
              viewMode={effectiveViewMode}
              collapsible
              expandRequest={expandRequest}
              onJumpToAnchor={handleJumpToAnchor}
              onStartPinpoint={onStartPinpoint}
              onEndOfConceptAction={onEndOfConceptAction}
              endOfConceptLabel={endOfConceptLabel}
            />
            </ConceptDetailPanel>
          </div>
        ) : (
          <div className="min-h-[calc(100%-2.5rem)] flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3">
            <div className="w-11 h-11 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] flex items-center justify-center">
              <BookOpen className="w-5 h-5 text-[var(--cc-text-muted)]" />
            </div>
            {isAuthorMode && pendingProposals.length > 0 ? (
              <>
                <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--cc-text-primary)]">
                  No confirmed concepts yet
                </h2>
                <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
                  {pendingProposals.length} proposed concept
                  {pendingProposals.length === 1 ? '' : 's'} waiting in the queue. Confirm the first
                  proposal to generate a visual breakdown, or pick one from the left sidebar.
                </p>
                <button
                  type="button"
                  disabled={Boolean(generatingProposalId)}
                  onClick={() => onApproveProposal(pendingProposals[0])}
                  className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-xs disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Confirm First Proposal
                </button>
              </>
            ) : isAuthorMode ? (
              <>
                <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--cc-text-primary)]">
                  No concept guides yet
                </h2>
                <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
                  Scan this change to propose key domain concepts, or add a custom topic from
                  the sidebar.
                </p>
                <button
                  type="button"
                  disabled={scanningProposals}
                  onClick={onProposeMoreConcepts}
                  className="cc-btn-ai cc-touch-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-xs disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Scan for Concepts
                </button>
              </>
            ) : (
              <>
                <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--cc-text-primary)]">
                  No concept guides included
                </h2>
                <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
                  No concept guides were included in this briefing.
                </p>
                {onSwitchTab && (
                  <button
                    type="button"
                    onClick={() => onSwitchTab('diff')}
                    className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                  >
                    <FileDiff className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
                    Browse Diffs
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingDeleteConcept)}
        tone="danger"
        title="Delete concept?"
        description={
          pendingDeleteConcept
            ? `Remove "${pendingDeleteConcept.title || 'Untitled Concept'}" and its ${pendingDeleteConcept.blocks.length} learning block${pendingDeleteConcept.blocks.length === 1 ? '' : 's'} from this briefing? You can restore it with Undo.`
            : ''
        }
        confirmLabel="Delete Concept"
        cancelLabel="Cancel"
        onCancel={() => setPendingDeleteConcept(null)}
        onConfirm={() => {
          if (pendingDeleteConcept && onDeleteConcept) {
            onDeleteConcept(pendingDeleteConcept.id);
          }
          setPendingDeleteConcept(null);
          setEditing(false);
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteBlock)}
        tone="danger"
        title="Delete learning block?"
        description={
          pendingDeleteBlock
            ? `Remove the ${BLOCK_TYPE_LABELS[pendingDeleteBlock.type]} block "${pendingDeleteBlock.title}" from this concept? You can restore it with Undo.`
            : ''
        }
        confirmLabel="Delete Block"
        cancelLabel="Cancel"
        onCancel={() => setPendingDeleteBlock(null)}
        onConfirm={() => {
          if (pendingDeleteBlock && activeConcept?.id === pendingDeleteBlock.conceptId) {
            deleteBlock(pendingDeleteBlock.idx);
          }
          setPendingDeleteBlock(null);
        }}
      />
    </div>
  );
}
