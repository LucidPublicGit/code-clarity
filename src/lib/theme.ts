export type ThemeMode = 'dark' | 'light';

export const DEFAULT_THEME_STORAGE_KEY = 'code-clarity.theme.v1';
export const STANDALONE_THEME_STORAGE_KEY = 'code-clarity.standalone.theme.v1';

export interface ApplyThemeOptions {
  persist?: boolean;
}

export function loadTheme(storageKey = DEFAULT_THEME_STORAGE_KEY): ThemeMode {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(storageKey);
      if (stored === 'light' || stored === 'dark') {
        return stored;
      }
    }
  } catch {
    // Fall through to DOM hints / media query when storage is blocked.
  }

  if (typeof document !== 'undefined' && document.documentElement) {
    const { defaultTheme, theme } = document.documentElement.dataset;
    if (defaultTheme === 'light' || defaultTheme === 'dark') {
      return defaultTheme;
    }
    if (theme === 'light' || theme === 'dark') {
      return theme;
    }
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    if (window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
  }

  return 'dark';
}

export function applyTheme(
  mode: ThemeMode,
  storageKey = DEFAULT_THEME_STORAGE_KEY,
  options?: ApplyThemeOptions
): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    const root = document.documentElement;
    root.dataset.theme = mode;
    root.style.colorScheme = mode;
    root.classList.toggle('dark', mode === 'dark');
    root.classList.toggle('light', mode === 'light');
  }

  if (options?.persist !== false) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(storageKey, mode);
      }
    } catch {
      // Ignore storage errors (e.g. private browsing / quota).
    }
  }

  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent<ThemeMode>('code-clarity:theme', { detail: mode }));
  }
}
