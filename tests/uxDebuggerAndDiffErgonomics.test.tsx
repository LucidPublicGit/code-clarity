// @vitest-environment happy-dom
import { createRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AssumptionItem, ClarityDocument, CodeFile, CodeLine, QAItem } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { DebuggerView } from '@/components/DebuggerView';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { InspectorPane } from '@/components/debugger/InspectorPane';
import { SplitDiffPane } from '@/components/debugger/SplitDiffPane';
import {
  computeFoldedSplitRows,
  computeInteractiveRowIndices,
} from '@/components/debugger/codeViewportHelpers';
import { buildSplitRows } from '@/components/debugger/types';
import { saveReadingDepth } from '@/lib/readingDepth';

afterEach(() => {
  cleanup();
  localStorage.clear();
  saveReadingDepth('guided');
  vi.restoreAllMocks();
});

function makeMultiHunkRichFile(id = 'file-rich'): CodeFile {
  const lines: CodeLine[] = [];
  for (let i = 1; i <= 34; i++) {
    if (i === 1) {
      lines.push({
        lineNumber: 1,
        oldLineNumber: 1,
        text: 'export function computeBudget(limit: number) {',
        change: 'context',
      });
    } else if (i === 4) {
      lines.push({
        lineNumber: 4,
        oldLineNumber: 4,
        text: '  const cap = limit * 1;',
        change: 'removed',
      });
      lines.push({
        lineNumber: 4,
        text: '  const cap = limit * 2;',
        change: 'added',
      });
    } else if (i === 14) {
      lines.push({
        lineNumber: 14,
        oldLineNumber: 14,
        text: '  const hiddenContextSymbol = "SECRET_UNCHANGED_MARKER";',
        change: 'context',
      });
    } else if (i === 20) {
      lines.push({
        lineNumber: 20,
        oldLineNumber: 20,
        text: 'export function flushMetrics(channel: string) {',
        change: 'context',
      });
    } else if (i === 26) {
      lines.push({
        lineNumber: 26,
        oldLineNumber: 26,
        text: '  const retries = 1;',
        change: 'removed',
      });
      lines.push({
        lineNumber: 26,
        text: '  const retries = 3;',
        change: 'added',
      });
      lines.push({
        lineNumber: 27,
        text: '  emitMetric(channel, retries);',
        change: 'added',
      });
    } else if (i === 27) {
      // already emitted above
    } else {
      lines.push({
        lineNumber: i,
        oldLineNumber: i,
        text: `  // unchanged line ${i}`,
        change: 'context',
      });
    }
  }
  return {
    id,
    path: 'src/core/budgetEngine.ts',
    language: 'typescript',
    category: 'core',
    status: 'modified',
    summary: 'Doubles budget cap and raises metric retry count.',
    additions: 3,
    deletions: 2,
    lines,
  };
}

function makeSecondaryFile(id = 'file-secondary'): CodeFile {
  return {
    id,
    path: 'src/routes/budgetRoute.ts',
    language: 'typescript',
    category: 'wiring',
    status: 'modified',
    summary: 'Wires budgetEngine into HTTP route.',
    additions: 1,
    deletions: 1,
    lines: [
      { lineNumber: 1, oldLineNumber: 1, text: 'export function handleBudget() {', change: 'context' },
      { lineNumber: 2, oldLineNumber: 2, text: '  return oldBudget();', change: 'removed' },
      { lineNumber: 2, text: '  return computeBudget(10);', change: 'added' },
      { lineNumber: 3, oldLineNumber: 3, text: '}', change: 'context' },
    ],
  };
}

function makeTestDoc(): ClarityDocument {
  const richFile = makeMultiHunkRichFile();
  const secondaryFile = makeSecondaryFile();

  const assumptions: AssumptionItem[] = [
    {
      id: 'risk-unverified',
      statement: 'Doubled cap stays within downstream quota.',
      category: 'state',
      severity: 'high',
      status: 'unverified',
      ifViolated: 'Quota exceeded.',
      guardOrMitigation: 'Verify quota clamp.',
      anchor: {
        fileId: richFile.id,
        filePath: richFile.path,
        startLine: 4,
        label: 'budgetEngine.ts:4',
      },
    },
    {
      id: 'risk-flagged',
      statement: 'Retry storm guarded by jitter.',
      category: 'concurrency',
      severity: 'high',
      status: 'flagged',
      ifViolated: 'Thundering herd.',
      guardOrMitigation: 'Add exponential jitter.',
      anchor: {
        fileId: richFile.id,
        filePath: richFile.path,
        startLine: 26,
        label: 'budgetEngine.ts:26',
      },
    },
  ];

  const qa: QAItem[] = [
    {
      id: 'qa-unanswered',
      question: 'Should emitMetric run asynchronously?',
      askedBy: 'Reviewer',
      role: 'reviewer',
      status: 'unanswered',
      tags: ['code-anchored'],
      createdAt: '2026-01-01T00:00:00Z',
      anchor: {
        fileId: richFile.id,
        filePath: richFile.path,
        startLine: 27,
        label: 'budgetEngine.ts:27',
      },
    },
  ];

  return {
    ...SAMPLE_UNREAL_CL,
    id: 'doc-ergonomics-test',
    files: [richFile, secondaryFile],
    assumptions,
    qa,
    changeMap: undefined,
    traces: [
      {
        id: 'trace-budget',
        title: 'Budget Flow',
        badge: 'Happy Path',
        description: 'Walks through cap computation and metric flush.',
        steps: [
          {
            id: 'step-1',
            phase: 'Compute',
            title: 'Compute budget cap',
            fileId: richFile.id,
            startLine: 4,
            endLine: 4,
            narrative: 'Computes the doubled cap.',
            whyThisMatters: 'Prevents early throttling.',
            watches: [{ name: 'cap', value: '20', previousValue: '10', changed: true }],
            callStack: [
              { fn: 'computeBudget', fileId: richFile.id, fileName: 'budgetEngine.ts', line: 4 },
            ],
          },
        ],
      },
    ],
  };
}

describe('Improvement #4 — Debugger Parity, Search Hidden-Context Recovery, Removed-Line Keyboard Nav & Split Hunk Alignment', () => {
  it('AC-1: Debugger renders File Reviewed toggle, visible hunk navigation + symbol popover, file risk/note badges, View Diff line continuity, and inline risk triage + unanswered Q&A auto-expand in InspectorPane', () => {
    const doc = makeTestDoc();
    const onOpenInDiff = vi.fn();
    const onUpdateRiskStatus = vi.fn();

    function DebuggerHarness() {
      const [checked, setChecked] = useState<Set<string>>(() => new Set());
      const toggleReviewed = (fileId: string) => {
        setChecked((prev) => {
          const next = new Set(prev);
          if (next.has(fileId)) next.delete(fileId);
          else next.add(fileId);
          return next;
        });
      };

      return (
        <ClarityTooltipProvider>
          <DebuggerView
            doc={doc}
            activeTraceId="trace-budget"
            activeStepIndex={0}
            checkedFileIds={checked}
            onToggleFileReviewed={toggleReviewed}
            onUpdateRiskStatus={onUpdateRiskStatus}
            onOpenInDiff={onOpenInDiff}
            onSelectTrace={vi.fn()}
            onSelectStep={vi.fn()}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
    }

    const { container } = render(<DebuggerHarness />);

    // 1. Working File Reviewed toggle right inside DebuggerControlBar
    const controlBar = screen.getByTestId('debugger-control-bar');
    const triageControls = within(controlBar).getByTestId('file-triage-controls');
    const markReviewedBtn = within(triageControls).getByRole('button', { name: /mark reviewed/i });
    expect(markReviewedBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(markReviewedBtn);
    const reviewedBtn = within(triageControls).getByRole('button', { name: /^reviewed$/i });
    expect(reviewedBtn.getAttribute('aria-pressed')).toBe('true');

    // 2. Visible hunk navigation controls + symbol-jump popover in Debugger toolbar
    expect(within(controlBar).getByRole('button', { name: /previous diff hunk/i })).toBeTruthy();
    expect(within(controlBar).getByRole('button', { name: /next diff hunk/i })).toBeTruthy();
    const hunkCounter = controlBar.querySelector('[data-hunk-counter="true"]') as HTMLButtonElement;
    expect(hunkCounter).not.toBeNull();
    fireEvent.click(hunkCounter);
    const hunkPopover = screen.getByTestId('hunk-jump-popover');
    expect(within(hunkPopover).getByRole('button', { name: /computeBudget/i })).toBeTruthy();
    expect(within(hunkPopover).getByRole('button', { name: /flushMetrics/i })).toBeTruthy();
    fireEvent.click(within(hunkPopover).getByRole('button', { name: /flushMetrics/i }));

    // 3. FileTreePane surfaces compact risk and note count badges
    const filesPane = document.getElementById('debugger-pane-files')!;
    const richFileBtn = within(filesPane).getByTitle('src/core/budgetEngine.ts');
    expect(richFileBtn.querySelector('[data-file-risk-tone="danger"]')).not.toBeNull();
    expect(richFileBtn.textContent).toContain('1 TODO');
    expect(within(richFileBtn).getByLabelText(/1 anchored note/i)).toBeTruthy();

    // 4. InspectorPane inline risk triage buttons (Flag TODO / Needs Check / Mark Handled)
    const inspectorPane = document.getElementById('debugger-pane-inspector')!;
    const flagTodoBtn = within(inspectorPane).getByRole('button', { name: /flag todo/i });
    fireEvent.click(flagTodoBtn);
    expect(onUpdateRiskStatus).toHaveBeenCalledWith('risk-unverified', 'flagged');

    const needsCheckBtn = within(inspectorPane).getByRole('button', { name: /^needs check$/i });
    fireEvent.click(needsCheckBtn);
    expect(onUpdateRiskStatus).toHaveBeenCalledWith('risk-flagged', 'unverified');

    const markHandledBtns = within(inspectorPane).getAllByRole('button', { name: /mark handled/i });
    expect(markHandledBtns.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(markHandledBtns[0]);
    expect(onUpdateRiskStatus).toHaveBeenCalledWith('risk-flagged', 'verified');

    // 5. Guided mode auto-expands Notes (qa) accordion when unanswered Q&A exists
    const notesToggle = within(inspectorPane).getByRole('button', { name: /Notes/i });
    expect(notesToggle.getAttribute('aria-expanded')).toBe('true');
    expect(within(inspectorPane).getByText(/Should emitMetric run asynchronously\?/i)).toBeTruthy();

    // 6. Clicking View Diff preserves selectedLineNumber over step startLine
    const line14Btn = screen.getByRole('button', { name: /^Line 14:/i });
    fireEvent.pointerDown(line14Btn, { clientX: 10, clientY: 10 });
    fireEvent.click(line14Btn, { clientX: 10, clientY: 10 });
    fireEvent.click(within(controlBar).getByRole('button', { name: /^View Diff$/i }));
    expect(onOpenInDiff).toHaveBeenLastCalledWith('file-rich', 14);

    // Switching to another file with no selected/focused line passes undefined gracefully
    fireEvent.click(within(filesPane).getByTitle('src/routes/budgetRoute.ts'));
    fireEvent.click(within(controlBar).getByRole('button', { name: /^View Diff$/i }));
    expect(onOpenInDiff).toHaveBeenLastCalledWith('file-secondary', undefined);

    // Verify Skim mode does NOT auto-expand unanswered Q&A in InspectorPane
    cleanup();
    saveReadingDepth('skim');
    render(
      <InspectorPane
        docId={doc.id}
        traces={doc.traces}
        concepts={[]}
        activeTrace={doc.traces[0]}
        currentStep={doc.traces[0].steps[0]}
        safeStepIdx={0}
        activeFile={doc.files[0]}
        fileAssumptions={doc.assumptions ?? []}
        fileQas={doc.qa}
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
    expect(screen.getByRole('button', { name: /Notes/i }).getAttribute('aria-expanded')).toBe('false');
    expect(container).toBeTruthy();
  });

  it('AC-2: searching a symbol in hidden context in diff/split-fold mode offers recovery CTA, clear button clears query, and switching files resets Matching only', () => {
    const doc = makeTestDoc();

    const { container } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-rich"
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Diff mode is default -> line 14 ("SECRET_UNCHANGED_MARKER") is hidden context
    expect(container.textContent).not.toContain('SECRET_UNCHANGED_MARKER');

    // Open search and search for the hidden unchanged symbol
    fireEvent.keyDown(window, { key: '/' });
    const searchInput = screen.getByRole('textbox', {
      name: /find in current file/i,
    }) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'SECRET_UNCHANGED_MARKER' } });

    const counter = container.querySelector('[data-search-counter="true"]');
    expect(counter?.textContent).toBe('0 / 0');

    // Recovery CTA appears with "in hidden context"
    const recoveryBtn = screen.getByTestId('search-hidden-context-recovery');
    expect(recoveryBtn.textContent).toMatch(/1 match in hidden context/i);
    expect(recoveryBtn.textContent).toMatch(/Show full file/i);

    // Clicking recovery CTA switches to Full mode and immediately reveals matches
    fireEvent.click(recoveryBtn);
    expect(counter?.textContent).toBe('1 / 1');
    expect(container.textContent).toContain('SECRET_UNCHANGED_MARKER');
    expect(screen.queryByTestId('search-hidden-context-recovery')).toBeNull();

    // Switch to Split mode (folded by default) -> folded-lines recovery CTA appears and unfolds all
    fireEvent.click(screen.getByRole('button', { name: /^Split$/i }));
    const splitRecoveryBtn = screen.getByTestId('search-hidden-context-recovery');
    expect(splitRecoveryBtn.textContent).toMatch(/1 match in folded lines/i);
    expect(splitRecoveryBtn.textContent).toMatch(/Unfold all/i);
    fireEvent.click(splitRecoveryBtn);
    expect(counter?.textContent).toBe('1 / 1');
    expect(container.textContent).toContain('SECRET_UNCHANGED_MARKER');

    // Inline Clear button clears the search query
    const clearBtn = screen.getByRole('button', { name: /clear search query/i });
    fireEvent.click(clearBtn);
    expect(searchInput.value).toBe('');
    expect(screen.queryByRole('button', { name: /clear search query/i })).toBeNull();

    // Enable "Matching only" with a query that won't match the second file, then switch files
    fireEvent.change(searchInput, { target: { value: 'SECRET_UNCHANGED_MARKER' } });
    const matchingOnlyBtn = screen.getByRole('button', { name: /show matching lines only/i });
    fireEvent.click(matchingOnlyBtn);
    expect(matchingOnlyBtn.getAttribute('aria-pressed')).toBe('true');

    // Switch to file-secondary -> Matching only resets to false so user is not trapped in empty state
    fireEvent.keyDown(window, { key: ']' });
    expect(matchingOnlyBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByTestId('search-matching-empty-state')).toBeNull();
    expect(container.textContent).toContain('handleBudget');
  });

  it('AC-3a: ArrowDown / ArrowUp in Unified diff mode visits removed (-) lines and Enter selects deleted code', () => {
    const doc = makeTestDoc();
    const secondary = doc.files[1];

    // Unit-level verification: computeInteractiveRowIndices includes removed lines in unified mode
    expect(computeInteractiveRowIndices('full', [], secondary.lines)).toEqual([0, 1, 2, 3]);

    const { container } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-secondary"
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const line1Row = screen.getByRole('button', { name: /^Line 1:/i });
    const removedRow = container.querySelector<HTMLElement>('[data-removed-row-idx="1"]')!;
    const addedRow = screen.getByRole('button', { name: /^Line 2:/i });
    expect(removedRow).not.toBeNull();

    // Start on Line 1 (idx 0) and press ArrowDown -> lands directly on removed line (idx 1)
    line1Row.focus();
    fireEvent.keyDown(line1Row, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(removedRow);

    // ArrowDown from removed line (idx 1) -> advances to added Line 2 (idx 2)
    fireEvent.keyDown(removedRow, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(addedRow);

    // ArrowUp from added Line 2 (idx 2) -> returns to removed line (idx 1)
    fireEvent.keyDown(addedRow, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(removedRow);

    // Pressing Enter on removed line selects it and exposes Ask AI + Add Note actions
    fireEvent.keyDown(removedRow, { key: 'Enter' });
    expect(removedRow.getAttribute('aria-pressed')).toBe('true');
    expect(
      screen.getByRole('button', { name: /ask ai: why was removed line 2 deleted\?/i })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /add note for removed line 2/i })).toBeTruthy();
  });

  it('AC-3b: pressing v, f, and c in DiffBrowserView triggers Reviewed, Needs Follow-Up, and inline Add Note (respecting modifiers, inputs, and shortcutsDisabled)', () => {
    const doc = makeTestDoc();
    const onToggleFileReviewed = vi.fn();
    const onToggleNeedsFollowUp = vi.fn();

    const { rerender } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-secondary"
          checkedFileIds={new Set()}
          needsFollowUpFileIds={new Set()}
          onToggleFileReviewed={onToggleFileReviewed}
          onToggleNeedsFollowUp={onToggleNeedsFollowUp}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // v toggles active file Reviewed
    fireEvent.keyDown(window, { key: 'v' });
    expect(onToggleFileReviewed).toHaveBeenCalledTimes(1);
    expect(onToggleFileReviewed).toHaveBeenLastCalledWith('file-secondary');

    // f toggles active file Needs Follow-Up
    fireEvent.keyDown(window, { key: 'f' });
    expect(onToggleNeedsFollowUp).toHaveBeenCalledTimes(1);
    expect(onToggleNeedsFollowUp).toHaveBeenLastCalledWith('file-secondary');

    // Modifier keys (Ctrl+V, Meta+F) do NOT trigger single-key shortcuts
    fireEvent.keyDown(window, { key: 'v', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'f', metaKey: true });
    expect(onToggleFileReviewed).toHaveBeenCalledTimes(1);
    expect(onToggleNeedsFollowUp).toHaveBeenCalledTimes(1);

    // Typing inside an input does NOT trigger v/f
    const askInput = screen.getByPlaceholderText(/ask ai about budgetRoute\.ts/i);
    askInput.focus();
    fireEvent.keyDown(askInput, { key: 'v' });
    fireEvent.keyDown(askInput, { key: 'f' });
    expect(onToggleFileReviewed).toHaveBeenCalledTimes(1);
    expect(onToggleNeedsFollowUp).toHaveBeenCalledTimes(1);
    askInput.blur();

    // Pressing c with NO selected/focused line falls back to the default note line (first changed line)
    fireEvent.keyDown(window, { key: 'c' });
    expect(screen.getByText(/Add Code Note at/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(screen.queryByText(/Add Code Note at/i)).toBeNull();

    // Select Line 2, then press c -> opens Add Code Note modal anchored to Line 2
    const line2Btn = screen.getByRole('button', { name: /^Line 2:/i });
    fireEvent.pointerDown(line2Btn, { clientX: 10, clientY: 10 });
    fireEvent.click(line2Btn, { clientX: 10, clientY: 10 });
    fireEvent.keyDown(window, { key: 'c' });
    expect(screen.getByText(/Add Code Note at/i)).toBeTruthy();
    expect(screen.getByText(/budgetRoute\.ts:2/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));

    // shortcutsDisabled suppresses v and f
    rerender(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-secondary"
          shortcutsDisabled={true}
          checkedFileIds={new Set()}
          needsFollowUpFileIds={new Set()}
          onToggleFileReviewed={onToggleFileReviewed}
          onToggleNeedsFollowUp={onToggleNeedsFollowUp}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    fireEvent.keyDown(window, { key: 'v' });
    fireEvent.keyDown(window, { key: 'f' });
    expect(onToggleFileReviewed).toHaveBeenCalledTimes(1);
    expect(onToggleNeedsFollowUp).toHaveBeenCalledTimes(1);
  });

  it('AC-4: Split diff fold headers populate symbolContext and churn metadata and sync left/right fold-header row heights', () => {
    const file = makeMultiHunkRichFile();
    const allSplit = buildSplitRows(file.lines);
    const folded = computeFoldedSplitRows(allSplit, {
      file,
      activeFileId: file.id,
    });

    expect(folded.hiddenLineCount).toBeGreaterThan(0);
    const headerEntries = Array.from(folded.headers.entries());
    expect(headerEntries.length).toBeGreaterThanOrEqual(1);

    const [, secondHunkHeader] = headerEntries[headerEntries.length - 1];
    expect(secondHunkHeader.symbolContext).toBe('function flushMetrics');
    expect(secondHunkHeader.additions).toBe(2);
    expect(secondHunkHeader.deletions).toBe(1);
    expect(secondHunkHeader.headerText).toContain('function flushMetrics');

    // Mock getBoundingClientRect so left fold header is taller (44px) than right fold header (24px)
    // and verify SplitDiffPane syncs both fold header <tr> elements to 44px!
    const origGetBCR = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.tagName === 'TR' && this.hasAttribute('data-split-fold-header')) {
        return {
          width: 400,
          height: 44,
          top: 0,
          left: 0,
          bottom: 44,
          right: 400,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (this.tagName === 'TR' && this.hasAttribute('data-split-fold-header-right')) {
        return {
          width: 400,
          height: 24,
          top: 0,
          left: 0,
          bottom: 24,
          right: 400,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return origGetBCR.call(this);
    });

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
        virtualWindow={{
          startIdx: 0,
          endIdx: folded.rows.length,
          topSpacerHeight: 0,
          bottomSpacerHeight: 0,
        }}
        renderedSplitRows={folded.rows}
        splitHunkRowIndexSet={new Set()}
        splitHunkHeaders={folded.headers}
        onExpandSplitAll={vi.fn()}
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
        onOpenInlineQa={vi.fn()}
      />
    );

    const leftFoldRow = container.querySelector<HTMLTableRowElement>(
      'tr[data-split-fold-header="true"]'
    );
    const rightFoldRow = container.querySelector<HTMLTableRowElement>(
      'tr[data-split-fold-header-right="true"]'
    );
    expect(leftFoldRow).not.toBeNull();
    expect(rightFoldRow).not.toBeNull();
    expect(leftFoldRow!.textContent).toContain('function flushMetrics');
    expect(leftFoldRow!.querySelector('[data-split-fold-churn="true"]')?.textContent).toContain(
      '+2'
    );
    expect(leftFoldRow!.querySelector('[data-split-fold-churn="true"]')?.textContent).toContain(
      '-1'
    );
    // Both left and right fold header <tr> elements were registered & height-synced to 44px
    expect(leftFoldRow!.style.height).toBe('44px');
    expect(rightFoldRow!.style.height).toBe('44px');
  });
});
