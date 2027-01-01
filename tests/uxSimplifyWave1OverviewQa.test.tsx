// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile, QAItem } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { saveReadingDepth } from '@/lib/readingDepth';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { OverviewView, type OverviewViewProps } from '@/components/OverviewView';
import { OverviewGlossarySection } from '@/components/overview/OverviewGlossarySection';
import { QAView, type QAViewProps } from '@/components/QAView';
import type { ReviewSessionState } from '@/components/ReviewReadinessView';

function makeLines(count: number) {
  return Array.from({ length: count }, (_, idx) => ({
    lineNumber: idx + 1,
    text: `const line_${idx + 1} = ${idx + 1};`,
    change: idx === 7 ? ('added' as const) : ('context' as const),
  }));
}

function makeFile(overrides: Partial<CodeFile> & { id: string; path: string }): CodeFile {
  return {
    language: 'ts',
    status: 'modified',
    category: 'core',
    summary: 'Core movement prediction update.',
    additions: 14,
    deletions: 3,
    lines: makeLines(20),
    ...overrides,
  };
}

function makeDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  const files: CodeFile[] = [
    makeFile({
      id: 'file-core',
      path: 'Source/Movement/DashController.ts',
      category: 'core',
      summary: 'Applies dash impulse and clamps cooldown on server.',
      additions: 24,
      deletions: 6,
    }),
    makeFile({
      id: 'file-wiring',
      path: 'Source/Net/DashNetSync.ts',
      category: 'wiring',
      summary: 'Packs dash flags into FSavedMove.',
      additions: 10,
      deletions: 2,
    }),
  ];

  return {
    ...SAMPLE_UNREAL_CL,
    id: 'doc-wave1-overview-qa',
    author: 'Alex Rivera',
    files,
    concepts: [],
    conceptProposals: [],
    traces: [],
    assumptions: [
      {
        id: 'asm-open',
        statement: 'Validate dash cooldown upper bound on server receive',
        category: 'security',
        severity: 'high',
        ifViolated: 'Client can spam dash.',
        guardOrMitigation: 'Clamp cooldown in ServerMove.',
        status: 'flagged',
        anchor: { fileId: 'file-core', startLine: 8, label: 'DashController.ts:8' },
      },
      {
        id: 'asm-handled',
        statement: 'Guard zero-length dash vector before normalize',
        category: 'state',
        severity: 'medium',
        ifViolated: 'NaN velocity.',
        guardOrMitigation: 'GetSafeNormal() returns ZeroVector.',
        status: 'verified',
        anchor: { fileId: 'file-core', startLine: 4, label: 'DashController.ts:4' },
      },
    ],
    qa: [],
    glossary: [
      {
        id: 'term-saved-move',
        term: 'FSavedMove',
        definition: 'Buffered client movement input replayed during reconciliation.',
      },
      {
        id: 'term-cmc',
        term: 'CMC',
        definition: 'CharacterMovementComponent driving networked locomotion.',
      },
      {
        id: 'term-rpc',
        term: 'ServerMove RPC',
        definition: 'Client-to-server movement remote procedure call.',
      },
      {
        id: 'term-ack',
        term: 'ClientAck',
        definition: 'Server acknowledgement of a processed movement timestamp.',
      },
      {
        id: 'term-rewind',
        term: 'Rewind Replay',
        definition: 'Client replays unacknowledged moves after a server correction.',
      },
    ],
    ...overrides,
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

function renderOverview(props: Partial<OverviewViewProps> & { doc: ClarityDocument }) {
  const handlers = {
    onStartTrace: vi.fn(),
    onJumpToFile: vi.fn(),
    onOpenConcepts: vi.fn(),
    onOpenFlowGraph: vi.fn(),
    onOpenDiff: vi.fn(),
    onOpenAudit: vi.fn(),
    onOpenQa: vi.fn(),
    onOpenAi: vi.fn(),
  };

  const utils = render(
    <ClarityTooltipProvider>
      <OverviewView isAuthorMode={false} {...handlers} {...props} />
    </ClarityTooltipProvider>
  );

  return { ...utils, ...handlers };
}

function renderQA(props: Partial<QAViewProps> & { doc: ClarityDocument }) {
  const handlers = {
    highlightedQaId: null,
    pendingAnchor: null,
    isAuthorMode: false,
    answeringQaId: null,
    onClearPendingAnchor: vi.fn(),
    onAddQa: vi.fn(),
    onUpdateQa: vi.fn(),
    onDeleteQa: vi.fn(),
    onAskAiToAnswer: vi.fn(),
    onTogglePin: vi.fn(),
    onJumpToAnchor: vi.fn(),
  };

  const utils = render(
    <ClarityTooltipProvider>
      <QAView {...handlers} {...props} />
    </ClarityTooltipProvider>
  );

  return { ...utils, ...handlers };
}

afterEach(() => {
  cleanup();
  saveReadingDepth('guided');
  vi.restoreAllMocks();
});

describe('Wave 1 Improvement #5 — Overview De-Duplication & Calm Footprint', () => {
  it('omits Cross-File Impact Preview and duplicate Footprint Next File CTA while keeping Hero CTA and 4-cue file rows', () => {
    const doc = makeDoc();
    const onOpenImport = vi.fn();
    const { onJumpToFile, onOpenAudit } = renderOverview({
      doc,
      isSampleDoc: true,
      onOpenImport,
      reviewSession: makeSession({
        needsFollowUpFileIds: ['file-wiring'],
      }),
    });

    // No duplicate Cross-File Impact Preview card in Overview
    expect(screen.queryByRole('region', { name: /Cross-File Impact Preview/i })).toBeNull();
    expect(screen.queryByText(/Cross-File Impact Preview/i)).toBeNull();

    // Hero primary CTA remains authoritative and works
    const heroCta = screen.getByTestId('overview-primary-next-action');
    expect(heroCta.textContent).toMatch(/Review Follow-Up/i);
    fireEvent.click(heroCta);
    expect(onJumpToFile).toHaveBeenCalledWith('file-wiring');

    // Footprint card has NO competing Next File CTA buttons
    const footprint = screen.getByTestId('overview-guided-reading-path');
    expect(within(footprint).queryByRole('button', { name: /Next Follow-Up File/i })).toBeNull();
    expect(
      within(footprint).queryByRole('button', { name: /Next Unreviewed Critical File/i })
    ).toBeNull();
    expect(
      within(footprint).queryByRole('button', { name: /Continue Guided Review/i })
    ).toBeNull();

    // Quiet remaining-time / reviewed summary and Full Change Map link remain
    expect(within(footprint).getByText(/min left/i)).toBeTruthy();
    expect(within(footprint).getByText(/0\/2 reviewed/i)).toBeTruthy();
    fireEvent.click(within(footprint).getByRole('button', { name: /Full Change Map/i }));
    expect(onOpenAudit).toHaveBeenCalledWith('change-map');

    // Slim 4-cue rows: order, filename + summary, actionable Follow-up / critical risk pill, +add / -del
    expect(within(footprint).getByText('DashController.ts')).toBeTruthy();
    expect(
      within(footprint).getByText(/Applies dash impulse and clamps cooldown on server/i)
    ).toBeTruthy();
    expect(within(footprint).getByLabelText('1 open critical risk')).toBeTruthy();
    expect(within(footprint).getByText('Follow-up')).toBeTruthy();
    expect(within(footprint).getByText('+24')).toBeTruthy();
    expect(within(footprint).getByText('-6')).toBeTruthy();

    // Removed noisy micro-tokens: file.category, handled safeguards, per-file ~Xm, inline churn bar
    expect(within(footprint).queryByText(/^core$/i)).toBeNull();
    expect(within(footprint).queryByText(/^wiring$/i)).toBeNull();
    expect(within(footprint).queryByText(/handled/i)).toBeNull();
    expect(within(footprint).queryByText(/~\d+m$/)).toBeNull();
    expect(within(footprint).queryByRole('img', { name: /\+24 additions/i })).toBeNull();

    // Review Progress hides Self-checks marked Got it when totalRecall === 0
    expect(screen.queryByText(/Self-checks marked Got it/i)).toBeNull();

    // Load Your Own Changes remains available for sample docs
    fireEvent.click(screen.getByRole('button', { name: /Load Your Own Changes/i }));
    expect(onOpenImport).toHaveBeenCalledTimes(1);

    // How to Review This Change defaults collapsed and expands to a concise 3-step summary
    const guideBtn = screen.getByRole('button', { name: /How to Review This Change/i });
    expect(guideBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(guideBtn);
    expect(guideBtn.getAttribute('aria-expanded')).toBe('true');
    const guidePanel = document.getElementById('cc-overview-review-guide');
    expect(guidePanel).toBeTruthy();
    expect(guidePanel?.querySelectorAll('ol > li')).toHaveLength(3);
  });

  it('shows Self-checks marked Got it in Review Progress only when recall items exist', () => {
    renderOverview({ doc: SAMPLE_UNREAL_CL });
    expect(screen.getByText(/Self-checks marked Got it/i)).toBeTruthy();
  });
});

describe('Wave 1 Improvement #5 — Calm Collapsed OverviewGlossarySection', () => {
  it('hides term preview chips and +N more while collapsed and shows them when expanded', () => {
    const doc = makeDoc();

    render(
      <OverviewGlossarySection
        doc={doc}
        isAuthorMode={false}
        readingDepth="guided"
        onOpenConcepts={vi.fn()}
      />
    );

    const toggleBtn = screen.getByRole('button', { name: /Domain Glossary/i });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn.textContent).toContain('5 terms');

    // Collapsed state renders ONLY the header: no term preview chips or +N more button
    expect(screen.queryByRole('button', { name: 'FSavedMove' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'CMC' })).toBeNull();
    expect(screen.queryByRole('button', { name: /\+1 more/i })).toBeNull();

    // Expanding reveals the quick-jump chips (+1 more) and full definitions
    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');

    const firstChip = screen.getByRole('button', { name: 'FSavedMove' });
    expect(firstChip).toBeTruthy();
    expect(screen.getByRole('button', { name: /\+1 more/i })).toBeTruthy();
    expect(
      screen.getByText(/Buffered client movement input replayed during reconciliation/i)
    ).toBeTruthy();

    // Clicking a chip inside the expanded state highlights its term card
    fireEvent.click(firstChip);
    const termCard = document.querySelector('[data-glossary-term="term-saved-move"]');
    expect(termCard?.className).toContain('ring-2');

    // Clicking +1 more reveals the 5th quick-jump chip
    fireEvent.click(screen.getByRole('button', { name: /\+1 more/i }));
    expect(screen.getByRole('button', { name: 'Rewind Replay' })).toBeTruthy();
  });
});

describe('Wave 1 Improvement #5 — QAView Toggle Fix, Role Separation & Shared AnchorCodeSnippet', () => {
  const sampleQa: QAItem[] = [
    {
      id: 'qa-author-1',
      question: 'Why clamp cooldown before applying dash impulse?',
      answer: 'Prevents negative client-supplied cooldowns from bypassing the server gate.',
      askedBy: 'Alex Rivera',
      role: 'author',
      status: 'answered',
      tags: ['security', 'netcode'],
      anchor: {
        fileId: 'file-core',
        filePath: 'Source/Movement/DashController.ts',
        startLine: 8,
        label: 'DashController.ts:8',
      },
      createdAt: '2026-12-20T00:00:00Z',
    },
    {
      id: 'qa-local-1',
      question: 'Should we log rejected dash packets in shipping builds?',
      askedBy: 'Sam',
      role: 'local',
      status: 'unanswered',
      tags: [],
      createdAt: '2026-12-21T00:00:00Z',
    },
  ];

  it('keeps Expanded/Compact segmented toggle aria-pressed aligned with thread collapse state', () => {
    const doc = makeDoc({ qa: sampleQa });
    renderQA({ doc, isAuthorMode: false });

    const expandedBtn = screen.getByRole('button', { name: /^Expanded$/i });
    const compactBtn = screen.getByRole('button', { name: /^Compact$/i });
    const questionRow = screen.getByRole('button', {
      name: 'Why clamp cooldown before applying dash impulse?',
    });

    // Guided default: Expanded is pressed, Compact is not pressed, thread is open
    expect(expandedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(compactBtn.getAttribute('aria-pressed')).toBe('false');
    expect(questionRow.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Prevents negative client-supplied cooldowns/i)).toBeTruthy();

    // Switch to Compact: Compact is pressed, Expanded is not pressed, thread folds
    fireEvent.click(compactBtn);
    expect(compactBtn.getAttribute('aria-pressed')).toBe('true');
    expect(expandedBtn.getAttribute('aria-pressed')).toBe('false');
    expect(questionRow.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/Prevents negative client-supplied cooldowns/i)).toBeNull();

    // Switch back to Expanded: Expanded is pressed, Compact is not pressed, thread re-opens
    fireEvent.click(expandedBtn);
    expect(expandedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(compactBtn.getAttribute('aria-pressed')).toBe('false');
    expect(questionRow.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Prevents negative client-supplied cooldowns/i)).toBeTruthy();
  });

  it('enforces Reviewer role separation in composer and Author Note replies while keeping clean filter wording', () => {
    const doc = makeDoc({ qa: sampleQa });
    const { onAddQa, onUpdateQa } = renderQA({ doc, isAuthorMode: false });

    // Clarified filter wording: Author & My Notes (not Author Notes / Local Session)
    expect(screen.getByRole('button', { name: /^Author \(1\)$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^My Notes \(1\)$/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Author Notes/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Local Session/i })).toBeNull();

    // Reviewer composer hides Optional answer, Tags, and 8-type Attach Visual Block builder
    fireEvent.click(screen.getByRole('button', { name: /Ask Question/i }));
    expect(screen.getByLabelText('Question')).toBeTruthy();
    expect(screen.getByLabelText('Your name')).toBeTruthy();
    expect(screen.queryByLabelText('Optional answer')).toBeNull();
    expect(screen.queryByLabelText('Tags')).toBeNull();
    expect(screen.queryByRole('button', { name: /Attach Visual Block/i })).toBeNull();
    expect(screen.queryByLabelText('Visual block type')).toBeNull();

    // Reviewer can optionally attach a code anchor and submit a clean local question
    fireEvent.click(screen.getByRole('button', { name: /Anchor to code \(optional\)/i }));
    fireEvent.change(screen.getByLabelText('Question anchor file'), {
      target: { value: 'file-wiring' },
    });
    fireEvent.change(screen.getByLabelText('Question anchor start line'), {
      target: { value: '5' },
    });
    fireEvent.change(screen.getByLabelText('Question'), {
      target: { value: 'Does FSavedMove need version bumping?' },
    });
    fireEvent.change(screen.getByLabelText('Your name'), {
      target: { value: 'Morgan' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Question/i }));

    expect(onAddQa).toHaveBeenCalledWith({
      question: 'Does FSavedMove need version bumping?',
      askedBy: 'Morgan',
      role: 'local',
      status: 'unanswered',
      tags: [],
      anchor: expect.objectContaining({
        fileId: 'file-wiring',
        startLine: 5,
      }),
    });

    // Clicking Reply on an Author Note opens focused Add Reply / Follow-Up without editing author metadata
    const authorCard = screen
      .getByRole('button', { name: 'Why clamp cooldown before applying dash impulse?' })
      .closest('article')!;
    fireEvent.click(within(authorCard).getByRole('button', { name: /Reply to author note/i }));

    expect(within(authorCard).getByLabelText('Add reply or follow-up')).toBeTruthy();
    expect(within(authorCard).queryByLabelText('Edit question')).toBeNull();
    expect(within(authorCard).queryByLabelText('Edit asked by')).toBeNull();
    expect(within(authorCard).queryByLabelText('Edit tags')).toBeNull();
    expect(within(authorCard).queryByLabelText('Edit Q&A anchor file')).toBeNull();
    expect(within(authorCard).queryByRole('button', { name: /Attach Visual Block/i })).toBeNull();

    // Submitting a follow-up appends cleanly without mutating author's question/tags/anchor/askedBy
    fireEvent.change(within(authorCard).getByLabelText('Add reply or follow-up'), {
      target: { value: 'Could we also assert cooldown >= 0 in unit tests?' },
    });
    fireEvent.click(within(authorCard).getByRole('button', { name: /^Add Reply$/i }));

    expect(onUpdateQa).toHaveBeenCalledTimes(1);
    const [updatedId, patch] = onUpdateQa.mock.calls[0];
    expect(updatedId).toBe('qa-author-1');
    expect(patch.question).toBeUndefined();
    expect(patch.askedBy).toBeUndefined();
    expect(patch.tags).toBeUndefined();
    expect(patch.anchor).toBeUndefined();
    expect(patch.answer).toContain(
      'Prevents negative client-supplied cooldowns from bypassing the server gate.'
    );
    expect(patch.answer).toContain('Could we also assert cooldown >= 0 in unit tests?');
    expect(patch.status).toBe('answered');

    // Reviewers can still edit their own local note cleanly without Tags or 8-type block builder
    const localCard = screen
      .getByRole('button', { name: 'Should we log rejected dash packets in shipping builds?' })
      .closest('article')!;
    fireEvent.click(within(localCard).getByRole('button', { name: /Write manual answer/i }));
    expect(within(localCard).getByLabelText('Edit question')).toBeTruthy();
    expect(within(localCard).getByLabelText('Edit answer')).toBeTruthy();
    expect(within(localCard).queryByLabelText('Edit tags')).toBeNull();
    expect(within(localCard).queryByRole('button', { name: /Attach Visual Block/i })).toBeNull();
  });

  it('preserves Author Attach Visual Block disclosure and renders shared AnchorCodeSnippet for anchored Q&A', () => {
    const doc = makeDoc({ qa: sampleQa });
    const { onJumpToAnchor } = renderQA({ doc, isAuthorMode: true });

    // Author mode composer keeps collapsed Attach Visual Block disclosure + 8-type selector
    fireEvent.click(screen.getByRole('button', { name: /Add Q&A/i }));
    expect(screen.getByLabelText('Optional answer')).toBeTruthy();
    expect(screen.getByLabelText('Tags')).toBeTruthy();

    const attachToggle = screen.getByRole('button', { name: /\+ Attach Visual Block/i });
    expect(attachToggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('Visual block type')).toBeNull();

    fireEvent.click(attachToggle);
    expect(attachToggle.getAttribute('aria-expanded')).toBe('true');
    const blockTypeSelect = screen.getByLabelText('Visual block type') as HTMLSelectElement;
    expect(blockTypeSelect.options.length).toBe(8);

    // Anchored Q&A renders shared AnchorCodeSnippet (Expand context / Collapse context + Jump to L8 →)
    const expandBtn = screen.getByRole('button', { name: /^Expand context$/i });
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(expandBtn);
    const collapseBtn = screen.getByRole('button', { name: /^Collapse context$/i });
    expect(collapseBtn.getAttribute('aria-expanded')).toBe('true');

    const jumpBtn = screen.getByRole('button', { name: /Jump to L8 →/i });
    fireEvent.click(jumpBtn);
    expect(onJumpToAnchor).toHaveBeenCalledWith(sampleQa[0].anchor);
  });
});
