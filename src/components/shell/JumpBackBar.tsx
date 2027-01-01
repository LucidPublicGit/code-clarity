import { ArrowLeft, X } from 'lucide-react';
import type { NavSnapshot } from '@/lib/workspaceShell';

export interface JumpBackBarProps {
  lastNav: Pick<NavSnapshot, 'tab' | 'label' | 'context'> | null;
  historyCount?: number;
  onGoBack: () => void;
  onDismiss: () => void;
}

export function JumpBackBar({
  lastNav,
  historyCount = 1,
  onGoBack,
  onDismiss,
}: JumpBackBarProps) {
  if (!lastNav) return null;

  const destinationLabel = lastNav.context
    ? `${lastNav.label} · ${lastNav.context}`
    : lastNav.label;

  return (
    <div
      role="region"
      aria-label="Jump back navigation"
      className="cc-animate-fade shrink-0 w-full border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] px-2.5 sm:px-4 py-1 flex items-center justify-between gap-2 text-xs"
    >
      <button
        type="button"
        onClick={onGoBack}
        className="cc-touch-pill inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[var(--cc-accent)] hover:bg-[var(--cc-accent-soft)] font-medium min-w-0 truncate transition-colors motion-reduce:transition-none"
      >
        <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">Back to {destinationLabel}</span>
        {historyCount > 1 && (
          <span
            aria-label={`${historyCount} steps in back history`}
            className="shrink-0 px-1.5 py-0.5 rounded-full bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[10px] font-mono leading-none tabular-nums"
          >
            ({historyCount})
          </span>
        )}
      </button>

      <div className="flex items-center gap-1.5 shrink-0">
        <kbd className="cc-kbd cc-desktop-kbd hidden sm:inline">Alt+←</kbd>
        <button
          type="button"
          onClick={onDismiss}
          title="Clear back history"
          aria-label="Clear back history"
          className="cc-touch-target shrink-0 w-6 h-6 rounded-md inline-flex items-center justify-center text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)] transition-colors motion-reduce:transition-none"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="sr-only">Clear back history</span>
        </button>
      </div>
    </div>
  );
}
