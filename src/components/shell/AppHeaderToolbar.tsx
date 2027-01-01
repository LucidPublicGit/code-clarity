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
    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
      {/* Cluster 1: Search & Contextual History */}
      <div className="flex items-center gap-1">
        <ClarityTooltip label="Command Palette & Search" shortcut={formatShortcut('⌘K')}>
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Open Command Palette"
            className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-1.5 sm:px-2 py-1.5 text-xs"
          >
            <Search className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
            <kbd className="cc-desktop-kbd hidden 2xl:inline text-[10px] opacity-75 font-mono">
              {formatShortcut('⌘K')}
            </kbd>
          </button>
        </ClarityTooltip>

        {isAuthorMode && (canUndo || canRedo) && (
          <div className="hidden md:inline-flex items-center rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-0.5 gap-0.5">
            <ClarityTooltip label="Undo" shortcut={formatShortcut('⌘Z')}>
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                aria-label="Undo"
                className="inline-flex min-w-6 min-h-6 items-center justify-center p-1 rounded-md text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
            </ClarityTooltip>
            <ClarityTooltip label="Redo" shortcut={formatShortcut('⇧⌘Z')}>
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                aria-label="Redo"
                className="inline-flex min-w-6 min-h-6 items-center justify-center p-1 rounded-md text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </ClarityTooltip>
          </div>
        )}
      </div>

      <span
        aria-hidden="true"
        className="hidden md:block w-px h-4 bg-[var(--cc-border-subtle)]"
      />

      {/* Cluster 2: Mode & Display Preferences */}
      <div className="flex items-center gap-1">
        <ClarityTooltip label="Switch between Author mode (edit & generate) and Reviewer view (add Q&A, check off files & flag risks without editing the brief)">
          <button
            type="button"
            onClick={onToggleMode}
            aria-label={`Switch mode (currently ${isAuthorMode ? 'Author' : 'Reviewer'})`}
            className={`cc-touch-pill inline-flex items-center gap-1.5 px-1.5 sm:px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
              isAuthorMode
                ? 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)] hover:text-[var(--cc-text-primary)]'
                : 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
            }`}
          >
            {isAuthorMode ? (
              <>
                <PenTool className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
                <span className="hidden md:inline">Author</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 text-[var(--cc-positive)]" />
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

      {/* Cluster 3: Share, Present & AI */}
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
            className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-1.5 sm:px-2.5 py-1.5 text-xs"
          >
            <Presentation className="w-3.5 h-3.5 text-[var(--cc-signal)]" />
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
            className={`cc-touch-pill inline-flex items-center gap-1.5 px-1.5 sm:px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
              aiOpen
                ? 'border-[var(--cc-text-primary)] bg-[var(--cc-text-primary)] text-[var(--cc-bg-canvas)]'
                : 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] hover:opacity-90'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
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
