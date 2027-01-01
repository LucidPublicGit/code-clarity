import { useEffect } from 'react';

export interface UseWorkspaceShortcutsOptions {
  anyOverlayOpen: boolean;
  blockingOverlayOpen?: boolean;
  paletteOpen?: boolean;
  aiOpen?: boolean;
  canGoBack?: boolean;
  isAuthorMode?: boolean;
  onTogglePalette: () => void;
  onToggleAi: () => void;
  onGoBack?: () => void;
  onOpenPresent: () => void;
  onOpenHelp?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

/**
 * Shared global keyboard shortcuts for both Studio (`App.tsx`) and Standalone viewers.
 * - Cmd/Ctrl+K: Command Palette (guarded against blocking confirms & modal text inputs)
 * - Cmd/Ctrl+J: Ask AI Drawer (guarded against blocking confirms & modal text inputs)
 * - Author mode only (when no overlay/input focused): Cmd/Ctrl+Z (Undo), Cmd/Ctrl+Shift+Z (Redo), Ctrl+Y (Windows Redo)
 * - Alt+ArrowLeft (when back history exists & no overlay/input focused): Jump back to previous view
 * - P (when no overlay/input focused): Presentation Mode
 * - ? (when no overlay/input focused): Shortcuts & Quick Guide
 * Never hijacks Cmd/Ctrl+P so native browser printing stays intact.
 */
export function useWorkspaceShortcuts({
  anyOverlayOpen,
  blockingOverlayOpen = false,
  paletteOpen = false,
  aiOpen = false,
  canGoBack,
  isAuthorMode = false,
  onTogglePalette,
  onToggleAi,
  onGoBack,
  onOpenPresent,
  onOpenHelp,
  onUndo,
  onRedo,
}: UseWorkspaceShortcutsOptions): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const lowerKey = e.key.toLowerCase();
      const target = e.target as HTMLElement | null;
      const isTextInput = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );
      const isInDialog = Boolean(
        target && typeof target.closest === 'function' && target.closest('[role="dialog"], [role="alertdialog"]')
      );
      const isInPalette = Boolean(
        target && typeof target.closest === 'function' && target.closest('[data-command-palette="true"]')
      );

      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && lowerKey === 'k') {
        if (blockingOverlayOpen) return;
        if (isTextInput && isInDialog && !paletteOpen && !isInPalette) return;
        e.preventDefault();
        onTogglePalette();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && lowerKey === 'j') {
        if (blockingOverlayOpen) return;
        if (isTextInput && isInDialog && !aiOpen) return;
        e.preventDefault();
        onToggleAi();
        return;
      }

      if (isTextInput) return;

      if (
        e.altKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        e.key === 'ArrowLeft' &&
        !anyOverlayOpen &&
        (canGoBack ?? Boolean(onGoBack)) &&
        onGoBack
      ) {
        e.preventDefault();
        onGoBack();
        return;
      }

      if (isAuthorMode && !anyOverlayOpen && !e.altKey) {
        if ((e.metaKey || e.ctrlKey) && lowerKey === 'z') {
          e.preventDefault();
          if (e.shiftKey) {
            onRedo?.();
          } else {
            onUndo?.();
          }
          return;
        }
        if (e.ctrlKey && !e.metaKey && !e.shiftKey && lowerKey === 'y') {
          e.preventDefault();
          onRedo?.();
          return;
        }
      }

      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey && !anyOverlayOpen) {
        e.preventDefault();
        onOpenHelp?.();
        return;
      }

      if (lowerKey === 'p' && !e.metaKey && !e.ctrlKey && !e.altKey && !anyOverlayOpen) {
        e.preventDefault();
        onOpenPresent();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    anyOverlayOpen,
    blockingOverlayOpen,
    paletteOpen,
    aiOpen,
    canGoBack,
    isAuthorMode,
    onTogglePalette,
    onToggleAi,
    onGoBack,
    onOpenPresent,
    onOpenHelp,
    onUndo,
    onRedo,
  ]);
}
