// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import {
  CHUNK_RELOAD_COOLDOWN_MS,
  isChunkLoadError,
  triggerStaleChunkReload,
} from '@/lib/chunkReload';
import { ErrorBoundary } from '@/components/ErrorBoundary';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

function ThrowingChild({ error }: { error: Error }): never {
  throw error;
}

describe('stale deploy chunk recovery', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('detects dynamic import and chunk load errors across browsers without false positives', () => {
    expect(
      isChunkLoadError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://code-clarity.example.ts.net/assets/DiffBrowserView-DPVoQXT4.js'
        )
      )
    ).toBe(true);
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('error loading dynamically imported module'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/foo.css'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk 42 failed.'))).toBe(true);
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'boom' })).toBe(true);

    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('reloads once and enforces a cooldown window to avoid infinite reload loops', () => {
    const storage = createMemoryStorage();
    const reload = vi.fn();

    expect(triggerStaleChunkReload({ now: 1000, reload, storage })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    // Within cooldown: suppressed
    expect(triggerStaleChunkReload({ now: 1000 + CHUNK_RELOAD_COOLDOWN_MS - 1, reload, storage })).toBe(
      false
    );
    expect(reload).toHaveBeenCalledTimes(1);

    // After cooldown expires: allowed again
    expect(triggerStaleChunkReload({ now: 1000 + CHUNK_RELOAD_COOLDOWN_MS, reload, storage })).toBe(
      true
    );
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('shows a clear reload-required UI in ErrorBoundary when a stale chunk error is caught', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <ErrorBoundary label="Diff Browser">
        <ThrowingChild
          error={
            new TypeError(
              'Failed to fetch dynamically imported module: https://code-clarity.example.ts.net/assets/DiffBrowserView-DPVoQXT4.js'
            )
          }
        />
      </ErrorBoundary>
    );

    expect(screen.getByText('App updated — reload required')).toBeTruthy();
    expect(screen.getByRole('button', { name: /reload app/i })).toBeTruthy();
  });
});
