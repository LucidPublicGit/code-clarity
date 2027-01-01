// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { AISettings, ClarityDocument, VcsType } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { App } from '@/App';
import { StandaloneRoot } from '@/standaloneMain';
import { OverviewView } from '@/components/OverviewView';
import { ImportModal } from '@/components/ImportModal';
import { EnvironmentModal } from '@/components/EnvironmentModal';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { useBridgeProbe } from '@/components/shell';
import {
  LAST_GIT_REPO_KEY,
  P4_PROFILE_KEY,
  PREFERRED_VCS_KEY,
  RECENT_GIT_REPOS_KEY,
  loadRecentGitRepos,
  saveLastGitRepo,
} from '@/components/import/importHelpers';

const ALL_TOOLS_OFFLINE = {
  p4: false,
  git: false,
  gh: false,
  claude: false,
  codex: false,
  gemini: false,
};

const ALL_TOOLS_READY = {
  p4: true,
  git: true,
  gh: true,
  claude: false,
  codex: false,
  gemini: false,
};

function makeVcsDoc(opts: {
  id: string;
  vcsType: VcsType;
  changelistId: string;
  title?: string;
}): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: opts.id,
    title: opts.title ?? `Briefing for ${opts.changelistId}`,
    summary: 'Minimal test briefing for VCS display and revision mode tests.',
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-01T10:00:00.000Z',
    author: 'alex',
    vcs: {
      type: opts.vcsType,
      changelistId: opts.changelistId,
      branchOrStream: opts.vcsType === 'perforce' ? '//depot/main/...' : 'main',
      stats: { filesChanged: 1, additions: 4, deletions: 1 },
    },
    files: [
      {
        id: 'file-1',
        path: 'src/core/engine.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 4,
        deletions: 1,
        lines: [
          { lineNumber: 1, text: 'export function tick(dt: number) {', change: 'context' },
          { lineNumber: 2, text: '  return Math.max(0, dt);', change: 'added' },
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

const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  delete (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__;
  window.location.hash = '';
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor);
  } else {
    delete (navigator as Navigator & { clipboard?: unknown }).clipboard;
  }
});

describe('Header Import Button & Active Change Indicator (App, StandaloneRoot, OverviewView)', () => {
  it('renders an unmistakable header Import button separate from the read-only active-change indicator and opens ImportModal on click', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      json: async () => ({}),
    } as Response);

    render(<App />);

    const header = screen.getByRole('banner');
    const importBtn = within(header).getByRole('button', { name: /Import changes or briefing/i });
    expect(importBtn.textContent).toContain('Import');

    // Active change indicator displays compact VcsBadge (P4) + changelistId and is NOT a button
    const clText = within(header).getByText(SAMPLE_UNREAL_CL.vcs.changelistId);
    const indicatorContainer = clText.closest('div');
    expect(indicatorContainer).not.toBeNull();
    expect(clText.closest('button')).toBeNull();
    const vcsBadge = within(indicatorContainer as HTMLElement).getByTitle('Perforce');
    expect(vcsBadge.textContent).toContain('P4');
    expect(vcsBadge.closest('button')).toBeNull();

    // Clicking the header Import button opens ImportModal
    fireEvent.click(importBtn);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Import Changes or Briefing')).toBeTruthy();
  });

  it('renders accurate VcsBadge variants in OverviewView for Perforce, Git, and raw Diff documents', () => {
    const p4Doc = makeVcsDoc({ id: 'p4-doc', vcsType: 'perforce', changelistId: 'CL #63104' });
    const gitDoc = makeVcsDoc({ id: 'git-doc', vcsType: 'git', changelistId: 'PR #712' });
    const diffDoc = makeVcsDoc({ id: 'diff-doc', vcsType: 'diff', changelistId: 'local.patch' });

    const baseHandlers = {
      isAuthorMode: false,
      onStartTrace: vi.fn(),
      onOpenConcepts: vi.fn(),
      onOpenFlowGraph: vi.fn(),
      onOpenAudit: vi.fn(),
      onOpenQa: vi.fn(),
      onOpenAi: vi.fn(),
    };

    const { rerender } = render(
      <ClarityTooltipProvider>
        <OverviewView doc={p4Doc} {...baseHandlers} />
      </ClarityTooltipProvider>
    );

    const p4Badge = screen.getByTitle('Perforce');
    expect(p4Badge.textContent).toContain('Perforce');
    expect(p4Badge.querySelector('svg.lucide-server')).not.toBeNull();
    expect(p4Badge.querySelector('svg.lucide-git-branch')).toBeNull();

    rerender(
      <ClarityTooltipProvider>
        <OverviewView doc={gitDoc} {...baseHandlers} />
      </ClarityTooltipProvider>
    );

    const gitBadge = screen.getByTitle('Git');
    expect(gitBadge.textContent).toContain('Git');
    expect(gitBadge.querySelector('svg.lucide-git-branch')).not.toBeNull();

    rerender(
      <ClarityTooltipProvider>
        <OverviewView doc={diffDoc} {...baseHandlers} />
      </ClarityTooltipProvider>
    );

    const diffBadge = screen.getByTitle('Diff');
    expect(diffBadge.textContent).toContain('Diff');
    expect(diffBadge.querySelector('svg.lucide-file-text')).not.toBeNull();
  });

  it('renders VcsBadge in the StandaloneRoot header pill across Perforce, Git, and Diff bundles', () => {
    const cases: Array<{ vcsType: VcsType; changelistId: string; title: string; compactText: string }> = [
      { vcsType: 'perforce', changelistId: 'CL #99001', title: 'Perforce', compactText: 'P4' },
      { vcsType: 'git', changelistId: 'PR #404', title: 'Git', compactText: 'Git' },
      { vcsType: 'diff', changelistId: 'manual.diff', title: 'Diff', compactText: 'Diff' },
    ];

    for (const testCase of cases) {
      cleanup();
      (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = makeVcsDoc({
        id: `standalone-${testCase.vcsType}`,
        vcsType: testCase.vcsType,
        changelistId: testCase.changelistId,
      });

      render(<StandaloneRoot />);

      const header = screen.getByRole('banner');
      const clEl = within(header).getByText(testCase.changelistId);
      expect(clEl.closest('button')).toBeNull();
      const pill = clEl.closest('div');
      expect(pill).not.toBeNull();
      const badge = within(pill as HTMLElement).getByTitle(testCase.title);
      expect(badge.textContent).toContain(testCase.compactText);
    }
  });
});

describe('Always-Visible Grouped Git vs Perforce ImportModal', () => {
  it('renders Git, Perforce, and Files & Diffs visual groups with all VCS tabs visible both offline and online', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);

    const { rerender } = render(
      <ImportModal
        open={true}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    const offlineTablist = screen.getByRole('tablist', { name: 'Import source' });
    expect(within(offlineTablist).getByText('Git')).toBeTruthy();
    expect(within(offlineTablist).getByText('Perforce')).toBeTruthy();
    expect(within(offlineTablist).getByText('Files & Diffs')).toBeTruthy();

    const offlineTabs = within(offlineTablist).getAllByRole('tab');
    expect(offlineTabs).toHaveLength(5);
    expect(within(offlineTablist).getByRole('tab', { name: /Git Repo/i }).textContent).toContain('Offline');
    expect(within(offlineTablist).getByRole('tab', { name: /GitHub PR/i }).textContent).toContain('Offline');
    expect(within(offlineTablist).getByRole('tab', { name: /Perforce \(p4\)/i }).textContent).toContain('Offline');
    expect(
      within(offlineTablist).getByRole('tab', { name: /Paste Diff \/ Patch/i }).getAttribute('aria-selected')
    ).toBe('true');

    // Online keeps all 3 groups and adds Saved (0) under Files & Diffs
    rerender(
      <ImportModal
        open={false}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );
    rerender(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    const onlineTablist = screen.getByRole('tablist', { name: 'Import source' });
    expect(within(onlineTablist).getByText('Git')).toBeTruthy();
    expect(within(onlineTablist).getByText('Perforce')).toBeTruthy();
    expect(within(onlineTablist).getByText('Files & Diffs')).toBeTruthy();

    const onlineTabs = within(onlineTablist).getAllByRole('tab');
    expect(onlineTabs).toHaveLength(6);
    expect(onlineTabs[0].textContent).toContain('Git Repo');
    expect(onlineTabs[0].getAttribute('aria-selected')).toBe('true');
    expect(onlineTabs[1].textContent).toContain('GitHub PR');
    expect(onlineTabs[2].textContent).toContain('Perforce (p4)');
    expect(onlineTabs[3].textContent).toContain('Paste Diff / Patch');
    expect(onlineTabs[4].textContent).toContain('Open File');
    expect(onlineTabs[5].textContent).toContain('Saved (0)');
  });

  it('supports WAI-ARIA tablist roving keyboard navigation (ArrowRight, ArrowLeft, Home, End) across all groups', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);

    render(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    const tablist = screen.getByRole('tablist', { name: 'Import source' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs).toHaveLength(6);

    // Starts on Git Repo (index 0)
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].tabIndex).toBe(0);
    tabs[0].focus();

    // ArrowRight traverses Git Repo -> GitHub PR -> Perforce (crosses Git to Perforce group)
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[1]);

    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' });
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[2]);

    // ArrowRight crosses Perforce to Files & Diffs group (Paste Diff / Patch)
    fireEvent.keyDown(tabs[2], { key: 'ArrowRight' });
    expect(tabs[3].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[3]);

    // End jumps to the last tab (Saved)
    fireEvent.keyDown(tabs[3], { key: 'End' });
    expect(tabs[5].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[5]);

    // ArrowRight wraps back to first tab (Git Repo)
    fireEvent.keyDown(tabs[5], { key: 'ArrowRight' });
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[0]);

    // ArrowLeft wraps back to last tab (Saved)
    fireEvent.keyDown(tabs[0], { key: 'ArrowLeft' });
    expect(tabs[5].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[5]);

    // Home jumps to first tab (Git Repo)
    fireEvent.keyDown(tabs[5], { key: 'Home' });
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[0]);
  });

  it('shows copyable offline fallback commands on Git Repo, GitHub PR, and Perforce tabs with Copied feedback and Paste Diff shortcut', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(
      <ImportModal
        open={true}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    // 1. Git Repo offline fallback
    fireEvent.click(screen.getByRole('tab', { name: /Git Repo/i }));
    expect(screen.getByText('git show HEAD')).toBeTruthy();
    expect(screen.getByText('git diff main..HEAD')).toBeTruthy();
    const copyGitBtn = screen.getByRole('button', { name: /Copy command: git show HEAD/i });
    fireEvent.click(copyGitBtn);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('git show HEAD');
      expect(copyGitBtn.textContent).toContain('Copied');
    });
    fireEvent.click(screen.getByRole('button', { name: /Paste output in Diff tab/i }));
    expect(screen.getByRole('tab', { name: /Paste Diff \/ Patch/i }).getAttribute('aria-selected')).toBe(
      'true'
    );

    // 2. GitHub PR offline fallback (updates command with entered PR number)
    fireEvent.click(screen.getByRole('tab', { name: /GitHub PR/i }));
    expect(screen.getByText('gh pr diff <PR#>')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/GitHub PR URL or PR Number/i), {
      target: { value: '712' },
    });
    expect(screen.getByText('gh pr diff 712')).toBeTruthy();
    const copyGhBtn = screen.getByRole('button', { name: /Copy command: gh pr diff 712/i });
    fireEvent.click(copyGhBtn);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('gh pr diff 712');
      expect(copyGhBtn.textContent).toContain('Copied');
    });
    fireEvent.click(screen.getByRole('button', { name: /Paste output in Diff tab/i }));
    expect(screen.getByRole('tab', { name: /Paste Diff \/ Patch/i }).getAttribute('aria-selected')).toBe(
      'true'
    );

    // 3. Perforce offline fallback (updates command with entered CL number)
    fireEvent.click(screen.getByRole('tab', { name: /Perforce \(p4\)/i }));
    expect(screen.getByText('p4 describe -du <CL>')).toBeTruthy();
    expect(screen.getByText('p4 diff -du')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Changelist Number/i), {
      target: { value: '63104' },
    });
    expect(screen.getByText('p4 describe -du 63104')).toBeTruthy();
    const copyP4Btn = screen.getByRole('button', {
      name: /Copy command: p4 describe -du 63104/i,
    });
    fireEvent.click(copyP4Btn);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('p4 describe -du 63104');
      expect(copyP4Btn.textContent).toContain('Copied');
    });
    fireEvent.click(screen.getByRole('button', { name: /Paste output in Diff tab/i }));
    expect(screen.getByRole('tab', { name: /Paste Diff \/ Patch/i }).getAttribute('aria-selected')).toBe(
      'true'
    );
  });

  it('auto-triggers onRefreshBridge once when opened offline, invokes it on Retry connection click, and shows disabled/spinning state while probing', () => {
    const onRefreshBridge = vi.fn();

    const { rerender } = render(
      <ImportModal
        open={true}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        probingBridge={false}
        onRefreshBridge={onRefreshBridge}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    // Opening while offline automatically probes once
    expect(onRefreshBridge).toHaveBeenCalledTimes(1);

    // Footer Retry connection button invokes onRefreshBridge
    const footerRetryBtn = screen.getByRole('button', { name: /Retry connection/i }) as HTMLButtonElement;
    expect(footerRetryBtn.disabled).toBe(false);
    fireEvent.click(footerRetryBtn);
    expect(onRefreshBridge).toHaveBeenCalledTimes(2);

    // Switching to an offline VCS tab also renders an inline Retry connection button
    fireEvent.click(screen.getByRole('tab', { name: /Git Repo/i }));
    const retryButtons = screen.getAllByRole('button', { name: /Retry connection/i }) as HTMLButtonElement[];
    expect(retryButtons).toHaveLength(2);
    fireEvent.click(retryButtons[0]);
    expect(onRefreshBridge).toHaveBeenCalledTimes(3);

    // While probingBridge is true, all Retry connection buttons are disabled and show animate-spin
    rerender(
      <ImportModal
        open={true}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        probingBridge={true}
        onRefreshBridge={onRefreshBridge}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    // Staying open does NOT re-trigger the auto-probe
    expect(onRefreshBridge).toHaveBeenCalledTimes(3);

    const probingButtons = screen.getAllByRole('button', {
      name: /Retry connection/i,
    }) as HTMLButtonElement[];
    for (const btn of probingButtons) {
      expect(btn.disabled).toBe(true);
      expect(btn.querySelector('svg.animate-spin')).not.toBeNull();
    }
  });
});

describe('Git & Perforce State Management in ImportModal', () => {
  it('saves and deduplicates up to 5 recent Git repos, populates input on click, and updates list + LAST_GIT_REPO_KEY on removal', async () => {
    // Seed 6 repos (plus a duplicate) to verify dedupe & max-5 cap
    saveLastGitRepo('/repos/one');
    saveLastGitRepo('/repos/two');
    saveLastGitRepo('/repos/three');
    saveLastGitRepo('/repos/four');
    saveLastGitRepo('/repos/five');
    saveLastGitRepo('/repos/three'); // duplicate should move to front, not add 6th
    saveLastGitRepo('/repos/six');

    expect(loadRecentGitRepos()).toEqual([
      '/repos/six',
      '/repos/three',
      '/repos/five',
      '/repos/four',
      '/repos/two',
    ]);
    expect(localStorage.getItem(LAST_GIT_REPO_KEY)).toBe('/repos/six');

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);

    render(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    const repoInput = screen.getByLabelText(/Local Repository Path/i) as HTMLInputElement;
    expect(repoInput.value).toBe('/repos/six');

    const recentGroup = screen.getByRole('group', { name: 'Recent Git repositories' });
    // Selecting a recent repo populates the input
    fireEvent.click(within(recentGroup).getByRole('button', { name: '/repos/four' }));
    expect(repoInput.value).toBe('/repos/four');

    // Removing the most-recent repo updates the rendered list and LAST_GIT_REPO_KEY to the next recent repo
    fireEvent.click(
      within(recentGroup).getByRole('button', {
        name: 'Remove /repos/six from recent repositories',
      })
    );
    expect(within(recentGroup).queryByRole('button', { name: '/repos/six' })).toBeNull();
    expect(localStorage.getItem(LAST_GIT_REPO_KEY)).toBe('/repos/three');
    expect(JSON.parse(localStorage.getItem(RECENT_GIT_REPOS_KEY) ?? '[]')).toEqual([
      '/repos/three',
      '/repos/five',
      '/repos/four',
      '/repos/two',
    ]);

    // Removing all remaining recent repos clears LAST_GIT_REPO_KEY
    for (const repo of ['/repos/three', '/repos/five', '/repos/four', '/repos/two']) {
      fireEvent.click(
        screen.getByRole('button', { name: `Remove ${repo} from recent repositories` })
      );
    }
    expect(screen.queryByRole('group', { name: 'Recent Git repositories' })).toBeNull();
    expect(localStorage.getItem(LAST_GIT_REPO_KEY)).toBeNull();
  });

  it('persists Perforce connection profile & preferredVcs on import, restores them on reopen, and clears via Clear saved', async () => {
    const importedP4Doc = makeVcsDoc({
      id: 'imported-p4',
      vcsType: 'perforce',
      changelistId: 'CL #77889',
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/vcs/p4') {
        return {
          ok: true,
          json: async () => ({ document: importedP4Doc }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({ items: [] }),
      } as Response;
    });

    const onClose = vi.fn();
    const onLoadedDocument = vi.fn();

    const { rerender } = render(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={onClose}
        onLoadedDocument={onLoadedDocument}
      />
    );

    // Switch to Perforce, fill CL + all 4 connection overrides, and submit
    fireEvent.click(screen.getByRole('tab', { name: /Perforce \(p4\)/i }));
    fireEvent.change(screen.getByLabelText(/Changelist Number/i), { target: { value: '77889' } });
    fireEvent.click(screen.getByRole('button', { name: /Connection overrides \(optional\)/i }));
    fireEvent.change(screen.getByLabelText(/Workspace Directory/i), {
      target: { value: '/ws/unreal' },
    });
    fireEvent.change(screen.getByLabelText(/P4PORT/i), {
      target: { value: 'ssl:perforce.example.com:1666' },
    });
    fireEvent.change(screen.getByLabelText(/P4CLIENT/i), { target: { value: 'unreal_main_ws' } });
    fireEvent.change(screen.getByLabelText(/P4USER/i), { target: { value: 'jdoe' } });

    fireEvent.click(screen.getByRole('button', { name: /Import Perforce CL/i }));

    await waitFor(() => {
      expect(onLoadedDocument).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/vcs/p4',
      expect.objectContaining({ method: 'POST' })
    );
    expect(localStorage.getItem(PREFERRED_VCS_KEY)).toBe('perforce');
    expect(JSON.parse(localStorage.getItem(P4_PROFILE_KEY) ?? '{}')).toEqual({
      cwd: '/ws/unreal',
      port: 'ssl:perforce.example.com:1666',
      client: 'unreal_main_ws',
      user: 'jdoe',
    });

    // Reopen ImportModal: defaults to Perforce (p4) when p4 is ready and restores saved overrides
    rerender(
      <ImportModal
        open={false}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={onClose}
        onLoadedDocument={onLoadedDocument}
      />
    );
    rerender(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={onClose}
        onLoadedDocument={onLoadedDocument}
      />
    );

    expect(
      screen.getByRole('tab', { name: /Perforce \(p4\)/i }).getAttribute('aria-selected')
    ).toBe('true');

    const overridesToggle = screen.getByRole('button', {
      name: /Connection overrides \(optional\)/i,
    });
    expect(overridesToggle.textContent).toContain('4 set');

    // Expand overrides if collapsed to verify restored field values
    if (overridesToggle.getAttribute('aria-expanded') === 'false') {
      fireEvent.click(overridesToggle);
    }
    expect((screen.getByLabelText(/Workspace Directory/i) as HTMLInputElement).value).toBe(
      '/ws/unreal'
    );
    expect((screen.getByLabelText(/P4PORT/i) as HTMLInputElement).value).toBe(
      'ssl:perforce.example.com:1666'
    );
    expect((screen.getByLabelText(/P4CLIENT/i) as HTMLInputElement).value).toBe('unreal_main_ws');
    expect((screen.getByLabelText(/P4USER/i) as HTMLInputElement).value).toBe('jdoe');

    // Clicking "Clear saved" clears all 4 fields and removes the saved profile from localStorage
    fireEvent.click(screen.getByRole('button', { name: /Clear saved/i }));
    expect(localStorage.getItem(P4_PROFILE_KEY)).toBeNull();
    expect((screen.getByLabelText(/Workspace Directory/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/P4PORT/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/P4CLIENT/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/P4USER/i) as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('button', { name: /Clear saved/i })).toBeNull();
  });

  it('toggles Perforce default quick-pick cleanly and shows GitHub PR URL only badge when gh is missing online', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);

    render(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={{ p4: true, git: true, gh: false, claude: false, codex: false, gemini: false }}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    // GitHub PR tab displays "URL only" badge when bridge is online without gh CLI
    const ghPrTab = screen.getByRole('tab', { name: /GitHub PR/i });
    expect(ghPrTab.textContent).toContain('URL only');

    // Perforce quick-pick toggles 'default' on and off cleanly
    fireEvent.click(screen.getByRole('tab', { name: /Perforce \(p4\)/i }));
    const clInput = screen.getByLabelText(/Changelist Number/i) as HTMLInputElement;
    const defaultBtn = screen.getByRole('button', { name: 'default' });
    expect(defaultBtn.getAttribute('aria-pressed')).toBe('false');
    expect(clInput.value).toBe('');

    fireEvent.click(defaultBtn);
    expect(defaultBtn.getAttribute('aria-pressed')).toBe('true');
    expect(clInput.value).toBe('default');

    fireEvent.click(defaultBtn);
    expect(defaultBtn.getAttribute('aria-pressed')).toBe('false');
    expect(clInput.value).toBe('');
  });

  it('smart-defaults revision mode to GitHub PR, Git Repo, Perforce, or Paste Diff based on baseDoc VCS and bridge status', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);

    const prDoc = makeVcsDoc({ id: 'rev-pr', vcsType: 'git', changelistId: 'PR #712' });
    const gitHeadDoc = makeVcsDoc({ id: 'rev-git', vcsType: 'git', changelistId: 'HEAD' });
    const p4Doc = makeVcsDoc({ id: 'rev-p4', vcsType: 'perforce', changelistId: 'CL #63104' });

    const { rerender } = render(
      <ImportModal
        open={true}
        mode="revision"
        baseDoc={prDoc}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );
    expect(screen.getByRole('tab', { name: /GitHub PR/i }).getAttribute('aria-selected')).toBe('true');

    // Git HEAD revision -> Git Repo
    rerender(
      <ImportModal
        open={false}
        mode="revision"
        baseDoc={gitHeadDoc}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );
    rerender(
      <ImportModal
        open={true}
        mode="revision"
        baseDoc={gitHeadDoc}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );
    expect(screen.getByRole('tab', { name: /Git Repo/i }).getAttribute('aria-selected')).toBe('true');

    // Perforce CL #63104 revision (p4 ready) -> Perforce (p4)
    rerender(
      <ImportModal
        open={false}
        mode="revision"
        baseDoc={p4Doc}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );
    rerender(
      <ImportModal
        open={true}
        mode="revision"
        baseDoc={p4Doc}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );
    expect(
      screen.getByRole('tab', { name: /Perforce \(p4\)/i }).getAttribute('aria-selected')
    ).toBe('true');

    // Offline revision -> Paste Diff / Patch
    rerender(
      <ImportModal
        open={false}
        mode="revision"
        baseDoc={p4Doc}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );
    rerender(
      <ImportModal
        open={true}
        mode="revision"
        baseDoc={p4Doc}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );
    expect(
      screen.getByRole('tab', { name: /Paste Diff \/ Patch/i }).getAttribute('aria-selected')
    ).toBe('true');
  });
});

describe('useBridgeProbe Resilience & EnvironmentModal Reconnect', () => {
  it('retries once after initial mount failure, flips online when retry succeeds, and schedules no further retries', async () => {
    vi.useFakeTimers();

    let healthCalls = 0;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/health') {
        healthCalls += 1;
        if (healthCalls === 1) {
          throw new Error('ECONNREFUSED');
        }
        return {
          ok: true,
          json: async () => ({
            ok: true,
            tools: { git: true, p4: false, gh: true, claude: false, codex: false, gemini: false },
          }),
        } as Response;
      }
      return { ok: true, json: async () => ({}) } as Response;
    });

    const setAiSettings = vi.fn() as unknown as React.Dispatch<React.SetStateAction<AISettings>>;
    const { result } = renderHook(() => useBridgeProbe(setAiSettings));

    // Initial mount probe fails
    await act(async () => {
      await Promise.resolve();
    });
    expect(healthCalls).toBe(1);
    expect(result.current.bridgeOnline).toBe(false);

    // Advance 1500ms startup retry timer -> retry succeeds and flips bridgeOnline to true
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(healthCalls).toBe(2);
    expect(result.current.bridgeOnline).toBe(true);
    expect(result.current.bridgeTools.git).toBe(true);
    expect(result.current.bridgeTools.gh).toBe(true);

    // Advancing timers further schedules no extra retries
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(healthCalls).toBe(2);
    expect(fetchSpy).toHaveBeenCalledWith('/api/health', expect.any(Object));
  });

  it('caps startup retries to one when both probes fail and cancels pending retry cleanly on unmount', async () => {
    vi.useFakeTimers();

    let healthCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      healthCalls += 1;
      throw new Error('ECONNREFUSED');
    });

    const setAiSettings = vi.fn() as unknown as React.Dispatch<React.SetStateAction<AISettings>>;

    // Case 1: Both initial probe and single retry fail -> no further retries scheduled
    const first = renderHook(() => useBridgeProbe(setAiSettings));
    await act(async () => {
      await Promise.resolve();
    });
    expect(healthCalls).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(healthCalls).toBe(2);
    expect(first.result.current.bridgeOnline).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(healthCalls).toBe(2);
    first.unmount();

    // Case 2: Unmount before retry fires cancels the timer cleanly
    healthCalls = 0;
    const second = renderHook(() => useBridgeProbe(setAiSettings));
    await act(async () => {
      await Promise.resolve();
    });
    expect(healthCalls).toBe(1);

    second.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(healthCalls).toBe(1);
  });

  it('updates bridgeOnline and bridgeTools via manual refreshBridge and resets bridgeTools when server goes offline', async () => {
    let online = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/health') {
        if (!online) {
          return { ok: false, json: async () => ({ ok: false }) } as Response;
        }
        return {
          ok: true,
          json: async () => ({
            ok: true,
            tools: { git: true, p4: true, gh: true, claude: true, codex: false, gemini: false },
          }),
        } as Response;
      }
      return { ok: true, json: async () => ({}) } as Response;
    });

    const setAiSettings = vi.fn() as unknown as React.Dispatch<React.SetStateAction<AISettings>>;
    const { result } = renderHook(() => useBridgeProbe(setAiSettings));

    await waitFor(() => {
      expect(result.current.probingBridge).toBe(false);
    });
    expect(result.current.bridgeOnline).toBe(false);
    expect(result.current.bridgeTools).toEqual(ALL_TOOLS_OFFLINE);

    // Server comes online -> manual refreshBridge detects tools
    online = true;
    let ok = false;
    await act(async () => {
      ok = await result.current.refreshBridge();
    });
    expect(ok).toBe(true);
    expect(result.current.bridgeOnline).toBe(true);
    expect(result.current.bridgeTools).toEqual({
      git: true,
      p4: true,
      gh: true,
      claude: true,
      codex: false,
      gemini: false,
    });

    // Server goes offline -> manual refreshBridge resets bridgeTools to all-false
    online = false;
    await act(async () => {
      ok = await result.current.refreshBridge();
    });
    expect(ok).toBe(false);
    expect(result.current.bridgeOnline).toBe(false);
    expect(result.current.bridgeTools).toEqual(ALL_TOOLS_OFFLINE);
  });

  it('EnvironmentModal renders offline Retry connection button and online header refresh that both invoke onRefreshBridge', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ providers: {} }),
    } as Response);

    const onRefreshBridge = vi.fn();

    const { rerender } = render(
      <EnvironmentModal
        open={true}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        probingBridge={false}
        onRefreshBridge={onRefreshBridge}
        onClose={vi.fn()}
        onOpenAiSettings={vi.fn()}
      />
    );

    const retryBtn = screen.getByRole('button', { name: /Retry connection/i }) as HTMLButtonElement;
    expect(retryBtn.disabled).toBe(false);
    fireEvent.click(retryBtn);
    expect(onRefreshBridge).toHaveBeenCalledTimes(1);

    // Probing state disables Retry connection and spins its icon
    rerender(
      <EnvironmentModal
        open={true}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        probingBridge={true}
        onRefreshBridge={onRefreshBridge}
        onClose={vi.fn()}
        onOpenAiSettings={vi.fn()}
      />
    );
    const probingRetryBtn = screen.getByRole('button', {
      name: /Retry connection/i,
    }) as HTMLButtonElement;
    expect(probingRetryBtn.disabled).toBe(true);
    expect(probingRetryBtn.querySelector('svg.animate-spin')).not.toBeNull();

    // Online mode header refresh button also invokes onRefreshBridge
    rerender(
      <EnvironmentModal
        open={true}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        probingBridge={false}
        onRefreshBridge={onRefreshBridge}
        onClose={vi.fn()}
        onOpenAiSettings={vi.fn()}
      />
    );

    const refreshHeaderBtn = screen.getByRole('button', {
      name: /Refresh environment status/i,
    }) as HTMLButtonElement;
    await waitFor(() => {
      expect(refreshHeaderBtn.disabled).toBe(false);
    });
    fireEvent.click(refreshHeaderBtn);
    await waitFor(() => {
      expect(onRefreshBridge).toHaveBeenCalledTimes(2);
    });

    // Online header refresh button is disabled while probingBridge is true
    rerender(
      <EnvironmentModal
        open={true}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        probingBridge={true}
        onRefreshBridge={onRefreshBridge}
        onClose={vi.fn()}
        onOpenAiSettings={vi.fn()}
      />
    );
    expect(
      (screen.getByRole('button', { name: /Refresh environment status/i }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  it('reconciles dangling Saved tab cleanly when bridgeOnline flips true -> false while ImportModal is open', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);

    const { rerender } = render(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    const savedTab = screen.getByRole('tab', { name: /Saved \(0\)/i });
    fireEvent.click(savedTab);
    expect(savedTab.getAttribute('aria-selected')).toBe('true');

    // Bridge drops offline while Saved tab is active
    rerender(
      <ImportModal
        open={true}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    // Saved tab disappears and selection reconciles to Paste Diff / Patch with valid aria-labelledby & tabIndex=0
    expect(screen.queryByRole('tab', { name: /Saved/i })).toBeNull();
    const diffTab = screen.getByRole('tab', { name: /Paste Diff \/ Patch/i });
    expect(diffTab.getAttribute('aria-selected')).toBe('true');
    expect(diffTab.getAttribute('tabindex')).toBe('0');
    const panel = screen.getByRole('tabpanel');
    expect(panel.getAttribute('aria-labelledby')).toBe('cc-import-tab-diff');
    expect(screen.getByLabelText(/Unified Diff or Code/i)).toBeTruthy();
  });

  it('surfaces inline error alerts on failed Git, Perforce, and GitHub PR POST requests without saving preferences', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/bundles') {
        return { ok: true, json: async () => ({ items: [] }) } as Response;
      }
      if (url === '/api/vcs/git') {
        return {
          ok: false,
          json: async () => ({ error: 'Repository path is not a git repository' }),
        } as Response;
      }
      if (url === '/api/vcs/p4') {
        return {
          ok: false,
          json: async () => ({ error: 'Perforce session expired' }),
        } as Response;
      }
      if (url === '/api/vcs/github-pr') {
        return {
          ok: false,
          json: async () => ({ error: 'Pull request #999 not found' }),
        } as Response;
      }
      return { ok: false, json: async () => ({}) } as Response;
    });

    const onLoadedDocument = vi.fn();
    render(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={ALL_TOOLS_READY}
        onClose={vi.fn()}
        onLoadedDocument={onLoadedDocument}
      />
    );

    // 1. Git POST failure
    fireEvent.change(screen.getByLabelText(/Local Repository Path/i), {
      target: { value: '/bad/git/repo' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Import Git Diff/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('not a git repository');
    });
    expect(localStorage.getItem(PREFERRED_VCS_KEY)).toBeNull();

    // 2. Perforce POST failure
    fireEvent.click(screen.getByRole('tab', { name: /Perforce \(p4\)/i }));
    fireEvent.change(screen.getByLabelText(/Changelist Number/i), { target: { value: '99999' } });
    fireEvent.click(screen.getByRole('button', { name: /Import Perforce CL/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Perforce session expired');
    });
    expect(localStorage.getItem(P4_PROFILE_KEY)).toBeNull();

    // 3. GitHub PR POST failure
    fireEvent.click(screen.getByRole('tab', { name: /GitHub PR/i }));
    fireEvent.change(screen.getByLabelText(/GitHub PR URL or PR Number/i), {
      target: { value: 'https://github.com/acme/repo/pull/999' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Import GitHub PR/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Pull request #999 not found');
    });
    expect(onLoadedDocument).not.toHaveBeenCalled();
  });

  it('shows honest fallback copy, clipboard failure status, unsaved Perforce override copy, and omits missing-gh note offline', async () => {
    // Force clipboard failure
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });

    const { rerender } = render(
      <ImportModal
        open={true}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    // Offline Git clipboard failure shows explicit inline error in role="status"
    fireEvent.click(screen.getByRole('tab', { name: /Git Repo/i }));
    expect(screen.getByText(/Works right now \(no server needed\)/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Copy command: git show HEAD/i }));
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('Copy failed');
    });
    expect(screen.queryByText('Copied')).toBeNull();

    // Offline numeric PR must NOT show the missing-gh note
    fireEvent.click(screen.getByRole('tab', { name: /GitHub PR/i }));
    fireEvent.change(screen.getByLabelText(/GitHub PR URL or PR Number/i), {
      target: { value: '123' },
    });
    expect(screen.queryByText(/Numeric PR numbers require the GitHub CLI/i)).toBeNull();

    // Online with missing Git CLI shows accurate non-offline fallback heading & consistent Not installed footer
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);
    rerender(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={{ ...ALL_TOOLS_OFFLINE, gh: true }}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('tab', { name: /Git Repo/i }));
    expect(screen.getByText(/Works right now without installing the CLI/i)).toBeTruthy();
    expect(screen.getByText(/Git:/i).parentElement?.textContent).toContain('Git: Not installed');

    // Typing unsaved Perforce overrides does NOT claim "Saved locally" or show "Clear saved" yet
    fireEvent.click(screen.getByRole('tab', { name: /Perforce \(p4\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Connection overrides \(optional\)/i }));
    fireEvent.change(screen.getByLabelText(/P4PORT/i), {
      target: { value: 'ssl:perforce.example.com:1666' },
    });
    expect(screen.getByText(/Will be saved locally after your next Perforce import/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Clear saved/i })).toBeNull();
  });

  it('aborts stale in-flight useBridgeProbe requests when a newer refreshBridge call races ahead', async () => {
    const signals: AbortSignal[] = [];
    let resolveFirst!: (res: Response) => void;
    let resolveSecond!: (res: Response) => void;
    let healthCall = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/health') {
        healthCall += 1;
        if (init?.signal) signals.push(init.signal);
        if (healthCall === 1) {
          return new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          });
        }
        return new Promise<Response>((resolve) => {
          resolveSecond = resolve;
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) } as Response);
    });

    const setAiSettings = vi.fn() as unknown as React.Dispatch<React.SetStateAction<AISettings>>;
    const { result } = renderHook(() => useBridgeProbe(setAiSettings));

    await waitFor(() => {
      expect(healthCall).toBe(1);
    });

    // Trigger manual refreshBridge while initial mount probe is still in-flight
    let refreshPromise!: Promise<boolean>;
    act(() => {
      refreshPromise = result.current.refreshBridge();
    });

    await waitFor(() => {
      expect(healthCall).toBe(2);
    });
    // First probe signal was aborted by the newer refresh
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    // Resolve newer request first with git=true, p4=true
    await act(async () => {
      resolveSecond({
        ok: true,
        json: async () => ({
          ok: true,
          tools: { git: true, p4: true, gh: false, claude: false, codex: false, gemini: false },
        }),
      } as Response);
      await refreshPromise;
    });

    expect(result.current.bridgeOnline).toBe(true);
    expect(result.current.bridgeTools.git).toBe(true);
    expect(result.current.bridgeTools.p4).toBe(true);

    // Now resolve the stale first request late with offline/empty state -> must be ignored
    await act(async () => {
      resolveFirst({
        ok: false,
        json: async () => ({ ok: false }),
      } as Response);
      await Promise.resolve();
    });

    expect(result.current.bridgeOnline).toBe(true);
    expect(result.current.bridgeTools.git).toBe(true);
    expect(result.current.bridgeTools.p4).toBe(true);
  });
});
