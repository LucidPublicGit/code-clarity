import { memo, useCallback } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Crosshair,
  Eye,
  Flag,
  HelpCircle,
  Pin,
} from 'lucide-react';
import type { AssumptionItem, CodeLine, QAItem } from '@shared/schema';
import {
  formatInlineRiskBadgeLabel,
  getRiskStatusMeta,
  sortRisksActionFirst,
} from '@shared/riskSemantics';
import { highlightLine } from '@/lib/highlight';
import { renderHighlightedTokens, renderInlineMarkdown } from '@/lib/markdown';
import { LineCallout } from '../code/LineCallout';

export interface TraceCodeRowProps {
  idx: number;
  line: CodeLine;
  language: string;
  isInActiveRange: boolean;
  isPointerLine: boolean;
  isLaser: boolean;
  isActiveFocusLine: boolean;
  isDimmed: boolean;
  isPinpointPicking?: boolean;
  pinpointRowStatus?: 'correct' | 'miss' | 'revealed';
  pinpointBadgeLabel?: string;
  pinpointFeedback?: string;
  annotation?: { label: string; tone?: string };
  risks?: AssumptionItem[];
  qas?: QAItem[];
  onRowElementChange: (idx: number, isPointerLine: boolean, el: HTMLDivElement | null) => void;
  onFocusLine: (idx: number) => void;
  onToggleLaserLine: (idx: number, lineNumber: number) => void;
}

function formatSeverityLabel(severity: AssumptionItem['severity']): string {
  if (severity === 'high') return 'High';
  if (severity === 'medium') return 'Medium';
  return 'Low';
}

export const TraceCodeRow = memo(function TraceCodeRow({
  idx,
  line,
  language,
  isInActiveRange,
  isPointerLine,
  isLaser,
  isActiveFocusLine,
  isDimmed,
  isPinpointPicking = false,
  pinpointRowStatus,
  pinpointBadgeLabel,
  pinpointFeedback,
  annotation,
  risks,
  qas,
  onRowElementChange,
  onFocusLine,
  onToggleLaserLine,
}: TraceCodeRowProps) {
  const isRemoved = line.change === 'removed';
  const isAdded = line.change === 'added';
  const highlighted = highlightLine(line.text, language);
  const hasRisks = Boolean(risks && risks.length > 0);
  const hasQas = Boolean(qas && qas.length > 0);
  const hasSubRow = Boolean(isLaser || hasRisks || hasQas);
  const rowRef = useCallback(
    (el: HTMLDivElement | null) => {
      onRowElementChange(idx, isPointerLine, el);
    },
    [onRowElementChange, idx, isPointerLine]
  );

  return (
    <div
      data-row-idx={idx}
      data-pinpoint-status={pinpointRowStatus}
      ref={rowRef}
      role={isRemoved ? undefined : 'button'}
      tabIndex={isRemoved ? undefined : isActiveFocusLine ? 0 : -1}
      aria-label={
        isRemoved
          ? undefined
          : isPinpointPicking
            ? `Line ${line.lineNumber}, select for pinpoint check`
            : `Line ${line.lineNumber}${isLaser ? ', pinned' : ', click to pin line'}`
      }
      aria-pressed={isRemoved || isPinpointPicking ? undefined : isLaser}
      onFocus={() => {
        if (!isRemoved) {
          onFocusLine(idx);
        }
      }}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).dataset.downX = String(e.clientX);
        (e.currentTarget as HTMLElement).dataset.downY = String(e.clientY);
      }}
      onClick={(e) => {
        if (isRemoved) return;
        const dx = Math.abs(
          e.clientX - Number((e.currentTarget as HTMLElement).dataset.downX ?? e.clientX)
        );
        const dy = Math.abs(
          e.clientY - Number((e.currentTarget as HTMLElement).dataset.downY ?? e.clientY)
        );
        if (dx > 8 || dy > 8) return;
        onToggleLaserLine(idx, line.lineNumber);
      }}
      className={`group relative transition-all duration-150 ${
        isRemoved
          ? 'cursor-default'
          : 'cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--cc-accent)]/60'
      } ${
        pinpointRowStatus === 'correct'
          ? 'z-10 bg-[var(--cc-positive-soft)] ring-2 ring-inset ring-[var(--cc-positive)]'
          : pinpointRowStatus === 'miss' || pinpointRowStatus === 'revealed'
            ? 'z-10 bg-[var(--cc-signal-soft)] ring-2 ring-inset ring-[var(--cc-signal)]'
            : isLaser
              ? 'z-10 bg-[var(--cc-accent-soft)] ring-2 ring-inset ring-[var(--cc-accent)]'
              : isInActiveRange
                ? 'bg-[var(--cc-signal-soft)]'
                : isAdded
                  ? 'bg-[var(--cc-diff-add-bg)]'
                  : isRemoved
                    ? 'bg-[var(--cc-diff-del-bg)]'
                    : isPinpointPicking
                      ? 'hover:bg-[var(--cc-violet-soft)]'
                      : 'hover:bg-[var(--cc-bg-hover)]/40'
      } ${isDimmed ? 'opacity-45 hover:opacity-90' : 'opacity-100'}`}
    >
      {/* Line-anchored walkthrough callout directly above the code line it explains */}
      {annotation && (
        <div className="sticky left-0 w-fit max-w-[calc(100vw-1rem)] lg:max-w-[720px] pl-16 sm:pl-24 pr-3 pt-2 pb-1 flex flex-wrap items-end gap-1.5">
          <LineCallout
            lineNumber={line.lineNumber}
            label={annotation.label}
            tone={annotation.tone}
          />
        </div>
      )}

      <div className="flex items-start pr-4">
        {/* Compact Sticky Gutter */}
        <div
          className={`sticky left-0 z-10 w-14 sm:w-20 shrink-0 select-none flex items-center justify-end pr-2 gap-1 text-[11px] border-r self-stretch ${
            isAdded
              ? 'bg-[var(--cc-diff-add-gutter)] text-[var(--cc-diff-add-sign)]/90 border-[var(--cc-positive-border)]/45'
              : isRemoved
                ? 'bg-[var(--cc-diff-del-gutter)] text-[var(--cc-diff-del-sign)]/90 border-[var(--cc-danger-border)]/45'
                : 'bg-[var(--cc-diff-gutter-bg)] text-[var(--cc-text-muted)] border-[var(--cc-border-subtle)]'
          }`}
        >
          <span className="w-3.5 flex items-center justify-center">
            {pinpointRowStatus === 'correct' ? (
              <CheckCircle2 className="w-3 h-3 text-[var(--cc-positive)]" />
            ) : pinpointRowStatus === 'miss' ? (
              <Crosshair className="w-3 h-3 text-[var(--cc-signal)]" />
            ) : pinpointRowStatus === 'revealed' ? (
              <Eye className="w-3 h-3 text-[var(--cc-signal)]" />
            ) : isLaser ? (
              <Pin className="w-3 h-3 text-[var(--cc-accent)]" aria-hidden="true" />
            ) : isPointerLine ? (
              <>
                <ArrowRight className="w-3 h-3 text-[var(--cc-signal)] group-hover:hidden group-focus-visible:hidden" />
                {!isRemoved && !isPinpointPicking && (
                  <Pin
                    data-row-pin-cue="true"
                    className="hidden group-hover:block group-focus-visible:block w-3 h-3 text-[var(--cc-accent)]/85"
                    aria-hidden="true"
                  />
                )}
              </>
            ) : isInActiveRange ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--cc-signal)]/75 group-hover:hidden group-focus-visible:hidden" />
                {!isRemoved && !isPinpointPicking && (
                  <Pin
                    data-row-pin-cue="true"
                    className="hidden group-hover:block group-focus-visible:block w-3 h-3 text-[var(--cc-accent)]/80"
                    aria-hidden="true"
                  />
                )}
              </>
            ) : !isRemoved ? (
              isPinpointPicking ? (
                <Crosshair
                  className="w-3 h-3 text-[var(--cc-violet)] opacity-0 group-hover:opacity-80 group-focus-visible:opacity-80 transition-opacity"
                  aria-hidden="true"
                />
              ) : (
                <Pin
                  data-row-pin-cue="true"
                  className="w-3 h-3 text-[var(--cc-accent)] opacity-0 group-hover:opacity-80 group-focus-visible:opacity-80 transition-opacity"
                  aria-hidden="true"
                />
              )
            ) : null}
          </span>
          <span
            className={`w-7 text-right tabular-nums ${
              pinpointRowStatus === 'correct'
                ? 'text-[var(--cc-positive)] font-bold'
                : pinpointRowStatus === 'miss' || pinpointRowStatus === 'revealed'
                  ? 'text-[var(--cc-signal)] font-bold'
                  : isLaser
                    ? 'text-[var(--cc-accent)] font-bold'
                    : isInActiveRange
                      ? 'text-[var(--cc-signal)]'
                      : ''
            }`}
          >
            {isRemoved ? line.oldLineNumber ?? '' : line.lineNumber}
          </span>
          <span
            className={`w-1 self-stretch rounded-full ${
              pinpointRowStatus === 'correct'
                ? 'bg-[var(--cc-positive)]'
                : pinpointRowStatus === 'miss' || pinpointRowStatus === 'revealed'
                  ? 'bg-[var(--cc-signal)]'
                  : isLaser
                    ? 'bg-[var(--cc-accent)]'
                    : isAdded
                      ? 'bg-[var(--cc-diff-add-sign)]/80'
                      : isRemoved
                        ? 'bg-[var(--cc-diff-del-sign)]/80'
                        : 'bg-transparent'
            }`}
          />
        </div>

        {/* Diff marker + syntax highlighted code */}
        <div className="pl-2.5 sm:pl-3 whitespace-pre flex items-center">
          <span
            aria-hidden="true"
            className={`inline-block w-3.5 shrink-0 select-none font-medium ${
              isAdded
                ? 'text-[var(--cc-diff-add-sign)]'
                : isRemoved
                  ? 'text-[var(--cc-diff-del-sign)]'
                  : 'text-transparent'
            }`}
          >
            {isAdded ? '+' : isRemoved ? '-' : ' '}
          </span>
          <span>
            {renderHighlightedTokens(highlighted, `trace-row-${idx}`)}
          </span>
        </div>
      </div>

      {/* Pinpoint Inline Feedback Sub-Row */}
      {pinpointRowStatus === 'miss' && pinpointFeedback && (
        <div
          data-pinpoint-feedback="miss"
          className="sticky left-0 w-fit max-w-[calc(100vw-1rem)] lg:max-w-[720px] pl-16 sm:pl-24 pr-3 pb-1.5 pt-0.5 font-sans text-[11.5px] text-[var(--cc-signal)] flex items-center gap-1.5"
        >
          <Crosshair className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{pinpointFeedback}</span>
        </div>
      )}
      {pinpointRowStatus === 'correct' && (pinpointBadgeLabel || pinpointFeedback) && (
        <div
          data-pinpoint-feedback="correct"
          className="sticky left-0 w-fit max-w-[calc(100vw-1rem)] lg:max-w-[720px] pl-16 sm:pl-24 pr-3 pb-1.5 pt-0.5 font-sans text-[11.5px] text-[var(--cc-text-primary)] flex flex-wrap items-center gap-1.5"
        >
          {pinpointBadgeLabel && (
            <span className="inline-flex items-center gap-1 text-[10.5px] font-mono font-semibold px-2 py-0.5 rounded bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[var(--cc-positive)] shrink-0">
              <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
              {pinpointBadgeLabel}
            </span>
          )}
          {pinpointFeedback && (
            <span className="leading-relaxed text-[var(--cc-text-secondary)]">
              {renderInlineMarkdown(pinpointFeedback, { glossary: false })}
            </span>
          )}
        </div>
      )}
      {pinpointRowStatus === 'revealed' && (pinpointBadgeLabel || pinpointFeedback) && (
        <div
          data-pinpoint-feedback="revealed"
          className="sticky left-0 w-fit max-w-[calc(100vw-1rem)] lg:max-w-[720px] pl-16 sm:pl-24 pr-3 pb-1.5 pt-0.5 font-sans text-[11.5px] text-[var(--cc-text-primary)] flex flex-wrap items-center gap-1.5"
        >
          {pinpointBadgeLabel && (
            <span className="inline-flex items-center gap-1 text-[10.5px] font-mono font-semibold px-2 py-0.5 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)] shrink-0">
              <Eye className="w-3 h-3 shrink-0" aria-hidden="true" />
              {pinpointBadgeLabel}
            </span>
          )}
          {pinpointFeedback && (
            <span className="leading-relaxed text-[var(--cc-text-secondary)]">
              {renderInlineMarkdown(pinpointFeedback, { glossary: false })}
            </span>
          )}
        </div>
      )}

      {/* Non-overlapping Sticky Risk / Q&A / Laser Pill Sub-Row */}
      {hasSubRow && (
        <div className="sticky left-0 w-fit max-w-[calc(100vw-1rem)] lg:max-w-[720px] pl-16 sm:pl-24 pr-3 pb-1.5 flex flex-wrap items-center gap-1.5">
          {hasRisks &&
            sortRisksActionFirst(risks!).map((risk) => {
              const meta = getRiskStatusMeta(risk.status);
              const badgeLabel = formatInlineRiskBadgeLabel(risk.severity, risk.status);
              const accessibleLabel = `${formatSeverityLabel(risk.severity)} severity · ${meta.label}: ${risk.statement}`;
              const pillTone =
                meta.tone === 'danger'
                  ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)] font-semibold'
                  : meta.tone === 'signal'
                    ? 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-semibold'
                    : 'bg-[var(--cc-positive-soft)]/70 border-[var(--cc-positive-border)]/60 text-[var(--cc-positive)]/85 font-medium';
              return (
                <span
                  key={risk.id}
                  data-line-risk={risk.id}
                  data-risk-status={risk.status}
                  title={accessibleLabel}
                  aria-label={accessibleLabel}
                  className={`inline-flex items-center gap-1 max-w-[300px] text-[10.5px] font-sans px-2 py-0.5 rounded border ${pillTone}`}
                >
                  {meta.tone === 'danger' ? (
                    <Flag className="w-3 h-3 shrink-0" aria-hidden="true" />
                  ) : meta.tone === 'signal' ? (
                    <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                  )}
                  <span className="shrink-0">{badgeLabel}</span>
                  <span
                    className={`font-normal truncate ${
                      meta.tone === 'positive' ? 'opacity-75' : 'opacity-90'
                    }`}
                  >
                    · {risk.statement}
                  </span>
                </span>
              );
            })}
          {qas?.map((qa) => {
            const isOpen = qa.status === 'unanswered';
            const pillTone = isOpen
              ? 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]'
              : 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)]';
            return (
              <span
                key={qa.id}
                data-line-qa={qa.id}
                title={`Q&A (${qa.status}): ${qa.question}`}
                className={`inline-flex items-center gap-1 max-w-[300px] text-[10.5px] font-sans font-semibold px-2 py-0.5 rounded border ${pillTone}`}
              >
                <HelpCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="shrink-0">{isOpen ? 'Open Q&A' : 'Q&A'}</span>
                <span className="font-normal opacity-90 truncate">· {qa.question}</span>
              </span>
            );
          })}
          {isLaser && (
            <span className="text-[10.5px] font-sans font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[var(--cc-accent)]">
              Pinned
            </span>
          )}
        </div>
      )}
    </div>
  );
});
