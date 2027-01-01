import { memo, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import type { AssumptionItem, CodeAnchor, CodeFile } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { highlightLine } from '@/lib/highlight';
import { renderHighlightedTokens } from '@/lib/markdown';
import type { FileIndex } from './types';

export { shortName as baseName } from '@shared/pathUtils';

export const DEFAULT_RECHECK_REASON =
  'Anchor shifted in a newer revision — verify this code reference still applies.';

export function classifyFileGroup(file: CodeFile): 'core' | 'wiring' | 'tests-config' {
  if (file.category === 'core') return 'core';
  if (file.category === 'wiring') return 'wiring';
  if (file.category === 'test' || file.category === 'config') return 'tests-config';

  const lower = file.path.toLowerCase();
  if (
    lower.includes('test') ||
    lower.includes('spec') ||
    /\.(json|yaml|yml|toml|ini|cfg|env|lock)$/.test(lower)
  ) {
    return 'tests-config';
  }
  if (/\.(h|hpp|hh|hxx|d\.ts)$/.test(lower) || lower.includes('interface') || lower.includes('schema')) {
    return 'wiring';
  }
  return 'core';
}

export function formatShortDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function buildFileIndex(files: CodeFile[]): FileIndex {
  const byId = new Map<string, CodeFile>();
  const byPath = new Map<string, CodeFile>();
  const byBaseNameLower = new Map<string, CodeFile>();

  for (const file of files) {
    byId.set(file.id, file);
    byPath.set(file.path, file);
    const baseLower = (shortName(file.path) || file.path).toLowerCase();
    if (!byBaseNameLower.has(baseLower)) {
      byBaseNameLower.set(baseLower, file);
    }
  }

  return { byId, byPath, byBaseNameLower };
}

export function resolveFileByPath(fileIndex: FileIndex, filePath: string): CodeFile | undefined {
  return (
    fileIndex.byPath.get(filePath) ??
    fileIndex.byBaseNameLower.get((shortName(filePath) || filePath).toLowerCase())
  );
}

export function resolveFileForAnchor(
  fileIndex: FileIndex,
  anchor?: CodeAnchor
): CodeFile | undefined {
  if (!anchor) return undefined;
  if (anchor.fileId) {
    const byId = fileIndex.byId.get(anchor.fileId);
    if (byId) return byId;
  }
  if (anchor.filePath) {
    return resolveFileByPath(fileIndex, anchor.filePath);
  }
  return undefined;
}

export function hasResolvableAnchorSnippet(
  fileIndex: FileIndex,
  anchor?: CodeAnchor
): boolean {
  if (!anchor || (!anchor.fileId && !anchor.filePath)) return false;
  const file = resolveFileForAnchor(fileIndex, anchor);
  if (!file || file.lines.length === 0) return false;
  const target =
    anchor.startLine ?? file.lines.find((l) => l.change !== 'context')?.lineNumber ?? 1;
  const endTarget = Math.max(target, anchor.endLine ?? target);
  const compactMin = Math.max(1, target - 1);
  const compactMax = endTarget + 1;
  return file.lines.some((l) => l.lineNumber >= compactMin && l.lineNumber <= compactMax);
}

export const BLAST_RADIUS_STYLES: Record<
  'low' | 'medium' | 'high',
  { label: string; pill: string; dot: string }
> = {
  low: {
    label: 'Low Impact',
    pill: 'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)]',
    dot: 'bg-[var(--cc-positive)]',
  },
  medium: {
    label: 'Medium Impact',
    pill: 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]',
    dot: 'bg-[var(--cc-signal)]',
  },
  high: {
    label: 'High Impact',
    pill: 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]',
    dot: 'bg-[var(--cc-danger)]',
  },
};

export const SEVERITY_STYLES: Record<AssumptionItem['severity'], { dot: string; text: string }> = {
  high: { dot: 'bg-[var(--cc-danger)]', text: 'text-[var(--cc-danger)]' },
  medium: { dot: 'bg-[var(--cc-signal)]', text: 'text-[var(--cc-signal)]' },
  low: { dot: 'bg-[var(--cc-accent)]', text: 'text-[var(--cc-accent)]' },
};

export const FILE_STATUS_BADGE: Record<CodeFile['status'], string> = {
  added: 'bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] border-[var(--cc-positive-border)]',
  modified: 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] border-[var(--cc-border-subtle)]',
  deleted: 'bg-[var(--cc-danger-soft)] text-[var(--cc-danger)] border-[var(--cc-danger-border)]',
  renamed: 'bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] border-[var(--cc-signal-border)]',
};

const TARGET_LINE_BG: Record<'danger' | 'signal' | 'positive', string> = {
  danger: 'bg-[var(--cc-danger-soft)]',
  signal: 'bg-[var(--cc-signal-soft)]',
  positive: 'bg-[var(--cc-positive-soft)]',
};

interface AnchorCodeSnippetProps {
  anchor?: CodeAnchor;
  fileIndex: FileIndex;
  onJumpToAnchor: (anchor: CodeAnchor) => void;
  tone?: 'danger' | 'signal' | 'positive';
  hideRecheckNotice?: boolean;
}

export const AnchorCodeSnippet = memo(function AnchorCodeSnippet({
  anchor,
  fileIndex,
  onJumpToAnchor,
  tone = 'danger',
  hideRecheckNotice = false,
}: AnchorCodeSnippetProps) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setExpanded(false);
  }, [anchor?.fileId, anchor?.filePath, anchor?.startLine, anchor?.endLine]);

  const excerpt = useMemo(() => {
    if (!anchor || (!anchor.fileId && !anchor.filePath)) return null;
    const file = resolveFileForAnchor(fileIndex, anchor);
    if (!file) return null;

    const target =
      anchor.startLine ?? file.lines.find((l) => l.change !== 'context')?.lineNumber ?? 1;
    const endTarget = Math.max(target, anchor.endLine ?? target);

    const compactMin = Math.max(1, target - 1);
    const compactMax = endTarget + 1;
    const compactRaw = file.lines
      .filter((l) => l.lineNumber >= compactMin && l.lineNumber <= compactMax)
      .slice(0, 5);

    const expandedMin = Math.max(1, target - 6);
    const expandedMax = endTarget + 6;
    const expandedRaw = file.lines
      .filter((l) => l.lineNumber >= expandedMin && l.lineNumber <= expandedMax)
      .slice(0, 18);

    const selectedRaw = expanded ? expandedRaw : compactRaw;
    const lines = selectedRaw.map((line, idx) => ({
      line,
      tokens: renderHighlightedTokens(
        highlightLine(line.text, file.language),
        `anchor-${file.id}-${line.lineNumber}-${idx}`
      ),
    }));

    if (lines.length === 0) return null;
    return {
      file,
      lines,
      targetLine: target,
      endTargetLine: endTarget,
      canExpand: expandedRaw.length > compactRaw.length,
    };
  }, [anchor, expanded, fileIndex]);

  if (!excerpt || !anchor) return null;

  return (
    <div
      data-snippet-tone={tone}
      className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] overflow-hidden font-mono text-[11px] leading-[1.55]"
    >
      <div className="px-2.5 py-1 bg-[var(--cc-bg-elevated)] border-b border-[var(--cc-border-subtle)] flex items-center justify-between gap-2 text-[10px] text-[var(--cc-text-muted)]">
        <span className="truncate">{shortName(excerpt.file.path) || excerpt.file.path}</span>
        <div className="flex items-center gap-2.5 shrink-0">
          {(excerpt.canExpand || expanded) && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="min-h-[24px] inline-flex items-center gap-1 text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] transition-colors"
            >
              {expanded ? (
                <>
                  <ChevronUp className="w-3 h-3" />
                  Collapse context
                </>
              ) : (
                <>
                  <ChevronDown className="w-3 h-3" />
                  Expand context
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => onJumpToAnchor(anchor)}
            className="min-h-[24px] inline-flex items-center text-[var(--cc-accent)] hover:underline shrink-0 font-medium"
          >
            {anchor.stepId
              ? `Inspect L${excerpt.targetLine} in Debugger →`
              : `Jump to L${excerpt.targetLine} →`}
          </button>
        </div>
      </div>
      {anchor.needsRecheck && !hideRecheckNotice && (
        <div
          data-recheck-notice="true"
          className="px-2.5 py-1.5 border-b border-[var(--cc-signal-border)]/70 bg-[var(--cc-signal-soft)] font-sans text-[11px] text-[var(--cc-text-secondary)] leading-snug flex items-start gap-1.5"
        >
          <AlertTriangle
            className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span className="min-w-0">
            <span className="font-semibold text-[var(--cc-signal)]">
              Outdated · Needs re-check:{' '}
            </span>
            {anchor.recheckReason?.trim() || DEFAULT_RECHECK_REASON}
          </span>
        </div>
      )}
      <div className="py-1 overflow-x-auto cc-scroll-thin">
        <div className="min-w-max">
          {excerpt.lines.map(({ line: l, tokens }, i) => {
            const isTargetLine =
              l.change !== 'removed' &&
              l.lineNumber >= excerpt.targetLine &&
              l.lineNumber <= excerpt.endTargetLine;
            return (
              <div
                key={`${l.lineNumber}-${i}`}
                className={`flex px-2.5 whitespace-pre ${
                  isTargetLine
                    ? TARGET_LINE_BG[tone]
                    : l.change === 'removed'
                      ? 'bg-[var(--cc-danger-soft)] opacity-75'
                      : 'opacity-85'
                }`}
              >
                <span className="w-7 shrink-0 text-right pr-2 text-[var(--cc-text-muted)] select-none tabular-nums">
                  {l.change === 'removed' ? l.oldLineNumber ?? '' : l.lineNumber}
                </span>
                <span className="text-[var(--cc-text-primary)]">{tokens}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
