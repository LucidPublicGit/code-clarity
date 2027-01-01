import type http from 'node:http';
import {
  HttpError,
  SECURITY_RESPONSE_HEADERS,
  assertResolvedHostSafe,
  buildCorsHeaders,
  checkBinary,
  readJsonBody,
  requireJsonContentType,
  sanitizeUpstreamError,
  sendJson,
} from './security';
import {
  CLI_PROVIDER_BIN_MAP,
  buildCliCommand,
  detectCliAuthError,
  getCliProvidersStatus,
  getGeminiStatus,
  isCliProvider,
  launchTerminalSetup,
  probeCliAiTools,
  runCliChat,
  streamCliChat,
  terminateChildGracefully,
  type CLIProviderId,
} from './cliRunner';
import {
  AI_CHAT_STREAM_TIMEOUT_MS,
  AI_CHAT_TIMEOUT_MS,
  createRequestAbortController,
  executeUpstreamChat,
  executeUpstreamChatStream,
  executeUpstreamDiscoverModels,
  getTrueFoundryEnvStatus,
  isTimeoutError,
  resolveChatDispatch,
  sanitizeChatHistory,
  type AIChatRequestBody,
} from './aiProxyUpstream';

export {
  buildCliCommand,
  probeCliAiTools,
  terminateChildGracefully,
  type CLIProviderId,
};

export async function handleGeminiModels(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): Promise<void> {
  const status = await getGeminiStatus();
  sendJson(req, res, 200, status, allowedOrigins);
}

export async function handleAIProviders(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): Promise<void> {
  const providers = await getCliProvidersStatus();
  const gateways = {
    truefoundry: getTrueFoundryEnvStatus(),
  };
  sendJson(req, res, 200, { providers, gateways }, allowedOrigins);
}

export async function handleGeminiLogin(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): Promise<void> {
  requireJsonContentType(req);
  const installed = await checkBinary('gemini');
  const result = await launchTerminalSetup('cli-gemini', installed ? 'login' : 'install');
  sendJson(req, res, 200, result, allowedOrigins);
}

export async function handleCliSetup(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): Promise<void> {
  const body = await readJsonBody<{
    provider?: CLIProviderId;
    action?: 'login' | 'install';
  }>(req);

  if (!body.provider || !isCliProvider(body.provider)) {
    sendJson(req, res, 400, { error: 'Unsupported CLI provider.' }, allowedOrigins);
    return;
  }

  const installed = await checkBinary(CLI_PROVIDER_BIN_MAP[body.provider]);
  const action: 'login' | 'install' = body.action === 'install' || !installed ? 'install' : 'login';
  const result = await launchTerminalSetup(body.provider, action);
  sendJson(req, res, 200, result, allowedOrigins);
}

export async function handleDiscoverModels(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): Promise<void> {
  const body = await readJsonBody<{
    baseUrl?: string;
    apiKey?: string;
    provider?: string;
  }>(req);

  await executeUpstreamDiscoverModels({
    req,
    res,
    allowedOrigins,
    provider: body.provider,
    baseUrl: body.baseUrl,
    apiKey: body.apiKey,
  });
}

export async function handleAIChat(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): Promise<void> {
  const body = await readJsonBody<AIChatRequestBody>(req);
  const { settings } = body;
  const systemPrompt = body.systemPrompt ?? '';
  const userPrompt = body.userPrompt ?? '';
  const history = sanitizeChatHistory(body.history);

  if (!settings) {
    sendJson(req, res, 400, { error: 'Missing AI settings.' }, allowedOrigins);
    return;
  }

  const dispatch = await resolveChatDispatch(
    settings,
    systemPrompt,
    history,
    userPrompt,
    body.cwd
  );

  const { controller, cleanup } = createRequestAbortController(req, res);

  try {
    if (dispatch.kind === 'cli') {
      try {
        const result = await runCliChat(dispatch, controller.signal, AI_CHAT_TIMEOUT_MS);
        if (result.aborted || controller.signal.aborted) {
          return;
        }
        if (result.timedOut) {
          sendJson(req, res, 504, { error: `${dispatch.bin} timed out after 120s.` }, allowedOrigins);
          return;
        }
        const output = result.stdout.trim();
        const combinedErr = `${output}\n${result.stderr || ''}`;
        if (detectCliAuthError(dispatch.provider, combinedErr)) {
          sendJson(
            req,
            res,
            401,
            {
              error: `Sign-in required for ${dispatch.bin}. Open AI Settings (gear icon) and click "Sign in" to connect your account.`,
            },
            allowedOrigins
          );
          return;
        }
        if (result.code !== 0) {
          sendJson(
            req,
            res,
            502,
            {
              error: sanitizeUpstreamError(
                result.stderr.trim(),
                `${dispatch.bin} exited with code ${result.code ?? 'unknown'}.`,
                300
              ),
            },
            allowedOrigins
          );
          return;
        }
        sendJson(req, res, 200, { reply: output }, allowedOrigins);
        return;
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (/ENOENT/i.test(msg)) {
          sendJson(
            req,
            res,
            400,
            {
              error: `\`${dispatch.bin}\` is not installed yet. Open AI Settings (gear icon) and click "Install & Sign in".`,
            },
            allowedOrigins
          );
          return;
        }
        if (/Auth method|not logged in|codex login|login required/i.test(msg)) {
          sendJson(
            req,
            res,
            401,
            {
              error: `Sign-in required for ${dispatch.bin}. Open AI Settings (gear icon) and click "Sign in" to connect your account.`,
            },
            allowedOrigins
          );
          return;
        }
        throw err;
      }
    }

    await executeUpstreamChat({
      dispatch,
      systemPrompt,
      history,
      userPrompt,
      signal: controller.signal,
      req,
      res,
      allowedOrigins,
    });
  } catch (err) {
    if (controller.signal.aborted) return;
    if (isTimeoutError(err)) {
      throw new HttpError(504, 'AI provider request timed out after 120s.');
    }
    throw err;
  } finally {
    cleanup();
  }
}

export async function handleAIChatStream(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): Promise<void> {
  const body = await readJsonBody<AIChatRequestBody>(req);
  const { settings } = body;
  const systemPrompt = body.systemPrompt ?? '';
  const userPrompt = body.userPrompt ?? '';
  const history = sanitizeChatHistory(body.history);

  if (!settings) {
    sendJson(req, res, 400, { error: 'Missing AI settings.' }, allowedOrigins);
    return;
  }

  // Validate all inputs (CLI args, cwd, baseUrl, DNS resolution, TrueFoundry key policy) upfront before opening SSE stream
  const dispatch = await resolveChatDispatch(
    settings,
    systemPrompt,
    history,
    userPrompt,
    body.cwd
  );

  if (dispatch.kind !== 'cli') {
    await assertResolvedHostSafe(new URL(dispatch.baseUrl), {
      allowLoopback: dispatch.kind === 'openai' ? dispatch.allowLoopback : false,
      allowPrivateNetwork: dispatch.kind === 'openai' ? dispatch.allowPrivateNetwork : false,
    });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-store',
    Connection: 'keep-alive',
    ...SECURITY_RESPONSE_HEADERS,
    ...buildCorsHeaders(req, allowedOrigins),
  });

  const { controller, cleanup } = createRequestAbortController(req, res);

  const sendEvent = (payload: { delta?: string; done?: boolean; error?: string }) => {
    if (res.writableEnded || res.destroyed || controller.signal.aborted) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const endStream = () => {
    if (!res.writableEnded && !res.destroyed) {
      res.end();
    }
  };

  try {
    if (dispatch.kind === 'cli') {
      await streamCliChat({
        dispatch,
        signal: controller.signal,
        timeoutMs: AI_CHAT_STREAM_TIMEOUT_MS,
        sendEvent,
        endStream,
      });
      return;
    }

    await executeUpstreamChatStream({
      dispatch,
      systemPrompt,
      history,
      userPrompt,
      signal: controller.signal,
      sendEvent,
      endStream,
    });
  } catch (err) {
    if (!controller.signal.aborted) {
      const message = isTimeoutError(err)
        ? 'AI provider stream timed out after 180s.'
        : sanitizeUpstreamError(
            err instanceof Error ? err.message : undefined,
            'Unexpected streaming error'
          );
      sendEvent({ error: message });
    }
    endStream();
  } finally {
    cleanup();
  }
}
