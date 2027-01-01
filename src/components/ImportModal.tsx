import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import {
  FileJson,
  FileText,
  FolderOpen,
  GitBranch,
  GitPullRequest,
  History,
  Server,
  X,
} from 'lucide-react';
import type { ClarityDocument } from '@shared/schema';
import { parseUnifiedDiff } from '@shared/diffParser';
import { applyRevisionDiff } from '@shared/revisionDiff';
import { parseAndValidateClarityDocument } from '@shared/validate';
import { cn } from '@/lib/cn';
import { handleTablistKeyDown } from '@/lib/workspaceShell';
import { ImportVcsForm } from './import/ImportVcsForm';
import { RevisionMetadataStrip } from './import/RevisionMetadataStrip';
import { SavedBundlesTab } from './import/SavedBundlesTab';
import {
  deleteSavedBundleApi,
  fetchSavedBundleDoc,
  getDefaultImportTab,
  getOrderedImportSources,
  isNumericPrInput,
  loadLastGitRepo,
  maybeAutoDraftImport,
  postVcsEndpoint,
  renameSavedBundleApi,
  saveLastGitRepo,
  type ImportModalProps,
  type ImportTab,
  type SavedBundleSummary,
} from './import/importHelpers';

export type { ImportModalProps };

export function ImportModal({
  open,
  mode = 'load',
  baseDoc,
  bridgeOnline,
  bridgeTools,
  onClose,
  onLoadedDocument,
}: ImportModalProps) {
  const isRevision = mode === 'revision' && Boolean(baseDoc);
  const [tab, setTab] = useState<ImportTab>(() =>
    getDefaultImportTab({ isRevision, bridgeOnline, bridgeTools })
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoDraftEnabled, setAutoDraftEnabled] = useState(true);
  const [showUnavailableSources, setShowUnavailableSources] = useState(false);

  // Perforce fields
  const [p4Cl, setP4Cl] = useState('');
  const [p4Cwd, setP4Cwd] = useState('');
  const [p4Port, setP4Port] = useState('');
  const [p4Client, setP4Client] = useState('');
  const [p4User, setP4User] = useState('');

  // Git fields (never hardcode a developer-specific absolute path)
  const [gitRepo, setGitRepo] = useState<string>(() => loadLastGitRepo());
  const [gitTarget, setGitTarget] = useState('HEAD');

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

  // Only initialize defaults on the false -> true open transition so live bridgeTools polls
  // never wipe user-entered form fields while the modal is open.
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setShowUnavailableSources(false);
    setTab(getDefaultImportTab({ isRevision, bridgeOnline, bridgeTools }));
    setError(null);
    setRawDiff('');
    setDiffTitle('');
    setPrUrlOrNumber('');
    setPrRepoPath((prev) => prev || gitRepo);
    setConfirmDeleteBundle(null);
    setRenamingBundle(null);
    setRenameDraft('');
    setRoundLabel(`Round ${(baseDoc?.revisions?.length ?? 0) + 2} (Review Update)`);
    setRevisionSummary('');
    setResolvedQaIds([]);
  }, [
    open,
    isRevision,
    baseDoc?.revisions?.length,
    bridgeOnline,
    bridgeTools.p4,
    bridgeTools.git,
    bridgeTools.gh,
    gitRepo,
  ]);

  // Fetch local saved bundles when bridge is online and modal opens
  useEffect(() => {
    if (!open || !bridgeOnline || isRevision) return;
    setLoadingBundles(true);
    fetch('/api/bundles')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: SavedBundleSummary[] } | null) => {
        if (data?.items) setSavedBundles(data.items);
      })
      .catch(() => {})
      .finally(() => setLoadingBundles(false));
  }, [open, bridgeOnline, isRevision]);

  const openSavedBundle = async (filename: string) => {
    setError(null);
    setLoading(true);
    try {
      const doc = await fetchSavedBundleDoc(filename);
      onLoadedDocument(doc);
      onClose();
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
    if (isRevision && baseDoc) {
      const merged = applyRevisionDiff(baseDoc, imported, {
        roundLabel: roundLabel.trim() || `Round ${nextRoundNum}`,
        summary: revisionSummary.trim() || undefined,
        resolvedQaIds,
      });
      onLoadedDocument(merged);
    } else {
      onLoadedDocument(
        allowAutoDraft ? maybeAutoDraftImport(imported, autoDraftEnabled) : imported
      );
    }
    onClose();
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
      onLoadedDocument(isRevision ? doc : maybeAutoDraftImport(doc, autoDraftEnabled));
      onClose();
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

      saveLastGitRepo(gitRepo);
      const doc = await postVcsEndpoint(endpoint, payload, 'Git import failed');
      onLoadedDocument(isRevision ? doc : maybeAutoDraftImport(doc, autoDraftEnabled));
      onClose();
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
      if (repoPath) saveLastGitRepo(repoPath);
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
      onLoadedDocument(isRevision ? doc : maybeAutoDraftImport(doc, autoDraftEnabled));
      onClose();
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
  const allOrderedSources = getOrderedImportSources({
    isRevision,
    bridgeOnline,
    bridgeTools,
    includeUnavailable: true,
  });
  const unavailableTabIds = new Set(
    allOrderedSources.filter((source) => source.unavailable).map((source) => source.id)
  );
  const hasUnavailableSources = unavailableTabIds.size > 0;
  const sourceTabs = (
    showUnavailableSources
      ? allOrderedSources
      : allOrderedSources.filter((source) => !source.unavailable || source.id === tab)
  ).map((source) => ({
    ...source,
    ...sourceTabMeta[source.id],
  }));
  const sourceTabIds = sourceTabs.map((t) => t.id);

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
                <Dialog.Title className="font-display text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-2">
                  {isRevision && <History className="w-4 h-4 text-[var(--cc-positive)] shrink-0" />}
                  <span className="truncate">
                    {isRevision
                      ? `Upload New Revision Round for ${baseDoc?.vcs.changelistId}`
                      : 'Import Changes or Briefing'}
                  </span>
                </Dialog.Title>
                <Dialog.Description className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                  {isRevision ? (
                    'Updates the file diffs for a new review round while keeping your concepts, traces, risks, and Q&A.'
                  ) : (
                    <>
                      Import changes from Git, Perforce, or a GitHub PR, paste a diff, or open a
                      shared <code className="cc-inline-code">.clarity.json</code> file.
                    </>
                  )}
                </Dialog.Description>
              </div>
              <Dialog.Close
                aria-label="Close modal"
                className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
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

          {/* Source Tabs (WAI-ARIA tablist) */}
          <div
            role="tablist"
            aria-label="Import source"
            className="px-5 pt-3 flex flex-wrap gap-1.5 border-b border-[var(--cc-border-subtle)] pb-3"
          >
            {sourceTabs.map(({ id, label, Icon, statusTag, unavailable }, idx) => {
              const active = tab === id;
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
                    handleTablistKeyDown(e, sourceTabIds, idx, selectTab, (nextId) =>
                      tabRefs.current[nextId]?.focus()
                    )
                  }
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
                    active
                      ? 'border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)]'
                      : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]',
                    unavailable && !active && 'opacity-75 hover:opacity-100'
                  )}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                  {statusTag && (
                    <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] border border-[var(--cc-border-subtle)]">
                      {statusTag}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div
            id={`cc-import-panel-${tab}`}
            role="tabpanel"
            aria-labelledby={`cc-import-tab-${tab}`}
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

            {tab === 'local-bundles' ? (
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
                tab={tab}
                isRevision={isRevision}
                bridgeOnline={bridgeOnline}
                bridgeTools={bridgeTools}
                loading={loading}
                autoDraftEnabled={autoDraftEnabled}
                onChangeAutoDraft={setAutoDraftEnabled}
                p4Cl={p4Cl}
                p4Cwd={p4Cwd}
                p4Port={p4Port}
                p4Client={p4Client}
                p4User={p4User}
                onChangeP4Cl={setP4Cl}
                onChangeP4Cwd={setP4Cwd}
                onChangeP4Port={setP4Port}
                onChangeP4Client={setP4Client}
                onChangeP4User={setP4User}
                onSubmitPerforce={importPerforce}
                gitRepo={gitRepo}
                gitTarget={gitTarget}
                onChangeGitRepo={setGitRepo}
                onChangeGitTarget={setGitTarget}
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

        {hasUnavailableSources && (
          <div className="shrink-0 px-4 sm:px-5 py-2.5 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--cc-text-muted)]">
            <span>
              {!bridgeOnline ? (
                <>
                  Run locally (<code className="cc-inline-code">npm run dev</code>) to import
                  directly from Git, GitHub PRs, or Perforce.
                </>
              ) : (
                'Some local VCS CLIs are not installed on this machine.'
              )}
            </span>
            <button
              type="button"
              aria-expanded={showUnavailableSources}
              onClick={() => {
                setShowUnavailableSources((prev) => {
                  const next = !prev;
                  if (!next && unavailableTabIds.has(tab)) {
                    setTab(getDefaultImportTab({ isRevision, bridgeOnline, bridgeTools }));
                  }
                  return next;
                });
              }}
              className="text-[var(--cc-accent)] hover:underline font-medium shrink-0 cursor-pointer"
            >
              {showUnavailableSources ? 'Hide unavailable sources' : 'Show unavailable sources'}
            </button>
          </div>
        )}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
