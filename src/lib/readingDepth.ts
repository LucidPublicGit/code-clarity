import { useCallback, useEffect, useState } from 'react';
import type { ReadingDepth } from '@/components/LearningBlocks';

export type { ReadingDepth };

export const READING_DEPTH_STORAGE_KEY = 'code-clarity.reading-depth.v1';
export const READING_DEPTH_EVENT = 'code-clarity:reading-depth';

export function loadReadingDepth(): ReadingDepth {
  if (typeof window === 'undefined') return 'guided';
  try {
    const raw = window.localStorage.getItem(READING_DEPTH_STORAGE_KEY);
    return raw === 'skim' ? 'skim' : 'guided';
  } catch {
    return 'guided';
  }
}

export function saveReadingDepth(depth: ReadingDepth): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(READING_DEPTH_STORAGE_KEY, depth);
  } catch {
    // ignore storage quota / private-mode errors
  }
  window.dispatchEvent(new CustomEvent(READING_DEPTH_EVENT, { detail: depth }));
}

export function useReadingDepth(): [ReadingDepth, (next: ReadingDepth) => void] {
  const [depth, setDepthState] = useState<ReadingDepth>(() => loadReadingDepth());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => setDepthState(loadReadingDepth());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === READING_DEPTH_STORAGE_KEY) {
        sync();
      }
    };
    window.addEventListener(READING_DEPTH_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(READING_DEPTH_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setDepth = useCallback((next: ReadingDepth) => {
    setDepthState(next);
    saveReadingDepth(next);
  }, []);

  return [depth, setDepth];
}
