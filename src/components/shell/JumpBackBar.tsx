import { ArrowLeft, X } from 'lucide-react';
import type { NavSnapshot } from '@/lib/workspaceShell';

export interface JumpBackBarProps {
  lastNav: NavSnapshot | null;
  onGoBack: () => void;
  onDismiss: () => void;
}

export function JumpBackBar({ lastNav, onGoBack, onDismiss }: JumpBackBarProps) {
  if (!lastNav) return null;

  return (
    <div className="relative h-0 w-full shrink-0 z-30 pointer-events-none overflow-visible">
      <div className="absolute inset-x-0 top-2 flex justify-center px-3 sm:px-4 pointer-events-none">
        <div
          role="group"
          aria-label="Jump back navigation"
          className="cc-animate-fade pointer-events-auto inline-flex items-center gap-0.5 max-w-[calc(100vw-1.5rem)] sm:max-w-md rounded-full border border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)]/95 p-0.5 text-xs shadow-lg backdrop-blur-md"
        >
          <button
            type="button"
            onClick={onGoBack}
            className="cc-touch-pill inline-flex items-center gap-1.5 pl-2.5 pr-2 py-1 rounded-full text-[var(--cc-accent)] hover:bg-[var(--cc-accent-soft)] font-medium min-w-0 truncate transition-colors motion-reduce:transition-none"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Back to {lastNav.label}</span>
          </button>
          <span
            className="w-px h-3.5 bg-[var(--cc-border-default)] shrink-0"
            aria-hidden="true"
          />
          <button
            type="button"
            onClick={onDismiss}
            title="Dismiss"
            aria-label="Dismiss"
            className="cc-touch-target shrink-0 w-6 h-6 rounded-full inline-flex items-center justify-center text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)] transition-colors motion-reduce:transition-none"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="sr-only">Dismiss</span>
          </button>
        </div>
      </div>
    </div>
  );
}
