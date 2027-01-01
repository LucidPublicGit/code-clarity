// @vitest-environment happy-dom
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  ClarityDocument,
  CodeFile,
  DebugTrace,
  PresentationSlide,
  TraceStep,
} from '@shared/schema';
import { TraceStepEditor } from '@/components/TraceStepEditor';
import { DebuggerView } from '@/components/DebuggerView';
import { CodeViewport } from '@/components/debugger/CodeViewport';
import type { DiffDisplayMode } from '@/components/debugger/types';
import { FlowGraphView } from '@/components/FlowGraphView';
import { ConceptsView } from '@/components/ConceptsView';
import { QAView } from '@/components/QAView';
import { AssumptionsTab } from '@/components/readiness/AssumptionsTab';
import type { FileIndex } from '@/components/readiness/types';
import { ImportModal } from '@/components/ImportModal';
import { PresentationMode } from '@/components/PresentationMode';
import {
  buildMeasuredPrefixOffsets,
  findRowIndexAtOffset,
  resolveRefJump,
} from '@/components/presentation/presentationUtils';
import { TraceStepInspector } from '@/components/presentation/TraceStepInspector';
import {
  applyReviewerOverlay,
  clearStoredReviewerOverlay,
  hasStoredReviewerOverlay,
  saveReviewerOverlay,
} from '@/components/shell/standaloneOverlay';
import {
  detectDroppedReviewFeedbackPatch,
  parseDroppedWorkspaceFile,
} from '@/components/shell/reviewPatchImport';
import { createReviewFeedbackPatch, mergeReviewFeedbackPatch } from '@/lib/reviewExporter';

function makeFileIndex(files: CodeFile[]): FileIndex {
  const byId = new Map<string, CodeFile>();
  const byPath = new Map<string, CodeFile>();
  const byBaseNameLower = new Map<string, CodeFile>();
  for (const f of files) {
    byId.set(f.id, f);
    byPath.set(f.path, f);
    const parts = f.path.split(/[/\\]/);
    const base = (parts[parts.length - 1] || f.path).toLowerCase();
    if (!byBaseNameLower.has(base)) {
      byBaseNameLower.set(base, f);
    }
  }
  return { byId, byPath, byBaseNameLower };
}

function makeInteractiveDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'interactive-doc-1',
    title: 'Dash Movement & State Guards',
    summary: 'Validates dash velocity clamping and network replication flags.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'perforce',
      changelistId: 'CL #9001',
      branchOrStream: '//Game/Main',
      stats: { filesChanged: 2, additions: 10, deletions: 3 },
    },
    files: [
      {
        id: 'file-dash',
        path: 'Source/Movement/DashController.cpp',
        language: 'cpp',
        category: 'core',
        status: 'modified',
        additions: 6,
        deletions: 2,
        lines: [
          { lineNumber: 1, text: 'void UDashController::RequestDash(FVector Dir) {', change: 'context' },
          { lineNumber: 2, oldLineNumber: 2, text: '  DashVelocity = Dir * 1200.f;', change: 'removed' },
          { lineNumber: 2, text: '  if (Dir.IsNearlyZero()) return;', change: 'added' },
          { lineNumber: 3, text: '  DashVelocity = Dir.GetSafeNormal() * 1200.f;', change: 'added' },
          { lineNumber: 4, text: '  bWantsDash = true;', change: 'added' },
          { lineNumber: 5, text: '  CommitDashState();', change: 'context' },
          { lineNumber: 6, text: '}', change: 'context' },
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
          { lineNumber: 12, text: '  DashDir = FVector::ZeroVector;', change: 'added' },
          { lineNumber: 13, text: '}', change: 'context' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [
      {
        id: 'concept-1',
        title: 'Zero-Vector Input Guard',
        category: 'Movement',
        difficulty: 'foundational',
        tldr: 'Prevents NaN velocity on empty input.',
        whyItMattersHere: 'Protects replicated movement physics.',
        relatedFiles: ['DashController.cpp'],
        blocks: [],
      },
    ],
    traces: [
      {
        id: 'trace-main',
        title: 'Dash Happy Path',
        badge: 'Happy Path',
        description: 'Client requests dash and commits state.',
        steps: [
          {
            id: 'step-1',
            title: 'Guard Input Direction',
            phase: 'Validate',
            fileId: 'file-dash',
            startLine: 2,
            endLine: 3,
            narrative: 'Rejects near-zero input before normalizing.',
            whyThisMatters: 'Avoids NaN propagation.',
            callStack: [
              { fn: 'UDashController::RequestDash', fileId: 'file-dash', fileName: 'DashController.cpp', line: 2 },
              { fn: 'FEngineLoop::Tick', fileId: 'external-engine-file', fileName: 'EngineLoop.cpp', line: 412 },
            ],
            watches: [{ name: 'bWantsDash', value: 'true', previousValue: 'false', changed: true }],
          },
          {
            id: 'step-2',
            title: 'Commit Dash State',
            phase: 'Commit',
            fileId: 'file-dash',
            startLine: 4,
            endLine: 5,
            narrative: 'Marks dash active and notifies replication.',
            whyThisMatters: 'Ensures server receives move flags.',
            callStack: [
              { fn: 'UDashController::CommitDashState', fileId: 'file-dash', fileName: 'DashController.cpp', line: 5 },
              { fn: 'UDashController::RequestDash', fileId: 'file-dash', fileName: 'DashController.cpp', line: 4 },
            ],
            watches: [],
          },
          {
            id: 'step-3',
            title: 'Reset Packet Pool',
            phase: 'Cleanup',
            fileId: 'file-net',
            startLine: 10,
            endLine: 12,
            narrative: 'Clears pooled packet flags.',
            whyThisMatters: 'Prevents phantom dashes.',
            callStack: [
              { fn: 'FDashPacket::Clear', fileId: 'file-net', fileName: 'DashNetSync.cpp', line: 11 },
            ],
            watches: [],
          },
        ],
      },
    ],
    assumptions: [
      {
        id: 'asm-1',
        statement: 'Dash direction is normalized prior to replication.',
        category: 'networking',
        severity: 'high',
        ifViolated: 'Clients diverge from server position.',
        guardOrMitigation: 'Use GetSafeNormal().',
        status: 'flagged',
        anchor: { fileId: 'file-dash', startLine: 3, label: 'DashController.cpp:3' },
      },
      {
        id: 'asm-2',
        statement: 'Pool Clear() resets bWantsDash on every reuse.',
        category: 'state',
        severity: 'medium',
        ifViolated: 'Stale flags trigger phantom dashes.',
        guardOrMitigation: 'Zero all fields in Clear().',
        status: 'unverified',
      },
      {
        id: 'asm-3',
        statement: 'Zero-vector guard adds negligible CPU overhead.',
        category: 'performance',
        severity: 'low',
        ifViolated: 'Extra branch per input frame.',
        guardOrMitigation: 'Branch predicted taken.',
        status: 'verified',
      },
    ],
    verification: {
      summary: 'Dash test suite results.',
      environment: 'CI Linux',
      cases: [
        {
          id: 'ver-1',
          name: 'Zero-vector rejection unit test',
          kind: 'automated',
          status: 'pending',
          result: 'Queued',
        },
        {
          id: 'ver-2',
          name: 'Replication packet bit budget',
          kind: 'benchmark',
          status: 'pass',
          result: '24 bits/frame',
        },
      ],
    },
    qa: [
      {
        id: 'qa-author',
        question: 'Why normalize after IsNearlyZero instead of before?',
        answer: 'Avoids dividing by near-zero magnitude.',
        askedBy: 'alice',
        role: 'author',
        status: 'answered',
        tags: ['math'],
        createdAt: '2026-01-01T00:01:00.000Z',
      },
      {
        id: 'qa-reviewer',
        question: 'Should zero-vector rejections increment telemetry?',
        askedBy: 'bob',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['telemetry'],
        createdAt: '2026-01-01T00:02:00.000Z',
      },
      {
        id: 'qa-local',
        question: 'Check if DashNetSync needs a unit test for Clear().',
        askedBy: 'Reviewer',
        role: 'local',
        status: 'unanswered',
        tags: ['tests'],
        createdAt: '2026-01-01T00:03:00.000Z',
      },
    ],
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('TraceStepEditor', () => {
  it('supports multi-digit Start/End line typing without mid-keystroke clamping and commits on blur', () => {
    const fileLines = Array.from({ length: 51 }, (_, i) => ({
      lineNumber: 10 + i,
      text: `int line_${10 + i} = ${i};`,
      change: 'context' as const,
    }));
    const doc = makeInteractiveDoc({
      files: [
        {
          id: 'file-offset',
          path: 'Source/OffsetFile.cpp',
          language: 'cpp',
          status: 'modified',
          additions: 5,
          deletions: 0,
          lines: fileLines,
        },
      ],
      traces: [
        {
          id: 'trace-offset',
          title: 'Offset Trace',
          badge: 'Test',
          description: 'Tests min=10 bounds.',
          steps: [
            {
              id: 'step-offset-1',
              title: 'Step One',
              phase: 'Run',
              fileId: 'file-offset',
              startLine: 15,
              endLine: 25,
              narrative: 'Narrative',
              whyThisMatters: 'Matters',
              callStack: [{ fn: 'Run', fileId: 'file-offset', fileName: 'OffsetFile.cpp', line: 15 }],
              watches: [],
            },
          ],
        },
      ],
    });

    const onUpdateTrace = vi.fn();

    function ControlledEditor() {
      const [trace, setTrace] = useState<DebugTrace>(doc.traces[0]);
      return (
        <TraceStepEditor
          doc={{ ...doc, traces: [trace] }}
          trace={trace}
          stepIndex={0}
          onUpdateTrace={(next) => {
            onUpdateTrace(next);
            setTrace(next);
          }}
          onClose={vi.fn()}
        />
      );
    }

    render(<ControlledEditor />);

    const startInput = screen.getByLabelText('Start line (10–60)') as HTMLInputElement;
    expect(startInput.value).toBe('15');

    // Typing '4' (below min bound 10) must NOT overwrite to '10' or commit mid-typing
    fireEvent.change(startInput, { target: { value: '4' } });
    expect(startInput.value).toBe('4');
    expect(startInput.getAttribute('aria-invalid')).toBe('true');
    expect(onUpdateTrace).not.toHaveBeenCalled();

    // Continuing to type '42' stays '42' and clears validation error
    fireEvent.change(startInput, { target: { value: '42' } });
    expect(startInput.value).toBe('42');
    expect(startInput.getAttribute('aria-invalid')).toBeNull();
    expect(onUpdateTrace).not.toHaveBeenCalled();

    // Blur commits 42 (and clamps endLine to >= 42)
    fireEvent.blur(startInput);
    expect(onUpdateTrace).toHaveBeenCalledTimes(1);
    const afterStart = onUpdateTrace.mock.calls[0][0] as DebugTrace;
    expect(afterStart.steps[0].startLine).toBe(42);
    expect(afterStart.steps[0].endLine).toBe(42);

    // Multi-digit typing on End Line (min is now 42): '5' -> '55' -> blur commits 55
    const endInput = screen.getByLabelText('End line') as HTMLInputElement;
    fireEvent.change(endInput, { target: { value: '5' } });
    expect(endInput.value).toBe('5');
    expect(endInput.getAttribute('aria-invalid')).toBe('true');
    expect(onUpdateTrace).toHaveBeenCalledTimes(1);

    fireEvent.change(endInput, { target: { value: '55' } });
    expect(endInput.value).toBe('55');
    expect(endInput.getAttribute('aria-invalid')).toBeNull();

    fireEvent.blur(endInput);
    expect(onUpdateTrace).toHaveBeenCalledTimes(2);
    const afterEnd = onUpdateTrace.mock.calls[1][0] as DebugTrace;
    expect(afterEnd.steps[0].endLine).toBe(55);
  });

  it('opens ConfirmDialog on Delete Step and only deletes after confirmation', () => {
    const doc = makeInteractiveDoc();
    const onUpdateTrace = vi.fn();
    const onSelectStep = vi.fn();

    render(
      <TraceStepEditor
        doc={doc}
        trace={doc.traces[0]}
        stepIndex={0}
        onUpdateTrace={onUpdateTrace}
        onSelectStep={onSelectStep}
        onClose={vi.fn()}
      />
    );

    const deleteBtn = screen.getByRole('button', { name: /^Delete$/i });
    fireEvent.click(deleteBtn);

    // Must not delete before confirming
    expect(onUpdateTrace).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('Delete trace step?');

    // Cancelling leaves step intact
    fireEvent.click(within(dialog).getByRole('button', { name: /^Cancel$/i }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onUpdateTrace).not.toHaveBeenCalled();

    // Re-open and confirm deletion
    fireEvent.click(deleteBtn);
    const confirmDialog = screen.getByRole('alertdialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /^Delete Step$/i }));

    expect(onUpdateTrace).toHaveBeenCalledTimes(1);
    const updatedTrace = onUpdateTrace.mock.calls[0][0] as DebugTrace;
    expect(updatedTrace.steps).toHaveLength(2);
    expect(updatedTrace.steps.map((s) => s.id)).toEqual(['step-2', 'step-3']);
  });
});

describe('DebuggerView & CodeViewport', () => {
  it('focuses DebuggerView on Full/Diff + Focus Lines and applies data-spotlight-dimmed in CodeViewport Split-diff mode with zero per-line overflow-x-auto containers', () => {
    const doc = makeInteractiveDoc();
    const { unmount } = render(
      <DebuggerView
        doc={doc}
        activeTraceId="trace-main"
        activeStepIndex={0}
        onSelectTrace={vi.fn()}
        onSelectStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToQa={vi.fn()}
        onAskAboutCode={vi.fn()}
        onAddQaAtLine={vi.fn()}
      />
    );

    // Debugger mode is trace-focused (Full / Diff + Focus Lines) and hides diff-only Split
    expect(screen.queryByRole('button', { name: /^Split$/i })).toBeNull();
    expect(screen.getByRole('button', { name: /^Full$/i }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /^Diff$/i }).getAttribute('aria-pressed')).toBe('false');

    // Focus Lines is enabled by default; active step is lines 2..3 so lines 1,4,5,6 are dimmed
    const focusLinesBtn = screen.getByRole('button', { name: /^Focus Lines$/i });
    expect(focusLinesBtn.getAttribute('aria-pressed')).toBe('true');

    const dbgCodePanel = document.getElementById('debugger-pane-code');
    expect(dbgCodePanel).toBeTruthy();
    expect(dbgCodePanel!.querySelectorAll('[data-spotlight-dimmed="true"]').length).toBeGreaterThan(0);

    const dbgActiveRow = dbgCodePanel!.querySelector('[data-step-active="true"]');
    expect(dbgActiveRow).toBeTruthy();
    expect(dbgActiveRow?.getAttribute('data-spotlight-dimmed')).toBeNull();

    // Toggling Focus Lines off removes data-spotlight-dimmed from all rows
    fireEvent.click(focusLinesBtn);
    expect(focusLinesBtn.getAttribute('aria-pressed')).toBe('false');
    expect(dbgCodePanel!.querySelectorAll('[data-spotlight-dimmed="true"]')).toHaveLength(0);

    unmount();

    // CodeViewport itself still supports Split-diff mode with spotlight dimming and zero per-line overflow-x-auto containers
    function SplitSpotlightHarness() {
      const [diffMode, setDiffMode] = useState<DiffDisplayMode>('split');
      const [spotlightEnabled, setSpotlightEnabled] = useState(true);
      const searchInputRef = useRef<HTMLInputElement | null>(null);
      return (
        <CodeViewport
          activeFile={doc.files[0]}
          activeTraceId="trace-main"
          currentStep={doc.traces[0].steps[0]}
          safeStepIdx={0}
          manualFileId={null}
          focusedLine={null}
          diffMode={diffMode}
          wrapLines={false}
          spotlightEnabled={spotlightEnabled}
          mobilePane="code"
          selectedLineNumber={null}
          activeFileReviewed={false}
          canToggleFileReviewed={false}
          searchOpen={false}
          searchQuery=""
          searchInputRef={searchInputRef}
          inlineAnnotationMap={new Map()}
          risksByLine={new Map()}
          qasByLine={new Map()}
          onJumpToActiveStep={vi.fn()}
          onSetFocusedLine={vi.fn()}
          onSetDiffMode={setDiffMode}
          onToggleWrapLines={vi.fn()}
          onToggleSpotlight={() => setSpotlightEnabled((v) => !v)}
          onSelectMobilePane={vi.fn()}
          onSelectLineNumber={vi.fn()}
          onSetSearchOpen={vi.fn()}
          onSetSearchQuery={vi.fn()}
          onPeekRisk={vi.fn()}
          onPeekQa={vi.fn()}
          onAskAboutCode={vi.fn()}
        />
      );
    }

    const { container } = render(<SplitSpotlightHarness />);

    const splitFocusBtn = screen.getByRole('button', { name: /^Focus Lines$/i });
    expect(splitFocusBtn.getAttribute('aria-pressed')).toBe('true');

    const codePanel = document.getElementById('debugger-pane-code');
    expect(codePanel).toBeTruthy();

    const dimmedRows = codePanel!.querySelectorAll('tr[data-spotlight-dimmed="true"]');
    expect(dimmedRows.length).toBeGreaterThan(0);

    // Active pointer row (line 2) must not be dimmed
    const activePointerRow = codePanel!.querySelector('tr[data-step-active="true"]');
    expect(activePointerRow).toBeTruthy();
    expect(activePointerRow?.getAttribute('data-spotlight-dimmed')).toBeNull();

    // Zero per-line overflow-x-auto elements inside the split diff pane
    expect(codePanel!.querySelectorAll('table .overflow-x-auto')).toHaveLength(0);
    expect(container.querySelectorAll('#debugger-pane-code .overflow-x-auto')).toHaveLength(0);

    // Toggling Focus Lines off removes data-spotlight-dimmed from all split rows
    fireEvent.click(splitFocusBtn);
    expect(splitFocusBtn.getAttribute('aria-pressed')).toBe('false');
    expect(codePanel!.querySelectorAll('tr[data-spotlight-dimmed="true"]')).toHaveLength(0);
  });

  it('restarts from step 0 when clicking Play on the last trace step', () => {
    const doc = makeInteractiveDoc();
    const onSelectStep = vi.fn();

    render(
      <DebuggerView
        doc={doc}
        activeTraceId="trace-main"
        activeStepIndex={doc.traces[0].steps.length - 1}
        onSelectTrace={vi.fn()}
        onSelectStep={onSelectStep}
        onJumpToConcept={vi.fn()}
        onJumpToQa={vi.fn()}
        onAskAboutCode={vi.fn()}
        onAddQaAtLine={vi.fn()}
      />
    );

    const replayBtn = screen.getByRole('button', { name: /Replay auto-play from step 1/i });
    fireEvent.click(replayBtn);

    expect(onSelectStep).toHaveBeenCalledWith(0);
  });

  it('keeps the current file open and displays the external frame notice when clicking an external stack frame', () => {
    const doc = makeInteractiveDoc();

    render(
      <DebuggerView
        doc={doc}
        activeTraceId="trace-main"
        activeStepIndex={0}
        onSelectTrace={vi.fn()}
        onSelectStep={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToQa={vi.fn()}
        onAskAboutCode={vi.fn()}
        onAddQaAtLine={vi.fn()}
      />
    );

    // Active file starts on DashController.cpp (step-1)
    const filesPane = document.getElementById('debugger-pane-files')!;
    const dashFileBtn = within(filesPane).getByRole('button', { name: /^DashController\.cpp\b/i });
    const codePane = document.getElementById('debugger-pane-code')!;
    expect(dashFileBtn.getAttribute('aria-current')).toBe('true');
    expect(codePane.textContent).toContain('DashController.cpp');

    // Click the external stack frame (fileId not in doc.files)
    const externalFrameBtn = within(filesPane).getByRole('button', {
      name: /FEngineLoop::Tick/i,
    });
    fireEvent.click(externalFrameBtn);

    // Current file remains DashController.cpp
    expect(dashFileBtn.getAttribute('aria-current')).toBe('true');
    expect(codePane.textContent).toContain('DashController.cpp');

    // External frame notice is displayed in a polite status banner
    const notice = screen.getByRole('status');
    expect(notice.textContent).toContain(
      'External frame (EngineLoop.cpp:412) is outside the modified files in this changelist.'
    );
  });

  it('wires mobile pane tabs via aria-controls to matching id and role="tabpanel" elements (and avoids orphaned tabpanels on desktop)', () => {
    const doc = makeInteractiveDoc();
    const originalMatchMedia = window.matchMedia;
    const mockViewport = (isDesktop: boolean) => {
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('min-width: 1024px') ? isDesktop : false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })) as typeof window.matchMedia;
    };

    try {
      // Mobile viewport (<1024px): mobile tablist is active and panes have role="tabpanel"
      mockViewport(false);
      const { unmount } = render(
        <DebuggerView
          doc={doc}
          activeTraceId="trace-main"
          activeStepIndex={0}
          onSelectTrace={vi.fn()}
          onSelectStep={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      );

      const tablist = screen.getByRole('tablist', { name: 'Debugger panes' });
      const tabs = within(tablist).getAllByRole('tab');
      expect(tabs).toHaveLength(3);

      for (const tab of tabs) {
        const controlsId = tab.getAttribute('aria-controls');
        expect(controlsId).toBeTruthy();
        const panel = document.getElementById(controlsId!);
        expect(panel).toBeTruthy();
        expect(panel?.getAttribute('role')).toBe('tabpanel');
        expect(panel?.getAttribute('aria-labelledby')).toBe(tab.id);
      }

      unmount();

      // Desktop viewport (>=1024px): mobile tablist is hidden, so panes render semantic sections without orphaned role="tabpanel"
      mockViewport(true);
      render(
        <DebuggerView
          doc={doc}
          activeTraceId="trace-main"
          activeStepIndex={0}
          onSelectTrace={vi.fn()}
          onSelectStep={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      );
      expect(screen.queryAllByRole('tabpanel')).toHaveLength(0);
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});

describe('FlowGraphView', () => {
  it('renders duplicate removed+added line numbers cleanly, exposes aria-pressed on mode/snippet toggles, and uses roving tabIndex on role="tree"', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const doc = makeInteractiveDoc();

    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1280,
    });

    try {
      render(
        <FlowGraphView
          doc={doc}
          activeTraceId="trace-main"
          activeStepIndex={0}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      );

      // Mode & inline code snippet toggles expose aria-pressed (Code Snippets defaults off on desktop >= 1024px)
      const graphBtn = screen.getByRole('button', { name: /Execution Graph/i });
      const treeBtn = screen.getByRole('button', { name: /Call Stack Tree/i });
      const snippetsBtn = screen.getByRole('button', { name: /Code Snippets/i });

      expect(graphBtn.getAttribute('aria-pressed')).toBe('true');
      expect(treeBtn.getAttribute('aria-pressed')).toBe('false');
      expect(snippetsBtn.getAttribute('aria-pressed')).toBe('false');

      // Enable inline code snippets inside flow nodes and verify duplicate removed+added line numbers render cleanly
      fireEvent.click(snippetsBtn);
      expect(snippetsBtn.getAttribute('aria-pressed')).toBe('true');

      // Step 1 spans lines 2..3 where file-dash has BOTH removed lineNumber:2 and added lineNumber:2
      const step1Node = screen.getByRole('button', {
        name: /Step 1 of 3: Guard Input Direction/i,
      });
      expect(step1Node.textContent).toContain('DashVelocity = Dir * 1200.f;');
      expect(step1Node.textContent).toContain('if (Dir.IsNearlyZero()) return;');
      expect(errorSpy).not.toHaveBeenCalled();

      // Toggle back off
      fireEvent.click(snippetsBtn);
      expect(snippetsBtn.getAttribute('aria-pressed')).toBe('false');

      // Switch to Call Stack Tree mode and verify roving tabIndex on role="tree"
      fireEvent.click(treeBtn);
      expect(treeBtn.getAttribute('aria-pressed')).toBe('true');
      expect(graphBtn.getAttribute('aria-pressed')).toBe('false');

      const tree = screen.getByRole('tree', { name: 'Caller to callee execution tree' });
      const treeItems = within(tree).getAllByRole('treeitem');
      expect(treeItems.length).toBeGreaterThanOrEqual(2);

      const tabbableInitial = treeItems.filter((el) => el.getAttribute('tabindex') === '0');
      expect(tabbableInitial).toHaveLength(1);
      for (const item of treeItems) {
        expect(['0', '-1']).toContain(item.getAttribute('tabindex'));
      }

      // Move roving focus via ArrowDown
      const activeIndex = treeItems.indexOf(tabbableInitial[0]);
      const targetKey = activeIndex < treeItems.length - 1 ? 'ArrowDown' : 'ArrowUp';
      tabbableInitial[0].focus();
      fireEvent.keyDown(tabbableInitial[0], { key: targetKey });

      const tabbableAfter = within(tree)
        .getAllByRole('treeitem')
        .filter((el) => el.getAttribute('tabindex') === '0');
      expect(tabbableAfter).toHaveLength(1);
      expect(tabbableAfter[0]).not.toBe(tabbableInitial[0]);
      expect(document.activeElement).toBe(tabbableAfter[0]);
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: originalInnerWidth,
      });
    }
  });
});

describe('ConceptsView', () => {
  it('opens ConfirmDialog on Delete Concept and only calls onDeleteConcept after confirmation', () => {
    const doc = makeInteractiveDoc();
    const onDeleteConcept = vi.fn();

    render(
      <ConceptsView
        doc={doc}
        selectedConceptId="concept-1"
        isAuthorMode={true}
        generatingProposalId={null}
        onSelectConcept={vi.fn()}
        onApproveProposal={vi.fn()}
        onDismissProposal={vi.fn()}
        onProposeMoreConcepts={vi.fn()}
        onAddCustomProposal={vi.fn()}
        onUpdateConcept={vi.fn()}
        onDeleteConcept={onDeleteConcept}
        onJumpToTraceStep={vi.fn()}
        onAskAboutConcept={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Edit Concept/i }));
    fireEvent.click(screen.getByRole('button', { name: /Delete Concept/i }));

    // ConfirmDialog opens without deleting yet
    expect(onDeleteConcept).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('Delete concept?');

    // Cancel aborts deletion
    fireEvent.click(within(dialog).getByRole('button', { name: /^Cancel$/i }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onDeleteConcept).not.toHaveBeenCalled();

    // Confirm executes deletion
    fireEvent.click(screen.getByRole('button', { name: /Delete Concept/i }));
    const confirmDialog = screen.getByRole('alertdialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /^Delete Concept$/i }));

    expect(onDeleteConcept).toHaveBeenCalledTimes(1);
    expect(onDeleteConcept).toHaveBeenCalledWith('concept-1');
  });
});

describe('QAView & AssumptionsTab', () => {
  it('QAView exposes aria-pressed filter buttons, polite count updates, ConfirmDialog deletion, and visible clipboard failure feedback', async () => {
    const doc = makeInteractiveDoc();
    const onDeleteQa = vi.fn();

    // Force clipboard API and legacy execCommand fallback to fail
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn().mockRejectedValue(new Error('Clipboard permission denied')),
      },
    });
    const execCommandSpy = vi.fn(() => false);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      writable: true,
      value: execCommandSpy,
    });

    const { container } = render(
      <QAView
        doc={doc}
        highlightedQaId={null}
        pendingAnchor={null}
        isAuthorMode={true}
        answeringQaId={null}
        onClearPendingAnchor={vi.fn()}
        onAddQa={vi.fn()}
        onUpdateQa={vi.fn()}
        onDeleteQa={onDeleteQa}
        onAskAiToAnswer={vi.fn()}
        onTogglePin={vi.fn()}
        onJumpToAnchor={vi.fn()}
      />
    );

    const allBtn = screen.getByRole('button', { name: /^All \(3\)$/i });
    const unansweredBtn = screen.getByRole('button', { name: /^Unanswered \(2\)$/i });
    const authorBtn = screen.getByRole('button', { name: /^Author \(1\)$/i });
    const myNotesBtn = screen.getByRole('button', { name: /^My Notes \(1\)$/i });

    expect(allBtn.getAttribute('aria-pressed')).toBe('true');
    expect(unansweredBtn.getAttribute('aria-pressed')).toBe('false');
    expect(myNotesBtn.getAttribute('aria-pressed')).toBe('false');

    const countStatus = container.querySelector('p[role="status"][aria-live="polite"]');
    expect(countStatus?.textContent).toContain('Showing 3 of 3 Q&A items');

    // Switch filter -> aria-pressed & polite live region update
    fireEvent.click(unansweredBtn);
    expect(unansweredBtn.getAttribute('aria-pressed')).toBe('true');
    expect(allBtn.getAttribute('aria-pressed')).toBe('false');
    expect(countStatus?.textContent).toContain('Showing 2 of 3 Q&A items');

    fireEvent.click(authorBtn);
    expect(authorBtn.getAttribute('aria-pressed')).toBe('true');
    expect(countStatus?.textContent).toContain('Showing 1 of 3 Q&A items');

    // Delete Q&A opens ConfirmDialog and only deletes after confirming
    fireEvent.click(screen.getByRole('button', { name: 'Delete Q&A thread' }));
    expect(onDeleteQa).not.toHaveBeenCalled();

    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('Delete Q&A Thread');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Delete Thread$/i }));
    expect(onDeleteQa).toHaveBeenCalledTimes(1);
    expect(onDeleteQa).toHaveBeenCalledWith('qa-author');

    // Clipboard failure renders visible (non-sr-only) error feedback
    fireEvent.click(screen.getByRole('button', { name: 'Copy Markdown' }));
    await waitFor(() => {
      expect(screen.getByText('Copy failed — select and copy manually.')).toBeTruthy();
    });
    const errorBanner = screen.getByText('Copy failed — select and copy manually.').closest(
      '[role="status"][aria-live="polite"]'
    );
    expect(errorBanner).toBeTruthy();
    expect(errorBanner?.className).not.toContain('sr-only');
  });

  it('AssumptionsTab reflects filtered counts in aria-live="polite" and confirms deletion via ConfirmDialog', () => {
    const doc = makeInteractiveDoc();
    let latestDoc = doc;
    const onUpdateDoc = vi.fn((updater: (prev: ClarityDocument) => ClarityDocument) => {
      latestDoc = updater(latestDoc);
    });

    const { container } = render(
      <AssumptionsTab
        doc={doc}
        isAuthorMode={true}
        auditingRisks={false}
        fileIndex={makeFileIndex(doc.files)}
        onUpdateDoc={onUpdateDoc}
        onJumpToAnchor={vi.fn()}
      />
    );

    const liveStatus = container.querySelector('p[role="status"][aria-live="polite"]');
    expect(liveStatus?.textContent).toContain('Showing 3 of 3 assumptions');

    // Expand collapsible 2D Severity Matrix to filter by high severity
    const matrixToggle = screen.getByRole('button', { name: /Severity Matrix/i });
    expect(matrixToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(matrixToggle);
    expect(matrixToggle.getAttribute('aria-expanded')).toBe('true');

    // Filter to high severity
    const highBtn = screen.getByRole('button', { name: /^high$/i });
    expect(highBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(highBtn);
    expect(highBtn.getAttribute('aria-pressed')).toBe('true');
    expect(liveStatus?.textContent).toContain('Showing 1 of 3 assumptions');

    // Delete the visible high-severity risk via ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: 'Delete risk' }));
    expect(onUpdateDoc).not.toHaveBeenCalled();

    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('Delete Risk');

    // Cancel does not delete
    fireEvent.click(within(dialog).getByRole('button', { name: /^Cancel$/i }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onUpdateDoc).not.toHaveBeenCalled();

    // Confirm deletes asm-1
    fireEvent.click(screen.getByRole('button', { name: 'Delete risk' }));
    const confirmDialog = screen.getByRole('alertdialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /^Delete Risk$/i }));

    expect(onUpdateDoc).toHaveBeenCalledTimes(1);
    expect((latestDoc.assumptions ?? []).map((a) => a.id)).toEqual(['asm-2', 'asm-3']);
  });
});

describe('ImportModal', () => {
  it('defaults to Git Repo when all CLIs are ready, renders Perforce -u user field & Auto-Draft checkbox, and preserves user-typed fields across bridgeTools updates while open', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);

    const initialTools = { p4: true, git: true, gh: true, claude: false, codex: false, gemini: false };
    const { rerender } = render(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={initialTools}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/bundles',
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      );
    });

    // Git Repo is default-selected when all VCS CLIs are ready
    expect(screen.getByRole('tab', { name: /Git Repo/i }).getAttribute('aria-selected')).toBe('true');

    // Switch to Perforce (p4) tab
    fireEvent.click(screen.getByRole('tab', { name: /Perforce \(p4\)/i }));

    // Perforce primary field and plain-language Auto-fill checkbox are rendered; overrides start collapsed
    const p4ClInput = screen.getByLabelText(/Changelist Number/i) as HTMLInputElement;
    expect(screen.queryByLabelText(/P4USER/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Connection overrides \(optional\)/i }));
    const p4UserInput = screen.getByLabelText(/P4USER/i) as HTMLInputElement;
    const autoDraftCheckbox = screen.getByRole('checkbox', {
      name: /Auto-fill overview, risks & concept ideas/i,
    }) as HTMLInputElement;

    expect(p4UserInput.id).toBe('cc-p4-user');
    expect(autoDraftCheckbox.checked).toBe(true);

    // User types values and unchecks auto-draft
    fireEvent.change(p4ClInput, { target: { value: '48219' } });
    fireEvent.change(p4UserInput, { target: { value: 'alice_p4' } });
    fireEvent.click(autoDraftCheckbox);
    expect(autoDraftCheckbox.checked).toBe(false);

    // Simulate live bridgeTools poll changing while modal stays open
    rerender(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={{ p4: false, git: true, gh: false, claude: true, codex: true, gemini: false }}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    // User-entered Perforce fields and tab selection must NOT be reset
    expect((screen.getByLabelText(/Changelist Number/i) as HTMLInputElement).value).toBe('48219');
    expect((screen.getByLabelText(/P4USER/i) as HTMLInputElement).value).toBe('alice_p4');
    expect(
      (
        screen.getByRole('checkbox', {
          name: /Auto-fill overview, risks & concept ideas/i,
        }) as HTMLInputElement
      ).checked
    ).toBe(false);

    // Switch to Paste Diff tab, enter text, and re-poll bridgeTools again
    fireEvent.click(screen.getByRole('tab', { name: /Paste Diff \/ Patch/i }));
    const titleInput = screen.getByLabelText(/Briefing Title/i) as HTMLInputElement;
    const rawDiffInput = screen.getByLabelText(/Unified Diff or Code/i) as HTMLTextAreaElement;
    fireEvent.change(titleInput, { target: { value: 'Custom Patch Title' } });
    fireEvent.change(rawDiffInput, { target: { value: 'diff --git a/a.ts b/a.ts' } });

    rerender(
      <ImportModal
        open={true}
        bridgeOnline={true}
        bridgeTools={{ p4: true, git: false, gh: true, claude: false, codex: false, gemini: false }}
        onClose={vi.fn()}
        onLoadedDocument={vi.fn()}
      />
    );

    expect((screen.getByLabelText(/Briefing Title/i) as HTMLInputElement).value).toBe(
      'Custom Patch Title'
    );
    expect((screen.getByLabelText(/Unified Diff or Code/i) as HTMLTextAreaElement).value).toBe(
      'diff --git a/a.ts b/a.ts'
    );
  });
});

describe('PresentationMode utilities & TraceStepInspector', () => {
  it('resolveRefJump jumps to a deck slide matching targetTraceId when targetStepId is empty and falls back to peek when absent', () => {
    const activeSlides: PresentationSlide[] = [
      { id: 'slide-overview', kind: 'overview', title: 'Overview', enabled: true },
      {
        id: 'slide-trace-alt',
        kind: 'trace-step',
        title: 'Alt Trace Entry',
        traceId: 'trace-alt',
        refId: 'alt-step-1',
        enabled: true,
      },
      {
        id: 'slide-trace-alt-2',
        kind: 'trace-step',
        title: 'Alt Trace Step 2',
        traceId: 'trace-alt',
        refId: 'alt-step-2',
        enabled: true,
      },
    ];

    // Empty targetStepId still resolves to matching trace-step slide by targetTraceId (non-dead-code path)
    expect(resolveRefJump(activeSlides, 'trace-step', '', 'trace-alt')).toEqual({
      action: 'jump',
      slideId: 'slide-trace-alt',
    });

    // Exact (targetTraceId, targetStepId) match
    expect(resolveRefJump(activeSlides, 'trace-step', 'alt-step-2', 'trace-alt')).toEqual({
      action: 'jump',
      slideId: 'slide-trace-alt-2',
    });

    // Missing trace falls back to peek
    expect(resolveRefJump(activeSlides, 'trace-step', 'missing-step', 'trace-missing')).toEqual({
      action: 'peek',
      traceId: 'trace-missing',
      stepId: 'missing-step',
    });

    // Missing trace with empty stepId falls back to peek with undefined stepId
    expect(resolveRefJump(activeSlides, 'trace-step', '   ', 'trace-missing')).toEqual({
      action: 'peek',
      traceId: 'trace-missing',
      stepId: undefined,
    });
  });

  it('buildMeasuredPrefixOffsets and findRowIndexAtOffset handle heterogeneous row heights accurately', () => {
    const measured = new Map<number, number>([
      [1, 64],
      [3, 100],
    ]);
    // Estimated heights for unmeasured rows: row 2 has a sub-row (51px), others are 23px
    const getEstimatedHeight = (idx: number) => (idx === 2 ? 51 : 23);

    const { offsets, totalHeight } = buildMeasuredPrefixOffsets(5, measured, getEstimatedHeight);

    // Row heights: [23, 64, 51, 100, 23]
    expect(offsets).toEqual([0, 23, 87, 138, 238, 261]);
    expect(totalHeight).toBe(261);

    expect(findRowIndexAtOffset(offsets, -5)).toBe(0);
    expect(findRowIndexAtOffset(offsets, 0)).toBe(0);
    expect(findRowIndexAtOffset(offsets, 22)).toBe(0);
    expect(findRowIndexAtOffset(offsets, 23)).toBe(1);
    expect(findRowIndexAtOffset(offsets, 86)).toBe(1);
    expect(findRowIndexAtOffset(offsets, 87)).toBe(2);
    expect(findRowIndexAtOffset(offsets, 137)).toBe(2);
    expect(findRowIndexAtOffset(offsets, 138)).toBe(3);
    expect(findRowIndexAtOffset(offsets, 237)).toBe(3);
    expect(findRowIndexAtOffset(offsets, 238)).toBe(4);
    expect(findRowIndexAtOffset(offsets, 260)).toBe(4);
    expect(findRowIndexAtOffset(offsets, 261)).toBe(4);
    expect(findRowIndexAtOffset(offsets, 500)).toBe(4);
  });

  it('TraceStepInspector renders an expandable "+N more frames" toggle when call stack exceeds 5 frames', () => {
    const doc = makeInteractiveDoc();
    const deepStep: TraceStep = {
      ...doc.traces[0].steps[0],
      callStack: Array.from({ length: 8 }, (_, idx) => ({
        fn: `StackFrame_${idx}`,
        fileId: 'file-dash',
        fileName: 'DashController.cpp',
        line: idx + 1,
      })),
    };

    render(
      <TraceStepInspector
        doc={doc}
        trace={doc.traces[0]}
        step={deepStep}
        onJumpToRef={vi.fn()}
        onPeekBranch={vi.fn()}
      />
    );

    // Call Stack starts collapsed for live audience focus, previewing only the top frame
    const callStackToggle = screen.getByRole('button', { name: /Call Stack \(8\)/i });
    expect(callStackToggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('StackFrame_4')).toBeNull();

    // Expand Call Stack section -> initially renders first 5 frames and hides frames 5..7
    fireEvent.click(callStackToggle);
    expect(callStackToggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('StackFrame_0')).toBeTruthy();
    expect(screen.getByText('StackFrame_4')).toBeTruthy();
    expect(screen.queryByText('StackFrame_5')).toBeNull();
    expect(screen.queryByText('StackFrame_7')).toBeNull();

    const expandBtn = screen.getByRole('button', { name: '+3 more frames' });
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false');

    // Expand all 8 frames
    fireEvent.click(expandBtn);
    expect(screen.getByText('StackFrame_5')).toBeTruthy();
    expect(screen.getByText('StackFrame_7')).toBeTruthy();

    const collapseBtn = screen.getByRole('button', { name: 'Show fewer frames' });
    expect(collapseBtn.getAttribute('aria-expanded')).toBe('true');

    // Collapse back to 5 frames
    fireEvent.click(collapseBtn);
    expect(screen.queryByText('StackFrame_5')).toBeNull();
    expect(screen.getByRole('button', { name: '+3 more frames' })).toBeTruthy();
  });

  it('PresentationMode opens BranchPeekModal predictably for What-If branches and exposes explicit Jump to Slide when targetTraceId is on-deck even if targetStepId is omitted', () => {
    const base = makeInteractiveDoc();
    const altTrace: DebugTrace = {
      id: 'trace-alt',
      title: 'Alternate Dash Rejection',
      badge: 'Edge Case',
      description: 'Early return path.',
      steps: [
        {
          id: 'alt-step-1',
          title: 'Early Return Guard',
          phase: 'Reject',
          fileId: 'file-dash',
          startLine: 2,
          endLine: 2,
          narrative: 'Returns early on near-zero vector.',
          whyThisMatters: 'Avoids division by zero.',
          callStack: [{ fn: 'RequestDash', fileId: 'file-dash', fileName: 'DashController.cpp', line: 2 }],
          watches: [],
        },
      ],
    };
    const peekOnlyTrace: DebugTrace = {
      id: 'trace-peek-only',
      title: 'Off-Deck Recovery Path',
      badge: 'Recovery',
      description: 'Not present in active slides.',
      steps: [
        {
          id: 'peek-step-1',
          title: 'Server Correction Step',
          phase: 'Recover',
          fileId: 'file-net',
          startLine: 10,
          endLine: 12,
          narrative: 'Reconciles state from server.',
          whyThisMatters: 'Prevents permanent drift.',
          callStack: [{ fn: 'Clear', fileId: 'file-net', fileName: 'DashNetSync.cpp', line: 11 }],
          watches: [],
        },
      ],
    };

    const doc = makeInteractiveDoc({
      traces: [
        {
          ...base.traces[0],
          steps: [
            {
              ...base.traces[0].steps[0],
              branches: [
                {
                  id: 'br-no-step-id',
                  label: 'Jump to Alt Trace',
                  condition: 'Dir.IsNearlyZero()',
                  targetTraceId: 'trace-alt',
                  tone: 'warning',
                },
                {
                  id: 'br-off-deck',
                  label: 'Peek Off-Deck Trace',
                  condition: 'bDesynced',
                  targetTraceId: 'trace-peek-only',
                  tone: 'info',
                },
              ],
            },
          ],
        },
        altTrace,
        peekOnlyTrace,
      ],
      presentation: [
        {
          id: 'slide-1',
          kind: 'trace-step',
          title: 'Main Step',
          traceId: 'trace-main',
          refId: 'step-1',
          enabled: true,
        },
        {
          id: 'slide-alt',
          kind: 'trace-step',
          title: 'Alt Trace Slide',
          traceId: 'trace-alt',
          refId: 'alt-step-1',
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

    // Branch without targetStepId targeting an absent deck trace opens Branch Peek modal without Jump to Slide
    fireEvent.click(screen.getByRole('button', { name: /^Peek Off-Deck Trace/i }));
    const offDeckDialog = screen.getByRole('dialog', {
      name: 'What-If branch preview: Server Correction Step',
    });
    expect(offDeckDialog).toBeTruthy();
    expect(within(offDeckDialog).queryByRole('button', { name: /Jump to Slide/i })).toBeNull();

    // Close peek modal and click branch targeting on-deck trace-alt with empty targetStepId
    fireEvent.click(within(offDeckDialog).getByRole('button', { name: 'Close branch preview' }));
    fireEvent.click(screen.getByRole('button', { name: /^Jump to Alt Trace/i }));

    // Opens BranchPeekModal in-place with an explicit Jump to Slide button resolved by targetTraceId
    const altDialog = screen.getByRole('dialog', {
      name: 'What-If branch preview: Early Return Guard',
    });
    expect(altDialog).toBeTruthy();
    fireEvent.click(within(altDialog).getByRole('button', { name: /Jump to Slide/i }));

    // Clicking Jump to Slide navigates directly to slide-alt showing Early Return Guard
    expect(screen.queryByRole('dialog', { name: /What-If branch preview/i })).toBeNull();
    expect(screen.getByText('Early Return Guard')).toBeTruthy();
  });
});

describe('Standalone overlay & .review.json drop helpers', () => {
  it('persists and restores verification, assumption, and Q&A edits in localStorage overlay and clears cleanly on reset', () => {
    const baseDoc = makeInteractiveDoc();
    expect(hasStoredReviewerOverlay(baseDoc.id)).toBe(false);

    const editedDoc: ClarityDocument = {
      ...baseDoc,
      assumptions: (baseDoc.assumptions ?? []).map((a) =>
        a.id === 'asm-2' ? { ...a, status: 'verified' } : a
      ),
      verification: {
        summary: baseDoc.verification!.summary,
        environment: baseDoc.verification!.environment,
        cases: [
          {
            ...baseDoc.verification!.cases[0],
            status: 'pass',
            result: 'Verified locally by reviewer',
          },
          baseDoc.verification!.cases[1],
          {
            id: 'ver-reviewer-added',
            name: 'High-latency soak test',
            kind: 'manual',
            status: 'fail',
            result: 'Spiked at 250ms RTT',
          },
        ],
      },
      qa: [
        ...baseDoc.qa,
        {
          id: 'qa-overlay-1',
          question: 'Did soak test run with packet loss?',
          askedBy: 'Reviewer',
          role: 'local',
          status: 'unanswered',
          tags: ['soak'],
          createdAt: '2026-01-02T00:00:00.000Z',
        },
      ],
    };

    expect(saveReviewerOverlay(editedDoc)).toBe(true);
    expect(hasStoredReviewerOverlay(baseDoc.id)).toBe(true);

    // Restore overlay onto fresh base document
    const restored = applyReviewerOverlay(baseDoc);
    expect(restored.verification?.cases).toHaveLength(3);
    expect(restored.verification?.cases.find((c) => c.id === 'ver-1')).toMatchObject({
      status: 'pass',
      result: 'Verified locally by reviewer',
    });
    expect(restored.verification?.cases.find((c) => c.id === 'ver-reviewer-added')).toMatchObject({
      name: 'High-latency soak test',
      status: 'fail',
    });
    expect(restored.assumptions?.find((a) => a.id === 'asm-2')?.status).toBe('verified');
    expect(restored.qa.some((q) => q.id === 'qa-overlay-1')).toBe(true);

    // Reset clears overlay completely
    clearStoredReviewerOverlay(baseDoc.id);
    expect(hasStoredReviewerOverlay(baseDoc.id)).toBe(false);
    const afterReset = applyReviewerOverlay(baseDoc);
    expect(afterReset.verification?.cases).toHaveLength(2);
    expect(afterReset.verification?.cases.find((c) => c.id === 'ver-1')?.status).toBe('pending');
    expect(afterReset.qa).toHaveLength(baseDoc.qa.length);
  });

  it('detects dropped .review.json patches and merges reviewer feedback cleanly and idempotently', () => {
    const baseDoc = makeInteractiveDoc();
    const reviewerEditedDoc: ClarityDocument = {
      ...baseDoc,
      verification: {
        summary: baseDoc.verification!.summary,
        environment: baseDoc.verification!.environment,
        cases: [
          {
            ...baseDoc.verification!.cases[0],
            status: 'pass',
            result: 'Confirmed on Xbox devkit',
          },
          baseDoc.verification!.cases[1],
          {
            id: 'ver-patch-new',
            name: 'Packet loss replay check',
            kind: 'manual',
            status: 'pass',
            result: 'No desync at 5% loss',
          },
        ],
      },
    };

    const patch = createReviewFeedbackPatch({
      document: reviewerEditedDoc,
      reviewer: 'jordan',
      verdict: 'approve',
      reviewerNotes: 'Solid guard and clean packet clear.',
      checkedFileIds: ['file-dash'],
      checkedConceptIds: ['concept-1'],
      qa: [
        {
          id: 'qa-patch-1',
          question: 'Can we log near-zero dash attempts in dev builds?',
          askedBy: 'jordan',
          role: 'reviewer',
          status: 'unanswered',
          tags: ['logging'],
          createdAt: '2026-01-03T00:00:00.000Z',
        },
      ],
      flaggedAssumptions: [{ id: 'asm-2', status: 'verified' }],
      baseVerificationCaseIds: baseDoc.verification!.cases.map((c) => c.id),
    });

    const dropped = parseDroppedWorkspaceFile('cl-9001.review.json', JSON.stringify(patch));
    expect(dropped.kind).toBe('review-patch');
    if (dropped.kind !== 'review-patch') return;

    const merged = mergeReviewFeedbackPatch(baseDoc, dropped.patch);
    expect(merged.addedQaCount).toBe(1);
    expect(merged.updatedAssumptionsCount).toBe(1);
    expect(merged.updatedVerificationCount).toBe(1);
    expect(merged.addedVerificationCount).toBe(1);
    expect(merged.recordedSignOff).toBe(true);
    expect(merged.document.qa.some((q) => q.id === 'qa-patch-1')).toBe(true);
    expect(merged.document.assumptions?.find((a) => a.id === 'asm-2')?.status).toBe('verified');
    expect(merged.document.verification?.cases.find((c) => c.id === 'ver-1')).toMatchObject({
      status: 'pass',
      result: 'Confirmed on Xbox devkit',
    });
    expect(merged.document.verification?.cases.find((c) => c.id === 'ver-patch-new')).toBeTruthy();

    // Idempotent second merge produces no duplicates
    const secondMerge = mergeReviewFeedbackPatch(merged.document, dropped.patch);
    expect(secondMerge.addedQaCount).toBe(0);
    expect(secondMerge.addedVerificationCount).toBe(0);
    expect(secondMerge.updatedVerificationCount).toBe(0);
    expect(secondMerge.document.verification?.cases).toHaveLength(3);

    // Malformed .review.json produces explicit invalid-patch error
    expect(detectDroppedReviewFeedbackPatch('bad.review.json', { foo: 'bar' })).toMatchObject({
      kind: 'invalid-patch',
    });
    const invalidDropped = parseDroppedWorkspaceFile('bad.review.json', '{"foo":"bar"}');
    expect(invalidDropped.kind).toBe('error');
  });
});
