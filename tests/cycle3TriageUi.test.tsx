// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import {
  clearReviewSession,
  defaultReviewSession,
  loadReviewSession,
} from '@/lib/workspaceShell';
import { useWorkspaceReviewActions } from '@/components/shell/useWorkspaceReviewActions';
import { detectDroppedReviewFeedbackPatch } from '@/components/shell/reviewPatchImport';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { DiffFileTreePane } from '@/components/diff/DiffFileTreePane';
import { RevisionsTab } from '@/components/readiness/RevisionsTab';
import { buildFileIndex } from '@/components/readiness/shared';
import type { ReviewSessionState } from '@/components/readiness/types';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import type { AISettings, ClarityDocument, ReviewFeedbackPatch } from '@shared/schema';

const DEMO_AI_SETTINGS: AISettings = {
  provider: 'demo',
  apiKey: '',
  baseUrl: '',
  model: 'demo',
  useLocalBridge: false,
};

afterEach(() => {
  cleanup();
  clearReviewSession(SAMPLE_UNREAL_CL.id);
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Cycle 3 — Per-File Review Triage State, Diff / Shortcut & Merge-Readiness Gate', () => {
  it('toggles a file across Unreviewed -> Needs Follow-Up -> Reviewed -> Unreviewed with strict mutual exclusivity', () => {
    const fileId = SAMPLE_UNREAL_CL.files[0].id;
    const { result } = renderHook(() => {
      const [session, setSession] = useState<ReviewSessionState>(() =>
        defaultReviewSession(SAMPLE_UNREAL_CL)
      );
      const actions = useWorkspaceReviewActions({
        doc: SAMPLE_UNREAL_CL,
        isAuthorMode: false,
        aiSettings: DEMO_AI_SETTINGS,
        bridgeOnline: false,
        reviewSession: session,
        setReviewSession: setSession,
        updateDoc: vi.fn(),
        setHighlightedQaId: vi.fn(),
        showToast: vi.fn(),
      });
      return { session, actions };
    });

    // Starts Unreviewed
    expect(result.current.actions.checkedFileSet.has(fileId)).toBe(false);
    expect(result.current.actions.needsFollowUpFileSet.has(fileId)).toBe(false);

    // Unreviewed -> Needs Follow-Up
    act(() => {
      result.current.actions.toggleNeedsFollowUpFile(fileId);
    });
    expect(result.current.actions.needsFollowUpFileSet.has(fileId)).toBe(true);
    expect(result.current.actions.checkedFileSet.has(fileId)).toBe(false);

    // Needs Follow-Up -> Reviewed (clears Needs Follow-Up)
    act(() => {
      result.current.actions.toggleReviewedFile(fileId);
    });
    expect(result.current.actions.checkedFileSet.has(fileId)).toBe(true);
    expect(result.current.actions.needsFollowUpFileSet.has(fileId)).toBe(false);

    // Reviewed -> Unreviewed
    act(() => {
      result.current.actions.toggleReviewedFile(fileId);
    });
    expect(result.current.actions.checkedFileSet.has(fileId)).toBe(false);
    expect(result.current.actions.needsFollowUpFileSet.has(fileId)).toBe(false);

    // Direct setFileReviewStatus transitions
    act(() => {
      result.current.actions.setFileReviewStatus(fileId, 'reviewed');
    });
    expect(result.current.actions.checkedFileSet.has(fileId)).toBe(true);
    expect(result.current.actions.needsFollowUpFileSet.has(fileId)).toBe(false);

    act(() => {
      result.current.actions.setFileReviewStatus(fileId, 'needs-followup');
    });
    expect(result.current.actions.needsFollowUpFileSet.has(fileId)).toBe(true);
    expect(result.current.actions.checkedFileSet.has(fileId)).toBe(false);

    act(() => {
      result.current.actions.setFileReviewStatus(fileId, 'unreviewed');
    });
    expect(result.current.actions.checkedFileSet.has(fileId)).toBe(false);
    expect(result.current.actions.needsFollowUpFileSet.has(fileId)).toBe(false);
  });

  it('filters the DiffBrowserView file tree by Needs Follow-Up, updates counts, and toggles Needs Follow-Up state', () => {
    const firstFile = SAMPLE_UNREAL_CL.files[0];
    const secondFile = SAMPLE_UNREAL_CL.files[1];

    function Harness() {
      const [checked, setChecked] = useState<Set<string>>(() => new Set());
      const [followUp, setFollowUp] = useState<Set<string>>(() => new Set());

      const toggleReviewed = (fileId: string) => {
        setChecked((prev) => {
          const next = new Set(prev);
          if (next.has(fileId)) next.delete(fileId);
          else {
            next.add(fileId);
            setFollowUp((fu) => {
              const nextFu = new Set(fu);
              nextFu.delete(fileId);
              return nextFu;
            });
          }
          return next;
        });
      };

      const toggleFollowUp = (fileId: string) => {
        setFollowUp((prev) => {
          const next = new Set(prev);
          if (next.has(fileId)) next.delete(fileId);
          else {
            next.add(fileId);
            setChecked((chk) => {
              const nextChk = new Set(chk);
              nextChk.delete(fileId);
              return nextChk;
            });
          }
          return next;
        });
      };

      return (
        <ClarityTooltipProvider>
          <DiffBrowserView
            doc={SAMPLE_UNREAL_CL}
            activeFileId={firstFile.id}
            checkedFileIds={checked}
            needsFollowUpFileIds={followUp}
            onToggleFileReviewed={toggleReviewed}
            onToggleNeedsFollowUp={toggleFollowUp}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
    }

    render(<Harness />);

    const followUpFilterBtn = screen.getByRole('button', { name: /follow-up\s*0/i });
    expect(followUpFilterBtn).toBeTruthy();

    // Flag the active file via the DiffControlBar "Needs Follow-Up" toggle button
    const toggleBtn = screen.getByRole('button', { name: /needs follow-up/i });
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');

    // File tree indicator & Follow-Up filter count update to 1
    const updatedFilterBtn = screen.getByRole('button', { name: /^follow-up\s*1$/i });
    expect(screen.getAllByLabelText(/needs follow-up/i).length).toBeGreaterThan(0);

    // Clicking the Follow-Up filter pill shows only the flagged file in the file tree
    fireEvent.click(updatedFilterBtn);
    expect(updatedFilterBtn.getAttribute('aria-pressed')).toBe('true');
    const navGroup = screen.getByRole('group', { name: /file navigation/i });
    expect(navGroup.textContent).toMatch(/file\s*1\s*of\s*\/?\s*1/i);
    const fileTree = document.getElementById('diff-pane-files')!;
    expect(within(fileTree).queryByTitle(secondFile.path)).toBeNull();
    expect(within(fileTree).getByTitle(firstFile.path)).toBeTruthy();
  });

  it('opens and focuses the in-file diff search bar when pressing / in DiffBrowserView', async () => {
    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={SAMPLE_UNREAL_CL}
          activeFileId={SAMPLE_UNREAL_CL.files[0].id}
          checkedFileIds={new Set()}
          needsFollowUpFileIds={new Set()}
          onToggleFileReviewed={vi.fn()}
          onToggleNeedsFollowUp={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Search input is initially closed
    expect(screen.queryByPlaceholderText(/find in file/i)).toBeNull();

    // Pressing / inside an input does NOT open in-file search
    const filterInput = screen.getByPlaceholderText(/filter files/i);
    fireEvent.keyDown(filterInput, { key: '/' });
    expect(screen.queryByPlaceholderText(/find in file/i)).toBeNull();

    // Pressing / on window opens and focuses the in-file diff search bar
    fireEvent.keyDown(window, { key: '/' });

    const searchInput = await screen.findByPlaceholderText(/find in file/i);
    expect(searchInput).toBeTruthy();
    await waitFor(() => {
      expect(document.activeElement).toBe(searchInput);
    });
  });

  it('surfaces Needs Follow-Up files in RevisionsTab Merge-Readiness Gate and round-trips .review.json export/import including legacy patches', async () => {
    const flaggedFile = SAMPLE_UNREAL_CL.files[0];
    const reviewedFile = SAMPLE_UNREAL_CL.files[1];
    const onJumpToFile = vi.fn();

    let exportedBlob: Blob | null = null;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob: Blob | MediaSource) => {
      exportedBlob = blob as Blob;
      return 'blob:mock-review-json';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    let latestSession: ReviewSessionState = {
      ...defaultReviewSession(SAMPLE_UNREAL_CL),
      checkedFileIds: [reviewedFile.id],
      needsFollowUpFileIds: [flaggedFile.id],
    };

    function Harness({ initialSession }: { initialSession: ReviewSessionState }) {
      const [doc, setDoc] = useState<ClarityDocument>(SAMPLE_UNREAL_CL);
      const [session, setSession] = useState<ReviewSessionState>(initialSession);
      latestSession = session;

      return (
        <RevisionsTab
          doc={doc}
          isAuthorMode={true}
          reviewSession={session}
          fileIndex={buildFileIndex(doc.files)}
          qaMap={new Map(doc.qa.map((q) => [q.id, q]))}
          unverifiedHighCount={0}
          openQaCount={0}
          onUpdateReviewSession={setSession}
          onUpdateDoc={setDoc}
          onJumpToFile={onJumpToFile}
        />
      );
    }

    const { unmount } = render(<Harness initialSession={latestSession} />);

    // Blocker callout appears in Merge-Readiness Gate with clickable Jump-to-File button
    const callout = screen.getByTestId('merge-readiness-followup-callout');
    expect(callout.textContent).toContain('Needs Follow-Up Blocker');
    const jumpBtn = screen.getByTitle(`Jump to ${flaggedFile.path}`);
    fireEvent.click(jumpBtn);
    expect(onJumpToFile).toHaveBeenCalledWith(flaggedFile.id);

    // Live Markdown preview includes the Files Needing Follow-Up section
    expect(screen.getByText(/Files Needing Follow-Up \(1\)/i)).toBeTruthy();

    // Export .review.json and verify needsFollowUpFileIds is preserved
    fireEvent.click(screen.getByRole('button', { name: /export feedback/i }));
    expect(exportedBlob).not.toBeNull();
    const exportedJson = await exportedBlob!.text();
    const exportedPatch = JSON.parse(exportedJson) as ReviewFeedbackPatch;
    expect(exportedPatch.checkedFileIds).toEqual([reviewedFile.id]);
    expect(exportedPatch.needsFollowUpFileIds).toEqual([flaggedFile.id]);

    unmount();

    // Re-mount with clean session and import the exported .review.json patch
    const cleanSession = defaultReviewSession(SAMPLE_UNREAL_CL);
    render(<Harness initialSession={cleanSession} />);
    expect(screen.queryByTestId('merge-readiness-followup-callout')).toBeNull();

    const fileInput = screen.getByLabelText(/upload reviewer feedback json file/i);
    const patchFile = new File([exportedJson], 'roundtrip.review.json', {
      type: 'application/json',
    });
    Object.defineProperty(patchFile, 'text', {
      value: () => Promise.resolve(exportedJson),
    });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [patchFile] } });
    });

    await waitFor(() => {
      expect(screen.getByTestId('merge-readiness-followup-callout')).toBeTruthy();
    });
    expect(latestSession.checkedFileIds).toContain(reviewedFile.id);
    expect(latestSession.needsFollowUpFileIds).toContain(flaggedFile.id);

    // Import a legacy .review.json file omitting needsFollowUpFileIds cleanly
    const legacyPatch: Omit<ReviewFeedbackPatch, 'needsFollowUpFileIds'> = {
      schemaVersion: '1.0',
      kind: 'review-feedback',
      documentId: SAMPLE_UNREAL_CL.id,
      changelistId: SAMPLE_UNREAL_CL.vcs.changelistId,
      reviewer: 'Legacy Reviewer',
      createdAt: new Date().toISOString(),
      verdict: 'approve',
      reviewerNotes: 'Looks good',
      checkedFileIds: [flaggedFile.id],
      checkedConceptIds: [],
      qa: [],
    };
    const legacyJson = JSON.stringify(legacyPatch);
    const legacyFile = new File([legacyJson], 'legacy.review.json', {
      type: 'application/json',
    });
    Object.defineProperty(legacyFile, 'text', {
      value: () => Promise.resolve(legacyJson),
    });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [legacyFile] } });
    });

    await waitFor(() => {
      expect(latestSession.checkedFileIds).toContain(flaggedFile.id);
    });
    // Legacy patch marked flaggedFile as reviewed, clearing it from needsFollowUpFileIds
    expect(latestSession.needsFollowUpFileIds).toEqual([]);
  });

  it('loads legacy localStorage sessions missing needsFollowUpFileIds and enforces mutual exclusivity', () => {
    const key = `code-clarity.review-session.v1:${SAMPLE_UNREAL_CL.id}`;
    const fileA = SAMPLE_UNREAL_CL.files[0].id;
    const fileB = SAMPLE_UNREAL_CL.files[1].id;

    // Legacy stored session with no needsFollowUpFileIds property
    localStorage.setItem(
      key,
      JSON.stringify({
        checkedFileIds: [fileA],
        checkedConceptIds: [],
        verdict: 'comment',
        exportFormat: 'github',
        reviewerNotes: 'Legacy note',
      })
    );

    const legacyLoaded = loadReviewSession(SAMPLE_UNREAL_CL);
    expect(legacyLoaded.checkedFileIds).toEqual([fileA]);
    expect(legacyLoaded.needsFollowUpFileIds).toEqual([]);
    expect(legacyLoaded.reviewerNotes).toBe('Legacy note');

    // Stored session with overlapping ID in both arrays keeps checkedFileIds winning
    localStorage.setItem(
      key,
      JSON.stringify({
        checkedFileIds: [fileA],
        needsFollowUpFileIds: [fileA, fileB],
        checkedConceptIds: [],
        verdict: 'comment',
        exportFormat: 'github',
        reviewerNotes: '',
      })
    );

    const normalized = loadReviewSession(SAMPLE_UNREAL_CL);
    expect(normalized.checkedFileIds).toEqual([fileA]);
    expect(normalized.needsFollowUpFileIds).toEqual([fileB]);
  });

  it('detectDroppedReviewFeedbackPatch preserves needsFollowUpFileIds cleanly and omits when absent', () => {
    const fileA = SAMPLE_UNREAL_CL.files[0].id;
    const fileB = SAMPLE_UNREAL_CL.files[1].id;

    const detected = detectDroppedReviewFeedbackPatch('feedback.review.json', {
      schemaVersion: '1.0',
      kind: 'review-feedback',
      documentId: SAMPLE_UNREAL_CL.id,
      changelistId: SAMPLE_UNREAL_CL.vcs.changelistId,
      reviewer: 'Alice',
      createdAt: '2026-01-01T00:00:00.000Z',
      verdict: 'needs-changes',
      reviewerNotes: 'Check edge case',
      checkedFileIds: [fileA],
      needsFollowUpFileIds: [fileB, 42, null],
      checkedConceptIds: [],
      qa: [],
    });

    expect(detected.kind).toBe('patch');
    if (detected.kind === 'patch') {
      expect(detected.patch.checkedFileIds).toEqual([fileA]);
      expect(detected.patch.needsFollowUpFileIds).toEqual([fileB]);
    }

    const legacy = detectDroppedReviewFeedbackPatch('legacy.review.json', {
      schemaVersion: '1.0',
      kind: 'review-feedback',
      documentId: SAMPLE_UNREAL_CL.id,
      changelistId: SAMPLE_UNREAL_CL.vcs.changelistId,
      reviewer: 'Bob',
      createdAt: '2026-01-01T00:00:00.000Z',
      verdict: 'approve',
      reviewerNotes: '',
      checkedFileIds: [fileA],
      checkedConceptIds: [],
      qa: [],
    });

    expect(legacy.kind).toBe('patch');
    if (legacy.kind === 'patch') {
      expect(legacy.patch.needsFollowUpFileIds).toBeUndefined();
    }
  });

  it('DiffFileTreePane excludes IDs present in checkedFileIds from the Follow-Up count and filter', () => {
    const fileA = SAMPLE_UNREAL_CL.files[0];
    const fileB = SAMPLE_UNREAL_CL.files[1];

    render(
      <DiffFileTreePane
        files={[fileA, fileB]}
        activeFile={fileA}
        checkedFileIds={new Set([fileA.id])}
        needsFollowUpFileIds={new Set([fileA.id, fileB.id])}
        fileMetaById={new Map()}
        showLeftRail={true}
        mobilePane="files"
        onSelectFile={vi.fn()}
      />
    );

    // fileA is in both checkedFileIds and needsFollowUpFileIds, so Follow-Up count must be 1 (only fileB)
    const followUpBtn = screen.getByRole('button', { name: /follow-up\s*1/i });
    expect(followUpBtn).toBeTruthy();

    fireEvent.click(followUpBtn);
    expect(followUpBtn.getAttribute('aria-pressed')).toBe('true');

    const fileTree = document.getElementById('diff-pane-files')!;
    expect(within(fileTree).queryByTitle(fileA.path)).toBeNull();
    expect(within(fileTree).getByTitle(fileB.path)).toBeTruthy();
  });
});
