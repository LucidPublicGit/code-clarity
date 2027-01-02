import { useEffect, useMemo, useRef } from 'react';
import { Clock, Flag } from 'lucide-react';
import { getScrollBehavior } from '@/lib/motion';
import {
  handleTablistKeyDown,
  NAV_TABS,
  type NavTabDefinition,
  type TabId,
} from '@/lib/workspaceShell';
import { ScrollFadeRow } from '@/components/ScrollAffordance';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';

export interface WorkspaceNavTabsProps {
  variant: 'desktop' | 'mobile';
  tabs?: readonly NavTabDefinition[];
  activeTab: TabId;
  tabBadges: Record<TabId, number>;
  auditBadgeTone?: 'danger' | 'signal';
  onSelectTab: (tab: TabId) => void;
}

export function TabBadge({
  id,
  count,
  auditBadgeTone = 'danger',
}: {
  id: TabId;
  count: number;
  auditBadgeTone?: 'danger' | 'signal';
}) {
  if (count <= 0) return null;
  if (id === 'audit') {
    const isDanger = auditBadgeTone === 'danger';
    return (
      <span
        aria-label={
          isDanger
            ? `${count} open critical risk${count === 1 ? '' : 's'} (action needed)`
            : `${count} open critical risk${count === 1 ? '' : 's'} (needs check)`
        }
        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] leading-none font-mono font-semibold tabular-nums border ${
          isDanger
            ? 'bg-[var(--cc-danger-soft)] text-[var(--cc-danger)] border-[var(--cc-danger-border)]'
            : 'bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] border-[var(--cc-signal-border)]'
        }`}
      >
        {isDanger ? (
          <Flag className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
        ) : (
          <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
        )}
        <span>{count}</span>
      </span>
    );
  }
  const qualifier =
    id === 'concepts'
      ? `pending concept proposal${count === 1 ? '' : 's'}`
      : id === 'qa'
        ? `unanswered question${count === 1 ? '' : 's'}`
        : `item${count === 1 ? '' : 's'}`;
  return (
    <span className="px-1.5 py-0.5 rounded-full text-[10px] leading-none font-mono font-semibold tabular-nums bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] border border-[var(--cc-signal-border)]">
      {count}
      <span className="sr-only"> {qualifier}</span>
    </span>
  );
}

export function WorkspaceNavTabs({
  variant,
  tabs = NAV_TABS,
  activeTab,
  tabBadges,
  auditBadgeTone = 'danger',
  onSelectTab,
}: WorkspaceNavTabsProps) {
  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});
  const tabIds = useMemo(() => tabs.map((t) => t.id), [tabs]);

  useEffect(() => {
    if (variant !== 'mobile') return;
    const activeEl = tabRefs.current[activeTab];
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({
        inline: 'nearest',
        block: 'nearest',
        behavior: getScrollBehavior('smooth'),
      });
    }
  }, [variant, activeTab]);

  if (variant === 'desktop') {
    return (
      <nav
        role="tablist"
        aria-label="Primary views"
        className="hidden xl:flex items-center gap-0.5 bg-[var(--cc-bg-rail)] p-1 rounded-lg border border-[var(--cc-border-subtle)] min-w-0"
      >
        {tabs.map(({ id, label, fullLabel, description, icon: Icon }, idx) => {
          const active = activeTab === id;
          const badge = tabBadges[id];
          return (
            <ClarityTooltip key={id} label={`${fullLabel} — ${description}`}>
              <button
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
                onKeyDown={(e) =>
                  handleTablistKeyDown(e, tabIds, idx, onSelectTab, (nextId) =>
                    tabRefs.current[nextId]?.focus()
                  )
                }
                className={`relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors shrink-0 ${
                  active
                    ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)] border border-[var(--cc-accent-border)]'
                    : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-surface)]'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 ${
                    active ? 'text-[var(--cc-accent)]' : 'text-[var(--cc-text-muted)]'
                  }`}
                />
                <span>{label}</span>
                <TabBadge id={id} count={badge} auditBadgeTone={auditBadgeTone} />
              </button>
            </ClarityTooltip>
          );
        })}
      </nav>
    );
  }

  const depsKey = `${activeTab}:${tabIds.join(',')}:${tabBadges.concepts}:${tabBadges.audit}:${tabBadges.qa}`;

  return (
    <div className="xl:hidden shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-rail)]">
      <ScrollFadeRow
        scrollerClassName="px-2.5 py-1.5 flex items-center gap-1"
        fadeFrom="from-[var(--cc-bg-rail)]"
        role="tablist"
        ariaLabel="Primary views"
        showChevrons
        depsKey={depsKey}
      >
        {tabs.map(({ id, label, fullLabel, description, icon: Icon }, idx) => {
          const active = activeTab === id;
          const badge = tabBadges[id];
          return (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              id={`nav-tab-mobile-${id}`}
              type="button"
              role="tab"
              title={`${fullLabel} — ${description}`}
              aria-selected={active}
              aria-controls={`nav-panel-${id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelectTab(id)}
              onKeyDown={(e) =>
                handleTablistKeyDown(e, tabIds, idx, onSelectTab, (nextId) =>
                  tabRefs.current[nextId]?.focus()
                )
              }
              className={`cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shrink-0 transition-colors ${
                active
                  ? 'bg-[var(--cc-accent-soft)] text-[var(--cc-text-primary)] border border-[var(--cc-accent-border)]'
                  : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-surface)]'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 ${
                  active ? 'text-[var(--cc-accent)]' : 'text-[var(--cc-text-muted)]'
                }`}
              />
              <span>{label}</span>
              <TabBadge id={id} count={badge} auditBadgeTone={auditBadgeTone} />
            </button>
          );
        })}
      </ScrollFadeRow>
    </div>
  );
}
