import {
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_ANTHROPIC_VERSION,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_TRUEFOUNDRY_MODEL,
  buildAnthropicMessagesPayload,
  buildGeminiGeneratePayload,
  buildOpenAIChatPayload,
  consumeSseReadableStream,
  extractSseDelta,
  type AIChatMessage,
  type SseProviderProtocol,
} from '@shared/aiProtocol';
import type {
  AISettings,
  ClarityDocument,
  ConceptBreakdown,
  ConceptProposal,
  QAItem,
} from '@shared/schema';
import {
  buildAnswerQAPrompts,
  buildConceptBreakdownPrompts,
  buildDemoConceptBreakdown,
  buildDemoConceptProposals,
  buildDemoReply,
  buildDocumentContext,
  buildProposeConceptsPrompts,
  extractJsonFromText,
  parseConceptBreakdownResponse,
  parseConceptProposalsResponse,
} from './aiPrompts';

export { buildDocumentContext, extractJsonFromText };

const STORAGE_KEY = 'code-clarity.ai-settings.v1';
const SESSION_ONLY_PREF_KEY = 'code-clarity.ai-session-only.v1';
const SESSION_API_KEY_STORAGE = 'code-clarity.ai-key.session.v1';
const DISCOVER_MODELS_TIMEOUT_MS = 15_000;
const CLI_BRIDGE_REQUIRED_ERROR =
  'Local CLI agents require the Code Clarity local bridge (`npm run dev`). Switch to a Direct Browser API provider (OpenAI / Anthropic / Gemini / Ollama) when viewing standalone.';

export type ChatHistoryTurn = AIChatMessage;

export interface AICompletionParams {
  settings: AISettings;
  systemPrompt: string;
  userPrompt: string;
  history?: ChatHistoryTurn[];
  doc: ClarityDocument;
  focus?: string;
  bridgeOnline: boolean;
  signal?: AbortSignal;
}

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: 'demo',
  apiKey: '',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  useLocalBridge: true,
};

export function isDemoProvider(settings: AISettings): boolean {
  return settings.provider === 'demo';
}

export function getProviderDisplayLabel(settings: AISettings): string {
  switch (settings.provider) {
    case 'demo':
      return 'Offline Demo';
    case 'truefoundry':
      return settings.model ? `TrueFoundry (${settings.model})` : 'TrueFoundry';
    case 'cli-gemini':
      return 'Gemini CLI';
    case 'cli-codex':
      return 'Codex CLI';
    case 'cli-claude':
      return 'Claude Code';
    case 'openai-compatible':
      return settings.model || 'OpenAI-Compatible';
    case 'anthropic':
      return settings.model || 'Anthropic';
    case 'gemini':
      return settings.model || 'Gemini API';
  }
}

function readSessionApiKey(): string {
  try {
    return sessionStorage.getItem(SESSION_API_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

function writeSessionApiKey(key: string): void {
  try {
    if (key) sessionStorage.setItem(SESSION_API_KEY_STORAGE, key);
    else sessionStorage.removeItem(SESSION_API_KEY_STORAGE);
  } catch {
    // ignore sessionStorage errors
  }
}

export function loadSessionOnlyKeyPref(): boolean {
  try {
    const stored = localStorage.getItem(SESSION_ONLY_PREF_KEY);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
    // Preserve existing users who persisted an API key before the session-only default existed.
    const rawSettings = localStorage.getItem(STORAGE_KEY);
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings) as Partial<AISettings>;
      if (typeof parsed?.apiKey === 'string' && parsed.apiKey.trim().length > 0) return false;
    }
    return true;
  } catch {
    return true;
  }
}

export function saveSessionOnlyKeyPref(val: boolean): void {
  try {
    localStorage.setItem(SESSION_ONLY_PREF_KEY, val ? 'true' : 'false');
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<AISettings>) : null;
    if (val) {
      if (parsed?.apiKey) {
        writeSessionApiKey(parsed.apiKey);
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...parsed, apiKey: '' }));
      }
    } else {
      const sessionKey = readSessionApiKey();
      writeSessionApiKey('');
      if (parsed && sessionKey && !parsed.apiKey) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...parsed, apiKey: sessionKey }));
      }
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadAISettings(): AISettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<AISettings>) : {};
    const merged: AISettings = { ...DEFAULT_AI_SETTINGS, ...parsed };
    if (loadSessionOnlyKeyPref()) merged.apiKey = readSessionApiKey();
    return merged;
  } catch {
    return { ...DEFAULT_AI_SETTINGS };
  }
}

export function saveAISettings(settings: AISettings): void {
  try {
    if (loadSessionOnlyKeyPref()) {
      writeSessionApiKey(settings.apiKey);
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, apiKey: '' }));
    } else {
      writeSessionApiKey('');
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    }
  } catch {
    // ignore storage quota errors
  }
}

async function safeParseJson<T>(res: Response): Promise<T | null> {
  const text = await res.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function createAbortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createTimedAbortSignal(
  callerSignal?: AbortSignal,
  timeoutMs = DISCOVER_MODELS_TIMEOUT_MS
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason ?? createAbortError());
  };

  if (callerSignal?.aborted) onCallerAbort();
  else callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

  const timer =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort(new DOMException('The operation timed out.', 'TimeoutError'));
        }, timeoutMs)
      : null;

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer !== null) clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    },
  };
}

function validateDirectHttpBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid gateway base URL: "${rawUrl}".`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Unsupported gateway URL protocol "${parsed.protocol}". Only http: and https: are allowed.`
    );
  }
  if (parsed.username || parsed.password) {
    throw new Error('Gateway URLs with embedded credentials are not allowed.');
  }
  return trimmed.replace(/\/+$/, '');
}

async function readProtocolSseStream(
  res: Response,
  protocol: SseProviderProtocol,
  onDelta: (chunk: string) => void,
  signal?: AbortSignal
): Promise<string> {
  if (!res.body) {
    throw new Error('Streaming response did not include a readable body.');
  }
  let accumulated = '';
  await consumeSseReadableStream(
    res.body,
    (payloadStr) => {
      const event = extractSseDelta(protocol, payloadStr);
      if (event.error) throw new Error(event.error);
      if (event.delta) {
        accumulated += event.delta;
        onDelta(event.delta);
      }
      return Boolean(event.done);
    },
    { signal, throwOnAbort: true }
  );
  return accumulated;
}

interface DirectProviderRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
  protocol: SseProviderProtocol;
  errorPrefix: string;
}

function buildDirectProviderRequest(params: {
  settings: AISettings;
  systemPrompt: string;
  userPrompt: string;
  history: ChatHistoryTurn[];
  stream: boolean;
}): DirectProviderRequest {
  const { settings, systemPrompt, userPrompt, history, stream } = params;

  if (settings.provider === 'anthropic') {
    const base = (settings.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '');
    return {
      url: `${base}/v1/messages`,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': settings.apiKey,
        'anthropic-version': DEFAULT_ANTHROPIC_VERSION,
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(
        buildAnthropicMessagesPayload({
          model: settings.model || DEFAULT_ANTHROPIC_MODEL,
          systemPrompt,
          history,
          userPrompt,
          ...(stream ? { stream: true } : {}),
        })
      ),
      protocol: 'anthropic',
      errorPrefix: 'Anthropic error',
    };
  }

  if (settings.provider === 'gemini') {
    const model = settings.model || DEFAULT_GEMINI_MODEL;
    const base = (settings.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (settings.apiKey) headers['x-goog-api-key'] = settings.apiKey;
    return {
      url: `${base}/v1beta/models/${encodeURIComponent(model)}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`,
      headers,
      body: JSON.stringify(buildGeminiGeneratePayload({ systemPrompt, history, userPrompt })),
      protocol: 'gemini',
      errorPrefix: 'Gemini error',
    };
  }

  // TrueFoundry AI Gateway or OpenAI-compatible (OpenAI, Ollama, LM Studio, OpenRouter, etc.)
  const isTrueFoundry = settings.provider === 'truefoundry';
  const defaultBase = isTrueFoundry ? 'https://gateway.truefoundry.ai' : 'https://api.openai.com/v1';
  const base = (settings.baseUrl?.trim() || defaultBase).replace(/\/$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.apiKey) headers['Authorization'] = `Bearer ${settings.apiKey}`;
  return {
    url: base.endsWith('/chat/completions') ? base : `${base}/chat/completions`,
    headers,
    body: JSON.stringify(
      buildOpenAIChatPayload({
        model: settings.model || (isTrueFoundry ? DEFAULT_TRUEFOUNDRY_MODEL : DEFAULT_OPENAI_MODEL),
        systemPrompt,
        history,
        userPrompt,
        ...(stream ? { stream: true } : {}),
      })
    ),
    protocol: 'openai',
    errorPrefix: `${isTrueFoundry ? 'TrueFoundry Gateway' : 'OpenAI-compatible'} API error`,
  };
}

interface AnthropicJsonResponse {
  content?: { text?: string }[];
  error?: { message?: string };
}
interface GeminiJsonResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  error?: { message?: string };
}
interface OpenAIJsonResponse {
  choices?: { message?: { content?: string } }[];
  error?: { message?: string };
}

async function parseDirectProviderJsonResponse(
  res: Response,
  protocol: SseProviderProtocol,
  errorPrefix: string,
  checkInlineError: boolean
): Promise<string> {
  if (protocol === 'anthropic') {
    const data = (await safeParseJson<AnthropicJsonResponse>(res)) ?? {};
    if (!res.ok) throw new Error(data.error?.message || `${errorPrefix} (${res.status} ${res.statusText})`);
    if (checkInlineError && data.error?.message) throw new Error(data.error.message);
    return data.content?.map((c) => c.text ?? '').join('\n').trim() ?? '';
  }

  if (protocol === 'gemini') {
    const data = await safeParseJson<GeminiJsonResponse | GeminiJsonResponse[]>(res);
    if (!res.ok) {
      const firstErr = Array.isArray(data) ? data[0]?.error?.message : data?.error?.message;
      throw new Error(firstErr || `${errorPrefix} (${res.status} ${res.statusText})`);
    }
    if (checkInlineError) {
      const items = Array.isArray(data) ? data : data ? [data] : [];
      return items
        .map((item) => {
          if (item.error?.message) throw new Error(item.error.message);
          return item.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
        })
        .join('')
        .trim();
    }
    const single = Array.isArray(data) ? data[0] : data;
    return single?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('\n').trim() ?? '';
  }

  const data = (await safeParseJson<OpenAIJsonResponse>(res)) ?? {};
  if (!res.ok) throw new Error(data.error?.message || `${errorPrefix} (${res.status} ${res.statusText})`);
  if (checkInlineError && data.error?.message) throw new Error(data.error.message);
  return data.choices?.[0]?.message?.content?.trim() ?? '';
}

export async function runAICompletion(params: AICompletionParams): Promise<string> {
  const { settings, systemPrompt, userPrompt, history = [], doc, focus, bridgeOnline, signal } = params;

  if (settings.provider === 'demo') {
    await abortableDelay(220, signal);
    return buildDemoReply(userPrompt, doc, focus);
  }
  if (settings.provider.startsWith('cli-') && !bridgeOnline) {
    throw new Error(CLI_BRIDGE_REQUIRED_ERROR);
  }

  // Prefer local bridge when enabled and online (avoids CORS and supports CLI agents)
  if (bridgeOnline && (settings.useLocalBridge || settings.provider.startsWith('cli-'))) {
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings, systemPrompt, userPrompt, history }),
      signal,
    });
    const data = (await safeParseJson<{ reply?: string; error?: string }>(res)) ?? {};
    if (!res.ok) throw new Error(data.error || `AI bridge error (${res.status} ${res.statusText})`);
    return data.reply ?? '';
  }

  // Direct browser API calls (works for reviewers opening a static/shared HTML or hosted page)
  const req = buildDirectProviderRequest({ settings, systemPrompt, userPrompt, history, stream: false });
  const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: req.body, signal });
  return parseDirectProviderJsonResponse(res, req.protocol, req.errorPrefix, false);
}

export async function streamAICompletion(
  params: AICompletionParams & { onDelta: (chunk: string) => void }
): Promise<string> {
  const { settings, systemPrompt, userPrompt, history = [], doc, focus, bridgeOnline, signal, onDelta } = params;

  if (settings.provider === 'demo') {
    const full = buildDemoReply(userPrompt, doc, focus);
    const chunkSize = Math.max(1, Math.ceil(full.length / 10));
    let accumulated = '';
    for (let i = 0; i < full.length; i += chunkSize) {
      await abortableDelay(15, signal);
      const chunk = full.slice(i, i + chunkSize);
      accumulated += chunk;
      onDelta(chunk);
    }
    return accumulated;
  }
  if (settings.provider.startsWith('cli-') && !bridgeOnline) {
    throw new Error(CLI_BRIDGE_REQUIRED_ERROR);
  }

  if (bridgeOnline && (settings.useLocalBridge || settings.provider.startsWith('cli-'))) {
    const res = await fetch('/api/ai/chat-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings, systemPrompt, userPrompt, history }),
      signal,
    });
    if (!res.ok) {
      const data = (await safeParseJson<{ error?: string }>(res)) ?? {};
      throw new Error(data.error || `AI bridge error (${res.status} ${res.statusText})`);
    }
    return readProtocolSseStream(res, 'bridge', onDelta, signal);
  }

  const req = buildDirectProviderRequest({ settings, systemPrompt, userPrompt, history, stream: true });
  const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: req.body, signal });
  if (!res.ok) {
    const data = (await safeParseJson<{ error?: { message?: string } }>(res)) ?? {};
    throw new Error(data.error?.message || `${req.errorPrefix} (${res.status} ${res.statusText})`);
  }

  const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    const fullText = await parseDirectProviderJsonResponse(res, req.protocol, req.errorPrefix, true);
    if (fullText && !signal?.aborted) onDelta(fullText);
    return fullText;
  }
  return readProtocolSseStream(res, req.protocol, onDelta, signal);
}

interface GatewayModelsPayload {
  data?: Array<{ id?: string; name?: string; model?: string }>;
  models?: Array<{ id?: string; name?: string; model?: string }>;
  error?: { message?: string } | string;
}

export async function discoverGatewayModels(params: {
  baseUrl: string;
  apiKey: string;
  provider: 'truefoundry' | 'openai-compatible';
  bridgeOnline: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<Array<{ id: string; label: string }>> {
  const {
    baseUrl,
    apiKey,
    provider,
    bridgeOnline,
    signal: callerSignal,
    timeoutMs = DISCOVER_MODELS_TIMEOUT_MS,
  } = params;

  if (bridgeOnline) {
    const timed = createTimedAbortSignal(callerSignal, timeoutMs);
    try {
      const res = await fetch('/api/ai/discover-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, apiKey, provider }),
        signal: timed.signal,
      });
      const data =
        (await safeParseJson<{ models?: Array<{ id: string; label: string }>; error?: string }>(res)) ?? {};
      if (!res.ok) throw new Error(data.error || `Failed to fetch models (${res.status} ${res.statusText})`);
      return data.models ?? [];
    } catch (err) {
      if (timed.didTimeout()) {
        throw new Error(`Model discovery timed out after ${Math.round(timeoutMs / 1000)}s.`);
      }
      throw err;
    } finally {
      timed.cleanup();
    }
  }

  const base = validateDirectHttpBaseUrl(baseUrl);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey.trim()) headers['Authorization'] = `Bearer ${apiKey.trim()}`;

  const candidateUrls = base.endsWith('/models')
    ? [base]
    : /\/v1(?:\/|$)/i.test(base)
      ? [`${base}/models`]
      : [`${base}/models`, `${base}/v1/models`];

  let lastError = 'Failed to fetch models from gateway.';
  let sawOkResponse = false;

  for (const url of candidateUrls) {
    if (callerSignal?.aborted) throw createAbortError();
    const timed = createTimedAbortSignal(callerSignal, timeoutMs);
    try {
      const res = await fetch(url, { headers, signal: timed.signal });
      const data = (await safeParseJson<GatewayModelsPayload>(res)) ?? {};
      if (!res.ok) {
        lastError =
          typeof data.error === 'string'
            ? data.error
            : data.error?.message || `Gateway returned ${res.status} ${res.statusText}`;
        continue;
      }
      sawOkResponse = true;
      const rawList = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : [];
      const ids = Array.from(
        new Set(rawList.map((m) => (m.id || m.model || m.name || '').trim()).filter(Boolean))
      ).sort();
      if (ids.length > 0) return ids.map((id) => ({ id, label: id }));
    } catch (err) {
      if (callerSignal?.aborted) throw err;
      lastError = timed.didTimeout()
        ? `Gateway model discovery timed out after ${Math.round(timeoutMs / 1000)}s.`
        : err instanceof Error
          ? err.message
          : String(err);
    } finally {
      timed.cleanup();
    }
  }

  if (sawOkResponse) return [];
  throw new Error(lastError);
}

export async function generateConceptBreakdown(params: {
  proposal: ConceptProposal;
  doc: ClarityDocument;
  settings: AISettings;
  bridgeOnline: boolean;
  signal?: AbortSignal;
}): Promise<ConceptBreakdown> {
  const { proposal, doc, settings, bridgeOnline, signal } = params;

  if (settings.provider === 'demo') {
    await abortableDelay(280, signal);
    return buildDemoConceptBreakdown(proposal, doc);
  }

  const { systemPrompt, userPrompt } = buildConceptBreakdownPrompts(proposal, doc);
  const raw = await runAICompletion({
    settings,
    systemPrompt,
    userPrompt,
    doc,
    focus: proposal.title,
    bridgeOnline,
    signal,
  });

  return parseConceptBreakdownResponse(raw, proposal, doc, getProviderDisplayLabel(settings));
}

export async function proposeConceptsFromCL(params: {
  doc: ClarityDocument;
  settings: AISettings;
  bridgeOnline: boolean;
  signal?: AbortSignal;
}): Promise<ConceptProposal[]> {
  const { doc, settings, bridgeOnline, signal } = params;

  if (settings.provider === 'demo') {
    await abortableDelay(240, signal);
    return buildDemoConceptProposals(doc);
  }

  const { systemPrompt, userPrompt } = buildProposeConceptsPrompts(doc);
  const raw = await runAICompletion({ settings, systemPrompt, userPrompt, doc, bridgeOnline, signal });
  return parseConceptProposalsResponse(raw, getProviderDisplayLabel(settings));
}

export async function answerQAWithAI(params: {
  qa: QAItem;
  doc: ClarityDocument;
  settings: AISettings;
  bridgeOnline: boolean;
}): Promise<string> {
  const { qa, doc, settings, bridgeOnline } = params;
  const { systemPrompt, userPrompt } = buildAnswerQAPrompts(qa, doc);

  return runAICompletion({
    settings,
    systemPrompt,
    userPrompt,
    doc,
    focus: qa.anchor?.label,
    bridgeOnline,
  });
}
