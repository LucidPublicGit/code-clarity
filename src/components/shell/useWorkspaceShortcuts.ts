import { useEffect } from 'react';

export interface UseWorkspaceShortcutsOptions {
  anyOverlayOpen: boolean;
  isAuthorMode?: boolean;
  onTogglePalette: () => void;
  onToggleAi: () => void;
  onOpenPresent: () => void;
  onOpenHelp?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

/**
 * Shared global keyboard shortcuts for both Studio (`App.tsx`) and Standalone viewers.
 * - Cmd/Ctrl+K: Command Palette
 * - Cmd/Ctrl+J: Ask AI Drawer
 * - Author mode only: Cmd/Ctrl+Z (Undo), Cmd/Ctrl+Shift+Z (Redo), Ctrl+Y (Windows Redo)
 * - P (when no overlay/input focused): Presentation Mode
 * - ? (when no overlay/input focused): Shortcuts & Quick Guide
 * Never hijacks Cmd/Ctrl+P so native browser printing stays intact.
 */
export function useWorkspaceShortcuts({
  anyOverlayOpen,
  isAuthorMode = false,
  onTogglePalette,
  onToggleAi,
  onOpenPresent,
  onOpenHelp,
  onUndo,
  onRedo,
}: UseWorkspaceShortcutsOptions): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const lowerKey = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && lowerKey === 'k') {
        e.preventDefault();
        onTogglePalette();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && lowerKey === 'j') {
        e.preventDefault();
        onToggleAi();
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTextInput = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );
      if (isTextInput) return;

      if (isAuthorMode && !e.altKey) {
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
    isAuthorMode,
    onTogglePalette,
    onToggleAi,
    onOpenPresent,
    onOpenHelp,
    onUndo,
    onRedo,
  ]);
}
