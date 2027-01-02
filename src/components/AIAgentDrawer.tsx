import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Drawer } from '@base-ui/react/drawer';
import { AlertTriangle, Bot, Info, Settings2, Sparkles, Trash2, X } from 'lucide-react';
import { CLARITY_CHAT_STYLE } from '@shared/writingGuide';
import { createUniqueId } from '@shared/idUtils';
import {
  buildDocumentContext,
  discoverGatewayModels,
  loadSessionOnlyKeyPref,
  streamAICompletion,
  type ChatHistoryTurn,
} from '@/lib/aiClient';
import { cn } from '@/lib/cn';
import { loadChatHistory, saveChatHistory } from '@/lib/storage';
import { ConfirmDialog } from './readiness/ConfirmDialog';
import { AIChatComposer } from './ai/AIChatComposer';
import { AIChatMessages } from './ai/AIChatMessages';
import { AIProviderSettings } from './ai/AIProviderSettings';
import { AIQuickActions } from './ai/AIQuickActions';
import {
  API_MODEL_PRESETS,
  DEFAULT_CLI_STATUS,
  isCliProvider,
  makeWelcomeMsg,
  PROVIDER_LABELS,
  type AIAgentDrawerProps,
  type BridgeTools,
  type ChatMessage,
  type CLIProviderId,
  type CLIProviderStatus,
  type DiscoverNotice,
  type ModelOption,
  type TrueFoundryGatewayStatus,
} from './ai/aiDrawerTypes';

export type { AIAgentDrawerProps, BridgeTools };

export function AIAgentDrawer({
  open,
  doc,
  settings,
  bridgeOnline,
  bridgeTools,
  isAuthorMode,
  queuedPrompt,
  openSettingsNonce = 0,
  onClose,
  onUpdateSettings,
  onSaveReplyToQa,
  onProposeConceptFromText,
  onPromoteRisk,
  onScanProposals,
}: AIAgentDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    makeWelcomeMsg(doc.id, doc.vcs.changelistId, isAuthorMode, bridgeOnline),
  ]);
  const [input, setInput] = useState('');
  const [contextLabel, setContextLabel] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(() => Boolean(open && openSettingsNonce));
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [sessionOnlyKey, setSessionOnlyKey] = useState<boolean>(() => loadSessionOnlyKeyPref());

  const hasConversation = useMemo(
    () => messages.some((m) => !m.id.startsWith('welcome-')),
    [messages]
  );

  // Auto-collapse quick prompt pills whenever an active conversation starts or resets
  useEffect(() => {
    setQuickActionsOpen(false);
  }, [hasConversation, doc.id]);

  const lastSettingsNonceRef = useRef<number>(open && openSettingsNonce ? openSettingsNonce : 0);
  const prevShowSettingsRef = useRef<boolean>(showSettings);
  const prevDocIdRef = useRef<string>(doc.id);
  const loadedDocIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const dismissPromoteRef = useRef<(() => boolean) | null>(null);
  const clIdRef = useRef<string>(doc.vcs.changelistId);
  const isAuthorModeRef = useRef<boolean>(isAuthorMode);
  const bridgeOnlineRef = useRef<boolean>(bridgeOnline);
  clIdRef.current = doc.vcs.changelistId;
  isAuthorModeRef.current = isAuthorMode;
  bridgeOnlineRef.current = bridgeOnline;

  // Keep welcome message tailored to current mode/connectivity when no conversation has started
  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].id.startsWith('welcome-')) {
        const nextWelcome = makeWelcomeMsg(
          doc.id,
          doc.vcs.changelistId,
          isAuthorMode,
          bridgeOnline
        );
        if (prev[0].id === nextWelcome.id && prev[0].text === nextWelcome.text) return prev;
        return [nextWelcome];
      }
      return prev;
    });
  }, [doc.id, doc.vcs.changelistId, isAuthorMode, bridgeOnline]);

  // Load persisted chat history for the active CL document (toggling Author/Reviewer preserves active chat!)
  useEffect(() => {
    let cancelled = false;
    const targetDocId = doc.id;
    loadedDocIdRef.current = null;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setStreamingMsgId(null);
    setBusy(false);
    setClearConfirmOpen(false);

    if (targetDocId !== prevDocIdRef.current) {
      prevDocIdRef.current = targetDocId;
      setContextLabel(undefined);
      setMessages([
        makeWelcomeMsg(
          targetDocId,
          clIdRef.current,
          isAuthorModeRef.current,
          bridgeOnlineRef.current
        ),
      ]);
    }

    void loadChatHistory(targetDocId).then((stored) => {
      if (cancelled) return;
      loadedDocIdRef.current = targetDocId;
      setMessages((prev) => {
        const activeTurns = prev.filter((m) => !m.id.startsWith('welcome-'));
        if (stored.length > 0) {
          if (activeTurns.length === 0) return stored;
          const storedIds = new Set(stored.map((m) => m.id));
          const uniqueNew = activeTurns.filter((m) => !storedIds.has(m.id));
          return [...stored, ...uniqueNew];
        }
        if (activeTurns.length > 0) return prev;
        return [
          makeWelcomeMsg(
            targetDocId,
            clIdRef.current,
            isAuthorModeRef.current,
            bridgeOnlineRef.current
          ),
        ];
      });
    });

    return () => {
      cancelled = true;
    };
  }, [doc.id]);

  // Persist chat history per doc.id once loaded and not mid-stream
  useEffect(() => {
    if (busy || loadedDocIdRef.current !== doc.id) return;
    const hasActiveTurns = messages.some((m) => !m.id.startsWith('welcome-'));
    void saveChatHistory(doc.id, hasActiveTurns ? messages : []);
  }, [messages, busy, doc.id]);

  // Abort any in-flight stream on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  // Open AI Settings automatically when triggered from EnvironmentModal
  useEffect(() => {
    if (openSettingsNonce && openSettingsNonce !== lastSettingsNonceRef.current) {
      lastSettingsNonceRef.current = openSettingsNonce;
      setShowSettings(true);
    }
  }, [openSettingsNonce]);

  const [cliProviders, setCliProviders] = useState<Record<CLIProviderId, CLIProviderStatus>>(() => ({
    'cli-gemini': { ...DEFAULT_CLI_STATUS['cli-gemini'], installed: bridgeTools.gemini },
    'cli-codex': { ...DEFAULT_CLI_STATUS['cli-codex'], installed: bridgeTools.codex },
    'cli-claude': { ...DEFAULT_CLI_STATUS['cli-claude'], installed: bridgeTools.claude },
  }));
  const [truefoundryEnv, setTruefoundryEnv] = useState<TrueFoundryGatewayStatus | null>(null);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupNotice, setSetupNotice] = useState<string | null>(null);
  const [customModelMode, setCustomModelMode] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<Record<string, ModelOption[]>>({});
  const [discoverBusy, setDiscoverBusy] = useState(false);
  const [discoverNotice, setDiscoverNotice] = useState<DiscoverNotice | null>(null);

  const lastNonceRef = useRef<number>(0);

  useEffect(() => {
    if (!open) {
      setClearConfirmOpen(false);
      setShowSettings(false);
    }
  }, [open]);

  // Return focus to the chat composer when leaving Settings back to Chat
  useEffect(() => {
    const wasShowingSettings = prevShowSettingsRef.current;
    prevShowSettingsRef.current = showSettings;
    if (open && wasShowingSettings && !showSettings) {
      composerRef.current?.focus();
    }
  }, [open, showSettings]);

  const fetchProviderStatuses = useCallback(async () => {
    if (!bridgeOnline) return;
    try {
      const res = await fetch('/api/ai/providers');
      if (!res.ok) return;
      const data = (await res.json()) as {
        providers?: Partial<Record<CLIProviderId, CLIProviderStatus>>;
        gateways?: { truefoundry?: TrueFoundryGatewayStatus };
      };
      if (data.providers) {
        setCliProviders((prev) => ({
          'cli-gemini': data.providers?.['cli-gemini'] ?? prev['cli-gemini'],
          'cli-codex': data.providers?.['cli-codex'] ?? prev['cli-codex'],
          'cli-claude': data.providers?.['cli-claude'] ?? prev['cli-claude'],
        }));
      }
      if (data.gateways?.truefoundry) {
        setTruefoundryEnv(data.gateways.truefoundry);
      }
    } catch {
      // ignore when bridge offline
    }
  }, [bridgeOnline]);

  useEffect(() => {
    if (open && bridgeOnline) {
      void fetchProviderStatuses();
    }
  }, [open, bridgeOnline, fetchProviderStatuses]);

  const activeModels = useMemo<ModelOption[]>(() => {
    if (settings.provider === 'demo') return [];
    if (isCliProvider(settings.provider)) {
      return cliProviders[settings.provider].models;
    }
    const fetched = discoveredModels[settings.provider];
    if (fetched && fetched.length > 0) return fetched;
    return API_MODEL_PRESETS[settings.provider] ?? [];
  }, [settings.provider, cliProviders, discoveredModels]);

  const handleDiscoverModels = async () => {
    if (settings.provider !== 'truefoundry' && settings.provider !== 'openai-compatible') return;
    setDiscoverBusy(true);
    setDiscoverNotice(null);
    try {
      const models = await discoverGatewayModels({
        baseUrl:
          settings.baseUrl ||
          (settings.provider === 'truefoundry'
            ? truefoundryEnv?.baseUrl || 'https://gateway.truefoundry.ai'
            : 'https://api.openai.com/v1'),
        apiKey: settings.apiKey,
        provider: settings.provider,
        bridgeOnline,
      });
      setDiscoveredModels((prev) => ({ ...prev, [settings.provider]: models }));
      if (models.length > 0 && !models.some((m) => m.id === settings.model)) {
        onUpdateSettings({ ...settings, model: models[0].id });
      }
      setDiscoverNotice({
        tone: 'success',
        message: `Connected — loaded ${models.length} model(s) from gateway.`,
      });
    } catch (err) {
      setDiscoverNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Failed to fetch gateway models',
      });
    } finally {
      setDiscoverBusy(false);
    }
  };

  const currentModelInPresets = useMemo(
    () => activeModels.some((m) => m.id === (settings.model || 'auto')),
    [activeModels, settings.model]
  );

  const handleCliSetup = async (provider: CLIProviderId, action: 'login' | 'install') => {
    setSetupBusy(true);
    setSetupNotice(null);
    try {
      const res = await fetch('/api/ai/cli-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, action }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Setup launch failed');
      setSetupNotice(data.message || 'Complete setup in Terminal, then click Refresh.');
    } catch (err) {
      setSetupNotice(err instanceof Error ? err.message : 'Setup launch failed');
    } finally {
      setSetupBusy(false);
    }
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
  };

  const handleClearChat = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setStreamingMsgId(null);
    setBusy(false);
    setClearConfirmOpen(false);
    setQuickActionsOpen(false);
    setContextLabel(undefined);
    const fresh = [makeWelcomeMsg(doc.id, doc.vcs.changelistId, isAuthorMode, bridgeOnline)];
    setMessages(fresh);
    void saveChatHistory(doc.id, []);
  };

  const sendPrompt = async (
    promptText: string,
    label?: string,
    options?: { replaceErrorId?: string }
  ) => {
    const trimmed = promptText.trim();
    if (!trimmed || busy) return;

    const baseMessages = options?.replaceErrorId
      ? messages.filter((m) => m.id !== options.replaceErrorId)
      : messages;

    const lastBaseMsg = baseMessages[baseMessages.length - 1];
    const reusingTrailingUserMsg =
      Boolean(options?.replaceErrorId) &&
      lastBaseMsg?.role === 'user' &&
      lastBaseMsg.text === trimmed &&
      lastBaseMsg.contextLabel === label;

    const historySource = reusingTrailingUserMsg ? baseMessages.slice(0, -1) : baseMessages;
    const history: ChatHistoryTurn[] = historySource
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.id.startsWith('welcome'))
      .slice(-8)
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.text,
      }));

    const userMsg: ChatMessage = {
      id: createUniqueId('u'),
      role: 'user',
      text: trimmed,
      contextLabel: label,
    };
    const assistantId = createUniqueId('a');
    const controller = new AbortController();
    abortControllerRef.current = controller;
    let assistantCreated = false;

    setMessages((prev) => {
      const cleaned = options?.replaceErrorId
        ? prev.filter((m) => m.id !== options.replaceErrorId)
        : prev;
      return reusingTrailingUserMsg ? cleaned : [...cleaned, userMsg];
    });
    if (!options?.replaceErrorId || input.trim() === trimmed) {
      setInput('');
    }
    setStreamingMsgId(assistantId);
    setBusy(true);

    try {
      const systemPrompt = `You are an interactive code-review guide inside Code Clarity.
${CLARITY_CHAT_STYLE}
Ground every answer in the changelist below. Use a simple analogy or Mermaid diagram (\`\`\`mermaid) only when it genuinely clarifies the answer.`;
      const fullPrompt = `${trimmed}\n\n---\nChangelist Context:\n${buildDocumentContext(doc, label)}`;

      const finalReply = await streamAICompletion({
        settings,
        systemPrompt,
        userPrompt: fullPrompt,
        history,
        doc,
        focus: label,
        bridgeOnline,
        signal: controller.signal,
        onDelta: (chunk) => {
          if (!chunk) return;
          if (!assistantCreated) {
            assistantCreated = true;
            setMessages((prev) => [
              ...prev,
              {
                id: assistantId,
                role: 'assistant',
                text: chunk,
                contextLabel: label,
              },
            ]);
          } else {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + chunk } : m))
            );
          }
        },
      });

      if (!assistantCreated && finalReply && !controller.signal.aborted) {
        assistantCreated = true;
        setMessages((prev) => [
          ...prev,
          {
            id: assistantId,
            role: 'assistant',
            text: finalReply,
            contextLabel: label,
          },
        ]);
      }
    } catch (err) {
      const isAbort =
        controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
      if (!isAbort) {
        setMessages((prev) => [
          ...prev,
          {
            id: createUniqueId('e'),
            role: 'error',
            text: err instanceof Error ? err.message : 'AI request failed.',
            failedPrompt: trimmed,
            failedContextLabel: label,
          },
        ]);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setStreamingMsgId(null);
      setBusy(false);
    }
  };

  const handleRetryPrompt = (errorMsgId: string, prompt: string, label?: string) => {
    void sendPrompt(prompt, label, { replaceErrorId: errorMsgId });
  };

  const handleRestorePrompt = (prompt: string, label?: string) => {
    setInput(prompt);
    if (label !== undefined) {
      setContextLabel(label);
    }
    composerRef.current?.focus();
  };

  const sendPromptRef = useRef(sendPrompt);
  sendPromptRef.current = sendPrompt;

  useEffect(() => {
    if (!queuedPrompt || queuedPrompt.nonce === lastNonceRef.current || busy) return;
    lastNonceRef.current = queuedPrompt.nonce;
    setShowSettings(false);
    setContextLabel(queuedPrompt.contextLabel);
    void sendPromptRef.current(queuedPrompt.prompt, queuedPrompt.contextLabel);
  }, [queuedPrompt, busy]);

  const isDemoMode = settings.provider === 'demo';
  const requiresOfflineBridge = !bridgeOnline && isCliProvider(settings.provider);

  return (
    <Drawer.Root
      open={open}
      onOpenChange={(nextOpen, eventDetails) => {
        if (!nextOpen) {
          const isEscapeDismiss =
            eventDetails.reason === 'escape-key' || eventDetails.reason === 'close-watcher';
          if (showSettings && isEscapeDismiss) {
            eventDetails.cancel();
            setShowSettings(false);
            return;
          }
          if (!clearConfirmOpen && isEscapeDismiss && dismissPromoteRef.current?.()) {
            eventDetails.cancel();
            return;
          }
          onClose();
        }
      }}
      swipeDirection="right"
    >
      <Drawer.Portal>
        <Drawer.Backdrop className="cc-animate-fade fixed inset-0 z-40 bg-[var(--cc-scrim)] backdrop-blur-[2px]" />
        <Drawer.Viewport className="fixed inset-0 z-40 flex justify-end">
          <Drawer.Popup
            initialFocus={showSettings ? undefined : composerRef}
            onKeyDownCapture={(e) => {
              if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                if (showSettings) {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowSettings(false);
                  return;
                }
                if (!clearConfirmOpen && dismissPromoteRef.current?.()) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }
            }}
            className={cn(
              'cc-animate-drawer w-full max-w-md h-full',
              'border-l border-[var(--cc-border-strong)] bg-[var(--cc-bg-rail)] shadow-2xl',
              'flex flex-col outline-none'
            )}
          >
            <Drawer.Title className="sr-only">Interactive AI Agent</Drawer.Title>
            <Drawer.Content className="flex flex-col flex-1 min-h-0">
              {/* Drawer Header — Signature Optical Iris Accent */}
              <div className="shrink-0 cc-safe-pt-3 pb-3 px-4 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[var(--cc-violet-soft)] border border-[var(--cc-violet-border)] flex items-center justify-center text-[var(--cc-violet)] shrink-0">
                    <Bot className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-1.5 leading-tight">
                      <span>Ask AI</span>
                      {isAuthorMode && (
                        <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-md bg-[var(--cc-violet-soft)] border border-[var(--cc-violet-border)] text-[var(--cc-violet)] font-normal leading-none">
                          Author
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSettings((v) => !v)}
                      title="Change AI provider or model"
                      className="mt-0.5 inline-flex items-center gap-1.5 max-w-full text-xs text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] transition-colors text-left cursor-pointer"
                    >
                      <span className="truncate">{PROVIDER_LABELS[settings.provider]}</span>
                      {!isDemoMode && settings.model && (
                        <>
                          <span aria-hidden="true" className="text-[var(--cc-border-strong)]">
                            ·
                          </span>
                          <span className="font-mono text-[11px] text-[var(--cc-violet)] truncate max-w-[140px]">
                            {settings.model}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!showSettings && hasConversation && (
                    <button
                      type="button"
                      onClick={() => setQuickActionsOpen((v) => !v)}
                      aria-expanded={quickActionsOpen}
                      aria-controls="ai-quick-actions"
                      title={quickActionsOpen ? 'Hide quick prompts' : 'Show quick prompts'}
                      className={cn(
                        'cc-touch-target px-2 py-1.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 transition-colors motion-reduce:transition-none cursor-pointer',
                        quickActionsOpen
                          ? 'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)]'
                          : 'border-transparent text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                      )}
                    >
                      <Sparkles
                        className={cn(
                          'w-3.5 h-3.5 shrink-0',
                          quickActionsOpen && 'text-[var(--cc-violet)]'
                        )}
                        aria-hidden="true"
                      />
                      <span>Prompts</span>
                    </button>
                  )}
                  {!showSettings && (
                    <button
                      type="button"
                      onClick={() => setClearConfirmOpen(true)}
                      disabled={!hasConversation && !busy}
                      title="Clear chat thread for this change"
                      aria-label="Clear chat thread"
                      className="cc-btn-ghost cc-touch-target px-2 py-1.5 text-[11px] inline-flex items-center gap-1 text-[var(--cc-text-secondary)] disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">Clear</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowSettings((v) => !v)}
                    title={showSettings ? 'Back to chat' : 'Configure provider & model'}
                    aria-label="Configure AI provider and model"
                    aria-pressed={showSettings}
                    className={cn(
                      'cc-touch-target p-2 sm:p-1.5 rounded-lg border transition-colors inline-flex items-center justify-center cursor-pointer',
                      showSettings
                        ? 'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)]'
                        : 'border-transparent text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                    )}
                  >
                    <Settings2 className="w-4 h-4" />
                  </button>
                  <Drawer.Close
                    aria-label="Close AI assistant drawer"
                    title="Close (Esc or ⌘J)"
                    className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </Drawer.Close>
                </div>
              </div>

              {showSettings ? (
                <AIProviderSettings
                  settings={settings}
                  bridgeOnline={bridgeOnline}
                  cliProviders={cliProviders}
                  truefoundryEnv={truefoundryEnv}
                  activeModels={activeModels}
                  currentModelInPresets={currentModelInPresets}
                  customModelMode={customModelMode}
                  sessionOnlyKey={sessionOnlyKey}
                  setupBusy={setupBusy}
                  setupNotice={setupNotice}
                  discoverBusy={discoverBusy}
                  discoverNotice={discoverNotice}
                  onCloseSettings={() => setShowSettings(false)}
                  onUpdateSettings={onUpdateSettings}
                  onSetCustomModelMode={setCustomModelMode}
                  onSetSessionOnlyKey={setSessionOnlyKey}
                  onSetSetupNotice={setSetupNotice}
                  onSetDiscoverNotice={setDiscoverNotice}
                  onFetchProviderStatuses={() => void fetchProviderStatuses()}
                  onCliSetup={(provider, action) => void handleCliSetup(provider, action)}
                  onDiscoverModels={() => void handleDiscoverModels()}
                />
              ) : (
                <>
                  {/* Honest Demo Mode inline cue */}
                  {isDemoMode && (
                    <div className="shrink-0 px-4 py-2 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-signal-soft)] flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0 text-[var(--cc-text-primary)]">
                        <Info
                          className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0"
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          <strong className="font-semibold">Demo Mode (simulated)</strong>
                          <span className="text-[var(--cc-text-secondary)]">
                            {' '}
                            · Replies use briefing data only.
                          </span>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSettings(true)}
                        className="cc-btn-ai shrink-0 px-2.5 py-1 text-xs cursor-pointer"
                      >
                        Configure AI
                      </button>
                    </div>
                  )}

                  {/* Pre-send warning when selected CLI provider needs an offline local tools server */}
                  {requiresOfflineBridge && (
                    <div
                      role="alert"
                      className="shrink-0 px-4 py-2.5 border-b border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-start gap-2 min-w-0 text-[var(--cc-text-primary)]">
                        <AlertTriangle
                          className="w-3.5 h-3.5 text-[var(--cc-danger)] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span className="leading-snug">
                          <strong>{PROVIDER_LABELS[settings.provider]}</strong> needs the local
                          tools server, which is currently offline.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSettings(true)}
                        className="cc-btn-secondary shrink-0 px-2.5 py-1 text-xs"
                      >
                        Switch Provider
                      </button>
                    </div>
                  )}

                  <AIQuickActions
                    id="ai-quick-actions"
                    isAuthorMode={isAuthorMode}
                    collapsed={hasConversation && !quickActionsOpen}
                    onScanProposals={() => {
                      setQuickActionsOpen(false);
                      onScanProposals();
                    }}
                    onSendPrompt={(prompt) => {
                      setQuickActionsOpen(false);
                      void sendPrompt(prompt);
                    }}
                  />

                  <AIChatMessages
                    messages={messages}
                    busy={busy}
                    streamingMsgId={streamingMsgId}
                    settings={settings}
                    isAuthorMode={isAuthorMode}
                    dismissPromoteRef={dismissPromoteRef}
                    onSaveReplyToQa={onSaveReplyToQa}
                    onProposeConceptFromText={onProposeConceptFromText}
                    onPromoteRisk={onPromoteRisk}
                    onRetryPrompt={handleRetryPrompt}
                    onRestorePrompt={handleRestorePrompt}
                    onOpenSettings={() => setShowSettings(true)}
                  />

                  <div
                    className="shrink-0"
                    style={
                      {
                        '--cc-btn-primary-bg': 'var(--cc-violet)',
                        '--cc-btn-primary-hover-bg':
                          'color-mix(in srgb, var(--cc-violet) 88%, var(--cc-text-primary))',
                      } as CSSProperties
                    }
                  >
                    <AIChatComposer
                      input={input}
                      contextLabel={contextLabel}
                      busy={busy}
                      textareaRef={composerRef}
                      onChangeInput={setInput}
                      onClearContext={() => setContextLabel(undefined)}
                      onSubmit={() => void sendPrompt(input, contextLabel)}
                      onStop={handleStopStreaming}
                    />
                  </div>
                </>
              )}
            </Drawer.Content>

            <ConfirmDialog
              open={clearConfirmOpen}
              tone="danger"
              title="Clear AI chat history?"
              description={`This will permanently wipe the persisted AI chat history for ${doc.vcs.changelistId} and start a fresh thread.`}
              confirmLabel="Clear Chat"
              cancelLabel="Cancel"
              onCancel={() => setClearConfirmOpen(false)}
              onConfirm={() => {
                setClearConfirmOpen(false);
                handleClearChat();
              }}
            />
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
