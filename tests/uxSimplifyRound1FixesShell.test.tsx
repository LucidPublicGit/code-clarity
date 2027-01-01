// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { toast as sonnerToast } from 'sonner';
import type { ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { NAV_TABS, type TabId } from '@/lib/workspaceShell';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { CommandPalette } from '@/components/CommandPalette';
import { ImportModal } from '@/components/ImportModal';
import { ShortcutsHelpModal, WorkspaceNavTabs } from '@/components/shell';
import { StandaloneRoot } from '@/standaloneMain';

function makeMinimalDiffDoc(id = 'round1-minimal-diff'): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id,
    title: 'Clamp Retry Backoff',
    summary: 'Prevents unbounded retry delays on stalled connections.',
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-01T10:00:00.000Z',
    author: 'engineer',
    vcs: {
      type: 'git',
      changelistId: 'PR #804',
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

describe('Round 1 Fix Packet A — Shell, Standalone, CommandPalette, Shortcuts & ImportModal', () => {
  it('WorkspaceNavTabs renders a custom tabs subset and supports roving keyboard navigation across visible tabs', () => {
    const subsetTabs = NAV_TABS.filter(
      (t) => t.id === 'overview' || t.id === 'diff' || t.id === 'audit' || t.id === 'qa'
    );
    const onSelectSpy = vi.fn();

    function NavHarness() {
      const [activeTab, setActiveTab] = useState<TabId>('overview');
      return (
        <ClarityTooltipProvider>
          <WorkspaceNavTabs
            variant="desktop"
            tabs={subsetTabs}
            activeTab={activeTab}
            tabBadges={{ overview: 0, concepts: 0, flow: 0, diff: 0, debugger: 0, audit: 1, qa: 0 }}
            onSelectTab={(next) => {
              onSelectSpy(next);
              setActiveTab(next);
            }}
          />
        </ClarityTooltipProvider>
      );
    }

    render(<NavHarness />);

    const tablist = screen.getByRole('tablist', { name: 'Primary views' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((t) => t.id)).toEqual([
      'nav-tab-overview',
      'nav-tab-diff',
      'nav-tab-audit',
      'nav-tab-qa',
    ]);

    // ArrowRight moves directly from Overview -> Diff (skipping hidden Concepts/Flow)
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(onSelectSpy).toHaveBeenLastCalledWith('diff');
    expect(document.activeElement?.id).toBe('nav-tab-diff');

    // End jumps to the last visible tab (Q&A)
    fireEvent.keyDown(tabs[1], { key: 'End' });
    expect(onSelectSpy).toHaveBeenLastCalledWith('qa');
    expect(document.activeElement?.id).toBe('nav-tab-qa');

    // ArrowRight wraps from last visible tab back to Overview
    fireEvent.keyDown(tabs[3], { key: 'ArrowRight' });
    expect(onSelectSpy).toHaveBeenLastCalledWith('overview');
    expect(document.activeElement?.id).toBe('nav-tab-overview');
  });

  it('StandaloneRoot hides Concepts/Flow/Debugger in WorkspaceNavTabs, CommandPalette, and ShortcutsHelpModal, and notifies on stale hidden-tab hashes', async () => {
    const toastInfoSpy = vi.spyOn(sonnerToast, 'info').mockImplementation(() => '');
    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = makeMinimalDiffDoc();
    window.location.hash = '#concepts';

    render(<StandaloneRoot />);

    // Stale hash falls back to Overview with a polite info toast instead of silent coercion
    expect(toastInfoSpy).toHaveBeenCalledWith(
      'That section is not included in this briefing.',
      expect.any(Object)
    );

    const desktopTablist = screen.getAllByRole('tablist', { name: 'Primary views' })[0];
    const tabLabels = within(desktopTablist)
      .getAllByRole('tab')
      .map((t) => t.textContent?.trim());
    expect(tabLabels).toEqual(['Overview', 'Diff', 'Audit', 'Q&A']);
    expect(
      within(desktopTablist).getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')
    ).toBe('true');

    // Open Command Palette and verify hidden tab actions cannot be searched or selected
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const paletteDialog = await screen.findByRole('dialog', { name: /Command palette/i });
    const input = within(paletteDialog).getByRole('combobox');

    fireEvent.change(input, { target: { value: 'Go to Concepts' } });
    expect(within(paletteDialog).queryByText(/Go to Concepts/i)).toBeNull();

    fireEvent.change(input, { target: { value: 'Go to Debugger' } });
    expect(within(paletteDialog).queryByText(/Go to Debugger/i)).toBeNull();

    fireEvent.change(input, { target: { value: 'Go to Flow' } });
    expect(within(paletteDialog).queryByText(/Go to Flow/i)).toBeNull();

    // Visible tabs ARE still reachable from Command Palette
    fireEvent.change(input, { target: { value: 'Go to Diff' } });
    expect(within(paletteDialog).getByText(/Go to Diff Browser/i)).toBeTruthy();

    // Close Command Palette, open ShortcutsHelpModal via ?, verify Debugger card is omitted
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.keyDown(window, { key: '?' });
    expect(await screen.findByText(/Keyboard Shortcuts & Quick Guide/i)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Debugger' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Workspace' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Diff Browser' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Presentation Mode' })).toBeTruthy();
  });

  it('CommandPalette filters concepts and traces when hidden via visibleTabIds and formats verification badges with human-readable labels', () => {
    const docWithVerification: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      verification: {
        summary: 'Automated, manual, and benchmark checks.',
        cases: [
          {
            id: 'ver-auto',
            name: 'Retry Backoff Clamp Unit Test',
            kind: 'automated',
            status: 'pass',
            result: 'Passed in 12ms',
          },
          {
            id: 'ver-manual',
            name: 'Offline Reconnect Manual Smoke',
            kind: 'manual',
            status: 'fail',
            result: 'Timed out on flaky proxy',
          },
          {
            id: 'ver-bench',
            name: 'Throughput Regression Benchmark',
            kind: 'benchmark',
            status: 'pending',
            result: 'Queued on perf runner',
          },
        ],
      },
    };

    render(
      <CommandPalette
        open={true}
        doc={docWithVerification}
        visibleTabIds={['overview', 'diff', 'audit', 'qa']}
        onClose={vi.fn()}
        onJumpToFile={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToQa={vi.fn()}
        onOpenTab={vi.fn()}
        onOpenAuditSubtab={vi.fn()}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: /Command palette/i });
    const input = within(dialog).getByRole('combobox');

    // Concepts and trace steps are excluded even though doc contains them
    const firstConceptTitle = SAMPLE_UNREAL_CL.concepts[0].title;
    fireEvent.change(input, { target: { value: firstConceptTitle } });
    expect(within(dialog).queryByText(firstConceptTitle)).toBeNull();

    const firstTraceStepTitle = SAMPLE_UNREAL_CL.traces[0].steps[0].title;
    fireEvent.change(input, { target: { value: firstTraceStepTitle } });
    expect(within(dialog).queryByText(firstTraceStepTitle)).toBeNull();

    // Verification items use human-readable labels (never raw "automated · pass")
    fireEvent.change(input, { target: { value: 'Retry Backoff Clamp' } });
    expect(within(dialog).getByText('Automated · Passed')).toBeTruthy();
    expect(within(dialog).queryByText('automated · pass')).toBeNull();

    fireEvent.change(input, { target: { value: 'Offline Reconnect Manual' } });
    expect(within(dialog).getByText('Manual · Failed')).toBeTruthy();
    expect(within(dialog).queryByText('manual · fail')).toBeNull();

    fireEvent.change(input, { target: { value: 'Throughput Regression Benchmark' } });
    expect(within(dialog).getByText('Benchmark · Pending')).toBeTruthy();
    expect(within(dialog).queryByText('benchmark · pending')).toBeNull();
  });

  it('ShortcutsHelpModal renders updated Presentation Mode labels and omits Debugger group when debugger tab is hidden', () => {
    const { rerender } = render(
      <ShortcutsHelpModal
        open={true}
        isAuthorMode={false}
        visibleTabIds={['overview', 'diff', 'audit', 'qa']}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('Toggle Focus Lines')).toBeTruthy();
    expect(screen.getByText('Toggle Slides')).toBeTruthy();
    expect(screen.queryByText(/Toggle spotlight/i)).toBeNull();
    expect(screen.queryByText(/Toggle story rail/i)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Debugger' })).toBeNull();

    // When debugger tab IS visible (or visibleTabIds omitted), Debugger card renders
    rerender(
      <ShortcutsHelpModal
        open={true}
        isAuthorMode={false}
        visibleTabIds={['overview', 'diff', 'debugger', 'audit', 'qa']}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByRole('heading', { name: 'Debugger' })).toBeTruthy();
  });

  it('ImportModal hides missing online CLIs behind Show unavailable sources, disables numeric PR submit without gh while allowing full PR URLs, and uses neutral P4 placeholders', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);

    render(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={{ p4: false, git: true, gh: false, claude: false, codex: false, gemini: false }}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    // Online with p4: false hides Perforce behind Show unavailable sources and shows honest online note
    expect(screen.queryByRole('tab', { name: /Perforce \(p4\)/i })).toBeNull();
    expect(
      screen.getByText(/Some local VCS CLIs are not installed on this machine\./i)
    ).toBeTruthy();

    // GitHub PR tab: numeric PR is disabled without gh and shows inline helper note
    fireEvent.click(screen.getByRole('tab', { name: /GitHub PR/i }));
    const prInput = screen.getByLabelText(/GitHub PR URL or PR Number/i);
    const prSubmit = screen.getByRole('button', { name: /Import GitHub PR/i }) as HTMLButtonElement;

    fireEvent.change(prInput, { target: { value: '123' } });
    expect(prSubmit.disabled).toBe(true);
    expect(
      screen.getByText(/Numeric PR numbers require the GitHub CLI/i)
    ).toBeTruthy();

    // Full public PR URL remains enabled without gh (uses direct .diff fetch)
    fireEvent.change(prInput, {
      target: { value: 'https://github.com/owner/repo/pull/123' },
    });
    expect(prSubmit.disabled).toBe(false);
    expect(screen.queryByText(/Numeric PR numbers require the GitHub CLI/i)).toBeNull();

    // Expanding Show unavailable sources reveals Perforce with neutral placeholders
    const unavailableToggle = screen.getByRole('button', { name: /Show unavailable sources/i });
    fireEvent.click(unavailableToggle);
    fireEvent.click(screen.getByRole('tab', { name: /Perforce \(p4\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Connection overrides \(optional\)/i }));

    const p4Port = screen.getByLabelText(/P4PORT/i) as HTMLInputElement;
    const p4Client = screen.getByLabelText(/P4CLIENT/i) as HTMLInputElement;
    const p4User = screen.getByLabelText(/P4USER/i) as HTMLInputElement;

    expect(p4Port.placeholder).toContain('perforce.example.com:1666');
    expect(p4Port.placeholder).not.toContain('studio.local');
    expect(p4Client.placeholder).toBe('my_workspace');
    expect(p4User.placeholder).toBe('your_username');

    // Collapsing Hide unavailable sources while viewing Perforce resets back to ready Git Repo tab
    fireEvent.click(screen.getByRole('button', { name: /Hide unavailable sources/i }));
    expect(screen.queryByRole('tab', { name: /Perforce \(p4\)/i })).toBeNull();
    expect(
      screen.getByRole('tab', { name: /Git Repo/i }).getAttribute('aria-selected')
    ).toBe('true');
  });

  it('CommandPalette enforces visibleTabIds across files, audit items, qa, and glossary', () => {
    const richDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      files: [
        {
          id: 'file-gate-core',
          path: 'src/core/GateKeeper.ts',
          language: 'typescript',
          category: 'core',
          status: 'modified',
          additions: 10,
          deletions: 2,
          lines: [{ lineNumber: 1, text: 'export const ok = true;', change: 'added' }],
        },
      ],
      assumptions: [
        {
          id: 'asm-gate',
          statement: 'Unique Gate Risk Statement',
          category: 'security',
          severity: 'high',
          ifViolated: 'Bypass occurs',
          guardOrMitigation: 'Check guard',
          status: 'flagged',
        },
      ],
      decisions: [
        {
          id: 'dec-gate',
          title: 'Unique Gate Decision Title',
          context: 'Context',
          chosenApproach: 'Chosen approach',
          rationale: 'Rationale',
          alternatives: [],
        },
      ],
      verification: {
        summary: 'Summary',
        cases: [
          {
            id: 'ver-gate',
            name: 'Unique Gate Verification Case',
            kind: 'automated',
            status: 'pass',
            result: 'Passed',
          },
        ],
      },
      glossary: [
        {
          id: 'glos-gate',
          term: 'UniqueGateTerm',
          definition: 'A gated glossary definition',
          category: 'Domain',
        },
      ],
      qa: [
        {
          id: 'qa-gate',
          question: 'Unique Gate QA Question?',
          askedBy: 'Reviewer',
          role: 'reviewer',
          status: 'unanswered',
          tags: ['gate'],
          createdAt: '2026-04-01T00:00:00Z',
        },
      ],
    };

    const renderPalette = (visibleTabIds: TabId[]) =>
      render(
        <CommandPalette
          open={true}
          doc={richDoc}
          visibleTabIds={visibleTabIds}
          onClose={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToGlossaryTerm={vi.fn()}
          onJumpToQa={vi.fn()}
          onOpenTab={vi.fn()}
          onOpenAuditSubtab={vi.fn()}
          onOpenPresentation={vi.fn()}
          onOpenAi={vi.fn()}
        />
      );

    // 1. Omitting 'diff' hides files (even if 'debugger' is visible)
    const { rerender } = renderPalette(['overview', 'debugger', 'audit', 'qa']);
    const input = within(screen.getByRole('dialog', { name: /Command palette/i })).getByRole(
      'combobox'
    );
    fireEvent.change(input, { target: { value: 'GateKeeper' } });
    expect(screen.queryByText('GateKeeper.ts')).toBeNull();

    // 2. Omitting 'audit' hides assumptions, decisions, and verification
    rerender(
      <CommandPalette
        open={true}
        doc={richDoc}
        visibleTabIds={['overview', 'diff', 'qa']}
        onClose={vi.fn()}
        onJumpToFile={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToGlossaryTerm={vi.fn()}
        onJumpToQa={vi.fn()}
        onOpenTab={vi.fn()}
        onOpenAuditSubtab={vi.fn()}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );
    fireEvent.change(input, { target: { value: 'Unique Gate' } });
    expect(screen.queryByText('Unique Gate Risk Statement')).toBeNull();
    expect(screen.queryByText('Unique Gate Decision Title')).toBeNull();
    expect(screen.queryByText('Unique Gate Verification Case')).toBeNull();
    // Q&A is still visible when 'qa' is included
    expect(screen.getByText('Unique Gate QA Question?')).toBeTruthy();

    // 3. Omitting 'qa' hides Q&A threads
    rerender(
      <CommandPalette
        open={true}
        doc={richDoc}
        visibleTabIds={['overview', 'diff', 'audit']}
        onClose={vi.fn()}
        onJumpToFile={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToGlossaryTerm={vi.fn()}
        onJumpToQa={vi.fn()}
        onOpenTab={vi.fn()}
        onOpenAuditSubtab={vi.fn()}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );
    fireEvent.change(input, { target: { value: 'Unique Gate QA' } });
    expect(screen.queryByText('Unique Gate QA Question?')).toBeNull();

    // 4. Omitting 'overview' hides glossary terms
    rerender(
      <CommandPalette
        open={true}
        doc={richDoc}
        visibleTabIds={['diff', 'audit', 'qa']}
        onClose={vi.fn()}
        onJumpToFile={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToGlossaryTerm={vi.fn()}
        onJumpToQa={vi.fn()}
        onOpenTab={vi.fn()}
        onOpenAuditSubtab={vi.fn()}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );
    fireEvent.change(input, { target: { value: 'UniqueGateTerm' } });
    expect(screen.queryByText('UniqueGateTerm')).toBeNull();
  });

  it('CommandPalette formats File badges and Risk severity badges in Title Case while preserving raw keyword search', () => {
    const docWithBadges: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      files: [
        {
          id: 'f-core',
          path: 'src/engine/CoreSolver.ts',
          language: 'typescript',
          category: 'core',
          status: 'modified',
          additions: 12,
          deletions: 4,
          lines: [{ lineNumber: 1, text: 'export const solve = () => 1;', change: 'added' }],
        },
        {
          id: 'f-uncategorized',
          path: 'src/engine/Helper.ts',
          language: 'typescript',
          status: 'modified',
          additions: 3,
          deletions: 1,
          lines: [{ lineNumber: 1, text: 'export const help = () => 1;', change: 'added' }],
        },
        {
          id: 'f-test',
          path: 'tests/CoreSolver.test.ts',
          language: 'typescript',
          category: 'test',
          status: 'added',
          additions: 20,
          deletions: 0,
          lines: [{ lineNumber: 1, text: 'expect(true).toBe(true);', change: 'added' }],
        },
      ],
      assumptions: [
        {
          id: 'asm-high',
          statement: 'Clamp solver iterations before overflow',
          category: 'performance',
          severity: 'high',
          ifViolated: 'Infinite loop',
          guardOrMitigation: 'Add upper bound',
          status: 'flagged',
        },
        {
          id: 'asm-med',
          statement: 'Cache invalidates on config change',
          category: 'state',
          severity: 'medium',
          ifViolated: 'Stale results',
          guardOrMitigation: 'Verify watcher hook',
          status: 'unverified',
        },
        {
          id: 'asm-low',
          statement: 'Metrics label is truncated safely',
          category: 'state',
          severity: 'low',
          ifViolated: 'Long label',
          guardOrMitigation: 'Truncated in formatter',
          status: 'verified',
        },
      ],
    };

    render(
      <CommandPalette
        open={true}
        doc={docWithBadges}
        onClose={vi.fn()}
        onJumpToFile={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToQa={vi.fn()}
        onOpenTab={vi.fn()}
        onOpenAuditSubtab={vi.fn()}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: /Command palette/i });
    const input = within(dialog).getByRole('combobox');

    // Empty curated view formats file badges in Title Case
    expect(within(dialog).getByText('Core Logic')).toBeTruthy();
    expect(within(dialog).getByText('Modified')).toBeTruthy();
    expect(within(dialog).getByText('Tests')).toBeTruthy();
    expect(within(dialog).queryByText('core')).toBeNull();
    expect(within(dialog).queryByText('modified')).toBeNull();

    // Searching by raw category/status keyword still finds the file
    fireEvent.change(input, { target: { value: 'core' } });
    expect(within(dialog).getByText('CoreSolver.ts')).toBeTruthy();

    // Risk severity badges format in Title Case (TODO · High, never TODO · high) and remain searchable by raw severity
    fireEvent.change(input, { target: { value: 'Clamp solver' } });
    expect(within(dialog).getByText('TODO · High')).toBeTruthy();
    expect(within(dialog).queryByText('TODO · high')).toBeNull();

    fireEvent.change(input, { target: { value: 'Cache invalidates' } });
    expect(within(dialog).getByText('Needs Check · Medium')).toBeTruthy();
    expect(within(dialog).queryByText('Needs Check · medium')).toBeNull();

    fireEvent.change(input, { target: { value: 'Metrics label' } });
    expect(within(dialog).getByText('Handled · Low')).toBeTruthy();
    expect(within(dialog).queryByText('Handled · low')).toBeNull();

    fireEvent.change(input, { target: { value: 'high' } });
    expect(within(dialog).getByText('Clamp solver iterations before overflow')).toBeTruthy();
  });

  it('StandaloneRoot omits hidden Concepts/Flow/Debugger from OverviewView review guide and guards stale hash jumps cleanly', () => {
    const toastInfoSpy = vi.spyOn(sonnerToast, 'info').mockImplementation(() => '');
    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = makeMinimalDiffDoc(
      'round2-upfront-guards'
    );

    render(<StandaloneRoot />);

    const desktopTablist = screen.getAllByRole('tablist', { name: 'Primary views' })[0];
    expect(
      within(desktopTablist).getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')
    ).toBe('true');

    // Expand the review guide in OverviewView: hidden Concepts, Flow Graph, and Debugger links are omitted (no dead ends)
    fireEvent.click(screen.getByRole('button', { name: /How to Review This Change/i }));
    const guidePanel = document.getElementById('cc-overview-review-guide')!;
    expect(guidePanel).toBeTruthy();
    expect(within(guidePanel).queryByRole('button', { name: /^Concepts$/i })).toBeNull();
    expect(within(guidePanel).queryByRole('button', { name: /^Flow Graph$/i })).toBeNull();
    expect(within(guidePanel).queryByRole('button', { name: /^Debugger$/i })).toBeNull();
    expect(within(guidePanel).getByRole('button', { name: /^Diff Browser$/i })).toBeTruthy();

    // Navigating directly via a stale hash for a hidden tab stays on Overview with a polite toast and no back-nav pollution
    toastInfoSpy.mockClear();
    window.location.hash = '#concepts';
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(toastInfoSpy).toHaveBeenCalledWith(
      'That section is not included in this briefing.',
      expect.any(Object)
    );
    expect(
      within(desktopTablist).getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')
    ).toBe('true');
    expect(screen.queryByRole('button', { name: /Back to Overview/i })).toBeNull();
  });
});
