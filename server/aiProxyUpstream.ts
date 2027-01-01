import type http from 'node:http';
import type { AISettings } from '../shared/schema';
import {
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_ANTHROPIC_VERSION,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_TRUEFOUNDRY_MODEL,
  buildAnthropicMessagesPayload,
  buildGatewayModelsCandidateUrls,
  buildGeminiGeneratePayload,
  buildOpenAIChatPayload,
  buildOpenAIChatUrl,
  consumeSseReadableStream,
  extractSseDelta,
  type AIChatMessage,
} from '../shared/aiProtocol';
import {
  HttpError,
  ROOT_DIR,
  fetchSafeExternal,
  isExplicitPrivateGatewayOriginAllowed,
  isPrivateGatewayEnvEnabled,
  isTrustedTrueFoundryUrl,
  safeParseFetchJson,
  sanitizeUpstreamError,
  sendJson,
  validateExternalBaseUrl,
  validateWorkingDirectory,
} from './security';
import {
  buildCliCommand,
  buildCombinedCliPrompt,
  isCliProvider,
  type CliChatDispatch,
} from './cliRunner';

export const DISCOVER_MODELS_TIMEOUT_MS = 15_000;
export const AI_CHAT_TIMEOUT_MS = 120_000;
export const AI_CHAT_STREAM_TIMEOUT_MS = 180_000;

export type ChatHistoryMessage = AIChatMessage;

export interface AIChatRequestBody {
  settings?: AISettings;
  systemPrompt?: string;
  userPrompt?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  cwd?: string;
}

export type UpstreamHttpDispatch =
  | {
      kind: 'anthropic';
      baseUrl: string;
      apiKey: string;
      model: string;
    }
  | {
      kind: 'gemini';
      baseUrl: string;
      apiKey: string;
      model: string;
    }
  | {
      kind: 'openai';
      isTrueFoundry: boolean;
      allowLoopback: boolean;
      allowPrivateNetwork: boolean;
      label: string;
      baseUrl: string;
      apiKey: string;
      model: string;
    };

export interface TrueFoundryEnvStatus {
  configured: boolean;
  hasApiKey: boolean;
  baseUrl: string | null;
  defaultModel: string | null;
  allowPrivateGateway: boolean;
}

export function getTrueFoundryEnvStatus(): TrueFoundryEnvStatus {
  const baseUrl = process.env.TRUEFOUNDRY_BASE_URL?.trim() || null;
  const hasApiKey = Boolean(process.env.TRUEFOUNDRY_API_KEY?.trim());
  const defaultModel = process.env.TRUEFOUNDRY_MODEL?.trim() || null;
  const allowPrivateGateway = isPrivateGatewayEnvEnabled();
  return {
    configured: hasApiKey || Boolean(baseUrl),
    hasApiKey,
    baseUrl,
    defaultModel,
    allowPrivateGateway,
  };
}

export type ResolvedChatDispatch = CliChatDispatch | UpstreamHttpDispatch;

export type SseSendEvent = (payload: { delta?: string; done?: boolean; error?: string }) => void;

export function createRequestAbortController(
  req: http.IncomingMessage,
  res: http.ServerResponse
): { controller: AbortController; cleanup: () => void } {
  const controller = new AbortController();
  const abortIfOpen = () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  };
  const onReqClose = () => {
    if (!req.complete && !res.writableEnded) {
      controller.abort();
    }
  };

  req.on('close', onReqClose);
  req.on('aborted', abortIfOpen);
  res.on('close', abortIfOpen);

  return {
    controller,
    cleanup: () => {
      req.off('close', onReqClose);
      req.off('aborted', abortIfOpen);
      res.off('close', abortIfOpen);
    },
  };
}

export function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && err.name === 'TimeoutError';
}

export function sanitizeChatHistory(
  raw: Array<{ role: 'user' | 'assistant'; content: string }> | undefined
): ChatHistoryMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (m): m is ChatHistoryMessage =>
      (m.role === 'user' || m.role === 'assistant') &&
      typeof m.content === 'string' &&
      m.content.trim().length > 0
  );
}

const SUPPORTED_OPENAI_COMPATIBLE_PROVIDERS = new Set(['openai-compatible', 'truefoundry']);

export function resolveOpenAICompatibleCredentials(options: {
  provider: string;
  baseUrl?: string;
  apiKey?: string;
}): {
  isTrueFoundry: boolean;
  allowLoopback: boolean;
  allowPrivateNetwork: boolean;
  baseUrl: string;
  apiKey: string;
  label: string;
} {
  if (!SUPPORTED_OPENAI_COMPATIBLE_PROVIDERS.has(options.provider)) {
    throw new HttpError(
      400,
      `Unsupported OpenAI-compatible provider "${options.provider}". Expected "openai-compatible" or "truefoundry".`
    );
  }

  const isTrueFoundry = options.provider === 'truefoundry';
  const allowLoopback = options.provider === 'openai-compatible';
  const defaultBase = isTrueFoundry
    ? process.env.TRUEFOUNDRY_BASE_URL?.trim() || 'https://gateway.truefoundry.ai'
    : 'https://api.openai.com/v1';

  const rawBaseUrl = options.baseUrl?.trim() || defaultBase;
  const allowPrivateNetwork = isExplicitPrivateGatewayOriginAllowed(rawBaseUrl, isTrueFoundry);
  const baseUrl = validateExternalBaseUrl(rawBaseUrl, {
    allowLoopback,
    allowPrivateNetwork,
  });

  const userKey = options.apiKey?.trim() || '';
  let apiKey = userKey;

  if (isTrueFoundry && !userKey) {
    if (isTrustedTrueFoundryUrl(baseUrl)) {
      apiKey = process.env.TRUEFOUNDRY_API_KEY?.trim() || '';
    } else {
      throw new HttpError(
        400,
        'An explicit API key is required when using a custom TrueFoundry base URL.'
      );
    }
  }

  return {
    isTrueFoundry,
    allowLoopback,
    allowPrivateNetwork,
    baseUrl,
    apiKey,
    label: isTrueFoundry ? 'TrueFoundry Gateway' : 'OpenAI-compatible',
  };
}

export async function resolveChatDispatch(
  settings: AISettings,
  systemPrompt: string,
  history: ChatHistoryMessage[],
  userPrompt: string,
  rawCwd?: string
): Promise<ResolvedChatDispatch> {
  if (!settings || typeof settings.provider !== 'string' || !settings.provider.trim()) {
    throw new HttpError(400, 'Missing or invalid AI provider.');
  }

  if (settings.provider === 'demo') {
    throw new HttpError(
      400,
      'Provider "demo" is a local client-only mode and cannot be dispatched to the upstream AI proxy.'
    );
  }

  if (settings.provider.startsWith('cli-')) {
    if (!isCliProvider(settings.provider)) {
      throw new HttpError(400, `Unsupported CLI provider "${settings.provider}".`);
    }

    let cliCwd = ROOT_DIR;
    const trimmedCwd = typeof rawCwd === 'string' ? rawCwd.trim() : '';
    if (trimmedCwd) {
      const cwdCheck = await validateWorkingDirectory(trimmedCwd, 'Working directory');
      if (cwdCheck.error || !cwdCheck.path) {
        throw new HttpError(400, cwdCheck.error || 'Working directory is invalid or not permitted.');
      }
      cliCwd = cwdCheck.path;
    }

    const combinedPrompt = buildCombinedCliPrompt(systemPrompt, history, userPrompt);
    const { bin, args } = buildCliCommand(settings.provider, combinedPrompt, settings.model);
    return {
      kind: 'cli',
      provider: settings.provider,
      bin,
      args,
      cwd: cliCwd,
    };
  }

  if (settings.provider === 'anthropic') {
    const baseUrl = validateExternalBaseUrl(settings.baseUrl || 'https://api.anthropic.com');
    return {
      kind: 'anthropic',
      baseUrl,
      apiKey: settings.apiKey,
      model: settings.model || DEFAULT_ANTHROPIC_MODEL,
    };
  }

  if (settings.provider === 'gemini') {
    const baseUrl = validateExternalBaseUrl(
      settings.baseUrl || 'https://generativelanguage.googleapis.com'
    );
    return {
      kind: 'gemini',
      baseUrl,
      apiKey: settings.apiKey,
      model: settings.model || DEFAULT_GEMINI_MODEL,
    };
  }

  if (SUPPORTED_OPENAI_COMPATIBLE_PROVIDERS.has(settings.provider)) {
    const resolved = resolveOpenAICompatibleCredentials({
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      apiKey: settings.apiKey,
    });

    return {
      kind: 'openai',
      isTrueFoundry: resolved.isTrueFoundry,
      allowLoopback: resolved.allowLoopback,
      allowPrivateNetwork: resolved.allowPrivateNetwork,
      label: resolved.label,
      baseUrl: resolved.baseUrl,
      apiKey: resolved.apiKey,
      model:
        settings.model ||
        (resolved.isTrueFoundry
          ? process.env.TRUEFOUNDRY_MODEL?.trim() || DEFAULT_TRUEFOUNDRY_MODEL
          : DEFAULT_OPENAI_MODEL),
    };
  }

  throw new HttpError(400, `Unsupported AI provider "${settings.provider}".`);
}

export async function executeUpstreamDiscoverModels(options: {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  allowedOrigins?: Set<string>;
  provider?: string;
  baseUrl?: string;
  apiKey?: string;
}): Promise<void> {
  const { req, res, allowedOrigins } = options;
  const resolved = resolveOpenAICompatibleCredentials({
    provider: options.provider || 'openai-compatible',
    baseUrl: options.baseUrl,
    apiKey: options.apiKey,
  });

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (resolved.apiKey) headers['Authorization'] = `Bearer ${resolved.apiKey}`;

  const candidateUrls = buildGatewayModelsCandidateUrls(resolved.baseUrl);

  const { controller, cleanup } = createRequestAbortController(req, res);

  try {
    let lastError = 'Could not fetch models from gateway.';
    for (const targetUrl of candidateUrls) {
      if (controller.signal.aborted) return;
      try {
        const response = await fetchSafeExternal(
          targetUrl,
          { headers, signal: controller.signal },
          {
            allowLoopback: resolved.allowLoopback,
            allowPrivateNetwork: resolved.allowPrivateNetwork,
            timeoutMs: DISCOVER_MODELS_TIMEOUT_MS,
          }
        );
        if (!response.ok) {
          const text = await response.text().catch(() => '');
          const safeText = sanitizeUpstreamError(
            text,
            `Gateway returned ${response.status} ${response.statusText}`,
            140
          );
          lastError =
            safeText === `Gateway returned ${response.status} ${response.statusText}`
              ? safeText
              : `Gateway returned ${response.status}: ${safeText}`;
          continue;
        }
        const data = (await response.json()) as {
          data?: Array<{ id?: string; model?: string; name?: string }>;
          models?: Array<{ id?: string; model?: string; name?: string } | string>;
        };
        const rawList = Array.isArray(data.data)
          ? data.data
          : Array.isArray(data.models)
            ? data.models
            : [];
        const ids = Array.from(
          new Set(
            rawList
              .map((item) =>
                typeof item === 'string' ? item : item?.id || item?.model || item?.name || ''
              )
              .filter(Boolean)
          )
        ).sort();

        if (ids.length > 0) {
          if (controller.signal.aborted) return;
          sendJson(
            req,
            res,
            200,
            {
              models: ids.map((id) => ({ id, label: id })),
              sourceUrl: targetUrl,
            },
            allowedOrigins
          );
          return;
        }
        lastError = 'Gateway returned an empty model list.';
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof HttpError) {
          throw err;
        }
        if (isTimeoutError(err)) {
          lastError = 'Gateway model discovery timed out after 15s.';
          continue;
        }
        lastError = sanitizeUpstreamError(
          err instanceof Error ? err.message : undefined,
          'Network error fetching models'
        );
      }
    }

    if (!controller.signal.aborted) {
      sendJson(req, res, 502, { error: lastError }, allowedOrigins);
    }
  } finally {
    cleanup();
  }
}

export async function executeUpstreamChat(options: {
  dispatch: UpstreamHttpDispatch;
  systemPrompt: string;
  history: ChatHistoryMessage[];
  userPrompt: string;
  signal: AbortSignal;
  req: http.IncomingMessage;
  res: http.ServerResponse;
  allowedOrigins?: Set<string>;
}): Promise<void> {
  const { dispatch, systemPrompt, history, userPrompt, signal, req, res, allowedOrigins } = options;

  if (dispatch.kind === 'anthropic') {
    const response = await fetchSafeExternal(
      `${dispatch.baseUrl}/v1/messages`,
      {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': dispatch.apiKey,
          'anthropic-version': DEFAULT_ANTHROPIC_VERSION,
        },
        body: JSON.stringify(
          buildAnthropicMessagesPayload({
            model: dispatch.model,
            systemPrompt,
            history,
            userPrompt,
          })
        ),
      },
      { allowLoopback: false, timeoutMs: AI_CHAT_TIMEOUT_MS }
    );
    const data =
      (await safeParseFetchJson<{
        content?: { type: string; text?: string }[];
        error?: { message?: string };
      }>(response)) ?? {};
    if (signal.aborted) return;
    if (!response.ok) {
      sendJson(
        req,
        res,
        response.status,
        {
          error: sanitizeUpstreamError(
            data.error?.message,
            `Anthropic API error (${response.status} ${response.statusText})`
          ),
        },
        allowedOrigins
      );
      return;
    }
    const text = data.content?.map((c) => c.text ?? '').join('\n').trim() ?? '';
    sendJson(req, res, 200, { reply: text }, allowedOrigins);
    return;
  }

  if (dispatch.kind === 'gemini') {
    const url = `${dispatch.baseUrl}/v1beta/models/${encodeURIComponent(dispatch.model)}:generateContent`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (dispatch.apiKey) headers['x-goog-api-key'] = dispatch.apiKey;

    const response = await fetchSafeExternal(
      url,
      {
        method: 'POST',
        signal,
        headers,
        body: JSON.stringify(buildGeminiGeneratePayload({ systemPrompt, history, userPrompt })),
      },
      { allowLoopback: false, timeoutMs: AI_CHAT_TIMEOUT_MS }
    );
    const data =
      (await safeParseFetchJson<{
        candidates?: { content?: { parts?: { text?: string }[] } }[];
        error?: { message?: string };
      }>(response)) ?? {};
    if (signal.aborted) return;
    if (!response.ok) {
      sendJson(
        req,
        res,
        response.status,
        {
          error: sanitizeUpstreamError(
            data.error?.message,
            `Gemini API error (${response.status} ${response.statusText})`
          ),
        },
        allowedOrigins
      );
      return;
    }
    const text =
      data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('\n').trim() ?? '';
    sendJson(req, res, 200, { reply: text }, allowedOrigins);
    return;
  }

  // OpenAI-compatible or TrueFoundry Gateway
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (dispatch.apiKey) headers['Authorization'] = `Bearer ${dispatch.apiKey}`;
  const chatUrl = buildOpenAIChatUrl(dispatch.baseUrl);

  const response = await fetchSafeExternal(
    chatUrl,
    {
      method: 'POST',
      signal,
      headers,
      body: JSON.stringify(
        buildOpenAIChatPayload({
          model: dispatch.model,
          systemPrompt,
          history,
          userPrompt,
        })
      ),
    },
    {
      allowLoopback: dispatch.allowLoopback,
      allowPrivateNetwork: dispatch.allowPrivateNetwork,
      timeoutMs: AI_CHAT_TIMEOUT_MS,
    }
  );
  const data =
    (await safeParseFetchJson<{
      choices?: { message?: { content?: string } }[];
      error?: { message?: string };
    }>(response)) ?? {};
  if (signal.aborted) return;
  if (!response.ok) {
    sendJson(
      req,
      res,
      response.status,
      {
        error: sanitizeUpstreamError(
          data.error?.message,
          `${dispatch.label} API error (${response.status} ${response.statusText})`
        ),
      },
      allowedOrigins
    );
    return;
  }
  const text = data.choices?.[0]?.message?.content?.trim() ?? '';
  sendJson(req, res, 200, { reply: text }, allowedOrigins);
}

async function relayUpstreamSse(options: {
  provider: 'anthropic' | 'gemini' | 'openai';
  label: string;
  response: Response;
  signal: AbortSignal;
  sendEvent: SseSendEvent;
  endStream: () => void;
}): Promise<void> {
  const { provider, label, response, signal, sendEvent, endStream } = options;

  if (!response.ok || !response.body) {
    const data = (await safeParseFetchJson<{ error?: { message?: string } }>(response)) ?? {};
    sendEvent({
      error: sanitizeUpstreamError(
        data.error?.message,
        `${label} API error (${response.status} ${response.statusText})`
      ),
    });
    endStream();
    return;
  }

  let streamError = false;
  await consumeSseReadableStream(
    response.body,
    (payload) => {
      const parsed = extractSseDelta(provider, payload);
      if (parsed.error) {
        streamError = true;
        sendEvent({
          error: sanitizeUpstreamError(parsed.error, `${label} stream error`),
        });
        return true;
      }
      if (parsed.delta) {
        sendEvent({ delta: parsed.delta });
      }
      return Boolean(parsed.done);
    },
    { signal }
  );

  if (!streamError && !signal.aborted) {
    sendEvent({ done: true });
  }
  endStream();
}

export async function executeUpstreamChatStream(options: {
  dispatch: UpstreamHttpDispatch;
  systemPrompt: string;
  history: ChatHistoryMessage[];
  userPrompt: string;
  signal: AbortSignal;
  sendEvent: SseSendEvent;
  endStream: () => void;
}): Promise<void> {
  const { dispatch, systemPrompt, history, userPrompt, signal, sendEvent, endStream } = options;

  if (dispatch.kind === 'anthropic') {
    const response = await fetchSafeExternal(
      `${dispatch.baseUrl}/v1/messages`,
      {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': dispatch.apiKey,
          'anthropic-version': DEFAULT_ANTHROPIC_VERSION,
        },
        body: JSON.stringify(
          buildAnthropicMessagesPayload({
            model: dispatch.model,
            systemPrompt,
            history,
            userPrompt,
            stream: true,
          })
        ),
      },
      { allowLoopback: false, timeoutMs: AI_CHAT_STREAM_TIMEOUT_MS, streaming: true }
    );
    await relayUpstreamSse({
      provider: 'anthropic',
      label: 'Anthropic',
      response,
      signal,
      sendEvent,
      endStream,
    });
    return;
  }

  if (dispatch.kind === 'gemini') {
    const url = `${dispatch.baseUrl}/v1beta/models/${encodeURIComponent(dispatch.model)}:streamGenerateContent?alt=sse`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (dispatch.apiKey) headers['x-goog-api-key'] = dispatch.apiKey;

    const response = await fetchSafeExternal(
      url,
      {
        method: 'POST',
        signal,
        headers,
        body: JSON.stringify(buildGeminiGeneratePayload({ systemPrompt, history, userPrompt })),
      },
      { allowLoopback: false, timeoutMs: AI_CHAT_STREAM_TIMEOUT_MS, streaming: true }
    );
    await relayUpstreamSse({
      provider: 'gemini',
      label: 'Gemini',
      response,
      signal,
      sendEvent,
      endStream,
    });
    return;
  }

  // OpenAI-compatible or TrueFoundry Gateway
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (dispatch.apiKey) headers['Authorization'] = `Bearer ${dispatch.apiKey}`;
  const chatUrl = buildOpenAIChatUrl(dispatch.baseUrl);

  const response = await fetchSafeExternal(
    chatUrl,
    {
      method: 'POST',
      signal,
      headers,
      body: JSON.stringify(
        buildOpenAIChatPayload({
          model: dispatch.model,
          systemPrompt,
          history,
          userPrompt,
          stream: true,
        })
      ),
    },
    {
      allowLoopback: dispatch.allowLoopback,
      allowPrivateNetwork: dispatch.allowPrivateNetwork,
      timeoutMs: AI_CHAT_STREAM_TIMEOUT_MS,
      streaming: true,
    }
  );
  await relayUpstreamSse({
    provider: 'openai',
    label: dispatch.label,
    response,
    signal,
    sendEvent,
    endStream,
  });
}
