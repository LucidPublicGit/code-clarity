import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AISettings, ClarityDocument } from '@shared/schema';
import { parseAndValidateClarityDocument } from '@shared/validate';
import { getProviderDisplayLabel, loadAISettings, saveAISettings } from '@/lib/aiClient';
import { exportClarityJson } from '@/lib/exporter';
import { GlossaryProvider } from '@/lib/glossaryContext';
import { useReadingDepth, type ReadingDepth } from '@/lib/readingDepth';
import { useDocRecallSummary } from '@/lib/recallStore';
import {
  applyReviewFeedbackPatchToDocument,
  formatReviewFeedbackMergeSummary,
  importPatchRecallResults,
} from '@/lib/reviewExporter';
import {
  applyTheme,
  loadTheme,
  STANDALONE_THEME_STORAGE_KEY,
  type ThemeMode,
} from '@/lib/theme';
import {
  loadReviewSession,
  mergeReviewSessionFeedbackPatch,
  NAV_TABS,
  saveReviewSession,
  TAB_LABELS,
  useTabScrollPreservation,
  useWorkspaceNavigation,
  type TabId,
} from '@/lib/workspaceShell';
import { ClarityTooltip, ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { OverviewView } from '@/components/OverviewView';
import { ConceptsView } from '@/components/ConceptsView';
import { FlowGraphView } from '@/components/FlowGraphView';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { DebuggerView } from '@/components/DebuggerView';
import { ReviewReadinessView, type ReviewSessionState } from '@/components/ReviewReadinessView';
import { PresentationMode } from '@/components/PresentationMode';
import { QAView } from '@/components/QAView';
import { AIAgentDrawer, type BridgeTools } from '@/components/AIAgentDrawer';
import { CommandPalette } from '@/components/CommandPalette';
import { ScrollControls } from '@/components/ScrollControls';
import { ConfirmDialog } from '@/components/readiness/ConfirmDialog';
import {
  applyReviewerOverlay,
  BrandMark,
  clearStoredReviewerOverlay,
  exportStandaloneReviewFeedbackPatch,
  getVcsDisplayMeta,
  hasStoredReviewerOverlay,
  JumpBackBar,
  parseDroppedWorkspaceFile,
  saveReviewerOverlay,
  ShortcutsHelpModal,
  SkipToContentLink,
  StandaloneEmptyState,
  StandaloneHeaderToolbar,
  ToastBanner,
  useIsDesktop,
  useToast,
  useWorkspaceReviewActions,
  useWorkspaceShortcuts,
  VcsBadge,
  WorkspaceFooter,
  WorkspaceNavTabs,
  WorkspaceSidebarRail,
} from '@/components/shell';
import { useShellOverlayToggles } from '@/components/shell/useShellOverlayToggles';
import './index.css';

export { STANDALONE_THEME_STORAGE_KEY };

const OFFLINE_BRIDGE_TOOLS: BridgeTools = {
  git: false,
  p4: false,
  gh: false,
  claude: false,
  codex: false,
  gemini: false,
};

interface EmbeddedLoadResult {
  doc: ClarityDocument | null;
  error: string | null;
}

function loadEmbeddedDocument(): EmbeddedLoadResult {
  const winBundle = (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__;
  if (winBundle !== undefined) {
    const validated = parseAndValidateClarityDocument(winBundle);
    if ('error' in validated) return { doc: null, error: validated.error };
    return { doc: validated.doc, error: null };
  }

  const raw = document.getElementById('clarity-bundle')?.textContent?.trim();
  if (!raw || raw === '__CLARITY_BUNDLE_JSON__') return { doc: null, error: null };

  const validated = parseAndValidateClarityDocument(raw);
  if ('error' in validated) return { doc: null, error: validated.error };
  return { doc: validated.doc, error: null };
}

interface StandaloneViewerProps {
  baseDoc: ClarityDocument;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

function StandaloneViewer({ baseDoc, theme, onToggleTheme }: StandaloneViewerProps) {
  const [doc, setDoc] = useState<ClarityDocument>(() => applyReviewerOverlay(baseDoc));
  const [hasLocalOverlay, setHasLocalOverlay] = useState<boolean>(() =>
    hasStoredReviewerOverlay(baseDoc.id)
  );
  const { showToast } = useToast();
  const isWideNav = useIsDesktop('(min-width: 1280px)');
  const [readingDepth, setReadingDepth] = useReadingDepth();
  const nav = useWorkspaceNavigation(doc, { onNotify: showToast });
  const {
    activeTab,
    setActiveTab,
    activeDiffFileId,
    setActiveDiffFileId,
    diffTarget,
    activeTraceId,
    activeStepIndex,
    setActiveStepIndex,
    debuggerTarget,
    pendingPinpoint,
    setPendingPinpoint,
    selectedConceptId,
    setSelectedConceptId,
    highlightedQaId,
    setHighlightedQaId,
    pendingQaAnchor,
    setPendingQaAnchor,
    glossaryTarget,
    activeAuditSubtab,
    setActiveAuditSubtab,
    auditSubtabReq,
    highlightedAssumptionId,
    navHistory,
    lastNav,
    handleGoBack,
    clearNavHistory,
    handleStartTrace,
    handleJumpToStep,
    handleJumpToTraceStepId,
    handleJumpToFile,
    handleJumpToFileInDebugger,
    handleStartPinpoint,
    handleJumpToBranch,
    handleJumpToAnchor,
    handleOpenConcepts,
    handleOpenFlowGraph,
    handleOpenDiff,
    handleOpenAudit,
    handleOpenQa,
    handleJumpToGlossaryTerm,
    handleAddQaAtLine,
    handleSelectTrace,
  } = nav;

  const [reviewSession, setReviewSession] = useState<ReviewSessionState>(() =>
    loadReviewSession(baseDoc)
  );
  const [sessionSaveFailed, setSessionSaveFailed] = useState(false);
  const [overlaySaveFailed, setOverlaySaveFailed] = useState(false);
  const recallSummary = useDocRecallSummary(doc);
  const hasLocalProgress =
    hasLocalOverlay ||
    overlaySaveFailed ||
    reviewSession.verdict !== 'comment' ||
    reviewSession.checkedFileIds.length > 0 ||
    (reviewSession.needsFollowUpFileIds?.length ?? 0) > 0 ||
    reviewSession.checkedConceptIds.length > 0 ||
    reviewSession.reviewerNotes.trim().length > 0 ||
    recallSummary.gotIt + recallSummary.needsReview > 0;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteEverOpened, setPaletteEverOpened] = useState(false);
  const [dirtyFeedbackSinceExport, setDirtyFeedbackSinceExport] = useState(
    () => hasLocalProgress
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiEverOpened, setAiEverOpened] = useState(false);
  const [presentOpen, setPresentOpen] = useState(false);
  const [debuggerOverlayOpen, setDebuggerOverlayOpen] = useState(false);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [resetNotesConfirmOpen, setResetNotesConfirmOpen] = useState(false);
  const [aiSettings, setAiSettings] = useState<AISettings>(() => loadAISettings());
  const [queuedPrompt, setQueuedPrompt] = useState<{
    prompt: string;
    contextLabel?: string;
    nonce: number;
  } | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  const lastSkippedSessionRef = useRef<ReviewSessionState | null>(reviewSession);
  useEffect(() => {
    if (Object.is(reviewSession, lastSkippedSessionRef.current)) {
      return;
    }
    lastSkippedSessionRef.current = null;
    setDirtyFeedbackSinceExport(true);
    const saved = saveReviewSession(doc.id, reviewSession) !== false;
    setSessionSaveFailed(!saved);
  }, [doc.id, reviewSession]);

  const recallCount = recallSummary.gotIt + recallSummary.needsReview;
  const prevRecallCountRef = useRef(recallCount);
  useEffect(() => {
    if (recallCount !== prevRecallCountRef.current) {
      prevRecallCountRef.current = recallCount;
      if (recallCount > 0) {
        setDirtyFeedbackSinceExport(true);
      }
    }
  }, [recallCount]);

  useEffect(() => {
    if (aiOpen) setAiEverOpened(true);
  }, [aiOpen]);

  useEffect(() => {
    if (paletteOpen) setPaletteEverOpened(true);
  }, [paletteOpen]);

  // Persist local reviewer Q&A, assumptions, and verification edits across reloads
  const isFirstOverlayMountRef = useRef(true);
  const skipNextOverlaySaveRef = useRef(false);
  useEffect(() => {
    if (isFirstOverlayMountRef.current) {
      isFirstOverlayMountRef.current = false;
      return;
    }
    if (skipNextOverlaySaveRef.current) {
      skipNextOverlaySaveRef.current = false;
      return;
    }
    setDirtyFeedbackSinceExport(true);
    if (saveReviewerOverlay(doc)) {
      setHasLocalOverlay(true);
      setOverlaySaveFailed(false);
    } else {
      setOverlaySaveFailed(true);
    }
  }, [doc.id, doc.qa, doc.assumptions, doc.verification]);

  const handleChangeReadingDepth = useCallback(
    (nextDepth: ReadingDepth) => {
      if (nextDepth === readingDepth) return;
      setReadingDepth(nextDepth);
      showToast(
        nextDepth === 'skim'
          ? 'Switched to Expert Skim — compact layout & collapsed guides.'
          : 'Switched to Guided reading — full mental models & walkthrough guide.',
        'info'
      );
    },
    [readingDepth, setReadingDepth, showToast]
  );

  const toggleReadingDepth = useCallback(() => {
    handleChangeReadingDepth(readingDepth === 'skim' ? 'guided' : 'skim');
  }, [handleChangeReadingDepth, readingDepth]);

  const dismissOtherOverlays = useCallback(() => {
    setHelpOpen(false);
    setPresentOpen(false);
    setDisplayMenuOpen(false);
    setExportMenuOpen(false);
  }, []);

  const { handleTogglePalette, handleToggleAi, handleOpenPalette, handleOpenAi } =
    useShellOverlayToggles({
      blockingConfirmOpen: resetNotesConfirmOpen,
      paletteOpen,
      aiOpen,
      setPaletteOpen,
      setAiOpen,
      dismissOtherOverlays,
    });

  useWorkspaceShortcuts({
    anyOverlayOpen:
      presentOpen ||
      helpOpen ||
      aiOpen ||
      paletteOpen ||
      debuggerOverlayOpen ||
      displayMenuOpen ||
      exportMenuOpen ||
      resetNotesConfirmOpen,
    blockingOverlayOpen: resetNotesConfirmOpen,
    paletteOpen,
    aiOpen,
    canGoBack: Boolean(lastNav),
    onTogglePalette: handleTogglePalette,
    onToggleAi: handleToggleAi,
    onGoBack: handleGoBack,
    onOpenPresent: useCallback(() => setPresentOpen(true), []),
    onOpenHelp: useCallback(() => setHelpOpen(true), []),
  });

  const review = useWorkspaceReviewActions({
    doc,
    isAuthorMode: false,
    aiSettings,
    bridgeOnline: false,
    reviewSession,
    setReviewSession,
    updateDoc: setDoc,
    setHighlightedQaId,
    showToast,
    touchUpdatedAt: false,
  });

  const handleUpdateAiSettings = (next: AISettings) => {
    setAiSettings(next);
    saveAISettings(next);
  };

  const openAiWithPrompt = (prompt?: string, contextLabel?: string) => {
    if (resetNotesConfirmOpen) return;
    handleOpenAi();
    if (prompt) setQueuedPrompt({ prompt, contextLabel, nonce: Date.now() });
  };

  const handleExportReviewPatch = useCallback(() => {
    const { summary } = exportStandaloneReviewFeedbackPatch(doc, baseDoc, reviewSession);
    setDirtyFeedbackSinceExport(false);
    showToast(summary, 'success');
  }, [doc, baseDoc, reviewSession, showToast]);

  const handleImportReviewPatch = useCallback(
    async (file: File) => {
      try {
        const rawText = await file.text();
        const outcome = parseDroppedWorkspaceFile(file.name, rawText);
        if (outcome.kind === 'error') {
          showToast(outcome.message, 'error');
          return;
        }
        if (outcome.kind !== 'review-patch') {
          showToast(
            'Expected a .review.json review feedback file with notes, Q&A, risk, verification, or recall feedback.',
            'error'
          );
          return;
        }
        const patch = outcome.patch;
        const previewResult = applyReviewFeedbackPatchToDocument(doc, patch);
        const recallResult = importPatchRecallResults(doc.id, patch);
        const combinedResult = {
          ...previewResult,
          ...recallResult,
        };
        setDoc((prev) => applyReviewFeedbackPatchToDocument(prev, patch).document);
        setReviewSession((prev) => mergeReviewSessionFeedbackPatch(prev, patch));
        showToast(formatReviewFeedbackMergeSummary(combinedResult, patch), 'success');
      } catch {
        showToast('Could not read review feedback file.', 'error');
      }
    },
    [doc, showToast]
  );

  const handleRetrySave = useCallback(() => {
    const sessionOk = saveReviewSession(doc.id, reviewSession) !== false;
    setSessionSaveFailed(!sessionOk);

    const shouldSaveOverlay = overlaySaveFailed || hasLocalOverlay;
    let overlayOk = true;
    if (shouldSaveOverlay) {
      overlayOk = saveReviewerOverlay(doc);
      if (overlayOk) {
        setHasLocalOverlay(true);
        setOverlaySaveFailed(false);
      } else {
        setOverlaySaveFailed(true);
      }
    }

    if (sessionOk && overlayOk) {
      showToast('Saved local review progress to browser storage.', 'success');
    } else {
      showToast(
        'Browser storage is still unavailable. Export your feedback (.review.json) to keep a backup.',
        'error'
      );
    }
  }, [doc, hasLocalOverlay, overlaySaveFailed, reviewSession, showToast]);

  const persistenceError =
    sessionSaveFailed && overlaySaveFailed
      ? 'Could not save review progress or local notes to browser storage. Your changes are still in memory — retry or export feedback.'
      : overlaySaveFailed
        ? 'Could not save local notes to browser storage. Your notes are still in memory — retry or export feedback.'
        : sessionSaveFailed
          ? 'Could not save review progress to browser storage. Your changes are still in memory — retry or export feedback.'
          : undefined;

  useEffect(() => {
    if (!persistenceError) return;
    const warnOnClose = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnOnClose);
    return () => window.removeEventListener('beforeunload', warnOnClose);
  }, [persistenceError]);

  const handleDownloadClarityJson = useCallback(() => {
    exportClarityJson(baseDoc);
    showToast('Downloaded original briefing (.clarity.json)', 'success');
  }, [baseDoc, showToast]);

  const confirmResetLocalNotes = useCallback(() => {
    setResetNotesConfirmOpen(false);
    clearStoredReviewerOverlay(baseDoc.id);
    const hasOverlayDiff =
      doc.qa !== baseDoc.qa ||
      doc.assumptions !== baseDoc.assumptions ||
      doc.verification !== baseDoc.verification;
    if (hasOverlayDiff) {
      skipNextOverlaySaveRef.current = true;
    }
    const resetSession = loadReviewSession(baseDoc);
    lastSkippedSessionRef.current = resetSession;
    setDoc(baseDoc);
    setReviewSession(resetSession);
    setHasLocalOverlay(false);
    setDirtyFeedbackSinceExport(false);
    setSessionSaveFailed(false);
    setOverlaySaveFailed(false);
    showToast('Cleared local reviewer notes and restored original briefing.', 'info');
  }, [baseDoc, doc.assumptions, doc.qa, doc.verification, showToast]);

  const aiProviderLabel = getProviderDisplayLabel(aiSettings);
  const vcsMeta = getVcsDisplayMeta(doc.vcs.type);

  const hasConcepts = doc.concepts.length > 0 || (doc.conceptProposals?.length ?? 0) > 0;
  const hasTraces = doc.traces.length > 0;
  const visibleTabs = useMemo(
    () =>
      NAV_TABS.filter((tab) => {
        if (!hasConcepts && tab.id === 'concepts') return false;
        if (!hasTraces && (tab.id === 'flow' || tab.id === 'debugger')) return false;
        return true;
      }),
    [hasConcepts, hasTraces]
  );
  const visibleTabIds = useMemo(() => visibleTabs.map((t) => t.id), [visibleTabs]);
  const visibleTabIdSet = useMemo(() => new Set<TabId>(visibleTabIds), [visibleTabIds]);
  const isActiveTabVisible = visibleTabIdSet.has(activeTab);
  const effectiveActiveTab: TabId = isActiveTabVisible ? activeTab : 'overview';
  const notifiedHiddenTabRef = useRef<TabId | null>(null);

  useTabScrollPreservation(workspaceRef, effectiveActiveTab, doc.id, false);

  useEffect(() => {
    if (!isActiveTabVisible) {
      if (notifiedHiddenTabRef.current !== activeTab) {
        notifiedHiddenTabRef.current = activeTab;
        showToast('That section is not included in this briefing.', 'info');
      }
      setActiveTab('overview');
    } else {
      notifiedHiddenTabRef.current = null;
    }
  }, [activeTab, isActiveTabVisible, setActiveTab, showToast]);

  const handleSelectVisibleTab = useCallback(
    (tab: TabId) => {
      if (!visibleTabIdSet.has(tab)) {
        showToast('That section is not included in this briefing.', 'info');
        return;
      }
      setActiveTab(tab);
    },
    [setActiveTab, showToast, visibleTabIdSet]
  );

  const handleOpenVisibleConcepts = useCallback(
    (conceptId?: string, options?: { openProposals?: boolean }) => {
      if (!visibleTabIdSet.has('concepts')) {
        showToast('That section is not included in this briefing.', 'info');
        return;
      }
      handleOpenConcepts(conceptId, options);
    },
    [handleOpenConcepts, showToast, visibleTabIdSet]
  );

  const handleOpenVisibleFlowGraph = useCallback(() => {
    if (!visibleTabIdSet.has('flow')) {
      showToast('That section is not included in this briefing.', 'info');
      return;
    }
    handleOpenFlowGraph();
  }, [handleOpenFlowGraph, showToast, visibleTabIdSet]);

  return (
    <ClarityTooltipProvider>
      <GlossaryProvider
        terms={doc.glossary ?? []}
        readingDepth={readingDepth}
        onJumpToConcept={handleOpenVisibleConcepts}
        onJumpToAnchor={handleJumpToAnchor}
      >
        <div className="cc-app-shell flex bg-[var(--cc-bg-canvas)] text-[var(--cc-text-primary)] overflow-hidden">
      <SkipToContentLink targetId="main-content" />

      <WorkspaceSidebarRail
        doc={doc}
        tabs={visibleTabs}
        activeTab={effectiveActiveTab}
        tabBadges={review.tabBadges}
        auditBadgeTone={review.auditBadgeTone}
        reviewedFilesCount={review.checkedFileSet.size}
        onSelectTab={handleSelectVisibleTab}
      />

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
      <header className="shrink-0 min-h-11 cc-safe-pt-header border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]/90 backdrop-blur-md px-2 sm:px-3.5 lg:px-4 flex items-center justify-between gap-1 sm:gap-2 overflow-x-clip">
        <div className="flex xl:hidden items-center gap-2 min-w-0 flex-1">
          <BrandMark titleClassName="hidden sm:inline" />
          <span className="hidden sm:inline text-[var(--cc-border-strong)] select-none">/</span>
          <ClarityTooltip
            label={`${vcsMeta.label} · ${doc.vcs.changelistId} — ${doc.title}`}
          >
            <div
              role="group"
              tabIndex={0}
              aria-label={`Active briefing: ${vcsMeta.label} ${doc.vcs.changelistId} — ${doc.title}`}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-xs text-[var(--cc-text-secondary)] min-w-0 max-w-[180px] sm:max-w-[240px] overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cc-focus-ring)]"
            >
              <VcsBadge type={doc.vcs.type} compact />
              <span className="font-mono text-[var(--cc-text-primary)] font-medium min-w-0 truncate">
                {doc.vcs.changelistId}
              </span>
            </div>
          </ClarityTooltip>
        </div>

        <div className="hidden xl:flex items-center gap-2 min-w-0">
          <span className="text-xs font-medium text-[var(--cc-text-muted)] shrink-0">
            Briefing
          </span>
          <span className="text-[var(--cc-border-strong)] select-none" aria-hidden="true">
            /
          </span>
          <span className="text-xs font-semibold text-[var(--cc-text-primary)] truncate">
            {TAB_LABELS[effectiveActiveTab]}
          </span>
          <span
            aria-hidden="true"
            className="w-px h-3.5 bg-[var(--cc-border-subtle)] shrink-0 mx-0.5"
          />
          <span
            className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[var(--cc-text-muted)] shrink-0"
            aria-label={`${doc.vcs.stats?.filesChanged ?? doc.files.length} files changed, ${doc.vcs.stats?.additions ?? 0} additions, ${doc.vcs.stats?.deletions ?? 0} deletions`}
          >
            <span>{doc.vcs.stats?.filesChanged ?? doc.files.length}f</span>
            <span className="text-[var(--cc-positive)]">+{doc.vcs.stats?.additions ?? 0}</span>
            <span className="text-[var(--cc-danger)]">−{doc.vcs.stats?.deletions ?? 0}</span>
          </span>
        </div>

        <StandaloneHeaderToolbar
          theme={theme}
          aiOpen={aiOpen}
          aiProviderLabel={aiProviderLabel}
          exportMenuOpen={exportMenuOpen}
          hasLocalOverlay={hasLocalProgress}
          hasUnexportedFeedback={dirtyFeedbackSinceExport}
          onExportMenuOpenChange={setExportMenuOpen}
          displayMenuOpen={displayMenuOpen}
          onDisplayMenuOpenChange={setDisplayMenuOpen}
          readingDepth={readingDepth}
          onChangeReadingDepth={handleChangeReadingDepth}
          onOpenPalette={handleOpenPalette}
          onToggleTheme={onToggleTheme}
          onExportReviewPatch={handleExportReviewPatch}
          onImportReviewPatch={(file) => void handleImportReviewPatch(file)}
          onDownloadClarityJson={handleDownloadClarityJson}
          onRequestResetLocalNotes={() => setResetNotesConfirmOpen(true)}
          onOpenPresent={() => setPresentOpen(true)}
          onToggleAi={handleToggleAi}
        />
      </header>

      <WorkspaceNavTabs
        variant="mobile"
        tabs={visibleTabs}
        activeTab={effectiveActiveTab}
        tabBadges={review.tabBadges}
        auditBadgeTone={review.auditBadgeTone}
        onSelectTab={handleSelectVisibleTab}
      />

      <JumpBackBar
        lastNav={lastNav}
        historyCount={navHistory.length}
        onGoBack={handleGoBack}
        onDismiss={clearNavHistory}
      />

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 min-h-0 overflow-hidden relative focus:outline-none"
      >
        <div
          ref={workspaceRef}
          id={`nav-panel-${effectiveActiveTab}`}
          role="tabpanel"
          aria-labelledby={
            isWideNav ? `nav-tab-${effectiveActiveTab}` : `nav-tab-mobile-${effectiveActiveTab}`
          }
          className="h-full w-full"
        >
          <ErrorBoundary key={effectiveActiveTab} label={TAB_LABELS[effectiveActiveTab]}>
            {effectiveActiveTab === 'overview' && (
              <OverviewView
                doc={doc}
                isAuthorMode={false}
                visibleTabIds={visibleTabIds}
                reviewSession={reviewSession}
                glossaryTarget={glossaryTarget}
                onStartTrace={handleStartTrace}
                onJumpToTraceStep={handleJumpToStep}
                onJumpToFile={(fileId) => handleJumpToFile(fileId)}
                onOpenConcepts={handleOpenVisibleConcepts}
                onOpenFlowGraph={handleOpenVisibleFlowGraph}
                onOpenDiff={handleOpenDiff}
                onOpenAudit={handleOpenAudit}
                onOpenPresentation={() => setPresentOpen(true)}
                onOpenExport={() => setExportMenuOpen(true)}
                onOpenQa={handleOpenQa}
                onOpenAi={(seed) => openAiWithPrompt(seed)}
                onJumpToAnchor={handleJumpToAnchor}
                onUpdateDocMeta={() => {}}
              />
            )}

            {effectiveActiveTab === 'concepts' && (
              <ConceptsView
                doc={doc}
                selectedConceptId={selectedConceptId}
                isAuthorMode={false}
                generatingProposalId={null}
                scanningProposals={false}
                checkedConceptIds={review.checkedConceptSet}
                onToggleConceptChecked={review.toggleReviewedConcept}
                onSelectConcept={setSelectedConceptId}
                onApproveProposal={() => {}}
                onDismissProposal={() => {}}
                onProposeMoreConcepts={() => {}}
                onAddCustomProposal={() => {}}
                onUpdateConcept={() => {}}
                onDeleteConcept={() => {}}
                onJumpToTraceStep={handleJumpToTraceStepId}
                onOpenFileInDiff={handleJumpToFile}
                onOpenFileInDebugger={handleJumpToFileInDebugger}
                onStartPinpoint={handleStartPinpoint}
                onSwitchTab={handleSelectVisibleTab}
                onAskAboutConcept={(prompt, label) => openAiWithPrompt(prompt, label)}
              />
            )}

            {effectiveActiveTab === 'flow' && (
              <FlowGraphView
                doc={doc}
                activeTraceId={activeTraceId}
                activeStepIndex={activeStepIndex}
                onJumpToDebugger={handleJumpToStep}
                onOpenDebugger={() => handleStartTrace('')}
                onJumpToConcept={handleOpenVisibleConcepts}
                onAskAboutBlock={(prompt, label) => openAiWithPrompt(prompt, label)}
              />
            )}

            {effectiveActiveTab === 'diff' && (
              <DiffBrowserView
                doc={doc}
                activeFileId={activeDiffFileId}
                diffTarget={diffTarget}
                shortcutsDisabled={
                  presentOpen ||
                  helpOpen ||
                  aiOpen ||
                  paletteOpen ||
                  displayMenuOpen ||
                  exportMenuOpen ||
                  resetNotesConfirmOpen
                }
                onOverlayChange={setDebuggerOverlayOpen}
                checkedFileIds={review.checkedFileSet}
                needsFollowUpFileIds={review.needsFollowUpFileSet}
                aiProviderLabel={aiProviderLabel}
                isAuthorMode={false}
                onSelectFileId={setActiveDiffFileId}
                onToggleFileReviewed={review.toggleReviewedFile}
                onToggleNeedsFollowUp={review.toggleNeedsFollowUpFile}
                onJumpToConcept={handleOpenVisibleConcepts}
                onJumpToQa={handleOpenQa}
                onOpenAuditRisks={() => handleOpenAudit('assumptions')}
                onStepInDebugger={handleJumpToStep}
                onAskAboutCode={(prompt, label) => openAiWithPrompt(prompt, label)}
                onAddQaAtLine={handleAddQaAtLine}
                onCreateQaInline={review.handleAddQa}
                onUpdateRiskStatus={review.handleUpdateRiskStatus}
                onUpdateRiskMitigation={review.handleUpdateRiskMitigation}
              />
            )}

            {effectiveActiveTab === 'debugger' && (
              <DebuggerView
                doc={doc}
                activeTraceId={activeTraceId}
                activeStepIndex={activeStepIndex}
                debuggerTarget={debuggerTarget}
                externalPinpoint={pendingPinpoint}
                onClearExternalPinpoint={() => setPendingPinpoint(null)}
                shortcutsDisabled={
                  presentOpen ||
                  helpOpen ||
                  aiOpen ||
                  paletteOpen ||
                  displayMenuOpen ||
                  exportMenuOpen ||
                  resetNotesConfirmOpen
                }
                onOverlayChange={setDebuggerOverlayOpen}
                checkedFileIds={review.checkedFileSet}
                aiProviderLabel={aiProviderLabel}
                onToggleFileReviewed={review.toggleReviewedFile}
                isAuthorMode={false}
                generatingTraces={false}
                onSelectTrace={handleSelectTrace}
                onSelectStep={setActiveStepIndex}
                onGenerateTraces={() => {}}
                onUpdateTrace={() => {}}
                onAddTrace={() => {}}
                onDeleteTrace={() => {}}
                onJumpToBranch={handleJumpToBranch}
                onJumpToConcept={handleOpenVisibleConcepts}
                onJumpToQa={handleOpenQa}
                onOpenAuditRisks={() => handleOpenAudit('assumptions')}
                onOpenInDiff={handleOpenDiff}
                onOpenFlowGraph={handleOpenVisibleFlowGraph}
                onAskAboutCode={(prompt, label) => openAiWithPrompt(prompt, label)}
                onAddQaAtLine={handleAddQaAtLine}
                onCreateQaInline={review.handleAddQa}
                onUpdateRiskStatus={review.handleUpdateRiskStatus}
                onUpdateRiskMitigation={review.handleUpdateRiskMitigation}
              />
            )}

            {effectiveActiveTab === 'audit' && (
              <ReviewReadinessView
                doc={doc}
                isAuthorMode={false}
                auditingRisks={false}
                aiProviderLabel={aiProviderLabel}
                reviewSession={reviewSession}
                subtabRequest={auditSubtabReq}
                highlightedAssumptionId={highlightedAssumptionId}
                baseAssumptions={baseDoc.assumptions}
                onFeedbackExported={() => setDirtyFeedbackSinceExport(false)}
                onActiveSubtabChange={setActiveAuditSubtab}
                onUpdateReviewSession={setReviewSession}
                onUpdateDoc={(updater) => setDoc(updater)}
                onJumpToAnchor={handleJumpToAnchor}
                onJumpToFile={(fileId) => handleJumpToFile(fileId)}
                onJumpToQa={handleOpenQa}
                onJumpToTab={(tab) => handleSelectVisibleTab(tab === 'readiness' ? 'audit' : tab)}
                onShowToast={showToast}
              />
            )}

            {effectiveActiveTab === 'qa' && (
              <QAView
                doc={doc}
                highlightedQaId={highlightedQaId}
                pendingAnchor={pendingQaAnchor}
                isAuthorMode={false}
                answeringQaId={review.answeringQaId}
                aiProviderLabel={aiProviderLabel}
                onClearPendingAnchor={() => setPendingQaAnchor(null)}
                onAddQa={review.handleAddQa}
                onUpdateQa={review.handleUpdateQa}
                onDeleteQa={review.handleDeleteQa}
                onAskAiToAnswer={(qa) => void review.handleAskAiToAnswer(qa)}
                onTogglePin={review.handleTogglePin}
                onJumpToAnchor={handleJumpToAnchor}
                onStartPinpoint={handleStartPinpoint}
              />
            )}
          </ErrorBoundary>

          <ScrollControls
            rootRef={workspaceRef}
            activeKey={`${effectiveActiveTab}:${doc.id}:${selectedConceptId ?? ''}:${activeDiffFileId ?? ''}:${activeTraceId}:${activeAuditSubtab}`}
            aiDrawerOpen={aiOpen}
            hidden={
              presentOpen ||
              helpOpen ||
              paletteOpen ||
              displayMenuOpen ||
              exportMenuOpen ||
              debuggerOverlayOpen ||
              resetNotesConfirmOpen
            }
          />
        </div>
      </main>

      <WorkspaceFooter
        statusLabel="Offline briefing"
        statusActive={false}
        showStatusDot={false}
        aiProviderLabel={aiProviderLabel}
        persistenceLabel={
          persistenceError
            ? 'Unsaved local changes'
            : hasLocalProgress
              ? 'Local reviewer notes saved'
              : 'Review progress saved locally'
        }
        persistenceError={persistenceError}
        onRetrySave={persistenceError ? handleRetrySave : undefined}
        onExportBackup={persistenceError ? handleExportReviewPatch : undefined}
        backupLabel="Export feedback"
        onOpenHelp={() => setHelpOpen(true)}
        extraActions={
          persistenceError && hasLocalProgress ? (
            <button
              type="button"
              onClick={() => setResetNotesConfirmOpen(true)}
              className="cc-touch-pill underline"
            >
              Reset Local Notes
            </button>
          ) : !persistenceError && dirtyFeedbackSinceExport ? (
            <span className="text-[var(--cc-signal)]">Unexported feedback</span>
          ) : undefined
        }
      />
      </div>

      {(paletteOpen || paletteEverOpened) && (
        <CommandPalette
          open={paletteOpen}
          doc={doc}
          theme={theme}
          readingDepth={readingDepth}
          visibleTabIds={visibleTabIds}
          onClose={() => setPaletteOpen(false)}
          onJumpToFile={handleJumpToFile}
          onJumpToTraceStep={handleJumpToStep}
          onJumpToConcept={handleOpenVisibleConcepts}
          onJumpToGlossaryTerm={handleJumpToGlossaryTerm}
          onJumpToQa={handleOpenQa}
          onOpenTab={handleSelectVisibleTab}
          onOpenAuditSubtab={handleOpenAudit}
          onOpenPresentation={() => setPresentOpen(true)}
          onOpenAi={handleOpenAi}
          onToggleTheme={onToggleTheme}
          onToggleReadingDepth={toggleReadingDepth}
          onOpenHelp={() => setHelpOpen(true)}
        />
      )}

      {presentOpen && (
        <PresentationMode
          open={presentOpen}
          doc={doc}
          isAuthorMode={false}
          onClose={() => setPresentOpen(false)}
          onUpdateSlides={() => {}}
          onCaptureQuestion={(question, askedBy, anchor) =>
            review.handleAddQa({
              question,
              askedBy,
              role: 'local',
              status: 'unanswered',
              tags: ['live-presentation'],
              anchor,
            })
          }
        />
      )}

      {(aiOpen || aiEverOpened) && (
        <AIAgentDrawer
          open={aiOpen}
          doc={doc}
          settings={aiSettings}
          bridgeOnline={false}
          bridgeTools={OFFLINE_BRIDGE_TOOLS}
          isAuthorMode={false}
          queuedPrompt={queuedPrompt}
          openSettingsNonce={0}
          onClose={() => setAiOpen(false)}
          onUpdateSettings={handleUpdateAiSettings}
          onSaveReplyToQa={(q, a, label) =>
            review.handleAddQa({
              question: q,
              askedBy: 'Reviewer + Local AI',
              role: 'local',
              status: 'answered',
              tags: ['ai-assisted'],
              anchor: label ? { label } : undefined,
              answer: a,
            })
          }
          onProposeConceptFromText={() => {}}
          onPromoteRisk={review.handlePromoteRisk}
          onScanProposals={() => {}}
        />
      )}

      <ShortcutsHelpModal
        open={helpOpen}
        isAuthorMode={false}
        visibleTabIds={visibleTabIds}
        onClose={() => setHelpOpen(false)}
        onSelectTab={handleSelectVisibleTab}
      />

      <ConfirmDialog
        open={resetNotesConfirmOpen}
        title="Reset local reviewer notes?"
        description="This clears your locally saved Q&A additions, risk flags, and verification edits for this briefing and restores the original embedded bundle."
        confirmLabel="Reset Local Notes"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={confirmResetLocalNotes}
        onCancel={() => setResetNotesConfirmOpen(false)}
      />

      <ToastBanner theme={theme} />
        </div>
      </GlossaryProvider>
    </ClarityTooltipProvider>
  );
}

export function StandaloneRoot() {
  const [embedded] = useState<EmbeddedLoadResult>(() => loadEmbeddedDocument());
  const [loadedDoc, setLoadedDoc] = useState<ClarityDocument | null>(() => embedded.doc);
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme(STANDALONE_THEME_STORAGE_KEY));
  const shouldPersistThemeRef = useRef(false);

  useEffect(() => {
    const shouldPersist = shouldPersistThemeRef.current;
    shouldPersistThemeRef.current = false;
    applyTheme(theme, STANDALONE_THEME_STORAGE_KEY, { persist: shouldPersist });
  }, [theme]);

  useEffect(() => {
    const handleThemeEvent = (e: Event) => {
      const detail = (e as CustomEvent<ThemeMode>).detail;
      const nextTheme: ThemeMode | null =
        detail === 'dark' || detail === 'light'
          ? detail
          : document.documentElement.dataset.theme === 'light'
            ? 'light'
            : document.documentElement.dataset.theme === 'dark'
              ? 'dark'
              : null;
      if (nextTheme) {
        setTheme((prev) => (prev === nextTheme ? prev : nextTheme));
      }
    };
    window.addEventListener('code-clarity:theme', handleThemeEvent);
    return () => window.removeEventListener('code-clarity:theme', handleThemeEvent);
  }, []);

  const toggleTheme = useCallback(() => {
    shouldPersistThemeRef.current = true;
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  if (!loadedDoc) {
    return (
      <StandaloneEmptyState
        initialError={embedded.error}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenDocument={setLoadedDoc}
      />
    );
  }

  return (
    <StandaloneViewer
      key={loadedDoc.id}
      baseDoc={loadedDoc}
      theme={theme}
      onToggleTheme={toggleTheme}
    />
  );
}

const rootEl = typeof document !== 'undefined' ? document.getElementById('root') : null;
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary label="Code Clarity Briefing">
        <StandaloneRoot />
      </ErrorBoundary>
    </StrictMode>
  );
}
