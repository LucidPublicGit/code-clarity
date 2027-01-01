// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ClarityDocument, PresentationSlide } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { PresentationMode } from '@/components/PresentationMode';
import { TraceStepSlide } from '@/components/presentation/TraceStepSlide';
import { StoryRailPanel } from '@/components/presentation/StoryRailPanel';

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async (id: string) => ({
      svg: `<svg id="${id}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 90"><g class="node"><rect width="140" height="44" /><text x="70" y="26">Client -> Server</text></g></svg>`,
    })),
  },
}));

function makeLightboxPresentationDoc(): ClarityDocument {
  const slides: PresentationSlide[] = [
    {
      id: 'slide-concept-visuals',
      kind: 'concept',
      title: 'Visual Architecture Concept',
      subtitle: 'Architecture · intermediate',
      refId: 'concept-visuals',
      enabled: true,
    },
    {
      id: 'slide-qa-next',
      kind: 'qa',
      title: 'Questions & Discussion',
      subtitle: 'Live Q&A',
      enabled: true,
    },
  ];

  return {
    ...SAMPLE_UNREAL_CL,
    id: 'pres-lightbox-test-doc',
    concepts: [
      {
        id: 'concept-visuals',
        title: 'Visual Architecture Concept',
        category: 'Architecture',
        difficulty: 'intermediate',
        tldr: 'Combines a Mermaid diagram and a profiler screenshot.',
        whyItMattersHere: 'Exercises nested lightboxes inside Presentation Mode.',
        relatedFiles: ['Ability.cpp'],
        blocks: [
          {
            type: 'mermaid',
            title: 'Parry Handshake Flow',
            caption: 'Client prediction to server confirmation',
            chart: 'flowchart LR\n  A[Client] --> B[Server]',
          },
          {
            type: 'image',
            title: 'Profiler Capture',
            src: 'https://example.com/parry-profiler.png',
            alt: 'Frame timeline profiler screenshot',
            caption: 'Captured at 120fps',
          },
        ],
      },
    ],
    presentation: slides,
  };
}

function makeOmittedStepsDoc(): { doc: ClarityDocument; slides: PresentationSlide[] } {
  const primaryTrace = SAMPLE_UNREAL_CL.traces[0];
  const slides: PresentationSlide[] = [
    {
      id: 'slide-overview',
      kind: 'overview',
      title: SAMPLE_UNREAL_CL.title,
      enabled: true,
    },
    {
      id: 'slide-step-1',
      kind: 'trace-step',
      title: primaryTrace.steps[0].title,
      traceId: primaryTrace.id,
      refId: primaryTrace.steps[0].id,
      enabled: true,
    },
  ];

  return {
    doc: {
      ...SAMPLE_UNREAL_CL,
      presentation: slides,
    },
    slides,
  };
}

describe('Improvement #1: Presentation Mode Nested Lightbox Isolation & Discoverability', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('AC-1: Nested MermaidLightbox & ImageCard Lightbox isolation inside PresentationMode', () => {
    it('isolates MermaidLightbox Escape, ArrowLeft/ArrowRight, Tab focus trap, z-[65] stacking, and restores trigger focus', async () => {
      const onCloseStage = vi.fn();
      const doc = makeLightboxPresentationDoc();

      render(
        <ClarityTooltipProvider>
          <PresentationMode
            open={true}
            doc={doc}
            isAuthorMode={false}
            onClose={onCloseStage}
            onUpdateSlides={vi.fn()}
            onCaptureQuestion={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      const stageDialog = screen.getByRole('dialog', { name: 'Guided Presentation Mode' });
      expect(stageDialog.className).toContain('z-50');
      const liveRegion = screen.getByTestId('presentation-live-region');
      expect(liveRegion.textContent).toContain('Slide 1 of 2');

      // Focus and open the MermaidLightbox trigger inside PresentationMode
      const expandMermaidBtn = within(stageDialog).getByRole('button', {
        name: 'Expand Parry Handshake Flow diagram',
      });
      expandMermaidBtn.focus();
      fireEvent.click(expandMermaidBtn);

      const lightbox = screen.getByRole('dialog', {
        name: 'Expanded diagram: Parry Handshake Flow',
      });
      expect(lightbox.getAttribute('data-cc-nested-lightbox')).toBe('true');
      expect(lightbox.getAttribute('aria-modal')).toBe('true');
      expect(lightbox.parentElement?.className).toContain('z-[65]');

      await waitFor(() => {
        expect(lightbox.querySelector('svg[role="img"]')).toBeTruthy();
      });

      // Focus is inside the lightbox
      expect(lightbox.contains(document.activeElement)).toBe(true);

      // ArrowRight and ArrowLeft pan the diagram and MUST NOT advance/change PresentationMode slides
      fireEvent.keyDown(window, { key: 'ArrowRight' });
      fireEvent.keyDown(lightbox, { key: 'ArrowRight' });
      fireEvent.keyDown(window, { key: 'ArrowLeft' });
      expect(liveRegion.textContent).toContain('Slide 1 of 2');
      expect(onCloseStage).not.toHaveBeenCalled();

      // Tab / Shift+Tab stay trapped inside the lightbox and never yank focus back to PresentationMode
      const lightboxButtons = within(lightbox)
        .getAllByRole('button')
        .filter((b) => !(b as HTMLButtonElement).disabled);
      expect(lightboxButtons.length).toBeGreaterThanOrEqual(2);
      const firstBtn = lightboxButtons[0];
      const lastBtn = lightboxButtons[lightboxButtons.length - 1];

      lastBtn.focus();
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(document.activeElement).toBe(firstBtn);
      expect(lightbox.contains(document.activeElement)).toBe(true);

      firstBtn.focus();
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(lastBtn);
      expect(lightbox.contains(document.activeElement)).toBe(true);

      // Escape closes ONLY the MermaidLightbox, leaves PresentationMode open, and restores trigger focus
      fireEvent.keyDown(lightbox, { key: 'Escape' });
      expect(
        screen.queryByRole('dialog', { name: 'Expanded diagram: Parry Handshake Flow' })
      ).toBeNull();
      expect(onCloseStage).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Guided Presentation Mode' })).toBeTruthy();
      expect(document.activeElement).toBe(expandMermaidBtn);

      // Re-open and test Escape dispatched directly on window
      fireEvent.click(expandMermaidBtn);
      expect(
        screen.getByRole('dialog', { name: 'Expanded diagram: Parry Handshake Flow' })
      ).toBeTruthy();
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(
        screen.queryByRole('dialog', { name: 'Expanded diagram: Parry Handshake Flow' })
      ).toBeNull();
      expect(onCloseStage).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(expandMermaidBtn);

      // Now that no nested lightbox is open, Escape closes PresentationMode normally
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onCloseStage).toHaveBeenCalledTimes(1);
    });

    it('isolates ImageCard lightbox Escape, ArrowRight/ArrowLeft, Tab focus trap, z-[65] stacking, and restores trigger focus', () => {
      const onCloseStage = vi.fn();
      const doc = makeLightboxPresentationDoc();

      render(
        <ClarityTooltipProvider>
          <PresentationMode
            open={true}
            doc={doc}
            isAuthorMode={false}
            onClose={onCloseStage}
            onUpdateSlides={vi.fn()}
            onCaptureQuestion={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      const stageDialog = screen.getByRole('dialog', { name: 'Guided Presentation Mode' });
      const liveRegion = screen.getByTestId('presentation-live-region');
      expect(liveRegion.textContent).toContain('Slide 1 of 2');

      const openImageBtn = within(stageDialog).getByRole('button', {
        name: 'Open Profiler Capture in lightbox',
      });
      openImageBtn.focus();
      fireEvent.click(openImageBtn);

      const lightbox = screen.getByRole('dialog', {
        name: 'Expanded image: Profiler Capture',
      });
      expect(lightbox.getAttribute('data-cc-nested-lightbox')).toBe('true');
      expect(lightbox.getAttribute('aria-modal')).toBe('true');
      expect(lightbox.parentElement?.className).toContain('z-[65]');
      expect(lightbox.contains(document.activeElement)).toBe(true);

      // ArrowRight / ArrowLeft MUST NOT change slides behind the ImageCard lightbox
      fireEvent.keyDown(window, { key: 'ArrowRight' });
      fireEvent.keyDown(lightbox, { key: 'ArrowRight' });
      fireEvent.keyDown(window, { key: 'ArrowLeft' });
      expect(liveRegion.textContent).toContain('Slide 1 of 2');
      expect(onCloseStage).not.toHaveBeenCalled();

      // Tab / Shift+Tab keep focus inside the ImageCard lightbox (never pulled to PresentationMode)
      const closeBtn = within(lightbox).getByRole('button', { name: 'Close expanded image' });
      closeBtn.focus();
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(lightbox.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).toBe(closeBtn);

      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(lightbox.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).toBe(closeBtn);

      // Escape closes ONLY the ImageCard lightbox, keeps PresentationMode open, and restores trigger focus
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(
        screen.queryByRole('dialog', { name: 'Expanded image: Profiler Capture' })
      ).toBeNull();
      expect(onCloseStage).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Guided Presentation Mode' })).toBeTruthy();
      expect(document.activeElement).toBe(openImageBtn);
    });
  });

  describe('AC-2: Pin-line laser discoverability on TraceStepSlide & TraceCodeRow', () => {
    it('shows "Click any line to pin" hint when laserLine is null, swaps to Pinned pill when active, and renders row pin cues', () => {
      const trace = SAMPLE_UNREAL_CL.traces[0];
      const step = trace.steps[0];
      const file =
        SAMPLE_UNREAL_CL.files.find((f) => f.id === step.fileId) ?? SAMPLE_UNREAL_CL.files[0];
      const onToggleLaserLine = vi.fn();

      const { container, rerender } = render(
        <ClarityTooltipProvider>
          <TraceStepSlide
            doc={SAMPLE_UNREAL_CL}
            trace={trace}
            step={step}
            file={file}
            spotlightEnabled={true}
            laserLine={null}
            onToggleLaserLine={onToggleLaserLine}
            onClearLaser={vi.fn()}
            onJumpToRef={vi.fn()}
            onPeekBranch={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      // Header hint is visible when no line is pinned
      const hint = container.querySelector('[data-pin-line-hint="true"]');
      expect(hint).not.toBeNull();
      expect(hint?.textContent).toMatch(/Click any line to pin/i);

      // Interactive rows surface subtle hover/focus pin cue icons while preserving accessible labels
      const rowPinCues = container.querySelectorAll('[data-row-pin-cue="true"]');
      expect(rowPinCues.length).toBeGreaterThan(0);

      const pinnableRows = screen.getAllByRole('button', { name: /click to pin line/i });
      expect(pinnableRows.length).toBeGreaterThan(0);
      fireEvent.pointerDown(pinnableRows[0], { clientX: 5, clientY: 5 });
      fireEvent.click(pinnableRows[0], { clientX: 5, clientY: 5 });
      expect(onToggleLaserLine).toHaveBeenCalledTimes(1);

      // Once a line is pinned, hint swaps cleanly to the single Pinned L{n} × clear button
      rerender(
        <ClarityTooltipProvider>
          <TraceStepSlide
            doc={SAMPLE_UNREAL_CL}
            trace={trace}
            step={step}
            file={file}
            spotlightEnabled={true}
            laserLine={step.startLine}
            onToggleLaserLine={onToggleLaserLine}
            onClearLaser={vi.fn()}
            onJumpToRef={vi.fn()}
            onPeekBranch={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      expect(container.querySelector('[data-pin-line-hint="true"]')).toBeNull();
      expect(
        screen.getByRole('button', { name: new RegExp(`Pinned L${step.startLine}`, 'i') })
      ).toBeTruthy();
    });
  });

  describe('AC-3: Omitted-steps indicator visible in both Reviewer and Author modes', () => {
    it('shows a non-mutating omitted-steps indicator in Reviewer mode with expandable list and zero author mutation controls', () => {
      const { doc, slides } = makeOmittedStepsDoc();
      const onAddOmitted = vi.fn();

      const { rerender } = render(
        <ClarityTooltipProvider>
          <StoryRailPanel
            doc={doc}
            deckSlides={slides}
            activeSlides={slides}
            currentSlide={slides[0]}
            isAuthorMode={false}
            hasCustomDeck={true}
            mobileOpen={false}
            editingSlideId={null}
            newSlideKind="qa"
            onClose={vi.fn()}
            onResetAutoDeck={vi.fn()}
            onChangeNewSlideKind={vi.fn()}
            onAddSlide={vi.fn()}
            onAddOmittedTraceSteps={onAddOmitted}
            onPatchSlide={vi.fn()}
            onToggleSlideEnabled={vi.fn()}
            onDeleteSlide={vi.fn()}
            onMoveSlide={vi.fn()}
            onSetEditingSlideId={vi.fn()}
            onJumpToSlideId={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      const reviewerPanel = screen.getByRole('complementary', { name: 'Slides' });
      const banner = reviewerPanel.querySelector<HTMLElement>('[data-omitted-steps-banner="true"]');
      expect(banner).not.toBeNull();

      // Plain-language Reviewer indicator (never author-only "trace steps not in deck" jargon)
      const expandBtn = within(banner!).getByRole('button', {
        name: /\d+ more steps? in Debugger/i,
      });
      expect(expandBtn.getAttribute('aria-expanded')).toBe('false');
      expect(reviewerPanel.textContent).not.toMatch(/trace steps? not in deck/i);

      // Zero author mutation buttons in Reviewer mode
      expect(within(reviewerPanel).queryByRole('button', { name: /Include all/i })).toBeNull();
      expect(within(reviewerPanel).queryByRole('button', { name: /^Add$/i })).toBeNull();
      expect(within(reviewerPanel).queryByRole('button', { name: /Delete slide/i })).toBeNull();
      expect(within(reviewerPanel).queryByRole('button', { name: /Customize/i })).toBeNull();

      // Reviewer can expand to inspect which steps exist in Debugger without any Include/Add buttons
      fireEvent.click(expandBtn);
      expect(expandBtn.getAttribute('aria-expanded')).toBe('true');
      expect(banner!.textContent).toMatch(/Exit presentation to inspect all steps in the Debugger/i);
      expect(banner!.textContent).toContain(doc.traces[0].steps[1].title);
      expect(within(banner!).queryByRole('button', { name: /Include step/i })).toBeNull();

      // Author mode retains deck-authoring wording & Include all / per-step Include controls
      rerender(
        <ClarityTooltipProvider>
          <StoryRailPanel
            doc={doc}
            deckSlides={slides}
            activeSlides={slides}
            currentSlide={slides[0]}
            isAuthorMode={true}
            hasCustomDeck={true}
            mobileOpen={false}
            editingSlideId={null}
            newSlideKind="qa"
            onClose={vi.fn()}
            onResetAutoDeck={vi.fn()}
            onChangeNewSlideKind={vi.fn()}
            onAddSlide={vi.fn()}
            onAddOmittedTraceSteps={onAddOmitted}
            onPatchSlide={vi.fn()}
            onToggleSlideEnabled={vi.fn()}
            onDeleteSlide={vi.fn()}
            onMoveSlide={vi.fn()}
            onSetEditingSlideId={vi.fn()}
            onJumpToSlideId={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      const authorPanel = screen.getByRole('complementary', { name: 'Slides' });
      expect(authorPanel.textContent).toMatch(/\d+ trace steps? not in deck/i);
      const includeAllBtn = within(authorPanel).getByRole('button', { name: /Include all/i });
      fireEvent.click(includeAllBtn);
      expect(onAddOmitted).toHaveBeenCalledTimes(1);
    });
  });
});
