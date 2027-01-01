import { useEffect, useId, useState } from 'react';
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

export interface DecisionsTabProps {
  doc: ClarityDocument;
  isAuthorMode: boolean;
  onUpdateDoc: (updater: (prev: ClarityDocument) => ClarityDocument) => void;
}

function splitCsvOrLines(raw: string): string[] {
  return raw
    .split(/\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function DecisionsTab({ doc, isAuthorMode, onUpdateDoc }: DecisionsTabProps) {
  const fieldPrefix = useId();
  const [readingDepth] = useReadingDepth();
  const [showAddDecision, setShowAddDecision] = useState(false);
  const [showNewDecisionAlt, setShowNewDecisionAlt] = useState(false);
  const [newDecTitle, setNewDecTitle] = useState('');
  const [newDecContext, setNewDecContext] = useState('');
  const [newDecChosen, setNewDecChosen] = useState('');
  const [newDecRationale, setNewDecRationale] = useState('');
  const [newAltName, setNewAltName] = useState('');
  const [newAltSummary, setNewAltSummary] = useState('');
  const [newAltPros, setNewAltPros] = useState('');
  const [newAltCons, setNewAltCons] = useState('');
  const [newAltRejected, setNewAltRejected] = useState('');

  const [editingDecId, setEditingDecId] = useState<string | null>(null);
  const [addingAltForDecId, setAddingAltForDecId] = useState<string | null>(null);
  const [pendingDeleteDecision, setPendingDeleteDecision] = useState<DesignDecision | null>(null);
  const [extraAltName, setExtraAltName] = useState('');
  const [extraAltSummary, setExtraAltSummary] = useState('');
  const [extraAltPros, setExtraAltPros] = useState('');
  const [extraAltCons, setExtraAltCons] = useState('');
  const [extraAltRejected, setExtraAltRejected] = useState('');

  const decisions = doc.decisions ?? [];
  const firstDecisionId = decisions[0]?.id ?? null;

  const [manualDecisionOverrides, setManualDecisionOverrides] = useState<
    Record<string, boolean>
  >({});

  useEffect(() => {
    setManualDecisionOverrides({});
  }, [doc.id]);

  useEffect(() => {
    if (!isAuthorMode) {
      setShowAddDecision(false);
      setShowNewDecisionAlt(false);
      setEditingDecId(null);
      setAddingAltForDecId(null);
    }
  }, [isAuthorMode]);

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

  const handleAddDecision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDecTitle.trim() || !newDecChosen.trim()) return;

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
      title: newDecTitle.trim(),
      context: newDecContext.trim() || 'Design constraint discovered during implementation.',
      chosenApproach: newDecChosen.trim(),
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

  const handleDeleteDecision = (id: string) => {
    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      decisions: (prev.decisions ?? []).filter((d) => d.id !== id),
    }));
  };

  const handleAddAlternativeToDecision = (decId: string) => {
    if (!extraAltName.trim()) return;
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
              onClick={() =>
                setShowAddDecision((v) => {
                  if (v) resetNewDecisionAlt();
                  return !v;
                })
              }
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
                id={`${fieldPrefix}-title`}
                type="text"
                required
                value={newDecTitle}
                onChange={(e) => setNewDecTitle(e.target.value)}
                placeholder="e.g. Optimistic UI updates vs. waiting for server confirmation"
                className="cc-input w-full px-3 py-1.5 text-xs"
              />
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
                id={`${fieldPrefix}-chosen`}
                rows={2}
                required
                value={newDecChosen}
                onChange={(e) => setNewDecChosen(e.target.value)}
                placeholder="Describe the chosen design…"
                className="cc-input w-full px-3 py-1.5 text-xs"
              />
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
              onClick={() => {
                resetNewDecisionAlt();
                setShowAddDecision(false);
              }}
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
                onClick={() => setShowAddDecision(true)}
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
                        onClick={() => {
                          setManualDecisionOverrides((prev) => ({ ...prev, [dec.id]: true }));
                          setEditingDecId((cur) => (cur === dec.id ? null : dec.id));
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
                        onClick={() => setPendingDeleteDecision(dec)}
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
                    {editingDecId === dec.id && isAuthorMode && (
                      <div className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-bg-code)] p-3 space-y-2 text-xs">
                        <input
                          type="text"
                          aria-label="Decision title"
                          value={dec.title}
                          onChange={(e) => handlePatchDecision(dec.id, { title: e.target.value })}
                          className="cc-input w-full px-2.5 py-1.5"
                        />
                        <textarea
                          rows={2}
                          aria-label="Decision context"
                          value={dec.context}
                          onChange={(e) =>
                            handlePatchDecision(dec.id, { context: e.target.value })
                          }
                          placeholder="Context"
                          className="cc-input w-full px-2.5 py-1.5"
                        />
                        <input
                          type="text"
                          aria-label="Chosen approach"
                          value={dec.chosenApproach}
                          onChange={(e) =>
                            handlePatchDecision(dec.id, { chosenApproach: e.target.value })
                          }
                          className="cc-input w-full px-2.5 py-1.5"
                        />
                        <textarea
                          rows={2}
                          aria-label="Decision rationale"
                          value={dec.rationale}
                          onChange={(e) =>
                            handlePatchDecision(dec.id, { rationale: e.target.value })
                          }
                          className="cc-input w-full px-2.5 py-1.5"
                        />
                      </div>
                    )}

                    {addingAltForDecId === dec.id && isAuthorMode && (
                      <div className="rounded-lg border border-[var(--cc-accent-border)] bg-[var(--cc-bg-code)] p-3 space-y-2 text-xs">
                        <div className="font-semibold text-[var(--cc-accent)]">
                          Add Rejected Alternative
                        </div>
                        <input
                          type="text"
                          aria-label="Rejected alternative name"
                          value={extraAltName}
                          onChange={(e) => setExtraAltName(e.target.value)}
                          placeholder="Alternative name"
                          className="cc-input w-full px-2.5 py-1.5"
                        />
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
                            type="button"
                            onClick={() => handleAddAlternativeToDecision(dec.id)}
                            className="cc-btn-primary cc-touch-pill px-3.5 py-1.5 text-xs"
                          >
                            Add
                          </button>
                        </div>
                      </div>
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
                                      onClick={() => handleDeleteAlternative(dec.id, altIdx)}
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
            ? `Permanently delete the design decision "${
                pendingDeleteDecision.title.length > 120
                  ? `${pendingDeleteDecision.title.slice(0, 117)}…`
                  : pendingDeleteDecision.title
              }"? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete Decision"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          if (pendingDeleteDecision) {
            handleDeleteDecision(pendingDeleteDecision.id);
            if (editingDecId === pendingDeleteDecision.id) {
              setEditingDecId(null);
            }
            if (addingAltForDecId === pendingDeleteDecision.id) {
              setAddingAltForDecId(null);
            }
          }
          setPendingDeleteDecision(null);
        }}
        onCancel={() => setPendingDeleteDecision(null)}
      />
    </>
  );
}
