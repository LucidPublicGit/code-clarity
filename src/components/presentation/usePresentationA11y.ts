import { useEffect, useRef, useState, type RefObject } from 'react';
import { getStageFocusables, isInteractiveControl } from './presentationUtils';

const NESTED_LIGHTBOX_SELECTOR = '[data-cc-nested-lightbox="true"]';

function hasNestedLightboxOpen(): boolean {
  return (
    typeof document !== 'undefined' &&
    Boolean(document.querySelector(NESTED_LIGHTBOX_SELECTOR))
  );
}

export function useIsMobileViewport(): boolean {
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1023px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return isMobileViewport;
}

/**
 * Stage-level dialog focus lifecycle: captures trigger focus ONLY when PresentationMode opens,
 * restores trigger focus ONLY when PresentationMode closes, and pauses Tab trapping without
 * tearing down whenever a nested child modal/drawer is active.
 */
export function useStageFocusTrap(
  open: boolean,
  stageDialogRef: RefObject<HTMLDivElement | null>,
  hasChildDialogOpen: boolean
) {
  const hasChildDialogOpenRef = useRef(hasChildDialogOpen);
  hasChildDialogOpenRef.current = hasChildDialogOpen;

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    const raf = window.requestAnimationFrame(() => {
      if (hasChildDialogOpenRef.current || hasNestedLightboxOpen()) return;
      const container = stageDialogRef.current;
      if (!container) return;
      if (container.contains(document.activeElement)) return;
      const focusables = getStageFocusables(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    });

    const handleStageTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || hasChildDialogOpenRef.current || hasNestedLightboxOpen()) return;
      const container = stageDialogRef.current;
      if (!container) return;
      const focusables = getStageFocusables(container);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || active === first || !container.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !container.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleStageTab);

    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('keydown', handleStageTab);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [open, stageDialogRef]);
}

export interface PresentationKeyboardOptions {
  open: boolean;
  isCodeSlide?: boolean;
  hasBranchPeek: boolean;
  showQuestionModal: boolean;
  showStoryRail: boolean;
  onCloseBranchPeek: () => void;
  onCloseQuestionModal: () => void;
  onCloseStoryRail: () => void;
  onCloseStage: () => void;
  onNext: () => void;
  onPrev: () => void;
  onToggleNotes: () => void;
  onToggleSpotlight: () => void;
  onTogglePredict?: () => void;
  onOpenQuestionCapture: () => void;
  onToggleStoryRail: () => void;
}

export function usePresentationKeyboard({
  open,
  isCodeSlide = false,
  hasBranchPeek,
  showQuestionModal,
  showStoryRail,
  onCloseBranchPeek,
  onCloseQuestionModal,
  onCloseStoryRail,
  onCloseStage,
  onNext,
  onPrev,
  onToggleNotes,
  onToggleSpotlight,
  onTogglePredict,
  onOpenQuestionCapture,
  onToggleStoryRail,
}: PresentationKeyboardOptions) {
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (hasNestedLightboxOpen()) return;

      const target = e.target as HTMLElement | null;
      const activeEl = document.activeElement as HTMLElement | null;
      const isTyping =
        target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        if (hasBranchPeek) {
          onCloseBranchPeek();
        } else if (showQuestionModal) {
          onCloseQuestionModal();
        } else if (showStoryRail) {
          onCloseStoryRail();
        } else {
          onCloseStage();
        }
        return;
      }

      if (isTyping || showQuestionModal || hasBranchPeek || e.defaultPrevented) return;

      if (
        (e.key === 'ArrowRight' || e.key === 'PageDown') &&
        !e.altKey &&
        !e.metaKey &&
        !e.ctrlKey
      ) {
        e.preventDefault();
        onNext();
      } else if (e.key === ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (isInteractiveControl(target) || isInteractiveControl(activeEl)) {
          return;
        }
        e.preventDefault();
        onNext();
      } else if (
        (e.key === 'ArrowLeft' || e.key === 'PageUp') &&
        !e.altKey &&
        !e.metaKey &&
        !e.ctrlKey
      ) {
        e.preventDefault();
        onPrev();
      } else if ((e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        onToggleNotes();
      } else if ((e.key === 's' || e.key === 'S') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        onToggleSpotlight();
      } else if ((e.key === 'v' || e.key === 'V') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (isCodeSlide && onTogglePredict) {
          e.preventDefault();
          onTogglePredict();
        }
      } else if ((e.key === 'q' || e.key === 'Q') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        onOpenQuestionCapture();
      } else if ((e.key === 'g' || e.key === 'G') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        onToggleStoryRail();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    open,
    isCodeSlide,
    hasBranchPeek,
    showQuestionModal,
    showStoryRail,
    onCloseBranchPeek,
    onCloseQuestionModal,
    onCloseStoryRail,
    onCloseStage,
    onNext,
    onPrev,
    onToggleNotes,
    onToggleSpotlight,
    onTogglePredict,
    onOpenQuestionCapture,
    onToggleStoryRail,
  ]);
}
