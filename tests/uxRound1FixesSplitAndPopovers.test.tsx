// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile, CodeLine } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { DebuggerView } from '@/components/DebuggerView';
import { SplitDiffPane } from '@/components/debugger/SplitDiffPane';
import {
  computeActiveTabbableRowIdx,
  computeInteractiveRowIndices,
} from '@/components/debugger/codeViewportHelpers';
import { buildSplitRows } from '@/components/debugger/types';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

function makeMixedPureDeletionFile(id = 'file-mixed-del'): CodeFile {
  const lines: CodeLine[] = [
    { lineNumber: 1, oldLineNumber: 1, text: 'export function cleanupSession(id: string) {', change: 'context' },
    { lineNumber: 2, oldLineNumber: 2, text: '  const token = getOldToken(id);', change: 'removed' },
    { lineNumber: 2, oldLineNumber: 3, text: '  legacyAuditLog(id);', change: 'removed' },
    { lineNumber: 2, oldLineNumber: 4, text: '  clearDeprecatedCache(id);', change: 'removed' },
    { lineNumber: 2, text: '  const token = getFreshToken(id);', change: 'added' },
    { lineNumber: 3, oldLineNumber: 5, text: '  return revoke(token);', change: 'context' },
    { lineNumber: 4, text: '  // revocation complete', change: 'added' },
    { lineNumber: 5, oldLineNumber: 6, text: '}', change: 'context' },
  ];

  return {
    id,
    path: 'src/auth/cleanupSession.ts',
    language: 'typescript',
    category: 'core',
    status: 'modified',
    summary: 'Removes deprecated audit/cache calls and switches to getFreshToken.',
    additions: 2,
    deletions: 3,
    lines,
  };
}

function makeTestDoc(file: CodeFile): ClarityDocument {
  return {
    ...SAMPLE_UNREAL_CL,
    id: 'doc-round1-split-popovers',
    files: [file],
    assumptions: [],
    qa: [],
    changeMap: undefined,
    traces: [
      {
        id: 'trace-cleanup',
        title: 'Session Cleanup',
        badge: 'Happy Path',
        description: 'Traces token revocation after removing legacy cache hooks.',
        steps: [
          {
            id: 'step-1',
            phase: 'Fetch',
            title: 'Fetch fresh token',
            fileId: file.id,
            startLine: 2,
            endLine: 2,
            narrative: 'Loads the active session token.',
            whyThisMatters: 'Avoids stale token revocation.',
            watches: [{ name: 'token', value: '"tok_123"', changed: true }],
            callStack: [
              { fn: 'cleanupSession', fileId: file.id, fileName: 'cleanupSession.ts', line: 2 },
            ],
          },
          {
            id: 'step-2',
            phase: 'Revoke',
            title: 'Revoke token',
            fileId: file.id,
            startLine: 3,
            endLine: 3,
            narrative: 'Revokes the fetched token.',
            whyThisMatters: 'Invalidates session immediately.',
            watches: [],
            callStack: [
              { fn: 'cleanupSession', fileId: file.id, fileName: 'cleanupSession.ts', line: 3 },
            ],
          },
        ],
      },
    ],
  };
}

describe('Round 1 Fix B — Split Diff Pure-Deletion Keyboard Nav, Focus Quick Actions & dvh Popovers', () => {
  it('AC-1: includes pure-deletion rows in Split interactive roving navigation, moves focus via ArrowDown/ArrowUp/Home/End, and selects removed lines with Enter/Space', () => {
    const file = makeMixedPureDeletionFile();
    const splitRows = buildSplitRows(file.lines);

    // Row layout:
    // 0: context L1 | context L1
    // 1: removed old L2 | added new L2  (paired)
    // 2: removed old L3 | null          (pure deletion)
    // 3: removed old L4 | null          (pure deletion)
    // 4: context old L5 | context new L3
    // 5: null           | added new L4  (pure addition)
    // 6: context old L6 | context new L5
    expect(splitRows).toHaveLength(7);
    expect(splitRows[2].right).toBeNull();
    expect(splitRows[2].left?.change).toBe('removed');
    expect(splitRows[3].right).toBeNull();
    expect(splitRows[3].left?.change).toBe('removed');

    const interactive = computeInteractiveRowIndices('split', splitRows, []);
    expect(interactive).toEqual([0, 1, 2, 3, 4, 5, 6]);

    // computeActiveTabbableRowIdx accepts pure-deletion rovingRowIdx in split mode
    expect(
      computeActiveTabbableRowIdx({
        interactiveRowIndices: interactive,
        windowStartIdx: 0,
        windowEndIdx: splitRows.length,
        rovingRowIdx: 2,
        diffMode: 'split',
        splitRows,
        visibleLines: [],
        selectedLineNumber: null,
        isViewingStepFile: false,
        currentStep: null,
      })
    ).toBe(2);

    const onAskAboutCode = vi.fn();
    const onAddQaAtLine = vi.fn();

    const { container } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={makeTestDoc(file)}
          activeFileId={file.id}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={onAskAboutCode}
          onAddQaAtLine={onAddQaAtLine}
        />
      </ClarityTooltipProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /^Split$/i }));

    const row0Right = screen.getByRole('button', { name: /^Line 1:/i });
    const row1Right = screen.getByRole('button', { name: /^Line 2:/i });
    const row2PureDel = container.querySelector<HTMLElement>('[data-removed-row-idx="2"]')!;
    const row3PureDel = container.querySelector<HTMLElement>('[data-removed-row-idx="3"]')!;
    const row4Right = screen.getByRole('button', { name: /^Line 3:/i });
    const row6Right = screen.getByRole('button', { name: /^Line 5:/i });

    expect(row2PureDel).not.toBeNull();
    expect(row3PureDel).not.toBeNull();
    expect(row2PureDel.getAttribute('data-code-row-idx')).toBe('2');
    expect(row3PureDel.getAttribute('data-code-row-idx')).toBe('3');

    // Start on Row 0 (context line 1)
    row0Right.focus();
    expect(document.activeElement).toBe(row0Right);

    // ArrowDown -> lands on paired Row 1 RIGHT cell (not left)
    fireEvent.keyDown(row0Right, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row1Right);

    // ArrowDown -> lands on pure-deletion Row 2 LEFT cell and updates roving tabIndex to 0
    fireEvent.keyDown(row1Right, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row2PureDel);
    expect(row2PureDel.getAttribute('tabindex')).toBe('0');
    expect(row1Right.getAttribute('tabindex')).toBe('-1');

    // ArrowDown -> lands on pure-deletion Row 3 LEFT cell
    fireEvent.keyDown(row2PureDel, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row3PureDel);
    expect(row3PureDel.getAttribute('tabindex')).toBe('0');
    expect(row2PureDel.getAttribute('tabindex')).toBe('-1');

    // ArrowDown -> seamlessly resumes onto Row 4 RIGHT context cell
    fireEvent.keyDown(row3PureDel, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row4Right);
    expect(row4Right.getAttribute('tabindex')).toBe('0');
    expect(row3PureDel.getAttribute('tabindex')).toBe('-1');

    // ArrowUp -> steps cleanly back onto pure-deletion Row 3 LEFT cell
    fireEvent.keyDown(row4Right, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(row3PureDel);
    expect(row3PureDel.getAttribute('tabindex')).toBe('0');

    // Pressing Enter on pure-deletion Row 3 selects it and exposes Ask AI / Add Note inspection actions
    fireEvent.keyDown(row3PureDel, { key: 'Enter' });
    expect(row3PureDel.getAttribute('aria-pressed')).toBe('true');

    const askAiBtn = screen.getByRole('button', {
      name: /ask ai: why was removed line 4 deleted\?/i,
    });
    const addNoteBtn = screen.getByRole('button', {
      name: /add note for removed line 4/i,
    });
    expect(askAiBtn).toBeTruthy();
    expect(addNoteBtn).toBeTruthy();
    expect(askAiBtn.tabIndex).not.toBe(-1);
    expect(addNoteBtn.tabIndex).not.toBe(-1);

    fireEvent.click(askAiBtn);
    expect(onAskAboutCode).toHaveBeenCalledTimes(1);
    expect(onAskAboutCode.mock.calls[0][0]).toContain('clearDeprecatedCache');

    // Escape clears selection
    fireEvent.keyDown(row3PureDel, { key: 'Escape' });
    expect(row3PureDel.getAttribute('aria-pressed')).toBe('false');

    // Space also toggles selection on pure-deletion row
    fireEvent.keyDown(row3PureDel, { key: ' ' });
    expect(row3PureDel.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(row3PureDel, { key: ' ' });
    expect(row3PureDel.getAttribute('aria-pressed')).toBe('false');

    // End / Home jump to last and first interactive rows from a pure-deletion row
    fireEvent.keyDown(row3PureDel, { key: 'End' });
    expect(document.activeElement).toBe(row6Right);
    fireEvent.keyDown(row6Right, { key: 'Home' });
    expect(document.activeElement).toBe(row0Right);
  });

  it('AC-2: makes focus-revealed Ask AI / Add Note quick actions on active Split removed rows keyboard-tabbable while keeping inactive rows out of Tab order', () => {
    const file = makeMixedPureDeletionFile();
    const onAskAboutCode = vi.fn();

    const { container } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={makeTestDoc(file)}
          activeFileId={file.id}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={onAskAboutCode}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /^Split$/i }));

    const row0Right = screen.getByRole('button', { name: /^Line 1:/i });
    const row1Right = screen.getByRole('button', { name: /^Line 2:/i });
    const row1PairedRemoved = container.querySelector<HTMLElement>('[data-removed-row-idx="1"]')!;
    const row2PureDel = container.querySelector<HTMLElement>('[data-removed-row-idx="2"]')!;
    const row3PureDel = container.querySelector<HTMLElement>('[data-removed-row-idx="3"]')!;

    // Initially, only one row has tabIndex=0 and zero removed quick actions pollute Tab order
    const leftPane = container.querySelector<HTMLElement>('[data-split-pane="left"]')!;
    expect(leftPane.querySelectorAll('button')).toHaveLength(0);
    expect(
      Array.from(container.querySelectorAll<HTMLElement>('[data-code-row-idx], [data-removed-row-idx]')).filter(
        (el) => el.getAttribute('tabindex') === '0'
      )
    ).toHaveLength(1);

    // Hovering an INACTIVE removed row (Row 3 while Row 0 is active) shows hover buttons with tabIndex=-1
    row0Right.focus();
    fireEvent.mouseEnter(row3PureDel.closest('td')!);
    const hoveredAskAi = screen.getByRole('button', {
      name: /ask ai: why was removed line 4 deleted\?/i,
    });
    const hoveredAddNote = screen.getByRole('button', {
      name: /add note for removed line 4/i,
    });
    expect(hoveredAskAi.tabIndex).toBe(-1);
    expect(hoveredAddNote.tabIndex).toBe(-1);
    fireEvent.mouseLeave(row3PureDel.closest('td')!);

    // Focusing pure-deletion Row 2 via keyboard roving (ArrowDown x2) reveals Ask AI & Add Note buttons
    // that are directly keyboard-tabbable without pressing Enter first
    fireEvent.keyDown(row0Right, { key: 'ArrowDown' });
    fireEvent.keyDown(row1Right, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row2PureDel);
    const focusedAskAi = screen.getByRole('button', {
      name: /ask ai: why was removed line 3 deleted\?/i,
    });
    const focusedAddNote = screen.getByRole('button', {
      name: /add note for removed line 3/i,
    });
    expect(focusedAskAi.tabIndex).toBe(0);
    expect(focusedAskAi.getAttribute('tabindex')).not.toBe('-1');
    expect(focusedAddNote.tabIndex).toBe(0);
    expect(focusedAddNote.getAttribute('tabindex')).not.toBe('-1');

    // Non-active removed rows (Row 1 and Row 3) still do not mount quick-action buttons
    expect(screen.queryByRole('button', { name: /ask ai: why was removed line 2 deleted\?/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /ask ai: why was removed line 4 deleted\?/i })).toBeNull();

    // Moving focus from the removed line into its Ask AI button keeps the quick actions mounted and actionable
    fireEvent.blur(row2PureDel, { relatedTarget: focusedAskAi });
    fireEvent.focus(focusedAskAi);
    focusedAskAi.focus();
    expect(document.activeElement).toBe(focusedAskAi);
    fireEvent.click(focusedAskAi);
    expect(onAskAboutCode).toHaveBeenCalledTimes(1);
    expect(onAskAboutCode.mock.calls[0][0]).toContain('legacyAuditLog');

    // Also works when navigating via ArrowLeft from a paired right cell onto the paired left removed cell
    fireEvent.focus(row1Right);
    row1Right.focus();
    fireEvent.keyDown(row1Right, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(row1PairedRemoved);
    const pairedAskAi = screen.getByRole('button', {
      name: /ask ai: why was removed line 2 deleted\?/i,
    });
    const pairedAddNote = screen.getByRole('button', {
      name: /add note for removed line 2/i,
    });
    expect(pairedAskAi.tabIndex).toBe(0);
    expect(pairedAddNote.tabIndex).toBe(0);
  });

  it('AC-3: uses dvh (not vh) max-height classes on CodeViewportToolbar hunk popover and DebuggerControlBar step-picker popover', () => {
    const file = makeMixedPureDeletionFile();
    const doc = makeTestDoc(file);

    render(
      <ClarityTooltipProvider>
        <DebuggerView
          doc={doc}
          activeTraceId="trace-cleanup"
          activeStepIndex={0}
          checkedFileIds={new Set()}
          onToggleFileReviewed={vi.fn()}
          onSelectTrace={vi.fn()}
          onSelectStep={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const controlBar = screen.getByTestId('debugger-control-bar');

    // 1. CodeViewportToolbar / ViewportToolsCluster Hunks & Symbols popover uses dvh
    const hunkCounter = controlBar.querySelector<HTMLButtonElement>('[data-hunk-counter="true"]')!;
    expect(hunkCounter).not.toBeNull();
    fireEvent.click(hunkCounter);
    const hunkPopover = screen.getByTestId('hunk-jump-popover');
    expect(hunkPopover.className).toContain('max-h-[min(60dvh,22rem)]');
    expect(hunkPopover.className).not.toMatch(/(?<!d)vh/);

    // 2. DebuggerControlBar Execution Steps picker popover uses dvh
    const stepPickerTrigger = within(controlBar).getByTestId('debugger-step-picker-trigger');
    fireEvent.click(stepPickerTrigger);
    const stepPickerPopover = screen.getByTestId('debugger-step-picker-popover');
    expect(stepPickerPopover.className).toContain('max-h-[min(60dvh,24rem)]');
    expect(stepPickerPopover.className).not.toMatch(/(?<!d)vh/);
  });

  it('AC-1b: pressing Enter on a removed Split row while a right-side line is selected and Pinpoint is resolved clears selection via onClearSelectedLine without re-invoking onCodeRowKeyDown', () => {
    const file = makeMixedPureDeletionFile();
    const splitRows = buildSplitRows(file.lines);
    const onClearSelectedLine = vi.fn();
    const onCodeRowKeyDown = vi.fn();

    const { container } = render(
      <SplitDiffPane
        activeFile={file}
        currentStep={null}
        focusedLine={null}
        wrapLines={true}
        isViewingStepFile={false}
        isSpotlightActive={false}
        pinpointChallenge={{
          prompt: 'Find the token line',
          targetFileId: file.id,
          targetLines: [2],
          status: 'correct',
          pickedLine: 2,
          attempts: 1,
          explanation: 'Line 2 fetches the fresh token.',
        }}
        canScrollRight={false}
        selectedLineNumber={2}
        activeTabbableRowIdx={2}
        activeSearchRowIdx={-1}
        virtualWindow={{
          startIdx: 0,
          endIdx: splitRows.length,
          topSpacerHeight: 0,
          bottomSpacerHeight: 0,
        }}
        renderedSplitRows={splitRows}
        splitHunkRowIndexSet={new Set()}
        searchMatchSet={new Set()}
        inlineAnnotationMap={new Map()}
        risksByLine={new Map()}
        qasByLine={new Map()}
        focusedLineRef={{ current: null }}
        activeLineRef={{ current: null }}
        activeSearchLineRef={{ current: null }}
        onSetRovingRowIdx={vi.fn()}
        onClearSelectedLine={onClearSelectedLine}
        onLinePointerDown={vi.fn()}
        onLineClick={vi.fn()}
        onCodeRowKeyDown={onCodeRowKeyDown}
        onPeekRisk={vi.fn()}
        onPeekQa={vi.fn()}
        onAskAboutCode={vi.fn()}
        onOpenInlineQa={vi.fn()}
      />
    );

    const pureDelRow = container.querySelector<HTMLElement>('[data-removed-row-idx="2"]')!;
    expect(pureDelRow).not.toBeNull();
    fireEvent.keyDown(pureDelRow, { key: 'Enter' });

    expect(onClearSelectedLine).toHaveBeenCalledTimes(1);
    expect(onCodeRowKeyDown).not.toHaveBeenCalled();
  });
});
