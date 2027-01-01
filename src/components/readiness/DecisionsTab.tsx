import { useEffect, useId, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Pencil,
  Plus,
  Scale,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { ClarityDocument, DecisionAlternative, DesignDecision } from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import { renderInlineMarkdown } from '@/lib/markdown';
import { useReadingDepth } from '@/lib/readingDepth';
import { ConfirmDialog } from './ConfirmDialog';
import type { ReadinessShowToastFn } from './types';

export interface DecisionsTabProps {
  doc: ClarityDocument;
  isAuthorMode: boolean;
  onUpdateDoc: (updater: (prev: ClarityDocument) => ClarityDocument) => void;
  onShowToast?: ReadinessShowToastFn;
  onUndo?: () => void;
}

function splitCsvOrLines(raw: string): string[] {
  return raw
    .split(/\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function DecisionsTab({
  doc,
  isAuthorMode,
  onUpdateDoc,
  onShowToast,
  onUndo,
}: DecisionsTabProps) {
  const fieldPrefix = useId();
  const [readingDepth] = useReadingDepth();
  const [showAddDecision, setShowAddDecision] = useState(false);
  const [showNewDecisionAlt, setShowNewDecisionAlt] = useState(false);
  const [newDecTitle, setNewDecTitle] = useState('');
  const [newDecContext, setNewDecContext] = useState('');
  const [newDecChosen, setNewDecChosen] = useState('');
  const [newDecRationale, setNewDecRationale] = useState('');
  const [addErrors, setAddErrors] = useState<{
    title?: string;
    chosenApproach?: string;
  }>({});
  const newDecTitleInputRef = useRef<HTMLInputElement | null>(null);
  const newDecChosenInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [newAltName, setNewAltName] = useState('');
  const [newAltSummary, setNewAltSummary] = useState('');
  const [newAltPros, setNewAltPros] = useState('');
  const [newAltCons, setNewAltCons] = useState('');
  const [newAltRejected, setNewAltRejected] = useState('');

  const [editingDecId, setEditingDecId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    title: string;
    context: string;
    chosenApproach: string;
    rationale: string;
  } | null>(null);
  const [editErrors, setEditErrors] = useState<{
    title?: string;
    chosenApproach?: string;
  }>({});
  const editTitleInputRef = useRef<HTMLInputElement | null>(null);
  const editChosenInputRef = useRef<HTMLInputElement | null>(null);
  const [addingAltForDecId, setAddingAltForDecId] = useState<string | null>(null);
  const [pendingDeleteDecision, setPendingDeleteDecision] = useState<{
    decision: DesignDecision;
    index: number;
  } | null>(null);
  const [pendingDeleteAlternative, setPendingDeleteAlternative] = useState<{
    decisionId: string;
    decisionTitle: string;
    alternative: DecisionAlternative;
    altIndex: number;
  } | null>(null);
  const [extraAltName, setExtraAltName] = useState('');
  const [extraAltSummary, setExtraAltSummary] = useState('');
  const [extraAltPros, setExtraAltPros] = useState('');
  const [extraAltCons, setExtraAltCons] = useState('');
  const [extraAltRejected, setExtraAltRejected] = useState('');
  const [extraAltError, setExtraAltError] = useState<string | null>(null);
  const extraAltNameRef = useRef<HTMLInputElement | null>(null);

  const decisions = doc.decisions ?? [];
  const firstDecisionId = decisions[0]?.id ?? null;

  const [manualDecisionOverrides, setManualDecisionOverrides] = useState<
    Record<string, boolean>
  >({});

  useEffect(() => {
    setManualDecisionOverrides({});
    setEditingDecId(null);
    setEditDraft(null);
    setEditErrors({});
    setAddErrors({});
    setExtraAltError(null);
    setPendingDeleteDecision(null);
    setPendingDeleteAlternative(null);
  }, [doc.id]);

  useEffect(() => {
    if (!isAuthorMode) {
      setShowAddDecision(false);
      setShowNewDecisionAlt(false);
      setAddErrors({});
      setEditingDecId(null);
      setEditDraft(null);
      setEditErrors({});
      setAddingAltForDecId(null);
      setPendingDeleteDecision(null);
      setPendingDeleteAlternative(null);
    }
  }, [isAuthorMode]);

  useEffect(() => {
    if (editingDecId) {
      editTitleInputRef.current?.focus();
    }
  }, [editingDecId]);

  const resetNewDecisionAlt = () => {
    setShowNewDecisionAlt(false);
    setNewAltName('');
    setNewAltSummary('');
    setNewAltPros('');
    setNewAltCons('');
    setNewAltRejected('');
  };

  const isDecisionExpanded = (id: string): boolean => {
    if (Object.prototype.hasOwnProperty.call(manualDecisionOverrides, id)) {
      return manualDecisionOverrides[id];
    }
    return readingDepth !== 'skim' && id === firstDecisionId;
  };

  const allExpanded =
    decisions.length > 0 && decisions.every((d) => isDecisionExpanded(d.id));

  const handleToggleAll = () => {
    if (allExpanded) {
      const next: Record<string, boolean> = {};
      for (const d of decisions) next[d.id] = false;
      setManualDecisionOverrides(next);
    } else {
      const next: Record<string, boolean> = {};
      for (const d of decisions) next[d.id] = true;
      setManualDecisionOverrides(next);
    }
  };

  const handleToggleDecision = (id: string) => {
    setManualDecisionOverrides((prev) => {
      const current = Object.prototype.hasOwnProperty.call(prev, id)
        ? prev[id]
        : readingDepth !== 'skim' && id === firstDecisionId;
      return { ...prev, [id]: !current };
    });
  };

  const closeAddDecision = () => {
    resetNewDecisionAlt();
    setAddErrors({});
    setShowAddDecision(false);
  };

  const handleAddDecision = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = newDecTitle.trim();
    const trimmedChosen = newDecChosen.trim();
    const nextErrors: { title?: string; chosenApproach?: string } = {};

    if (!trimmedTitle) {
      nextErrors.title = 'Decision title is required.';
    }
    if (!trimmedChosen) {
      nextErrors.chosenApproach = 'Chosen approach is required.';
    }

    if (nextErrors.title || nextErrors.chosenApproach) {
      setAddErrors(nextErrors);
      if (nextErrors.title) {
        newDecTitleInputRef.current?.focus();
      } else {
        newDecChosenInputRef.current?.focus();
      }
      return;
    }

    const alternatives =
      showNewDecisionAlt && newAltName.trim()
        ? [
            {
              name: newAltName.trim(),
              summary: newAltSummary.trim() || 'Alternative approach considered.',
              pros: splitCsvOrLines(newAltPros),
              cons: splitCsvOrLines(newAltCons),
              rejectedBecause: newAltRejected.trim() || 'Inferior tradeoffs for this change.',
            },
          ]
        : [];

    const decision: DesignDecision = {
      id: createUniqueId('dec'),
      title: trimmedTitle,
      context: newDecContext.trim() || 'Design constraint discovered during implementation.',
      chosenApproach: trimmedChosen,
      rationale: newDecRationale.trim() || 'Best balance of correctness, clarity, and maintainability.',
      alternatives,
    };

    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      decisions: [...(prev.decisions ?? []), decision],
    }));

    setManualDecisionOverrides((prev) => ({ ...prev, [decision.id]: true }));

    setNewDecTitle('');
    setNewDecContext('');
    setNewDecChosen('');
    setNewDecRationale('');
    setAddErrors({});
    resetNewDecisionAlt();
    setShowAddDecision(false);
  };

  const handlePatchDecision = (id: string, patch: Partial<DesignDecision>) => {
    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      decisions: (prev.decisions ?? []).map((d) => (d.id === id ? { ...d, ...patch } : d)),
    }));
  };

  const openInlineEdit = (dec: DesignDecision) => {
    setManualDecisionOverrides((prev) => ({ ...prev, [dec.id]: true }));
    setEditingDecId(dec.id);
    setEditDraft({
      title: dec.title,
      context: dec.context,
      chosenApproach: dec.chosenApproach,
      rationale: dec.rationale,
    });
    setEditErrors({});
  };

  const cancelInlineEdit = () => {
    setEditingDecId(null);
    setEditDraft(null);
    setEditErrors({});
  };

  const handleEditDraftChange = (
    dec: DesignDecision,
    field: 'title' | 'context' | 'chosenApproach' | 'rationale',
    nextValue: string
  ) => {
    setEditDraft((prev) => ({
      title: prev?.title ?? dec.title,
      context: prev?.context ?? dec.context,
      chosenApproach: prev?.chosenApproach ?? dec.chosenApproach,
      rationale: prev?.rationale ?? dec.rationale,
      [field]: nextValue,
    }));
    if ((field === 'title' || field === 'chosenApproach') && nextValue.trim().length > 0) {
      setEditErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
    }
  };

  const handleSaveInlineEdit = (e: React.FormEvent, dec: DesignDecision) => {
    e.preventDefault();
    const draft = editDraft ?? {
      title: dec.title,
      context: dec.context,
      chosenApproach: dec.chosenApproach,
      rationale: dec.rationale,
    };
    const trimmedTitle = draft.title.trim();
    const trimmedChosen = draft.chosenApproach.trim();
    const nextErrors: { title?: string; chosenApproach?: string } = {};

    if (!trimmedTitle) {
      nextErrors.title = 'Decision title is required.';
    }
    if (!trimmedChosen) {
      nextErrors.chosenApproach = 'Chosen approach is required.';
    }

    if (nextErrors.title || nextErrors.chosenApproach) {
      setEditErrors(nextErrors);
      if (nextErrors.title) {
        editTitleInputRef.current?.focus();
      } else {
        editChosenInputRef.current?.focus();
      }
      return;
    }

    handlePatchDecision(dec.id, {
      title: trimmedTitle,
      context: draft.context.trim(),
      chosenApproach: trimmedChosen,
      rationale: draft.rationale.trim(),
    });
    cancelInlineEdit();
  };

  const handleDeleteDecision = (id: string) => {
    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      decisions: (prev.decisions ?? []).filter((d) => d.id !== id),
    }));
  };

  const handleAddAlternativeToDecision = (decId: string) => {
    if (!extraAltName.trim()) {
      setExtraAltError('Alternative name is required.');
      extraAltNameRef.current?.focus();
      return;
    }
    const alt: DecisionAlternative = {
      name: extraAltName.trim(),
      summary: extraAltSummary.trim() || 'Alternative considered.',
      pros: splitCsvOrLines(extraAltPros),
      cons: splitCsvOrLines(extraAltCons),
      rejectedBecause: extraAltRejected.trim() || 'Inferior tradeoff for this change.',
    };
    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      decisions: (prev.decisions ?? []).map((d) =>
        d.id === decId ? { ...d, alternatives: [...d.alternatives, alt] } : d
      ),
    }));
    setExtraAltName('');
    setExtraAltSummary('');
    setExtraAltPros('');
    setExtraAltCons('');
    setExtraAltRejected('');
    setExtraAltError(null);
    setAddingAltForDecId(null);
    setManualDecisionOverrides((prev) => ({ ...prev, [decId]: true }));
  };

  const handleDeleteAlternative = (decId: string, altIdx: number) => {
    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      decisions: (prev.decisions ?? []).map((d) =>
        d.id === decId
          ? { ...d, alternatives: d.alternatives.filter((_, idx) => idx !== altIdx) }
          : d
      ),
    }));
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-2">
            <Scale className="w-4 h-4 text-[var(--cc-accent)]" />
            Design Decisions &amp; Alternatives
          </h2>
          <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
            Why this approach was chosen and why competing designs were rejected.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {decisions.length > 0 && (
            <button
              type="button"
              onClick={handleToggleAll}
              className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
            >
              {allExpanded ? (
                <>
                  <ChevronsDownUp className="w-3.5 h-3.5" />
                  Collapse All
                </>
              ) : (
                <>
                  <ChevronsUpDown className="w-3.5 h-3.5" />
                  Expand All
                </>
              )}
            </button>
          )}
          {isAuthorMode && (
            <button
              type="button"
              onClick={() => {
                setAddErrors({});
                setShowAddDecision((v) => {
                  if (v) resetNewDecisionAlt();
                  return !v;
                });
              }}
              className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Decision
            </button>
          )}
        </div>
      </div>

      {isAuthorMode && showAddDecision && (
        <form
          noValidate
          onSubmit={handleAddDecision}
          className="rounded-xl border border-[var(--cc-accent-border)] bg-[var(--cc-bg-surface)] p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-[var(--cc-accent)]">
            Record New Design Decision
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="md:col-span-2">
              <label
                htmlFor={`${fieldPrefix}-title`}
                className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
              >
                Decision Title *
              </label>
              <input
                ref={newDecTitleInputRef}
                id={`${fieldPrefix}-title`}
                type="text"
                aria-required="true"
                aria-invalid={Boolean(addErrors.title)}
                aria-describedby={addErrors.title ? `${fieldPrefix}-title-error` : undefined}
                value={newDecTitle}
                onChange={(e) => {
                  setNewDecTitle(e.target.value);
                  if (addErrors.title && e.target.value.trim().length > 0) {
                    setAddErrors((prev) => ({ ...prev, title: undefined }));
                  }
                }}
                placeholder="e.g. Optimistic UI updates vs. waiting for server confirmation"
                className="cc-input w-full px-3 py-1.5 text-xs"
              />
              {addErrors.title && (
                <p
                  id={`${fieldPrefix}-title-error`}
                  role="alert"
                  className="mt-1 text-[11px] text-[var(--cc-danger)]"
                >
                  {addErrors.title}
                </p>
              )}
            </div>
            <div className="md:col-span-2">
              <label
                htmlFor={`${fieldPrefix}-context`}
                className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
              >
                Context
              </label>
              <textarea
                id={`${fieldPrefix}-context`}
                rows={2}
                value={newDecContext}
                onChange={(e) => setNewDecContext(e.target.value)}
                placeholder="What problem or constraint drove this decision?"
                className="cc-input w-full px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label
                htmlFor={`${fieldPrefix}-chosen`}
                className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
              >
                Chosen Approach *
              </label>
              <textarea
                ref={newDecChosenInputRef}
                id={`${fieldPrefix}-chosen`}
                rows={2}
                aria-required="true"
                aria-invalid={Boolean(addErrors.chosenApproach)}
                aria-describedby={
                  addErrors.chosenApproach ? `${fieldPrefix}-chosen-error` : undefined
                }
                value={newDecChosen}
                onChange={(e) => {
                  setNewDecChosen(e.target.value);
                  if (addErrors.chosenApproach && e.target.value.trim().length > 0) {
                    setAddErrors((prev) => ({ ...prev, chosenApproach: undefined }));
                  }
                }}
                placeholder="Describe the chosen design…"
                className="cc-input w-full px-3 py-1.5 text-xs"
              />
              {addErrors.chosenApproach && (
                <p
                  id={`${fieldPrefix}-chosen-error`}
                  role="alert"
                  className="mt-1 text-[11px] text-[var(--cc-danger)]"
                >
                  {addErrors.chosenApproach}
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor={`${fieldPrefix}-rationale`}
                className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
              >
                Rationale
              </label>
              <textarea
                id={`${fieldPrefix}-rationale`}
                rows={2}
                value={newDecRationale}
                onChange={(e) => setNewDecRationale(e.target.value)}
                placeholder="Why does this win on tradeoffs?"
                className="cc-input w-full px-3 py-1.5 text-xs"
              />
            </div>
          </div>

          {showNewDecisionAlt ? (
            <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-semibold text-[var(--cc-text-secondary)]">
                  Rejected Alternative (optional)
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowNewDecisionAlt(false)}
                    className="cc-btn-ghost cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]"
                  >
                    Hide
                  </button>
                  <button
                    type="button"
                    onClick={resetNewDecisionAlt}
                    className="cc-btn-ghost cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)]"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    Remove Alternative
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  aria-label="Rejected alternative name"
                  value={newAltName}
                  onChange={(e) => setNewAltName(e.target.value)}
                  placeholder="Alternative name"
                  className="cc-input px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  aria-label="Rejected alternative summary"
                  value={newAltSummary}
                  onChange={(e) => setNewAltSummary(e.target.value)}
                  placeholder="Short summary"
                  className="cc-input px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  aria-label="Rejected alternative pros (comma-separated)"
                  value={newAltPros}
                  onChange={(e) => setNewAltPros(e.target.value)}
                  placeholder="Pros (comma-separated)"
                  className="cc-input px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  aria-label="Rejected alternative cons (comma-separated)"
                  value={newAltCons}
                  onChange={(e) => setNewAltCons(e.target.value)}
                  placeholder="Cons (comma-separated)"
                  className="cc-input px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  aria-label="Reason alternative was rejected"
                  value={newAltRejected}
                  onChange={(e) => setNewAltRejected(e.target.value)}
                  placeholder="Rejected because…"
                  className="cc-input md:col-span-2 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          ) : (
            <div>
              <button
                type="button"
                aria-expanded={false}
                onClick={() => setShowNewDecisionAlt(true)}
                className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 text-xs"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Rejected Alternative (optional)
              </button>
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={closeAddDecision}
              className="cc-btn-secondary px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
            <button type="submit" className="cc-btn-primary cc-touch-pill px-3.5 py-1.5 text-xs">
              Save Decision
            </button>
          </div>
        </form>
      )}

      {decisions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-8 text-center space-y-3">
          <p className="text-xs text-[var(--cc-text-muted)]">
            {isAuthorMode
              ? 'No design decisions recorded yet. Document key tradeoffs and rejected alternatives for reviewers.'
              : 'No design decisions documented for this change yet.'}
          </p>
          {isAuthorMode && (
            <div className="flex items-center justify-center">
              <button
                type="button"
                onClick={() => {
                  setAddErrors({});
                  setShowAddDecision(true);
                }}
                className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Decision
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {decisions.map((dec, idx) => {
            const isExpanded = isDecisionExpanded(dec.id);
            const decisionPanelId = `${fieldPrefix}-decision-${dec.id}`;
            return (
              <article
                key={dec.id}
                className={`rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] ${
                  isExpanded ? 'p-4 sm:p-5 space-y-4' : 'px-4 py-3'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={decisionPanelId}
                    onClick={() => handleToggleDecision(dec.id)}
                    className="flex-1 min-w-[220px] text-left group space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-focus-ring)] rounded-lg -m-1 p-1"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
                      )}
                      <span className="px-2 py-0.5 rounded-md bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[10px] font-mono font-semibold text-[var(--cc-accent)]">
                        #{idx + 1}
                      </span>
                      <h3 className="text-sm font-semibold text-[var(--cc-text-primary)] group-hover:text-[var(--cc-accent)] transition-colors">
                        {dec.title}
                      </h3>
                      {dec.origin === 'auto-draft' && (
                        <span
                          title="Automatically drafted from diff analysis"
                          className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[10px] font-mono text-[var(--cc-text-muted)]"
                        >
                          Auto-draft
                        </span>
                      )}
                    </div>
                    {isExpanded ? (
                      <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed pl-6">
                        {renderInlineMarkdown(dec.context)}
                      </p>
                    ) : (
                      <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed pl-6 truncate">
                        <span className="text-[var(--cc-positive)] font-medium">Chosen:</span>{' '}
                        {dec.chosenApproach}
                        {dec.alternatives.length > 0
                          ? ` · ${dec.alternatives.length} rejected alternative${dec.alternatives.length === 1 ? '' : 's'}`
                          : ''}
                      </p>
                    )}
                  </button>
                  {isAuthorMode && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-expanded={editingDecId === dec.id}
                        onClick={() => {
                          if (editingDecId === dec.id) {
                            cancelInlineEdit();
                          } else {
                            openInlineEdit(dec);
                          }
                        }}
                        title="Edit decision"
                        aria-label="Edit decision"
                        className="cc-touch-target p-2 sm:p-1.5 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-signal)] hover:border-[var(--cc-signal-border)] transition-colors inline-flex items-center justify-center"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setManualDecisionOverrides((prev) => ({ ...prev, [dec.id]: true }));
                          setAddingAltForDecId((cur) => (cur === dec.id ? null : dec.id));
                        }}
                        title="Add rejected alternative"
                        className="cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[11px] text-[var(--cc-text-secondary)] hover:border-[var(--cc-accent-border)] hover:text-[var(--cc-accent)] transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        Alternative
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteDecision({ decision: dec, index: idx })}
                        title="Delete decision"
                        aria-label="Delete decision"
                        className="cc-touch-target p-2 sm:p-1.5 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:border-[var(--cc-danger-border)] transition-colors inline-flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div
                  id={decisionPanelId}
                  hidden={!isExpanded}
                  className={isExpanded ? 'space-y-4' : undefined}
                >
                  {isExpanded && (
                    <>
                    {editingDecId === dec.id && isAuthorMode && (() => {
                      const titleVal = editDraft?.title ?? dec.title;
                      const contextVal = editDraft?.context ?? dec.context;
                      const chosenVal = editDraft?.chosenApproach ?? dec.chosenApproach;
                      const rationaleVal = editDraft?.rationale ?? dec.rationale;
                      return (
                        <form
                          noValidate
                          onSubmit={(e) => handleSaveInlineEdit(e, dec)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              e.stopPropagation();
                              cancelInlineEdit();
                            }
                          }}
                          className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-bg-code)] p-3 space-y-2.5 text-xs"
                        >
                          <div>
                            <input
                              ref={editTitleInputRef}
                              type="text"
                              aria-label="Decision title"
                              aria-invalid={Boolean(editErrors.title)}
                              value={titleVal}
                              onChange={(e) => handleEditDraftChange(dec, 'title', e.target.value)}
                              placeholder="Decision title"
                              className="cc-input w-full px-2.5 py-1.5"
                            />
                            {editErrors.title && (
                              <p role="alert" className="mt-1 text-[11px] text-[var(--cc-danger)]">
                                {editErrors.title}
                              </p>
                            )}
                          </div>
                          <textarea
                            rows={2}
                            aria-label="Decision context"
                            value={contextVal}
                            onChange={(e) => handleEditDraftChange(dec, 'context', e.target.value)}
                            placeholder="Context"
                            className="cc-input w-full px-2.5 py-1.5"
                          />
                          <div>
                            <input
                              ref={editChosenInputRef}
                              type="text"
                              aria-label="Chosen approach"
                              aria-invalid={Boolean(editErrors.chosenApproach)}
                              value={chosenVal}
                              onChange={(e) =>
                                handleEditDraftChange(dec, 'chosenApproach', e.target.value)
                              }
                              placeholder="Chosen approach"
                              className="cc-input w-full px-2.5 py-1.5"
                            />
                            {editErrors.chosenApproach && (
                              <p role="alert" className="mt-1 text-[11px] text-[var(--cc-danger)]">
                                {editErrors.chosenApproach}
                              </p>
                            )}
                          </div>
                          <textarea
                            rows={2}
                            aria-label="Decision rationale"
                            value={rationaleVal}
                            onChange={(e) =>
                              handleEditDraftChange(dec, 'rationale', e.target.value)
                            }
                            placeholder="Rationale"
                            className="cc-input w-full px-2.5 py-1.5"
                          />
                          <div className="flex items-center justify-end gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={cancelInlineEdit}
                              className="cc-btn-ghost px-2.5 py-1 text-xs"
                            >
                              Cancel
                            </button>
                            <button type="submit" className="cc-btn-primary px-3 py-1 text-xs">
                              Save Changes
                            </button>
                          </div>
                        </form>
                      );
                    })()}

                    {addingAltForDecId === dec.id && isAuthorMode && (
                      <form
                        noValidate
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleAddAlternativeToDecision(dec.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            setAddingAltForDecId(null);
                            setExtraAltError(null);
                          }
                        }}
                        className="rounded-lg border border-[var(--cc-accent-border)] bg-[var(--cc-bg-code)] p-3 space-y-2 text-xs"
                      >
                        <div className="font-semibold text-[var(--cc-accent)]">
                          Add Rejected Alternative
                        </div>
                        <div className="space-y-1">
                          <input
                            ref={extraAltNameRef}
                            type="text"
                            aria-label="Rejected alternative name"
                            aria-required="true"
                            aria-invalid={extraAltError ? 'true' : undefined}
                            aria-describedby={extraAltError ? `extra-alt-err-${dec.id}` : undefined}
                            value={extraAltName}
                            onChange={(e) => {
                              const val = e.target.value;
                              setExtraAltName(val);
                              if (extraAltError && val.trim()) setExtraAltError(null);
                            }}
                            placeholder="Alternative name"
                            className="cc-input w-full px-2.5 py-1.5"
                          />
                          {extraAltError && (
                            <p
                              id={`extra-alt-err-${dec.id}`}
                              role="alert"
                              className="text-[11px] text-[var(--cc-danger)]"
                            >
                              {extraAltError}
                            </p>
                          )}
                        </div>
                        <input
                          type="text"
                          aria-label="Rejected alternative summary"
                          value={extraAltSummary}
                          onChange={(e) => setExtraAltSummary(e.target.value)}
                          placeholder="Summary"
                          className="cc-input w-full px-2.5 py-1.5"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            aria-label="Rejected alternative pros (comma-separated)"
                            value={extraAltPros}
                            onChange={(e) => setExtraAltPros(e.target.value)}
                            placeholder="Pros (comma-separated)"
                            className="cc-input px-2.5 py-1.5"
                          />
                          <input
                            type="text"
                            aria-label="Rejected alternative cons (comma-separated)"
                            value={extraAltCons}
                            onChange={(e) => setExtraAltCons(e.target.value)}
                            placeholder="Cons (comma-separated)"
                            className="cc-input px-2.5 py-1.5"
                          />
                        </div>
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                          <input
                            type="text"
                            aria-label="Reason alternative was rejected"
                            value={extraAltRejected}
                            onChange={(e) => setExtraAltRejected(e.target.value)}
                            placeholder="Rejected because..."
                            className="cc-input flex-1 min-w-[180px] px-2.5 py-1.5"
                          />
                          <button
                            type="submit"
                            className="cc-btn-primary cc-touch-pill px-3.5 py-1.5 text-xs"
                          >
                            Add
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Chosen Approach + Rationale */}
                    <div className="rounded-lg border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] p-3.5 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[var(--cc-positive)] font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Chosen Approach
                      </div>
                      <p className="text-xs text-[var(--cc-text-primary)] font-medium leading-relaxed">
                        {renderInlineMarkdown(dec.chosenApproach)}
                      </p>
                      <div className="text-xs text-[var(--cc-text-secondary)] leading-relaxed border-t border-[var(--cc-positive-border)] pt-2">
                        <span className="text-[var(--cc-positive)] font-semibold">Rationale: </span>
                        {renderInlineMarkdown(dec.rationale)}
                      </div>
                    </div>

                    {/* Rejected Alternatives (immediately visible on expand — no nested accordion) */}
                    {dec.alternatives.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--cc-text-secondary)] font-semibold">
                          Rejected Alternatives ({dec.alternatives.length})
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {dec.alternatives.map((alt, altIdx) => (
                            <div
                              key={`${alt.name}-${altIdx}`}
                              className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-3.5 flex flex-col justify-between gap-2.5"
                            >
                              <div className="space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <div className="text-xs font-semibold text-[var(--cc-text-primary)] flex items-center gap-1.5">
                                      <XCircle className="w-3.5 h-3.5 text-[var(--cc-danger)] shrink-0" />
                                      {alt.name}
                                    </div>
                                    <p className="text-[11px] text-[var(--cc-text-muted)] mt-0.5 leading-relaxed">
                                      {renderInlineMarkdown(alt.summary)}
                                    </p>
                                  </div>
                                  {isAuthorMode && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPendingDeleteAlternative({
                                          decisionId: dec.id,
                                          decisionTitle: dec.title,
                                          alternative: alt,
                                          altIndex: altIdx,
                                        })
                                      }
                                      aria-label={`Delete alternative ${alt.name}`}
                                      className="cc-touch-target p-1.5 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] transition-colors shrink-0 inline-flex items-center justify-center"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                                  <div className="space-y-1">
                                    <div className="text-[var(--cc-positive)] font-semibold">
                                      Pros
                                    </div>
                                    <ul className="space-y-0.5 text-[var(--cc-text-secondary)]">
                                      {alt.pros.map((pro, pIdx) => (
                                        <li key={pIdx} className="flex items-start gap-1">
                                          <span className="text-[var(--cc-positive)]">+</span>
                                          <span>{renderInlineMarkdown(pro)}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                  <div className="space-y-1">
                                    <div className="text-[var(--cc-danger)] font-semibold">
                                      Cons
                                    </div>
                                    <ul className="space-y-0.5 text-[var(--cc-text-secondary)]">
                                      {alt.cons.map((con, cIdx) => (
                                        <li key={cIdx} className="flex items-start gap-1">
                                          <span className="text-[var(--cc-danger)]">−</span>
                                          <span>{renderInlineMarkdown(con)}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                </div>
                              </div>

                              <div className="rounded-md border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] px-2.5 py-2 text-[11px] text-[var(--cc-text-primary)] leading-relaxed">
                                <span className="font-semibold text-[var(--cc-danger)]">
                                  Rejected because:{' '}
                                </span>
                                {renderInlineMarkdown(alt.rejectedBecause)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteDecision)}
        title="Delete Design Decision"
        description={
          pendingDeleteDecision
            ? `Remove the design decision "${
                pendingDeleteDecision.decision.title.length > 120
                  ? `${pendingDeleteDecision.decision.title.slice(0, 117)}…`
                  : pendingDeleteDecision.decision.title
              }" from this briefing? You can restore it with Undo from the notification.`
            : ''
        }
        confirmLabel="Delete Decision"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          if (pendingDeleteDecision) {
            const { decision, index } = pendingDeleteDecision;
            handleDeleteDecision(decision.id);
            if (editingDecId === decision.id) {
              cancelInlineEdit();
            }
            if (addingAltForDecId === decision.id) {
              setAddingAltForDecId(null);
            }
            onShowToast?.(`Deleted decision "${decision.title}"`, 'info', {
              action: {
                label: 'Undo',
                onClick: () => {
                  if (onUndo) {
                    onUndo();
                    return;
                  }
                  onUpdateDoc((prev) => {
                    const existing = prev.decisions ?? [];
                    if (existing.some((d) => d.id === decision.id)) return prev;
                    const next = [...existing];
                    next.splice(Math.min(Math.max(0, index), next.length), 0, decision);
                    return {
                      ...prev,
                      updatedAt: new Date().toISOString(),
                      decisions: next,
                    };
                  });
                },
              },
            });
          }
          setPendingDeleteDecision(null);
        }}
        onCancel={() => setPendingDeleteDecision(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteAlternative)}
        title="Delete Rejected Alternative"
        description={
          pendingDeleteAlternative
            ? `Delete the rejected alternative "${
                pendingDeleteAlternative.alternative.name.length > 120
                  ? `${pendingDeleteAlternative.alternative.name.slice(0, 117)}…`
                  : pendingDeleteAlternative.alternative.name
              }" from "${pendingDeleteAlternative.decisionTitle}"?`
            : ''
        }
        confirmLabel="Delete Alternative"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          if (pendingDeleteAlternative) {
            const { decisionId, alternative, altIndex } = pendingDeleteAlternative;
            handleDeleteAlternative(decisionId, altIndex);
            onShowToast?.(`Deleted alternative "${alternative.name}"`, 'info', {
              action: {
                label: 'Undo',
                onClick: () => {
                  if (onUndo) {
                    onUndo();
                    return;
                  }
                  onUpdateDoc((prev) => ({
                    ...prev,
                    updatedAt: new Date().toISOString(),
                    decisions: (prev.decisions ?? []).map((d) => {
                      if (d.id !== decisionId) return d;
                      const nextAlts = [...d.alternatives];
                      nextAlts.splice(
                        Math.min(Math.max(0, altIndex), nextAlts.length),
                        0,
                        alternative
                      );
                      return { ...d, alternatives: nextAlts };
                    }),
                  }));
                },
              },
            });
          }
          setPendingDeleteAlternative(null);
        }}
        onCancel={() => setPendingDeleteAlternative(null)}
      />
    </>
  );
}
