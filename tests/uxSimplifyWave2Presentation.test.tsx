// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type {
  AssumptionItem,
  ClarityDocument,
  CodeFile,
  ConceptBreakdown,
  DebugTrace,
  LearningBlock,
  PresentationSlide,
} from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { PresentationMode } from '@/components/PresentationMode';
import { PresenterFooter, PresenterHeader } from '@/components/presentation/PresenterChrome';
import { StoryRailPanel } from '@/components/presentation/StoryRailPanel';
import { TraceStepSlide } from '@/components/presentation/TraceStepSlide';
import { ChangeMapSlide, ConceptSlide } from '@/components/presentation/DeckSlideViews';
import {
  DecisionsSlide,
  QaSlide,
  VerificationSlide,
} from '@/components/presentation/ReadinessAndQaSlides';

function makePresentationDoc(): ClarityDocument {
  const baseTrace = SAMPLE_UNREAL_CL.traces[0];
  const baseFile = SAMPLE_UNREAL_CL.files[0];

  const altTrace: DebugTrace = {
    id: 'trace-alt-branch',
    title: 'Cooldown Rejection Path',
    badge: 'Edge Case',
    description: 'Rejects dash requests while cooldown is active.',
    steps: [
      {
        id: 'alt-step-1',
        title: 'Reject While Cooldown Active',
        phase: 'Guard',
        fileId: baseFile.id,
        startLine: 1,
        endLine: 3,
        narrative: 'Exits early when cooldown has not expired.',
        whyThisMatters: 'Prevents double-dashing across ticks.',
        callStack: [
          {
            fn: 'UActionCharacterMovementComponent::CanDash',
            fileId: baseFile.id,
            fileName: 'ActionCharacterMovementComponent.cpp',
            line: 2,
          },
        ],
        watches: [],
      },
    ],
  };

  const offDeckTrace: DebugTrace = {
    id: 'trace-off-deck',
    title: 'Server Correction Fallback',
    badge: 'Recovery',
    description: 'Not included in the slide deck.',
    steps: [
      {
        id: 'off-deck-step-1',
        title: 'Replay Corrected Saved Move',
        phase: 'Reconcile',
        fileId: baseFile.id,
        startLine: 1,
        endLine: 2,
        narrative: 'Replays client moves after server ack mismatch.',
        whyThisMatters: 'Keeps client and server positions converged.',
        callStack: [],
        watches: [],
      },
    ],
  };

  const primaryTrace: DebugTrace = {
    ...baseTrace,
    steps: [
      {
        ...baseTrace.steps[0],
        branches: [
          {
            id: 'branch-on-deck',
            label: 'Cooldown Active',
            condition: 'DashCooldownRemaining > 0.f',
            targetTraceId: altTrace.id,
            targetStepId: 'alt-step-1',
            tone: 'warning',
          },
          {
            id: 'branch-off-deck',
            label: 'Server Desync Recovery',
            condition: 'bClientPositionMismatch',
            targetTraceId: offDeckTrace.id,
            targetStepId: 'off-deck-step-1',
            tone: 'info',
          },
        ],
      },
      ...baseTrace.steps.slice(1),
    ],
  };

  const slides: PresentationSlide[] = [
    {
      id: 'slide-overview',
      kind: 'overview',
      title: 'Overview Keynote',
      subtitle: 'CL #1042',
      presenterNotes: 'Private speaker cue: keep intro under 90 seconds.',
      enabled: true,
    },
    {
      id: 'slide-trace-1',
      kind: 'trace-step',
      title: 'Dash Entry Point',
      subtitle: 'Happy Path · Entry',
      traceId: primaryTrace.id,
      refId: primaryTrace.steps[0].id,
      presenterNotes: 'Call out bit-packing flag before stepping.',
      enabled: true,
    },
    {
      id: 'slide-trace-alt',
      kind: 'trace-step',
      title: 'Cooldown Rejection Slide',
      subtitle: 'Edge Case · Guard',
      traceId: altTrace.id,
      refId: 'alt-step-1',
      enabled: true,
    },
  ];

  return {
    ...SAMPLE_UNREAL_CL,
    traces: [primaryTrace, altTrace, offDeckTrace],
    presentation: slides,
  };
}

function makeBlocks(count: number): LearningBlock[] {
  return Array.from({ length: count }, (_, idx) => ({
    type: 'callout' as const,
    variant: 'tip' as const,
    title: `Concept Block ${idx + 1}`,
    body: `Detailed body for learning block #${idx + 1}.`,
  }));
}

function makeConceptWithBlocks(count: number): ConceptBreakdown {
  return {
    ...SAMPLE_UNREAL_CL.concepts[0],
    id: `concept-${count}-blocks`,
    title: `Networking Model (${count} blocks)`,
    blocks: makeBlocks(count),
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Wave 2 Presentation Mode Simplification (Improvement #6)', () => {
  it('AC-1: PresenterHeader renders calm 4-action right cluster, opt-in timer, Stage Tools popover, and preserves shortcuts', () => {
    vi.useFakeTimers();
    const doc = makePresentationDoc();
    const onClose = vi.fn();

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

    // Right-hand header cluster has strictly 4 calm controls: Slides, Capture Q, Stage Tools, Exit
    const actionsCluster = document.querySelector<HTMLElement>('[data-presenter-actions="true"]');
    expect(actionsCluster).not.toBeNull();
    const rightButtons = within(actionsCluster!).getAllByRole('button');
    expect(rightButtons).toHaveLength(4);
    expect(within(actionsCluster!).getByRole('button', { name: 'Slides' })).toBeTruthy();
    expect(within(actionsCluster!).getByRole('button', { name: 'Capture Q' })).toBeTruthy();
    expect(within(actionsCluster!).getByRole('button', { name: 'Stage Tools' })).toBeTruthy();
    expect(within(actionsCluster!).getByRole('button', { name: 'Exit' })).toBeTruthy();

    // Capture Q uses calm neutral secondary styling (no loud amber --cc-signal)
    const captureQBtn = within(actionsCluster!).getByRole('button', { name: /Capture Q/i });
    expect(captureQBtn.className).toContain('cc-btn-secondary');
    expect(captureQBtn.innerHTML).not.toContain('--cc-signal');

    // No active-mode status indicators at rest (timer is NOT auto-running and Predict is OFF)
    expect(document.querySelector('[data-stage-indicator="timer"]')).toBeNull();
    expect(document.querySelector('[data-stage-indicator="predict"]')).toBeNull();

    // Timer does NOT auto-tick on open
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    const stageToolsBtn = screen.getByRole('button', { name: 'Stage Tools' });
    expect(stageToolsBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(stageToolsBtn);
    expect(stageToolsBtn.getAttribute('aria-expanded')).toBe('true');

    const toolsPopover = screen.getByRole('region', { name: 'Stage Tools' });
    expect(toolsPopover.querySelector('[data-stage-timer-readout="true"]')?.textContent).toBe(
      '00:00'
    );
    expect(toolsPopover.textContent).toMatch(/~\d+ min target/i);

    // Theme and Presenter Notes toggles exist on Overview slide; code-only Focus Lines/Predict are hidden on non-code slide
    expect(within(toolsPopover).getByRole('button', { name: 'Dark Theme' })).toBeTruthy();
    expect(
      within(toolsPopover).getByRole('button', { name: 'Light / Projector Theme' })
    ).toBeTruthy();
    expect(within(toolsPopover).getByRole('button', { name: /Presenter Notes/i })).toBeTruthy();
    expect(within(toolsPopover).queryByRole('button', { name: /Focus Lines/i })).toBeNull();
    expect(within(toolsPopover).queryByRole('button', { name: /Predict Mode/i })).toBeNull();

    // Start walkthrough timer explicitly inside Stage Tools -> ticks & shows subtle header pill
    const playBtn = within(toolsPopover).getByRole('button', { name: /Start walkthrough timer/i });
    fireEvent.click(playBtn);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(toolsPopover.querySelector('[data-stage-timer-readout="true"]')?.textContent).toBe(
      '00:03'
    );
    const timerPill = document.querySelector('[data-stage-indicator="timer"]');
    expect(timerPill?.textContent).toContain('00:03');

    // Reset timer resets readout back to 00:00
    fireEvent.click(within(toolsPopover).getByRole('button', { name: 'Reset walkthrough timer' }));
    expect(toolsPopover.querySelector('[data-stage-timer-readout="true"]')?.textContent).toBe(
      '00:00'
    );

    // Toggle Presenter Notes inside Stage Tools -> shows privacy reminder note in PresenterNotesDrawer
    fireEvent.click(within(toolsPopover).getByRole('button', { name: /Presenter Notes/i }));
    expect(
      screen.getByText('Visible on screen — hide before sharing if notes are private')
    ).toBeTruthy();

    // Pressing Escape closes Stage Tools popover WITHOUT exiting PresentationMode
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Stage Tools' })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // Advance to trace-step slide via ArrowRight -> Stage Tools now exposes Focus Lines (S) & Predict Mode (V)
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Dash Entry Point');

    fireEvent.click(screen.getByRole('button', { name: 'Stage Tools' }));
    const codeTools = screen.getByRole('region', { name: 'Stage Tools' });
    const focusLinesToggle = within(codeTools).getByRole('button', { name: /Focus Lines/i });
    const predictToggle = within(codeTools).getByRole('button', { name: /Predict Mode/i });
    expect(focusLinesToggle.getAttribute('aria-pressed')).toBe('true');
    expect(predictToggle.getAttribute('aria-pressed')).toBe('false');

    // Enabling Predict Mode via keyboard shortcut 'V' updates toggle & shows subtle Predict pill next to Stage Tools
    const liveRegion = screen.getByTestId('presentation-live-region');
    fireEvent.keyDown(window, { key: 'v' });
    expect(predictToggle.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-stage-indicator="predict"]')?.textContent).toContain(
      'Predict'
    );
    expect(liveRegion.textContent).toMatch(/Predict Mode enabled/i);

    // Toggling Focus Lines via keyboard shortcut 'S' updates toggle & announces Focus Lines
    fireEvent.keyDown(window, { key: 's' });
    expect(focusLinesToggle.getAttribute('aria-pressed')).toBe('false');
    expect(liveRegion.textContent).toMatch(/Focus Lines disabled/i);
  });

  it('AC-1/AC-3: StoryRailPanel uses "Slides" heading, hides omitted trace steps banner for Reviewers, and keeps Author controls clean', () => {
    const doc = makePresentationDoc();
    const slides = doc.presentation!;

    // Reviewer mode: "Slides" heading, zero "Story Rail" jargon, zero "trace steps not in deck" banner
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
          onAddOmittedTraceSteps={vi.fn()}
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
    expect(within(reviewerPanel).getByRole('heading', { name: /Slides \(3\)/i })).toBeTruthy();
    expect(reviewerPanel.textContent).not.toMatch(/Story Rail/i);
    expect(reviewerPanel.textContent).not.toMatch(/trace steps? not in deck/i);

    // Author mode: omitted trace steps banner & one-click Include all are available; Customize toggle pins deck controls cleanly
    const onAddOmitted = vi.fn();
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
    expect(authorPanel.textContent).toMatch(/trace steps? not in deck/i);
    const includeAllBtn = within(authorPanel).getByRole('button', { name: /Include all/i });
    fireEvent.click(includeAllBtn);
    expect(onAddOmitted).toHaveBeenCalledTimes(1);

    // By default in Author mode, per-slide actions stay tucked away (opacity-0 until hover/focus) and Add Slide bar is hidden
    expect(within(authorPanel).queryByLabelText('New slide type')).toBeNull();
    const hiddenActionStrips = authorPanel.querySelectorAll('[data-slide-author-actions="true"]');
    expect(hiddenActionStrips.length).toBe(3);
    expect(hiddenActionStrips[0].className).toContain('opacity-0');

    // Toggling Customize reveals Add Slide bar and pins per-slide action strips cleanly
    const customizeBtn = within(authorPanel).getByRole('button', { name: /Customize/i });
    expect(customizeBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(customizeBtn);
    expect(customizeBtn.getAttribute('aria-pressed')).toBe('true');
    expect(within(authorPanel).getByLabelText('New slide type')).toBeTruthy();
    expect(
      authorPanel.querySelector('[data-slide-author-actions="true"]')?.className
    ).not.toContain('opacity-0');
  });

  it('AC-2: PresenterFooter omits duplicate pinned pill & Laser Spotlight badge, and TraceStepSlide uses Pinned pill & calm inline metadata', () => {
    // 1. PresenterFooter renders clean navigation & shortcuts without duplicate pinned-line badge
    const { unmount } = render(
      <PresenterFooter
        safeIndex={1}
        totalSlides={4}
        isCodeSlide={true}
        changelistId="CL #1042"
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />
    );

    const footerAtRest = screen.getByRole('contentinfo');
    expect(footerAtRest.textContent).not.toMatch(/Laser Spotlight/i);
    expect(footerAtRest.textContent).not.toMatch(/Click any code line/i);
    expect(footerAtRest.textContent).not.toMatch(/Pinned L/i);

    // Shortcuts popover carries the Pin Line & Focus Lines tips (no colliding Laser / Spotlight labels)
    fireEvent.click(within(footerAtRest).getByRole('button', { name: /Shortcuts/i }));
    const shortcutsPopover = screen.getByRole('region', {
      name: 'Presentation keyboard shortcuts',
    });
    expect(shortcutsPopover.textContent).toContain('Pin Line');
    expect(shortcutsPopover.textContent).toContain('Toggle Focus Lines');
    expect(shortcutsPopover.textContent).toContain('Toggle Slides');
    expect(shortcutsPopover.textContent).not.toMatch(/Spotlight|Laser|Story Rail/i);
    unmount();

    // 2. TraceStepSlide uses single Pinned L{n} × button and borderless calm inline metadata
    const trace = SAMPLE_UNREAL_CL.traces[0];
    const step = trace.steps[0];
    const file = SAMPLE_UNREAL_CL.files.find((f) => f.id === step.fileId) ?? SAMPLE_UNREAL_CL.files[0];
    const annotatedDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      assumptions: [
        {
          id: 'risk-open-1',
          statement: 'Guard cooldown wrap-around',
          category: 'state',
          severity: 'high',
          ifViolated: 'Infinite dash',
          guardOrMitigation: 'Clamp timer',
          status: 'flagged',
          anchor: { fileId: file.id, filePath: file.path, startLine: step.startLine },
        },
        {
          id: 'risk-handled-1',
          statement: 'Null check movement owner',
          category: 'lifetime',
          severity: 'medium',
          ifViolated: 'Crash',
          guardOrMitigation: 'Checked in diff',
          status: 'verified',
          anchor: { fileId: file.id, filePath: file.path, startLine: step.startLine },
        },
      ],
      qa: [
        {
          id: 'qa-anchored-1',
          question: 'Why clamp before acceleration?',
          askedBy: 'Reviewer',
          role: 'reviewer',
          status: 'answered',
          answer: 'Keeps predicted velocity deterministic.',
          tags: [],
          anchor: { fileId: file.id, filePath: file.path, startLine: step.startLine, label: 'L1' },
        },
      ],
    };

    const onClearSlidePin = vi.fn();
    const { container } = render(
      <ClarityTooltipProvider>
        <TraceStepSlide
          doc={annotatedDoc}
          trace={trace}
          step={step}
          file={file}
          spotlightEnabled={true}
          laserLine={step.startLine}
          onToggleLaserLine={vi.fn()}
          onClearLaser={onClearSlidePin}
          onJumpToRef={vi.fn()}
          onPeekBranch={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Single clear-pin pill replaces old "Laser L..." / duplicate footer pill wording
    const pinButton = screen.getByRole('button', {
      name: new RegExp(`Pinned L${step.startLine}`, 'i'),
    });
    expect(pinButton.textContent).toContain(`Pinned L${step.startLine} ×`);
    expect(container.textContent).not.toMatch(/Laser L\d+/i);
    fireEvent.click(pinButton);
    expect(onClearSlidePin).toHaveBeenCalledTimes(1);

    // Static code metadata (line range, open risk, handled risk, Q&A) is calm borderless inline text
    const lineRange = container.querySelector<HTMLElement>('[data-slide-line-range="true"]');
    const openMeta = container.querySelector<HTMLElement>('[data-slide-open-risks]');
    const handledMeta = container.querySelector<HTMLElement>('[data-slide-handled-risks]');
    const qaMeta = container.querySelector<HTMLElement>('[data-slide-qa-count]');

    for (const metaEl of [lineRange, openMeta, handledMeta, qaMeta]) {
      expect(metaEl).not.toBeNull();
      expect(metaEl!.className).not.toContain('border');
      expect(metaEl!.className).not.toContain('-soft');
    }
  });

  it('AC-3: Clicking any What-If branch on TraceStepSlide predictably opens BranchPeekModal (no dual-button row)', () => {
    const doc = makePresentationDoc();

    render(
      <ClarityTooltipProvider>
        <PresentationMode
          open={true}
          doc={doc}
          isAuthorMode={false}
          onClose={vi.fn()}
          onUpdateSlides={vi.fn()}
          onCaptureQuestion={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Move to the trace-step slide (slide 2)
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Dash Entry Point');

    // Locate the What-If Branches section and confirm strictly 1 button per branch (2 branches -> 2 buttons total)
    const branchesHeading = screen.getByText('What-If Branches');
    const branchesCard = branchesHeading.parentElement!;
    const branchButtons = within(branchesCard).getAllByRole('button');
    expect(branchButtons).toHaveLength(2);

    // Clicking the OFF-DECK branch opens BranchPeekModal in-place without a Jump button
    fireEvent.click(within(branchesCard).getByRole('button', { name: /Server Desync Recovery/i }));
    const offDeckDialog = screen.getByRole('dialog', {
      name: 'What-If branch preview: Replay Corrected Saved Move',
    });
    expect(within(offDeckDialog).queryByRole('button', { name: /Jump to Slide/i })).toBeNull();
    fireEvent.click(within(offDeckDialog).getByRole('button', { name: 'Close branch preview' }));

    // Clicking the ON-DECK branch ALSO always opens BranchPeekModal in-place instead of silently jumping slides
    fireEvent.click(within(branchesCard).getByRole('button', { name: /Cooldown Active/i }));
    const peekDialog = screen.getByRole('dialog', {
      name: 'What-If branch preview: Reject While Cooldown Active',
    });
    expect(peekDialog).toBeTruthy();
    expect(document.querySelector('h1')?.textContent).toBe('Dash Entry Point');

    // Explicit "Jump to Slide →" inside BranchPeekModal navigates when the presenter chooses to jump
    fireEvent.click(within(peekDialog).getByRole('button', { name: /Jump to Slide/i }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Cooldown Rejection Slide');
  });

  it('AC-4: ChangeMapSlide removes nested sub-pagination, ConceptSlide defaults to All for <=3 blocks, and ReadinessAndQaSlides standardizes Stepped / All', () => {
    // 1. ChangeMapSlide with 9 files, 6 open risks, and 6 handled risks renders everything smoothly without Prev/Next sub-pagination
    const manyFiles: CodeFile[] = Array.from({ length: 9 }, (_, i) => ({
      ...SAMPLE_UNREAL_CL.files[0],
      id: `cm-file-${i + 1}`,
      path: `Source/Module/File${i + 1}.cpp`,
      category: 'core',
      summary: `Summary for file ${i + 1}`,
    }));
    const manyAssumptions: AssumptionItem[] = [
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `open-risk-${i + 1}`,
        statement: `Open risk item #${i + 1}`,
        category: 'state' as const,
        severity: 'high' as const,
        ifViolated: 'Divergence',
        guardOrMitigation: 'Add invariant check',
        status: 'flagged' as const,
      })),
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `handled-risk-${i + 1}`,
        statement: `Handled safeguard #${i + 1}`,
        category: 'concurrency' as const,
        severity: 'medium' as const,
        ifViolated: 'Race',
        guardOrMitigation: 'Locked in diff',
        status: 'verified' as const,
      })),
    ];

    const bigChangeMapDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      files: manyFiles,
      assumptions: manyAssumptions,
    };

    const { unmount: unmountMap } = render(<ChangeMapSlide doc={bigChangeMapDoc} />);

    // Files tab: all 9 files visible at once with zero Prev/Next sub-pagination buttons
    fireEvent.click(screen.getByRole('tab', { name: /Files \(9\)/i }));
    expect(screen.getByText('Summary for file 1')).toBeTruthy();
    expect(screen.getByText('Summary for file 9')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Prev/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Next/i })).toBeNull();

    // Risks tab: all 6 open risks and all 6 handled risks visible at once with zero Prev/Next sub-pagination buttons
    fireEvent.click(screen.getByRole('tab', { name: /Risks \(6 open\)/i }));
    expect(screen.getByText('Open risk item #1')).toBeTruthy();
    expect(screen.getByText('Open risk item #6')).toBeTruthy();
    expect(screen.getByText('Handled safeguard #1')).toBeTruthy();
    expect(screen.getByText('Handled safeguard #6')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Prev/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Next/i })).toBeNull();
    unmountMap();

    // 2. ConceptSlide: <= 2 blocks defaults to clean All vertical view with no pacing toggle; >= 3 blocks aligns with ConceptsView (All Blocks / Step-by-Step)
    const twoBlockConcept = makeConceptWithBlocks(2);
    const threeBlockConcept = makeConceptWithBlocks(3);

    const { rerender: rerenderConcept, unmount: unmountConcept } = render(
      <ConceptSlide concept={twoBlockConcept} doc={SAMPLE_UNREAL_CL} />
    );
    expect(screen.getByText('Detailed body for learning block #1.')).toBeTruthy();
    expect(screen.getByText('Detailed body for learning block #2.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Step-by-Step/i })).toBeNull();

    rerenderConcept(<ConceptSlide concept={threeBlockConcept} doc={SAMPLE_UNREAL_CL} />);
    expect(screen.getByText('Detailed body for learning block #3.')).toBeTruthy();
    const conceptSteppedBtn = screen.getByRole('button', { name: /Step-by-Step/i });
    const conceptAllBtn = screen.getByRole('button', { name: /All Blocks/i });
    expect(conceptAllBtn.getAttribute('aria-pressed')).toBe('true');
    expect(conceptSteppedBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(conceptSteppedBtn);
    expect(conceptSteppedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/Step 1 of 4/i)).toBeTruthy();
    unmountConcept();

    // 3. DecisionsSlide, VerificationSlide, and QaSlide all use consistent Stepped / All labels (never "Focus")
    const multiDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      decisions: [
        ...(SAMPLE_UNREAL_CL.decisions ?? []),
        {
          id: 'dec-extra',
          title: 'Use Bounded Prediction Buffer',
          context: 'Prevent unbounded client replay memory.',
          chosenApproach: 'Fixed ring buffer of 64 moves',
          rationale: 'Predictable memory footprint.',
          alternatives: [],
        },
      ],
      verification: {
        summary: 'Automated verification suite.',
        environment: 'CI',
        cases: Array.from({ length: 6 }, (_, i) => ({
          id: `ver-case-${i + 1}`,
          name: `Verification Check ${i + 1}`,
          kind: 'automated' as const,
          status: 'pass' as const,
          result: 'Passed cleanly.',
        })),
      },
      qa: Array.from({ length: 4 }, (_, i) => ({
        id: `qa-item-${i + 1}`,
        question: `Reviewer question #${i + 1}?`,
        answer: `Answer #${i + 1}.`,
        askedBy: 'Reviewer',
        role: 'reviewer' as const,
        status: 'answered' as const,
        tags: [],
      })),
    };

    // 3. DecisionsSlide, VerificationSlide, and QaSlide default cleanly to All and switch smoothly to Stepped (never "Focus")
    const { rerender: rerenderDec, unmount: unmountDec } = render(<DecisionsSlide doc={multiDoc} />);
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Stepped' }).getAttribute('aria-pressed')).toBe(
      'false'
    );
    expect(screen.getByText('Use Bounded Prediction Buffer')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Focus' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stepped' }));
    expect(screen.getByRole('button', { name: 'Stepped' }).getAttribute('aria-pressed')).toBe(
      'true'
    );
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Focus' })).toBeNull();
    // Switching doc.id resets cleanly back to All default
    rerenderDec(<DecisionsSlide doc={{ ...multiDoc, id: 'multi-doc-2' }} />);
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    unmountDec();

    const { rerender: rerenderVer, unmount: unmountVer } = render(
      <VerificationSlide doc={multiDoc} />
    );
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Stepped' }).getAttribute('aria-pressed')).toBe(
      'false'
    );
    expect(screen.getByText('Verification Check 6')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Focus' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stepped' }));
    expect(screen.getByRole('button', { name: 'Stepped' }).getAttribute('aria-pressed')).toBe(
      'true'
    );
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText(/Beat 1 of 2/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Focus' })).toBeNull();
    rerenderVer(<VerificationSlide doc={{ ...multiDoc, id: 'multi-doc-2' }} />);
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    unmountVer();

    const { rerender: rerenderQa } = render(<QaSlide doc={multiDoc} onCaptureClick={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Stepped' }).getAttribute('aria-pressed')).toBe(
      'false'
    );
    expect(screen.getByText('Reviewer question #4?')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Focus' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stepped' }));
    expect(screen.getByRole('button', { name: 'Stepped' }).getAttribute('aria-pressed')).toBe(
      'true'
    );
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText(/Beat 1\/2/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Focus' })).toBeNull();
    rerenderQa(<QaSlide doc={{ ...multiDoc, id: 'multi-doc-2' }} onCaptureClick={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('AC-1: PresenterHeader standalone renders 4 right controls cleanly with Stage Tools theme toggle callback', () => {
    const onToggleStageTheme = vi.fn();
    const slides = makePresentationDoc().presentation!;

    render(
      <ClarityTooltipProvider>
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
          onToggleStageTheme={onToggleStageTheme}
          onClose={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stage Tools' }));
    const popover = screen.getByRole('region', { name: 'Stage Tools' });
    fireEvent.click(within(popover).getByRole('button', { name: 'Light / Projector Theme' }));
    expect(onToggleStageTheme).toHaveBeenCalledTimes(1);
  });
});
