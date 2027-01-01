import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  Info,
  Loader2,
  LogIn,
  RefreshCw,
} from 'lucide-react';
import type { AIProviderKind, AISettings } from '@shared/schema';
import { saveSessionOnlyKeyPref } from '@/lib/aiClient';
import { copyTextToClipboard } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import {
  isCliProvider,
  PROVIDER_LABELS,
  type CLIProviderId,
  type CLIProviderStatus,
  type DiscoverNotice,
  type ModelOption,
  type TrueFoundryGatewayStatus,
} from './aiDrawerTypes';

const OPENAI_COMPAT_PRESETS: ReadonlyArray<{
  label: string;
  url: string;
  defaultModel: string;
}> = [
  { label: 'OpenAI', url: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini' },
  { label: 'Ollama Local', url: 'http://localhost:11434/v1', defaultModel: 'qwen2.5-coder:14b' },
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1', defaultModel: 'openai/gpt-4o-mini' },
];

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function getUrlOrigin(url: string): string | null {
  try {
    return new URL(url.trim()).origin.toLowerCase();
  } catch {
    return null;
  }
}

interface AIProviderSettingsProps {
  settings: AISettings;
  bridgeOnline: boolean;
  cliProviders: Record<CLIProviderId, CLIProviderStatus>;
  truefoundryEnv?: TrueFoundryGatewayStatus | null;
  activeModels: ModelOption[];
  currentModelInPresets: boolean;
  customModelMode: boolean;
  sessionOnlyKey: boolean;
  setupBusy: boolean;
  setupNotice: string | null;
  discoverBusy: boolean;
  discoverNotice: DiscoverNotice | null;
  onCloseSettings: () => void;
  onUpdateSettings: (next: AISettings) => void;
  onSetCustomModelMode: (next: boolean) => void;
  onSetSessionOnlyKey: (next: boolean) => void;
  onSetSetupNotice: (next: string | null) => void;
  onSetDiscoverNotice: (next: DiscoverNotice | null) => void;
  onFetchProviderStatuses: () => void;
  onCliSetup: (provider: CLIProviderId, action: 'login' | 'install') => void;
  onDiscoverModels: () => void;
}

export function AIProviderSettings({
  settings,
  bridgeOnline,
  cliProviders,
  truefoundryEnv = null,
  activeModels,
  currentModelInPresets,
  customModelMode,
  sessionOnlyKey,
  setupBusy,
  setupNotice,
  discoverBusy,
  discoverNotice,
  onCloseSettings,
  onUpdateSettings,
  onSetCustomModelMode,
  onSetSessionOnlyKey,
  onSetSetupNotice,
  onSetDiscoverNotice,
  onFetchProviderStatuses,
  onCliSetup,
  onDiscoverModels,
}: AIProviderSettingsProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [copyMessage, setCopyMessage] = useState<string>('');
  const [customGatewayExpanded, setCustomGatewayExpanded] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyCommand = async (cmd: string) => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    const result = await copyTextToClipboard(cmd);
    if (result.ok) {
      setCopyState('copied');
      setCopyMessage('Install command copied to clipboard.');
      copyTimerRef.current = window.setTimeout(() => {
        setCopyState('idle');
        setCopyMessage('');
      }, 2000);
    } else {
      setCopyState('error');
      setCopyMessage(
        result.error
          ? `Could not copy install command: ${result.error}`
          : 'Could not copy install command to clipboard.'
      );
    }
  };

  const applyProviderChange = (provider: AIProviderKind) => {
    onSetSetupNotice(null);
    onSetDiscoverNotice(null);
    onSetCustomModelMode(false);
    let baseUrl = settings.baseUrl;
    let model = 'auto';
    if (provider === 'openai-compatible') {
      baseUrl = 'https://api.openai.com/v1';
      model = 'gpt-4o-mini';
    } else if (provider === 'anthropic') {
      baseUrl = 'https://api.anthropic.com';
      model = 'claude-sonnet-4-20250514';
    } else if (provider === 'gemini') {
      baseUrl = 'https://generativelanguage.googleapis.com';
      model = 'gemini-2.5-flash';
    } else if (provider === 'truefoundry') {
      baseUrl = truefoundryEnv?.baseUrl || 'https://gateway.truefoundry.ai';
      model = truefoundryEnv?.defaultModel || 'openai-main/gpt-4o-mini';
    }
    setCustomGatewayExpanded(false);
    onUpdateSettings({ ...settings, provider, baseUrl, model });
  };

  const isCli = isCliProvider(settings.provider);
  const isDemo = settings.provider === 'demo';
  const isApiKeyProvider = !isDemo && !isCli;
  const isTrueFoundry = settings.provider === 'truefoundry';
  const cliOfflineSelected = !bridgeOnline && isCli;
  const activeCliStatus = isCliProvider(settings.provider)
    ? cliProviders[settings.provider]
    : null;

  const normalizedBaseUrl = normalizeUrl(settings.baseUrl || '');
  const matchedOpenAiPreset =
    settings.provider === 'openai-compatible'
      ? OPENAI_COMPAT_PRESETS.find((p) => normalizeUrl(p.url) === normalizedBaseUrl)
      : undefined;
  const hasCustomOpenAiBaseUrl =
    settings.provider === 'openai-compatible' &&
    normalizedBaseUrl.length > 0 &&
    !matchedOpenAiPreset;
  const shouldOpenAdvancedInitially =
    customGatewayExpanded ||
    customModelMode ||
    (isApiKeyProvider && !currentModelInPresets) ||
    hasCustomOpenAiBaseUrl;

  const tfyEnvActive = Boolean(bridgeOnline && isTrueFoundry && truefoundryEnv?.configured);
  const tfyServerUrl = truefoundryEnv?.baseUrl ? normalizeUrl(truefoundryEnv.baseUrl) : null;
  const tfyUrlMatchesServerEnv = Boolean(
    tfyEnvActive &&
      (tfyServerUrl
        ? getUrlOrigin(normalizedBaseUrl) === getUrlOrigin(tfyServerUrl)
        : normalizedBaseUrl === 'https://gateway.truefoundry.ai' ||
          normalizedBaseUrl === 'https://llm-gateway.truefoundry.com')
  );
  const tfyServerUrlDiffers = Boolean(
    tfyEnvActive && tfyServerUrl && normalizedBaseUrl !== tfyServerUrl
  );

  const formatCliOptionLabel = (id: CLIProviderId, name: string) => {
    const st = cliProviders[id];
    if (!st.installed) return `${name} (1-click install)`;
    return st.signedIn ? `${name} (connected)` : `${name} (sign in)`;
  };

  const apiProviderOptions = (
    <>
      <option value="openai-compatible">OpenAI / Local LLM / OpenRouter</option>
      <option value="anthropic">Anthropic Claude</option>
      <option value="gemini">Google Gemini</option>
      <option value="truefoundry">Enterprise Gateway (TrueFoundry)</option>
      <option value="demo">Demo Mode (Simulated)</option>
    </>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--cc-bg-canvas)]">
      {/* Dedicated Settings Top Bar */}
      <div className="shrink-0 px-4 py-2.5 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onCloseSettings}
          className="cc-btn-ghost cc-touch-pill -ml-1.5 px-2 py-1 text-xs font-medium inline-flex items-center gap-1.5 text-[var(--cc-text-primary)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Back to Chat
        </button>
        {isApiKeyProvider && (
          <span className="text-[11px] text-[var(--cc-text-muted)] truncate">
            {sessionOnlyKey ? 'Key stored for this tab only' : 'Saved in browser'}
          </span>
        )}
      </div>

      {/* Scrollable Full-Height Settings Form */}
      <div className="flex-1 min-h-0 overflow-y-auto cc-overscroll-contain cc-scroll-thin p-4 space-y-4 text-[13px]">
        <div className="space-y-1">
          <h2 className="font-display text-sm font-semibold text-[var(--cc-text-primary)]">
            AI Provider &amp; Model
          </h2>
          <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
            Choose how Ask AI answers questions about this change.
          </p>
        </div>

        {/* Recovery banner when a local CLI provider is selected while offline */}
        {cliOfflineSelected && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] p-3 space-y-2.5 text-xs"
          >
            <div className="flex items-start gap-2 text-[var(--cc-text-primary)]">
              <AlertTriangle
                className="w-4 h-4 text-[var(--cc-signal)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <p className="leading-relaxed">
                <strong>{PROVIDER_LABELS[settings.provider]}</strong> needs the local tools server,
                which is currently offline. Switch to an API key provider or Demo Mode to continue.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pl-6">
              <button
                type="button"
                onClick={() => applyProviderChange('openai-compatible')}
                className="cc-btn-primary px-2.5 py-1.5 text-xs"
              >
                Use API Key Provider
              </button>
              <button
                type="button"
                onClick={() => applyProviderChange('demo')}
                className="cc-btn-secondary px-2.5 py-1.5 text-xs"
              >
                Use Demo Mode
              </button>
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="cc-ai-provider" className="text-xs font-medium text-[var(--cc-text-secondary)] block">
            Provider
          </label>
          <select
            id="cc-ai-provider"
            value={cliOfflineSelected ? '' : settings.provider}
            onChange={(e) => {
              if (!e.target.value) return;
              applyProviderChange(e.target.value as AIProviderKind);
            }}
            className="cc-input w-full px-3 py-2 text-[13px]"
          >
            {cliOfflineSelected && (
              <option value="" disabled>
                Select an available provider…
              </option>
            )}
            {bridgeOnline ? (
              <>
                <optgroup label="Local AI CLIs (No API Key)">
                  <option value="cli-gemini">
                    {formatCliOptionLabel('cli-gemini', 'Gemini CLI (Google)')}
                  </option>
                  <option value="cli-codex">
                    {formatCliOptionLabel('cli-codex', 'Codex CLI (OpenAI)')}
                  </option>
                  <option value="cli-claude">
                    {formatCliOptionLabel('cli-claude', 'Claude Code CLI (Anthropic)')}
                  </option>
                </optgroup>
                <optgroup label="API Providers & Demo">{apiProviderOptions}</optgroup>
              </>
            ) : (
              apiProviderOptions
            )}
          </select>
        </div>

        {/* Honest Demo Mode Explanation */}
        {isDemo && (
          <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--cc-text-primary)]">
              <Info className="w-4 h-4 text-[var(--cc-signal)] shrink-0" aria-hidden="true" />
              <span>Demo Mode (Simulated)</span>
            </div>
            <p className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
              Replies are simulated locally from this briefing with no external AI call—select an
              API provider above anytime to connect a live model.
            </p>
          </div>
        )}

        {/* CLI Provider Setup & Model Selector (only when bridge is online) */}
        {isCli && bridgeOnline && activeCliStatus && (
          <div className="space-y-3 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium flex items-center gap-1.5 min-w-0">
                {activeCliStatus.installed && activeCliStatus.signedIn ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0" />
                    <span className="text-[var(--cc-positive)] truncate">
                      {activeCliStatus.authHint}
                    </span>
                  </>
                ) : activeCliStatus.installed ? (
                  <span className="text-[var(--cc-signal)] truncate">
                    Installed · Sign-in needed
                  </span>
                ) : (
                  <span className="text-[var(--cc-text-secondary)] truncate">Not installed yet</span>
                )}
              </span>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onFetchProviderStatuses}
                  title="Refresh connection status"
                  aria-label="Refresh connection status"
                  className="cc-btn-secondary p-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={setupBusy}
                  onClick={() =>
                    onCliSetup(
                      settings.provider as CLIProviderId,
                      activeCliStatus.installed ? 'login' : 'install'
                    )
                  }
                  className="cc-btn-primary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs disabled:opacity-50"
                >
                  {setupBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : activeCliStatus.installed ? (
                    <LogIn className="w-3.5 h-3.5" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {!activeCliStatus.installed
                    ? 'Install & Sign in'
                    : activeCliStatus.signedIn
                      ? 'Re-auth'
                      : 'Sign in'}
                </button>
              </div>
            </div>

            {!activeCliStatus.installed && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--cc-text-secondary)]">
                  <span className="truncate">{activeCliStatus.installCmd}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCommand(activeCliStatus.installCmd)}
                    aria-label="Copy install command"
                    title="Copy install command"
                    className="text-[var(--cc-accent)] hover:opacity-80 shrink-0"
                  >
                    {copyState === 'copied' ? (
                      <Check className="w-3.5 h-3.5 text-[var(--cc-positive)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                <div role="status" aria-live="polite" className="min-h-0">
                  {copyState === 'error' && (
                    <p className="flex items-start gap-1.5 text-[11px] text-[var(--cc-danger)]">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{copyMessage}</span>
                    </p>
                  )}
                  {copyState === 'copied' && <span className="sr-only">{copyMessage}</span>}
                </div>
              </div>
            )}

            {setupNotice && (
              <p className="text-xs text-[var(--cc-accent)] leading-relaxed">{setupNotice}</p>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="cc-ai-cli-model"
                className="text-xs font-medium text-[var(--cc-text-secondary)] block"
              >
                Model
              </label>
              <select
                id="cc-ai-cli-model"
                value={settings.model || 'auto'}
                onChange={(e) => {
                  onSetCustomModelMode(false);
                  onUpdateSettings({ ...settings, model: e.target.value });
                }}
                className="cc-input w-full px-3 py-2 font-mono text-xs"
              >
                {activeCliStatus.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                {!currentModelInPresets && settings.model && (
                  <option value={settings.model}>{settings.model} (custom)</option>
                )}
              </select>
            </div>

            <details
              key={`adv-${settings.provider}`}
              open={customModelMode || !currentModelInPresets || undefined}
              className="group rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]"
            >
              <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] list-none flex items-center justify-between gap-2">
                <span>Advanced connection options</span>
                <ChevronRight
                  className="w-3.5 h-3.5 text-[var(--cc-text-muted)] transition-transform group-open:rotate-90"
                  aria-hidden="true"
                />
              </summary>
              <div className="px-3 pb-3 pt-1 space-y-1.5 border-t border-[var(--cc-border-subtle)]">
                <label
                  htmlFor="cc-ai-custom-model"
                  className="text-xs text-[var(--cc-text-muted)] block"
                >
                  Custom model ID
                </label>
                <input
                  id="cc-ai-custom-model"
                  type="text"
                  placeholder="Enter exact model ID (or auto)"
                  value={settings.model}
                  onChange={(e) => {
                    onSetCustomModelMode(true);
                    onUpdateSettings({ ...settings, model: e.target.value });
                  }}
                  className="cc-input w-full px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
            </details>
          </div>
        )}

        {/* Direct API / Gateway Setup */}
        {isApiKeyProvider && (
          <div className="space-y-3.5">
            {settings.provider === 'openai-compatible' && (
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-[var(--cc-text-secondary)] block">
                  Quick preset
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {OPENAI_COMPAT_PRESETS.map((preset) => {
                    const isActive = matchedOpenAiPreset?.label === preset.label;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        aria-pressed={isActive && !customGatewayExpanded}
                        onClick={() => {
                          setCustomGatewayExpanded(false);
                          onSetCustomModelMode(false);
                          onUpdateSettings({
                            ...settings,
                            baseUrl: preset.url,
                            model: preset.defaultModel,
                          });
                        }}
                        className={cn(
                          'cc-touch-pill px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors',
                          isActive && !customGatewayExpanded
                            ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                            : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    aria-pressed={customGatewayExpanded || hasCustomOpenAiBaseUrl}
                    onClick={() => {
                      setCustomGatewayExpanded(true);
                      if (matchedOpenAiPreset) {
                        onUpdateSettings({ ...settings, baseUrl: '' });
                      }
                    }}
                    className={cn(
                      'cc-touch-pill px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors',
                      customGatewayExpanded || hasCustomOpenAiBaseUrl
                        ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                        : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                    )}
                  >
                    Custom Gateway
                  </button>
                </div>
              </div>
            )}

            {isTrueFoundry && (
              <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-3 text-xs text-[var(--cc-text-secondary)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-[var(--cc-text-primary)]">
                    Enterprise Gateway (TrueFoundry)
                  </div>
                  {tfyEnvActive && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] shrink-0">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      Server env ready
                    </span>
                  )}
                </div>
                <p className="text-[var(--cc-text-muted)] leading-relaxed">
                  {tfyEnvActive && truefoundryEnv?.hasApiKey && tfyUrlMatchesServerEnv
                    ? 'Connected via local tools server environment. Click Fetch Models to load your workspace models, or start chatting right away.'
                    : 'Enter your Gateway URL and API token, then click Fetch Models to verify and load your workspace model list.'}
                </p>
                {tfyServerUrlDiffers && tfyServerUrl && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] px-2.5 py-1.5 text-[11px]">
                    <span className="text-[var(--cc-text-primary)] truncate">
                      Server URL: <code className="cc-inline-code">{tfyServerUrl}</code>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          ...settings,
                          baseUrl: tfyServerUrl,
                          ...(truefoundryEnv?.defaultModel
                            ? { model: truefoundryEnv.defaultModel }
                            : {}),
                        })
                      }
                      className="font-semibold text-[var(--cc-accent)] hover:underline shrink-0"
                    >
                      Use server URL
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* TrueFoundry requires Gateway URL directly visible */}
            {isTrueFoundry && (
              <div className="space-y-1.5">
                <label
                  htmlFor="cc-ai-base-url"
                  className="text-xs font-medium text-[var(--cc-text-secondary)] block"
                >
                  Gateway URL
                </label>
                <input
                  id="cc-ai-base-url"
                  type="text"
                  placeholder="https://gateway.truefoundry.ai or https://<tenant>.truefoundry.cloud/api/llm"
                  value={settings.baseUrl}
                  onChange={(e) => onUpdateSettings({ ...settings, baseUrl: e.target.value })}
                  className="cc-input w-full px-3 py-2 font-mono text-xs"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="cc-ai-api-model"
                  className="text-xs font-medium text-[var(--cc-text-secondary)]"
                >
                  Model
                </label>
                {(isTrueFoundry || settings.provider === 'openai-compatible') && (
                  <button
                    type="button"
                    disabled={discoverBusy}
                    onClick={onDiscoverModels}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--cc-positive)] hover:underline disabled:opacity-50"
                  >
                    {discoverBusy ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3 h-3" />
                    )}
                    Fetch Models
                  </button>
                )}
              </div>
              {discoverNotice && (
                <p
                  role={discoverNotice.tone === 'error' ? 'alert' : 'status'}
                  className={cn(
                    'flex items-start gap-1.5 text-xs leading-relaxed',
                    discoverNotice.tone === 'error'
                      ? 'text-[var(--cc-danger)]'
                      : 'text-[var(--cc-positive)]'
                  )}
                >
                  {discoverNotice.tone === 'error' ? (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <span>{discoverNotice.message}</span>
                </p>
              )}
              <select
                id="cc-ai-api-model"
                value={settings.model || activeModels[0]?.id || ''}
                onChange={(e) => {
                  onSetCustomModelMode(false);
                  onUpdateSettings({ ...settings, model: e.target.value });
                }}
                className="cc-input w-full px-3 py-2 font-mono text-xs"
              >
                {activeModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                {!currentModelInPresets && settings.model && (
                  <option value={settings.model}>{settings.model} (custom)</option>
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="cc-ai-api-key"
                className="text-xs font-medium text-[var(--cc-text-secondary)] block"
              >
                {isTrueFoundry
                  ? 'Gateway API Token'
                  : settings.provider === 'openai-compatible'
                    ? 'API Key (optional for local Ollama)'
                    : 'API Key'}
              </label>
              <input
                id="cc-ai-api-key"
                type="password"
                placeholder={
                  isTrueFoundry
                    ? tfyEnvActive && truefoundryEnv?.hasApiKey && tfyUrlMatchesServerEnv
                      ? 'Using server TRUEFOUNDRY_API_KEY (optional override)'
                      : 'tfy-...'
                    : settings.provider === 'anthropic'
                      ? 'sk-ant-...'
                      : settings.provider === 'gemini'
                        ? 'AIza...'
                        : 'sk-... (leave blank for local Ollama)'
                }
                value={settings.apiKey}
                onChange={(e) => onUpdateSettings({ ...settings, apiKey: e.target.value })}
                className="cc-input w-full px-3 py-2 font-mono text-xs"
              />
              {isTrueFoundry && bridgeOnline && (
                <p className="text-[11px] text-[var(--cc-text-muted)] leading-relaxed">
                  {tfyEnvActive && truefoundryEnv?.hasApiKey && tfyUrlMatchesServerEnv ? (
                    <>
                      <code className="cc-inline-code">TRUEFOUNDRY_API_KEY</code> is active in your
                      local tools server environment — leave blank to use it.
                    </>
                  ) : (
                    <>
                      Optional if <code className="cc-inline-code">TRUEFOUNDRY_API_KEY</code> is set
                      in your local tools server environment.
                    </>
                  )}
                </p>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs text-[var(--cc-text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={sessionOnlyKey}
                onChange={(e) => {
                  const checked = e.target.checked;
                  onSetSessionOnlyKey(checked);
                  saveSessionOnlyKeyPref(checked);
                  onUpdateSettings({ ...settings });
                }}
                className="rounded accent-[var(--cc-accent)]"
              />
              <span>Keep API key for this tab only (cleared on close)</span>
            </label>

            {/* Collapsible Advanced Connection Options */}
            <details
              key={`adv-${settings.provider}-${customGatewayExpanded ? 'custom' : 'std'}`}
              open={shouldOpenAdvancedInitially || undefined}
              className="group rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)]"
            >
              <summary className="cursor-pointer select-none px-3 py-2.5 text-xs font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] list-none flex items-center justify-between gap-2">
                <span>Advanced connection options</span>
                <ChevronRight
                  className="w-3.5 h-3.5 text-[var(--cc-text-muted)] transition-transform group-open:rotate-90"
                  aria-hidden="true"
                />
              </summary>
              <div className="px-3 pb-3 pt-2 space-y-3 border-t border-[var(--cc-border-subtle)]">
                {!isTrueFoundry && (
                  <div className="space-y-1">
                    <label
                      htmlFor="cc-ai-base-url"
                      className="text-xs text-[var(--cc-text-muted)] block"
                    >
                      Base URL
                    </label>
                    <input
                      id="cc-ai-base-url"
                      type="text"
                      placeholder={
                        settings.provider === 'anthropic'
                          ? 'https://api.anthropic.com'
                          : settings.provider === 'gemini'
                            ? 'https://generativelanguage.googleapis.com'
                            : 'https://api.openai.com/v1'
                      }
                      value={settings.baseUrl}
                      onChange={(e) => onUpdateSettings({ ...settings, baseUrl: e.target.value })}
                      className="cc-input w-full px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label
                    htmlFor="cc-ai-custom-model"
                    className="text-xs text-[var(--cc-text-muted)] block"
                  >
                    Custom model ID
                  </label>
                  <input
                    id="cc-ai-custom-model"
                    type="text"
                    placeholder={
                      isTrueFoundry
                        ? 'provider_account/model_name'
                        : 'Enter custom model ID'
                    }
                    value={settings.model}
                    onChange={(e) => {
                      onSetCustomModelMode(true);
                      onUpdateSettings({ ...settings, model: e.target.value });
                    }}
                    className="cc-input w-full px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>

                {bridgeOnline && (
                  <label className="flex items-center gap-2 text-xs text-[var(--cc-text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={settings.useLocalBridge}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, useLocalBridge: e.target.checked })
                      }
                      className="rounded accent-[var(--cc-accent)]"
                    />
                    <span>Proxy requests via local tools server</span>
                  </label>
                )}
              </div>
            </details>
          </div>
        )}
      </div>

      {/* Dedicated Settings Footer */}
      <div className="shrink-0 px-4 pt-3 cc-safe-pb-3 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-end">
        <button
          type="button"
          onClick={onCloseSettings}
          className="cc-btn-primary cc-touch-btn px-4 py-2 text-xs"
        >
          Done
        </button>
      </div>
    </div>
  );
}
