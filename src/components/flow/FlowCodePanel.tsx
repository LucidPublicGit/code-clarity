import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Copy, FileCode2, WrapText } from 'lucide-react';
import type { CodeFile, InlineAnnotation, TraceStep } from '@shared/schema';
import { highlightLine } from '@/lib/highlight';
import { renderHighlightedTokens } from '@/lib/markdown';
import { copyTextToClipboard } from '@/lib/clipboard';
import { getScrollBehavior } from '@/lib/motion';
import { FilePathLabel } from '../ScrollAffordance';
import { LineCallout } from '../code/LineCallout';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import type { FlowCodeContextMode } from './flowTypes';

export interface FlowCodePanelProps {
  file: CodeFile | undefined;
  step: TraceStep;
  traceId: string;
  contextMode: FlowCodeContextMode;
  onChangeContextMode: (mode: FlowCodeContextMode) => void;
  wrapLines: boolean;
  onToggleWrapLines: () => void;
  className?: string;
}

export function FlowCodePanel({
  file,
  step,
  traceId,
  contextMode,
  onChangeContextMode,
  wrapLines,
  onToggleWrapLines,
  className = '',
}: FlowCodePanelProps) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const firstActiveLineRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const displayedLines = useMemo(() => {
    if (!file || file.lines.length === 0) return [];
    if (contextMode === 'full') return file.lines;
    const pad = contextMode === 'expanded' ? 10 : 2;
    const padStart = Math.max(1, step.startLine - pad);
    const padEnd = step.endLine + pad;
    return file.lines.filter(
      (line) => line.lineNumber >= padStart && line.lineNumber <= padEnd
    );
  }, [file, step.startLine, step.endLine, contextMode]);

  const annotationsByLine = useMemo(() => {
    const map = new Map<number, InlineAnnotation[]>();
    for (const ann of step.inlineAnnotations ?? []) {
      const existing = map.get(ann.line);
      if (existing) {
        existing.push(ann);
      } else {
        map.set(ann.line, [ann]);
      }
    }
    return map;
  }, [step.inlineAnnotations]);

  const firstActiveIndex = useMemo(() => {
    return displayedLines.findIndex(
      (line) =>
        line.change !== 'removed' &&
        line.lineNumber >= step.startLine &&
        line.lineNumber <= step.endLine
    );
  }, [displayedLines, step.startLine, step.endLine]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    const el = firstActiveLineRef.current;
    if (!container || !el) return;
    try {
      const containerRect = container.getBoundingClientRect();
      const lineRect = el.getBoundingClientRect();
      const targetTop = Math.max(
        0,
        container.scrollTop +
          (lineRect.top - containerRect.top) -
          container.clientHeight / 2 +
          lineRect.height / 2
      );
      if (typeof container.scrollTo === 'function') {
        container.scrollTo({
          top: targetTop,
          left: 0,
          behavior: getScrollBehavior('smooth'),
        });
      } else {
        container.scrollTop = targetTop;
        container.scrollLeft = 0;
      }
    } catch {
      // Ignore partial layout/scroll implementations in non-browser environments.
    }
  }, [traceId, step.id, contextMode]);

  const handleCopy = useCallback(async () => {
    if (displayedLines.length === 0) return;
    const postChangeLines = displayedLines.filter((line) => line.change !== 'removed');
    const linesToCopy = postChangeLines.length > 0 ? postChangeLines : displayedLines;
    const snippet = linesToCopy.map((line) => line.text).join('\n');
    const result = await copyTextToClipboard(snippet);

    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
    }

    setCopyStatus(result.ok ? 'copied' : 'failed');
    copyTimerRef.current = setTimeout(() => {
      setCopyStatus('idle');
      copyTimerRef.current = null;
    }, 2000);
  }, [displayedLines]);

  const totalLineCount = file?.lines.length ?? 0;
  const hasMoreLines = totalLineCount > displayedLines.length;
  const isFullContext = contextMode === 'full';

  return (
    <section
      aria-label="Step source code"
      className={`flex flex-col min-h-0 min-w-0 bg-[var(--cc-bg-code)] ${className}`}
    >
      {/* Slim Code Panel Header */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 px-3 py-1.5 bg-[var(--cc-bg-shell)] border-b border-[var(--cc-border-subtle)]">
        <div className="flex items-center gap-1.5 min-w-0">
          {file ? (
            <FilePathLabel path={file.path} className="text-xs" />
          ) : (
            <span className="font-mono text-xs text-[var(--cc-text-muted)] truncate">
              {step.fileId}
            </span>
          )}
          <span className="shrink-0 font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)] tabular-nums">
            L{step.startLine}–L{step.endLine}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* Single Context Toggle (Compact ±2 / Expand full file) */}
          <ClarityTooltip
            label={
              isFullContext
                ? 'Show compact ±2 surrounding lines'
                : `Show full file (${totalLineCount} lines)`
            }
          >
            <button
              type="button"
              aria-pressed={isFullContext}
              disabled={!file || totalLineCount === 0}
              onClick={() => onChangeContextMode(isFullContext ? 'step' : 'full')}
              className={`cc-touch-pill min-h-[24px] inline-flex items-center justify-center px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                isFullContext
                  ? 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)] font-semibold'
                  : 'bg-[var(--cc-bg-code)] border-[var(--cc-border-subtle)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
              }`}
            >
              {isFullContext ? 'Compact (±2)' : 'Expand full file'}
            </button>
          </ClarityTooltip>

          {/* Copy Button */}
          <ClarityTooltip
            label={
              copyStatus === 'copied'
                ? 'Copied to clipboard'
                : copyStatus === 'failed'
                  ? 'Copy failed'
                  : 'Copy code snippet'
            }
          >
            <button
              type="button"
              aria-label="Copy code snippet"
              title={
                copyStatus === 'copied'
                  ? 'Copied to clipboard'
                  : copyStatus === 'failed'
                    ? 'Copy failed'
                    : 'Copy code snippet'
              }
              disabled={displayedLines.length === 0}
              onClick={handleCopy}
              className={`cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center justify-center gap-1 ${
                copyStatus === 'idle' ? 'p-1' : 'px-1.5 py-0.5 text-[11px] font-mono'
              } rounded-md border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                copyStatus === 'copied'
                  ? 'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)]'
                  : copyStatus === 'failed'
                    ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                    : 'bg-[var(--cc-bg-code)] border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
              }`}
            >
              {copyStatus === 'copied' ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : copyStatus === 'failed' ? (
                <>
                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy failed</span>
                </>
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </ClarityTooltip>

          {/* Wrap Toggle */}
          <ClarityTooltip label={wrapLines ? 'Disable line wrap' : 'Enable line wrap'}>
            <button
              type="button"
              aria-pressed={wrapLines}
              aria-label="Toggle line wrap"
              title={wrapLines ? 'Disable line wrap' : 'Enable line wrap'}
              onClick={onToggleWrapLines}
              className={`cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center justify-center p-1 rounded-md border transition-colors ${
                wrapLines
                  ? 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)]'
                  : 'bg-[var(--cc-bg-code)] border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
              }`}
            >
              <WrapText className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </ClarityTooltip>

          <span role="status" aria-live="polite" className="sr-only">
            {copyStatus === 'copied'
              ? 'Code snippet copied to clipboard'
              : copyStatus === 'failed'
                ? 'Failed to copy code snippet'
                : ''}
          </span>
        </div>
      </div>

      {/* Code Viewport */}
      {!file || file.lines.length === 0 ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 px-4 py-8 text-center text-xs text-[var(--cc-text-muted)]">
          <FileCode2 className="w-5 h-5 text-[var(--cc-text-faint)]" aria-hidden="true" />
          <p>Source code is unavailable for this step.</p>
          <p className="font-mono text-[11px] text-[var(--cc-text-faint)]">
            {step.fileId}:L{step.startLine}–L{step.endLine}
          </p>
        </div>
      ) : displayedLines.length === 0 ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2.5 px-4 py-8 text-center text-xs text-[var(--cc-text-muted)]">
          <FileCode2 className="w-5 h-5 text-[var(--cc-text-faint)]" aria-hidden="true" />
          <p>
            No lines matched <span className="font-mono">L{step.startLine}–L{step.endLine}</span> in this context slice.
          </p>
          <button
            type="button"
            onClick={() => onChangeContextMode('full')}
            className="cc-btn-secondary cc-touch-pill px-2.5 py-1 text-xs"
          >
            Show full file ({totalLineCount} lines)
          </button>
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          tabIndex={0}
          className={`flex-1 min-h-0 cc-scroll-thin bg-[var(--cc-bg-code)] font-mono text-[12.5px] leading-[1.65] ${
            wrapLines ? 'overflow-y-auto overflow-x-hidden' : 'overflow-auto'
          }`}
        >
          <div className={`py-2 ${wrapLines ? 'w-full' : 'min-w-max'}`}>
            {displayedLines.map((line, index) => {
              const isRemoved = line.change === 'removed';
              const isAdded = line.change === 'added';
              const inActive =
                !isRemoved &&
                line.lineNumber >= step.startLine &&
                line.lineNumber <= step.endLine;
              const isFirstActive = index === firstActiveIndex;
              const lineAnnotations = !isRemoved
                ? annotationsByLine.get(line.lineNumber)
                : undefined;

              return (
                <div
                  key={`${line.change}-${line.oldLineNumber ?? 'n'}-${line.lineNumber}-${index}`}
                  ref={isFirstActive ? firstActiveLineRef : undefined}
                  data-active-line={inActive ? 'true' : 'false'}
                  className={
                    isRemoved
                      ? 'border-l-2 border-l-transparent bg-[var(--cc-diff-del-bg)]'
                      : inActive
                        ? 'border-l-2 border-l-[var(--cc-signal)] bg-[var(--cc-signal-soft)]'
                        : isAdded
                          ? 'border-l-2 border-l-transparent bg-[var(--cc-diff-add-bg)]'
                          : 'border-l-2 border-l-transparent opacity-75 hover:opacity-100 transition-opacity'
                  }
                >
                  {lineAnnotations && lineAnnotations.length > 0 && (
                    <div className="pl-16 pr-3 pt-2 pb-1 flex flex-wrap items-end gap-2">
                      {lineAnnotations.map((ann, annIdx) => (
                        <LineCallout
                          key={`${ann.line}-${annIdx}`}
                          lineNumber={line.lineNumber}
                          label={ann.label}
                          tone={ann.tone}
                        />
                      ))}
                    </div>
                  )}

                  <div
                    className={`flex items-stretch pr-2.5 ${
                      wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                    }`}
                  >
                    <span
                      className={`w-11 shrink-0 text-right pl-1.5 pr-2.5 select-none tabular-nums border-r ${
                        isAdded
                          ? 'bg-[var(--cc-diff-add-gutter)] text-[var(--cc-diff-add-sign)]/90 border-[var(--cc-positive-border)]/45'
                          : isRemoved
                            ? 'bg-[var(--cc-diff-del-gutter)] text-[var(--cc-diff-del-sign)]/90 border-[var(--cc-danger-border)]/45'
                            : 'bg-[var(--cc-diff-gutter-bg)] text-[var(--cc-text-muted)] border-[var(--cc-border-subtle)]'
                      }`}
                    >
                      {isRemoved ? (line.oldLineNumber ?? '') : line.lineNumber}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`w-5 shrink-0 text-center select-none font-medium ${
                        isAdded
                          ? 'text-[var(--cc-diff-add-sign)]'
                          : isRemoved
                            ? 'text-[var(--cc-diff-del-sign)]'
                            : 'text-transparent'
                      }`}
                    >
                      {isAdded ? '+' : isRemoved ? '-' : ' '}
                    </span>
                    <span className="min-w-0 flex-1">
                      {renderHighlightedTokens(
                        highlightLine(line.text, file.language ?? 'plaintext'),
                        `flow-code-${index}`
                      )}
                    </span>
                  </div>
                </div>
              );
            })}

            {hasMoreLines && (
              <div className="px-3 pt-2 pb-1 flex items-center justify-between gap-2 text-[11px] text-[var(--cc-text-muted)] border-t border-[var(--cc-border-subtle)] mt-2">
                <span className="tabular-nums">
                  Showing {displayedLines.length} of {totalLineCount} lines
                </span>
                <button
                  type="button"
                  onClick={() => onChangeContextMode('full')}
                  className="text-[var(--cc-accent)] hover:underline font-medium"
                >
                  Show full file ({totalLineCount} lines)
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
