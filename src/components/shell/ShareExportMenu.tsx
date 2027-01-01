import type { ReactNode } from 'react';
import { Menu } from '@base-ui/react/menu';
import {
  BookOpen,
  Check,
  Download,
  FileCode2,
  FileJson,
  Moon,
  RotateCcw,
  Save,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import type { ReadingDepth } from '@/lib/readingDepth';
import type { ThemeMode } from '@/lib/theme';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';

const menuItemBaseClass =
  'w-full text-left px-3 py-2 rounded-lg transition-colors outline-none hover:bg-[var(--cc-bg-hover)] data-[highlighted]:bg-[var(--cc-bg-hover)]';

interface HeaderMenuShellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  menuId: string;
  buttonLabel: string;
  buttonTitle: string;
  menuAriaLabel: string;
  triggerContent: ReactNode;
  children: ReactNode;
}

function HeaderMenuShell({
  open,
  onOpenChange,
  menuId,
  buttonLabel,
  buttonTitle,
  menuAriaLabel,
  triggerContent,
  children,
}: HeaderMenuShellProps) {
  return (
    <Menu.Root open={open} onOpenChange={(nextOpen) => onOpenChange(nextOpen)}>
      <ClarityTooltip label={buttonTitle}>
        <Menu.Trigger
          aria-label={buttonLabel}
          className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
        >
          {triggerContent}
        </Menu.Trigger>
      </ClarityTooltip>
      <Menu.Portal>
        <Menu.Positioner
          side="bottom"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-50"
        >
          <Menu.Popup
            id={menuId}
            aria-label={menuAriaLabel}
            className={cn(
              'cc-animate-modal w-[min(19rem,calc(100vw-1.5rem))] sm:w-76 max-h-[calc(100dvh-5rem)]',
              'overflow-y-auto cc-overscroll-contain rounded-xl border border-[var(--cc-border-default)]',
              'bg-[var(--cc-bg-elevated)] shadow-2xl p-1.5 space-y-0.5 focus:outline-none'
            )}
          >
            {children}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export interface ShareExportMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bridgeOnline: boolean;
  isAuthorMode: boolean;
  onExportJson: () => void;
  onExportStandaloneHtml: () => void;
  onSaveToLocalBundles: () => void;
  onAutoDraft: () => void;
  onRequestResetToSample: () => void;
}

export function ShareExportMenu({
  open,
  onOpenChange,
  bridgeOnline,
  isAuthorMode,
  onExportJson,
  onExportStandaloneHtml,
  onSaveToLocalBundles,
  onAutoDraft,
  onRequestResetToSample,
}: ShareExportMenuProps) {
  return (
    <HeaderMenuShell
      open={open}
      onOpenChange={onOpenChange}
      menuId="cc-share-menu"
      buttonLabel="Share or export briefing"
      buttonTitle="Download briefing files (.html or .clarity.json) — nothing is sent automatically"
      menuAriaLabel="Share and export options"
      triggerContent={
        <>
          <Share2 className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
          <span className="hidden md:inline">Share</span>
        </>
      }
    >
      <Menu.Item
        nativeButton
        render={<button type="button" />}
        onClick={onExportStandaloneHtml}
        className={cn(menuItemBaseClass, 'flex items-start gap-2.5')}
      >
        <FileCode2 className="w-4 h-4 text-[var(--cc-positive)] shrink-0 mt-0.5" />
        <div>
          <div className="text-xs font-semibold text-[var(--cc-text-primary)]">
            Download reviewer briefing <code className="cc-inline-code">.html</code>
          </div>
          <div className="text-xs text-[var(--cc-text-muted)] mt-0.5">
            Reviewers can open this offline in any browser. Nothing is sent automatically.
          </div>
        </div>
      </Menu.Item>

      <Menu.Item
        nativeButton
        render={<button type="button" />}
        onClick={onExportJson}
        className={cn(menuItemBaseClass, 'flex items-start gap-2.5')}
      >
        <Download className="w-4 h-4 text-[var(--cc-accent)] shrink-0 mt-0.5" />
        <div>
          <div className="text-xs font-semibold text-[var(--cc-text-primary)]">
            Download full briefing copy <code className="cc-inline-code">.clarity.json</code>
          </div>
          <div className="text-xs text-[var(--cc-text-muted)] mt-0.5">
            Teammates can edit this in Code Clarity Studio. Nothing is sent automatically.
          </div>
        </div>
      </Menu.Item>

      {bridgeOnline && isAuthorMode && (
        <Menu.Item
          nativeButton
          render={<button type="button" />}
          onClick={onSaveToLocalBundles}
          className={cn(menuItemBaseClass, 'flex items-start gap-2.5')}
        >
          <Save className="w-4 h-4 text-[var(--cc-signal)] shrink-0 mt-0.5" />
          <div>
            <div className="text-xs font-semibold text-[var(--cc-text-primary)]">
              Save to Local Bundles
            </div>
            <div className="text-xs text-[var(--cc-text-muted)] mt-0.5">
              Saves a copy to <code className="cc-inline-code">bundles/local/</code> on this
              machine so you can reopen it in Studio anytime.
            </div>
          </div>
        </Menu.Item>
      )}

      {isAuthorMode && (
        <Menu.Item
          nativeButton
          render={<button type="button" />}
          onClick={onAutoDraft}
          className={cn(menuItemBaseClass, 'flex items-start gap-2.5')}
        >
          <Sparkles className="w-4 h-4 text-[var(--cc-violet)] shrink-0 mt-0.5" />
          <div>
            <div className="text-xs font-semibold text-[var(--cc-text-primary)]">
              Auto-Draft Missing Sections
            </div>
            <div className="text-xs text-[var(--cc-text-muted)] mt-0.5">
              Fills empty change map, risks, decisions, checks &amp; concept ideas locally (no AI
              or network needed).
            </div>
          </div>
        </Menu.Item>
      )}

      <Menu.Separator className="my-1 border-t border-[var(--cc-border-subtle)]" />

      <Menu.Item
        nativeButton
        render={<button type="button" />}
        onClick={onRequestResetToSample}
        className={cn(
          menuItemBaseClass,
          'flex items-center gap-2.5 text-xs text-[var(--cc-text-secondary)]'
        )}
      >
        <RotateCcw className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
        Reset to Sample CL
      </Menu.Item>
    </HeaderMenuShell>
  );
}

export interface DisplayPreferencesMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  readingDepth: ReadingDepth;
  onChangeReadingDepth: (depth: ReadingDepth) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function DisplayPreferencesMenu({
  open,
  onOpenChange,
  readingDepth,
  onChangeReadingDepth,
  theme,
  onToggleTheme,
}: DisplayPreferencesMenuProps) {
  const isSkim = readingDepth === 'skim';

  return (
    <HeaderMenuShell
      open={open}
      onOpenChange={onOpenChange}
      menuId="cc-display-preferences-menu"
      buttonLabel="Display and reading preferences"
      buttonTitle={`Display preferences · ${isSkim ? 'Expert Skim' : 'Guided'} · ${theme === 'dark' ? 'Dark' : 'Light'} theme`}
      menuAriaLabel="Display and reading preferences"
      triggerContent={
        <>
          <SlidersHorizontal
            className={cn(
              'w-3.5 h-3.5',
              isSkim ? 'text-[var(--cc-accent)]' : 'text-[var(--cc-text-muted)]'
            )}
          />
          <span className="hidden md:inline">View</span>
        </>
      }
    >
      <Menu.Group>
        <Menu.GroupLabel className="px-3 pt-1.5 pb-1 text-[10px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]">
          Reading Depth
        </Menu.GroupLabel>
        <Menu.RadioGroup
          value={readingDepth}
          onValueChange={(nextValue) => {
            if (nextValue === 'guided' || nextValue === 'skim') {
              onChangeReadingDepth(nextValue);
            }
          }}
        >
          <Menu.RadioItem
            value="guided"
            nativeButton
            render={<button type="button" />}
            className={cn(menuItemBaseClass, 'flex items-start justify-between gap-2.5')}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <BookOpen className="w-4 h-4 text-[var(--cc-accent)] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-[var(--cc-text-primary)]">Guided</div>
                <div className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                  Full mental models, analogies &amp; inline glossary underlines.
                </div>
              </div>
            </div>
            <Menu.RadioItemIndicator className="shrink-0 mt-0.5">
              <Check className="w-3.5 h-3.5 text-[var(--cc-accent)]" aria-hidden="true" />
            </Menu.RadioItemIndicator>
          </Menu.RadioItem>

          <Menu.RadioItem
            value="skim"
            nativeButton
            render={<button type="button" />}
            className={cn(menuItemBaseClass, 'flex items-start justify-between gap-2.5')}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <Zap className="w-4 h-4 text-[var(--cc-signal)] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-[var(--cc-text-primary)]">
                  Expert Skim
                </div>
                <div className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                  Compact layout, collapsed guides &amp; faster code scanning.
                </div>
              </div>
            </div>
            <Menu.RadioItemIndicator className="shrink-0 mt-0.5">
              <Check className="w-3.5 h-3.5 text-[var(--cc-accent)]" aria-hidden="true" />
            </Menu.RadioItemIndicator>
          </Menu.RadioItem>
        </Menu.RadioGroup>
      </Menu.Group>

      <Menu.Separator className="my-1 border-t border-[var(--cc-border-subtle)]" />

      <Menu.Group>
        <Menu.GroupLabel className="px-3 pt-1 pb-1 text-[10px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]">
          Appearance
        </Menu.GroupLabel>
        <Menu.RadioGroup
          value={theme}
          onValueChange={(nextValue) => {
            if ((nextValue === 'dark' || nextValue === 'light') && nextValue !== theme) {
              onToggleTheme();
            }
          }}
        >
          <Menu.RadioItem
            value="dark"
            nativeButton
            render={<button type="button" />}
            className={cn(menuItemBaseClass, 'flex items-center justify-between gap-2.5')}
          >
            <div className="flex items-center gap-2.5 text-xs font-medium text-[var(--cc-text-primary)]">
              <Moon className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
              <span>Dark Theme</span>
            </div>
            <Menu.RadioItemIndicator className="shrink-0">
              <Check className="w-3.5 h-3.5 text-[var(--cc-accent)]" aria-hidden="true" />
            </Menu.RadioItemIndicator>
          </Menu.RadioItem>

          <Menu.RadioItem
            value="light"
            nativeButton
            render={<button type="button" />}
            className={cn(menuItemBaseClass, 'flex items-center justify-between gap-2.5')}
          >
            <div className="flex items-center gap-2.5 text-xs font-medium text-[var(--cc-text-primary)]">
              <Sun className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0" />
              <span>Light / Projector Theme</span>
            </div>
            <Menu.RadioItemIndicator className="shrink-0">
              <Check className="w-3.5 h-3.5 text-[var(--cc-accent)]" aria-hidden="true" />
            </Menu.RadioItemIndicator>
          </Menu.RadioItem>
        </Menu.RadioGroup>
      </Menu.Group>
    </HeaderMenuShell>
  );
}

export interface StandaloneExportMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hasLocalOverlay: boolean;
  onExportReviewPatch: () => void;
  onDownloadClarityJson: () => void;
  onRequestResetLocalNotes: () => void;
}

export function StandaloneExportMenu({
  open,
  onOpenChange,
  hasLocalOverlay,
  onExportReviewPatch,
  onDownloadClarityJson,
  onRequestResetLocalNotes,
}: StandaloneExportMenuProps) {
  return (
    <HeaderMenuShell
      open={open}
      onOpenChange={onOpenChange}
      menuId="cc-standalone-export-menu"
      buttonLabel="Export briefing or reviewer feedback"
      buttonTitle="Save review feedback (.review.json), download original briefing (.clarity.json), or reset local notes"
      menuAriaLabel="Standalone export and local notes options"
      triggerContent={
        <>
          <Download className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
          <span className="hidden md:inline">Export</span>
        </>
      }
    >
      <Menu.Item
        nativeButton
        render={<button type="button" />}
        onClick={onExportReviewPatch}
        className={cn(menuItemBaseClass, 'flex items-start gap-2.5')}
      >
        <FileJson className="w-4 h-4 text-[var(--cc-positive)] shrink-0 mt-0.5" />
        <div>
          <div className="text-xs font-semibold text-[var(--cc-text-primary)]">
            Save Review Feedback{' '}
            <span className="font-mono font-normal text-[var(--cc-text-muted)]">(.review.json)</span>
          </div>
          <div className="text-xs text-[var(--cc-text-muted)] mt-0.5">
            Saves your notes, file checks, Q&amp;A, and verdict to send back to the author. Nothing
            is sent automatically.
          </div>
        </div>
      </Menu.Item>

      <Menu.Item
        nativeButton
        render={<button type="button" />}
        onClick={onDownloadClarityJson}
        className={cn(menuItemBaseClass, 'flex items-start gap-2.5')}
      >
        <Download className="w-4 h-4 text-[var(--cc-accent)] shrink-0 mt-0.5" />
        <div>
          <div className="text-xs font-semibold text-[var(--cc-text-primary)]">
            Download original briefing{' '}
            <span className="font-mono font-normal text-[var(--cc-text-muted)]">(.clarity.json)</span>
          </div>
          <div className="text-xs text-[var(--cc-text-muted)] mt-0.5">
            Downloads the base briefing file (without local review notes) to open elsewhere.
          </div>
        </div>
      </Menu.Item>

      <Menu.Separator className="my-1 border-t border-[var(--cc-border-subtle)]" />

      <Menu.Item
        nativeButton
        render={(props) => (
          <button
            {...props}
            type="button"
            disabled={!hasLocalOverlay}
            aria-disabled={!hasLocalOverlay || undefined}
          />
        )}
        onClick={() => {
          if (!hasLocalOverlay) return;
          onRequestResetLocalNotes();
        }}
        className={cn(
          menuItemBaseClass,
          'flex items-center gap-2.5 text-xs text-[var(--cc-text-secondary)]',
          'disabled:opacity-40 disabled:cursor-not-allowed'
        )}
      >
        <RotateCcw className="w-3.5 h-3.5 text-[var(--cc-danger)] shrink-0" />
        Reset Local Notes
      </Menu.Item>
    </HeaderMenuShell>
  );
}
