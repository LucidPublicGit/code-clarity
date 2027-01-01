import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Crosshair,
  Eye,
  FileCode2,
  Lightbulb,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import type { TraceStep } from '@shared/schema';
import { RichProse, renderInlineMarkdown } from '@/lib/markdown';
import {
  loadDocRecallMap,
  saveDocRecallEntry,
  subscribeRecallChanges,
} from '@/lib/recallStore';
import { formatPinpointDirectionHint } from '@/components/debugger/types';

export interface PredictVerifyPinpointState {
  active: boolean;
  status: 'picking' | 'miss' | 'correct' | 'revealed';
  pickedLine: number | null;
  targetLines: number[];
  explanation?: string;
  crossFileLabel?: string;
}

export interface PredictVerifyCardProps {
  docId: string;
  recallEntryId: string;
  recallLabel: string;
  resetKey: string;
  checkPrompt: NonNullable<TraceStep['checkPrompt']>;
  fallbackLine?: number;
  predictMode?: boolean;
  stepRevealed?: boolean;
  pinpoint?: PredictVerifyPinpointState | null;
  hasPinpointCheck?: boolean;
  canRevealBeforePinpoint?: boolean;
  variant?: 'debugger' | 'presentation';
  onRevealStep?: () => void;
  onStartPinpoint?: () => void;
  onRevealPinpoint?: () => void;
  onRetryPinpoint?: () => void;
  onCancelPinpoint?: () => void;
  onResolvedChange?: (resolved: boolean) => void;
}

export function PredictVerifyCard({
  docId,
  recallEntryId,
  recallLabel,
  resetKey,
  checkPrompt,
  fallbackLine,
  predictMode = false,
  stepRevealed = false,
  pinpoint = null,
  hasPinpointCheck = false,
  canRevealBeforePinpoint = false,
  variant = 'debugger',
  onRevealStep,
  onStartPinpoint,
  onRevealPinpoint,
  onRetryPinpoint,
  onCancelPinpoint,
  onResolvedChange,
}: PredictVerifyCardProps) {
  const isPresentation = variant === 'presentation';
  const isMasked = Boolean(predictMode && !stepRevealed);
  const checkOptions = useMemo(
    () => (Array.isArray(checkPrompt.options) ? checkPrompt.options : []),
    [checkPrompt.options]
  );
  const isMcqCheck = checkOptions.length >= 2;
  const isPinpointActive = Boolean(hasPinpointCheck && pinpoint?.active);
  const isPinpointPicking = Boolean(
    isPinpointActive && (pinpoint!.status === 'picking' || pinpoint!.status === 'miss')
  );
  const isPinpointResolved = Boolean(
    isPinpointActive && (pinpoint!.status === 'correct' || pinpoint!.status === 'revealed')
  );

  const [predictionDraft, setPredictionDraft] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [checkAnswerRevealed, setCheckAnswerRevealed] = useState(false);
  const [savedGrade, setSavedGrade] = useState<'got-it' | 'review' | null>(null);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [mcqSubmitted, setMcqSubmitted] = useState(false);
  const [attemptCount, setAttemptCount] = useState(0);

  const mcqOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const predictionDraftRef = useRef(predictionDraft);
  predictionDraftRef.current = predictionDraft;
  const savedGradeRef = useRef(savedGrade);
  savedGradeRef.current = savedGrade;
  const prevResetKeyRef = useRef(resetKey);
  const prevStepRevealedRef = useRef(stepRevealed);

  const syncSavedRecall = useCallback(() => {
    if (!docId || !recallEntryId) {
      setSavedGrade(null);
      setPredictionDraft('');
      setAttemptCount(0);
      return;
    }
    const existing = loadDocRecallMap(docId)[recallEntryId];
    setSavedGrade(
      existing && (existing.selfGrade === 'got-it' || existing.selfGrade === 'review')
        ? existing.selfGrade
        : null
    );
    setPredictionDraft(existing?.prediction ?? '');
    setAttemptCount(existing?.attemptCount ?? 0);
  }, [docId, recallEntryId]);

  // Reset transient check state when step / check prompt changes
  useEffect(() => {
    setShowHint(false);
    setCheckAnswerRevealed(false);
    setSelectedOptionId(null);
    setMcqSubmitted(false);
    syncSavedRecall();
  }, [docId, resetKey, recallEntryId, syncSavedRecall]);

  useEffect(() => {
    return subscribeRecallChanges(syncSavedRecall);
  }, [syncSavedRecall]);

  const persistDraftIfPresent = useCallback(
    (draftText?: string) => {
      const trimmed = (draftText ?? predictionDraftRef.current).trim();
      if (!trimmed || !docId || !recallEntryId) return;
      const existing = loadDocRecallMap(docId)[recallEntryId];
      saveDocRecallEntry(docId, {
        id: recallEntryId,
        label: recallLabel,
        prediction: trimmed,
        selfGrade: existing?.selfGrade ?? savedGradeRef.current ?? 'none',
        ...(existing?.selectedOptionId ? { selectedOptionId: existing.selectedOptionId } : {}),
        ...(existing?.selectedLine !== undefined ? { selectedLine: existing.selectedLine } : {}),
        ...(existing?.attemptCount !== undefined ? { attemptCount: existing.attemptCount } : {}),
        updatedAt: new Date().toISOString(),
      });
    },
    [docId, recallEntryId, recallLabel]
  );

  // When stepRevealed transitions false -> true via parent "Reveal Step State",
  // persist any typed draft and reveal free-text answer without spoiling MCQ or pinpoint checks.
  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      prevStepRevealedRef.current = stepRevealed;
      return;
    }
    const wasRevealed = prevStepRevealedRef.current;
    prevStepRevealedRef.current = stepRevealed;
    if (!wasRevealed && stepRevealed) {
      persistDraftIfPresent();
      if (!isMcqCheck && !hasPinpointCheck && !isPinpointPicking) {
        setCheckAnswerRevealed(true);
      }
    }
  }, [
    resetKey,
    stepRevealed,
    persistDraftIfPresent,
    isMcqCheck,
    hasPinpointCheck,
    isPinpointPicking,
  ]);

  const isCheckAnswerVisible = checkAnswerRevealed && !isMasked;
  const isResolved = Boolean(isCheckAnswerVisible || mcqSubmitted || isPinpointResolved);

  useEffect(() => {
    onResolvedChange?.(isResolved);
  }, [isResolved, onResolvedChange]);

  const handleRevealCheckAnswer = useCallback(() => {
    persistDraftIfPresent();
    setCheckAnswerRevealed(true);
    if (predictMode && !stepRevealed) {
      onRevealStep?.();
    }
  }, [persistDraftIfPresent, predictMode, stepRevealed, onRevealStep]);

  const handleCheckMcqAnswer = useCallback(() => {
    if (!isMcqCheck || !selectedOptionId) return;
    const selectedOpt = checkOptions.find((o) => o.id === selectedOptionId);
    if (!selectedOpt) return;
    const nextAttempts = attemptCount + 1;
    const nextGrade: 'got-it' | 'review' = selectedOpt.isCorrect ? 'got-it' : 'review';
    setAttemptCount(nextAttempts);
    setMcqSubmitted(true);
    setCheckAnswerRevealed(true);
    setSavedGrade(nextGrade);
    setPredictionDraft(selectedOpt.label);
    if (predictMode && !stepRevealed) {
      onRevealStep?.();
    }
    if (!docId || !recallEntryId) return;
    const existing = loadDocRecallMap(docId)[recallEntryId];
    saveDocRecallEntry(docId, {
      id: recallEntryId,
      label: recallLabel,
      prediction: selectedOpt.label,
      selfGrade: nextGrade,
      selectedOptionId: selectedOpt.id,
      ...(existing?.selectedLine !== undefined ? { selectedLine: existing.selectedLine } : {}),
      attemptCount: nextAttempts,
      updatedAt: new Date().toISOString(),
    });
  }, [
    isMcqCheck,
    selectedOptionId,
    checkOptions,
    attemptCount,
    predictMode,
    stepRevealed,
    onRevealStep,
    docId,
    recallEntryId,
    recallLabel,
  ]);

  const handleRetryMcq = useCallback(() => {
    setSelectedOptionId(null);
    setMcqSubmitted(false);
    setCheckAnswerRevealed(false);
    window.requestAnimationFrame(() => {
      mcqOptionRefs.current[0]?.focus();
    });
  }, []);

  const handleSelfGrade = useCallback(
    (grade: 'got-it' | 'review') => {
      setSavedGrade(grade);
      if (!docId || !recallEntryId) return;
      const existing = loadDocRecallMap(docId)[recallEntryId];
      saveDocRecallEntry(docId, {
        id: recallEntryId,
        label: recallLabel,
        prediction: predictionDraft.trim() || existing?.prediction || '',
        selfGrade: grade,
        ...(selectedOptionId
          ? { selectedOptionId }
          : existing?.selectedOptionId
            ? { selectedOptionId: existing.selectedOptionId }
            : {}),
        ...(existing?.selectedLine !== undefined ? { selectedLine: existing.selectedLine } : {}),
        ...(attemptCount > 0
          ? { attemptCount }
          : existing?.attemptCount !== undefined
            ? { attemptCount: existing.attemptCount }
            : {}),
        updatedAt: new Date().toISOString(),
      });
    },
    [docId, recallEntryId, recallLabel, predictionDraft, selectedOptionId, attemptCount]
  );

  const selectedOptionIndex = selectedOptionId
    ? checkOptions.findIndex((o) => o.id === selectedOptionId)
    : -1;
  const selectedOption = selectedOptionIndex >= 0 ? checkOptions[selectedOptionIndex] : null;
  const correctCheckOptions = checkOptions
    .map((option, idx) => ({ option, idx, letter: String.fromCharCode(65 + idx) }))
    .filter((entry) => entry.option.isCorrect);

  const pinpointMissHint =
    isPinpointActive && pinpoint?.status === 'miss' && pinpoint.pickedLine !== null
      ? formatPinpointDirectionHint(pinpoint.pickedLine, pinpoint.targetLines)
      : null;
  const pinpointResolvedLine =
    pinpoint?.pickedLine ?? pinpoint?.targetLines[0] ?? fallbackLine ?? 1;
  const pinpointExplanation = pinpoint?.explanation ?? checkPrompt.expectedAnswer;

  const renderSelfGradeButtons = (compact = false) => (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => handleSelfGrade('got-it')}
        aria-pressed={savedGrade === 'got-it'}
        className={`cc-touch-pill flex-1 inline-flex items-center justify-center gap-1 rounded-lg border font-medium transition-colors ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2 py-1.5 text-xs'
        } ${
          savedGrade === 'got-it'
            ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] font-semibold'
            : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)]'
        }`}
      >
        <CheckCircle2 className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
        Got it
      </button>
      <button
        type="button"
        onClick={() => handleSelfGrade('review')}
        aria-pressed={savedGrade === 'review'}
        className={`cc-touch-pill flex-1 inline-flex items-center justify-center gap-1 rounded-lg border font-medium transition-colors ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2 py-1.5 text-xs'
        } ${
          savedGrade === 'review'
            ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold'
            : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)]'
        }`}
      >
        <RotateCcw className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
        Review again
      </button>
    </div>
  );

  return (
    <div
      className={`border transition-colors ${
        isPresentation ? 'rounded-xl p-3.5 space-y-2.5' : 'rounded-lg p-3 space-y-2'
      } ${
        predictMode
          ? 'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)]'
          : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`cc-eyebrow inline-flex items-center gap-1.5 ${
            predictMode ? 'text-[var(--cc-violet)]' : 'text-[var(--cc-accent)]'
          }`}
        >
          <Brain className="w-3.5 h-3.5 shrink-0" />
          Predict &amp; Verify
        </span>
        {savedGrade ? (
          <span
            className={`text-[10px] font-mono font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border leading-none ${
              savedGrade === 'got-it'
                ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
            }`}
          >
            {savedGrade === 'got-it' ? 'Got it' : 'Review again'}
          </span>
        ) : isMasked ? (
          <span className="text-[10px] font-mono font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border border-[var(--cc-violet-border)] bg-[var(--cc-bg-surface)] text-[var(--cc-violet)] leading-none">
            State masked
          </span>
        ) : null}
      </div>

      <p
        className={`${
          isPresentation ? 'text-xs sm:text-[13px]' : 'text-xs'
        } font-medium text-[var(--cc-text-primary)] leading-relaxed${
          isPinpointPicking ? ' lg:hidden' : ''
        }`}
      >
        {renderInlineMarkdown(checkPrompt.question)}
      </p>

      {checkPrompt.hint && !isPinpointResolved && (
        <div className={isPinpointPicking ? 'lg:hidden space-y-1' : 'space-y-1'}>
          <button
            type="button"
            onClick={() => setShowHint((v) => !v)}
            aria-expanded={showHint}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] transition-colors"
          >
            <Lightbulb className="w-3 h-3 text-[var(--cc-signal)] shrink-0" />
            {showHint ? 'Hide hint' : 'Show hint'}
          </button>
          {showHint && (
            <div
              className={`${
                isPresentation ? 'rounded-lg text-xs' : 'rounded-md text-[11px]'
              } border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-2.5 py-1.5 text-[var(--cc-text-secondary)] leading-relaxed`}
            >
              {renderInlineMarkdown(checkPrompt.hint)}
            </div>
          )}
        </div>
      )}

      {isMcqCheck ? (
        <div className="space-y-2">
          <div role="group" aria-label={checkPrompt.question} className="space-y-1.5">
            {checkOptions.map((option, idx) => {
              const letter = String.fromCharCode(65 + idx);
              const isSelected = selectedOptionId === option.id;
              const showOutcome = mcqSubmitted || isCheckAnswerVisible;
              const isCorrectShown = showOutcome && option.isCorrect;
              const isWrongSelected = showOutcome && isSelected && !option.isCorrect;

              return (
                <button
                  key={option.id}
                  ref={(el) => {
                    mcqOptionRefs.current[idx] = el;
                  }}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={showOutcome}
                  onClick={() => setSelectedOptionId(option.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                      e.preventDefault();
                      mcqOptionRefs.current[(idx + 1) % checkOptions.length]?.focus();
                    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                      e.preventDefault();
                      mcqOptionRefs.current[
                        (idx - 1 + checkOptions.length) % checkOptions.length
                      ]?.focus();
                    }
                  }}
                  className={`w-full min-h-[36px] text-left rounded-lg border px-2.5 py-1.5 flex items-start gap-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-accent)] ${
                    isCorrectShown
                      ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-text-primary)]'
                      : isWrongSelected
                        ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-text-primary)]'
                        : showOutcome
                          ? 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] opacity-65'
                          : isSelected
                            ? 'border-[var(--cc-accent)] bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)]'
                            : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded font-mono text-[10.5px] font-semibold inline-flex items-center justify-center shrink-0 mt-0.5 border ${
                      isCorrectShown
                        ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                        : isWrongSelected
                          ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)]'
                          : isSelected
                            ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                            : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)]'
                    }`}
                  >
                    {letter}
                  </span>
                  <span className="flex-1 min-w-0 leading-snug">
                    {renderInlineMarkdown(option.label, { glossary: false })}
                  </span>
                  {isCorrectShown && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0 mt-0.5" />
                  )}
                  {isWrongSelected && (
                    <XCircle className="w-3.5 h-3.5 text-[var(--cc-danger)] shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })}
          </div>

          {!(mcqSubmitted || isCheckAnswerVisible) ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!selectedOptionId}
                onClick={handleCheckMcqAnswer}
                className="cc-btn-primary cc-touch-pill flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Check Answer
              </button>
              <button
                type="button"
                onClick={handleRevealCheckAnswer}
                className="cc-btn-secondary cc-touch-pill inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs"
              >
                <Eye className="w-3.5 h-3.5 text-[var(--cc-violet)] shrink-0" />
                Reveal
              </button>
            </div>
          ) : (
            <div className="space-y-2 pt-0.5">
              <div
                className={`${
                  isPresentation ? 'rounded-lg px-3' : 'rounded-md px-2.5'
                } border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] py-2 text-xs text-[var(--cc-text-secondary)] leading-relaxed space-y-2`}
              >
                {selectedOption && (
                  <div
                    className={`font-semibold flex items-center gap-1.5 ${
                      selectedOption.isCorrect
                        ? 'text-[var(--cc-positive)]'
                        : 'text-[var(--cc-danger)]'
                    }`}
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

                {selectedOption?.explanation && (
                  <div
                    className={`rounded border px-2 py-1.5 text-[11.5px] leading-relaxed ${
                      selectedOption.isCorrect
                        ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-text-primary)]'
                        : 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-text-primary)]'
                    }`}
                  >
                    <span className="font-mono font-semibold mr-1">
                      Option {String.fromCharCode(65 + selectedOptionIndex)}:
                    </span>
                    {renderInlineMarkdown(selectedOption.explanation)}
                  </div>
                )}

                {(!selectedOption || !selectedOption.isCorrect) &&
                  correctCheckOptions.map(({ option, letter }) => (
                    <div
                      key={option.id}
                      className="rounded border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] px-2 py-1.5 text-[11.5px] text-[var(--cc-text-primary)] leading-relaxed"
                    >
                      <div className="font-mono text-[10.5px] font-semibold text-[var(--cc-positive)] mb-0.5">
                        Correct ({letter}): {renderInlineMarkdown(option.label)}
                      </div>
                      {option.explanation && (
                        <div>{renderInlineMarkdown(option.explanation)}</div>
                      )}
                    </div>
                  ))}

                {checkPrompt.expectedAnswer && (
                  <RichProse text={checkPrompt.expectedAnswer} compact />
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelfGrade('got-it')}
                  aria-pressed={savedGrade === 'got-it'}
                  className={`cc-touch-pill flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                    savedGrade === 'got-it'
                      ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] font-semibold'
                      : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  Got it
                </button>
                <button
                  type="button"
                  onClick={() => handleSelfGrade('review')}
                  aria-pressed={savedGrade === 'review'}
                  className={`cc-touch-pill flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                    savedGrade === 'review'
                      ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold'
                      : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)]'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  Review again
                </button>
                <button
                  type="button"
                  onClick={handleRetryMcq}
                  aria-label="Retry question"
                  title="Retry question"
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs"
                >
                  <RotateCcw className="w-3 h-3 shrink-0" />
                  Retry
                </button>
              </div>
            </div>
          )}
        </div>
      ) : hasPinpointCheck && onStartPinpoint ? (
        <div className="space-y-2">
          {!isPinpointActive || !pinpoint ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onStartPinpoint}
                className={`${
                  isPresentation
                    ? 'cc-btn-primary'
                    : 'cc-btn-secondary text-[var(--cc-violet)]'
                } cc-touch-pill flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs`}
              >
                <Crosshair className="w-3.5 h-3.5 shrink-0" />
                Pinpoint in Code
              </button>
              {canRevealBeforePinpoint && onRevealPinpoint ? (
                <button
                  type="button"
                  onClick={onRevealPinpoint}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs"
                >
                  <Eye className="w-3.5 h-3.5 text-[var(--cc-violet)] shrink-0" />
                  Reveal Answer
                </button>
              ) : isMasked && onRevealStep ? (
                <button
                  type="button"
                  onClick={onRevealStep}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs"
                >
                  <Eye className="w-3.5 h-3.5 text-[var(--cc-violet)] shrink-0" />
                  Reveal State
                </button>
              ) : null}
            </div>
          ) : (
            <>
              {!isPinpointResolved && (
                <p className="hidden lg:block text-[11px] text-[var(--cc-text-muted)] leading-snug">
                  Select the target line in the code panel.
                </p>
              )}
              <div
                className={`${!isPinpointResolved ? 'lg:hidden ' : ''}${
                  isPresentation ? 'rounded-lg' : 'rounded-md'
                } border p-2.5 flex flex-col gap-2 text-xs ${
                  pinpoint.status === 'correct'
                    ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)]'
                    : pinpoint.status === 'revealed'
                      ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)]'
                      : 'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)]'
                }`}
              >
                <div
                  className={`${
                    isPinpointResolved ? 'flex' : 'flex lg:hidden'
                  } items-center justify-between gap-2`}
                >
                  <span
                    data-pinpoint-status={
                      pinpoint.status === 'correct'
                        ? 'correct'
                        : pinpoint.status === 'revealed'
                          ? 'revealed'
                          : undefined
                    }
                    className={`font-mono text-[10.5px] uppercase tracking-wider font-semibold inline-flex items-center gap-1 ${
                      pinpoint.status === 'correct'
                        ? 'text-[var(--cc-positive)]'
                        : pinpoint.status === 'revealed' || pinpoint.status === 'miss'
                          ? 'text-[var(--cc-signal)]'
                          : 'text-[var(--cc-violet)]'
                    }`}
                  >
                    {pinpoint.status === 'correct' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : pinpoint.status === 'revealed' ? (
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Crosshair className="w-3 h-3 shrink-0" />
                    )}
                    {pinpoint.status === 'correct'
                      ? `Pinpointed L${pinpointResolvedLine}`
                      : pinpoint.status === 'revealed'
                        ? `Revealed · L${pinpointResolvedLine}`
                        : pinpoint.status === 'miss'
                          ? `Tried L${pinpoint.pickedLine}`
                          : 'Click target line in code…'}
                  </span>
                  {onCancelPinpoint && (
                    <button
                      type="button"
                      onClick={onCancelPinpoint}
                      aria-label="Close pinpoint mode"
                      title="Close pinpoint mode"
                      className={`cc-btn-ghost min-w-6 min-h-6 ${
                        isPinpointResolved ? 'inline-flex' : 'inline-flex lg:hidden'
                      } items-center justify-center p-1 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {pinpoint.crossFileLabel && (
                  <div
                    className={`${
                      isPinpointResolved ? 'inline-flex' : 'inline-flex lg:hidden'
                    } items-center gap-1 text-[11px] font-mono px-1.5 py-0.5 rounded border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] max-w-full`}
                  >
                    <FileCode2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{pinpoint.crossFileLabel}</span>
                  </div>
                )}

                {pinpointMissHint && (
                  <p className="lg:hidden text-[11px] font-mono text-[var(--cc-signal)] leading-snug">
                    {pinpointMissHint}
                  </p>
                )}

                {isPinpointResolved && pinpointExplanation && (
                  <div
                    className={`${
                      isPresentation
                        ? 'rounded-md px-2.5 py-2 text-xs bg-[var(--cc-bg-code)]'
                        : 'rounded px-2 py-1.5 text-[11.5px] bg-[var(--cc-bg-surface)]'
                    } border text-[var(--cc-text-primary)] leading-relaxed ${
                      pinpoint.status === 'revealed'
                        ? 'border-[var(--cc-signal-border)]'
                        : 'border-[var(--cc-positive-border)]'
                    }`}
                  >
                    <RichProse text={pinpointExplanation} compact />
                  </div>
                )}

                {isPinpointResolved && renderSelfGradeButtons(!isPresentation)}

                <div
                  className={`${
                    isPinpointResolved ? 'flex' : 'flex lg:hidden'
                  } items-center gap-1.5`}
                >
                  {isPinpointPicking && onRevealPinpoint && (
                    <button
                      type="button"
                      onClick={onRevealPinpoint}
                      className={`cc-btn-secondary cc-touch-pill flex-1 inline-flex items-center justify-center gap-1 ${
                        isPresentation ? 'px-2.5 py-1.5 text-xs' : 'px-2 py-1 text-[11px]'
                      }`}
                    >
                      <Eye
                        className={
                          isPresentation
                            ? 'w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0'
                            : 'w-3 h-3 text-[var(--cc-accent)]'
                        }
                      />
                      {isPresentation ? 'Reveal Answer' : 'Reveal'}
                    </button>
                  )}
                  {pinpoint.status !== 'picking' && onRetryPinpoint && (
                    <button
                      type="button"
                      onClick={onRetryPinpoint}
                      className={`cc-btn-secondary cc-touch-pill flex-1 inline-flex items-center justify-center gap-1 ${
                        isPresentation ? 'px-2.5 py-1.5 text-xs' : 'px-2 py-1 text-[11px]'
                      }`}
                    >
                      <RotateCcw className={isPresentation ? 'w-3.5 h-3.5 shrink-0' : 'w-3 h-3'} />
                      Retry
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <input
            type="text"
            value={predictionDraft}
            onChange={(e) => setPredictionDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleRevealCheckAnswer();
              }
            }}
            aria-label="Your prediction"
            placeholder="Optional prediction (press Enter to reveal)…"
            className="cc-input w-full px-2.5 py-1.5 text-xs"
          />

          {!isCheckAnswerVisible ? (
            <button
              type="button"
              onClick={handleRevealCheckAnswer}
              className="cc-btn-secondary cc-touch-pill w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <Eye className="w-3.5 h-3.5 text-[var(--cc-violet)] shrink-0" />
              Reveal Answer
            </button>
          ) : (
            <div className="space-y-2 pt-0.5">
              <div
                className={`${
                  isPresentation ? 'rounded-lg px-3' : 'rounded-md px-2.5 space-y-1'
                } border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] py-2 text-xs text-[var(--cc-text-secondary)] leading-relaxed`}
              >
                <div
                  className={`font-mono text-[10px] uppercase tracking-wider font-semibold text-[var(--cc-positive)]${
                    isPresentation ? ' mb-1' : ''
                  }`}
                >
                  Expected Answer
                </div>
                <RichProse text={checkPrompt.expectedAnswer} compact />
              </div>
              {renderSelfGradeButtons(false)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
