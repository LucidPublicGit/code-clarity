import {
  CheckCircle2,
  Clock,
  Flag,
  HelpCircle,
  MessageSquarePlus,
  Sparkles,
} from 'lucide-react';
import type { AssumptionItem, CodeFile, CodeLine, QAItem } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import {
  formatInlineRiskBadgeLabel,
  getRiskStatusMeta,
  sortRisksActionFirst,
} from '@shared/riskSemantics';
import { LineCallout } from '../code/LineCallout';
import { DEFAULT_RECHECK_REASON, type InlineQaDraft } from './types';

export function formatRiskSeverityLabel(severity: AssumptionItem['severity']): string {
  if (severity === 'high') return 'High Risk';
  if (severity === 'medium') return 'Med Risk';
  return 'Low Risk';
}

function formatSeverityTitle(severity: AssumptionItem['severity']): string {
  if (severity === 'high') return 'High';
  if (severity === 'medium') return 'Medium';
  return 'Low';
}

export function buildLineAskAiPayload(
  file: CodeFile,
  line: CodeLine
): { prompt: string; contextLabel: string } {
  const shortFileName = shortName(file.path) || file.path;
  const trimmed = line.text.trim();
  if (line.change === 'removed') {
    const anchorLine = line.oldLineNumber ?? line.lineNumber;
    return {
      prompt: `Why was this line removed (old line ${anchorLine} in ${shortFileName}): \`${trimmed}\` — what replaced it and could removing it introduce any regressions?`,
      contextLabel: `${shortFileName}:-L${anchorLine} (removed)`,
    };
  }
  return {
    prompt: `Explain line ${line.lineNumber} in ${shortFileName}: \`${trimmed}\` — why is it written this way and what happens at runtime?`,
    contextLabel: `${shortFileName}:${line.lineNumber}`,
  };
}

export function buildLineInlineQaDraft(file: CodeFile, line: CodeLine): InlineQaDraft {
  if (line.change === 'removed') {
    const anchorLine = line.oldLineNumber ?? line.lineNumber;
    const snippet = line.text.trim().slice(0, 64);
    return {
      file,
      lineNumber: anchorLine,
      question: snippet
        ? `Why was removed line ${anchorLine} (\`${snippet}\`) deleted?`
        : `Why was removed line ${anchorLine} deleted?`,
      answer: '',
    };
  }
  return {
    file,
    lineNumber: line.lineNumber,
    question: '',
    answer: '',
  };
}

export interface LineMetaBadgesProps {
  file: CodeFile;
  line: CodeLine;
  annotation?: { label: string; tone?: string };
  risks?: AssumptionItem[];
  qas?: QAItem[];
  isSelectedLine: boolean;
  variant: 'unified' | 'split';
  onPeekRisk: (riskId: string) => void;
  onPeekQa: (qaId: string) => void;
  onAskAboutCode: (prompt: string, contextLabel: string) => void;
  onOpenInlineQa: (draft: InlineQaDraft) => void;
}

export function LineMetaBadges({
  file,
  line,
  annotation,
  risks,
  qas,
  isSelectedLine,
  variant,
  onPeekRisk,
  onPeekQa,
  onAskAboutCode,
  onOpenInlineQa,
}: LineMetaBadgesProps) {
  const isSplit = variant === 'split';
  const isRemoved = line.change === 'removed';
  const anchorLine = isRemoved ? (line.oldLineNumber ?? line.lineNumber) : line.lineNumber;

  return (
    <>
      {/* 1. Line-anchored walkthrough callout (visually distinct from source code) */}
      {annotation && (
        <LineCallout
          lineNumber={anchorLine}
          label={annotation.label}
          tone={annotation.tone}
          compact={isSplit}
        />
      )}

      {/* 2. Anchored Risk pills with status-aware WCAG 1.4.1 cues (color + icon + explicit text) */}
      {risks &&
        sortRisksActionFirst(risks).map((risk) => {
          const meta = getRiskStatusMeta(risk.status);
          const badgeLabel = formatInlineRiskBadgeLabel(risk.severity, risk.status);
          const accessibleLabel = `${formatSeverityTitle(risk.severity)} severity · ${meta.label}: ${risk.statement}`;
          const pillTitle = risk.anchor?.needsRecheck
            ? `${accessibleLabel} — ${risk.anchor.recheckReason || DEFAULT_RECHECK_REASON}`
            : accessibleLabel;

          const toneClass =
            meta.tone === 'danger'
              ? 'font-semibold bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)] hover:border-[var(--cc-danger)]'
              : meta.tone === 'signal'
                ? 'font-semibold bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)] hover:border-[var(--cc-signal)]'
                : 'font-medium bg-[var(--cc-positive-soft)]/70 border-[var(--cc-positive-border)]/70 text-[var(--cc-positive)]/85 hover:border-[var(--cc-positive-border)] hover:text-[var(--cc-positive)]';

          const StatusIcon =
            meta.tone === 'danger' ? Flag : meta.tone === 'signal' ? Clock : CheckCircle2;

          return (
            <button
              key={risk.id}
              type="button"
              data-risk-status={risk.status}
              onClick={() => onPeekRisk(risk.id)}
              title={pillTitle}
              aria-label={accessibleLabel}
              className={`cc-touch-pill inline-flex items-center gap-1 text-[11px] font-sans px-2 py-0.5 rounded border transition-colors whitespace-nowrap ${toneClass}`}
            >
              <StatusIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{badgeLabel}</span>
              {risk.anchor?.needsRecheck && (
                <span
                  title={risk.anchor.recheckReason || DEFAULT_RECHECK_REASON}
                  className="ml-0.5 px-1 py-0.25 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[9.5px] font-semibold text-[var(--cc-signal)] leading-none"
                >
                  Re-check
                </span>
              )}
            </button>
          );
        })}

      {/* 3. Anchored Note pills */}
      {qas?.map((qa) => {
        const noteAccessibleLabel = `Note: ${qa.question}`;
        const noteTitle = qa.anchor?.needsRecheck
          ? `${noteAccessibleLabel} — ${qa.anchor.recheckReason || DEFAULT_RECHECK_REASON}`
          : noteAccessibleLabel;
        return (
          <button
            key={qa.id}
            type="button"
            onClick={() => onPeekQa(qa.id)}
            title={noteTitle}
            aria-label={noteAccessibleLabel}
            className="cc-touch-pill inline-flex items-center gap-1 text-[11px] font-sans font-semibold px-2 py-0.5 rounded bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[var(--cc-accent)] hover:border-[var(--cc-accent)] transition-colors whitespace-nowrap"
          >
            <HelpCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Note</span>
            {qa.anchor?.needsRecheck && (
              <span
                title={qa.anchor.recheckReason || DEFAULT_RECHECK_REASON}
                className="ml-0.5 px-1 py-0.25 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[9.5px] font-semibold text-[var(--cc-signal)] leading-none"
              >
                Re-check
              </span>
            )}
          </button>
        );
      })}

      {/* 4. Selected-line action buttons (Ask AI, Add Note) */}
      {isSelectedLine && (
        <div className="inline-flex flex-wrap items-center gap-1.5 max-w-full">
          {isRemoved && (
            <span className="text-[10.5px] font-mono font-medium px-1.5 py-0.5 rounded bg-[var(--cc-danger-soft)] border border-[var(--cc-danger-border)] text-[var(--cc-danger)] leading-none whitespace-nowrap">
              Removed L{anchorLine}
            </span>
          )}
          <button
            type="button"
            title={isRemoved ? 'Why was this line removed?' : undefined}
            aria-label={
              isRemoved
                ? `Ask AI: Why was removed line ${anchorLine} deleted?`
                : undefined
            }
            onClick={() => {
              const { prompt, contextLabel } = buildLineAskAiPayload(file, line);
              onAskAboutCode(prompt, contextLabel);
            }}
            className={`cc-touch-pill inline-flex items-center gap-1 font-sans font-medium bg-[var(--cc-bg-elevated)] text-[var(--cc-accent)] hover:bg-[var(--cc-bg-hover)] whitespace-nowrap ${
              isSplit
                ? 'px-2 py-0.5 rounded text-[11px] border border-[var(--cc-accent-border)]'
                : 'px-2.5 py-1 rounded-md text-xs border border-[var(--cc-accent-border)]'
            }`}
          >
            <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
            {isSplit
              ? 'Ask AI'
              : isRemoved
                ? `Ask AI · -L${anchorLine}`
                : `Ask AI · L${anchorLine}`}
          </button>
          <button
            type="button"
            title={isRemoved ? `Add Note anchored to line ${anchorLine} (removed)` : undefined}
            aria-label={isRemoved ? `Add Note for removed line ${anchorLine}` : undefined}
            onClick={() => onOpenInlineQa(buildLineInlineQaDraft(file, line))}
            className={`cc-touch-pill inline-flex items-center gap-1 font-sans font-medium bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] hover:bg-[var(--cc-bg-hover)] whitespace-nowrap ${
              isSplit
                ? 'px-2 py-0.5 rounded text-[11px] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
                : 'px-2.5 py-1 rounded-md text-xs text-[var(--cc-text-primary)]'
            }`}
          >
            <MessageSquarePlus className="w-3 h-3 shrink-0" aria-hidden="true" />
            Add Note
          </button>
        </div>
      )}
    </>
  );
}
