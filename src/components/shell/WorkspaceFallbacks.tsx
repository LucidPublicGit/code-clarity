import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';

export function OnMountEffect({ onMount }: { onMount: () => void }) {
  useEffect(() => {
    onMount();
  }, [onMount]);
  return null;
}

export function LazyViewFallback() {
  return (
    <div className="h-full w-full flex items-center justify-center text-xs text-[var(--cc-text-muted)] gap-2">
      <Loader2 className="w-4 h-4 animate-spin text-[var(--cc-accent)]" />
      <span>Loading view…</span>
    </div>
  );
}

export function HydrationSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="h-full w-full flex items-center justify-center p-6 bg-[var(--cc-bg-canvas)]"
    >
      <div className="w-full max-w-xl space-y-4">
        <div className="flex items-center gap-2.5 text-xs text-[var(--cc-text-muted)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--cc-accent)] shrink-0" />
          <span>Restoring your saved workspace…</span>
        </div>
        <div className="rounded-2xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-5 space-y-3 animate-pulse">
          <div className="h-5 w-2/3 rounded-md bg-[var(--cc-bg-elevated)]" />
          <div className="h-3.5 w-full rounded-md bg-[var(--cc-bg-elevated)]" />
          <div className="h-3.5 w-5/6 rounded-md bg-[var(--cc-bg-elevated)]" />
          <div className="grid grid-cols-3 gap-2 pt-2">
            <div className="h-14 rounded-xl bg-[var(--cc-bg-elevated)]" />
            <div className="h-14 rounded-xl bg-[var(--cc-bg-elevated)]" />
            <div className="h-14 rounded-xl bg-[var(--cc-bg-elevated)]" />
          </div>
        </div>
      </div>
    </div>
  );
}
