import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  LogIn,
  RefreshCw,
  Server,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import { copyTextToClipboard } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { isApplePlatform } from '@/lib/workspaceShell';
import type { BridgeTools } from './AIAgentDrawer';

type CLIProviderId = 'cli-gemini' | 'cli-codex' | 'cli-claude';

interface CLIProviderStatus {
  installed: boolean;
  signedIn: boolean;
  authHint: string;
  installCmd: string;
  loginCmd: string;
}

interface TrueFoundryGatewayStatus {
  configured: boolean;
  hasApiKey: boolean;
  baseUrl: string | null;
  defaultModel: string | null;
  allowPrivateGateway: boolean;
}

interface EnvironmentModalProps {
  open: boolean;
  bridgeOnline: boolean;
  bridgeTools: BridgeTools;
  probingBridge?: boolean;
  onRefreshBridge?: () => void | Promise<boolean | void>;
  onClose: () => void;
  onOpenAiSettings: () => void;
}

export function EnvironmentModal({
  open,
  bridgeOnline,
  bridgeTools,
  probingBridge = false,
  onRefreshBridge,
  onClose,
  onOpenAiSettings,
}: EnvironmentModalProps) {
  const [providers, setProviders] = useState<Partial<Record<CLIProviderId, CLIProviderStatus>>>({});
  const [truefoundryEnv, setTruefoundryEnv] = useState<TrueFoundryGatewayStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showAllOsCommands, setShowAllOsCommands] = useState(false);
  const [copyStatus, setCopyStatus] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);
  const [bridgeRetryFeedback, setBridgeRetryFeedback] = useState<{
    tone: 'connected' | 'offline';
    message: string;
  } | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const providersAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      providersAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setBridgeRetryFeedback(null);
      setCopyStatus(null);
    }
  }, [open]);

  useEffect(() => {
    if (bridgeOnline) {
      setBridgeRetryFeedback((prev) => (prev?.tone === 'offline' ? null : prev));
    }
  }, [bridgeOnline]);

  const loadProviders = useCallback(async () => {
    providersAbortRef.current?.abort();
    const controller = new AbortController();
    providersAbortRef.current = controller;
    const res = await fetch('/api/ai/providers', { signal: controller.signal });
    if (controller.signal.aborted) return;
    if (res.ok) {
      const data = (await res.json()) as {
        providers?: Partial<Record<CLIProviderId, CLIProviderStatus>>;
        gateways?: { truefoundry?: TrueFoundryGatewayStatus };
      };
      if (controller.signal.aborted) return;
      if (data.providers) setProviders(data.providers);
      if (data.gateways?.truefoundry) setTruefoundryEnv(data.gateways.truefoundry);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!bridgeOnline) return;
    setLoading(true);
    try {
      await loadProviders();
    } catch {
      // Preserve last known provider state on transient network or abort errors
    } finally {
      if (!providersAbortRef.current?.signal.aborted) {
        setLoading(false);
      }
    }
  }, [bridgeOnline, loadProviders]);

  useEffect(() => {
    if (open && bridgeOnline) {
      void refresh();
    } else {
      providersAbortRef.current?.abort();
      setLoading(false);
    }
    return () => {
      providersAbortRef.current?.abort();
    };
  }, [open, bridgeOnline, refresh]);

  const handleRefreshStatus = async () => {
    if (!bridgeOnline || loading || probingBridge) return;
    setLoading(true);
    setBridgeRetryFeedback(null);
    try {
      const [bridgeOutcome] = await Promise.allSettled([
        Promise.resolve(onRefreshBridge?.()),
        loadProviders(),
      ]);
      if (isMountedRef.current && bridgeOutcome.status === 'fulfilled') {
        if (bridgeOutcome.value === true) {
          setBridgeRetryFeedback({
            tone: 'connected',
            message: 'Connected to local tools server.',
          });
        } else if (bridgeOutcome.value === false) {
          setBridgeRetryFeedback({
            tone: 'offline',
            message: 'Still offline — start the local tools server with npm run dev.',
          });
        }
      }
    } finally {
      if (!providersAbortRef.current?.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const handleRetryBridge = async () => {
    if (!onRefreshBridge || probingBridge) return;
    setBridgeRetryFeedback(null);
    try {
      const connected = await onRefreshBridge();
      if (!isMountedRef.current) return;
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
    } catch {
      if (!isMountedRef.current) return;
      setBridgeRetryFeedback({
        tone: 'offline',
        message: 'Still offline — start the local tools server with npm run dev.',
      });
    }
  };

  const triggerCliSetup = async (provider: CLIProviderId, action: 'install' | 'login') => {
    setBusyId(provider);
    setNotice(null);
    try {
      const res = await fetch('/api/ai/cli-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, action }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Setup launch failed');
      setNotice(data.message || 'Setup launched in Terminal.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Setup failed');
    } finally {
      setBusyId(null);
    }
  };

  const copyText = async (key: string, text: string) => {
    const result = await copyTextToClipboard(text);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (result.ok) {
      setCopiedKey(key);
      setCopyStatus({ tone: 'success', message: `Copied "${text}" to clipboard.` });
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur));
        copyTimerRef.current = null;
      }, 1500);
    } else {
      setCopiedKey(null);
      setCopyStatus({
        tone: 'error',
        message: 'Copy failed — select and copy manually.',
      });
    }
  };

  const cliRows: Array<{ id: CLIProviderId; label: string; detected: boolean }> = [
    { id: 'cli-gemini', label: 'Google Gemini CLI', detected: bridgeTools.gemini },
    { id: 'cli-codex', label: 'OpenAI Codex CLI', detected: bridgeTools.codex },
    { id: 'cli-claude', label: 'Claude Code CLI', detected: bridgeTools.claude },
  ];

  const isApple = isApplePlatform();
  const isWindows =
    !isApple &&
    typeof navigator !== 'undefined' &&
    /win/i.test(navigator.platform || navigator.userAgent);
  const primarySetupCommand = isWindows
    ? { key: 'win-primary', label: 'Windows (PowerShell)', cmd: '.\\scripts\\setup.ps1' }
    : { key: 'unix-primary', label: isApple ? 'macOS' : 'macOS / Linux', cmd: './scripts/setup.sh' };
  const allSetupCommands: ReadonlyArray<readonly [string, string, string]> = [
    ['mac', 'macOS / Linux', './scripts/setup.sh'],
    ['win', 'Windows (PowerShell)', '.\\scripts\\setup.ps1'],
    ['doc', 'Preflight Check', 'npm run doctor'],
  ];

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
          <Dialog.Popup className="cc-animate-modal w-full max-w-xl max-h-[88dvh] rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl flex flex-col overflow-hidden">
            <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Wrench className="w-4 h-4 text-[var(--cc-accent)] shrink-0" />
                <div className="min-w-0">
                  <Dialog.Title className="font-display text-sm font-semibold text-[var(--cc-text-primary)] truncate">
                    Environment &amp; Quick Setup
                  </Dialog.Title>
                  <Dialog.Description className="text-xs text-[var(--cc-text-muted)] truncate">
                    Check local Git, Perforce, and GitHub tools, AI CLIs, and teammate setup.
                  </Dialog.Description>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {bridgeOnline && (
                  <button
                    type="button"
                    disabled={loading || probingBridge}
                    aria-busy={loading || probingBridge}
                    onClick={() => void handleRefreshStatus()}
                    aria-label="Refresh environment status"
                    title="Refresh status"
                    className="cc-btn-secondary cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center disabled:opacity-50"
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={cn('w-3.5 h-3.5', (loading || probingBridge) && 'animate-spin')}
                    />
                  </button>
                )}
                <Dialog.Close
                  aria-label="Close environment modal"
                  className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </Dialog.Close>
              </div>
            </div>

        <div className="flex-1 min-h-0 overflow-y-auto cc-overscroll-contain px-4 pt-4 sm:px-5 sm:pt-5 cc-safe-pb-4 space-y-4 text-xs">
          {/* Polite live region for clipboard copy status / inline error */}
          {copyStatus && (
            <div
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className={
                copyStatus.tone === 'error'
                  ? 'rounded-lg border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] px-3 py-2 text-xs text-[var(--cc-text-primary)] flex items-center justify-between gap-2'
                  : 'sr-only'
              }
            >
              {copyStatus.tone === 'error' ? (
                <>
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--cc-danger)] shrink-0" />
                    {copyStatus.message}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCopyStatus(null)}
                    aria-label="Dismiss clipboard error"
                    className="text-[11px] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] px-1"
                  >
                    ×
                  </button>
                </>
              ) : (
                copyStatus.message
              )}
            </div>
          )}

          {!bridgeOnline ? (
            <>
              {/* Honest Offline Status Card */}
              <section className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--cc-text-primary)] flex items-center gap-1.5">
                    <Server className="w-3.5 h-3.5 text-[var(--cc-accent)]" />
                    Browser-Only Workspace
                  </span>
                  <span className="text-xs font-mono px-2 py-0.5 rounded-md border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-muted)]">
                    Offline Viewer Mode
                  </span>
                </div>

                <p className="text-[var(--cc-text-secondary)] leading-relaxed">
                  No local tools server is connected. Everything below already works right here in
                  your browser:
                </p>

                <ul className="space-y-1.5 text-[var(--cc-text-secondary)]">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0 mt-0.5" />
                    <span>Review diffs, execution traces, concepts, risks, and Q&amp;A threads</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0 mt-0.5" />
                    <span>
                      Import <code className="cc-inline-code">.clarity.json</code>,{' '}
                      <code className="cc-inline-code">.diff</code>, or{' '}
                      <code className="cc-inline-code">.patch</code> files, or paste unified diffs
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0 mt-0.5" />
                    <span>
                      Save local review notes and export{' '}
                      <code className="cc-inline-code">.review.json</code> feedback or standalone{' '}
                      <code className="cc-inline-code">.html</code>
                    </span>
                  </li>
                </ul>

                <div className="pt-2 border-t border-[var(--cc-border-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[11px] text-[var(--cc-text-muted)]">
                      Want AI assistance in the browser?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAiSettings();
                      }}
                      className="text-xs font-medium text-[var(--cc-accent)] hover:underline cursor-pointer"
                    >
                      AI Providers &amp; API Keys →
                    </button>
                  </div>
                  {onRefreshBridge && (
                    <button
                      type="button"
                      disabled={probingBridge}
                      aria-busy={probingBridge || undefined}
                      onClick={() => void handleRetryBridge()}
                      className="cc-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-xs shrink-0 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={cn('w-3 h-3', probingBridge && 'animate-spin')}
                        aria-hidden="true"
                      />
                      <span>Retry connection</span>
                    </button>
                  )}
                </div>

                {bridgeRetryFeedback && (
                  <div
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                    className={cn(
                      'rounded-lg border px-3 py-2 text-xs flex items-center gap-2',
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
              </section>

              {/* Collapsible Local Tools Disclosure */}
              <details className="group rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]">
                <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer select-none px-3.5 py-3 flex items-center justify-between gap-2 font-semibold text-[var(--cc-text-primary)] hover:text-[var(--cc-accent)] transition-colors">
                  <span className="inline-flex items-center gap-1.5">
                    <ChevronRight
                      className="w-3.5 h-3.5 text-[var(--cc-text-muted)] transition-transform group-open:rotate-90 shrink-0"
                      aria-hidden="true"
                    />
                    <Terminal className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0" />
                    <span>Connect Local Tools (Git, Perforce, AI CLIs)</span>
                  </span>
                  <span className="text-[11px] font-normal text-[var(--cc-text-muted)]">
                    Optional
                  </span>
                </summary>
                <div className="px-3.5 pb-3.5 pt-2 border-t border-[var(--cc-border-subtle)] space-y-2.5">
                  <p className="text-[11px] text-[var(--cc-text-muted)] leading-relaxed">
                    Run Code Clarity locally to pull diffs directly from Git, Perforce, or GitHub
                    PRs, save local bundles, or use Local AI CLIs (Gemini, Codex, Claude).
                  </p>

                  <div className="space-y-1.5">
                    {[
                      [primarySetupCommand.key, primarySetupCommand.label, primarySetupCommand.cmd],
                      ['dev-start', 'Start local server', 'npm run dev'],
                    ].map(([key, label, cmd]) => (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-3 py-1.5"
                      >
                        <div className="min-w-0">
                          <span className="text-[11px] text-[var(--cc-text-muted)] mr-2">
                            {label}:
                          </span>
                          <code className="font-mono text-xs text-[var(--cc-accent)]">{cmd}</code>
                        </div>
                        <button
                          type="button"
                          onClick={() => void copyText(key, cmd)}
                          aria-label={`Copy ${label} command`}
                          title="Copy command"
                          className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 shrink-0 inline-flex items-center justify-center"
                        >
                          {copiedKey === key ? (
                            <Check className="w-3.5 h-3.5 text-[var(--cc-positive)]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      aria-expanded={showAllOsCommands}
                      onClick={() => setShowAllOsCommands((prev) => !prev)}
                      className="text-[11px] text-[var(--cc-accent)] hover:underline cursor-pointer"
                    >
                      {showAllOsCommands ? 'Hide all OS commands' : 'View all OS commands'}
                    </button>
                  </div>

                  {showAllOsCommands && (
                    <div className="space-y-1.5 pt-1">
                      {allSetupCommands.map(([key, label, cmd]) => (
                        <div
                          key={key}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-3 py-1.5"
                        >
                          <div className="min-w-0">
                            <span className="text-[11px] text-[var(--cc-text-muted)] mr-2">
                              {label}:
                            </span>
                            <code className="font-mono text-xs text-[var(--cc-accent)]">{cmd}</code>
                          </div>
                          <button
                            type="button"
                            onClick={() => void copyText(`all-${key}`, cmd)}
                            aria-label={`Copy ${label} command`}
                            title="Copy command"
                            className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 shrink-0 inline-flex items-center justify-center"
                          >
                            {copiedKey === `all-${key}` ? (
                              <Check className="w-3.5 h-3.5 text-[var(--cc-positive)]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </details>
            </>
          ) : (
            <>
              {bridgeRetryFeedback && (
                <div
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                  className={cn(
                    'rounded-lg border px-3 py-2 text-xs flex items-center gap-2',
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

              {/* Bridge & VCS Status (Online) */}
              <section className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--cc-text-primary)] flex items-center gap-1.5">
                    <Server className="w-3.5 h-3.5 text-[var(--cc-accent)]" />
                    Local Tools Server &amp; Version Control
                  </span>
                  <span className="text-xs font-mono px-2 py-0.5 rounded-md border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]">
                    Connected
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-[var(--cc-text-secondary)]">Git CLI</span>
                    <span
                      className={
                        bridgeTools.git
                          ? 'text-[var(--cc-positive)] font-semibold'
                          : 'text-[var(--cc-text-muted)]'
                      }
                    >
                      {bridgeTools.git ? 'Ready' : 'Not installed'}
                    </span>
                  </div>
                  <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-[var(--cc-text-secondary)]">Perforce (p4)</span>
                    <span
                      className={
                        bridgeTools.p4
                          ? 'text-[var(--cc-positive)] font-semibold'
                          : 'text-[var(--cc-text-muted)]'
                      }
                    >
                      {bridgeTools.p4 ? 'Ready' : 'Not installed'}
                    </span>
                  </div>
                  <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-[var(--cc-text-secondary)]">GitHub CLI (gh)</span>
                    <span
                      className={
                        bridgeTools.gh
                          ? 'text-[var(--cc-positive)] font-semibold'
                          : 'text-[var(--cc-signal)]'
                      }
                    >
                      {bridgeTools.gh ? 'Ready' : 'URL only'}
                    </span>
                  </div>
                </div>

                {!bridgeTools.gh ? (
                  <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--cc-text-muted)]">
                    <span className="leading-relaxed">
                      For private GitHub PR imports, install{' '}
                      <code className="cc-inline-code">gh</code> (
                      <code className="cc-inline-code">brew install gh</code> /{' '}
                      <code className="cc-inline-code">winget install GitHub.cli</code>) and run{' '}
                      <code className="cc-inline-code">gh auth login</code>.
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyText('gh-auth', 'gh auth login')}
                      aria-label="Copy gh auth login command"
                      title="Copy gh auth login"
                      className="cc-btn-ghost cc-touch-pill px-2 py-1 inline-flex items-center gap-1 text-[11px] shrink-0"
                    >
                      {copiedKey === 'gh-auth' ? (
                        <Check className="w-3 h-3 text-[var(--cc-positive)]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>Copy auth</span>
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-[var(--cc-text-muted)] px-0.5">
                    Tip: run <code className="cc-inline-code">gh auth login</code> if private GitHub
                    PRs require sign-in.
                  </p>
                )}
              </section>

              {/* Local AI CLIs */}
              <section className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--cc-text-primary)]">
                    Local AI CLIs (Optional)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAiSettings();
                    }}
                    className="text-xs text-[var(--cc-accent)] hover:underline cursor-pointer"
                  >
                    AI Providers &amp; API Keys →
                  </button>
                </div>

                {cliRows.map((row) => {
                  const st = providers[row.id];
                  const installed = st?.installed ?? row.detected;
                  const signedIn = st?.signedIn ?? false;
                  const isBusy = busyId === row.id;

                  return (
                    <div
                      key={row.id}
                      className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--cc-text-primary)] flex items-center gap-1.5">
                          {installed && signedIn && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0" />
                          )}
                          <span>{row.label}</span>
                        </div>
                        <div className="text-xs text-[var(--cc-text-muted)] truncate mt-0.5">
                          {st?.authHint || (installed ? 'Installed' : 'Not installed')}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void triggerCliSetup(row.id, installed ? 'login' : 'install')
                        }
                        className={cn(
                          'shrink-0 inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-50',
                          installed && signedIn ? 'cc-btn-secondary' : 'cc-btn-primary'
                        )}
                      >
                        {isBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : installed ? (
                          <LogIn className="w-3 h-3" />
                        ) : (
                          <Download className="w-3 h-3" />
                        )}
                        {!installed ? 'Install' : signedIn ? 'Re-auth' : 'Sign in'}
                      </button>
                    </div>
                  );
                })}

                {notice && (
                  <div className="rounded-lg border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] px-3 py-2 text-xs text-[var(--cc-accent)]">
                    {notice}
                  </div>
                )}

                {truefoundryEnv?.configured && (
                  <div className="rounded-lg border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--cc-text-primary)] flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0" />
                        <span>Enterprise Gateway (TrueFoundry)</span>
                      </div>
                      <div className="text-xs text-[var(--cc-text-secondary)] mt-0.5 truncate">
                        {truefoundryEnv.baseUrl || 'Default gateway'}
                        {truefoundryEnv.hasApiKey ? ' · Server API key active' : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAiSettings();
                      }}
                      className="cc-btn-secondary shrink-0 px-2.5 py-1 text-xs"
                    >
                      Configure
                    </button>
                  </div>
                )}
              </section>

              {/* Teammate Onboarding Commands (collapsed) */}
              <details className="group rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]">
                <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer select-none px-3.5 py-3 flex items-center justify-between gap-2 font-semibold text-[var(--cc-text-primary)] hover:text-[var(--cc-accent)] transition-colors">
                  <span className="inline-flex items-center gap-1.5">
                    <ChevronRight
                      className="w-3.5 h-3.5 text-[var(--cc-text-muted)] transition-transform group-open:rotate-90 shrink-0"
                      aria-hidden="true"
                    />
                    <Terminal className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0" />
                    <span>Share setup commands with teammates</span>
                  </span>
                </summary>
                <div className="px-3.5 pb-3.5 pt-2 border-t border-[var(--cc-border-subtle)] space-y-2">
                  {allSetupCommands.map(([key, label, cmd]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-3 py-1.5"
                    >
                      <div className="min-w-0">
                        <span className="text-[11px] text-[var(--cc-text-muted)] mr-2">
                          {label}:
                        </span>
                        <code className="font-mono text-xs text-[var(--cc-accent)]">{cmd}</code>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyText(key, cmd)}
                        aria-label={`Copy ${label} command`}
                        title="Copy command"
                        className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 shrink-0 inline-flex items-center justify-center"
                      >
                        {copiedKey === key ? (
                          <Check className="w-3.5 h-3.5 text-[var(--cc-positive)]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </details>
            </>
          )}
        </div>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
