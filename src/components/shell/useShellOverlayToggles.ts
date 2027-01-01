import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';

export interface UseShellOverlayTogglesOptions {
  blockingConfirmOpen: boolean;
  paletteOpen: boolean;
  aiOpen: boolean;
  setPaletteOpen: Dispatch<SetStateAction<boolean>>;
  setAiOpen: Dispatch<SetStateAction<boolean>>;
  /**
   * Dismiss competing non-confirm shell overlays (e.g. Help, Presentation, Display/Export menus,
   * and in Studio also Environment and Import modals) whenever opening Palette or Ask AI.
   */
  dismissOtherOverlays: () => void;
}

export interface UseShellOverlayTogglesResult {
  handleTogglePalette: () => void;
  handleToggleAi: () => void;
  handleOpenPalette: () => void;
  handleOpenAi: () => void;
}

/**
 * Shared mutually-exclusive Command Palette and Ask AI overlay toggle controller for both
 * Studio (`App.tsx`) and Standalone (`standaloneMain.tsx`).
 * - Blocks toggling/opening while a blocking confirm dialog is active.
 * - Dismisses competing non-confirm overlays cleanly when opening Palette or Ask AI.
 */
export function useShellOverlayToggles({
  blockingConfirmOpen,
  paletteOpen,
  aiOpen,
  setPaletteOpen,
  setAiOpen,
  dismissOtherOverlays,
}: UseShellOverlayTogglesOptions): UseShellOverlayTogglesResult {
  const dismissOtherRef = useRef(dismissOtherOverlays);
  dismissOtherRef.current = dismissOtherOverlays;

  const handleOpenPalette = useCallback(() => {
    if (blockingConfirmOpen) return;
    setAiOpen(false);
    dismissOtherRef.current();
    setPaletteOpen(true);
  }, [blockingConfirmOpen, setAiOpen, setPaletteOpen]);

  const handleOpenAi = useCallback(() => {
    if (blockingConfirmOpen) return;
    setPaletteOpen(false);
    dismissOtherRef.current();
    setAiOpen(true);
  }, [blockingConfirmOpen, setAiOpen, setPaletteOpen]);

  const handleTogglePalette = useCallback(() => {
    if (blockingConfirmOpen) return;
    if (paletteOpen) {
      setPaletteOpen(false);
      return;
    }
    setAiOpen(false);
    dismissOtherRef.current();
    setPaletteOpen(true);
  }, [blockingConfirmOpen, paletteOpen, setAiOpen, setPaletteOpen]);

  const handleToggleAi = useCallback(() => {
    if (blockingConfirmOpen) return;
    if (aiOpen) {
      setAiOpen(false);
      return;
    }
    setPaletteOpen(false);
    dismissOtherRef.current();
    setAiOpen(true);
  }, [aiOpen, blockingConfirmOpen, setAiOpen, setPaletteOpen]);

  return {
    handleTogglePalette,
    handleToggleAi,
    handleOpenPalette,
    handleOpenAi,
  };
}
