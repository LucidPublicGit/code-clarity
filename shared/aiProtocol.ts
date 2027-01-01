/**
 * Shared AI provider protocol helpers (payload builders, SSE line/chunk parsing,
 * and provider delta extraction). Zero Node-only dependencies so both browser
 * clients (`src/lib/aiClient.ts`) and the local bridge (`server/aiProxy.ts`)
 * share one consistent implementation.
 */

export const ANTHROPIC_MAX_TOKENS = 4096;
export const DEFAULT_ANTHROPIC_VERSION = '2023-06-01';
export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-4-20250514';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
export const DEFAULT_TRUEFOUNDRY_MODEL = 'openai-main/gpt-4o-mini';

/**
 * Normalizes an OpenAI-compatible or TrueFoundry gateway base URL into a
 * `/chat/completions` endpoint (tolerable if the user pasted `/chat/completions`
 * or `/models` directly).
 */
export function buildOpenAIChatUrl(rawBaseUrl: string): string {
  const clean = rawBaseUrl.trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(clean)) return clean;
  const withoutModels = clean.replace(/\/models$/i, '');
  return `${withoutModels}/chat/completions`;
}

/**
 * Builds ordered candidate `/models` discovery URLs for an OpenAI-compatible
 * or TrueFoundry gateway base URL without duplicating `/v1` or appending
 * `/models` onto `/chat/completions`.
 */
export function buildGatewayModelsCandidateUrls(rawBaseUrl: string): string[] {
  const clean = rawBaseUrl.trim().replace(/\/+$/, '');
  if (/\/models$/i.test(clean)) return [clean];
  const base = clean.replace(/\/chat\/completions$/i, '');
  if (/\/v1(?:\/|$)/i.test(base)) {
    return [`${base}/models`];
  }
  return [`${base}/models`, `${base}/v1/models`];
}

export interface AIChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type SseProviderProtocol = 'bridge' | 'openai' | 'anthropic' | 'gemini';

export interface SseDeltaResult {
  delta?: string;
  done?: boolean;
  error?: string;
}

export function buildOpenAIChatPayload(params: {
  model: string;
  systemPrompt: string;
  history: AIChatMessage[];
  userPrompt: string;
  stream?: boolean;
}) {
  return {
    model: params.model,
    ...(params.stream ? { stream: true } : {}),
    messages: [
      { role: 'system' as const, content: params.systemPrompt },
      ...params.history,
      { role: 'user' as const, content: params.userPrompt },
    ],
  };
}

export function buildAnthropicMessagesPayload(params: {
  model: string;
  systemPrompt: string;
  history: AIChatMessage[];
  userPrompt: string;
  stream?: boolean;
  maxTokens?: number;
}) {
  return {
    model: params.model,
    max_tokens: params.maxTokens ?? ANTHROPIC_MAX_TOKENS,
    ...(params.stream ? { stream: true } : {}),
    system: params.systemPrompt,
    messages: [
      ...params.history,
      { role: 'user' as const, content: params.userPrompt },
    ],
  };
}

export function buildGeminiGeneratePayload(params: {
  systemPrompt: string;
  history: AIChatMessage[];
  userPrompt: string;
}) {
  return {
    systemInstruction: { parts: [{ text: params.systemPrompt }] },
    contents: [
      ...params.history.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: [{ text: params.userPrompt }] },
    ],
  };
}

/**
 * Incrementally splits SSE text chunks into `data:` payload strings,
 * returning complete events and any trailing incomplete line remainder.
 */
export function parseSseChunks(
  buffer: string,
  chunk: string,
  flush = false
): { events: string[]; remainder: string } {
  const combined = buffer + chunk;
  const events: string[] = [];

  const pushIfData = (rawLine: string) => {
    const line = rawLine.replace(/\r$/, '');
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (payload) events.push(payload);
  };

  if (flush) {
    if (combined.length > 0) {
      for (const line of combined.split('\n')) {
        pushIfData(line);
      }
    }
    return { events, remainder: '' };
  }

  const lines = combined.split('\n');
  const remainder = lines.pop() ?? '';
  for (const line of lines) {
    pushIfData(line);
  }
  return { events, remainder };
}

/**
 * Extracts a normalized `{ delta?, done?, error? }` result from a single
 * SSE `data:` payload string according to the provider protocol.
 */
export function extractSseDelta(
  protocol: SseProviderProtocol,
  payloadStr: string
): SseDeltaResult {
  if (payloadStr === '[DONE]') {
    return { done: true };
  }

  let parsed: Record<string, unknown>;
  try {
    const raw: unknown = JSON.parse(payloadStr);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {};
    }
    parsed = raw as Record<string, unknown>;
  } catch {
    return {};
  }

  if (protocol === 'bridge') {
    const err = typeof parsed.error === 'string' && parsed.error.length > 0 ? parsed.error : undefined;
    if (err) return { error: err };
    const delta = typeof parsed.delta === 'string' && parsed.delta.length > 0 ? parsed.delta : undefined;
    return {
      ...(delta ? { delta } : {}),
      ...(parsed.done ? { done: true } : {}),
    };
  }

  if (protocol === 'anthropic') {
    const errObj = parsed.error as { message?: unknown } | undefined;
    if (parsed.type === 'error' || (typeof errObj?.message === 'string' && errObj.message.length > 0)) {
      return {
        error: typeof errObj?.message === 'string' && errObj.message.length > 0
          ? errObj.message
          : 'Anthropic stream error',
      };
    }
    if (parsed.type === 'content_block_delta') {
      const deltaObj = parsed.delta as { text?: unknown } | undefined;
      if (typeof deltaObj?.text === 'string' && deltaObj.text.length > 0) {
        return { delta: deltaObj.text };
      }
    }
    if (parsed.type === 'message_stop') {
      return { done: true };
    }
    return {};
  }

  if (protocol === 'gemini') {
    const errObj = parsed.error as { message?: unknown } | undefined;
    if (typeof errObj?.message === 'string' && errObj.message.length > 0) {
      return { error: errObj.message };
    }
    const candidates = parsed.candidates as
      | Array<{ content?: { parts?: Array<{ text?: unknown }> } }>
      | undefined;
    const text =
      candidates?.[0]?.content?.parts
        ?.map((p) => (typeof p.text === 'string' ? p.text : ''))
        .join('') ?? '';
    return text.length > 0 ? { delta: text } : {};
  }

  // openai / truefoundry
  const errObj = parsed.error as { message?: unknown } | undefined;
  if (typeof errObj?.message === 'string' && errObj.message.length > 0) {
    return { error: errObj.message };
  }
  const choices = parsed.choices as Array<{ delta?: { content?: unknown } }> | undefined;
  const delta = choices?.[0]?.delta?.content;
  return typeof delta === 'string' && delta.length > 0 ? { delta } : {};
}

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

/**
 * Reads an SSE `ReadableStream<Uint8Array>` incrementally via `parseSseChunks`,
 * forwarding each `data:` payload string to `onData`. Returning `true` from
 * `onData` stops reading early.
 */
export async function consumeSseReadableStream(
  body: ReadableStream<Uint8Array>,
  onData: (payloadStr: string) => boolean | void,
  options?: { signal?: AbortSignal; throwOnAbort?: boolean }
): Promise<void> {
  const signal = options?.signal;
  const throwOnAbort = options?.throwOnAbort ?? false;
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    let shouldStop = false;
    while (!shouldStop) {
      if (signal?.aborted) {
        if (throwOnAbort) throw createAbortError();
        return;
      }
      const { value, done } = await reader.read();
      if (signal?.aborted) {
        if (throwOnAbort) throw createAbortError();
        return;
      }
      if (done) break;
      const decoded = decoder.decode(value, { stream: true });
      const parsed = parseSseChunks(buffer, decoded, false);
      buffer = parsed.remainder;
      for (const payloadStr of parsed.events) {
        if (onData(payloadStr) === true) {
          shouldStop = true;
          break;
        }
      }
    }

    if (!shouldStop && !signal?.aborted) {
      const tail = decoder.decode();
      const flushed = parseSseChunks(buffer, tail, true);
      for (const payloadStr of flushed.events) {
        if (onData(payloadStr) === true) break;
      }
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }
}
