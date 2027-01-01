// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { FlowGraphView } from '@/components/FlowGraphView';
import {
  DEFAULT_FLOW_LAYOUT_PREFS,
  FLOW_LAYOUT_PREFS_STORAGE_KEY,
  clampBottomHeightPct,
  clampRightWidthPx,
  loadFlowLayoutPrefs,
  saveFlowLayoutPrefs,
} from '@/components/flow/flowLayoutPrefs';
import {
  DEFAULT_BOTTOM_HEIGHT_PCT,
  DEFAULT_RIGHT_WIDTH_PX,
  MAX_BOTTOM_HEIGHT_PCT,
  MIN_BOTTOM_HEIGHT_PCT,
  MIN_RIGHT_WIDTH_PX,
} from '@/components/flow/flowTypes';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import type { ClarityDocument } from '@shared/schema';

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

describe('Flow Workbench — Layout, Resizing, Code Readability & Step Navigation', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setViewportWidth(1440);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('defaults to Bottom Dock on desktop with horizontal separator and allows switching to Right Dock and Hidden', () => {
    render(
      <FlowGraphView
        doc={SAMPLE_UNREAL_CL}
        activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    const bottomDockBtn = screen.getByRole('button', { name: 'Dock inspector at bottom' });
    const rightDockBtn = screen.getByRole('button', { name: 'Dock inspector on right' });
    expect(bottomDockBtn.getAttribute('aria-pressed')).toBe('true');
    expect(rightDockBtn.getAttribute('aria-pressed')).toBe('false');

    // Horizontal splitter for bottom dock
    const splitter = screen.getByRole('separator', { name: 'Resize flow inspector panel' });
    expect(splitter.getAttribute('aria-orientation')).toBe('horizontal');
    expect(splitter.getAttribute('aria-valuenow')).toBe(String(DEFAULT_BOTTOM_HEIGHT_PCT));
    expect(splitter.getAttribute('aria-valuemin')).toBe(String(MIN_BOTTOM_HEIGHT_PCT));
    expect(splitter.getAttribute('aria-valuemax')).toBe(String(MAX_BOTTOM_HEIGHT_PCT));
    const controlsId = splitter.getAttribute('aria-controls');
    expect(controlsId).toBeTruthy();
    expect(document.getElementById(controlsId!)).toBeTruthy();

    // Switch to Right Dock
    fireEvent.click(rightDockBtn);
    expect(rightDockBtn.getAttribute('aria-pressed')).toBe('true');
    expect(bottomDockBtn.getAttribute('aria-pressed')).toBe('false');

    const rightSplitter = screen.getByRole('separator', { name: 'Resize flow inspector panel' });
    expect(rightSplitter.getAttribute('aria-orientation')).toBe('vertical');
    expect(rightSplitter.getAttribute('aria-valuenow')).toBe(String(DEFAULT_RIGHT_WIDTH_PX));
    expect(rightSplitter.getAttribute('aria-valuemin')).toBe(String(MIN_RIGHT_WIDTH_PX));

    // Persisted in localStorage
    const persisted = loadFlowLayoutPrefs();
    expect(persisted.dock).toBe('right');

    // Hide inspector removes separator and marks unified 3-state Off ("Hide inspector") button pressed
    const hideInspectorBtn = screen.getByRole('button', { name: 'Hide inspector' });
    expect(hideInspectorBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(hideInspectorBtn);
    expect(screen.queryByRole('separator', { name: 'Resize flow inspector panel' })).toBeNull();
    expect(hideInspectorBtn.getAttribute('aria-pressed')).toBe('true');
    expect(bottomDockBtn.getAttribute('aria-pressed')).toBe('false');
    expect(rightDockBtn.getAttribute('aria-pressed')).toBe('false');

    // Clicking Bottom Dock while hidden re-opens inspector in Bottom Dock
    fireEvent.click(bottomDockBtn);
    expect(bottomDockBtn.getAttribute('aria-pressed')).toBe('true');
    expect(hideInspectorBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('separator', { name: 'Resize flow inspector panel' }).getAttribute('aria-orientation')).toBe(
      'horizontal'
    );
  });

  it('supports WAI-ARIA keyboard resizing (Arrow, Shift+Arrow, Home, End, Enter) and double-click reset on FlowSplitter', () => {
    render(
      <FlowGraphView
        doc={SAMPLE_UNREAL_CL}
        activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    const splitter = screen.getByRole('separator', { name: 'Resize flow inspector panel' });
    splitter.focus();

    // ArrowUp increases bottom inspector height by 3%
    fireEvent.keyDown(splitter, { key: 'ArrowUp' });
    expect(splitter.getAttribute('aria-valuenow')).toBe(String(DEFAULT_BOTTOM_HEIGHT_PCT + 3));

    // Shift+ArrowUp increases by 10%
    fireEvent.keyDown(splitter, { key: 'ArrowUp', shiftKey: true });
    expect(splitter.getAttribute('aria-valuenow')).toBe(String(DEFAULT_BOTTOM_HEIGHT_PCT + 13));

    // ArrowDown decreases by 3%
    fireEvent.keyDown(splitter, { key: 'ArrowDown' });
    expect(splitter.getAttribute('aria-valuenow')).toBe(String(DEFAULT_BOTTOM_HEIGHT_PCT + 10));

    // End snaps to max, Home snaps to min, Enter resets to default
    fireEvent.keyDown(splitter, { key: 'End' });
    expect(splitter.getAttribute('aria-valuenow')).toBe(String(MAX_BOTTOM_HEIGHT_PCT));

    fireEvent.keyDown(splitter, { key: 'Home' });
    expect(splitter.getAttribute('aria-valuenow')).toBe(String(MIN_BOTTOM_HEIGHT_PCT));

    fireEvent.keyDown(splitter, { key: 'Enter' });
    expect(splitter.getAttribute('aria-valuenow')).toBe(String(DEFAULT_BOTTOM_HEIGHT_PCT));

    // Switch to right dock and verify vertical keyboard resizing + double-click reset
    fireEvent.click(screen.getByRole('button', { name: 'Dock inspector on right' }));
    const vSplitter = screen.getByRole('separator', { name: 'Resize flow inspector panel' });
    fireEvent.keyDown(vSplitter, { key: 'ArrowLeft' });
    expect(Number(vSplitter.getAttribute('aria-valuenow'))).toBe(DEFAULT_RIGHT_WIDTH_PX + 24);
    fireEvent.doubleClick(vSplitter);
    expect(Number(vSplitter.getAttribute('aria-valuenow'))).toBe(DEFAULT_RIGHT_WIDTH_PX);
  });

  it('supports pointer drag resizing on FlowSplitter and cleans up listeners on pointerup', () => {
    render(
      <FlowGraphView
        doc={SAMPLE_UNREAL_CL}
        activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Dock inspector on right' }));
    const splitter = screen.getByRole('separator', { name: 'Resize flow inspector panel' });

    fireEvent.pointerDown(splitter, { clientX: 800, pointerType: 'mouse', button: 0 });
    expect(splitter.getAttribute('data-dragging')).toBe('true');

    // Dragging left by 60px expands right inspector width by 60px
    fireEvent(window, new PointerEvent('pointermove', { clientX: 740 }));
    expect(Number(splitter.getAttribute('aria-valuenow'))).toBe(DEFAULT_RIGHT_WIDTH_PX + 60);

    fireEvent(window, new PointerEvent('pointerup'));
    expect(splitter.getAttribute('data-dragging')).toBe('false');

    // Subsequent pointermove after pointerup does not resize
    fireEvent(window, new PointerEvent('pointermove', { clientX: 600 }));
    expect(Number(splitter.getAttribute('aria-valuenow'))).toBe(DEFAULT_RIGHT_WIDTH_PX + 60);
  });

  it('toggles code context (Compact ±2 <-> Expand full file), toggles soft wrap, and copies code with live feedback', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      <FlowGraphView
        doc={SAMPLE_UNREAL_CL}
        activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    const codeSection = screen.getByRole('region', { name: 'Step source code' });
    expect(within(codeSection).queryByRole('button', { name: '±2' })).toBeNull();
    expect(within(codeSection).queryByRole('button', { name: '±10' })).toBeNull();
    expect(within(codeSection).queryByRole('button', { name: 'Full' })).toBeNull();

    const expandFullBtn = within(codeSection).getByRole('button', { name: 'Expand full file' });
    expect(expandFullBtn.getAttribute('aria-pressed')).toBe('false');
    expect(expandFullBtn.className).toContain('min-h-[24px]');
    const stepCount = codeSection.querySelectorAll('[data-active-line]').length;
    expect(stepCount).toBeGreaterThan(0);

    // Toggle to Full file
    fireEvent.click(expandFullBtn);
    const compactBtn = within(codeSection).getByRole('button', { name: 'Compact (±2)' });
    expect(compactBtn.getAttribute('aria-pressed')).toBe('true');
    expect(compactBtn.className).toContain('min-h-[24px]');
    const fullCount = codeSection.querySelectorAll('[data-active-line]').length;
    expect(fullCount).toBeGreaterThanOrEqual(stepCount);
    expect(loadFlowLayoutPrefs().contextMode).toBe('full');

    // Toggle back to Compact (±2)
    fireEvent.click(compactBtn);
    const restoredExpandBtn = within(codeSection).getByRole('button', {
      name: 'Expand full file',
    });
    expect(restoredExpandBtn.getAttribute('aria-pressed')).toBe('false');
    expect(codeSection.querySelectorAll('[data-active-line]').length).toBe(stepCount);
    expect(loadFlowLayoutPrefs().contextMode).toBe('step');

    // Toggle soft wrap
    const wrapBtn = within(codeSection).getByRole('button', { name: 'Toggle line wrap' });
    expect(wrapBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(wrapBtn);
    expect(wrapBtn.getAttribute('aria-pressed')).toBe('false');
    expect(loadFlowLayoutPrefs().wrapLines).toBe(false);

    // Copy snippet
    const copyBtn = within(codeSection).getByRole('button', { name: 'Copy code snippet' });
    await act(async () => {
      fireEvent.click(copyBtn);
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(within(codeSection).getByText('Copied')).toBeTruthy();
  });

  it('supports inline Prev/Next step navigation and WAI-ARIA details tabs in FlowInspector', () => {
    render(
      <FlowGraphView
        doc={SAMPLE_UNREAL_CL}
        activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    const prevBtn = screen.getByRole('button', { name: 'Previous step' }) as HTMLButtonElement;
    const nextBtn = screen.getByRole('button', { name: 'Next step' }) as HTMLButtonElement;
    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);

    // Advance to Step 2
    fireEvent.click(nextBtn);
    expect(prevBtn.disabled).toBe(false);
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: SAMPLE_UNREAL_CL.traces[0].steps[1].title,
      })
    ).toBeTruthy();

    // Details tablist keyboard navigation
    const tablist = screen.getByRole('tablist', { name: 'Step details' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText(/Call Stack \(Outer → Active\)/i)).toBeTruthy();

    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' });
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');

    // Step back to Step 1 and verify active details tab remains sticky
    fireEvent.click(prevBtn);
    expect(prevBtn.disabled).toBe(true);
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
  });

  it('renders graceful empty code state when a step references a missing file', () => {
    const docWithMissingFile: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      files: [],
    };
    render(
      <FlowGraphView
        doc={docWithMissingFile}
        activeTraceId={docWithMissingFile.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    expect(screen.getByText('Source code is unavailable for this step.')).toBeTruthy();
    const copyBtn = screen.getByRole('button', { name: 'Copy code snippet' }) as HTMLButtonElement;
    expect(copyBtn.disabled).toBe(true);
  });

  it('clamps and sanitizes corrupt or out-of-range localStorage preferences safely', () => {
    expect(clampBottomHeightPct(999)).toBe(MAX_BOTTOM_HEIGHT_PCT);
    expect(clampBottomHeightPct(-50)).toBe(MIN_BOTTOM_HEIGHT_PCT);
    expect(clampBottomHeightPct(Number.NaN)).toBe(DEFAULT_BOTTOM_HEIGHT_PCT);

    expect(clampRightWidthPx(999, 600)).toBe(600);
    expect(clampRightWidthPx(100, 600)).toBe(MIN_RIGHT_WIDTH_PX);

    window.localStorage.setItem(FLOW_LAYOUT_PREFS_STORAGE_KEY, '{not-valid-json');
    expect(loadFlowLayoutPrefs()).toEqual(DEFAULT_FLOW_LAYOUT_PREFS);

    window.localStorage.setItem(
      FLOW_LAYOUT_PREFS_STORAGE_KEY,
      JSON.stringify({
        dock: 'floating',
        bottomHeightPct: 999,
        rightWidthPx: 100,
        wrapLines: 'yes',
        contextMode: 'invalid',
      })
    );
    expect(loadFlowLayoutPrefs()).toEqual({
      dock: 'bottom',
      bottomHeightPct: MAX_BOTTOM_HEIGHT_PCT,
      rightWidthPx: MIN_RIGHT_WIDTH_PX,
      wrapLines: true,
      contextMode: 'step',
    });

    // Guard against storage quota exceptions
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError');
    });
    expect(() => saveFlowLayoutPrefs(DEFAULT_FLOW_LAYOUT_PREFS)).not.toThrow();
  });

  it('supports horizontal Bottom Dock pointer drag including sub-percent accumulation', () => {
    render(
      <FlowGraphView
        doc={SAMPLE_UNREAL_CL}
        activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    const splitter = screen.getByRole('separator', { name: 'Resize flow inspector panel' });
    expect(splitter.getAttribute('aria-orientation')).toBe('horizontal');
    const initialVal = Number(splitter.getAttribute('aria-valuenow'));

    fireEvent.pointerDown(splitter, { clientY: 400, pointerType: 'mouse', button: 0 });
    // Small incremental upward drags (3px each -> 18px total over 600px fallback height = +3%)
    for (let i = 1; i <= 6; i += 1) {
      fireEvent(window, new PointerEvent('pointermove', { clientY: 400 - i * 3 }));
    }
    fireEvent(window, new PointerEvent('pointerup'));

    expect(Number(splitter.getAttribute('aria-valuenow'))).toBeGreaterThan(initialVal);
  });

  it('excludes removed diff lines when copying code and reports clipboard failures cleanly', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const docWithDiff: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      files: [
        {
          id: 'file-diff',
          path: 'src/dash.cpp',
          language: 'cpp',
          summary: 'Diff test',
          addedLines: 1,
          removedLines: 1,
          lines: [
            { lineNumber: 1, oldLineNumber: 1, text: 'void Dash() {', change: 'context' },
            { lineNumber: 2, oldLineNumber: 2, text: '  Speed = 600.f;', change: 'removed' },
            { lineNumber: 2, text: '  Speed = 1200.f;', change: 'added' },
            { lineNumber: 3, oldLineNumber: 3, text: '}', change: 'context' },
          ],
        },
      ],
      traces: [
        {
          ...SAMPLE_UNREAL_CL.traces[0],
          steps: [
            {
              ...SAMPLE_UNREAL_CL.traces[0].steps[0],
              fileId: 'file-diff',
              startLine: 2,
              endLine: 2,
            },
          ],
        },
      ],
    };

    render(
      <FlowGraphView
        doc={docWithDiff}
        activeTraceId={docWithDiff.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    const codeSection = screen.getByRole('region', { name: 'Step source code' });
    const copyBtn = within(codeSection).getByRole('button', { name: 'Copy code snippet' });
    await act(async () => {
      fireEvent.click(copyBtn);
    });
    expect(writeText).toHaveBeenCalledWith('void Dash() {\n  Speed = 1200.f;\n}');

    // Simulate clipboard failure (both clipboard API and execCommand unavailable/failing)
    writeText.mockRejectedValueOnce(new Error('Permission denied'));
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn().mockReturnValue(false),
    });
    await act(async () => {
      fireEvent.click(copyBtn);
    });
    expect(within(codeSection).getByText('Copy failed')).toBeTruthy();
  });

  it('re-aligns FlowInspector selection when switching Scenario Filter to another trace', () => {
    render(
      <FlowGraphView
        doc={SAMPLE_UNREAL_CL}
        activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    const secondTrace = SAMPLE_UNREAL_CL.traces[1];
    const filterSelect = screen.getByRole('combobox', { name: 'Filter execution scenarios' });
    fireEvent.change(filterSelect, { target: { value: secondTrace.id } });

    expect(
      screen.getByRole('heading', { level: 2, name: secondTrace.steps[0].title })
    ).toBeTruthy();
  });

  it('transitions cleanly from empty traces to populated traces without React hook errors', () => {
    const emptyDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      traces: [],
    };
    const { rerender } = render(
      <FlowGraphView
        doc={emptyDoc}
        activeTraceId=""
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );
    expect(screen.getByText('No execution traces yet')).toBeTruthy();

    rerender(
      <FlowGraphView
        doc={SAMPLE_UNREAL_CL}
        activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );
    expect(screen.getByRole('region', { name: 'Step source code' })).toBeTruthy();
    expect(screen.getByRole('separator', { name: 'Resize flow inspector panel' })).toBeTruthy();
  });

  it('handles Call Stack frame jumps (in-changelist vs external frame notice) and Risk/Q&A accordions deterministically', () => {
    const onJumpToDebugger = vi.fn();
    const baseFile = SAMPLE_UNREAL_CL.files[0];
    const baseStep = SAMPLE_UNREAL_CL.traces[0].steps[0];
    const deterministicDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      traces: [
        {
          ...SAMPLE_UNREAL_CL.traces[0],
          steps: [
            {
              ...baseStep,
              fileId: baseFile.id,
              startLine: 10,
              endLine: 15,
              callStack: [
                {
                  fn: 'InternalChangelistFn',
                  fileId: baseFile.id,
                  fileName: 'Movement.cpp',
                  line: 12,
                },
                {
                  fn: 'ExternalEngineTick',
                  fileId: 'external-engine-file',
                  fileName: 'EngineTick.cpp',
                  line: 404,
                  module: 'Engine',
                },
              ],
            },
            {
              ...baseStep,
              id: 'det-step-2',
              title: 'Follow-up Movement Tick',
              fileId: baseFile.id,
              startLine: 30,
              endLine: 35,
              callStack: [
                {
                  fn: 'InternalChangelistFn',
                  fileId: baseFile.id,
                  fileName: 'Movement.cpp',
                  line: 12,
                },
                {
                  fn: 'ExternalEngineTick',
                  fileId: 'external-engine-file',
                  fileName: 'EngineTick.cpp',
                  line: 404,
                  module: 'Engine',
                },
              ],
            },
          ],
        },
      ],
      assumptions: [
        {
          id: 'risk-det-1',
          statement: 'Dash velocity must remain clamped on steep slopes',
          severity: 'high',
          status: 'open',
          ifViolated: 'Player launches off ramps unexpectedly',
          guardOrMitigation: 'Clamp horizontal speed before applying impulse',
          anchor: {
            fileId: baseFile.id,
            startLine: 12,
          },
        },
      ],
      qa: [
        {
          id: 'qa-det-1',
          question: 'Why clamp velocity before ApplyDash?',
          answer: 'Prevents server-client position desync on sloped surfaces.',
          askedBy: 'Reviewer',
          role: 'reviewer',
          status: 'answered',
          tags: ['network'],
          anchor: {
            fileId: baseFile.id,
            startLine: 12,
          },
        },
      ],
    };

    render(
      <FlowGraphView
        doc={deterministicDoc}
        activeTraceId={deterministicDoc.traces[0].id}
        activeStepIndex={1}
        onJumpToDebugger={onJumpToDebugger}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    const step1Node = screen.getByRole('button', { name: new RegExp(`Step 1 of 2: ${baseStep.title}`) });
    const step2Node = screen.getByRole('button', { name: /Step 2 of 2: Follow-up Movement Tick/i });
    expect(step2Node.getAttribute('aria-current')).toBe('step');
    expect(step1Node.getAttribute('aria-pressed')).toBe('false');

    // Open Call Stack tab
    fireEvent.click(screen.getByRole('tab', { name: /Call Stack/i }));

    // External frame displays dismissible polite notice
    fireEvent.click(screen.getByRole('button', { name: /ExternalEngineTick/i }));
    expect(screen.getByText(/outside the modified files in this changelist/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss external frame notice' }));
    expect(screen.queryByText(/outside the modified files in this changelist/i)).toBeNull();

    // Clicking the in-changelist Call Stack frame focuses the matching step node inside FlowGraphView without ejecting to Debugger
    fireEvent.click(screen.getByRole('button', { name: /InternalChangelistFn.*Movement\.cpp:12/i }));
    expect(onJumpToDebugger).not.toHaveBeenCalled();
    expect(step1Node.getAttribute('aria-current')).toBe('step');
    expect(step1Node.getAttribute('aria-pressed')).toBe('true');

    // Per-row Debugger links were consolidated into the single header Step in Debugger CTA
    expect(
      screen.queryByRole('button', { name: 'Open InternalChangelistFn in Debugger' })
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Step in Debugger' }));
    expect(onJumpToDebugger).toHaveBeenCalledWith(deterministicDoc.traces[0].id, 0);

    // Open Risks & Q&A tab and expand both risk and Q&A accordions deterministically
    fireEvent.click(screen.getByRole('tab', { name: /Risks & Q&A/i }));
    const riskToggle = screen.getByRole('button', {
      name: /Dash velocity must remain clamped on steep slopes/i,
    });
    expect(riskToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(riskToggle);
    expect(riskToggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Player launches off ramps unexpectedly/i)).toBeTruthy();

    const qaToggle = screen.getByRole('button', {
      name: /Why clamp velocity before ApplyDash/i,
    });
    expect(qaToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(qaToggle);
    expect(qaToggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Asked by Reviewer/i)).toBeTruthy();
  });

  it('reflows cleanly on mobile (< lg) with stacked inspector, quick-inspect bar, and Back to Flow toggle', () => {
    setViewportWidth(640);
    render(
      <FlowGraphView
        doc={SAMPLE_UNREAL_CL}
        activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
        activeStepIndex={0}
        onJumpToDebugger={vi.fn()}
        onJumpToConcept={vi.fn()}
        onAskAboutBlock={vi.fn()}
      />
    );

    // On < 1024px initial render, inspector starts collapsed and mobile quick-inspect bar is shown
    const quickInspect = screen.getByRole('button', { name: /Inspect →/i });
    expect(quickInspect).toBeTruthy();

    fireEvent.click(quickInspect);
    const backBtn = screen.getByRole('button', { name: 'Back to Flow' });
    expect(backBtn).toBeTruthy();

    // Verify stacked mobile layout branch is active (no desktop 2-column grid class and no inline height/width)
    const aside = document.querySelector('aside[data-scroll-label="Flow Inspector"]');
    expect(aside).toBeTruthy();
    expect(aside?.querySelector('.lg\\:grid-cols-\\[minmax\\(0\\,1\\.45fr\\)_minmax\\(300px\\,1fr\\)\\]')).toBeNull();
    expect((aside?.parentElement as HTMLElement | null)?.style.height).toBe('');

    // Returning to Flow collapses inspector and restores quick-inspect bar
    fireEvent.click(backBtn);
    expect(screen.getByRole('button', { name: /Inspect →/i })).toBeTruthy();
  });
});
