// @vitest-environment happy-dom
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { saveReadingDepth } from '@/lib/readingDepth';
import {
  useTabScrollPreservation,
  useWorkspaceNavigation,
  type TabId,
} from '@/lib/workspaceShell';
import { OverviewView } from '@/components/OverviewView';
import { ConceptsView } from '@/components/ConceptsView';
import { CalloutCard, InteractiveFlowCard } from '@/components/LearningBlocks';
import { WorkspaceNavTabs } from '@/components/shell/WorkspaceNavTabs';
import { useIsDesktop } from '@/components/shell/useIsDesktop';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => {
      const minMatch = query.match(/\(min-width:\s*(\d+)px\)/);
      const maxMatch = query.match(/\(max-width:\s*(\d+)px\)/);
      let matches = false;
      if (minMatch) matches = width >= Number(minMatch[1]);
      else if (maxMatch) matches = width <= Number(maxMatch[1]);
      return {
        matches,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      };
    },
  });
}

afterEach(() => {
  cleanup();
  saveReadingDepth('guided');
  setViewportWidth(1280);
});

describe('OverviewView — Organization, Empty States & Follow-Up Parity', () => {
  it('omits zero-total progress counts, renders full-width cards when files are empty, and renders concise 3-step review guide without Debugger when traces are empty', () => {
    const emptyDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      id: 'doc-empty-overview',
      files: [],
      concepts: [],
      conceptProposals: [],
      traces: [],
      qa: [],
      assumptions: [],
      verification: undefined,
      glossary: [
        {
          id: 'g-1',
          term: 'FSavedMove',
          definition: 'Buffered client movement input.',
        },
      ],
    };

    const onOpenAudit = vi.fn();
    const onOpenQa = vi.fn();

    const { container } = render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={emptyDoc}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={onOpenAudit}
          onOpenQa={onOpenQa}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(
      screen.getByText('No files, concepts, or self-checks to track in this briefing.')
    ).toBeTruthy();
    expect(screen.queryByText(/0 of 0/)).toBeNull();
    expect(screen.queryByTestId('overview-guided-reading-path')).toBeNull();
    // Split cockpit has zero stray 12-col grid spans; Triage landmark renders cleanly
    expect(container.querySelectorAll('.lg\\:col-span-7')).toHaveLength(0);
    expect(container.querySelector('[data-scroll-landmark="Triage"]')).not.toBeNull();
    const glossarySection = screen.getByRole('region', {
      name: 'Key terms and domain glossary',
    });
    expect(glossarySection.parentElement?.className).toContain('lg:grid-cols-2');
    expect(within(glossarySection).getByRole('heading', { level: 2, name: /Domain Glossary/i })).toBeTruthy();

    // Empty verification and triage states remain explicit
    expect(screen.getByText('No verification cases recorded.')).toBeTruthy();
    expect(screen.getByText('Ready to Review')).toBeTruthy();

    // Expand concise 3-step review guide (01 Orient, 02 Inspect, 03 Resolve & Sign Off)
    const guideBtn = screen.getByRole('button', { name: /How to Review This Change/i });
    expect(guideBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(guideBtn);
    expect(guideBtn.getAttribute('aria-expanded')).toBe('true');

    const guide = document.getElementById('cc-overview-review-guide')!;
    expect(guide).toBeTruthy();
    const steps = guide.querySelectorAll('ol > li');
    expect(steps).toHaveLength(3);
    expect(steps[0].textContent).toContain('01');
    expect(steps[0].textContent).toContain('Orient');
    expect(steps[1].textContent).toContain('02');
    expect(steps[1].textContent).toContain('Inspect');
    expect(steps[2].textContent).toContain('03');
    expect(steps[2].textContent).toContain('Resolve & Sign Off');
    expect(within(guide).queryByRole('button', { name: /Debugger/i })).toBeNull();

    fireEvent.click(within(guide).getByRole('button', { name: /^Q&A$/i }));
    expect(onOpenQa).toHaveBeenCalledTimes(1);
    fireEvent.click(within(guide).getByRole('button', { name: /^Sign-Off$/i }));
    expect(onOpenAudit).toHaveBeenCalledWith('sign-off');
  });

  it('supports inline Edit Summary authoring save and cancel in OverviewView', () => {
    const onUpdateDocMeta = vi.fn();
    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={SAMPLE_UNREAL_CL}
          isAuthorMode={true}
          onStartTrace={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={vi.fn()}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
          onUpdateDocMeta={onUpdateDocMeta}
        />
      </ClarityTooltipProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Edit Summary/i }));
    const titleInput = screen.getByLabelText('Briefing Title') as HTMLInputElement;
    const summaryInput = screen.getByLabelText('Plain-English Summary') as HTMLTextAreaElement;
    const authorInput = screen.getByLabelText('Author') as HTMLInputElement;

    fireEvent.change(titleInput, { target: { value: 'Updated Dash Sync Briefing' } });
    fireEvent.change(summaryInput, { target: { value: 'Packs dash state into SavedMove.' } });
    fireEvent.change(authorInput, { target: { value: 'Jordan' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Details/i }));

    expect(onUpdateDocMeta).toHaveBeenCalledWith({
      title: 'Updated Dash Sync Briefing',
      summary: 'Packs dash state into SavedMove.',
      author: 'Jordan',
    });

    // Cancel discards draft edits without calling onUpdateDocMeta again
    fireEvent.click(screen.getByRole('button', { name: /Edit Summary/i }));
    fireEvent.change(screen.getByLabelText('Briefing Title'), { target: { value: 'Temporary' } });
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(onUpdateDocMeta).toHaveBeenCalledTimes(1);
  });

  it('renders OverviewFootprintCard full-width for a diff-only CL without Architecture or Glossary', () => {
    const diffOnlyDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      id: 'doc-diff-only',
      concepts: [],
      conceptProposals: [],
      glossary: [],
      changeMap: undefined,
    };

    const { container } = render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={diffOnlyDoc}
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

    const footprint = screen.getByTestId('overview-guided-reading-path');
    expect(footprint).toBeTruthy();
    expect(footprint.parentElement?.className ?? '').not.toContain('lg:col-span-7');
    // Split cockpit has zero stray 12-col grid spans; Triage landmark renders cleanly
    expect(container.querySelectorAll('.lg\\:col-span-7')).toHaveLength(0);
    expect(container.querySelector('[data-scroll-landmark="Triage"]')).not.toBeNull();
  });

  it('keeps Hero CTA authoritative for follow-up files, marks Follow-up in OverviewFootprintCard without duplicate CTA, and wires Concepts Awaiting Confirmation to openProposals', () => {
    const onOpenConcepts = vi.fn();
    const onJumpToFile = vi.fn();
    const onOpenAudit = vi.fn();
    const followUpFile = SAMPLE_UNREAL_CL.files[0];
    const otherFiles = SAMPLE_UNREAL_CL.files.slice(1).map((f) => f.id);

    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={SAMPLE_UNREAL_CL}
          isAuthorMode={true}
          reviewSession={{
            checkedFileIds: otherFiles,
            needsFollowUpFileIds: [followUpFile.id],
            checkedConceptIds: [],
            verdict: 'comment',
            exportFormat: 'github',
            reviewerNotes: '',
          }}
          onStartTrace={vi.fn()}
          onJumpToFile={onJumpToFile}
          onOpenConcepts={onOpenConcepts}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={onOpenAudit}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Hero CTA guides the reviewer directly to the follow-up file instead of claiming all files are reviewed
    const heroCta = screen.getByTestId('overview-primary-next-action');
    expect(heroCta.textContent).toContain('Review Follow-Up');
    fireEvent.click(heroCta);
    expect(onJumpToFile).toHaveBeenCalledWith(followUpFile.id);

    // OverviewFootprintCard omits duplicate Next Follow-Up File CTA, labels the follow-up row, and keeps Full Change Map navigation
    const footprint = screen.getByTestId('overview-guided-reading-path');
    expect(within(footprint).queryByRole('button', { name: /Next Follow-Up File/i })).toBeNull();
    expect(within(footprint).queryByText(/All \d+ reviewed/i)).toBeNull();
    expect(within(footprint).getByRole('heading', { level: 2, name: /Changelist Footprint/i })).toBeTruthy();
    const followUpRow = within(footprint).getByTitle(`Open ${followUpFile.path} in Diff Browser`);
    expect(within(followUpRow).getByText('Follow-up')).toBeTruthy();
    fireEvent.click(followUpRow);
    expect(onJumpToFile).toHaveBeenCalledTimes(2);
    expect(onJumpToFile).toHaveBeenLastCalledWith(followUpFile.id);

    // Duplicate Cross-File Impact Preview is omitted from Overview in favor of Full Change Map link
    expect(screen.queryByRole('region', { name: 'Cross-File Impact Preview' })).toBeNull();
    fireEvent.click(within(footprint).getByRole('button', { name: /Full Change Map/i }));
    expect(onOpenAudit).toHaveBeenCalledWith('change-map');

    // Clicking "Concepts Awaiting Confirmation" requests opening the proposal queue
    const proposalsBtn = screen.getByRole('button', { name: /Concepts Awaiting Confirmation/i });
    fireEvent.click(proposalsBtn);
    expect(onOpenConcepts).toHaveBeenCalledWith(undefined, { openProposals: true });
  });
});

describe('ConceptsView — Search, Focus Orientation, Block Quick-Jump & Peek Drawers', () => {
  it('supports sidebar search, explicit clear button, Escape clear, zero-match focus reset, and re-clicking the active concept', () => {
    setViewportWidth(1280);
    const onSelectConcept = vi.fn();

    render(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={SAMPLE_UNREAL_CL}
          selectedConceptId={SAMPLE_UNREAL_CL.concepts[0].id}
          isAuthorMode={true}
          proposalsOpenNonce={1}
          generatingProposalId={null}
          onSelectConcept={onSelectConcept}
          onApproveProposal={vi.fn()}
          onDismissProposal={vi.fn()}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const sidebar = screen.getByRole('complementary', { name: 'Concept library' });

    // proposalsOpenNonce opens the proposal queue details element
    const proposalsDetails = sidebar.querySelector('details');
    expect(proposalsDetails?.open).toBe(true);

    // Search by related file / keyword + explicit clear button
    const searchInput = within(sidebar).getByRole('searchbox', { name: 'Search concepts' });
    fireEvent.change(searchInput, { target: { value: 'Ring Buffers' } });
    expect(within(sidebar).getByText('1 of 2 concepts shown')).toBeTruthy();

    const clearBtn = within(sidebar).getByRole('button', { name: 'Clear concept search' });
    fireEvent.click(clearBtn);
    expect((searchInput as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(searchInput);

    // Zero-match state + "Show all concepts" restores focus to search input
    fireEvent.change(searchInput, { target: { value: 'nonexistent-topic-xyz' } });
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Show all concepts' }));
    expect((searchInput as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(searchInput);

    // Escape clears active search query
    fireEvent.change(searchInput, { target: { value: 'FPredictionKey' } });
    fireEvent.keyDown(searchInput, { key: 'Escape' });
    expect((searchInput as HTMLInputElement).value).toBe('');

    // Re-clicking the already-active concept scrolls & focuses the concept h1
    const activeBtn = sidebar.querySelector('button[aria-current="true"]') as HTMLButtonElement;
    expect(activeBtn).toBeTruthy();
    fireEvent.click(activeBtn);
    const detailsHeading = screen.getByRole('heading', {
      level: 1,
      name: SAMPLE_UNREAL_CL.concepts[0].title,
    });
    expect(document.activeElement).toBe(detailsHeading);
  });

  it('expands a collapsed block via Jump to a block and focuses its h3 heading rather than the Collapse button', () => {
    setViewportWidth(1280);
    saveReadingDepth('skim');

    render(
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
          onJumpToTraceStep={vi.fn()}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Skim mode folds "Why This Matters in This Change" behind an h2 disclosure button
    const whyHeading = screen.getByRole('heading', { level: 2, name: /Why This Matters in This Change/i });
    const whyToggle = within(whyHeading).getByRole('button', { name: /Why This Matters in This Change/i });
    expect(whyToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(whyToggle);
    expect(whyToggle.getAttribute('aria-expanded')).toBe('true');

    // Jump to block #0 (mental model, collapsed in skim mode)
    const outlineNav = screen.getByRole('navigation', { name: 'Quick-jump block outline' });
    const firstJumpBtn = within(outlineNav).getAllByRole('button')[0];
    fireEvent.click(firstJumpBtn);

    const blockEl = document.getElementById(`${SAMPLE_UNREAL_CL.concepts[0].id}-block-0`);
    expect(blockEl).toBeTruthy();
    const h3 = blockEl!.querySelector('h3');
    expect(h3).toBeTruthy();
    // Focus lands on the block heading, never the Collapse toggle button
    expect(document.activeElement).toBe(h3);
    expect(document.activeElement?.textContent).not.toContain('Collapse');
    // No duplicate "Mental Model ·" prefix inside collapsible shell
    expect(h3!.textContent).not.toMatch(/^Mental Model\s*·/i);

    // No h4 headings inside concept learning blocks (h1 -> h2 -> h3 hierarchy preserved)
    const detailsRegion = screen.getByRole('region', { name: 'Concept details' });
    expect(detailsRegion.querySelectorAll('h4').length).toBe(0);
  });

  it('supports mobile Prev/Next concept navigation and auto-closes peek drawers when Connected Context collapses', () => {
    setViewportWidth(390);
    const onSelectConcept = vi.fn();

    render(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={SAMPLE_UNREAL_CL}
          selectedConceptId={SAMPLE_UNREAL_CL.concepts[0].id}
          isAuthorMode={false}
          generatingProposalId={null}
          onSelectConcept={onSelectConcept}
          onApproveProposal={vi.fn()}
          onDismissProposal={vi.fn()}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Mobile nav displays 1 of 2 and advances without stealing keyboard focus off the toolbar button
    const nav = screen.getByRole('navigation', { name: 'Concept navigation' });
    expect(within(nav).getByText('1 of 2')).toBeTruthy();
    const nextBtn = within(nav).getByRole('button', { name: /Next concept:/i });
    nextBtn.focus();
    fireEvent.click(nextBtn);
    expect(onSelectConcept).toHaveBeenCalledWith(SAMPLE_UNREAL_CL.concepts[1].id);
    expect(document.activeElement).toBe(nextBtn);

    // Open Connected Context, open inline file & trace-step previews, then collapse -> peeks auto-close
    const connectedSection = screen.getByRole('region', { name: 'Connected Context' });
    const contextToggle = within(connectedSection).getByRole('button', { name: /Connected Context/i });
    fireEvent.click(contextToggle);
    const filePeekBtn = within(connectedSection).getByRole('button', {
      name: /ParryGameplayAbility\.cpp/i,
    });
    fireEvent.click(filePeekBtn);
    expect(screen.getByRole('button', { name: 'Close file preview' })).toBeTruthy();

    // Switch to a trace step inline preview
    const traceStepBtn = within(connectedSection).getAllByRole('button').find((btn) =>
      btn.textContent?.includes(':')
    );
    expect(traceStepBtn).toBeTruthy();
    fireEvent.click(traceStepBtn!);
    expect(screen.getByRole('button', { name: 'Close trace step preview' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close file preview' })).toBeNull();

    // Collapsing Connected Context auto-closes active inline peek drawer
    fireEvent.click(contextToggle);
    expect(screen.queryByRole('button', { name: 'Close trace step preview' })).toBeNull();
  });

  it('preserves manual collapse of Proposed concepts across search re-renders and resets conceptProposalsReq on tab switch or document reset', () => {
    setViewportWidth(1280);
    const { rerender } = render(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={SAMPLE_UNREAL_CL}
          selectedConceptId={SAMPLE_UNREAL_CL.concepts[0].id}
          isAuthorMode={true}
          startWithProposals={true}
          proposalsOpenNonce={1}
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

    const sidebar = screen.getByRole('complementary', { name: 'Concept library' });
    const details = sidebar.querySelector('details') as HTMLDetailsElement;
    expect(details.open).toBe(true);

    // Manually collapse Proposed concepts and type in the search input — must stay collapsed
    details.open = false;
    fireEvent(details, new Event('toggle'));
    const searchInput = within(sidebar).getByRole('searchbox', { name: 'Search concepts' });
    fireEvent.change(searchInput, { target: { value: 'FSavedMove' } });
    expect(details.open).toBe(false);

    // A new proposalsOpenNonce re-opens the drawer explicitly
    rerender(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={SAMPLE_UNREAL_CL}
          selectedConceptId={SAMPLE_UNREAL_CL.concepts[0].id}
          isAuthorMode={true}
          startWithProposals={true}
          proposalsOpenNonce={2}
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
    expect(details.open).toBe(true);

    // Workspace shell clears conceptProposalsReq when leaving Concepts or resetting document
    const { result } = renderHook(() =>
      useWorkspaceNavigation(SAMPLE_UNREAL_CL, { syncHash: false })
    );
    act(() => {
      result.current.handleOpenConcepts(undefined, { openProposals: true });
    });
    expect(result.current.activeTab).toBe('concepts');
    expect(result.current.conceptProposalsReq).toBeGreaterThan(0);

    act(() => {
      result.current.setActiveTab('overview');
    });
    expect(result.current.conceptProposalsReq).toBe(0);

    act(() => {
      result.current.handleOpenConcepts(undefined, { openProposals: true });
    });
    expect(result.current.conceptProposalsReq).toBeGreaterThan(0);
    act(() => {
      result.current.resetForDocument({ ...SAMPLE_UNREAL_CL, id: 'doc-next' });
    });
    expect(result.current.conceptProposalsReq).toBe(0);
  });

  it('covers Concept authoring metadata edits, circular prerequisite guard, delete confirmation, and ConceptConfirmationGate actions', () => {
    setViewportWidth(1280);
    const onUpdateConcept = vi.fn();
    const onDeleteConcept = vi.fn();
    const onApproveProposal = vi.fn();
    const onDismissProposal = vi.fn();
    const onAddCustomProposal = vi.fn();

    // Concept 2 already has Concept 1 as a prerequisite -> selecting Concept 2 as prereq of Concept 1 would cycle
    const cyclicDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      concepts: [
        SAMPLE_UNREAL_CL.concepts[0],
        {
          ...SAMPLE_UNREAL_CL.concepts[1],
          prerequisites: [SAMPLE_UNREAL_CL.concepts[0].id],
        },
      ],
    };

    render(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={cyclicDoc}
          selectedConceptId={cyclicDoc.concepts[0].id}
          isAuthorMode={true}
          startWithProposals={true}
          proposalsOpenNonce={1}
          generatingProposalId={null}
          onSelectConcept={vi.fn()}
          onApproveProposal={onApproveProposal}
          onDismissProposal={onDismissProposal}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={onAddCustomProposal}
          onUpdateConcept={onUpdateConcept}
          onDeleteConcept={onDeleteConcept}
          onJumpToTraceStep={vi.fn()}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // ConceptConfirmationGate: add custom proposal, approve, and dismiss
    const sidebar = screen.getByRole('complementary', { name: 'Concept library' });
    fireEvent.click(within(sidebar).getByRole('button', { name: /Add Topic/i }));
    fireEvent.change(within(sidebar).getByLabelText('Concept title'), {
      target: { value: 'Replication Graph' },
    });
    fireEvent.change(within(sidebar).getByLabelText('Why reviewers should learn this concept'), {
      target: { value: 'Explains relevance batching.' },
    });
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Add Proposal' }));
    expect(onAddCustomProposal).toHaveBeenCalledWith(
      'Replication Graph',
      'Explains relevance batching.'
    );

    const firstProposal = cyclicDoc.conceptProposals.find((p) => p.status === 'pending')!;
    fireEvent.click(within(sidebar).getAllByRole('button', { name: /Confirm & Explain/i })[0]);
    expect(onApproveProposal).toHaveBeenCalledWith(firstProposal);
    fireEvent.click(
      within(sidebar).getByRole('button', { name: `Skip this concept: ${firstProposal.title}` })
    );
    expect(onDismissProposal).toHaveBeenCalledWith(firstProposal.id);

    // Inline Edit Concept: open collapsed Linked Context disclosure; circular prerequisite button is disabled; editing title calls onUpdateConcept
    fireEvent.click(screen.getByRole('button', { name: /Edit Concept/i }));
    const linkedDetails = screen.getByText(/Linked Context/i).closest('details') as HTMLDetailsElement;
    expect(linkedDetails).toBeTruthy();
    linkedDetails.open = true;
    const prereqGroup = screen.getByRole('group', { name: 'Concept prerequisites' });
    const cyclicBtn = within(prereqGroup).getByRole('button', {
      name: new RegExp(cyclicDoc.concepts[1].title.slice(0, 20)),
    }) as HTMLButtonElement;
    expect(cyclicBtn.disabled).toBe(true);

    const titleField = screen.getByLabelText('Concept title') as HTMLInputElement;
    fireEvent.change(titleField, { target: { value: 'Refined Prediction Model' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
    expect(onUpdateConcept).toHaveBeenCalledWith(
      expect.objectContaining({ id: cyclicDoc.concepts[0].id, title: 'Refined Prediction Model' })
    );

    // Delete Concept opens ConfirmDialog and invokes onDeleteConcept on confirmation
    fireEvent.click(screen.getByRole('button', { name: /Delete Concept/i }));
    const dialog = screen.getByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete Concept' }));
    expect(onDeleteConcept).toHaveBeenCalledWith(cyclicDoc.concepts[0].id);
  });

  it('hides 0/0 controls in empty InteractiveFlowCard and exposes aria-expanded/aria-controls on CalloutCard reveal buttons', () => {
    render(
      <>
        <InteractiveFlowCard type="interactive-flow" title="Empty Flow" lanes={[]} stages={[]} />
        <CalloutCard
          type="callout"
          variant="check"
          title="Quick Check"
          body="Why pack dash flags?"
          answer="So client and server simulate the same physics frame."
        />
      </>
    );

    expect(screen.getByText('No flow stages available.')).toBeTruthy();
    expect(screen.queryByText('0/0')).toBeNull();

    const revealBtn = screen.getByRole('button', { name: /Reveal answer/i });
    expect(revealBtn.getAttribute('aria-expanded')).toBe('false');
    const panelId = revealBtn.getAttribute('aria-controls');
    expect(panelId).toBeTruthy();
    // aria-controls points to an existing hidden panel even before expansion
    const answerPanel = document.getElementById(panelId!);
    expect(answerPanel).toBeTruthy();
    expect(answerPanel?.hidden).toBe(true);

    fireEvent.click(revealBtn);
    const hideBtn = screen.getByRole('button', { name: /Hide answer/i });
    expect(hideBtn.getAttribute('aria-expanded')).toBe('true');
    expect(answerPanel?.hidden).toBe(false);
  });

  it('preserves per-tab scrollTop across synchronous and lazy tab switches without post-commit clobbering, and aligns tabpanel aria-labelledby at 1024px vs 1280px', async () => {
    function ScrollHarness({ initialDocId = 'doc-1' }: { initialDocId?: string }) {
      const workspaceRef = useRef<HTMLDivElement>(null);
      const [activeTab, setActiveTab] = useState<TabId>('overview');
      const [docId, setDocId] = useState(initialDocId);
      const [lazyReady, setLazyReady] = useState(true);
      const isWideNav = useIsDesktop('(min-width: 1280px)');
      useTabScrollPreservation(workspaceRef, activeTab, docId, false);

      return (
        <ClarityTooltipProvider>
          <WorkspaceNavTabs
            variant="desktop"
            activeTab={activeTab}
            tabBadges={{ overview: 0, concepts: 3, flow: 0, diff: 0, debugger: 0, audit: 0, qa: 1 }}
            onSelectTab={setActiveTab}
          />
          <WorkspaceNavTabs
            variant="mobile"
            activeTab={activeTab}
            tabBadges={{ overview: 0, concepts: 3, flow: 0, diff: 0, debugger: 0, audit: 0, qa: 1 }}
            onSelectTab={setActiveTab}
          />
          <button type="button" onClick={() => setDocId('doc-2')}>
            Switch Doc
          </button>
          <button type="button" onClick={() => setLazyReady((v) => !v)}>
            Toggle Lazy
          </button>
          <div
            ref={workspaceRef}
            role="tabpanel"
            aria-labelledby={isWideNav ? `nav-tab-${activeTab}` : `nav-tab-mobile-${activeTab}`}
          >
            {activeTab === 'overview' && (
              <div data-testid="overview-pane" data-scroll-primary="true" />
            )}
            {activeTab === 'concepts' && lazyReady && (
              <div data-testid="concepts-pane" data-scroll-primary="true" />
            )}
          </div>
        </ClarityTooltipProvider>
      );
    }

    // 1. At 1024px (< 1280px xl breakpoint), tabpanel references nav-tab-mobile-*
    setViewportWidth(1024);
    const { unmount } = render(<ScrollHarness />);
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(
      'nav-tab-mobile-overview'
    );
    // Non-audit tab badges expose accessible qualifiers
    expect(screen.getAllByText(/pending concept proposals/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/unanswered question/i).length).toBeGreaterThan(0);

    // Scroll Overview to 320px, switch to Concepts, scroll Concepts to 180px, switch back to Overview
    const overviewPane = screen.getByTestId('overview-pane');
    overviewPane.scrollTop = 320;
    fireEvent.scroll(overviewPane);

    fireEvent.click(screen.getAllByRole('tab', { name: /Concepts/i })[0]);
    const conceptsPane = screen.getByTestId('concepts-pane');
    expect(conceptsPane.scrollTop).toBe(0);
    conceptsPane.scrollTop = 180;
    fireEvent.scroll(conceptsPane);

    // Returning to Overview restores exact 320px scrollTop (never clobbered to 0)
    fireEvent.click(screen.getAllByRole('tab', { name: /Overview/i })[0]);
    expect(screen.getByTestId('overview-pane').scrollTop).toBe(320);

    // Lazy Concepts mount restores exact 180px scrollTop once mounted via MutationObserver
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Lazy' }));
    fireEvent.click(screen.getAllByRole('tab', { name: /Concepts/i })[0]);
    expect(screen.queryByTestId('concepts-pane')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Lazy' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId('concepts-pane').scrollTop).toBe(180);

    // Switching document clears saved scroll positions
    fireEvent.click(screen.getByRole('button', { name: 'Switch Doc' }));
    fireEvent.click(screen.getAllByRole('tab', { name: /Overview/i })[0]);
    expect(screen.getByTestId('overview-pane').scrollTop).toBe(0);
    unmount();

    // 2. At 1280px (xl breakpoint), tabpanel references desktop nav-tab-*
    setViewportWidth(1280);
    render(<ScrollHarness />);
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('nav-tab-overview');
  });
});
