// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { CommandPalette } from '@/components/CommandPalette';
import { ImportModal } from '@/components/ImportModal';
import { EnvironmentModal } from '@/components/EnvironmentModal';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import {
  ShortcutsHelpModal,
  StandaloneExportMenu,
  StandaloneHeaderToolbar,
  WorkspaceFooter,
} from '@/components/shell';
import { StandaloneRoot } from '@/standaloneMain';

function makeMinimalDiffDoc(id = 'minimal-standalone-diff'): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id,
    title: 'Fix Retry Backoff Clamping',
    summary: 'Clamps retry delay to avoid integer overflow on slow links.',
    createdAt: '2026-02-10T10:00:00.000Z',
    updatedAt: '2026-02-10T10:00:00.000Z',
    author: 'dev',
    vcs: {
      type: 'git',
      changelistId: 'PR #712',
      branchOrStream: 'main',
      stats: { filesChanged: 1, additions: 3, deletions: 1 },
    },
    files: [
      {
        id: 'file-retry',
        path: 'src/net/retry.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 3,
        deletions: 1,
        lines: [
          { lineNumber: 1, text: 'export function nextDelayMs(attempt: number) {', change: 'context' },
          { lineNumber: 2, text: '  return Math.min(30_000, 250 * 2 ** attempt);', change: 'added' },
          { lineNumber: 3, text: '}', change: 'context' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__;
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = '';
});

describe('Wave 1 UX Simplification — CommandPalette (AC-1)', () => {
  it('curates empty view to <= 15 items across <= 3 groups without Go to <Tab> or category-echo badges, while preserving full search', () => {
    const onOpenTab = vi.fn();
    const onToggleReadingDepth = vi.fn();
    const onToggleMode = vi.fn();
    const onOpenHelp = vi.fn();
    const onOpenAuditSubtab = vi.fn();
    const onClose = vi.fn();

    const richDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      assumptions: [
        ...(SAMPLE_UNREAL_CL.assumptions ?? []),
        {
          id: 'asm-unanchored-wave1',
          statement: 'Global backoff stays below 30 seconds',
          category: 'performance',
          severity: 'high',
          ifViolated: 'Request timeouts cascade',
          guardOrMitigation: 'Clamped via Math.min',
          status: 'flagged',
        },
      ],
    };

    render(
      <CommandPalette
        open={true}
        doc={richDoc}
        readingDepth="guided"
        isAuthorMode={true}
        onClose={onClose}
        onJumpToFile={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToQa={vi.fn()}
        onOpenTab={onOpenTab}
        onOpenAuditSubtab={onOpenAuditSubtab}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
        onOpenImport={vi.fn()}
        onToggleTheme={vi.fn()}
        onToggleReadingDepth={onToggleReadingDepth}
        onToggleMode={onToggleMode}
        onOpenHelp={onOpenHelp}
      />
    );

    const dialog = screen.getByRole('dialog', { name: /Command palette/i });
    const initialOptions = within(dialog).getAllByRole('option');
    const initialGroups = dialog.querySelectorAll('[cmdk-group]');

    // Curated empty state: <= 15 items (<= 12) across <= 3 focused groups
    expect(initialOptions.length).toBeGreaterThanOrEqual(5);
    expect(initialOptions.length).toBeLessThanOrEqual(15);
    expect(initialGroups.length).toBeLessThanOrEqual(3);

    // No 7x "Go to <Tab>" clutter when query is empty
    expect(within(dialog).queryByText(/^Go to /i)).toBeNull();

    // No redundant category-echo badges on Quick Actions
    for (const echo of ['Action', 'Tab', 'Theme', 'Mode', 'Reading', 'Help', 'Import', 'AI']) {
      const exactBadges = Array.from(dialog.querySelectorAll('span')).filter(
        (el) => el.textContent?.trim() === echo
      );
      expect(exactBadges.length).toBe(0);
    }

    // Concise plain-English placeholder
    const input = screen.getByRole('combobox') as HTMLInputElement;
    expect(input.placeholder).toMatch(/Search files \(file:42\), concepts, risks, Q&A, or commands/i);

    // Empty ? shortcut opens Shortcuts Help immediately
    fireEvent.keyDown(input, { key: '?' });
    expect(onOpenHelp).toHaveBeenCalledTimes(1);

    // Typing "Go to Concepts" immediately finds the suppressed tab navigation command
    fireEvent.change(input, { target: { value: 'Go to Concepts' } });
    fireEvent.click(within(dialog).getByRole('option', { name: /Go to Concepts/i }));
    expect(onOpenTab).toHaveBeenCalledWith('concepts');

    // Typing "Expert Skim" immediately finds reading depth toggle
    fireEvent.change(input, { target: { value: 'Expert Skim' } });
    fireEvent.click(within(dialog).getByRole('option', { name: /Switch to Expert Skim/i }));
    expect(onToggleReadingDepth).toHaveBeenCalledTimes(1);

    // Typing "Reviewer View" immediately finds mode toggle
    fireEvent.change(input, { target: { value: 'Reviewer View' } });
    fireEvent.click(within(dialog).getByRole('option', { name: /Switch to Reviewer View/i }));
    expect(onToggleMode).toHaveBeenCalledTimes(1);

    // Typing an unanchored risk finds it with meaningful disposition badge and routes to Audit
    fireEvent.change(input, { target: { value: 'Global backoff stays below' } });
    expect(within(dialog).getByText('TODO · High')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('option', { name: /Global backoff stays below/i }));
    expect(onOpenAuditSubtab).toHaveBeenCalledWith('assumptions');
  });
});

describe('Wave 1 UX Simplification — ImportModal (AC-2)', () => {
  it('keeps all Git, Perforce, and local tabs visible offline with Paste Diff selected, copyable Git fallback commands, and clarified Open File auto-fill copy', () => {
    render(
      <ImportModal
        open={true}
        bridgeOnline={false}
        bridgeTools={{ p4: false, git: false, gh: false, claude: false, codex: false, gemini: false }}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    expect(screen.getByText('Import Changes or Briefing')).toBeTruthy();

    // All 5 tabs are always visible offline, with Offline badges on VCS tabs and Paste Diff selected
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(5);

    const gitTab = screen.getByRole('tab', { name: /Git Repo/i });
    const ghPrTab = screen.getByRole('tab', { name: /GitHub PR/i });
    const p4Tab = screen.getByRole('tab', { name: /Perforce \(p4\)/i });
    const diffTab = screen.getByRole('tab', { name: /Paste Diff \/ Patch/i });
    const fileTab = screen.getByRole('tab', { name: /Open File/i });

    expect(gitTab.textContent).toContain('Offline');
    expect(ghPrTab.textContent).toContain('Offline');
    expect(p4Tab.textContent).toContain('Offline');
    expect(diffTab.getAttribute('aria-selected')).toBe('true');
    expect(fileTab).toBeTruthy();

    // Switching to Git Repo shows copyable fallback commands and a shortcut back to Paste Diff
    fireEvent.click(gitTab);
    expect(screen.getByText('git show HEAD')).toBeTruthy();
    expect(screen.getByText('git diff main..HEAD')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copy command: git show HEAD/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copy command: git diff main\.\.HEAD/i })).toBeTruthy();
    const pasteDiffShortcut = screen.getByRole('button', { name: /Paste output in Diff tab/i });
    expect(pasteDiffShortcut).toBeTruthy();
    fireEvent.click(pasteDiffShortcut);
    expect(screen.getByRole('tab', { name: /Paste Diff \/ Patch/i }).getAttribute('aria-selected')).toBe(
      'true'
    );

    // Open File tab clarifies auto-fill only applies to .diff / .patch files
    fireEvent.click(screen.getByRole('tab', { name: /Open File/i }));
    expect(
      screen.getByRole('checkbox', {
        name: /Auto-fill starter overview & risks \(applies to \.diff \/ \.patch files\)/i,
      })
    ).toBeTruthy();
  });

  it('shows Not installed badges and disables Perforce and Git submit buttons online when their CLIs are missing, and cleans up revision & saved bundle copy', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        items: [
          {
            filename: 'retry-fix.clarity.json',
            title: 'Retry Backoff Fix',
            changelistId: 'PR #712',
            updatedAt: '2026-02-10T12:00:00.000Z',
            filesCount: 1,
          },
          {
            filename: 'multi-file.clarity.json',
            title: 'Multi File Update',
            changelistId: 'PR #715',
            updatedAt: '2026-02-12T12:00:00.000Z',
            filesCount: 3,
          },
        ],
      }),
    } as Response);

    const { rerender } = render(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={{ p4: false, git: false, gh: true, claude: false, codex: false, gemini: false }}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    // Online with missing p4 & git -> both tabs are immediately visible with "Not installed" badges
    const p4Tab = screen.getByRole('tab', { name: /Perforce \(p4\)/i });
    const gitTab = screen.getByRole('tab', { name: /Git Repo/i });
    expect(p4Tab.textContent).toContain('Not installed');
    expect(gitTab.textContent).toContain('Not installed');

    // Online with missing p4 -> Perforce submit is disabled
    fireEvent.click(p4Tab);
    const p4Submit = screen.getByRole('button', { name: /Import Perforce CL/i }) as HTMLButtonElement;
    expect(p4Submit.disabled).toBe(true);

    // Online with missing git -> Git submit is disabled
    fireEvent.click(gitTab);
    const gitSubmit = screen.getByRole('button', { name: /Import Git Diff/i }) as HTMLButtonElement;
    expect(gitSubmit.disabled).toBe(true);

    // Saved bundles use proper pluralization, show updated date, and omit bundles/local/ jargon
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Saved \(2\)/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('tab', { name: /Saved \(2\)/i }));
    expect(screen.getByText(/1 file · Updated/i)).toBeTruthy();
    expect(screen.getByText(/3 files · Updated/i)).toBeTruthy();
    expect(screen.queryByText(/file\(s\)/i)).toBeNull();
    expect(screen.queryByText(/bundles\/local\//i)).toBeNull();

    // Revision mode uses Upload File tab, Apply Revision Diff CTA, and universal placeholder
    rerender(
      <ImportModal
        open={false}
        mode="revision"
        baseDoc={makeMinimalDiffDoc()}
        bridgeOnline={false}
        bridgeTools={{ p4: false, git: false, gh: false, claude: false, codex: false, gemini: false }}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );
    rerender(
      <ImportModal
        open={true}
        mode="revision"
        baseDoc={makeMinimalDiffDoc()}
        bridgeOnline={false}
        bridgeTools={{ p4: false, git: false, gh: false, claude: false, codex: false, gemini: false }}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    expect(screen.getByRole('tab', { name: 'Upload File' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Apply Revision Diff' })).toBeTruthy();
    const summaryInput = screen.getByLabelText(/Summary of Changes Since Last Round/i) as HTMLInputElement;
    expect(summaryInput.placeholder).toBe('e.g. Addressed review comments on error handling');
  });
});

describe('Wave 1 UX Simplification — EnvironmentModal (AC-3)', () => {
  it('renders an honest offline status card without misleading CLI statuses or TrueFoundry jargon, and uses plain labels online', () => {
    const onOpenAiSettings = vi.fn();
    const onClose = vi.fn();

    const { rerender } = render(
      <EnvironmentModal
        open={true}
        bridgeOnline={false}
        bridgeTools={{ p4: false, git: false, gh: false, claude: false, codex: false, gemini: false }}
        onClose={onClose}
        onOpenAiSettings={onOpenAiSettings}
      />
    );

    // Offline mode must NOT display misleading "Git CLI / Not found" or repeated CLI agent rows or TrueFoundry
    expect(screen.queryByText('Git CLI')).toBeNull();
    expect(screen.queryByText('Not found')).toBeNull();
    expect(screen.queryByText(/TrueFoundry/i)).toBeNull();
    expect(screen.queryByText(/Subscription OAuth CLIs/i)).toBeNull();
    expect(screen.queryByText(/to use CLI agents/i)).toBeNull();

    // Clear offline workspace card + collapsible Connect Local Tools disclosure
    expect(screen.getByText('Offline Viewer Mode')).toBeTruthy();
    expect(screen.getByText('Connect Local Tools (Git, Perforce, AI CLIs)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /AI Providers & API Keys/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenAiSettings).toHaveBeenCalledTimes(1);

    // Online mode uses plain "Local AI CLIs (Optional)" & "AI Providers & API Keys" + collapsed teammate setup
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ providers: {} }),
    } as Response);

    rerender(
      <EnvironmentModal
        open={true}
        bridgeOnline={true}
        bridgeTools={{ p4: false, git: true, gh: true, claude: false, codex: false, gemini: true }}
        onClose={onClose}
        onOpenAiSettings={onOpenAiSettings}
      />
    );

    expect(screen.getByText('Local AI CLIs (Optional)')).toBeTruthy();
    expect(screen.getByRole('button', { name: /AI Providers & API Keys/i })).toBeTruthy();
    expect(screen.queryByText(/TrueFoundry/i)).toBeNull();
    expect(screen.queryByText(/Subscription OAuth CLIs/i)).toBeNull();
    expect(screen.getByText('Share setup commands with teammates')).toBeTruthy();
    // gh is already ready, so install banner is not expanded
    expect(screen.queryByText(/brew install gh/i)).toBeNull();
  });
});

describe('Wave 1 UX Simplification — WorkspaceFooter & ShortcutsHelpModal (AC-4)', () => {
  it('slims WorkspaceFooter by omitting duplicate shortcut hints and Offline Demo AI label while keeping ? Shortcuts and live AI labels', () => {
    const onOpenHelp = vi.fn();

    const { rerender } = render(
      <WorkspaceFooter
        statusLabel="Offline Viewer · Setup"
        aiProviderLabel="Offline Demo"
        persistenceLabel="Autosaved"
        onOpenHelp={onOpenHelp}
      />
    );

    const footer = screen.getByRole('contentinfo');
    expect(within(footer).queryByText(/Offline Demo/i)).toBeNull();
    expect(within(footer).queryByText(/Jump/i)).toBeNull();
    expect(within(footer).queryByText(/Present/i)).toBeNull();
    expect(within(footer).queryByText(/Ask AI/i)).toBeNull();

    fireEvent.click(
      within(footer).getByRole('button', { name: /Keyboard shortcuts and quick guide/i })
    );
    expect(onOpenHelp).toHaveBeenCalledTimes(1);

    // Live configured AI provider IS displayed
    rerender(
      <WorkspaceFooter
        statusLabel="Local Tools Connected · Setup"
        statusActive
        aiProviderLabel="Claude Code"
        persistenceLabel="Autosaved"
        onOpenHelp={onOpenHelp}
      />
    );
    expect(within(screen.getByRole('contentinfo')).getByText('Claude Code')).toBeTruthy();
  });

  it('removes duplicate Reading Depth section and orphan Tabs & Menus card from ShortcutsHelpModal while keeping collapsible Which View to Use', () => {
    const onSelectTab = vi.fn();
    const onClose = vi.fn();

    render(
      <ShortcutsHelpModal
        open={true}
        isAuthorMode={false}
        onClose={onClose}
        onSelectTab={onSelectTab}
      />
    );

    expect(screen.queryByText('Reading Depth')).toBeNull();
    expect(screen.queryByText('Tabs & Menus')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Workspace' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Diff Browser' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Debugger' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Presentation Mode' })).toBeTruthy();

    // Which View to Use is tucked inside a collapsible <details> and stays clickable when expanded
    const summary = screen.getByText('Which View to Use');
    const details = summary.closest('details');
    expect(details).not.toBeNull();
    expect(details?.hasAttribute('open')).toBe(false);

    fireEvent.click(summary);
    fireEvent.click(screen.getByRole('button', { name: /Diff Browser/i }));
    expect(onSelectTab).toHaveBeenCalledWith('diff');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Wave 1 UX Simplification — Standalone HTML Reviewer Polish (AC-5)', () => {
  it('hides empty Concepts/Flow/Debugger tabs on a minimal diff doc, calms footer & Ask AI button, omits permanent footer Reset Local Notes, and uses clear reviewer export labels', async () => {
    const doc = makeMinimalDiffDoc();
    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = doc;
    // Start on a hidden tab hash to verify safe fallback to Overview
    window.location.hash = '#concepts';

    render(<StandaloneRoot />);

    // Desktop tablist shows ONLY Overview, Diff, Audit, Q&A (empty Concepts/Flow/Debugger hidden)
    const desktopTablist = screen.getAllByRole('tablist', { name: 'Primary views' })[0];
    const tabNames = within(desktopTablist)
      .getAllByRole('tab')
      .map((t) => t.textContent?.trim());
    expect(tabNames).toEqual(['Overview', 'Diff', 'Audit', 'Q&A']);

    // Safely fell back from #concepts to Overview
    expect(
      within(desktopTablist).getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')
    ).toBe('true');

    // Ask AI button uses calm secondary styling on Offline Demo
    const askAiBtn = screen.getByRole('button', { name: /Toggle Ask AI drawer/i });
    expect(askAiBtn.className).toContain('cc-btn-secondary');

    // Add a reviewer question to create local progress, then verify footer still omits red Reset Local Notes
    fireEvent.click(within(desktopTablist).getByRole('tab', { name: /Q&A/i }));
    fireEvent.click(screen.getByRole('button', { name: /Ask a Question/i }));
    fireEvent.change(screen.getByLabelText('Question'), {
      target: { value: 'Should max delay be configurable?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Question' }));

    const footer = screen.getByRole('contentinfo');
    expect(footer.textContent).toContain('Offline briefing');
    expect(footer.textContent).not.toContain('Offline Demo');
    expect(within(footer).queryByRole('button', { name: /Reset Local Notes/i })).toBeNull();
    // No fake green bridge status dot in standalone footer
    expect(footer.querySelector('.bg-\\[var\\(--cc-positive\\)\\]')).toBeNull();

    // StandaloneExportMenu uses clear reviewer language and keeps Reset Local Notes safely inside the menu
    fireEvent.click(screen.getByRole('button', { name: 'Export briefing or reviewer feedback' }));
    const menu = await screen.findByRole('menu', {
      name: 'Standalone export and local notes options',
    });
    expect(
      within(menu).getByRole('menuitem', { name: /Save Review Feedback \(\.review\.json\)/i })
    ).toBeTruthy();
    expect(
      within(menu).getByRole('menuitem', {
        name: /Download original briefing \(\.clarity\.json\)/i,
      })
    ).toBeTruthy();
    expect(within(menu).getByText(/Nothing is sent automatically/i)).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: /Reset Local Notes/i })).toBeTruthy();
  });

  it('StandaloneHeaderToolbar styles Ask AI as secondary on Demo and accented when a live provider is configured', () => {
    const baseProps = {
      theme: 'dark' as const,
      aiOpen: false,
      exportMenuOpen: false,
      hasLocalOverlay: false,
      onExportMenuOpenChange: vi.fn(),
      onOpenPalette: vi.fn(),
      onToggleTheme: vi.fn(),
      onExportReviewPatch: vi.fn(),
      onDownloadClarityJson: vi.fn(),
      onRequestResetLocalNotes: vi.fn(),
      onOpenPresent: vi.fn(),
      onToggleAi: vi.fn(),
    };

    const { rerender } = render(
      <ClarityTooltipProvider>
        <StandaloneHeaderToolbar {...baseProps} aiProviderLabel="Offline Demo" />
      </ClarityTooltipProvider>
    );
    expect(screen.getByRole('button', { name: /Toggle Ask AI drawer/i }).className).toContain(
      'cc-btn-secondary'
    );

    rerender(
      <ClarityTooltipProvider>
        <StandaloneHeaderToolbar {...baseProps} aiProviderLabel="Anthropic" />
      </ClarityTooltipProvider>
    );
    const configuredAiBtn = screen.getByRole('button', { name: /Toggle Ask AI drawer/i });
    expect(configuredAiBtn.className).toContain('cc-btn-ai');
    expect(configuredAiBtn.className).not.toContain('bg-[var(--cc-accent-soft)]');
  });

  it('StandaloneExportMenu invokes reviewer feedback and original briefing callbacks cleanly', () => {
    const onExportReviewPatch = vi.fn();
    const onDownloadClarityJson = vi.fn();

    render(
      <ClarityTooltipProvider>
        <StandaloneExportMenu
          open={true}
          onOpenChange={vi.fn()}
          hasLocalOverlay={true}
          onExportReviewPatch={onExportReviewPatch}
          onDownloadClarityJson={onDownloadClarityJson}
          onRequestResetLocalNotes={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const menu = screen.getByRole('menu', { name: 'Standalone export and local notes options' });
    fireEvent.click(
      within(menu).getByRole('menuitem', { name: /Save Review Feedback \(\.review\.json\)/i })
    );
    expect(onExportReviewPatch).toHaveBeenCalledTimes(1);

    fireEvent.click(
      within(menu).getByRole('menuitem', {
        name: /Download original briefing \(\.clarity\.json\)/i,
      })
    );
    expect(onDownloadClarityJson).toHaveBeenCalledTimes(1);
  });
});
