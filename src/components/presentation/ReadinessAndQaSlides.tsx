import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  HelpCircle,
  MessageSquarePlus,
  Pin,
  Scale,
  ShieldCheck,
  Terminal,
  XCircle,
} from 'lucide-react';
import type { ClarityDocument } from '@shared/schema';
import { sanitizeImageSrc } from '@shared/jsonUtils';
import { renderInlineMarkdown, RichProse } from '@/lib/markdown';
import { useReadingDepth } from '@/lib/readingDepth';
import { LearningBlockList } from '@/components/LearningBlocks';

const VERIFICATION_BEAT_SIZE = 4;
const QA_BEAT_SIZE = 2;

function SteppedAllToggle({
  showAll,
  ariaLabel,
  onChange,
}: {
  showAll: boolean;
  ariaLabel: string;
  onChange: (nextShowAll: boolean) => void;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex items-center rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] p-0.5"
    >
      <button
        type="button"
        aria-pressed={!showAll}
        onClick={() => onChange(false)}
        className={`cc-touch-pill px-2.5 py-0.5 rounded-md text-xs font-medium transition-colors ${
          !showAll
            ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
            : 'text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
        }`}
      >
        Stepped
      </button>
      <button
        type="button"
        aria-pressed={showAll}
        onClick={() => onChange(true)}
        className={`cc-touch-pill px-2.5 py-0.5 rounded-md text-xs font-medium transition-colors ${
          showAll
            ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
            : 'text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
        }`}
      >
        All
      </button>
    </div>
  );
}

export function DecisionsSlide({
  doc,
  isAuthorMode = false,
}: {
  doc: ClarityDocument;
  isAuthorMode?: boolean;
}) {
  const decisions = doc.decisions ?? [];
  const [beatIndex, setBeatIndex] = useState(0);
  const [showAll, setShowAll] = useState(true);

  useEffect(() => {
    setBeatIndex(0);
    setShowAll(true);
  }, [doc.id]);

  if (decisions.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-16 text-center space-y-2">
        <Scale className="w-8 h-8 text-[var(--cc-text-faint)] mx-auto" />
        <h2 className="text-lg font-semibold text-[var(--cc-text-primary)]">
          No Design Decisions Logged
        </h2>
        <p className="text-sm text-[var(--cc-text-muted)]">
          {isAuthorMode
            ? 'Add design decisions in the Audit & Review view to present trade-offs and rejected alternatives.'
            : 'No design decisions were included in this briefing.'}
        </p>
      </div>
    );
  }

  const safeIndex = Math.min(Math.max(0, beatIndex), decisions.length - 1);
  const visibleDecisions =
    showAll || decisions.length <= 1 ? decisions : [decisions[safeIndex]];

  return (
    <div className="max-w-5xl mx-auto px-3.5 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-5">
      {decisions.length > 1 && (
        <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] px-3.5 py-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[var(--cc-positive)] shrink-0">
                {showAll
                  ? `All (${decisions.length})`
                  : `Decision ${safeIndex + 1}/${decisions.length}`}
              </span>
              <span className="text-xs font-medium text-[var(--cc-text-primary)] truncate">
                {showAll
                  ? `${decisions.length} Architectural Decisions`
                  : decisions[safeIndex]?.title}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {!showAll && (
                <>
                  <button
                    type="button"
                    disabled={safeIndex === 0}
                    onClick={() => setBeatIndex((i) => Math.max(0, i - 1))}
                    className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={safeIndex >= decisions.length - 1}
                    onClick={() => setBeatIndex((i) => Math.min(decisions.length - 1, i + 1))}
                    className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-40"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <SteppedAllToggle
                showAll={showAll}
                ariaLabel="Decisions view mode"
                onChange={setShowAll}
              />
            </div>
          </div>

          {!showAll && (
            <nav
              aria-label="Design decision beats"
              className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[var(--cc-border-subtle)]"
            >
              {decisions.map((d, idx) => {
                const isActive = idx === safeIndex;
                return (
                  <button
                    key={d.id}
                    type="button"
                    aria-current={isActive ? 'step' : undefined}
                    onClick={() => setBeatIndex(idx)}
                    title={`${idx + 1}. ${d.title}`}
                    className={`cc-touch-pill px-2.5 py-1 rounded-full text-[11px] border transition-colors max-w-[16rem] truncate ${
                      isActive
                        ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] font-semibold'
                        : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                    }`}
                  >
                    {idx + 1}. {d.title}
                  </button>
                );
              })}
            </nav>
          )}
        </div>
      )}

      {visibleDecisions.map((decision) => (
        <div
          key={decision.id}
          className="rounded-2xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] overflow-hidden"
        >
          <div className="px-5 sm:px-6 py-4 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-elevated)]">
            <div className="flex items-center gap-2 text-[var(--cc-positive)] text-xs font-semibold uppercase tracking-wider">
              <Scale className="w-3.5 h-3.5" />
              Architectural Decision
            </div>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-[var(--cc-text-primary)] mt-1">
              {decision.title}
            </h2>
            <RichProse
              text={decision.context}
              compact
              className="text-sm text-[var(--cc-text-muted)] mt-1 leading-relaxed"
            />
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            <div className="rounded-xl border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] p-4 space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--cc-positive)] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Chosen Approach: {decision.chosenApproach}
              </div>
              <RichProse
                text={decision.rationale}
                compact
                className="text-sm text-[var(--cc-text-primary)] leading-relaxed"
              />
            </div>

            {decision.alternatives.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--cc-text-muted)]">
                  Alternatives Considered ({decision.alternatives.length})
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {decision.alternatives.map((alt) => (
                    <div
                      key={alt.name}
                      className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-4 space-y-2.5"
                    >
                      <div className="font-semibold text-sm text-[var(--cc-text-primary)]">
                        {alt.name}
                      </div>
                      <RichProse
                        text={alt.summary}
                        compact
                        className="text-xs text-[var(--cc-text-muted)] leading-relaxed"
                      />
                      <div className="grid grid-cols-2 gap-2 text-xs sm:text-[11px]">
                        <div>
                          <div className="font-semibold text-[var(--cc-positive)] mb-1">Pros</div>
                          <ul className="space-y-1 text-[var(--cc-text-secondary)]">
                            {alt.pros.map((pro) => (
                              <li key={pro}>+ {renderInlineMarkdown(pro)}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <div className="font-semibold text-[var(--cc-danger)] mb-1">Cons</div>
                          <ul className="space-y-1 text-[var(--cc-text-secondary)]">
                            {alt.cons.map((con) => (
                              <li key={con}>- {renderInlineMarkdown(con)}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                      <div className="pt-2 border-t border-[var(--cc-border-subtle)] text-xs text-[var(--cc-text-secondary)]">
                        <span className="font-semibold text-[var(--cc-signal)]">
                          Rejected because:{' '}
                        </span>
                        {renderInlineMarkdown(alt.rejectedBecause)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function VerificationSlide({
  doc,
  isAuthorMode = false,
}: {
  doc: ClarityDocument;
  isAuthorMode?: boolean;
}) {
  const report = doc.verification;
  const [beatIndex, setBeatIndex] = useState(0);
  const [showAll, setShowAll] = useState(true);

  useEffect(() => {
    setBeatIndex(0);
    setShowAll(true);
  }, [doc.id]);

  const sortedCases = useMemo(() => {
    const cases = report?.cases ?? [];
    const statusOrder = (status: 'pass' | 'fail' | 'pending') =>
      status === 'fail' ? 0 : status === 'pending' ? 1 : 2;
    return [...cases].sort((a, b) => statusOrder(a.status) - statusOrder(b.status));
  }, [report?.cases]);

  if (!report || report.cases.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-16 text-center space-y-2">
        <ShieldCheck className="w-8 h-8 text-[var(--cc-text-faint)] mx-auto" />
        <h2 className="text-lg font-semibold text-[var(--cc-text-primary)]">
          No Verification Report Yet
        </h2>
        <p className="text-sm text-[var(--cc-text-muted)]">
          {isAuthorMode
            ? 'Add test runs, benchmarks, or manual verification proof in Audit & Review.'
            : 'No verification checks were included in this briefing.'}
        </p>
      </div>
    );
  }

  const passed = report.cases.filter((c) => c.status === 'pass').length;
  const failed = report.cases.filter((c) => c.status === 'fail').length;
  const pending = report.cases.filter((c) => c.status === 'pending').length;
  const total = report.cases.length;
  const passPct = total > 0 ? Math.round((passed / total) * 100) : 0;
  const passWidthPct = total > 0 ? (passed / total) * 100 : 0;
  const failWidthPct = total > 0 ? (failed / total) * 100 : 0;
  const pendingWidthPct = total > 0 ? (pending / total) * 100 : 0;

  const totalBeats = Math.max(1, Math.ceil(sortedCases.length / VERIFICATION_BEAT_SIZE));
  const safeBeat = Math.min(Math.max(0, beatIndex), totalBeats - 1);
  const startItem = safeBeat * VERIFICATION_BEAT_SIZE;
  const endItem = Math.min(sortedCases.length, startItem + VERIFICATION_BEAT_SIZE);
  const visibleCases =
    showAll || sortedCases.length <= VERIFICATION_BEAT_SIZE
      ? sortedCases
      : sortedCases.slice(startItem, endItem);

  return (
    <div className="max-w-5xl mx-auto px-3.5 py-5 sm:px-6 sm:py-8 space-y-5 sm:space-y-6">
      <div className="rounded-2xl border border-[var(--cc-positive-border)] bg-[var(--cc-bg-surface)] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[var(--cc-positive)] text-xs font-semibold uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4" />
            Verification Evidence
          </div>
          {report.environment && (
            <span className="text-xs font-mono px-2.5 py-1 rounded-md bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[var(--cc-text-secondary)]">
              {report.environment}
            </span>
          )}
        </div>
        <RichProse
          text={report.summary}
          compact
          className="text-sm sm:text-base text-[var(--cc-text-primary)] leading-relaxed"
        />

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="px-2.5 py-1 rounded-lg bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[var(--cc-positive)] font-semibold">
            {passed} Passed
          </span>
          {failed > 0 && (
            <span className="px-2.5 py-1 rounded-lg bg-[var(--cc-danger-soft)] border border-[var(--cc-danger-border)] text-[var(--cc-danger)] font-semibold">
              {failed} Failed
            </span>
          )}
          {pending > 0 && (
            <span className="px-2.5 py-1 rounded-lg bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-semibold">
              {pending} Pending
            </span>
          )}
          <span className="font-mono text-[var(--cc-text-muted)] ml-auto">{passPct}% passing</span>
        </div>

        <div
          role="progressbar"
          aria-valuenow={passPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={
            total > 0
              ? `Verification progress: ${passed} passed, ${failed} failed, ${pending} pending`
              : 'Verification progress: no checks logged'
          }
          className="flex h-2 w-full rounded-full bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] overflow-hidden"
        >
          {passed > 0 && (
            <div
              className="h-full bg-[var(--cc-positive)] transition-all duration-300"
              style={{ width: `${passWidthPct}%` }}
            />
          )}
          {failed > 0 && (
            <div
              className="h-full bg-[var(--cc-danger)] transition-all duration-300"
              style={{ width: `${failWidthPct}%` }}
            />
          )}
          {pending > 0 && (
            <div
              className="h-full bg-[var(--cc-signal)] transition-all duration-300"
              style={{ width: `${pendingWidthPct}%` }}
            />
          )}
        </div>
      </div>

      {sortedCases.length > VERIFICATION_BEAT_SIZE && (
        <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[var(--cc-positive)]">
              {showAll
                ? `All (${sortedCases.length})`
                : `Beat ${safeBeat + 1} of ${totalBeats}`}
            </span>
            <span className="text-[var(--cc-text-muted)] font-mono text-[11px] tabular-nums">
              {showAll
                ? `Showing all ${sortedCases.length} checks`
                : `Checks ${startItem + 1}–${endItem} of ${sortedCases.length}`}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {!showAll && (
              <>
                <button
                  type="button"
                  disabled={safeBeat === 0}
                  onClick={() => setBeatIndex((b) => Math.max(0, b - 1))}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={safeBeat >= totalBeats - 1}
                  onClick={() => setBeatIndex((b) => Math.min(totalBeats - 1, b + 1))}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <SteppedAllToggle
              showAll={showAll}
              ariaLabel="Verification checks view mode"
              onChange={setShowAll}
            />
          </div>
        </div>
      )}

      {/* Cases */}
      <div className="space-y-3">
        {visibleCases.map((c) => {
          const statusStyle =
            c.status === 'pass'
              ? {
                  label: 'Passed',
                  badge:
                    'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)]',
                  icon: <CheckCircle2 className="w-4 h-4 text-[var(--cc-positive)] shrink-0" />,
                }
              : c.status === 'fail'
                ? {
                    label: 'Failed',
                    badge:
                      'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]',
                    icon: <XCircle className="w-4 h-4 text-[var(--cc-danger)] shrink-0" />,
                  }
                : {
                    label: 'Pending',
                    badge:
                      'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]',
                    icon: <Clock className="w-4 h-4 text-[var(--cc-signal)] shrink-0" />,
                  };
          const safeCaseImgSrc = c.imageSrc ? sanitizeImageSrc(c.imageSrc) : null;

          return (
            <div
              key={c.id}
              className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {statusStyle.icon}
                  <h3 className="text-sm font-semibold text-[var(--cc-text-primary)]">{c.name}</h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)]">
                    {c.kind}
                  </span>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${statusStyle.badge}`}
                  >
                    {statusStyle.label}
                  </span>
                </div>
              </div>
              {c.commandOrSetup && (
                <div className="flex items-center gap-2 rounded-lg bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] px-3 py-2 font-mono text-xs text-[var(--cc-accent)] overflow-x-auto">
                  <Terminal className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
                  <span>{c.commandOrSetup}</span>
                </div>
              )}
              <RichProse
                text={c.result}
                compact
                className="text-xs sm:text-sm text-[var(--cc-text-secondary)] leading-relaxed"
              />
              {c.imageSrc &&
                (safeCaseImgSrc ? (
                  <img
                    src={safeCaseImgSrc}
                    alt={c.name}
                    className="max-h-72 rounded-lg border border-[var(--cc-border-subtle)] object-contain"
                  />
                ) : (
                  <div className="rounded-lg border border-dashed border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] px-3 py-2 text-xs text-[var(--cc-text-muted)]">
                    Verification image unavailable (invalid or unsupported image URL).
                  </div>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function QaSlide({
  doc,
  onCaptureClick,
}: {
  doc: ClarityDocument;
  onCaptureClick: () => void;
}) {
  const [readingDepth] = useReadingDepth();
  const [beatIndex, setBeatIndex] = useState(0);
  const [showAll, setShowAll] = useState(true);

  useEffect(() => {
    setBeatIndex(0);
    setShowAll(true);
  }, [doc.id]);

  const sortedQa = useMemo(
    () =>
      [...doc.qa].sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        if (a.status !== b.status) return a.status === 'unanswered' ? -1 : 1;
        return 0;
      }),
    [doc.qa]
  );

  const unansweredCount = doc.qa.filter((q) => q.status === 'unanswered').length;
  const totalBeats = Math.max(1, Math.ceil(sortedQa.length / QA_BEAT_SIZE));
  const safeBeat = Math.min(Math.max(0, beatIndex), totalBeats - 1);
  const startItem = safeBeat * QA_BEAT_SIZE;
  const endItem = Math.min(sortedQa.length, startItem + QA_BEAT_SIZE);
  const visibleQa =
    showAll || sortedQa.length <= QA_BEAT_SIZE
      ? sortedQa
      : sortedQa.slice(startItem, endItem);

  return (
    <div className="max-w-5xl mx-auto px-3.5 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-5">
      <div className="rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="cc-eyebrow text-[var(--cc-danger)] flex items-center gap-2">
            <HelpCircle className="w-4 h-4" />
            Live Review Q&amp;A
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-[var(--cc-text-primary)] mt-1">
            {doc.qa.length} Question{doc.qa.length === 1 ? '' : 's'} Recorded
          </h2>
          <p className="text-xs sm:text-sm text-[var(--cc-text-muted)] mt-1">
            {unansweredCount > 0
              ? `${unansweredCount} open question${unansweredCount === 1 ? '' : 's'} ready for discussion`
              : 'All recorded questions have been answered.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onCaptureClick}
          className="cc-btn-primary cc-touch-btn inline-flex items-center gap-2 px-4 py-2.5 text-xs"
        >
          <MessageSquarePlus className="w-4 h-4" />
          Capture Live Question
          <kbd className="cc-desktop-kbd hidden lg:inline-flex items-center justify-center font-mono text-[10px] leading-none px-1.5 py-0.5 rounded border border-current/25 bg-current/10 text-current">
            Q
          </kbd>
        </button>
      </div>

      {sortedQa.length > QA_BEAT_SIZE && (
        <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)]">
              {showAll
                ? `All (${sortedQa.length})`
                : `Beat ${safeBeat + 1}/${totalBeats}`}
            </span>
            <span className="text-[var(--cc-text-muted)] font-mono text-[11px] tabular-nums">
              {showAll
                ? `Showing all ${sortedQa.length} threads`
                : `Threads ${startItem + 1}–${endItem} of ${sortedQa.length}`}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {!showAll && (
              <>
                <button
                  type="button"
                  disabled={safeBeat === 0}
                  onClick={() => setBeatIndex((b) => Math.max(0, b - 1))}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={safeBeat >= totalBeats - 1}
                  onClick={() => setBeatIndex((b) => Math.min(totalBeats - 1, b + 1))}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <SteppedAllToggle
              showAll={showAll}
              ariaLabel="Q&A view mode"
              onChange={setShowAll}
            />
          </div>
        </div>
      )}

      {sortedQa.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] p-8 sm:p-10 text-center text-sm text-[var(--cc-text-muted)]">
          No questions recorded yet. Tap{' '}
          <strong className="text-[var(--cc-text-primary)]">Capture Live Question</strong>
          <span className="cc-desktop-kbd hidden lg:inline">
            {' '}
            (or press <kbd className="cc-kbd mx-0.5">Q</kbd>)
          </span>{' '}
          during the walkthrough.
        </div>
      ) : (
        <div className="space-y-4">
          {visibleQa.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  {item.pinned && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-medium">
                      <Pin className="w-3 h-3" />
                      Pinned
                    </span>
                  )}
                  <span
                    className={`font-semibold text-[11px] px-2 py-0.5 rounded border ${
                      item.status === 'answered'
                        ? 'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)]'
                        : 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                    }`}
                  >
                    {item.status === 'answered' ? 'Answered' : 'Open'}
                  </span>
                  <span className="text-[var(--cc-text-muted)]">
                    Asked by{' '}
                    <strong className="text-[var(--cc-text-primary)]">{item.askedBy}</strong>
                  </span>
                </div>
                {item.anchor && (
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)]">
                    {item.anchor.label}
                  </span>
                )}
              </div>

              <h3 className="font-display text-base font-semibold text-[var(--cc-text-primary)] leading-snug">
                {renderInlineMarkdown(item.question)}
              </h3>

              {item.answer ? (
                <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-3.5 text-sm text-[var(--cc-text-primary)] leading-relaxed">
                  <RichProse text={item.answer} />
                </div>
              ) : (
                <div className="text-xs italic text-[var(--cc-text-muted)]">
                  Awaiting answer — captured for follow-up.
                </div>
              )}

              {item.answerBlocks && item.answerBlocks.length > 0 && (
                <LearningBlockList
                  blocks={item.answerBlocks}
                  scopeKey={item.id}
                  docId={doc.id}
                  readingDepth={readingDepth}
                  collapsible
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
