// @vitest-environment happy-dom
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  AISettings,
  ClarityDocument,
  CodeFile,
  ConceptBreakdown,
  PresentationSlide,
  TraceStep,
} from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import * as aiClient from '@/lib/aiClient';
import { saveReadingDepth } from '@/lib/readingDepth';
import { ScrollControls } from '@/components/ScrollControls';
import { JumpBackBar } from '@/components/shell/JumpBackBar';
import { AIAgentDrawer } from '@/components/AIAgentDrawer';
import { OverviewView } from '@/components/OverviewView';
import { OverviewGlossarySection } from '@/components/overview/OverviewGlossarySection';
import { AssumptionsTab } from '@/components/readiness/AssumptionsTab';
import { BlastRadiusTab } from '@/components/readiness/BlastRadiusTab';
import { DecisionsTab } from '@/components/readiness/DecisionsTab';
import { VerificationTab } from '@/components/readiness/VerificationTab';
import { RevisionsTab } from '@/components/readiness/RevisionsTab';
import { buildFileIndex } from '@/components/readiness/shared';
import { FlowGraphView } from '@/components/FlowGraphView';
import { FLOW_LAYOUT_PREFS_STORAGE_KEY } from '@/components/flow/flowLayoutPrefs';
import { CodeViewport } from '@/components/debugger/CodeViewport';
import { StoryRailPanel } from '@/components/presentation/StoryRailPanel';
import { TraceStepSlide } from '@/components/presentation/TraceStepSlide';
import { PresenterFooter, PresenterHeader } from '@/components/presentation/PresenterChrome';
import { ChangeMapSlide } from '@/components/presentation/DeckSlideViews';
import { VerificationSlide } from '@/components/presentation/ReadinessAndQaSlides';
import { ConceptsView } from '@/components/ConceptsView';
import { VariableTimeline } from '@/components/debugger/VariableTimeline';
import { InspectorPane } from '@/components/debugger/InspectorPane';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { LearningBlockList } from '@/components/LearningBlocks';
import { ConceptSidebarList } from '@/components/concepts/ConceptSidebarList';
import { ConceptDetailPanel } from '@/components/concepts/ConceptDetailPanel';
import { QAView } from '@/components/QAView';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';

const DEFAULT_AI_SETTINGS: AISettings = {
  provider: 'demo',
  model: 'auto',
  baseUrl: '',
  apiKey: '',
};

const ORIGINAL_INNER_WIDTH = window.innerWidth;

function setViewportWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
}

function makeConcept(id: string, overrides: Partial<ConceptBreakdown> = {}): ConceptBreakdown {
  const base = SAMPLE_UNREAL_CL.concepts[0];
  return {
    ...base,
    id,
    title: `Concept ${id}`,
    tldr: `TL;DR summary for ${id}`,
    difficulty: 'foundational',
    relatedFiles: [SAMPLE_UNREAL_CL.files[0].path],
    relatedTraceStepIds: [SAMPLE_UNREAL_CL.traces[0].steps[0].id],
    prerequisites: undefined,
    ...overrides,
  };
}

function makeSlides(count: number): PresentationSlide[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `slide-${idx + 1}`,
    kind: idx === 0 ? 'overview' : 'trace-step',
    title: `Slide Title ${idx + 1}`,
    enabled: true,
  }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setViewportWidth(ORIGINAL_INNER_WIDTH);
  window.localStorage.clear();
  saveReadingDepth('guided');
});

describe('Simplicity, Screen-Space & Adaptive Depth Guarantees', () => {
  it('ScrollControls defaults collapsed on desktop, expands on click, and hides when AI drawer opens', async () => {
    setViewportWidth(1280);

    function ScrollHarness({ aiDrawerOpen }: { aiDrawerOpen: boolean }) {
      const rootRef = useRef<HTMLDivElement | null>(null);
      return (
        <div ref={rootRef}>
          <div
            data-testid="scrollable-pane"
            data-scroll-primary="true"
            data-scroll-label="Overview"
            style={{ overflowY: 'auto' }}
          >
            Long scrollable content
          </div>
          <ScrollControls rootRef={rootRef} activeKey="overview" aiDrawerOpen={aiDrawerOpen} />
        </div>
      );
    }

    const { rerender } = render(<ScrollHarness aiDrawerOpen={false} />);
    const pane = screen.getByTestId('scrollable-pane');
    Object.defineProperty(pane, 'clientWidth', { configurable: true, value: 960 });
    Object.defineProperty(pane, 'clientHeight', { configurable: true, value: 600 });
    Object.defineProperty(pane, 'scrollHeight', { configurable: true, value: 1800 });
    Object.defineProperty(pane, 'scrollTop', { configurable: true, writable: true, value: 0 });

    fireEvent.scroll(pane);

    const expandBtn = await screen.findByRole('button', {
      name: 'Expand scroll controls for Overview',
    });
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Minimize scroll controls' })).toBeNull();

    fireEvent.click(expandBtn);
    const minimizeBtn = screen.getByRole('button', { name: 'Minimize scroll controls' });
    expect(minimizeBtn.getAttribute('aria-expanded')).toBe('true');
    expect(
      screen.getByRole('button', { name: 'Scroll down to next section or hunk' })
    ).toBeTruthy();

    rerender(<ScrollHarness aiDrawerOpen={true} />);
    expect(screen.queryByRole('group', { name: /Scroll controls/i })).toBeNull();
  });

  it('JumpBackBar renders an in-flow non-occluding shrink-0 strip with Back and Clear back history controls', () => {
    const onGoBack = vi.fn();
    const onDismiss = vi.fn();

    const { container, rerender } = render(
      <JumpBackBar
        lastNav={{ tab: 'overview', label: 'Overview' }}
        onGoBack={onGoBack}
        onDismiss={onDismiss}
      />
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toBeTruthy();
    expect(wrapper.className).toContain('shrink-0');
    expect(wrapper.className).not.toContain('h-0');
    expect(wrapper.className).not.toContain('absolute');

    fireEvent.click(screen.getByRole('button', { name: /Back to Overview/i }));
    expect(onGoBack).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Clear back history' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    rerender(<JumpBackBar lastNav={null} onGoBack={onGoBack} onDismiss={onDismiss} />);
    expect(container.firstElementChild).toBeNull();
  });

  it('AIAgentDrawer shows quick actions when empty, collapses them after sending a message, and reveals them via Prompts toggle', async () => {
    vi.spyOn(aiClient, 'streamAICompletion').mockImplementation(async ({ onDelta }) => {
      onDelta('Grounded summary reply.');
      return 'Grounded summary reply.';
    });

    render(
      <AIAgentDrawer
        open={true}
        doc={SAMPLE_UNREAL_CL}
        settings={DEFAULT_AI_SETTINGS}
        bridgeOnline={false}
        bridgeTools={{ p4: false, git: false, gh: false, gemini: false, codex: false, claude: false }}
        isAuthorMode={false}
        onClose={vi.fn()}
        onUpdateSettings={vi.fn()}
        onSaveReplyToQa={vi.fn()}
        onProposeConceptFromText={vi.fn()}
        onScanProposals={vi.fn()}
      />
    );

    // Empty conversation shows quick prompts strip and omits header Prompts toggle
    expect(screen.getByRole('group', { name: 'Quick prompts' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Prompts/i })).toBeNull();

    // Send a quick prompt -> conversation starts and quick actions collapse
    fireEvent.click(screen.getByRole('button', { name: 'Find edge cases' }));

    await waitFor(() => {
      expect(screen.queryByRole('group', { name: 'Quick prompts' })).toBeNull();
    });

    const promptsToggle = screen.getByRole('button', { name: /Prompts/i });
    expect(promptsToggle.getAttribute('aria-expanded')).toBe('false');

    // Toggle Prompts open to reveal quick actions on demand
    fireEvent.click(promptsToggle);
    expect(promptsToggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('group', { name: 'Quick prompts' })).toBeTruthy();
  });

  it('OverviewView omits per-file handled badges and churn bars in guided and skim modes while keeping TODO risks and +A/-D visible', () => {
    const fileA = SAMPLE_UNREAL_CL.files[0];
    const doc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      files: [{ ...fileA, additions: 12, deletions: 4 }],
      changeMap: undefined,
      assumptions: [
        {
          id: 'asm-todo-1',
          statement: 'Guard null pointer before replication',
          category: 'networking',
          severity: 'high',
          ifViolated: 'Crash on client',
          guardOrMitigation: 'Add nullptr check',
          status: 'flagged',
          anchor: { fileId: fileA.id, startLine: 10 },
        },
        {
          id: 'asm-handled-1',
          statement: 'Reset timer on deactivate',
          category: 'state',
          severity: 'medium',
          ifViolated: 'Stale timer',
          guardOrMitigation: 'Cleared in EndPlay',
          status: 'verified',
          anchor: { fileId: fileA.id, startLine: 14 },
        },
      ],
    };

    const renderOverview = () =>
      render(
        <ClarityTooltipProvider>
          <OverviewView
            doc={doc}
            isAuthorMode={false}
            onStartTrace={vi.fn()}
            onOpenConcepts={vi.fn()}
            onOpenFlowGraph={vi.fn()}
            onOpenQa={vi.fn()}
            onOpenAudit={vi.fn()}
            onOpenAi={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

    // Guided mode omits per-file handled badge and churn bar while keeping TODO risk & +12/-4
    saveReadingDepth('guided');
    const { unmount } = renderOverview();
    expect(screen.queryByLabelText('1 safeguard handled')).toBeNull();
    expect(screen.queryByRole('img', { name: '+12 additions, -4 deletions' })).toBeNull();
    expect(screen.getByLabelText('1 open critical risk')).toBeTruthy();
    expect(screen.getByText('+12')).toBeTruthy();
    expect(screen.getByText('-4')).toBeTruthy();
    unmount();

    // Skim mode likewise keeps footprint rows clean with TODO risk & +12/-4
    saveReadingDepth('skim');
    renderOverview();
    expect(screen.queryByLabelText('1 safeguard handled')).toBeNull();
    expect(screen.queryByRole('img', { name: '+12 additions, -4 deletions' })).toBeNull();
    expect(screen.getByLabelText('1 open critical risk')).toBeTruthy();
    expect(screen.getByText('+12')).toBeTruthy();
    expect(screen.getByText('-4')).toBeTruthy();
  });

  it('OverviewGlossarySection hides term chips while collapsed and highlights a term when clicking an expanded quick-jump chip', () => {
    const doc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      glossary: [
        {
          id: 'term-saved-move',
          term: 'FSavedMove',
          definition: 'Buffered client movement input replayed during server correction.',
        },
        {
          id: 'term-cmc',
          term: 'CMC',
          definition: 'CharacterMovementComponent driving networked locomotion.',
        },
      ],
    };

    render(
      <OverviewGlossarySection
        doc={doc}
        isAuthorMode={false}
        readingDepth="guided"
        onOpenConcepts={vi.fn()}
      />
    );

    const glossaryToggle = screen.getByRole('button', { name: /Domain Glossary/i });
    expect(glossaryToggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'FSavedMove' })).toBeNull();
    expect(screen.queryByText(/Buffered client movement input/i)).toBeNull();

    // Expand glossary -> reveals quick-jump term chips and definitions
    fireEvent.click(glossaryToggle);
    expect(glossaryToggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Buffered client movement input/i)).toBeTruthy();

    // Click quick-jump term chip -> highlights target term card
    fireEvent.click(screen.getByRole('button', { name: 'FSavedMove' }));
    const termCard = document.querySelector('[data-glossary-term="term-saved-move"]');
    expect(termCard).toBeTruthy();
    expect(termCard?.className).toContain('ring-2');
  });

  it('AssumptionsTab and BlastRadiusTab collapse Severity Matrix, inline snippets, and Blast Radius graph in skim mode while keeping TODO statements visible', () => {
    saveReadingDepth('skim');

    const targetFile = SAMPLE_UNREAL_CL.files[0];
    const targetLine = targetFile.lines.find((l) => l.change !== 'removed')?.lineNumber ?? 1;
    const doc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      assumptions: [
        {
          id: 'asm-skim-todo',
          statement: 'Clamp dash impulse before ServerMove RPC',
          category: 'networking',
          severity: 'high',
          ifViolated: 'Client desyncs on ramps.',
          guardOrMitigation: 'Clamp velocity magnitude to MaxDashSpeed.',
          status: 'flagged',
          anchor: {
            fileId: targetFile.id,
            startLine: targetLine,
            label: `${targetFile.path}:${targetLine}`,
          },
        },
      ],
    };
    const fileIndex = buildFileIndex(doc.files);

    const { unmount } = render(
      <AssumptionsTab
        doc={doc}
        isAuthorMode={false}
        auditingRisks={false}
        fileIndex={fileIndex}
        onUpdateDoc={vi.fn()}
        onJumpToAnchor={vi.fn()}
      />
    );

    // Severity Matrix starts collapsed in skim mode
    const matrixToggle = screen.getByRole('button', { name: /Severity Matrix/i });
    expect(matrixToggle.getAttribute('aria-expanded')).toBe('false');

    // TODO risk statement remains immediately visible, while inline code snippet is collapsed
    const todoCard = screen.getByTestId('assumption-card-asm-skim-todo');
    expect(within(todoCard).getByText('Clamp dash impulse before ServerMove RPC')).toBeTruthy();
    expect(todoCard.querySelector('[data-snippet-tone]')).toBeNull();
    unmount();

    // BlastRadiusTab collapses graph by default in skim mode
    render(
      <BlastRadiusTab
        doc={doc}
        isAuthorMode={false}
        fileIndex={fileIndex}
        onUpdateDoc={vi.fn()}
        onJumpToFile={vi.fn()}
      />
    );

    const graphToggle = screen.getByRole('button', { name: /Show Graph/i });
    expect(graphToggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('PresentationMode enforces overlay StoryRailPanel, collapsible TraceStepSlide inspector, counter pill for >8 slides, and Shortcuts popover', () => {
    const slides = makeSlides(10);
    const trace = SAMPLE_UNREAL_CL.traces[0];
    const step = trace.steps[0];
    const file = SAMPLE_UNREAL_CL.files.find((f) => f.id === step.fileId) ?? SAMPLE_UNREAL_CL.files[0];

    // 1. Desktop StoryRailPanel uses overlay positioning
    const { unmount: unmountRail } = render(
      <ClarityTooltipProvider>
        <StoryRailPanel
          doc={SAMPLE_UNREAL_CL}
          deckSlides={slides}
          activeSlides={slides}
          currentSlide={slides[0]}
          isAuthorMode={false}
          hasCustomDeck={false}
          mobileOpen={false}
          editingSlideId={null}
          newSlideKind="overview"
          onClose={vi.fn()}
          onResetAutoDeck={vi.fn()}
          onChangeNewSlideKind={vi.fn()}
          onAddSlide={vi.fn()}
          onPatchSlide={vi.fn()}
          onToggleSlideEnabled={vi.fn()}
          onDeleteSlide={vi.fn()}
          onMoveSlide={vi.fn()}
          onSetEditingSlideId={vi.fn()}
          onJumpToSlideId={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    const railAside = screen.getByRole('complementary', { name: 'Slides' });
    expect(railAside.getAttribute('data-story-rail-overlay')).toBe('true');
    unmountRail();

    // 2. TraceStepSlide hides/shows inspector via toggle
    const { unmount: unmountSlide } = render(
      <ClarityTooltipProvider>
        <TraceStepSlide
          doc={SAMPLE_UNREAL_CL}
          trace={trace}
          step={step}
          file={file}
          spotlightEnabled={true}
          laserLine={null}
          onToggleLaserLine={vi.fn()}
          onClearLaser={vi.fn()}
          onJumpToRef={vi.fn()}
          onPeekBranch={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    const hideBtn = screen.getByRole('button', { name: 'Hide step inspector' });
    expect(hideBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('complementary')).toBeTruthy();

    fireEvent.click(hideBtn);
    const showBtn = screen.getByRole('button', { name: 'Show step inspector' });
    expect(showBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('complementary')).toBeNull();

    fireEvent.click(showBtn);
    expect(screen.getByRole('complementary')).toBeTruthy();
    unmountSlide();

    // 3. PresenterHeader uses Slide X / N counter pill when > 8 slides
    const { unmount: unmountHeader } = render(
      <ClarityTooltipProvider>
        <PresenterHeader
          currentSlide={slides[2]}
          activeSlides={slides}
          safeIndex={2}
          isCodeSlide={true}
          spotlightEnabled={true}
          showNotes={false}
          showStoryRail={false}
          onSelectIndex={vi.fn()}
          onToggleSpotlight={vi.fn()}
          onToggleNotes={vi.fn()}
          onOpenQuestionCapture={vi.fn()}
          onToggleStoryRail={vi.fn()}
          onClose={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    const counterPill = screen.getByRole('button', { name: /Slide 3 of 10/i });
    expect(counterPill.getAttribute('data-slide-counter-pill')).toBe('true');
    expect(counterPill.textContent).toContain('Slide');
    expect(counterPill.textContent).toContain('3');
    expect(counterPill.textContent).toContain('10');
    unmountHeader();

    // 4. PresenterFooter reveals keyboard shortcuts via Shortcuts popover
    render(
      <PresenterFooter
        safeIndex={2}
        totalSlides={10}
        isCodeSlide={true}
        changelistId={SAMPLE_UNREAL_CL.vcs.changelistId}
        onPrev={vi.fn()}
        onNext={vi.fn()}
      />
    );
    const shortcutsBtn = screen.getByRole('button', { name: /Shortcuts/i });
    expect(shortcutsBtn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region', { name: 'Presentation keyboard shortcuts' })).toBeNull();

    fireEvent.click(shortcutsBtn);
    expect(shortcutsBtn.getAttribute('aria-expanded')).toBe('true');
    const popover = screen.getByRole('region', { name: 'Presentation keyboard shortcuts' });
    expect(popover.textContent).toContain('Navigate slides');
  });

  it('VariableTimeline renders compact S{n} labels with full Step {n} aria-labels, and InspectorPane collapses What-If Branches in skim mode', () => {
    const steps: TraceStep[] = [
      {
        ...SAMPLE_UNREAL_CL.traces[0].steps[0],
        id: 'vt-step-1',
        phase: 'Validate',
        checkPrompt: undefined,
        watches: [{ name: 'bWantsDash', value: 'true', scope: 'member', changed: true }],
        branches: [
          {
            id: 'br-1',
            label: 'Near-zero input',
            condition: 'Dir.IsNearlyZero()',
            targetTraceId: SAMPLE_UNREAL_CL.traces[0].id,
            targetStepId: 'vt-step-2',
            tone: 'warning',
          },
        ],
      },
      {
        ...SAMPLE_UNREAL_CL.traces[0].steps[0],
        id: 'vt-step-2',
        phase: 'Apply',
        checkPrompt: undefined,
        watches: [{ name: 'bWantsDash', value: 'false', scope: 'member', changed: true }],
      },
    ];

    const { unmount } = render(
      <VariableTimeline steps={steps} safeStepIdx={0} onSelectStep={vi.fn()} />
    );

    const step1Chip = screen.getByRole('button', {
      name: /Step 1 \(Validate\): bWantsDash = true \(mutated\)/i,
    });
    const step2Chip = screen.getByRole('button', {
      name: /Step 2 \(Apply\): bWantsDash = false \(mutated\)/i,
    });
    expect(step1Chip.textContent).toContain('S1');
    expect(step2Chip.textContent).toContain('S2');
    unmount();

    // InspectorPane collapses What-If Branches in skim mode
    saveReadingDepth('skim');
    const activeTrace = { ...SAMPLE_UNREAL_CL.traces[0], steps };
    render(
      <InspectorPane
        docId={SAMPLE_UNREAL_CL.id}
        traces={[activeTrace]}
        concepts={SAMPLE_UNREAL_CL.concepts}
        activeTrace={activeTrace}
        currentStep={steps[0]}
        safeStepIdx={0}
        activeFile={SAMPLE_UNREAL_CL.files[0]}
        fileAssumptions={[]}
        fileQas={[]}
        isAuthorMode={false}
        canUpdateTrace={false}
        showRightRail={true}
        mobilePane="inspector"
        onMarkStepVerified={vi.fn()}
        onEditStep={vi.fn()}
        onAskAboutCode={vi.fn()}
        onJumpToBranch={vi.fn()}
        onFocusLineAndPeekRisk={vi.fn()}
        onFocusLineAndPeekQa={vi.fn()}
        onPeekConcept={vi.fn()}
      />
    );

    const branchesBtn = screen.getByRole('button', { name: /What-If Branches/i });
    expect(branchesBtn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Near-zero input')).toBeNull();
  });

  it('ConceptSidebarList hides difficulty filters for < 4 concepts and omits redundant TL;DR previews; ConceptDetailPanel resets contextOpen on concept switch', () => {
    const threeConcepts = [
      makeConcept('c1', { difficulty: 'foundational' }),
      makeConcept('c2', { difficulty: 'intermediate' }),
      makeConcept('c3', { difficulty: 'deep-dive' }),
    ];
    const fourConcepts = [...threeConcepts, makeConcept('c4', { difficulty: 'foundational' })];

    saveReadingDepth('skim');
    const { rerender, unmount } = render(
      <ConceptSidebarList
        docId="doc-concepts"
        concepts={threeConcepts}
        pendingProposals={[]}
        activeConceptId="c1"
        isAuthorMode={false}
        generatingProposalId={null}
        scanningProposals={false}
        understoodCount={0}
        mobileListOpen={true}
        onToggleMobileList={vi.fn()}
        onCloseMobileList={vi.fn()}
        onSelectConcept={vi.fn()}
        onApproveProposal={vi.fn()}
        onDismissProposal={vi.fn()}
        onProposeMoreConcepts={vi.fn()}
        onAddCustomProposal={vi.fn()}
      />
    );

    // < 4 concepts omits difficulty filter bar, and sidebar cards omit redundant TL;DR preview
    expect(screen.queryByRole('group', { name: 'Filter concepts by difficulty' })).toBeNull();
    expect(screen.getByText('Concept c1')).toBeTruthy();
    expect(screen.queryByText('TL;DR summary for c1')).toBeNull();

    // >= 4 concepts shows difficulty filter bar while keeping sidebar cards free of redundant TL;DRs
    act(() => {
      saveReadingDepth('guided');
    });
    rerender(
      <ConceptSidebarList
        docId="doc-concepts"
        concepts={fourConcepts}
        pendingProposals={[]}
        activeConceptId="c1"
        isAuthorMode={false}
        generatingProposalId={null}
        scanningProposals={false}
        understoodCount={0}
        mobileListOpen={true}
        onToggleMobileList={vi.fn()}
        onCloseMobileList={vi.fn()}
        onSelectConcept={vi.fn()}
        onApproveProposal={vi.fn()}
        onDismissProposal={vi.fn()}
        onProposeMoreConcepts={vi.fn()}
        onAddCustomProposal={vi.fn()}
      />
    );
    expect(screen.getByRole('group', { name: 'Filter concepts by difficulty' })).toBeTruthy();
    expect(screen.getByText('Concept c1')).toBeTruthy();
    expect(screen.queryByText('TL;DR summary for c1')).toBeNull();
    unmount();

    // ConceptDetailPanel resets contextOpen when concept.id changes
    const relatedFiles: CodeFile[] = [SAMPLE_UNREAL_CL.files[0]];
    const { rerender: rerenderDetail } = render(
      <ConceptDetailPanel
        doc={SAMPLE_UNREAL_CL}
        concept={threeConcepts[0]}
        allConcepts={threeConcepts}
        allFiles={SAMPLE_UNREAL_CL.files}
        allTraces={SAMPLE_UNREAL_CL.traces}
        isAuthorMode={false}
        editing={false}
        isUnderstood={false}
        canUpdate={false}
        canDelete={false}
        relatedCodeFiles={relatedFiles}
        peekFileId={null}
        peekFile={null}
        peekStepId={null}
        peekStep={null}
        onToggleEditing={vi.fn()}
        onPatchConcept={vi.fn()}
        onRequestDeleteConcept={vi.fn()}
        onTogglePeekFile={vi.fn()}
        onClosePeekFile={vi.fn()}
        onTogglePeekStep={vi.fn()}
        onClosePeekStep={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onAskAboutConcept={vi.fn()}
      />
    );

    const contextToggle = screen.getByRole('button', { name: /Connected Context/i });
    expect(contextToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(contextToggle);
    expect(contextToggle.getAttribute('aria-expanded')).toBe('true');

    rerenderDetail(
      <ConceptDetailPanel
        doc={SAMPLE_UNREAL_CL}
        concept={threeConcepts[1]}
        allConcepts={threeConcepts}
        allFiles={SAMPLE_UNREAL_CL.files}
        allTraces={SAMPLE_UNREAL_CL.traces}
        isAuthorMode={false}
        editing={false}
        isUnderstood={false}
        canUpdate={false}
        canDelete={false}
        relatedCodeFiles={relatedFiles}
        peekFileId={null}
        peekFile={null}
        peekStepId={null}
        peekStep={null}
        onToggleEditing={vi.fn()}
        onPatchConcept={vi.fn()}
        onRequestDeleteConcept={vi.fn()}
        onTogglePeekFile={vi.fn()}
        onClosePeekFile={vi.fn()}
        onTogglePeekStep={vi.fn()}
        onClosePeekStep={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onAskAboutConcept={vi.fn()}
      />
    );

    expect(
      screen.getByRole('button', { name: /Connected Context/i }).getAttribute('aria-expanded')
    ).toBe('false');
  });

  it('QAView defaults compactView and collapsed snippets in skim mode and folds/unfolds by clicking the question heading row', () => {
    saveReadingDepth('skim');

    const targetFile = SAMPLE_UNREAL_CL.files[0];
    const targetLine = targetFile.lines.find((l) => l.change !== 'removed')?.lineNumber ?? 1;
    const doc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      qa: [
        {
          id: 'qa-skim-1',
          question: 'Why normalize the dash vector before clamping?',
          answer: 'Avoids diagonal speed amplification across client and server.',
          askedBy: 'Reviewer',
          role: 'reviewer',
          status: 'answered',
          tags: ['netcode'],
          anchor: {
            fileId: targetFile.id,
            startLine: targetLine,
            label: `Movement.cpp:${targetLine}`,
          },
        },
      ],
    };

    const onJumpToAnchor = vi.fn();

    render(
      <ClarityTooltipProvider>
        <QAView
          doc={doc}
          highlightedQaId={null}
          pendingAnchor={null}
          isAuthorMode={false}
          answeringQaId={null}
          onClearPendingAnchor={vi.fn()}
          onAddQa={vi.fn()}
          onUpdateQa={vi.fn()}
          onDeleteQa={vi.fn()}
          onAskAiToAnswer={vi.fn()}
          onTogglePin={vi.fn()}
          onJumpToAnchor={onJumpToAnchor}
        />
      </ClarityTooltipProvider>
    );

    // Skim mode starts folded (compactView) with answer and inline code snippet hidden
    const questionRowBtn = screen.getByRole('button', {
      name: 'Why normalize the dash vector before clamping?',
    });
    expect(questionRowBtn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/Avoids diagonal speed amplification/i)).toBeNull();

    // Clicking the anchor chip always jumps directly to code (1-click consistency in skim & guided)
    const anchorBtn = screen.getByRole('button', { name: `Movement.cpp:${targetLine}` });
    fireEvent.click(anchorBtn);
    expect(onJumpToAnchor).toHaveBeenCalledTimes(1);

    // Clicking the question heading row unfolds the thread (snippet stays collapsed until Preview toggled in skim)
    fireEvent.click(questionRowBtn);
    expect(questionRowBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Avoids diagonal speed amplification/i)).toBeTruthy();

    // Adjacent Preview button toggles the inline snippet cleanly
    const previewBtn = screen.getByRole('button', { name: /^Preview$/i });
    expect(previewBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(previewBtn);
    expect(screen.getByRole('button', { name: /^Hide preview$/i }).getAttribute('aria-expanded')).toBe(
      'true'
    );
    expect(screen.getByRole('button', { name: /Expand context/i })).toBeTruthy();

    // Clicking the question heading row again folds the thread cleanly
    fireEvent.click(questionRowBtn);
    expect(questionRowBtn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/Avoids diagonal speed amplification/i)).toBeNull();
  });

  it('DecisionsTab, VerificationTab, and LearningBlockList adapt cleanly in Expert Skim mode', () => {
    saveReadingDepth('skim');

    // DecisionsTab: all ADRs (including ADR-01) default collapsed in skim
    const { unmount: unmountDecisions } = render(
      <DecisionsTab
        doc={SAMPLE_UNREAL_CL}
        isAuthorMode={false}
        onUpdateDoc={vi.fn()}
      />
    );
    const firstDecision = SAMPLE_UNREAL_CL.decisions?.[0];
    expect(firstDecision).toBeTruthy();
    const adrToggle = screen.getByRole('button', { name: new RegExp(firstDecision!.title, 'i') });
    expect(adrToggle.getAttribute('aria-expanded')).toBe('false');
    unmountDecisions();

    // VerificationTab: passing cases fold details in skim while failed cases stay expanded
    const verifDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      verification: {
        environment: 'UE 5.4 Linux',
        cases: [
          {
            id: 'v-pass',
            name: 'Dash cooldown unit test',
            kind: 'automated',
            status: 'pass',
            commandOrSetup: 'run-dash-unit-tests --strict',
            result: 'All assertions green',
          },
          {
            id: 'v-fail',
            name: 'High-latency rewind test',
            kind: 'automated',
            status: 'fail',
            commandOrSetup: 'run-rewind-latency-suite',
            result: 'Diverges above 250ms RTT',
          },
        ],
      },
    };
    const { unmount: unmountVerif } = render(
      <VerificationTab
        doc={verifDoc}
        isAuthorMode={false}
        passCount={1}
        failCount={1}
        pendingVerCount={0}
        onUpdateDoc={vi.fn()}
      />
    );
    expect(screen.queryByText('run-dash-unit-tests --strict')).toBeNull();
    expect(screen.getByText('run-rewind-latency-suite')).toBeTruthy();
    const detailsBtn = screen.getByRole('button', { name: /Details/i });
    expect(detailsBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(detailsBtn);
    expect(screen.getByText('run-dash-unit-tests --strict')).toBeTruthy();
    unmountVerif();

    // LearningBlockList: in skim mode with >= 4 blocks where indices 0 & 1 are mental-model,
    // the 2 non-mental-model blocks stay expanded (never collapsing all blocks) and 3rd+ fold
    render(
      <LearningBlockList
        scopeKey="skim-blocks"
        readingDepth="skim"
        collapsible
        blocks={[
          {
            type: 'mental-model',
            title: 'Analogy 1',
            analogy: 'Think of a ledger',
            explanation: 'Records every predicted move.',
            keyInsight: 'Prevents drift',
          },
          {
            type: 'mental-model',
            title: 'Analogy 2',
            analogy: 'Think of a ring buffer',
            explanation: 'Reuses fixed slots each frame.',
            keyInsight: 'Bounds memory',
          },
          { type: 'callout', variant: 'tip', title: 'Primary 1', body: 'Body 1' },
          { type: 'callout', variant: 'tip', title: 'Primary 2', body: 'Body 2' },
          { type: 'callout', variant: 'warning', title: 'Secondary 3', body: 'Body 3' },
        ]}
      />
    );
    expect(screen.queryByText('Think of a ledger')).toBeNull();
    expect(screen.getByText('Body 1')).toBeTruthy();
    expect(screen.getByText('Body 2')).toBeTruthy();
    expect(screen.queryByText('Body 3')).toBeNull();
    expect(screen.queryByText(/Skim · collapsed/i)).toBeNull();

    const expandAllBtn = screen.getByRole('button', { name: /Expand all \(3 hidden\)/i });
    fireEvent.click(expandAllBtn);
    expect(screen.getByText('Think of a ledger')).toBeTruthy();
    expect(screen.getByText('Body 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Collapse extra/i })).toBeTruthy();
  });

  it('FlowGraphView preserves 32% skim dock default across dock toggles and renders compact inspector watch density', () => {
    window.localStorage.removeItem(FLOW_LAYOUT_PREFS_STORAGE_KEY);
    saveReadingDepth('skim');
    setViewportWidth(1280);

    const { unmount } = render(
      <ClarityTooltipProvider>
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

    const inspectorAside = document.querySelector('aside[data-reading-depth="skim"]');
    expect(inspectorAside).toBeTruthy();
    expect(document.querySelector('[data-watch-density="compact"]')).toBeTruthy();

    // Switching dock side (bottom -> right -> bottom) without resizing height must NOT persist a hardcoded bottomHeightPct
    fireEvent.click(screen.getByRole('button', { name: /Dock inspector on right/i }));
    fireEvent.click(screen.getByRole('button', { name: /Dock inspector at bottom/i }));
    const savedRaw = window.localStorage.getItem(FLOW_LAYOUT_PREFS_STORAGE_KEY);
    expect(savedRaw).toBeTruthy();
    const saved = JSON.parse(savedRaw!) as Record<string, unknown>;
    expect(saved.bottomHeightPct).toBeUndefined();
    unmount();
  });

  it('RevisionsTab announces open critical risks accurately and keeps File & Concept checklists collapsed by default', () => {
    const riskDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      assumptions: [
        {
          id: 'open-crit-1',
          statement: 'Client dash flag must be validated server-side',
          category: 'security',
          severity: 'high',
          status: 'flagged',
          ifViolated: 'Speed hack exploit',
          guardOrMitigation: 'Clamp velocity on server',
        },
      ],
    };

    render(
      <ClarityTooltipProvider>
        <RevisionsTab
          doc={riskDoc}
          isAuthorMode={false}
          reviewSession={{
            checkedFileIds: [],
            needsFollowUpFileIds: [],
            checkedConceptIds: [],
            verdict: 'comment',
            exportFormat: 'github',
            reviewerNotes: '',
          }}
          fileIndex={buildFileIndex(riskDoc.files)}
          qaMap={new Map(riskDoc.qa.map((q) => [q.id, q]))}
          openQaCount={riskDoc.qa.filter((q) => q.status === 'unanswered').length}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToFile={vi.fn()}
          onSelectSubtab={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const riskGate = screen.getByRole('button', { name: /Open Critical Risks/i });
    const gateLabel = riskGate.getAttribute('aria-label') ?? '';
    expect(gateLabel).toMatch(/^Open Critical Risks/i);
    expect(gateLabel).toMatch(/not cleared/i);

    const checklistsToggle = screen.getByRole('button', { name: /Edit File & Concept Checklists/i });
    expect(checklistsToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(checklistsToggle);
    expect(checklistsToggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('CodeViewportToolbar Hunks & Symbols popover supports ArrowDown open, Home/End navigation, and Tab dismissal', async () => {
    const multiHunkFile: CodeFile = {
      id: 'f-multi-hunk',
      path: 'Source/MultiHunk.cpp',
      language: 'cpp',
      category: 'core',
      additions: 2,
      deletions: 0,
      summary: 'Two separate hunks',
      lines: [
        ...Array.from({ length: 12 }, (_, idx) => ({
          lineNumber: idx + 1,
          text: idx === 1 ? 'void alpha() { int x = 1; }' : `// line ${idx + 1}`,
          change: (idx === 1 ? 'added' : 'context') as 'added' | 'context',
        })),
        ...Array.from({ length: 12 }, (_, idx) => ({
          lineNumber: idx + 13,
          text: idx === 10 ? 'void beta() { int y = 2; }' : `// line ${idx + 13}`,
          change: (idx === 10 ? 'added' : 'context') as 'added' | 'context',
        })),
      ],
    };
    const multiDoc: ClarityDocument = { ...SAMPLE_UNREAL_CL, files: [multiHunkFile] };

    render(
      <ClarityTooltipProvider>
        <CodeViewport
          doc={multiDoc}
          activeFile={multiHunkFile}
          currentStep={null}
          safeStepIdx={0}
          manualFileId={null}
          focusedLine={null}
          diffMode="full"
          wrapLines={false}
          spotlightEnabled={false}
          hideDebuggerControls
          mobilePane="code"
          activeFileReviewed={false}
          canToggleFileReviewed={false}
          selectedLineNumber={null}
          inlineAnnotationMap={new Map()}
          risksByLine={new Map()}
          qasByLine={new Map()}
          searchOpen={false}
          searchQuery=""
          searchInputRef={{ current: null }}
          onJumpToActiveStep={vi.fn()}
          onSetDiffMode={vi.fn()}
          onToggleWrapLines={vi.fn()}
          onToggleSpotlight={vi.fn()}
          onSelectMobilePane={vi.fn()}
          onSetSearchOpen={vi.fn()}
          onSetSearchQuery={vi.fn()}
          onSelectLine={vi.fn()}
          onPeekRisk={vi.fn()}
          onPeekQa={vi.fn()}
          onOpenInlineQa={vi.fn()}
          onAskAboutCode={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const trigger = document.querySelector('[data-hunk-counter="true"]') as HTMLButtonElement;
    expect(trigger).toBeTruthy();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });

    const popover = screen.getByTestId('hunk-jump-popover');
    const items = within(popover).getAllByRole('button');
    expect(items.length).toBe(2);

    await waitFor(() => {
      expect(document.activeElement).toBe(items[0]);
    });

    fireEvent.keyDown(popover, { key: 'End' });
    expect(document.activeElement).toBe(items[1]);

    fireEvent.keyDown(popover, { key: 'Home' });
    expect(document.activeElement).toBe(items[0]);

    fireEvent.keyDown(popover, { key: 'Tab' });
    expect(screen.queryByTestId('hunk-jump-popover')).toBeNull();
  });

  it('ChangeMapSlide enforces WAI-ARIA APG roving tabIndex and arrow-key navigation', () => {
    render(<ChangeMapSlide doc={SAMPLE_UNREAL_CL} />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.length).toBe(3);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].getAttribute('tabindex')).toBe('0');
    expect(tabs[1].getAttribute('tabindex')).toBe('-1');

    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('tabindex')).toBe('0');
    expect(tabs[0].getAttribute('tabindex')).toBe('-1');

    fireEvent.keyDown(tabs[1], { key: 'End' });
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    expect(tabs[2].getAttribute('tabindex')).toBe('0');
  });

  it('OverviewView caps Needs Attention Before Merge at 4 items and DiffBrowserView collapses left rail on <1280px resize', () => {
    const manyRisksDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      assumptions: Array.from({ length: 6 }, (_, i) => ({
        id: `risk-cap-${i + 1}`,
        statement: `Critical invariant #${i + 1}`,
        category: 'concurrency' as const,
        severity: 'high' as const,
        status: 'flagged' as const,
        ifViolated: 'State corruption',
        guardOrMitigation: 'Add guard',
      })),
    };
    const { unmount } = render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={manyRisksDoc}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={vi.fn()}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(screen.getByText('Critical invariant #1')).toBeTruthy();
    expect(screen.getByText('Critical invariant #4')).toBeTruthy();
    expect(screen.queryByText('Critical invariant #5')).toBeNull();
    const showAllBtn = screen.getByRole('button', { name: /Show all 7 \(\+3 more\)/i });
    expect(showAllBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(showAllBtn);
    expect(screen.getByText('Critical invariant #6')).toBeTruthy();
    unmount();

    // DiffBrowserView: shrinking desktop window from 1440px below 1280px collapses left rail while right rail is open
    setViewportWidth(1440);
    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={SAMPLE_UNREAL_CL}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    const leftRailBtn = screen.getByRole('button', { name: /Hide Files rail/i });
    expect(leftRailBtn.getAttribute('aria-pressed')).toBe('true');

    act(() => {
      setViewportWidth(1100);
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.getByRole('button', { name: /Show Files rail/i }).getAttribute('aria-pressed')).toBe(
      'false'
    );
  });

  it('ConceptsView supports collapsible desktop sidebar and LearningBlockList preserves activeBeat across readingDepth toggle', () => {
    saveReadingDepth('guided');
    const { unmount } = render(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={SAMPLE_UNREAL_CL}
          selectedConceptId={SAMPLE_UNREAL_CL.concepts[0].id}
          isAuthorMode={false}
          generatingProposalId={null}
          onSelectConcept={vi.fn()}
          onApproveProposal={vi.fn()}
          onDismissProposal={vi.fn()}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={vi.fn()}
          onUpdateConcept={vi.fn()}
          onDeleteConcept={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onOpenFileInDiff={vi.fn()}
          onOpenFileInDebugger={vi.fn()}
          onOpenQa={vi.fn()}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const toggleSidebarBtn = screen.getByRole('button', { name: /Hide concepts sidebar/i });
    expect(toggleSidebarBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggleSidebarBtn);
    expect(
      screen.getByRole('button', { name: /Show concepts sidebar/i }).getAttribute('aria-pressed')
    ).toBe('false');
    unmount();

    const blocks = [
      { type: 'callout' as const, variant: 'tip' as const, title: 'Beat One', body: 'First beat body' },
      { type: 'callout' as const, variant: 'warning' as const, title: 'Beat Two', body: 'Second beat body' },
    ];
    const { rerender } = render(
      <LearningBlockList scopeKey="beat-preserve" viewMode="stepped" readingDepth="guided" blocks={blocks} />
    );
    expect(screen.getByText('First beat body')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /Next/i })[0]);
    expect(screen.getByText('Second beat body')).toBeTruthy();

    rerender(
      <LearningBlockList scopeKey="beat-preserve" viewMode="stepped" readingDepth="skim" blocks={blocks} />
    );
    expect(screen.getByText('Second beat body')).toBeTruthy();
  });

  it('VerificationSlide paginates >4 verification cases into beats and uses current Audit & Review copy when empty', () => {
    const emptyDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      verification: undefined,
    };
    const { unmount: unmountReviewer } = render(<VerificationSlide doc={emptyDoc} />);
    expect(screen.getByText(/No verification checks were included in this briefing/i)).toBeTruthy();
    unmountReviewer();

    const { unmount } = render(<VerificationSlide doc={emptyDoc} isAuthorMode={true} />);
    expect(screen.getByText(/Audit & Review/i)).toBeTruthy();
    expect(screen.queryByText(/Review Readiness/i)).toBeNull();
    unmount();

    const bigVerifDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      verification: {
        environment: 'CI',
        cases: Array.from({ length: 6 }, (_, i) => ({
          id: `vc-${i + 1}`,
          name: `Check Case #${i + 1}`,
          kind: 'automated' as const,
          status: i === 5 ? ('fail' as const) : ('pass' as const),
          result: i === 5 ? 'Failed assertion' : 'Passed',
        })),
      },
    };
    render(<VerificationSlide doc={bigVerifDoc} />);
    // Defaults cleanly to All; switching to Stepped prioritizes the failed case into Beat 1
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Stepped' }));
    expect(screen.getByText('Check Case #6')).toBeTruthy();
    expect(screen.getByText(/Beat 1 of 2/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByText(/Beat 2 of 2/i)).toBeTruthy();
  });
});
