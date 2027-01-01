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
import type { AssumptionItem, ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import {
  applyReviewFeedbackPatchToDocument,
  createReviewFeedbackPatch,
  formatReviewFeedbackMergeSummary,
  parseReviewFeedbackPatch,
  type ReviewFeedbackPatch,
} from '@/lib/reviewExporter';
import { buildTraceStepRecallKey, saveDocRecallEntry } from '@/lib/recallStore';
import {
  mergeReviewSessionFeedbackPatch,
  saveReviewSession,
  useWorkspaceNavigation,
} from '@/lib/workspaceShell';
import { exportStandaloneReviewFeedbackPatch } from '@/components/shell/standaloneOverlay';
import { detectDroppedReviewFeedbackPatch } from '@/components/shell/reviewPatchImport';
import { RevisionsTab } from '@/components/readiness/RevisionsTab';
import { buildFileIndex } from '@/components/readiness/shared';
import type { ReviewSessionState } from '@/components/ReviewReadinessView';
import { StandaloneRoot } from '@/standaloneMain';
import App from '@/App';

function makeDoc(id = 'round3-doc-1'): ClarityDocument {
  return {
    ...SAMPLE_UNREAL_CL,
    id,
  };
}

function makeSession(overrides: Partial<ReviewSessionState> = {}): ReviewSessionState {
  return {
    checkedFileIds: [],
    needsFollowUpFileIds: [],
    checkedConceptIds: [],
    verdict: 'comment',
    exportFormat: 'github',
    reviewerNotes: '',
    ...overrides,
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
  delete (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__;
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = '';
});

describe('AC-1: Complete .review.json Risk & Mitigation Round-Trip', () => {
  it('preserves reviewer-created risks (addedAssumptions) and edited guardOrMitigation across Standalone export and Studio merge idempotently', () => {
    const baseDoc = makeDoc('round3-risk-roundtrip');
    const existingRisk = baseDoc.assumptions![0];
    const reviewerCreatedRisk: AssumptionItem = {
      id: 'asm-reviewer-new-1',
      statement: 'Replayed moves do not double-consume parry stamina on packet duplication.',
      category: 'networking',
      severity: 'high',
      ifViolated: 'Players lose double stamina during packet loss bursts.',
      guardOrMitigation: 'Guard stamina deduction with LastProcessedMoveId check.',
      status: 'flagged',
      anchor: {
        fileId: baseDoc.files[0].id,
        filePath: baseDoc.files[0].path,
        startLine: 10,
        endLine: 12,
        label: `${baseDoc.files[0].path.split('/').pop()}:10-12`,
      },
    };

    const editedGuard = 'Verified clamp and added explicit unit guard in ServerMove_Implementation.';
    const reviewerDoc: ClarityDocument = {
      ...baseDoc,
      assumptions: [
        {
          ...existingRisk,
          status: 'verified',
          guardOrMitigation: editedGuard,
        },
        ...baseDoc.assumptions!.slice(1),
        reviewerCreatedRisk,
      ],
    };

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-round3');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const session = makeSession({
      verdict: 'needs-changes',
      reviewerNotes: 'Please add the duplicate packet stamina guard before merge.',
      checkedFileIds: [baseDoc.files[0].id],
    });

    const exported = exportStandaloneReviewFeedbackPatch(reviewerDoc, baseDoc, session);

    // Exported patch includes edited guardOrMitigation on existing risk AND reviewer-created risk in addedAssumptions
    const exportedExisting = exported.patch.flaggedAssumptions?.find(
      (a) => a.id === existingRisk.id
    );
    expect(exportedExisting).toEqual({
      id: existingRisk.id,
      status: 'verified',
      guardOrMitigation: editedGuard,
    });
    expect(exported.patch.addedAssumptions).toEqual([reviewerCreatedRisk]);
    expect(exported.summary).toContain('1 new risk(s)');

    // Round-trip through JSON serialization + single-layer detectDroppedReviewFeedbackPatch
    const rawJson = JSON.stringify(exported.patch);
    const parsedDirect = parseReviewFeedbackPatch(rawJson);
    expect(parsedDirect).not.toBeNull();
    expect(parsedDirect?.addedAssumptions).toHaveLength(1);
    expect(parsedDirect?.flaggedAssumptions?.find((a) => a.id === existingRisk.id)?.guardOrMitigation).toBe(
      editedGuard
    );

    const dropped = detectDroppedReviewFeedbackPatch('cl.review.json', JSON.parse(rawJson));
    expect(dropped.kind).toBe('patch');
    const hydrated = dropped.kind === 'patch' ? dropped.patch : parsedDirect!;
    expect(hydrated.addedAssumptions).toEqual([reviewerCreatedRisk]);

    // Merge into author's canonical baseDoc
    const firstMerge = applyReviewFeedbackPatchToDocument(baseDoc, hydrated);
    expect(firstMerge.updatedAssumptionsCount).toBe(1);
    expect(firstMerge.addedAssumptionsCount).toBe(1);
    expect(firstMerge.summary).toContain('1 added / 1 updated assumption(s)');

    const mergedExisting = firstMerge.document.assumptions?.find((a) => a.id === existingRisk.id);
    expect(mergedExisting?.status).toBe('verified');
    expect(mergedExisting?.guardOrMitigation).toBe(editedGuard);

    const mergedNew = firstMerge.document.assumptions?.find(
      (a) => a.id === reviewerCreatedRisk.id
    );
    expect(mergedNew).toEqual(reviewerCreatedRisk);

    // Re-merging the same patch is strictly idempotent (zero duplicate assumptions, zero false updates)
    const secondMerge = applyReviewFeedbackPatchToDocument(firstMerge.document, hydrated);
    expect(secondMerge.updatedAssumptionsCount).toBe(0);
    expect(secondMerge.addedAssumptionsCount).toBe(0);
    expect(secondMerge.document.assumptions).toHaveLength(baseDoc.assumptions!.length + 1);
  });

  it('RevisionsTab merges addedAssumptions and edited guardOrMitigation from an uploaded .review.json file', async () => {
    const baseDoc = makeDoc('round3-revisions-merge');
    const targetRisk = baseDoc.assumptions![0];
    let latestDoc = baseDoc;
    let latestSession = makeSession();

    const patch: ReviewFeedbackPatch = createReviewFeedbackPatch({
      document: baseDoc,
      reviewer: 'casey',
      verdict: 'needs-changes',
      reviewerNotes: 'Found a new lifetime edge case.',
      checkedFileIds: [baseDoc.files[0].id],
      flaggedAssumptions: [
        {
          id: targetRisk.id,
          status: 'flagged',
          guardOrMitigation: 'Require non-null check before dereferencing owner actor.',
        },
      ],
      addedAssumptions: [
        {
          id: 'asm-uploaded-1',
          statement: 'Actor teardown cancels active parry timer handle.',
          category: 'lifetime',
          severity: 'high',
          ifViolated: 'Timer callback fires on destroyed actor.',
          guardOrMitigation: 'Bind weak object pointer and clear timer in EndPlay.',
          status: 'flagged',
        },
      ],
    });

    render(
      <RevisionsTab
        doc={baseDoc}
        isAuthorMode={true}
        reviewSession={latestSession}
        fileIndex={buildFileIndex(baseDoc.files)}
        qaMap={new Map(baseDoc.qa.map((q) => [q.id, q]))}
        openQaCount={0}
        onUpdateReviewSession={(updater) => {
          latestSession = updater(latestSession);
        }}
        onUpdateDoc={(updater) => {
          latestDoc = updater(latestDoc);
        }}
        onJumpToFile={vi.fn()}
      />
    );

    const fileInput = screen.getByLabelText(/upload reviewer feedback json file/i);
    const mockFile = makeFileWithText('casey.review.json', JSON.stringify(patch));
    fireEvent.change(fileInput, { target: { files: [mockFile] } });

    await waitFor(() => {
      expect(latestDoc.assumptions?.some((a) => a.id === 'asm-uploaded-1')).toBe(true);
    });

    expect(
      latestDoc.assumptions?.find((a) => a.id === targetRisk.id)?.guardOrMitigation
    ).toBe('Require non-null check before dereferencing owner actor.');
    expect(latestSession.verdict).toBe('needs-changes');
    expect(latestSession.reviewerNotes).toBe('Found a new lifetime edge case.');
  });

  it('formatReviewFeedbackMergeSummary reports added assumptions accurately', () => {
    const summary = formatReviewFeedbackMergeSummary(
      {
        addedQaCount: 0,
        updatedAssumptionsCount: 0,
        addedAssumptionsCount: 2,
        addedVerificationCount: 0,
        updatedVerificationCount: 0,
        recordedSignOff: false,
      },
      { verdict: 'comment', reviewer: 'dev' }
    );
    expect(summary).toBe('Merged 0 Q&A item(s), 2 added assumption(s) from dev.');
  });
});

describe('AC-2: Studio & Standalone .review.json Session Merge Parity', () => {
  it('mergeReviewSessionFeedbackPatch restores valid verdicts, ignores invalid ones, and appends non-duplicate reviewerNotes', () => {
    const initial = makeSession({
      checkedFileIds: ['file-a'],
      needsFollowUpFileIds: ['file-b'],
      checkedConceptIds: ['c-1'],
      verdict: 'comment',
      reviewerNotes: 'Initial check looks clean.',
    });

    const merged = mergeReviewSessionFeedbackPatch(initial, {
      checkedFileIds: ['file-b'],
      needsFollowUpFileIds: ['file-c'],
      checkedConceptIds: ['c-2'],
      verdict: 'needs-changes',
      reviewerNotes: 'Please add rollback soak test.',
    });

    expect(merged.checkedFileIds).toEqual(['file-a', 'file-b']);
    expect(merged.needsFollowUpFileIds).toEqual(['file-c']);
    expect(merged.checkedConceptIds).toEqual(['c-1', 'c-2']);
    expect(merged.verdict).toBe('needs-changes');
    expect(merged.reviewerNotes).toBe(
      'Initial check looks clean.\n\nPlease add rollback soak test.'
    );

    // Re-applying identical notes does not duplicate them; invalid verdict leaves previous verdict intact
    const remerged = mergeReviewSessionFeedbackPatch(merged, {
      checkedFileIds: ['file-b'],
      checkedConceptIds: ['c-2'],
      verdict: 'ship-it' as ReviewFeedbackPatch['verdict'],
      reviewerNotes: 'Please add rollback soak test.',
    });
    expect(remerged.verdict).toBe('needs-changes');
    expect(remerged.reviewerNotes).toBe(
      'Initial check looks clean.\n\nPlease add rollback soak test.'
    );
  });
});

describe('AC-3: Audit Subtab Restoration on handleGoBack', () => {
  it('sets auditSubtabReq on handleGoBack so ReviewReadinessView remounts on the exact saved Audit subtab (not change-map)', async () => {
    const doc = makeDoc('round3-audit-subtab-restore');

    // 1) Hook-level check: jumping from Audit -> Decisions to Diff and calling handleGoBack sets auditSubtabReq to 'decisions'
    const { result } = renderHook(() => useWorkspaceNavigation(doc, { syncHash: false }));
    act(() => {
      result.current.setActiveTab('audit');
      result.current.setActiveAuditSubtab('decisions');
    });
    act(() => {
      result.current.handleJumpToFile(doc.files[0].id);
    });
    expect(result.current.activeTab).toBe('diff');
    expect(result.current.lastNav?.tab).toBe('audit');
    expect(result.current.lastNav?.activeAuditSubtab).toBe('decisions');

    act(() => {
      result.current.handleGoBack();
    });
    expect(result.current.activeTab).toBe('audit');
    expect(result.current.activeAuditSubtab).toBe('decisions');
    expect(result.current.auditSubtabReq?.subtab).toBe('decisions');

    // 2) End-to-end UI check in StandaloneRoot: Audit -> Verification -> jump to Q&A -> Alt+← restores Verification tab
    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = doc;
    render(<StandaloneRoot />);

    const desktopTablist = screen.getAllByRole('tablist', { name: 'Primary views' })[0];
    fireEvent.click(within(desktopTablist).getByRole('tab', { name: /Audit/i }));

    // Select Verification subtab inside ReviewReadinessView (note: auditSubtabReq is still null)
    const verificationTab = screen.getByRole('tab', { name: /Verification/i });
    fireEvent.click(verificationTab);
    expect(verificationTab.getAttribute('aria-selected')).toBe('true');

    // Navigate away via Command Palette jump to Q&A (which pushes Audit · Verification onto navHistory)
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const palette = await screen.findByRole('dialog', { name: /Command palette/i });
    const firstQaQuestion = doc.qa[0].question;
    fireEvent.change(within(palette).getByRole('combobox'), {
      target: { value: firstQaQuestion.slice(0, 20) },
    });
    const qaResultBtn = await within(palette).findByText(firstQaQuestion);
    fireEvent.click(qaResultBtn);

    // JumpBackBar should offer "Back to Audit · Verification"
    const jumpBackBtn = await screen.findByRole('button', {
      name: /Back to Audit · Verification/i,
    });
    fireEvent.click(jumpBackBtn);

    // ReviewReadinessView must remount directly on the Verification subtab (NOT Change Map!)
    await waitFor(() => {
      const restoredVerificationTab = screen.getByRole('tab', { name: /Verification/i });
      expect(restoredVerificationTab.getAttribute('aria-selected')).toBe('true');
      const changeMapTab = screen.getByRole('tab', { name: /Change Map/i });
      expect(changeMapTab.getAttribute('aria-selected')).toBe('false');
    });
  });
});

describe('AC-4: Standalone Dirty-State Sync, Reload Persistence, Tooltip Parity & Studio openAiWithPrompt Guard', () => {
  it('clears Standalone dirtyFeedbackSinceExport when exporting .review.json from Audit -> Revisions & Sign-Off', async () => {
    const doc = makeDoc('round3-signoff-export-sync');
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-signoff');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = doc;
    render(<StandaloneRoot />);

    const desktopTablist = screen.getAllByRole('tablist', { name: 'Primary views' })[0];
    fireEvent.click(within(desktopTablist).getByRole('tab', { name: /Audit/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Sign-Off/i }));

    // Edit reviewer notes -> triggers dirty indicators in header & footer
    const notesInput = screen.getByLabelText('Optional Reviewer Notes') as HTMLTextAreaElement;
    fireEvent.change(notesInput, { target: { value: 'Verified sign-off notes.' } });

    await waitFor(() => {
      expect(screen.getByText('Unexported feedback')).toBeTruthy();
      expect(screen.getByTestId('standalone-export-dirty-indicator')).toBeTruthy();
    });

    // Export .review.json from the Revisions & Sign-Off tab button (not the header menu)
    fireEvent.click(screen.getByRole('button', { name: /Export Feedback/i }));

    await waitFor(() => {
      expect(screen.queryByText('Unexported feedback')).toBeNull();
      expect(screen.queryByTestId('standalone-export-dirty-indicator')).toBeNull();
    });
  });

  it('initializes Unexported feedback as dirty on reload when persisted reviewSession or recall progress exists without a localOverlay', () => {
    const doc = makeDoc('round3-reload-session-dirty');
    saveReviewSession(
      doc.id,
      makeSession({
        checkedFileIds: [doc.files[0].id],
        reviewerNotes: 'Checked core file before reloading.',
      })
    );

    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = doc;
    render(<StandaloneRoot />);

    expect(screen.getByText('Unexported feedback')).toBeTruthy();
    expect(screen.getByTestId('standalone-export-dirty-indicator')).toBeTruthy();

    cleanup();
    localStorage.clear();

    // Also verify persisted recall progress alone (without overlay or reviewSession) initializes dirty
    const recallDoc = makeDoc('round3-reload-recall-dirty');
    const traceWithCheck = recallDoc.traces.find((t) =>
      t.steps.some((s) => Boolean(s.checkPrompt))
    )!;
    const stepWithCheck = traceWithCheck.steps.find((s) => Boolean(s.checkPrompt))!;
    saveDocRecallEntry(recallDoc.id, {
      id: buildTraceStepRecallKey(traceWithCheck.id, stepWithCheck.id),
      label: stepWithCheck.title,
      prediction: 'Checks server state.',
      selfGrade: 'got-it',
      updatedAt: '2026-04-10T00:00:00.000Z',
    });

    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = recallDoc;
    render(<StandaloneRoot />);

    expect(screen.getByText('Unexported feedback')).toBeTruthy();
    expect(screen.getByTestId('standalone-export-dirty-indicator')).toBeTruthy();
  });

  it('wraps Standalone changelist pill in ClarityTooltip as a keyboard-focusable group matching Studio', () => {
    const doc = makeDoc('round3-pill-tooltip');
    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = doc;
    render(<StandaloneRoot />);

    const pill = screen.getByRole('group', {
      name: new RegExp(`Active briefing:.*${doc.vcs.changelistId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'),
    });
    expect(pill.getAttribute('tabindex')).toBe('0');
    expect(pill.hasAttribute('data-base-ui-tooltip-trigger')).toBe(true);
    expect(pill.className).toContain('focus-visible:outline-2');
    expect(pill.className).toContain('focus-visible:outline-[var(--cc-focus-ring)]');
    expect(pill.getAttribute('title')).toBeNull();
  });

  it('Studio openAiWithPrompt respects blockingConfirmOpen and dismisses competing overlays when allowed', async () => {
    render(<App />);

    const aiToggleBtn = screen.getByRole('button', { name: 'Toggle Ask AI drawer' });
    const pitchBtn = screen.getByRole('button', { name: /30s Pitch/i });
    expect(aiToggleBtn.getAttribute('aria-pressed')).toBe('false');

    // Open blocking Reset confirm dialog via Share & Export menu
    fireEvent.click(screen.getByRole('button', { name: 'Share or export briefing' }));
    const exportMenu = await screen.findByRole('menu', { name: 'Share and export options' });
    fireEvent.click(within(exportMenu).getByRole('menuitem', { name: /Reset to Sample CL/i }));
    const confirmDialog = await screen.findByRole('alertdialog');
    expect(confirmDialog).toBeTruthy();

    // Invoking openAiWithPrompt (Overview "30s Pitch" button) while confirm is open must be blocked
    fireEvent.click(pitchBtn);
    expect(aiToggleBtn.getAttribute('aria-pressed')).toBe('false');

    // Cancel confirm dialog
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });

    // Open competing Help modal first, then click 30s Pitch -> Help closes and Ask AI opens cleanly
    fireEvent.click(screen.getByRole('button', { name: /Shortcuts/i }));
    expect(await screen.findByRole('dialog', { name: /Keyboard Shortcuts/i })).toBeTruthy();

    fireEvent.click(pitchBtn);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).toBeNull();
      expect(aiToggleBtn.getAttribute('aria-pressed')).toBe('true');
    });
  });

  it('preserves Unexported feedback dirty state on Standalone reload when only verdict was changed', async () => {
    const doc = makeDoc('doc-standalone-verdict-only');
    saveReviewSession(
      doc.id,
      makeSession({
        verdict: 'approve',
      })
    );

    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = doc;
    render(<StandaloneRoot />);

    expect(screen.getByText('Unexported feedback')).toBeTruthy();
    expect(screen.getByTestId('standalone-export-dirty-indicator')).toBeTruthy();
  });

  it('Studio Reviewer mode exports newly flagged risks under addedAssumptions even when RevisionsTab mounts after risk creation', async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    let capturedBlob: Blob | null = null;
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      capturedBlob = blob instanceof Blob ? blob : null;
      return 'blob:studio-reviewer-risk';
    });
    URL.revokeObjectURL = vi.fn();

    try {
      render(<App />);

      // Switch to Reviewer mode via header toggle
      const reviewerBtn = screen.getByRole('button', { name: /Switch mode \(currently Author\)/i });
      fireEvent.click(reviewerBtn);

      // Navigate to Audit -> Risks & Assumptions and add a brand-new reviewer risk
      fireEvent.click(screen.getAllByRole('tab', { name: /Audit/i })[0]);
      const risksTab = await screen.findByRole('tab', { name: /Risks/i });
      fireEvent.click(risksTab);

      fireEvent.click(screen.getAllByRole('button', { name: /Flag a Risk/i })[0]);
      const statementInput = screen.getByLabelText(/Risk or Assumption \*/i);
      fireEvent.change(statementInput, {
        target: { value: 'Studio reviewer flagged race condition before visiting Sign-Off.' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^Flag Risk$/i }));

      // Now mount Revisions & Sign-Off for the first time and export .review.json
      fireEvent.click(screen.getByRole('tab', { name: /Sign-Off|Revisions/i }));
      const exportBtn = await screen.findByRole('button', {
        name: /Export Feedback \(\.review\.json\)/i,
      });
      fireEvent.click(exportBtn);

      expect(capturedBlob).not.toBeNull();
      const rawPatch = JSON.parse(await capturedBlob!.text()) as ReviewFeedbackPatch;
      expect(rawPatch.addedAssumptions?.some((a) => a.statement.includes('Studio reviewer flagged race condition'))).toBe(true);
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });
});
