// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, ConceptBreakdown, PresentationSlide } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { FlowGraphView } from '@/components/FlowGraphView';
import { QAView } from '@/components/QAView';
import { ConceptsView } from '@/components/ConceptsView';
import { StoryRailPanel } from '@/components/presentation/StoryRailPanel';
import { PresenterFooter, PresenterHeader } from '@/components/presentation/PresenterChrome';
import { PresentationMode } from '@/components/PresentationMode';

function makePresentationSlides(): PresentationSlide[] {
  const baseTrace = SAMPLE_UNREAL_CL.traces[0];
  return [
    {
      id: 'slide-overview',
      kind: 'overview',
      title: 'Overview Keynote',
      subtitle: 'CL #1042',
      presenterNotes: 'Keep intro concise.',
      enabled: true,
    },
    {
      id: 'slide-trace-1',
      kind: 'trace-step',
      title: 'Dash Entry Point',
      subtitle: 'Happy Path',
      traceId: baseTrace.id,
      refId: baseTrace.steps[0].id,
      presenterNotes: 'Highlight flag packing.',
      enabled: true,
    },
  ];
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Round 1 Fix D — Flow Graph Window-Level Orientation Shortcuts', () => {
  it('handles +, =, -, 0, c, and f dispatched on window immediately after mount without focusing inside the canvas', () => {
    const { container } = render(
      <ClarityTooltipProvider>
        <FlowGraphView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
          activeStepIndex={6}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const canvasSection = container.querySelector<HTMLElement>(
      'section[data-scroll-label="Flow Graph"]'
    )!;
    Object.defineProperty(canvasSection, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(canvasSection, 'clientHeight', { configurable: true, value: 260 });

    const scrollToSpy = vi.fn();
    canvasSection.scrollTo = scrollToSpy;

    // Ensure focus is NOT inside the Flow canvas (body focus right after switching tabs)
    expect(canvasSection.contains(document.activeElement)).toBe(false);

    const zoomReadout = () =>
      screen.getByRole('button', { name: 'Reset zoom to 100 percent' }).textContent;

    expect(zoomReadout()).toBe('100%');

    // '+' and '=' zoom in strictly once per keypress (no double firing)
    fireEvent.keyDown(window, { key: '+' });
    expect(zoomReadout()).toBe('115%');
    fireEvent.keyDown(window, { key: '=' });
    expect(zoomReadout()).toBe('130%');

    // '-' zooms out once
    fireEvent.keyDown(window, { key: '-' });
    expect(zoomReadout()).toBe('115%');

    // '0' resets zoom to 100%
    fireEvent.keyDown(window, { key: '0' });
    expect(zoomReadout()).toBe('100%');

    // 'c' centers selected step immediately via window keydown
    fireEvent.keyDown(window, { key: 'c' });
    expect(scrollToSpy).toHaveBeenCalledTimes(1);
    expect((scrollToSpy.mock.calls[0][0] as { left: number }).left).toBeGreaterThan(0);

    // 'f' fits graph to view immediately via window keydown
    canvasSection.scrollLeft = 0;
    fireEvent.keyDown(window, { key: 'f' });
    expect(zoomReadout()).toBe('25%');
    expect(canvasSection.scrollLeft).toBeGreaterThan(0);

    // Modifier keys are ignored
    fireEvent.keyDown(window, { key: '0', metaKey: true });
    fireEvent.keyDown(window, { key: '0', ctrlKey: true });
    fireEvent.keyDown(window, { key: '0', altKey: true });
    expect(zoomReadout()).toBe('25%');
  });

  it('ignores window shortcuts when typing in an editable element or when a dialog/lightbox overlay is open', () => {
    const { rerender } = render(
      <ClarityTooltipProvider>
        <input aria-label="External search" type="text" />
        <FlowGraphView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const zoomReadout = () =>
      screen.getByRole('button', { name: 'Reset zoom to 100 percent' }).textContent;

    // Editable input ignores shortcuts whether dispatched on input or window while focused
    const input = screen.getByLabelText('External search');
    input.focus();
    fireEvent.keyDown(input, { key: '+' });
    fireEvent.keyDown(window, { key: '+' });
    expect(zoomReadout()).toBe('100%');
    input.blur();

    // Open [role="dialog"] blocks window shortcuts
    rerender(
      <ClarityTooltipProvider>
        <div role="dialog" aria-label="Command Palette">
          Dialog open
        </div>
        <FlowGraphView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    fireEvent.keyDown(window, { key: '+' });
    expect(zoomReadout()).toBe('100%');

    // Open [role="alertdialog"] blocks window shortcuts
    rerender(
      <ClarityTooltipProvider>
        <div role="alertdialog" aria-label="Confirm action">
          Alert open
        </div>
        <FlowGraphView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    fireEvent.keyDown(window, { key: '+' });
    expect(zoomReadout()).toBe('100%');

    // Open [data-cc-nested-lightbox="true"] blocks window shortcuts
    rerender(
      <ClarityTooltipProvider>
        <div data-cc-nested-lightbox="true">Lightbox open</div>
        <FlowGraphView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    fireEvent.keyDown(window, { key: '+' });
    expect(zoomReadout()).toBe('100%');

    // Open [role="menu"] dropdown popover blocks window shortcuts (e.g., f/c/+)
    rerender(
      <ClarityTooltipProvider>
        <div role="menu" aria-label="Display preferences">
          Menu open
        </div>
        <FlowGraphView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    fireEvent.keyDown(window, { key: '+' });
    fireEvent.keyDown(window, { key: 'f' });
    fireEvent.keyDown(window, { key: 'c' });
    expect(zoomReadout()).toBe('100%');
  });
});

describe('Round 1 Fix D — QAView Honest Undo Copy', () => {
  it('references Undo restoration in the delete confirmation dialog instead of claiming it cannot be undone', () => {
    const doc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      qa: [
        {
          id: 'qa-undo-copy-1',
          question: 'Why clamp horizontal velocity before applying dash?',
          answer: 'Keeps predicted movement deterministic.',
          askedBy: 'Reviewer',
          role: 'reviewer',
          status: 'answered',
          tags: ['physics'],
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
    };

    render(
      <ClarityTooltipProvider>
        <QAView
          doc={doc}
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

    fireEvent.click(screen.getByRole('button', { name: 'Delete Q&A thread' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toMatch(/restore it with Undo/i);
    expect(dialog.textContent).not.toMatch(/cannot be undone/i);
    expect(dialog.textContent).not.toMatch(/permanently delete/i);
  });
});

describe('Round 1 Fix D — Buffered Save/Cancel Inline Editors', () => {
  it('ConceptDetailPanel buffers metadata edits, validates required fields with role="alert", discards on Cancel/Escape, and persists on Save Changes', () => {
    const onUpdateSpy = vi.fn();

    function ConceptHarness() {
      const [doc, setDoc] = useState<ClarityDocument>(() => ({
        ...SAMPLE_UNREAL_CL,
        id: 'doc-buffered-concepts',
      }));
      const handleUpdateConcept = (updated: ConceptBreakdown) => {
        onUpdateSpy(updated);
        setDoc((prev) => ({
          ...prev,
          concepts: prev.concepts.map((c) => (c.id === updated.id ? updated : c)),
        }));
      };
      return (
        <ClarityTooltipProvider>
          <ConceptsView
            doc={doc}
            selectedConceptId={doc.concepts[0].id}
            isAuthorMode={true}
            generatingProposalId={null}
            onSelectConcept={vi.fn()}
            onApproveProposal={vi.fn()}
            onDismissProposal={vi.fn()}
            onProposeMoreConcepts={vi.fn()}
            onAddCustomProposal={vi.fn()}
            onUpdateConcept={handleUpdateConcept}
            onDeleteConcept={vi.fn()}
            onJumpToTraceStep={vi.fn()}
            onAskAboutConcept={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
    }

    render(<ConceptHarness />);
    const originalTitle = SAMPLE_UNREAL_CL.concepts[0].title;
    const originalTldr = SAMPLE_UNREAL_CL.concepts[0].tldr;

    // Enter Edit Concept mode
    const editBtn = screen.getByRole('button', { name: /Edit Concept/i });
    expect(editBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(editBtn);
    expect(screen.getByRole('button', { name: /Done Editing/i }).getAttribute('aria-pressed')).toBe(
      'true'
    );

    // Typing in fields does NOT mutate live
    const titleInput = screen.getByLabelText('Concept title') as HTMLInputElement;
    const tldrInput = screen.getByLabelText('Takeaway (TL;DR)') as HTMLTextAreaElement;
    fireEvent.change(titleInput, { target: { value: 'Draft Title Unsaved' } });
    fireEvent.change(tldrInput, { target: { value: 'Draft TL;DR Unsaved' } });
    expect(onUpdateSpy).not.toHaveBeenCalled();

    // Blank title triggers role="alert" and blocks save
    fireEvent.change(titleInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
    expect(onUpdateSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/title is required/i);
    expect(document.activeElement).toBe(titleInput);

    // Restore title, blank TL;DR triggers role="alert" and blocks save
    fireEvent.change(titleInput, { target: { value: 'Valid Draft Title' } });
    fireEvent.change(tldrInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
    expect(onUpdateSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/takeaway.*required/i);
    expect(document.activeElement).toBe(tldrInput);

    // Cancel discards draft and closes edit mode
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(onUpdateSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Edit Concept/i }).getAttribute('aria-pressed')).toBe(
      'false'
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(originalTitle);

    // Re-open, type draft, press Escape -> discards draft without persisting
    fireEvent.click(screen.getByRole('button', { name: /Edit Concept/i }));
    const titleAfterReopen = screen.getByLabelText('Concept title') as HTMLInputElement;
    expect(titleAfterReopen.value).toBe(originalTitle);
    expect((screen.getByLabelText('Takeaway (TL;DR)') as HTMLTextAreaElement).value).toBe(
      originalTldr
    );
    fireEvent.change(titleAfterReopen, { target: { value: 'Escape Discard Title' } });
    fireEvent.keyDown(titleAfterReopen, { key: 'Escape' });
    expect(onUpdateSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Edit Concept/i }).getAttribute('aria-pressed')).toBe(
      'false'
    );

    // Re-open, edit with surrounding whitespace, click Save Changes -> commits trimmed values once
    fireEvent.click(screen.getByRole('button', { name: /Edit Concept/i }));
    fireEvent.change(screen.getByLabelText('Concept title'), {
      target: { value: '  Trimmed Concept Title  ' },
    });
    fireEvent.change(screen.getByLabelText('Takeaway (TL;DR)'), {
      target: { value: '  Trimmed one-line summary.  ' },
    });
    expect(onUpdateSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    expect(onUpdateSpy).toHaveBeenCalledTimes(1);
    expect(onUpdateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: SAMPLE_UNREAL_CL.concepts[0].id,
        title: 'Trimmed Concept Title',
        tldr: 'Trimmed one-line summary.',
      })
    );
  });

  it('StoryRailPanel inline slide editor buffers title, subtitle, and speaker notes, validates non-empty title, discards on Cancel/Escape, and persists on Save Changes', () => {
    const onPatchSlide = vi.fn();

    function StoryRailHarness() {
      const [slides, setSlides] = useState<PresentationSlide[]>(() => makePresentationSlides());
      const [editingSlideId, setEditingSlideId] = useState<string | null>(null);
      return (
        <ClarityTooltipProvider>
          <StoryRailPanel
            doc={SAMPLE_UNREAL_CL}
            deckSlides={slides}
            activeSlides={slides}
            currentSlide={slides[0]}
            isAuthorMode={true}
            hasCustomDeck={true}
            mobileOpen={false}
            editingSlideId={editingSlideId}
            newSlideKind="qa"
            onClose={vi.fn()}
            onResetAutoDeck={vi.fn()}
            onChangeNewSlideKind={vi.fn()}
            onAddSlide={vi.fn()}
            onPatchSlide={(slideId, patch) => {
              onPatchSlide(slideId, patch);
              setSlides((prev) =>
                prev.map((s) => (s.id === slideId ? { ...s, ...patch } : s))
              );
            }}
            onToggleSlideEnabled={vi.fn()}
            onDeleteSlide={vi.fn()}
            onMoveSlide={vi.fn()}
            onSetEditingSlideId={setEditingSlideId}
            onJumpToSlideId={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
    }

    render(<StoryRailHarness />);

    // Open inline editor for first slide
    const editButtons = screen.getAllByRole('button', { name: 'Edit slide title' });
    fireEvent.click(editButtons[0]);

    const titleInput = screen.getByLabelText('Slide title') as HTMLInputElement;
    const subtitleInput = screen.getByLabelText('Slide subtitle') as HTMLInputElement;
    const notesInput = screen.getByLabelText('Speaker notes') as HTMLTextAreaElement;

    // Typing does NOT mutate live
    fireEvent.change(titleInput, { target: { value: 'Unsaved Slide Title' } });
    fireEvent.change(subtitleInput, { target: { value: 'Unsaved Subtitle' } });
    fireEvent.change(notesInput, { target: { value: 'Unsaved speaker cue' } });
    expect(onPatchSlide).not.toHaveBeenCalled();

    // Blank title shows role="alert" and blocks save
    fireEvent.change(titleInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(onPatchSlide).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/slide title is required/i);
    expect(document.activeElement).toBe(titleInput);

    // Pressing Escape discards draft and closes inline editor
    fireEvent.keyDown(titleInput, { key: 'Escape' });
    expect(onPatchSlide).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Slide title')).toBeNull();
    expect(screen.getByText('Overview Keynote')).toBeTruthy();

    // Re-open, edit, click Cancel -> discards draft
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit slide title' })[0]);
    fireEvent.change(screen.getByLabelText('Slide title'), { target: { value: 'Cancelled Title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onPatchSlide).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Slide title')).toBeNull();

    // Re-open, edit title/subtitle/speaker notes, click Save Changes -> commits once with trimmed values
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit slide title' })[0]);
    fireEvent.change(screen.getByLabelText('Slide title'), {
      target: { value: '  Refined Overview Keynote  ' },
    });
    fireEvent.change(screen.getByLabelText('Slide subtitle'), {
      target: { value: '  CL #1042 Final  ' },
    });
    fireEvent.change(screen.getByLabelText('Speaker notes'), {
      target: { value: '  Call out bit-packing wins.  ' },
    });
    expect(onPatchSlide).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(onPatchSlide).toHaveBeenCalledTimes(1);
    expect(onPatchSlide).toHaveBeenCalledWith('slide-overview', {
      title: 'Refined Overview Keynote',
      subtitle: 'CL #1042 Final',
      presenterNotes: 'Call out bit-packing wins.',
    });
    expect(screen.queryByLabelText('Slide title')).toBeNull();
    expect(screen.getByText('Refined Overview Keynote')).toBeTruthy();
  });
});

describe('Round 1 Fix D — Unified PresenterPopover in PresenterChrome', () => {
  it('opens Stage Tools and Shortcuts popovers, mutually closes them, dismisses on Escape restoring trigger focus, and dismisses on outside click', () => {
    const slides = makePresentationSlides();
    render(
      <ClarityTooltipProvider>
        <div>
          <PresenterHeader
            currentSlide={slides[1]}
            activeSlides={slides}
            safeIndex={1}
            isCodeSlide={true}
            spotlightEnabled={true}
            predictMode={false}
            showNotes={false}
            showStoryRail={false}
            elapsedSeconds={0}
            timerRunning={false}
            stageTheme="dark"
            onSelectIndex={vi.fn()}
            onToggleSpotlight={vi.fn()}
            onTogglePredict={vi.fn()}
            onToggleNotes={vi.fn()}
            onOpenQuestionCapture={vi.fn()}
            onToggleStoryRail={vi.fn()}
            onToggleTimer={vi.fn()}
            onResetTimer={vi.fn()}
            onToggleStageTheme={vi.fn()}
            onClose={vi.fn()}
          />
          <PresenterFooter
            safeIndex={1}
            totalSlides={slides.length}
            isCodeSlide={true}
            changelistId="CL #1042"
            onPrev={vi.fn()}
            onNext={vi.fn()}
          />
        </div>
      </ClarityTooltipProvider>
    );

    const stageToolsBtn = screen.getByRole('button', { name: 'Stage Tools' });
    const shortcutsBtn = screen.getByRole('button', { name: 'Shortcuts' });

    expect(stageToolsBtn.getAttribute('aria-expanded')).toBe('false');
    expect(stageToolsBtn.getAttribute('aria-controls')).toBe('presenter-stage-tools-popover');
    expect(shortcutsBtn.getAttribute('aria-expanded')).toBe('false');
    expect(shortcutsBtn.getAttribute('aria-controls')).toBe('presenter-shortcuts-popover');

    // Open Stage Tools
    fireEvent.click(stageToolsBtn);
    expect(stageToolsBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('region', { name: 'Stage Tools' })).toBeTruthy();

    // Opening Shortcuts automatically closes Stage Tools (mutual exclusion)
    fireEvent.click(shortcutsBtn);
    expect(shortcutsBtn.getAttribute('aria-expanded')).toBe('true');
    expect(stageToolsBtn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region', { name: 'Stage Tools' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Presentation keyboard shortcuts' })).toBeTruthy();

    // Escape closes Shortcuts and restores focus to Shortcuts trigger
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Presentation keyboard shortcuts' })).toBeNull();
    expect(shortcutsBtn.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(shortcutsBtn);

    // Opening Stage Tools again, then pressing Escape closes it and restores focus to Stage Tools trigger
    fireEvent.click(stageToolsBtn);
    expect(screen.getByRole('region', { name: 'Stage Tools' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Stage Tools' })).toBeNull();
    expect(stageToolsBtn.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(stageToolsBtn);

    // Opening Shortcuts then clicking outside (mousedown / pointerdown) dismisses cleanly
    fireEvent.click(shortcutsBtn);
    expect(screen.getByRole('region', { name: 'Presentation keyboard shortcuts' })).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('region', { name: 'Presentation keyboard shortcuts' })).toBeNull();
  });

  it('dismisses Shortcuts popover on Escape inside PresentationMode without closing PresentationMode', () => {
    const onClose = vi.fn();
    const doc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      presentation: makePresentationSlides(),
    };

    render(
      <ClarityTooltipProvider>
        <PresentationMode
          open={true}
          doc={doc}
          isAuthorMode={false}
          onClose={onClose}
          onUpdateSlides={vi.fn()}
          onCaptureQuestion={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const footer = screen.getByRole('contentinfo');
    const shortcutsBtn = within(footer).getByRole('button', { name: 'Shortcuts' });
    fireEvent.click(shortcutsBtn);
    expect(screen.getByRole('region', { name: 'Presentation keyboard shortcuts' })).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Presentation keyboard shortcuts' })).toBeNull();
    expect(document.activeElement).toBe(shortcutsBtn);
    expect(onClose).not.toHaveBeenCalled();
  });
});
