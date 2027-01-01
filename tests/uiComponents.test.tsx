// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ClarityDocument, LearningBlock } from '@shared/schema';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { LearningBlockList, sanitizeMermaidSvg } from '@/components/LearningBlocks';
import {
  ReviewReadinessView,
  type ReviewSessionState,
} from '@/components/ReviewReadinessView';
import { OverviewView } from '@/components/OverviewView';
import { CommandPalette } from '@/components/CommandPalette';
import { PresentationMode } from '@/components/PresentationMode';

function makeUiTestDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'ui-doc-1',
    title: 'Clamp Dash Velocity & Sync Network State',
    summary: 'Prevents zero-vector dash launches and clears stale packet flags.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'perforce',
      changelistId: 'CL #9001',
      branchOrStream: '//Game/Main',
      stats: { filesChanged: 2, additions: 12, deletions: 3 },
    },
    files: [
      {
        id: 'file-dash',
        path: 'Source/Movement/DashController.cpp',
        language: 'cpp',
        category: 'core',
        status: 'modified',
        additions: 8,
        deletions: 2,
        lines: [
          { lineNumber: 1, text: 'void UDashController::RequestDash(FVector Dir) {', change: 'context' },
          { lineNumber: 2, text: '  if (Dir.IsNearlyZero()) return;', change: 'added' },
          { lineNumber: 3, text: '  DashVelocity = Dir.GetSafeNormal() * 1200.f;', change: 'added' },
          { lineNumber: 4, text: '}', change: 'context' },
        ],
      },
      {
        id: 'file-net',
        path: 'Source/Net/DashNetSync.cpp',
        language: 'cpp',
        category: 'wiring',
        status: 'modified',
        additions: 4,
        deletions: 1,
        lines: [
          { lineNumber: 10, text: 'void FDashPacket::Clear() {', change: 'context' },
          { lineNumber: 11, text: '  bWantsDash = false;', change: 'added' },
          { lineNumber: 12, text: '}', change: 'context' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [
      {
        id: 'concept-guard',
        title: 'Zero-Vector Input Guard',
        category: 'Movement',
        difficulty: 'foundational',
        tldr: 'Rejects near-zero input before normalizing velocity.',
        whyItMattersHere: 'Prevents NaN propagation into replicated movement.',
        relatedFiles: ['DashController.cpp'],
        blocks: [],
      },
    ],
    traces: [],
    assumptions: [
      {
        id: 'asm-1',
        statement: 'Dash direction is normalized prior to replication.',
        category: 'state',
        severity: 'high',
        ifViolated: 'Clients diverge from server position.',
        guardOrMitigation: 'Use GetSafeNormal().',
        status: 'flagged',
        anchor: { fileId: 'file-dash', startLine: 3, label: 'DashController.cpp:3' },
      },
    ],
    qa: [
      {
        id: 'qa-1',
        question: 'Should zero-vector rejections increment telemetry?',
        askedBy: 'bob',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['telemetry'],
        createdAt: '2026-01-01T00:05:00.000Z',
      },
    ],
    ...overrides,
  };
}

function makeReviewSession(): ReviewSessionState {
  return {
    verdict: 'comment',
    exportFormat: 'github',
    reviewerNotes: '',
    checkedFileIds: [],
    checkedConceptIds: [],
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ErrorBoundary', () => {
  it('renders children normally when no error is thrown', () => {
    render(
      <ErrorBoundary label="Overview">
        <div>Healthy Panel Content</div>
      </ErrorBoundary>
    );

    expect(screen.getByText('Healthy Panel Content')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('catches a thrown render error, displays role="alert" recovery UI, and resets on "Try Again"', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    let shouldThrow = true;
    function FlakyPanel() {
      if (shouldThrow) {
        throw new Error('Boom during render');
      }
      return <div>Recovered Panel Content</div>;
    }

    render(
      <ErrorBoundary label="Debugger">
        <FlakyPanel />
      </ErrorBoundary>
    );

    const alert = screen.getByRole('alert');
    expect(alert).toBeTruthy();
    expect(alert.textContent).toContain('Debugger encountered an error');
    expect(alert.textContent).toContain('Boom during render');

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: /Try Again/i }));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Recovered Panel Content')).toBeTruthy();
  });
});

describe('sanitizeMermaidSvg & LearningBlocks', () => {
  it('strips scripts, iframes, event handlers, SMIL tags, dangerous URIs, and scopes style rules while preserving safe foreignObject content', () => {
    const dirtySvg = [
      '<svg id="mmd-test" xmlns="http://www.w3.org/2000/svg" onload="alert(1)">',
      '<style>@import url("https://evil.example/a.css"); body { color: red; background: url(https://evil.example/bg.png); } .node rect { fill: #fff; }</style>',
      '<script>alert("xss")</script>',
      '<iframe src="https://evil.example"></iframe>',
      '<g onclick="steal()">',
      '<a href="javascript:alert(2)"><text>Bad Link</text></a>',
      '<set attributeName="href" to="javascript:alert(3)" />',
      '<foreignObject width="120" height="40"><div xmlns="http://www.w3.org/1999/xhtml"><span onclick="evil()">Label</span><script>evil()</script></div></foreignObject>',
      '</g>',
      '</svg>',
    ].join('');

    const sanitized = sanitizeMermaidSvg(dirtySvg, 'mmd-test');
    expect(sanitized).toBeTruthy();
    expect(sanitized).not.toMatch(/<script/i);
    expect(sanitized).not.toMatch(/<iframe/i);
    expect(sanitized).not.toMatch(/\bonload\s*=/i);
    expect(sanitized).not.toMatch(/\bonclick\s*=/i);
    expect(sanitized).not.toMatch(/<set\b/i);
    expect(sanitized).not.toMatch(/javascript:/i);
    expect(sanitized).not.toMatch(/@import/i);
    expect(sanitized).not.toMatch(/url\s*\(/i);

    // Scopes CSS rules to the diagram SVG id
    expect(sanitized).toContain('#mmd-test');

    // Preserves safe foreignObject HTML labels
    expect(sanitized).toMatch(/<foreignObject\b/i);
    expect(sanitized).toContain('Label');
  });

  it('preserves pre-rendered standalone Mermaid SVG scope IDs idempotently across double sanitization', () => {
    const preRenderedSvg = `
      <svg id="cc-exp-mmd-dark-abc-0" xmlns="http://www.w3.org/2000/svg">
        <style>
          #cc-exp-mmd-dark-abc-0 .node rect { fill: #18181e; stroke: #60a5fa; }
        </style>
        <g class="node"><rect width="40" height="20" /></g>
      </svg>
    `;

    const firstPass = sanitizeMermaidSvg(preRenderedSvg, 'cc-mmd-dark-r0');
    const secondPass = sanitizeMermaidSvg(firstPass);

    expect(firstPass).toContain('id="cc-exp-mmd-dark-abc-0"');
    expect(firstPass).toContain('#cc-exp-mmd-dark-abc-0 .node rect');
    expect(firstPass).not.toContain('#cc-mmd-dark-r0');
    expect(secondPass).toContain('#cc-exp-mmd-dark-abc-0 .node rect');
    expect(secondPass).not.toContain('#cc-exp-mmd-dark-abc-0 #cc-exp-mmd-dark-abc-0');
    expect(secondPass).not.toContain('#cc-mmd-dark-r0');

    // Invalid root id falls back to safe scopeId argument and replaces the invalid id on <svg>
    const invalidIdSvg = `
      <svg id="bad id!" xmlns="http://www.w3.org/2000/svg">
        <style>.node rect { fill: #fff; }</style>
        <g class="node"><rect width="10" height="10" /></g>
      </svg>
    `;
    const repaired = sanitizeMermaidSvg(invalidIdSvg, 'cc-mmd-safe-1');
    expect(repaired).toContain('id="cc-mmd-safe-1"');
    expect(repaired).toContain('#cc-mmd-safe-1 .node rect');
  });

  it('renders safe https image blocks as <img> and blocks javascript: and data:text/html URLs', () => {
    const blocks: LearningBlock[] = [
      {
        type: 'image',
        title: 'Safe Diagram',
        src: 'https://example.com/diagram.png',
        alt: 'Architecture diagram',
      },
      {
        type: 'image',
        title: 'Blocked JS Image',
        src: 'javascript:alert(1)',
        alt: 'Should be blocked',
      },
      {
        type: 'image',
        title: 'Blocked HTML Data Image',
        src: 'data:text/html;base64,PHNjcmlwdD4=',
        alt: 'Should also be blocked',
      },
    ];

    const { container } = render(<LearningBlockList blocks={blocks} scopeKey="img-test" />);
    const imgs = container.querySelectorAll('img');
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute('src')).toBe('https://example.com/diagram.png');
    expect(imgs[0].getAttribute('alt')).toBe('Architecture diagram');
    expect(screen.getAllByText('Image unavailable')).toHaveLength(2);
  });

  it('reveals callout active-recall answers on click without crashing', () => {
    const blocks: LearningBlock[] = [
      {
        type: 'callout',
        variant: 'check',
        title: 'Quick Check',
        body: 'What happens if Dir is a zero vector?',
        answer: 'RequestDash returns early before normalizing Dir.',
      },
    ];

    render(<LearningBlockList blocks={blocks} scopeKey="recall-test" />);
    expect(screen.queryByText('RequestDash returns early before normalizing Dir.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Reveal answer/i }));
    expect(screen.getByText('RequestDash returns early before normalizing Dir.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Hide answer/i })).toBeTruthy();
  });
});

describe('ReviewReadinessView', () => {
  it('renders WAI-ARIA tablist with 5 tabs and tabpanel and moves selection on ArrowRight', () => {
    const doc = makeUiTestDoc();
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

    const tablist = screen.getByRole('tablist');
    expect(tablist).toBeTruthy();
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(5);
    expect(screen.getByRole('tabpanel')).toBeTruthy();

    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('aria-selected')).toBe('false');

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });

    expect(tabs[0].getAttribute('aria-selected')).toBe('false');
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[1]);
  });

  it('omits "Run AI Risk Audit" and "Upload Round 2 Revision" buttons in standalone/reviewer mode when callbacks are omitted', () => {
    const doc = makeUiTestDoc();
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

    // Switch to Risks & Assumptions tab
    fireEvent.click(screen.getByRole('tab', { name: /Risks & Assumptions/i }));
    expect(screen.queryByRole('button', { name: /Run AI Risk Audit/i })).toBeNull();

    // Switch to Revisions & Sign-Off tab
    fireEvent.click(screen.getByRole('tab', { name: /Revisions & Sign-Off/i }));
    expect(
      screen.queryByRole('button', { name: /Upload Round 2 Revision|Upload Revision Round/i })
    ).toBeNull();
  });

  it('renders and invokes "Run AI Risk Audit" and "Upload Round 2 Revision" buttons in author mode', () => {
    const doc = makeUiTestDoc();
    const onRunAiRiskAudit = vi.fn();
    const onRequestRevisionUpload = vi.fn();

    render(
      <ReviewReadinessView
        doc={doc}
        isAuthorMode={true}
        auditingRisks={false}
        aiProviderLabel="Demo"
        reviewSession={makeReviewSession()}
        onUpdateReviewSession={vi.fn()}
        onUpdateDoc={vi.fn()}
        onRunAiRiskAudit={onRunAiRiskAudit}
        onJumpToAnchor={vi.fn()}
        onJumpToFile={vi.fn()}
        onJumpToQa={vi.fn()}
        onRequestRevisionUpload={onRequestRevisionUpload}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: /Risks & Assumptions/i }));
    const auditBtn = screen.getByRole('button', { name: /Run AI Risk Audit/i });
    fireEvent.click(auditBtn);
    expect(onRunAiRiskAudit).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('tab', { name: /Revisions & Sign-Off/i }));
    const uploadBtn = screen.getByRole('button', { name: /Upload Round 2 Revision/i });
    fireEvent.click(uploadBtn);
    expect(onRequestRevisionUpload).toHaveBeenCalledTimes(1);
  });
});

describe('OverviewView empty-trace navigation', () => {
  it('omits Debugger in the 3-step review guide when traces is empty and navigates cleanly via "Inspect Code Diff" and guide actions', () => {
    const doc = makeUiTestDoc({ traces: [] });
    const onStartTrace = vi.fn();
    const onJumpToFile = vi.fn();
    const onOpenAudit = vi.fn();

    const { rerender } = render(
      <OverviewView
        doc={doc}
        isAuthorMode={false}
        onStartTrace={onStartTrace}
        onJumpToFile={onJumpToFile}
        onOpenConcepts={vi.fn()}
        onOpenFlowGraph={vi.fn()}
        onOpenAudit={onOpenAudit}
        onOpenPresentation={vi.fn()}
        onOpenQa={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /^Inspect Code Diff$/i }));
    expect(onJumpToFile).toHaveBeenCalledWith('file-dash');

    // Expand the collapsed 3-step review guide: Debugger is omitted when traces.length === 0
    fireEvent.click(screen.getByRole('button', { name: /How to Review This Change/i }));
    expect(screen.getByText('Orient')).toBeTruthy();
    expect(screen.getByText('Inspect')).toBeTruthy();
    expect(screen.getByText('Resolve & Sign Off')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Debugger/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Diff Browser$/i }));
    expect(onJumpToFile).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: /^Sign-Off$/i }));
    expect(onOpenAudit).toHaveBeenCalledWith('sign-off');

    // When traces exist, Debugger appears in 01 Orient and routes directly to the trace
    const docWithTrace = makeUiTestDoc({
      traces: [
        {
          id: 'trace-1',
          title: 'Dash Guard Trace',
          badge: 'Happy Path',
          description: 'Walks through dash guard.',
          steps: [
            {
              id: 'step-1',
              title: 'Guard Input',
              phase: 'Validate',
              fileId: 'file-dash',
              startLine: 2,
              endLine: 3,
              narrative: 'Returns early on zero input.',
              whyThisMatters: 'Prevents NaN velocity.',
              callStack: [],
              watches: [],
            },
          ],
        },
      ],
    });
    rerender(
      <OverviewView
        doc={docWithTrace}
        isAuthorMode={false}
        onStartTrace={onStartTrace}
        onJumpToFile={onJumpToFile}
        onOpenConcepts={vi.fn()}
        onOpenFlowGraph={vi.fn()}
        onOpenAudit={onOpenAudit}
        onOpenPresentation={vi.fn()}
        onOpenQa={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Debugger$/i }));
    expect(onStartTrace).toHaveBeenCalledWith('trace-1');
  });
});

describe('CommandPalette', () => {
  it('opens with role="dialog", filters files and concepts by query, and invokes onClose on Escape', () => {
    const doc = makeUiTestDoc();
    const onClose = vi.fn();

    render(
      <CommandPalette
        open={true}
        doc={doc}
        onClose={onClose}
        onJumpToFile={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToQa={vi.fn()}
        onOpenTab={vi.fn()}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: /Command palette/i });
    expect(dialog).toBeTruthy();

    const searchInput = screen.getByRole('combobox');
    fireEvent.change(searchInput, { target: { value: 'DashController' } });
    expect(screen.getByRole('option', { name: /^DashController\.cpp\b/i })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /^DashNetSync\.cpp\b/i })).toBeNull();

    fireEvent.change(searchInput, { target: { value: 'Zero-Vector' } });
    expect(screen.getByRole('option', { name: /Zero-Vector Input Guard/i })).toBeTruthy();

    fireEvent.keyDown(searchInput, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('PresentationMode TraceStepSlide a11y & virtualization', () => {
  it('uses roving tabIndex, concise aria-labels, keyboard navigation, and windows files over 250 lines', () => {
    const largeLines = Array.from({ length: 340 }, (_, i) => ({
      lineNumber: i + 1,
      text: `int value_${i + 1} = ${i + 1};`,
      change: i === 4 ? ('added' as const) : ('context' as const),
    }));

    const doc = makeUiTestDoc({
      files: [
        {
          id: 'file-big',
          path: 'Source/BigFile.cpp',
          language: 'cpp',
          status: 'modified',
          additions: 1,
          deletions: 0,
          lines: largeLines,
        },
      ],
      traces: [
        {
          id: 'trace-1',
          title: 'Large File Walkthrough',
          badge: 'Happy Path',
          description: 'Exercises trace slide rendering.',
          steps: [
            {
              id: 'step-1',
              title: 'Compute Value 5',
              phase: 'Core',
              fileId: 'file-big',
              startLine: 5,
              endLine: 5,
              narrative: 'Sets value_5.',
              whyThisMatters: 'Verifies roving focus and windowing.',
              callStack: [{ fn: 'Run', fileId: 'file-big', fileName: 'BigFile.cpp', line: 5 }],
              watches: [],
            },
          ],
        },
      ],
      presentation: [
        {
          id: 'slide-trace-1',
          kind: 'trace-step',
          title: 'Live Trace: Compute Value 5',
          traceId: 'trace-1',
          refId: 'step-1',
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

    // Virtualization: should render far fewer than 340 interactive line buttons
    const lineButtons = screen.getAllByRole('button', { name: /^Line \d+, / });
    expect(lineButtons.length).toBeGreaterThan(10);
    expect(lineButtons.length).toBeLessThan(150);

    // Roving tabIndex: exactly one interactive line has tabIndex=0
    const tabbableLines = lineButtons.filter((el) => el.getAttribute('tabindex') === '0');
    expect(tabbableLines).toHaveLength(1);
    expect(tabbableLines[0].getAttribute('aria-label')).toBe('Line 5, click to pin line');

    // ArrowDown moves roving focus to Line 6, and Space toggles pinned state
    tabbableLines[0].focus();
    fireEvent.keyDown(tabbableLines[0], { key: 'ArrowDown' });
    const line6 = screen.getByRole('button', { name: 'Line 6, click to pin line' });
    expect(line6.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(line6);

    fireEvent.keyDown(line6, { key: ' ' });
    expect(screen.getByRole('button', { name: 'Line 6, pinned' })).toBeTruthy();
  });
});
