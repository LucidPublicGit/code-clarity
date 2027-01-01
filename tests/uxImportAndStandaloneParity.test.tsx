// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ClarityDocument } from '@shared/schema';
import { loadDocRecallMap } from '@/lib/recallStore';
import { ImportModal } from '@/components/ImportModal';
import { ImportVcsForm } from '@/components/import/ImportVcsForm';
import { getOrderedImportSources } from '@/components/import/importHelpers';
import { EnvironmentModal } from '@/components/EnvironmentModal';

const capturedToolbarProps = vi.hoisted(() => ({
  onImportReviewPatch: undefined as ((file: File) => void) | undefined,
}));

vi.mock('@/components/shell', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/shell')>();
  return {
    ...actual,
    StandaloneHeaderToolbar: (props: Record<string, unknown>) => {
      capturedToolbarProps.onImportReviewPatch = props.onImportReviewPatch as
        | ((file: File) => void)
        | undefined;
      return actual.StandaloneHeaderToolbar(props as never);
    },
  };
});

import { OVERLAY_STORAGE_PREFIX } from '@/components/shell';
import { StandaloneRoot } from '@/standaloneMain';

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

function makeStandaloneDoc(id = 'standalone-parity-doc'): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id,
    title: 'Standalone Parity Test Briefing',
    summary: 'Fixture for verifying standalone Presentation Q&A ownership and .review.json import.',
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-01T10:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'git',
      changelistId: 'PR #512',
      branchOrStream: 'main',
      stats: { filesChanged: 1, additions: 3, deletions: 1 },
    },
    files: [
      {
        id: 'file-main',
        path: 'src/core/dispatcher.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 3,
        deletions: 1,
        lines: [
          { lineNumber: 1, text: 'export function dispatch(event: string) {', change: 'context' },
          { lineNumber: 2, text: '  return event.trim();', change: 'added' },
          { lineNumber: 3, text: '}', change: 'context' },
        ],
      },
    ],
    assumptions: [
      {
        id: 'asm-1',
        statement: 'Events are non-empty before dispatch.',
        category: 'state',
        severity: 'medium',
        ifViolated: 'Empty events trigger no-op retries.',
        guardOrMitigation: 'Trim and guard upstream.',
        status: 'unverified',
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
  };
}

function makeFileWithText(name: string, content: string, type = 'application/json'): File {
  const file = new File([content], name, { type });
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', {
      value: async () => content,
    });
  }
  return file;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  capturedToolbarProps.onImportReviewPatch = undefined;
  delete (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__;
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = '';
});

describe('AC-1: ImportVcsForm keyboard-accessible file picker & re-select reset', () => {
  it('uses sr-only (not hidden) on <input type="file"> inside a focus-within styled label and resets input value after selection', () => {
    const onFileUpload = vi.fn();

    render(
      <ImportVcsForm
        tab="bundle"
        isRevision={false}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        loading={false}
        autoDraftEnabled={true}
        onChangeAutoDraft={vi.fn()}
        p4Cl=""
        p4Cwd=""
        p4Port=""
        p4Client=""
        p4User=""
        onChangeP4Cl={vi.fn()}
        onChangeP4Cwd={vi.fn()}
        onChangeP4Port={vi.fn()}
        onChangeP4Client={vi.fn()}
        onChangeP4User={vi.fn()}
        onSubmitPerforce={vi.fn()}
        gitRepo=""
        gitTarget="HEAD"
        onChangeGitRepo={vi.fn()}
        onChangeGitTarget={vi.fn()}
        onSubmitGit={vi.fn()}
        prUrlOrNumber=""
        prRepoPath=""
        onChangePrUrlOrNumber={vi.fn()}
        onChangePrRepoPath={vi.fn()}
        onSubmitGithubPr={vi.fn()}
        rawDiff=""
        diffTitle=""
        onChangeRawDiff={vi.fn()}
        onChangeDiffTitle={vi.fn()}
        onSubmitRawDiff={vi.fn()}
        onFileUpload={onFileUpload}
      />
    );

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();
    expect(fileInput!.className).toContain('sr-only');
    expect(fileInput!.className.split(/\s+/)).not.toContain('hidden');

    const label = fileInput!.closest('label');
    expect(label).not.toBeNull();
    expect(label!.className).toContain('focus-within:outline-2');
    expect(label!.className).toContain('focus-within:outline-offset-2');
    expect(label!.className).toContain('focus-within:outline-[var(--cc-focus-ring)]');

    // Simulate selecting a file and verify input.value is cleared so the same file can be re-selected
    const firstFile = makeFileWithText('broken.clarity.json', '{ invalid');
    let assignedValue = 'C:\\fakepath\\broken.clarity.json';
    Object.defineProperty(fileInput!, 'value', {
      configurable: true,
      get: () => assignedValue,
      set: (next: string) => {
        assignedValue = next;
      },
    });
    Object.defineProperty(fileInput!, 'files', {
      configurable: true,
      value: [firstFile],
    });

    fireEvent.change(fileInput!);

    expect(onFileUpload).toHaveBeenCalledTimes(1);
    expect(onFileUpload).toHaveBeenCalledWith(firstFile);
    expect(assignedValue).toBe('');
  });
});

describe('AC-2: Offline source ordering & form preservation on replace-cancel', () => {
  it('getOrderedImportSources puts working offline file/diff sources before offline VCS sources when bridgeOnline is false, and keeps VCS first online', () => {
    const offlineSources = getOrderedImportSources({
      isRevision: false,
      bridgeOnline: false,
      bridgeTools: ALL_TOOLS_OFFLINE,
    });
    expect(offlineSources.map((s) => s.id)).toEqual([
      'diff',
      'bundle',
      'git',
      'github-pr',
      'perforce',
    ]);
    expect(offlineSources[0].group).toBe('files');
    expect(offlineSources[1].group).toBe('files');
    expect(offlineSources[2].unavailable).toBe(true);

    const onlineSources = getOrderedImportSources({
      isRevision: false,
      bridgeOnline: true,
      bridgeTools: ALL_TOOLS_READY,
    });
    expect(onlineSources.map((s) => s.id)).toEqual([
      'git',
      'github-pr',
      'perforce',
      'diff',
      'bundle',
      'local-bundles',
    ]);
  });

  it('ImportModal renders Files & Diffs tabs first in the DOM when offline so keyboard tab order matches visual order', () => {
    render(
      <ImportModal
        open={true}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    const tablist = screen.getByRole('tablist', { name: 'Import source' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((t) => t.id)).toEqual([
      'cc-import-tab-diff',
      'cc-import-tab-bundle',
      'cc-import-tab-git',
      'cc-import-tab-github-pr',
      'cc-import-tab-perforce',
    ]);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
  });

  it('ImportModal does NOT call onClose() and preserves form drafts when onLoadedDocument returns false', () => {
    const onClose = vi.fn();
    const onLoadedDocument = vi.fn().mockReturnValue(false);

    render(
      <ImportModal
        open={true}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        onClose={onClose}
        onLoadedDocument={onLoadedDocument}
      />
    );

    const titleInput = screen.getByLabelText(/Briefing Title/i) as HTMLInputElement;
    const diffTextarea = screen.getByLabelText(/Unified Diff or Code/i) as HTMLTextAreaElement;
    const sampleDiff = [
      'diff --git a/src/demo.ts b/src/demo.ts',
      '--- a/src/demo.ts',
      '+++ b/src/demo.ts',
      '@@ -1 +1,2 @@',
      ' export const a = 1;',
      '+export const b = 2;',
    ].join('\n');

    fireEvent.change(titleInput, { target: { value: 'Preserved Draft Title' } });
    fireEvent.change(diffTextarea, { target: { value: sampleDiff } });
    fireEvent.click(screen.getByRole('button', { name: /Parse & Load Instantly/i }));

    expect(onLoadedDocument).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    // Form draft remains intact when parent defers load for unexported-changes confirmation
    expect(titleInput.value).toBe('Preserved Draft Title');
    expect(diffTextarea.value).toBe(sampleDiff);

    // When parent accepts (returns true/void), modal closes normally
    onLoadedDocument.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: /Parse & Load Instantly/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('AC-3: Honest bridge retry feedback across EnvironmentModal, ImportModal, and ImportVcsForm', () => {
  it('EnvironmentModal shows inline role="status" feedback for offline (false) and connected (true) retry outcomes and clears on reopen', async () => {
    const onRefreshBridge = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false);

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

    fireEvent.click(screen.getByRole('button', { name: /Retry connection/i }));

    await waitFor(() => {
      const status = screen.getByRole('status');
      expect(status.textContent).toMatch(/Still offline/i);
      expect(status.textContent).toMatch(/npm run dev/i);
    });

    // Next retry resolves true -> honest connected status
    onRefreshBridge.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: /Retry connection/i }));

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toMatch(/Connected to local tools server/i);
    });

    // Closing and reopening clears transient retry feedback
    rerender(
      <EnvironmentModal
        open={false}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        probingBridge={false}
        onRefreshBridge={onRefreshBridge}
        onClose={vi.fn()}
        onOpenAiSettings={vi.fn()}
      />
    );
    rerender(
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

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('ImportModal shows inline role="status" feedback on manual Retry connection (false and true) without triggering it on auto-probe, and clears on reopen', async () => {
    const onRefreshBridge = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false) // auto-probe on open
      .mockResolvedValueOnce(false) // manual retry #1 -> still offline
      .mockResolvedValueOnce(true); // manual retry #2 -> connected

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

    // Auto-probe runs silently without displaying an error banner
    expect(onRefreshBridge).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('status')).toBeNull();

    // Clicking footer Retry connection shows honest offline feedback
    fireEvent.click(screen.getByRole('button', { name: /Retry connection/i }));
    await waitFor(() => {
      const status = screen.getByRole('status');
      expect(status.textContent).toMatch(/Still offline/i);
      expect(status.textContent).toMatch(/npm run dev/i);
    });

    // Clicking Retry connection from an offline VCS tab updates to connected when true
    fireEvent.click(screen.getByRole('tab', { name: /Git Repo/i }));
    const retryButtons = screen.getAllByRole('button', { name: /Retry connection/i });
    fireEvent.click(retryButtons[0]);

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toMatch(/Connected to local tools server/i);
    });

    // Reopening clears transient retry feedback
    onRefreshBridge.mockResolvedValueOnce(false);
    rerender(
      <ImportModal
        open={false}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        probingBridge={false}
        onRefreshBridge={onRefreshBridge}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );
    rerender(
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

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('standalone ImportVcsForm renders inline role="status" retry feedback when onRefreshBridge resolves false or true', async () => {
    const onRefreshBridge = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    render(
      <ImportVcsForm
        tab="git"
        isRevision={false}
        bridgeOnline={false}
        bridgeTools={ALL_TOOLS_OFFLINE}
        probingBridge={false}
        onRefreshBridge={onRefreshBridge}
        loading={false}
        autoDraftEnabled={true}
        onChangeAutoDraft={vi.fn()}
        p4Cl=""
        p4Cwd=""
        p4Port=""
        p4Client=""
        p4User=""
        onChangeP4Cl={vi.fn()}
        onChangeP4Cwd={vi.fn()}
        onChangeP4Port={vi.fn()}
        onChangeP4Client={vi.fn()}
        onChangeP4User={vi.fn()}
        onSubmitPerforce={vi.fn()}
        gitRepo=""
        gitTarget="HEAD"
        onChangeGitRepo={vi.fn()}
        onChangeGitTarget={vi.fn()}
        onSubmitGit={vi.fn()}
        prUrlOrNumber=""
        prRepoPath=""
        onChangePrUrlOrNumber={vi.fn()}
        onChangePrRepoPath={vi.fn()}
        onSubmitGithubPr={vi.fn()}
        rawDiff=""
        diffTitle=""
        onChangeRawDiff={vi.fn()}
        onChangeDiffTitle={vi.fn()}
        onSubmitRawDiff={vi.fn()}
        onFileUpload={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Retry connection/i }));
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toMatch(/Still offline/i);
    });

    fireEvent.click(screen.getByRole('button', { name: /Retry connection/i }));
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toMatch(/Connected to local tools server/i);
    });
  });
});

describe('AC-4: Standalone viewer Presentation question ownership & .review.json re-import parity', () => {
  it('saves Presentation-captured questions with role="local" so standalone reviewers can delete them in QAView', async () => {
    const doc = makeStandaloneDoc('standalone-pres-qa-doc');
    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = doc;

    render(<StandaloneRoot />);

    // Open Presentation Mode and capture a live question
    fireEvent.click(screen.getByRole('button', { name: /Launch Presentation Mode/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Capture Q/i }));

    fireEvent.change(screen.getByLabelText(/^Question$/i), {
      target: { value: 'Typo question from presentation?' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save to Q&A/i }));

    // Close Presentation Mode
    fireEvent.click(screen.getByRole('button', { name: /^Exit$/i }));

    // Persisted overlay stores the captured question with role: 'local'
    await waitFor(() => {
      const rawOverlay = localStorage.getItem(`${OVERLAY_STORAGE_PREFIX}${doc.id}`);
      expect(rawOverlay).toBeTruthy();
      const parsed = JSON.parse(rawOverlay!) as { qa: Array<{ question: string; role: string }> };
      const captured = parsed.qa.find((q) => q.question === 'Typo question from presentation?');
      expect(captured).toBeDefined();
      expect(captured?.role).toBe('local');
    });

    // Navigate to Q&A tab and confirm standalone reviewer can delete their captured question
    const desktopTablist = screen.getAllByRole('tablist', { name: 'Primary views' })[0];
    fireEvent.click(within(desktopTablist).getByRole('tab', { name: /Q&A/i }));
    expect(screen.getByText('Typo question from presentation?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Q&A thread' }));
    const confirmDialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /^Delete Thread$/i }));

    await waitFor(() => {
      expect(screen.queryByText('Typo question from presentation?')).toBeNull();
    });
  });

  it('wires onImportReviewPatch to StandaloneHeaderToolbar, merges .review.json overlay + recall results, and surfaces errors on invalid files', async () => {
    const doc = makeStandaloneDoc('standalone-reimport-doc');
    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = doc;

    render(<StandaloneRoot />);

    expect(typeof capturedToolbarProps.onImportReviewPatch).toBe('function');

    const patchPayload = {
      schemaVersion: '1.0',
      kind: 'review-feedback',
      documentId: doc.id,
      changelistId: doc.vcs.changelistId,
      reviewer: 'Jordan',
      createdAt: '2026-03-02T12:00:00.000Z',
      verdict: 'needs-changes',
      reviewerNotes: 'Restored reviewer notes from previous session.',
      checkedFileIds: ['file-main'],
      checkedConceptIds: [],
      qa: [
        {
          id: 'qa-restored-1',
          question: 'Should dispatch reject whitespace-only strings?',
          askedBy: 'Jordan',
          role: 'local',
          status: 'unanswered',
          tags: ['imported-feedback'],
        },
      ],
      flaggedAssumptions: [{ id: 'asm-1', status: 'flagged' }],
      recallResults: [
        {
          id: 'recall-check-1',
          label: 'Dispatcher trim behavior',
          selfGrade: 'got-it',
          prediction: 'Trims leading and trailing whitespace',
          updatedAt: '2026-03-02T11:55:00.000Z',
        },
      ],
    };

    const validPatchFile = makeFileWithText(
      'standalone-reimport-doc.review.json',
      JSON.stringify(patchPayload)
    );

    await act(async () => {
      capturedToolbarProps.onImportReviewPatch!(validPatchFile);
      await Promise.resolve();
    });

    // Verify Q&A, local overlay, and recall store were restored
    await waitFor(() => {
      const rawOverlay = localStorage.getItem(`${OVERLAY_STORAGE_PREFIX}${doc.id}`);
      expect(rawOverlay).toContain('Should dispatch reject whitespace-only strings?');
    });

    const recallMap = loadDocRecallMap(doc.id);
    expect(recallMap['recall-check-1']?.selfGrade).toBe('got-it');

    // Verify restored reviewer notes appear in Audit -> Sign-Off
    const desktopTablist = screen.getAllByRole('tablist', { name: 'Primary views' })[0];
    fireEvent.click(within(desktopTablist).getByRole('tab', { name: /Audit/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Sign-Off/i }));
    const notesInput = screen.getByLabelText('Optional Reviewer Notes') as HTMLTextAreaElement;
    expect(notesInput.value).toBe('Restored reviewer notes from previous session.');

    // Verify restored Q&A appears in Q&A tab
    fireEvent.click(within(desktopTablist).getByRole('tab', { name: /Q&A/i }));
    expect(screen.getByText('Should dispatch reject whitespace-only strings?')).toBeTruthy();

    // Invalid JSON .review.json file does not throw and keeps existing restored state intact
    const invalidFile = makeFileWithText('bad.review.json', '{ not valid json');
    await act(async () => {
      capturedToolbarProps.onImportReviewPatch!(invalidFile);
      await Promise.resolve();
    });
    expect(screen.getByText('Should dispatch reject whitespace-only strings?')).toBeTruthy();

    // Non-patch .clarity.json file is rejected without overwriting state
    const fullDocFile = makeFileWithText('briefing.clarity.json', JSON.stringify(doc));
    await act(async () => {
      capturedToolbarProps.onImportReviewPatch!(fullDocFile);
      await Promise.resolve();
    });
    expect(screen.getByText('Should dispatch reject whitespace-only strings?')).toBeTruthy();
  });
});
