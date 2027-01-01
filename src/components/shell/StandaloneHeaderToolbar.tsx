import { useState } from 'react';
import { Bot, Presentation, Search } from 'lucide-react';
import { useReadingDepth, type ReadingDepth } from '@/lib/readingDepth';
import type { ThemeMode } from '@/lib/theme';
import { formatShortcut } from '@/lib/workspaceShell';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { DisplayPreferencesMenu, StandaloneExportMenu } from './ShareExportMenu';

export interface StandaloneHeaderToolbarProps {
  theme: ThemeMode;
  aiOpen: boolean;
  aiProviderLabel: string;
  exportMenuOpen: boolean;
  hasLocalOverlay: boolean;
  hasUnexportedFeedback?: boolean;
  onExportMenuOpenChange: (open: boolean) => void;
  displayMenuOpen?: boolean;
  onDisplayMenuOpenChange?: (open: boolean) => void;
  readingDepth?: ReadingDepth;
  onChangeReadingDepth?: (depth: ReadingDepth) => void;
  onOpenPalette: () => void;
  onToggleTheme: () => void;
  onExportReviewPatch: () => void;
  onImportReviewPatch?: (file: File) => void;
  onDownloadClarityJson: () => void;
  onRequestResetLocalNotes: () => void;
  onOpenPresent: () => void;
  onToggleAi: () => void;
}

export function StandaloneHeaderToolbar({
  theme,
  aiOpen,
  aiProviderLabel,
  exportMenuOpen,
  hasLocalOverlay,
  hasUnexportedFeedback = false,
  onExportMenuOpenChange,
  displayMenuOpen,
  onDisplayMenuOpenChange,
  readingDepth,
  onChangeReadingDepth,
  onOpenPalette,
  onToggleTheme,
  onExportReviewPatch,
  onImportReviewPatch,
  onDownloadClarityJson,
  onRequestResetLocalNotes,
  onOpenPresent,
  onToggleAi,
}: StandaloneHeaderToolbarProps) {
  const [internalReadingDepth, setInternalReadingDepth] = useReadingDepth();
  const [internalDisplayMenuOpen, setInternalDisplayMenuOpen] = useState(false);

  const resolvedReadingDepth = readingDepth ?? internalReadingDepth;
  const handleReadingDepthChange = onChangeReadingDepth ?? setInternalReadingDepth;
  const resolvedDisplayMenuOpen = displayMenuOpen ?? internalDisplayMenuOpen;
  const handleDisplayMenuOpenChange = onDisplayMenuOpenChange ?? setInternalDisplayMenuOpen;
  const isAiConfigured =
    aiProviderLabel.trim().length > 0 &&
    !/^(offline\s+)?demo$/i.test(aiProviderLabel.trim()) &&
    !/^none$/i.test(aiProviderLabel.trim());

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {/* Cluster 1: Search */}
      <div className="flex items-center gap-1.5">
        <ClarityTooltip label="Command Palette & Search" shortcut={formatShortcut('⌘K')}>
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Open Command Palette"
            className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2 py-1.5 text-xs"
          >
            <Search className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
            <kbd className="cc-desktop-kbd hidden 2xl:inline text-[10px] opacity-75 font-mono">
              {formatShortcut('⌘K')}
            </kbd>
          </button>
        </ClarityTooltip>
      </div>

      <span
        aria-hidden="true"
        className="hidden md:block w-px h-4 bg-[var(--cc-border-subtle)]"
      />

      {/* Cluster 2: Display Preferences */}
      <div className="flex items-center gap-1">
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

      {/* Cluster 3: Export, Present & AI */}
      <div className="flex items-center gap-1.5">
        <StandaloneExportMenu
          open={exportMenuOpen}
          onOpenChange={onExportMenuOpenChange}
          hasLocalOverlay={hasLocalOverlay}
          hasUnexportedFeedback={hasUnexportedFeedback}
          onExportReviewPatch={onExportReviewPatch}
          onImportReviewPatch={onImportReviewPatch}
          onDownloadClarityJson={onDownloadClarityJson}
          onRequestResetLocalNotes={onRequestResetLocalNotes}
        />

        <ClarityTooltip label="Launch Guided Presentation Mode" shortcut="P">
          <button
            type="button"
            onClick={onOpenPresent}
            aria-label="Launch Presentation Mode"
            className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
          >
            <Presentation className="w-3.5 h-3.5 text-[var(--cc-signal)]" />
            <span className="hidden md:inline">Present</span>
          </button>
        </ClarityTooltip>

        <ClarityTooltip
          label={
            isAiConfigured
              ? `Toggle Interactive AI Agent · ${aiProviderLabel}`
              : 'Ask AI (configure an API key or explore offline demo)'
          }
          shortcut={formatShortcut('⌘J')}
        >
          <button
            type="button"
            onClick={onToggleAi}
            aria-label="Toggle Ask AI drawer"
            aria-pressed={aiOpen}
            className={
              aiOpen
                ? 'cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors border-[var(--cc-text-primary)] bg-[var(--cc-text-primary)] text-[var(--cc-bg-canvas)]'
                : isAiConfigured
                  ? 'cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] hover:opacity-90'
                  : 'cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs'
            }
          >
            <Bot
              className={
                aiOpen || isAiConfigured
                  ? 'w-3.5 h-3.5'
                  : 'w-3.5 h-3.5 text-[var(--cc-text-muted)]'
              }
            />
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
