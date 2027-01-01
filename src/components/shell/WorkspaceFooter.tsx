import type { ReactNode } from 'react';

export interface WorkspaceFooterProps {
  statusLabel: string;
  statusActive?: boolean;
  showStatusDot?: boolean;
  statusTitle?: string;
  onStatusClick?: () => void;
  aiProviderLabel?: string;
  persistenceLabel: string;
  dirtySinceExport?: boolean;
  persistenceError?: string;
  onRetrySave?: () => void;
  onExportBackup?: () => void;
  onDownloadDraft?: () => void;
  backupLabel?: string;
  extraActions?: ReactNode;
  onOpenHelp?: () => void;
}

function isLiveAiProviderLabel(label?: string): boolean {
  const trimmed = label?.trim();
  if (!trimmed) return false;
  return !/^(offline\s+)?demo$/i.test(trimmed) && !/^none$/i.test(trimmed);
}

export function WorkspaceFooter({
  statusLabel,
  statusActive = false,
  showStatusDot = true,
  statusTitle,
  onStatusClick,
  aiProviderLabel,
  persistenceLabel,
  dirtySinceExport = false,
  persistenceError,
  onRetrySave,
  onExportBackup,
  onDownloadDraft,
  backupLabel = 'Download draft',
  extraActions,
  onOpenHelp,
}: WorkspaceFooterProps) {
  const dotClass = `w-1.5 h-1.5 rounded-full shrink-0 ${
    statusActive ? 'bg-[var(--cc-positive)]' : 'bg-[var(--cc-text-muted)]'
  }`;
  const showAiProvider = isLiveAiProviderLabel(aiProviderLabel);
  const showUnexportedEdits =
    dirtySinceExport &&
    !persistenceError &&
    persistenceLabel !== 'Restoring…' &&
    persistenceLabel !== 'Saving…';

  if (persistenceError) {
    return (
      <footer className="shrink-0 cc-safe-pb-1 cc-safe-px-3 border-t border-[var(--cc-danger)] bg-[var(--cc-bg-shell)] py-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span role="alert" className="text-[var(--cc-danger)] flex-auto">{persistenceError}</span>
        {onRetrySave && <button type="button" className="cc-touch-pill underline" onClick={onRetrySave}>Retry save</button>}
        {onDownloadDraft && <button type="button" className="cc-touch-pill underline" onClick={onDownloadDraft}>Download draft</button>}
        {onExportBackup && <button type="button" className="cc-touch-pill underline" onClick={onExportBackup}>{backupLabel}</button>}
        {extraActions}
      </footer>
    );
  }

  return (
    <footer className="shrink-0 min-h-7 cc-safe-pb-1 cc-safe-px-3 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] pt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--cc-text-muted)]">
      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
        {onStatusClick ? (
          <button
            type="button"
            onClick={onStatusClick}
            title={statusTitle}
            className="cc-touch-pill inline-flex items-center gap-1.5 hover:text-[var(--cc-text-primary)] transition-colors cursor-pointer truncate py-0.5"
          >
            {showStatusDot && <span className={dotClass} />}
            {statusLabel}
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 truncate py-0.5">
            {showStatusDot && <span className={dotClass} />}
            {statusLabel}
          </span>
        )}
        {showAiProvider && (
          <>
            <span className="hidden sm:inline text-[var(--cc-border-strong)]">·</span>
            <span className="hidden sm:inline text-[var(--cc-text-secondary)] truncate">
              AI: <span className="font-mono text-[var(--cc-text-primary)]">{aiProviderLabel}</span>
            </span>
          </>
        )}
        <span className="hidden sm:inline text-[var(--cc-border-strong)]">·</span>
        <span
          role="status"
          className="inline-flex items-center gap-1.5 text-[var(--cc-text-muted)] shrink-0"
        >
          <span>{persistenceLabel}</span>
          {showUnexportedEdits && (
            <>
              <span aria-hidden="true" className="text-[var(--cc-border-strong)]">
                {' · '}
              </span>
              <span className="text-[var(--cc-signal)]">Unexported edits</span>
            </>
          )}
        </span>
        {extraActions && (
          <>
            <span className="hidden sm:inline text-[var(--cc-border-strong)]">·</span>
            <div className="flex items-center gap-2 shrink-0">{extraActions}</div>
          </>
        )}
      </div>

      {onOpenHelp && (
        <div className="flex items-center text-[var(--cc-text-muted)] shrink-0">
          <button
            type="button"
            onClick={onOpenHelp}
            aria-label="Keyboard shortcuts and quick guide"
            title="Keyboard shortcuts & quick guide (?)"
            className="cc-touch-pill inline-flex items-center gap-1 hover:text-[var(--cc-text-primary)] transition-colors cursor-pointer py-0.5"
          >
            <kbd className="cc-kbd">?</kbd>
            <span className="hidden sm:inline">Shortcuts</span>
          </button>
        </div>
      )}
    </footer>
  );
}
