// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile, CodeLine } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { OverviewView } from '@/components/OverviewView';
import { OverviewGlossarySection } from '@/components/overview/OverviewGlossarySection';
import { CommandPalette } from '@/components/CommandPalette';
import { CalloutCard } from '@/components/learning/ImageAndCalloutCards';
import { PresentationMode } from '@/components/PresentationMode';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

function makeMultiHunkSymbolLines(): CodeLine[] {
  const lines: CodeLine[] = [];
  for (let i = 1; i <= 32; i++) {
    if (i === 2) {
      lines.push({
        lineNumber: 2,
        oldLineNumber: 2,
        text: 'export function computeTax(amount: number): number {',
        change: 'context',
      });
    } else if (i === 5) {
      lines.push({
        lineNumber: 5,
        oldLineNumber: 5,
        text: '  const rate = 0.05;',
        change: 'removed',
      });
      lines.push({
        lineNumber: 5,
        text: '  const rate = 0.08;',
        change: 'added',
      });
    } else if (i === 6) {
      lines.push({
        lineNumber: 6,
        text: '  return Math.round(amount * rate * 100) / 100;',
        change: 'added',
      });
    } else if (i === 21) {
      lines.push({
        lineNumber: 21,
        oldLineNumber: 20,
        text: 'export function applyDiscount(total: number, pct: number): number {',
        change: 'context',
      });
    } else if (i === 25) {
      lines.push({
        lineNumber: 25,
        oldLineNumber: 24,
        text: '  const clamped = Math.max(0, Math.min(1, pct));',
        change: 'added',
      });
    } else if (i === 26) {
      lines.push({
        lineNumber: 26,
        oldLineNumber: 24,
        text: '  return total * (1 - clamped);',
        change: 'added',
      });
    } else {
      lines.push({
        lineNumber: i,
        oldLineNumber: i > 6 ? i - 1 : i,
        text: `  // unchanged context line ${i}`,
        change: 'context',
      });
    }
  }
  return lines;
}

function makeTestDoc(
  files: CodeFile[],
  overrides: Partial<ClarityDocument> = {}
): ClarityDocument {
  return {
    ...SAMPLE_UNREAL_CL,
    id: 'cycle2-ui-test-doc',
    files,
    traces: [],
    qa: [],
    assumptions: [],
    changeMap: undefined,
    ...overrides,
  };
}

describe('Cycle 2 UI — DiffBrowserView Guided Navigation & Related Files', () => {
  it('navigates unfiltered files with [ / ] in orderFilesByCategory order (core -> wiring -> config -> test)', () => {
    const onSelectFileId = vi.fn();
    const files: CodeFile[] = [
      {
        id: 'file-test',
        path: 'tests/pricing.test.ts',
        language: 'typescript',
        category: 'test',
        status: 'modified',
        additions: 4,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'expect(computeTax(100)).toBe(8);', change: 'added' }],
      },
      {
        id: 'file-config',
        path: 'config/pricing.json',
        language: 'json',
        category: 'config',
        status: 'modified',
        additions: 2,
        deletions: 0,
        lines: [{ lineNumber: 1, text: '{ "taxRate": 0.08 }', change: 'added' }],
      },
      {
        id: 'file-wiring',
        path: 'src/routes/pricingRouter.ts',
        language: 'typescript',
        category: 'wiring',
        status: 'modified',
        additions: 5,
        deletions: 1,
        lines: [{ lineNumber: 1, text: 'router.get("/price", handlePrice);', change: 'added' }],
      },
      {
        id: 'file-core',
        path: 'src/core/pricingEngine.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 8,
        deletions: 2,
        lines: [{ lineNumber: 1, text: 'export function computeTax() {}', change: 'added' }],
      },
    ];

    const doc = makeTestDoc(files);

    function Harness() {
      const [activeId, setActiveId] = useState<string | undefined>(undefined);
      return (
        <ClarityTooltipProvider>
          <DiffBrowserView
            doc={doc}
            activeFileId={activeId}
            checkedFileIds={new Set()}
            onSelectFileId={(id) => {
              onSelectFileId(id);
              setActiveId(id);
            }}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onOpenAuditRisks={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
    }

    render(<Harness />);

    // Initial file should be core (first in category order)
    const navGroup = screen.getByRole('group', { name: /file navigation/i });
    expect(navGroup.textContent).toMatch(/file\s*1\s*of\s*\/?\s*4/i);

    // Step forward with ] through wiring -> config -> test
    fireEvent.keyDown(window, { key: ']' });
    expect(onSelectFileId).toHaveBeenLastCalledWith('file-wiring');

    fireEvent.keyDown(window, { key: ']' });
    expect(onSelectFileId).toHaveBeenLastCalledWith('file-config');

    fireEvent.keyDown(window, { key: ']' });
    expect(onSelectFileId).toHaveBeenLastCalledWith('file-test');

    // Step backward with [ through config -> wiring -> core
    fireEvent.keyDown(window, { key: '[' });
    expect(onSelectFileId).toHaveBeenLastCalledWith('file-config');

    fireEvent.keyDown(window, { key: '[' });
    expect(onSelectFileId).toHaveBeenLastCalledWith('file-wiring');

    fireEvent.keyDown(window, { key: '[' });
    expect(onSelectFileId).toHaveBeenLastCalledWith('file-core');
  });

  it('shows remaining reading minutes in the Guided Review Path Bar and jumps to the highest-priority unreviewed critical file', () => {
    const onSelectFileId = vi.fn();
    const files: CodeFile[] = [
      {
        id: 'file-wiring',
        path: 'src/routes/router.ts',
        language: 'typescript',
        category: 'wiring',
        status: 'modified',
        additions: 20,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'export const routes = [];', change: 'added' }],
      },
      {
        id: 'file-critical-low',
        path: 'src/core/helper.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 15,
        deletions: 5,
        lines: [{ lineNumber: 1, text: 'export function helper() {}', change: 'added' }],
      },
      {
        id: 'file-critical-top',
        path: 'src/core/authValidator.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 40,
        deletions: 10,
        lines: [{ lineNumber: 1, text: 'export function verifyJwt() {}', change: 'added' }],
      },
    ];

    const doc = makeTestDoc(files, {
      assumptions: [
        {
          id: 'risk-top-1',
          statement: 'JWT signature verified before decoding payload.',
          category: 'security',
          severity: 'high',
          ifViolated: 'Arbitrary forged tokens accepted.',
          guardOrMitigation: 'Verify HMAC before parse.',
          status: 'flagged',
          anchor: { fileId: 'file-critical-top', startLine: 1 },
        },
        {
          id: 'risk-top-2',
          statement: 'Token expiry enforced with clock skew bound.',
          category: 'security',
          severity: 'high',
          ifViolated: 'Expired tokens remain valid.',
          guardOrMitigation: 'Check exp claim.',
          status: 'flagged',
          anchor: { fileId: 'file-critical-top', startLine: 1 },
        },
        {
          id: 'risk-low-1',
          statement: 'Helper handles empty input safely.',
          category: 'correctness',
          severity: 'high',
          ifViolated: 'Throws on empty string.',
          guardOrMitigation: 'Guard empty input.',
          status: 'flagged',
          anchor: { fileId: 'file-critical-low', startLine: 1 },
        },
      ],
    });

    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-wiring"
          checkedFileIds={new Set()}
          onSelectFileId={onSelectFileId}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onOpenAuditRisks={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const guidedBar = screen.getByTestId('diff-guided-review-bar');
    expect(guidedBar.textContent).toMatch(/~\d+\s*min left/i);

    const nextCriticalBtn = within(guidedBar).getByTestId('diff-next-critical-btn');
    expect(nextCriticalBtn.textContent).toMatch(/next (todo|open risk) file/i);
    expect(nextCriticalBtn.textContent).toMatch(/authValidator\.ts/i);

    fireEvent.click(nextCriticalBtn);
    expect(onSelectFileId).toHaveBeenCalledWith('file-critical-top');
  });

  it('renders Related Changed Files in DiffInspectorPane with sibling badges and calls onSelectFileId when clicked', () => {
    const onSelectFileId = vi.fn();
    const files: CodeFile[] = [
      {
        id: 'file-dash-cpp',
        path: 'Source/Movement/DashAction.cpp',
        language: 'cpp',
        category: 'core',
        status: 'modified',
        additions: 12,
        deletions: 3,
        lines: [{ lineNumber: 1, text: 'void FDashAction::Execute() {}', change: 'added' }],
      },
      {
        id: 'file-dash-h',
        path: 'Source/Movement/DashAction.h',
        language: 'cpp',
        category: 'wiring',
        status: 'modified',
        additions: 4,
        deletions: 1,
        lines: [{ lineNumber: 1, text: 'struct FDashAction { void Execute(); };', change: 'added' }],
      },
      {
        id: 'file-dash-test',
        path: 'Tests/Movement/DashAction.test.cpp',
        language: 'cpp',
        category: 'test',
        status: 'modified',
        additions: 18,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'TEST(DashAction, Executes) {}', change: 'added' }],
      },
    ];

    const doc = makeTestDoc(files);

    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-dash-cpp"
          checkedFileIds={new Set()}
          onSelectFileId={onSelectFileId}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onOpenAuditRisks={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const relatedSection = screen.getByTestId('related-changed-files');
    const relatedToggle = within(relatedSection).getByRole('button', {
      name: /Related Changed Files/i,
    });
    expect(relatedToggle.getAttribute('aria-expanded')).toBe('false');
    expect(within(relatedSection).queryByRole('button', { name: /DashAction\.h/i })).toBeNull();

    fireEvent.click(relatedToggle);
    expect(relatedToggle.getAttribute('aria-expanded')).toBe('true');
    expect(relatedSection.textContent).toMatch(/Header \/ Impl/i);
    expect(relatedSection.textContent).toMatch(/Test counterpart/i);

    const headerPill = within(relatedSection).getByRole('button', {
      name: /DashAction\.h/i,
    });
    fireEvent.click(headerPill);
    expect(onSelectFileId).toHaveBeenCalledWith('file-dash-h');

    // Switching files resets Related Changed Files back to collapsed; re-expand to navigate again
    const resetToggle = within(relatedSection).getByRole('button', {
      name: /Related Changed Files/i,
    });
    expect(resetToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(resetToggle);
    expect(resetToggle.getAttribute('aria-expanded')).toBe('true');

    const testPill = within(relatedSection).getByRole('button', {
      name: /DashAction\.test\.cpp/i,
    });
    fireEvent.click(testPill);
    expect(onSelectFileId).toHaveBeenCalledWith('file-dash-test');
  });
});

describe('Cycle 2 UI — CodeViewport, UnifiedDiffPane & DebuggerModals Hunk Workflows', () => {
  it('renders Change-Heat Minimap segments and Symbol-Jump Pills, and clicking a pill focuses that hunk’s first changed line', () => {
    const file: CodeFile = {
      id: 'file-pricing',
      path: 'src/core/pricing.ts',
      language: 'typescript',
      category: 'core',
      status: 'modified',
      additions: 4,
      deletions: 1,
      lines: makeMultiHunkSymbolLines(),
    };
    const doc = makeTestDoc([file]);

    const { container } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId={file.id}
          checkedFileIds={new Set()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onOpenAuditRisks={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const strip = screen.getByTestId('hunk-navigation-strip');
    const minimap = within(strip).getByRole('group', { name: /change heat minimap/i });
    const minimapButtons = within(minimap).getAllByRole('button');
    expect(minimapButtons.length).toBe(2);

    // Symbol-jump pills live inside the on-demand hunk popover triggered by the hunk counter
    expect(screen.queryByTestId('hunk-jump-popover')).toBeNull();
    const hunkCounter = container.querySelector('[data-hunk-counter="true"]') as HTMLButtonElement;
    expect(hunkCounter).toBeTruthy();
    expect(hunkCounter.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(hunkCounter);
    expect(hunkCounter.getAttribute('aria-expanded')).toBe('true');

    const popover = screen.getByTestId('hunk-jump-popover');
    const firstPill = within(popover).getByRole('button', {
      name: /jump to hunk 1.*computeTax/i,
    });
    const secondPill = within(popover).getByRole('button', {
      name: /jump to hunk 2.*applyDiscount/i,
    });
    expect(firstPill.textContent).toMatch(/computeTax/);
    expect(firstPill.textContent).toMatch(/L2/);
    expect(secondPill.textContent).toMatch(/applyDiscount/);
    expect(secondPill.textContent).toMatch(/L22/);

    // Clicking the second symbol-jump pill focuses hunk 2's first changed line (L25) and closes popover
    fireEvent.click(secondPill);
    expect(screen.queryByTestId('hunk-jump-popover')).toBeNull();
    expect(hunkCounter.getAttribute('aria-expanded')).toBe('false');

    // Viewport live region announces the focused hunk and its first changed line (25)
    const viewportStatus = container.querySelector('[data-viewport-status="true"]');
    expect(viewportStatus?.textContent).toMatch(/hunk 2 of 2.*applyDiscount.*line 25/i);

    // Re-opening the hunk popover reflects the active hunk's aria-pressed state
    fireEvent.click(hunkCounter);
    const reopenedPopover = screen.getByTestId('hunk-jump-popover');
    const reopenedFirstPill = within(reopenedPopover).getByRole('button', {
      name: /jump to hunk 1.*computeTax/i,
    });
    const reopenedSecondPill = within(reopenedPopover).getByRole('button', {
      name: /jump to hunk 2.*applyDiscount/i,
    });
    expect(reopenedSecondPill.getAttribute('aria-pressed')).toBe('true');
    expect(reopenedFirstPill.getAttribute('aria-pressed')).toBe('false');
  });

  it('invokes onAskAboutCode with file path, line range, symbol context, and diff snippet when clicking hunk Ask AI', () => {
    const onAskAboutCode = vi.fn();
    const file: CodeFile = {
      id: 'file-pricing',
      path: 'src/core/pricing.ts',
      language: 'typescript',
      category: 'core',
      status: 'modified',
      additions: 4,
      deletions: 1,
      lines: makeMultiHunkSymbolLines(),
    };
    const doc = makeTestDoc([file]);

    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId={file.id}
          checkedFileIds={new Set()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onOpenAuditRisks={vi.fn()}
          onAskAboutCode={onAskAboutCode}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const askAiBtn = screen.getByRole('button', { name: /ask ai about hunk L2-L9/i });
    fireEvent.click(askAiBtn);

    expect(onAskAboutCode).toHaveBeenCalledTimes(1);
    const [prompt, contextLabel] = onAskAboutCode.mock.calls[0];
    expect(prompt).toContain('src/core/pricing.ts');
    expect(prompt).toMatch(/L2[-–]L9|lines?\s+2[-–]9/i);
    expect(prompt).toContain('computeTax');
    expect(prompt).toContain('const rate = 0.08;');
    expect(contextLabel).toContain('pricing.ts');
    expect(contextLabel).toMatch(/L2[-–]L?9/);
    expect(contextLabel).toContain('computeTax');
  });

  it('opens DebuggerModals with L<start>–L<end> hunk context and creates a multi-line hunk-anchored CodeAnchor on submit', () => {
    const onCreateQaInline = vi.fn();
    const file: CodeFile = {
      id: 'file-pricing',
      path: 'src/core/pricing.ts',
      language: 'typescript',
      category: 'core',
      status: 'modified',
      additions: 4,
      deletions: 1,
      lines: makeMultiHunkSymbolLines(),
    };
    const doc = makeTestDoc([file]);

    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId={file.id}
          checkedFileIds={new Set()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onOpenAuditRisks={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
          onCreateQaInline={onCreateQaInline}
        />
      </ClarityTooltipProvider>
    );

    const addNoteBtn = screen.getByRole('button', { name: /add hunk note L22-L29/i });
    fireEvent.click(addNoteBtn);

    // Modal displays L22–L29 range and hunk context banner
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toMatch(/L22–L29/);
    const hunkContext = within(dialog).getByTestId('inline-qa-hunk-context');
    expect(hunkContext.textContent).toContain('applyDiscount');

    // Fill question and submit
    const questionInput = within(dialog).getByLabelText(/question or review note/i);
    fireEvent.change(questionInput, {
      target: { value: 'Should applyDiscount guard against NaN percentages?' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /save note/i }));

    expect(onCreateQaInline).toHaveBeenCalledTimes(1);
    const created = onCreateQaInline.mock.calls[0][0];
    expect(created.question).toBe('Should applyDiscount guard against NaN percentages?');
    expect(created.anchor).toMatchObject({
      fileId: 'file-pricing',
      filePath: 'src/core/pricing.ts',
      startLine: 22,
      endLine: 29,
    });
    expect(created.tags).toContain('hunk-anchored');
  });
});

describe('Cycle 2 UI — OverviewView Guided Reading Path & Cognitive Budget', () => {
  it('renders compact remaining minutes and reviewed count, shows the >60m cognitive-fatigue alert badge, omits duplicate Footprint CTA, and opens the next unreviewed critical file', () => {
    const onJumpToFile = vi.fn();
    const files: CodeFile[] = [
      {
        id: 'file-heavy-core',
        path: 'src/core/replicationEngine.cpp',
        language: 'cpp',
        category: 'core',
        status: 'modified',
        additions: 420,
        deletions: 230,
        lines: [{ lineNumber: 1, text: 'void ReplicateFrame() {}', change: 'added' }],
      },
      {
        id: 'file-small-wiring',
        path: 'src/wiring/replicationHooks.cpp',
        language: 'cpp',
        category: 'wiring',
        status: 'modified',
        additions: 20,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'void RegisterHooks() {}', change: 'added' }],
      },
    ];

    const doc = makeTestDoc(files, {
      assumptions: [
        {
          id: 'risk-rep-1',
          statement: 'Packet sequence numbers wrap monotonically.',
          category: 'correctness',
          severity: 'high',
          ifViolated: 'Dropped movement updates after 16-bit wrap.',
          guardOrMitigation: 'Use signed modular difference.',
          status: 'flagged',
          anchor: { fileId: 'file-heavy-core', startLine: 1 },
        },
      ],
    });

    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={doc}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onJumpToFile={onJumpToFile}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={vi.fn()}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const panel = screen.getByTestId('overview-guided-reading-path');
    // 420+230=650 => 65m + 2m (1 critical risk) = 67m; + 2m for wiring = 69m left · 0/2 reviewed
    expect(panel.textContent).toMatch(/~69 min left\s*·\s*0\/2 reviewed/i);

    // Cognitive-fatigue alert badge (>60 min)
    const fatigueBadge = within(panel).getByRole('status');
    expect(fatigueBadge.textContent).toMatch(/>60 min/i);

    // Duplicate Footprint "Next File" CTA is intentionally removed in favor of the single Overview hero action + direct file rows
    expect(
      within(panel).queryByRole('button', { name: /next unreviewed critical file/i })
    ).toBeNull();

    // Primary hero CTA targets the highest-priority unreviewed critical file (file-heavy-core)
    const primaryActionBtn = screen.getByTestId('overview-primary-next-action');
    fireEvent.click(primaryActionBtn);
    expect(onJumpToFile).toHaveBeenNthCalledWith(1, 'file-heavy-core');

    // Clicking the step 1 file row inside Footprint also opens file-heavy-core
    const heavyFileBtn = within(panel).getByRole('button', {
      name: /replicationEngine\.cpp/i,
    });
    fireEvent.click(heavyFileBtn);
    expect(onJumpToFile).toHaveBeenNthCalledWith(2, 'file-heavy-core');
  });
});

describe('Cycle 2 UI — Glossary Jump-to-Term (CommandPalette + OverviewGlossarySection)', () => {
  const glossaryDoc: ClarityDocument = makeTestDoc(SAMPLE_UNREAL_CL.files, {
    glossary: [
      {
        id: 'term-netserialize',
        term: 'NetSerialize',
        aliases: ['FSavedMove::NetSerialize'],
        category: 'Networking',
        definition: 'Bit-packs predicted movement payloads into the Unreal replication stream.',
      },
      {
        id: 'term-cmc',
        term: 'CMC',
        category: 'Gameplay',
        definition: 'CharacterMovementComponent driving client prediction and server reconciliation.',
      },
    ],
  });

  it('invokes onJumpToGlossaryTerm(termKey) when selecting a glossary term in CommandPalette', () => {
    const onJumpToGlossaryTerm = vi.fn();
    const onClose = vi.fn();

    render(
      <CommandPalette
        open={true}
        doc={glossaryDoc}
        onClose={onClose}
        onJumpToFile={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToGlossaryTerm={onJumpToGlossaryTerm}
        onJumpToQa={vi.fn()}
        onOpenTab={vi.fn()}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );

    const searchInput = screen.getByRole('combobox');
    fireEvent.change(searchInput, { target: { value: 'NetSerialize' } });

    const option = screen.getByRole('option', { name: /NetSerialize/i });
    fireEvent.click(option);

    expect(onJumpToGlossaryTerm).toHaveBeenCalledWith('term-netserialize');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('auto-expands collapsed OverviewGlossarySection, highlights [data-glossary-term], and calls scrollIntoView on the targeted card', async () => {
    const scrollIntoViewSpy = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewSpy;

    try {
      const { container, rerender } = render(
        <OverviewGlossarySection
          doc={glossaryDoc}
          isAuthorMode={false}
          readingDepth="standard"
          glossaryTarget={null}
          onOpenConcepts={vi.fn()}
        />
      );

      // Initially collapsed — term card is not rendered
      expect(container.querySelector('[data-glossary-term="term-netserialize"]')).toBeNull();

      // Passing glossaryTarget auto-expands, highlights, and scrolls the targeted term card
      rerender(
        <OverviewGlossarySection
          doc={glossaryDoc}
          isAuthorMode={false}
          readingDepth="standard"
          glossaryTarget={{ termKey: 'term-netserialize', nonce: 1 }}
          onOpenConcepts={vi.fn()}
        />
      );

      const termCard = container.querySelector<HTMLElement>(
        '[data-glossary-term="term-netserialize"]'
      );
      expect(termCard).not.toBeNull();
      expect(termCard!.className).toContain('ring-2');

      await waitFor(() => {
        expect(scrollIntoViewSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollIntoViewSpy.mock.instances[0]).toBe(termCard);
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});

describe('Cycle 2 UI — Preview Recall Isolation (CalloutCard)', () => {
  it('writes ZERO code-clarity.recall.v1: keys to localStorage when docId is undefined', () => {
    localStorage.clear();

    render(
      <CalloutCard
        type="callout"
        variant="check"
        title="Preview Isolation Check"
        body="What happens when a preview card is answered without a persisted docId?"
        answer="It stays strictly in component state and never pollutes localStorage."
        persistKey="preview-check-1"
        recallId="preview-check-1"
        docId={undefined}
      />
    );

    const predictionInput = screen.getByLabelText(/prediction before revealing answer/i);
    fireEvent.change(predictionInput, { target: { value: 'No localStorage writes' } });

    fireEvent.click(screen.getByRole('button', { name: /reveal answer/i }));
    expect(screen.getByText(/never pollutes localStorage/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /got it/i }));
    fireEvent.click(screen.getByRole('button', { name: /review again/i }));

    const recallKeys = Object.keys(localStorage).filter((k) =>
      k.startsWith('code-clarity.recall.v1:')
    );
    expect(recallKeys).toHaveLength(0);
    expect(localStorage.length).toBe(0);
  });
});

describe('Cycle 2 UI — PresentationMode Landmark Hygiene', () => {
  it('renders ZERO <main> elements inside the dialog and renders a <section aria-label="Slide ..."> region landmark', () => {
    render(
      <ClarityTooltipProvider>
        <PresentationMode
          open={true}
          doc={SAMPLE_UNREAL_CL}
          isAuthorMode={false}
          onClose={vi.fn()}
          onUpdateSlides={vi.fn()}
          onCaptureQuestion={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const dialog = screen.getByRole('dialog', { name: /guided presentation mode/i });
    expect(dialog.querySelectorAll('main').length).toBe(0);

    const slideSection = dialog.querySelector('section[aria-label^="Slide "]');
    expect(slideSection).not.toBeNull();
    expect(within(dialog).getByRole('region', { name: /^Slide 1 of /i })).toBe(slideSection);
  });
});
