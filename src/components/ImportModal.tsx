import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import {
  AlertTriangle,
  CheckCircle2,
  FileJson,
  FileText,
  FolderOpen,
  GitBranch,
  GitPullRequest,
  History,
  RefreshCw,
  Server,
  X,
} from 'lucide-react';
import type { ClarityDocument } from '@shared/schema';
import { parseUnifiedDiff } from '@shared/diffParser';
import { applyRevisionDiff } from '@shared/revisionDiff';
import { parseAndValidateClarityDocument } from '@shared/validate';
import { cn } from '@/lib/cn';
import { handleTablistKeyDown } from '@/lib/workspaceShell';
import { VcsBadge } from './shell/VcsBadge';
import { ImportVcsForm } from './import/ImportVcsForm';
import { RevisionMetadataStrip } from './import/RevisionMetadataStrip';
import { SavedBundlesTab } from './import/SavedBundlesTab';
import {
  clearP4ConnectionProfile,
  deleteSavedBundleApi,
  fetchSavedBundleDoc,
  getDefaultImportTab,
  getOrderedImportSources,
  isNumericPrInput,
  loadLastGitRepo,
  loadP4ConnectionProfile,
  loadPreferredVcs,
  loadRecentGitRepos,
  maybeAutoDraftImport,
  postVcsEndpoint,
  removeRecentGitRepo,
  renameSavedBundleApi,
  saveLastGitRepo,
  saveP4ConnectionProfile,
  savePreferredVcs,
  type ImportModalProps,
  type ImportSourceGroup,
  type ImportTab,
  type SavedBundleSummary,
} from './import/importHelpers';

export type { ImportModalProps };

const SOURCE_GROUP_META: ReadonlyArray<{
  group: ImportSourceGroup;
  title: string;
  headerClass: string;
  activeTabClass: string;
}> = [
  {
    group: 'git',
    title: 'Git',
    headerClass: 'text-[var(--cc-accent)]',
    activeTabClass:
      'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]',
  },
  {
    group: 'perforce',
    title: 'Perforce',
    headerClass: 'text-[var(--cc-violet)]',
    activeTabClass:
      'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)]',
  },
  {
    group: 'files',
    title: 'Files & Diffs',
    headerClass: 'text-[var(--cc-text-muted)]',
    activeTabClass:
      'border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)]',
  },
];

export function ImportModal({
  open,
  mode = 'load',
  baseDoc,
  bridgeOnline,
  bridgeTools,
  probingBridge = false,
  onRefreshBridge,
  onClose,
  onLoadedDocument,
}: ImportModalProps) {
  const isRevision = mode === 'revision' && Boolean(baseDoc);
  const [tab, setTab] = useState<ImportTab>(() =>
    getDefaultImportTab({
      isRevision,
      bridgeOnline,
      bridgeTools,
      baseDoc,
      preferredVcs: loadPreferredVcs(),
    })
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bridgeRetryFeedback, setBridgeRetryFeedback] = useState<{
    tone: 'connected' | 'offline';
    message: string;
  } | null>(null);
  const [autoDraftEnabled, setAutoDraftEnabled] = useState(true);

  // Perforce fields (read initial profile lazily on mount via ref to avoid render-body localStorage reads)
  const initialP4ProfileRef = useRef<ReturnType<typeof loadP4ConnectionProfile> | null>(null);
  const getInitialP4Profile = () => {
    if (!initialP4ProfileRef.current) {
      initialP4ProfileRef.current = loadP4ConnectionProfile();
    }
    return initialP4ProfileRef.current;
  };
  const [p4Cl, setP4Cl] = useState('');
  const [p4Cwd, setP4Cwd] = useState(() => getInitialP4Profile().cwd);
  const [p4Port, setP4Port] = useState(() => getInitialP4Profile().port);
  const [p4Client, setP4Client] = useState(() => getInitialP4Profile().client);
  const [p4User, setP4User] = useState(() => getInitialP4Profile().user);
  const [hasSavedP4Profile, setHasSavedP4Profile] = useState(() => {
    const profile = getInitialP4Profile();
    return Boolean(profile.cwd || profile.port || profile.client || profile.user);
  });

  // Git fields (never hardcode a developer-specific absolute path)
  const [gitRepo, setGitRepo] = useState<string>(() => loadLastGitRepo());
  const [gitTarget, setGitTarget] = useState('HEAD');
  const [recentGitRepos, setRecentGitRepos] = useState<string[]>(() => loadRecentGitRepos());

  // GitHub PR fields
  const [prUrlOrNumber, setPrUrlOrNumber] = useState('');
  const [prRepoPath, setPrRepoPath] = useState(() => gitRepo);

  // Paste diff fields
  const [rawDiff, setRawDiff] = useState('');
  const [diffTitle, setDiffTitle] = useState('');

  // Revision metadata fields
  const nextRoundNum = (baseDoc?.revisions?.length ?? 0) + 2;
  const [roundLabel, setRoundLabel] = useState(`Round ${nextRoundNum} (Review Update)`);
  const [revisionSummary, setRevisionSummary] = useState('');
  const [resolvedQaIds, setResolvedQaIds] = useState<string[]>([]);

  // Saved local bundles from /api/bundles
  const [savedBundles, setSavedBundles] = useState<SavedBundleSummary[]>([]);
  const [loadingBundles, setLoadingBundles] = useState(false);

  const [confirmDeleteBundle, setConfirmDeleteBundle] = useState<string | null>(null);
  const [deletingBundle, setDeletingBundle] = useState<string | null>(null);
  const [renamingBundle, setRenamingBundle] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  const tabRefs = useRef<Partial<Record<ImportTab, HTMLButtonElement | null>>>({});
  const wasOpenRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (bridgeOnline) {
      setBridgeRetryFeedback((prev) => (prev?.tone === 'offline' ? null : prev));
    }
  }, [bridgeOnline]);

  // Only initialize defaults on the false -> true open transition so live bridgeTools polls
  // never wipe user-entered form fields while the modal is open.
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      setError(null);
      setBridgeRetryFeedback(null);
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    setTab(
      getDefaultImportTab({
        isRevision,
        bridgeOnline,
        bridgeTools,
        baseDoc,
        preferredVcs: loadPreferredVcs(),
      })
    );
    const loadedRecents = loadRecentGitRepos();
    setRecentGitRepos(loadedRecents);
    const lastRepo = loadLastGitRepo();
    if (lastRepo) {
      setGitRepo((prev) => prev || lastRepo);
      setPrRepoPath((prev) => prev || lastRepo);
    }
    const savedP4 = loadP4ConnectionProfile();
    const hasSavedP4 = Boolean(savedP4.cwd || savedP4.port || savedP4.client || savedP4.user);
    setHasSavedP4Profile(hasSavedP4);
    if (hasSavedP4) {
      setP4Cwd(savedP4.cwd);
      setP4Port(savedP4.port);
      setP4Client(savedP4.client);
      setP4User(savedP4.user);
    }

    setError(null);
    setBridgeRetryFeedback(null);
    setRawDiff('');
    setDiffTitle('');
    setPrUrlOrNumber('');
    setConfirmDeleteBundle(null);
    setRenamingBundle(null);
    setRenameDraft('');
    setRoundLabel(`Round ${(baseDoc?.revisions?.length ?? 0) + 2} (Review Update)`);
    setRevisionSummary('');
    setResolvedQaIds([]);

    if (!bridgeOnline && onRefreshBridge) {
      void onRefreshBridge();
    }
  }, [
    open,
    isRevision,
    baseDoc,
    bridgeOnline,
    bridgeTools,
    onRefreshBridge,
  ]);

  // Fetch local saved bundles when bridge is online and modal opens
  useEffect(() => {
    if (!open || !bridgeOnline || isRevision) return;
    const controller = new AbortController();
    setLoadingBundles(true);
    fetch('/api/bundles', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: SavedBundleSummary[] } | null) => {
        if (!controller.signal.aborted && data?.items) setSavedBundles(data.items);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setLoadingBundles(false);
      });
    return () => {
      controller.abort();
    };
  }, [open, bridgeOnline, isRevision]);

  const handleRemoveRecentGitRepo = (repoPath: string) => {
    const nextRecent = removeRecentGitRepo(repoPath);
    setRecentGitRepos(nextRecent);
  };

  const handleClearP4Profile = () => {
    clearP4ConnectionProfile();
    setHasSavedP4Profile(false);
    setP4Cwd('');
    setP4Port('');
    setP4Client('');
    setP4User('');
  };

  const handleManualRefreshBridge = async (): Promise<boolean | void> => {
    if (!onRefreshBridge || probingBridge) return;
    setBridgeRetryFeedback(null);
    try {
      const connected = await onRefreshBridge();
      if (!isMountedRef.current) return connected;
      if (connected === true) {
        setBridgeRetryFeedback({
          tone: 'connected',
          message: 'Connected to local tools server.',
        });
      } else if (connected === false) {
        setBridgeRetryFeedback({
          tone: 'offline',
          message: 'Still offline — start the local tools server with npm run dev.',
        });
      }
      return connected;
    } catch {
      if (isMountedRef.current) {
        setBridgeRetryFeedback({
          tone: 'offline',
          message: 'Still offline — start the local tools server with npm run dev.',
        });
      }
      return false;
    }
  };

  const commitLoadedDocument = (nextDoc: ClarityDocument) => {
    const accepted = onLoadedDocument(nextDoc);
    if (accepted !== false) {
      onClose();
    }
  };

  const openSavedBundle = async (filename: string) => {
    setError(null);
    setLoading(true);
    try {
      const doc = await fetchSavedBundleDoc(filename);
      commitLoadedDocument(doc);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open bundle');
    } finally {
      setLoading(false);
    }
  };

  const startRenameBundle = (filename: string) => {
    setError(null);
    setConfirmDeleteBundle(null);
    setRenamingBundle(filename);
    setRenameDraft(filename.replace(/\.clarity\.json$/i, ''));
  };

  const commitRenameBundle = async (filename: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setError('Please enter a non-empty filename.');
      return;
    }
    setError(null);
    setSavingRename(true);
    try {
      const nextFilename = await renameSavedBundleApi(filename, trimmed);
      setSavedBundles((prev) =>
        prev
          .map((item) => (item.filename === filename ? { ...item, filename: nextFilename } : item))
          .sort((a, b) => a.filename.localeCompare(b.filename))
      );
      setRenamingBundle(null);
      setRenameDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename bundle');
    } finally {
      setSavingRename(false);
    }
  };

  const deleteSavedBundle = async (filename: string) => {
    setError(null);
    setDeletingBundle(filename);
    try {
      await deleteSavedBundleApi(filename);
      setSavedBundles((prev) => prev.filter((item) => item.filename !== filename));
      setConfirmDeleteBundle(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete bundle');
    } finally {
      setDeletingBundle(null);
    }
  };

  const toggleResolvedQa = (qaId: string) => {
    setResolvedQaIds((prev) =>
      prev.includes(qaId) ? prev.filter((id) => id !== qaId) : [...prev, qaId]
    );
  };

  const applyRevisionOrLoad = (imported: ClarityDocument, allowAutoDraft: boolean) => {
    const nextDoc =
      isRevision && baseDoc
        ? applyRevisionDiff(baseDoc, imported, {
            roundLabel: roundLabel.trim() || `Round ${nextRoundNum}`,
            summary: revisionSummary.trim() || undefined,
            resolvedQaIds,
          })
        : allowAutoDraft
          ? maybeAutoDraftImport(imported, autoDraftEnabled)
          : imported;
    commitLoadedDocument(nextDoc);
  };

  const runPerforceImportRequest = async (opts: {
    changelist: string;
    cwd?: string;
    port?: string;
    client?: string;
    user?: string;
  }) => {
    setError(null);
    setLoading(true);
    try {
      const endpoint = isRevision ? '/api/vcs/revision' : '/api/vcs/p4';
      const payload = isRevision
        ? {
            baseDocument: baseDoc,
            source: 'perforce',
            changelist: opts.changelist || 'default',
            cwd: opts.cwd || undefined,
            port: opts.port || undefined,
            client: opts.client || undefined,
            user: opts.user || undefined,
            roundLabel: roundLabel.trim() || undefined,
            summary: revisionSummary.trim() || undefined,
            resolvedQaIds,
          }
        : {
            changelist: opts.changelist || 'default',
            cwd: opts.cwd || undefined,
            port: opts.port || undefined,
            client: opts.client || undefined,
            user: opts.user || undefined,
          };

      const doc = await postVcsEndpoint(endpoint, payload, 'Perforce import failed');
      saveP4ConnectionProfile({
        cwd: p4Cwd,
        port: p4Port,
        client: p4Client,
        user: p4User,
      });
      setHasSavedP4Profile(
        Boolean(p4Cwd.trim() || p4Port.trim() || p4Client.trim() || p4User.trim())
      );
      savePreferredVcs('perforce');
      commitLoadedDocument(isRevision ? doc : maybeAutoDraftImport(doc, autoDraftEnabled));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Perforce import failed');
    } finally {
      setLoading(false);
    }
  };

  const importPerforce = async (e: React.FormEvent) => {
    e.preventDefault();
    await runPerforceImportRequest({
      changelist: p4Cl.trim() || 'default',
      cwd: p4Cwd.trim() || undefined,
      port: p4Port.trim() || undefined,
      client: p4Client.trim() || undefined,
      user: p4User.trim() || undefined,
    });
  };

  const importGit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = isRevision ? '/api/vcs/revision' : '/api/vcs/git';
      const payload = isRevision
        ? {
            baseDocument: baseDoc,
            source: 'git',
            repoPath: gitRepo.trim(),
            target: gitTarget.trim() || 'HEAD',
            roundLabel: roundLabel.trim() || undefined,
            summary: revisionSummary.trim() || undefined,
            resolvedQaIds,
          }
        : {
            repoPath: gitRepo.trim(),
            target: gitTarget.trim() || 'HEAD',
          };

      const doc = await postVcsEndpoint(endpoint, payload, 'Git import failed');
      saveLastGitRepo(gitRepo);
      setRecentGitRepos(loadRecentGitRepos());
      savePreferredVcs('git');
      commitLoadedDocument(isRevision ? doc : maybeAutoDraftImport(doc, autoDraftEnabled));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Git import failed');
    } finally {
      setLoading(false);
    }
  };

  const importGithubPr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prUrlOrNumber.trim() || (!bridgeTools.gh && isNumericPrInput(prUrlOrNumber))) return;
    setError(null);
    setLoading(true);
    try {
      const repoPath = prRepoPath.trim() || undefined;
      const endpoint = isRevision ? '/api/vcs/revision' : '/api/vcs/github-pr';
      const payload = isRevision
        ? {
            baseDocument: baseDoc,
            source: 'github-pr',
            prUrlOrNumber: prUrlOrNumber.trim(),
            repoPath,
            roundLabel: roundLabel.trim() || undefined,
            summary: revisionSummary.trim() || undefined,
            resolvedQaIds,
          }
        : {
            prUrlOrNumber: prUrlOrNumber.trim(),
            repoPath,
          };
      const doc = await postVcsEndpoint(endpoint, payload, 'GitHub PR import failed');
      if (repoPath) {
        saveLastGitRepo(repoPath);
        setRecentGitRepos(loadRecentGitRepos());
      }
      savePreferredVcs('github-pr');
      commitLoadedDocument(isRevision ? doc : maybeAutoDraftImport(doc, autoDraftEnabled));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub PR import failed');
    } finally {
      setLoading(false);
    }
  };

  const importRawDiff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawDiff.trim()) return;
    const doc = parseUnifiedDiff(rawDiff, { title: diffTitle.trim() || undefined });
    applyRevisionOrLoad(doc, true);
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      if (file.name.endsWith('.json')) {
        const validation = parseAndValidateClarityDocument(text);
        if ('error' in validation) {
          throw new Error(validation.error);
        }
        applyRevisionOrLoad(validation.doc, false);
      } else {
        const doc = parseUnifiedDiff(text, { title: file.name });
        applyRevisionOrLoad(doc, true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse file');
    }
  };

  const openQaItems = (baseDoc?.qa ?? []).filter((q) => !q.resolvedInRevisionId);
  const sourceTabMeta: Record<ImportTab, { label: string; Icon: typeof Server }> = {
    perforce: { label: 'Perforce (p4)', Icon: Server },
    git: { label: 'Git Repo', Icon: GitBranch },
    'github-pr': { label: 'GitHub PR', Icon: GitPullRequest },
    diff: { label: 'Paste Diff / Patch', Icon: FileText },
    bundle: {
      label: isRevision ? 'Upload File' : 'Open File',
      Icon: FileJson,
    },
    'local-bundles': {
      label: `Saved (${savedBundles.length})`,
      Icon: FolderOpen,
    },
  };

  const sourceTabs = getOrderedImportSources({
    isRevision,
    bridgeOnline,
    bridgeTools,
  }).map((source, flatIndex) => ({
    ...source,
    ...sourceTabMeta[source.id],
    flatIndex,
  }));
  const sourceTabIds = sourceTabs.map((t) => t.id);

  // Reconcile active tab if its tab disappears while open (e.g., bridge goes offline while viewing Saved bundles)
  let activeTab: ImportTab = tab;
  if (!sourceTabIds.includes(tab)) {
    const fallbackTab = getDefaultImportTab({
      isRevision,
      bridgeOnline,
      bridgeTools,
      baseDoc,
      preferredVcs: loadPreferredVcs(),
    });
    activeTab = sourceTabIds.includes(fallbackTab) ? fallbackTab : (sourceTabIds[0] ?? 'diff');
  }

  useEffect(() => {
    if (open && activeTab !== tab) {
      setTab(activeTab);
    }
  }, [open, activeTab, tab]);

  const groupOrder: ImportSourceGroup[] = [];
  for (const source of sourceTabs) {
    if (!groupOrder.includes(source.group)) {
      groupOrder.push(source.group);
    }
  }
  const groupMetaById = new Map(SOURCE_GROUP_META.map((meta) => [meta.group, meta]));
  const groupedSourceTabs = groupOrder
    .map((group) => {
      const groupMeta = groupMetaById.get(group);
      if (!groupMeta) return null;
      return {
        ...groupMeta,
        tabs: sourceTabs.filter((source) => source.group === group),
      };
    })
    .filter((cluster): cluster is NonNullable<typeof cluster> =>
      Boolean(cluster && cluster.tabs.length > 0)
    );

  const selectTab = (nextId: ImportTab) => {
    setTab(nextId);
    setError(null);
    setConfirmDeleteBundle(null);
    setRenamingBundle(null);
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      {open && (
        <Dialog.Portal>
          <Dialog.Backdrop className="cc-animate-fade fixed inset-0 z-50 bg-[var(--cc-scrim)] backdrop-blur-sm" />
          <Dialog.Viewport className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
            <Dialog.Popup className="cc-animate-modal w-full max-w-2xl max-h-[90dvh] rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl flex flex-col overflow-hidden">
              <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <Dialog.Title className="font-display text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-2 min-w-0">
                    {isRevision && (
                      <History aria-hidden="true" className="w-4 h-4 text-[var(--cc-positive)] shrink-0" />
                    )}
                    <span className="truncate">
                      {isRevision
                        ? `Upload New Revision Round for ${baseDoc?.vcs.changelistId}`
                        : 'Import Changes or Briefing'}
                    </span>
                    {isRevision && baseDoc && <VcsBadge type={baseDoc.vcs.type} compact />}
                  </Dialog.Title>
                  <Dialog.Description className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                    {isRevision ? (
                      'Updates the file diffs for a new review round while keeping your concepts, traces, risks, and Q&A.'
                    ) : (
                      <>
                        Choose Git, Perforce, or a local diff /{' '}
                        <code className="cc-inline-code">.clarity.json</code> file.
                      </>
                    )}
                  </Dialog.Description>
                </div>
                <Dialog.Close
                  aria-label="Close modal"
                  className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center shrink-0"
                >
                  <X aria-hidden="true" className="w-4 h-4" />
                </Dialog.Close>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto cc-overscroll-contain cc-safe-pb-3">
                {isRevision && (
                  <RevisionMetadataStrip
                    roundLabel={roundLabel}
                    revisionSummary={revisionSummary}
                    openQaItems={openQaItems}
                    resolvedQaIds={resolvedQaIds}
                    onChangeRoundLabel={setRoundLabel}
                    onChangeRevisionSummary={setRevisionSummary}
                    onToggleResolvedQa={toggleResolvedQa}
                  />
                )}

                {/* Always-visible grouped Source Tabs (single WAI-ARIA tablist) */}
                <div
                  role="tablist"
                  aria-label="Import source"
                  className="px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]/40 flex flex-wrap items-stretch gap-2"
                >
                  {groupedSourceTabs.map((cluster) => (
                    <div
                      key={cluster.group}
                      role="presentation"
                      className="flex flex-col gap-1.5 rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]/65 px-2.5 py-2"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'text-[10px] font-semibold uppercase tracking-wider leading-none px-0.5 select-none',
                          cluster.headerClass
                        )}
                      >
                        {cluster.title}
                      </span>
                      <div role="presentation" className="flex flex-wrap items-center gap-1.5">
                        {cluster.tabs.map(
                          ({
                            id,
                            group,
                            label,
                            Icon,
                            ready,
                            statusTag,
                            unavailable,
                            flatIndex,
                          }) => {
                            const active = activeTab === id;
                            const isVcsTab = group === 'git' || group === 'perforce';
                            const showReadyDot = isVcsTab && Boolean(ready) && !statusTag;
                            return (
                              <button
                                key={id}
                                ref={(el) => {
                                  tabRefs.current[id] = el;
                                }}
                                id={`cc-import-tab-${id}`}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                aria-controls={`cc-import-panel-${id}`}
                                tabIndex={active ? 0 : -1}
                                onClick={() => selectTab(id)}
                                onKeyDown={(e) =>
                                  handleTablistKeyDown(
                                    e,
                                    sourceTabIds,
                                    flatIndex,
                                    selectTab,
                                    (nextId) => tabRefs.current[nextId]?.focus()
                                  )
                                }
                                className={cn(
                                  'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                                  active
                                    ? cluster.activeTabClass
                                    : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)]',
                                  unavailable && !active && 'opacity-80 hover:opacity-100'
                                )}
                              >
                                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>{label}</span>
                                {showReadyDot && (
                                  <span
                                    aria-hidden="true"
                                    className="w-1.5 h-1.5 rounded-full bg-[var(--cc-positive)] shrink-0"
                                  />
                                )}
                                {statusTag && (
                                  <span
                                    className={cn(
                                      'text-[10px] font-normal px-1.5 py-0.5 rounded border leading-none',
                                      statusTag === 'URL only'
                                        ? 'bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] border-[var(--cc-signal-border)]'
                                        : 'bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] border-[var(--cc-border-subtle)]'
                                    )}
                                  >
                                    {statusTag}
                                  </span>
                                )}
                              </button>
                            );
                          }
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div
                  id={`cc-import-panel-${activeTab}`}
                  role="tabpanel"
                  aria-labelledby={`cc-import-tab-${activeTab}`}
                  className="p-5 space-y-4"
                >
                  {error && (
                    <div
                      role="alert"
                      className="rounded-lg border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] p-3 text-xs text-[var(--cc-danger)]"
                    >
                      {error}
                    </div>
                  )}

                  {activeTab === 'local-bundles' ? (
                    <SavedBundlesTab
                      savedBundles={savedBundles}
                      loadingBundles={loadingBundles}
                      loading={loading}
                      confirmDeleteBundle={confirmDeleteBundle}
                      deletingBundle={deletingBundle}
                      renamingBundle={renamingBundle}
                      renameDraft={renameDraft}
                      savingRename={savingRename}
                      onOpenBundle={(filename) => void openSavedBundle(filename)}
                      onStartRename={startRenameBundle}
                      onChangeRenameDraft={setRenameDraft}
                      onCommitRename={(filename) => void commitRenameBundle(filename)}
                      onCancelRename={() => {
                        setRenamingBundle(null);
                        setRenameDraft('');
                      }}
                      onRequestDelete={setConfirmDeleteBundle}
                      onConfirmDelete={(filename) => void deleteSavedBundle(filename)}
                      onCancelDelete={() => setConfirmDeleteBundle(null)}
                    />
                  ) : (
                    <ImportVcsForm
                      tab={activeTab}
                      isRevision={isRevision}
                      bridgeOnline={bridgeOnline}
                      bridgeTools={bridgeTools}
                      probingBridge={probingBridge}
                      onRefreshBridge={
                        onRefreshBridge ? () => handleManualRefreshBridge() : undefined
                      }
                      showInlineRetryFeedback={false}
                      onSwitchToPasteDiff={() => selectTab('diff')}
                      loading={loading}
                      autoDraftEnabled={autoDraftEnabled}
                      onChangeAutoDraft={setAutoDraftEnabled}
                      p4Cl={p4Cl}
                      p4Cwd={p4Cwd}
                      p4Port={p4Port}
                      p4Client={p4Client}
                      p4User={p4User}
                      hasSavedP4Profile={hasSavedP4Profile}
                      onChangeP4Cl={setP4Cl}
                      onChangeP4Cwd={setP4Cwd}
                      onChangeP4Port={setP4Port}
                      onChangeP4Client={setP4Client}
                      onChangeP4User={setP4User}
                      onClearP4Profile={handleClearP4Profile}
                      onSubmitPerforce={importPerforce}
                      gitRepo={gitRepo}
                      gitTarget={gitTarget}
                      recentGitRepos={recentGitRepos}
                      onChangeGitRepo={setGitRepo}
                      onChangeGitTarget={setGitTarget}
                      onRemoveRecentGitRepo={handleRemoveRecentGitRepo}
                      onSubmitGit={importGit}
                      prUrlOrNumber={prUrlOrNumber}
                      prRepoPath={prRepoPath}
                      onChangePrUrlOrNumber={setPrUrlOrNumber}
                      onChangePrRepoPath={setPrRepoPath}
                      onSubmitGithubPr={importGithubPr}
                      rawDiff={rawDiff}
                      diffTitle={diffTitle}
                      onChangeRawDiff={setRawDiff}
                      onChangeDiffTitle={setDiffTitle}
                      onSubmitRawDiff={importRawDiff}
                      onFileUpload={(file) => void handleFileUpload(file)}
                    />
                  )}
                </div>
              </div>

              {/* Compact live local-tools status footer */}
              <div className="shrink-0 px-4 sm:px-5 py-2.5 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] space-y-2 text-[11px] text-[var(--cc-text-muted)]">
                {bridgeRetryFeedback && (
                  <div
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                    className={cn(
                      'rounded-lg border px-2.5 py-1.5 text-[11px] flex items-center gap-1.5',
                      bridgeRetryFeedback.tone === 'connected'
                        ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                        : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                    )}
                  >
                    {bridgeRetryFeedback.tone === 'connected' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{bridgeRetryFeedback.message}</span>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'w-2 h-2 rounded-full shrink-0',
                        bridgeOnline ? 'bg-[var(--cc-positive)]' : 'bg-[var(--cc-signal)]'
                      )}
                    />
                    {!bridgeOnline ? (
                      <span className="leading-snug">
                        Local tools server offline — run{' '}
                        <code className="cc-inline-code">npm run dev</code> to pull directly from Git,
                        GitHub, or Perforce, or pick a source above for copy-ready diff commands.
                      </span>
                    ) : (
                      <span className="leading-snug">
                        Git:{' '}
                        <span
                          className={
                            bridgeTools.git
                              ? 'text-[var(--cc-positive)] font-medium'
                              : 'text-[var(--cc-text-muted)]'
                          }
                        >
                          {bridgeTools.git ? 'Ready' : 'Not installed'}
                        </span>
                        {' · '}
                        GitHub:{' '}
                        <span
                          className={
                            bridgeTools.gh
                              ? 'text-[var(--cc-positive)] font-medium'
                              : 'text-[var(--cc-signal)] font-medium'
                          }
                        >
                          {bridgeTools.gh ? 'Ready' : 'URL only'}
                        </span>
                        {' · '}
                        Perforce:{' '}
                        <span
                          className={
                            bridgeTools.p4
                              ? 'text-[var(--cc-positive)] font-medium'
                              : 'text-[var(--cc-text-muted)]'
                          }
                        >
                          {bridgeTools.p4 ? 'Ready' : 'Not installed'}
                        </span>
                      </span>
                    )}
                  </div>
                  {onRefreshBridge && (
                    <button
                      type="button"
                      disabled={probingBridge}
                      onClick={() => void handleManualRefreshBridge()}
                      className="inline-flex items-center gap-1.5 text-[var(--cc-accent)] hover:underline disabled:opacity-50 font-medium shrink-0 cursor-pointer"
                    >
                      <RefreshCw
                        className={cn('w-3 h-3 shrink-0', probingBridge && 'animate-spin')}
                        aria-hidden="true"
                      />
                      <span>{bridgeOnline ? 'Recheck' : 'Retry connection'}</span>
                    </button>
                  )}
                </div>
              </div>
            </Dialog.Popup>
          </Dialog.Viewport>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
