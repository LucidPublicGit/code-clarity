// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, ConceptBreakdown, QAItem } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { clearDocRecallMap } from '@/lib/recallStore';
import { saveReadingDepth } from '@/lib/readingDepth';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { ConceptsView } from '@/components/ConceptsView';
import { CodeExampleCard } from '@/components/learning/CodeAndTableCards';
import { BarChartCard } from '@/components/learning/BarChartCard';
import { FlowGraphView } from '@/components/FlowGraphView';
import { QAView } from '@/components/QAView';

function makeConceptDoc(): ClarityDocument {
  const concept1: ConceptBreakdown = {
    id: 'concept-prereq',
    title: 'Prediction Key Fundamentals',
    category: 'Networking',
    difficulty: 'foundational',
    estimatedMinutes: 2,
    tldr: 'Explains client prediction keys.',
    whyItMattersHere: 'Required before reading lag compensation.',
    relatedFiles: [SAMPLE_UNREAL_CL.files[0].path],
    blocks: [
      {
        type: 'callout',
        variant: 'tip',
        title: 'Block One',
        body: 'First block content.',
      },
      {
        type: 'callout',
        variant: 'tip',
        title: 'Block Two',
        body: 'Second block content.',
      },
      {
        type: 'callout',
        variant: 'tip',
        title: 'Block Three',
        body: 'Third block content.',
      },
    ],
  };

  const concept2: ConceptBreakdown = {
    id: 'concept-advanced',
    title: 'Lag-Compensated Rewind Ring Buffer',
    category: 'Networking',
    difficulty: 'deep-dive',
    estimatedMinutes: 4,
    tldr: 'Explains server-side pose history rewind.',
    whyItMattersHere: 'Ensures fair parry hit detection under latency.',
    prerequisites: ['concept-prereq'],
    relatedFiles: [SAMPLE_UNREAL_CL.files[0].path],
    blocks: [
      {
        type: 'callout',
        variant: 'tip',
        title: 'Step A',
        body: 'Rewind step A.',
      },
      {
        type: 'callout',
        variant: 'tip',
        title: 'Step B',
        body: 'Rewind step B.',
      },
      {
        type: 'callout',
        variant: 'tip',
        title: 'Step C',
        body: 'Rewind step C.',
      },
    ],
  };

  return {
    ...SAMPLE_UNREAL_CL,
    id: 'doc-ux-imp5-concepts',
    concepts: [concept1, concept2],
    conceptProposals: [],
  };
}

beforeEach(() => {
  localStorage.clear();
  saveReadingDepth('guided');
  clearDocRecallMap('doc-ux-imp5-concepts');
  clearDocRecallMap('doc-pinpoint-roving');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AC-1 — Concepts Unreviewed Prerequisites Banner & End-of-Concept Progression', () => {
  it('surfaces unreviewed prerequisites inline while Connected Context is collapsed, jumps on click, and hides once checked', () => {
    const doc = makeConceptDoc();
    const onSelectConcept = vi.fn();

    const { rerender } = render(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={doc}
          selectedConceptId="concept-advanced"
          isAuthorMode={false}
          generatingProposalId={null}
          checkedConceptIds={new Set()}
          onToggleConceptChecked={vi.fn()}
          onSelectConcept={onSelectConcept}
          onApproveProposal={vi.fn()}
          onDismissProposal={vi.fn()}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onSwitchTab={vi.fn()}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Connected Context starts collapsed, yet the unreviewed prerequisite banner is immediately visible
    const connectedToggle = screen.getByRole('button', { name: /Connected Context/i });
    expect(connectedToggle.getAttribute('aria-expanded')).toBe('false');

    const prereqBanner = screen.getByRole('region', { name: 'Unreviewed prerequisites' });
    const jumpBtn = within(prereqBanner).getByRole('button', {
      name: /Prediction Key Fundamentals/i,
    });
    fireEvent.click(jumpBtn);
    expect(onSelectConcept).toHaveBeenCalledWith('concept-prereq');

    // Once the prerequisite is checked as understood, the inline banner disappears
    rerender(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={doc}
          selectedConceptId="concept-advanced"
          isAuthorMode={false}
          generatingProposalId={null}
          checkedConceptIds={new Set(['concept-prereq'])}
          onToggleConceptChecked={vi.fn()}
          onSelectConcept={onSelectConcept}
          onApproveProposal={vi.fn()}
          onDismissProposal={vi.fn()}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onSwitchTab={vi.fn()}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.queryByRole('region', { name: 'Unreviewed prerequisites' })).toBeNull();
  });

  it('renders working Mark Understood & Next / Previous / Continue to Diff Browser CTAs in both All Blocks and Step-by-Step modes', () => {
    const doc = makeConceptDoc();
    const onSwitchTab = vi.fn();

    function ConceptsHarness() {
      const [selectedId, setSelectedId] = useState<string>('concept-prereq');
      const [checked, setChecked] = useState<Set<string>>(() => new Set());

      return (
        <ClarityTooltipProvider>
          <ConceptsView
            doc={doc}
            selectedConceptId={selectedId}
            isAuthorMode={false}
            generatingProposalId={null}
            checkedConceptIds={checked}
            onToggleConceptChecked={(id) =>
              setChecked((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            onSelectConcept={setSelectedId}
            onApproveProposal={vi.fn()}
            onDismissProposal={vi.fn()}
            onProposeMoreConcepts={vi.fn()}
            onAddCustomProposal={vi.fn()}
            onJumpToTraceStep={vi.fn()}
            onSwitchTab={onSwitchTab}
            onAskAboutConcept={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
    }

    render(<ConceptsHarness />);

    // First concept footer offers "Mark Understood & Next: <Title>"
    const footer1 = screen.getByRole('contentinfo', { name: 'Concept progression' });
    const markAndNextBtn = within(footer1).getByRole('button', {
      name: /Mark Understood & Next: Lag-Compensated Rewind Ring Buffer/i,
    });
    fireEvent.click(markAndNextBtn);

    // Advances to second concept and marked the first concept understood (so prereq banner is hidden!)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Lag-Compensated Rewind Ring Buffer' })
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Unreviewed prerequisites' })).toBeNull();

    // Second (last) concept footer offers Previous + "Mark Understood & Open Diff Browser"
    const footer2 = screen.getByRole('contentinfo', { name: 'Concept progression' });
    const prevBtn = within(footer2).getByRole('button', { name: /^Previous$/i });
    expect(
      within(footer2).getByRole('button', { name: /Mark Understood & Open Diff Browser/i })
    ).toBeTruthy();

    // Clicking Previous returns to concept 1, which is now already understood -> offers "Next: <Title>"
    fireEvent.click(prevBtn);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Prediction Key Fundamentals' })
    ).toBeTruthy();
    const footer1Checked = screen.getByRole('contentinfo', { name: 'Concept progression' });
    expect(
      within(footer1Checked).getByRole('button', {
        name: /^Next: Lag-Compensated Rewind Ring Buffer$/i,
      })
    ).toBeTruthy();

    // Switch to Step-by-Step mode on concept 1 and walk to the final block (Step 3 of 3)
    fireEvent.click(screen.getByRole('button', { name: /Step-by-Step/i }));
    fireEvent.click(screen.getByRole('button', { name: /Next: Block Two/i }));
    fireEvent.click(screen.getByRole('button', { name: /Next: Block Three/i }));
    expect(screen.getByText('Step 3 of 3')).toBeTruthy();

    // Step-by-Step final CTA is enabled and actionable (not disabled "End of Concept")
    expect(screen.queryByRole('button', { name: /End of Concept/i })).toBeNull();
    const steppedNextButtons = screen.getAllByRole('button', {
      name: /^Next: Lag-Compensated Rewind Ring Buffer$/i,
    });
    expect(steppedNextButtons.length).toBeGreaterThanOrEqual(2);
    expect((steppedNextButtons[0] as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(steppedNextButtons[0]);

    // Now on last concept in Step-by-Step mode -> walk to Step 3 of 3 and click "Mark Understood & Open Diff Browser"
    fireEvent.click(screen.getByRole('button', { name: /Next: Step B/i }));
    fireEvent.click(screen.getByRole('button', { name: /Next: Step C/i }));
    const diffCtas = screen.getAllByRole('button', {
      name: /Mark Understood & Open Diff Browser/i,
    });
    expect((diffCtas[0] as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(diffCtas[0]);

    expect(onSwitchTab).toHaveBeenCalledWith('diff');
    // Since concept 2 is now understood, the CTA transitions to "Continue to Diff Browser"
    expect(
      screen.getAllByRole('button', { name: /Continue to Diff Browser/i }).length
    ).toBeGreaterThan(0);
  });
});

describe('AC-2 — Learning Blocks Roving Keyboard Nav & Touch Toggle', () => {
  it('CodeExampleCard pinpoint mode exposes one tabIndex="0" row, navigates with Arrow/Home/End, selects with Enter, and exits with Escape', () => {
    const code = [
      'const limit = 100;',
      'const current = getCount();',
      'if (current >= limit) return false;',
      'return true;',
    ].join('\n');

    const { container } = render(
      <CodeExampleCard
        type="code-example"
        title="Rate Guard"
        language="ts"
        code={code}
        pinpointCheck={{
          prompt: 'Select the guard line.',
          targetLines: [3],
          explanation: 'Line 3 enforces the cap.',
        }}
        docId="doc-pinpoint-roving"
        scopeKey="concept-rate"
        blockIndex={0}
      />
    );

    const pinpointToggle = screen.getByRole('button', { name: /Pinpoint Check/i });
    fireEvent.click(pinpointToggle);

    const getLineRows = () =>
      Array.from(container.querySelectorAll<HTMLElement>('[data-line-number]'));
    const rows = getLineRows();
    expect(rows).toHaveLength(4);

    // Exactly ONE row has tabIndex="0" at a time
    expect(rows.filter((r) => r.getAttribute('tabindex') === '0')).toHaveLength(1);
    expect(rows[0].getAttribute('tabindex')).toBe('0');
    expect(rows[1].getAttribute('tabindex')).toBe('-1');

    // ArrowDown moves focus and roving tabIndex to line 2, then line 3
    rows[0].focus();
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rows[1]);
    expect(getLineRows().filter((r) => r.getAttribute('tabindex') === '0')).toHaveLength(1);
    expect(rows[1].getAttribute('tabindex')).toBe('0');

    fireEvent.keyDown(rows[1], { key: 'End' });
    expect(document.activeElement).toBe(rows[3]);
    expect(rows[3].getAttribute('tabindex')).toBe('0');

    fireEvent.keyDown(rows[3], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(rows[2]);
    expect(rows[2].getAttribute('tabindex')).toBe('0');

    // Enter selects line 3 (correct target)
    fireEvent.keyDown(rows[2], { key: 'Enter' });
    expect(rows[2].getAttribute('data-pinpoint-status')).toBe('correct');

    // Home jumps back to line 1
    fireEvent.keyDown(rows[2], { key: 'Home' });
    expect(document.activeElement).toBe(rows[0]);
    expect(rows[0].getAttribute('tabindex')).toBe('0');

    // Escape exits pinpoint mode cleanly and returns focus to the toggle button
    fireEvent.keyDown(rows[0], { key: 'Escape' });
    expect(pinpointToggle.getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(pinpointToggle);
    expect(getLineRows().every((r) => r.getAttribute('tabindex') === null)).toBe(true);
  });

  it('BarChartCard exposes one tabIndex="0" bar, navigates via Arrow/Home/End, toggles selection on click, and clears on Escape', () => {
    const { container } = render(
      <BarChartCard
        type="bar-chart"
        title="Sync Bandwidth"
        unit="bits"
        baselineIndex={0}
        items={[
          { label: 'Legacy Struct', value: 120, tone: 'rose' },
          { label: 'Optional Flags', value: 40, tone: 'sky' },
          { label: 'Bit-Packed', value: 12, tone: 'emerald' },
        ]}
      />
    );

    const getBars = () => screen.getAllByRole('graphics-symbol');
    const bars = getBars();
    expect(bars).toHaveLength(3);

    // Exactly ONE bar has tabIndex="0"
    expect(bars.filter((b) => b.getAttribute('tabindex') === '0')).toHaveLength(1);
    expect(bars[0].getAttribute('tabindex')).toBe('0');
    expect(bars[1].getAttribute('tabindex')).toBe('-1');
    expect(bars[2].getAttribute('tabindex')).toBe('-1');

    // Focus bar 0 and move with ArrowDown -> bar 1 becomes active and comparison strip shows
    bars[0].focus();
    fireEvent.keyDown(bars[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(bars[1]);
    expect(getBars().filter((b) => b.getAttribute('tabindex') === '0')).toHaveLength(1);
    expect(bars[1].getAttribute('tabindex')).toBe('0');
    expect(container.textContent).toContain('Optional Flags');

    // End / ArrowUp / Home navigation
    fireEvent.keyDown(bars[1], { key: 'End' });
    expect(document.activeElement).toBe(bars[2]);
    expect(bars[2].getAttribute('tabindex')).toBe('0');

    fireEvent.keyDown(bars[2], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(bars[1]);

    fireEvent.keyDown(bars[1], { key: 'Home' });
    expect(document.activeElement).toBe(bars[0]);

    // Click toggles touch-friendly bar selection on and keeps comparison strip visible
    fireEvent.click(bars[2]);
    expect(bars[2].getAttribute('data-selected')).toBe('true');
    expect(container.textContent).toContain('of peak');

    // Escape clears selection and dismisses comparison strip
    fireEvent.keyDown(bars[2], { key: 'Escape' });
    expect(bars[2].getAttribute('data-selected')).toBeNull();
    expect(container.textContent).not.toContain('of peak');

    // Clicking again re-selects, and a second click toggles selection off
    fireEvent.click(bars[1]);
    expect(bars[1].getAttribute('data-selected')).toBe('true');
    expect(container.textContent).toContain('of peak');
    fireEvent.click(bars[1]);
    expect(bars[1].getAttribute('data-selected')).toBeNull();
    expect(container.textContent).not.toContain('of peak');
  });
});

describe('AC-3 — Flow Graph Keyboard Zoom/Fit/Center & Clean Branch Tab Order', () => {
  it('supports +/-/0/f/c keyboard shortcuts, centers selected node when fitScale <= MIN_ZOOM, and keeps branch edges out of Tab order', () => {
    const { container } = render(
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

    // Branch edges exist in SVG, but NONE of them have tabIndex="0" ahead of step nodes
    const edgeSvg = screen.getByRole('group', { name: 'Execution flow connections' });
    const branchEdges = Array.from(
      edgeSvg.querySelectorAll<SVGGElement>('[data-graph-interactive="true"]')
    );
    expect(branchEdges.length).toBeGreaterThan(0);
    expect(branchEdges.every((el) => el.getAttribute('tabindex') === '-1')).toBe(true);

    // Exactly ONE step node holds tabIndex="0"
    const stepButtons = screen.getAllByRole('button', { name: /^Step \d+ of \d+: / });
    const tabbableStepNodes = stepButtons.filter((b) => b.getAttribute('tabindex') === '0');
    expect(tabbableStepNodes).toHaveLength(1);

    const canvasSection = container.querySelector<HTMLElement>(
      'section[data-scroll-label="Flow Graph"]'
    )!;
    Object.defineProperty(canvasSection, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(canvasSection, 'clientHeight', { configurable: true, value: 260 });

    const zoomReadout = () =>
      screen.getByRole('button', { name: 'Reset zoom to 100 percent' }).textContent;

    // Focus inside the graph on the active step node
    const activeNode = tabbableStepNodes[0];
    activeNode.focus();

    // '+' / '=' zoom in
    fireEvent.keyDown(activeNode, { key: '+' });
    expect(zoomReadout()).toBe('115%');
    fireEvent.keyDown(activeNode, { key: '=' });
    expect(zoomReadout()).toBe('130%');

    // '-' zoom out
    fireEvent.keyDown(activeNode, { key: '-' });
    expect(zoomReadout()).toBe('115%');

    // '0' resets zoom to 100%
    fireEvent.keyDown(activeNode, { key: '0' });
    expect(zoomReadout()).toBe('100%');

    // Select a far-right step (Step 7 of 8) so its x position is far beyond 0
    const farStep = screen.getByRole('button', { name: /^Step 7 of 8: / });
    fireEvent.click(farStep);
    farStep.focus();

    // 'c' centers on the selected step
    const scrollToSpy = vi.fn();
    canvasSection.scrollTo = scrollToSpy;
    fireEvent.keyDown(farStep, { key: 'c' });
    expect(scrollToSpy).toHaveBeenCalledTimes(1);
    const centerArgs = scrollToSpy.mock.calls[0][0] as { left: number; top: number };
    expect(centerArgs.left).toBeGreaterThan(0);

    // 'f' fits to view: because canvas is 400px wide and graph is much wider, fitScale <= MIN_ZOOM (0.25),
    // so scrollLeft centers the selected step instead of resetting to 0
    canvasSection.scrollLeft = 0;
    canvasSection.scrollTop = 0;
    fireEvent.keyDown(farStep, { key: 'f' });
    expect(zoomReadout()).toBe('25%');
    expect(canvasSection.scrollLeft).toBeGreaterThan(0);

    // Shortcuts must NOT fire when focus is inside a <select> input
    const scenarioSelect = screen.getByRole('combobox', { name: 'Filter execution scenarios' });
    scenarioSelect.focus();
    fireEvent.keyDown(scenarioSelect, { key: '0' });
    expect(zoomReadout()).toBe('25%');
  });
});

describe('AC-4 — QAView Filter Sync, Focus Management & Whitespace Validation', () => {
  const initialQa: QAItem[] = [
    {
      id: 'qa-answered-1',
      question: 'Why use a ring buffer here?',
      answer: 'Avoids heap allocations during combat ticks.',
      askedBy: 'Alex',
      role: 'author',
      status: 'answered',
      tags: ['perf'],
      createdAt: '2026-12-20T00:00:00Z',
    },
    {
      id: 'qa-unanswered-1',
      question: 'Should we expose max rewind duration as a CVar?',
      askedBy: 'Sam',
      role: 'local',
      status: 'unanswered',
      tags: [],
      createdAt: '2026-12-21T00:00:00Z',
    },
  ];

  function QaStatefulHarness({ isAuthorMode = true }: { isAuthorMode?: boolean }) {
    const [doc, setDoc] = useState<ClarityDocument>(() => ({
      ...SAMPLE_UNREAL_CL,
      id: 'doc-qa-imp5',
      qa: initialQa,
    }));

    return (
      <ClarityTooltipProvider>
        <QAView
          doc={doc}
          highlightedQaId={null}
          pendingAnchor={null}
          isAuthorMode={isAuthorMode}
          answeringQaId={null}
          onClearPendingAnchor={vi.fn()}
          onAddQa={(item) =>
            setDoc((prev) => ({
              ...prev,
              qa: [
                ...prev.qa,
                {
                  ...item,
                  id: `qa-new-${prev.qa.length + 1}`,
                  createdAt: '2026-12-22T00:00:00Z',
                },
              ],
            }))
          }
          onUpdateQa={(qaId, patch) =>
            setDoc((prev) => ({
              ...prev,
              qa: prev.qa.map((q) => (q.id === qaId ? { ...q, ...patch } : q)),
            }))
          }
          onDeleteQa={(qaId) =>
            setDoc((prev) => ({
              ...prev,
              qa: prev.qa.filter((q) => q.id !== qaId),
            }))
          }
          onAskAiToAnswer={vi.fn()}
          onTogglePin={vi.fn()}
          onJumpToAnchor={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
  }

  it('syncs empty filter state back to "all" so adding a new unanswered question later never snaps back', () => {
    render(<QaStatefulHarness isAuthorMode={true} />);

    // Select "Unanswered (1)" filter
    fireEvent.click(screen.getByRole('button', { name: /^Unanswered \(1\)$/i }));
    expect(screen.queryByText('Why use a ring buffer here?')).toBeNull();
    expect(screen.getByText('Should we expose max rewind duration as a CVar?')).toBeTruthy();

    // Answer the last unanswered question via Cmd+Enter inside inline edit
    fireEvent.click(screen.getByRole('button', { name: /Write manual answer/i }));
    const editAnswerBox = screen.getByLabelText('Edit answer');
    expect(document.activeElement).toBe(editAnswerBox);
    fireEvent.change(editAnswerBox, {
      target: { value: 'Yes, expose net.ParryMaxRewindMs as a console variable.' },
    });
    fireEvent.keyDown(editAnswerBox, { key: 'Enter', metaKey: true });

    // Unanswered filter is now empty -> synced cleanly back to "All (2)"
    expect(screen.getByRole('button', { name: /^All \(2\)$/i }).getAttribute('aria-pressed')).toBe(
      'true'
    );
    expect(screen.getByText('Why use a ring buffer here?')).toBeTruthy();

    // Add a brand-new unanswered question -> filter MUST stay on "All (3)" instead of snapping back to "Unanswered (1)"
    fireEvent.click(screen.getByRole('button', { name: /Add Q&A/i }));
    const questionInput = screen.getByLabelText('Question');
    fireEvent.change(questionInput, {
      target: { value: 'Does rewind clamp apply in listen-server mode?' },
    });
    fireEvent.keyDown(questionInput, { key: 'Enter', ctrlKey: true });

    expect(screen.getByRole('button', { name: /^All \(3\)$/i }).getAttribute('aria-pressed')).toBe(
      'true'
    );
    expect(screen.getByText('Why use a ring buffer here?')).toBeTruthy();
    expect(screen.getByText('Does rewind clamp apply in listen-server mode?')).toBeTruthy();
  });

  it('auto-focuses composer & inline editors, cancels via Escape returning focus, and blocks whitespace-only submit', () => {
    const onAddQa = vi.fn();
    const onUpdateQa = vi.fn();
    const doc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      id: 'doc-qa-validation',
      qa: initialQa,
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
          onAddQa={onAddQa}
          onUpdateQa={onUpdateQa}
          onDeleteQa={vi.fn()}
          onAskAiToAnswer={vi.fn()}
          onTogglePin={vi.fn()}
          onJumpToAnchor={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // 1. Open composer -> question input is auto-focused
    const addBtn = screen.getByRole('button', { name: /Add Q&A/i });
    fireEvent.click(addBtn);
    const questionInput = screen.getByLabelText('Question');
    expect(document.activeElement).toBe(questionInput);

    // Save Question is disabled when empty or whitespace-only
    const saveBtn = screen.getByRole('button', { name: 'Save Question' }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(questionInput, { target: { value: '    ' } });
    expect(saveBtn.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toMatch(/enter a question/i);

    // Cmd+Enter with whitespace-only must NOT call onAddQa
    fireEvent.keyDown(questionInput, { key: 'Enter', metaKey: true });
    expect(onAddQa).not.toHaveBeenCalled();

    // Escape cancels composer and returns focus to Add Q&A button
    fireEvent.keyDown(questionInput, { key: 'Escape' });
    expect(screen.queryByLabelText('Question')).toBeNull();
    expect(document.activeElement).toBe(addBtn);

    // 2. Open inline Edit -> reply/edit textarea is auto-focused
    const editBtn = screen.getByRole('button', { name: 'Edit answer' });
    fireEvent.click(editBtn);
    const answerTextarea = screen.getByRole('textbox', { name: 'Edit answer' });
    expect(document.activeElement).toBe(answerTextarea);

    // Clearing question to whitespace-only shows clear inline validation instead of silently reverting
    const editQuestionInput = screen.getByLabelText('Edit question');
    fireEvent.change(editQuestionInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Answer' }));
    expect(onUpdateQa).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/Question cannot be empty/i);
    // Editor stays open with the invalid input focused
    expect(document.activeElement).toBe(editQuestionInput);

    // Escape cancels inline edit and returns focus to the invoking Edit button
    fireEvent.keyDown(editQuestionInput, { key: 'Escape' });
    expect(screen.queryByLabelText('Edit question')).toBeNull();
    expect(document.activeElement).toBe(editBtn);
  });
});
