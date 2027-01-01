import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import net from 'node:net';
import zlib from 'node:zlib';
import { HttpError } from './security';

const NATIVE_FETCH = globalThis.fetch;

const BLOCKED_METADATA_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
]);
const LOOPBACK_HOSTS = new Set(['localhost', 'ip6-localhost', 'ip6-loopback']);

const DEFAULT_FETCH_TIMEOUT_MS = 30_000;
const DEFAULT_STREAMING_FETCH_TIMEOUT_MS = 120_000;
const GITHUB_FETCH_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_REDIRECTS = 5;

export const GITHUB_ALLOWED_REDIRECT_HOSTS: ReadonlySet<string> = new Set([
  'github.com',
  'api.github.com',
  'patch-diff.githubusercontent.com',
  'raw.githubusercontent.com',
]);

export type DnsLookupFn = (
  hostname: string,
  options: { all: true; verbatim: true }
) => Promise<Array<{ address: string; family: number }>>;

export interface ExternalUrlOptions {
  allowLoopback?: boolean;
  /**
   * Explicitly permit RFC1918 / CGNAT / IPv6 ULA private-network addresses
   * (e.g. corporate VPC/VPN gateways). Cloud metadata, link-local, unspecified,
   * multicast, and reserved ranges remain strictly blocked even when true.
   */
  allowPrivateNetwork?: boolean;
  /** Optional custom DNS lookup implementation (defaults to node:dns/promises lookup). */
  dnsLookupImpl?: DnsLookupFn;
}

export interface FetchSafeExternalOptions extends ExternalUrlOptions {
  /** Optional request timeout in milliseconds (defaults to 30_000, or 120_000 when `streaming: true`). */
  timeoutMs?: number;
  /** Hint for streaming responses so default timeout extends to 120_000 ms when `timeoutMs` is omitted. */
  streaming?: boolean;
  /** Optional custom fetch implementation (useful for unit tests). */
  fetchImpl?: typeof fetch;
  /**
   * Optional allowlist of redirect target hostnames (lowercase). When provided, 3xx redirects
   * to allowlisted hosts are followed manually (up to `maxRedirects`), stripping `Authorization`
   * and `Cookie` headers whenever the target origin changes.
   */
  allowedRedirectHosts?: ReadonlySet<string> | readonly string[];
  /** Maximum manual redirect hops when `allowedRedirectHosts` is configured (default: 5). */
  maxRedirects?: number;
}

export type ValidateBaseUrlOptions = ExternalUrlOptions;

export interface FetchSafeGitHubTextOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  dnsLookupImpl?: DnsLookupFn;
}

function parseIpv4Octets(host: string): [number, number, number, number] | null {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  const c = Number(match[3]);
  const d = Number(match[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return null;
  return [a, b, c, d];
}

function isLoopbackIpv4(octets: [number, number, number, number]): boolean {
  return octets[0] === 127;
}

function isAlwaysBlockedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
  if (a >= 224 && a <= 239) return true; // 224.0.0.0/4 (multicast)
  if (a >= 240) return true; // 240.0.0.0/4 (reserved/future & broadcast)
  return false;
}

function isPrivateNetworkIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT / shared address space)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  return false;
}

function parseIpv6Groups(rawHost: string): number[] | null {
  if (!rawHost.includes(':')) return null;
  const host = rawHost.includes('%') ? rawHost.slice(0, rawHost.indexOf('%')) : rawHost;
  const halves = host.split('::');
  if (halves.length > 2) return null;

  const parseSegment = (segment: string): number[] | null => {
    if (!segment) return [];
    const parts = segment.split(':');
    const out: number[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (i === parts.length - 1 && part.includes('.')) {
        const ipv4 = parseIpv4Octets(part);
        if (!ipv4) return null;
        out.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
        out.push(parseInt(part, 16));
      }
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parseSegment(halves[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSegment(halves[0]);
  const right = parseSegment(halves[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
}

function isIpLiteral(hostname: string): boolean {
  const clean = stripIpv6Brackets(hostname.trim()).toLowerCase();
  if (!clean) return false;
  if (net.isIP(clean) !== 0) return true;
  return parseIpv4Octets(clean) !== null || parseIpv6Groups(clean) !== null;
}

export function isLoopbackIp(rawIp: string): boolean {
  const clean = stripIpv6Brackets(rawIp.trim()).toLowerCase();
  if (!clean || clean.includes('%')) return false;

  const ipv4 = parseIpv4Octets(clean);
  if (ipv4) return isLoopbackIpv4(ipv4);

  const ipv6 = parseIpv6Groups(clean);
  if (!ipv6) return false;

  if (ipv6.slice(0, 7).every((g) => g === 0) && ipv6[7] === 1) {
    return true;
  }

  const isIpv4Mapped = ipv6.slice(0, 5).every((g) => g === 0) && ipv6[5] === 0xffff;
  if (isIpv4Mapped) {
    const mapped: [number, number, number, number] = [
      (ipv6[6] >> 8) & 0xff,
      ipv6[6] & 0xff,
      (ipv6[7] >> 8) & 0xff,
      ipv6[7] & 0xff,
    ];
    return isLoopbackIpv4(mapped);
  }

  return false;
}

function classifyIp(rawIp: string): 'public' | 'loopback' | 'private' | 'blocked' {
  const clean = stripIpv6Brackets(rawIp.trim()).toLowerCase();
  if (!clean || clean.includes('%')) return 'blocked';

  const ipv4 = parseIpv4Octets(clean);
  if (ipv4) {
    if (isLoopbackIpv4(ipv4)) return 'loopback';
    if (isAlwaysBlockedIpv4(ipv4)) return 'blocked';
    if (isPrivateNetworkIpv4(ipv4)) return 'private';
    return 'public';
  }

  const ipv6 = parseIpv6Groups(clean);
  if (!ipv6) return 'public';

  if (ipv6.every((g) => g === 0)) return 'blocked'; // :: unspecified
  if (ipv6.slice(0, 7).every((g) => g === 0) && ipv6[7] === 1) return 'loopback'; // ::1

  const isIpv4Mapped = ipv6.slice(0, 5).every((g) => g === 0) && ipv6[5] === 0xffff;
  if (isIpv4Mapped) {
    const mapped: [number, number, number, number] = [
      (ipv6[6] >> 8) & 0xff,
      ipv6[6] & 0xff,
      (ipv6[7] >> 8) & 0xff,
      ipv6[7] & 0xff,
    ];
    if (isLoopbackIpv4(mapped)) return 'loopback';
    if (isAlwaysBlockedIpv4(mapped)) return 'blocked';
    if (isPrivateNetworkIpv4(mapped)) return 'private';
    return 'public';
  }

  // Deprecated IPv4-compatible IPv6 (::a.b.c.d)
  if (ipv6.slice(0, 6).every((g) => g === 0)) {
    return 'blocked';
  }

  // Unique local fc00::/7
  if ((ipv6[0] & 0xfe00) === 0xfc00) return 'private';
  // Link-local fe80::/10
  if ((ipv6[0] & 0xffc0) === 0xfe80) return 'blocked';
  // Multicast ff00::/8
  if ((ipv6[0] & 0xff00) === 0xff00) return 'blocked';

  return 'public';
}

export function isPrivateOrLinkLocalIp(rawIp: string): boolean {
  const kind = classifyIp(rawIp);
  return kind === 'blocked' || kind === 'private';
}

function classifyHost(hostname: string): 'public' | 'loopback' | 'private' | 'blocked' {
  const unbracketed = stripIpv6Brackets(hostname);
  const clean = unbracketed.toLowerCase().replace(/\.+$/, '');

  if (!clean) return 'blocked';
  if (clean.includes('%')) return 'blocked'; // IPv6 zone identifier (link-local)
  if (BLOCKED_METADATA_HOSTS.has(clean)) return 'blocked';
  if (LOOPBACK_HOSTS.has(clean) || clean.endsWith('.localhost')) return 'loopback';

  if (isIpLiteral(clean)) {
    return classifyIp(clean);
  }

  return 'public';
}

export function validateExternalBaseUrl(
  rawUrl: string,
  options?: ExternalUrlOptions
): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new HttpError(400, `Invalid base URL: "${rawUrl}".`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(
      400,
      `Unsupported URL protocol "${parsed.protocol}". Only http: and https: are allowed.`
    );
  }
  if (parsed.username || parsed.password) {
    throw new HttpError(400, 'URLs with embedded credentials are not allowed.');
  }

  const hostClass = classifyHost(parsed.hostname);
  if (hostClass === 'blocked' || (hostClass === 'private' && !options?.allowPrivateNetwork)) {
    throw new HttpError(
      400,
      `Blocked base URL host "${parsed.hostname}": private, link-local, and metadata addresses are not allowed.`
    );
  }
  if (hostClass === 'loopback' && !options?.allowLoopback) {
    throw new HttpError(
      400,
      `Blocked base URL host "${parsed.hostname}": loopback addresses are only allowed for local OpenAI-compatible/Ollama providers.`
    );
  }

  return trimmed.replace(/\/+$/, '');
}

interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

async function resolveAndValidateHost(
  parsedUrl: URL,
  options?: ExternalUrlOptions
): Promise<{ isLiteral: boolean; addresses: ResolvedAddress[] }> {
  const rawHost = parsedUrl.hostname;
  const hostClass = classifyHost(rawHost);
  if (hostClass === 'blocked' || (hostClass === 'private' && !options?.allowPrivateNetwork)) {
    throw new HttpError(
      400,
      `Blocked base URL host "${rawHost}": private, link-local, and metadata addresses are not allowed.`
    );
  }
  if (hostClass === 'loopback' && !options?.allowLoopback) {
    throw new HttpError(
      400,
      `Blocked base URL host "${rawHost}": loopback addresses are only allowed for local OpenAI-compatible/Ollama providers.`
    );
  }

  const unbracketed = stripIpv6Brackets(rawHost).toLowerCase().replace(/\.+$/, '');
  if (isIpLiteral(unbracketed)) {
    const family: 4 | 6 = parseIpv4Octets(unbracketed) !== null ? 4 : 6;
    return { isLiteral: true, addresses: [{ address: unbracketed, family }] };
  }

  const lookupFn: DnsLookupFn = options?.dnsLookupImpl ?? dnsLookup;
  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookupFn(unbracketed, { all: true, verbatim: true });
  } catch {
    throw new HttpError(400, `Could not resolve base URL host "${rawHost}".`);
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new HttpError(400, `Could not resolve base URL host "${rawHost}".`);
  }

  const validatedIps: ResolvedAddress[] = [];
  for (const entry of addresses) {
    const ip = entry?.address;
    if (typeof ip !== 'string' || !ip.trim()) {
      throw new HttpError(400, `Could not resolve base URL host "${rawHost}".`);
    }
    const ipClass = classifyIp(ip);
    if (ipClass === 'blocked' || (ipClass === 'private' && !options?.allowPrivateNetwork)) {
      throw new HttpError(
        400,
        `Blocked base URL host "${rawHost}": resolved to disallowed private, link-local, or metadata address.`
      );
    }
    if (ipClass === 'loopback' && !options?.allowLoopback) {
      throw new HttpError(
        400,
        `Blocked base URL host "${rawHost}": resolved to a loopback address.`
      );
    }
    const family: 4 | 6 = entry.family === 6 || net.isIP(ip) === 6 ? 6 : 4;
    validatedIps.push({ address: ip, family });
  }

  return { isLiteral: false, addresses: validatedIps };
}

export async function assertResolvedHostSafe(
  parsedUrl: URL,
  options?: ExternalUrlOptions
): Promise<void> {
  await resolveAndValidateHost(parsedUrl, options);
}

function buildEffectiveSignal(
  callerSignal: AbortSignal | null | undefined,
  timeoutMs: number
): AbortSignal | undefined {
  const timeoutSignal =
    Number.isFinite(timeoutMs) && timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
  if (callerSignal && timeoutSignal) {
    return AbortSignal.any([callerSignal, timeoutSignal]);
  }
  return callerSignal ?? timeoutSignal;
}

function normalizeRequestHeaders(headers?: RequestInit['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  new Headers(headers).forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

async function serializeRequestBody(body: RequestInit['body']): Promise<Buffer | null> {
  if (body == null) return null;
  if (typeof body === 'string') return Buffer.from(body, 'utf-8');
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  }
  if (body instanceof URLSearchParams) return Buffer.from(body.toString(), 'utf-8');
  return Buffer.from(await new Response(body).arrayBuffer());
}

function getAbortReason(signal?: AbortSignal): unknown {
  return signal?.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

function createPinnedLookup(pinned: ResolvedAddress): NonNullable<http.RequestOptions['lookup']> {
  return (_hostname, lookupOptions, callback) => {
    if (typeof lookupOptions === 'function') {
      (lookupOptions as (err: NodeJS.ErrnoException | null, addr: string, fam: number) => void)(
        null,
        pinned.address,
        pinned.family
      );
      return;
    }
    if (lookupOptions && typeof lookupOptions === 'object' && lookupOptions.all) {
      (
        callback as unknown as (
          err: NodeJS.ErrnoException | null,
          addrs: Array<{ address: string; family: number }>
        ) => void
      )(null, [{ address: pinned.address, family: pinned.family }]);
      return;
    }
    callback(null, pinned.address, pinned.family);
  };
}

function decompressResponseStream(
  res: http.IncomingMessage,
  resHeaders: Headers
): NodeJS.ReadableStream {
  const enc = (res.headers['content-encoding'] ?? '').toLowerCase().trim();
  const transform =
    enc === 'gzip' || enc === 'x-gzip'
      ? zlib.createGunzip()
      : enc === 'deflate'
        ? zlib.createInflate()
        : enc === 'br'
          ? zlib.createBrotliDecompress()
          : null;
  if (!transform) return res;
  resHeaders.delete('content-encoding');
  resHeaders.delete('content-length');
  return res.pipe(transform);
}

const RETRYABLE_CONNECT_ERROR_CODES = new Set([
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ECONNREFUSED',
  'EADDRNOTAVAIL',
  'ETIMEDOUT',
]);

function getErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const direct = (err as NodeJS.ErrnoException).code;
  if (typeof direct === 'string') return direct;
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const causeCode = (cause as NodeJS.ErrnoException).code;
    if (typeof causeCode === 'string') return causeCode;
  }
  return undefined;
}

function isRetryableConnectError(err: unknown): boolean {
  const code = getErrorCode(err);
  return typeof code === 'string' && RETRYABLE_CONNECT_ERROR_CODES.has(code);
}

async function pinnedNodeRequest(
  parsedUrl: URL,
  init: RequestInit,
  pinned: ResolvedAddress,
  isLiteral: boolean,
  signal?: AbortSignal,
  preSerializedBody?: Buffer | null
): Promise<Response> {
  if (signal?.aborted) throw getAbortReason(signal);

  const isHttps = parsedUrl.protocol === 'https:';
  const unbracketedHost = stripIpv6Brackets(parsedUrl.hostname).toLowerCase().replace(/\.+$/, '');
  const headersObj = normalizeRequestHeaders(init.headers);
  const bodyBuf =
    preSerializedBody !== undefined ? preSerializedBody : await serializeRequestBody(init.body);
  if (bodyBuf && !Object.keys(headersObj).some((k) => k.toLowerCase() === 'content-length')) {
    headersObj['content-length'] = String(bodyBuf.byteLength);
  }

  const reqOptions: https.RequestOptions = {
    protocol: parsedUrl.protocol,
    hostname: unbracketedHost,
    port: parsedUrl.port ? Number(parsedUrl.port) : isHttps ? 443 : 80,
    path: `${parsedUrl.pathname}${parsedUrl.search}`,
    method: (init.method || 'GET').toUpperCase(),
    headers: headersObj,
    agent: false,
    lookup: createPinnedLookup(pinned),
    ...(isHttps && !isLiteral ? { servername: unbracketedHost } : {}),
  };

  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const req = isHttps ? https.request(reqOptions) : http.request(reqOptions);
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onPreResponseAbort);
      reject(err);
    };
    const onPreResponseAbort = () => {
      const reason = getAbortReason(signal);
      req.destroy(reason instanceof Error ? reason : new Error(String(reason)));
      fail(reason);
    };

    signal?.addEventListener('abort', onPreResponseAbort, { once: true });
    req.on('error', (err) => fail(signal?.aborted ? (signal.reason ?? err) : err));

    req.on('response', (res) => {
      if (settled) {
        res.destroy();
        return;
      }
      settled = true;
      signal?.removeEventListener('abort', onPreResponseAbort);

      const status = res.statusCode ?? 502;
      const statusText = res.statusMessage ?? '';
      const resHeaders = new Headers();
      for (const [key, val] of Object.entries(res.headers)) {
        if (val === undefined) continue;
        if (Array.isArray(val)) val.forEach((v) => resHeaders.append(key, v));
        else resHeaders.append(key, val);
      }

      if (status === 101 || status === 204 || status === 205 || status === 304 || reqOptions.method === 'HEAD') {
        res.resume();
        resolve(new Response(null, { status, statusText, headers: resHeaders }));
        return;
      }

      const sourceStream = decompressResponseStream(res, resHeaders);
      let streamClosed = false;
      let endedNaturally = false;
      let cleanupAbortListener: (() => void) | null = null;

      const webStream = new ReadableStream<Uint8Array>({
        start(streamController) {
          const closeWithError = (err: unknown) => {
            if (streamClosed) return;
            streamClosed = true;
            cleanupAbortListener?.();
            cleanupAbortListener = null;
            streamController.error(err);
          };
          const onStreamAbort = () => {
            res.destroy();
            closeWithError(getAbortReason(signal));
          };

          if (signal?.aborted) {
            onStreamAbort();
            return;
          }
          if (signal) {
            signal.addEventListener('abort', onStreamAbort, { once: true });
            cleanupAbortListener = () => signal.removeEventListener('abort', onStreamAbort);
          }

          sourceStream.on('data', (chunk: Buffer | string) => {
            if (streamClosed) return;
            const bytes =
              typeof chunk === 'string'
                ? new Uint8Array(Buffer.from(chunk, 'utf-8'))
                : new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
            streamController.enqueue(bytes);
          });
          sourceStream.on('end', () => {
            if (streamClosed) return;
            endedNaturally = true;
            streamClosed = true;
            cleanupAbortListener?.();
            cleanupAbortListener = null;
            streamController.close();
          });
          const onError = (err: unknown) => closeWithError(signal?.aborted ? (signal.reason ?? err) : err);
          sourceStream.on('error', onError);
          if (sourceStream !== res) res.on('error', onError);
          res.on('aborted', () => closeWithError(new Error('Upstream response aborted prematurely.')));
          res.on('close', () => {
            if (!streamClosed && !endedNaturally && !res.complete) {
              closeWithError(new Error('Upstream connection closed prematurely.'));
            }
          });
        },
        cancel() {
          streamClosed = true;
          cleanupAbortListener?.();
          cleanupAbortListener = null;
          res.destroy();
        },
      });

      resolve(new Response(webStream, { status, statusText, headers: resHeaders }));
    });

    req.end(bodyBuf ?? undefined);
  });
}

async function pinnedNodeRequestWithFallback(
  parsedUrl: URL,
  init: RequestInit,
  addresses: ResolvedAddress[],
  isLiteral: boolean,
  signal?: AbortSignal
): Promise<Response> {
  if (signal?.aborted) throw getAbortReason(signal);

  const bodyBuf = await serializeRequestBody(init.body);
  let lastError: unknown;

  for (let i = 0; i < addresses.length; i++) {
    if (signal?.aborted) throw getAbortReason(signal);
    const pinned = addresses[i];
    try {
      return await pinnedNodeRequest(parsedUrl, init, pinned, isLiteral, signal, bodyBuf);
    } catch (err) {
      lastError = err;
      const hasMore = i + 1 < addresses.length;
      if (hasMore && !signal?.aborted && isRetryableConnectError(err)) {
        continue;
      }
      throw err;
    }
  }

  throw lastError ?? new Error(`Failed to connect to "${parsedUrl.hostname}".`);
}

function toNormalizedHostSet(hosts?: ReadonlySet<string> | readonly string[]): Set<string> | null {
  if (!hosts) return null;
  const set = new Set<string>();
  for (const h of hosts) {
    const clean = h.trim().toLowerCase().replace(/\.+$/, '');
    if (clean) set.add(clean);
  }
  return set;
}

export async function fetchSafeExternal(
  url: string,
  init: RequestInit = {},
  options?: FetchSafeExternalOptions
): Promise<Response> {
  const effectiveTimeoutMs =
    options?.timeoutMs ??
    (options?.streaming ? DEFAULT_STREAMING_FETCH_TIMEOUT_MS : DEFAULT_FETCH_TIMEOUT_MS);
  const combinedSignal = buildEffectiveSignal(init.signal, effectiveTimeoutMs);
  const redirectAllowlist = toNormalizedHostSet(options?.allowedRedirectHosts);
  const maxRedirects = options?.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const useNativePinned = !options?.fetchImpl && globalThis.fetch === NATIVE_FETCH;
  const activeFetch = options?.fetchImpl ?? globalThis.fetch;

  let currentUrlStr = url.trim();
  let currentInit: RequestInit = { ...init };

  for (let hop = 0; ; hop++) {
    validateExternalBaseUrl(currentUrlStr, options);
    const parsedUrl = new URL(currentUrlStr);
    const preflight = await resolveAndValidateHost(parsedUrl, options);

    const response = useNativePinned
      ? await pinnedNodeRequestWithFallback(
          parsedUrl,
          currentInit,
          preflight.addresses,
          preflight.isLiteral,
          combinedSignal
        )
      : await activeFetch(currentUrlStr, {
          ...currentInit,
          ...(combinedSignal ? { signal: combinedSignal } : {}),
          redirect: 'manual',
        });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      try {
        await response.body?.cancel();
      } catch {
        // ignore cancellation errors on redirect responses
      }

      if (!redirectAllowlist) {
        if (location) {
          try {
            const redirectTarget = new URL(location, parsedUrl);
            validateExternalBaseUrl(redirectTarget.toString(), options);
            await resolveAndValidateHost(redirectTarget, options);
          } catch {
            throw new HttpError(
              502,
              'Upstream provider attempted an HTTP redirect to a disallowed address, which is blocked for security.'
            );
          }
        }
        throw new HttpError(
          502,
          'Upstream provider attempted an HTTP redirect, which is blocked for security.'
        );
      }

      if (!location) {
        throw new HttpError(502, 'Upstream provider returned an HTTP redirect without a Location header.');
      }
      if (hop >= maxRedirects) {
        throw new HttpError(502, 'Upstream provider exceeded maximum allowed HTTP redirects.');
      }

      let redirectTarget: URL;
      try {
        redirectTarget = new URL(location, parsedUrl);
      } catch {
        throw new HttpError(
          502,
          'Upstream provider attempted an HTTP redirect to an invalid URL, which is blocked for security.'
        );
      }

      if (parsedUrl.protocol === 'https:' && redirectTarget.protocol !== 'https:') {
        throw new HttpError(
          502,
          'Upstream provider attempted an insecure HTTP protocol downgrade redirect, which is blocked for security.'
        );
      }

      const targetHost = stripIpv6Brackets(redirectTarget.hostname).toLowerCase().replace(/\.+$/, '');
      if (!redirectAllowlist.has(targetHost)) {
        throw new HttpError(
          502,
          `Upstream provider attempted an HTTP redirect to disallowed host "${targetHost}", which is blocked for security.`
        );
      }

      const nextHeaders = new Headers(currentInit.headers);
      if (redirectTarget.origin.toLowerCase() !== parsedUrl.origin.toLowerCase()) {
        nextHeaders.delete('authorization');
        nextHeaders.delete('cookie');
      }

      const method = (currentInit.method || 'GET').toUpperCase();
      const switchToGet =
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) && method === 'POST');

      currentInit = {
        ...currentInit,
        headers: nextHeaders,
        ...(switchToGet ? { method: 'GET', body: undefined } : {}),
      };
      currentUrlStr = redirectTarget.toString();
      continue;
    }

    // For non-pinned custom fetch mocks on hostnames, keep post-fetch DNS re-check defense-in-depth.
    if (!useNativePinned && !preflight.isLiteral) {
      try {
        await resolveAndValidateHost(parsedUrl, options);
      } catch (err) {
        try {
          await response.body?.cancel();
        } catch {
          // ignore cancellation errors
        }
        throw err;
      }
    }

    return response;
  }
}

export async function fetchSafeGitHubText(
  url: string,
  options?: FetchSafeGitHubTextOptions
): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new HttpError(400, `Invalid GitHub URL: "${url}".`);
  }
  const host = stripIpv6Brackets(parsed.hostname).toLowerCase().replace(/\.+$/, '');
  if (parsed.protocol !== 'https:' || !GITHUB_ALLOWED_REDIRECT_HOSTS.has(host)) {
    throw new HttpError(400, `Blocked non-GitHub URL host "${parsed.hostname}".`);
  }

  const response = await fetchSafeExternal(
    parsed.toString(),
    { headers: options?.headers },
    {
      allowLoopback: false,
      timeoutMs: options?.timeoutMs ?? GITHUB_FETCH_TIMEOUT_MS,
      allowedRedirectHosts: GITHUB_ALLOWED_REDIRECT_HOSTS,
      fetchImpl: options?.fetchImpl,
      dnsLookupImpl: options?.dnsLookupImpl,
    }
  );

  if (!response.ok) {
    try {
      await response.body?.cancel();
    } catch {
      // ignore cancel error
    }
    throw new HttpError(
      response.status,
      `GitHub request failed (${response.status} ${response.statusText})`
    );
  }

  return response.text();
}
