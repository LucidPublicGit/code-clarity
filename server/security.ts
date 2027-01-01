import type http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
export { isSafeVcsRef, isSafeP4Change, isSafeGithubPr } from '../shared/vcsArgs';
export {
  GITHUB_ALLOWED_REDIRECT_HOSTS,
  assertResolvedHostSafe,
  fetchSafeExternal,
  fetchSafeGitHubText,
  isLoopbackIp,
  isPrivateOrLinkLocalIp,
  validateExternalBaseUrl,
  type DnsLookupFn,
  type ExternalUrlOptions,
  type FetchSafeExternalOptions,
  type FetchSafeGitHubTextOptions,
  type ValidateBaseUrlOptions,
} from './safeFetch';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT_DIR = path.resolve(__dirname, '..');
export const DIST_DIR = path.join(ROOT_DIR, 'dist');
export const BUNDLES_DIR = path.join(ROOT_DIR, 'bundles', 'local');
export const DEFAULT_PORT = Number(process.env.CODE_CLARITY_PORT ?? 4318);
export const DEFAULT_HOST = process.env.CODE_CLARITY_HOST ?? '127.0.0.1';
export const MAX_JSON_BODY_BYTES = 10 * 1024 * 1024; // 10 MB cap

const DEFAULT_TRUEFOUNDRY_ORIGINS = new Set<string>([
  'https://gateway.truefoundry.ai',
  'https://llm-gateway.truefoundry.com',
]);

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const ALLOWED_SEC_FETCH_SITES = new Set(['same-origin', 'same-site', 'none']);

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function checkBinary(cmd: string): Promise<boolean> {
  const locator = process.platform === 'win32' ? 'where' : 'which';
  try {
    await execFileAsync(locator, [cmd], { timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

export async function safeParseFetchJson<T>(response: Response): Promise<T | null> {
  const text = await response.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function sanitizeUpstreamError(
  rawText: string | undefined | null,
  fallback: string,
  maxLength = 200
): string {
  if (!rawText) return fallback;
  const cleaned = rawText
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  if (/^<(?:!doctype|html|head|body)\b/i.test(cleaned) || /<(?:html|body|script)\b/i.test(cleaned)) {
    return fallback;
  }
  if (cleaned.length > maxLength) {
    return `${cleaned.slice(0, maxLength)}...`;
  }
  return cleaned;
}

function normalizeOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function getAllowedOrigins(
  port: number = DEFAULT_PORT,
  extraOrigins?: Iterable<string>
): Set<string> {
  const allowed = new Set<string>([
    'http://localhost:5178',
    'http://127.0.0.1:5178',
    `http://localhost:${port}`,
    `http://127.0.0.1:${port}`,
  ]);

  if (port !== DEFAULT_PORT) {
    allowed.add(`http://localhost:${DEFAULT_PORT}`);
    allowed.add(`http://127.0.0.1:${DEFAULT_PORT}`);
  }

  const envOrigins = process.env.CLARITY_ALLOWED_ORIGINS;
  if (envOrigins) {
    for (const entry of envOrigins.split(',')) {
      const normalized = normalizeOrigin(entry);
      if (normalized) allowed.add(normalized);
    }
  }

  if (extraOrigins) {
    for (const entry of extraOrigins) {
      const normalized = normalizeOrigin(entry);
      if (normalized) allowed.add(normalized);
    }
  }

  return allowed;
}

export function getCorsOrigin(
  req: http.IncomingMessage,
  allowedOrigins?: Set<string>
): string | null {
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !origin.trim()) return null;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return null;
  const origins = allowedOrigins ?? getAllowedOrigins(req.socket?.localPort ?? DEFAULT_PORT);
  return origins.has(normalized) ? origin : null;
}

export function buildCorsHeaders(
  req: http.IncomingMessage,
  allowedOrigins?: Set<string>
): Record<string, string> {
  const headers: Record<string, string> = {
    Vary: 'Origin',
  };
  const allowedOrigin = getCorsOrigin(req, allowedOrigins);
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PATCH, PUT, DELETE, OPTIONS';
  }
  return headers;
}

export function applyCorsHeaders(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): void {
  const headers = buildCorsHeaders(req, allowedOrigins);
  for (const [key, value] of Object.entries(headers)) {
    res.setHeader(key, value);
  }
}

function parseHostHeader(
  hostHeader: string | undefined
): { hostname: string; port: string } | null {
  if (!hostHeader || typeof hostHeader !== 'string') return null;
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed || /[\s/@\\]/.test(trimmed)) return null;

  let hostname = trimmed;
  let portStr = '';

  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx === -1) return null;
    hostname = trimmed.slice(0, closeIdx + 1);
    const rest = trimmed.slice(closeIdx + 1);
    if (rest.startsWith(':')) {
      portStr = rest.slice(1);
    } else if (rest.length > 0) {
      return null;
    }
  } else {
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx !== -1) {
      hostname = trimmed.slice(0, colonIdx);
      portStr = trimmed.slice(colonIdx + 1);
    }
  }

  if (!hostname) return null;
  if (portStr) {
    if (!/^\d+$/.test(portStr)) return null;
    const portNum = Number(portStr);
    if (portNum < 1 || portNum > 65535) return null;
  }

  return { hostname, port: portStr };
}

export function isLoopbackHostHeader(hostHeader: string | undefined): boolean {
  const parsed = parseHostHeader(hostHeader);
  if (!parsed) return false;
  return (
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]'
  );
}

function isAllowedOriginHostHeader(
  hostHeader: string | undefined,
  allowedOrigins: Set<string>
): boolean {
  const parsed = parseHostHeader(hostHeader);
  if (!parsed) return false;

  for (const origin of allowedOrigins) {
    let originUrl: URL;
    try {
      originUrl = new URL(origin);
    } catch {
      continue;
    }
    const originHost = originUrl.hostname.toLowerCase();
    const defaultPort = originUrl.protocol === 'https:' ? '443' : '80';
    const originPort = originUrl.port || defaultPort;
    if (parsed.hostname !== originHost) continue;
    if (parsed.port) {
      if (parsed.port === originPort) return true;
    } else if (originPort === defaultPort) {
      return true;
    }
  }
  return false;
}

export function validateHostHeader(
  req: http.IncomingMessage,
  allowedOrigins?: Set<string>
): void {
  if (isLoopbackHostHeader(req.headers.host)) return;
  const origins = allowedOrigins ?? getAllowedOrigins(req.socket?.localPort ?? DEFAULT_PORT);
  if (isAllowedOriginHostHeader(req.headers.host, origins)) return;
  throw new HttpError(403, 'Forbidden: invalid Host header.');
}

export function validateRequestOrigin(
  req: http.IncomingMessage,
  allowedOrigins?: Set<string>
): void {
  validateHostHeader(req, allowedOrigins);

  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.trim().length > 0) {
    const allowed = getCorsOrigin(req, allowedOrigins);
    if (!allowed) {
      throw new HttpError(403, 'Forbidden: Origin not allowed.');
    }
  }

  const secFetchSite = req.headers['sec-fetch-site'];
  if (typeof secFetchSite === 'string' && secFetchSite.trim().length > 0) {
    if (!ALLOWED_SEC_FETCH_SITES.has(secFetchSite.trim().toLowerCase())) {
      throw new HttpError(403, 'Forbidden: cross-site request blocked.');
    }
  }
}

export function isMutatingMethod(method: string | undefined): boolean {
  return Boolean(method && MUTATING_METHODS.has(method.toUpperCase()));
}

export function requireJsonContentType(req: http.IncomingMessage): void {
  const raw = req.headers['content-type'];
  if (typeof raw !== 'string') {
    throw new HttpError(415, 'Unsupported Media Type: Content-Type must be application/json.');
  }
  const mediaType = raw.split(';')[0]?.trim().toLowerCase();
  if (mediaType !== 'application/json') {
    throw new HttpError(415, 'Unsupported Media Type: Content-Type must be application/json.');
  }
}

export const SECURITY_RESPONSE_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export function sendJson(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  allowedOrigins?: Set<string>
): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_RESPONSE_HEADERS,
    ...buildCorsHeaders(req, allowedOrigins),
  });
  res.end(body);
}

export async function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  const method = req.method?.toUpperCase();
  if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
    requireJsonContentType(req);
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    totalBytes += buf.length;
    if (totalBytes > MAX_JSON_BODY_BYTES) {
      throw new HttpError(413, 'Request body exceeds the 10 MB limit.');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf-8');
  if (!raw.trim()) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON request payload.');
  }
}

export function isTrustedTrueFoundryUrl(baseUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;

  const targetOrigin = parsed.origin.toLowerCase();
  const configuredBase = process.env.TRUEFOUNDRY_BASE_URL?.trim();
  if (configuredBase) {
    const configuredOrigin = normalizeOrigin(configuredBase);
    return configuredOrigin !== null && targetOrigin === configuredOrigin;
  }

  return parsed.protocol === 'https:' && DEFAULT_TRUEFOUNDRY_ORIGINS.has(targetOrigin);
}

export function isPrivateGatewayEnvEnabled(): boolean {
  const flag = process.env.CLARITY_ALLOW_PRIVATE_GATEWAY?.trim().toLowerCase();
  return flag === 'true' || flag === '1';
}

/**
 * Permits RFC1918 / CGNAT / IPv6 ULA private-network resolution ONLY when the operator
 * explicitly sets `CLARITY_ALLOW_PRIVATE_GATEWAY=true` AND the target origin matches
 * either `TRUEFOUNDRY_BASE_URL` (for TrueFoundry) or an entry in
 * `CLARITY_ALLOWED_GATEWAY_ORIGINS`. Cloud metadata & link-local remain blocked.
 */
export function isExplicitPrivateGatewayOriginAllowed(
  baseUrl: string,
  isTrueFoundry: boolean
): boolean {
  if (!isPrivateGatewayEnvEnabled()) return false;
  const targetOrigin = normalizeOrigin(baseUrl);
  if (!targetOrigin) return false;

  if (isTrueFoundry) {
    const configuredBase = process.env.TRUEFOUNDRY_BASE_URL?.trim();
    if (configuredBase) {
      const configuredOrigin = normalizeOrigin(configuredBase);
      if (configuredOrigin && configuredOrigin === targetOrigin) return true;
    }
  }

  const rawAllowed = process.env.CLARITY_ALLOWED_GATEWAY_ORIGINS?.trim();
  if (rawAllowed) {
    for (const entry of rawAllowed.split(',')) {
      const normalized = normalizeOrigin(entry);
      if (normalized && normalized === targetOrigin) return true;
    }
  }

  return false;
}

function resolveRealPathOrAncestorSync(targetPath: string): string {
  const abs = path.resolve(targetPath);
  const trailing: string[] = [];
  let cursor = abs;

  while (true) {
    try {
      const real = fsSync.realpathSync(cursor);
      return trailing.length > 0 ? path.join(real, ...trailing.reverse()) : real;
    } catch {
      const parent = path.dirname(cursor);
      if (parent === cursor) {
        return abs;
      }
      trailing.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

export function resolveSafeBundlePath(
  filename: string,
  bundlesDir: string = BUNDLES_DIR
): { safeName: string; fullPath: string } {
  if (
    !filename ||
    filename.includes('\0') ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('..')
  ) {
    throw new HttpError(403, 'Forbidden');
  }
  const safeName = path.basename(filename);
  if (safeName !== filename || !safeName.endsWith('.clarity.json')) {
    throw new HttpError(400, 'Invalid bundle filename.');
  }

  const rootReal = resolveRealPathOrAncestorSync(bundlesDir);
  const fullPath = path.resolve(rootReal, safeName);
  if (!fullPath.startsWith(rootReal + path.sep)) {
    throw new HttpError(403, 'Forbidden');
  }

  try {
    fsSync.lstatSync(fullPath);
    // Entry exists (file or symlink): verify realpath stays inside rootReal
    let targetReal: string;
    try {
      targetReal = fsSync.realpathSync(fullPath);
    } catch {
      throw new HttpError(403, 'Forbidden: invalid symlink.');
    }
    if (!targetReal.startsWith(rootReal + path.sep)) {
      throw new HttpError(403, 'Forbidden: symlink escapes bundle directory.');
    }
    return { safeName, fullPath };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      return { safeName, fullPath };
    }
    throw err;
  }
}

export async function resolveSafeStaticPath(
  reqPath: string,
  distDir: string = DIST_DIR
): Promise<string> {
  if (reqPath.includes('\0')) {
    throw new HttpError(403, 'Forbidden');
  }

  const clean = reqPath === '/' ? '/index.html' : reqPath;
  const rootReal = await fs.realpath(distDir);
  const relative = path.normalize(clean).replace(/^([/\\])+/, '');
  const candidate = path.resolve(rootReal, relative);

  if (candidate !== rootReal && !candidate.startsWith(rootReal + path.sep)) {
    throw new HttpError(403, 'Forbidden');
  }

  const targetReal = await fs.realpath(candidate);
  if (targetReal !== rootReal && !targetReal.startsWith(rootReal + path.sep)) {
    throw new HttpError(403, 'Forbidden');
  }

  return targetReal;
}

function getRestrictedSystemPrefixes(): string[] {
  const home = os.homedir();
  const rawPrefixes = [
    '/etc',
    '/private/etc',
    '/proc',
    '/sys',
    '/var/run',
    '/private/var/run',
    '/run',
    path.join(home, '.ssh'),
    path.join(home, '.aws'),
    path.join(home, '.gnupg'),
    path.join(home, '.kube'),
    path.join(home, '.docker'),
    path.join(home, '.azure'),
    path.join(home, '.config', 'gh'),
    path.join(home, '.config', 'gcloud'),
    path.join(home, '.gemini'),
    path.join(home, '.codex'),
    path.join(home, '.claude'),
  ];

  const resolved = new Set<string>();
  for (const prefix of rawPrefixes) {
    resolved.add(path.resolve(prefix));
    try {
      resolved.add(fsSync.realpathSync(prefix));
    } catch {
      // Directory may not exist on this OS
    }
  }
  return Array.from(resolved);
}

function isPathInsideOrEqual(candidate: string, base: string): boolean {
  const normalizedBase = base.endsWith(path.sep) ? base.slice(0, -1) : base;
  return candidate === normalizedBase || candidate.startsWith(normalizedBase + path.sep);
}

const INVALID_WORKING_DIR_ERROR = 'Working directory is invalid or not permitted.';

export async function validateWorkingDirectory(
  rawCwd: string,
  _label = 'Working directory'
): Promise<{ path?: string; error?: string }> {
  if (rawCwd.includes('\0')) {
    return { error: INVALID_WORKING_DIR_ERROR };
  }
  const trimmed = rawCwd.trim();
  if (!trimmed) {
    return { error: INVALID_WORKING_DIR_ERROR };
  }

  let stat: fsSync.Stats;
  try {
    stat = await fs.stat(trimmed);
  } catch {
    return { error: INVALID_WORKING_DIR_ERROR };
  }
  if (!stat.isDirectory()) {
    return { error: INVALID_WORKING_DIR_ERROR };
  }

  let realPath: string;
  try {
    realPath = await fs.realpath(trimmed);
  } catch {
    return { error: INVALID_WORKING_DIR_ERROR };
  }

  for (const restricted of getRestrictedSystemPrefixes()) {
    if (isPathInsideOrEqual(realPath, restricted)) {
      return { error: INVALID_WORKING_DIR_ERROR };
    }
  }

  const allowedRootsEnv = process.env.CLARITY_ALLOWED_ROOTS?.trim();
  if (allowedRootsEnv) {
    const allowedRoots: string[] = [];
    for (const entry of allowedRootsEnv.split(',')) {
      const cleaned = entry.trim();
      if (!cleaned) continue;
      try {
        allowedRoots.push(await fs.realpath(cleaned));
      } catch {
        allowedRoots.push(path.resolve(cleaned));
      }
    }
    if (
      allowedRoots.length > 0 &&
      !allowedRoots.some((root) => isPathInsideOrEqual(realPath, root))
    ) {
      return { error: INVALID_WORKING_DIR_ERROR };
    }
  }

  return { path: realPath };
}

export function isSafeCliOptionValue(value: string): boolean {
  if (!value) return true;
  if (value.startsWith('-')) return false;
  if (/[\x00-\x1f\x7f]/.test(value)) return false;
  return true;
}
