// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AssumptionItem, ClarityDocument, CodeFile, QAItem } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { saveReadingDepth } from '@/lib/readingDepth';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { FlowGraphView } from '@/components/FlowGraphView';
import { FlowToolbar } from '@/components/flow/FlowToolbar';
import { FlowInspector } from '@/components/flow/FlowInspector';
import { RisksQaTab } from '@/components/flow/FlowInspectorTabs';
import { FlowCodePanel } from '@/components/flow/FlowCodePanel';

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
      const minMatch = query.match(/min-width:\s*(\d+)px/);
      const matches = minMatch ? width >= Number(minMatch[1]) : false;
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
  window.dispatchEvent(new Event('resize'));
}

function buildLongFile(id = 'file-flow-long'): CodeFile {
  const lines = Array.from({ length: 30 }, (_, idx) => ({
    lineNumber: idx + 1,
    oldLineNumber: idx + 1,
    text: `  const stepLine_${idx + 1} = ${idx + 1};`,
    change: idx === 9 ? ('added' as const) : ('context' as const),
  }));
  return {
    id,
    path: 'src/engine/dashController.ts',
    language: 'typescript',
    status: 'modified',
    category: 'core',
    summary: 'Dash velocity and branch controller',
    additions: 1,
    deletions: 0,
    lines,
  };
}

function buildFlowTestDoc(): ClarityDocument {
  const longFile = buildLongFile();
  const baseStep = SAMPLE_UNREAL_CL.traces[0].steps[0];

  const assumptions: AssumptionItem[] = [
    {
      id: 'risk-verified',
      statement: 'Cooldown timer resets after dash completion',
      category: 'state',
      severity: 'low',
      status: 'verified',
      ifViolated: 'Player cannot dash again',
      guardOrMitigation: 'Reset cooldown inside EndDash()',
      anchor: { fileId: longFile.id, startLine: 10 },
    },
    {
      id: 'risk-unverified',
      statement: 'Slope angle clamp preserves upward jump momentum',
      category: 'invariant',
      severity: 'medium',
      status: 'unverified',
      ifViolated: 'Vertical jumps clip early on ramps',
      guardOrMitigation: 'Verify ramp test case in QA sandbox',
      anchor: { fileId: longFile.id, startLine: 10 },
    },
    {
      id: 'risk-flagged',
      statement: 'Server authority must reject impossible dash impulses',
      category: 'security',
      severity: 'high',
      status: 'flagged',
      ifViolated: 'Client could spoof arbitrary dash speed',
      guardOrMitigation: 'Add server-side velocity cap before merge',
      anchor: { fileId: longFile.id, startLine: 10 },
    },
  ];

  const qa: QAItem[] = [
    {
      id: 'qa-step-1',
      question: 'Why clamp horizontal velocity before applying dash impulse?',
      answer: 'Prevents momentum stacking across consecutive network corrections.',
      askedBy: 'Reviewer',
      role: 'reviewer',
      status: 'answered',
      tags: ['network'],
      createdAt: '2026-01-01T00:00:00Z',
      anchor: { fileId: longFile.id, startLine: 10 },
    },
  ];

  return {
    ...SAMPLE_UNREAL_CL,
    id: 'doc-ux-wave2-flow',
    files: [longFile],
    assumptions,
    qa,
    traces: [
      {
        id: 'trace-primary',
        title: 'Primary Dash Flow',
        badge: 'Happy Path',
        description: 'Client triggers dash and commits velocity',
        steps: [
          {
            ...baseStep,
            id: 'step-1',
            title: 'Validate Dash Input',
            phase: 'Input',
            fileId: longFile.id,
            startLine: 10,
            endLine: 12,
            narrative: 'Checks cooldown and clamps initial dash direction.',
            whyThisMatters: 'Prevents invalid zero-vector impulses from reaching physics.',
            watches: [
              { name: 'dashSpeed', value: '1200', previousValue: '600', changed: true },
              { name: 'cooldownMs', value: '800', previousValue: '0', changed: true },
            ],
            callStack: [
              {
                fn: 'ValidateDashInput',
                fileId: longFile.id,
                fileName: 'dashController.ts',
                line: 10,
              },
              {
                fn: 'TickMovement',
                fileId: longFile.id,
                fileName: 'dashController.ts',
                line: 4,
              },
            ],
            branches: [
              {
                id: 'br-fallback',
                label: 'Rejected by server',
                condition: 'speed > MaxAllowedSpeed',
                targetTraceId: 'trace-fallback',
                targetStepId: 'step-fb-1',
              },
            ],
          },
          {
            ...baseStep,
            id: 'step-2',
            title: 'Commit Dash Impulse',
            phase: 'Physics',
            fileId: longFile.id,
            startLine: 25,
            endLine: 27,
            narrative: 'Applies clamped impulse to character movement.',
            whyThisMatters: 'Keeps client prediction aligned with server correction.',
            watches: [{ name: 'bIsDashing', value: 'true', changed: true }],
            callStack: [
              {
                fn: 'CommitDashImpulse',
                fileId: longFile.id,
                fileName: 'dashController.ts',
                line: 25,
              },
            ],
            branches: [],
          },
        ],
      },
      {
        id: 'trace-fallback',
        title: 'Server Rollback Path',
        badge: 'Error Path',
        description: 'Rewinds predicted dash when server rejects speed',
        steps: [
          {
            ...baseStep,
            id: 'step-fb-1',
            title: 'Apply Server Rewind',
            phase: 'Rollback',
            fileId: longFile.id,
            startLine: 28,
            endLine: 30,
            narrative: 'Restores authoritative server velocity after rejection.',
            whyThisMatters: 'Eliminates rubber-banding drift across clients.',
            watches: [],
            callStack: [
              {
                fn: 'ApplyServerRewind',
                fileId: longFile.id,
                fileName: 'dashController.ts',
                line: 28,
              },
            ],
            branches: [],
          },
        ],
      },
    ],
  };
}

describe('UX Simplify Wave 2 — Flow Graph Controls, Mobile Toggle & Canonical Labels', () => {
  beforeEach(() => {
    window.localStorage.clear();
    saveReadingDepth('guided');
    setViewportWidth(1440);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('AC-1: FlowToolbar renders a mobile lg:hidden Inspector toggle even when onInspectorDockChange is provided', () => {
    const onToggleInspector = vi.fn();
    const onInspectorDockChange = vi.fn();
    const doc = buildFlowTestDoc();

    const { rerender } = render(
      <ClarityTooltipProvider>
        <FlowToolbar
          traces={doc.traces}
          viewMode="graph"
          onViewModeChange={vi.fn()}
          traceFilter="all"
          onTraceFilterChange={vi.fn()}
          showInlineCode={false}
          onToggleInlineCode={vi.fn()}
          zoom={1}
          onZoomIn={vi.fn()}
          onZoomOut={vi.fn()}
          onZoomReset={vi.fn()}
          onFitToView={vi.fn()}
          canExpandAllTree={false}
          canCollapseAllTree={true}
          onExpandAllTree={vi.fn()}
          onCollapseAllTree={vi.fn()}
          inspectorOpen={false}
          onToggleInspector={onToggleInspector}
          inspectorDock="bottom"
          onInspectorDockChange={onInspectorDockChange}
        />
      </ClarityTooltipProvider>
    );

    // Mobile Inspector button is always rendered with lg:hidden alongside desktop dock switcher
    const mobileInspectorBtn = screen.getByRole('button', { name: 'Inspector' });
    expect(mobileInspectorBtn.className).toContain('lg:hidden');
    expect(mobileInspectorBtn.getAttribute('aria-pressed')).toBe('false');

    const dockGroup = screen.getByRole('group', { name: 'Inspector dock position' });
    expect(dockGroup.className).toContain('hidden');
    expect(dockGroup.className).toContain('lg:inline-flex');

    fireEvent.click(mobileInspectorBtn);
    expect(onToggleInspector).toHaveBeenCalledTimes(1);

    // Graph-only controls are present in graph mode and hidden in tree mode
    expect(screen.getByRole('button', { name: /Code Snippets/i })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Graph zoom controls' })).toBeTruthy();

    rerender(
      <ClarityTooltipProvider>
        <FlowToolbar
          traces={[doc.traces[0]]}
          viewMode="tree"
          onViewModeChange={vi.fn()}
          traceFilter="all"
          onTraceFilterChange={vi.fn()}
          showInlineCode={false}
          onToggleInlineCode={vi.fn()}
          zoom={1}
          onZoomIn={vi.fn()}
          onZoomOut={vi.fn()}
          onZoomReset={vi.fn()}
          onFitToView={vi.fn()}
          canExpandAllTree={false}
          canCollapseAllTree={true}
          onExpandAllTree={vi.fn()}
          onCollapseAllTree={vi.fn()}
          inspectorOpen={true}
          onToggleInspector={onToggleInspector}
          inspectorDock="bottom"
          onInspectorDockChange={onInspectorDockChange}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.getByRole('button', { name: 'Inspector' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: /Code Snippets/i })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Graph zoom controls' })).toBeNull();
    // Single trace hides redundant scenario dropdown
    expect(screen.queryByRole('combobox', { name: 'Filter execution scenarios' })).toBeNull();
  });

  it('AC-1 (mobile end-to-end): clicking toolbar Inspector button on < lg viewport opens and closes FlowInspector', () => {
    setViewportWidth(640);
    const doc = buildFlowTestDoc();

    render(
      <ClarityTooltipProvider>
        <FlowGraphView
          doc={doc}
          activeTraceId={doc.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const mobileInspectorBtn = screen.getByRole('button', { name: 'Inspector' });
    expect(mobileInspectorBtn.getAttribute('aria-pressed')).toBe('false');
    expect(document.querySelector('aside[data-scroll-label="Flow Inspector"]')).toBeNull();

    fireEvent.click(mobileInspectorBtn);
    expect(mobileInspectorBtn.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('aside[data-scroll-label="Flow Inspector"]')).toBeTruthy();

    fireEvent.click(mobileInspectorBtn);
    expect(mobileInspectorBtn.getAttribute('aria-pressed')).toBe('false');
    expect(document.querySelector('aside[data-scroll-label="Flow Inspector"]')).toBeNull();
  });

  it('AC-2: RisksQaTab renders canonical plain-English risk dispositions (action-first) and never leaks raw schema enums', () => {
    const doc = buildFlowTestDoc();
    const expandedRiskIds = new Set(['risk-flagged', 'risk-unverified', 'risk-verified']);
    const expandedQaIds = new Set(['qa-step-1']);

    const { container } = render(
      <RisksQaTab
        selectedRisks={doc.assumptions ?? []}
        selectedQas={doc.qa}
        expandedRiskIds={expandedRiskIds}
        expandedQaIds={expandedQaIds}
        onToggleRiskExpanded={vi.fn()}
        onToggleQaExpanded={vi.fn()}
      />
    );

    const text = container.textContent ?? '';
    expect(text).toContain('Action Needed (TODO)');
    expect(text).toContain('Needs Check');
    expect(text).toContain('Handled in Diff');

    // Never leak raw schema enum tokens
    expect(text).not.toMatch(/\[high\/flagged\]/i);
    expect(text).not.toMatch(/\[medium\/unverified\]/i);
    expect(text).not.toMatch(/\[low\/verified\]/i);

    // Action-first ordering: flagged -> unverified -> verified
    const riskCards = Array.from(container.querySelectorAll('[data-risk-status]'));
    expect(riskCards.map((el) => el.getAttribute('data-risk-status'))).toEqual([
      'flagged',
      'unverified',
      'verified',
    ]);

    // Status-aware mitigation headings
    expect(text).toContain('Required Fix (TODO):');
    expect(text).toContain('Guard / Check Needed:');
    expect(text).toContain('Handled in Changes:');

    // No duplicate Debugger links inside expanded risks or Q&A
    expect(screen.queryByRole('button', { name: /Inspect in Debugger/i })).toBeNull();
    expect(text).toContain('Asked by Reviewer · Answered');
  });

  it('AC-2: switching FlowGraphView to Call Stack Tree hides duplicate Call Stack sub-tab and auto-selects Story & State', () => {
    const doc = buildFlowTestDoc();

    render(
      <ClarityTooltipProvider>
        <FlowGraphView
          doc={doc}
          activeTraceId={doc.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const tablist = screen.getByRole('tablist', { name: 'Step details' });
    expect(within(tablist).getAllByRole('tab')).toHaveLength(3);

    // Select Call Stack sub-tab in Graph mode
    const callStackTab = within(tablist).getByRole('tab', { name: /Call Stack/i });
    fireEvent.click(callStackTab);
    expect(callStackTab.getAttribute('aria-selected')).toBe('true');

    // Switch top toolbar to Call Stack Tree mode
    fireEvent.click(screen.getByRole('button', { name: /Call Stack Tree/i }));

    // Call Stack sub-tab disappears and Story & State becomes active immediately
    const treeModeTabs = within(tablist).getAllByRole('tab');
    expect(treeModeTabs).toHaveLength(2);
    expect(within(tablist).queryByRole('tab', { name: /Call Stack/i })).toBeNull();
    expect(treeModeTabs[0].getAttribute('aria-selected')).toBe('true');
    expect(treeModeTabs[0].textContent).toContain('Story & State');

    // Keyboard navigation wraps cleanly across the 2 remaining tabs
    treeModeTabs[0].focus();
    fireEvent.keyDown(treeModeTabs[0], { key: 'ArrowRight' });
    expect(treeModeTabs[1].getAttribute('aria-selected')).toBe('true');
    expect(treeModeTabs[1].textContent).toContain('Risks & Q&A');

    // FlowTreeView heading uses h2 (no duplicate h1)
    expect(
      screen.getByRole('heading', { level: 2, name: /Caller → Callee Execution Tree/i })
    ).toBeTruthy();

    // Switching back to Execution Graph restores Call Stack tab
    fireEvent.click(screen.getByRole('button', { name: /Execution Graph/i }));
    expect(within(tablist).getAllByRole('tab')).toHaveLength(3);
  });

  it('AC-2: consolidates Debugger CTA to header, removes duplicate Ask AI in empty Risks & Q&A, unifies Why this matters across reading depths, and avoids blank null aside', () => {
    const doc = buildFlowTestDoc();
    const onJumpToDebugger = vi.fn();

    const { rerender } = render(
      <ClarityTooltipProvider>
        <FlowGraphView
          doc={doc}
          activeTraceId={doc.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={onJumpToDebugger}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Exactly ONE Debugger CTA in the FlowInspector header
    const debuggerButtons = screen.getAllByRole('button', { name: /Debugger/i });
    expect(debuggerButtons).toHaveLength(1);
    expect(debuggerButtons[0].textContent).toContain('Step in Debugger');
    fireEvent.click(debuggerButtons[0]);
    expect(onJumpToDebugger).toHaveBeenCalledWith(doc.traces[0].id, 0);

    // Guided mode uses unified "Why this matters" heading (never "Impact")
    const inspectorAside = document.querySelector('aside[data-scroll-label="Flow Inspector"]')!;
    expect(inspectorAside.textContent).toContain('Why this matters');
    expect(inspectorAside.textContent).not.toMatch(/\bImpact\b/);

    // Call Stack tab has zero redundant "Open ... in Debugger" icon buttons
    fireEvent.click(screen.getByRole('tab', { name: /Call Stack/i }));
    expect(screen.getAllByRole('button', { name: /Debugger/i })).toHaveLength(1);

    // Switch to step 2 (no anchored risks/Q&A) and check empty Risks & Q&A state has no duplicate Ask AI button
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    fireEvent.click(screen.getByRole('tab', { name: /Risks & Q&A/i }));
    expect(screen.getByText(/No risks or Q&A anchored near this step/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ask AI about this block/i })).toBeNull();
    const risksPanel = screen.getByRole('tabpanel');
    expect(within(risksPanel).queryByRole('button', { name: /Ask AI/i })).toBeNull();
    // Only ONE Ask AI button exists (the inspector header button, not a duplicate inside the empty state)
    expect(screen.getAllByRole('button', { name: /Ask AI/i })).toHaveLength(1);

    // Verify Skim reading depth also uses "Why this matters"
    saveReadingDepth('skim');
    rerender(
      <ClarityTooltipProvider>
        <FlowGraphView
          doc={doc}
          activeTraceId={doc.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={onJumpToDebugger}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    fireEvent.click(screen.getByRole('tab', { name: /Story & State/i }));
    expect(
      document.querySelector('aside[data-scroll-label="Flow Inspector"]')?.textContent
    ).toContain('Why this matters');

    // Verify FlowInspector with selectedEntry === null renders compact prompt instead of blank empty aside
    cleanup();
    render(
      <FlowInspector
        doc={doc}
        selectedEntry={null}
        selectedFile={undefined}
        dock="bottom"
        contextMode="step"
        onChangeContextMode={vi.fn()}
        wrapLines={true}
        onToggleWrapLines={vi.fn()}
        canPrevStep={false}
        canNextStep={false}
        onPrevStep={vi.fn()}
        onNextStep={vi.fn()}
        onCloseInspector={vi.fn()}
        onSelectBranchTarget={vi.fn()}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );
    expect(screen.getByText('Select a node to inspect its details')).toBeTruthy();
  });

  it('AC-3: FlowCodePanel replaces 3 range buttons (±2 / ±10 / Full) with a single Expand full file / Compact (±2) toggle alongside Copy and Wrap', () => {
    const file = buildLongFile();
    const doc = buildFlowTestDoc();
    const step = doc.traces[0].steps[0];
    const onChangeContextMode = vi.fn();

    const { rerender } = render(
      <ClarityTooltipProvider>
        <FlowCodePanel
          file={file}
          step={step}
          traceId={doc.traces[0].id}
          contextMode="step"
          onChangeContextMode={onChangeContextMode}
          wrapLines={true}
          onToggleWrapLines={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Legacy 3-button segmented range group is gone
    expect(screen.queryByRole('button', { name: '±2' })).toBeNull();
    expect(screen.queryByRole('button', { name: '±10' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Full' })).toBeNull();

    // Single context toggle + Copy + Wrap exist with WCAG 2.5.8 target size
    const expandToggle = screen.getByRole('button', { name: 'Expand full file' });
    expect(expandToggle.getAttribute('aria-pressed')).toBe('false');
    expect(expandToggle.className).toContain('min-h-[24px]');
    expect(screen.getByRole('button', { name: 'Copy code snippet' }).className).toContain(
      'min-h-[24px]'
    );
    expect(screen.getByRole('button', { name: 'Toggle line wrap' }).className).toContain(
      'min-h-[24px]'
    );

    const compactLineCount = document.querySelectorAll('[data-active-line]').length;
    expect(compactLineCount).toBeLessThan(file.lines.length);

    fireEvent.click(expandToggle);
    expect(onChangeContextMode).toHaveBeenCalledWith('full');

    // In full mode, button switches to "Compact (±2)" and toggles back to "step"
    rerender(
      <ClarityTooltipProvider>
        <FlowCodePanel
          file={file}
          step={step}
          traceId={doc.traces[0].id}
          contextMode="full"
          onChangeContextMode={onChangeContextMode}
          wrapLines={true}
          onToggleWrapLines={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const compactToggle = screen.getByRole('button', { name: 'Compact (±2)' });
    expect(compactToggle.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelectorAll('[data-active-line]').length).toBe(file.lines.length);

    fireEvent.click(compactToggle);
    expect(onChangeContextMode).toHaveBeenCalledWith('step');
  });

  it('AC-3: FlowGraphCanvas clarifies node micro-badges with plain-English labels, hover tooltips, and a conditional muted legend', () => {
    const doc = buildFlowTestDoc();

    render(
      <ClarityTooltipProvider>
        <FlowGraphView
          doc={doc}
          activeTraceId={doc.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const graphSection = document.querySelector('section[data-scroll-label="Flow Graph"]')!;
    const graphText = graphSection.textContent ?? '';

    // Plain-English node pills replace cryptic Δ / fork / origin pills
    expect(graphText).toContain('2 vars changed');
    expect(graphText).toContain('1 var changed');
    expect(graphText).toContain('branches');
    expect(graphText).not.toContain(' Δ');
    expect(graphText).not.toMatch(/\bfork\b/);
    expect(graphText).not.toMatch(/\borigin\b/);

    // Tooltips / aria-labels clarify meaning
    const changedPill = screen.getByLabelText('2 variables changed in this step');
    expect(changedPill.getAttribute('title')).toBe('2 variables changed in this step');

    const branchesPill = screen.getByLabelText('1 conditional branch from this step');
    expect(branchesPill.getAttribute('title')).toBe('1 conditional branch from this step');

    // Selecting the rollback step highlights its upstream node with "branch source"
    fireEvent.click(
      screen.getByRole('button', { name: /Step 1 of 1: Apply Server Rewind/i })
    );
    const sourcePill = screen.getByLabelText(
      'Upstream branch source leading to the selected step'
    );
    expect(sourcePill.textContent).toBe('branch source');

    // Compact muted canvas legend renders when badges are present
    const legend = screen.getByLabelText('Flow node badge legend');
    expect(legend.textContent).toContain('vars changed = state updated');
    expect(legend.textContent).toContain('branch source = upstream trigger');

    // When a graph has no mutations or branches, the legend stays hidden (no visual noise)
    cleanup();
    const plainDoc: ClarityDocument = {
      ...doc,
      traces: [
        {
          ...doc.traces[1],
          steps: [{ ...doc.traces[1].steps[0], watches: [], branches: [] }],
        },
      ],
    };
    render(
      <ClarityTooltipProvider>
        <FlowGraphView
          doc={plainDoc}
          activeTraceId={plainDoc.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(screen.queryByLabelText('Flow node badge legend')).toBeNull();
  });
});
