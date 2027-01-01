// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { CodeFile, CodeLine, TraceStep } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { DebuggerView } from '@/components/DebuggerView';
import { PresentationMode } from '@/components/PresentationMode';
import { FlowCodePanel } from '@/components/flow/FlowCodePanel';
import { TraceCodeRow } from '@/components/presentation/TraceCodeRow';
import { ShortcutsHelpModal } from '@/components/shell/ShortcutsHelpModal';

function makeDebuggerHarness() {
  const firstTrace = SAMPLE_UNREAL_CL.traces[0];
  return function DebuggerHarness() {
    const [traceId, setTraceId] = useState(firstTrace.id);
    const [stepIndex, setStepIndex] = useState(0);
    return (
      <ClarityTooltipProvider>
        <DebuggerView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={traceId}
          activeStepIndex={stepIndex}
          onSelectTrace={(id) => {
            setTraceId(id);
            setStepIndex(0);
          }}
          onSelectStep={setStepIndex}
          onJumpToConcept={() => {}}
          onJumpToQa={() => {}}
          onAskAboutCode={() => {}}
          onAddQaAtLine={() => {}}
        />
      </ClarityTooltipProvider>
    );
  };
}

describe('Debugger & Presentation Polish (Improvement #3)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('AC-1: Debugger Predict-Mode Space guard & polite live announcements', () => {
    it('blocks Space from starting auto-play during Predict Mode and announces step/mode changes', () => {
      const Harness = makeDebuggerHarness();
      render(<Harness />);

      const liveRegion = screen.getByTestId('debugger-live-region');
      expect(liveRegion.getAttribute('aria-live')).toBe('polite');
      expect(liveRegion.className).toContain('sr-only');

      const playButton = screen.getByRole('button', { name: /start auto-play/i });
      expect(playButton.getAttribute('aria-pressed')).toBe('false');

      // Space starts auto-play when Predict Mode is OFF
      fireEvent.keyDown(window, { key: ' ' });
      expect(screen.getByRole('button', { name: /pause auto-play/i }).getAttribute('aria-pressed')).toBe(
        'true'
      );
      expect(liveRegion.textContent).toMatch(/auto-play started/i);

      // Enabling Predict Mode pauses auto-play, visibly disables Play with guidance, and announces state change
      const predictBtn = screen.getByRole('button', { name: /^predict$/i });
      fireEvent.click(predictBtn);
      expect(predictBtn.getAttribute('aria-pressed')).toBe('true');
      const blockedPlayBtn = screen.getByRole('button', {
        name: /turn off predict mode to auto-play/i,
      }) as HTMLButtonElement;
      expect(blockedPlayBtn.disabled).toBe(true);
      expect(blockedPlayBtn.getAttribute('title')).toBe('Turn off Predict Mode to auto-play');
      expect(blockedPlayBtn.getAttribute('aria-pressed')).toBe('false');
      expect(liveRegion.textContent).toMatch(/predict mode enabled/i);

      // Pressing Space during Predict Mode MUST NOT start auto-play
      fireEvent.keyDown(window, { key: ' ' });
      expect(blockedPlayBtn.disabled).toBe(true);
      expect(blockedPlayBtn.getAttribute('aria-pressed')).toBe('false');
      expect(liveRegion.textContent).toMatch(/predict mode/i);

      // Advancing to the next step announces step index, title, and file/line
      const secondStep = SAMPLE_UNREAL_CL.traces[0].steps[1];
      fireEvent.keyDown(window, { key: 'ArrowRight' });
      expect(liveRegion.textContent).toContain('Step 2 of');
      expect(liveRegion.textContent).toContain(secondStep.title);
      expect(liveRegion.textContent).toMatch(/line/i);

      // Disabling Predict Mode re-enables Play, announces disabled, and allows Space to start auto-play again
      fireEvent.click(predictBtn);
      expect(liveRegion.textContent).toMatch(/predict mode disabled/i);
      const restoredPlayBtn = screen.getByRole('button', {
        name: /start auto-play/i,
      }) as HTMLButtonElement;
      expect(restoredPlayBtn.disabled).toBe(false);
      fireEvent.keyDown(window, { key: ' ' });
      expect(screen.getByRole('button', { name: /pause auto-play/i }).getAttribute('aria-pressed')).toBe(
        'true'
      );
      expect(liveRegion.textContent).toMatch(/auto-play started/i);
    });
  });

  describe('AC-2: Standardized --cc-diff-* visual parity & WCAG 2.5.8 target size', () => {
    const sampleLines: CodeLine[] = [
      { lineNumber: 1, text: 'void UpdateDash() {', change: 'unchanged' },
      { lineNumber: 2, oldLineNumber: 2, text: '  Speed = OldSpeed;', change: 'removed' },
      { lineNumber: 2, text: '  Speed = NewDashSpeed;', change: 'added' },
      { lineNumber: 3, text: '  ApplyVelocity(Speed);', change: 'unchanged' },
    ];

    const sampleFile: CodeFile = {
      id: 'file-dash',
      path: 'Source/Movement/Dash.cpp',
      language: 'cpp',
      status: 'modified',
      summary: 'Dash speed update',
      additions: 1,
      deletions: 1,
      lines: sampleLines,
    };

    const sampleStep: TraceStep = {
      id: 'step-dash-1',
      title: 'Apply velocity',
      phase: 'Compute',
      fileId: 'file-dash',
      startLine: 3,
      endLine: 3,
      narrative: 'Applies computed velocity.',
      whyThisMatters: 'Ensures consistent dash feel.',
      variables: [],
      callStack: [],
    };

    it('renders FlowCodePanel with --cc-diff-* tokens, no line-through on removed lines, and min-h-[24px] controls', () => {
      const { container, rerender } = render(
        <FlowCodePanel
          file={sampleFile}
          step={sampleStep}
          traceId="trace-dash"
          contextMode="full"
          onChangeContextMode={() => {}}
          wrapLines={false}
          onToggleWrapLines={() => {}}
        />
      );

      const html = container.innerHTML;
      expect(html).toContain('--cc-diff-add-bg');
      expect(html).toContain('--cc-diff-add-gutter');
      expect(html).toContain('--cc-diff-add-sign');
      expect(html).toContain('--cc-diff-del-bg');
      expect(html).toContain('--cc-diff-del-gutter');
      expect(html).toContain('--cc-diff-del-sign');
      expect(html).not.toContain('line-through');

      // Single context toggle replaces legacy 3-button ±2 / ±10 / Full controls and meets WCAG 2.5.8 target size
      expect(screen.queryByRole('button', { name: '±2' })).toBeNull();
      expect(screen.queryByRole('button', { name: '±10' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Full' })).toBeNull();

      const compactToggleBtn = screen.getByRole('button', { name: 'Compact (±2)' });
      expect(compactToggleBtn.getAttribute('aria-pressed')).toBe('true');
      expect(compactToggleBtn.className).toContain('min-h-[24px]');

      expect(screen.getByRole('button', { name: /toggle line wrap/i }).className).toContain(
        'min-h-[24px]'
      );
      expect(screen.getByRole('button', { name: /copy code snippet/i }).className).toContain(
        'min-h-[24px]'
      );

      rerender(
        <FlowCodePanel
          file={sampleFile}
          step={sampleStep}
          traceId="trace-dash"
          contextMode="step"
          onChangeContextMode={() => {}}
          wrapLines={false}
          onToggleWrapLines={() => {}}
        />
      );
      const expandToggleBtn = screen.getByRole('button', { name: 'Expand full file' });
      expect(expandToggleBtn.getAttribute('aria-pressed')).toBe('false');
      expect(expandToggleBtn.className).toContain('min-h-[24px]');
    });

    it('renders TraceCodeRow with --cc-diff-* tokens and no line-through on removed lines', () => {
      const addedRow = render(
        <TraceCodeRow
          idx={0}
          line={sampleLines[2]}
          language="cpp"
          isInActiveRange={false}
          isPointerLine={false}
          isLaser={false}
          isActiveFocusLine={false}
          isDimmed={false}
          onRowElementChange={() => {}}
          onFocusLine={() => {}}
          onToggleLaserLine={() => {}}
        />
      );

      expect(addedRow.container.innerHTML).toContain('--cc-diff-add-bg');
      expect(addedRow.container.innerHTML).toContain('--cc-diff-add-gutter');
      expect(addedRow.container.innerHTML).toContain('--cc-diff-add-sign');

      const removedRow = render(
        <TraceCodeRow
          idx={1}
          line={sampleLines[1]}
          language="cpp"
          isInActiveRange={false}
          isPointerLine={false}
          isLaser={false}
          isActiveFocusLine={false}
          isDimmed={false}
          onRowElementChange={() => {}}
          onFocusLine={() => {}}
          onToggleLaserLine={() => {}}
        />
      );

      expect(removedRow.container.innerHTML).toContain('--cc-diff-del-bg');
      expect(removedRow.container.innerHTML).toContain('--cc-diff-del-gutter');
      expect(removedRow.container.innerHTML).toContain('--cc-diff-del-sign');
      expect(removedRow.container.innerHTML).not.toContain('line-through');
    });
  });

  describe('AC-3: PresentationMode aria-live="polite" announcements', () => {
    it('announces slide changes, Focus Lines, Predict Mode, and Pin Line toggles (with Stage Tools popover controls)', () => {
      render(
        <ClarityTooltipProvider>
          <PresentationMode
            open={true}
            doc={SAMPLE_UNREAL_CL}
            isAuthorMode={false}
            onClose={() => {}}
            onUpdateSlides={() => {}}
            onCaptureQuestion={() => {}}
          />
        </ClarityTooltipProvider>
      );

      const liveRegion = screen.getByTestId('presentation-live-region');
      expect(liveRegion.getAttribute('aria-live')).toBe('polite');
      expect(liveRegion.className).toContain('sr-only');
      expect(liveRegion.textContent).toMatch(/^Slide 1 of \d+:/);

      // Navigate to a trace-step slide using ArrowRight until pinnable code rows appear
      let attempts = 0;
      while (
        screen.queryAllByRole('button', { name: /click to pin line/i }).length === 0 &&
        attempts < 20
      ) {
        fireEvent.keyDown(window, { key: 'ArrowRight' });
        attempts += 1;
      }
      expect(screen.queryAllByRole('button', { name: /click to pin line/i }).length).toBeGreaterThan(
        0
      );
      expect(liveRegion.textContent).toMatch(/^Slide \d+ of \d+:/);

      // Stage Tools popover consolidates Focus Lines, Predict Mode, Notes, Theme, and Timer controls
      fireEvent.click(screen.getByRole('button', { name: /stage tools/i }));
      const stageTools = screen.getByRole('region', { name: 'Stage Tools' });
      expect(within(stageTools).getByRole('button', { name: /focus lines/i })).toBeTruthy();
      expect(within(stageTools).getByRole('button', { name: /predict mode/i })).toBeTruthy();
      expect(within(stageTools).getByRole('button', { name: /presenter notes/i })).toBeTruthy();
      expect(within(stageTools).getByRole('button', { name: /dark theme/i })).toBeTruthy();
      expect(
        within(stageTools).getByRole('button', { name: /start walkthrough timer/i })
      ).toBeTruthy();
      fireEvent.click(within(stageTools).getByRole('button', { name: 'Close Stage Tools' }));

      // Toggle Focus Lines via 'S'
      fireEvent.keyDown(window, { key: 's' });
      expect(liveRegion.textContent).toMatch(/focus lines disabled/i);
      fireEvent.keyDown(window, { key: 's' });
      expect(liveRegion.textContent).toMatch(/focus lines enabled/i);

      // Toggle Predict Mode via 'V'
      fireEvent.keyDown(window, { key: 'v' });
      expect(liveRegion.textContent).toMatch(/predict mode enabled/i);
      fireEvent.keyDown(window, { key: 'v' });
      expect(liveRegion.textContent).toMatch(/predict mode disabled/i);

      // Toggle Pin Line by clicking a code line row
      const lineButtons = screen.getAllByRole('button', { name: /click to pin line/i });
      expect(lineButtons.length).toBeGreaterThan(0);
      fireEvent.pointerDown(lineButtons[0], { clientX: 10, clientY: 10 });
      fireEvent.click(lineButtons[0], { clientX: 10, clientY: 10 });
      expect(liveRegion.textContent).toMatch(/pinned line \d+/i);
      expect(lineButtons[0].getAttribute('aria-pressed')).toBe('true');

      // Clicking the same line again clears the pinned line
      fireEvent.pointerDown(lineButtons[0], { clientX: 10, clientY: 10 });
      fireEvent.click(lineButtons[0], { clientX: 10, clientY: 10 });
      expect(liveRegion.textContent).toMatch(/pinned line cleared/i);
      expect(lineButtons[0].getAttribute('aria-pressed')).toBe('false');
    });
  });

  describe('AC-4: Complete ShortcutsHelpModal documentation', () => {
    it('documents Presentation Mode shortcuts (S, V, G, Space, PgUp, PgDn) and Diff hunk shortcuts (Alt+↑ / Alt+↓)', () => {
      render(<ShortcutsHelpModal open={true} onClose={() => {}} />);

      expect(screen.getAllByText(/Previous \/ Next hunk/i).length).toBe(2);
      expect(screen.getAllByText('Alt+↑').length).toBe(2);
      expect(screen.getAllByText('Alt+↓').length).toBe(2);

      expect(screen.getByText(/Toggle Focus Lines/i)).toBeTruthy();
      expect(screen.getByText('S')).toBeTruthy();
      expect(screen.getByText(/Toggle predict mode/i)).toBeTruthy();
      expect(screen.getAllByText('V').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/Toggle Slides/i)).toBeTruthy();
      expect(screen.getByText('G')).toBeTruthy();
      expect(screen.getByText(/Advance slide/i)).toBeTruthy();
      expect(screen.getByText('PgUp')).toBeTruthy();
      expect(screen.getByText('PgDn')).toBeTruthy();
    });
  });
});
