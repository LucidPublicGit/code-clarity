import { useCallback, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  Eye,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Upload,
} from 'lucide-react';
import type { ClarityDocument } from '@shared/schema';
import {
  handleTablistKeyDown,
  NAV_TABS,
  type NavTabDefinition,
  type TabId,
} from '@/lib/workspaceShell';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { BrandMark } from './BrandMark';
import { getVcsDisplayMeta, VcsBadge } from './VcsBadge';
import { TabBadge } from './WorkspaceNavTabs';

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'code-clarity.sidebar-collapsed.v1';

function loadSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveSidebarCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? 'true' : 'false');
  } catch {
    // Ignore restricted storage environments
  }
}

export interface WorkspaceSidebarRailProps {
  doc: ClarityDocument;
  tabs?: readonly NavTabDefinition[];
  activeTab: TabId;
  tabBadges: Record<TabId, number>;
  auditBadgeTone?: 'danger' | 'signal';
  reviewedFilesCount?: number;
  isAuthorMode?: boolean;
  onSelectTab: (tab: TabId) => void;
  onOpenImport?: () => void;
  onToggleMode?: () => void;
}

export function WorkspaceSidebarRail({
  doc,
  tabs = NAV_TABS,
  activeTab,
  tabBadges,
  auditBadgeTone = 'danger',
  reviewedFilesCount = 0,
  isAuthorMode,
  onSelectTab,
  onOpenImport,
  onToggleMode,
}: WorkspaceSidebarRailProps) {
  const [collapsed, setCollapsed] = useState<boolean>(() => loadSidebarCollapsed());
  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});
  const tabIds = useMemo(() => tabs.map((t) => t.id), [tabs]);
  const vcsMeta = getVcsDisplayMeta(doc.vcs.type);
  const totalFilesCount = doc.files.length;
  const traceCount = doc.traces.length;

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      saveSidebarCollapsed(next);
      return next;
    });
  }, []);

  const handleVerticalTabKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLButtonElement>, idx: number) => {
      if (tabIds.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextId = tabIds[(idx + 1) % tabIds.length];
        onSelectTab(nextId);
        tabRefs.current[nextId]?.focus();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        const nextId = tabIds[(idx - 1 + tabIds.length) % tabIds.length];
        onSelectTab(nextId);
        tabRefs.current[nextId]?.focus();
        return;
      }
      handleTablistKeyDown(e, tabIds, idx, onSelectTab, (nextId) =>
        tabRefs.current[nextId]?.focus()
      );
    },
    [onSelectTab, tabIds]
  );

  const metaLine = doc.vcs.branchOrStream?.trim()
    ? doc.vcs.branchOrStream.trim()
    : vcsMeta.label;

  return (
    <aside
      aria-label="Workspace rail"
      className={`hidden xl:flex flex-col shrink-0 bg-[var(--cc-bg-rail)] border-r border-[var(--cc-border-subtle)] select-none transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        collapsed ? 'w-[60px]' : 'w-[228px]'
      }`}
    >
      {/* 1. Top Header Row (single persistent Collapse/Expand toggle preserves DOM focus) */}
      <div
        className={`shrink-0 border-b border-[var(--cc-border-subtle)] flex items-center ${
          collapsed
            ? 'flex-col justify-center gap-1.5 py-2 px-2'
            : 'min-h-11 justify-between px-3 gap-2'
        }`}
      >
        <BrandMark iconOnly={collapsed} titleClassName="inline" />
        <ClarityTooltip
          label={collapsed ? 'Expand workspace rail' : 'Collapse workspace rail'}
          side="right"
        >
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand workspace rail' : 'Collapse workspace rail'}
            aria-expanded={!collapsed}
            className={`cc-btn-ghost inline-flex items-center justify-center text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] shrink-0 ${
              collapsed ? 'w-9 h-7' : 'w-7 h-7'
            }`}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </ClarityTooltip>
      </div>

      {collapsed && onOpenImport && (
        <div className="shrink-0 flex flex-col items-center pt-2 pb-1 px-2">
          <ClarityTooltip label="Import from Git, GitHub PR, Perforce, diff, or file" side="right">
            <button
              type="button"
              onClick={onOpenImport}
              aria-label="Load or import briefing"
              className="cc-btn-ghost w-9 h-8 inline-flex items-center justify-center text-[var(--cc-accent)] hover:bg-[var(--cc-bg-surface)]"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
            </button>
          </ClarityTooltip>
        </div>
      )}

      {/* 2. Compact Active Briefing Summary (expanded mode only) */}
      {!collapsed && (
        <div className="shrink-0 px-2.5 pt-2.5 pb-1.5">
          <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-2.5">
            <ClarityTooltip
              label={`${vcsMeta.label} · ${doc.vcs.changelistId} — ${doc.title}`}
              side="right"
            >
              <div
                tabIndex={0}
                aria-label={`Briefing context: ${vcsMeta.label} ${doc.vcs.changelistId} — ${doc.title}`}
                className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cc-focus-ring)]"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <VcsBadge type={doc.vcs.type} compact />
                  <span className="font-mono text-xs font-semibold text-[var(--cc-text-primary)] truncate">
                    {doc.vcs.changelistId}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--cc-text-secondary)] truncate mt-1">
                  {doc.title}
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[var(--cc-text-muted)] mt-1">
                  <span className="truncate">{metaLine}</span>
                  <span className="shrink-0 tabular-nums">
                    {totalFilesCount} {totalFilesCount === 1 ? 'file' : 'files'}
                  </span>
                </div>
              </div>
            </ClarityTooltip>

            {onOpenImport && (
              <div className="mt-2 pt-2 border-t border-[var(--cc-border-subtle)]">
                <button
                  type="button"
                  onClick={onOpenImport}
                  aria-label="Load or import briefing"
                  className="cc-btn-ghost w-full inline-flex items-center justify-center gap-1.5 px-2 py-1 text-[11px] font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]"
                >
                  <Upload className="w-3 h-3 text-[var(--cc-accent)] shrink-0" aria-hidden="true" />
                  <span>Import</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Primary Vertical Navigation */}
      <nav
        role="tablist"
        aria-orientation="vertical"
        aria-label="Primary views"
        className={`flex-1 min-h-0 overflow-y-auto cc-scroll-thin py-2 space-y-0.5 ${
          collapsed ? 'px-2' : 'px-2.5'
        }`}
      >
        {tabs.map(({ id, label, fullLabel, description, icon: Icon }, idx) => {
          const active = activeTab === id;
          const badge = tabBadges[id];
          const showDiffProgress =
            !collapsed && id === 'diff' && badge <= 0 && reviewedFilesCount > 0 && totalFilesCount > 0;
          const showTraceCount = !collapsed && id === 'debugger' && badge <= 0 && traceCount > 0;
          const pipColor =
            id === 'audit' && auditBadgeTone === 'danger'
              ? 'bg-[var(--cc-danger)]'
              : 'bg-[var(--cc-signal)]';

          const buttonEl = (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              id={`nav-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`nav-panel-${id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelectTab(id)}
              onKeyDown={(e) => handleVerticalTabKeyDown(e, idx)}
              className={`relative w-full flex items-center rounded-lg text-xs transition-colors ${
                collapsed
                  ? 'justify-center h-9 px-0'
                  : 'gap-2.5 px-2.5 py-2'
              } ${
                active
                  ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)] border border-[var(--cc-accent-border)] font-medium'
                  : 'border border-transparent text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-surface)]'
              }`}
            >
              <Icon
                aria-hidden="true"
                className={`w-4 h-4 shrink-0 ${
                  active ? 'text-[var(--cc-accent)]' : 'text-[var(--cc-text-muted)]'
                }`}
              />
              {collapsed ? (
                <>
                  <span className="sr-only">{label}</span>
                  {badge > 0 && (
                    <span
                      aria-hidden="true"
                      className={`absolute top-1.5 right-2 w-1.5 h-1.5 rounded-full ${pipColor}`}
                    />
                  )}
                </>
              ) : (
                <>
                  <span className="truncate flex-1 text-left">{label}</span>
                  <TabBadge id={id} count={badge} auditBadgeTone={auditBadgeTone} />
                  {showDiffProgress && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] text-[10px] leading-none font-mono tabular-nums text-[var(--cc-text-muted)]">
                      {reviewedFilesCount}/{totalFilesCount}
                    </span>
                  )}
                  {showTraceCount && (
                    <span className="text-[10px] leading-none font-mono tabular-nums text-[var(--cc-text-muted)]">
                      {traceCount}
                    </span>
                  )}
                </>
              )}
            </button>
          );

          if (collapsed) {
            return (
              <ClarityTooltip
                key={id}
                label={badge > 0 ? `${fullLabel} (${badge}) — ${description}` : `${fullLabel} — ${description}`}
                side="right"
              >
                {buttonEl}
              </ClarityTooltip>
            );
          }

          return buttonEl;
        })}
      </nav>

      {/* 4. Bottom Rail Utility Strip (Studio mode only) */}
      {typeof isAuthorMode === 'boolean' && onToggleMode && (
        <div
          className={`shrink-0 border-t border-[var(--cc-border-subtle)] py-2 space-y-1 ${
            collapsed ? 'px-2 flex flex-col items-center' : 'px-2.5'
          }`}
        >
          <ClarityTooltip
            label={
              isAuthorMode
                ? 'Author mode — click to preview as Reviewer'
                : 'Reviewer preview — click to return to Author mode'
            }
            side="right"
          >
            <button
              type="button"
              onClick={onToggleMode}
              aria-label={
                isAuthorMode
                  ? 'Author workspace mode — toggle preview'
                  : 'Reviewer preview mode — toggle editing'
              }
              className={`inline-flex items-center rounded-lg text-xs font-medium transition-colors ${
                collapsed ? 'justify-center w-9 h-8 px-0' : 'w-full gap-2 px-2.5 py-1.5'
              } ${
                isAuthorMode
                  ? 'cc-btn-ghost text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
                  : 'bg-[var(--cc-positive-soft)] border border-[var(--cc-positive-border)] text-[var(--cc-positive)]'
              }`}
            >
              {isAuthorMode ? (
                <PenTool className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" aria-hidden="true" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0" aria-hidden="true" />
              )}
              {!collapsed && (
                <>
                  <span className="flex-1 text-left truncate">
                    {isAuthorMode ? 'Author' : 'Reviewer'}
                  </span>
                  <span className="text-[10px] font-mono text-[var(--cc-text-muted)]">Mode</span>
                </>
              )}
            </button>
          </ClarityTooltip>
        </div>
      )}
    </aside>
  );
}
