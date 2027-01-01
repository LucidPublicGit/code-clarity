import http from 'node:http';
import fs from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUNDLES_DIR,
  DEFAULT_HOST,
  DEFAULT_PORT,
  DIST_DIR,
  HttpError,
  SECURITY_RESPONSE_HEADERS,
  assertResolvedHostSafe,
  buildCorsHeaders,
  fetchSafeExternal,
  getAllowedOrigins,
  getCorsOrigin,
  isExplicitPrivateGatewayOriginAllowed,
  isMutatingMethod,
  isSafeGithubPr,
  isSafeP4Change,
  isSafeVcsRef,
  isTrustedTrueFoundryUrl,
  resolveSafeBundlePath,
  resolveSafeStaticPath,
  sendJson,
  validateExternalBaseUrl,
  validateHostHeader,
  validateRequestOrigin,
  validateWorkingDirectory,
} from './security';
import {
  handleGitHubPrImport,
  handleGitImport,
  handlePerforceImport,
  handleVcsRevision,
  importGitDocument,
  importGitHubPrDocument,
  importPerforceDocument,
  parseGitHubPrUrl,
  probeVcsTools,
} from './vcs';
import {
  buildCliCommand,
  handleAIChat,
  handleAIChatStream,
  handleAIProviders,
  handleCliSetup,
  handleDiscoverModels,
  handleGeminiLogin,
  handleGeminiModels,
  probeCliAiTools,
} from './aiProxy';
import {
  handleDeleteBundle,
  handleListBundles,
  handleReadBundle,
  handleRenameBundle,
  handleSaveBundle,
  sanitizeBundleName,
} from './bundles';

export {
  HttpError,
  validateExternalBaseUrl,
  assertResolvedHostSafe,
  fetchSafeExternal,
  isExplicitPrivateGatewayOriginAllowed,
  isTrustedTrueFoundryUrl,
  validateHostHeader,
  validateRequestOrigin,
  validateWorkingDirectory,
  resolveSafeBundlePath,
  resolveSafeStaticPath,
  getAllowedOrigins,
  isSafeVcsRef,
  isSafeP4Change,
  isSafeGithubPr,
  parseGitHubPrUrl,
  importGitDocument,
  importPerforceDocument,
  importGitHubPrDocument,
  buildCliCommand,
  sanitizeBundleName,
};

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

export interface BridgeServerOptions {
  port?: number;
  host?: string;
  bundlesDir?: string;
  distDir?: string;
  allowedOrigins?: Iterable<string>;
}

function decodePathParam(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, 'Malformed URL encoding in path parameter.');
  }
}

async function handleHealth(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins: Set<string>
): Promise<void> {
  const [vcsTools, cliTools] = await Promise.all([probeVcsTools(), probeCliAiTools()]);
  sendJson(
    req,
    res,
    200,
    {
      ok: true,
      service: 'code-clarity-bridge',
      version: '0.1.0',
      tools: { ...vcsTools, ...cliTools },
    },
    allowedOrigins
  );
}

const STATIC_ASSET_EXT_RE = /\.(?:js|mjs|css|map|json|svg|png|jpe?g|gif|webp|ico|woff2?|ttf)$/i;

function isStaticAssetRequest(reqPath: string): boolean {
  return reqPath.startsWith('/assets/') || STATIC_ASSET_EXT_RE.test(reqPath);
}

async function serveStatic(
  reqPath: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins: Set<string>,
  distDir: string
): Promise<void> {
  try {
    const target = await resolveSafeStaticPath(reqPath, distDir);
    const stat = await fs.stat(target);
    if (stat.isFile()) {
      const ext = path.extname(target);
      const data = await fs.readFile(target);
      const isHashedAsset = reqPath.startsWith('/assets/');
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
        ...SECURITY_RESPONSE_HEADERS,
        'Cache-Control': isHashedAsset
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      });
      res.end(data);
      return;
    }
  } catch (err) {
    if (err instanceof HttpError) {
      res.writeHead(err.status, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err.message);
      return;
    }
    // Never fall back to index.html for missing JS/CSS/media assets (e.g. stale hashed
    // chunks from a previous deploy) — returning 404 lets clients detect and reload cleanly.
    if (isStaticAssetRequest(reqPath)) {
      res.writeHead(404, {
        'Content-Type': 'text/plain; charset=utf-8',
        ...SECURITY_RESPONSE_HEADERS,
        'Cache-Control': 'no-store',
      });
      res.end('Asset not found.');
      return;
    }
    // Missing SPA route: fall through to index.html if built
  }

  try {
    const indexPath = await resolveSafeStaticPath('/index.html', distDir);
    const indexHtml = await fs.readFile(indexPath);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      ...SECURITY_RESPONSE_HEADERS,
      'Cache-Control': 'no-cache',
    });
    res.end(indexHtml);
  } catch {
    sendJson(
      req,
      res,
      404,
      { error: 'Not found. Run `npm run dev` for Vite frontend or `npm run build` first.' },
      allowedOrigins
    );
  }
}

export function createBridgeServer(options: BridgeServerOptions = {}): http.Server {
  const configuredPort = options.port ?? DEFAULT_PORT;
  const configuredHost = options.host ?? DEFAULT_HOST;
  const bundlesDir = options.bundlesDir ?? BUNDLES_DIR;
  const distDir = options.distDir ?? DIST_DIR;

  return http.createServer(async (req, res) => {
    const activePort = req.socket?.localPort ?? configuredPort;
    const allowedOrigins = getAllowedOrigins(activePort, options.allowedOrigins);

    if (!req.url) {
      res.writeHead(400);
      res.end();
      return;
    }

    if (req.method === 'OPTIONS') {
      const origin = req.headers.origin;
      if (typeof origin === 'string' && origin.trim() && !getCorsOrigin(req, allowedOrigins)) {
        sendJson(req, res, 403, { error: 'Forbidden: Origin not allowed.' }, allowedOrigins);
        return;
      }
      res.writeHead(204, buildCorsHeaders(req, allowedOrigins));
      res.end();
      return;
    }

    let url: URL;
    try {
      url = new URL(req.url, `http://${configuredHost}:${activePort}`);
    } catch {
      sendJson(req, res, 400, { error: 'Invalid request URL.' }, allowedOrigins);
      return;
    }

    try {
      if (url.pathname.startsWith('/api/') || isMutatingMethod(req.method)) {
        validateRequestOrigin(req, allowedOrigins);
      }

      if (url.pathname === '/api/health' && req.method === 'GET') {
        await handleHealth(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/vcs/git' && req.method === 'POST') {
        await handleGitImport(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/vcs/p4' && req.method === 'POST') {
        await handlePerforceImport(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/vcs/github-pr' && req.method === 'POST') {
        await handleGitHubPrImport(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/vcs/revision' && req.method === 'POST') {
        await handleVcsRevision(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/ai/chat' && req.method === 'POST') {
        await handleAIChat(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/ai/chat-stream' && req.method === 'POST') {
        await handleAIChatStream(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/ai/providers' && req.method === 'GET') {
        await handleAIProviders(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/ai/cli-setup' && req.method === 'POST') {
        await handleCliSetup(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/ai/discover-models' && req.method === 'POST') {
        await handleDiscoverModels(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/ai/gemini-models' && req.method === 'GET') {
        await handleGeminiModels(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/ai/gemini-login' && req.method === 'POST') {
        await handleGeminiLogin(req, res, allowedOrigins);
        return;
      }
      if (url.pathname === '/api/bundles' && req.method === 'GET') {
        await handleListBundles(req, res, allowedOrigins, bundlesDir);
        return;
      }
      if (url.pathname === '/api/bundles' && req.method === 'POST') {
        await handleSaveBundle(req, res, allowedOrigins, bundlesDir);
        return;
      }
      if (url.pathname.startsWith('/api/bundles/') && req.method === 'GET') {
        const requested = decodePathParam(url.pathname.slice('/api/bundles/'.length));
        await handleReadBundle(requested, req, res, allowedOrigins, bundlesDir);
        return;
      }
      if (url.pathname.startsWith('/api/bundles/') && req.method === 'DELETE') {
        const requested = decodePathParam(url.pathname.slice('/api/bundles/'.length));
        await handleDeleteBundle(requested, req, res, allowedOrigins, bundlesDir);
        return;
      }
      if (url.pathname.startsWith('/api/bundles/') && req.method === 'PATCH') {
        const requested = decodePathParam(url.pathname.slice('/api/bundles/'.length));
        await handleRenameBundle(requested, req, res, allowedOrigins, bundlesDir);
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        sendJson(req, res, 404, { error: 'API endpoint not found.' }, allowedOrigins);
        return;
      }

      await serveStatic(url.pathname, req, res, allowedOrigins, distDir);
    } catch (err) {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      const status = err instanceof HttpError ? err.status : 500;
      const message =
        err instanceof HttpError ? err.message : 'Unexpected server error.';
      sendJson(req, res, status, { error: message }, allowedOrigins);
    }
  });
}

function isDirectEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectEntrypoint()) {
  const server = createBridgeServer({ port: DEFAULT_PORT, host: DEFAULT_HOST });
  server.listen(DEFAULT_PORT, DEFAULT_HOST, () => {
    console.log(`[code-clarity] Local bridge listening at http://${DEFAULT_HOST}:${DEFAULT_PORT}`);
  });
}
