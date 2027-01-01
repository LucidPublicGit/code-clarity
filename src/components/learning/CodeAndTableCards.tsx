import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  CornerDownRight,
  Crosshair,
  Eye,
  Lightbulb,
  RotateCcw,
  X,
} from 'lucide-react';
import type { CodeAnchor, CodeExampleCallout, LearningBlock } from '@shared/schema';
import { highlightLine } from '@/lib/highlight';
import { renderInlineMarkdown } from '@/lib/markdown';
import {
  buildRecallKey,
  loadDocRecallMap,
  saveDocRecallEntry,
  subscribeRecallChanges,
  type RecallSelfGrade,
} from '@/lib/recallStore';
import { ScrollFadeRow } from '../ScrollAffordance';
import { formatCodeAnchorLabel } from './formatCodeAnchorLabel';
import { useCopyFeedback } from './useCopyFeedback';

const CALLOUT_TONE_STYLES: Record<
  NonNullable<CodeExampleCallout['tone']>,
  {
    rowClass: string;
    iconClass: string;
    label: string;
  }
> = {
  info: {
    rowClass:
      'border-l-[var(--cc-accent)] bg-[var(--cc-accent-soft)]/70 border-y-[var(--cc-accent-border)]/40 text-[var(--cc-text-primary)]',
    iconClass: 'text-[var(--cc-accent)]',
    label: 'Note',
  },
  warning: {
    rowClass:
      'border-l-[var(--cc-signal)] bg-[var(--cc-signal-soft)]/75 border-y-[var(--cc-signal-border)]/45 text-[var(--cc-text-primary)]',
    iconClass: 'text-[var(--cc-signal)]',
    label: 'Caution',
  },
  positive: {
    rowClass:
      'border-l-[var(--cc-positive)] bg-[var(--cc-positive-soft)]/70 border-y-[var(--cc-positive-border)]/40 text-[var(--cc-text-primary)]',
    iconClass: 'text-[var(--cc-positive)]',
    label: 'Good',
  },
};

function formatPinpointDirectionHint(pickedLine: number, targetLines: number[]): string {
  if (targetLines.length === 0) return `Not line ${pickedLine} — try another line.`;
  let closest = targetLines[0];
  let minDiff = Math.abs(closest - pickedLine);
  for (let i = 1; i < targetLines.length; i++) {
    const diff = Math.abs(targetLines[i] - pickedLine);
    if (diff < minDiff) {
      minDiff = diff;
      closest = targetLines[i];
    }
  }
  const direction = closest > pickedLine ? 'lower' : 'higher';
  return `Not line ${pickedLine} — look ~${minDiff} ${minDiff === 1 ? 'line' : 'lines'} ${direction}`;
}

export interface CodeExampleCardProps
  extends Extract<LearningBlock, { type: 'code-example' }> {
  onJumpToAnchor?: (anchor: CodeAnchor) => void;
  docId?: string;
  scopeKey?: string;
  blockIndex?: number;
  hideCardTitle?: boolean;
}

export function CodeExampleCard({
  title,
  caption,
  language,
  code,
  highlightLines,
  callouts,
  anchor,
  pinpointCheck,
  onJumpToAnchor,
  docId,
  scopeKey,
  blockIndex = 0,
  hideCardTitle = false,
}: CodeExampleCardProps) {
  const copyFeedback = useCopyFeedback(`${title} code snippet`);
  const lines = useMemo(() => code.replace(/\n$/, '').split('\n'), [code]);

  const recallId = useMemo(
    () =>
      pinpointCheck && scopeKey
        ? buildRecallKey(scopeKey, `pinpoint:${title}`, blockIndex)
        : undefined,
    [pinpointCheck, scopeKey, title, blockIndex]
  );

  const pinpointTargets = useMemo(() => {
    const list: number[] = [];
    if (pinpointCheck && Array.isArray(pinpointCheck.targetLines)) {
      for (const n of pinpointCheck.targetLines) {
        if (typeof n === 'number' && Number.isFinite(n)) {
          const clamped = Math.max(1, Math.min(Math.max(1, lines.length), Math.floor(n)));
          if (!list.includes(clamped)) list.push(clamped);
        }
      }
    }
    return list;
  }, [pinpointCheck, lines.length]);

  const pinpointTargetSet = useMemo(() => new Set(pinpointTargets), [pinpointTargets]);
  const hasPinpoint = Boolean(pinpointCheck && pinpointTargets.length > 0);

  const [savedGrade, setSavedGrade] = useState<RecallSelfGrade>(() => {
    if (!docId || !recallId) return 'none';
    return loadDocRecallMap(docId)[recallId]?.selfGrade ?? 'none';
  });
  const [pinpointActive, setPinpointActive] = useState(false);
  const [pinpointStatus, setPinpointStatus] = useState<'picking' | 'correct' | 'miss' | 'revealed'>(
    'picking'
  );
  const [pickedLine, setPickedLine] = useState<number | null>(null);
  const [attemptCount, setAttemptCount] = useState<number>(() => {
    if (!docId || !recallId) return 0;
    return loadDocRecallMap(docId)[recallId]?.attemptCount ?? 0;
  });
  const [showPinpointHint, setShowPinpointHint] = useState(false);
  const [activePinpointLine, setActivePinpointLine] = useState<number>(1);
  const lineRowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const pinpointToggleBtnRef = useRef<HTMLButtonElement | null>(null);

  const syncSavedPinpoint = useCallback(() => {
    if (!docId || !recallId) {
      setSavedGrade('none');
      return;
    }
    const existing = loadDocRecallMap(docId)[recallId];
    setSavedGrade(existing?.selfGrade ?? 'none');
    if (existing?.attemptCount !== undefined) {
      setAttemptCount(existing.attemptCount);
    }
  }, [docId, recallId]);

  useEffect(() => {
    setPinpointActive(false);
    setPinpointStatus('picking');
    setPickedLine(null);
    setShowPinpointHint(false);
    setActivePinpointLine(1);
    syncSavedPinpoint();
  }, [docId, recallId, syncSavedPinpoint]);

  useEffect(() => {
    if (!docId || !recallId) return;
    return subscribeRecallChanges(syncSavedPinpoint);
  }, [docId, recallId, syncSavedPinpoint]);

  const highlightSet = useMemo(() => {
    const set = new Set<number>();
    if (Array.isArray(highlightLines)) {
      for (const n of highlightLines) {
        if (typeof n === 'number' && Number.isFinite(n)) {
          set.add(Math.floor(n));
        }
      }
    }
    return set;
  }, [highlightLines]);

  const calloutsByLine = useMemo(() => {
    const map = new Map<number, CodeExampleCallout[]>();
    if (!Array.isArray(callouts) || lines.length === 0) return map;
    for (const item of callouts) {
      if (!item || typeof item.line !== 'number' || !Number.isFinite(item.line) || !item.text) {
        continue;
      }
      const targetLine = Math.max(1, Math.min(lines.length, Math.floor(item.line)));
      const bucket = map.get(targetLine);
      if (bucket) {
        bucket.push(item);
      } else {
        map.set(targetLine, [item]);
      }
    }
    return map;
  }, [callouts, lines.length]);

  const isPinpointHidingSpoilers =
    pinpointActive && (pinpointStatus === 'picking' || pinpointStatus === 'miss');
  const isPinpointResolved =
    pinpointActive && (pinpointStatus === 'correct' || pinpointStatus === 'revealed');
  const effectiveHighlightSet = isPinpointHidingSpoilers ? new Set<number>() : highlightSet;
  const hasHighlights = !pinpointActive && effectiveHighlightSet.size > 0;
  const anchorLabel = anchor ? formatCodeAnchorLabel(anchor) : null;

  const explanationAnchorLine = useMemo(() => {
    if (!isPinpointResolved) return null;
    if (pickedLine !== null && pinpointTargetSet.has(pickedLine)) return pickedLine;
    return pinpointTargets[pinpointTargets.length - 1] ?? null;
  }, [isPinpointResolved, pickedLine, pinpointTargetSet, pinpointTargets]);

  const effectivePinpointLine = Math.max(
    1,
    Math.min(Math.max(1, lines.length), activePinpointLine)
  );

  const exitPinpointMode = (returnFocus = false) => {
    setPinpointActive(false);
    setPinpointStatus('picking');
    setPickedLine(null);
    setShowPinpointHint(false);
    setActivePinpointLine(1);
    if (returnFocus) {
      pinpointToggleBtnRef.current?.focus();
    }
  };

  const handleTogglePinpoint = () => {
    if (pinpointActive) {
      exitPinpointMode(false);
      return;
    }
    setPinpointActive(true);
    setPinpointStatus('picking');
    setPickedLine(null);
    setShowPinpointHint(false);
    setActivePinpointLine(1);
  };

  const handlePickLine = (lineNum: number) => {
    if (!pinpointActive || !pinpointCheck || isPinpointResolved) return;
    const nextAttempts = attemptCount + 1;
    setAttemptCount(nextAttempts);
    setPickedLine(lineNum);

    if (pinpointTargetSet.has(lineNum)) {
      setPinpointStatus('correct');
      setSavedGrade('got-it');
      if (docId && recallId) {
        saveDocRecallEntry(docId, {
          id: recallId,
          label: title,
          prediction: `Line ${lineNum}`,
          selfGrade: 'got-it',
          selectedLine: lineNum,
          attemptCount: nextAttempts,
          updatedAt: new Date().toISOString(),
        });
      }
    } else {
      setPinpointStatus('miss');
    }
  };

  const handleRevealPinpoint = () => {
    if (!pinpointCheck) return;
    const targetLine = pinpointTargets[0] ?? null;
    setPinpointStatus('revealed');
    setPickedLine(targetLine);
    const nextGrade: RecallSelfGrade = savedGrade === 'got-it' ? 'got-it' : 'review';
    setSavedGrade(nextGrade);
    if (docId && recallId) {
      saveDocRecallEntry(docId, {
        id: recallId,
        label: title,
        prediction: targetLine ? `Revealed L${targetLine}` : 'Revealed',
        selfGrade: nextGrade,
        ...(targetLine ? { selectedLine: targetLine } : {}),
        ...(attemptCount > 0 ? { attemptCount } : {}),
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const handleRetryPinpoint = () => {
    setPinpointStatus('picking');
    setPickedLine(null);
  };

  const missDirectionHint =
    pinpointActive && pinpointStatus === 'miss' && pickedLine !== null
      ? formatPinpointDirectionHint(pickedLine, pinpointTargets)
      : null;

  return (
    <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] overflow-hidden">
      <div
        className={`px-4 border-b border-[var(--cc-border-subtle)] flex flex-wrap items-center gap-2 ${
          hideCardTitle
            ? `py-1.5 bg-[var(--cc-bg-code)] ${caption ? 'justify-between' : 'justify-end'}`
            : 'py-2 bg-[var(--cc-bg-shell)] justify-between'
        }`}
      >
        {!hideCardTitle ? (
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[var(--cc-text-primary)]">
              {renderInlineMarkdown(title)}
            </h3>
            {caption && (
              <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                {renderInlineMarkdown(caption)}
              </p>
            )}
          </div>
        ) : (
          caption && (
            <p className="text-xs text-[var(--cc-text-muted)] min-w-0">
              {renderInlineMarkdown(caption)}
            </p>
          )
        )}
        <div className="flex flex-wrap items-center gap-2 max-w-full">
          {anchor && onJumpToAnchor && anchorLabel && (
            <button
              type="button"
              onClick={() => onJumpToAnchor(anchor)}
              aria-label={`Jump to ${anchorLabel}`}
              className="cc-touch-pill inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] hover:opacity-90 transition-opacity"
            >
              <Code2 className="w-3 h-3 shrink-0" />
              <span className="max-w-[18rem] [overflow-wrap:anywhere]">{anchorLabel}</span>
              <ArrowUpRight className="w-3 h-3 shrink-0" />
            </button>
          )}
          {hasPinpoint && savedGrade === 'got-it' && (
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[var(--cc-positive)]">
              Verified
            </span>
          )}
          {hasPinpoint && savedGrade === 'review' && (
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)]">
              Review Quiz
            </span>
          )}
          <span className="text-[11px] font-mono uppercase px-2 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)]">
            {language}
          </span>
          {hasPinpoint && (
            <button
              ref={pinpointToggleBtnRef}
              type="button"
              onClick={handleTogglePinpoint}
              aria-pressed={pinpointActive}
              className={`cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                pinpointActive
                  ? 'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)] font-semibold'
                  : 'border-[var(--cc-violet-border)] bg-[var(--cc-bg-elevated)] text-[var(--cc-violet)] hover:bg-[var(--cc-violet-soft)]'
              }`}
            >
              <Crosshair className="w-3 h-3 shrink-0" />
              {pinpointActive ? 'Exit Pinpoint' : 'Pinpoint Check'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void copyFeedback.copy(code)}
            aria-label={`Copy ${title} code snippet`}
            className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs"
          >
            {copyFeedback.copied ? (
              <>
                <Check className="w-3 h-3 text-[var(--cc-positive)]" />
                Copied
              </>
            ) : copyFeedback.status === 'error' ? (
              <>
                <AlertTriangle className="w-3 h-3 text-[var(--cc-danger)]" />
                Copy failed
              </>
            ) : (
              <>
                <Copy className="w-3 h-3 text-[var(--cc-text-muted)]" />
                Copy
              </>
            )}
          </button>
        </div>
        <span className="sr-only" role="status" aria-live="polite">
          {copyFeedback.announcement}
        </span>
      </div>
      {pinpointActive && pinpointCheck && (
        <div
          role="status"
          aria-live="polite"
          className="px-4 py-2 border-b border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] space-y-1.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Crosshair className="w-3.5 h-3.5 text-[var(--cc-violet)] shrink-0" />
              <span className="font-medium text-[var(--cc-text-primary)]">
                {renderInlineMarkdown(pinpointCheck.prompt)}
              </span>
              {missDirectionHint && (
                <span className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] shrink-0">
                  {missDirectionHint}
                </span>
              )}
              {pinpointStatus === 'correct' && pickedLine !== null && (
                <span className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] shrink-0">
                  Correct · L{pickedLine}
                </span>
              )}
              {pinpointStatus === 'revealed' && (
                <span className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] shrink-0">
                  Revealed · L{pinpointTargets.join(', L')}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {pinpointCheck.hint && (
                <button
                  type="button"
                  onClick={() => setShowPinpointHint((v) => !v)}
                  aria-expanded={showPinpointHint}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                >
                  <Lightbulb className="w-3 h-3 text-[var(--cc-signal)]" />
                  {showPinpointHint ? 'Hide hint' : 'Hint'}
                </button>
              )}
              {!isPinpointResolved ? (
                <button
                  type="button"
                  onClick={handleRevealPinpoint}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                >
                  <Eye className="w-3 h-3 text-[var(--cc-accent)]" />
                  Reveal Answer
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRetryPinpoint}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                >
                  <RotateCcw className="w-3 h-3" />
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={handleTogglePinpoint}
                className="cc-btn-ghost cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[var(--cc-text-secondary)]"
              >
                <X className="w-3 h-3" />
                {isPinpointResolved ? 'Done' : 'Cancel'}
              </button>
            </div>
          </div>
          {showPinpointHint && pinpointCheck.hint && (
            <div className="rounded-md border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-2.5 py-1.5 text-[11.5px] text-[var(--cc-text-secondary)] leading-relaxed">
              {renderInlineMarkdown(pinpointCheck.hint)}
            </div>
          )}
        </div>
      )}
      {copyFeedback.status === 'error' && copyFeedback.errorMessage && (
        <div className="px-4 py-1.5 border-b border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[11px] text-[var(--cc-danger)]">
          Could not copy code snippet: {copyFeedback.errorMessage}
        </div>
      )}
      <ScrollFadeRow
        className="bg-[var(--cc-bg-code)]"
        scrollerClassName="py-3 font-mono text-xs leading-[1.65]"
        fadeFrom="from-[var(--cc-bg-code)]"
        depsKey={`${code.length}:${effectiveHighlightSet.size}:${calloutsByLine.size}:${pinpointActive}:${pinpointStatus}`}
      >
        <div className="min-w-max">
          {lines.map((line, i) => {
            const lineNum = i + 1;
            const isHighlighted = !pinpointActive && effectiveHighlightSet.has(lineNum);
            const isPinpointCorrect = isPinpointResolved && pinpointTargetSet.has(lineNum);
            const isPinpointMiss =
              pinpointActive && pinpointStatus === 'miss' && pickedLine === lineNum;
            const lineCallouts = isPinpointHidingSpoilers ? undefined : calloutsByLine.get(lineNum);

            const rowToneClass = isPinpointCorrect
              ? 'border-l-[var(--cc-positive)] bg-[var(--cc-positive-soft)]'
              : isPinpointMiss
                ? 'border-l-[var(--cc-signal)] bg-[var(--cc-signal-soft)]'
                : pinpointActive
                  ? 'border-l-transparent hover:bg-[var(--cc-violet-soft)]'
                  : isHighlighted
                    ? 'border-l-[var(--cc-accent)] bg-[var(--cc-accent-soft)]'
                    : hasHighlights
                      ? 'border-l-transparent opacity-80 hover:opacity-100 hover:bg-[var(--cc-bg-hover)]/40'
                      : 'border-l-transparent hover:bg-[var(--cc-bg-hover)]/40';

            const lineNumberClass = isPinpointCorrect
              ? 'text-[var(--cc-positive)] font-semibold'
              : isPinpointMiss
                ? 'text-[var(--cc-signal)] font-semibold'
                : isHighlighted
                  ? 'text-[var(--cc-accent)] font-semibold'
                  : 'text-[var(--cc-text-muted)]';

            return (
              <Fragment key={i}>
                <div
                  ref={(el) => {
                    if (el) lineRowRefs.current.set(lineNum, el);
                    else lineRowRefs.current.delete(lineNum);
                  }}
                  role={pinpointActive ? 'button' : undefined}
                  tabIndex={
                    pinpointActive ? (lineNum === effectivePinpointLine ? 0 : -1) : undefined
                  }
                  aria-label={
                    pinpointActive
                      ? `Select line ${lineNum}: ${line.trim().slice(0, 80) || 'blank line'}`
                      : undefined
                  }
                  data-line-number={lineNum}
                  data-highlighted={isHighlighted ? 'true' : undefined}
                  data-pinpoint-status={
                    isPinpointCorrect ? 'correct' : isPinpointMiss ? 'miss' : undefined
                  }
                  onFocus={pinpointActive ? () => setActivePinpointLine(lineNum) : undefined}
                  onClick={
                    pinpointActive
                      ? () => {
                          setActivePinpointLine(lineNum);
                          handlePickLine(lineNum);
                        }
                      : undefined
                  }
                  onKeyDown={
                    pinpointActive
                      ? (e) => {
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            const nextLine = Math.min(lines.length, lineNum + 1);
                            setActivePinpointLine(nextLine);
                            lineRowRefs.current.get(nextLine)?.focus();
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            const prevLine = Math.max(1, lineNum - 1);
                            setActivePinpointLine(prevLine);
                            lineRowRefs.current.get(prevLine)?.focus();
                          } else if (e.key === 'Home') {
                            e.preventDefault();
                            setActivePinpointLine(1);
                            lineRowRefs.current.get(1)?.focus();
                          } else if (e.key === 'End') {
                            e.preventDefault();
                            setActivePinpointLine(lines.length);
                            lineRowRefs.current.get(lines.length)?.focus();
                          } else if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setActivePinpointLine(lineNum);
                            handlePickLine(lineNum);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            exitPinpointMode(true);
                          }
                        }
                      : undefined
                  }
                  className={`flex pr-4 pl-3.5 border-l-2 transition-colors ${rowToneClass} ${
                    pinpointActive
                      ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--cc-violet)]'
                      : ''
                  }`}
                >
                  <span
                    className={`w-8 shrink-0 text-right pr-3 select-none tabular-nums ${lineNumberClass}`}
                  >
                    {lineNum}
                  </span>
                  <span
                    className="whitespace-pre"
                    dangerouslySetInnerHTML={{ __html: highlightLine(line, language) }}
                  />
                </div>
                {isPinpointMiss && missDirectionHint && (
                  <div
                    data-pinpoint-feedback="miss"
                    className="flex items-start gap-2 pl-12 pr-4 py-1.5 my-0.5 font-sans text-[11.5px] leading-relaxed border-l-2 border-y border-l-[var(--cc-signal)] bg-[var(--cc-signal-soft)]/80 border-y-[var(--cc-signal-border)]/45 text-[var(--cc-text-primary)]"
                  >
                    <Crosshair className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--cc-signal)]" />
                    <span className="whitespace-normal max-w-2xl">{missDirectionHint}</span>
                  </div>
                )}
                {isPinpointResolved &&
                  explanationAnchorLine === lineNum &&
                  pinpointCheck?.explanation && (
                    <div
                      data-pinpoint-feedback="correct"
                      className="flex items-start gap-2 pl-12 pr-4 py-1.5 my-0.5 font-sans text-[11.5px] leading-relaxed border-l-2 border-y border-l-[var(--cc-positive)] bg-[var(--cc-positive-soft)]/80 border-y-[var(--cc-positive-border)]/45 text-[var(--cc-text-primary)]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--cc-positive)]" />
                      <span className="whitespace-normal max-w-2xl">
                        {renderInlineMarkdown(pinpointCheck.explanation)}
                      </span>
                    </div>
                  )}
                {lineCallouts?.map((callout, cIdx) => {
                  const tone = callout.tone ?? 'info';
                  const toneStyle = CALLOUT_TONE_STYLES[tone] ?? CALLOUT_TONE_STYLES.info;
                  return (
                    <div
                      key={`${lineNum}-callout-${cIdx}`}
                      data-callout-line={lineNum}
                      data-callout-tone={tone}
                      className={`flex items-start gap-2 pl-12 pr-4 py-1.5 my-0.5 font-sans text-[11.5px] leading-relaxed border-l-2 border-y ${toneStyle.rowClass}`}
                    >
                      {tone === 'warning' ? (
                        <AlertTriangle className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${toneStyle.iconClass}`} />
                      ) : tone === 'positive' ? (
                        <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${toneStyle.iconClass}`} />
                      ) : (
                        <CornerDownRight className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${toneStyle.iconClass}`} />
                      )}
                      <span className="whitespace-normal max-w-2xl">
                        {renderInlineMarkdown(callout.text)}
                      </span>
                    </div>
                  );
                })}
              </Fragment>
            );
          })}
        </div>
      </ScrollFadeRow>
    </div>
  );
}

const COMPARISON_TONE_CLASS: Record<'neutral' | 'danger' | 'positive' | 'accent', string> = {
  neutral: 'text-[var(--cc-text-primary)]',
  danger: 'text-[var(--cc-danger)]',
  positive: 'text-[var(--cc-positive)]',
  accent: 'text-[var(--cc-accent)]',
};

export function ComparisonCard({
  title,
  leftLabel,
  rightLabel,
  leftTone = 'neutral',
  rightTone = 'accent',
  rows,
  hideCardTitle = false,
}: Extract<LearningBlock, { type: 'comparison' }> & { hideCardTitle?: boolean }) {
  return (
    <div
      data-scroll-landmark={title}
      className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden"
    >
      {!hideCardTitle && (
        <div className="px-4 py-2.5 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]">
          <h3 className="text-sm font-semibold text-[var(--cc-text-primary)]">
            {renderInlineMarkdown(title)}
          </h3>
        </div>
      )}
      <ScrollFadeRow
        fadeFrom="from-[var(--cc-bg-surface)]"
        showChevrons
        depsKey={rows.length}
      >
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)]">
              <th className="py-2.5 px-4 font-mono uppercase tracking-wider text-[11px] font-medium">
                Dimension
              </th>
              <th
                className={`py-2.5 px-4 font-mono uppercase tracking-wider text-[11px] font-medium ${COMPARISON_TONE_CLASS[leftTone]}`}
              >
                {leftLabel}
              </th>
              <th
                className={`py-2.5 px-4 font-mono uppercase tracking-wider text-[11px] font-medium ${COMPARISON_TONE_CLASS[rightTone]}`}
              >
                {rightLabel}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--cc-border-subtle)]">
            {rows.map((row, rowIdx) => (
              <tr key={`${row.aspect}-${rowIdx}`} className="hover:bg-[var(--cc-bg-hover)]/40">
                <td className="py-2.5 px-4 font-semibold text-[var(--cc-text-primary)] whitespace-nowrap">
                  {renderInlineMarkdown(row.aspect)}
                </td>
                <td className="py-2.5 px-4 text-[var(--cc-text-muted)] leading-relaxed">
                  {renderInlineMarkdown(row.left)}
                </td>
                <td className="py-2.5 px-4 text-[var(--cc-text-secondary)] leading-relaxed">
                  {renderInlineMarkdown(row.right)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollFadeRow>
    </div>
  );
}
