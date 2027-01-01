import { useState } from 'react';
import { FileJson, Moon, Sun, Upload } from 'lucide-react';
import type { ClarityDocument } from '@shared/schema';
import { parseAndValidateClarityDocument } from '@shared/validate';
import type { ThemeMode } from '@/lib/theme';
import { BrandMark } from './BrandMark';
import { SkipToContentLink } from './SkipToContentLink';

export interface StandaloneEmptyStateProps {
  initialError: string | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenDocument: (doc: ClarityDocument) => void;
}

export function StandaloneEmptyState({
  initialError,
  theme,
  onToggleTheme,
  onOpenDocument,
}: StandaloneEmptyStateProps) {
  const [error, setError] = useState<string | null>(initialError);
  const [dragOver, setDragOver] = useState(false);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const validated = parseAndValidateClarityDocument(text);
      if ('error' in validated) {
        setError(validated.error);
        return;
      }
      onOpenDocument(validated.doc);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read selected file.');
    }
  };

  return (
    <div className="cc-app-shell flex flex-col bg-[var(--cc-bg-canvas)] text-[var(--cc-text-primary)]">
      <SkipToContentLink targetId="main-content" />

      <header className="shrink-0 min-h-12 cc-safe-pt-header border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] px-4 flex items-center justify-between gap-2">
        <BrandMark title="Code Clarity Briefing" titleClassName="inline" />

        <button
          type="button"
          onClick={onToggleTheme}
          title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} theme`}
          aria-label={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} theme`}
          className="cc-btn-secondary cc-touch-pill inline-flex items-center justify-center p-1.5 text-xs"
        >
          {theme === 'dark' ? (
            <Sun className="w-3.5 h-3.5 text-[var(--cc-signal)]" />
          ) : (
            <Moon className="w-3.5 h-3.5 text-[var(--cc-accent)]" />
          )}
        </button>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 flex items-center justify-center p-4 sm:p-6 focus:outline-none"
      >
        <div className="w-full max-w-lg rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] flex items-center justify-center shrink-0 mt-0.5">
              <FileJson className="w-4 h-4 text-[var(--cc-accent)]" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-base font-semibold text-[var(--cc-text-primary)]">
                {error ? 'Embedded Briefing Could Not Be Loaded' : 'Open a Clarity Briefing'}
              </h1>
              <p className="text-xs text-[var(--cc-text-muted)] mt-0.5 leading-relaxed">
                {error
                  ? 'The embedded bundle in this standalone HTML file is missing or malformed. You can open a valid .clarity.json file below.'
                  : 'This standalone viewer does not contain an embedded bundle yet. Select or drop a .clarity.json file to review it offline.'}
              </p>
            </div>
          </div>

          <div className="p-5 space-y-4">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] px-3.5 py-2.5 text-xs text-[var(--cc-danger)] break-words"
              >
                {error}
              </div>
            )}

            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                void handleFile(e.dataTransfer.files?.[0]);
              }}
              className={`flex flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed p-8 cursor-pointer transition-colors text-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--cc-focus-ring)] focus-within:border-[var(--cc-accent)] ${
                dragOver
                  ? 'border-[var(--cc-accent)] bg-[var(--cc-accent-soft)]'
                  : 'border-[var(--cc-border-default)] hover:border-[var(--cc-accent)] bg-[var(--cc-bg-code)]'
              }`}
            >
              <Upload className="w-7 h-7 text-[var(--cc-accent)]" />
              <span className="text-sm font-medium text-[var(--cc-text-primary)]">
                Open a <code className="cc-inline-code">.clarity.json</code> file
              </span>
              <span className="text-xs text-[var(--cc-text-muted)]">
                Click to browse or drag-and-drop here — runs 100% locally in your browser.
              </span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.currentTarget.value = '';
                  void handleFile(file);
                }}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      </main>
    </div>
  );
}
