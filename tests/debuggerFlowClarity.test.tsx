// @vitest-environment happy-dom
import { createRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { saveReadingDepth } from '@/lib/readingDepth';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { DebuggerView } from '@/components/DebuggerView';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { SplitDiffPane } from '@/components/debugger/SplitDiffPane';
import { buildFileStepLandmarks, computeStepFlowEntries } from '@/components/debugger/executionFlow';
import { buildSplitRows } from '@/components/debugger/types';
import { ShortcutsHelpModal } from '@/components/shell/ShortcutsHelpModal';

interface DebuggerHarnessOptions {
  doc?: ClarityDocument;
  initialTraceId?: string;
  initialStepIndex?: number;
  shortcutsDisabled?: boolean;
  checkedFileIds?: Set<string>;
  onOpenFlowGraph?: () => void;
}

function renderDebugger(options: DebuggerHarnessOptions = {}) {
  const doc = options.doc ?? SAMPLE_UNREAL_CL;
  const initialTraceId = options.initialTraceId ?? doc.traces[0]?.id ?? '';
  const initialStepIndex = options.initialStepIndex ?? 0;
  const onOpenFlowGraph = options.onOpenFlowGraph ?? vi.fn();

  function DebuggerHarness() {
    const [traceId, setTraceId] = useState(initialTraceId);
    const [stepIndex, setStepIndex] = useState(initialStepIndex);
    return (
      <ClarityTooltipProvider>
        <DebuggerView
          doc={doc}
          activeTraceId={traceId}
          activeStepIndex={stepIndex}
          shortcutsDisabled={options.shortcutsDisabled}
          checkedFileIds={options.checkedFileIds}
          onSelectTrace={(id) => {
            setTraceId(id);
            setStepIndex(0);
          }}
          onSelectStep={setStepIndex}
          onJumpToConcept={() => {}}
          onJumpToQa={() => {}}
          onOpenFlowGraph={onOpenFlowGraph}
          onAskAboutCode={() => {}}
          onAddQaAtLine={() => {}}
        />
      </ClarityTooltipProvider>
    );
  }

  return {
    ...render(<DebuggerHarness />),
    onOpenFlowGraph,
  };
}

let originalInnerWidth: number;

beforeEach(() => {
  originalInnerWidth = window.innerWidth;
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: 1440,
  });
  localStorage.clear();
  saveReadingDepth('guided');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  saveReadingDepth('guided');
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: originalInnerWidth,
  });
  vi.restoreAllMocks();
});

describe('Debugger Flow Clarity Integration Suite', () => {
  describe('1. Persistent Execution Flow rail & Hierarchical Call Stack', () => {
    it('renders all 8 steps with method names, transition labels, click-to-jump, top-down Entry → Active stack, New badge, multi-step counts, and collapsible Files section', () => {
      renderDebugger();

      // Execution Flow rail renders all 8 steps of SAMPLE_UNREAL_CL.traces[0]
      const flowRail = screen.getByTestId('debugger-execution-flow');
      expect(within(flowRail).getByText('Execution Flow (8)')).toBeTruthy();

      const stepButtons = Array.from(
        flowRail.querySelectorAll<HTMLButtonElement>('button[data-flow-step-idx]')
      );
      expect(stepButtons).toHaveLength(8);
      expect(stepButtons[0].getAttribute('aria-current')).toBe('step');

      const expectedMethods = [
        'CanActivateAbility()',
        'ActivateAbility()',
        'ActivateAbility()',
        'RecordParryWindow()',
        'ActivateAbility()',
        'FindActiveAtTime()',
        'EvaluateLagCompensatedParry()',
        'EndAbility()',
      ];
      const expectedTransitionLabels = [
        'Entry',
        'Switches to',
        'Continues',
        'Calls into',
        'Returns to',
        'Switches to',
        'Returns to',
        'Switches to',
      ];

      stepButtons.forEach((btn, idx) => {
        expect(btn.textContent).toContain(`S${idx + 1}`);
        expect(btn.textContent).toContain(expectedMethods[idx]);
        expect(btn.getAttribute('aria-label')).toContain(`(${expectedTransitionLabels[idx]})`);
      });

      // Call Stack renders top-down Entry -> Active order on Step 1
      const callStack = screen.getByTestId('debugger-call-stack');
      expect(within(callStack).getByText('Entry → Active')).toBeTruthy();
      expect(within(callStack).getByText('Call Stack (2)')).toBeTruthy();

      const step1Frames = Array.from(callStack.querySelectorAll<HTMLButtonElement>('button'));
      expect(step1Frames).toHaveLength(2);
      expect(step1Frames[0].textContent).toContain('TryActivateAbility()');
      expect(step1Frames[0].textContent).toContain('Entry');
      expect(step1Frames[1].textContent).toContain('CanActivateAbility()');
      expect(step1Frames[1].textContent).toContain('Active');
      expect(step1Frames[1].getAttribute('aria-current')).toBe('step');

      // Click Step 4 (index 3: RecordParryWindow) in Execution Flow rail to jump
      fireEvent.click(stepButtons[3]);
      expect(stepButtons[3].getAttribute('aria-current')).toBe('step');
      expect(stepButtons[0].getAttribute('aria-current')).toBeNull();

      // Step 4 Call Stack: ActivateAbility (Entry, 4 steps) -> RecordParryWindow (Active, New, owner UParryRewindComponent)
      const step4Frames = Array.from(callStack.querySelectorAll<HTMLButtonElement>('button'));
      expect(step4Frames).toHaveLength(2);
      expect(step4Frames[0].textContent).toContain('ActivateAbility()');
      expect(step4Frames[0].textContent).toContain('Entry');
      expect(step4Frames[0].textContent).toContain('4 steps');
      expect(step4Frames[0].querySelector('[data-frame-new="true"]')).toBeNull();

      expect(step4Frames[1].textContent).toContain('RecordParryWindow()');
      expect(step4Frames[1].textContent).toContain('Active');
      expect(step4Frames[1].textContent).toContain('UParryRewindComponent');
      const newBadge = step4Frames[1].querySelector('[data-frame-new="true"]');
      expect(newBadge).toBeTruthy();
      expect(newBadge?.textContent).toBe('New');

      // Files section remains accessible and collapsible with per-file step count indicators
      const filesToggle = screen.getByRole('button', { name: /files \(\d+\)/i });
      expect(filesToggle.getAttribute('aria-expanded')).toBe('true');

      const filesListId = filesToggle.getAttribute('aria-controls');
      expect(filesListId).toBeTruthy();
      const filesList = document.getElementById(filesListId!);
      expect(filesList).toBeTruthy();

      const stepCountBadge = filesList!.querySelector('[data-file-step-count="8"]');
      expect(stepCountBadge).toBeTruthy();
      expect(stepCountBadge?.textContent).toBe('8s');

      // Collapse and re-expand Files section cleanly
      fireEvent.click(filesToggle);
      expect(filesToggle.getAttribute('aria-expanded')).toBe('false');
      expect(document.getElementById(filesListId!)).toBeNull();

      fireEvent.click(filesToggle);
      expect(filesToggle.getAttribute('aria-expanded')).toBe('true');
      expect(document.getElementById(filesListId!)).toBeTruthy();
    });

    it('renders Call Stack owner and filename in truncated spans separate from a shrink-0 :line span so line numbers are never clipped', () => {
      renderDebugger({ initialStepIndex: 3 });

      const callStack = screen.getByTestId('debugger-call-stack');
      const activeFrameBtn = within(callStack).getByRole('button', {
        name: /Active frame: UParryRewindComponent::RecordParryWindow/i,
      });

      const ownerSpan = within(activeFrameBtn).getByText('UParryRewindComponent');
      const fileSpan = within(activeFrameBtn).getByText('ParryGameplayAbility.cpp');
      const lineSpan = within(activeFrameBtn).getByText(':68');

      expect(ownerSpan.tagName).toBe('SPAN');
      expect(fileSpan.tagName).toBe('SPAN');
      expect(lineSpan.tagName).toBe('SPAN');
      expect(ownerSpan).not.toBe(lineSpan);
      expect(ownerSpan.contains(lineSpan)).toBe(false);
      expect(fileSpan.contains(lineSpan)).toBe(false);
      expect(ownerSpan.classList.contains('truncate')).toBe(true);
      expect(fileSpan.classList.contains('truncate')).toBe(true);
      expect(lineSpan.classList.contains('shrink-0')).toBe(true);
    });
  });

  describe('2. Always-Visible Call-Chain Breadcrumb & Caller Frame Inspection', () => {
    it('renders CallChainStrip in Debugger mode (never in DiffBrowserView), inspects caller frames from breadcrumb or Call Stack, and stays visible with compact chain when left rail collapses', () => {
      // First verify DiffBrowserView does NOT render CallChainStrip
      const { unmount: unmountDiff } = render(
        <ClarityTooltipProvider>
          <DiffBrowserView
            doc={SAMPLE_UNREAL_CL}
            onJumpToConcept={() => {}}
            onJumpToQa={() => {}}
            onAskAboutCode={() => {}}
            onAddQaAtLine={() => {}}
          />
        </ClarityTooltipProvider>
      );
      expect(screen.queryByTestId('debugger-call-chain-strip')).toBeNull();
      unmountDiff();

      // Now mount DebuggerView on Step 4 (index 3: ActivateAbility -> RecordParryWindow)
      renderDebugger({ initialStepIndex: 3 });

      const strip = screen.getByTestId('debugger-call-chain-strip');
      expect(within(strip).getByTestId('call-chain-transition-badge').textContent).toContain(
        'Calls into'
      );
      expect(within(strip).getByTestId('call-chain-boundary-shift').textContent).toContain(
        'Vanguard'
      );
      expect(within(strip).getByTestId('call-chain-boundary-shift').textContent).toContain(
        'Vanguard (Server)'
      );
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();

      // Click ancestor caller frame in breadcrumb -> inspects ActivateAbility at line 52
      const breadcrumbCallerBtn = within(strip).getByRole('button', {
        name: /ActivateAbility\(\)/i,
      });
      fireEvent.click(breadcrumbCallerBtn);

      const banner = screen.getByTestId('caller-frame-inspection-banner');
      expect(banner.textContent).toContain('Inspecting caller:');
      expect(banner.textContent).toContain('ActivateAbility()');
      expect(banner.textContent).toContain('ParryGameplayAbility.cpp:52');
      expect(banner.textContent).toContain('Step 4');
      expect(breadcrumbCallerBtn.getAttribute('aria-current')).toBe('location');

      // 1-click Return to Step 4 restores active step and dismisses banner
      fireEvent.click(within(banner).getByRole('button', { name: /return to step 4/i }));
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();

      // Clicking cross-file ancestor frame in Call Stack on Step 1 jumps to header file & shows banner
      const flowRail = screen.getByTestId('debugger-execution-flow');
      const step1Btn = flowRail.querySelector<HTMLButtonElement>('button[data-flow-step-idx="0"]')!;
      fireEvent.click(step1Btn);

      const callStack = screen.getByTestId('debugger-call-stack');
      const entryFrameBtn = within(callStack).getByRole('button', {
        name: /Entry frame: UAbilitySystemComponent::TryActivateAbility/i,
      });
      fireEvent.click(entryFrameBtn);

      const crossFileBanner = screen.getByTestId('caller-frame-inspection-banner');
      expect(crossFileBanner.textContent).toContain('TryActivateAbility()');
      expect(crossFileBanner.textContent).toContain('ParryGameplayAbility.h:53');
      expect(
        document.querySelector('[data-viewport-active-file="file-parry-ability-h"]')
      ).toBeTruthy();

      // Return to Step 1 restores active file (ParryGameplayAbility.cpp)
      fireEvent.click(within(crossFileBanner).getByRole('button', { name: /return to step 1/i }));
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();
      expect(
        document.querySelector('[data-viewport-active-file="file-parry-ability-cpp"]')
      ).toBeTruthy();

      // Collapse left rail -> CallChainStrip remains visible AND Inspector renders compact call chain
      expect(screen.queryByTestId('inspector-compact-call-chain')).toBeNull();
      const collapseRailBtn = screen.getByRole('button', {
        name: /hide files & call stack rail/i,
      });
      fireEvent.click(collapseRailBtn);

      expect(screen.getByTestId('debugger-call-chain-strip')).toBeTruthy();
      const compactChain = screen.getByTestId('inspector-compact-call-chain');
      expect(compactChain.textContent).toContain('TryActivateAbility()');
      expect(compactChain.textContent).toContain('CanActivateAbility()');

      // Clicking caller inside compact chain also triggers caller inspection banner
      fireEvent.click(within(compactChain).getByRole('button', { name: /TryActivateAbility\(\)/i }));
      expect(screen.getByTestId('caller-frame-inspection-banner').textContent).toContain(
        'TryActivateAbility()'
      );
    });

    it('avoids duplicate Active step toolbar buttons and duplicate aria-live regions during caller inspection while keeping Active step for manual file switches', () => {
      renderDebugger({ initialStepIndex: 3 });

      const controlBar = screen.getByTestId('debugger-control-bar');
      const strip = screen.getByTestId('debugger-call-chain-strip');

      // Inspect caller frame ActivateAbility -> banner uses role="region" (not status/aria-live)
      fireEvent.click(within(strip).getByRole('button', { name: /ActivateAbility\(\)/i }));

      const banner = screen.getByTestId('caller-frame-inspection-banner');
      expect(banner.getAttribute('role')).toBe('region');
      expect(banner.getAttribute('role')).not.toBe('status');
      expect(banner.getAttribute('aria-live')).toBeNull();

      // Only Return to Step 4 in CallChainStrip is shown; top toolbar suppresses duplicate Active step
      expect(within(strip).getByRole('button', { name: /return to step 4/i })).toBeTruthy();
      expect(within(controlBar).queryByRole('button', { name: /^active step$/i })).toBeNull();

      // Return to Step 4
      fireEvent.click(within(banner).getByRole('button', { name: /return to step 4/i }));
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();

      // Manually switch to another file in the left rail -> top toolbar STILL shows Active step
      const filesToggle = screen.getByRole('button', { name: /files \(\d+\)/i });
      const filesList = document.getElementById(filesToggle.getAttribute('aria-controls')!)!;
      fireEvent.click(within(filesList).getByRole('button', { name: /ParryGameplayAbility\.h/i }));

      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();
      const activeStepBtn = within(controlBar).getByRole('button', { name: /^active step$/i });
      expect(activeStepBtn).toBeTruthy();

      // Clicking Active step returns to active file and clears the button
      fireEvent.click(activeStepBtn);
      expect(
        document.querySelector('[data-viewport-active-file="file-parry-ability-cpp"]')
      ).toBeTruthy();
      expect(within(controlBar).queryByRole('button', { name: /^active step$/i })).toBeNull();
    });
  });

  describe('3. Spatial Code-Gutter Step & Caller Landmarks', () => {
    it('renders clickable step landmarks and same-file ancestor caller landmarks in UnifiedDiffPane', () => {
      renderDebugger({ initialStepIndex: 0 });

      // Trace step landmarks S1, S4, S7 are rendered in ParryGameplayAbility.cpp
      const stepLandmarks = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[data-step-landmark]')
      );
      expect(stepLandmarks.length).toBeGreaterThanOrEqual(3);
      for (const landmarkBtn of stepLandmarks) {
        expect(landmarkBtn.classList.contains('min-h-[24px]')).toBe(true);
        expect(landmarkBtn.classList.contains('cc-touch-pill')).toBe(true);
      }

      const s1Landmark = document.querySelector<HTMLButtonElement>('[data-step-landmark="1"]');
      const s4Landmark = document.querySelector<HTMLButtonElement>('[data-step-landmark="4"]');
      const s7Landmark = document.querySelector<HTMLButtonElement>('[data-step-landmark="7"]');
      expect(s1Landmark).toBeTruthy();
      expect(s4Landmark).toBeTruthy();
      expect(s7Landmark).toBeTruthy();
      expect(s1Landmark?.getAttribute('aria-current')).toBe('step');
      expect(s4Landmark?.getAttribute('aria-current')).toBeNull();

      // Click inactive S4 landmark -> jumps directly to Step 4
      fireEvent.click(s4Landmark!);

      const s4After = document.querySelector<HTMLButtonElement>('[data-step-landmark="4"]');
      expect(s4After?.getAttribute('aria-current')).toBe('step');
      expect(
        screen.getByTestId('debugger-step-picker-trigger').textContent?.replace(/\s+/g, ' ')
      ).toContain('4 / 8');

      // Step 4 (RecordParryWindow) has same-file ancestor caller ActivateAbility at line 52
      const callerLandmarks = Array.from(
        document.querySelectorAll<HTMLElement>('[data-caller-landmark="true"]')
      );
      expect(callerLandmarks.length).toBeGreaterThanOrEqual(1);
      const activateCallerLandmark = callerLandmarks.find((el) =>
        el.textContent?.includes('ActivateAbility()')
      );
      expect(activateCallerLandmark).toBeTruthy();
      expect(activateCallerLandmark?.getAttribute('title')).toContain('line 52');
    });
  });

  describe('4. Inspector From/Next Transitions, Boundary Shifts & Flow Graph Bridge', () => {
    it('shows Step 4 From S3 transition + boundary shift, Next preview, Step 8 End-of-Trace actions, and enriched Step Picker popover', () => {
      const onOpenFlowGraph = vi.fn();
      renderDebugger({ initialStepIndex: 3, onOpenFlowGraph });

      // Step 4: Inspector flow transition + boundary shift
      const flowTransition = screen.getByTestId('inspector-flow-transition');
      expect(flowTransition.textContent).toContain('From S3');
      expect(flowTransition.textContent).toContain('Calls into');
      expect(flowTransition.textContent).toContain('RecordParryWindow()');

      const boundaryShift = screen.getByTestId('inspector-boundary-shift');
      expect(boundaryShift.textContent).toContain('Vanguard → Vanguard (Server)');

      // Clicking "From S3" navigates back to Step 3
      fireEvent.click(within(flowTransition).getByRole('button', { name: /from s3/i }));
      expect(
        screen.getByTestId('debugger-step-picker-trigger').textContent?.replace(/\s+/g, ' ')
      ).toContain('3 / 8');

      // Clicking Next Step preview advances to Step 4
      const nextPreview = screen.getByTestId('inspector-next-step-preview');
      expect(nextPreview.textContent).toContain('Next · S4');
      expect(nextPreview.textContent).toContain('Calls into');
      expect(nextPreview.textContent).toContain('RecordParryWindow()');
      fireEvent.click(nextPreview);
      expect(
        screen.getByTestId('debugger-step-picker-trigger').textContent?.replace(/\s+/g, ' ')
      ).toContain('4 / 8');

      // Open enriched Step Picker popover
      const pickerTrigger = screen.getByTestId('debugger-step-picker-trigger');
      fireEvent.click(pickerTrigger);
      const popover = screen.getByTestId('debugger-step-picker-popover');

      const pickerItems = Array.from(
        popover.querySelectorAll<HTMLButtonElement>('button[data-step-picker-item="true"]')
      );
      expect(pickerItems).toHaveLength(8);
      expect(popover.textContent).toContain('CanActivateAbility()');
      expect(popover.textContent).toContain('RecordParryWindow()');
      expect(popover.textContent).toContain('EvaluateLagCompensatedParry()');
      expect(popover.querySelectorAll('[data-step-depth-connector="true"]').length).toBeGreaterThan(
        0
      );
      expect(popover.querySelectorAll('[data-step-boundary-shift="true"]').length).toBeGreaterThan(
        0
      );

      // Step picker Flow Graph bridge invokes onOpenFlowGraph and closes popover
      const pickerFlowBtn = within(popover).getByTestId('step-picker-open-flow-graph');
      fireEvent.click(pickerFlowBtn);
      expect(onOpenFlowGraph).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('debugger-step-picker-popover')).toBeNull();

      // Jump to Step 8 via Step Picker to verify End of Trace footer
      fireEvent.click(pickerTrigger);
      const reopenedPopover = screen.getByTestId('debugger-step-picker-popover');
      const step8PickerItem = reopenedPopover.querySelectorAll<HTMLButtonElement>(
        'button[data-step-picker-item="true"]'
      )[7];
      fireEvent.click(step8PickerItem);

      expect(screen.queryByTestId('inspector-next-step-preview')).toBeNull();
      const endOfTrace = screen.getByTestId('inspector-end-of-trace');
      expect(endOfTrace.textContent).toContain('End of trace');

      // End of trace Open Flow Graph button works
      fireEvent.click(within(endOfTrace).getByRole('button', { name: /open flow graph/i }));
      expect(onOpenFlowGraph).toHaveBeenCalledTimes(2);

      // End of trace Restart S1 button returns to Step 1
      fireEvent.click(within(endOfTrace).getByRole('button', { name: /restart s1/i }));
      expect(
        screen.getByTestId('debugger-step-picker-trigger').textContent?.replace(/\s+/g, ' ')
      ).toContain('1 / 8');
    });
  });

  describe('5. Strict Spoiler Safety (Pinpoint & Predict Mode)', () => {
    it('suppresses pinpoint spoilers across CallChainStrip, Call Stack, Compact Call Chain, Step Picker, landmarks, and flow transition, restores immediately on resolve, and hides CallChainStrip during Search', () => {
      // Mount on Step 7 (index 6), which defines a code-pinpoint check on targetLines: [73]
      renderDebugger({ initialStepIndex: 6 });

      // Pre-pinpoint: strip, step landmarks, inspector flow transition, and unmasked call stack (:73) are visible
      expect(screen.getByTestId('debugger-call-chain-strip')).toBeTruthy();
      expect(document.querySelectorAll('[data-step-landmark]').length).toBeGreaterThan(0);
      expect(screen.getByTestId('inspector-flow-transition')).toBeTruthy();
      expect(screen.getByTestId('debugger-call-stack').textContent).toContain(':73');
      expect(screen.queryByTestId('call-stack-pinpoint-masked')).toBeNull();

      // Start Pinpoint Check -> zero spoiler surfaces may remain visible across ALL panes
      const pinpointBtn = screen.getByRole('button', { name: /pinpoint in code/i });
      fireEvent.click(pinpointBtn);

      expect(screen.queryByTestId('debugger-call-chain-strip')).toBeNull();
      expect(document.querySelectorAll('[data-step-landmark]')).toHaveLength(0);
      expect(document.querySelectorAll('[data-caller-landmark]')).toHaveLength(0);
      expect(screen.queryByTestId('inspector-flow-transition')).toBeNull();
      // Step header line-range badge (L71–L80) is also hidden during Pinpoint picking
      expect(screen.queryByText('L71–L80')).toBeNull();

      // Call Stack is masked with call-stack-pinpoint-masked and never leaks :73
      const maskedCallStack = screen.getByTestId('debugger-call-stack');
      expect(within(maskedCallStack).getByTestId('call-stack-pinpoint-masked')).toBeTruthy();
      expect(maskedCallStack.textContent).not.toContain(':73');

      // Collapsing the left rail during Pinpoint Check must NOT render inspector-compact-call-chain
      fireEvent.click(screen.getByRole('button', { name: /hide files & call stack rail/i }));
      expect(screen.queryByTestId('inspector-compact-call-chain')).toBeNull();

      // Re-expand the left rail and verify call stack remains masked without :73
      fireEvent.click(screen.getByRole('button', { name: /show files & call stack rail/i }));
      expect(
        within(screen.getByTestId('debugger-call-stack')).getByTestId('call-stack-pinpoint-masked')
      ).toBeTruthy();
      expect(screen.getByTestId('debugger-call-stack').textContent).not.toContain(':73');

      // Opening Step Picker popover during Pinpoint Check must NOT leak :L71 or :L73 line numbers
      const pickerTrigger = screen.getByTestId('debugger-step-picker-trigger');
      fireEvent.click(pickerTrigger);
      const pickerPopover = screen.getByTestId('debugger-step-picker-popover');
      const pickerItems = Array.from(
        pickerPopover.querySelectorAll<HTMLButtonElement>('button[data-step-picker-item="true"]')
      );
      expect(pickerItems).toHaveLength(8);
      for (const item of pickerItems) {
        expect(item.textContent).not.toContain(':L71');
        expect(item.textContent).not.toContain(':L73');
        expect(item.textContent).not.toMatch(/:L\d+/);
      }
      fireEvent.click(pickerTrigger);
      expect(screen.queryByTestId('debugger-step-picker-popover')).toBeNull();

      // Cancel Pinpoint via Escape -> all flow cues and call stack restore cleanly
      fireEvent.keyDown(window, { key: 'Escape' });

      expect(screen.getByTestId('debugger-call-chain-strip')).toBeTruthy();
      expect(document.querySelectorAll('[data-step-landmark]').length).toBeGreaterThan(0);
      expect(screen.getByTestId('inspector-flow-transition')).toBeTruthy();
      expect(screen.queryByTestId('call-stack-pinpoint-masked')).toBeNull();
      expect(screen.getByTestId('debugger-call-stack').textContent).toContain(':73');

      // Start Pinpoint again and resolve by clicking target line 73 -> restores immediately without manual dismissal
      fireEvent.click(screen.getByRole('button', { name: /pinpoint in code/i }));
      expect(screen.queryByTestId('debugger-call-chain-strip')).toBeNull();
      expect(document.querySelectorAll('[data-step-landmark]')).toHaveLength(0);
      expect(screen.queryByTestId('inspector-flow-transition')).toBeNull();
      expect(screen.getByTestId('call-stack-pinpoint-masked')).toBeTruthy();

      const line73Row = screen.getByRole('button', { name: /^Line 73:/i });
      fireEvent.pointerDown(line73Row, { clientX: 10, clientY: 10 });
      fireEvent.click(line73Row, { clientX: 10, clientY: 10 });

      expect(screen.getByTestId('debugger-call-chain-strip')).toBeTruthy();
      expect(document.querySelectorAll('[data-step-landmark]').length).toBeGreaterThan(0);
      expect(screen.getByTestId('inspector-flow-transition')).toBeTruthy();
      expect(screen.queryByTestId('call-stack-pinpoint-masked')).toBeNull();
      expect(screen.getByTestId('debugger-call-stack').textContent).toContain(':73');

      // Opening Search hides CallChainStrip so search and call-chain strips never stack
      const findBtn = screen.getByRole('button', { name: /find in file/i });
      fireEvent.click(findBtn);
      expect(screen.queryByTestId('debugger-call-chain-strip')).toBeNull();

      // Closing Search via Escape restores CallChainStrip
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.getByTestId('debugger-call-chain-strip')).toBeTruthy();
    });

    it('masks inspector-next-step-preview in Predict Mode until revealed while still allowing click-to-advance', () => {
      // Mount on Step 3 (index 2); next step is Step 4 (RecordParryWindow / Push Snapshot into 16-Slot FParryHistoryRingBuffer)
      renderDebugger({ initialStepIndex: 2 });

      const unmaskedPreview = screen.getByTestId('inspector-next-step-preview');
      expect(unmaskedPreview.getAttribute('data-predict-masked')).toBeNull();
      expect(unmaskedPreview.textContent).toContain('RecordParryWindow()');
      expect(unmaskedPreview.textContent).toContain(
        'Push Snapshot into 16-Slot FParryHistoryRingBuffer'
      );

      // Enable Predict Mode -> masks next-step method & title
      fireEvent.click(screen.getByRole('button', { name: /^predict$/i }));

      const maskedPreview = screen.getByTestId('inspector-next-step-preview');
      expect(maskedPreview.getAttribute('data-predict-masked')).toBe('true');
      expect(maskedPreview.textContent).not.toContain('RecordParryWindow');
      expect(maskedPreview.textContent).not.toContain(
        'Push Snapshot into 16-Slot FParryHistoryRingBuffer'
      );

      // Revealing restores the full next-step transition preview
      fireEvent.click(screen.getByRole('button', { name: /reveal step state/i }));

      const revealedPreview = screen.getByTestId('inspector-next-step-preview');
      expect(revealedPreview.getAttribute('data-predict-masked')).toBeNull();
      expect(revealedPreview.textContent).toContain('RecordParryWindow()');
      expect(revealedPreview.textContent).toContain(
        'Push Snapshot into 16-Slot FParryHistoryRingBuffer'
      );

      // Advancing to Step 4 re-masks Predict Mode; clicking masked preview still advances to Step 5
      fireEvent.click(revealedPreview);
      expect(
        screen.getByTestId('debugger-step-picker-trigger').textContent?.replace(/\s+/g, ' ')
      ).toContain('4 / 8');

      const step4MaskedPreview = screen.getByTestId('inspector-next-step-preview');
      expect(step4MaskedPreview.getAttribute('data-predict-masked')).toBe('true');
      expect(step4MaskedPreview.textContent).not.toContain('ActivateAbility');
      expect(step4MaskedPreview.textContent).not.toContain(
        'Arm 0.22s UAbilityTask_WaitDelay Expiration Timer'
      );

      fireEvent.click(step4MaskedPreview);
      expect(
        screen.getByTestId('debugger-step-picker-trigger').textContent?.replace(/\s+/g, ' ')
      ).toContain('5 / 8');
    });

    it('hides same-file caller landmarks during Pinpoint Check and keeps Predict Mode spoiler-safe', () => {
      const sameFilePinpointDoc = structuredClone(SAMPLE_UNREAL_CL);
      // Step 4 (index 3) has a same-file ancestor caller landmark (ActivateAbility at line 52)
      sameFilePinpointDoc.traces[0].steps[3].checkPrompt = {
        kind: 'code-pinpoint',
        question: 'Pinpoint the ring-buffer write line.',
        expectedAnswer: 'Line 68 writes into the fixed ring buffer.',
        pinpoint: {
          fileId: 'file-parry-ability-cpp',
          targetLines: [68],
          tolerance: 0,
        },
      };

      renderDebugger({ doc: sameFilePinpointDoc, initialStepIndex: 3 });

      // Enable Predict Mode: state is masked while same-file caller landmark is present before Pinpoint
      fireEvent.click(screen.getByRole('button', { name: /^predict$/i }));
      expect(document.querySelectorAll('[data-caller-landmark="true"]').length).toBeGreaterThan(0);

      // Starting Pinpoint hides same-file caller landmarks as well as CallChainStrip and step landmarks
      fireEvent.click(screen.getByRole('button', { name: /pinpoint in code/i }));
      expect(screen.queryByTestId('debugger-call-chain-strip')).toBeNull();
      expect(document.querySelectorAll('[data-step-landmark]')).toHaveLength(0);
      expect(document.querySelectorAll('[data-caller-landmark="true"]')).toHaveLength(0);
      expect(screen.queryByTestId('inspector-flow-transition')).toBeNull();

      // Cancelling Pinpoint restores caller landmarks cleanly
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(document.querySelectorAll('[data-caller-landmark="true"]').length).toBeGreaterThan(0);
      expect(screen.getByTestId('debugger-call-chain-strip')).toBeTruthy();
    });
  });

  describe('6. Keyboard Call-Stack Navigation ([ / ] / Escape) & Live Announcements', () => {
    it('walks up/down call stack with [, ], and Escape with polite live announcements', () => {
      renderDebugger({ initialStepIndex: 3 });

      const liveRegion = screen.getByTestId('debugger-live-region');
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();

      // Press '[' to walk up to ancestor caller ActivateAbility (line 52)
      fireEvent.keyDown(window, { key: '[' });
      const banner = screen.getByTestId('caller-frame-inspection-banner');
      expect(banner.textContent).toContain('ActivateAbility()');
      expect(liveRegion.textContent).toContain('Inspecting caller frame: ActivateAbility()');

      // Press ']' to walk back down to active step RecordParryWindow
      fireEvent.keyDown(window, { key: ']' });
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();
      expect(liveRegion.textContent).toContain('Returned to Step 4: RecordParryWindow()');

      // Press '[' again, then press Escape to return to active step
      fireEvent.keyDown(window, { key: '[' });
      expect(screen.getByTestId('caller-frame-inspection-banner')).toBeTruthy();

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();
      expect(liveRegion.textContent).toContain('Returned to Step 4: RecordParryWindow()');
    });

    it('handles external caller frames safely and ignores [ / ] inside inputs or when shortcutsDisabled is true', () => {
      const externalDoc = structuredClone(SAMPLE_UNREAL_CL);
      externalDoc.traces = [
        {
          ...externalDoc.traces[0],
          id: 'trace-external-caller',
          steps: [
            {
              ...externalDoc.traces[0].steps[0],
              id: 'step-ext-1',
              callStack: [
                {
                  fn: 'UParryGameplayAbility::CanActivateAbility',
                  fileId: 'file-parry-ability-cpp',
                  fileName: 'ParryGameplayAbility.cpp',
                  line: 37,
                  module: 'Vanguard',
                },
                {
                  fn: 'UEngine::TickWorld',
                  fileId: 'engine-external-not-in-cl',
                  fileName: 'UnrealEngine.cpp',
                  line: 1420,
                  module: 'Engine',
                },
              ],
            },
          ],
        },
      ];

      renderDebugger({ doc: externalDoc });

      // Pressing '[' onto external caller frame displays external notice safely without crashing
      fireEvent.keyDown(window, { key: '[' });
      expect(
        screen.getByText(/External frame \(UnrealEngine\.cpp:1420\) is outside the modified files/i)
      ).toBeTruthy();
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();

      // Pressing ']' does not crash
      fireEvent.keyDown(window, { key: ']' });
      expect(screen.getByTestId('debugger-call-chain-strip')).toBeTruthy();

      // Typing '[' inside an input element is ignored
      cleanup();
      renderDebugger({ initialStepIndex: 3 });

      const dummyInput = document.createElement('input');
      document.body.appendChild(dummyInput);
      dummyInput.focus();
      fireEvent.keyDown(dummyInput, { key: '[', bubbles: true });
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();
      document.body.removeChild(dummyInput);

      // shortcutsDisabled={true} cleanly ignores '[' and ']'
      cleanup();
      renderDebugger({ initialStepIndex: 3, shortcutsDisabled: true });

      fireEvent.keyDown(window, { key: '[' });
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();
      fireEvent.keyDown(window, { key: ']' });
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();
    });

    it('skips middle external frames when walking up and down the stack with [ and ]', () => {
      const middleExternalDoc = structuredClone(SAMPLE_UNREAL_CL);
      middleExternalDoc.traces = [
        {
          ...middleExternalDoc.traces[0],
          id: 'trace-middle-external',
          steps: [
            {
              ...middleExternalDoc.traces[0].steps[0],
              id: 'step-mid-ext-1',
              fileId: 'file-parry-ability-cpp',
              startLine: 5,
              endLine: 5,
              callStack: [
                {
                  fn: 'Combat.ActiveLeaf',
                  fileId: 'file-parry-ability-cpp',
                  fileName: 'ParryGameplayAbility.cpp',
                  line: 5,
                  module: 'Vanguard',
                },
                {
                  fn: 'Runtime.ExternalMiddle',
                  fileId: 'external-runtime-middle',
                  fileName: 'EngineMiddle.cpp',
                  line: 901,
                  module: 'Engine',
                },
                {
                  fn: 'Combat.InFileRoot',
                  fileId: 'file-parry-ability-cpp',
                  fileName: 'ParryGameplayAbility.cpp',
                  line: 1,
                  module: 'Vanguard',
                },
              ],
            },
          ],
        },
      ];

      renderDebugger({ doc: middleExternalDoc });

      const liveRegion = screen.getByTestId('debugger-live-region');
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();

      // Pressing '[' skips ExternalMiddle and lands directly on InFileRoot (line 1)
      fireEvent.keyDown(window, { key: '[' });
      const banner = screen.getByTestId('caller-frame-inspection-banner');
      expect(banner.textContent).toContain('InFileRoot()');
      expect(banner.textContent).toContain('ParryGameplayAbility.cpp:1');
      expect(screen.queryByText(/External frame/i)).toBeNull();

      // Pressing ']' skips ExternalMiddle and returns directly to ActiveLeaf
      fireEvent.keyDown(window, { key: ']' });
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();
      expect(liveRegion.textContent).toContain('Returned to Step 1: ActiveLeaf()');
    });
  });

  describe('7. Edge Cases, Reading-Depth Parity & ShortcutsHelpModal', () => {
    it('gracefully synthesizes an Active frame for empty callStack and renders single-step and 0-trace documents cleanly', () => {
      // 1. Single-step trace with empty callStack
      const singleStepDoc = structuredClone(SAMPLE_UNREAL_CL);
      singleStepDoc.traces = [
        {
          id: 'trace-single-empty-stack',
          title: 'Single Step Empty Stack',
          badge: '1 Step',
          description: 'Synthesizes fallback frame cleanly.',
          steps: [
            {
              id: 'step-solo',
              title: 'OrderService.submit',
              phase: 'Execute',
              fileId: 'file-parry-ability-cpp',
              startLine: 35,
              endLine: 37,
              narrative: 'Executes without explicit callStack entries.',
              whyThisMatters: 'Ensures graceful degradation on sparse traces.',
              callStack: [],
              watches: [],
            },
          ],
        },
      ];

      renderDebugger({ doc: singleStepDoc });

      const strip = screen.getByTestId('debugger-call-chain-strip');
      expect(strip.textContent).toContain('submit()');
      const callStack = screen.getByTestId('debugger-call-stack');
      expect(callStack.textContent).toContain('submit()');
      expect(callStack.textContent).toContain('Active');

      // Single-step trace shows neither Next preview nor End-of-trace banner
      expect(screen.queryByTestId('inspector-next-step-preview')).toBeNull();
      expect(screen.queryByTestId('inspector-end-of-trace')).toBeNull();

      // '[' / ']' on 1-frame stack is a safe no-op
      fireEvent.keyDown(window, { key: '[' });
      fireEvent.keyDown(window, { key: ']' });
      expect(screen.queryByTestId('caller-frame-inspection-banner')).toBeNull();

      // 2. 0-trace document renders empty state without crashing
      cleanup();
      const zeroTraceDoc = structuredClone(SAMPLE_UNREAL_CL);
      zeroTraceDoc.traces = [];

      renderDebugger({ doc: zeroTraceDoc });

      expect(screen.getByText('No execution trace yet')).toBeTruthy();
      expect(screen.queryByTestId('debugger-call-chain-strip')).toBeNull();
      expect(screen.queryByTestId('debugger-execution-flow')).toBeNull();
      expect(screen.getByText(/Files \(/i)).toBeTruthy();
    });

    it('maintains Expert Skim vs. Guided reading-depth parity across Execution Flow, Call Stack, CallChainStrip, and Inspector', () => {
      // Guided mode
      saveReadingDepth('guided');
      const { unmount } = renderDebugger({ initialStepIndex: 3 });

      const guidedInspector = document.querySelector('[data-reading-depth="guided"]');
      expect(guidedInspector).toBeTruthy();
      expect(screen.getByTestId('debugger-execution-flow')).toBeTruthy();
      expect(screen.getByTestId('debugger-call-stack')).toBeTruthy();
      expect(screen.getByTestId('debugger-call-chain-strip')).toBeTruthy();
      expect(screen.getByTestId('inspector-flow-transition')).toBeTruthy();
      // Guided shows Why block open directly (not behind a collapsible button)
      expect(screen.queryByRole('button', { name: /why this matters/i })).toBeNull();
      unmount();

      // Expert Skim mode
      saveReadingDepth('skim');
      renderDebugger({ initialStepIndex: 3 });

      const skimInspector = document.querySelector('[data-reading-depth="skim"]');
      expect(skimInspector).toBeTruthy();
      expect(screen.getByTestId('debugger-execution-flow')).toBeTruthy();
      expect(screen.getByTestId('debugger-call-stack')).toBeTruthy();
      expect(screen.getByTestId('debugger-call-chain-strip')).toBeTruthy();
      expect(screen.getByTestId('inspector-flow-transition')).toBeTruthy();

      // Skim collapses Why this matters behind a toggle button that expands cleanly
      const whyToggle = screen.getByRole('button', { name: /why this matters/i });
      expect(whyToggle.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(whyToggle);
      expect(whyToggle.getAttribute('aria-expanded')).toBe('true');
    });

    it('documents Debugger call-stack navigation ([ / ]) in ShortcutsHelpModal', () => {
      render(<ShortcutsHelpModal open={true} onClose={() => {}} />);

      const debuggerHeading = screen.getByRole('heading', { name: 'Debugger' });
      const debuggerGroup = debuggerHeading.parentElement;
      expect(debuggerGroup).toBeTruthy();

      const labelEl = within(debuggerGroup!).getByText('Inspect caller / active frame');
      const entryRow = labelEl.closest('div');
      expect(entryRow).toBeTruthy();

      const keys = Array.from(entryRow!.querySelectorAll('kbd')).map((el) => el.textContent);
      expect(keys).toEqual(['[', ']']);
    });

    it('renders clickable step/caller landmarks in SplitDiffPane and suppresses them plus removed-line hover quick actions during Pinpoint Check', () => {
      const trace = SAMPLE_UNREAL_CL.traces[0];
      const cppFile = SAMPLE_UNREAL_CL.files.find((f) => f.id === 'file-parry-ability-cpp')!;
      const entries = computeStepFlowEntries(trace, SAMPLE_UNREAL_CL.files);
      const stepIdx = 3; // Step 4: RecordParryWindow, caller ActivateAbility at line 52 in same file
      const landmarks = buildFileStepLandmarks(entries, stepIdx, cppFile.id);
      const splitRows = buildSplitRows(cppFile.lines);
      const onSelectStep = vi.fn();

      const baseProps = {
        activeFile: cppFile,
        currentStep: trace.steps[stepIdx],
        focusedLine: null,
        wrapLines: false,
        isViewingStepFile: true,
        isSpotlightActive: false,
        canScrollRight: false,
        selectedLineNumber: null,
        activeTabbableRowIdx: 0,
        activeSearchRowIdx: -1,
        virtualWindow: {
          startIdx: 0,
          endIdx: splitRows.length,
          topSpacerHeight: 0,
          bottomSpacerHeight: 0,
        },
        renderedSplitRows: splitRows,
        splitHunkRowIndexSet: new Set<number>(),
        searchQuery: '',
        searchMatchSet: new Set<number>(),
        inlineAnnotationMap: new Map<number, { label: string; tone?: string }>(),
        risksByLine: new Map(),
        qasByLine: new Map(),
        fileStepLandmarks: landmarks,
        focusedLineRef: createRef<HTMLElement | null>(),
        activeLineRef: createRef<HTMLElement | null>(),
        activeSearchLineRef: createRef<HTMLElement | null>(),
        onSetRovingRowIdx: vi.fn(),
        onLinePointerDown: vi.fn(),
        onLineClick: vi.fn(),
        onCodeRowKeyDown: vi.fn(),
        onPeekRisk: vi.fn(),
        onPeekQa: vi.fn(),
        onAskAboutCode: vi.fn(),
        onOpenInlineQa: vi.fn(),
        onSelectStep,
      };

      const { rerender } = render(<SplitDiffPane {...baseProps} />);

      // Step & caller landmarks render in SplitDiffPane and click-to-jump works
      const s4Landmark = document.querySelector<HTMLButtonElement>('[data-step-landmark="4"]');
      const s1Landmark = document.querySelector<HTMLButtonElement>('[data-step-landmark="1"]');
      expect(s4Landmark).not.toBeNull();
      expect(s4Landmark!.className).toContain('min-h-[24px]');
      expect(s4Landmark!.className).toContain('cc-touch-pill');
      expect(s1Landmark).not.toBeNull();
      fireEvent.click(s1Landmark!);
      expect(onSelectStep).toHaveBeenCalledWith(0);

      const callerLandmark = document.querySelector('[data-caller-landmark="true"]');
      expect(callerLandmark).not.toBeNull();
      expect(callerLandmark!.textContent).toContain('ActivateAbility()');

      // During Pinpoint picking: landmarks and left-side removed-line hover quick actions are suppressed
      rerender(
        <SplitDiffPane
          {...baseProps}
          pinpointChallenge={{
            active: true,
            prompt: 'Pinpoint target line',
            pickedLine: null,
            status: 'picking',
            targetLines: [73],
            tolerance: 0,
            explanation: 'Line 73 clamps rewind.',
            attemptCount: 0,
          }}
        />
      );

      expect(document.querySelectorAll('[data-step-landmark]')).toHaveLength(0);
      expect(document.querySelectorAll('[data-caller-landmark]')).toHaveLength(0);

      const removedRow = document.querySelector<HTMLElement>('[data-removed-row-idx]');
      if (removedRow) {
        const td = removedRow.closest('td');
        if (td) fireEvent.mouseEnter(td);
        expect(screen.queryByRole('button', { name: /ask ai: why was removed line/i })).toBeNull();
      }
    });

    it('supports mobile (< 1024px) Flow & Files pane switching, Inspector compact call chain aria-current, mobile Active step continuity, and Predict Mode masking in ExecutionFlowRail', () => {
      const originalMatchMedia = window.matchMedia;
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })) as typeof window.matchMedia;

      try {
        renderDebugger({ initialStepIndex: 3 });

        // Mobile tab bar displays "Flow & Files" when steps exist
        const mobileTabs = screen.getByRole('tablist', { name: /debugger panes/i });
        const flowFilesTab = within(mobileTabs).getByRole('tab', { name: /Flow & Files/i });
        const inspectorTab = within(mobileTabs).getByRole('tab', { name: /Inspector/i });
        expect(flowFilesTab).toBeTruthy();

        // Switching to Inspector on mobile shows compact call chain with aria-current="step" on active leaf
        fireEvent.click(inspectorTab);
        const compactChain = screen.getByTestId('inspector-compact-call-chain');
        const activeLeafBtn = within(compactChain).getByRole('button', {
          name: /RecordParryWindow\(\)/i,
        });
        expect(activeLeafBtn.getAttribute('aria-current')).toBe('step');

        // Inspecting a caller on mobile and staying on Inspector tab keeps Active step visible in toolbar
        fireEvent.click(within(compactChain).getByRole('button', { name: /ActivateAbility\(\)/i }));
        fireEvent.click(inspectorTab);
        expect(screen.getByRole('button', { name: /^Active step$/i })).toBeTruthy();

        // Switch to Flow & Files tab and verify Predict Mode masks future steps (S5..S8) in ExecutionFlowRail
        fireEvent.click(flowFilesTab);
        fireEvent.click(screen.getByRole('button', { name: /^Predict$/i }));
        const flowRail = screen.getByTestId('debugger-execution-flow');
        const step5Btn = flowRail.querySelector<HTMLButtonElement>('[data-flow-step-idx="4"]');
        expect(step5Btn).not.toBeNull();
        expect(step5Btn!.getAttribute('data-predict-masked')).toBe('true');
        expect(step5Btn!.textContent).toContain('Hidden in Predict Mode');
        expect(step5Btn!.textContent).not.toContain('WaitDelay');
      } finally {
        window.matchMedia = originalMatchMedia;
      }
    });
  });
});
