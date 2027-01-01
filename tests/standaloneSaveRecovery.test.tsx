// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ClarityDocument } from '@shared/schema';
import type { ReviewSessionState } from '@/components/ReviewReadinessView';

const mockState = vi.hoisted(() => ({
  saveReviewSessionResult: true as boolean,
  saveReviewSessionMock: vi.fn(),
  exportFeedbackMock: vi.fn(),
}));

vi.mock('@/lib/workspaceShell', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/workspaceShell')>();
  return {
    ...actual,
    saveReviewSession: (docId: string, session: ReviewSessionState) => {
      mockState.saveReviewSessionMock(docId, session);
      if (!mockState.saveReviewSessionResult) {
        return false;
      }
      actual.saveReviewSession(docId, session);
      return true;
    },
  };
});

vi.mock('@/components/shell', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/shell')>();
  return {
    ...actual,
    exportStandaloneReviewFeedbackPatch: (
      doc: ClarityDocument,
      baseDoc: ClarityDocument,
      reviewSession: ReviewSessionState
    ) => {
      mockState.exportFeedbackMock(doc, baseDoc, reviewSession);
      return {
        filename: `${doc.id}.review.json`,
        patch: {
          schemaVersion: '1.0' as const,
          kind: 'review-feedback' as const,
          documentId: doc.id,
          changelistId: doc.vcs.changelistId,
          reviewer: 'Reviewer',
          createdAt: '2026-01-01T00:00:00.000Z',
          verdict: reviewSession.verdict,
          reviewerNotes: reviewSession.reviewerNotes,
          checkedFileIds: reviewSession.checkedFileIds,
          checkedConceptIds: reviewSession.checkedConceptIds,
          qa: [],
          flaggedAssumptions: [],
        },
        summary: `Exported ${doc.id}.review.json`,
      };
    },
  };
});

import { OVERLAY_STORAGE_PREFIX, ShareExportMenu, StandaloneExportMenu } from '@/components/shell';
import { StandaloneRoot } from '@/standaloneMain';

function makeStandaloneDoc(id = 'standalone-save-recovery-doc'): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id,
    title: 'Standalone Save Recovery Fixture',
    summary: 'Fixture for testing standalone storage failures, recovery, and export labels.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'git',
      changelistId: 'PR #404',
      branchOrStream: 'main',
      stats: { filesChanged: 1, additions: 2, deletions: 0 },
    },
    files: [
      {
        id: 'file-1',
        path: 'src/engine/saver.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 2,
        deletions: 0,
        lines: [
          { lineNumber: 1, text: 'export function saveState() {', change: 'context' },
          { lineNumber: 2, text: '  return true;', change: 'added' },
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

function mountStandaloneWithDoc(doc: ClarityDocument) {
  (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = doc;
  return render(<StandaloneRoot />);
}

function openSignOffTab() {
  const desktopTablist = screen.getAllByRole('tablist', { name: 'Primary views' })[0];
  fireEvent.click(within(desktopTablist).getByRole('tab', { name: /Audit/i }));
  fireEvent.click(screen.getByRole('tab', { name: /Sign-Off/i }));
}

function addReviewerQuestion(questionText: string) {
  const desktopTablist = screen.getAllByRole('tablist', { name: 'Primary views' })[0];
  fireEvent.click(within(desktopTablist).getByRole('tab', { name: /Q&A/i }));
  fireEvent.click(screen.getByRole('button', { name: /Ask a Question/i }));
  fireEvent.change(screen.getByLabelText('Question'), { target: { value: questionText } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Question' }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  mockState.saveReviewSessionResult = true;
  mockState.saveReviewSessionMock.mockReset();
  mockState.exportFeedbackMock.mockReset();
  delete (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__;
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = '';
});

describe('Standalone save failure recovery', () => {
  it('surfaces review session save failures, retains notes, offers Export feedback, and clears only on retry success', async () => {
    const doc = makeStandaloneDoc('session-fail-doc');
    mountStandaloneWithDoc(doc);

    expect(within(screen.getByRole('contentinfo')).queryByRole('alert')).toBeNull();

    // Simulate review session storage failure when typing reviewer notes
    mockState.saveReviewSessionResult = false;
    openSignOffTab();
    const notesInput = screen.getByLabelText('Optional Reviewer Notes') as HTMLTextAreaElement;
    fireEvent.change(notesInput, { target: { value: 'Check quota handling on Safari.' } });

    const errorAlert = await screen.findByRole('contentinfo');
    expect(errorAlert.textContent).toMatch(/review progress/i);
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
    expect(notesInput.value).toBe('Check quota handling on Safari.');

    // Retry while storage is still failing keeps error visible and retains notes
    fireEvent.click(within(errorAlert).getByRole('button', { name: 'Retry save' }));
    expect(within(screen.getByRole('contentinfo')).getByRole('alert')).toBeTruthy();
    expect(notesInput.value).toBe('Check quota handling on Safari.');

    // Export feedback calls the existing review feedback handler with retained notes, without clearing save error
    fireEvent.click(within(errorAlert).getByRole('button', { name: 'Export feedback' }));
    expect(mockState.exportFeedbackMock).toHaveBeenCalledTimes(1);
    const [, , exportedSession] = mockState.exportFeedbackMock.mock.calls[0] as [
      ClarityDocument,
      ClarityDocument,
      ReviewSessionState,
    ];
    expect(exportedSession.reviewerNotes).toBe('Check quota handling on Safari.');
    expect(within(screen.getByRole('contentinfo')).getByRole('alert')).toBeTruthy();

    // Restore storage and retry -> error clears and notes stay intact
    mockState.saveReviewSessionResult = true;
    fireEvent.click(within(errorAlert).getByRole('button', { name: 'Retry save' }));

    await waitFor(() => {
      expect(within(screen.getByRole('contentinfo')).queryByRole('alert')).toBeNull();
    });
    expect(notesInput.value).toBe('Check quota handling on Safari.');
  });

  it('surfaces overlay write failures, retains Q&A notes in memory, and clears on retry success', async () => {
    const doc = makeStandaloneDoc('overlay-fail-doc');
    mountStandaloneWithDoc(doc);

    const originalSetItem = localStorage.setItem.bind(localStorage);
    let blockOverlayWrites = true;
    vi.spyOn(localStorage, 'setItem').mockImplementation((key: string, value: string) => {
      if (blockOverlayWrites && key.startsWith(OVERLAY_STORAGE_PREFIX)) {
        throw new Error('QuotaExceededError');
      }
      return originalSetItem(key, value);
    });

    addReviewerQuestion('Does retry keep unsaved Q&A notes?');

    const errorAlert = await screen.findByRole('contentinfo');
    expect(errorAlert.textContent).toMatch(/local notes/i);
    expect(screen.getByText('Does retry keep unsaved Q&A notes?')).toBeTruthy();

    // Retrying while overlay storage is still blocked keeps error and retains the question
    fireEvent.click(within(errorAlert).getByRole('button', { name: 'Retry save' }));
    expect(within(screen.getByRole('contentinfo')).getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Does retry keep unsaved Q&A notes?')).toBeTruthy();

    // Allowing overlay writes and retrying persists overlay and clears error
    blockOverlayWrites = false;
    fireEvent.click(within(errorAlert).getByRole('button', { name: 'Retry save' }));

    await waitFor(() => {
      expect(within(screen.getByRole('contentinfo')).queryByRole('alert')).toBeNull();
    });
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
    expect(screen.getByText('Does retry keep unsaved Q&A notes?')).toBeTruthy();
    expect(localStorage.getItem(`${OVERLAY_STORAGE_PREFIX}${doc.id}`)).toContain(
      'Does retry keep unsaved Q&A notes?'
    );
  });

  it('keeps error visible during partial retry when both session and overlay fail, and clears cleanly on Reset Local Notes', async () => {
    const doc = makeStandaloneDoc('combined-fail-doc');
    mountStandaloneWithDoc(doc);

    const originalSetItem = localStorage.setItem.bind(localStorage);
    let blockOverlayWrites = true;
    vi.spyOn(localStorage, 'setItem').mockImplementation((key: string, value: string) => {
      if (blockOverlayWrites && key.startsWith(OVERLAY_STORAGE_PREFIX)) {
        throw new Error('QuotaExceededError');
      }
      return originalSetItem(key, value);
    });
    mockState.saveReviewSessionResult = false;

    // Trigger both session and overlay failures
    openSignOffTab();
    fireEvent.change(screen.getByLabelText('Optional Reviewer Notes'), {
      target: { value: 'Both writes failed.' },
    });
    addReviewerQuestion('Overlay also failed?');

    const errorAlert = await screen.findByRole('contentinfo');
    expect(errorAlert.textContent).toMatch(/review progress or local notes/i);

    // Partial recovery: session succeeds, overlay still fails -> error must NOT clear
    mockState.saveReviewSessionResult = true;
    fireEvent.click(within(errorAlert).getByRole('button', { name: 'Retry save' }));
    await waitFor(() => {
      expect(within(screen.getByRole('contentinfo')).getByRole('alert').textContent).toMatch(/local notes/i);
    });

    // Reset Local Notes clears failure state without re-triggering a failed session save
    mockState.saveReviewSessionResult = false;
    const callsBeforeReset = mockState.saveReviewSessionMock.mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: /Reset Local Notes/i }));
    const confirmDialog = screen.getByRole('alertdialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Reset Local Notes' }));

    await waitFor(() => {
      expect(within(screen.getByRole('contentinfo')).queryByRole('alert')).toBeNull();
    });
    expect(screen.queryByText('Overlay also failed?')).toBeNull();
    expect(mockState.saveReviewSessionMock.mock.calls.length).toBe(callsBeforeReset);
  });
});

describe('Plain-language task-first Share & Export menus', () => {
  it('Studio ShareExportMenu uses plain-language task-first labels with extensions, audience, and no automatic sending', () => {
    const onExportJson = vi.fn();
    const onExportStandaloneHtml = vi.fn();
    const onSaveToLocalBundles = vi.fn();
    const onAutoDraft = vi.fn();
    const onRequestResetToSample = vi.fn();

    render(
      <ShareExportMenu
        open
        onOpenChange={() => {}}
        bridgeOnline
        isAuthorMode
        onExportJson={onExportJson}
        onExportStandaloneHtml={onExportStandaloneHtml}
        onSaveToLocalBundles={onSaveToLocalBundles}
        onAutoDraft={onAutoDraft}
        onRequestResetToSample={onRequestResetToSample}
      />
    );

    const menu = screen.getByRole('menu', { name: 'Share and export options' });

    const htmlItem = within(menu).getByRole('menuitem', {
      name: /Download reviewer briefing \.html/i,
    });
    expect(htmlItem.textContent).toMatch(/\.html/i);
    expect(htmlItem.textContent).toMatch(/reviewers/i);
    expect(htmlItem.textContent).toMatch(/browser/i);
    expect(htmlItem.textContent).toMatch(/nothing is sent automatically/i);
    fireEvent.click(htmlItem);
    expect(onExportStandaloneHtml).toHaveBeenCalledTimes(1);

    const jsonItem = within(menu).getByRole('menuitem', {
      name: /Download full briefing copy \.clarity\.json/i,
    });
    expect(jsonItem.textContent).toMatch(/\.clarity\.json/i);
    expect(jsonItem.textContent).toMatch(/Code Clarity Studio/i);
    expect(jsonItem.textContent).toMatch(/nothing is sent automatically/i);
    fireEvent.click(jsonItem);
    expect(onExportJson).toHaveBeenCalledTimes(1);
  });

  it('StandaloneExportMenu distinguishes review feedback .review.json vs original briefing .clarity.json without Studio jargon', () => {
    const onExportReviewPatch = vi.fn();
    const onDownloadClarityJson = vi.fn();
    const onRequestResetLocalNotes = vi.fn();

    render(
      <StandaloneExportMenu
        open
        onOpenChange={() => {}}
        hasLocalOverlay
        onExportReviewPatch={onExportReviewPatch}
        onDownloadClarityJson={onDownloadClarityJson}
        onRequestResetLocalNotes={onRequestResetLocalNotes}
      />
    );

    const menu = screen.getByRole('menu', { name: 'Standalone export and local notes options' });

    const feedbackItem = within(menu).getByRole('menuitem', {
      name: /Save Review Feedback \(\.review\.json\)/i,
    });
    expect(feedbackItem.textContent).toMatch(/\.review\.json/i);
    expect(feedbackItem.textContent).toMatch(/notes, file checks, Q&A, and verdict/i);
    expect(feedbackItem.textContent).toMatch(/author/i);
    expect(feedbackItem.textContent).toMatch(/nothing is sent automatically/i);
    expect(feedbackItem.textContent).not.toMatch(/Code Clarity Studio/i);
    fireEvent.click(feedbackItem);
    expect(onExportReviewPatch).toHaveBeenCalledTimes(1);

    const fullCopyItem = within(menu).getByRole('menuitem', {
      name: /Download original briefing \(\.clarity\.json\)/i,
    });
    expect(fullCopyItem.textContent).toMatch(/base briefing/i);
    expect(fullCopyItem.textContent).toMatch(/\.clarity\.json/i);
    expect(fullCopyItem.textContent).toMatch(/without local review notes/i);
    expect(fullCopyItem.textContent).not.toMatch(/Code Clarity Studio/i);
    fireEvent.click(fullCopyItem);
    expect(onDownloadClarityJson).toHaveBeenCalledTimes(1);
  });
});
