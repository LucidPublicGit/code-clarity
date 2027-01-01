// @vitest-environment happy-dom
import { createRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type {
  AssumptionItem,
  ClarityDocument,
  CodeFile,
  CodeLine,
  QAItem,
  TraceStep,
} from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { DebuggerView } from '@/components/DebuggerView';
import { CodeViewport } from '@/components/debugger/CodeViewport';
import { LineMetaBadges } from '@/components/debugger/LineMetaBadges';
import { SplitDiffPane } from '@/components/debugger/SplitDiffPane';
import { FileTreePane } from '@/components/debugger/FileTreePane';
import { InspectorPane } from '@/components/debugger/InspectorPane';
import { DebuggerModals } from '@/components/debugger/DebuggerModals';
import { DiffInspectorPane } from '@/components/diff/DiffInspectorPane';
import { StepCheckPromptSection } from '@/components/debugger/TraceEditorCoreSections';
import { buildSplitRows } from '@/components/debugger/types';

function makeMultiHunkFile(id = 'file-core-worker'): CodeFile {
  const lines: CodeLine[] = [];
  for (let i = 1; i <= 30; i++) {
    if (i === 1) {
      lines.push({
        lineNumber: 1,
        oldLineNumber: 1,
        text: 'export function runSync() {',
        change: 'context',
      });
    } else if (i === 4) {
      lines.push({
        lineNumber: 4,
        oldLineNumber: 4,
        text: '  const retries = 2;',
        change: 'removed',
      });
      lines.push({
        lineNumber: 4,
        text: '  const retries = 5;',
        change: 'added',
      });
    } else if (i === 18) {
      lines.push({
        lineNumber: 18,
        oldLineNumber: 18,
        text: 'export function flushQueue() {',
        change: 'context',
      });
    } else if (i === 22) {
      lines.push({
        lineNumber: 22,
        oldLineNumber: 22,
        text: '  return drain(100);',
        change: 'removed',
      });
      lines.push({
        lineNumber: 22,
        text: '  return drain(250);',
        change: 'added',
      });
    } else {
      lines.push({
        lineNumber: i,
        oldLineNumber: i,
        text: `  // context line ${i}`,
        change: 'context',
      });
    }
  }
  return {
    id,
    path: 'src/core/syncWorker.ts',
    language: 'typescript',
    status: 'modified',
    category: 'core',
    summary: 'Increases retry ceiling and queue drain window.',
    additions: 2,
    deletions: 2,
    lines,
  };
}

function makeWiringFile(id = 'file-wiring-entry'): CodeFile {
  return {
    id,
    path: 'src/routes/syncEntry.ts',
    language: 'typescript',
    status: 'added',
    category: 'wiring',
    summary: 'Wires syncWorker into request lifecycle.',
    additions: 2,
    deletions: 0,
    lines: [
      { lineNumber: 1, text: 'import { runSync } from "../core/syncWorker";', change: 'added' },
      { lineNumber: 2, text: 'export const startSync = () => runSync();', change: 'added' },
    ],
  };
}

function makeRound1Doc(): ClarityDocument {
  const coreFile = makeMultiHunkFile();
  const wiringFile = makeWiringFile();

  return {
    ...SAMPLE_UNREAL_CL,
    id: 'doc-round1-fixes-code-views',
    files: [coreFile, wiringFile],
    assumptions: [
      {
        id: 'risk-recheck',
        statement: 'Retry ceiling stays bounded under transient failures.',
        severity: 'high',
        status: 'unverified',
        ifViolated: 'Worker stalls under sustained outage.',
        guardOrMitigation: 'Verify exponential backoff caps total latency.',
        anchor: {
          fileId: coreFile.id,
          filePath: coreFile.path,
          startLine: 4,
          label: 'syncWorker.ts:4',
          needsRecheck: true,
          recheckReason: 'Retry constant moved from line 3 to line 4 in Revision 2.',
        },
      },
    ],
    qa: [
      {
        id: 'qa-recheck-unanswered',
        question: 'Does drain(250) block shutdown timers?',
        askedBy: 'Reviewer',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['code-anchored'],
        createdAt: '2026-01-01T00:00:00Z',
        anchor: {
          fileId: coreFile.id,
          filePath: coreFile.path,
          startLine: 22,
          label: 'syncWorker.ts:22',
          needsRecheck: true,
          recheckReason: 'Queue drain timeout changed from 150ms to 250ms in Revision 2.',
        },
      },
      {
        id: 'qa-answered',
        question: 'Why bump retries to 5?',
        answer: 'Handles two consecutive pod restarts.',
        askedBy: 'Reviewer',
        role: 'local',
        status: 'answered',
        tags: ['code-anchored'],
        createdAt: '2026-01-01T00:00:00Z',
        anchor: {
          fileId: coreFile.id,
          filePath: coreFile.path,
          startLine: 4,
          label: 'syncWorker.ts:4',
        },
      },
    ],
    traces: [
      {
        id: 'trace-r1',
        title: 'Sync Execution Flow',
        badge: 'Happy Path',
        description: 'Walks through retry configuration and queue drain.',
        steps: [
          {
            id: 'step-1',
            phase: 'Retry',
            title: 'Configure retry ceiling',
            fileId: coreFile.id,
            startLine: 4,
            endLine: 4,
            narrative: 'Sets the retry limit to 5.',
            whyThisMatters: 'Prevents premature failure on brief disconnects.',
            watches: [{ name: 'retries', value: '5', previousValue: '2', changed: true }],
            callStack: [
              {
                fn: 'runSync',
                fileId: coreFile.id,
                fileName: 'syncWorker.ts',
                line: 4,
                module: 'CoreSync',
              },
              {
                fn: 'dispatchWork',
                fileId: 'external-scheduler-file',
                fileName: 'scheduler.ts',
                line: 88,
                module: 'Runtime',
              },
            ],
            needsRecheck: true,
            recheckReason: 'Retry loop condition edited in Revision 3.',
          },
          {
            id: 'step-2',
            phase: 'Drain',
            title: 'Drain pending items',
            fileId: coreFile.id,
            startLine: 22,
            endLine: 22,
            narrative: 'Flushes queued packets within 250ms.',
            whyThisMatters: 'Keeps latency predictable.',
            watches: [],
            callStack: [
              { fn: 'flushQueue', fileId: coreFile.id, fileName: 'syncWorker.ts', line: 22 },
            ],
          },
          {
            id: 'step-3',
            phase: 'Entry',
            title: 'Start sync hook',
            fileId: wiringFile.id,
            startLine: 2,
            endLine: 2,
            narrative: 'Invokes runSync from route entry.',
            whyThisMatters: 'Connects HTTP lifecycle to worker.',
            watches: [],
            callStack: [
              { fn: 'startSync', fileId: wiringFile.id, fileName: 'syncEntry.ts', line: 2 },
            ],
          },
        ],
      },
    ],
  };
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Round 1 Fix Packet B — Diff & Debugger Single-Bar Chrome, SplitDiffPane Vocabulary, Modals & Inline Re-check', () => {
  it('1a. consolidates DiffBrowserView desktop chrome into 1 unified toolbar (no double-stacked toolbar inside CodeViewport) while preserving all controls and standalone CodeViewport toolbar', () => {
    const doc = makeRound1Doc();
    const onStepInDebugger = vi.fn();
    const onToggleReviewed = vi.fn();
    const onToggleFollowUp = vi.fn();

    const { container, unmount } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-core-worker"
          checkedFileIds={new Set()}
          needsFollowUpFileIds={new Set()}
          onToggleFileReviewed={onToggleReviewed}
          onToggleNeedsFollowUp={onToggleFollowUp}
          onStepInDebugger={onStepInDebugger}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Exactly ONE code-viewport-toolbar exists in DiffBrowserView and it is integrated inside DiffControlBar
    const toolbars = screen.getAllByTestId('code-viewport-toolbar');
    expect(toolbars).toHaveLength(1);
    const unifiedToolbar = toolbars[0];
    expect(unifiedToolbar.getAttribute('data-unified-diff-toolbar')).toBe('true');
    expect(unifiedToolbar.className).toContain('lg:flex-nowrap');

    // Center CodeViewport pane has ZERO nested top toolbar bar
    const codePane = document.getElementById('diff-pane-code')!;
    expect(within(codePane).queryByTestId('code-viewport-toolbar')).toBeNull();

    // All required controls live directly inside the single unified Diff toolbar
    expect(within(unifiedToolbar).getByRole('group', { name: /file navigation/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByTestId('diff-guided-review-bar')).toBeTruthy();
    expect(within(unifiedToolbar).getByTestId('file-triage-controls')).toBeTruthy();
    expect(within(unifiedToolbar).getByText('syncWorker.ts')).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /find in file/i })).toBeTruthy();
    expect(unifiedToolbar.querySelector('[data-hunk-counter="true"]')).not.toBeNull();
    expect(within(unifiedToolbar).getByRole('button', { name: /^Full$/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /^Diff$/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /^Split$/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /^Wrap$/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /step in debugger/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /files rail/i })).toBeTruthy();
    expect(
      within(unifiedToolbar).getByRole('button', { name: /notes & critical rail/i })
    ).toBeTruthy();

    // Interactive checks directly on the unified toolbar: triage, hunk popover, Split mode, Find
    fireEvent.click(within(unifiedToolbar).getByRole('button', { name: /mark reviewed/i }));
    expect(onToggleReviewed).toHaveBeenCalledWith('file-core-worker');
    fireEvent.click(within(unifiedToolbar).getByRole('button', { name: /needs follow-up/i }));
    expect(onToggleFollowUp).toHaveBeenCalledWith('file-core-worker');
    fireEvent.click(within(unifiedToolbar).getByRole('button', { name: /step in debugger/i }));
    expect(onStepInDebugger).toHaveBeenCalledWith('trace-r1', 0);

    // Hunk popover opens from unified bar and updates CodeViewport live status
    const hunkCounter = unifiedToolbar.querySelector(
      '[data-hunk-counter="true"]'
    ) as HTMLButtonElement;
    fireEvent.click(hunkCounter);
    const popover = screen.getByTestId('hunk-jump-popover');
    fireEvent.click(within(popover).getByRole('button', { name: /jump to hunk 2/i }));
    expect(container.querySelector('[data-viewport-status="true"]')?.textContent).toMatch(
      /hunk 2 of 2.*line 22/i
    );

    // Switching to Split mode works directly from the unified bar
    fireEvent.click(within(unifiedToolbar).getByRole('button', { name: /^Split$/i }));
    expect(codePane.querySelector('[data-split-layout]')).not.toBeNull();

    // Clicking Find opens the search bar inside CodeViewport
    fireEvent.click(within(unifiedToolbar).getByRole('button', { name: /find in file/i }));
    expect(within(codePane).getByRole('search', { name: /find in current file/i })).toBeTruthy();

    // Mobile pane switcher is ultra-compact with Files | Diff | Notes tabs
    const mobileTabs = screen.getByRole('tablist', { name: /diff browser panes/i });
    expect(within(mobileTabs).getByRole('tab', { name: /Files/i })).toBeTruthy();
    expect(within(mobileTabs).getByRole('tab', { name: /^Diff$/i })).toBeTruthy();
    expect(within(mobileTabs).getByRole('tab', { name: /Notes/i })).toBeTruthy();
    unmount();

    // Standalone CodeViewport (default toolbarMode) STILL renders its own CodeViewportToolbar
    const file = makeMultiHunkFile();
    render(
      <ClarityTooltipProvider>
        <CodeViewport
          activeFile={file}
          activeTraceId=""
          currentStep={null}
          safeStepIdx={0}
          manualFileId={file.id}
          focusedLine={null}
          diffMode="diff"
          wrapLines={false}
          spotlightEnabled={false}
          hideDebuggerControls={true}
          mobilePane="code"
          selectedLineNumber={null}
          activeFileReviewed={false}
          canToggleFileReviewed={false}
          searchOpen={false}
          searchQuery=""
          searchInputRef={createRef<HTMLInputElement>()}
          inlineAnnotationMap={new Map()}
          risksByLine={new Map()}
          qasByLine={new Map()}
          onJumpToActiveStep={vi.fn()}
          onSetFocusedLine={vi.fn()}
          onSetDiffMode={vi.fn()}
          onToggleWrapLines={vi.fn()}
          onToggleSpotlight={vi.fn()}
          onSelectMobilePane={vi.fn()}
          onSelectLineNumber={vi.fn()}
          onSetSearchOpen={vi.fn()}
          onSetSearchQuery={vi.fn()}
          onPeekRisk={vi.fn()}
          onPeekQa={vi.fn()}
          onAskAboutCode={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(screen.getByTestId('code-viewport-toolbar')).toBeTruthy();
  });

  it('1b. replaces DebuggerControlBar 2nd step-scrubber row with an inline Step X / N popover with keyboard nav, Escape close, and inline re-check reasons', () => {
    const doc = makeRound1Doc();

    function DbgHarness() {
      const [stepIdx, setStepIdx] = useState(0);
      return (
        <ClarityTooltipProvider>
          <DebuggerView
            doc={doc}
            activeTraceId="trace-r1"
            activeStepIndex={stepIdx}
            onSelectTrace={vi.fn()}
            onSelectStep={setStepIdx}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
    }

    render(<DbgHarness />);

    const controlBar = screen.getByTestId('debugger-control-bar');
    // Mobile pane bar is strictly lg:hidden (no xl:hidden 2nd step-scrubber row on 1024px-1279px laptops!)
    const mobilePaneBar = within(controlBar).getByTestId('debugger-mobile-pane-bar');
    expect(mobilePaneBar.className).toContain('lg:hidden');
    expect(mobilePaneBar.className).not.toContain('xl:hidden');
    expect(within(mobilePaneBar).queryByRole('group', { name: /execution steps/i })).toBeNull();

    // Inline Step X / N trigger sits right inside transport controls next to Next Step
    const transportGroup = within(controlBar).getByRole('group', {
      name: /step transport controls/i,
    });
    const pickerTrigger = within(transportGroup).getByTestId('debugger-step-picker-trigger');
    expect(pickerTrigger.textContent).toMatch(/Step\s*1\s*\/\s*3/);
    expect(pickerTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('debugger-step-picker-popover')).toBeNull();

    // Open step-picker popover
    fireEvent.click(pickerTrigger);
    expect(pickerTrigger.getAttribute('aria-expanded')).toBe('true');
    const popover = screen.getByTestId('debugger-step-picker-popover');
    const stepButtons = within(popover).getAllByRole('button');
    expect(stepButtons).toHaveLength(3);
    expect(stepButtons[0].getAttribute('aria-current')).toBe('step');
    // Outdated step displays visible re-check indicator & reason inline inside the step picker
    expect(stepButtons[0].textContent).toContain('Outdated · Needs re-check');
    expect(stepButtons[0].textContent).toContain('Retry loop condition edited in Revision 3.');

    // Keyboard navigation (ArrowDown / End / Home) inside popover
    stepButtons[0].focus();
    fireEvent.keyDown(popover, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(stepButtons[1]);
    fireEvent.keyDown(popover, { key: 'End' });
    expect(document.activeElement).toBe(stepButtons[2]);
    fireEvent.keyDown(popover, { key: 'Home' });
    expect(document.activeElement).toBe(stepButtons[0]);

    // Escape closes popover and returns focus to trigger
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('debugger-step-picker-popover')).toBeNull();
    expect(pickerTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(pickerTrigger);

    // Re-open via ArrowDown and click Step 2 to jump directly
    fireEvent.keyDown(pickerTrigger, { key: 'ArrowDown' });
    const reopenedPopover = screen.getByTestId('debugger-step-picker-popover');
    fireEvent.click(within(reopenedPopover).getByRole('button', { name: /Drain pending items/i }));
    expect(screen.queryByTestId('debugger-step-picker-popover')).toBeNull();
    expect(pickerTrigger.textContent).toMatch(/Step\s*2\s*\/\s*3/);
  });

  it('2. renders Add Note (never Add Q&A) on both left and right hover quick actions in SplitDiffPane', () => {
    const file = makeMultiHunkFile();
    const splitRows = buildSplitRows(file.lines);
    const onOpenInlineQa = vi.fn();

    const { container } = render(
      <SplitDiffPane
        activeFile={file}
        currentStep={null}
        focusedLine={null}
        wrapLines={false}
        isViewingStepFile={false}
        isSpotlightActive={false}
        canScrollRight={false}
        selectedLineNumber={null}
        activeTabbableRowIdx={0}
        activeSearchRowIdx={-1}
        virtualWindow={{ startIdx: 0, endIdx: splitRows.length, topSpacerHeight: 0, bottomSpacerHeight: 0 }}
        renderedSplitRows={splitRows}
        splitHunkRowIndexSet={new Set()}
        searchQuery=""
        searchMatchSet={new Set()}
        inlineAnnotationMap={new Map()}
        risksByLine={new Map()}
        qasByLine={new Map()}
        focusedLineRef={createRef<HTMLElement>()}
        activeLineRef={createRef<HTMLElement>()}
        activeSearchLineRef={createRef<HTMLElement>()}
        onSetRovingRowIdx={vi.fn()}
        onLinePointerDown={vi.fn()}
        onLineClick={vi.fn()}
        onCodeRowKeyDown={vi.fn()}
        onPeekRisk={vi.fn()}
        onPeekQa={vi.fn()}
        onAskAboutCode={vi.fn()}
        onOpenInlineQa={onOpenInlineQa}
      />
    );

    // Hover the removed line (line 4) on the left pane
    const removedButton = container.querySelector<HTMLElement>('[data-removed-row-idx]')!;
    expect(removedButton).not.toBeNull();
    fireEvent.mouseEnter(removedButton.closest('td')!);

    const leftAddNoteBtn = screen.getByRole('button', { name: /Add Note for removed line 4/i });
    expect(leftAddNoteBtn.textContent).toContain('Add Note');
    expect(leftAddNoteBtn.getAttribute('title')).toBe('Add Note anchored to line 4 (removed)');
    expect(screen.queryByRole('button', { name: /Add Q&A/i })).toBeNull();
    expect(container.textContent).not.toContain('Add Q&A');

    fireEvent.click(leftAddNoteBtn);
    expect(onOpenInlineQa).toHaveBeenCalledTimes(1);

    // Hover the added line (line 4) on the right pane
    const rightLineBtn = screen.getByRole('button', { name: /^Line 4:/i });
    fireEvent.mouseEnter(rightLineBtn.closest('td')!);

    const rightAddNoteBtn = screen.getByRole('button', { name: /Add Note for line 4/i });
    expect(rightAddNoteBtn.textContent).toContain('Add Note');
    expect(rightAddNoteBtn.getAttribute('title')).toBe('Add Note anchored to line 4');
    expect(screen.queryByRole('button', { name: /Add Q&A/i })).toBeNull();
    expect(container.textContent).not.toContain('Add Q&A');

    fireEvent.click(rightAddNoteBtn);
    expect(onOpenInlineQa).toHaveBeenCalledTimes(2);
  });

  it('3. hides Optional Answer in DebuggerModals Add Code Note when isAuthorMode={false} and shows it when isAuthorMode={true}', () => {
    const file = makeMultiHunkFile();
    const baseProps = {
      docId: 'doc-r1',
      peekConcept: null,
      peekRisk: null,
      peekQa: null,
      inlineQaDraft: { file, lineNumber: 4, question: '', answer: '' },
      onCloseConcept: vi.fn(),
      onCloseRisk: vi.fn(),
      onCloseQa: vi.fn(),
      onCloseInlineQa: vi.fn(),
      onChangeInlineQa: vi.fn(),
      onSaveInlineQa: vi.fn((e: React.FormEvent) => e.preventDefault()),
      onJumpToConcept: vi.fn(),
      onJumpToQa: vi.fn(),
    };

    const { rerender, unmount } = render(
      <DebuggerModals {...baseProps} isAuthorMode={false} />
    );
    expect(screen.getByLabelText(/question or review note/i)).toBeTruthy();
    expect(screen.queryByLabelText(/optional answer/i)).toBeNull();
    expect(screen.queryByText(/Optional Answer/i)).toBeNull();

    rerender(<DebuggerModals {...baseProps} isAuthorMode={true} />);
    expect(screen.getByLabelText(/optional answer/i)).toBeTruthy();
    unmount();

    // End-to-end wiring check through DiffBrowserView (Reviewer vs Author mode)
    const doc = makeRound1Doc();
    const diffReviewer = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-core-worker"
          isAuthorMode={false}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    fireEvent.click(diffReviewer.getByRole('button', { name: /^Add Note$/i }));
    expect(screen.queryByLabelText(/optional answer/i)).toBeNull();
    diffReviewer.unmount();

    const diffAuthor = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-core-worker"
          isAuthorMode={true}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    fireEvent.click(diffAuthor.getByRole('button', { name: /^Add Note$/i }));
    expect(screen.getByLabelText(/optional answer/i)).toBeTruthy();
  });

  it('4. displays recheckReason visibly inline in InspectorPane, DebuggerModals, and DiffInspectorPane (never hover-only title)', () => {
    const doc = makeRound1Doc();
    const coreFile = doc.files[0];
    const outdatedStep = doc.traces[0].steps[0];
    const outdatedRisk = doc.assumptions![0];
    const outdatedQa = doc.qa[0];

    // 4a. InspectorPane (step + anchored risk + anchored note)
    const insp = render(
      <InspectorPane
        docId={doc.id}
        traces={doc.traces}
        concepts={[]}
        activeTrace={doc.traces[0]}
        currentStep={outdatedStep}
        safeStepIdx={0}
        activeFile={coreFile}
        fileAssumptions={[outdatedRisk]}
        fileQas={[outdatedQa]}
        isAuthorMode={false}
        canUpdateTrace={false}
        showRightRail={true}
        mobilePane="inspector"
        onMarkStepVerified={vi.fn()}
        onEditStep={vi.fn()}
        onAskAboutCode={vi.fn()}
        onJumpToBranch={vi.fn()}
        onFocusLineAndPeekRisk={vi.fn()}
        onFocusLineAndPeekQa={vi.fn()}
        onPeekConcept={vi.fn()}
      />
    );

    // Notes section auto-expands in guided mode when unanswered notes exist; ensure it is open
    const notesToggle = insp.getByRole('button', { name: /Notes/i });
    if (notesToggle.getAttribute('aria-expanded') !== 'true') {
      fireEvent.click(notesToggle);
    }

    expect(insp.getByText('Retry loop condition edited in Revision 3.')).toBeTruthy();
    expect(
      insp.getByText(/Retry constant moved from line 3 to line 4 in Revision 2\./i)
    ).toBeTruthy();
    expect(
      insp.getByText(/Queue drain timeout changed from 150ms to 250ms in Revision 2\./i)
    ).toBeTruthy();
    expect(insp.container.querySelectorAll('[data-recheck-notice="true"]')).toHaveLength(3);
    insp.unmount();

    // 4b. DebuggerModals (Risk Peek & Q&A Peek)
    const modalBase = {
      docId: doc.id,
      peekConcept: null,
      inlineQaDraft: null,
      onCloseConcept: vi.fn(),
      onCloseRisk: vi.fn(),
      onCloseQa: vi.fn(),
      onCloseInlineQa: vi.fn(),
      onChangeInlineQa: vi.fn(),
      onSaveInlineQa: vi.fn(),
      onJumpToConcept: vi.fn(),
      onJumpToQa: vi.fn(),
    };
    const riskModal = render(
      <DebuggerModals {...modalBase} peekRisk={outdatedRisk} peekQa={null} />
    );
    expect(screen.getByText('Outdated · Needs re-check')).toBeTruthy();
    expect(
      screen.getByText('Retry constant moved from line 3 to line 4 in Revision 2.')
    ).toBeTruthy();
    riskModal.unmount();

    const qaModal = render(
      <DebuggerModals {...modalBase} peekRisk={null} peekQa={outdatedQa} />
    );
    expect(screen.getByText('Outdated · Needs re-check')).toBeTruthy();
    expect(
      screen.getByText('Queue drain timeout changed from 150ms to 250ms in Revision 2.')
    ).toBeTruthy();
    qaModal.unmount();

    // 4c. DiffInspectorPane (Risk cards & File Notes cards)
    const diffInsp = render(
      <DiffInspectorPane
        doc={doc}
        activeFile={coreFile}
        activeFileReviewed={false}
        canToggleFileReviewed={false}
        fileCriticalAssumptions={[outdatedRisk]}
        allCriticalAssumptions={[outdatedRisk]}
        fileCriticalBoundaries={[]}
        allCriticalBoundaries={[]}
        fileNotes={[outdatedQa]}
        relatedConcepts={[]}
        selectedLineNumber={null}
        showRightRail={true}
        mobilePane="inspector"
        onAskAboutCode={vi.fn()}
        onSelectCriticalRisk={vi.fn()}
        onSelectBoundary={vi.fn()}
        onSelectNote={vi.fn()}
        onJumpToQa={vi.fn()}
        onAddNoteForActiveFile={vi.fn()}
        onPeekConcept={vi.fn()}
      />
    );
    expect(
      diffInsp.getByText(/Retry constant moved from line 3 to line 4 in Revision 2\./i)
    ).toBeTruthy();
    expect(
      diffInsp.getByText(/Queue drain timeout changed from 150ms to 250ms in Revision 2\./i)
    ).toBeTruthy();
    expect(diffInsp.container.querySelectorAll('[data-recheck-notice="true"]')).toHaveLength(2);
  });

  it('5. uses .cc-meta-tag and human-readable labels in DiffInspectorPane & FileTreePane, and plain English in TraceEditorCoreSections', () => {
    const doc = makeRound1Doc();
    const coreFile = doc.files[0];
    const unansweredQa: QAItem = doc.qa[0];
    const answeredQa: QAItem = doc.qa[1];
    const sampleStep: TraceStep = doc.traces[0].steps[0];
    const sampleRisk: AssumptionItem = doc.assumptions![0];

    // 5a. DiffInspectorPane metadata tags & human-readable labels
    const { container, rerender, unmount } = render(
      <DiffInspectorPane
        doc={doc}
        activeFile={coreFile}
        activeFileReviewed={false}
        canToggleFileReviewed={false}
        fileCriticalAssumptions={[sampleRisk]}
        allCriticalAssumptions={[sampleRisk]}
        fileCriticalBoundaries={[]}
        allCriticalBoundaries={[]}
        fileNotes={[unansweredQa, answeredQa]}
        relatedConcepts={[]}
        selectedLineNumber={null}
        showRightRail={true}
        mobilePane="inspector"
        onAskAboutCode={vi.fn()}
        onSelectCriticalRisk={vi.fn()}
        onSelectBoundary={vi.fn()}
        onSelectNote={vi.fn()}
        onJumpToQa={vi.fn()}
        onAddNoteForActiveFile={vi.fn()}
        onPeekConcept={vi.fn()}
      />
    );

    const coreMetaTag = screen.getByText('Core Logic');
    expect(coreMetaTag.className).toContain('cc-meta-tag');
    const modifiedMetaTag = screen.getByText('Modified');
    expect(modifiedMetaTag.className).toContain('cc-meta-tag');
    const unansweredTag = screen.getByText('Unanswered');
    expect(unansweredTag.className).toContain('cc-meta-tag');
    const answeredTag = screen.getByText('Answered');
    expect(answeredTag.className).toContain('cc-meta-tag');

    // Verify additional file category & status enums map cleanly
    const testDeletedFile: CodeFile = {
      ...coreFile,
      id: 'file-test-del',
      path: 'tests/legacy.test.ts',
      category: 'test',
      status: 'deleted',
    };
    rerender(
      <DiffInspectorPane
        doc={doc}
        activeFile={testDeletedFile}
        activeFileReviewed={false}
        canToggleFileReviewed={false}
        fileCriticalAssumptions={[]}
        allCriticalAssumptions={[]}
        fileCriticalBoundaries={[]}
        allCriticalBoundaries={[]}
        fileNotes={[]}
        relatedConcepts={[]}
        selectedLineNumber={null}
        showRightRail={true}
        mobilePane="inspector"
        onAskAboutCode={vi.fn()}
        onSelectCriticalRisk={vi.fn()}
        onSelectBoundary={vi.fn()}
        onSelectNote={vi.fn()}
        onJumpToQa={vi.fn()}
        onAddNoteForActiveFile={vi.fn()}
        onPeekConcept={vi.fn()}
      />
    );
    expect(screen.getByText('Tests').className).toContain('cc-meta-tag');
    expect(screen.getByText('Deleted').className).toContain('cc-meta-tag');
    expect(container.querySelectorAll('.cc-meta-tag').length).toBeGreaterThanOrEqual(2);
    unmount();

    // 5b. FileTreePane External & module passive call-stack tags use .cc-meta-tag
    const tree = render(
      <ClarityTooltipProvider>
        <FileTreePane
          files={[coreFile]}
          activeFile={coreFile}
          currentStep={sampleStep}
          focusedLine={null}
          showLeftRail={true}
          mobilePane="files"
          onSelectFile={vi.fn()}
          onSelectStackFrame={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    const externalTag = tree.getByText('External');
    const coreModuleTag = tree.getByText('CoreSync');
    const runtimeModuleTag = tree.getByText('Runtime');
    expect(externalTag.className).toContain('cc-meta-tag');
    expect(coreModuleTag.className).toContain('cc-meta-tag');
    expect(runtimeModuleTag.className).toContain('cc-meta-tag');
    tree.unmount();

    // 5c. TraceEditorCoreSections replaces formal-methods "invariant" copy with "key behavior or check"
    render(
      <StepCheckPromptSection
        step={{
          ...sampleStep,
          checkPrompt: { question: '', expectedAnswer: '', kind: 'free-text' },
        }}
        files={[coreFile]}
        onPatchStep={vi.fn()}
      />
    );
    const questionField = screen.getByLabelText(/comprehension check question/i);
    expect(questionField.getAttribute('placeholder')).toContain('key behavior or check');
    expect(questionField.getAttribute('placeholder')).not.toMatch(/invariant/i);
  });
});

describe('Round 2 Fix Packet 1 — Mobile Diff Deduplication, Unified Debugger Toolbar, Popover Blur-Toggle & Gutter Note Parity', () => {
  it('AC-1: hides DiffControlBar filename and FileTriageControls on mobile (< lg) when viewing Notes or Files panes to prevent duplicate controls', () => {
    const doc = makeRound1Doc();

    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-core-worker"
          checkedFileIds={new Set()}
          needsFollowUpFileIds={new Set()}
          onToggleFileReviewed={vi.fn()}
          onToggleNeedsFollowUp={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const unifiedToolbar = screen.getByTestId('code-viewport-toolbar');
    const fileCluster = within(unifiedToolbar).getByTestId('diff-toolbar-file-cluster');
    const mobileTabs = screen.getByRole('tablist', { name: /diff browser panes/i });

    // Default mobilePane === 'code': filename & FileTriageControls are visible on mobile & desktop
    expect(fileCluster.className).toContain('inline-flex');
    expect(fileCluster.className).not.toContain('hidden lg:inline-flex');
    expect(within(fileCluster).getByText('syncWorker.ts')).toBeTruthy();
    expect(within(fileCluster).getByTestId('file-triage-controls')).toBeTruthy();

    // Switching to mobilePane === 'inspector' (Notes): hides DiffControlBar filename & triage on < lg
    fireEvent.click(within(mobileTabs).getByRole('tab', { name: /Notes/i }));
    expect(fileCluster.className).toContain('hidden lg:inline-flex');
    // DiffInspectorPane carries the sole mobile triage controls on < lg
    const inspectorPane = document.getElementById('diff-pane-inspector')!;
    expect(inspectorPane.className).toContain('flex');
    expect(within(inspectorPane).getByRole('button', { name: /Mark Reviewed/i }).className).toContain(
      'lg:hidden'
    );

    // Switching to mobilePane === 'files': hides DiffControlBar filename & triage on < lg
    fireEvent.click(within(mobileTabs).getByRole('tab', { name: /Files/i }));
    expect(fileCluster.className).toContain('hidden lg:inline-flex');

    // Switching back to mobilePane === 'code' (Diff): restores mobile visibility
    fireEvent.click(within(mobileTabs).getByRole('tab', { name: /^Diff$/i }));
    expect(fileCluster.className).toContain('inline-flex');
    expect(fileCluster.className).not.toContain('hidden lg:inline-flex');
  });

  it('AC-2: consolidates DebuggerView desktop chrome into 1 unified toolbar (data-unified-debugger-toolbar) with direct access to all controls and no nested CodeViewport top bar', () => {
    const doc = makeRound1Doc();
    const onOpenInDiff = vi.fn();
    const onGenerateTraces = vi.fn();
    const onUpdateTrace = vi.fn();

    function UnifiedDbgHarness() {
      const [stepIdx, setStepIdx] = useState(0);
      return (
        <ClarityTooltipProvider>
          <DebuggerView
            doc={doc}
            activeTraceId="trace-r1"
            activeStepIndex={stepIdx}
            isAuthorMode={true}
            onSelectTrace={vi.fn()}
            onSelectStep={setStepIdx}
            onOpenInDiff={onOpenInDiff}
            onGenerateTraces={onGenerateTraces}
            onUpdateTrace={onUpdateTrace}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
    }

    const { unmount } = render(<UnifiedDbgHarness />);

    // Strictly ONE code-viewport-toolbar exists and it is unified inside DebuggerControlBar
    const toolbars = screen.getAllByTestId('code-viewport-toolbar');
    expect(toolbars).toHaveLength(1);
    const unifiedToolbar = toolbars[0];
    expect(unifiedToolbar.getAttribute('data-unified-debugger-toolbar')).toBe('true');
    expect(unifiedToolbar.className).toContain('lg:flex-nowrap');

    // Center CodeViewport pane has ZERO nested top bar
    const codePane = document.getElementById('debugger-pane-code')!;
    expect(within(codePane).queryByTestId('code-viewport-toolbar')).toBeNull();

    // Every existing debugger + viewport button is directly accessible inside the single unified toolbar
    expect(within(unifiedToolbar).getByRole('button', { name: /restart trace/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /step back/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /start auto-play/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /next step/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByTestId('debugger-step-picker-trigger')).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /^Predict$/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /^View Diff$/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /AI Traces/i })).toBeTruthy();
    expect(
      within(unifiedToolbar).getByRole('button', { name: /edit current trace step/i })
    ).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /find in file/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /^Wrap$/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /^Focus Lines$/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /^Full$/i })).toBeTruthy();
    expect(within(unifiedToolbar).getByRole('button', { name: /^Diff$/i })).toBeTruthy();

    // Interactive checks directly on the unified Debugger toolbar
    const focusLinesBtn = within(unifiedToolbar).getByRole('button', { name: /^Focus Lines$/i });
    expect(focusLinesBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(focusLinesBtn);
    expect(focusLinesBtn.getAttribute('aria-pressed')).toBe('false');

    const wrapBtn = within(unifiedToolbar).getByRole('button', { name: /^Wrap$/i });
    const initialWrap = wrapBtn.getAttribute('aria-pressed');
    fireEvent.click(wrapBtn);
    expect(wrapBtn.getAttribute('aria-pressed')).not.toBe(initialWrap);

    fireEvent.click(within(unifiedToolbar).getByRole('button', { name: /find in file/i }));
    expect(within(codePane).getByRole('search', { name: /find in current file/i })).toBeTruthy();

    // Navigating to an off-step file surfaces the Active step jump button in the unified bar
    const filesPane = document.getElementById('debugger-pane-files')!;
    fireEvent.click(within(filesPane).getByRole('button', { name: /syncEntry\.ts/i }));
    const activeStepBtn = within(unifiedToolbar).getByRole('button', { name: /^Active step$/i });
    expect(activeStepBtn).toBeTruthy();
    fireEvent.click(activeStepBtn);
    expect(within(unifiedToolbar).queryByRole('button', { name: /^Active step$/i })).toBeNull();

    // Mobile tab switch to Inspector hides the mobile viewport tools & file label on < lg
    const mobileTabs = screen.getByRole('tablist', { name: /debugger panes/i });
    fireEvent.click(within(mobileTabs).getByRole('tab', { name: /Inspector/i }));
    expect(
      within(unifiedToolbar).getByTestId('debugger-toolbar-file-label').className
    ).toContain('hidden lg:block');

    unmount();

    // Standalone CodeViewport (default toolbarMode) still renders its own top bar
    const file = makeMultiHunkFile();
    render(
      <ClarityTooltipProvider>
        <CodeViewport
          activeFile={file}
          activeTraceId="trace-r1"
          currentStep={doc.traces[0].steps[0]}
          safeStepIdx={0}
          manualFileId={null}
          focusedLine={null}
          diffMode="full"
          wrapLines={false}
          spotlightEnabled={true}
          mobilePane="code"
          selectedLineNumber={null}
          activeFileReviewed={false}
          canToggleFileReviewed={false}
          searchOpen={false}
          searchQuery=""
          searchInputRef={createRef<HTMLInputElement>()}
          inlineAnnotationMap={new Map()}
          risksByLine={new Map()}
          qasByLine={new Map()}
          onJumpToActiveStep={vi.fn()}
          onSetFocusedLine={vi.fn()}
          onSetDiffMode={vi.fn()}
          onToggleWrapLines={vi.fn()}
          onToggleSpotlight={vi.fn()}
          onSelectMobilePane={vi.fn()}
          onSelectLineNumber={vi.fn()}
          onSetSearchOpen={vi.fn()}
          onSetSearchQuery={vi.fn()}
          onPeekRisk={vi.fn()}
          onPeekQa={vi.fn()}
          onAskAboutCode={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(screen.getByTestId('code-viewport-toolbar')).toBeTruthy();
  });

  it('AC-3: cleanly toggles debugger-step-picker-popover and hunk-jump-popover CLOSED when blurring from an item to the trigger and clicking the trigger', () => {
    const doc = makeRound1Doc();

    // 1. DebuggerControlBar step-picker popover blur -> click toggle-close
    const dbg = render(
      <ClarityTooltipProvider>
        <DebuggerView
          doc={doc}
          activeTraceId="trace-r1"
          activeStepIndex={0}
          onSelectTrace={vi.fn()}
          onSelectStep={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const stepTrigger = dbg.getByTestId('debugger-step-picker-trigger');
    fireEvent.click(stepTrigger);
    expect(stepTrigger.getAttribute('aria-expanded')).toBe('true');

    const stepPopover = dbg.getByTestId('debugger-step-picker-popover');
    const firstStepItem = within(stepPopover).getAllByRole('button')[0];
    firstStepItem.focus();

    // Browser fires blur (relatedTarget = trigger) BEFORE click on trigger
    fireEvent.blur(stepPopover, { relatedTarget: stepTrigger });
    expect(dbg.queryByTestId('debugger-step-picker-popover')).not.toBeNull();
    fireEvent.click(stepTrigger);
    expect(dbg.queryByTestId('debugger-step-picker-popover')).toBeNull();
    expect(stepTrigger.getAttribute('aria-expanded')).toBe('false');

    // Re-open and verify blurring OUTSIDE the container still closes the popover
    fireEvent.click(stepTrigger);
    const reopenedStepPopover = dbg.getByTestId('debugger-step-picker-popover');
    const outsideDbgBtn = dbg.getByRole('button', { name: /^Predict$/i });
    fireEvent.blur(reopenedStepPopover, { relatedTarget: outsideDbgBtn });
    expect(dbg.queryByTestId('debugger-step-picker-popover')).toBeNull();
    dbg.unmount();

    // 2. CodeViewportToolbar hunk-jump-popover blur -> click toggle-close
    const diff = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-core-worker"
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const hunkTrigger = diff.container.querySelector(
      '[data-hunk-counter="true"]'
    ) as HTMLButtonElement;
    expect(hunkTrigger).toBeTruthy();
    fireEvent.click(hunkTrigger);
    expect(hunkTrigger.getAttribute('aria-expanded')).toBe('true');

    const hunkPopover = diff.getByTestId('hunk-jump-popover');
    const firstHunkItem = within(hunkPopover).getAllByRole('button')[0];
    firstHunkItem.focus();

    // Browser fires blur (relatedTarget = hunkTrigger) BEFORE click on hunkTrigger
    fireEvent.blur(hunkPopover, { relatedTarget: hunkTrigger });
    expect(diff.queryByTestId('hunk-jump-popover')).not.toBeNull();
    fireEvent.click(hunkTrigger);
    expect(diff.queryByTestId('hunk-jump-popover')).toBeNull();
    expect(hunkTrigger.getAttribute('aria-expanded')).toBe('false');

    // Re-open and verify blurring OUTSIDE the container still closes the popover
    fireEvent.click(hunkTrigger);
    const reopenedHunkPopover = diff.getByTestId('hunk-jump-popover');
    const outsideDiffBtn = diff.getByRole('button', { name: /find in file/i });
    fireEvent.blur(reopenedHunkPopover, { relatedTarget: outsideDiffBtn });
    expect(diff.queryByTestId('hunk-jump-popover')).toBeNull();
  });

  it('AC-4: renders Note (not Q&A) on anchored code-note pills in LineMetaBadges matching Add Note beside it', () => {
    const doc = makeRound1Doc();
    const coreFile = doc.files[0];
    const targetLine = coreFile.lines.find((l) => l.lineNumber === 4 && l.change === 'added')!;
    const answeredNote = doc.qa[1];
    const recheckNote = doc.qa[0];
    const onPeekQa = vi.fn();

    const { container } = render(
      <LineMetaBadges
        file={coreFile}
        line={targetLine}
        qas={[answeredNote, recheckNote]}
        isSelectedLine={true}
        variant="unified"
        onPeekRisk={vi.fn()}
        onPeekQa={onPeekQa}
        onAskAboutCode={vi.fn()}
        onOpenInlineQa={vi.fn()}
      />
    );

    const noteBtn = screen.getByRole('button', {
      name: `Note: ${answeredNote.question}`,
    });
    expect(noteBtn.textContent).toBe('Note');
    expect(noteBtn.getAttribute('title')).toBe(`Note: ${answeredNote.question}`);

    const recheckNoteBtn = screen.getByRole('button', {
      name: `Note: ${recheckNote.question}`,
    });
    expect(recheckNoteBtn.textContent).toContain('Note');
    expect(recheckNoteBtn.textContent).toContain('Re-check');
    expect(recheckNoteBtn.getAttribute('title')).toContain(`Note: ${recheckNote.question}`);
    expect(recheckNoteBtn.getAttribute('title')).toContain(
      'Queue drain timeout changed from 150ms to 250ms in Revision 2.'
    );

    // Zero legacy "Q&A" gutter pill text; pairs cleanly with "Add Note"
    expect(container.textContent).not.toContain('Q&A');
    expect(screen.getByRole('button', { name: /^Add Note$/i })).toBeTruthy();

    fireEvent.click(noteBtn);
    expect(onPeekQa).toHaveBeenCalledWith(answeredNote.id);
  });
});
