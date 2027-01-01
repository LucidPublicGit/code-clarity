// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ClarityDocument, ConceptBreakdown, LearningBlock } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { LearningBlockList, MermaidDiagram } from '@/components/LearningBlocks';
import mermaidStandaloneStub, {
  type PreRenderedMermaidWindow,
} from '@/lib/mermaidStandaloneStub';
import { FlowGraphView } from '@/components/FlowGraphView';
import { OverviewView } from '@/components/OverviewView';
import {
  ReviewReadinessView,
  type ReviewSessionState,
} from '@/components/ReviewReadinessView';
import { ConceptsView } from '@/components/ConceptsView';
import { buildDefaultSlides, PresentationMode } from '@/components/PresentationMode';

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async (id: string) => ({
      svg: `<svg id="${id}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80"><g class="node"><rect width="120" height="40" /><text x="60" y="25">Client -> Server</text></g></svg>`,
    })),
  },
}));

function makeReviewSession(): ReviewSessionState {
  return {
    verdict: 'comment',
    exportFormat: 'github',
    reviewerNotes: '',
    checkedFileIds: [],
    checkedConceptIds: [],
  };
}

function makeVisualDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'vis-doc-1',
    title: 'Visual Verification Suite Doc',
    summary: 'Exercises overview, readiness, flow graph, concepts, and presentation visuals.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'git',
      changelistId: 'PR #128',
      branchOrStream: 'main',
      stats: { filesChanged: 3, additions: 14, deletions: 6 },
    },
    files: [
      {
        id: 'f-core',
        path: 'src/core/Engine.cpp',
        language: 'cpp',
        category: 'core',
        status: 'modified',
        additions: 8,
        deletions: 2,
        lines: [
          { lineNumber: 1, text: 'void Engine::Tick(float dt) {', change: 'context' },
          { lineNumber: 2, text: '  ApplyImpulse(dt);', change: 'added' },
          { lineNumber: 3, text: '}', change: 'context' },
        ],
      },
      {
        id: 'f-wiring',
        path: 'src/net/Bridge.h',
        language: 'cpp',
        category: 'wiring',
        status: 'modified',
        additions: 6,
        deletions: 4,
        lines: [
          { lineNumber: 1, text: 'struct FPacket { uint8 Flags; };', change: 'added' },
        ],
      },
      {
        id: 'f-zero',
        path: 'src/config/RenamedOnly.json',
        language: 'json',
        category: 'config',
        status: 'renamed',
        additions: 0,
        deletions: 0,
        lines: [{ lineNumber: 1, text: '{}', change: 'context' }],
      },
    ],
    conceptProposals: [],
    concepts: [
      {
        id: 'c-chart',
        title: 'Packet Budget Optimization',
        category: 'Networking',
        difficulty: 'intermediate',
        tldr: 'Packs movement flags conditionally.',
        whyItMattersHere: 'Eliminates idle overhead.',
        relatedFiles: ['Engine.cpp'],
        blocks: [
          {
            type: 'bar-chart',
            title: 'Frame Latency',
            unit: 'ms',
            baselineIndex: 0,
            higherIsBetter: false,
            showDelta: true,
            items: [
              { label: 'Before', value: 16, tone: 'rose' },
              { label: 'After', value: 4, tone: 'emerald' },
            ],
          },
          {
            type: 'callout',
            variant: 'check',
            title: 'Quick Check',
            body: 'Why is the flag optional?',
            answer: 'Because walking frames omit the vector payload.',
          },
        ],
      },
    ],
    traces: [
      {
        id: 't-main',
        title: 'Primary Flow',
        badge: 'Happy Path',
        description: 'Main path.',
        steps: [
          {
            id: 's-1',
            title: 'Tick Movement',
            phase: 'Update',
            fileId: 'f-core',
            startLine: 1,
            endLine: 3,
            narrative: 'Advances physics.',
            whyThisMatters: 'Keeps simulation deterministic.',
            callStack: [
              { fn: 'Engine::Tick', fileId: 'f-core', fileName: 'Engine.cpp', line: 2 },
              { fn: 'MainLoop::Run', fileId: 'f-core', fileName: 'Engine.cpp', line: 1 },
            ],
            watches: [],
          },
        ],
      },
    ],
    changeMap: {
      summary: 'Touches core engine and net bridge.',
      blastRadius: 'medium',
      subsystems: ['Movement', 'NetSync'],
      boundaries: [
        {
          id: 'bnd-1',
          from: 'Client Prediction',
          to: 'Server Authority',
          protocol: 'ServerMove RPC',
          riskNote: 'Mismatch causes rubber-banding desync.',
          fileIds: ['f-core', 'f-wiring'],
        },
      ],
    },
    assumptions: [
      {
        id: 'asm-hf',
        statement: 'High-severity flagged networking assumption',
        category: 'networking',
        severity: 'high',
        ifViolated: 'Desync occurs.',
        guardOrMitigation: 'Validate timestamp.',
        status: 'flagged',
      },
      {
        id: 'asm-mu',
        statement: 'Medium-severity unverified state assumption',
        category: 'state',
        severity: 'medium',
        ifViolated: 'Stale cache.',
        guardOrMitigation: 'Reset in Clear().',
        status: 'unverified',
      },
      {
        id: 'asm-lv',
        statement: 'Low-severity verified performance assumption',
        category: 'performance',
        severity: 'low',
        ifViolated: 'Extra allocation.',
        guardOrMitigation: 'Pool reuse.',
        status: 'verified',
      },
    ],
    verification: {
      summary: 'Mixed test suite outcomes.',
      environment: 'CI Linux',
      cases: [
        { id: 'v-1', name: 'Unit Pass 1', kind: 'automated', status: 'pass', result: 'OK' },
        { id: 'v-2', name: 'Unit Pass 2', kind: 'automated', status: 'pass', result: 'OK' },
        { id: 'v-3', name: 'Soak Failure', kind: 'benchmark', status: 'fail', result: 'Spike' },
        { id: 'v-4', name: 'Manual Pending', kind: 'manual', status: 'pending', result: 'Queued' },
      ],
    },
    qa: [],
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('BarChartCard & Flagship SAMPLE_UNREAL_CL Charts', () => {
  it('renders accessible SVG chart with title, desc, gridlines, and truthful flagship deltas (never +23900%)', () => {
    const sampleBarCharts = SAMPLE_UNREAL_CL.concepts.flatMap((c) =>
      c.blocks.filter((b): b is Extract<LearningBlock, { type: 'bar-chart' }> => b.type === 'bar-chart')
    );
    expect(sampleBarCharts).toHaveLength(1);

    const { container } = render(
      <LearningBlockList blocks={sampleBarCharts} scopeKey="sample-charts" />
    );

    const svgs = screen.getAllByRole('group', { name: /bar chart/i });
    expect(svgs).toHaveLength(1);

    for (const svg of svgs) {
      expect(svg.tagName.toLowerCase()).toBe('svg');
      expect(svg.querySelector('title')?.textContent?.trim()).toBeTruthy();
      expect(svg.querySelector('desc')?.textContent?.trim()).toBeTruthy();
      // Multi-tick gridlines + baseline axis
      expect(svg.querySelectorAll('line').length).toBeGreaterThanOrEqual(4);
    }

    // Truthful flagship delta: +50% effective window delta, never +23900%
    expect(container.textContent).toContain('+50%');
    expect(container.textContent).not.toContain('+23900%');

    // Parry window chart renders Breakdown legend & segmented rects
    expect(screen.getByText('Breakdown')).toBeTruthy();
    expect(screen.getByText('Live Overlap')).toBeTruthy();
    expect(screen.getByText('Rewind Recovery')).toBeTruthy();
  });

  it('supports segmented bars, target lines, zero-value markers, negative diverging bars, violet tone, and empty state', () => {
    const blocks: LearningBlock[] = [
      {
        type: 'bar-chart',
        title: 'Segmented & Target & Zero & Violet',
        unit: 'ms',
        targetValue: 50,
        targetLabel: 'SLA Budget 50ms',
        items: [
          {
            label: 'Stacked Pipeline',
            value: 40,
            tone: 'violet',
            segments: [
              { label: 'Parse', value: 15, tone: 'violet' },
              { label: 'Render', value: 25, tone: 'sky' },
            ],
          },
          {
            label: 'Zero Cost Path',
            value: 0,
            tone: 'emerald',
          },
          {
            label: 'Violet Solo',
            value: 20,
            tone: 'violet',
          },
        ],
      },
      {
        type: 'bar-chart',
        title: 'Diverging Memory Delta',
        unit: 'KB',
        items: [
          { label: 'Saved Pool', value: -40, tone: 'emerald' },
          { label: 'New Metadata', value: 20, tone: 'amber' },
        ],
      },
      {
        type: 'bar-chart',
        title: 'Empty Dataset Chart',
        unit: 'ms',
        items: [],
      },
    ];

    const { container } = render(<LearningBlockList blocks={blocks} scopeKey="bar-features" />);

    // Target label rendered
    expect(screen.getByText('SLA Budget 50ms')).toBeTruthy();

    // Segmented legend & segment rects
    expect(screen.getByText('Breakdown')).toBeTruthy();
    expect(screen.getByText('Parse')).toBeTruthy();
    expect(screen.getByText('Render')).toBeTruthy();

    // Zero-value row renders a <circle> marker rather than a filled non-zero bar rect
    const zeroRow = screen.getByRole('graphics-symbol', { name: 'Zero Cost Path: 0 ms' });
    expect(zeroRow.querySelector('circle')).toBeTruthy();
    expect(zeroRow.querySelectorAll('rect')).toHaveLength(2); // hover backdrop + track only

    // Violet tone uses var(--cc-violet (not grey)
    const violetRow = screen.getByRole('graphics-symbol', { name: 'Violet Solo: 20 ms' });
    const violetRects = Array.from(violetRow.querySelectorAll('rect'));
    expect(violetRects.some((r) => (r.getAttribute('fill') ?? '').includes('var(--cc-violet'))).toBe(
      true
    );

    // Diverging negative bar extends leftward from zero line
    const negRow = screen.getByRole('graphics-symbol', { name: 'Saved Pool: -40 KB' });
    const negBarRect = Array.from(negRow.querySelectorAll('rect')).find(
      (r) => r.getAttribute('fill') === 'var(--cc-positive)'
    );
    expect(negBarRect).toBeTruthy();
    expect(Number(negBarRect?.getAttribute('width'))).toBeGreaterThan(0);

    const divergingSvg = screen.getByRole('group', { name: 'Diverging Memory Delta bar chart (KB)' });
    // Zero gridline has strokeWidth 1.5 when domain.hasNegative is true
    const zeroGridLine = Array.from(divergingSvg.querySelectorAll('line')).find(
      (l) => l.getAttribute('stroke-width') === '1.5'
    );
    expect(zeroGridLine).toBeTruthy();
    const zeroX = Number(zeroGridLine?.getAttribute('x1'));
    const negX = Number(negBarRect?.getAttribute('x'));
    const negW = Number(negBarRect?.getAttribute('width'));
    expect(negX).toBeLessThan(zeroX);
    expect(negX + negW).toBeCloseTo(zeroX, 1);

    // Empty items renders graceful empty state
    expect(screen.getByText('No chart data points available.')).toBeTruthy();
    expect(container.textContent).toContain('Empty Dataset Chart');
  });
});

describe('InteractiveFlowCard', () => {
  it('renders SVG swimlane diagram with directional arrows, transitionLabel pills, button/keyboard navigation, aria-current, and live narrative', () => {
    const flowBlock = SAMPLE_UNREAL_CL.concepts[0].blocks.find(
      (b): b is Extract<LearningBlock, { type: 'interactive-flow' }> => b.type === 'interactive-flow'
    );
    expect(flowBlock).toBeTruthy();

    const { container } = render(
      <LearningBlockList blocks={[flowBlock!]} scopeKey="flow-test" />
    );

    const svg = screen.getByRole('group', {
      name: /Predicted Parry Activation & Server Rollback Cycle swimlane diagram/i,
    });
    expect(svg.tagName.toLowerCase()).toBe('svg');

    // Directional connector paths with marker-end
    const connectorPaths = Array.from(svg.querySelectorAll('path')).filter((p) =>
      Boolean(p.getAttribute('marker-end'))
    );
    expect(connectorPaths.length).toBe(flowBlock!.stages.length - 1);

    // transitionLabel pills rendered inside SVG
    expect(svg.textContent).toContain('Activate RPC');
    expect(svg.textContent).toContain('Server Validate');
    expect(svg.textContent).toContain('Reject / Rollback');

    // Initial state: stage 1 active with aria-current="step" & polite live narrative
    const liveRegion = container.querySelector('[aria-live="polite"]');
    expect(liveRegion).toBeTruthy();
    expect(liveRegion?.textContent).toContain('1. Local Tag Gate & Predict');

    const stage1 = screen.getByRole('button', { name: /Stage 1 of 4: 1\. Local Tag Gate/i });
    const stage2 = screen.getByRole('button', { name: /Stage 2 of 4: 2\. Transmit Prediction Key/i });
    const stage3 = screen.getByRole('button', { name: /Stage 3 of 4: 3\. Authoritative Snapshot/i });

    expect(stage1.getAttribute('aria-current')).toBe('step');
    expect(stage2.getAttribute('aria-current')).toBeNull();

    // Navigate via Next / Prev buttons
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    expect(stage2.getAttribute('aria-current')).toBe('step');
    expect(stage1.getAttribute('aria-current')).toBeNull();
    expect(liveRegion?.textContent).toContain('2. Transmit Prediction Key');

    fireEvent.click(screen.getByRole('button', { name: /^Prev$/i }));
    expect(stage1.getAttribute('aria-current')).toBe('step');
    expect(liveRegion?.textContent).toContain('1. Local Tag Gate & Predict');

    // Navigate via keyboard ArrowRight / ArrowLeft
    stage1.focus();
    fireEvent.keyDown(stage1, { key: 'ArrowRight' });
    expect(stage2.getAttribute('aria-current')).toBe('step');
    expect(liveRegion?.textContent).toContain('2. Transmit Prediction Key');

    fireEvent.keyDown(stage2, { key: 'ArrowRight' });
    expect(stage3.getAttribute('aria-current')).toBe('step');
    expect(liveRegion?.textContent).toContain('3. Authoritative Snapshot');

    fireEvent.keyDown(stage3, { key: 'ArrowLeft' });
    expect(stage2.getAttribute('aria-current')).toBe('step');
    expect(liveRegion?.textContent).toContain('2. Transmit Prediction Key');
  });

  it('uses Light-safe var(--cc-bg-surface) contrast on active step number and renders SVG focus ring on stage focus', () => {
    const flowBlock = SAMPLE_UNREAL_CL.concepts[0].blocks.find(
      (b): b is Extract<LearningBlock, { type: 'interactive-flow' }> => b.type === 'interactive-flow'
    );
    expect(flowBlock).toBeTruthy();

    render(<LearningBlockList blocks={[flowBlock!]} scopeKey="flow-contrast-focus" />);

    const svg = screen.getByRole('group', {
      name: /Predicted Parry Activation & Server Rollback Cycle swimlane diagram/i,
    });
    expect(svg.innerHTML).not.toContain('#09090b');

    const stage1 = screen.getByRole('button', { name: /Stage 1 of 4: 1\. Local Tag Gate/i });
    const stepNumberText = Array.from(stage1.querySelectorAll('text')).find(
      (t) => t.textContent?.trim() === '1'
    );
    expect(stepNumberText).toBeTruthy();
    expect(stepNumberText?.getAttribute('fill')).toBe('var(--cc-bg-surface)');

    // Focus ring only renders while stage node has focus
    expect(stage1.querySelector('[stroke="var(--cc-focus-ring)"]')).toBeNull();
    fireEvent.focus(stage1);
    expect(stage1.querySelector('[stroke="var(--cc-focus-ring)"]')).toBeTruthy();

    fireEvent.blur(stage1);
    expect(stage1.querySelector('[stroke="var(--cc-focus-ring)"]')).toBeNull();
  });
});

describe('MermaidCard, ComparisonCard & ImageCard', () => {
  it('MermaidCard renders Copy Source / Source toggle and expands Lightbox with Zoom, Reset 100%, and Download .svg', async () => {
    const createObjectURL = vi.fn(() => 'blob:mock-svg');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectURL,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectURL,
      configurable: true,
      writable: true,
    });

    const blocks: LearningBlock[] = [
      {
        type: 'mermaid',
        title: 'Dash Packet Flow',
        caption: 'Client to server handshake',
        chart: 'flowchart LR\n  A[Client] --> B[Server]',
      },
    ];

    render(<LearningBlockList blocks={blocks} scopeKey="mermaid-card-test" />);

    // Always-visible Copy Source and Source toggle buttons
    expect(
      screen.getByRole('button', { name: 'Copy Dash Packet Flow Mermaid source' })
    ).toBeTruthy();
    const sourceBtn = screen.getByRole('button', { name: /^Source$/i });
    expect(sourceBtn).toBeTruthy();

    // Toggle Source view on and off
    fireEvent.click(sourceBtn);
    expect(screen.getByText(/flowchart LR/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Diagram$/i }));

    // Open Lightbox
    fireEvent.click(screen.getByRole('button', { name: 'Expand Dash Packet Flow diagram' }));
    const dialog = screen.getByRole('dialog', { name: 'Expanded diagram: Dash Packet Flow' });
    expect(dialog).toBeTruthy();

    // Wait for mocked mermaid SVG to render inside lightbox
    await waitFor(() => {
      expect(dialog.querySelector('svg[role="img"]')).toBeTruthy();
    });

    const zoomIn = within(dialog).getByRole('button', { name: 'Zoom in' });
    const zoomOut = within(dialog).getByRole('button', { name: 'Zoom out' });
    const resetBtn = within(dialog).getByRole('button', { name: 'Reset zoom and pan' });
    const downloadBtn = within(dialog).getByRole('button', { name: 'Download diagram SVG' });

    expect(resetBtn.textContent).toContain('100%');
    expect(downloadBtn.textContent).toContain('.svg');

    fireEvent.click(zoomIn);
    expect(within(dialog).getByText('125%')).toBeTruthy();

    fireEvent.click(zoomOut);
    fireEvent.click(zoomOut);
    expect(within(dialog).getByText('75%')).toBeTruthy();

    fireEvent.click(resetBtn);
    expect(within(dialog).getAllByText('100%').length).toBeGreaterThanOrEqual(2);

    // Download .svg serializes rendered SVG without crashing
    fireEvent.click(downloadBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('MermaidCard exposes inline header Download .svg button and MermaidDiagram switches standalone pre-rendered SVGs on theme change', async () => {
    const createObjectURL = vi.fn(() => 'blob:inline-mock-svg');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectURL,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectURL,
      configurable: true,
      writable: true,
    });

    const inlineBlocks: LearningBlock[] = [
      {
        type: 'mermaid',
        title: 'Inline Export Flow',
        chart: 'flowchart LR\n  Client --> Server',
      },
    ];

    render(<LearningBlockList blocks={inlineBlocks} scopeKey="mermaid-inline-download" />);

    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Inline Export Flow' })).toBeTruthy();
    });

    // Inline header Download .svg button is available without opening the lightbox
    const inlineDownloadBtn = screen.getByRole('button', { name: /Download.*SVG/i });
    expect(inlineDownloadBtn).toBeTruthy();
    expect(inlineDownloadBtn.textContent).toContain('.svg');
    fireEvent.click(inlineDownloadBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    cleanup();

    // Verify standalone pre-rendered SVG theme switching via window.__CLARITY_MERMAID_SVGS__
    const themeChart = 'flowchart TD\n  ThemeStart --> ThemeEnd';
    const preWindow = window as PreRenderedMermaidWindow;
    const mermaid = (await import('mermaid')).default;
    const initSpy = vi
      .spyOn(mermaid, 'initialize')
      .mockImplementation((cfg) => mermaidStandaloneStub.initialize(cfg as { theme?: string }));
    const renderSpy = vi
      .spyOn(mermaid, 'render')
      .mockImplementation(async (id, chart) => ({
        ...(await mermaidStandaloneStub.render(id, chart)),
        diagramType: 'flowchart',
      }));

    preWindow.__CLARITY_MERMAID_SVGS__ = {
      [`dark\0${themeChart}`]:
        '<svg id="dark-prerender" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><text x="10" y="20">Dark Theme SVG</text></svg>',
      [`light\0${themeChart}`]:
        '<svg id="light-prerender" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><text x="10" y="20">Light Theme SVG</text></svg>',
    };

    try {
      document.documentElement.dataset.theme = 'dark';
      render(<MermaidDiagram chart={themeChart} title="Standalone Theme Switch" />);

      await waitFor(() => {
        expect(screen.getByText('Dark Theme SVG')).toBeTruthy();
      });
      expect(screen.queryByText('Light Theme SVG')).toBeNull();

      document.documentElement.dataset.theme = 'light';
      window.dispatchEvent(new Event('code-clarity:theme'));

      await waitFor(() => {
        expect(screen.getByText('Light Theme SVG')).toBeTruthy();
      });
      expect(screen.queryByText('Dark Theme SVG')).toBeNull();
    } finally {
      renderSpy.mockRestore();
      initSpy.mockRestore();
      delete preWindow.__CLARITY_MERMAID_SVGS__;
      delete document.documentElement.dataset.theme;
    }
  });

  it('ComparisonCard respects neutral default vs explicit leftTone and rightTone', () => {
    const blocks: LearningBlock[] = [
      {
        type: 'comparison',
        title: 'Default Tones',
        leftLabel: 'Option A',
        rightLabel: 'Option B',
        rows: [{ aspect: 'Cost', left: 'Low', right: 'Medium' }],
      },
      {
        type: 'comparison',
        title: 'Explicit Tones',
        leftLabel: 'Legacy Path',
        rightLabel: 'New Path',
        leftTone: 'danger',
        rightTone: 'positive',
        rows: [{ aspect: 'Stability', left: 'Snaps', right: 'Smooth' }],
      },
    ];

    render(<LearningBlockList blocks={blocks} scopeKey="cmp-tones" />);

    const defaultLeft = screen.getByText('Option A');
    const defaultRight = screen.getByText('Option B');
    expect(defaultLeft.className).toContain('text-[var(--cc-text-primary)]');
    expect(defaultRight.className).toContain('text-[var(--cc-accent)]');

    const explicitLeft = screen.getByText('Legacy Path');
    const explicitRight = screen.getByText('New Path');
    expect(explicitLeft.className).toContain('text-[var(--cc-danger)]');
    expect(explicitRight.className).toContain('text-[var(--cc-positive)]');
  });

  it('ImageCard opens Lightbox on click for safe URLs and renders graceful fallback when onError fires', () => {
    const blocks: LearningBlock[] = [
      {
        type: 'image',
        title: 'Frame Profiler',
        src: 'https://example.com/profiler.png',
        alt: 'Profiler screenshot',
        caption: 'Captured at 120fps',
      },
    ];

    render(<LearningBlockList blocks={blocks} scopeKey="img-card-test" />);

    const openBtn = screen.getByRole('button', { name: 'Open Frame Profiler in lightbox' });
    fireEvent.click(openBtn);
    const dialog = screen.getByRole('dialog', { name: 'Expanded image: Frame Profiler' });
    expect(dialog).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close expanded image' }));
    expect(screen.queryByRole('dialog', { name: 'Expanded image: Frame Profiler' })).toBeNull();

    // Trigger image load failure
    const img = screen.getByAltText('Profiler screenshot');
    fireEvent.error(img);

    expect(screen.getByText('Image unavailable')).toBeTruthy();
    expect(screen.getByText(/This image failed to load/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Expand Frame Profiler image' })).toBeNull();
  });
});

describe('FlowGraphView', () => {
  it('renders SVG edge layer, concise node aria-labels, roving tabIndex with ArrowRight/ArrowDown traversal, zoom/fit controls, and Call Stack Tree with Expand/Collapse All', () => {
    const { container } = render(
      <FlowGraphView
        doc={SAMPLE_UNREAL_CL}
        activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    // SVG edge layer
    const edgeSvg = screen.getByRole('group', { name: 'Execution flow connections' });
    expect(edgeSvg.tagName.toLowerCase()).toBe('svg');
    expect(edgeSvg.querySelectorAll('path').length).toBeGreaterThan(0);

    // Concise node aria-labels (no raw C++ code syntax dumped into aria-label)
    const stepButtons = screen.getAllByRole('button', { name: /^Step \d+ of \d+: / });
    expect(stepButtons.length).toBeGreaterThan(2);
    for (const btn of stepButtons) {
      const label = btn.getAttribute('aria-label') ?? '';
      expect(label).not.toContain(';');
      expect(label).not.toContain('{');
      expect(label).not.toContain('SetNetworkMoveDataContainer');
    }

    // Roving tabIndex: exactly 1 tabbable step node
    const tabbableNodes = stepButtons.filter((b) => b.getAttribute('tabindex') === '0');
    expect(tabbableNodes).toHaveLength(1);
    expect(tabbableNodes[0].getAttribute('aria-current')).toBe('step');

    // ArrowRight moves selection & focus to Step 2 in same lane
    tabbableNodes[0].focus();
    fireEvent.keyDown(tabbableNodes[0], { key: 'ArrowRight' });
    const step2 = screen.getByRole('button', {
      name: /^Step 2 of 8: Commit Cooldown & Open FScopedPredictionWindow/,
    });
    expect(step2.getAttribute('aria-current')).toBe('step');
    expect(step2.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(step2);

    // ArrowDown moves selection & focus to second trace lane
    fireEvent.keyDown(step2, { key: 'ArrowDown' });
    const lane2Step2 = screen.getByRole('button', {
      name: new RegExp(`^Step 2 of ${SAMPLE_UNREAL_CL.traces[1].steps.length}: .* in ${SAMPLE_UNREAL_CL.traces[1].title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    });
    expect(lane2Step2.getAttribute('aria-current')).toBe('step');
    expect(lane2Step2.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(lane2Step2);

    // Zoom In / Zoom Out / Fit-to-View buttons
    const zoomIn = screen.getByRole('button', { name: 'Zoom in' });
    const zoomOut = screen.getByRole('button', { name: 'Zoom out' });
    const fitBtn = screen.getByRole('button', { name: 'Fit entire flow graph to viewport' });

    fireEvent.click(zoomIn);
    expect(screen.getByRole('button', { name: 'Reset zoom to 100 percent' }).textContent).toBe(
      '115%'
    );
    fireEvent.click(zoomOut);
    expect(screen.getByRole('button', { name: 'Reset zoom to 100 percent' }).textContent).toBe(
      '100%'
    );
    fireEvent.click(fitBtn);
    expect(screen.getByRole('button', { name: 'Reset zoom to 100 percent' }).textContent).not.toBe(
      '115%'
    );

    // Switch to Call Stack Tree mode
    fireEvent.click(screen.getByRole('button', { name: /Call Stack Tree/i }));
    const tree = screen.getByRole('tree', { name: 'Caller to callee execution tree' });
    expect(tree).toBeTruthy();

    const initialItems = within(tree).getAllByRole('treeitem');
    expect(initialItems.length).toBeGreaterThan(2);

    const collapseAllBtn = screen.getByRole('button', { name: /Collapse All/i });
    const expandAllBtn = screen.getByRole('button', { name: /Expand All/i });
    expect((expandAllBtn as HTMLButtonElement).disabled).toBe(true);
    expect((collapseAllBtn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(collapseAllBtn);
    const collapsedItems = within(tree).getAllByRole('treeitem');
    expect(collapsedItems.length).toBeLessThan(initialItems.length);
    expect((expandAllBtn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(expandAllBtn);
    expect(within(tree).getAllByRole('treeitem').length).toBe(initialItems.length);
    expect(container.querySelector('[role="tree"]')).toBeTruthy();
  });

  it('scopes SVG marker IDs uniquely across concurrent FlowGraphView mounts', () => {
    const { container } = render(
      <>
        <FlowGraphView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
        <FlowGraphView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </>
    );

    const markers = Array.from(container.querySelectorAll('marker[id]'));
    expect(markers.length).toBeGreaterThanOrEqual(10);
    const markerIds = markers.map((m) => m.getAttribute('id') ?? '');
    expect(markerIds.every((id) => id.length > 0)).toBe(true);
    expect(new Set(markerIds).size).toBe(markerIds.length);
  });

  it('prevents boundary ArrowLeft at step 0 and ArrowRight at last step from leaking to parent key handlers', () => {
    const parentKeyDown = vi.fn();
    render(
      <div onKeyDown={parentKeyDown}>
        <FlowGraphView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </div>
    );

    const firstStep = screen.getByRole('button', {
      name: /^Step 1 of 8: /,
    });
    firstStep.focus();
    const leftEvent = new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      bubbles: true,
      cancelable: true,
    });
    fireEvent(firstStep, leftEvent);
    expect(leftEvent.defaultPrevented).toBe(true);
    expect(parentKeyDown).not.toHaveBeenCalled();

    const lastStep = screen.getByRole('button', {
      name: /^Step 8 of 8: /,
    });
    fireEvent.click(lastStep);
    lastStep.focus();
    const rightEvent = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    fireEvent(lastStep, rightEvent);
    expect(rightEvent.defaultPrevented).toBe(true);
    expect(parentKeyDown).not.toHaveBeenCalled();
  });
});

describe('OverviewView & ReviewReadinessView Visuals', () => {
  it('OverviewView omits per-file churn bars, renders clean +A/-D counts for 0/0 and changed files, and renders 3-segment verification progressbar', () => {
    const doc = makeVisualDoc();
    render(
      <OverviewView
        doc={doc}
        isAuthorMode={false}
        onStartTrace={vi.fn()}
        onJumpToFile={vi.fn()}
        onOpenConcepts={vi.fn()}
        onOpenFlowGraph={vi.fn()}
        onOpenAudit={vi.fn()}
        onOpenPresentation={vi.fn()}
        onOpenQa={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );

    // Footprint rows omit per-file churn bars in favor of crisp tabular +A/-D counts
    expect(screen.queryByRole('img', { name: /\+0 additions|\+8 additions/i })).toBeNull();

    // 0/0 renamed file shows +0 without -0 or danger styling
    const zeroFileRow = screen.getByTitle('Open src/config/RenamedOnly.json in Diff Browser');
    expect(zeroFileRow.textContent).toContain('+0');
    expect(zeroFileRow.textContent).not.toContain('-0');
    expect(zeroFileRow.innerHTML).not.toContain('--cc-danger');

    // +8/-2 core file shows both additions and deletions counts
    const coreFileRow = screen.getByTitle('Open src/core/Engine.cpp in Diff Browser');
    expect(coreFileRow.textContent).toContain('+8');
    expect(coreFileRow.textContent).toContain('-2');

    // 3-segment verification progressbar (2 pass = 50%, 1 fail = 25%, 1 pending = 25%)
    const progressbar = screen.getByRole('progressbar', {
      name: 'Verification progress: 2 passed, 1 failed, 1 pending',
    });
    expect(progressbar.getAttribute('aria-valuenow')).toBe('50');
    expect(progressbar.children).toHaveLength(3);
    expect((progressbar.children[0] as HTMLElement).style.width).toBe('50%');
    expect((progressbar.children[1] as HTMLElement).style.width).toBe('25%');
    expect((progressbar.children[2] as HTMLElement).style.width).toBe('25%');
  });

  it('ReviewReadinessView renders Layer Churn bar + SVG Subsystem Boundary Diagram, interactive Risk Matrix, and 3-segment Verification Distribution bar', () => {
    const doc = makeVisualDoc();
    render(
      <ReviewReadinessView
        doc={doc}
        isAuthorMode={false}
        auditingRisks={false}
        reviewSession={makeReviewSession()}
        onUpdateReviewSession={vi.fn()}
        onUpdateDoc={vi.fn()}
        onJumpToAnchor={vi.fn()}
        onJumpToFile={vi.fn()}
        onJumpToQa={vi.fn()}
      />
    );

    // 1. BlastRadiusTab (default tab): Layer Churn Distribution bar + switch to Subsystem Crossings SVG
    const layerChurnBar = screen.getByRole('img', {
      name: /Layer churn distribution: Core Logic 10 lines \(50%\), Wiring & Headers 10 lines \(50%\), Config 0 lines \(0%\)/i,
    });
    expect(layerChurnBar.children).toHaveLength(2);

    const fileDepsBtn = screen.getByRole('button', { name: /^File Dependencies$/i });
    const subsystemCrossingsBtn = screen.getByRole('button', { name: /Subsystem Crossings/i });
    expect(fileDepsBtn.getAttribute('aria-pressed')).toBe('true');
    expect(subsystemCrossingsBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(subsystemCrossingsBtn);
    expect(subsystemCrossingsBtn.getAttribute('aria-pressed')).toBe('true');

    const boundarySvg = screen.getByRole('group', {
      name: /Subsystem boundary crossings diagram with 1 crossing/i,
    });
    expect(boundarySvg.tagName.toLowerCase()).toBe('svg');
    expect(boundarySvg.textContent).toContain('Client Prediction');
    expect(boundarySvg.textContent).toContain('Server Authority');
    expect(boundarySvg.textContent).toContain('ServerMove RPC');
    expect(boundarySvg.querySelector('line[marker-end]')).toBeTruthy();

    // 2. AssumptionsTab: Interactive Severity × Status Matrix expands via toggle and filters assumptions on cell click
    fireEvent.click(screen.getByRole('tab', { name: /Risks & Assumptions/i }));
    const matrix = screen.getByLabelText('Severity by status risk matrix');
    expect(matrix).toBeTruthy();

    // All 3 assumptions visible initially
    expect(screen.getByText('High-severity flagged networking assumption')).toBeTruthy();
    expect(screen.getByText('Medium-severity unverified state assumption')).toBeTruthy();
    expect(screen.getByText('Low-severity verified performance assumption')).toBeTruthy();

    // Expand Severity Matrix disclosure, then click High × Action Needed (TODO) cell
    const severityMatrixToggle = within(matrix).getByRole('button', { name: /Severity Matrix/i });
    expect(severityMatrixToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(severityMatrixToggle);
    expect(severityMatrixToggle.getAttribute('aria-expanded')).toBe('true');

    const highFlaggedCell = within(matrix).getByRole('button', {
      name: 'Filter High severity, Action Needed (TODO) status: 1 assumption',
    });
    fireEvent.click(highFlaggedCell);
    expect(highFlaggedCell.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('High-severity flagged networking assumption')).toBeTruthy();
    expect(screen.queryByText('Medium-severity unverified state assumption')).toBeNull();
    expect(screen.queryByText('Low-severity verified performance assumption')).toBeNull();

    // Clicking the active cell again clears the filter and restores all assumptions
    fireEvent.click(highFlaggedCell);
    expect(highFlaggedCell.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('Medium-severity unverified state assumption')).toBeTruthy();

    // 3. VerificationTab: 3-segment stacked distribution bar
    fireEvent.click(screen.getByRole('tab', { name: /Verification/i }));
    const distBar = screen.getByRole('img', {
      name: 'Verification distribution: 2 passed (50%), 1 failed (25%), 1 pending (25%)',
    });
    expect(distBar.children).toHaveLength(3);
    expect((distBar.children[0] as HTMLElement).style.width).toBe('50%');
    expect((distBar.children[1] as HTMLElement).style.width).toBe('25%');
    expect((distBar.children[2] as HTMLElement).style.width).toBe('25%');
  });
});

describe('ConceptsView Inline Visual Preview', () => {
  it('toggles per-block inline Preview in author mode and renders the live visual block', () => {
    const doc = makeVisualDoc();
    render(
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
        onUpdateConcept={vi.fn()}
        onDeleteConcept={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onAskAboutConcept={vi.fn()}
      />
    );

    // Enter edit mode
    fireEvent.click(screen.getByRole('button', { name: /Edit Concept/i }));
    expect(screen.getByText(/Edit Learning Blocks \(2\)/i)).toBeTruthy();

    // Per-block Preview buttons exist; bar-chart SVG is rendered once in normal view below,
    // toggling Preview on block #1 renders a second live SVG inline inside the editor!
    const beforeCharts = screen.getAllByRole('group', { name: 'Frame Latency bar chart (ms)' });
    const previewButtons = screen.getAllByRole('button', { name: /^Preview$/i });
    expect(previewButtons).toHaveLength(2);
    expect(previewButtons[0].getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(previewButtons[0]);

    expect(screen.getByRole('button', { name: /^Edit$/i }).getAttribute('aria-pressed')).toBe(
      'true'
    );
    const afterCharts = screen.getAllByRole('group', { name: 'Frame Latency bar chart (ms)' });
    expect(afterCharts.length).toBe(beforeCharts.length + 1);
  });

  it('supports bar-chart segment authoring with auto-sync & inline Preview stacked rects, plus Show Δ Badge and Comparison rightTone default parity', () => {
    const initialDoc = makeVisualDoc({
      concepts: [
        {
          id: 'c-author',
          title: 'Authoring Parity Concept',
          category: 'Networking',
          difficulty: 'intermediate',
          tldr: 'Tests segments and defaults parity.',
          whyItMattersHere: 'Ensures WYSIWYG authoring accuracy.',
          relatedFiles: [],
          blocks: [
            {
              type: 'bar-chart',
              title: 'Three-Tier Budget',
              unit: 'bits',
              items: [
                { label: 'Tier A', value: 16, tone: 'sky' },
                { label: 'Tier B', value: 32, tone: 'amber' },
                { label: 'Tier C', value: 48, tone: 'emerald' },
              ],
            },
            {
              type: 'comparison',
              title: 'Tone Defaults Check',
              leftLabel: 'Current',
              rightLabel: 'Proposed',
              rows: [{ aspect: 'Memory', left: '24B', right: '12B' }],
            },
          ],
        },
      ],
    });

    function StatefulConceptsHarness() {
      const [docState, setDocState] = useState<ClarityDocument>(initialDoc);
      const handleUpdateConcept = (updated: ConceptBreakdown) => {
        setDocState((prev) => ({
          ...prev,
          concepts: prev.concepts.map((c) => (c.id === updated.id ? updated : c)),
        }));
      };
      return (
        <ConceptsView
          doc={docState}
          selectedConceptId={docState.concepts[0].id}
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
      );
    }

    render(<StatefulConceptsHarness />);
    fireEvent.click(screen.getByRole('button', { name: /Edit Concept/i }));

    // 1. 3-item bar-chart with baselineIndex: undefined & showDelta: undefined shows Show Δ Badge UNCHECKED
    const showDeltaCheckbox = screen.getByRole('checkbox', {
      name: /Show Δ Badge/i,
    }) as HTMLInputElement;
    expect(showDeltaCheckbox.checked).toBe(false);

    // Toggling Show Δ Badge ON sets showDelta: true and auto-sets baselineIndex: 0 for 3+ items
    fireEvent.click(showDeltaCheckbox);
    expect(showDeltaCheckbox.checked).toBe(true);
    const baselineSelect = screen.getByLabelText('Baseline Item') as HTMLSelectElement;
    expect(baselineSelect.value).toBe('0');

    // 2. Comparison block with rightTone: undefined shows 'accent' in Right Tone selector
    const rightToneSelect = screen.getByLabelText('Block 2 right column tone') as HTMLSelectElement;
    expect(rightToneSelect.value).toBe('accent');

    // 3. Adding segments to item 1 renders segment inputs, auto-syncs total, and updates inline Preview with stacked segment rects
    const addSegBtn = screen.getByRole('button', { name: 'Add segment to bar chart item 1' });
    fireEvent.click(addSegBtn);

    const seg1Label = screen.getByLabelText(
      'Bar chart item 1 segment 1 label'
    ) as HTMLInputElement;
    const seg1Value = screen.getByLabelText(
      'Bar chart item 1 segment 1 value'
    ) as HTMLInputElement;
    const seg1Tone = screen.getByLabelText(
      'Bar chart item 1 segment 1 tone'
    ) as HTMLSelectElement;
    expect(seg1Label.value).toBe('Segment 1');
    expect(seg1Value.value).toBe('16');
    expect(seg1Tone.value).toBe('sky');

    // Rename segment 1 and update its value while matched to total (auto-syncs item 1 total!)
    fireEvent.change(seg1Label, { target: { value: 'Header Bits' } });
    fireEvent.change(seg1Value, { target: { value: '10' } });
    const item1ValueInput = screen.getByLabelText('Bar chart item 1 value') as HTMLInputElement;
    expect(item1ValueInput.value).toBe('10');

    // Add a second segment (sum becomes 11 vs total 10), then click Sync total
    fireEvent.click(addSegBtn);
    const seg2Label = screen.getByLabelText(
      'Bar chart item 1 segment 2 label'
    ) as HTMLInputElement;
    const seg2Value = screen.getByLabelText(
      'Bar chart item 1 segment 2 value'
    ) as HTMLInputElement;
    fireEvent.change(seg2Label, { target: { value: 'Payload Bits' } });
    fireEvent.change(seg2Value, { target: { value: '6' } });

    const syncBtn = screen.getByRole('button', { name: 'Sync total' }) as HTMLButtonElement;
    expect(syncBtn.disabled).toBe(false);
    fireEvent.click(syncBtn);
    expect(item1ValueInput.value).toBe('16');
    expect(syncBtn.disabled).toBe(true);

    // Toggle inline Preview on block #1 and assert stacked segment rects render inside the preview chart
    const previewButtons = screen.getAllByRole('button', { name: /^Preview$/i });
    fireEvent.click(previewButtons[0]);

    const previewSvgs = screen.getAllByRole('group', { name: 'Three-Tier Budget bar chart (bits)' });
    expect(previewSvgs.length).toBeGreaterThanOrEqual(2);
    const tierARow = within(previewSvgs[0]).getByRole('graphics-symbol', {
      name: /Tier A: 16 bits/i,
    });
    const rectTitles = Array.from(tierARow.querySelectorAll('rect title')).map(
      (t) => t.textContent ?? ''
    );
    expect(rectTitles).toContain('Header Bits: 10 bits');
    expect(rectTitles).toContain('Payload Bits: 6 bits');
  });
});

describe('PresentationMode Space Guard & Flow-Graph Slide', () => {
  it('does NOT advance slides when Space is pressed while focused on an interactive button inside a slide', () => {
    const doc = makeVisualDoc({
      presentation: [
        {
          id: 'slide-concept-1',
          kind: 'concept',
          title: 'Concept Slide',
          refId: 'c-chart',
          enabled: true,
        },
        {
          id: 'slide-qa-2',
          kind: 'qa',
          title: 'Second Slide Q&A',
          enabled: true,
        },
      ],
    });

    render(
      <PresentationMode
        open={true}
        doc={doc}
        isAuthorMode={false}
        onClose={vi.fn()}
        onUpdateSlides={vi.fn()}
        onCaptureQuestion={vi.fn()}
      />
    );

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Concept Slide');

    // Focus the interactive "Reveal answer" button inside the slide and press Space
    const revealBtn = screen.getByRole('button', { name: /Reveal answer/i });
    revealBtn.focus();
    fireEvent.keyDown(revealBtn, { key: ' ' });

    // Must still be on slide 1!
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Concept Slide');

    // Pressing Space when focus is on non-interactive stage container DOES advance to slide 2
    const stageDialog = screen.getByRole('dialog', { name: 'Guided Presentation Mode' });
    stageDialog.focus();
    fireEvent.keyDown(stageDialog, { key: ' ' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Second Slide Q&A');
  });

  it('includes a flow-graph slide when traces exist and renders FlowGraphView when navigated to', () => {
    const docWithTraces = makeVisualDoc();
    const defaultSlides = buildDefaultSlides(docWithTraces);
    expect(defaultSlides.some((s) => s.kind === 'flow-graph')).toBe(true);

    const docWithoutTraces = makeVisualDoc({ traces: [] });
    expect(buildDefaultSlides(docWithoutTraces).some((s) => s.kind === 'flow-graph')).toBe(false);

    render(
      <PresentationMode
        open={true}
        doc={docWithTraces}
        isAuthorMode={false}
        onClose={vi.fn()}
        onUpdateSlides={vi.fn()}
        onCaptureQuestion={vi.fn()}
      />
    );

    // Jump directly to the auto-generated Execution Flow & Call Tree slide
    const flowSlideDot = screen.getByRole('button', {
      name: /Jump to slide \d+: Execution Flow & Call Tree/i,
    });
    fireEvent.click(flowSlideDot);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Execution Flow & Call Tree');
    // FlowGraphView is mounted inside the slide
    expect(screen.getByRole('group', { name: 'Execution flow connections' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Execution Graph/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Call Stack Tree/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Step 1 of 1: Tick Movement/i })).toBeTruthy();
  });

  it('includes a flow-graph slide in SAMPLE_UNREAL_CL custom presentation deck', () => {
    expect(Array.isArray(SAMPLE_UNREAL_CL.presentation)).toBe(true);
    const flowSlide = SAMPLE_UNREAL_CL.presentation?.find((s) => s.kind === 'flow-graph');
    expect(flowSlide).toBeTruthy();
    expect(flowSlide?.enabled).not.toBe(false);
  });
});
