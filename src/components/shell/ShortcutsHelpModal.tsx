import { Fragment } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { ArrowUpRight, ChevronRight, Keyboard, X } from 'lucide-react';
import { formatShortcut, NAV_TABS, type TabId } from '@/lib/workspaceShell';

export interface ShortcutsHelpModalProps {
  open: boolean;
  isAuthorMode?: boolean;
  visibleTabIds?: readonly TabId[];
  onClose: () => void;
  onSelectTab?: (tab: TabId) => void;
}

interface ShortcutKeyPart {
  kind: 'key' | 'sep';
  text: string;
}

interface ShortcutEntry {
  id: string;
  label: string;
  parts: ShortcutKeyPart[];
}

interface ShortcutGroup {
  id: string;
  title: string;
  entries: ShortcutEntry[];
}

const k = (text: string): ShortcutKeyPart => ({ kind: 'key', text: formatShortcut(text) });
const sep = (text: string): ShortcutKeyPart => ({ kind: 'sep', text });

function buildShortcutGroups(
  isAuthorMode: boolean,
  visibleTabIds?: readonly TabId[]
): ShortcutGroup[] {
  const workspaceEntries: ShortcutEntry[] = [
    { id: 'palette', label: 'Command Palette', parts: [k('⌘K')] },
    { id: 'ai', label: 'Ask AI Drawer', parts: [k('⌘J')] },
    { id: 'go-back', label: 'Jump back to previous view', parts: [k('Alt+←')] },
    { id: 'present', label: 'Presentation Mode', parts: [k('P')] },
    { id: 'help', label: 'Shortcuts & Quick Guide', parts: [k('?')] },
  ];

  if (isAuthorMode) {
    workspaceEntries.push({
      id: 'undo-redo',
      label: 'Undo / Redo',
      parts: [k('⌘Z'), sep('/'), k('⇧⌘Z')],
    });
  }

  const groups: ShortcutGroup[] = [
    {
      id: 'workspace',
      title: 'Workspace',
      entries: workspaceEntries,
    },
  ];

  if (!visibleTabIds || visibleTabIds.includes('diff')) {
    groups.push({
      id: 'diff',
      title: 'Diff Browser',
      entries: [
        { id: 'diff-files', label: 'Previous / Next file', parts: [k('['), sep('/'), k(']')] },
        {
          id: 'diff-hunks',
          label: 'Previous / Next hunk',
          parts: [k('Alt+↑'), sep('/'), k('Alt+↓')],
        },
        { id: 'diff-reviewed', label: 'Mark file reviewed', parts: [k('V')] },
        { id: 'diff-followup', label: 'Flag file for follow-up', parts: [k('F')] },
        { id: 'diff-comment', label: 'Add Q&A comment at line', parts: [k('C')] },
        { id: 'diff-find', label: 'Find in file', parts: [k('⌘F'), sep('or'), k('/')] },
        {
          id: 'diff-match',
          label: 'Next / previous match in search',
          parts: [k('Enter'), sep('/'), k('⇧Enter')],
        },
        { id: 'diff-esc', label: 'Close search', parts: [k('Esc')] },
      ],
    });
  }

  if (!visibleTabIds || visibleTabIds.includes('flow')) {
    groups.push({
      id: 'flow',
      title: 'Flow Graph',
      entries: [
        { id: 'flow-zoom', label: 'Zoom in / out', parts: [k('+'), sep('/'), k('-')] },
        { id: 'flow-reset', label: 'Reset zoom (100%)', parts: [k('0')] },
        { id: 'flow-fit', label: 'Fit graph to view', parts: [k('F')] },
        { id: 'flow-center', label: 'Center selected step', parts: [k('C')] },
      ],
    });
  }

  if (!visibleTabIds || visibleTabIds.includes('debugger')) {
    groups.push({
      id: 'debugger',
      title: 'Debugger',
      entries: [
        {
          id: 'dbg-step',
          label: 'Step back / next',
          parts: [k('←'), sep('/'), k('→'), sep('or'), k('F10')],
        },
        { id: 'dbg-play', label: 'Play / Pause', parts: [k('Space')] },
        { id: 'dbg-restart', label: 'Restart trace', parts: [k('R')] },
        {
          id: 'dbg-hunks',
          label: 'Previous / Next hunk',
          parts: [k('Alt+↑'), sep('/'), k('Alt+↓')],
        },
        { id: 'dbg-find', label: 'Find in file', parts: [k('⌘F'), sep('or'), k('/')] },
      ],
    });
  }

  groups.push({
    id: 'presentation',
    title: 'Presentation Mode',
    entries: [
      {
        id: 'pres-nav',
        label: 'Previous / Next slide',
        parts: [k('←'), sep('/'), k('→'), sep(','), k('PgUp'), sep('/'), k('PgDn')],
      },
      { id: 'pres-advance', label: 'Advance slide', parts: [k('Space')] },
      { id: 'pres-spotlight', label: 'Toggle Focus Lines', parts: [k('S')] },
      { id: 'pres-predict', label: 'Toggle predict mode', parts: [k('V')] },
      { id: 'pres-rail', label: 'Toggle Slides', parts: [k('G')] },
      { id: 'pres-notes', label: 'Toggle presenter notes', parts: [k('N')] },
      { id: 'pres-qa', label: 'Capture live question', parts: [k('Q')] },
      { id: 'pres-esc', label: 'Exit presentation', parts: [k('Esc')] },
    ],
  });

  return groups;
}

export function ShortcutsHelpModal({
  open,
  isAuthorMode = false,
  visibleTabIds,
  onClose,
  onSelectTab,
}: ShortcutsHelpModalProps) {
  const shortcutGroups = buildShortcutGroups(isAuthorMode, visibleTabIds);
  const guideTabs = visibleTabIds
    ? NAV_TABS.filter((tab) => visibleTabIds.includes(tab.id))
    : NAV_TABS;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      {open && (
        <Dialog.Portal>
          <Dialog.Backdrop className="cc-animate-fade fixed inset-0 z-50 bg-[var(--cc-scrim)] backdrop-blur-sm" />
          <Dialog.Viewport className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
            <Dialog.Popup className="cc-animate-modal w-full max-w-2xl max-h-[88dvh] rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl flex flex-col overflow-hidden outline-none">
              {/* Header */}
              <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Keyboard className="w-4 h-4 text-[var(--cc-accent)] shrink-0" />
                  <div className="min-w-0">
                    <Dialog.Title className="font-display text-sm font-semibold text-[var(--cc-text-primary)] truncate">
                      Keyboard Shortcuts &amp; Quick Guide
                    </Dialog.Title>
                    <Dialog.Description className="text-xs text-[var(--cc-text-muted)] truncate">
                      Navigate faster with shortcuts or jump directly to any workspace view.
                    </Dialog.Description>
                  </div>
                </div>
                <Dialog.Close
                  aria-label="Close keyboard shortcuts and quick guide"
                  className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </Dialog.Close>
              </div>

              {/* Content */}
              <div className="flex-1 min-h-0 overflow-y-auto cc-scroll-thin cc-overscroll-contain px-4 pt-4 sm:px-5 sm:pt-5 cc-safe-pb-4 space-y-5">
                {/* 1. Keyboard Shortcuts */}
                <section aria-labelledby="cc-shortcuts-heading" className="space-y-2.5">
                  <h3 id="cc-shortcuts-heading" className="cc-eyebrow">
                    Keyboard Shortcuts
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {shortcutGroups.map((group) => (
                      <div
                        key={group.id}
                        className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-3.5 space-y-2"
                      >
                        <h4 className="text-xs font-semibold text-[var(--cc-text-primary)]">
                          {group.title}
                        </h4>
                        <dl className="space-y-1.5">
                          {group.entries.map((entry) => (
                            <div
                              key={entry.id}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <dt className="text-[var(--cc-text-secondary)] truncate">
                                {entry.label}
                              </dt>
                              <dd className="shrink-0 inline-flex items-center gap-1 text-[var(--cc-text-muted)]">
                                {entry.parts.map((part, idx) => (
                                  <Fragment key={`${entry.id}-${idx}`}>
                                    {part.kind === 'key' ? (
                                      <kbd className="cc-kbd">{part.text}</kbd>
                                    ) : (
                                      <span className="text-[10px]">{part.text}</span>
                                    )}
                                  </Fragment>
                                ))}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ))}
                  </div>
                </section>

                {/* 2. Which View to Use (collapsible) */}
                <details className="group rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)]">
                  <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer select-none px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-[var(--cc-text-primary)] hover:text-[var(--cc-accent)] transition-colors">
                    <span className="inline-flex items-center gap-1.5">
                      <ChevronRight
                        className="w-3.5 h-3.5 text-[var(--cc-text-muted)] transition-transform group-open:rotate-90 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Which View to Use</span>
                    </span>
                    <span className="text-[11px] font-normal text-[var(--cc-text-muted)]">
                      {onSelectTab ? 'Expand to jump to any view' : `${guideTabs.length} views`}
                    </span>
                  </summary>
                  <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--cc-border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {guideTabs.map((tab) => {
                      const TabIcon = tab.icon;
                      const inner = (
                        <>
                          <span className="w-7 h-7 rounded-lg bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] flex items-center justify-center shrink-0 text-[var(--cc-accent)]">
                            <TabIcon className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-semibold text-[var(--cc-text-primary)] truncate">
                              {tab.fullLabel}
                            </span>
                            <span className="block text-[11px] text-[var(--cc-text-muted)] leading-snug mt-0.5">
                              {tab.description}
                            </span>
                          </span>
                          {onSelectTab && (
                            <ArrowUpRight
                              className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--cc-text-muted)] group-hover/view:text-[var(--cc-accent)] transition-colors"
                              aria-hidden="true"
                            />
                          )}
                        </>
                      );

                      if (onSelectTab) {
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              onSelectTab(tab.id);
                              onClose();
                            }}
                            className="group/view text-left w-full rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] hover:bg-[var(--cc-bg-hover)] hover:border-[var(--cc-accent-border)] transition-colors px-3 py-2.5 flex items-start gap-2.5 cursor-pointer"
                          >
                            {inner}
                          </button>
                        );
                      }

                      return (
                        <div
                          key={tab.id}
                          className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-3 py-2.5 flex items-start gap-2.5"
                        >
                          {inner}
                        </div>
                      );
                    })}
                  </div>
                </details>
              </div>

              {/* Footer */}
              <div className="shrink-0 px-4 sm:px-5 py-2.5 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between gap-2 text-[11px] text-[var(--cc-text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  Press <kbd className="cc-kbd">?</kbd> anytime outside inputs to open this guide
                </span>
                <span className="hidden sm:inline-flex items-center gap-1">
                  <kbd className="cc-kbd">Esc</kbd>
                  <span>Close</span>
                </span>
              </div>
            </Dialog.Popup>
          </Dialog.Viewport>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
