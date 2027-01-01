import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileCode2,
  Flag,
  RotateCcw,
} from 'lucide-react';
import type { ClarityDocument } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import {
  computeGuidedReadingPath,
  countFileTodoRisks,
  formatFileRiskCountLabel,
} from '@shared/reviewGuidance';
import { renderInlineMarkdown } from '@/lib/markdown';
import type { ReadingDepth } from '@/lib/readingDepth';

const INITIAL_FILES_LIMIT = 6;

export interface OverviewFootprintCardProps {
  doc: ClarityDocument;
  checkedFileSet: Set<string>;
  needsFollowUpFileSet?: Set<string>;
  readingDepth: ReadingDepth;
  onOpenFile: (fileId: string) => void;
  onOpenChangeMap: () => void;
}

export function OverviewFootprintCard({
  doc,
  checkedFileSet,
  needsFollowUpFileSet,
  readingDepth,
  onOpenFile,
  onOpenChangeMap,
}: OverviewFootprintCardProps) {
  const [showAllFiles, setShowAllFiles] = useState(false);

  useEffect(() => {
    setShowAllFiles(false);
  }, [doc.id]);

  const effectiveCheckedFileSet = useMemo(() => {
    if (!needsFollowUpFileSet || needsFollowUpFileSet.size === 0) return checkedFileSet;
    const next = new Set<string>();
    for (const id of checkedFileSet) {
      if (!needsFollowUpFileSet.has(id)) next.add(id);
    }
    return next;
  }, [checkedFileSet, needsFollowUpFileSet]);

  const guidedPath = useMemo(
    () => computeGuidedReadingPath(doc, effectiveCheckedFileSet),
    [doc, effectiveCheckedFileSet]
  );

  const todoRiskCountByFileId = useMemo(() => {
    const map = new Map<string, number>();
    for (const file of doc.files) {
      map.set(file.id, countFileTodoRisks(doc, file));
    }
    return map;
  }, [doc]);

  if (doc.files.length === 0) return null;

  const totalFiles = guidedPath.steps.length;
  const reviewedCount = guidedPath.steps.filter((step) => step.reviewed).length;
  const allReviewed = reviewedCount === totalFiles;
  const visibleSteps = showAllFiles
    ? guidedPath.steps
    : guidedPath.steps.slice(0, INITIAL_FILES_LIMIT);
  const hiddenFilesCount = Math.max(0, totalFiles - INITIAL_FILES_LIMIT);

  return (
    <section
      data-scroll-landmark="Files"
      data-testid="overview-guided-reading-path"
      aria-label="Changelist footprint and guided reading path"
      className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-[var(--cc-border-subtle)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <h2 className="text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-2">
            <FileCode2 aria-hidden="true" className="w-4 h-4 text-[var(--cc-text-muted)] shrink-0" />
            Changelist Footprint
          </h2>
          {allReviewed ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--cc-positive)]">
              <CheckCircle2 aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
              All {totalFiles} reviewed
            </span>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-x-1.5 text-xs text-[var(--cc-text-muted)] tabular-nums">
              <span className="font-mono">~{guidedPath.remainingMinutes} min left</span>
              <span aria-hidden="true">·</span>
              <span>
                {reviewedCount}/{totalFiles} reviewed
              </span>
            </span>
          )}
          {!allReviewed && guidedPath.isRemainingOverBudget && readingDepth !== 'skim' && (
            <span
              role="status"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[11px] font-medium text-[var(--cc-signal)]"
            >
              <AlertTriangle aria-hidden="true" className="w-3 h-3 shrink-0" />
              &gt;60 min — split review
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onOpenChangeMap}
          className="cc-touch-pill inline-flex min-h-8 items-center gap-1 px-2 py-1 text-xs text-[var(--cc-accent)] hover:underline shrink-0"
        >
          Full Change Map
          <ArrowUpRight aria-hidden="true" className="w-3 h-3" />
        </button>
      </div>

      <div className="divide-y divide-[var(--cc-border-subtle)]">
        {visibleSteps.map((step) => {
          const { file, order, reviewed: isFileReviewed, criticalRiskCount } = step;
          const todoCount = todoRiskCountByFileId.get(file.id) ?? 0;
          const isDanger = todoCount > 0;
          const isFollowUp = Boolean(!isFileReviewed && needsFollowUpFileSet?.has(file.id));

          return (
            <button
              key={file.id}
              type="button"
              title={`Open ${file.path} in Diff Browser`}
              onClick={() => onOpenFile(file.id)}
              className="w-full px-4 py-2.5 text-left hover:bg-[var(--cc-bg-elevated)] transition-colors group space-y-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 flex-1">
                  {isFileReviewed ? (
                    <CheckCircle2
                      className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0"
                      aria-label="Reviewed"
                    />
                  ) : (
                    <span
                      aria-label={`Guided reading step ${order}`}
                      className="font-mono text-[11px] font-semibold text-[var(--cc-accent)] tabular-nums shrink-0"
                    >
                      {order}.
                    </span>
                  )}
                  <span
                    className={`font-mono text-xs font-medium group-hover:text-[var(--cc-accent)] min-w-0 max-w-full truncate transition-colors ${
                      isFileReviewed
                        ? 'text-[var(--cc-text-muted)] line-through decoration-[var(--cc-border-strong)]'
                        : 'text-[var(--cc-text-primary)]'
                    }`}
                  >
                    {shortName(file.path) || file.path}
                  </span>
                  {isFollowUp && (
                    <span
                      title="Marked for follow-up"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] text-[10px] font-mono font-semibold leading-none shrink-0"
                    >
                      <RotateCcw aria-hidden="true" className="w-2.5 h-2.5 shrink-0" />
                      Follow-up
                    </span>
                  )}
                  {criticalRiskCount > 0 && (
                    <span
                      title={formatFileRiskCountLabel(criticalRiskCount, todoCount)}
                      aria-label={`${criticalRiskCount} open critical risk${criticalRiskCount === 1 ? '' : 's'}`}
                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold leading-none tabular-nums shrink-0 ${
                        isDanger
                          ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)]'
                          : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                      }`}
                    >
                      {isDanger ? (
                        <Flag aria-hidden="true" className="w-2.5 h-2.5 shrink-0" />
                      ) : (
                        <Clock aria-hidden="true" className="w-2.5 h-2.5 shrink-0" />
                      )}
                      {formatFileRiskCountLabel(criticalRiskCount, todoCount)}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 font-mono text-xs shrink-0 tabular-nums">
                  <span className="text-[var(--cc-positive)]">+{file.additions}</span>
                  {file.deletions > 0 && (
                    <span className="text-[var(--cc-danger)]">-{file.deletions}</span>
                  )}
                </div>
              </div>
              {file.summary && (
                <p className="text-xs text-[var(--cc-text-muted)] line-clamp-1">
                  {renderInlineMarkdown(file.summary, { glossary: false })}
                </p>
              )}
            </button>
          );
        })}
      </div>

      {hiddenFilesCount > 0 && (
        <div className="border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] px-4 py-2">
          <button
            type="button"
            onClick={() => setShowAllFiles((prev) => !prev)}
            aria-expanded={showAllFiles}
            className="cc-touch-pill w-full inline-flex items-center justify-center gap-1.5 py-1 text-xs font-medium text-[var(--cc-accent)] hover:underline"
          >
            {showAllFiles ? (
              <>
                <ChevronUp aria-hidden="true" className="w-3.5 h-3.5" />
                Show less
              </>
            ) : (
              <>
                <ChevronDown aria-hidden="true" className="w-3.5 h-3.5" />
                Show all {totalFiles} (+{hiddenFilesCount} more)
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
}
