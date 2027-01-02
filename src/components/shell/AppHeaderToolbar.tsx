import { useState } from 'react';
import {
  Bot,
  Eye,
  PenTool,
  Presentation,
  Redo2,
  Search,
  Undo2,
} from 'lucide-react';
import { useReadingDepth, type ReadingDepth } from '@/lib/readingDepth';
import type { ThemeMode } from '@/lib/theme';
import { formatShortcut } from '@/lib/workspaceShell';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { DisplayPreferencesMenu, ShareExportMenu } from './ShareExportMenu';

export interface AppHeaderToolbarProps {
  isAuthorMode: boolean;
  hideModeOnWideRail?: boolean;
  canUndo: boolean;
  canRedo: boolean;
  theme: ThemeMode;
  aiOpen: boolean;
  aiProviderLabel: string;
  bridgeOnline: boolean;
  dirtySinceExport?: boolean;
  exportMenuOpen: boolean;
  onExportMenuOpenChange: (open: boolean) => void;
  displayMenuOpen?: boolean;
  onDisplayMenuOpenChange?: (open: boolean) => void;
  readingDepth?: ReadingDepth;
  onChangeReadingDepth?: (depth: ReadingDepth) => void;
  onOpenPalette: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onAutoDraft: () => void;
  onToggleTheme: () => void;
  onToggleMode: () => void;
  onExportJson: () => void;
  onExportStandaloneHtml: () => void;
  onSaveToLocalBundles: () => void;
  onRequestResetToSample: () => void;
  onOpenPresent: () => void;
  onToggleAi: () => void;
}

export function AppHeaderToolbar({
  isAuthorMode,
  hideModeOnWideRail = false,
  canUndo,
  canRedo,
  theme,
  aiOpen,
  aiProviderLabel,
  bridgeOnline,
  dirtySinceExport = false,
  exportMenuOpen,
  onExportMenuOpenChange,
  displayMenuOpen,
  onDisplayMenuOpenChange,
  readingDepth,
  onChangeReadingDepth,
  onOpenPalette,
  onUndo,
  onRedo,
  onAutoDraft,
  onToggleTheme,
  onToggleMode,
  onExportJson,
  onExportStandaloneHtml,
  onSaveToLocalBundles,
  onRequestResetToSample,
  onOpenPresent,
  onToggleAi,
}: AppHeaderToolbarProps) {
  const [internalReadingDepth, setInternalReadingDepth] = useReadingDepth();
  const [internalDisplayMenuOpen, setInternalDisplayMenuOpen] = useState(false);

  const resolvedReadingDepth = readingDepth ?? internalReadingDepth;
  const handleReadingDepthChange = onChangeReadingDepth ?? setInternalReadingDepth;
  const resolvedDisplayMenuOpen = displayMenuOpen ?? internalDisplayMenuOpen;
  const handleDisplayMenuOpenChange = onDisplayMenuOpenChange ?? setInternalDisplayMenuOpen;

  return (
    <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
      {/* Cluster 1: Command Bar Search & Contextual History */}
      <div className="flex items-center gap-1">
        <ClarityTooltip label="Command Palette & Search" shortcut={formatShortcut('⌘K')}>
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Open Command Palette"
            className="cc-touch-pill inline-flex items-center justify-between gap-2 px-2 lg:px-2.5 py-1 lg:w-52 xl:w-56 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-xs text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)] hover:border-[var(--cc-border-default)] transition-colors"
          >
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline truncate">Search files, traces…</span>
            </span>
            <kbd className="cc-desktop-kbd cc-kbd hidden lg:inline-flex shrink-0 text-[10px] leading-none">
              {formatShortcut('⌘K')}
            </kbd>
          </button>
        </ClarityTooltip>

        {isAuthorMode && (canUndo || canRedo) && (
          <div className="hidden md:inline-flex items-center gap-0.5">
            <ClarityTooltip label="Undo" shortcut={formatShortcut('⌘Z')}>
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                aria-label="Undo"
                className="cc-btn-ghost inline-flex min-w-7 min-h-7 items-center justify-center p-1 disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </ClarityTooltip>
            <ClarityTooltip label="Redo" shortcut={formatShortcut('⇧⌘Z')}>
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                aria-label="Redo"
                className="cc-btn-ghost inline-flex min-w-7 min-h-7 items-center justify-center p-1 disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </ClarityTooltip>
          </div>
        )}
      </div>

      <span
        aria-hidden="true"
        className="hidden md:block w-px h-4 bg-[var(--cc-border-subtle)]"
      />

      {/* Cluster 2: Quiet Mode & Display Preferences */}
      <div className="flex items-center gap-1">
        <ClarityTooltip label="Switch between Author mode (edit & generate) and Reviewer view (add Q&A, check off files & flag risks without editing the brief)">
          <button
            type="button"
            onClick={onToggleMode}
            aria-label={`Switch mode (currently ${isAuthorMode ? 'Author' : 'Reviewer'})`}
            className={`cc-touch-pill ${hideModeOnWideRail ? 'inline-flex xl:hidden' : 'inline-flex'} items-center gap-1.5 px-1.5 sm:px-2 py-1 rounded-lg text-xs font-medium transition-colors ${
              isAuthorMode
                ? 'cc-btn-ghost text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
                : 'border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
            }`}
          >
            {isAuthorMode ? (
              <>
                <PenTool className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" aria-hidden="true" />
                <span className="hidden md:inline">Author</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 text-[var(--cc-positive)]" aria-hidden="true" />
                <span className="hidden md:inline">Reviewer</span>
              </>
            )}
          </button>
        </ClarityTooltip>

        <DisplayPreferencesMenu
          open={resolvedDisplayMenuOpen}
          onOpenChange={handleDisplayMenuOpenChange}
          readingDepth={resolvedReadingDepth}
          onChangeReadingDepth={handleReadingDepthChange}
          theme={theme}
          onToggleTheme={onToggleTheme}
        />
      </div>

      <span
        aria-hidden="true"
        className="hidden md:block w-px h-4 bg-[var(--cc-border-subtle)]"
      />

      {/* Cluster 3: Share, Present & Signature Iris Ask AI */}
      <div className="flex items-center gap-1 sm:gap-1.5">
        <ShareExportMenu
          open={exportMenuOpen}
          onOpenChange={onExportMenuOpenChange}
          bridgeOnline={bridgeOnline}
          isAuthorMode={isAuthorMode}
          dirtySinceExport={dirtySinceExport}
          onExportJson={onExportJson}
          onExportStandaloneHtml={onExportStandaloneHtml}
          onSaveToLocalBundles={onSaveToLocalBundles}
          onAutoDraft={onAutoDraft}
          onRequestResetToSample={onRequestResetToSample}
        />

        <ClarityTooltip label="Launch Guided Presentation Mode" shortcut="P">
          <button
            type="button"
            onClick={onOpenPresent}
            aria-label="Launch Presentation Mode"
            className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs"
          >
            <Presentation className="w-3.5 h-3.5 text-[var(--cc-accent)]" aria-hidden="true" />
            <span className="hidden md:inline">Present</span>
          </button>
        </ClarityTooltip>

        <ClarityTooltip
          label={`Toggle Interactive AI Agent · ${aiProviderLabel}`}
          shortcut={formatShortcut('⌘J')}
        >
          <button
            type="button"
            onClick={onToggleAi}
            aria-label="Toggle Ask AI drawer"
            aria-pressed={aiOpen}
            className={`cc-touch-pill inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs ${
              aiOpen
                ? 'rounded-lg font-semibold border border-[var(--cc-text-primary)] bg-[var(--cc-text-primary)] text-[var(--cc-bg-canvas)] transition-colors'
                : 'cc-btn-ai'
            }`}
          >
            <Bot className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Ask AI</span>
            <kbd className="cc-desktop-kbd hidden 2xl:inline text-[10px] opacity-75 font-mono">
              {formatShortcut('⌘J')}
            </kbd>
          </button>
        </ClarityTooltip>
      </div>
    </div>
  );
}
