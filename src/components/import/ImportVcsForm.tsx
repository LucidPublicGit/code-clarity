import { useState } from 'react';
import { ChevronRight, Loader2, Sparkles, Upload } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { BridgeTools } from '../AIAgentDrawer';
import {
  GIT_TARGET_PRESETS,
  isNumericPrInput,
  type ImportTab,
} from './importHelpers';

interface ImportVcsFormProps {
  tab: Exclude<ImportTab, 'local-bundles'>;
  isRevision: boolean;
  bridgeOnline: boolean;
  bridgeTools: BridgeTools;
  loading: boolean;
  autoDraftEnabled: boolean;
  onChangeAutoDraft: (enabled: boolean) => void;
  // Perforce fields
  p4Cl: string;
  p4Cwd: string;
  p4Port: string;
  p4Client: string;
  p4User: string;
  onChangeP4Cl: (v: string) => void;
  onChangeP4Cwd: (v: string) => void;
  onChangeP4Port: (v: string) => void;
  onChangeP4Client: (v: string) => void;
  onChangeP4User: (v: string) => void;
  onSubmitPerforce: (e: React.FormEvent) => void;
  // Git fields
  gitRepo: string;
  gitTarget: string;
  onChangeGitRepo: (v: string) => void;
  onChangeGitTarget: (v: string) => void;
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

export function ImportVcsForm({
  tab,
  isRevision,
  bridgeOnline,
  bridgeTools,
  loading,
  autoDraftEnabled,
  onChangeAutoDraft,
  p4Cl,
  p4Cwd,
  p4Port,
  p4Client,
  p4User,
  onChangeP4Cl,
  onChangeP4Cwd,
  onChangeP4Port,
  onChangeP4Client,
  onChangeP4User,
  onSubmitPerforce,
  gitRepo,
  gitTarget,
  onChangeGitRepo,
  onChangeGitTarget,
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

  const filledP4OverrideCount = [p4Cwd, p4Port, p4Client, p4User].filter(
    (value) => value.trim().length > 0
  ).length;
  const needsRepoForPrNumber = isNumericPrInput(prUrlOrNumber);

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
          <Sparkles className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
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
    return (
      <form onSubmit={onSubmitPerforce} className="space-y-3 text-xs">
        {(!bridgeOnline || !bridgeTools.p4) && (
          <div className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] p-3 text-[var(--cc-signal)] leading-relaxed">
            {!bridgeOnline ? (
              <>
                Local tools server is offline. Start Code Clarity locally with{' '}
                <code className="cc-inline-code">npm run dev</code> to pull directly from Perforce,
                or paste the diff output in the Paste Diff / Patch tab.
              </>
            ) : (
              <>
                Perforce (<code className="cc-inline-code">p4</code>) wasn&apos;t found on this
                machine. Install the Helix CLI (<code className="cc-inline-code">p4</code>), or
                paste <code className="cc-inline-code">p4 describe -du &lt;CL&gt;</code> output in
                the Paste Diff / Patch tab.
              </>
            )}
          </div>
        )}
        <div className="space-y-1">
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
        </div>
        <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]/50">
          <button
            type="button"
            aria-expanded={showP4Overrides}
            aria-controls={showP4Overrides ? 'cc-p4-overrides-panel' : undefined}
            onClick={() => setShowP4Overrides((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] transition-colors"
          >
            <span className="inline-flex items-center gap-1.5">
              <ChevronRight
                className={cn(
                  'w-3.5 h-3.5 text-[var(--cc-text-muted)] transition-transform',
                  showP4Overrides && 'rotate-90'
                )}
              />
              Connection overrides (optional)
            </span>
            {filledP4OverrideCount > 0 && (
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] border border-[var(--cc-accent-border)]">
                {filledP4OverrideCount} set
              </span>
            )}
          </button>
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
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {isRevision ? 'Apply Perforce Revision' : 'Import Perforce CL'}
          </button>
        </div>
      </form>
    );
  }

  if (tab === 'git') {
    return (
      <form onSubmit={onSubmitGit} className="space-y-3 text-xs">
        {(!bridgeOnline || !bridgeTools.git) && (
          <div className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] p-3 text-[var(--cc-signal)] leading-relaxed">
            {!bridgeOnline ? (
              <>
                Local tools server is offline. Start Code Clarity locally with{' '}
                <code className="cc-inline-code">npm run dev</code> to read local Git repositories
                directly, or paste <code className="cc-inline-code">git diff</code> in the Paste
                Diff / Patch tab.
              </>
            ) : (
              <>
                Git (<code className="cc-inline-code">git</code>) wasn&apos;t found on this
                machine. Install Git on your PATH, or paste{' '}
                <code className="cc-inline-code">git diff</code> output in the Paste Diff / Patch
                tab.
              </>
            )}
          </div>
        )}
        <div className="space-y-1">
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
            {GIT_TARGET_PRESETS.map((preset) => {
              const selected = gitTarget.trim() === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChangeGitTarget(preset)}
                  className={cn(
                    'px-2 py-0.5 rounded-md border font-mono text-[11px] transition-colors',
                    selected
                      ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-medium'
                      : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)]'
                  )}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>
        {autoDraftStrip}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading || !bridgeOnline || !bridgeTools.git}
            className="cc-btn-primary inline-flex items-center gap-1.5 px-4 py-2 disabled:opacity-40"
          >
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {isRevision ? 'Apply Git Revision' : 'Import Git Diff'}
          </button>
        </div>
      </form>
    );
  }

  if (tab === 'github-pr') {
    return (
      <form onSubmit={onSubmitGithubPr} className="space-y-3 text-xs">
        {!bridgeOnline && (
          <div className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] p-3 text-[var(--cc-signal)] leading-relaxed">
            Local tools server is offline. Start Code Clarity locally with{' '}
            <code className="cc-inline-code">npm run dev</code> to fetch GitHub pull requests
            directly, or paste a PR <code className="cc-inline-code">.diff</code> in the Paste Diff
            / Patch tab.
          </div>
        )}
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
          <div className="space-y-1">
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
            <p className="text-[11px] text-[var(--cc-text-muted)]">
              Used to identify which repository PR #{prUrlOrNumber.trim().replace(/^#/, '')}{' '}
              belongs to.
            </p>
            {!bridgeTools.gh && (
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
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <ChevronRight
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
                className="px-3 pb-3 pt-2 border-t border-[var(--cc-border-subtle)] space-y-1"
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
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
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
      <label className="flex flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed border-[var(--cc-border-default)] hover:border-[var(--cc-accent)] bg-[var(--cc-bg-code)] p-10 cursor-pointer transition-colors text-center">
        <Upload className="w-8 h-8 text-[var(--cc-accent)]" />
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
          onChange={(e) => onFileUpload(e.target.files?.[0])}
          className="hidden"
        />
      </label>
      {autoDraftStrip}
    </div>
  );
}
