import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import {
  BookOpen,
  BugPlay,
  FileDiff,
  GitFork,
  HelpCircle,
  LayoutDashboard,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import type { ClarityDocument, CodeAnchor, CodeFile, ReviewFeedbackPatch, TraceStep } from '@shared/schema';
import type { AuditSubtabId } from '@/components/OverviewView';
import type { DiffBrowserTarget } from '@/components/DiffBrowserView';
import type { DebuggerTarget, ExternalPinpointRequest } from '@/components/DebuggerView';
import type { ReadinessTab, ReviewSessionState } from '@/components/ReviewReadinessView';
import { formatHashRoute, parseHashRoute, type HashTab } from '@/lib/urlHash';

export { formatHashRoute, parseHashRoute, type HashRoute, type HashTab } from '@/lib/urlHash';

export type TabId = HashTab;

export interface NavTabDefinition {
  id: TabId;
  label: string;
  fullLabel: string;
  description: string;
  icon: LucideIcon;
}

export const TAB_LABELS: Record<TabId, string> = {
  overview: 'Overview',
  concepts: 'Concepts',
  flow: 'Flow Graph',
  diff: 'Diff Browser',
  debugger: 'Debugger',
  audit: 'Audit & Review',
  qa: 'Q&A',
};

export const NAV_TABS: readonly NavTabDefinition[] = [
  {
    id: 'overview',
    label: 'Overview',
    fullLabel: TAB_LABELS.overview,
    description: 'Executive summary, risks, and review progress',
    icon: LayoutDashboard,
  },
  {
    id: 'concepts',
    label: 'Concepts',
    fullLabel: TAB_LABELS.concepts,
    description: 'Core domain concepts and visual mental models',
    icon: BookOpen,
  },
  {
    id: 'flow',
    label: 'Flow',
    fullLabel: TAB_LABELS.flow,
    description: 'Big-picture execution graph and call tree',
    icon: GitFork,
  },
  {
    id: 'diff',
    label: 'Diff',
    fullLabel: TAB_LABELS.diff,
    description: 'File-by-file code diffs, critical risks, and notes',
    icon: FileDiff,
  },
  {
    id: 'debugger',
    label: 'Debugger',
    fullLabel: TAB_LABELS.debugger,
    description: 'Step-by-step code walkthrough with variable state',
    icon: BugPlay,
  },
  {
    id: 'audit',
    label: 'Audit',
    fullLabel: TAB_LABELS.audit,
    description: 'Blast radius, assumptions, decisions, and sign-off',
    icon: ShieldCheck,
  },
  {
    id: 'qa',
    label: 'Q&A',
    fullLabel: TAB_LABELS.qa,
    description: 'Code-anchored questions and reviewer discussion',
    icon: HelpCircle,
  },
] as const;

export const NAV_TAB_IDS: readonly TabId[] = NAV_TABS.map((t) => t.id);

export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);
}

export function getModKey(): '⌘' | 'Ctrl' {
  return isApplePlatform() ? '⌘' : 'Ctrl';
}

export function formatShortcut(macCombo: string): string {
  if (isApplePlatform()) return macCombo;
  if (macCombo.includes('⇧⌘')) {
    return macCombo.replace('⇧⌘', 'Ctrl+Shift+');
  }
  if (macCombo.includes('⌘')) {
    return macCombo.replace('⌘', 'Ctrl+');
  }
  if (macCombo.startsWith('⇧') && macCombo.length > 1) {
    return `Shift+${macCombo.slice(1)}`;
  }
  return macCombo;
}

export interface NavSnapshot {
  tab: TabId;
  label: string;
  selectedConceptId: string | null;
  activeDiffFileId: string | null;
  activeTraceId: string;
  activeStepIndex: number;
  activeAuditSubtab: ReadinessTab;
  highlightedQaId: string | null;
}

const REVIEW_SESSION_PREFIX = 'code-clarity.review-session.v1:';

export function mapAuditSubtab(subtab?: AuditSubtabId | string): ReadinessTab {
  if (!subtab || subtab === 'change-map') return 'change-map';
  if (subtab === 'revisions') return 'sign-off';
  if (
    subtab === 'assumptions' ||
    subtab === 'decisions' ||
    subtab === 'verification' ||
    subtab === 'sign-off'
  ) {
    return subtab;
  }
  return 'change-map';
}

export function defaultReviewSession(doc: ClarityDocument): ReviewSessionState {
  return {
    checkedFileIds: [],
    needsFollowUpFileIds: [],
    checkedConceptIds: [],
    verdict: 'comment',
    exportFormat: doc.vcs.type === 'perforce' ? 'swarm' : 'github',
    reviewerNotes: '',
  };
}

export function loadReviewSession(doc: ClarityDocument): ReviewSessionState {
  try {
    const raw = localStorage.getItem(`${REVIEW_SESSION_PREFIX}${doc.id}`);
    if (!raw) return defaultReviewSession(doc);
    const parsed = JSON.parse(raw) as Partial<ReviewSessionState>;
    const checkedFileIds = Array.isArray(parsed.checkedFileIds)
      ? parsed.checkedFileIds.filter((id): id is string => typeof id === 'string')
      : [];
    const checkedSet = new Set(checkedFileIds);
    const needsFollowUpFileIds = Array.isArray(parsed.needsFollowUpFileIds)
      ? parsed.needsFollowUpFileIds.filter(
          (id): id is string => typeof id === 'string' && !checkedSet.has(id)
        )
      : [];
    return {
      ...defaultReviewSession(doc),
      ...parsed,
      checkedFileIds,
      needsFollowUpFileIds,
      checkedConceptIds: Array.isArray(parsed.checkedConceptIds)
        ? parsed.checkedConceptIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return defaultReviewSession(doc);
  }
}

/**
 * Merges per-file triage state (`checkedFileIds`, `needsFollowUpFileIds`) and
 * `checkedConceptIds` from an imported `.review.json` feedback patch into a
 * `ReviewSessionState`, keeping `checkedFileIds` and `needsFollowUpFileIds`
 * mutually exclusive and staying backward-compatible when `needsFollowUpFileIds`
 * is omitted in legacy `.review.json` files.
 */
export function mergeReviewSessionFeedbackPatch(
  prev: ReviewSessionState,
  patch: Pick<ReviewFeedbackPatch, 'checkedFileIds' | 'needsFollowUpFileIds' | 'checkedConceptIds'>
): ReviewSessionState {
  const checkedSet = new Set(prev.checkedFileIds);
  const followUpSet = new Set(prev.needsFollowUpFileIds ?? []);
  const conceptSet = new Set(prev.checkedConceptIds);

  const patchChecked = Array.isArray(patch.checkedFileIds)
    ? patch.checkedFileIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  const patchCheckedSet = new Set(patchChecked);

  for (const id of patchChecked) {
    checkedSet.add(id);
    followUpSet.delete(id);
  }

  const patchFollowUp = Array.isArray(patch.needsFollowUpFileIds)
    ? patch.needsFollowUpFileIds.filter(
        (id): id is string => typeof id === 'string' && id.length > 0 && !patchCheckedSet.has(id)
      )
    : [];

  for (const id of patchFollowUp) {
    followUpSet.add(id);
    checkedSet.delete(id);
  }

  if (Array.isArray(patch.checkedConceptIds)) {
    for (const id of patch.checkedConceptIds) {
      if (typeof id === 'string' && id.length > 0) {
        conceptSet.add(id);
      }
    }
  }

  return {
    ...prev,
    checkedFileIds: Array.from(checkedSet),
    needsFollowUpFileIds: Array.from(followUpSet),
    checkedConceptIds: Array.from(conceptSet),
  };
}

export function saveReviewSession(docId: string, session: ReviewSessionState): boolean {
  try {
    localStorage.setItem(`${REVIEW_SESSION_PREFIX}${docId}`, JSON.stringify(session));
    return true;
  } catch {
    return false;
  }
}

export function clearReviewSession(docId: string): void {
  try {
    localStorage.removeItem(`${REVIEW_SESSION_PREFIX}${docId}`);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

/**
 * Shared WAI-ARIA tablist keyboard handler implementing roving focus
 * with ArrowLeft, ArrowRight, Home, and End.
 */
export function handleTablistKeyDown<T extends string>(
  e: ReactKeyboardEvent<HTMLElement>,
  tabIds: readonly T[],
  currentIndex: number,
  onSelect: (id: T) => void,
  focusTab: (id: T) => void
): void {
  if (tabIds.length === 0) return;

  let nextIndex: number | null = null;
  if (e.key === 'ArrowRight') {
    nextIndex = (currentIndex + 1) % tabIds.length;
  } else if (e.key === 'ArrowLeft') {
    nextIndex = (currentIndex - 1 + tabIds.length) % tabIds.length;
  } else if (e.key === 'Home') {
    nextIndex = 0;
  } else if (e.key === 'End') {
    nextIndex = tabIds.length - 1;
  }

  if (nextIndex === null) return;
  e.preventDefault();
  const nextId = tabIds[nextIndex];
  onSelect(nextId);
  focusTab(nextId);
}

export interface GlossaryTarget {
  termKey: string;
  nonce: number;
}

export interface UseWorkspaceNavigationOptions {
  /** Whether URL hash syncing is enabled. Pass false while hydrating to avoid clobbering deep links. */
  syncHash?: boolean;
  /** Optional toast/notification callback for missing or stale navigation targets. */
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

export function useWorkspaceNavigation(
  doc: ClarityDocument,
  options: UseWorkspaceNavigationOptions = {}
) {
  const { syncHash = true, onNotify } = options;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const initialHashRoute = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return parseHashRoute(window.location.hash);
  }, []);

  const [activeTab, setActiveTab] = useState<TabId>(() => initialHashRoute?.tab ?? 'overview');
  const [activeDiffFileId, setActiveDiffFileId] = useState<string | null>(
    () =>
      (initialHashRoute?.tab === 'diff' && initialHashRoute.fileId) ||
      (doc.files[0]?.id ?? null)
  );
  const [diffTarget, setDiffTarget] = useState<DiffBrowserTarget | null>(null);
  const [activeTraceId, setActiveTraceId] = useState<string>(
    () =>
      (initialHashRoute?.tab === 'debugger' && initialHashRoute.traceId) ||
      (doc.traces[0]?.id ?? '')
  );
  const activeTraceIdRef = useRef<string>(activeTraceId);
  activeTraceIdRef.current = activeTraceId;
  const [activeStepIndex, setActiveStepIndex] = useState<number>(() =>
    initialHashRoute?.tab === 'debugger' && typeof initialHashRoute.stepIndex === 'number'
      ? initialHashRoute.stepIndex
      : 0
  );
  const [debuggerTarget, setDebuggerTarget] = useState<DebuggerTarget | null>(null);
  const [pendingPinpoint, setPendingPinpoint] = useState<ExternalPinpointRequest | null>(null);
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(
    () =>
      (initialHashRoute?.tab === 'concepts' && initialHashRoute.conceptId) ||
      (doc.concepts[0]?.id ?? null)
  );
  const [conceptProposalsReq, setConceptProposalsReq] = useState<number>(0);

  useEffect(() => {
    if (activeTab !== 'concepts' && conceptProposalsReq !== 0) {
      setConceptProposalsReq(0);
    }
  }, [activeTab, conceptProposalsReq]);
  const [highlightedQaId, setHighlightedQaId] = useState<string | null>(() =>
    initialHashRoute?.tab === 'qa' && initialHashRoute.qaId ? initialHashRoute.qaId : null
  );
  const [pendingQaAnchor, setPendingQaAnchor] = useState<CodeAnchor | null>(null);
  const [glossaryTarget, setGlossaryTarget] = useState<GlossaryTarget | null>(null);
  const [activeAuditSubtab, setActiveAuditSubtab] = useState<ReadinessTab>(() =>
    initialHashRoute?.tab === 'audit' && initialHashRoute.auditSubtab
      ? mapAuditSubtab(initialHashRoute.auditSubtab)
      : 'change-map'
  );
  const [auditSubtabReq, setAuditSubtabReq] = useState<{
    subtab: ReadinessTab;
    nonce: number;
  } | null>(() =>
    initialHashRoute?.tab === 'audit' && initialHashRoute.auditSubtab
      ? {
          subtab: mapAuditSubtab(initialHashRoute.auditSubtab),
          nonce: 1,
        }
      : null
  );

  // Keep navHistory in both React state and a ref so handleGoBack never calls
  // navigation state setters inside a React state updater (StrictMode pure).
  const [navHistory, setNavHistory] = useState<NavSnapshot[]>([]);
  const navHistoryRef = useRef<NavSnapshot[]>([]);

  const pushNavSnapshot = useCallback(() => {
    const snapshot: NavSnapshot = {
      tab: activeTab,
      label: TAB_LABELS[activeTab],
      selectedConceptId,
      activeDiffFileId,
      activeTraceId,
      activeStepIndex,
      activeAuditSubtab,
      highlightedQaId,
    };
    const next = [...navHistoryRef.current.slice(-7), snapshot];
    navHistoryRef.current = next;
    setNavHistory(next);
  }, [
    activeTab,
    selectedConceptId,
    activeDiffFileId,
    activeTraceId,
    activeStepIndex,
    activeAuditSubtab,
    highlightedQaId,
  ]);

  const handleGoBack = useCallback(() => {
    const current = navHistoryRef.current;
    if (current.length === 0) return;
    const last = current[current.length - 1];
    const next = current.slice(0, -1);
    navHistoryRef.current = next;
    setNavHistory(next);
    setActiveTab(last.tab);
    setSelectedConceptId(last.selectedConceptId);
    setActiveDiffFileId(last.activeDiffFileId);
    setActiveTraceId(last.activeTraceId);
    setActiveStepIndex(last.activeStepIndex);
    setActiveAuditSubtab(last.activeAuditSubtab);
    setHighlightedQaId(last.highlightedQaId);
    setDiffTarget(null);
    setDebuggerTarget(null);
    setPendingPinpoint(null);
    setGlossaryTarget(null);
    setConceptProposalsReq(0);
  }, []);

  const clearNavHistory = useCallback(() => {
    navHistoryRef.current = [];
    setNavHistory([]);
  }, []);

  const applyHashRoute = useCallback((hash: string) => {
    const route = parseHashRoute(hash);
    if (!route) return;
    setActiveTab(route.tab);
    if (route.tab === 'concepts' && route.conceptId) {
      setSelectedConceptId(route.conceptId);
      setConceptProposalsReq(0);
    } else if (route.tab === 'diff' && route.fileId) {
      setActiveDiffFileId(route.fileId);
      setDiffTarget({ fileId: route.fileId, nonce: Date.now() });
    } else if (route.tab === 'debugger' && route.traceId) {
      setActiveTraceId(route.traceId);
      if (typeof route.stepIndex === 'number') {
        setActiveStepIndex(route.stepIndex);
      }
    } else if (route.tab === 'audit' && route.auditSubtab) {
      const mapped = mapAuditSubtab(route.auditSubtab);
      setActiveAuditSubtab(mapped);
      setAuditSubtabReq({ subtab: mapped, nonce: Date.now() });
    } else if (route.tab === 'qa' && route.qaId) {
      setHighlightedQaId(route.qaId);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHashChange = () => applyHashRoute(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [applyHashRoute]);

  useEffect(() => {
    if (!syncHash || typeof window === 'undefined') return;
    const nextHash = formatHashRoute({
      tab: activeTab,
      conceptId: activeTab === 'concepts' ? (selectedConceptId ?? undefined) : undefined,
      fileId: activeTab === 'diff' ? (activeDiffFileId ?? undefined) : undefined,
      traceId: activeTab === 'debugger' ? activeTraceId || undefined : undefined,
      stepIndex: activeTab === 'debugger' ? activeStepIndex : undefined,
      auditSubtab: activeTab === 'audit' ? activeAuditSubtab : undefined,
      qaId: activeTab === 'qa' ? (highlightedQaId ?? undefined) : undefined,
    });
    if (window.location.hash !== nextHash) {
      try {
        window.history.replaceState(null, '', nextHash);
      } catch {
        // Ignore in restricted iframe/sandbox contexts
      }
    }
  }, [
    syncHash,
    activeTab,
    selectedConceptId,
    activeDiffFileId,
    activeTraceId,
    activeStepIndex,
    activeAuditSubtab,
    highlightedQaId,
  ]);

  const handleStartTrace = useCallback(
    (traceId: string) => {
      pushNavSnapshot();
      setActiveTraceId(traceId);
      setActiveStepIndex(0);
      setDebuggerTarget(null);
      setPendingPinpoint(null);
      // Always switch to debugger even when traceId is '' (empty-trace Debugger navigation)
      setActiveTab('debugger');
    },
    [pushNavSnapshot]
  );

  const handleJumpToStep = useCallback(
    (traceId: string, stepIndex: number) => {
      pushNavSnapshot();
      setActiveTraceId(traceId);
      setActiveStepIndex(stepIndex);
      setDebuggerTarget(null);
      setPendingPinpoint(null);
      setActiveTab('debugger');
    },
    [pushNavSnapshot]
  );

  const handleJumpToTraceStepId = useCallback(
    (stepId: string): boolean => {
      for (const trace of doc.traces) {
        const idx = trace.steps.findIndex((s) => s.id === stepId);
        if (idx !== -1) {
          pushNavSnapshot();
          setActiveTraceId(trace.id);
          setActiveStepIndex(idx);
          setDebuggerTarget(null);
          setPendingPinpoint(null);
          setActiveTab('debugger');
          return true;
        }
      }
      onNotifyRef.current?.(
        'Referenced trace step is no longer present in this brief.',
        'info'
      );
      return false;
    },
    [doc.traces, pushNavSnapshot]
  );

  const handleJumpToFile = useCallback(
    (fileId: string, line?: number) => {
      const resolvedFile = doc.files.find((f) => f.id === fileId || f.path === fileId);
      if (!resolvedFile) {
        onNotifyRef.current?.('Referenced file is no longer present in this brief.', 'info');
        return;
      }
      pushNavSnapshot();
      setPendingPinpoint(null);
      setActiveDiffFileId(resolvedFile.id);
      setDiffTarget({ fileId: resolvedFile.id, line, nonce: Date.now() });
      setActiveTab('diff');
    },
    [doc.files, pushNavSnapshot]
  );

  const handleJumpToFileInDebugger = useCallback(
    (fileId: string, line?: number) => {
      const resolvedFile = doc.files.find((f) => f.id === fileId || f.path === fileId);
      if (!resolvedFile) {
        onNotifyRef.current?.(
          'Referenced file is no longer present in this brief.',
          'info'
        );
        return;
      }
      const resolvedId = resolvedFile.id;
      pushNavSnapshot();
      setPendingPinpoint(null);
      if (line !== undefined) {
        for (const trace of doc.traces) {
          const exactIdx = trace.steps.findIndex(
            (s) => s.fileId === resolvedId && line >= s.startLine && line <= s.endLine
          );
          if (exactIdx !== -1) {
            setActiveTraceId(trace.id);
            setActiveStepIndex(exactIdx);
            setDebuggerTarget({ fileId: resolvedId, line, nonce: Date.now() });
            setActiveTab('debugger');
            return;
          }
        }
      } else {
        for (const trace of doc.traces) {
          const idx = trace.steps.findIndex((s) => s.fileId === resolvedId);
          if (idx !== -1) {
            setActiveTraceId(trace.id);
            setActiveStepIndex(idx);
            setDebuggerTarget({ fileId: resolvedId, nonce: Date.now() });
            setActiveTab('debugger');
            return;
          }
        }
      }
      // Works seamlessly even for untraced files (e.g., header/config files)
      setDebuggerTarget({ fileId: resolvedId, line, nonce: Date.now() });
      setActiveTab('debugger');
    },
    [doc.files, doc.traces, pushNavSnapshot]
  );

  const handleStartPinpoint = useCallback(
    (req: ExternalPinpointRequest) => {
      pushNavSnapshot();
      setDebuggerTarget({ fileId: req.fileId, nonce: Date.now() });
      setPendingPinpoint(req);
      setActiveTab('debugger');
    },
    [pushNavSnapshot]
  );

  const handleJumpToBranch = useCallback(
    (targetTraceId: string, targetStepId?: string) => {
      const targetTrace = doc.traces.find((t) => t.id === targetTraceId);
      if (!targetTrace) return;
      pushNavSnapshot();
      setActiveTraceId(targetTrace.id);
      if (targetStepId) {
        const idx = targetTrace.steps.findIndex((s) => s.id === targetStepId);
        setActiveStepIndex(idx >= 0 ? idx : 0);
      } else {
        setActiveStepIndex(0);
      }
      setDebuggerTarget(null);
      setPendingPinpoint(null);
      setActiveTab('debugger');
    },
    [doc.traces, pushNavSnapshot]
  );

  const handleOpenConcepts = useCallback(
    (conceptId?: string, options?: { openProposals?: boolean }) => {
      pushNavSnapshot();
      if (conceptId) setSelectedConceptId(conceptId);
      setConceptProposalsReq(options?.openProposals ? Date.now() : 0);
      setActiveTab('concepts');
    },
    [pushNavSnapshot]
  );

  const handleOpenFlowGraph = useCallback(() => {
    pushNavSnapshot();
    setActiveTab('flow');
  }, [pushNavSnapshot]);

  const handleOpenDiff = useCallback(
    (fileId?: string, line?: number) => {
      pushNavSnapshot();
      if (fileId) {
        setActiveDiffFileId(fileId);
        setDiffTarget({ fileId, line, nonce: Date.now() });
      } else {
        setDiffTarget(null);
      }
      setActiveTab('diff');
    },
    [pushNavSnapshot]
  );

  const handleOpenAudit = useCallback(
    (subtab?: AuditSubtabId) => {
      if (activeTab !== 'audit') pushNavSnapshot();
      if (subtab) {
        const mapped = mapAuditSubtab(subtab);
        setActiveAuditSubtab(mapped);
        setAuditSubtabReq({ subtab: mapped, nonce: Date.now() });
      }
      setActiveTab('audit');
    },
    [activeTab, pushNavSnapshot]
  );

  const handleOpenQa = useCallback(
    (qaId?: string) => {
      pushNavSnapshot();
      if (qaId) setHighlightedQaId(qaId);
      setActiveTab('qa');
    },
    [pushNavSnapshot]
  );

  const handleJumpToGlossaryTerm = useCallback(
    (termKey: string) => {
      if (activeTab !== 'overview') pushNavSnapshot();
      setActiveTab('overview');
      setGlossaryTarget((prev) => ({
        termKey,
        nonce: prev ? prev.nonce + 1 : 1,
      }));
    },
    [activeTab, pushNavSnapshot]
  );

  const handleJumpToAnchor = useCallback(
    (anchor: CodeAnchor) => {
      if (anchor.stepId) {
        for (const trace of doc.traces) {
          const idx = trace.steps.findIndex((s) => s.id === anchor.stepId);
          if (idx !== -1) {
            pushNavSnapshot();
            setActiveTraceId(trace.id);
            setActiveStepIndex(idx);
            if (anchor.fileId && anchor.startLine) {
              setDebuggerTarget({
                fileId: anchor.fileId,
                line: anchor.startLine,
                nonce: Date.now(),
              });
            } else {
              setDebuggerTarget(null);
            }
            setActiveTab('debugger');
            return;
          }
        }
      }
      if (anchor.conceptId && doc.concepts.some((c) => c.id === anchor.conceptId)) {
        handleOpenConcepts(anchor.conceptId);
        return;
      }
      const resolvedFile =
        doc.files.find((f) => f.id === anchor.fileId) ??
        (anchor.filePath
          ? doc.files.find(
              (f) =>
                f.path === anchor.filePath ||
                f.path.split('/').pop()?.toLowerCase() ===
                  anchor.filePath?.split('/').pop()?.toLowerCase()
            )
          : undefined);
      if (resolvedFile) {
        handleJumpToFile(resolvedFile.id, anchor.startLine);
        return;
      }
      onNotifyRef.current?.(
        'Referenced code location is no longer present in this brief.',
        'info'
      );
    },
    [doc.concepts, doc.files, doc.traces, handleJumpToFile, handleOpenConcepts, pushNavSnapshot]
  );

  const handleAddQaAtLine = useCallback(
    (file: CodeFile, lineNumber: number, step?: TraceStep) => {
      pushNavSnapshot();
      setPendingQaAnchor({
        fileId: file.id,
        filePath: file.path,
        startLine: lineNumber,
        traceId: activeTraceId,
        stepId: step?.id,
        label: `${file.path.split('/').pop()}:${lineNumber}`,
      });
      setActiveTab('qa');
    },
    [activeTraceId, pushNavSnapshot]
  );

  const handleSelectTrace = useCallback((traceId: string) => {
    setActiveTraceId(traceId);
    setActiveStepIndex(0);
    setDebuggerTarget(null);
    setPendingPinpoint(null);
  }, []);

  const resetForDocument = useCallback(
    (
      nextDoc: ClarityDocument,
      resetOptions?: { preserveRoute?: boolean; resetTab?: boolean }
    ) => {
      const preserveRoute = resetOptions?.preserveRoute ?? false;
      const resetTab = resetOptions?.resetTab ?? !preserveRoute;

      setActiveTraceId((prev) => {
        if (preserveRoute && prev && nextDoc.traces.some((t) => t.id === prev)) {
          return prev;
        }
        return nextDoc.traces[0]?.id ?? '';
      });

      setActiveStepIndex((prev) => {
        if (!preserveRoute) return 0;
        const matchedTrace =
          nextDoc.traces.find((t) => t.id === activeTraceIdRef.current) ?? nextDoc.traces[0];
        if (!matchedTrace || matchedTrace.steps.length === 0) return 0;
        return Math.max(0, Math.min(prev, matchedTrace.steps.length - 1));
      });

      setSelectedConceptId((prev) => {
        if (preserveRoute && prev && nextDoc.concepts.some((c) => c.id === prev)) {
          return prev;
        }
        return nextDoc.concepts[0]?.id ?? null;
      });

      setActiveDiffFileId((prev) => {
        if (preserveRoute && prev && nextDoc.files.some((f) => f.id === prev)) {
          return prev;
        }
        return nextDoc.files[0]?.id ?? null;
      });

      setDiffTarget(null);
      setDebuggerTarget(null);
      setPendingPinpoint(null);
      setGlossaryTarget(null);
      setConceptProposalsReq(0);
      if (!preserveRoute) {
        setHighlightedQaId(null);
        setPendingQaAnchor(null);
      }
      if (resetTab) {
        setActiveTab('overview');
      }
      navHistoryRef.current = [];
      setNavHistory([]);
    },
    []
  );

  return {
    activeTab,
    setActiveTab,
    activeDiffFileId,
    setActiveDiffFileId,
    diffTarget,
    setDiffTarget,
    activeTraceId,
    setActiveTraceId,
    activeStepIndex,
    setActiveStepIndex,
    debuggerTarget,
    setDebuggerTarget,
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
    setGlossaryTarget,
    activeAuditSubtab,
    setActiveAuditSubtab,
    auditSubtabReq,
    setAuditSubtabReq,
    navHistory,
    lastNav: navHistory[navHistory.length - 1] ?? null,
    pushNavSnapshot,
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
  };
}

/**
 * Preserves `[data-scroll-primary="true"]` scrollTop per tab across tab switches,
 * supporting both synchronous views and lazy-loaded Suspense views without reading
 * scrollTop in post-commit cleanup (which would clobber the outgoing tab with 0).
 */
export function useTabScrollPreservation(
  workspaceRef: RefObject<HTMLElement | null>,
  activeTab: TabId,
  docId: string,
  hydrating = false
): void {
  const scrollByTabRef = useRef<Partial<Record<TabId, number>>>({});

  useEffect(() => {
    scrollByTabRef.current = {};
  }, [docId]);

  useEffect(() => {
    const root = workspaceRef.current;
    if (!root) return;
    const onScroll = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (target && target.getAttribute('data-scroll-primary') === 'true') {
        scrollByTabRef.current[activeTab] = target.scrollTop;
      }
    };
    root.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      root.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, [workspaceRef, activeTab]);

  useLayoutEffect(() => {
    if (hydrating) return;
    const saved = scrollByTabRef.current[activeTab];
    if (typeof saved !== 'number' || saved <= 0) return;

    const root = workspaceRef.current;
    if (!root) return;

    const applySavedScroll = (): boolean => {
      const primary = root.querySelector<HTMLElement>('[data-scroll-primary="true"]');
      if (!primary) return false;
      primary.scrollTop = saved;
      return true;
    };

    if (applySavedScroll()) return;
    if (typeof MutationObserver === 'undefined') return;

    const observer = new MutationObserver(() => {
      if (applySavedScroll()) {
        observer.disconnect();
      }
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [workspaceRef, activeTab, hydrating]);
}
