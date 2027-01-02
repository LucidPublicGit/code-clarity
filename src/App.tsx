import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import type { AISettings, AssumptionItem, ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { getProviderDisplayLabel, loadAISettings, saveAISettings } from '@/lib/aiClient';
import { lazyWithReload } from '@/lib/chunkReload';
import {
  applyReviewFeedbackPatchToDocument,
  formatReviewFeedbackMergeSummary,
  importPatchRecallResults,
} from '@/lib/reviewExporter';
import { exportClarityJson, exportStandaloneHtml } from '@/lib/exporter';
import { clearActiveDocument, hasStoredDocumentHint } from '@/lib/storage';
import { parseBundleQueryParam } from '@/lib/urlHash';
import { fetchSavedBundleDoc } from '@/components/import/importHelpers';
import { useDocumentHistory } from '@/lib/useDocumentHistory';
import { GlossaryProvider } from '@/lib/glossaryContext';
import { useReadingDepth, type ReadingDepth } from '@/lib/readingDepth';
import { applyTheme, loadTheme, type ThemeMode } from '@/lib/theme';
import {
  mergeReviewSessionFeedbackPatch,
  TAB_LABELS,
  useTabScrollPreservation,
  useWorkspaceNavigation,
} from '@/lib/workspaceShell';
import { ClarityTooltip, ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { OverviewView } from '@/components/OverviewView';
import { ScrollControls } from '@/components/ScrollControls';
import { ConfirmDialog } from '@/components/readiness/ConfirmDialog';
import {
  AppHeaderToolbar,
  BrandMark,
  DropOverlay,
  exportStandaloneReviewFeedbackPatch,
  getVcsDisplayMeta,
  HydrationSkeleton,
  JumpBackBar,
  LazyViewFallback,
  OnMountEffect,
  parseDroppedWorkspaceFile,
  ShortcutsHelpModal,
  SkipToContentLink,
  ToastBanner,
  useAuthorActions,
  useBridgeProbe,
  useIsDesktop,
  useStudioPersistence,
  useToast,
  useWorkspaceReviewActions,
  useWorkspaceShortcuts,
  VcsBadge,
  WorkspaceFooter,
  WorkspaceNavTabs,
  WorkspaceSidebarRail,
} from '@/components/shell';
import { useShellOverlayToggles } from '@/components/shell/useShellOverlayToggles';

const ConceptsView = lazyWithReload(() =>
  import('@/components/ConceptsView').then((m) => ({ default: m.ConceptsView }))
);
const FlowGraphView = lazyWithReload(() =>
  import('@/components/FlowGraphView').then((m) => ({ default: m.FlowGraphView }))
);
const DiffBrowserView = lazyWithReload(() =>
  import('@/components/DiffBrowserView').then((m) => ({ default: m.DiffBrowserView }))
);
const DebuggerView = lazyWithReload(() =>
  import('@/components/DebuggerView').then((m) => ({ default: m.DebuggerView }))
);
const ReviewReadinessView = lazyWithReload(() =>
  import('@/components/ReviewReadinessView').then((m) => ({ default: m.ReviewReadinessView }))
);
const PresentationMode = lazyWithReload(() =>
  import('@/components/PresentationMode').then((m) => ({ default: m.PresentationMode }))
);
const QAView = lazyWithReload(() => import('@/components/QAView').then((m) => ({ default: m.QAView })));
const CommandPalette = lazyWithReload(() =>
  import('@/components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const AIAgentDrawer = lazyWithReload(() =>
  import('@/components/AIAgentDrawer').then((m) => ({ default: m.AIAgentDrawer }))
);
const EnvironmentModal = lazyWithReload(() =>
  import('@/components/EnvironmentModal').then((m) => ({ default: m.EnvironmentModal }))
);
const ImportModal = lazyWithReload(() =>
  import('@/components/ImportModal').then((m) => ({ default: m.ImportModal }))
);

export function App() {
  const {
    doc,
    setDoc: setHistoryDoc,
    replaceDoc: replaceHistoryDoc,
    undo: historyUndo,
    redo: historyRedo,
    canUndo,
    canRedo,
  } = useDocumentHistory(SAMPLE_UNREAL_CL);

  const initialBundleParam = useMemo(
    () => (typeof window !== 'undefined' ? parseBundleQueryParam(window.location.search) : null),
    []
  );
  const [hydrating, setHydrating] = useState<boolean>(
    () => hasStoredDocumentHint() || Boolean(initialBundleParam)
  );
  const hasUserMutatedDocRef = useRef(false);
  const lastSyncedDocRef = useRef<ClarityDocument>(doc);
  const baselineAssumptionsByDocRef = useRef<Map<string, AssumptionItem[]>>(new Map());
  if (!baselineAssumptionsByDocRef.current.has(doc.id)) {
    baselineAssumptionsByDocRef.current.set(
      doc.id,
      (doc.assumptions ?? []).map((a) => ({ ...a }))
    );
  }
  const studioBaseAssumptions = baselineAssumptionsByDocRef.current.get(doc.id);

  const setDoc = useCallback(
    (next: ClarityDocument | ((prev: ClarityDocument) => ClarityDocument)) => {
      hasUserMutatedDocRef.current = true;
      setHydrating(false);
      setHistoryDoc(next);
    },
    [setHistoryDoc]
  );

  const replaceDoc = useCallback(
    (next: ClarityDocument, fromUser = true) => {
      baselineAssumptionsByDocRef.current.set(
        next.id,
        (next.assumptions ?? []).map((a) => ({ ...a }))
      );
      if (fromUser) {
        hasUserMutatedDocRef.current = true;
        setHydrating(false);
      }
      replaceHistoryDoc(next);
    },
    [replaceHistoryDoc]
  );

  const undo = useCallback(() => {
    hasUserMutatedDocRef.current = true;
    return historyUndo();
  }, [historyUndo]);

  const redo = useCallback(() => {
    hasUserMutatedDocRef.current = true;
    return historyRedo();
  }, [historyRedo]);

  const { showToast } = useToast();
  const isWideNav = useIsDesktop('(min-width: 1280px)');
  const [readingDepth, setReadingDepth] = useReadingDepth();
  const nav = useWorkspaceNavigation(doc, { syncHash: !hydrating, onNotify: showToast });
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
    conceptProposalsReq,
    highlightedQaId,
    setHighlightedQaId,
    pendingQaAnchor,
    setPendingQaAnchor,
    glossaryTarget,
    activeAuditSubtab,
    setActiveAuditSubtab,
    auditSubtabReq,
    setAuditSubtabReq,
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
    resetForDocument,
  } = nav;

  const [mode, setMode] = useState<'author' | 'reviewer'>('author');
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteEverOpened, setPaletteEverOpened] = useState(false);
  const [dirtySinceExport, setDirtySinceExport] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [pendingLoad, setPendingLoad] = useState<{ next: ClarityDocument; message: string; warning: boolean } | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiEverOpened, setAiEverOpened] = useState(false);
  const [aiSettingsNonce, setAiSettingsNonce] = useState(0);
  const pendingAiSettingsRef = useRef(false);
  const [envOpen, setEnvOpen] = useState(false);
  const [envEverOpened, setEnvEverOpened] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [presentOpen, setPresentOpen] = useState(false);
  const [debuggerOverlayOpen, setDebuggerOverlayOpen] = useState(false);
  const [importState, setImportState] = useState<{ open: boolean; mode: 'load' | 'revision' }>({
    open: false,
    mode: 'load',
  });
  const [importEverOpened, setImportEverOpened] = useState(false);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const dragDepthRef = useRef(0);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  const [aiSettings, setAiSettings] = useState<AISettings>(() => loadAISettings());
  const [queuedPrompt, setQueuedPrompt] = useState<{
    prompt: string;
    contextLabel?: string;
    nonce: number;
  } | null>(null);

  const { bridgeOnline, bridgeTools, probingBridge, refreshBridge } = useBridgeProbe(setAiSettings);
  const isAuthorMode = mode === 'author';
  const aiProviderLabel = getProviderDisplayLabel(aiSettings);
  const vcsMeta = getVcsDisplayMeta(doc.vcs.type);

  useEffect(() => {
    applyTheme(theme);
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

  useEffect(() => {
    if (aiOpen) setAiEverOpened(true);
  }, [aiOpen]);

  useEffect(() => {
    if (paletteOpen) setPaletteEverOpened(true);
  }, [paletteOpen]);

  useEffect(() => {
    if (envOpen) setEnvEverOpened(true);
  }, [envOpen]);

  useEffect(() => {
    if (importState.open) setImportEverOpened(true);
  }, [importState.open]);

  const handleAiDrawerMounted = useCallback(() => {
    if (pendingAiSettingsRef.current) {
      pendingAiSettingsRef.current = false;
      setAiSettingsNonce((n) => n + 1);
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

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

  const handleToggleMode = useCallback(() => {
    const nextMode = mode === 'author' ? 'reviewer' : 'author';
    setMode(nextMode);
    showToast(
      nextMode === 'reviewer'
        ? 'Switched to Reviewer preview — authoring and AI generation tools hidden.'
        : 'Switched to Author mode — editing and AI generation enabled.',
      'info'
    );
  }, [mode, showToast]);

  const persistence = useStudioPersistence({
    doc,
    hydrating,
    setHydrating,
    skipInitialHydration: Boolean(initialBundleParam),
    dirtySinceExport,
    setDirtySinceExport,
    hasUserMutatedDocRef,
    lastSyncedDocRef,
    replaceHistoryDoc,
    resetForDocument,
    clearNavHistory,
  });
  const { reviewSession, setReviewSession, saveDraft: saveStudioDraft, resetSaveStatus } = persistence;

  // Support deep-linking directly to a saved bundle via `?bundle=<filename>`
  const bundleDeepLinkLoadedRef = useRef(false);
  useEffect(() => {
    if (!initialBundleParam || bundleDeepLinkLoadedRef.current) return;
    bundleDeepLinkLoadedRef.current = true;
    let cancelled = false;
    void fetchSavedBundleDoc(initialBundleParam)
      .then((loadedDoc) => {
        if (cancelled) return;
        lastSyncedDocRef.current = loadedDoc;
        replaceHistoryDoc(loadedDoc);
        void saveStudioDraft(loadedDoc);
        resetForDocument(loadedDoc, { preserveRoute: true, resetTab: false });
        setDirtySinceExport(false);
        showToast(`Loaded ${loadedDoc.vcs.changelistId} from ${initialBundleParam}`, 'success');
      })
      .catch((err) => {
        if (cancelled) return;
        showToast(
          err instanceof Error
            ? `Could not open ${initialBundleParam}: ${err.message}`
            : `Could not open ${initialBundleParam}`,
          'error'
        );
      })
      .finally(() => {
        if (!cancelled) setHydrating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialBundleParam, replaceHistoryDoc, resetForDocument, saveStudioDraft, showToast]);
  const protectDraft = useRef(false);
  useLayoutEffect(() => {
    protectDraft.current = persistence.needsProtection;
  }, [persistence.needsProtection]);

  useTabScrollPreservation(workspaceRef, activeTab, doc.id, hydrating);

  const markExported = useCallback(() => {
    if (lastSyncedDocRef.current === doc) setDirtySinceExport(false);
  }, [doc]);

  const downloadDraft = () => {
    exportClarityJson(doc);
    markExported();
    showToast('Downloaded portable .clarity.json bundle', 'success');
  };

  const handleUndoWithToast = useCallback(() => {
    if (undo()) showToast('Undid last change', 'info');
  }, [undo, showToast]);

  const handleRedoWithToast = useCallback(() => {
    if (redo()) showToast('Redid last change', 'info');
  }, [redo, showToast]);

  const blockingConfirmOpen = resetConfirmOpen || pendingLoad !== null;

  const shellModalOpen = useMemo(
    () =>
      presentOpen ||
      importState.open ||
      envOpen ||
      helpOpen ||
      paletteOpen ||
      displayMenuOpen ||
      exportMenuOpen ||
      blockingConfirmOpen,
    [
      presentOpen,
      importState.open,
      envOpen,
      helpOpen,
      paletteOpen,
      displayMenuOpen,
      exportMenuOpen,
      blockingConfirmOpen,
    ]
  );
  const externalOverlayOpen = shellModalOpen || aiOpen;
  const anyOverlayOpen = externalOverlayOpen || debuggerOverlayOpen;

  const dismissOtherOverlays = useCallback(() => {
    setHelpOpen(false);
    setEnvOpen(false);
    setImportState((s) => (s.open ? { ...s, open: false } : s));
    setPresentOpen(false);
    setDisplayMenuOpen(false);
    setExportMenuOpen(false);
  }, []);

  const { handleTogglePalette, handleToggleAi, handleOpenPalette, handleOpenAi } =
    useShellOverlayToggles({
      blockingConfirmOpen,
      paletteOpen,
      aiOpen,
      setPaletteOpen,
      setAiOpen,
      dismissOtherOverlays,
    });

  useWorkspaceShortcuts({
    anyOverlayOpen,
    blockingOverlayOpen: blockingConfirmOpen,
    paletteOpen,
    aiOpen,
    canGoBack: Boolean(lastNav),
    isAuthorMode,
    onTogglePalette: handleTogglePalette,
    onToggleAi: handleToggleAi,
    onGoBack: handleGoBack,
    onOpenPresent: useCallback(() => setPresentOpen(true), []),
    onOpenHelp: useCallback(() => setHelpOpen(true), []),
    onUndo: handleUndoWithToast,
    onRedo: handleRedoWithToast,
  });

  const author = useAuthorActions({
    doc,
    aiSettings,
    bridgeOnline,
    activeTraceId,
    selectedConceptId,
    setDoc,
    setActiveTab,
    setSelectedConceptId,
    handleSelectTrace,
    setDirtySinceExport: markExported,
    onUndo: undo,
    showToast,
  });

  const review = useWorkspaceReviewActions({
    doc,
    isAuthorMode,
    aiSettings,
    bridgeOnline,
    reviewSession,
    setReviewSession,
    updateDoc: setDoc,
    setHighlightedQaId,
    onUndo: undo,
    showToast,
    touchUpdatedAt: true,
  });

  const performResetToSample = useCallback(() => {
    setResetConfirmOpen(false);
    setExportMenuOpen(false);
    lastSyncedDocRef.current = SAMPLE_UNREAL_CL;
    resetSaveStatus();
    void clearActiveDocument();
    replaceDoc(SAMPLE_UNREAL_CL, true);
    resetForDocument(SAMPLE_UNREAL_CL, { preserveRoute: false, resetTab: true });
    setDirtySinceExport(false);
    showToast('Reset workspace to sample Unreal CL #63104', 'info');
  }, [replaceDoc, resetForDocument, resetSaveStatus, showToast]);

  const handleUpdateAiSettings = (next: AISettings) => {
    setAiSettings(next);
    saveAISettings(next);
  };

  const loadBriefing = (
    next: ClarityDocument,
    message: string,
    warning = false,
    confirmed = false
  ): boolean => {
    if (protectDraft.current && !confirmed) {
      setPendingLoad({ next, message, warning });
      return false;
    }
    setPendingLoad(null);
    setImportState((prev) => (prev.open ? { open: false, mode: 'load' } : prev));
    replaceDoc(next);
    persistence.saveDraft(next);
    resetForDocument(next, { preserveRoute: false, resetTab: true });
    setDirtySinceExport(false);
    showToast(message, warning ? 'info' : 'success');
    return true;
  };

  const handleLoadDocument = (nextDoc: ClarityDocument): boolean => {
    if (importState.mode !== 'revision') {
      return loadBriefing(
        nextDoc,
        `Loaded ${nextDoc.vcs.changelistId} (${nextDoc.files.length} files)`
      );
    }
    setDoc(nextDoc);
    setActiveAuditSubtab('sign-off');
    setAuditSubtabReq({ subtab: 'sign-off', nonce: Date.now() });
    setActiveTab('audit');
    showToast(
      `Applied revision round (${nextDoc.revisions?.length ?? 1} total rounds)`,
      'success'
    );
    return true;
  };

  const openAiWithPrompt = (prompt?: string, contextLabel?: string) => {
    if (blockingConfirmOpen) return;
    handleOpenAi();
    if (prompt) setQueuedPrompt({ prompt, contextLabel, nonce: Date.now() });
  };

  const handleDropFile = async (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file || pendingLoad) return;
    if (importState.open && importState.mode === 'revision') {
      showToast(
        'Revision mode is open — upload or paste your updated diff inside the Revision dialog instead.',
        'info'
      );
      return;
    }
    try {
      const rawText = await file.text();
      const outcome = parseDroppedWorkspaceFile(file.name, rawText);
      if (outcome.kind === 'review-patch') {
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
        return;
      }
      if (outcome.kind === 'error') {
        showToast(outcome.message, 'error');
        return;
      }

      const nextDoc = outcome.doc;
      setImportState({ open: false, mode: 'load' });
      if (outcome.source === 'diff') {
        loadBriefing(nextDoc, `Loaded diff "${file.name}" (${nextDoc.files.length} files)`);
      } else if (outcome.warnings.length > 0) {
        loadBriefing(nextDoc,
          `Loaded ${nextDoc.vcs.changelistId} (${nextDoc.files.length} files, ${outcome.warnings.length} warning${outcome.warnings.length === 1 ? '' : 's'})`,
          true
        );
      } else {
        loadBriefing(nextDoc, `Loaded ${nextDoc.vcs.changelistId} (${nextDoc.files.length} files)`);
      }
    } catch {
      showToast('Could not parse dropped file. Try Import → Paste Diff / Patch.', 'error');
    }
  };

  return (
    <ClarityTooltipProvider>
      <GlossaryProvider
        terms={doc.glossary ?? []}
        readingDepth={readingDepth}
        onJumpToConcept={handleOpenConcepts}
        onJumpToAnchor={handleJumpToAnchor}
      >
        <div
          className="cc-app-shell flex bg-[var(--cc-bg-canvas)] text-[var(--cc-text-primary)] overflow-hidden"
          onDragEnter={(e) => {
            e.preventDefault();
            if (pendingLoad || (importState.open && importState.mode === 'revision')) return;
            dragDepthRef.current += 1;
            setDragActive(true);
          }}
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={(e) => {
            e.preventDefault();
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) setDragActive(false);
          }}
          onDrop={(e) => void handleDropFile(e)}
        >
      <SkipToContentLink targetId="main-content" />

      <WorkspaceSidebarRail
        doc={doc}
        activeTab={activeTab}
        tabBadges={review.tabBadges}
        auditBadgeTone={review.auditBadgeTone}
        reviewedFilesCount={review.checkedFileSet.size}
        isAuthorMode={isAuthorMode}
        onSelectTab={setActiveTab}
        onOpenImport={() => setImportState({ open: true, mode: 'load' })}
        onToggleMode={handleToggleMode}
      />

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
      <header className="shrink-0 min-h-11 cc-safe-pt-header border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]/90 backdrop-blur-md px-2 sm:px-3.5 lg:px-4 flex items-center justify-between gap-1 sm:gap-2 overflow-x-clip">
        <div className="flex xl:hidden items-center gap-1 sm:gap-2 min-w-0 flex-1">
          <BrandMark titleClassName="hidden sm:inline" />
          <span className="hidden sm:inline text-[var(--cc-border-strong)] select-none">/</span>
          <ClarityTooltip
            label={`${vcsMeta.label} · ${doc.vcs.changelistId} — ${doc.title}`}
          >
            <div
              role="group"
              tabIndex={0}
              aria-label={`Active briefing: ${vcsMeta.label} ${doc.vcs.changelistId} — ${doc.title}`}
              className="inline-flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-2 py-1 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-xs text-[var(--cc-text-secondary)] min-w-0 max-w-[96px] sm:max-w-[200px] lg:max-w-[240px] overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cc-focus-ring)]"
            >
              <VcsBadge type={doc.vcs.type} compact />
              <span className="font-mono text-[var(--cc-text-primary)] font-medium min-w-0 truncate">
                {doc.vcs.changelistId}
              </span>
            </div>
          </ClarityTooltip>
          <ClarityTooltip label="Import from Git, GitHub PR, Perforce, diff, or file">
            <button
              type="button"
              onClick={() => setImportState({ open: true, mode: 'load' })}
              aria-label="Import changes or briefing"
              className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium shrink-0"
            >
              <Upload
                aria-hidden="true"
                className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0"
              />
              <span className="hidden sm:inline">Import</span>
            </button>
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
            {TAB_LABELS[activeTab]}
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

        <AppHeaderToolbar
          isAuthorMode={isAuthorMode}
          hideModeOnWideRail={true}
          canUndo={canUndo}
          canRedo={canRedo}
          theme={theme}
          aiOpen={aiOpen}
          aiProviderLabel={aiProviderLabel}
          bridgeOnline={bridgeOnline}
          dirtySinceExport={dirtySinceExport}
          exportMenuOpen={exportMenuOpen}
          onExportMenuOpenChange={setExportMenuOpen}
          displayMenuOpen={displayMenuOpen}
          onDisplayMenuOpenChange={setDisplayMenuOpen}
          readingDepth={readingDepth}
          onChangeReadingDepth={handleChangeReadingDepth}
          onOpenPalette={handleOpenPalette}
          onUndo={handleUndoWithToast}
          onRedo={handleRedoWithToast}
          onAutoDraft={author.handleAutoDraft}
          onToggleTheme={toggleTheme}
          onToggleMode={handleToggleMode}
          onExportJson={downloadDraft}
          onExportStandaloneHtml={() => {
            showToast('Pre-rendering diagrams & building standalone .clarity.html…', 'info');
            void exportStandaloneHtml(doc)
              .then(() => {
                markExported();
                showToast('Downloaded standalone interactive .clarity.html', 'success');
              })
              .catch((err) => {
                showToast(
                  err instanceof Error ? err.message : 'Standalone HTML export failed',
                  'error'
                );
              });
          }}
          onSaveToLocalBundles={() => void author.handleSaveToLocalBundles()}
          onRequestResetToSample={() => setResetConfirmOpen(true)}
          onOpenPresent={() => setPresentOpen(true)}
          onToggleAi={handleToggleAi}
        />
      </header>

      <WorkspaceNavTabs
        variant="mobile"
        activeTab={activeTab}
        tabBadges={review.tabBadges}
        auditBadgeTone={review.auditBadgeTone}
        onSelectTab={setActiveTab}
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
          id={`nav-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={isWideNav ? `nav-tab-${activeTab}` : `nav-tab-mobile-${activeTab}`}
          className="h-full w-full"
        >
          {hydrating ? (
            <HydrationSkeleton />
          ) : (
            <ErrorBoundary
              key={activeTab}
              label={TAB_LABELS[activeTab]}
              onReset={performResetToSample}
            >
              {activeTab === 'overview' && (
                <OverviewView
                  doc={doc}
                  isAuthorMode={isAuthorMode}
                  isSampleDoc={doc.id === SAMPLE_UNREAL_CL.id}
                  reviewSession={reviewSession}
                  glossaryTarget={glossaryTarget}
                  onStartTrace={handleStartTrace}
                  onJumpToTraceStep={handleJumpToStep}
                  onJumpToFile={(fileId) => handleJumpToFile(fileId)}
                  onOpenConcepts={handleOpenConcepts}
                  onOpenFlowGraph={handleOpenFlowGraph}
                  onOpenDiff={handleOpenDiff}
                  onOpenAudit={handleOpenAudit}
                  onOpenPresentation={() => setPresentOpen(true)}
                  onOpenExport={() => setExportMenuOpen(true)}
                  onOpenImport={() => setImportState({ open: true, mode: 'load' })}
                  onOpenQa={handleOpenQa}
                  onOpenAi={(seed) => openAiWithPrompt(seed)}
                  onJumpToAnchor={handleJumpToAnchor}
                  onUpdateDoc={(updater) => setDoc(updater)}
                  onUpdateDocMeta={(patch) =>
                    setDoc((prev) => ({ ...prev, ...patch, updatedAt: new Date().toISOString() }))
                  }
                  onShowToast={showToast}
                />
              )}

              {activeTab === 'concepts' && (
                <Suspense fallback={<LazyViewFallback />}>
                  <ConceptsView
                    doc={doc}
                    selectedConceptId={selectedConceptId}
                    startWithProposals={conceptProposalsReq > 0}
                    proposalsOpenNonce={conceptProposalsReq}
                    isAuthorMode={isAuthorMode}
                    generatingProposalId={author.generatingProposalId}
                    scanningProposals={author.scanningProposals}
                    checkedConceptIds={review.checkedConceptSet}
                    onToggleConceptChecked={review.toggleReviewedConcept}
                    onSelectConcept={setSelectedConceptId}
                    onApproveProposal={(prop) => void author.handleApproveProposal(prop)}
                    onDismissProposal={author.handleDismissProposal}
                    onProposeMoreConcepts={() => void author.handleScanProposals()}
                    onAddCustomProposal={author.handleAddCustomProposal}
                    onUpdateConcept={author.handleUpdateConcept}
                    onDeleteConcept={author.handleDeleteConcept}
                    onJumpToTraceStep={handleJumpToTraceStepId}
                    onOpenFileInDiff={handleJumpToFile}
                    onOpenFileInDebugger={handleJumpToFileInDebugger}
                    onStartPinpoint={handleStartPinpoint}
                    onSwitchTab={setActiveTab}
                    onAskAboutConcept={(prompt, label) => openAiWithPrompt(prompt, label)}
                  />
                </Suspense>
              )}

              {activeTab === 'flow' && (
                <Suspense fallback={<LazyViewFallback />}>
                  <FlowGraphView
                    doc={doc}
                    activeTraceId={activeTraceId}
                    activeStepIndex={activeStepIndex}
                    onJumpToDebugger={handleJumpToStep}
                    onOpenDebugger={() => handleStartTrace('')}
                    onAutoDraft={isAuthorMode ? author.handleAutoDraft : undefined}
                    onJumpToConcept={handleOpenConcepts}
                    onAskAboutBlock={(prompt, label) => openAiWithPrompt(prompt, label)}
                  />
                </Suspense>
              )}

              {activeTab === 'diff' && (
                <Suspense fallback={<LazyViewFallback />}>
                  <DiffBrowserView
                    doc={doc}
                    activeFileId={activeDiffFileId}
                    diffTarget={diffTarget}
                    shortcutsDisabled={externalOverlayOpen}
                    onOverlayChange={setDebuggerOverlayOpen}
                    checkedFileIds={review.checkedFileSet}
                    needsFollowUpFileIds={review.needsFollowUpFileSet}
                    aiProviderLabel={aiProviderLabel}
                    isAuthorMode={isAuthorMode}
                    onSelectFileId={setActiveDiffFileId}
                    onToggleFileReviewed={review.toggleReviewedFile}
                    onToggleNeedsFollowUp={review.toggleNeedsFollowUpFile}
                    onJumpToConcept={handleOpenConcepts}
                    onJumpToQa={handleOpenQa}
                    onOpenAuditRisks={() => handleOpenAudit('assumptions')}
                    onStepInDebugger={handleJumpToStep}
                    onOpenImport={() => setImportState({ open: true, mode: 'load' })}
                    onAskAboutCode={(prompt, label) => openAiWithPrompt(prompt, label)}
                    onAddQaAtLine={handleAddQaAtLine}
                    onCreateQaInline={review.handleAddQa}
                    onUpdateRiskStatus={review.handleUpdateRiskStatus}
                    onUpdateRiskMitigation={review.handleUpdateRiskMitigation}
                  />
                </Suspense>
              )}

              {activeTab === 'debugger' && (
                <Suspense fallback={<LazyViewFallback />}>
                  <DebuggerView
                    doc={doc}
                    activeTraceId={activeTraceId}
                    activeStepIndex={activeStepIndex}
                    debuggerTarget={debuggerTarget}
                    externalPinpoint={pendingPinpoint}
                    onClearExternalPinpoint={() => setPendingPinpoint(null)}
                    shortcutsDisabled={externalOverlayOpen}
                    onOverlayChange={setDebuggerOverlayOpen}
                    checkedFileIds={review.checkedFileSet}
                    aiProviderLabel={aiProviderLabel}
                    onToggleFileReviewed={review.toggleReviewedFile}
                    isAuthorMode={isAuthorMode}
                    generatingTraces={author.generatingTraces}
                    onSelectTrace={handleSelectTrace}
                    onSelectStep={setActiveStepIndex}
                    onGenerateTraces={() => void author.handleGenerateTraces()}
                    onUpdateTrace={author.handleUpdateTrace}
                    onAddTrace={author.handleAddTrace}
                    onDeleteTrace={author.handleDeleteTrace}
                    onJumpToBranch={handleJumpToBranch}
                    onJumpToConcept={handleOpenConcepts}
                    onJumpToQa={handleOpenQa}
                    onOpenAuditRisks={() => handleOpenAudit('assumptions')}
                    onOpenInDiff={handleOpenDiff}
                    onOpenFlowGraph={handleOpenFlowGraph}
                    onOpenImport={() => setImportState({ open: true, mode: 'load' })}
                    onAskAboutCode={(prompt, label) => openAiWithPrompt(prompt, label)}
                    onAddQaAtLine={handleAddQaAtLine}
                    onCreateQaInline={review.handleAddQa}
                    onUpdateRiskStatus={review.handleUpdateRiskStatus}
                    onUpdateRiskMitigation={review.handleUpdateRiskMitigation}
                  />
                </Suspense>
              )}

              {activeTab === 'audit' && (
                <Suspense fallback={<LazyViewFallback />}>
                  <ReviewReadinessView
                    doc={doc}
                    baseAssumptions={studioBaseAssumptions}
                    isAuthorMode={isAuthorMode}
                    auditingRisks={author.auditingRisks}
                    aiProviderLabel={aiProviderLabel}
                    reviewSession={reviewSession}
                    subtabRequest={auditSubtabReq}
                    highlightedAssumptionId={highlightedAssumptionId}
                    onActiveSubtabChange={setActiveAuditSubtab}
                    onUpdateReviewSession={setReviewSession}
                    onUpdateDoc={(updater) =>
                      setDoc((prev) => ({ ...updater(prev), updatedAt: new Date().toISOString() }))
                    }
                    onRunAiRiskAudit={() => void author.handleRunAiRiskAudit()}
                    onJumpToAnchor={handleJumpToAnchor}
                    onJumpToFile={(fileId) => handleJumpToFile(fileId)}
                    onJumpToQa={handleOpenQa}
                    onJumpToTab={(tab) => setActiveTab(tab === 'readiness' ? 'audit' : tab)}
                    onRequestRevisionUpload={() => setImportState({ open: true, mode: 'revision' })}
                    onShowToast={showToast}
                    onUndo={handleUndoWithToast}
                  />
                </Suspense>
              )}

              {activeTab === 'qa' && (
                <Suspense fallback={<LazyViewFallback />}>
                  <QAView
                    doc={doc}
                    highlightedQaId={highlightedQaId}
                    pendingAnchor={pendingQaAnchor}
                    isAuthorMode={isAuthorMode}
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
                </Suspense>
              )}
            </ErrorBoundary>
          )}

          <ScrollControls
            rootRef={workspaceRef}
            activeKey={`${activeTab}:${doc.id}:${selectedConceptId ?? ''}:${activeDiffFileId ?? ''}:${activeTraceId}:${activeAuditSubtab}`}
            aiDrawerOpen={aiOpen}
            hidden={hydrating || shellModalOpen || debuggerOverlayOpen}
          />
        </div>
      </main>

      <WorkspaceFooter
        statusLabel={bridgeOnline ? 'Local Tools Server · Setup' : 'Offline Viewer · Setup'}
        statusActive={bridgeOnline}
        statusTitle="Inspect local Git, Perforce, and GitHub tools, AI CLIs, and quick setup"
        onStatusClick={() => setEnvOpen(true)}
        aiProviderLabel={aiProviderLabel}
        persistenceLabel={persistence.persistenceLabel}
        dirtySinceExport={dirtySinceExport}
        persistenceError={persistence.persistenceError}
        onRetrySave={async () => {
          if (await persistence.retrySave() === false) showToast('Still unable to save. Download a backup before leaving.', 'error');
        }}
        onExportBackup={persistence.reviewFailed ? () => {
          const { summary } = exportStandaloneReviewFeedbackPatch(doc, doc, reviewSession);
          showToast(summary, 'success');
        } : downloadDraft}
        backupLabel={persistence.reviewFailed ? 'Export feedback' : 'Download draft'}
        onDownloadDraft={persistence.reviewFailed && persistence.draftFailed ? downloadDraft : undefined}
        onOpenHelp={() => setHelpOpen(true)}
      />
      </div>

      {(paletteOpen || paletteEverOpened) && (
        <Suspense fallback={null}>
          <CommandPalette
            open={paletteOpen}
            doc={doc}
            canUndo={isAuthorMode && canUndo}
            canRedo={isAuthorMode && canRedo}
            theme={theme}
            readingDepth={readingDepth}
            isAuthorMode={isAuthorMode}
            onClose={() => setPaletteOpen(false)}
            onJumpToFile={handleJumpToFile}
            onJumpToTraceStep={handleJumpToStep}
            onJumpToConcept={handleOpenConcepts}
            onJumpToGlossaryTerm={handleJumpToGlossaryTerm}
            onJumpToQa={handleOpenQa}
            onOpenTab={setActiveTab}
            onOpenAuditSubtab={handleOpenAudit}
            onOpenPresentation={() => setPresentOpen(true)}
            onOpenAi={handleOpenAi}
            onOpenImport={() => setImportState({ open: true, mode: 'load' })}
            onToggleTheme={toggleTheme}
            onToggleReadingDepth={toggleReadingDepth}
            onToggleMode={handleToggleMode}
            onOpenHelp={() => setHelpOpen(true)}
            onUndo={() => {
              if (isAuthorMode) handleUndoWithToast();
            }}
            onRedo={() => {
              if (isAuthorMode) handleRedoWithToast();
            }}
          />
        </Suspense>
      )}

      {presentOpen && (
        <Suspense fallback={null}>
          <PresentationMode
            open={presentOpen}
            doc={doc}
            isAuthorMode={isAuthorMode}
            onClose={() => setPresentOpen(false)}
            onUpdateSlides={author.handleUpdateSlides}
            onCaptureQuestion={(question, askedBy, anchor) =>
              review.handleAddQa({
                question,
                askedBy,
                role: 'reviewer',
                status: 'unanswered',
                tags: ['live-presentation'],
                anchor,
              })
            }
          />
        </Suspense>
      )}

      {(aiOpen || aiEverOpened) && (
        <Suspense fallback={null}>
          <OnMountEffect onMount={handleAiDrawerMounted} />
          <AIAgentDrawer
            open={aiOpen}
            doc={doc}
            settings={aiSettings}
            bridgeOnline={bridgeOnline}
            bridgeTools={bridgeTools}
            isAuthorMode={isAuthorMode}
            queuedPrompt={queuedPrompt}
            openSettingsNonce={aiSettingsNonce}
            onClose={() => setAiOpen(false)}
            onUpdateSettings={handleUpdateAiSettings}
            onSaveReplyToQa={(q, a, label) =>
              review.handleAddQa({
                question: q,
                askedBy: isAuthorMode ? `${doc.author} + AI` : 'Reviewer + Local AI',
                role: isAuthorMode ? 'author' : 'local',
                status: 'answered',
                tags: ['ai-assisted'],
                anchor: label ? { label } : undefined,
                answer: a,
              })
            }
            onProposeConceptFromText={(title, relevance) => {
              author.handleAddCustomProposal(title, relevance);
              setActiveTab('concepts');
            }}
            onPromoteRisk={review.handlePromoteRisk}
            onScanProposals={() => void author.handleScanProposals()}
          />
        </Suspense>
      )}

      {(envOpen || envEverOpened) && (
        <Suspense fallback={null}>
          <EnvironmentModal
            open={envOpen}
            bridgeOnline={bridgeOnline}
            bridgeTools={bridgeTools}
            probingBridge={probingBridge}
            onRefreshBridge={refreshBridge}
            onClose={() => setEnvOpen(false)}
            onOpenAiSettings={() => {
              if (aiEverOpened) {
                setAiOpen(true);
                setAiSettingsNonce((n) => n + 1);
              } else {
                pendingAiSettingsRef.current = true;
                setAiOpen(true);
              }
            }}
          />
        </Suspense>
      )}

      {(importState.open || importEverOpened) && (
        <Suspense fallback={null}>
          <ImportModal
            open={importState.open}
            mode={importState.mode}
            baseDoc={doc}
            bridgeOnline={bridgeOnline}
            bridgeTools={bridgeTools}
            probingBridge={probingBridge}
            onRefreshBridge={refreshBridge}
            onClose={() => setImportState((prev) => ({ ...prev, open: false }))}
            onLoadedDocument={handleLoadDocument}
          />
        </Suspense>
      )}

      <ShortcutsHelpModal
        open={helpOpen}
        isAuthorMode={isAuthorMode}
        onClose={() => setHelpOpen(false)}
        onSelectTab={setActiveTab}
      />

      <ConfirmDialog
        open={pendingLoad !== null}
        title="Replace current briefing?"
        description={`Loading ${pendingLoad?.next.vcs.changelistId} will replace the current draft and clear undo history. You have unexported or unsaved changes. Download a copy first or cancel to keep your draft.`}
        confirmLabel="Replace briefing"
        cancelLabel="Cancel"
        tone="danger"
        secondaryAction={{
          label: 'Download .clarity.json first',
          onClick: downloadDraft,
        }}
        onConfirm={() => pendingLoad && loadBriefing(pendingLoad.next, pendingLoad.message, pendingLoad.warning, true)}
        onCancel={() => setPendingLoad(null)}
      />

      <ConfirmDialog
        open={resetConfirmOpen}
        title="Reset workspace to Sample CL?"
        description="Resetting clears your local edits, saved IndexedDB draft, and undo history, and reloads the sample Unreal CL #63104."
        confirmLabel="Reset to Sample CL"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={performResetToSample}
        onCancel={() => setResetConfirmOpen(false)}
      />

      <DropOverlay visible={dragActive} />
      <ToastBanner theme={theme} />
        </div>
      </GlossaryProvider>
    </ClarityTooltipProvider>
  );
}

export default App;
