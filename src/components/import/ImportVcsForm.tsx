import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Loader2,
  RefreshCw,
  Sparkles,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import { copyTextToClipboard } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import type { BridgeTools } from '../AIAgentDrawer';
import {
  GIT_TARGET_PRESET_DETAILS,
  isNumericPrInput,
  type ImportTab,
} from './importHelpers';

interface ImportVcsFormProps {
  tab: Exclude<ImportTab, 'local-bundles'>;
  isRevision: boolean;
  bridgeOnline: boolean;
  bridgeTools: BridgeTools;
  probingBridge?: boolean;
  onRefreshBridge?: () => void | Promise<boolean | void>;
  showInlineRetryFeedback?: boolean;
  onSwitchToPasteDiff?: () => void;
  loading: boolean;
  autoDraftEnabled: boolean;
  onChangeAutoDraft: (enabled: boolean) => void;
  // Perforce fields
  p4Cl: string;
  p4Cwd: string;
  p4Port: string;
  p4Client: string;
  p4User: string;
  hasSavedP4Profile?: boolean;
  onChangeP4Cl: (v: string) => void;
  onChangeP4Cwd: (v: string) => void;
  onChangeP4Port: (v: string) => void;
  onChangeP4Client: (v: string) => void;
  onChangeP4User: (v: string) => void;
  onClearP4Profile?: () => void;
  onSubmitPerforce: (e: React.FormEvent) => void;
  // Git fields
  gitRepo: string;
  gitTarget: string;
  recentGitRepos?: string[];
  onChangeGitRepo: (v: string) => void;
  onChangeGitTarget: (v: string) => void;
  onRemoveRecentGitRepo?: (repoPath: string) => void;
  onSubmitGit: (e: React.FormEvent) => void;
  // GitHub PR fields
  prUrlOrNumber: string;
  prRepoPath: string;
  onChangePrUrlOrNumber: (v: string) => void;
  onChangePrRepoPath: (v: string) => void;
  onSubmitGithubPr: (e: React.FormEvent) => void;
  // Raw diff fields
  rawDiff: string;
  diffTitle: string;
  onChangeRawDiff: (v: string) => void;
  onChangeDiffTitle: (v: string) => void;
  onSubmitRawDiff: (e: React.FormEvent) => void;
  // File upload
  onFileUpload: (file: File | undefined) => void;
}

interface FallbackCommand {
  command: string;
  note?: string;
}

function formatShortRepoPath(repoPath: string): string {
  const normalized = repoPath.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!normalized) return repoPath;
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 2) return normalized;
  return `…/${parts.slice(-2).join('/')}`;
}

export function ImportVcsForm({
  tab,
  isRevision,
  bridgeOnline,
  bridgeTools,
  probingBridge = false,
  onRefreshBridge,
  showInlineRetryFeedback = true,
  onSwitchToPasteDiff,
  loading,
  autoDraftEnabled,
  onChangeAutoDraft,
  p4Cl,
  p4Cwd,
  p4Port,
  p4Client,
  p4User,
  hasSavedP4Profile = false,
  onChangeP4Cl,
  onChangeP4Cwd,
  onChangeP4Port,
  onChangeP4Client,
  onChangeP4User,
  onClearP4Profile,
  onSubmitPerforce,
  gitRepo,
  gitTarget,
  recentGitRepos = [],
  onChangeGitRepo,
  onChangeGitTarget,
  onRemoveRecentGitRepo,
  onSubmitGit,
  prUrlOrNumber,
  prRepoPath,
  onChangePrUrlOrNumber,
  onChangePrRepoPath,
  onSubmitGithubPr,
  rawDiff,
  diffTitle,
  onChangeRawDiff,
  onChangeDiffTitle,
  onSubmitRawDiff,
  onFileUpload,
}: ImportVcsFormProps) {
  const [showP4Overrides, setShowP4Overrides] = useState(false);
  const [showPrRepoOverride, setShowPrRepoOverride] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);
  const [retryFeedback, setRetryFeedback] = useState<{
    tone: 'connected' | 'offline';
    message: string;
  } | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (bridgeOnline) {
      setRetryFeedback((prev) => (prev?.tone === 'offline' ? null : prev));
    }
  }, [bridgeOnline]);

  useEffect(() => {
    setRetryFeedback(null);
  }, [tab]);

  const handleRetryConnection = async () => {
    if (!onRefreshBridge || probingBridge) return;
    if (showInlineRetryFeedback) {
      setRetryFeedback(null);
    }
    try {
      const connected = await onRefreshBridge();
      if (!isMountedRef.current || !showInlineRetryFeedback) return;
      if (connected === true) {
        setRetryFeedback({
          tone: 'connected',
          message: 'Connected to local tools server.',
        });
      } else if (connected === false) {
        setRetryFeedback({
          tone: 'offline',
          message: 'Still offline — start the local tools server with npm run dev.',
        });
      }
    } catch {
      if (!isMountedRef.current || !showInlineRetryFeedback) return;
      setRetryFeedback({
        tone: 'offline',
        message: 'Still offline — start the local tools server with npm run dev.',
      });
    }
  };

  const handleCopyCommand = async (command: string) => {
    const result = await copyTextToClipboard(command);
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (!result.ok) {
      setCopiedCommand(null);
      setCopyStatus({
        tone: 'error',
        message: 'Copy failed — select and copy the command manually.',
      });
      return;
    }
    setCopiedCommand(command);
    setCopyStatus({
      tone: 'success',
      message: `Copied "${command}" to clipboard.`,
    });
    copyTimerRef.current = setTimeout(() => {
      setCopiedCommand((prev) => (prev === command ? null : prev));
      copyTimerRef.current = null;
    }, 1800);
  };

  const filledP4OverrideCount = [p4Cwd, p4Port, p4Client, p4User].filter(
    (value) => value.trim().length > 0
  ).length;
  const needsRepoForPrNumber = isNumericPrInput(prUrlOrNumber);
  const activeGitPreset = GIT_TARGET_PRESET_DETAILS.find(
    (preset) => preset.value === gitTarget.trim()
  );
  const isDefaultP4Cl = p4Cl.trim().toLowerCase() === 'default';

  const renderFallbackNotice = ({
    reason,
    commands,
    extraHint,
  }: {
    reason: React.ReactNode;
    commands: FallbackCommand[];
    extraHint?: React.ReactNode;
  }) => (
    <div className="rounded-xl border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] p-3 space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-xs text-[var(--cc-signal)] leading-relaxed flex-1 min-w-[200px]">
          {reason}
        </p>
        {!bridgeOnline && onRefreshBridge && (
          <button
            type="button"
            disabled={probingBridge}
            onClick={() => void handleRetryConnection()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--cc-signal-border)] bg-[var(--cc-bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)] disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={cn('w-3 h-3 shrink-0', probingBridge && 'animate-spin')}
              aria-hidden="true"
            />
            <span>Retry connection</span>
          </button>
        )}
      </div>

      {showInlineRetryFeedback && retryFeedback && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={cn(
            'rounded-md border px-2.5 py-1.5 text-[11px] flex items-center gap-1.5',
            retryFeedback.tone === 'connected'
              ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
              : 'border-[var(--cc-signal-border)] bg-[var(--cc-bg-surface)] text-[var(--cc-signal)]'
          )}
        >
          {retryFeedback.tone === 'connected' ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{retryFeedback.message}</span>
        </div>
      )}

      <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-2.5 space-y-2">
        {copyStatus && (
          <div
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className={
              copyStatus.tone === 'error'
                ? 'rounded-md border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] px-2.5 py-1.5 text-[11px] text-[var(--cc-danger)] flex items-center justify-between gap-2'
                : 'sr-only'
            }
          >
            {copyStatus.tone === 'error' ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{copyStatus.message}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setCopyStatus(null)}
                  aria-label="Dismiss clipboard error"
                  className="text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] px-1 cursor-pointer"
                >
                  ×
                </button>
              </>
            ) : (
              copyStatus.message
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--cc-text-primary)]">
            <Terminal className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" aria-hidden="true" />
            {!bridgeOnline
              ? 'Works right now (no server needed)'
              : 'Works right now without installing the CLI'}
          </span>
          {onSwitchToPasteDiff && (
            <button
              type="button"
              onClick={onSwitchToPasteDiff}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cc-accent)] hover:underline cursor-pointer"
            >
              <span>Paste output in Diff tab</span>
              <ArrowRight className="w-3 h-3 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          {commands.map(({ command, note }) => {
            const isCopied = copiedCommand === command;
            return (
              <div
                key={command}
                className="flex items-center justify-between gap-2 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] px-2.5 py-1.5"
              >
                <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <code className="font-mono text-[11px] text-[var(--cc-text-primary)] break-all">
                    {command}
                  </code>
                  {note && (
                    <span className="text-[11px] text-[var(--cc-text-muted)]">{note}</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyCommand(command)}
                  aria-label={`Copy command: ${command}`}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium border transition-colors shrink-0 cursor-pointer',
                    isCopied
                      ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                      : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)]'
                  )}
                >
                  {isCopied ? (
                    <>
                      <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {extraHint && (
          <p className="text-[11px] text-[var(--cc-text-muted)] leading-relaxed">{extraHint}</p>
        )}
      </div>
    </div>
  );

  const renderRecentReposRow = (
    currentValue: string,
    onSelectRepo: (repoPath: string) => void
  ) => {
    if (recentGitRepos.length === 0) return null;
    return (
      <div
        role="group"
        aria-label="Recent Git repositories"
        className="flex flex-wrap items-center gap-1.5 pt-0.5"
      >
        <span className="text-[11px] text-[var(--cc-text-muted)]">Recent:</span>
        {recentGitRepos.map((repo) => {
          const isSelected = currentValue.trim() === repo;
          return (
            <div
              key={repo}
              className={cn(
                'inline-flex items-center rounded-md border text-[11px] font-mono overflow-hidden transition-colors',
                isSelected
                  ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                  : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] hover:border-[var(--cc-border-default)]'
              )}
            >
              <button
                type="button"
                title={repo}
                onClick={() => onSelectRepo(repo)}
                className="px-2 py-0.5 hover:text-[var(--cc-text-primary)] transition-colors cursor-pointer"
              >
                {formatShortRepoPath(repo)}
              </button>
              {onRemoveRecentGitRepo && (
                <button
                  type="button"
                  title="Remove from recent repositories"
                  aria-label={`Remove ${repo} from recent repositories`}
                  onClick={() => onRemoveRecentGitRepo(repo)}
                  className="px-1 py-0.5 border-l border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:bg-[var(--cc-bg-hover)] transition-colors cursor-pointer"
                >
                  <X className="w-2.5 h-2.5" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const autoDraftStrip = !isRevision && (
    <label className="flex items-start gap-2.5 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] px-3 py-2.5 cursor-pointer select-none">
      <input
        id="cc-import-auto-draft"
        type="checkbox"
        checked={autoDraftEnabled}
        onChange={(e) => onChangeAutoDraft(e.target.checked)}
        className="mt-0.5 rounded border-[var(--cc-border-default)] accent-[var(--cc-accent)] shrink-0"
      />
      <div className="space-y-0.5 min-w-0">
        <span className="text-xs font-medium text-[var(--cc-text-primary)] flex items-center gap-1.5">
          <Sparkles aria-hidden="true" className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
          {tab === 'bundle'
            ? 'Auto-fill starter overview & risks (applies to .diff / .patch files)'
            : 'Auto-fill overview, risks & concept ideas (instant, no AI needed)'}
        </span>
        <p className="text-[11px] text-[var(--cc-text-muted)] leading-relaxed">
          {tab === 'bundle'
            ? 'Existing .clarity.json briefings open as-is; .diff and .patch uploads get a starter change map and risk checks locally.'
            : 'Automatically builds a starter change map, risk checks, and concept suggestions locally right after import.'}
        </p>
      </div>
    </label>
  );

  if (tab === 'perforce') {
    const clToken =
      p4Cl.trim() && p4Cl.trim().toLowerCase() !== 'default' ? p4Cl.trim() : '<CL>';
    return (
      <form onSubmit={onSubmitPerforce} className="space-y-3 text-xs">
        {(!bridgeOnline || !bridgeTools.p4) &&
          renderFallbackNotice({
            reason: !bridgeOnline ? (
              <>
                Local tools server is offline. Start Code Clarity locally with{' '}
                <code className="cc-inline-code">npm run dev</code> to pull directly from Perforce.
              </>
            ) : (
              <>
                Perforce (<code className="cc-inline-code">p4</code>) wasn&apos;t found on your
                PATH. Install the Helix CLI (<code className="cc-inline-code">p4</code>) or copy a
                command below.
              </>
            ),
            commands: [
              { command: `p4 describe -du ${clToken}`, note: 'Submitted or shelved CL' },
              { command: 'p4 diff -du', note: 'Pending workspace edits' },
            ],
          })}

        <div className="space-y-1.5">
          <label htmlFor="cc-p4-cl" className="text-[var(--cc-text-muted)] block">
            Changelist Number (or default)
          </label>
          <input
            id="cc-p4-cl"
            type="text"
            placeholder="63104 or default"
            value={p4Cl}
            onChange={(e) => onChangeP4Cl(e.target.value)}
            className="cc-input w-full px-3 py-2 font-mono"
          />
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] text-[var(--cc-text-muted)]">Quick pick:</span>
            <button
              type="button"
              aria-pressed={isDefaultP4Cl}
              title="Pending default changelist"
              onClick={() => onChangeP4Cl(isDefaultP4Cl ? '' : 'default')}
              className={cn(
                'px-2 py-0.5 rounded-md border font-mono text-[11px] transition-colors cursor-pointer',
                isDefaultP4Cl
                  ? 'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)] font-medium'
                  : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)]'
              )}
            >
              default
            </button>
            <span className="text-[11px] text-[var(--cc-text-muted)]">
              {isDefaultP4Cl ? 'default — Pending default CL' : 'Use pending default CL'}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]/50">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              aria-expanded={showP4Overrides}
              aria-controls={showP4Overrides ? 'cc-p4-overrides-panel' : undefined}
              onClick={() => setShowP4Overrides((prev) => !prev)}
              className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left text-xs font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <ChevronRight
                  aria-hidden="true"
                  className={cn(
                    'w-3.5 h-3.5 text-[var(--cc-text-muted)] transition-transform',
                    showP4Overrides && 'rotate-90'
                  )}
                />
                Connection overrides (optional)
              </span>
              {filledP4OverrideCount > 0 && (
                <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--cc-violet-soft)] text-[var(--cc-violet)] border border-[var(--cc-violet-border)]">
                  {filledP4OverrideCount} set
                </span>
              )}
            </button>
            {hasSavedP4Profile && onClearP4Profile && (
              <button
                type="button"
                onClick={onClearP4Profile}
                className="shrink-0 text-[11px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] transition-colors cursor-pointer"
              >
                Clear saved
              </button>
            )}
          </div>
          {hasSavedP4Profile ? (
            <p className="px-3 pb-2 -mt-0.5 text-[11px] text-[var(--cc-text-muted)]">
              Saved locally for future Perforce imports
            </p>
          ) : filledP4OverrideCount > 0 ? (
            <p className="px-3 pb-2 -mt-0.5 text-[11px] text-[var(--cc-text-muted)]">
              Will be saved locally after your next Perforce import
            </p>
          ) : null}
          {showP4Overrides && (
            <div
              id="cc-p4-overrides-panel"
              className="px-3 pb-3 pt-2 border-t border-[var(--cc-border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              <div className="space-y-1">
                <label htmlFor="cc-p4-cwd" className="text-[var(--cc-text-muted)] block">
                  Workspace Directory (optional)
                </label>
                <input
                  id="cc-p4-cwd"
                  type="text"
                  placeholder="/path/to/perforce/workspace"
                  value={p4Cwd}
                  onChange={(e) => onChangeP4Cwd(e.target.value)}
                  className="cc-input w-full px-3 py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="cc-p4-port" className="text-[var(--cc-text-muted)] block">
                  P4PORT (optional)
                </label>
                <input
                  id="cc-p4-port"
                  type="text"
                  placeholder="ssl:perforce.example.com:1666"
                  value={p4Port}
                  onChange={(e) => onChangeP4Port(e.target.value)}
                  className="cc-input w-full px-3 py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="cc-p4-client" className="text-[var(--cc-text-muted)] block">
                  P4CLIENT (optional)
                </label>
                <input
                  id="cc-p4-client"
                  type="text"
                  placeholder="my_workspace"
                  value={p4Client}
                  onChange={(e) => onChangeP4Client(e.target.value)}
                  className="cc-input w-full px-3 py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="cc-p4-user" className="text-[var(--cc-text-muted)] block">
                  P4USER / <code className="cc-inline-code">-u</code> (optional)
                </label>
                <input
                  id="cc-p4-user"
                  type="text"
                  placeholder="your_username"
                  value={p4User}
                  onChange={(e) => onChangeP4User(e.target.value)}
                  className="cc-input w-full px-3 py-2 font-mono"
                />
              </div>
            </div>
          )}
        </div>

        <p className="text-[var(--cc-text-muted)] leading-relaxed">
          Supports submitted,{' '}
          <strong className="text-[var(--cc-text-secondary)]">shelved</strong>, and{' '}
          <strong className="text-[var(--cc-text-secondary)]">pending unshelved</strong> changelists
          automatically.
        </p>
        {autoDraftStrip}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading || !bridgeOnline || !bridgeTools.p4}
            className="cc-btn-primary inline-flex items-center gap-1.5 px-4 py-2 disabled:opacity-40"
          >
            {loading && <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />}
            {isRevision ? 'Apply Perforce Revision' : 'Import Perforce CL'}
          </button>
        </div>
      </form>
    );
  }

  if (tab === 'git') {
    return (
      <form onSubmit={onSubmitGit} className="space-y-3 text-xs">
        {(!bridgeOnline || !bridgeTools.git) &&
          renderFallbackNotice({
            reason: !bridgeOnline ? (
              <>
                Local tools server is offline. Start Code Clarity locally with{' '}
                <code className="cc-inline-code">npm run dev</code> to read local Git repositories
                directly.
              </>
            ) : (
              <>
                Git (<code className="cc-inline-code">git</code>) wasn&apos;t found on your PATH.
                Install Git or run a command below and paste its output.
              </>
            ),
            commands: [
              { command: 'git show HEAD', note: 'Latest commit' },
              { command: 'git diff main..HEAD', note: 'Branch diff (or git diff for working tree)' },
            ],
          })}

        <div className="space-y-1.5">
          <label htmlFor="cc-git-repo" className="text-[var(--cc-text-muted)] block">
            Local Repository Path
          </label>
          <input
            id="cc-git-repo"
            type="text"
            required
            placeholder="/path/to/your/git/repo"
            value={gitRepo}
            onChange={(e) => onChangeGitRepo(e.target.value)}
            className="cc-input w-full px-3 py-2 font-mono"
          />
          {renderRecentReposRow(gitRepo, onChangeGitRepo)}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="cc-git-target" className="text-[var(--cc-text-muted)] block">
            Commit, Range, or Working Tree
          </label>
          <input
            id="cc-git-target"
            type="text"
            placeholder="HEAD, main..HEAD, staged, or unstaged"
            value={gitTarget}
            onChange={(e) => onChangeGitTarget(e.target.value)}
            className="cc-input w-full px-3 py-2 font-mono"
          />
          <div
            role="group"
            aria-label="Common Git targets"
            className="flex flex-wrap items-center gap-1.5 pt-0.5"
          >
            <span className="text-[11px] text-[var(--cc-text-muted)]">Quick pick:</span>
            {GIT_TARGET_PRESET_DETAILS.map(({ value, hint }) => {
              const selected = gitTarget.trim() === value;
              return (
                <button
                  key={value}
                  type="button"
                  title={hint}
                  aria-pressed={selected}
                  onClick={() => onChangeGitTarget(value)}
                  className={cn(
                    'px-2 py-0.5 rounded-md border font-mono text-[11px] transition-colors cursor-pointer',
                    selected
                      ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-medium'
                      : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)]'
                  )}
                >
                  {value}
                </button>
              );
            })}
            {activeGitPreset && (
              <span className="text-[11px] text-[var(--cc-text-muted)]">
                {activeGitPreset.value} — {activeGitPreset.hint}
              </span>
            )}
          </div>
        </div>

        {autoDraftStrip}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading || !bridgeOnline || !bridgeTools.git}
            className="cc-btn-primary inline-flex items-center gap-1.5 px-4 py-2 disabled:opacity-40"
          >
            {loading && <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />}
            {isRevision ? 'Apply Git Revision' : 'Import Git Diff'}
          </button>
        </div>
      </form>
    );
  }

  if (tab === 'github-pr') {
    const prNumberToken = needsRepoForPrNumber
      ? prUrlOrNumber.trim().replace(/^#/, '')
      : '<PR#>';
    return (
      <form onSubmit={onSubmitGithubPr} className="space-y-3 text-xs">
        {!bridgeOnline &&
          renderFallbackNotice({
            reason: (
              <>
                Local tools server is offline. Start Code Clarity locally with{' '}
                <code className="cc-inline-code">npm run dev</code> to fetch GitHub pull requests
                directly.
              </>
            ),
            commands: [{ command: `gh pr diff ${prNumberToken}`, note: 'GitHub CLI PR diff' }],
            extraHint: (
              <>
                Tip: for any public PR, you can also open{' '}
                <code className="cc-inline-code">&lt;PR_URL&gt;.diff</code> in your browser and
                paste the downloaded diff.
              </>
            ),
          })}

        <div className="space-y-1">
          <label htmlFor="cc-gh-pr" className="text-[var(--cc-text-muted)] block">
            GitHub PR URL or PR Number
          </label>
          <input
            id="cc-gh-pr"
            type="text"
            required
            placeholder="https://github.com/owner/repo/pull/123 or 123"
            value={prUrlOrNumber}
            onChange={(e) => onChangePrUrlOrNumber(e.target.value)}
            className="cc-input w-full px-3 py-2 font-mono"
          />
        </div>

        {needsRepoForPrNumber ? (
          <div className="space-y-1.5">
            <label htmlFor="cc-gh-repo" className="text-[var(--cc-text-muted)] block">
              Local Git Repository Path
            </label>
            <input
              id="cc-gh-repo"
              type="text"
              placeholder="/path/to/your/git/repo"
              value={prRepoPath}
              onChange={(e) => onChangePrRepoPath(e.target.value)}
              className="cc-input w-full px-3 py-2 font-mono"
            />
            {renderRecentReposRow(prRepoPath, onChangePrRepoPath)}
            <p className="text-[11px] text-[var(--cc-text-muted)]">
              Used to identify which repository PR #{prUrlOrNumber.trim().replace(/^#/, '')}{' '}
              belongs to.
            </p>
            {bridgeOnline && !bridgeTools.gh && (
              <div
                role="note"
                className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-3 py-2 text-[11px] text-[var(--cc-signal)] leading-relaxed"
              >
                Numeric PR numbers require the GitHub CLI (<code className="cc-inline-code">gh</code>
                ) to resolve the repository. Paste a full public PR URL (for example,{' '}
                <code className="cc-inline-code">https://github.com/owner/repo/pull/123</code>) to
                fetch its <code className="cc-inline-code">.diff</code> directly without{' '}
                <code className="cc-inline-code">gh</code>.
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]/50">
            <button
              type="button"
              aria-expanded={showPrRepoOverride}
              aria-controls={showPrRepoOverride ? 'cc-gh-repo-panel' : undefined}
              onClick={() => setShowPrRepoOverride((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <ChevronRight
                  aria-hidden="true"
                  className={cn(
                    'w-3.5 h-3.5 text-[var(--cc-text-muted)] transition-transform',
                    showPrRepoOverride && 'rotate-90'
                  )}
                />
                Repository path (optional)
              </span>
              {prRepoPath.trim().length > 0 && (
                <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] border border-[var(--cc-accent-border)]">
                  Set
                </span>
              )}
            </button>
            {showPrRepoOverride && (
              <div
                id="cc-gh-repo-panel"
                className="px-3 pb-3 pt-2 border-t border-[var(--cc-border-subtle)] space-y-1.5"
              >
                <label htmlFor="cc-gh-repo" className="text-[var(--cc-text-muted)] block">
                  Local Git Repository Path (optional; used when entering a PR number)
                </label>
                <input
                  id="cc-gh-repo"
                  type="text"
                  placeholder="/path/to/your/git/repo"
                  value={prRepoPath}
                  onChange={(e) => onChangePrRepoPath(e.target.value)}
                  className="cc-input w-full px-3 py-2 font-mono"
                />
                {renderRecentReposRow(prRepoPath, onChangePrRepoPath)}
              </div>
            )}
          </div>
        )}

        <p className="text-[var(--cc-text-muted)] leading-relaxed">
          Uses the <code className="cc-inline-code">gh</code> CLI when installed (supports private
          repos and PR numbers), or fetches the public GitHub{' '}
          <code className="cc-inline-code">.diff</code> directly for full PR URLs.
        </p>
        {autoDraftStrip}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={
              loading ||
              !bridgeOnline ||
              !prUrlOrNumber.trim() ||
              (!bridgeTools.gh && needsRepoForPrNumber)
            }
            className="cc-btn-primary inline-flex items-center gap-1.5 px-4 py-2 disabled:opacity-40"
          >
            {loading && <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />}
            {isRevision ? 'Apply GitHub PR Revision' : 'Import GitHub PR'}
          </button>
        </div>
      </form>
    );
  }

  if (tab === 'diff') {
    return (
      <form onSubmit={onSubmitRawDiff} className="space-y-3 text-xs">
        {!isRevision && (
          <div className="space-y-1">
            <label htmlFor="cc-diff-title" className="text-[var(--cc-text-muted)] block">
              Briefing Title (optional)
            </label>
            <input
              id="cc-diff-title"
              type="text"
              placeholder="Optional briefing title"
              value={diffTitle}
              onChange={(e) => onChangeDiffTitle(e.target.value)}
              className="cc-input w-full px-3 py-2"
            />
          </div>
        )}
        <div className="space-y-1">
          <label htmlFor="cc-diff-raw" className="text-[var(--cc-text-muted)] block">
            Unified Diff or Code
          </label>
          <textarea
            id="cc-diff-raw"
            rows={5}
            required
            placeholder="Paste output from p4 describe -du <CL>, git diff, git show, or raw code…"
            value={rawDiff}
            onChange={(e) => onChangeRawDiff(e.target.value)}
            className="cc-input w-full p-3 font-mono text-xs"
          />
        </div>
        {autoDraftStrip}
        <div className="flex justify-end">
          <button type="submit" className="cc-btn-primary px-4 py-2">
            {isRevision ? 'Apply Revision Diff' : 'Parse & Load Instantly'}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-3">
      <label className="flex flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed border-[var(--cc-border-default)] hover:border-[var(--cc-accent)] focus-within:border-[var(--cc-accent)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--cc-focus-ring)] bg-[var(--cc-bg-code)] p-10 cursor-pointer transition-colors text-center">
        <Upload aria-hidden="true" className="w-8 h-8 text-[var(--cc-accent)]" />
        <span className="text-sm font-medium text-[var(--cc-text-primary)]">
          {isRevision ? (
            <>
              Unified Diff / <code className="cc-inline-code">.clarity.json</code> (extracts
              changed files for revision diff)
            </>
          ) : (
            <>
              Choose a <code className="cc-inline-code">.clarity.json</code> bundle or{' '}
              <code className="cc-inline-code">.diff</code> /{' '}
              <code className="cc-inline-code">.patch</code> file
            </>
          )}
        </span>
        <span className="text-xs text-[var(--cc-text-muted)] max-w-md leading-relaxed">
          {isRevision ? (
            <>
              Concepts, traces, assumptions, and Q&amp;A from the current briefing are preserved
              while file diffs are updated against this revision.
            </>
          ) : (
            <>
              You can also drag-and-drop a <code className="cc-inline-code">.clarity.json</code>,{' '}
              <code className="cc-inline-code">.diff</code>, or{' '}
              <code className="cc-inline-code">.patch</code> file anywhere onto the window.
            </>
          )}
        </span>
        <input
          type="file"
          accept=".json,.diff,.patch,.txt"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            onFileUpload(file);
          }}
          className="sr-only"
        />
      </label>
      {autoDraftStrip}
    </div>
  );
}
