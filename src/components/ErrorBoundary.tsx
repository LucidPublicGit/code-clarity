import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import { isChunkLoadError } from '@/lib/chunkReload';

export interface ErrorBoundaryFallbackProps {
  error: Error;
  label?: string;
  reset: () => void;
}

export interface ErrorBoundaryProps {
  children: ReactNode;
  /** Optional section label shown in the recovery UI (e.g., "Application", "Debugger"). */
  label?: string;
  /** Optional callback to reset upstream state (e.g., reset to the sample CL). */
  onReset?: () => void;
  /** Optional label for the `onReset` action button. Defaults to "Reset to Sample". */
  resetLabel?: string;
  /** Optional custom fallback element or render callback. */
  fallback?: ReactNode | ((props: ErrorBoundaryFallbackProps) => ReactNode);
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const scope = this.props.label ? `:${this.props.label}` : '';
    console.error(`[Code Clarity ErrorBoundary${scope}]`, error, info.componentStack);
  }

  private handleRetry = (): void => {
    this.setState({ error: null });
  };

  private handleReset = (): void => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): ReactNode {
    const { error } = this.state;
    const { children, label, onReset, resetLabel, fallback } = this.props;

    if (!error) {
      return children;
    }

    if (typeof fallback === 'function') {
      return fallback({ error, label, reset: this.handleRetry });
    }
    if (fallback !== undefined) {
      return fallback;
    }

    const isStaleChunk = isChunkLoadError(error);
    const heading = isStaleChunk
      ? 'App updated — reload required'
      : label
        ? `${label} encountered an error`
        : 'Something went wrong';
    const description = isStaleChunk
      ? 'A newer version of Code Clarity was deployed while this tab was open. Reload to load the latest files — your saved workspace data is unaffected.'
      : 'This panel crashed while rendering. Your saved workspace data is unaffected.';
    const message = error.message?.trim() || 'An unexpected rendering error occurred.';

    return (
      <div
        role="alert"
        aria-live="assertive"
        className="w-full h-full min-h-[240px] flex items-center justify-center p-4 sm:p-6 bg-[var(--cc-bg-canvas)] text-[var(--cc-text-primary)]"
      >
        <div
          className={`w-full max-w-lg rounded-2xl border bg-[var(--cc-bg-surface)] shadow-2xl overflow-hidden ${
            isStaleChunk ? 'border-[var(--cc-accent-border)]' : 'border-[var(--cc-danger-border)]'
          }`}
        >
          <div className="px-5 py-4 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-start gap-3">
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                isStaleChunk
                  ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)]'
                  : 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)]'
              }`}
            >
              {isStaleChunk ? (
                <RefreshCw className="w-4 h-4 text-[var(--cc-accent)]" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[var(--cc-danger)]" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-semibold text-[var(--cc-text-primary)]">
                {heading}
              </h2>
              <p className="text-xs text-[var(--cc-text-muted)] mt-0.5 leading-relaxed">
                {description}
              </p>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <pre
              className={`rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] px-3.5 py-2.5 text-xs font-mono whitespace-pre-wrap break-words max-h-40 overflow-auto ${
                isStaleChunk ? 'text-[var(--cc-text-secondary)]' : 'text-[var(--cc-danger)]'
              }`}
            >
              {message}
            </pre>

            <div className="flex flex-wrap items-center gap-2">
              {isStaleChunk ? (
                <>
                  <button
                    type="button"
                    onClick={this.handleReload}
                    className="cc-btn-primary cc-touch-btn inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Reload App</span>
                  </button>
                  <button
                    type="button"
                    onClick={this.handleRetry}
                    className="cc-btn-secondary cc-touch-btn inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                  >
                    <span>Try Again</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={this.handleRetry}
                    className="cc-btn-primary cc-touch-btn inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Try Again</span>
                  </button>

                  {onReset ? (
                    <button
                      type="button"
                      onClick={this.handleReset}
                      className="cc-btn-secondary cc-touch-btn inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{resetLabel ?? 'Reset to Sample'}</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={this.handleReload}
                    className="cc-btn-secondary cc-touch-btn inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                  >
                    <span>Reload</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
