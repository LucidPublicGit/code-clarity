import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const CHUNK_RELOAD_STORAGE_KEY = 'cc-chunk-reload-ts';
export const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /unable to preload css/i,
  /loading (css )?chunk [\w-]+ failed/i,
];

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const name = typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name ?? '') : '';
  if (name === 'ChunkLoadError') return true;

  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : typeof err === 'object' && 'message' in err
          ? String((err as { message?: unknown }).message ?? '')
          : '';

  if (!message) return false;
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

export interface StaleChunkReloadOptions {
  now?: number;
  reload?: () => void;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

/**
 * Reloads the page at most once per cooldown window when a stale hashed JS/CSS chunk
 * fails to load after a fresh deployment. Returns true if a reload was triggered.
 */
export function triggerStaleChunkReload(options: StaleChunkReloadOptions = {}): boolean {
  if (typeof window === 'undefined' && !options.reload) return false;

  const now = options.now ?? Date.now();
  const storage =
    options.storage !== undefined
      ? options.storage
      : typeof window !== 'undefined'
        ? (() => {
            try {
              return window.sessionStorage;
            } catch {
              return null;
            }
          })()
        : null;

  if (storage) {
    try {
      const rawLast = storage.getItem(CHUNK_RELOAD_STORAGE_KEY);
      const lastTs = rawLast ? Number(rawLast) : NaN;
      if (Number.isFinite(lastTs) && now - lastTs < CHUNK_RELOAD_COOLDOWN_MS) {
        return false;
      }
      storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
    } catch {
      // Ignore storage quota/privacy-mode errors and still attempt a single reload.
    }
  }

  const doReload =
    options.reload ??
    (() => {
      window.location.reload();
    });
  doReload();
  return true;
}

export function installVitePreloadErrorHandler(): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    if (triggerStaleChunkReload()) {
      event.preventDefault();
    }
  };
  window.addEventListener('vite:preloadError', handler);
  return () => window.removeEventListener('vite:preloadError', handler);
}

/**
 * Drop-in replacement for React.lazy that automatically reloads once if a lazy chunk
 * returns 404 / MIME mismatch after a new build is deployed while the tab was open.
 */
export function lazyWithReload<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>
): LazyExoticComponent<T> {
  return lazy(() =>
    loader().catch((err) => {
      if (isChunkLoadError(err) && triggerStaleChunkReload()) {
        // Keep Suspense fallback visible while the browser reloads into the new bundle.
        return new Promise<{ default: T }>(() => {});
      }
      throw err;
    })
  );
}
