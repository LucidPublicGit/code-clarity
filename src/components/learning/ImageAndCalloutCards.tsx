import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Crosshair,
  ImageOff,
  Lightbulb,
  Maximize2,
  RotateCcw,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type { CodeAnchor, CodeFile, LearningBlock } from '@shared/schema';
import { sanitizeImageSrc } from '@shared/jsonUtils';
import type { ExternalPinpointRequest } from '@/components/debugger/types';
import { renderInlineMarkdown, RichProse } from '@/lib/markdown';
import {
  loadDocRecallMap,
  saveDocRecallEntry,
  subscribeRecallChanges,
  type RecallSelfGrade,
} from '@/lib/recallStore';
import { cn } from '@/lib/cn';
import { formatCodeAnchorLabel } from './formatCodeAnchorLabel';

export function MentalModelCard({
  title,
  analogy,
  explanation,
  keyInsight,
  hideCardTitle = false,
}: Extract<LearningBlock, { type: 'mental-model' }> & {
  hideCardTitle?: boolean;
}) {
  return (
    <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-5 space-y-3">
      {!hideCardTitle && (
        <h3 className="flex items-center gap-2 cc-eyebrow">
          <Sparkles aria-hidden="true" className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
          <span>Mental Model · {renderInlineMarkdown(title)}</span>
        </h3>
      )}
      <p className="font-display text-[15px] text-[var(--cc-text-primary)] font-medium leading-relaxed">
        {renderInlineMarkdown(analogy)}
      </p>
      <RichProse
        text={explanation}
        compact
        className="text-[13px] text-[var(--cc-text-secondary)] leading-relaxed"
      />
      <div className="rounded-lg border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)]/50 px-3.5 py-2.5 text-xs text-[var(--cc-text-primary)] leading-relaxed">
        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--cc-bg-surface)]/80 border border-[var(--cc-accent-border)] font-mono uppercase tracking-wider text-[10px] font-semibold text-[var(--cc-accent)] mr-2 align-middle">
          Key Insight
        </span>
        {renderInlineMarkdown(keyInsight)}
      </div>
    </div>
  );
}

function loadDocRecallState(
  docId: string | undefined,
  effectiveRecallId: string | undefined
): {
  prediction: string;
  selfGrade: RecallSelfGrade;
  selectedOptionId?: string;
  attemptCount?: number;
} {
  if (!docId || !effectiveRecallId) return { prediction: '', selfGrade: 'none' };

  const entry = loadDocRecallMap(docId)[effectiveRecallId];
  if (!entry) return { prediction: '', selfGrade: 'none' };
  return {
    prediction: entry.prediction,
    selfGrade: entry.selfGrade,
    selectedOptionId: entry.selectedOptionId,
    attemptCount: entry.attemptCount,
  };
}

type RecallState = {
  storageIdentity: string;
  prediction: string;
  selfGrade: RecallSelfGrade;
  revealed: boolean;
  selectedOptionId: string | null;
  mcqChecked: boolean;
  attemptCount: number;
};

export interface CalloutCardProps extends Extract<LearningBlock, { type: 'callout' }> {
  persistKey?: string;
  docId?: string;
  files?: CodeFile[];
  recallId?: string;
  onJumpToAnchor?: (anchor: CodeAnchor) => void;
  onStartPinpoint?: (request: ExternalPinpointRequest) => void;
  hideCardTitle?: boolean;
}

export function CalloutCard({
  variant,
  title,
  body,
  answer,
  anchor,
  checkKind,
  options,
  pinpoint,
  hint,
  persistKey,
  docId,
  files,
  recallId,
  onJumpToAnchor,
  onStartPinpoint,
  hideCardTitle = false,
}: CalloutCardProps) {
  const effectiveRecallId = recallId ?? persistKey;
  const storageIdentity = `${docId ?? ''}::${effectiveRecallId ?? ''}`;
  const predictionInputRef = useRef<HTMLInputElement | null>(null);
  const optionButtonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusRef = useRef(false);
  const [showHint, setShowHint] = useState(false);
  const answerPanelId = useId();

  const mcqOptions = useMemo(() => (Array.isArray(options) ? options : []), [options]);
  const isMcq = variant === 'check' && (mcqOptions.length >= 2 || (checkKind === 'mcq' && mcqOptions.length >= 2));

  // Never auto-spoil on mount/reload: revealed and mcqChecked always start false even if previously graded.
  const [recall, setRecall] = useState<RecallState>(() => {
    const initial = loadDocRecallState(docId, effectiveRecallId);
    return {
      storageIdentity,
      prediction: initial.prediction,
      selfGrade: initial.selfGrade,
      revealed: false,
      selectedOptionId: null,
      mcqChecked: false,
      attemptCount: initial.attemptCount ?? 0,
    };
  });

  useEffect(() => {
    setShowHint(false);
    setRecall((prev) => {
      if (prev.storageIdentity === storageIdentity) return prev;
      const loaded = loadDocRecallState(docId, effectiveRecallId);
      return {
        storageIdentity,
        prediction: loaded.prediction,
        selfGrade: loaded.selfGrade,
        revealed: false,
        selectedOptionId: null,
        mcqChecked: false,
        attemptCount: loaded.attemptCount ?? 0,
      };
    });
  }, [docId, effectiveRecallId, storageIdentity]);

  useEffect(() => {
    if (!docId || !effectiveRecallId) return;
    return subscribeRecallChanges(() => {
      const loaded = loadDocRecallState(docId, effectiveRecallId);
      setRecall((prev) => {
        const nextAttempts = loaded.attemptCount ?? prev.attemptCount;
        if (
          prev.storageIdentity === storageIdentity &&
          prev.prediction === loaded.prediction &&
          prev.selfGrade === loaded.selfGrade &&
          prev.attemptCount === nextAttempts
        ) {
          return prev;
        }
        return {
          ...prev,
          storageIdentity,
          prediction: loaded.prediction,
          selfGrade: loaded.selfGrade,
          attemptCount: nextAttempts,
        };
      });
    });
  }, [docId, effectiveRecallId, storageIdentity]);

  useEffect(() => {
    if (!recall.revealed && pendingFocusRef.current) {
      pendingFocusRef.current = false;
      const input = predictionInputRef.current;
      if (input) {
        input.focus();
        input.select();
      } else if (isMcq) {
        optionButtonsRef.current[0]?.focus();
      }
    }
  }, [recall.revealed, isMcq]);

  const persistRecall = useCallback(
    (
      nextPrediction: string,
      nextGrade: RecallSelfGrade,
      extras?: { selectedOptionId?: string; attemptCount?: number }
    ) => {
      if (!docId || !effectiveRecallId) return;
      saveDocRecallEntry(docId, {
        id: effectiveRecallId,
        label: title,
        prediction: nextPrediction,
        selfGrade: nextGrade,
        updatedAt: new Date().toISOString(),
        ...(extras?.selectedOptionId ? { selectedOptionId: extras.selectedOptionId } : {}),
        ...(extras?.attemptCount !== undefined ? { attemptCount: extras.attemptCount } : {}),
      });
    },
    [docId, effectiveRecallId, title]
  );

  const handlePredictionChange = (nextPrediction: string) => {
    const currentGrade = recall.selfGrade;
    setRecall((prev) => ({ ...prev, prediction: nextPrediction }));
    persistRecall(nextPrediction, currentGrade, {
      selectedOptionId: recall.selectedOptionId ?? undefined,
      attemptCount: recall.attemptCount > 0 ? recall.attemptCount : undefined,
    });
  };

  const handleSelfGradeChange = (nextGrade: RecallSelfGrade) => {
    const currentPrediction = recall.prediction;
    setRecall((prev) => ({ ...prev, selfGrade: nextGrade }));
    persistRecall(currentPrediction, nextGrade, {
      selectedOptionId: recall.selectedOptionId ?? undefined,
      attemptCount: recall.attemptCount > 0 ? recall.attemptCount : undefined,
    });
  };

  const handleCheckMcqAnswer = () => {
    if (!isMcq || !recall.selectedOptionId) return;
    const selectedOpt = mcqOptions.find((o) => o.id === recall.selectedOptionId);
    if (!selectedOpt) return;
    const nextAttempts = recall.attemptCount + 1;
    const nextGrade: RecallSelfGrade = selectedOpt.isCorrect ? 'got-it' : 'review';
    setRecall((prev) => ({
      ...prev,
      prediction: selectedOpt.label,
      selfGrade: nextGrade,
      mcqChecked: true,
      revealed: true,
      attemptCount: nextAttempts,
    }));
    persistRecall(selectedOpt.label, nextGrade, {
      selectedOptionId: selectedOpt.id,
      attemptCount: nextAttempts,
    });
  };

  const handleRetry = () => {
    if (isMcq) {
      pendingFocusRef.current = true;
      setRecall((prev) => ({
        ...prev,
        selectedOptionId: null,
        mcqChecked: false,
        revealed: false,
      }));
      return;
    }
    if (!recall.revealed) {
      const input = predictionInputRef.current;
      if (input) {
        input.focus();
        input.select();
      }
      return;
    }
    pendingFocusRef.current = true;
    setRecall((prev) => ({ ...prev, revealed: false }));
  };

  const { revealed, prediction, selfGrade, selectedOptionId, mcqChecked } = recall;

  const styles = {
    tip: {
      surface: 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)]/45',
      icon: <Lightbulb className="w-4 h-4 text-[var(--cc-accent)] shrink-0 mt-0.5" />,
      label: 'Note',
    },
    warning: {
      surface: 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)]/45',
      icon: <AlertTriangle className="w-4 h-4 text-[var(--cc-signal)] shrink-0 mt-0.5" />,
      label: 'Caution',
    },
    pitfall: {
      surface: 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)]/45',
      icon: <AlertTriangle className="w-4 h-4 text-[var(--cc-danger)] shrink-0 mt-0.5" />,
      label: 'Pitfall',
    },
    check: {
      surface: 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)]/35',
      icon: <CheckCircle2 className="w-4 h-4 text-[var(--cc-positive)] shrink-0 mt-0.5" />,
      label: 'Active Recall',
    },
  }[variant];

  const anchorLabel = anchor ? formatCodeAnchorLabel(anchor) : null;
  const pinpointFileId =
    pinpoint?.fileId ||
    anchor?.fileId ||
    (anchor?.filePath
      ? files?.find((f) => f.path === anchor.filePath || f.id === anchor.filePath)?.id
      : undefined) ||
    anchor?.filePath ||
    '';
  const pinpointJumpAnchor: CodeAnchor | null = useMemo(() => {
    if (variant !== 'check' || !pinpoint) return null;
    const fileId = pinpoint.fileId || anchor?.fileId;
    const filePath = anchor?.filePath;
    if (!fileId && !filePath) return null;
    return {
      fileId,
      filePath,
      label: 'Pinpoint in Debugger',
    };
  }, [variant, pinpoint, anchor]);

  const canPinpoint =
    variant === 'check' &&
    Boolean(pinpoint) &&
    Boolean((onStartPinpoint && pinpointFileId) || (pinpointJumpAnchor && onJumpToAnchor));

  const handleTriggerPinpoint = () => {
    if (!pinpoint) return;
    if (onStartPinpoint && pinpointFileId) {
      const recallKey = effectiveRecallId || title;
      onStartPinpoint({
        id: `callout-${recallKey}-${Date.now()}`,
        recallKey,
        prompt: body || title,
        fileId: pinpointFileId,
        targetLines: pinpoint.targetLines,
        tolerance: pinpoint.tolerance ?? 0,
        explanation: answer || body,
        hint,
        label: title,
      });
      return;
    }
    if (pinpointJumpAnchor && onJumpToAnchor) {
      onJumpToAnchor(pinpointJumpAnchor);
    }
  };

  const selectedOptionIndex = selectedOptionId
    ? mcqOptions.findIndex((o) => o.id === selectedOptionId)
    : -1;
  const selectedOption = selectedOptionIndex >= 0 ? mcqOptions[selectedOptionIndex] : null;
  const correctOptions = mcqOptions
    .map((option, idx) => ({ option, idx, letter: String.fromCharCode(65 + idx) }))
    .filter((entry) => entry.option.isCorrect);

  const hasMetadataActions =
    Boolean(anchor && onJumpToAnchor && anchorLabel) ||
    selfGrade === 'got-it' ||
    selfGrade === 'review';

  return (
    <div
      className={cn(
        'rounded-xl border p-4',
        styles.surface
      )}
    >
      <div className="flex items-start gap-3">
        {styles.icon}
        <div className="flex-1 min-w-0">
          {(!hideCardTitle || hasMetadataActions) && (
            <div
              className={cn(
                'flex flex-wrap items-center gap-2',
                hideCardTitle ? 'mb-1.5' : 'justify-between'
              )}
            >
              {!hideCardTitle && (
                <h3 className="text-sm font-semibold text-[var(--cc-text-primary)]">
                  {renderInlineMarkdown(title)}
                </h3>
              )}
              {hasMetadataActions && (
                <div className="flex flex-wrap items-center gap-1.5">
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
                  {selfGrade === 'got-it' && (
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[var(--cc-positive)]">
                      Verified
                    </span>
                  )}
                  {selfGrade === 'review' && (
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)]">
                      Review Quiz
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
          <RichProse
            text={body}
            compact
            className={cn(
              'text-[13px] text-[var(--cc-text-secondary)] leading-relaxed',
              !hideCardTitle && 'mt-1'
            )}
          />

          {variant === 'check' && hint && (
            <div className="mt-2.5 space-y-1.5">
              <button
                type="button"
                onClick={() => setShowHint((v) => !v)}
                aria-expanded={showHint}
                className="cc-touch-pill inline-flex items-center gap-1 text-xs font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] transition-colors"
              >
                <Lightbulb className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0" />
                {showHint ? 'Hide hint' : 'Show hint'}
              </button>
              {showHint && (
                <div className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-3 py-2 text-xs text-[var(--cc-text-secondary)] leading-relaxed">
                  {renderInlineMarkdown(hint)}
                </div>
              )}
            </div>
          )}

          {isMcq ? (
            <div className="mt-3 space-y-2.5">
              {!revealed && !mcqChecked && selfGrade !== 'none' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] px-3 py-1.5 text-xs">
                  <span className="text-[var(--cc-text-secondary)]">
                    Completed ({selfGrade === 'got-it' ? 'Correct' : 'Needs review'})
                  </span>
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="cc-touch-pill inline-flex min-h-7 items-center gap-1 px-2 text-xs font-medium text-[var(--cc-accent)] hover:underline"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Retry
                  </button>
                </div>
              )}

              <div role="group" aria-label={title} className="space-y-1.5">
                {mcqOptions.map((option, idx) => {
                  const letter = String.fromCharCode(65 + idx);
                  const isSelected = selectedOptionId === option.id;
                  const showOutcome = mcqChecked || revealed;
                  const isCorrectOpt = option.isCorrect;
                  const isWrongSelected = showOutcome && isSelected && !isCorrectOpt;
                  const isCorrectShown = showOutcome && isCorrectOpt;

                  return (
                    <button
                      key={option.id}
                      ref={(el) => {
                        optionButtonsRef.current[idx] = el;
                      }}
                      type="button"
                      aria-pressed={isSelected}
                      disabled={showOutcome}
                      onClick={() =>
                        setRecall((prev) => ({
                          ...prev,
                          selectedOptionId: option.id,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                          e.preventDefault();
                          const next = (idx + 1) % mcqOptions.length;
                          optionButtonsRef.current[next]?.focus();
                        } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                          e.preventDefault();
                          const prev = (idx - 1 + mcqOptions.length) % mcqOptions.length;
                          optionButtonsRef.current[prev]?.focus();
                        }
                      }}
                      className={cn(
                        'w-full min-h-[38px] text-left rounded-lg border px-3 py-2 flex items-start gap-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-accent)]',
                        isCorrectShown
                          ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-text-primary)]'
                          : isWrongSelected
                            ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-text-primary)]'
                            : showOutcome
                              ? 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] opacity-65'
                              : isSelected
                                ? 'border-[var(--cc-accent)] bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)]'
                                : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                      )}
                    >
                      <span
                        className={cn(
                          'w-5 h-5 rounded-md font-mono text-[11px] font-semibold inline-flex items-center justify-center shrink-0 mt-0.5 border',
                          isCorrectShown
                            ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                            : isWrongSelected
                              ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)]'
                              : isSelected
                                ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                                : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)]'
                        )}
                      >
                        {letter}
                      </span>
                      <span className="flex-1 min-w-0 leading-relaxed">
                        {renderInlineMarkdown(option.label, { glossary: false })}
                      </span>
                      {isCorrectShown && (
                        <CheckCircle2 className="w-4 h-4 text-[var(--cc-positive)] shrink-0 mt-0.5" />
                      )}
                      {isWrongSelected && (
                        <XCircle className="w-4 h-4 text-[var(--cc-danger)] shrink-0 mt-0.5" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {!(mcqChecked || revealed) ? (
                  <>
                    <button
                      type="button"
                      disabled={!selectedOptionId}
                      onClick={handleCheckMcqAnswer}
                      className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Check Answer
                    </button>
                    <button
                      type="button"
                      aria-expanded={revealed}
                      aria-controls={answerPanelId}
                      onClick={() => setRecall((prev) => ({ ...prev, revealed: true }))}
                      className="cc-touch-pill inline-flex items-center gap-1 text-xs font-medium text-[var(--cc-accent)] hover:underline"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                      Reveal answer
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="cc-touch-pill inline-flex items-center gap-1 text-xs font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Retry / Re-test
                  </button>
                )}
                {canPinpoint && (
                  <button
                    type="button"
                    onClick={handleTriggerPinpoint}
                    className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-[var(--cc-violet)]"
                  >
                    <Crosshair className="w-3.5 h-3.5 shrink-0" />
                    Pinpoint in Debugger
                  </button>
                )}
              </div>

              <div
                id={answerPanelId}
                hidden={!(mcqChecked || revealed)}
                className={
                  mcqChecked || revealed
                    ? 'rounded-lg bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] p-3.5 space-y-2.5 text-[13px] text-[var(--cc-text-primary)] leading-relaxed'
                    : undefined
                }
              >
                {(mcqChecked || revealed) && (
                  <>
                  {selectedOption && (
                    <div
                      role="status"
                      aria-live="polite"
                      className={cn(
                        'text-xs font-semibold flex items-center gap-1.5',
                        selectedOption.isCorrect
                          ? 'text-[var(--cc-positive)]'
                          : 'text-[var(--cc-danger)]'
                      )}
                    >
                      {selectedOption.isCorrect ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          Correct ({String.fromCharCode(65 + selectedOptionIndex)})
                        </>
                      ) : (
                        <>
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                          Not quite ({String.fromCharCode(65 + selectedOptionIndex)})
                        </>
                      )}
                    </div>
                  )}

                  {selectedOption && selectedOption.explanation && (
                    <div
                      className={cn(
                        'rounded-md border px-2.5 py-2 text-xs leading-relaxed',
                        selectedOption.isCorrect
                          ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-text-primary)]'
                          : 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-text-primary)]'
                      )}
                    >
                      <span className="font-mono font-semibold mr-1.5">
                        Option {String.fromCharCode(65 + selectedOptionIndex)}:
                      </span>
                      {renderInlineMarkdown(selectedOption.explanation)}
                    </div>
                  )}

                  {(!selectedOption || !selectedOption.isCorrect) &&
                    correctOptions.map(({ option, letter }) => (
                      <div
                        key={option.id}
                        className="rounded-md border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] px-2.5 py-2 text-xs text-[var(--cc-text-primary)] leading-relaxed"
                      >
                        <div className="font-mono text-[11px] font-semibold text-[var(--cc-positive)] mb-0.5">
                          Correct answer ({letter}): {renderInlineMarkdown(option.label)}
                        </div>
                        {option.explanation && (
                          <div>{renderInlineMarkdown(option.explanation)}</div>
                        )}
                      </div>
                    ))}

                  {answer && <RichProse text={answer} compact />}
                  </>
                )}
              </div>
            </div>
          ) : answer ? (
            <div className="mt-3 space-y-2.5">
              {variant === 'check' && !revealed && (
                <input
                  ref={predictionInputRef}
                  type="text"
                  aria-label="Prediction before revealing answer"
                  value={prediction}
                  onChange={(e) => handlePredictionChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      setRecall((prev) => ({ ...prev, revealed: true }));
                    }
                  }}
                  placeholder="Optional: jot your quick prediction before revealing…"
                  className="cc-input w-full px-3 py-1.5 text-xs"
                />
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  aria-expanded={revealed}
                  aria-controls={answerPanelId}
                  onClick={() => setRecall((prev) => ({ ...prev, revealed: !prev.revealed }))}
                  className="cc-touch-pill inline-flex items-center gap-1.5 text-xs font-medium text-[var(--cc-accent)] hover:underline"
                >
                  {revealed ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  {revealed ? 'Hide answer' : 'Reveal answer'}
                </button>
                {canPinpoint && (
                  <button
                    type="button"
                    onClick={handleTriggerPinpoint}
                    className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-[var(--cc-violet)]"
                  >
                    <Crosshair className="w-3.5 h-3.5 shrink-0" />
                    Pinpoint in Debugger
                  </button>
                )}
                {variant === 'check' && (revealed || selfGrade !== 'none') && (
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="cc-touch-pill inline-flex items-center gap-1 text-xs font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Retry / Re-test
                  </button>
                )}
              </div>
              <div
                id={answerPanelId}
                hidden={!revealed}
                className={
                  revealed
                    ? 'rounded-lg bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] p-3.5 space-y-2.5 text-[13px] text-[var(--cc-text-primary)] leading-relaxed'
                    : undefined
                }
              >
                {revealed && (
                  <>
                  {prediction.trim() && (
                    <div className="text-xs text-[var(--cc-text-muted)] border-b border-[var(--cc-border-subtle)] pb-2">
                      <span className="font-semibold text-[var(--cc-text-secondary)]">
                        Your prediction:{' '}
                      </span>
                      {prediction.trim()}
                    </div>
                  )}
                  <RichProse text={answer} compact />
                  {variant === 'check' && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--cc-border-subtle)]">
                      <span className="text-xs text-[var(--cc-text-muted)]">Self-check:</span>
                      <button
                        type="button"
                        aria-pressed={selfGrade === 'got-it'}
                        onClick={() => handleSelfGradeChange('got-it')}
                        className={cn(
                          'cc-touch-pill text-xs px-2.5 py-1 rounded-md border transition-colors',
                          selfGrade === 'got-it'
                            ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] font-semibold'
                            : 'border-[var(--cc-border-default)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)]'
                        )}
                      >
                        Got it
                      </button>
                      <button
                        type="button"
                        aria-pressed={selfGrade === 'review'}
                        onClick={() => handleSelfGradeChange('review')}
                        className={cn(
                          'cc-touch-pill inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-md border transition-colors',
                          selfGrade === 'review'
                            ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold'
                            : 'border-[var(--cc-border-default)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)]'
                        )}
                      >
                        <RotateCcw className="w-3 h-3" />
                        Review again
                      </button>
                    </div>
                  )}
                  </>
                )}
              </div>
            </div>
          ) : canPinpoint ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTriggerPinpoint}
                className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-[var(--cc-violet)]"
              >
                <Crosshair className="w-3.5 h-3.5 shrink-0" />
                Pinpoint in Debugger
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const IMAGE_LIGHTBOX_FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getImageLightboxFocusables(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(IMAGE_LIGHTBOX_FOCUSABLE_SELECTOR)
  ).filter(
    (el) =>
      !el.hidden &&
      el.style.display !== 'none' &&
      !el.hasAttribute('data-base-ui-focus-guard') &&
      !el.closest('[aria-hidden="true"]')
  );
}

export function ImageCard({
  title,
  src,
  alt,
  caption,
  hideCardTitle = false,
}: Extract<LearningBlock, { type: 'image' }> & { hideCardTitle?: boolean }) {
  const safeSrc = useMemo(() => sanitizeImageSrc(src), [src]);
  const [loadError, setLoadError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const invokerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setLoadError(false);
  }, [safeSrc]);

  const canRenderImage = Boolean(safeSrc) && !loadError;
  const isLightboxOpen = expanded && canRenderImage && Boolean(safeSrc);

  const openLightbox = useCallback((triggerEl?: HTMLElement | null) => {
    invokerRef.current = triggerEl ?? (document.activeElement as HTMLElement | null);
    setExpanded(true);
  }, []);

  const focusLightbox = useCallback((container: HTMLDivElement | null) => {
    if (!container) return;
    if (container.contains(document.activeElement)) return;
    const focusables = getImageLightboxFocusables(container);
    if (focusables.length > 0) {
      focusables[0].focus();
    } else {
      container.focus();
    }
  }, []);

  const handlePopupRef = useCallback(
    (node: HTMLDivElement | null) => {
      popupRef.current = node;
      focusLightbox(node);
    },
    [focusLightbox]
  );

  useEffect(() => {
    if (!isLightboxOpen) return;

    const previouslyFocused =
      invokerRef.current ?? (document.activeElement as HTMLElement | null);
    invokerRef.current = previouslyFocused;

    focusLightbox(popupRef.current);
    const raf = window.requestAnimationFrame(() => focusLightbox(popupRef.current));

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setExpanded(false);
        return;
      }

      if (e.key === 'Tab') {
        const container = popupRef.current;
        if (!container) return;
        const focusables = getImageLightboxFocusables(container);
        if (focusables.length === 0) {
          e.preventDefault();
          e.stopPropagation();
          container.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !container.contains(active)) {
            e.preventDefault();
            e.stopPropagation();
            last.focus();
          }
        } else if (!active || active === last || !container.contains(active)) {
          e.preventDefault();
          e.stopPropagation();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', handleKeyDown, true);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [isLightboxOpen, focusLightbox]);

  return (
    <>
      <figure className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden">
        {!hideCardTitle && (
          <div className="px-4 py-2.5 bg-[var(--cc-bg-shell)] border-b border-[var(--cc-border-subtle)] flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--cc-text-primary)] truncate">
              {renderInlineMarkdown(title, { glossary: false })}
            </h3>
            {canRenderImage && (
              <button
                type="button"
                onClick={(e) => openLightbox(e.currentTarget)}
                aria-label={`Expand ${title} image`}
                title="Expand image full screen"
                className="cc-btn-secondary cc-touch-target p-1.5 inline-flex items-center justify-center shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5 text-[var(--cc-text-secondary)]" />
              </button>
            )}
          </div>
        )}
        <div className="p-3 bg-[var(--cc-bg-code)] flex justify-center">
          {canRenderImage && safeSrc ? (
            <button
              type="button"
              onClick={(e) => openLightbox(e.currentTarget)}
              aria-label={`Open ${title} in lightbox`}
              className="group relative rounded-lg overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cc-bg-code)] cursor-zoom-in"
            >
              <img
                src={safeSrc}
                alt={alt}
                onError={() => setLoadError(true)}
                className="max-h-96 rounded-lg object-contain border border-[var(--cc-border-subtle)] transition-opacity group-hover:opacity-95"
              />
            </button>
          ) : (
            <div className="w-full py-8 px-4 rounded-lg border border-dashed border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] flex flex-col items-center justify-center gap-2 text-center">
              <ImageOff className="w-5 h-5 text-[var(--cc-text-muted)]" />
              <div className="text-xs font-medium text-[var(--cc-text-secondary)]">
                Image unavailable
              </div>
              <p className="text-[11px] text-[var(--cc-text-muted)] max-w-sm">
                {loadError
                  ? 'This image failed to load. Check that the URL or asset path is reachable.'
                  : src.trim()
                    ? 'This image URL was blocked because it is not a supported http(s), relative path, or raster base64 data URI.'
                    : 'No image URL has been provided yet.'}
              </p>
            </div>
          )}
        </div>
        {caption && (
          <figcaption className="px-4 py-2 text-xs text-[var(--cc-text-muted)] border-t border-[var(--cc-border-subtle)]">
            {caption}
          </figcaption>
        )}
      </figure>

      <Dialog.Root
        open={isLightboxOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setExpanded(false);
        }}
      >
        {isLightboxOpen && safeSrc && (
          <Dialog.Portal>
            <Dialog.Backdrop className="cc-animate-fade fixed inset-0 z-[65] bg-[var(--cc-scrim)] backdrop-blur-sm" />
            <Dialog.Viewport className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-8">
              <Dialog.Popup
                ref={handlePopupRef}
                tabIndex={-1}
                aria-modal="true"
                data-cc-nested-lightbox="true"
                finalFocus={invokerRef}
                className="cc-animate-modal w-full max-w-5xl max-h-[88dvh] rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl flex flex-col overflow-hidden outline-none"
              >
                <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Dialog.Title className="text-sm font-semibold text-[var(--cc-text-primary)] truncate">
                      <span className="sr-only">Expanded image: </span>
                      {title}
                    </Dialog.Title>
                    {caption && (
                      <Dialog.Description className="text-xs text-[var(--cc-text-muted)] truncate">
                        {caption}
                      </Dialog.Description>
                    )}
                  </div>
                  <Dialog.Close
                    aria-label="Close expanded image"
                    className="cc-btn-ghost cc-touch-target p-1.5 inline-flex items-center justify-center shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </Dialog.Close>
                </div>
                <div className="flex-1 min-h-0 overflow-auto cc-overscroll-contain p-4 sm:p-6 cc-dot-grid flex items-center justify-center">
                  <img
                    src={safeSrc}
                    alt={alt}
                    className="max-w-full max-h-[74dvh] rounded-lg object-contain border border-[var(--cc-border-subtle)] shadow-lg"
                  />
                </div>
              </Dialog.Popup>
            </Dialog.Viewport>
          </Dialog.Portal>
        )}
      </Dialog.Root>
    </>
  );
}
