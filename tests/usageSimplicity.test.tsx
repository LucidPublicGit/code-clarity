// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { NAV_TABS, useWorkspaceNavigation } from '@/lib/workspaceShell';
import { saveReadingDepth } from '@/lib/readingDepth';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { DebuggerView } from '@/components/DebuggerView';
import { FlowGraphView } from '@/components/FlowGraphView';
import { App } from '@/App';
import { StandaloneRoot } from '@/standaloneMain';
import { OverviewView } from '@/components/OverviewView';
import { ConceptsView } from '@/components/ConceptsView';
import { QAView } from '@/components/QAView';
import { ImportModal } from '@/components/ImportModal';
import { CommandPalette } from '@/components/CommandPalette';
import {
  ShortcutsHelpModal,
  StandaloneHeaderToolbar,
  useWorkspaceShortcuts,
  WorkspaceFooter,
} from '@/components/shell';
import { COMMAND_FLAG_SPECS, parseCliArgs } from '../cli/cliArgs';
import { runFromP4, runFromPr } from '../cli/code-clarity';

afterEach(() => {
  cleanup();
  saveReadingDepth('guided');
  window.location.hash = '';
  vi.restoreAllMocks();
});

describe('Usage Clarity & Simplicity — Navigation, Disclosure, Discoverability & CLI', () => {
  it('routes generic file clicks and file-only anchors to Diff Browser, notifies on unresolved anchors, and preserves explicit Debugger routing', () => {
    const onNotify = vi.fn();
    const { result } = renderHook(() =>
      useWorkspaceNavigation(SAMPLE_UNREAL_CL, { syncHash: false, onNotify })
    );

    // Every top-level nav tab exposes a crisp 1-line description for information scent
    expect(NAV_TABS.every((t) => t.description.trim().length > 10)).toBe(true);

    const targetFile = SAMPLE_UNREAL_CL.files[0];
    act(() => {
      result.current.handleJumpToFile(targetFile.id, 42);
    });
    expect(result.current.activeTab).toBe('diff');
    expect(result.current.activeDiffFileId).toBe(targetFile.id);
    expect(result.current.diffTarget?.fileId).toBe(targetFile.id);
    expect(result.current.diffTarget?.line).toBe(42);

    // File-only anchor also opens Diff Browser
    act(() => {
      result.current.setActiveTab('overview');
    });
    act(() => {
      result.current.handleJumpToAnchor({ fileId: targetFile.id, startLine: 10 });
    });
    expect(result.current.activeTab).toBe('diff');

    // Unresolved handleJumpToFile notifies cleanly instead of silently opening doc.files[0]
    act(() => {
      result.current.setActiveTab('overview');
    });
    onNotify.mockClear();
    act(() => {
      result.current.handleJumpToFile('does-not-exist-file-id');
    });
    expect(result.current.activeTab).toBe('overview');
    expect(onNotify).toHaveBeenCalledWith(
      expect.stringMatching(/no longer present/i),
      'info'
    );

    // Unresolved anchor notifies cleanly instead of silently switching tabs
    act(() => {
      result.current.setActiveTab('overview');
    });
    act(() => {
      result.current.handleJumpToAnchor({ fileId: 'missing-file-id', startLine: 99 });
    });
    expect(result.current.activeTab).toBe('overview');
    expect(onNotify).toHaveBeenCalledWith(
      expect.stringMatching(/no longer present/i),
      'info'
    );

    // Trace-step anchor still opens Debugger
    const step = SAMPLE_UNREAL_CL.traces[0].steps[0];
    act(() => {
      result.current.handleJumpToAnchor({ stepId: step.id, fileId: step.fileId });
    });
    expect(result.current.activeTab).toBe('debugger');

    // Explicit handleJumpToFileInDebugger opens Debugger
    act(() => {
      result.current.setActiveTab('overview');
    });
    act(() => {
      result.current.handleJumpToFileInDebugger(targetFile.id, 42);
    });
    expect(result.current.activeTab).toBe('debugger');
  });

  it('provides Diff <-> Debugger bridges, Next Unreviewed file advance, and hides duplicate desktop Mark Reviewed in DiffInspectorPane', () => {
    const onStepInDebugger = vi.fn();
    const onSelectFileId = vi.fn();
    const tracedFileId = SAMPLE_UNREAL_CL.traces[0].steps[0].fileId;
    const tracedFile = SAMPLE_UNREAL_CL.files.find((f) => f.id === tracedFileId)!;
    const otherFile = SAMPLE_UNREAL_CL.files.find((f) => f.id !== tracedFile.id)!;

    const { rerender } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={SAMPLE_UNREAL_CL}
          activeFileId={tracedFile.id}
          checkedFileIds={new Set([tracedFile.id])}
          onSelectFileId={onSelectFileId}
          onToggleFileReviewed={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onStepInDebugger={onStepInDebugger}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Step in Debugger button bridges to the traced step
    fireEvent.click(screen.getByRole('button', { name: /Step in Debugger/i }));
    expect(onStepInDebugger).toHaveBeenCalledTimes(1);

    // Unified smart progression CTA advances to the next unreviewed file
    const getSmartNextButton = () => {
      const guidedBar = screen.getByTestId('diff-guided-review-bar');
      const btn = guidedBar.querySelector<HTMLButtonElement>(
        '[data-testid="diff-next-critical-btn"], [data-testid="diff-next-recommended-btn"], [data-testid="diff-next-unreviewed-btn"]'
      );
      expect(btn).toBeTruthy();
      expect(btn!.textContent).toMatch(
        /Next Open Risk File|Next TODO File|Next Recommended|Next Unreviewed/i
      );
      return btn!;
    };

    fireEvent.click(getSmartNextButton());
    expect(onSelectFileId).toHaveBeenCalledWith(otherFile.id);

    // Inspector's Mark Reviewed has lg:hidden so desktop has no duplicate button
    const markButtons = screen.getAllByRole('button', { name: /Reviewed/i });
    expect(markButtons.some((btn) => btn.className.includes('lg:hidden'))).toBe(true);

    // Smart progression CTA wraps around from the last file back to the first unreviewed file (3-file doc)
    const threeFileDoc = {
      ...SAMPLE_UNREAL_CL,
      id: 'three-file-wrap-doc',
      files: [
        SAMPLE_UNREAL_CL.files[0],
        SAMPLE_UNREAL_CL.files[1],
        { ...SAMPLE_UNREAL_CL.files[0], id: 'file-third', path: 'Source/Third.cpp' },
      ],
    };
    onSelectFileId.mockClear();
    rerender(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={threeFileDoc}
          activeFileId="file-third"
          checkedFileIds={new Set(['file-third', SAMPLE_UNREAL_CL.files[1].id])}
          onSelectFileId={onSelectFileId}
          onToggleFileReviewed={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onStepInDebugger={onStepInDebugger}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    fireEvent.click(getSmartNextButton());
    expect(onSelectFileId).toHaveBeenCalledWith(SAMPLE_UNREAL_CL.files[0].id);

    // When all files are reviewed, smart progression CTA hides cleanly and "All reviewed" badge appears
    rerender(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={SAMPLE_UNREAL_CL}
          activeFileId={tracedFile.id}
          checkedFileIds={new Set(SAMPLE_UNREAL_CL.files.map((f) => f.id))}
          onSelectFileId={onSelectFileId}
          onToggleFileReviewed={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onStepInDebugger={onStepInDebugger}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    const completedGuidedBar = screen.getByTestId('diff-guided-review-bar');
    expect(within(completedGuidedBar).queryByRole('button')).toBeNull();
    const allReviewedBadge = screen.getByTestId('diff-all-reviewed-badge');
    expect(allReviewedBadge.textContent).toMatch(/All reviewed/i);
  });

  it('DebuggerView provides a View Diff bridge and plain-language Next Step control', () => {
    const onOpenInDiff = vi.fn();
    render(
      <ClarityTooltipProvider>
        <DebuggerView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
          activeStepIndex={0}
          onSelectTrace={vi.fn()}
          onSelectStep={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onOpenInDiff={onOpenInDiff}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.getByRole('button', { name: /Next Step/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /View Diff/i }));
    expect(onOpenInDiff).toHaveBeenCalledWith(
      SAMPLE_UNREAL_CL.traces[0].steps[0].fileId,
      SAMPLE_UNREAL_CL.traces[0].steps[0].startLine
    );
  });

  it('OverviewView renders Load Your Own Changes CTA only when onOpenImport is provided, starts review guide collapsed, and supports manual toggle', () => {
    const onOpenImport = vi.fn();
    const { rerender } = render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={SAMPLE_UNREAL_CL}
          isAuthorMode={true}
          isSampleDoc={true}
          onStartTrace={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={vi.fn()}
          onOpenImport={onOpenImport}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Load Your Own Changes/i }));
    expect(onOpenImport).toHaveBeenCalledTimes(1);

    // Starts collapsed by default for visual calm; expands on click and re-collapses on Expert Skim
    const guideToggle = screen.getByRole('button', { name: /How to Review This Change/i });
    expect(guideToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(guideToggle);
    expect(guideToggle.getAttribute('aria-expanded')).toBe('true');

    act(() => {
      saveReadingDepth('skim');
    });
    expect(guideToggle.getAttribute('aria-expanded')).toBe('false');

    // In Standalone mode (no onOpenImport), sample drag-and-drop banner is hidden
    rerender(
      <ClarityTooltipProvider>
        <OverviewView
          doc={SAMPLE_UNREAL_CL}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={vi.fn()}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(screen.queryByText(/exploring the sample changelist/i)).toBeNull();
  });

  it('ImportModal prioritizes available sources when offline, uses progressive disclosure for PR repo path, and offers Git quick-pick presets', () => {
    render(
      <ImportModal
        open={true}
        bridgeOnline={false}
        bridgeTools={{ p4: false, git: false, gh: false, claude: false, codex: false, gemini: false }}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    const tabs = screen.getAllByRole('tab');
    // Offline: only available local sources appear initially; unavailable VCS tabs are hidden behind toggle
    expect(tabs).toHaveLength(2);
    expect(tabs[0].textContent).toMatch(/Paste Diff \/ Patch/i);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('tab', { name: /Git Repo/i })).toBeNull();
    expect(screen.queryByRole('tab', { name: /GitHub PR/i })).toBeNull();
    expect(screen.queryByRole('tab', { name: /Perforce \(p4\)/i })).toBeNull();

    // Clicking "Show unavailable sources" reveals Git Repo, GitHub PR, and Perforce (p4)
    const unavailableToggle = screen.getByRole('button', { name: /Show unavailable sources/i });
    expect(unavailableToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(unavailableToggle);
    expect(unavailableToggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('tab', { name: /Perforce \(p4\)/i })).toBeTruthy();

    // Git tab has quick-pick target presets
    fireEvent.click(screen.getByRole('tab', { name: /Git Repo/i }));
    fireEvent.click(screen.getByRole('button', { name: 'staged' }));
    expect((screen.getByLabelText(/Commit, Range, or Working Tree/i) as HTMLInputElement).value).toBe(
      'staged'
    );

    // GitHub PR hides local repo path by default and reveals it automatically for numeric PR input
    fireEvent.click(screen.getByRole('tab', { name: /GitHub PR/i }));
    expect(screen.queryByLabelText(/Local Git Repository Path/i)).toBeNull();
    fireEvent.change(screen.getByLabelText(/GitHub PR URL or PR Number/i), {
      target: { value: '123' },
    });
    expect(screen.getByLabelText(/Local Git Repository Path/i)).toBeTruthy();
  });

  it('FlowGraphView empty state offers direct Auto-Draft Starter Trace and Open Debugger actions', () => {
    const onOpenDebugger = vi.fn();
    const onAutoDraft = vi.fn();
    const emptyTracesDoc = { ...SAMPLE_UNREAL_CL, traces: [] };

    render(
      <ClarityTooltipProvider>
        <FlowGraphView
          doc={emptyTracesDoc}
          activeTraceId=""
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onOpenDebugger={onOpenDebugger}
          onAutoDraft={onAutoDraft}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Auto-Draft Starter Trace/i }));
    expect(onAutoDraft).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Open Debugger/i }));
    expect(onOpenDebugger).toHaveBeenCalledTimes(1);
  });

  it('ShortcutsHelpModal, WorkspaceFooter, CommandPalette, and StandaloneHeaderToolbar surface shortcuts and unified View preferences', () => {
    const onSelectTab = vi.fn();
    const onCloseHelp = vi.fn();
    const onOpenHelp = vi.fn();

    const { rerender } = render(
      <ClarityTooltipProvider>
        <WorkspaceFooter
          statusLabel="Offline Viewer · Setup"
          aiProviderLabel="Demo"
          persistenceLabel="Autosaved"
          onOpenHelp={onOpenHelp}
        />
        <StandaloneHeaderToolbar
          theme="dark"
          aiOpen={false}
          aiProviderLabel="Demo"
          exportMenuOpen={false}
          hasLocalOverlay={false}
          onExportMenuOpenChange={vi.fn()}
          onOpenPalette={vi.fn()}
          onToggleTheme={vi.fn()}
          onExportReviewPatch={vi.fn()}
          onDownloadClarityJson={vi.fn()}
          onRequestResetLocalNotes={vi.fn()}
          onOpenPresent={vi.fn()}
          onToggleAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Footer ? trigger opens help
    fireEvent.click(screen.getByRole('button', { name: /Keyboard shortcuts and quick guide/i }));
    expect(onOpenHelp).toHaveBeenCalledTimes(1);

    // StandaloneHeaderToolbar uses unified DisplayPreferencesMenu ("Display and reading preferences")
    expect(
      screen.getByRole('button', { name: /Display and reading preferences/i })
    ).toBeTruthy();

    // ShortcutsHelpModal lists shortcuts and interactive view switcher derived from NAV_TABS
    rerender(
      <ClarityTooltipProvider>
        <ShortcutsHelpModal
          open={true}
          isAuthorMode={true}
          onClose={onCloseHelp}
          onSelectTab={onSelectTab}
        />
      </ClarityTooltipProvider>
    );
    expect(screen.getByText(/Keyboard Shortcuts & Quick Guide/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Diff Browser/i }));
    expect(onSelectTab).toHaveBeenCalledWith('diff');
    expect(onCloseHelp).toHaveBeenCalledTimes(1);
  });

  it('CommandPalette exposes Reading Depth, Author/Reviewer mode, and Shortcuts actions', () => {
    const onToggleReadingDepth = vi.fn();
    const onToggleMode = vi.fn();
    const onOpenHelp = vi.fn();
    const onClose = vi.fn();

    render(
      <CommandPalette
        open={true}
        doc={SAMPLE_UNREAL_CL}
        readingDepth="guided"
        isAuthorMode={true}
        onClose={onClose}
        onJumpToFile={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToQa={vi.fn()}
        onOpenTab={vi.fn()}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
        onToggleReadingDepth={onToggleReadingDepth}
        onToggleMode={onToggleMode}
        onOpenHelp={onOpenHelp}
      />
    );

    // Shortcuts action is featured in the curated empty view
    expect(screen.getByText(/Keyboard Shortcuts & Quick Guide/i)).toBeTruthy();
    fireEvent.click(screen.getByText(/Keyboard Shortcuts & Quick Guide/i));
    expect(onOpenHelp).toHaveBeenCalledTimes(1);

    // Searching reveals Reading Depth and Author/Reviewer mode toggles across all quick actions
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'Switch' } });
    fireEvent.click(screen.getByText(/Switch to Expert Skim/i));
    expect(onToggleReadingDepth).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText(/Switch to Reviewer View/i));
    expect(onToggleMode).toHaveBeenCalledTimes(1);
  });

  it('useWorkspaceShortcuts fires ? for help and suppresses ? and P when overlays or inputs are active', () => {
    const onOpenHelp = vi.fn();
    const onOpenPresent = vi.fn();
    const { rerender } = renderHook(
      ({ anyOverlayOpen }: { anyOverlayOpen: boolean }) =>
        useWorkspaceShortcuts({
          anyOverlayOpen,
          onTogglePalette: vi.fn(),
          onToggleAi: vi.fn(),
          onOpenPresent,
          onOpenHelp,
        }),
      { initialProps: { anyOverlayOpen: false } }
    );

    fireEvent.keyDown(window, { key: '?' });
    expect(onOpenHelp).toHaveBeenCalledTimes(1);

    // Suppressed when typing in an input
    const input = document.createElement('input');
    document.body.appendChild(input);
    try {
      fireEvent.keyDown(input, { key: '?' });
      expect(onOpenHelp).toHaveBeenCalledTimes(1);
    } finally {
      input.remove();
    }

    // Suppressed when any overlay/menu is open
    rerender({ anyOverlayOpen: true });
    fireEvent.keyDown(window, { key: '?' });
    fireEvent.keyDown(window, { key: 'p' });
    expect(onOpenHelp).toHaveBeenCalledTimes(1);
    expect(onOpenPresent).toHaveBeenCalledTimes(0);
  });

  it('ImportModal defers uninstalled online CLIs behind Show unavailable sources and tracks Perforce override badge counts', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);

    render(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={{ p4: false, git: true, gh: true, claude: false, codex: false, gemini: false }}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    const initialTabs = screen.getAllByRole('tab');
    // Ready Git tab comes first and is selected; uninstalled Perforce is deferred behind toggle
    expect(initialTabs[0].textContent).toMatch(/Git Repo/i);
    expect(initialTabs[0].getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('tab', { name: /Perforce/i })).toBeNull();

    // Expanding unavailable sources reveals Perforce after ready sources
    const unavailableToggle = screen.getByRole('button', { name: /Show unavailable sources/i });
    expect(unavailableToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(unavailableToggle);
    expect(unavailableToggle.getAttribute('aria-expanded')).toBe('true');

    const expandedTabs = screen.getAllByRole('tab');
    const p4TabIdx = expandedTabs.findIndex((t) => /Perforce/i.test(t.textContent ?? ''));
    expect(p4TabIdx).toBeGreaterThan(2);

    // Expanding Perforce overrides & entering values shows the "2 set" badge even after collapsing
    fireEvent.click(expandedTabs[p4TabIdx]);
    const overridesBtn = screen.getByRole('button', { name: /Connection overrides \(optional\)/i });
    expect(overridesBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(overridesBtn);
    fireEvent.change(screen.getByLabelText(/P4PORT/i), { target: { value: 'ssl:p4:1666' } });
    fireEvent.change(screen.getByLabelText(/P4USER/i), { target: { value: 'your_username' } });
    fireEvent.click(overridesBtn);
    expect(overridesBtn.textContent).toMatch(/2 set/i);
  });

  it('ConceptsView empty state adapts for Reviewer mode with Browse Diffs CTA', () => {
    const onSwitchTab = vi.fn();
    const emptyConceptsDoc = { ...SAMPLE_UNREAL_CL, concepts: [], conceptProposals: [] };
    render(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={emptyConceptsDoc}
          selectedConceptId={null}
          isAuthorMode={false}
          generatingProposalId={null}
          onSelectConcept={vi.fn()}
          onApproveProposal={vi.fn()}
          onDismissProposal={vi.fn()}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onSwitchTab={onSwitchTab}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.getByText(/No concept guides were included/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Browse Diffs/i }));
    expect(onSwitchTab).toHaveBeenCalledWith('diff');
  });

  it('App shell toggles Author/Reviewer mode with feedback toast while keeping active tab, and suppresses shortcuts while View menu is open', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      json: async () => ({}),
    } as Response);

    render(<App />);

    // Switch to Concepts tab, then toggle Author -> Reviewer
    fireEvent.click(screen.getAllByRole('tab', { name: /Concepts/i })[0]);
    expect(screen.getAllByRole('tab', { name: /Concepts/i })[0].getAttribute('aria-selected')).toBe(
      'true'
    );

    const modeBtn = screen.getByRole('button', { name: /Switch mode \(currently Author\)/i });
    fireEvent.click(modeBtn);
    expect(
      screen.getByRole('button', { name: /Switch mode \(currently Reviewer\)/i })
    ).toBeTruthy();
    // Active tab stays preserved after mode switch
    expect(screen.getAllByRole('tab', { name: /Concepts/i })[0].getAttribute('aria-selected')).toBe(
      'true'
    );

    // Open lifted View preferences menu and verify ? shortcut is suppressed while open
    const viewTrigger = screen.getByRole('button', { name: /Display and reading preferences/i });
    fireEvent.click(viewTrigger);
    await screen.findByRole('menuitemradio', { name: /Expert Skim/i });
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.queryByText(/Keyboard Shortcuts & Quick Guide/i)).toBeNull();
  });

  it('CommandPalette routes unanchored assumptions to Audit Risks & Assumptions and opens Shortcuts on empty ?', () => {
    const onOpenAuditSubtab = vi.fn();
    const onOpenHelp = vi.fn();
    const onClose = vi.fn();
    const docWithUnanchoredRisk = {
      ...SAMPLE_UNREAL_CL,
      assumptions: [
        {
          id: 'asm-unanchored',
          statement: 'Global network budget remains below 64 bits',
          category: 'performance' as const,
          severity: 'high' as const,
          ifViolated: 'Bandwidth spike',
          guardOrMitigation: 'Measured in profiler',
          status: 'flagged' as const,
        },
      ],
    };

    render(
      <CommandPalette
        open={true}
        doc={docWithUnanchoredRisk}
        readingDepth="guided"
        isAuthorMode={true}
        onClose={onClose}
        onJumpToFile={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToQa={vi.fn()}
        onOpenTab={vi.fn()}
        onOpenAuditSubtab={onOpenAuditSubtab}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
        onOpenHelp={onOpenHelp}
      />
    );

    // Typing a query searches Assumptions & Risks and routes unanchored items to Audit -> Assumptions
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'network budget' } });
    fireEvent.click(screen.getByText(/Global network budget remains below 64 bits/i));
    expect(onOpenAuditSubtab).toHaveBeenCalledWith('assumptions');

    // Empty ? immediately invokes Shortcuts Help
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: '?' });
    expect(onOpenHelp).toHaveBeenCalledTimes(1);
  });

  it('DebuggerView hides dead playback controls and shows actionable Inspector state when traces is empty, and QAView collapses visual blocks behind a toggle', () => {
    const onOpenInDiff = vi.fn();
    const onGenerateTraces = vi.fn();
    const zeroTraceDoc = { ...SAMPLE_UNREAL_CL, traces: [] };

    const { rerender } = render(
      <ClarityTooltipProvider>
        <DebuggerView
          doc={zeroTraceDoc}
          activeTraceId=""
          activeStepIndex={0}
          isAuthorMode={true}
          onSelectTrace={vi.fn()}
          onSelectStep={vi.fn()}
          onGenerateTraces={onGenerateTraces}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onOpenInDiff={onOpenInDiff}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.queryByRole('button', { name: /^Predict$/i })).toBeNull();
    expect(screen.getByText(/No execution trace yet/i)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /View Diff/i })[0]);
    expect(onOpenInDiff).toHaveBeenCalledTimes(1);

    // QAView empty state offers Ask a Question CTA, and composer hides 8 visual blocks behind 1 disclosure
    rerender(
      <ClarityTooltipProvider>
        <QAView
          doc={{ ...SAMPLE_UNREAL_CL, qa: [] }}
          highlightedQaId={null}
          pendingAnchor={null}
          isAuthorMode={true}
          answeringQaId={null}
          onClearPendingAnchor={vi.fn()}
          onAddQa={vi.fn()}
          onUpdateQa={vi.fn()}
          onDeleteQa={vi.fn()}
          onAskAiToAnswer={vi.fn()}
          onTogglePin={vi.fn()}
          onJumpToAnchor={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Ask a Question/i }));
    const visualToggle = screen.getByRole('button', { name: /Attach Visual Block/i });
    expect(visualToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(visualToggle);
    expect(visualToggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('StandaloneRoot wires ? Shortcuts modal, View menu shortcut suppression, and file-to-Diff navigation end-to-end', async () => {
    (window as unknown as Record<string, unknown>).__CLARITY_BUNDLE__ = SAMPLE_UNREAL_CL;
    try {
      render(<StandaloneRoot />);

      // Clicking a file in Overview Changelist Footprint opens Diff Browser
      const firstFileName = SAMPLE_UNREAL_CL.files[0].path.split('/').pop()!;
      fireEvent.click(screen.getByText(firstFileName));
      expect(screen.getAllByRole('tab', { name: /Diff/i })[0].getAttribute('aria-selected')).toBe(
        'true'
      );

      // Opening View menu suppresses ? shortcut
      fireEvent.click(screen.getByRole('button', { name: /Display and reading preferences/i }));
      await screen.findByRole('menuitemradio', { name: /Expert Skim/i });
      fireEvent.keyDown(window, { key: '?' });
      expect(screen.queryByText(/Keyboard Shortcuts & Quick Guide/i)).toBeNull();

      // Closing menu via trigger click, then pressing ? opens Shortcuts Guide
      fireEvent.click(screen.getByRole('button', { name: /Display and reading preferences/i }));
      fireEvent.keyDown(window, { key: '?' });
      expect(await screen.findByText(/Keyboard Shortcuts & Quick Guide/i)).toBeTruthy();
      fireEvent.click(
        screen.getByRole('button', { name: /Close keyboard shortcuts and quick guide/i })
      );

      // Pressing Cmd/Ctrl+K opens Command Palette in Standalone and jumps to Concepts
      fireEvent.keyDown(window, { key: 'k', metaKey: true });
      const paletteInput = await screen.findByPlaceholderText(
        /Search files \(file:42\), concepts, risks, Q&A, or commands/i
      );
      expect(paletteInput).toBeTruthy();
      fireEvent.change(paletteInput, { target: { value: 'Go to Concepts' } });
      fireEvent.click(await screen.findByText(/Go to Concepts/i));
      expect(
        screen.getAllByRole('tab', { name: /Concepts/i })[0].getAttribute('aria-selected')
      ).toBe('true');
    } finally {
      delete (window as unknown as Record<string, unknown>).__CLARITY_BUNDLE__;
    }
  });

  it('CLI runFromP4 and runFromPr execute --auto-draft cleanly', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clarity-p4-pr-'));
    const p4Out = path.join(tmpDir, 'p4.clarity.json');
    const prOut = path.join(tmpDir, 'pr.clarity.json');
    const baseBundle = { ...SAMPLE_UNREAL_CL, changeMap: undefined, assumptions: [] };
    try {
      await runFromP4(['48219', '--auto-draft', '-o', p4Out], async () => baseBundle);
      await runFromPr(['123', '--auto-draft', '-o', prOut], async () => baseBundle);

      const p4Doc = JSON.parse(fs.readFileSync(p4Out, 'utf-8')) as {
        changeMap?: { origin?: string };
      };
      const prDoc = JSON.parse(fs.readFileSync(prOut, 'utf-8')) as {
        changeMap?: { origin?: string };
      };
      expect(p4Doc.changeMap?.origin).toBe('auto-draft');
      expect(prDoc.changeMap?.origin).toBe('auto-draft');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('CLI supports --auto-draft flag on capture commands (file + stdout) and prints grouped Quickstart help', () => {
    for (const cmd of ['from-git', 'from-p4', 'from-pr'] as const) {
      const parsed = parseCliArgs(['--auto-draft'], COMMAND_FLAG_SPECS[cmd], cmd);
      expect(parsed.flags.get('auto-draft')).toBe('true');
    }

    const helpOut = execFileSync(process.execPath, ['cli/bin.mjs', '--help'], {
      cwd: process.cwd(),
      encoding: 'utf-8',
    });
    expect(helpOut).toContain('Quickstart');
    expect(helpOut).toContain('1. Capture a Change');
    expect(helpOut).toContain('2. Draft & Enrich');
    expect(helpOut).toContain('3. Validate & Share');
    expect(helpOut).toContain('--auto-draft');

    // End-to-end smoke check: from-git --auto-draft writes pure drafted JSON to stdout when -o is omitted
    const rawStdout = execFileSync(
      process.execPath,
      ['cli/bin.mjs', 'from-git', '.', 'HEAD', '--auto-draft'],
      { cwd: process.cwd(), encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 }
    );
    const parsedStdout = JSON.parse(rawStdout) as {
      changeMap?: { origin?: string };
      files: unknown[];
    };
    expect(parsedStdout.files.length).toBeGreaterThan(0);
    expect(parsedStdout.changeMap?.origin).toBe('auto-draft');

    // End-to-end smoke check: from-git --auto-draft writes a valid drafted bundle to -o
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clarity-autodraft-'));
    const outFile = path.join(tmpDir, 'out.clarity.json');
    try {
      const stdout = execFileSync(
        process.execPath,
        ['cli/bin.mjs', 'from-git', '.', 'HEAD', '--auto-draft', '-o', outFile],
        { cwd: process.cwd(), encoding: 'utf-8' }
      );
      expect(stdout).toContain('auto-drafted');
      const written = JSON.parse(fs.readFileSync(outFile, 'utf-8')) as {
        changeMap?: { origin?: string };
        files: unknown[];
      };
      expect(written.files.length).toBeGreaterThan(0);
      expect(written.changeMap?.origin).toBe('auto-draft');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
