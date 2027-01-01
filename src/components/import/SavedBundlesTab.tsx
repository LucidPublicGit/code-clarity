import { Check, Loader2, Pencil, Trash2 } from 'lucide-react';
import type { SavedBundleSummary } from './importHelpers';

function formatBundleUpdatedAt(updatedAt?: string): string | null {
  if (!updatedAt) return null;
  const parsed = new Date(updatedAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

interface SavedBundlesTabProps {
  savedBundles: SavedBundleSummary[];
  loadingBundles: boolean;
  loading: boolean;
  confirmDeleteBundle: string | null;
  deletingBundle: string | null;
  renamingBundle: string | null;
  renameDraft: string;
  savingRename: boolean;
  onOpenBundle: (filename: string) => void;
  onStartRename: (filename: string) => void;
  onChangeRenameDraft: (value: string) => void;
  onCommitRename: (filename: string) => void;
  onCancelRename: () => void;
  onRequestDelete: (filename: string) => void;
  onConfirmDelete: (filename: string) => void;
  onCancelDelete: () => void;
}

export function SavedBundlesTab({
  savedBundles,
  loadingBundles,
  loading,
  confirmDeleteBundle,
  deletingBundle,
  renamingBundle,
  renameDraft,
  savingRename,
  onOpenBundle,
  onStartRename,
  onChangeRenameDraft,
  onCommitRename,
  onCancelRename,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: SavedBundlesTabProps) {
  return (
    <div className="space-y-2.5 text-xs">
      {loadingBundles ? (
        <div className="py-8 flex items-center justify-center text-[var(--cc-text-muted)] gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading saved bundles…
        </div>
      ) : savedBundles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--cc-border-default)] p-8 text-center text-[var(--cc-text-muted)]">
          No local bundles saved yet. Use{' '}
          <strong className="text-[var(--cc-text-primary)]">Share → Save to Local Bundles</strong>{' '}
          to save a briefing for quick reopening.
        </div>
      ) : (
        <>
          <p className="text-[var(--cc-text-muted)]">
            Briefings saved on this machine via{' '}
            <strong className="text-[var(--cc-text-primary)]">Share → Save to Local Bundles</strong>.
          </p>
          <div className="space-y-1.5 max-h-64 overflow-y-auto cc-scroll-thin">
          {savedBundles.map((b) => {
            const isConfirming = confirmDeleteBundle === b.filename;
            const isDeleting = deletingBundle === b.filename;
            const isRenaming = renamingBundle === b.filename;
            const updatedLabel = formatBundleUpdatedAt(b.updatedAt);
            const filesLabel = `${b.filesCount} ${b.filesCount === 1 ? 'file' : 'files'}`;
            return (
              <div
                key={b.filename}
                className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] hover:border-[var(--cc-border-strong)] p-2.5 flex items-center justify-between gap-2 transition-colors"
              >
                {isRenaming ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onCommitRename(b.filename);
                    }}
                    className="flex-1 flex items-center gap-1.5 min-w-0"
                  >
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => onChangeRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          e.nativeEvent.stopPropagation();
                          onCancelRename();
                        }
                      }}
                      aria-label={`New filename for ${b.title}`}
                      autoFocus
                      disabled={savingRename}
                      className="cc-input flex-1 min-w-0 px-2 py-1 font-mono text-xs"
                    />
                    <span className="text-[11px] font-mono text-[var(--cc-text-muted)] shrink-0 hidden sm:inline">
                      .clarity.json
                    </span>
                    <button
                      type="submit"
                      disabled={savingRename || !renameDraft.trim()}
                      className="cc-btn-primary px-2 py-1 text-xs inline-flex items-center gap-1 disabled:opacity-50 shrink-0"
                    >
                      {savingRename ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Check className="w-3 h-3" />
                      )}
                      Save
                    </button>
                    <button
                      type="button"
                      disabled={savingRename}
                      onClick={onCancelRename}
                      className="cc-btn-ghost px-2 py-1 text-xs shrink-0"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={loading || isDeleting}
                      onClick={() => onOpenBundle(b.filename)}
                      className="flex-1 min-w-0 text-left flex items-center justify-between gap-3 px-0.5 py-0.5 disabled:opacity-50"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--cc-text-primary)] truncate">
                          {b.title}
                        </div>
                        <div className="text-xs font-mono text-[var(--cc-text-muted)] mt-0.5 truncate">
                          {b.changelistId ? `${b.changelistId} · ` : ''}
                          {filesLabel}
                          {updatedLabel ? ` · Updated ${updatedLabel}` : ''} · {b.filename}
                        </div>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-[var(--cc-accent)]">
                        Open →
                      </span>
                    </button>
                    {isConfirming ? (
                      <div className="shrink-0 flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => onConfirmDelete(b.filename)}
                          className="px-2 py-1 rounded-md text-xs font-medium border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)] hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          {isDeleting && <Loader2 className="w-3 h-3 animate-spin" />}
                          Delete
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={onCancelDelete}
                          className="cc-btn-ghost px-2 py-1 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="shrink-0 flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={loading || isDeleting || savingRename}
                          onClick={() => onStartRename(b.filename)}
                          aria-label={`Rename ${b.title}`}
                          title="Rename saved bundle"
                          className="cc-btn-ghost p-1.5 text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] disabled:opacity-40"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={loading || isDeleting || savingRename}
                          onClick={() => onRequestDelete(b.filename)}
                          aria-label={`Delete ${b.title}`}
                          title="Delete saved bundle"
                          className="cc-btn-ghost p-1.5 text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
          </div>
        </>
      )}
    </div>
  );
}
