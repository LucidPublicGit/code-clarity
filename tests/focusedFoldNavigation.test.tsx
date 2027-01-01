// @vitest-environment happy-dom
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import type { CodeFile, CodeLine, TraceStep } from '@shared/schema';
import { CodeViewport } from '@/components/debugger/CodeViewport';
import {
  computeFoldedSplitRows,
  computeVisibleLines,
} from '@/components/debugger/codeViewportHelpers';
import {
  buildSplitRows,
  VIRTUALIZE_THRESHOLD,
  type DiffDisplayMode,
  type FocusedLineState,
} from '@/components/debugger/types';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';

afterEach(() => {
  cleanup();
});

function makeSparseFile(id: string, totalLines: number, changedLines: number[]): CodeFile {
  const changedSet = new Set(changedLines);
  const lines: CodeLine[] = [];
  for (let i = 1; i <= totalLines; i++) {
    if (changedSet.has(i)) {
      lines.push({
        lineNumber: i,
        text: `  const changed_${i} = ${i};`,
        change: 'added',
      });
    } else {
      lines.push({
        lineNumber: i,
        oldLineNumber: i,
        text: `  // unchanged context line ${i}`,
        change: 'context',
      });
    }
  }
  return {
    id,
    path: `src/core/${id}.ts`,
    language: 'typescript',
    category: 'core',
    status: 'modified',
    additions: changedLines.length,
    deletions: 0,
    lines,
  };
}

function makeVirtualizedSparseFile(id: string): {
  file: CodeFile;
  focusedContextLine: number;
  stillFoldedBefore: number;
  stillFoldedAfter: number;
} {
  // Changes on lines 1..300 (dense enough to exceed VIRTUALIZE_THRESHOLD=250 even when folded),
  // followed by a long unchanged region 301..470, then a final change at 475.
  const changedLines: number[] = [];
  for (let i = 4; i <= 300; i += 6) {
    changedLines.push(i);
  }
  changedLines.push(475);
  return {
    file: makeSparseFile(id, 480, changedLines),
    focusedContextLine: 390,
    stillFoldedBefore: 350,
    stillFoldedAfter: 430,
  };
}

function renderViewport(params: {
  activeFile: CodeFile;
  diffMode: DiffDisplayMode;
  focusedLine: FocusedLineState | null;
  currentStep?: TraceStep | null;
}) {
  const { activeFile, diffMode, focusedLine, currentStep = null } = params;
  return render(
    <ClarityTooltipProvider>
      <CodeViewport
        activeFile={activeFile}
        activeTraceId="trace-1"
        currentStep={currentStep}
        safeStepIdx={0}
        manualFileId={null}
        focusedLine={focusedLine}
        diffMode={diffMode}
        wrapLines={false}
        spotlightEnabled={false}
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
}

describe('Focused note/risk/anchor context navigation across folds and virtual scroll', () => {
  it('computeVisibleLines and computeFoldedSplitRows reveal focused context ±3 lines, preserve step and other folds, and ignore other files', () => {
    const file = makeSparseFile('file-a', 80, [5, 75]);
    const step: TraceStep = {
      id: 'step-1',
      title: 'Step at line 25',
      summary: 'Active execution step',
      fileId: 'file-a',
      startLine: 25,
      endLine: 25,
    };
    const focused: FocusedLineState = { fileId: 'file-a', line: 50, nonce: 1 };
    const otherFileFocused: FocusedLineState = { fileId: 'file-b', line: 50, nonce: 2 };

    // Unified diff helper
    const visible = computeVisibleLines(file, 'diff', step, focused);
    const visibleNums = new Set(visible.map((l) => l.lineNumber));
    for (let ln = 47; ln <= 53; ln++) {
      expect(visibleNums.has(ln)).toBe(true);
    }
    expect(visibleNums.has(25)).toBe(true);
    expect(visibleNums.has(5)).toBe(true);
    expect(visibleNums.has(75)).toBe(true);
    // Distant unchanged context remains folded
    expect(visibleNums.has(15)).toBe(false);
    expect(visibleNums.has(38)).toBe(false);
    expect(visibleNums.has(62)).toBe(false);

    // Cross-file focus does not unfold lines in file-a
    const visibleCrossFile = computeVisibleLines(file, 'diff', step, otherFileFocused);
    expect(visibleCrossFile.some((l) => l.lineNumber === 50)).toBe(false);

    // Folded split helper
    const allSplit = buildSplitRows(file.lines);
    const folded = computeFoldedSplitRows(allSplit, {
      currentStep: step,
      activeFileId: file.id,
      focusedLine: focused,
    });
    const foldedNums = new Set(folded.rows.map((r) => r.right?.lineNumber));
    for (let ln = 47; ln <= 53; ln++) {
      expect(foldedNums.has(ln)).toBe(true);
    }
    expect(foldedNums.has(25)).toBe(true);
    expect(foldedNums.has(5)).toBe(true);
    expect(foldedNums.has(75)).toBe(true);
    expect(foldedNums.has(15)).toBe(false);
    expect(foldedNums.has(38)).toBe(false);
    expect(foldedNums.has(62)).toBe(false);
    expect(folded.hiddenLineCount).toBeGreaterThan(0);

    // Cross-file focus does not unfold split rows in file-a
    const foldedCrossFile = computeFoldedSplitRows(allSplit, {
      currentStep: step,
      activeFileId: file.id,
      focusedLine: otherFileFocused,
    });
    expect(foldedCrossFile.rows.some((r) => r.right?.lineNumber === 50)).toBe(false);
  });

  it('reveals and highlights a focused context line far from changes in unified diff while preserving step and other folds', () => {
    const file = makeSparseFile('file-a', 80, [5, 75]);
    const step: TraceStep = {
      id: 'step-1',
      title: 'Step at line 25',
      summary: 'Active execution step',
      fileId: 'file-a',
      startLine: 25,
      endLine: 25,
    };

    const { container, rerender } = renderViewport({
      activeFile: file,
      diffMode: 'diff',
      focusedLine: null,
      currentStep: step,
    });

    // Initially line 50 is folded out
    expect(container.textContent).not.toContain('// unchanged context line 50');
    expect(container.textContent).toContain('// unchanged context line 25');

    // Focus context line 50 in file-a
    rerender(
      <ClarityTooltipProvider>
        <CodeViewport
          activeFile={file}
          activeTraceId="trace-1"
          currentStep={step}
          safeStepIdx={0}
          manualFileId={null}
          focusedLine={{ fileId: 'file-a', line: 50, nonce: 1 }}
          diffMode="diff"
          wrapLines={false}
          spotlightEnabled={false}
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

    // Focused line and nearby ±3 context lines are revealed
    expect(container.textContent).toContain('// unchanged context line 47');
    expect(container.textContent).toContain('// unchanged context line 50');
    expect(container.textContent).toContain('// unchanged context line 53');
    // Step line is preserved and distant context stays folded
    expect(container.textContent).toContain('// unchanged context line 25');
    expect(container.textContent).not.toContain('// unchanged context line 15');
    expect(container.textContent).not.toContain('// unchanged context line 38');
    expect(container.textContent).not.toContain('// unchanged context line 62');

    // Line 50 row is highlighted with accent focus ring
    const line50Button = container.querySelector<HTMLElement>(
      '[aria-label^="Line 50:"]'
    );
    expect(line50Button).not.toBeNull();
    const rowContainer = line50Button?.closest('.group');
    expect(rowContainer?.className).toContain('ring-[var(--cc-accent)]');
  });

  it('reveals and highlights a focused context line far from changes in folded split diff while preserving step and other folds', () => {
    const file = makeSparseFile('file-a', 80, [5, 75]);
    const step: TraceStep = {
      id: 'step-1',
      title: 'Step at line 25',
      summary: 'Active execution step',
      fileId: 'file-a',
      startLine: 25,
      endLine: 25,
    };

    const { container } = renderViewport({
      activeFile: file,
      diffMode: 'split',
      focusedLine: { fileId: 'file-a', line: 50, nonce: 1 },
      currentStep: step,
    });

    // Folded split headers are still present (other folds preserved)
    expect(container.querySelectorAll('[data-split-fold-header="true"]').length).toBeGreaterThan(0);

    // Focused line 50 and nearby ±3 context lines are revealed
    expect(container.textContent).toContain('// unchanged context line 47');
    expect(container.textContent).toContain('// unchanged context line 50');
    expect(container.textContent).toContain('// unchanged context line 53');

    // Step line is preserved and distant unchanged lines remain folded
    expect(container.textContent).toContain('// unchanged context line 25');
    expect(container.textContent).not.toContain('// unchanged context line 15');
    expect(container.textContent).not.toContain('// unchanged context line 38');
    expect(container.textContent).not.toContain('// unchanged context line 62');

    // Line 50 cell in split pane has accent focus highlight
    const line50Button = container.querySelector<HTMLElement>(
      '[aria-label^="Line 50:"]'
    );
    expect(line50Button).not.toBeNull();
    const cell = line50Button?.closest('td');
    expect(cell?.className).toContain('var(--cc-accent)');
  });

  it('does not unfold or highlight lines in the active file when focusedLine targets a different file (unified diff and folded split)', () => {
    const fileA = makeSparseFile('file-a', 80, [5, 75]);

    // 1) Unified diff: cross-file focus on distant line 50 and on already-visible line 5
    for (const targetLine of [50, 5]) {
      const { container, unmount } = renderViewport({
        activeFile: fileA,
        diffMode: 'diff',
        focusedLine: { fileId: 'file-b', line: targetLine, nonce: 1 },
      });

      expect(container.textContent).not.toContain('// unchanged context line 50');
      const highlighted = Array.from(container.querySelectorAll('.group')).filter((el) =>
        el.className.includes('ring-[var(--cc-accent)]')
      );
      expect(highlighted).toHaveLength(0);
      unmount();
    }

    // 2) Folded split: cross-file focus on distant line 50 and on already-visible line 5
    for (const targetLine of [50, 5]) {
      const { container, unmount } = renderViewport({
        activeFile: fileA,
        diffMode: 'split',
        focusedLine: { fileId: 'file-b', line: targetLine, nonce: 2 },
      });

      expect(container.textContent).not.toContain('// unchanged context line 50');
      const highlightedCells = Array.from(container.querySelectorAll('td')).filter((el) =>
        el.className.includes('inset_0_1px_0_0_var(--cc-accent)')
      );
      expect(highlightedCells).toHaveLength(0);
      unmount();
    }
  });

  it('scrolls into the virtual window, reveals, and highlights a focused context line far down a virtualized file in both unified diff and folded split', async () => {
    const { file, focusedContextLine, stillFoldedBefore, stillFoldedAfter } =
      makeVirtualizedSparseFile('file-virtual');

    // Confirm the fixture actually exceeds VIRTUALIZE_THRESHOLD when folded
    const foldedUnified = computeVisibleLines(file, 'diff', null, {
      fileId: file.id,
      line: focusedContextLine,
      nonce: 1,
    });
    expect(foldedUnified.length).toBeGreaterThan(VIRTUALIZE_THRESHOLD);

    const foldedSplit = computeFoldedSplitRows(buildSplitRows(file.lines), {
      activeFileId: file.id,
      focusedLine: { fileId: file.id, line: focusedContextLine, nonce: 1 },
    });
    expect(foldedSplit.rows.length).toBeGreaterThan(VIRTUALIZE_THRESHOLD);

    // 1) Unified diff virtual scroll
    const unifiedRender = renderViewport({
      activeFile: file,
      diffMode: 'diff',
      focusedLine: { fileId: file.id, line: focusedContextLine, nonce: 1 },
    });

    await waitFor(() => {
      expect(unifiedRender.container.textContent).toContain(
        `// unchanged context line ${focusedContextLine}`
      );
    });
    expect(unifiedRender.container.textContent).toContain(
      `// unchanged context line ${focusedContextLine - 3}`
    );
    expect(unifiedRender.container.textContent).toContain(
      `// unchanged context line ${focusedContextLine + 3}`
    );
    expect(unifiedRender.container.textContent).not.toContain(
      `// unchanged context line ${stillFoldedBefore}`
    );
    expect(unifiedRender.container.textContent).not.toContain(
      `// unchanged context line ${stillFoldedAfter}`
    );
    const unifiedFocusedBtn = unifiedRender.container.querySelector<HTMLElement>(
      `[aria-label^="Line ${focusedContextLine}:"]`
    );
    expect(unifiedFocusedBtn).not.toBeNull();
    expect(unifiedFocusedBtn?.closest('.group')?.className).toContain('ring-[var(--cc-accent)]');
    unifiedRender.unmount();

    // 2) Folded split virtual scroll
    const splitRender = renderViewport({
      activeFile: file,
      diffMode: 'split',
      focusedLine: { fileId: file.id, line: focusedContextLine, nonce: 2 },
    });

    await waitFor(() => {
      expect(splitRender.container.textContent).toContain(
        `// unchanged context line ${focusedContextLine}`
      );
    });
    expect(splitRender.container.textContent).toContain(
      `// unchanged context line ${focusedContextLine - 3}`
    );
    expect(splitRender.container.textContent).toContain(
      `// unchanged context line ${focusedContextLine + 3}`
    );
    expect(splitRender.container.textContent).not.toContain(
      `// unchanged context line ${stillFoldedBefore}`
    );
    expect(splitRender.container.textContent).not.toContain(
      `// unchanged context line ${stillFoldedAfter}`
    );
    const splitFocusedBtn = splitRender.container.querySelector<HTMLElement>(
      `[aria-label^="Line ${focusedContextLine}:"]`
    );
    expect(splitFocusedBtn).not.toBeNull();
    expect(splitFocusedBtn?.closest('td')?.className).toContain('var(--cc-accent)');
  });
});
