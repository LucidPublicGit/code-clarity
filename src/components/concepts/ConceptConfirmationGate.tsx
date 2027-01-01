import { useState } from 'react';
import { Check, CheckCircle2, Loader2, Plus, Sparkles, X } from 'lucide-react';
import type { ConceptProposal } from '@shared/schema';
import { DIFFICULTY_DOT } from './conceptHelpers';

const DIFFICULTY_LABELS: Record<ConceptProposal['difficulty'], string> = {
  foundational: 'Foundational',
  intermediate: 'Intermediate',
  'deep-dive': 'Deep-Dive',
};

interface ConceptConfirmationGateProps {
  pendingProposals: ConceptProposal[];
  generatingProposalId: string | null;
  scanningProposals: boolean;
  onApproveProposal: (proposal: ConceptProposal) => void;
  onDismissProposal: (proposalId: string) => void;
  onProposeMoreConcepts: () => void;
  onAddCustomProposal: (title: string, relevance: string) => void;
}

export function ConceptConfirmationGate({
  pendingProposals,
  generatingProposalId,
  scanningProposals,
  onApproveProposal,
  onDismissProposal,
  onProposeMoreConcepts,
  onAddCustomProposal,
}: ConceptConfirmationGateProps) {
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customRelevance, setCustomRelevance] = useState('');

  const submitCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim()) return;
    onAddCustomProposal(
      customTitle.trim(),
      customRelevance.trim() || 'Requested by author to help reviewers understand this change.'
    );
    setCustomTitle('');
    setCustomRelevance('');
    setShowCustomForm(false);
  };

  return (
    <div className="p-3.5 space-y-2.5 bg-[var(--cc-bg-surface)]">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
            Confirm a proposal to generate its guide, or add your own topic.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCustomForm((v) => !v)}
          aria-expanded={showCustomForm}
          className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium shrink-0"
        >
          <Plus aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
          <span>Add Topic</span>
        </button>
      </div>

      {showCustomForm && (
        <form
          onSubmit={submitCustom}
          className="space-y-2 rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] p-2.5"
        >
          <input
            type="text"
            aria-label="Concept title"
            placeholder="Concept title (e.g. Retry Backoff Strategy)"
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            className="cc-input w-full px-2.5 py-1.5 text-xs"
          />
          <textarea
            rows={2}
            aria-label="Why reviewers should learn this concept"
            placeholder="Why should reviewers learn this?"
            value={customRelevance}
            onChange={(e) => setCustomRelevance(e.target.value)}
            className="cc-input w-full px-2.5 py-1.5 text-xs resize-none"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setShowCustomForm(false)}
              className="cc-btn-ghost cc-touch-pill min-h-8 px-2.5 py-1 text-xs"
            >
              Cancel
            </button>
            <button type="submit" className="cc-btn-primary cc-touch-pill min-h-8 px-3 py-1 text-xs">
              Add Proposal
            </button>
          </div>
        </form>
      )}

      {pendingProposals.length > 0 ? (
        <div className="space-y-2">
          {pendingProposals.map((proposal) => {
            const isBusy = generatingProposalId === proposal.id;
            return (
              <div
                key={proposal.id}
                className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-bg-code)] p-3 space-y-2"
              >
                <div className="space-y-1">
                  <span className="block text-sm font-semibold text-[var(--cc-text-primary)] leading-snug">
                    {proposal.title}
                  </span>
                  <span className="shrink-0 inline-flex items-center gap-1 text-[11px] text-[var(--cc-text-muted)]">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        DIFFICULTY_DOT[proposal.difficulty] ?? DIFFICULTY_DOT.intermediate
                      }`}
                    />
                    {DIFFICULTY_LABELS[proposal.difficulty] ?? proposal.difficulty}
                  </span>
                </div>
                <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
                  {proposal.relevance}
                </p>
                {proposal.touchedSymbols.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {proposal.touchedSymbols.slice(0, 3).map((sym) => (
                      <span
                        key={sym}
                        className="max-w-full text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[var(--cc-text-secondary)]"
                      >
                        {sym}
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onApproveProposal(proposal)}
                    className="cc-touch-pill min-h-8 flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[var(--cc-positive)] hover:bg-[var(--cc-positive-soft)]/80 text-xs font-semibold transition-colors disabled:opacity-50"
                  >
                    {isBusy ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Generating…
                      </>
                    ) : (
                      <>
                        <Check className="w-3 h-3" />
                        Confirm &amp; Explain
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onDismissProposal(proposal.id)}
                    title="Skip this concept"
                    aria-label={`Skip this concept: ${proposal.title}`}
                    className="cc-touch-target p-2 sm:p-1.5 rounded-lg border border-[var(--cc-border-default)] text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:border-[var(--cc-danger-border)] transition-colors inline-flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-xs text-[var(--cc-text-muted)] flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--cc-positive)]" />
          All proposed concepts reviewed.
        </div>
      )}

      <button
        type="button"
        disabled={scanningProposals}
        onClick={onProposeMoreConcepts}
        className="cc-btn-secondary cc-touch-pill min-h-8 w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-50"
      >
        {scanningProposals ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--cc-accent)]" />
            Scanning for concepts…
          </>
        ) : (
          <>
            <Sparkles className="w-3.5 h-3.5 text-[var(--cc-accent)]" />
            Scan for Concepts
          </>
        )}
      </button>
    </div>
  );
}
