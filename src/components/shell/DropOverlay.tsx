export interface DropOverlayProps {
  visible: boolean;
}

export function DropOverlay({ visible }: DropOverlayProps) {
  if (!visible) return null;

  return (
    <div className="cc-animate-fade fixed inset-0 z-50 bg-[var(--cc-scrim)] backdrop-blur-sm border-2 border-dashed border-[var(--cc-accent)] m-4 rounded-2xl flex items-center justify-center pointer-events-none">
      <div className="text-center space-y-2 rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] px-6 py-5 shadow-2xl">
        <div className="font-display text-lg font-semibold text-[var(--cc-text-primary)]">
          Drop <code className="cc-inline-code">.clarity.json</code>,{' '}
          <code className="cc-inline-code">.review.json</code>,{' '}
          <code className="cc-inline-code">.diff</code>, or{' '}
          <code className="cc-inline-code">.patch</code>
        </div>
        <div className="text-xs text-[var(--cc-text-muted)]">
          Instant zero-server loading &amp; reviewer feedback merge
        </div>
      </div>
    </div>
  );
}
