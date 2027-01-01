import { useEffect, useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Flag,
  HelpCircle,
  MessageSquarePlus,
  Pencil,
  X,
} from 'lucide-react';
import type { AssumptionItem, CodeAnchor, ConceptBreakdown, QAItem } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { getRiskStatusMeta, RISK_STATUS_META } from '@shared/riskSemantics';
import { RichProse, renderInlineMarkdown } from '@/lib/markdown';
import { useReadingDepth } from '@/lib/readingDepth';
import { LearningBlockList } from '../LearningBlocks';
import { DEFAULT_RECHECK_REASON, type InlineQaDraft } from './types';

const RISK_STATUS_TOGGLE_ORDER: readonly AssumptionItem['status'][] = [
  'verified',
  'unverified',
  'flagged',
];

function RecheckNoticeBanner({ reason }: { reason?: string }) {
  return (
    <div
      role="status"
      data-recheck-notice="true"
      className="flex items-start gap-2 rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-3 py-2 text-xs"
    >
      <AlertTriangle
        className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0 mt-0.5"
        aria-hidden="true"
      />
      <div className="min-w-0 space-y-0.5">
        <div className="text-[11px] font-semibold text-[var(--cc-signal)]">
          Outdated · Needs re-check
        </div>
        <p className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
          {reason?.trim() || DEFAULT_RECHECK_REASON}
        </p>
      </div>
    </div>
  );
}

export interface DebuggerModalsProps {
  docId?: string;
  isAuthorMode?: boolean;
  peekConcept: ConceptBreakdown | null;
  peekRisk: AssumptionItem | null;
  peekQa: QAItem | null;
  inlineQaDraft: InlineQaDraft | null;
  onCloseConcept: () => void;
  onCloseRisk: () => void;
  onCloseQa: () => void;
  onCloseInlineQa: () => void;
  onChangeInlineQa: (updater: (prev: InlineQaDraft | null) => InlineQaDraft | null) => void;
  onSaveInlineQa: (e: React.FormEvent) => void;
  onJumpToConcept: (conceptId: string) => void;
  onJumpToQa: (qaId: string) => void;
  onJumpToAnchor?: (anchor: CodeAnchor) => void;
  onOpenAuditRisks?: () => void;
  onUpdateRiskStatus?: (riskId: string, status: AssumptionItem['status']) => void;
  onUpdateRiskMitigation?: (riskId: string, guardOrMitigation: string) => void;
}

export function DebuggerModals({
  docId,
  isAuthorMode = false,
  peekConcept,
  peekRisk,
  peekQa,
  inlineQaDraft,
  onCloseConcept,
  onCloseRisk,
  onCloseQa,
  onCloseInlineQa,
  onChangeInlineQa,
  onSaveInlineQa,
  onJumpToConcept,
  onJumpToQa,
  onJumpToAnchor,
  onOpenAuditRisks,
  onUpdateRiskStatus,
  onUpdateRiskMitigation,
}: DebuggerModalsProps) {
  const [readingDepth] = useReadingDepth();
  const [riskStatusAnnouncement, setRiskStatusAnnouncement] = useState('');
  const [editingMitigation, setEditingMitigation] = useState(false);
  const [mitigationDraft, setMitigationDraft] = useState('');

  useEffect(() => {
    setRiskStatusAnnouncement('');
    setEditingMitigation(false);
    setMitigationDraft(peekRisk?.guardOrMitigation ?? '');
  }, [peekRisk?.id]);
  const peekRiskMeta = peekRisk ? getRiskStatusMeta(peekRisk.status) : null;
  const peekRiskToneTextClass =
    peekRiskMeta?.tone === 'danger'
      ? 'text-[var(--cc-danger)]'
      : peekRiskMeta?.tone === 'signal'
        ? 'text-[var(--cc-signal)]'
        : 'text-[var(--cc-positive)]';
  const peekRiskMitigationBorderClass =
    peekRiskMeta?.tone === 'danger'
      ? 'border-l-[var(--cc-danger)]'
      : peekRiskMeta?.tone === 'signal'
        ? 'border-l-[var(--cc-signal)]'
        : 'border-l-[var(--cc-positive)]';
  const PeekRiskStatusIcon =
    peekRiskMeta?.tone === 'danger'
      ? Flag
      : peekRiskMeta?.tone === 'signal'
        ? Clock
        : CheckCircle2;

  return (
    <>
      {/* In-Place Concept Peek Modal */}
      <Dialog.Root
        open={Boolean(peekConcept)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onCloseConcept();
        }}
      >
        {peekConcept && (
          <Dialog.Portal>
            <Dialog.Backdrop className="cc-animate-fade fixed inset-0 z-50 bg-[var(--cc-scrim)] backdrop-blur-sm" />
            <Dialog.Viewport className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <Dialog.Popup className="cc-animate-modal w-full max-w-3xl max-h-[85dvh] rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl flex flex-col overflow-hidden">
                <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="cc-eyebrow text-[var(--cc-accent)]">
                      Concept Peek · {peekConcept.category}
                    </div>
                    <Dialog.Title className="font-display text-base font-semibold text-[var(--cc-text-primary)] truncate">
                      <span className="sr-only">Concept peek: </span>
                      {peekConcept.title}
                    </Dialog.Title>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const id = peekConcept.id;
                        onCloseConcept();
                        onJumpToConcept(id);
                      }}
                      className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                    >
                      <span className="hidden sm:inline">Open Full Tab</span>
                      <span className="sm:hidden">Open</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                    <Dialog.Close
                      aria-label="Close concept peek"
                      className="cc-btn-ghost cc-touch-target p-1.5 inline-flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </Dialog.Close>
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto cc-overscroll-contain p-4 sm:p-5 space-y-4">
                  {peekConcept.needsRecheck && (
                    <RecheckNoticeBanner reason={peekConcept.recheckReason} />
                  )}
                  <Dialog.Description className="text-sm text-[var(--cc-text-secondary)] leading-relaxed">
                    {renderInlineMarkdown(peekConcept.tldr)}
                  </Dialog.Description>
                  <div className="rounded-lg border border-[var(--cc-border-subtle)] border-l-2 border-l-[var(--cc-signal)] bg-[var(--cc-bg-code)] p-3 text-xs text-[var(--cc-text-secondary)]">
                    <span className="font-mono uppercase tracking-wider text-[11px] font-semibold text-[var(--cc-signal)] mr-1.5">
                      Why it matters
                    </span>
                    {renderInlineMarkdown(peekConcept.whyItMattersHere)}
                  </div>
                  <LearningBlockList
                    blocks={peekConcept.blocks}
                    scopeKey={peekConcept.id}
                    docId={docId}
                    readingDepth={readingDepth}
                    onJumpToAnchor={onJumpToAnchor}
                  />
                </div>
              </Dialog.Popup>
            </Dialog.Viewport>
          </Dialog.Portal>
        )}
      </Dialog.Root>

      {/* In-Place Risk / Assumption Peek Modal */}
      <Dialog.Root
        open={Boolean(peekRisk)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onCloseRisk();
        }}
      >
        {peekRisk && peekRiskMeta && (
          <Dialog.Portal>
            <Dialog.Backdrop className="cc-animate-fade fixed inset-0 z-50 bg-[var(--cc-scrim)] backdrop-blur-sm" />
            <Dialog.Viewport className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
              <Dialog.Popup className="cc-animate-modal w-full max-w-lg max-h-[85dvh] rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl flex flex-col overflow-hidden">
                <div
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                  className="sr-only"
                  data-testid="risk-status-live-region"
                >
                  {riskStatusAnnouncement}
                </div>
                <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-2">
                  <div
                    className={`cc-eyebrow ${peekRiskToneTextClass} flex items-center gap-2 flex-wrap`}
                  >
                    <PeekRiskStatusIcon
                      className={`w-4 h-4 ${peekRiskToneTextClass} shrink-0`}
                      aria-hidden="true"
                    />
                    <span>
                      {peekRisk.severity} · {peekRiskMeta.label}
                    </span>
                  </div>
                  <Dialog.Close
                    aria-label="Close risk details"
                    className="cc-btn-ghost cc-touch-target p-1.5 inline-flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </Dialog.Close>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto cc-overscroll-contain p-4 sm:p-5 space-y-3">
                  {peekRisk.anchor?.needsRecheck && (
                    <RecheckNoticeBanner reason={peekRisk.anchor.recheckReason} />
                  )}
                  <Dialog.Title className="font-display text-base font-semibold text-[var(--cc-text-primary)] leading-snug">
                    {renderInlineMarkdown(peekRisk.statement)}
                  </Dialog.Title>
                  <div
                    data-testid="risk-if-violated-box"
                    className={`rounded-lg border border-[var(--cc-border-subtle)] border-l-2 ${
                      peekRiskMeta.isHandled
                        ? 'border-l-[var(--cc-border-default)]'
                        : 'border-l-[var(--cc-danger)]'
                    } bg-[var(--cc-bg-code)] p-3 text-xs text-[var(--cc-text-secondary)] leading-relaxed`}
                  >
                    <strong
                      className={
                        peekRiskMeta.isHandled
                          ? 'text-[var(--cc-text-muted)]'
                          : 'text-[var(--cc-danger)]'
                      }
                    >
                      If violated:{' '}
                    </strong>
                    {renderInlineMarkdown(peekRisk.ifViolated)}
                  </div>
                  <div
                    data-risk-mitigation-tone={peekRiskMeta.tone}
                    className={`rounded-lg border border-[var(--cc-border-subtle)] border-l-2 ${peekRiskMitigationBorderClass} bg-[var(--cc-bg-code)] p-3 text-xs text-[var(--cc-text-secondary)] leading-relaxed space-y-2`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong className={peekRiskToneTextClass}>
                        {peekRiskMeta.mitigationHeading}:
                      </strong>
                      {onUpdateRiskMitigation && !editingMitigation && (
                        <button
                          type="button"
                          onClick={() => {
                            setMitigationDraft(peekRisk.guardOrMitigation ?? '');
                            setEditingMitigation(true);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] transition-colors"
                        >
                          <Pencil className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                      )}
                    </div>
                    {editingMitigation && onUpdateRiskMitigation ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = mitigationDraft.trim();
                          if (!trimmed) return;
                          onUpdateRiskMitigation(peekRisk.id, trimmed);
                          setEditingMitigation(false);
                          setRiskStatusAnnouncement('Updated mitigation note');
                        }}
                        className="space-y-2"
                      >
                        <textarea
                          rows={3}
                          aria-label={peekRiskMeta.mitigationHeading}
                          value={mitigationDraft}
                          onChange={(e) => setMitigationDraft(e.target.value)}
                          className="cc-input w-full px-2.5 py-1.5 text-xs leading-relaxed resize-y"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMitigation(false);
                              setMitigationDraft(peekRisk.guardOrMitigation ?? '');
                            }}
                            className="cc-btn-ghost cc-touch-pill px-2.5 py-1 text-[11px]"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={!mitigationDraft.trim()}
                            className="cc-btn-primary cc-touch-pill px-2.5 py-1 text-[11px] disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            Save Note
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div>{renderInlineMarkdown(peekRisk.guardOrMitigation)}</div>
                    )}
                  </div>
                </div>
                {(onUpdateRiskStatus || onOpenAuditRisks) && (
                  <div className="shrink-0 px-4 sm:px-5 pt-3 cc-safe-pb-3 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex flex-wrap items-center justify-between gap-2">
                    {onUpdateRiskStatus ? (
                      <div
                        role="group"
                        aria-label="Risk status"
                        className="inline-flex items-center gap-1"
                      >
                        {RISK_STATUS_TOGGLE_ORDER.map((statusOption) => {
                          const optionMeta = RISK_STATUS_META[statusOption];
                          const isActive = peekRisk.status === statusOption;
                          const OptionIcon =
                            optionMeta.tone === 'danger'
                              ? Flag
                              : optionMeta.tone === 'signal'
                                ? Clock
                                : CheckCircle2;
                          const activeClass =
                            optionMeta.tone === 'danger'
                              ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)] font-semibold'
                              : optionMeta.tone === 'signal'
                                ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold'
                                : 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] font-semibold';
                          return (
                            <button
                              key={statusOption}
                              type="button"
                              aria-pressed={isActive}
                              onClick={() => {
                                onUpdateRiskStatus(peekRisk.id, statusOption);
                                setRiskStatusAnnouncement(
                                  `Updated risk status to ${optionMeta.label}`
                                );
                              }}
                              className={`cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                                isActive
                                  ? activeClass
                                  : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)]'
                              }`}
                            >
                              <OptionIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>{optionMeta.shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <span />
                    )}
                    {onOpenAuditRisks && (
                      <button
                        type="button"
                        onClick={() => {
                          onCloseRisk();
                          onOpenAuditRisks();
                        }}
                        className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                      >
                        All Risks
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </Dialog.Popup>
            </Dialog.Viewport>
          </Dialog.Portal>
        )}
      </Dialog.Root>

      {/* In-Place Q&A Peek Modal */}
      <Dialog.Root
        open={Boolean(peekQa)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onCloseQa();
        }}
      >
        {peekQa && (
          <Dialog.Portal>
            <Dialog.Backdrop className="cc-animate-fade fixed inset-0 z-50 bg-[var(--cc-scrim)] backdrop-blur-sm" />
            <Dialog.Viewport className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
              <Dialog.Popup className="cc-animate-modal w-full max-w-lg max-h-[85dvh] rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl flex flex-col overflow-hidden">
                <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-2">
                  <span className="cc-eyebrow flex items-center gap-1.5 min-w-0 flex-wrap">
                    <HelpCircle className="w-4 h-4 text-[var(--cc-accent)] shrink-0" />
                    <span className="truncate">
                      {peekQa.askedBy}
                      {peekQa.anchor ? ` · ${peekQa.anchor.label}` : ''}
                    </span>
                  </span>
                  <Dialog.Close
                    aria-label="Close note details"
                    className="cc-btn-ghost cc-touch-target p-1.5 inline-flex items-center justify-center shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </Dialog.Close>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto cc-overscroll-contain p-4 sm:p-5 space-y-3">
                  {peekQa.anchor?.needsRecheck && (
                    <RecheckNoticeBanner reason={peekQa.anchor.recheckReason} />
                  )}
                  <Dialog.Title className="font-display text-base font-semibold text-[var(--cc-text-primary)] leading-snug">
                    {renderInlineMarkdown(peekQa.question)}
                  </Dialog.Title>
                  <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-3 text-xs text-[var(--cc-text-secondary)] leading-relaxed">
                    {peekQa.answer ? (
                      <RichProse text={peekQa.answer} compact />
                    ) : (
                      <span className="italic text-[var(--cc-text-muted)]">Not answered yet.</span>
                    )}
                  </div>
                  {peekQa.answerBlocks && peekQa.answerBlocks.length > 0 && (
                    <LearningBlockList
                      blocks={peekQa.answerBlocks}
                      scopeKey={peekQa.id}
                      docId={docId}
                      readingDepth={readingDepth}
                      onJumpToAnchor={onJumpToAnchor}
                    />
                  )}
                </div>
                <div className="shrink-0 px-4 sm:px-5 pt-3 cc-safe-pb-3 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const id = peekQa.id;
                      onCloseQa();
                      onJumpToQa(id);
                    }}
                    className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                  >
                    Open in Q&amp;A
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </Dialog.Popup>
            </Dialog.Viewport>
          </Dialog.Portal>
        )}
      </Dialog.Root>

      {/* Inline Add-Question Modal (Accessible Dialog with Focus Trap) */}
      <Dialog.Root
        open={Boolean(inlineQaDraft)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onCloseInlineQa();
        }}
      >
        {inlineQaDraft && (
          <Dialog.Portal>
            <Dialog.Backdrop className="cc-animate-fade fixed inset-0 z-50 bg-[var(--cc-scrim)] backdrop-blur-sm" />
            <Dialog.Viewport className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
              <Dialog.Popup className="cc-animate-modal w-full max-w-lg rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl flex flex-col overflow-hidden">
                <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <Dialog.Title className="font-semibold text-xs text-[var(--cc-text-primary)] flex items-center gap-1.5 min-w-0">
                      <MessageSquarePlus className="w-4 h-4 text-[var(--cc-accent)] shrink-0" />
                      <span className="truncate">
                        Add Code Note at{' '}
                        <code className="cc-inline-code text-[var(--cc-signal)]">
                          {shortName(inlineQaDraft.file.path)}:
                          {inlineQaDraft.endLine && inlineQaDraft.endLine > inlineQaDraft.lineNumber
                            ? `L${inlineQaDraft.lineNumber}–L${inlineQaDraft.endLine}`
                            : inlineQaDraft.lineNumber}
                        </code>
                      </span>
                    </Dialog.Title>
                    {inlineQaDraft.hunkHeader && (
                      <div
                        data-testid="inline-qa-hunk-context"
                        className="mt-1 pl-5.5 text-[11px] font-mono text-[var(--cc-text-muted)] truncate"
                        title={inlineQaDraft.hunkHeader}
                      >
                        {inlineQaDraft.hunkHeader}
                      </div>
                    )}
                  </div>
                  <Dialog.Close
                    aria-label="Close code note modal"
                    className="cc-btn-ghost cc-touch-target p-1.5 inline-flex items-center justify-center shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </Dialog.Close>
                </div>

                <form onSubmit={onSaveInlineQa} className="p-4 sm:p-5 space-y-3 text-xs">
                  <label className="block space-y-1">
                    <span className="font-medium text-[var(--cc-text-secondary)]">
                      Question or Review Note
                    </span>
                    <input
                      type="text"
                      autoFocus
                      required
                      value={inlineQaDraft.question}
                      onChange={(e) =>
                        onChangeInlineQa((d) => (d ? { ...d, question: e.target.value } : null))
                      }
                      placeholder={
                        inlineQaDraft.endLine && inlineQaDraft.endLine > inlineQaDraft.lineNumber
                          ? 'Ask a question or leave a review note anchored to this hunk…'
                          : 'Ask a question or leave a review note anchored to this exact line…'
                      }
                      className="cc-input w-full px-3 py-2 text-xs"
                    />
                  </label>

                  {isAuthorMode && (
                    <label className="block space-y-1">
                      <span className="font-medium text-[var(--cc-text-secondary)]">
                        Optional Answer
                      </span>
                      <textarea
                        rows={3}
                        value={inlineQaDraft.answer}
                        onChange={(e) =>
                          onChangeInlineQa((d) => (d ? { ...d, answer: e.target.value } : null))
                        }
                        placeholder="Optional answer now (or leave blank to keep open)"
                        className="cc-input w-full px-3 py-2 text-xs leading-relaxed resize-y"
                      />
                    </label>
                  )}

                  <div className="pt-2 flex items-center justify-end gap-2">
                    <Dialog.Close className="cc-btn-ghost cc-touch-pill px-3 py-1.5 text-xs">
                      Cancel
                    </Dialog.Close>
                    <button
                      type="submit"
                      className="cc-btn-primary cc-touch-pill px-3.5 py-1.5 text-xs"
                    >
                      Save Note
                    </button>
                  </div>
                </form>
              </Dialog.Popup>
            </Dialog.Viewport>
          </Dialog.Portal>
        )}
      </Dialog.Root>
    </>
  );
}
