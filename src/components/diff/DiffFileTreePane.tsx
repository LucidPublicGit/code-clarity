import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileCode2,
  Flag,
  MessageSquare,
  Search,
  X,
} from 'lucide-react';
import type { CodeFile, FileCategory } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { CATEGORY_ORDER, orderFilesByCategory } from '@shared/reviewGuidance';
import { useReadingDepth } from '@/lib/readingDepth';
import { useIsDesktop } from '../shell/useIsDesktop';
import type { MobilePane } from '../debugger/types';

export { orderFilesByCategory };

export interface DiffFileMeta {
  criticalCount: number;
  notesCount: number;
  hasTodo?: boolean;
  todoCount?: number;
}

export type FileFilterMode = 'all' | 'critical' | 'unreviewed' | 'needs-followup';

export interface DiffFileTreePaneProps {
  files: CodeFile[];
  activeFile: CodeFile | null;
  checkedFileIds?: Set<string>;
  needsFollowUpFileIds?: Set<string>;
  fileMetaById: Map<string, DiffFileMeta>;
  showLeftRail: boolean;
  mobilePane: MobilePane;
  panelId?: string;
  tabId?: string;
  filterMode?: FileFilterMode;
  searchQuery?: string;
  onFilterModeChange?: (mode: FileFilterMode) => void;
  onSearchQueryChange?: (query: string) => void;
  onSelectFile: (fileId: string) => void;
}

const CATEGORY_SECTION_LABELS: Record<FileCategory | 'other', string> = {
  core: 'Core',
  wiring: 'Wiring',
  test: 'Tests',
  config: 'Config',
  other: 'Other',
};

/**
 * Builds concise display labels for files. Unique basenames show only the
 * filename; duplicate basenames include the shortest unique parent directory
 * suffix (e.g., `auth/index.ts` vs `billing/index.ts`).
 */
export function buildDisambiguatedFileLabels(files: CodeFile[]): Map<string, string> {
  const labelById = new Map<string, string>();
  const byBase = new Map<string, CodeFile[]>();

  for (const file of files) {
    const base = shortName(file.path) || file.path;
    const key = base.toLowerCase();
    const list = byBase.get(key) ?? [];
    list.push(file);
    byBase.set(key, list);
  }

  for (const group of byBase.values()) {
    if (group.length === 1) {
      const only = group[0];
      labelById.set(only.id, shortName(only.path) || only.path);
      continue;
    }

    const segmentsById = new Map<string, string[]>();
    let maxDepth = 1;
    for (const file of group) {
      const parts = file.path
        .replace(/\\/g, '/')
        .replace(/^\/+|\/+$/g, '')
        .split('/')
        .filter(Boolean);
      segmentsById.set(file.id, parts);
      if (parts.length > maxDepth) maxDepth = parts.length;
    }

    for (const file of group) {
      const parts = segmentsById.get(file.id) ?? [];
      if (parts.length <= 1) {
        labelById.set(file.id, file.path);
        continue;
      }

      let chosen = parts.slice(-2).join('/');
      for (let depth = 2; depth <= maxDepth; depth++) {
        const candidate = parts.slice(-depth).join('/');
        const collision = group.some((other) => {
          if (other.id === file.id) return false;
          const otherParts = segmentsById.get(other.id) ?? [];
          return otherParts.slice(-depth).join('/').toLowerCase() === candidate.toLowerCase();
        });
        chosen = candidate;
        if (!collision) break;
      }
      labelById.set(file.id, chosen);
    }
  }

  return labelById;
}

function statusDotClass(status: CodeFile['status']): string {
  switch (status) {
    case 'added':
      return 'bg-[var(--cc-positive)]';
    case 'deleted':
      return 'bg-[var(--cc-danger)]';
    case 'renamed':
      return 'bg-[var(--cc-violet)]';
    default:
      return 'bg-[var(--cc-signal)]';
  }
}

export function DiffFileTreePane({
  files,
  activeFile,
  checkedFileIds,
  needsFollowUpFileIds,
  fileMetaById,
  showLeftRail,
  mobilePane,
  panelId = 'diff-pane-files',
  tabId = 'diff-pane-tab-files',
  filterMode: controlledFilterMode,
  searchQuery: controlledSearchQuery,
  onFilterModeChange,
  onSearchQueryChange,
  onSelectFile,
}: DiffFileTreePaneProps) {
  const isDesktop = useIsDesktop();
  const [readingDepth] = useReadingDepth();
  const isSkim = readingDepth === 'skim';
  const [internalFilterMode, setInternalFilterMode] = useState<FileFilterMode>('all');
  const [internalSearchQuery, setInternalSearchQuery] = useState('');

  const filterMode = controlledFilterMode ?? internalFilterMode;
  const searchQuery = controlledSearchQuery ?? internalSearchQuery;

  const setFilterMode = (next: FileFilterMode) => {
    if (onFilterModeChange) onFilterModeChange(next);
    else setInternalFilterMode(next);
  };

  const setSearchQuery = (next: string) => {
    if (onSearchQueryChange) onSearchQueryChange(next);
    else setInternalSearchQuery(next);
  };

  const reviewedCount = useMemo(
    () => (checkedFileIds ? files.filter((f) => checkedFileIds.has(f.id)).length : 0),
    [checkedFileIds, files]
  );

  const criticalFileCount = useMemo(
    () => files.filter((f) => (fileMetaById.get(f.id)?.criticalCount ?? 0) > 0).length,
    [files, fileMetaById]
  );

  const anyFileHasTodo = useMemo(
    () => files.some((f) => Boolean(fileMetaById.get(f.id)?.hasTodo)),
    [files, fileMetaById]
  );

  const unreviewedCount = checkedFileIds ? files.length - reviewedCount : 0;

  const followUpCount = useMemo(
    () =>
      needsFollowUpFileIds
        ? files.filter((f) => !checkedFileIds?.has(f.id) && needsFollowUpFileIds.has(f.id)).length
        : 0,
    [needsFollowUpFileIds, checkedFileIds, files]
  );

  // If backing sets disappear while on 'unreviewed' or 'needs-followup', fall back to 'all'
  const effectiveFilter: FileFilterMode =
    (filterMode === 'unreviewed' && !checkedFileIds) ||
    (filterMode === 'needs-followup' && !needsFollowUpFileIds)
      ? 'all'
      : filterMode;

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const displayLabelById = useMemo(() => buildDisambiguatedFileLabels(files), [files]);

  const filteredFiles = useMemo(() => {
    const matched = files.filter((file) => {
      if (effectiveFilter === 'critical') {
        const meta = fileMetaById.get(file.id);
        if (!meta || meta.criticalCount === 0) return false;
      } else if (effectiveFilter === 'unreviewed' && checkedFileIds) {
        if (checkedFileIds.has(file.id)) return false;
      } else if (effectiveFilter === 'needs-followup' && needsFollowUpFileIds) {
        if (checkedFileIds?.has(file.id) || !needsFollowUpFileIds.has(file.id)) return false;
      }

      if (normalizedQuery) {
        const pathMatch = file.path.toLowerCase().includes(normalizedQuery);
        const categoryMatch = file.category?.toLowerCase().includes(normalizedQuery) ?? false;
        if (!pathMatch && !categoryMatch) return false;
      }

      return true;
    });
    return orderFilesByCategory(matched);
  }, [files, effectiveFilter, fileMetaById, checkedFileIds, needsFollowUpFileIds, normalizedQuery]);

  const groupedSections = useMemo(() => {
    const hasAnyCategory = filteredFiles.some((f) => Boolean(f.category));
    if (!hasAnyCategory) {
      return [{ key: 'all' as const, label: null as string | null, files: filteredFiles }];
    }
    const buckets = new Map<FileCategory | 'other', CodeFile[]>();
    const order: Array<FileCategory | 'other'> = [
      ...(Object.keys(CATEGORY_ORDER) as FileCategory[]).sort(
        (a, b) => CATEGORY_ORDER[a] - CATEGORY_ORDER[b]
      ),
      'other',
    ];
    for (const file of filteredFiles) {
      const cat: FileCategory | 'other' = file.category ?? 'other';
      const arr = buckets.get(cat) ?? [];
      arr.push(file);
      buckets.set(cat, arr);
    }
    return order
      .filter((cat) => (buckets.get(cat)?.length ?? 0) > 0)
      .map((cat) => ({
        key: cat,
        label: CATEGORY_SECTION_LABELS[cat],
        files: buckets.get(cat)!,
      }));
  }, [filteredFiles]);

  const filterOptions: Array<{ id: FileFilterMode; label: string; count: number; title?: string }> = [
    { id: 'all', label: 'All', count: files.length },
    { id: 'critical', label: 'Critical', count: criticalFileCount },
    ...(checkedFileIds
      ? [{ id: 'unreviewed' as const, label: 'Unreviewed', count: unreviewedCount }]
      : []),
    ...(needsFollowUpFileIds
      ? [
          {
            id: 'needs-followup' as const,
            label: 'Follow-Up',
            count: followUpCount,
            title: 'Needs Follow-Up',
          },
        ]
      : []),
  ];

  return (
    <section
      id={panelId}
      role={isDesktop ? undefined : 'tabpanel'}
      aria-labelledby={isDesktop ? undefined : tabId}
      aria-label={isDesktop ? 'Changed files' : undefined}
      data-scroll-primary={mobilePane === 'files' ? 'true' : undefined}
      data-scroll-label="Changed files"
      className={`${
        mobilePane === 'files' ? 'flex' : 'hidden'
      } ${showLeftRail ? 'lg:flex' : 'lg:hidden'} flex-col min-h-0 bg-[var(--cc-bg-rail)] overflow-hidden`}
    >
      {/* Header */}
      <div className="px-3 py-2 border-b border-[var(--cc-border-subtle)] flex items-center justify-between gap-1.5 shrink-0">
        <span className="cc-eyebrow flex items-center gap-1.5">
          <FileCode2 className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
          Changed Files
        </span>
        {checkedFileIds && (
          <span
            title={`Reviewed ${reviewedCount} of ${files.length} files`}
            className="text-[11px] font-mono text-[var(--cc-positive)] font-medium tabular-nums"
          >
            {reviewedCount}/{files.length}
          </span>
        )}
      </div>

      {/* Filter Pills + File Search (shown when 2+ files) */}
      <div className="px-2.5 py-2 border-b border-[var(--cc-border-subtle)] space-y-1.5 shrink-0">
        <div
          role="group"
          aria-label="Filter changed files"
          className="flex flex-wrap items-center gap-1"
        >
          {filterOptions.map((opt) => {
            const active = effectiveFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                title={opt.title}
                onClick={() => setFilterMode(opt.id)}
                className={`cc-touch-pill min-h-[24px] min-w-[24px] inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors ${
                  active
                    ? opt.id === 'critical'
                      ? anyFileHasTodo
                        ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)] font-semibold'
                        : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-semibold'
                      : opt.id === 'needs-followup'
                        ? 'border-[var(--cc-followup-border)] bg-[var(--cc-followup-soft)] text-[var(--cc-followup)] font-semibold'
                        : 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-semibold'
                    : opt.id === 'needs-followup' && opt.count > 0
                      ? 'border-[var(--cc-followup-border)] bg-[var(--cc-bg-surface)] text-[var(--cc-followup)] hover:bg-[var(--cc-followup-soft)]'
                      : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)]'
                }`}
              >
                <span>{opt.label}</span>
                {!(opt.id === 'all' && checkedFileIds) && (
                  <span className="font-mono text-[10px] opacity-80 tabular-nums">{opt.count}</span>
                )}
              </button>
            );
          })}
        </div>

        {files.length >= 2 && (
          <div className="relative flex items-center">
            <Search className="w-3 h-3 text-[var(--cc-text-muted)] absolute left-2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.stopPropagation();
                  if (searchQuery) {
                    setSearchQuery('');
                  } else {
                    e.currentTarget.blur();
                  }
                }
              }}
              placeholder="Filter files…"
              aria-label="Filter changed files"
              className="cc-input w-full pl-6 pr-7 py-1 text-[11px] font-mono"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear file filter"
                className="absolute right-0.5 min-h-[24px] min-w-[24px] inline-flex items-center justify-center rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Full-Height Changed Files List (Ordered & Grouped by Architectural Category) */}
      <div
        data-scroll-ignore="true"
        className={`flex-1 min-h-0 overflow-y-auto p-2 pb-16 lg:pb-3 ${
          isSkim ? 'space-y-1' : 'space-y-1.5'
        } cc-scroll-thin lg:cc-overscroll-contain`}
      >
        {filteredFiles.length === 0 ? (
          <div className="px-3 py-6 text-center space-y-2">
            <p className="text-xs text-[var(--cc-text-muted)]">
              No files match the current filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setFilterMode('all');
                setSearchQuery('');
              }}
              className="cc-btn-secondary cc-touch-pill min-h-[24px] min-w-[24px] px-2.5 py-1 text-[11px]"
            >
              Show all files
            </button>
          </div>
        ) : (
          groupedSections.map((section) => (
            <div
              key={section.key}
              data-file-category-group={section.key}
              className={isSkim ? 'space-y-0.5' : 'space-y-1'}
            >
              {section.label && (
                <div className="px-1.5 pt-1 pb-0.5 flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]">
                  <span>{section.label}</span>
                  <span className="tabular-nums opacity-75">{section.files.length}</span>
                </div>
              )}
              {section.files.map((file) => {
                const isOpen = activeFile?.id === file.id;
                const isReviewed = checkedFileIds?.has(file.id);
                const isNeedsFollowUp = Boolean(!isReviewed && needsFollowUpFileIds?.has(file.id));
                const fileLabel = displayLabelById.get(file.id) ?? (shortName(file.path) || file.path);
                const meta = fileMetaById.get(file.id);
                const criticalCount = meta?.criticalCount ?? 0;
                const notesCount = meta?.notesCount ?? 0;
                const hasTodo = Boolean(meta?.hasTodo);
                const todoCount = meta?.todoCount;
                const otherOpenCount =
                  hasTodo && todoCount !== undefined && todoCount > 0 && todoCount < criticalCount
                    ? criticalCount - todoCount
                    : 0;
                const fileRiskLabel = hasTodo
                  ? otherOpenCount > 0
                    ? `${todoCount} TODO · ${otherOpenCount} open`
                    : `${criticalCount} TODO`
                  : `${criticalCount} open`;
                const fileRiskAriaLabel = hasTodo
                  ? otherOpenCount > 0
                    ? `${todoCount} ${todoCount === 1 ? 'TODO risk' : 'TODO risks'} and ${otherOpenCount} open ${otherOpenCount === 1 ? 'risk' : 'risks'}`
                    : `${criticalCount} ${criticalCount === 1 ? 'TODO risk' : 'TODO risks'}`
                  : `${criticalCount} open ${criticalCount === 1 ? 'risk' : 'risks'} to check`;
                const hasRowMetadata = isNeedsFollowUp || criticalCount > 0 || notesCount > 0;

                return (
                  <button
                    key={file.id}
                    type="button"
                    title={file.path}
                    aria-current={isOpen ? 'true' : undefined}
                    onClick={() => onSelectFile(file.id)}
                    className={`cc-touch-pill min-h-[24px] min-w-[24px] w-full text-left rounded-lg text-xs transition-colors ${
                      isSkim ? 'px-2 py-1.5 space-y-0.5' : 'px-2.5 py-2 space-y-1'
                    } ${
                      isOpen
                        ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)] border border-[var(--cc-accent-border)] font-medium'
                        : 'text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-surface)] hover:text-[var(--cc-text-primary)] border border-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isReviewed ? (
                          <CheckCircle2 className="w-3 h-3 text-[var(--cc-positive)] shrink-0" />
                        ) : (
                          <span
                            aria-hidden="true"
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass(file.status)}`}
                          />
                        )}
                        <span className="truncate font-mono text-[11.5px]">{fileLabel}</span>
                      </div>
                      <span className="text-[11px] font-mono shrink-0 tabular-nums">
                        <span className="text-[var(--cc-positive)]">+{file.additions}</span>
                        {file.deletions > 0 && (
                          <span className="text-[var(--cc-danger)] ml-1">-{file.deletions}</span>
                        )}
                      </span>
                    </div>

                    {hasRowMetadata && (
                      <div className="flex items-center justify-between gap-1.5 pl-3">
                        <div className="flex items-center gap-1 min-w-0">
                          {isNeedsFollowUp && (
                            <span
                              data-file-followup-pill="true"
                              aria-label="Needs follow-up"
                              title="Needs follow-up"
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[var(--cc-followup-border)] bg-[var(--cc-followup-soft)] text-[var(--cc-followup)] text-[9.5px] font-mono font-semibold leading-none"
                            >
                              Follow-Up
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {criticalCount > 0 && (
                            <span
                              data-file-risk-tone={hasTodo ? 'danger' : 'signal'}
                              aria-label={fileRiskAriaLabel}
                              title={fileRiskAriaLabel}
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold leading-none tabular-nums ${
                                hasTodo
                                  ? 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)]'
                                  : 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                              }`}
                            >
                              {hasTodo ? (
                                <Flag className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              ) : (
                                <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>{fileRiskLabel}</span>
                            </span>
                          )}
                          {notesCount > 0 && (
                            <span
                              title={`${notesCount} anchored note${notesCount === 1 ? '' : 's'}`}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] text-[10px] font-mono font-semibold leading-none tabular-nums"
                            >
                              <MessageSquare className="w-2.5 h-2.5 shrink-0" />
                              {notesCount}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
