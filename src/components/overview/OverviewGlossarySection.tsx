import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Code2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { ClarityDocument, CodeAnchor, GlossaryTerm } from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import { shortName } from '@shared/pathUtils';
import { cn } from '@/lib/cn';
import { getScrollBehavior } from '@/lib/motion';
import type { ReadingDepth } from '@/lib/readingDepth';
import { ConfirmDialog } from '@/components/readiness/ConfirmDialog';
import type { ShowToastFn } from '@/components/shell/ToastBanner';

export interface OverviewGlossarySectionProps {
  doc: ClarityDocument;
  isAuthorMode: boolean;
  readingDepth: ReadingDepth;
  glossaryTarget?: { termKey: string; nonce: number } | null;
  variant?: 'standalone' | 'unboxed';
  onOpenConcepts: (conceptId?: string) => void;
  onJumpToFile?: (fileId: string) => void;
  onOpenFile?: (fileId: string, line?: number) => void;
  onJumpToAnchor?: (anchor: CodeAnchor) => void;
  onUpdateDoc?: (updater: (prev: ClarityDocument) => ClarityDocument) => void;
  onShowToast?: ShowToastFn;
}

interface GlossaryDraftState {
  mode: 'add' | 'edit';
  editIndex: number | null;
  id?: string;
  term: string;
  aliasesRaw: string;
  category: string;
  definition: string;
  conceptId: string;
  anchorFileId: string;
  anchorStartLine: string;
  anchorEndLine: string;
}

const EMPTY_GLOSSARY_DRAFT: GlossaryDraftState = {
  mode: 'add',
  editIndex: null,
  term: '',
  aliasesRaw: '',
  category: '',
  definition: '',
  conceptId: '',
  anchorFileId: '',
  anchorStartLine: '',
  anchorEndLine: '',
};

function buildGlossaryAnchorLabel(
  filePath: string,
  startLine?: number,
  endLine?: number
): string {
  const base = shortName(filePath) || filePath;
  if (startLine && endLine && endLine > startLine) {
    return `${base}:${startLine}-${endLine}`;
  }
  if (startLine) {
    return `${base}:${startLine}`;
  }
  return base;
}

interface GlossaryJumpRequest {
  termKey: string;
  key: string;
}

export function OverviewGlossarySection({
  doc,
  isAuthorMode,
  readingDepth,
  glossaryTarget = null,
  variant = 'standalone',
  onOpenConcepts,
  onJumpToFile,
  onOpenFile,
  onJumpToAnchor,
  onUpdateDoc,
  onShowToast,
}: OverviewGlossarySectionProps) {
  const glossaryPanelId = useId();
  const [glossaryExpanded, setGlossaryExpanded] = useState(() => Boolean(glossaryTarget));
  const [showAllPreviewChips, setShowAllPreviewChips] = useState(false);
  const [glossaryDraft, setGlossaryDraft] = useState<GlossaryDraftState | null>(null);
  const [glossaryError, setGlossaryError] = useState<string | null>(null);
  const [pendingDeleteGlossary, setPendingDeleteGlossary] = useState<{
    entry: GlossaryTerm;
    index: number;
  } | null>(null);
  const [highlightedTermKey, setHighlightedTermKey] = useState<string | null>(() =>
    glossaryTarget ? glossaryTarget.termKey : null
  );
  const [activeJump, setActiveJump] = useState<GlossaryJumpRequest | null>(() =>
    glossaryTarget
      ? {
          termKey: glossaryTarget.termKey,
          key: `ext:${glossaryTarget.nonce}:${glossaryTarget.termKey}`,
        }
      : null
  );
  const termCardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevDocIdRef = useRef(doc.id);
  const prevReadingDepthRef = useRef(readingDepth);
  const localJumpNonceRef = useRef(0);
  const lastScrolledKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevDocIdRef.current === doc.id) return;
    prevDocIdRef.current = doc.id;
    setGlossaryExpanded(false);
    setShowAllPreviewChips(false);
    setGlossaryDraft(null);
    setGlossaryError(null);
    setPendingDeleteGlossary(null);
    setHighlightedTermKey(null);
    setActiveJump(null);
    lastScrolledKeyRef.current = null;
  }, [doc.id]);

  useEffect(() => {
    if (prevReadingDepthRef.current === readingDepth) return;
    prevReadingDepthRef.current = readingDepth;
    if (readingDepth === 'skim') {
      setGlossaryExpanded(false);
      setHighlightedTermKey(null);
      setActiveJump(null);
    }
  }, [readingDepth]);

  useEffect(() => {
    if (!glossaryTarget) return;
    const nextKey = `ext:${glossaryTarget.nonce}:${glossaryTarget.termKey}`;
    setGlossaryExpanded(true);
    setHighlightedTermKey(glossaryTarget.termKey);
    setActiveJump((prev) =>
      prev?.key === nextKey ? prev : { termKey: glossaryTarget.termKey, key: nextKey }
    );
  }, [glossaryTarget?.termKey, glossaryTarget?.nonce]);

  useEffect(() => {
    if (!activeJump) return;
    setGlossaryExpanded(true);
    setHighlightedTermKey(activeJump.termKey);
    const timer = window.setTimeout(() => {
      setHighlightedTermKey((current) => (current === activeJump.termKey ? null : current));
    }, 2400);
    return () => {
      window.clearTimeout(timer);
    };
  }, [activeJump?.termKey, activeJump?.key]);

  useEffect(() => {
    if (!glossaryExpanded || !activeJump) return;
    if (lastScrolledKeyRef.current === activeJump.key) return;

    const rafId = window.requestAnimationFrame(() => {
      const el = termCardRefs.current.get(activeJump.termKey);
      if (!el) return;
      lastScrolledKeyRef.current = activeJump.key;
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({
          behavior: getScrollBehavior('smooth'),
          block: 'center',
        });
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [glossaryExpanded, activeJump?.termKey, activeJump?.key]);

  useEffect(() => {
    if (!glossaryExpanded) {
      setShowAllPreviewChips(false);
    }
  }, [glossaryExpanded]);

  const handlePreviewChipClick = (termKey: string) => {
    localJumpNonceRef.current += 1;
    const nextKey = `chip:${localJumpNonceRef.current}:${termKey}`;
    setGlossaryExpanded(true);
    setHighlightedTermKey(termKey);
    setActiveJump({ termKey, key: nextKey });
  };

  const canAuthorGlossary = isAuthorMode && Boolean(onUpdateDoc);
  const glossaryEntries = doc.glossary ?? [];

  if (glossaryEntries.length === 0 && !canAuthorGlossary) {
    return null;
  }

  const resolveFileIdForAnchor = (anchor?: CodeAnchor): string | undefined => {
    if (!anchor) return undefined;
    if (anchor.fileId && doc.files.some((f) => f.id === anchor.fileId)) {
      return anchor.fileId;
    }
    if (anchor.filePath) {
      const lower = anchor.filePath.toLowerCase();
      const targetBase = (shortName(anchor.filePath) || anchor.filePath).toLowerCase();
      const match = doc.files.find(
        (f) =>
          f.path.toLowerCase() === lower ||
          f.path.toLowerCase().endsWith(lower) ||
          (shortName(f.path) || f.path).toLowerCase() === targetBase
      );
      if (match) return match.id;
    }
    return anchor.fileId;
  };

  const canJumpToGlossaryAnchor = (anchor?: CodeAnchor): boolean => {
    if (!anchor) return false;
    if (onJumpToAnchor) return true;
    const resolvedFileId = resolveFileIdForAnchor(anchor);
    return Boolean(resolvedFileId && (onOpenFile || onJumpToFile));
  };

  const handleJumpToGlossaryAnchor = (anchor: CodeAnchor) => {
    if (onJumpToAnchor) {
      onJumpToAnchor(anchor);
      return;
    }
    const resolvedFileId = resolveFileIdForAnchor(anchor);
    if (!resolvedFileId) return;
    if (onOpenFile) {
      onOpenFile(resolvedFileId, anchor.startLine);
    } else if (onJumpToFile) {
      onJumpToFile(resolvedFileId);
    }
  };

  const openAddGlossaryTerm = () => {
    setGlossaryExpanded(true);
    setGlossaryError(null);
    setGlossaryDraft({ ...EMPTY_GLOSSARY_DRAFT });
  };

  const openEditGlossaryTerm = (entry: GlossaryTerm, index: number) => {
    setGlossaryExpanded(true);
    setGlossaryError(null);
    const resolvedFileId = resolveFileIdForAnchor(entry.anchor) ?? '';
    setGlossaryDraft({
      mode: 'edit',
      editIndex: index,
      id: entry.id,
      term: entry.term,
      aliasesRaw: (entry.aliases ?? []).join(', '),
      category: entry.category ?? '',
      definition: entry.definition,
      conceptId: entry.conceptId ?? '',
      anchorFileId: resolvedFileId,
      anchorStartLine:
        entry.anchor?.startLine !== undefined ? String(entry.anchor.startLine) : '',
      anchorEndLine: entry.anchor?.endLine !== undefined ? String(entry.anchor.endLine) : '',
    });
  };

  const getFileLineBounds = (fileId: string): { minLine: number; maxLine: number } => {
    const file = doc.files.find((f) => f.id === fileId);
    if (!file || file.lines.length === 0) {
      return { minLine: 1, maxLine: 0 };
    }
    let foundMin = Number.POSITIVE_INFINITY;
    let foundMax = 0;
    for (const line of file.lines) {
      if (Number.isInteger(line.lineNumber) && line.lineNumber >= 1) {
        if (line.lineNumber < foundMin) foundMin = line.lineNumber;
        if (line.lineNumber > foundMax) foundMax = line.lineNumber;
      }
    }
    return {
      minLine: Number.isFinite(foundMin) ? foundMin : 1,
      maxLine: foundMax,
    };
  };

  const handleSaveGlossaryDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateDoc || !glossaryDraft) return;
    const term = glossaryDraft.term.trim();
    const definition = glossaryDraft.definition.trim();
    if (!term || !definition) {
      setGlossaryError('Both term and definition are required.');
      return;
    }

    const normalizedTerm = term.toLowerCase();
    const duplicateIndex = glossaryEntries.findIndex(
      (entry, i) =>
        i !== glossaryDraft.editIndex && entry.term.trim().toLowerCase() === normalizedTerm
    );
    if (duplicateIndex !== -1) {
      setGlossaryError(
        `A glossary term named "${glossaryEntries[duplicateIndex].term}" already exists.`
      );
      return;
    }
    setGlossaryError(null);

    const aliases = glossaryDraft.aliasesRaw
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    const category = glossaryDraft.category.trim() || undefined;
    const conceptId = glossaryDraft.conceptId.trim() || undefined;

    let anchor: CodeAnchor | undefined;
    if (glossaryDraft.anchorFileId) {
      const file = doc.files.find((f) => f.id === glossaryDraft.anchorFileId);
      if (file) {
        const { minLine, maxLine } = getFileLineBounds(file.id);
        const clampLine = (n: number): number =>
          maxLine > 0 ? Math.min(maxLine, Math.max(minLine, n)) : Math.max(1, n);

        const rawStart = glossaryDraft.anchorStartLine.trim();
        const parsedStart = rawStart ? Number.parseInt(rawStart, 10) : Number.NaN;
        const startLine = Number.isFinite(parsedStart) ? clampLine(parsedStart) : undefined;

        const rawEnd = glossaryDraft.anchorEndLine.trim();
        const parsedEnd = rawEnd ? Number.parseInt(rawEnd, 10) : Number.NaN;
        let endLine = Number.isFinite(parsedEnd) ? clampLine(parsedEnd) : undefined;
        if (startLine !== undefined && endLine !== undefined && endLine < startLine) {
          endLine = startLine;
        }
        anchor = {
          fileId: file.id,
          filePath: file.path,
          ...(startLine !== undefined ? { startLine } : {}),
          ...(endLine !== undefined ? { endLine } : {}),
          label: buildGlossaryAnchorLabel(file.path, startLine, endLine),
        };
      }
    }

    const nextEntry: GlossaryTerm = {
      id: glossaryDraft.id || createUniqueId('term'),
      term,
      ...(aliases.length > 0 ? { aliases } : {}),
      definition,
      ...(category ? { category } : {}),
      ...(conceptId ? { conceptId } : {}),
      ...(anchor ? { anchor } : {}),
      origin: 'authored',
    };

    onUpdateDoc((prev) => {
      const existing = prev.glossary ?? [];
      if (glossaryDraft.mode === 'edit' && glossaryDraft.editIndex !== null) {
        const next = existing.map((item, i) => (i === glossaryDraft.editIndex ? nextEntry : item));
        return { ...prev, glossary: next };
      }
      return { ...prev, glossary: [...existing, nextEntry] };
    });

    setGlossaryDraft(null);
    setGlossaryError(null);
  };

  const handleDeleteGlossaryTerm = (index: number, deletedEntry: GlossaryTerm) => {
    if (!onUpdateDoc) return;
    onUpdateDoc((prev) => {
      const next = (prev.glossary ?? []).filter((_, i) => i !== index);
      return { ...prev, glossary: next };
    });
    if (glossaryDraft?.mode === 'edit' && glossaryDraft.editIndex === index) {
      setGlossaryDraft(null);
      setGlossaryError(null);
    }
    onShowToast?.(`Deleted glossary term "${deletedEntry.term}"`, 'info', {
      action: {
        label: 'Undo',
        onClick: () => {
          onUpdateDoc((prev) => {
            const existing = prev.glossary ?? [];
            if (deletedEntry.id && existing.some((g) => g.id === deletedEntry.id)) {
              return prev;
            }
            const next = [...existing];
            next.splice(Math.min(Math.max(0, index), next.length), 0, deletedEntry);
            return { ...prev, glossary: next };
          });
        },
      },
    });
  };

  const isUnboxed = variant === 'unboxed';

  return (
    <div
      className={
        isUnboxed
          ? 'space-y-3'
          : 'border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-4 sm:px-6 py-3 space-y-3'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0">
          <button
            type="button"
            aria-expanded={glossaryExpanded}
            aria-controls={glossaryPanelId}
            onClick={() => setGlossaryExpanded((prev) => !prev)}
            className="cc-touch-pill inline-flex min-h-8 items-center gap-2 text-sm font-semibold text-[var(--cc-text-primary)] hover:text-[var(--cc-accent)] transition-colors"
          >
            <BookOpen className="w-4 h-4 text-[var(--cc-accent)] shrink-0" />
            <span>Domain Glossary</span>
            <span className="font-mono text-[11px] font-medium px-2 py-0.5 rounded-full border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] tabular-nums">
              {glossaryEntries.length} {glossaryEntries.length === 1 ? 'term' : 'terms'}
            </span>
            {glossaryExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
            )}
          </button>
        </h2>

        {canAuthorGlossary && (
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={openAddGlossaryTerm}
              className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
            >
              <Plus className="w-3 h-3" />
              Add Term
            </button>
          </div>
        )}
      </div>

      <div
        id={glossaryPanelId}
        hidden={!glossaryExpanded}
        className={glossaryExpanded ? 'space-y-3 pt-0.5' : undefined}
      >
        {glossaryExpanded && (
          <>
          {glossaryEntries.length > 0 && (
            <div
              aria-label="Quick-jump glossary terms"
              className="flex flex-wrap items-center gap-1.5 min-w-0"
            >
              {(showAllPreviewChips ? glossaryEntries : glossaryEntries.slice(0, 4)).map(
                (entry, gIdx) => {
                  const termKey = entry.id ?? entry.term;
                  return (
                    <button
                      key={entry.id || `${entry.term}-${gIdx}`}
                      type="button"
                      onClick={() => handlePreviewChipClick(termKey)}
                      className="cc-touch-pill min-h-7 inline-flex items-center px-2 py-0.5 rounded-full border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-elevated)]/70 text-[11px] font-mono text-[var(--cc-text-secondary)] hover:border-[var(--cc-accent-border)] hover:text-[var(--cc-accent)] transition-colors max-w-[11rem]"
                    >
                      <span className="truncate">{entry.term}</span>
                    </button>
                  );
                }
              )}
              {!showAllPreviewChips && glossaryEntries.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllPreviewChips(true)}
                  className="cc-touch-pill min-h-7 inline-flex items-center px-2 text-[11px] text-[var(--cc-accent)] hover:underline"
                >
                  +{glossaryEntries.length - 4} more
                </button>
              )}
            </div>
          )}
          {canAuthorGlossary && glossaryDraft && (
            <form
              onSubmit={handleSaveGlossaryDraft}
              className="rounded-lg border border-[var(--cc-accent-border)] bg-[var(--cc-bg-surface)] p-3.5 space-y-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--cc-accent)]">
                  {glossaryDraft.mode === 'edit' ? 'Edit Glossary Term' : 'Add Glossary Term'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setGlossaryDraft(null);
                    setGlossaryError(null);
                  }}
                  aria-label="Cancel glossary term form"
                  className="cc-touch-target min-w-6 min-h-6 inline-flex items-center justify-center rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {glossaryError && (
                <div
                  role="alert"
                  className="flex items-start gap-1.5 rounded-lg border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] px-2.5 py-1.5 text-[11px] text-[var(--cc-danger)]"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{glossaryError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  aria-label="Glossary term"
                  value={glossaryDraft.term}
                  onChange={(e) => {
                    if (glossaryError) setGlossaryError(null);
                    setGlossaryDraft((prev) =>
                      prev ? { ...prev, term: e.target.value } : prev
                    );
                  }}
                  placeholder="Term (e.g. Idempotency Key)"
                  className="cc-input px-2.5 py-1.5 text-xs font-mono"
                />
                <input
                  type="text"
                  aria-label="Glossary aliases"
                  value={glossaryDraft.aliasesRaw}
                  onChange={(e) =>
                    setGlossaryDraft((prev) =>
                      prev ? { ...prev, aliasesRaw: e.target.value } : prev
                    )
                  }
                  placeholder="Aliases (comma-separated)"
                  className="cc-input px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  aria-label="Glossary category"
                  value={glossaryDraft.category}
                  onChange={(e) =>
                    setGlossaryDraft((prev) =>
                      prev ? { ...prev, category: e.target.value } : prev
                    )
                  }
                  placeholder="Category (optional)"
                  className="cc-input px-2.5 py-1.5 text-xs"
                />
              </div>

              <textarea
                rows={2}
                required
                aria-label="Glossary definition"
                value={glossaryDraft.definition}
                onChange={(e) =>
                  setGlossaryDraft((prev) =>
                    prev ? { ...prev, definition: e.target.value } : prev
                  )
                }
                placeholder="Concise, domain-grounded definition for reviewers…"
                className="cc-input w-full px-2.5 py-1.5 text-xs"
              />

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <select
                  aria-label="Linked concept"
                  value={glossaryDraft.conceptId}
                  onChange={(e) =>
                    setGlossaryDraft((prev) =>
                      prev ? { ...prev, conceptId: e.target.value } : prev
                    )
                  }
                  className="cc-input px-2 py-1.5 text-xs"
                >
                  <option value="">No linked concept</option>
                  {doc.concepts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Glossary anchor file"
                  value={glossaryDraft.anchorFileId}
                  onChange={(e) =>
                    setGlossaryDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            anchorFileId: e.target.value,
                            ...(e.target.value
                              ? {}
                              : { anchorStartLine: '', anchorEndLine: '' }),
                          }
                        : prev
                    )
                  }
                  className="cc-input px-2 py-1.5 text-xs font-mono"
                >
                  <option value="">No code anchor</option>
                  {doc.files.map((f) => (
                    <option key={f.id} value={f.id}>
                      {shortName(f.path) || f.path}
                    </option>
                  ))}
                </select>

                <input
                  type="number"
                  min={1}
                  aria-label="Glossary anchor start line"
                  disabled={!glossaryDraft.anchorFileId}
                  value={glossaryDraft.anchorStartLine}
                  onChange={(e) =>
                    setGlossaryDraft((prev) =>
                      prev ? { ...prev, anchorStartLine: e.target.value } : prev
                    )
                  }
                  placeholder="Start L"
                  className="cc-input px-2 py-1.5 text-xs font-mono disabled:opacity-45"
                />

                <input
                  type="number"
                  min={1}
                  aria-label="Glossary anchor end line"
                  disabled={!glossaryDraft.anchorFileId}
                  value={glossaryDraft.anchorEndLine}
                  onChange={(e) =>
                    setGlossaryDraft((prev) =>
                      prev ? { ...prev, anchorEndLine: e.target.value } : prev
                    )
                  }
                  placeholder="End L"
                  className="cc-input px-2 py-1.5 text-xs font-mono disabled:opacity-45"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setGlossaryDraft(null);
                    setGlossaryError(null);
                  }}
                  className="cc-btn-ghost cc-touch-pill px-2.5 py-1 text-xs"
                >
                  Cancel
                </button>
                <button type="submit" className="cc-btn-primary cc-touch-pill px-3 py-1 text-xs">
                  {glossaryDraft.mode === 'edit' ? 'Save Term' : 'Add Term'}
                </button>
              </div>
            </form>
          )}

          {glossaryEntries.length === 0 ? (
            <p className="text-xs text-[var(--cc-text-muted)]">
              No domain glossary terms yet. Click{' '}
              <strong className="text-[var(--cc-text-secondary)]">Add Term</strong> to define domain
              acronyms, types, or symbols so reviewers get inline popovers throughout the briefing.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
              {glossaryEntries.map((entry, gIdx) => {
                const termKey = entry.id ?? entry.term;
                const isHighlighted = highlightedTermKey === termKey;
                return (
                <div
                  key={entry.id || `${entry.term}-${gIdx}`}
                  data-glossary-term={termKey}
                  ref={(node) => {
                    if (node) {
                      termCardRefs.current.set(termKey, node);
                    } else {
                      termCardRefs.current.delete(termKey);
                    }
                  }}
                  className={cn(
                    'border-b border-[var(--cc-border-subtle)] py-3 px-2 -mx-2 rounded-md space-y-1.5 transition-all',
                    isHighlighted &&
                      'ring-2 ring-[var(--cc-glossary-highlight-ring)] bg-[var(--cc-glossary-highlight-bg)]'
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="font-mono text-xs font-semibold text-[var(--cc-text-primary)]">
                        {entry.term}
                      </span>
                      {entry.category && (
                        <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)]">
                          {entry.category}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {entry.conceptId && (
                        <button
                          type="button"
                          onClick={() => onOpenConcepts(entry.conceptId)}
                          className="cc-touch-pill inline-flex min-h-7 items-center gap-0.5 px-1.5 text-[11px] font-medium text-[var(--cc-accent)] hover:underline shrink-0"
                        >
                          Concept
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                      {entry.anchor && canJumpToGlossaryAnchor(entry.anchor) && (
                        <button
                          type="button"
                          onClick={() => handleJumpToGlossaryAnchor(entry.anchor!)}
                          className="cc-touch-pill inline-flex min-h-7 items-center gap-0.5 px-1.5 text-[11px] font-medium text-[var(--cc-signal)] hover:underline shrink-0"
                        >
                          <Code2 className="w-3 h-3 shrink-0" />
                          Jump to Code
                          <ArrowUpRight className="w-3 h-3 shrink-0" />
                        </button>
                      )}
                      {canAuthorGlossary && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditGlossaryTerm(entry, gIdx)}
                            aria-label={`Edit glossary term ${entry.term}`}
                            className="cc-touch-target min-w-6 min-h-6 inline-flex items-center justify-center rounded border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)] transition-colors"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteGlossary({ entry, index: gIdx })}
                            aria-label={`Delete glossary term ${entry.term}`}
                            className="cc-touch-target min-w-6 min-h-6 inline-flex items-center justify-center rounded border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:border-[var(--cc-danger-border)] transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
                    {entry.definition}
                  </p>
                  {entry.aliases && entry.aliases.length > 0 && (
                    <div className="text-[10px] font-mono text-[var(--cc-text-muted)]">
                      Also: {entry.aliases.join(', ')}
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={pendingDeleteGlossary !== null}
        title="Delete Glossary Term"
        description={
          pendingDeleteGlossary
            ? `Remove "${pendingDeleteGlossary.entry.term}" from the domain glossary? Inline glossary popovers for this term will also be removed.`
            : ''
        }
        confirmLabel="Delete Term"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          if (pendingDeleteGlossary) {
            handleDeleteGlossaryTerm(pendingDeleteGlossary.index, pendingDeleteGlossary.entry);
          }
          setPendingDeleteGlossary(null);
        }}
        onCancel={() => setPendingDeleteGlossary(null)}
      />
    </div>
  );
}
