// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { toast as sonnerToast } from 'sonner';
import type { ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { buildTraceStepRecallKey, saveDocRecallEntry } from '@/lib/recallStore';
import { useWorkspaceNavigation } from '@/lib/workspaceShell';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { CommandPalette } from '@/components/CommandPalette';
import { OverviewView } from '@/components/OverviewView';
import { OverviewGlossarySection } from '@/components/overview/OverviewGlossarySection';
import { ConfirmDialog } from '@/components/readiness/ConfirmDialog';
import { AssumptionsTab } from '@/components/readiness/AssumptionsTab';
import { buildFileIndex } from '@/components/readiness/shared';
import {
  DisplayPreferencesMenu,
  JumpBackBar,
  ShareExportMenu,
  ShortcutsHelpModal,
  StandaloneExportMenu,
  useAuthorActions,
  useToast,
  useWorkspaceReviewActions,
  useWorkspaceShortcuts,
  WorkspaceFooter,
  WorkspaceNavTabs,
} from '@/components/shell';
import type { ReviewSessionState } from '@/components/ReviewReadinessView';

function makeReviewSession(): ReviewSessionState {
  return {
    checkedFileIds: [],
    needsFollowUpFileIds: [],
    checkedConceptIds: [],
    verdict: 'comment',
    exportFormat: 'github',
    reviewerNotes: '',
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  window.location.hash = '';
});

describe('Improvement #6 — JumpBackBar & Navigation History Reconciliation', () => {
  it('renders JumpBackBar as an in-flow shrink-0 strip with rich context, stack depth, Alt+← hint, and Clear back history button', () => {
    const onGoBack = vi.fn();
    const onDismiss = vi.fn();

    const { container } = render(
      <JumpBackBar
        lastNav={{
          tab: 'diff',
          label: 'Diff',
          context: 'ParryGameplayAbility.cpp',
        }}
        historyCount={3}
        onGoBack={onGoBack}
        onDismiss={onDismiss}
      />
    );

    const strip = container.firstElementChild as HTMLElement;
    expect(strip).toBeTruthy();
    expect(strip.className).toContain('shrink-0');
    expect(strip.className).not.toContain('h-0');
    expect(strip.className).not.toContain('absolute');

    const backBtn = screen.getByRole('button', {
      name: /Back to Diff · ParryGameplayAbility\.cpp/i,
    });
    expect(backBtn.textContent).toContain('(3)');
    expect(screen.getByText('Alt+←')).toBeTruthy();

    fireEvent.click(backBtn);
    expect(onGoBack).toHaveBeenCalledTimes(1);

    const clearBtn = screen.getByRole('button', { name: 'Clear back history' });
    fireEvent.click(clearBtn);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('records rich origin context in navHistory and reconciles stale self-referential snapshots on manual tab return', () => {
    const { result } = renderHook(() =>
      useWorkspaceNavigation(SAMPLE_UNREAL_CL, { syncHash: false })
    );

    // Jump from Overview -> Diff (pushes Overview snapshot)
    act(() => {
      result.current.handleJumpToFile(SAMPLE_UNREAL_CL.files[0].id);
    });
    expect(result.current.activeTab).toBe('diff');
    expect(result.current.lastNav?.tab).toBe('overview');
    expect(result.current.lastNav?.label).toBe('Overview');

    // Manually returning to Overview reconciles navHistory so no "Back to Overview" floats on Overview
    act(() => {
      result.current.setActiveTab('overview');
    });
    expect(result.current.activeTab).toBe('overview');
    expect(result.current.lastNav).toBeNull();

    // Jump Overview -> Diff -> Concepts -> Debugger to verify rich context labels
    const firstFile = SAMPLE_UNREAL_CL.files[0];
    const firstFileBase = firstFile.path.split('/').pop()!;
    const firstConcept = SAMPLE_UNREAL_CL.concepts[0];

    act(() => {
      result.current.handleJumpToFile(firstFile.id);
    });
    act(() => {
      result.current.handleOpenConcepts(firstConcept.id);
    });
    expect(result.current.lastNav?.label).toBe('Diff');
    expect(result.current.lastNav?.context).toBe(firstFileBase);

    act(() => {
      result.current.handleJumpToStep(SAMPLE_UNREAL_CL.traces[0].id, 1);
    });
    expect(result.current.lastNav?.label).toBe('Concepts');
    expect(result.current.lastNav?.context).toBe(firstConcept.title);

    act(() => {
      result.current.handleOpenAudit('assumptions', SAMPLE_UNREAL_CL.assumptions?.[0]?.id);
    });
    expect(result.current.lastNav?.label).toBe('Debugger');
    expect(result.current.lastNav?.context).toBe('Step 2');
    expect(result.current.highlightedAssumptionId).toBe(SAMPLE_UNREAL_CL.assumptions?.[0]?.id);
  });
});

describe('Improvement #6 — Workspace Shortcut Guardrails & Alt+ArrowLeft', () => {
  it('blocks Cmd/Ctrl+Z when anyOverlayOpen is true, blocks Cmd+K/J behind blocking confirms or modal inputs, and fires Alt+ArrowLeft to go back', () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const onGoBack = vi.fn();
    const onTogglePalette = vi.fn();
    const onToggleAi = vi.fn();

    const { rerender } = renderHook(
      (props: {
        anyOverlayOpen: boolean;
        blockingOverlayOpen?: boolean;
        canGoBack?: boolean;
      }) =>
        useWorkspaceShortcuts({
          anyOverlayOpen: props.anyOverlayOpen,
          blockingOverlayOpen: props.blockingOverlayOpen,
          canGoBack: props.canGoBack,
          isAuthorMode: true,
          onTogglePalette,
          onToggleAi,
          onGoBack,
          onOpenPresent: vi.fn(),
          onOpenHelp: vi.fn(),
          onUndo,
          onRedo,
        }),
      {
        initialProps: {
          anyOverlayOpen: true,
          blockingOverlayOpen: false,
          canGoBack: true,
        },
      }
    );

    // Undo / Redo & Alt+ArrowLeft are blocked while an overlay is open
    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    fireEvent.keyDown(window, { key: 'z', metaKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    expect(onUndo).not.toHaveBeenCalled();
    expect(onRedo).not.toHaveBeenCalled();
    expect(onGoBack).not.toHaveBeenCalled();

    // Blocking confirm dialog suppresses Cmd+K and Cmd+J
    rerender({ anyOverlayOpen: true, blockingOverlayOpen: true, canGoBack: true });
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    expect(onTogglePalette).not.toHaveBeenCalled();
    expect(onToggleAi).not.toHaveBeenCalled();

    // Modal text input suppresses Cmd+K and Cmd+J so typing is not hijacked
    rerender({ anyOverlayOpen: true, blockingOverlayOpen: false, canGoBack: true });
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    const modalInput = document.createElement('input');
    modal.appendChild(modalInput);
    document.body.appendChild(modal);
    try {
      fireEvent.keyDown(modalInput, { key: 'k', metaKey: true });
      fireEvent.keyDown(modalInput, { key: 'j', metaKey: true });
      expect(onTogglePalette).not.toHaveBeenCalled();
      expect(onToggleAi).not.toHaveBeenCalled();
    } finally {
      modal.remove();
    }

    // With no overlay open, Undo, Redo, Alt+ArrowLeft, Cmd+K, and Cmd+J all work
    rerender({ anyOverlayOpen: false, blockingOverlayOpen: false, canGoBack: true });
    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    fireEvent.keyDown(window, { key: 'z', metaKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(onGoBack).toHaveBeenCalledTimes(1);
    expect(onTogglePalette).toHaveBeenCalledTimes(1);
    expect(onToggleAi).toHaveBeenCalledTimes(1);
  });

  it('documents Alt+←, Diff triage shortcuts (V/F/C), and Flow shortcuts (+/-/0/F/C) in ShortcutsHelpModal', () => {
    render(<ShortcutsHelpModal open={true} isAuthorMode={true} onClose={vi.fn()} />);

    expect(screen.getByText('Jump back to previous view')).toBeTruthy();
    expect(screen.getByText('Alt+←')).toBeTruthy();
    expect(screen.getByText('Mark file reviewed')).toBeTruthy();
    expect(screen.getByText('Flag file for follow-up')).toBeTruthy();
    expect(screen.getByText('Add Q&A comment at line')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Flow Graph' })).toBeTruthy();
    expect(screen.getByText('Zoom in / out')).toBeTruthy();
    expect(screen.getByText('Reset zoom (100%)')).toBeTruthy();
    expect(screen.getByText('Fit graph to view')).toBeTruthy();
    expect(screen.getByText('Center selected step')).toBeTruthy();
  });
});

describe('Improvement #6 — Status Visibility, Skim Pill, Standalone Import Feedback & Inline Undo Toasts', () => {
  it('shows Skim pill on DisplayPreferencesMenu trigger when readingDepth is skim', () => {
    const { rerender } = render(
      <ClarityTooltipProvider>
        <DisplayPreferencesMenu
          open={false}
          onOpenChange={vi.fn()}
          readingDepth="guided"
          onChangeReadingDepth={vi.fn()}
          theme="dark"
          onToggleTheme={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const trigger = screen.getByRole('button', { name: 'Display and reading preferences' });
    expect(within(trigger).queryByText('Skim')).toBeNull();

    rerender(
      <ClarityTooltipProvider>
        <DisplayPreferencesMenu
          open={false}
          onOpenChange={vi.fn()}
          readingDepth="skim"
          onChangeReadingDepth={vi.fn()}
          theme="dark"
          onToggleTheme={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(within(trigger).getByText('Skim')).toBeTruthy();
  });

  it('surfaces dirtySinceExport on ShareExportMenu trigger and WorkspaceFooter without breaking persistence label matching', () => {
    render(
      <ClarityTooltipProvider>
        <ShareExportMenu
          open={false}
          onOpenChange={vi.fn()}
          bridgeOnline={false}
          isAuthorMode={true}
          dirtySinceExport={true}
          onExportJson={vi.fn()}
          onExportStandaloneHtml={vi.fn()}
          onSaveToLocalBundles={vi.fn()}
          onAutoDraft={vi.fn()}
          onRequestResetToSample={vi.fn()}
        />
        <WorkspaceFooter
          statusLabel="Offline Viewer · Setup"
          persistenceLabel="Draft saved locally"
          dirtySinceExport={true}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.getByTestId('share-dirty-indicator')).toBeTruthy();
    expect(screen.getByText('Draft saved locally')).toBeTruthy();
    expect(screen.getByText('Unexported edits')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Draft saved locally');
    expect(screen.getByRole('status').textContent).toContain('Unexported edits');
  });

  it('exposes Import Feedback (.review.json) in StandaloneExportMenu when onImportReviewPatch is provided', () => {
    const onImportReviewPatch = vi.fn();

    render(
      <ClarityTooltipProvider>
        <StandaloneExportMenu
          open={true}
          onOpenChange={vi.fn()}
          hasLocalOverlay={false}
          onExportReviewPatch={vi.fn()}
          onImportReviewPatch={onImportReviewPatch}
          onDownloadClarityJson={vi.fn()}
          onRequestResetLocalNotes={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const menu = screen.getByRole('menu', { name: 'Standalone export and local notes options' });
    const importItem = within(menu).getByRole('menuitem', {
      name: /Import Feedback \(\.review\.json\)/i,
    });
    expect(importItem).toBeTruthy();

    const fileInput = document.querySelector(
      'input[type="file"][aria-label="Import feedback file (.review.json)"]'
    ) as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    const patchFile = new File(['{}'], 'peer.review.json', { type: 'application/json' });
    fireEvent.change(fileInput, { target: { files: [patchFile] } });
    expect(onImportReviewPatch).toHaveBeenCalledWith(patchFile);
  });

  it('forwards toast action buttons through useToast and wires Undo actions on concept, trace, and Q&A deletes', () => {
    const infoSpy = vi.spyOn(sonnerToast, 'info').mockImplementation(() => '');
    const undoClick = vi.fn();

    const { result: toastHook } = renderHook(() => useToast());
    act(() => {
      toastHook.current.showToast('Deleted item', 'info', {
        action: { label: 'Undo', onClick: undoClick },
      });
    });

    expect(infoSpy).toHaveBeenCalledWith(
      'Deleted item',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Undo', onClick: undoClick }),
      })
    );

    const showToast = vi.fn();
    const onUndo = vi.fn();
    const setDoc = vi.fn();
    const { result: authorHook } = renderHook(() =>
      useAuthorActions({
        doc: SAMPLE_UNREAL_CL,
        aiSettings: { provider: 'demo', model: '' },
        bridgeOnline: false,
        activeTraceId: SAMPLE_UNREAL_CL.traces[0].id,
        selectedConceptId: SAMPLE_UNREAL_CL.concepts[0].id,
        setDoc,
        setActiveTab: vi.fn(),
        setSelectedConceptId: vi.fn(),
        handleSelectTrace: vi.fn(),
        setDirtySinceExport: vi.fn(),
        onUndo,
        showToast,
      })
    );

    act(() => {
      authorHook.current.handleDeleteConcept(SAMPLE_UNREAL_CL.concepts[0].id);
    });
    const conceptToastOptions = showToast.mock.calls[0][2];
    expect(conceptToastOptions?.action?.label).toBe('Undo');
    act(() => {
      conceptToastOptions.action.onClick();
    });
    expect(onUndo).toHaveBeenCalledTimes(1);

    showToast.mockClear();
    onUndo.mockClear();
    act(() => {
      authorHook.current.handleDeleteTrace(SAMPLE_UNREAL_CL.traces[0].id);
    });
    const traceToastOptions = showToast.mock.calls[0][2];
    expect(traceToastOptions?.action?.label).toBe('Undo');
    act(() => {
      traceToastOptions.action.onClick();
    });
    expect(onUndo).toHaveBeenCalledTimes(1);

    showToast.mockClear();
    onUndo.mockClear();
    const { result: reviewHook } = renderHook(() =>
      useWorkspaceReviewActions({
        doc: SAMPLE_UNREAL_CL,
        isAuthorMode: true,
        aiSettings: { provider: 'demo', model: '' },
        bridgeOnline: false,
        reviewSession: makeReviewSession(),
        setReviewSession: vi.fn(),
        updateDoc: setDoc,
        setHighlightedQaId: vi.fn(),
        onUndo,
        showToast,
      })
    );
    act(() => {
      reviewHook.current.handleDeleteQa(SAMPLE_UNREAL_CL.qa[0].id);
    });
    const qaToastOptions = showToast.mock.calls[0][2];
    expect(qaToastOptions?.action?.label).toBe('Undo');
    act(() => {
      qaToastOptions.action.onClick();
    });
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});

describe('Improvement #6 — ConfirmDialog Secondary Action, Overview Safety/Deep-Linking & Mobile/Palette Polish', () => {
  it('renders secondaryAction in ConfirmDialog and invokes its callback cleanly', () => {
    const onSecondary = vi.fn();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmDialog
        open={true}
        title="Replace current briefing?"
        description="Unexported edits will be lost."
        confirmLabel="Replace briefing"
        cancelLabel="Cancel"
        tone="danger"
        secondaryAction={{
          label: 'Download .clarity.json first',
          onClick: onSecondary,
        }}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    const dialog = screen.getByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download .clarity.json first' }));
    expect(onSecondary).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('requires ConfirmDialog confirmation before deleting a glossary term in OverviewGlossarySection and emits an Undo toast', () => {
    let currentDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      glossary: [
        {
          id: 'term-guard',
          term: 'ParryWindow',
          definition: 'Active parry deflection duration in milliseconds.',
        },
      ],
    };
    const onUpdateDoc = vi.fn((updater: (prev: ClarityDocument) => ClarityDocument) => {
      currentDoc = updater(currentDoc);
    });
    const onShowToast = vi.fn();

    const { rerender } = render(
      <OverviewGlossarySection
        doc={currentDoc}
        isAuthorMode={true}
        readingDepth="guided"
        onOpenConcepts={vi.fn()}
        onUpdateDoc={onUpdateDoc}
        onShowToast={onShowToast}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Domain Glossary/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete glossary term ParryWindow' }));

    // ConfirmDialog opens and term is NOT deleted yet
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toBeTruthy();
    expect(onUpdateDoc).not.toHaveBeenCalled();
    expect(currentDoc.glossary).toHaveLength(1);

    // Cancelling preserves the term
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(currentDoc.glossary).toHaveLength(1);

    // Re-opening and confirming deletes the term and fires Undo-capable toast
    fireEvent.click(screen.getByRole('button', { name: 'Delete glossary term ParryWindow' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete Term' }));
    expect(currentDoc.glossary).toHaveLength(0);
    expect(onShowToast).toHaveBeenCalledWith(
      'Deleted glossary term "ParryWindow"',
      'info',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Undo' }),
      })
    );

    // Clicking Undo restores the glossary term
    rerender(
      <OverviewGlossarySection
        doc={currentDoc}
        isAuthorMode={true}
        readingDepth="guided"
        onOpenConcepts={vi.fn()}
        onUpdateDoc={onUpdateDoc}
        onShowToast={onShowToast}
      />
    );
    act(() => {
      onShowToast.mock.calls[0][2].action.onClick();
    });
    expect(currentDoc.glossary).toHaveLength(1);
    expect(currentDoc.glossary![0].term).toBe('ParryWindow');
  });

  it('passes risk.id from OverviewView to onOpenAudit("assumptions", risk.id), surfaces Pre-read concept cue, and highlights the risk in AssumptionsTab', () => {
    const onOpenAudit = vi.fn();
    const onOpenConcepts = vi.fn();
    const targetRisk = SAMPLE_UNREAL_CL.assumptions!.find(
      (a) => a.status === 'flagged' || (a.status === 'unverified' && a.severity === 'high')
    )!;

    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={SAMPLE_UNREAL_CL}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onJumpToFile={vi.fn()}
          onOpenConcepts={onOpenConcepts}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={onOpenAudit}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Pre-read secondary cue appears next to the primary CTA
    const preReadBtn = screen.getByTestId('overview-preread-concept-btn');
    expect(preReadBtn.textContent).toContain('Pre-read:');
    fireEvent.click(preReadBtn);
    expect(onOpenConcepts).toHaveBeenCalledWith(SAMPLE_UNREAL_CL.concepts[0].id);

    // Clicking an attention risk row passes its exact risk.id to onOpenAudit('assumptions', risk.id)
    const triageSection = document.querySelector('[data-scroll-landmark="Triage"]') as HTMLElement;
    const riskRowBtn = within(triageSection)
      .getAllByRole('button')
      .find((btn) => btn.textContent?.includes(targetRisk.statement.slice(0, 24)));
    expect(riskRowBtn).toBeTruthy();
    fireEvent.click(riskRowBtn!);
    expect(onOpenAudit).toHaveBeenCalledWith('assumptions', targetRisk.id);

    // AssumptionsTab highlights the targeted risk card when highlightedAssumptionId is passed
    cleanup();
    const scrollIntoViewSpy = vi.fn();
    const origScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewSpy;
    try {
      render(
        <AssumptionsTab
          doc={SAMPLE_UNREAL_CL}
          isAuthorMode={false}
          auditingRisks={false}
          fileIndex={buildFileIndex(SAMPLE_UNREAL_CL.files)}
          highlightedAssumptionId={targetRisk.id}
          highlightNonce={1}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
        />
      );
      const card = screen.getByTestId(`assumption-card-${targetRisk.id}`);
      expect(card.getAttribute('data-highlighted')).toBe('true');
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });

  it('features Needs Review recall checks and Undo in CommandPalette empty state, uses dvh sizing, announces result count, and auto-scrolls mobile WorkspaceNavTabs', () => {
    const trace = SAMPLE_UNREAL_CL.traces.find((t) => t.steps.some((s) => Boolean(s.checkPrompt)))!;
    const step = trace.steps.find((s) => Boolean(s.checkPrompt))!;
    const recallKey = buildTraceStepRecallKey(trace.id, step.id);
    saveDocRecallEntry(SAMPLE_UNREAL_CL.id, {
      id: recallKey,
      label: step.title,
      prediction: 'Need another pass',
      selfGrade: 'review',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    render(
      <CommandPalette
        open={true}
        doc={SAMPLE_UNREAL_CL}
        canUndo={true}
        isAuthorMode={true}
        onClose={vi.fn()}
        onJumpToFile={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToQa={vi.fn()}
        onOpenTab={vi.fn()}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
        onUndo={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: /Command palette/i });
    expect(dialog.className).toContain('80dvh');
    expect(within(dialog).getByText('Jump to Needs Review recall checks')).toBeTruthy();
    expect(within(dialog).getByText('Undo Last Change')).toBeTruthy();

    const liveRegion = within(dialog).getByRole('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');
    const input = within(dialog).getByRole('combobox');
    fireEvent.change(input, { target: { value: 'zzzz-no-match-xyz' } });
    expect(liveRegion.textContent).toMatch(/No matching results/i);

    cleanup();

    const scrollIntoViewSpy = vi.fn();
    const origScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewSpy;
    try {
      const { rerender } = render(
        <ClarityTooltipProvider>
          <WorkspaceNavTabs
            variant="mobile"
            activeTab="overview"
            tabBadges={{ overview: 0, concepts: 0, flow: 0, diff: 0, debugger: 0, audit: 0, qa: 0 }}
            onSelectTab={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
      scrollIntoViewSpy.mockClear();
      rerender(
        <ClarityTooltipProvider>
          <WorkspaceNavTabs
            variant="mobile"
            activeTab="qa"
            tabBadges={{ overview: 0, concepts: 0, flow: 0, diff: 0, debugger: 0, audit: 0, qa: 0 }}
            onSelectTab={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
      expect(scrollIntoViewSpy).toHaveBeenCalledWith(
        expect.objectContaining({ inline: 'nearest', block: 'nearest' })
      );
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });
});
