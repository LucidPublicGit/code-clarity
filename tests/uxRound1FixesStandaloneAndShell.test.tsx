// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import type { ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import type { ReviewSessionState } from '@/components/ReviewReadinessView';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { StandaloneEmptyState } from '@/components/shell/StandaloneEmptyState';
import { StandaloneExportMenu } from '@/components/shell/ShareExportMenu';
import { useShellOverlayToggles } from '@/components/shell/useShellOverlayToggles';

const mockState = vi.hoisted(() => ({
  exportFeedbackMock: vi.fn(),
}));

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
          createdAt: '2026-04-01T00:00:00.000Z',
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

import { StandaloneRoot } from '@/standaloneMain';

function makeStandaloneDoc(id = 'standalone-round1-doc'): ClarityDocument {
  return {
    ...SAMPLE_UNREAL_CL,
    id,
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
  mockState.exportFeedbackMock.mockReset();
  delete (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__;
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = '';
});

describe('AC-1: StandaloneEmptyState keyboard-accessible file picker & re-select reset', () => {
  it('uses sr-only (not hidden) on <input type="file"> inside a focus-within styled label and clears input value after selection', async () => {
    const onOpenDocument = vi.fn();

    render(
      <StandaloneEmptyState
        initialError={null}
        theme="dark"
        onToggleTheme={vi.fn()}
        onOpenDocument={onOpenDocument}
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
    expect(label!.className).toContain('focus-within:border-[var(--cc-accent)]');

    let assignedValue = 'C:\\fakepath\\broken.clarity.json';
    Object.defineProperty(fileInput!, 'value', {
      configurable: true,
      get: () => assignedValue,
      set: (next: string) => {
        assignedValue = next;
      },
    });

    const brokenFile = makeFileWithText('broken.clarity.json', '{ invalid json');
    Object.defineProperty(fileInput!, 'files', {
      configurable: true,
      value: [brokenFile],
    });
    fireEvent.change(fileInput!);

    expect(assignedValue).toBe('');
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeTruthy();
    });
    expect(onOpenDocument).not.toHaveBeenCalled();

    // Re-selecting a fixed file with the same name succeeds because value was cleared
    const validDoc = makeStandaloneDoc('reselected-doc');
    const fixedFile = makeFileWithText('broken.clarity.json', JSON.stringify(validDoc));
    assignedValue = 'C:\\fakepath\\broken.clarity.json';
    Object.defineProperty(fileInput!, 'files', {
      configurable: true,
      value: [fixedFile],
    });
    fireEvent.change(fileInput!);

    expect(assignedValue).toBe('');
    await waitFor(() => {
      expect(onOpenDocument).toHaveBeenCalledWith(expect.objectContaining({ id: 'reselected-doc' }));
    });
  });
});

describe('AC-3: StandaloneExportMenu unexported-feedback indicator', () => {
  it('renders indicator dot, sr-only status, and aria-description when hasUnexportedFeedback is true and omits them when false', () => {
    const { rerender } = render(
      <ClarityTooltipProvider>
        <StandaloneExportMenu
          open={false}
          onOpenChange={vi.fn()}
          hasLocalOverlay={false}
          hasUnexportedFeedback={false}
          onExportReviewPatch={vi.fn()}
          onDownloadClarityJson={vi.fn()}
          onRequestResetLocalNotes={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const cleanTrigger = screen.getByRole('button', {
      name: 'Export briefing or reviewer feedback',
    });
    expect(screen.queryByTestId('standalone-export-dirty-indicator')).toBeNull();
    expect(cleanTrigger.getAttribute('aria-description')).toBeNull();
    expect(cleanTrigger.textContent).not.toContain('unexported feedback');

    rerender(
      <ClarityTooltipProvider>
        <StandaloneExportMenu
          open={false}
          onOpenChange={vi.fn()}
          hasLocalOverlay={true}
          hasUnexportedFeedback={true}
          onExportReviewPatch={vi.fn()}
          onDownloadClarityJson={vi.fn()}
          onRequestResetLocalNotes={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const dirtyTrigger = screen.getByRole('button', {
      name: 'Export briefing or reviewer feedback',
    });
    expect(screen.getByTestId('standalone-export-dirty-indicator')).toBeTruthy();
    expect(dirtyTrigger.getAttribute('aria-description')).toMatch(/Unexported feedback/i);
    expect(dirtyTrigger.textContent).toContain('(unexported feedback)');
  });
});

describe('AC-2: Shared useShellOverlayToggles helper', () => {
  it('mutually dismisses competing overlays when opening Palette or AI and respects blockingConfirmOpen', () => {
    const setPaletteOpen = vi.fn();
    const setAiOpen = vi.fn();
    const dismissOtherOverlays = vi.fn();

    const { result, rerender } = renderHook(
      (props: { blockingConfirmOpen: boolean; paletteOpen: boolean; aiOpen: boolean }) =>
        useShellOverlayToggles({
          ...props,
          setPaletteOpen,
          setAiOpen,
          dismissOtherOverlays,
        }),
      {
        initialProps: {
          blockingConfirmOpen: false,
          paletteOpen: false,
          aiOpen: true,
        },
      }
    );

    // Toggling Palette while AI is open closes AI, dismisses other overlays, and opens Palette
    act(() => {
      result.current.handleTogglePalette();
    });
    expect(setAiOpen).toHaveBeenCalledWith(false);
    expect(dismissOtherOverlays).toHaveBeenCalledTimes(1);
    expect(setPaletteOpen).toHaveBeenCalledWith(true);

    setPaletteOpen.mockClear();
    setAiOpen.mockClear();
    dismissOtherOverlays.mockClear();

    // Toggling AI while Palette is open closes Palette, dismisses other overlays, and opens AI
    rerender({ blockingConfirmOpen: false, paletteOpen: true, aiOpen: false });
    act(() => {
      result.current.handleToggleAi();
    });
    expect(setPaletteOpen).toHaveBeenCalledWith(false);
    expect(dismissOtherOverlays).toHaveBeenCalledTimes(1);
    expect(setAiOpen).toHaveBeenCalledWith(true);

    setPaletteOpen.mockClear();
    setAiOpen.mockClear();
    dismissOtherOverlays.mockClear();

    // Closing an already-open Palette only closes Palette without touching competing overlays
    act(() => {
      result.current.handleTogglePalette();
    });
    expect(setPaletteOpen).toHaveBeenCalledWith(false);
    expect(setAiOpen).not.toHaveBeenCalled();
    expect(dismissOtherOverlays).not.toHaveBeenCalled();

    setPaletteOpen.mockClear();

    // Blocking confirm dialog suppresses both toggles
    rerender({ blockingConfirmOpen: true, paletteOpen: false, aiOpen: false });
    act(() => {
      result.current.handleTogglePalette();
      result.current.handleToggleAi();
    });
    expect(setPaletteOpen).not.toHaveBeenCalled();
    expect(setAiOpen).not.toHaveBeenCalled();
    expect(dismissOtherOverlays).not.toHaveBeenCalled();
  });
});

describe('AC-2 & AC-3: StandaloneViewer shell parity, shortcuts, highlight, and unexported feedback indicator', () => {
  it('wires Alt+←, JumpBackBar stack count, highlightedAssumptionId, blocking confirm shortcut guard, and unexported feedback status', async () => {
    const scrollIntoViewSpy = vi.fn();
    const origScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewSpy;

    try {
      const doc = makeStandaloneDoc('standalone-full-parity-doc');
      (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = doc;
      render(<StandaloneRoot />);

      // Initially clean: no unexported feedback indicator
      expect(screen.queryByTestId('standalone-export-dirty-indicator')).toBeNull();
      expect(screen.queryByText(/Unexported feedback/i)).toBeNull();

      // 1) Click high-severity attention risk on Overview -> switches to Audit/Assumptions & highlights card
      const targetRisk = doc.assumptions!.find(
        (a) => a.status === 'flagged' || (a.status === 'unverified' && a.severity === 'high')
      )!;
      const triageSection = document.querySelector('[data-scroll-landmark="Triage"]') as HTMLElement;
      const riskBtn = within(triageSection)
        .getAllByRole('button')
        .find((btn) => btn.textContent?.includes(targetRisk.statement.slice(0, 24)));
      expect(riskBtn).toBeTruthy();
      fireEvent.click(riskBtn!);

      const highlightedCard = await screen.findByTestId(`assumption-card-${targetRisk.id}`);
      expect(highlightedCard.getAttribute('data-highlighted')).toBe('true');

      // JumpBackBar appears with depth 1 (Overview)
      expect(screen.getByRole('button', { name: /Back to Overview/i })).toBeTruthy();

      // 2) Jump from Audit -> Risks card code anchor into Debugger to build a 2-deep history stack
      const anchorBtn = within(highlightedCard).getByRole('button', {
        name: /Inspect L\d+ in Debugger/i,
      });
      fireEvent.click(anchorBtn);

      // JumpBackBar shows stack depth (2)
      const jumpBackBtn = await screen.findByRole('button', { name: /Back to Audit · Risks/i });
      expect(jumpBackBtn.textContent).toContain('(2)');

      // Pressing Alt+ArrowLeft pops back to Audit (depth 1 -> Back to Overview)
      fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Back to Overview/i })).toBeTruthy();
      });

      // Pressing Alt+ArrowLeft again pops back to Overview (history empty -> JumpBackBar disappears)
      fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /Back to/i })).toBeNull();
      });

      // 2b) Tab scroll preservation restores Overview scrollTop across tab switches
      const overviewPrimary = document.querySelector<HTMLElement>('[data-scroll-primary="true"]');
      expect(overviewPrimary).toBeTruthy();
      overviewPrimary!.scrollTop = 240;
      fireEvent.scroll(overviewPrimary!);

      const desktopTablist = screen.getAllByRole('tablist', { name: 'Primary views' })[0];
      fireEvent.click(within(desktopTablist).getByRole('tab', { name: /Q&A/i }));
      fireEvent.click(within(desktopTablist).getByRole('tab', { name: /Overview/i }));
      await waitFor(() => {
        const restoredPrimary = document.querySelector<HTMLElement>('[data-scroll-primary="true"]');
        expect(restoredPrimary?.scrollTop).toBe(240);
      });

      // 3) Mutate local reviewer notes -> shows "Local reviewer notes saved" + "Unexported feedback" + Export dot
      fireEvent.click(within(desktopTablist).getByRole('tab', { name: /Audit/i }));
      fireEvent.click(screen.getByRole('tab', { name: /Sign-Off/i }));
      const notesInput = screen.getByLabelText('Optional Reviewer Notes') as HTMLTextAreaElement;
      fireEvent.change(notesInput, { target: { value: 'Looks solid after buffer cap check.' } });

      await waitFor(() => {
        expect(screen.getByText('Local reviewer notes saved')).toBeTruthy();
        expect(screen.getByText('Unexported feedback')).toBeTruthy();
        expect(screen.getByTestId('standalone-export-dirty-indicator')).toBeTruthy();
      });

      // 4) Open Reset Local Notes confirm dialog -> Cmd+K and Cmd+J are blocked while confirm is active
      fireEvent.click(
        screen.getByRole('button', { name: 'Export briefing or reviewer feedback' })
      );
      const exportMenu = await screen.findByRole('menu', {
        name: 'Standalone export and local notes options',
      });
      fireEvent.click(within(exportMenu).getByRole('menuitem', { name: /Reset Local Notes/i }));
      const confirmDialog = await screen.findByRole('alertdialog');
      expect(confirmDialog).toBeTruthy();

      fireEvent.keyDown(window, { key: 'k', metaKey: true });
      fireEvent.keyDown(window, { key: 'j', metaKey: true });
      expect(screen.queryByRole('dialog', { name: /Command palette/i })).toBeNull();
      expect(screen.queryByRole('dialog', { name: /Ask AI/i })).toBeNull();

      // Cancel reset -> unexported feedback indicator remains until exported
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => {
        expect(screen.queryByRole('alertdialog')).toBeNull();
      });
      expect(screen.getByText('Unexported feedback')).toBeTruthy();

      // 5) Exporting .review.json clears both the footer "Unexported feedback" text and Export dot
      fireEvent.click(
        screen.getByRole('button', { name: 'Export briefing or reviewer feedback' })
      );
      const menuForExport = await screen.findByRole('menu', {
        name: 'Standalone export and local notes options',
      });
      fireEvent.click(
        within(menuForExport).getByRole('menuitem', {
          name: /Save Review Feedback \(\.review\.json\)/i,
        })
      );

      expect(mockState.exportFeedbackMock).toHaveBeenCalledTimes(1);
      await waitFor(() => {
        expect(screen.queryByText('Unexported feedback')).toBeNull();
        expect(screen.queryByTestId('standalone-export-dirty-indicator')).toBeNull();
      });
      // Persistence label still matches cleanly
      expect(screen.getByText('Local reviewer notes saved')).toBeTruthy();

      // 6) Cmd+K opens Command Palette, then Cmd+J mutually dismisses Palette and opens Ask AI
      fireEvent.keyDown(window, { key: 'k', metaKey: true });
      expect(await screen.findByRole('dialog', { name: /Command palette/i })).toBeTruthy();

      fireEvent.keyDown(window, { key: 'j', metaKey: true });
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: /Command palette/i })).toBeNull();
        expect(
          document
            .querySelector('button[aria-label="Toggle Ask AI drawer"]')
            ?.getAttribute('aria-pressed')
        ).toBe('true');
      });
      // CommandPalette stays mounted after first open (matching App.tsx focus restoration parity)
      expect(screen.getByRole('dialog')).toBeTruthy();
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });

  it('initializes Unexported feedback indicator on reload when a stored local reviewer overlay already exists', async () => {
    const baseDoc = makeStandaloneDoc('doc-standalone-reload-dirty');
    const { saveReviewerOverlay } = await import('@/components/shell/standaloneOverlay');
    const modifiedDoc: ClarityDocument = {
      ...baseDoc,
      qa: [
        ...baseDoc.qa,
        {
          id: 'qa-local-reload',
          question: 'Saved prior to reload?',
          askedAt: '2027-01-01T00:00:00Z',
          role: 'local',
        },
      ],
    };
    saveReviewerOverlay(baseDoc, modifiedDoc);

    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = baseDoc;
    render(<StandaloneRoot />);

    expect(screen.getByText('Unexported feedback')).toBeTruthy();
    expect(screen.getByTestId('standalone-export-dirty-indicator')).toBeTruthy();
  });
});
