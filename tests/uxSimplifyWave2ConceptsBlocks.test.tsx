// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type {
  ClarityDocument,
  ConceptBreakdown,
  ConceptProposal,
  LearningBlock,
} from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { saveReadingDepth } from '@/lib/readingDepth';
import {
  buildRecallKey,
  clearDocRecallMap,
  loadDocRecallMap,
  saveDocRecallEntry,
  type DocRecallSummary,
} from '@/lib/recallStore';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { ConceptsView, type ConceptsViewProps } from '@/components/ConceptsView';
import { ConceptSidebarList } from '@/components/concepts/ConceptSidebarList';
import { ConceptConfirmationGate } from '@/components/concepts/ConceptConfirmationGate';
import { LearningBlockList } from '@/components/LearningBlocks';
import { CalloutCard } from '@/components/learning/ImageAndCalloutCards';

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  window.dispatchEvent(new Event('resize'));
}

function makeCalloutBlock(title: string, body: string, variant: 'tip' | 'warning' | 'check' = 'tip'): LearningBlock {
  return {
    type: 'callout',
    variant,
    title,
    body,
    ...(variant === 'check' ? { answer: `Expected answer for ${title}` } : {}),
  };
}

function makeConcept(
  id: string,
  overrides: Partial<ConceptBreakdown> = {}
): ConceptBreakdown {
  return {
    id,
    title: `Concept ${id}`,
    category: 'Networking',
    difficulty: 'intermediate',
    estimatedMinutes: 3,
    tldr: `Unique TLDR summary for ${id}`,
    whyItMattersHere: `Explains why ${id} matters in this change.`,
    relatedFiles: [SAMPLE_UNREAL_CL.files[0].path],
    relatedTraceStepIds: [SAMPLE_UNREAL_CL.traces[0].steps[0].id],
    blocks: [makeCalloutBlock('Primary Note', 'Primary body text')],
    ...overrides,
  };
}

function makeDoc(concepts: ConceptBreakdown[], overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    ...SAMPLE_UNREAL_CL,
    id: 'doc-wave2-concepts-blocks',
    concepts,
    conceptProposals: [],
    ...overrides,
  };
}

function renderConceptsView(props: Partial<ConceptsViewProps> & { doc: ClarityDocument }) {
  const handlers = {
    onSelectConcept: vi.fn(),
    onApproveProposal: vi.fn(),
    onDismissProposal: vi.fn(),
    onProposeMoreConcepts: vi.fn(),
    onAddCustomProposal: vi.fn(),
    onUpdateConcept: vi.fn(),
    onDeleteConcept: vi.fn(),
    onJumpToTraceStep: vi.fn(),
    onOpenFileInDiff: vi.fn(),
    onOpenFileInDebugger: vi.fn(),
    onSwitchTab: vi.fn(),
    onAskAboutConcept: vi.fn(),
  };

  const utils = render(
    <ClarityTooltipProvider>
      <ConceptsView
        selectedConceptId={props.doc.concepts[0]?.id ?? null}
        isAuthorMode={false}
        generatingProposalId={null}
        {...handlers}
        {...props}
      />
    </ClarityTooltipProvider>
  );

  return { ...utils, ...handlers };
}

beforeEach(() => {
  setViewportWidth(1280);
  saveReadingDepth('guided');
  clearDocRecallMap('doc-wave2-concepts-blocks');
  clearDocRecallMap('doc-mcq-callout');
  clearDocRecallMap('doc-freetext-callout');
});

afterEach(() => {
  cleanup();
  saveReadingDepth('guided');
});

describe('Wave 2 — ConceptsView detail chrome, pacing threshold & Edit Concept simplification', () => {
  it('hides All Blocks | Step-by-Step switcher on 1-block and 2-block concepts and shows it on >= 3-block concepts', () => {
    const oneBlock = makeConcept('c-one', {
      title: 'One-Block Topic',
      blocks: [makeCalloutBlock('Only Block', 'Only block body')],
    });
    const twoBlock = makeConcept('c-two', {
      title: 'Two-Block Topic',
      blocks: [
        makeCalloutBlock('Block A', 'Body A'),
        makeCalloutBlock('Block B', 'Body B'),
      ],
    });
    const threeBlock = makeConcept('c-three', {
      title: 'Three-Block Topic',
      blocks: [
        makeCalloutBlock('Step One', 'Body 1'),
        makeCalloutBlock('Step Two', 'Body 2'),
        makeCalloutBlock('Step Three', 'Body 3'),
      ],
    });

    const doc = makeDoc([oneBlock, twoBlock, threeBlock]);
    const { rerender } = renderConceptsView({ doc, selectedConceptId: 'c-one' });

    expect(screen.queryByRole('group', { name: 'Concept pacing mode' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Step-by-Step/i })).toBeNull();

    rerender(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={doc}
          selectedConceptId="c-two"
          isAuthorMode={false}
          generatingProposalId={null}
          onSelectConcept={vi.fn()}
          onApproveProposal={vi.fn()}
          onDismissProposal={vi.fn()}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.queryByRole('group', { name: 'Concept pacing mode' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Step-by-Step/i })).toBeNull();

    rerender(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={doc}
          selectedConceptId="c-three"
          isAuthorMode={false}
          generatingProposalId={null}
          onSelectConcept={vi.fn()}
          onApproveProposal={vi.fn()}
          onDismissProposal={vi.fn()}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const pacingGroup = screen.getByRole('group', { name: 'Concept pacing mode' });
    expect(within(pacingGroup).getByRole('button', { name: /All Blocks/i })).toBeTruthy();
    expect(within(pacingGroup).getByRole('button', { name: /Step-by-Step/i })).toBeTruthy();

    // Switching to Step-by-Step on a 3-block concept then navigating back to a 2-block concept
    // restores all blocks so the user is never stuck in stepped mode without a switcher
    fireEvent.click(within(pacingGroup).getByRole('button', { name: /Step-by-Step/i }));
    expect(screen.queryByText('Body 2')).toBeNull();

    rerender(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={doc}
          selectedConceptId="c-two"
          isAuthorMode={false}
          generatingProposalId={null}
          onSelectConcept={vi.fn()}
          onApproveProposal={vi.fn()}
          onDismissProposal={vi.fn()}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.getByText('Body A')).toBeTruthy();
    expect(screen.getByText('Body B')).toBeTruthy();
  });

  it('anchors Hide/Show Sidebar outside the concept metadata row, uses calm inline Why This Matters copy, and simplifies Edit Concept controls', () => {
    const conceptA = makeConcept('c-a', {
      title: 'Rollback Queue',
      difficulty: 'deep-dive',
      prerequisites: ['c-b'],
      relatedFiles: [SAMPLE_UNREAL_CL.files[0].path],
      relatedTraceStepIds: [SAMPLE_UNREAL_CL.traces[0].steps[0].id],
    });
    const conceptB = makeConcept('c-b', {
      title: 'Client Prediction Basics',
      difficulty: 'foundational',
      relatedFiles: [],
      relatedTraceStepIds: [],
    });
    const doc = makeDoc([conceptA, conceptB]);

    renderConceptsView({ doc, selectedConceptId: 'c-a', isAuthorMode: true });

    // Hide Sidebar lives inside the sidebar itself, NOT inside the concept details header
    const sidebar = screen.getByRole('complementary', { name: 'Concept library' });
    const detailsRegion = screen.getByRole('region', { name: 'Concept details' });
    const hideBtn = within(sidebar).getByRole('button', { name: /Hide concepts sidebar/i });
    expect(hideBtn).toBeTruthy();
    expect(within(detailsRegion).queryByRole('button', { name: /Hide concepts sidebar/i })).toBeNull();

    // Toggling Hide Sidebar collapses sidebar and exposes edge Show Sidebar button outside Concept details
    fireEvent.click(hideBtn);
    const showBtn = screen.getByRole('button', { name: /Show concepts sidebar/i });
    expect(showBtn.getAttribute('aria-pressed')).toBe('false');
    expect(within(detailsRegion).queryByRole('button', { name: /Show concepts sidebar/i })).toBeNull();

    // Why This Matters uses "this change" (never "this CL") and calm inline prose without a bordered box in Guided mode
    const whyHeading = within(detailsRegion).getByRole('heading', {
      level: 2,
      name: 'Why This Matters in This Change',
    });
    expect(whyHeading.parentElement?.className).not.toContain('border');
    expect(screen.queryByText(/Why This Matters in This CL/i)).toBeNull();

    // Edit Concept capitalizes difficulty option labels and collapses linked context pill grids in <details>
    fireEvent.click(within(detailsRegion).getByRole('button', { name: /Edit Concept/i }));
    const difficultySelect = screen.getByLabelText('Concept difficulty') as HTMLSelectElement;
    const optionTexts = Array.from(difficultySelect.options).map((o) => o.textContent);
    expect(optionTexts).toEqual(['Foundational', 'Intermediate', 'Deep-Dive']);

    const linkedSummary = screen.getByText('Linked Context (3)');
    const linkedDetails = linkedSummary.closest('details');
    expect(linkedDetails).toBeTruthy();
    expect(linkedDetails!.open).toBe(false);
  });
});

describe('Wave 2 — ConceptSidebarList scoping, badges & ConceptConfirmationGate labels', () => {
  it('omits cross-tab Trace and Q&A items, renders Title Case difficulty without tldr preview, and separates Outdated vs Review Quiz badges', () => {
    const outdatedConcept = makeConcept('c-outdated', {
      title: 'Stale Packet Layout',
      difficulty: 'deep-dive',
      tldr: 'Hidden preview text should not appear on sidebar cards',
      needsRecheck: true,
      recheckReason: 'Header struct changed in rev 3.',
    });
    const reviewQuizConcept = makeConcept('c-quiz', {
      title: 'Bit Packing Invariant',
      difficulty: 'foundational',
      tldr: 'Another hidden preview text for quiz concept',
      blocks: [makeCalloutBlock('Quiz Check 1', 'What fails without the guard?', 'check')],
    });
    const passedQuizConcept = makeConcept('c-passed', {
      title: 'Ack Window Bounds',
      difficulty: 'intermediate',
      blocks: [makeCalloutBlock('Passed Quiz', 'Check ack window', 'check')],
    });

    const recallSummary: DocRecallSummary = {
      total: 4,
      gotIt: 1,
      needsReview: 3,
      unanswered: 0,
      items: [
        {
          id: 'c-quiz:quiz-check-1',
          label: 'Quiz Check 1',
          kind: 'concept',
          targetId: 'c-quiz',
          selfGrade: 'review',
        },
        {
          id: 'c-passed:passed-quiz',
          label: 'Passed Quiz',
          kind: 'concept',
          targetId: 'c-passed',
          selfGrade: 'got-it',
        },
        {
          id: 'trace-step:t1:s1',
          label: 'Cross-tab Trace Step Check',
          kind: 'trace-step',
          targetId: 's1',
          selfGrade: 'review',
        },
        {
          id: 'qa-1:check',
          label: 'Cross-tab QA Check',
          kind: 'qa',
          targetId: 'qa-1',
          selfGrade: 'review',
        },
      ],
    };

    const onSelectReviewQuiz = vi.fn();

    render(
      <ClarityTooltipProvider>
        <ConceptSidebarList
          docId="doc-sidebar-test"
          concepts={[outdatedConcept, reviewQuizConcept, passedQuizConcept]}
          pendingProposals={[]}
          activeConceptId="c-outdated"
          isAuthorMode={false}
          generatingProposalId={null}
          scanningProposals={false}
          understoodCount={0}
          recallSummary={recallSummary}
          showSidebar={true}
          mobileListOpen={false}
          onToggleMobileList={vi.fn()}
          onCloseMobileList={vi.fn()}
          onSelectConcept={vi.fn()}
          onSelectReviewQuiz={onSelectReviewQuiz}
          onApproveProposal={vi.fn()}
          onDismissProposal={vi.fn()}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const sidebar = screen.getByRole('complementary', { name: 'Concept library' });

    // Study queue is strictly scoped to Concepts (omits Trace and Q&A items and counts only 1)
    const queue = within(sidebar).getByRole('region', { name: 'Needs Review study queue' });
    expect(within(queue).getByText('Quiz Check 1')).toBeTruthy();
    expect(within(queue).getByText('1')).toBeTruthy();
    expect(within(queue).queryByText('Cross-tab Trace Step Check')).toBeNull();
    expect(within(queue).queryByText('Cross-tab QA Check')).toBeNull();
    expect(within(queue).queryByText('Trace')).toBeNull();
    expect(within(queue).queryByText('Q&A')).toBeNull();

    // Difficulty uses Title Case (Deep-Dive, never deep-dive) and tldr previews are removed from cards
    expect(within(sidebar).getByText('Deep-Dive')).toBeTruthy();
    expect(within(sidebar).queryByText('deep-dive')).toBeNull();
    expect(within(sidebar).queryByText(/Hidden preview text/i)).toBeNull();

    // Outdated vs Review Quiz are cleanly separated (never conflated into "Re-check")
    const outdatedBtn = within(sidebar).getByRole('button', { name: /Stale Packet Layout/i });
    expect(within(outdatedBtn).getByText('Outdated')).toBeTruthy();
    expect(within(outdatedBtn).queryByText('Review Quiz')).toBeNull();
    expect(within(outdatedBtn).queryByText('Re-check')).toBeNull();

    const quizBtn = within(sidebar).getByRole('button', { name: /Bit Packing Invariant/i });
    expect(within(quizBtn).getByText('Review Quiz')).toBeTruthy();
    expect(within(quizBtn).queryByText('Outdated')).toBeNull();
    expect(within(quizBtn).queryByText('Re-check')).toBeNull();

    // Completed self-checks (1/1 got-it) omit redundant Self-Checks badge
    const passedBtn = within(sidebar).getByRole('button', { name: /Ack Window Bounds/i });
    expect(within(passedBtn).queryByText(/Self-Checks/i)).toBeNull();
    expect(within(passedBtn).queryByText('Review Quiz')).toBeNull();

    // Clicking the concept quiz item in the queue invokes onSelectReviewQuiz
    fireEvent.click(within(queue).getByRole('button', { name: /Quiz Check 1/i }));
    expect(onSelectReviewQuiz).toHaveBeenCalledWith('c-quiz', 'c-quiz:quiz-check-1');
  });

  it('surfaces matching Review Quiz cue in ConceptDetailPanel and expands/jumps to a collapsed quiz block in Skim mode', () => {
    saveReadingDepth('skim');
    const quizBlock = makeCalloutBlock('Edge Case Check', 'What happens on timeout?', 'check');
    const concept = makeConcept('c-review-sync', {
      title: 'Timeout Recovery',
      blocks: [
        makeCalloutBlock('Intro', 'Intro body'),
        makeCalloutBlock('Second', 'Second body'),
        makeCalloutBlock('Third', 'Third body'),
        quizBlock,
      ],
    });
    const doc = makeDoc([concept]);
    const recallKey = buildRecallKey(concept.id, quizBlock.title, 3);
    saveDocRecallEntry(doc.id, {
      id: recallKey,
      label: quizBlock.title,
      prediction: 'Retry once',
      selfGrade: 'review',
      updatedAt: '2026-12-29T00:00:00Z',
    });

    renderConceptsView({ doc, selectedConceptId: concept.id });

    // Quiz block #3 is auto-collapsed in skim mode initially
    expect(screen.queryByText('What happens on timeout?')).toBeNull();

    const detailsRegion = screen.getByRole('region', { name: 'Concept details' });
    expect(within(detailsRegion).getAllByText('Review Quiz').length).toBeGreaterThanOrEqual(1);
    const jumpBtn = within(detailsRegion).getByRole('button', { name: /Jump to quiz/i });
    fireEvent.click(jumpBtn);

    // Clicking Jump to quiz expands the collapsed quiz block and exposes its matching Review Quiz badge
    expect(screen.getByText('What happens on timeout?')).toBeTruthy();
  });

  it('ConceptConfirmationGate shows labeled Add Topic button, Add Proposal submit, and clean scan label without provider suffix', () => {
    const onAddCustomProposal = vi.fn();
    const proposal: ConceptProposal = {
      id: 'prop-1',
      title: 'Delta Compression',
      category: 'Networking',
      difficulty: 'deep-dive',
      relevance: 'Explains bit-level diffing.',
      touchedSymbols: ['SerializeDelta'],
      status: 'pending',
    };

    render(
      <ConceptConfirmationGate
        pendingProposals={[proposal]}
        generatingProposalId={null}
        scanningProposals={false}
        onApproveProposal={vi.fn()}
        onDismissProposal={vi.fn()}
        onProposeMoreConcepts={vi.fn()}
        onAddCustomProposal={onAddCustomProposal}
      />
    );

    const addTopicBtn = screen.getByRole('button', { name: /Add Topic/i });
    expect(addTopicBtn.textContent).toContain('Add Topic');

    // Proposal difficulty uses Title Case
    expect(screen.getByText('Deep-Dive')).toBeTruthy();
    expect(screen.queryByText('deep-dive')).toBeNull();

    // Clean scan button omits raw provider suffix
    const scanBtn = screen.getByRole('button', { name: /Scan for Concepts/i });
    expect(scanBtn.textContent).not.toContain('Claude 3.7 Sonnet');
    expect(scanBtn.textContent).not.toContain('Anthropic');

    // Opening custom topic form uses "Add Proposal" (not "Add to Queue")
    fireEvent.click(addTopicBtn);
    expect(screen.queryByRole('button', { name: 'Add to Queue' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Concept title'), {
      target: { value: 'Jitter Buffer' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add Proposal' }));
    expect(onAddCustomProposal).toHaveBeenCalledWith(
      'Jitter Buffer',
      'Requested by author to help reviewers understand this change.'
    );
  });
});

describe('Wave 2 — LearningBlockList unified shells, Skim Expand all & deduplicated stepped nav', () => {
  it('provides a single list-level Expand all / Collapse extra action in Skim mode without repeated Skim · collapsed row pills', () => {
    const blocks: LearningBlock[] = [
      {
        type: 'mental-model',
        title: 'Ledger Analogy',
        analogy: 'Think of a double-entry ledger.',
        explanation: 'Maps saved moves to entries.',
        keyInsight: 'Deterministic replay requires ordered inputs.',
      },
      makeCalloutBlock('Primary Guard', 'Primary guard details'),
      makeCalloutBlock('Secondary Guard', 'Secondary guard details'),
      makeCalloutBlock('Extra Deep Detail', 'Extra deep detail body'),
      makeCalloutBlock('Overflow Edge Case', 'Overflow edge case body'),
    ];

    render(
      <LearningBlockList
        blocks={blocks}
        scopeKey="skim-unified"
        readingDepth="skim"
        viewMode="all"
        collapsible
      />
    );

    // 1 mental-model + 2 secondary blocks = 3 hidden blocks in skim mode
    expect(screen.queryByText(/Skim · collapsed/i)).toBeNull();
    expect(screen.queryByText('Think of a double-entry ledger.')).toBeNull();
    expect(screen.getByText('Primary guard details')).toBeTruthy();
    expect(screen.getByText('Secondary guard details')).toBeTruthy();
    expect(screen.queryByText('Extra deep detail body')).toBeNull();
    expect(screen.queryByText('Overflow edge case body')).toBeNull();

    // Single list-level Expand all button expands all collapsed blocks and flips to Collapse extra
    const expandAllBtn = screen.getByRole('button', { name: 'Expand all (3 hidden)' });
    fireEvent.click(expandAllBtn);

    expect(screen.getByText('Think of a double-entry ledger.')).toBeTruthy();
    expect(screen.getByText('Extra deep detail body')).toBeTruthy();
    expect(screen.getByText('Overflow edge case body')).toBeTruthy();

    const collapseExtraBtn = screen.getByRole('button', { name: 'Collapse extra' });
    fireEvent.click(collapseExtraBtn);

    expect(screen.queryByText('Think of a double-entry ledger.')).toBeNull();
    expect(screen.queryByText('Extra deep detail body')).toBeNull();
    expect(screen.getByRole('button', { name: 'Expand all (3 hidden)' })).toBeTruthy();
  });

  it('does not duplicate top+bottom Previous/Next buttons in stepped mode while keeping progress bar and step pills at top', () => {
    const blocks: LearningBlock[] = [
      makeCalloutBlock('Alpha Step', 'Alpha body'),
      makeCalloutBlock('Beta Step', 'Beta body'),
      makeCalloutBlock('Gamma Step', 'Gamma body'),
    ];

    render(
      <LearningBlockList
        blocks={blocks}
        scopeKey="stepped-dedup"
        readingDepth="guided"
        viewMode="stepped"
        collapsible
      />
    );

    // Top keeps progressbar and numbered step pills
    expect(screen.getByRole('progressbar')).toBeTruthy();
    const stepNav = screen.getByRole('navigation', { name: 'Concept guide steps' });
    expect(within(stepNav).getAllByRole('button')).toHaveLength(3);

    // Exactly ONE Previous button and ONE Next button (bottom nav only, zero top/bottom duplication)
    expect(screen.getAllByRole('button', { name: /^Previous$/i })).toHaveLength(1);
    const nextButtons = screen.getAllByRole('button', { name: /Next: Beta Step/i });
    expect(nextButtons).toHaveLength(1);
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();

    // Advancing via the single bottom Next button moves to Step 2
    fireEvent.click(nextButtons[0]);
    expect(screen.getByText('Beta body')).toBeTruthy();
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Previous$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /Next: Gamma Step/i })).toHaveLength(1);
  });
});

describe('Wave 2 — CalloutCard auto-graded MCQ vs free-text self-grading', () => {
  it('omits manual Got it / Review again buttons on auto-graded MCQs while preserving auto-grading, arrow-key nav, Retry, and Pinpoint', () => {
    const onStartPinpoint = vi.fn();
    const docId = 'doc-mcq-callout';
    const recallId = 'mcq-auto-grade';

    render(
      <CalloutCard
        type="callout"
        variant="check"
        title="Serialization Guard"
        body="When are dash payload bits serialized?"
        checkKind="mcq"
        options={[
          {
            id: 'opt-a',
            label: 'Only when bWantsDash is true',
            isCorrect: true,
            explanation: 'Avoids sending unused bits on walking frames.',
          },
          {
            id: 'opt-b',
            label: 'On every movement tick unconditionally',
            isCorrect: false,
            explanation: 'That wastes bandwidth on non-dash ticks.',
          },
        ]}
        answer="Dash payload is gated behind bWantsDash."
        pinpoint={{ fileId: 'file-1', targetLines: [12] }}
        docId={docId}
        recallId={recallId}
        onStartPinpoint={onStartPinpoint}
      />
    );

    // Arrow-key navigation between options still works
    const optionA = screen.getByRole('button', { name: /Only when bWantsDash is true/i });
    const optionB = screen.getByRole('button', { name: /On every movement tick unconditionally/i });
    optionA.focus();
    fireEvent.keyDown(optionA, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(optionB);

    // Pick wrong option and check answer -> auto-grades to 'review' WITHOUT manual Got it / Review again buttons
    fireEvent.click(optionB);
    fireEvent.click(screen.getByRole('button', { name: /Check Answer/i }));
    expect(screen.getByText(/Not quite \(B\)/)).toBeTruthy();
    expect(loadDocRecallMap(docId)[recallId]?.selfGrade).toBe('review');
    expect(screen.queryByRole('button', { name: /^Got it$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Review again/i })).toBeNull();
    expect(screen.queryByText(/Self-check:/i)).toBeNull();

    // Pinpoint in Debugger and Retry / Re-test remain intact
    fireEvent.click(screen.getByRole('button', { name: /Pinpoint in Debugger/i }));
    expect(onStartPinpoint).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Retry \/ Re-test/i }));
    fireEvent.click(optionA);
    fireEvent.click(screen.getByRole('button', { name: /Check Answer/i }));
    expect(screen.getByText(/Correct \(A\)/)).toBeTruthy();
    expect(loadDocRecallMap(docId)[recallId]?.selfGrade).toBe('got-it');
    expect(screen.queryByRole('button', { name: /^Got it$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Review again/i })).toBeNull();
  });

  it('keeps manual Got it / Review again self-check controls on free-text prediction CalloutCard after revealing', () => {
    const docId = 'doc-freetext-callout';
    const recallId = 'freetext-grade';

    render(
      <CalloutCard
        type="callout"
        variant="check"
        title="Cooldown Reset Prediction"
        body="What happens if the server skips clamping the cooldown timer?"
        answer="Clients can trigger repeated dashes faster than the intended cooldown."
        docId={docId}
        recallId={recallId}
      />
    );

    const input = screen.getByLabelText('Prediction before revealing answer');
    fireEvent.change(input, { target: { value: 'Dash spam becomes possible' } });
    fireEvent.click(screen.getByRole('button', { name: /Reveal answer/i }));

    const gotItBtn = screen.getByRole('button', { name: /^Got it$/i });
    const reviewBtn = screen.getByRole('button', { name: /Review again/i });
    expect(gotItBtn).toBeTruthy();
    expect(reviewBtn).toBeTruthy();

    fireEvent.click(reviewBtn);
    expect(loadDocRecallMap(docId)[recallId]?.selfGrade).toBe('review');
    expect(screen.getByText('Review Quiz')).toBeTruthy();

    fireEvent.click(gotItBtn);
    expect(loadDocRecallMap(docId)[recallId]?.selfGrade).toBe('got-it');
    expect(screen.getByText('Verified')).toBeTruthy();
  });
});
