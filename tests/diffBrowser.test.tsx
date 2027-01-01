// @vitest-environment happy-dom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { formatHashRoute, parseHashRoute } from '@/lib/urlHash';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import {
  computeUnifiedHunkHeaders,
  computeWordDiffRanges,
  highlightWordDiffInHtml,
} from '@/components/debugger/codeViewportHelpers';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import type { CodeFile } from '@shared/schema';

afterEach(() => {
  cleanup();
});

describe('Phase 2 — Diff Browser Routing & Hash Support', () => {
  it('parses and formats #/diff and #/diff/<fileId> routes cleanly', () => {
    expect(formatHashRoute({ tab: 'diff' })).toBe('#/diff');
    expect(formatHashRoute({ tab: 'diff', fileId: 'file-action-cmc-cpp' })).toBe(
      '#/diff/file-action-cmc-cpp'
    );
    expect(parseHashRoute('#/diff')).toEqual({ tab: 'diff' });
    expect(parseHashRoute('#/diff/file-action-cmc-cpp')).toEqual({
      tab: 'diff',
      fileId: 'file-action-cmc-cpp',
    });
  });
});

describe('Phase 2 — DiffBrowserView (Diff-Focused, Zero Debugger-Only Chrome)', () => {
  it('renders code diff, file browser, critical items, notes, and Ask AI while omitting all debugger-only controls', () => {
    const onAskAboutCode = vi.fn();
    const onCreateQaInline = vi.fn();
    const onToggleFileReviewed = vi.fn();

    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={SAMPLE_UNREAL_CL}
          activeFileId="file-parry-ability-cpp"
          checkedFileIds={new Set()}
          onToggleFileReviewed={onToggleFileReviewed}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onOpenAuditRisks={vi.fn()}
          onAskAboutCode={onAskAboutCode}
          onAddQaAtLine={vi.fn()}
          onCreateQaInline={onCreateQaInline}
        />
      </ClarityTooltipProvider>
    );

    // Core diff-focused sections are present
    expect(screen.getAllByText(/parrygameplayability\.cpp/i).length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/ask ai about parrygameplayability\.cpp/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /add note/i })).toBeTruthy();

    // Ask AI quick-prompt chips start collapsed behind the Prompts disclosure
    const promptsToggle = screen.getByRole('button', { name: /prompts/i });
    expect(promptsToggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: /explain changes/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /find edge cases/i })).toBeNull();

    // Expanding Prompts reveals quick-prompt chips
    fireEvent.click(promptsToggle);
    expect(promptsToggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: /explain changes/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /find edge cases/i })).toBeTruthy();

    // STRICTLY ZERO debugger-only controls
    expect(screen.queryByText(/call stack/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /spotlight/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /active step/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^predict\b/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /auto-play|play trace/i })).toBeNull();
    expect(screen.queryByText(/variable timeline/i)).toBeNull();
    expect(screen.queryByText(/edit step/i)).toBeNull();

    // Ask AI quick chip triggers onAskAboutCode with file context
    fireEvent.click(screen.getByRole('button', { name: /explain changes/i }));
    expect(onAskAboutCode).toHaveBeenCalledTimes(1);
    expect(onAskAboutCode.mock.calls[0][1]).toMatch(/ParryGameplayAbility\.cpp/i);

    // Inline custom Ask AI question submits with file context
    const askInput = screen.getByPlaceholderText(/ask ai about parrygameplayability\.cpp/i);
    fireEvent.change(askInput, { target: { value: 'Does EndAbility truncate ServerEndTime on cancel?' } });
    fireEvent.submit(askInput.closest('form')!);
    expect(onAskAboutCode).toHaveBeenCalledTimes(2);
    expect(onAskAboutCode.mock.calls[1][0]).toContain('Does EndAbility truncate ServerEndTime on cancel?');
  });

  it('switches files via left rail and Next File button, filters by Critical, and creates an inline note', () => {
    const onSelectFileId = vi.fn();
    const onCreateQaInline = vi.fn();

    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={SAMPLE_UNREAL_CL}
          checkedFileIds={new Set()}
          onSelectFileId={onSelectFileId}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onOpenAuditRisks={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
          onCreateQaInline={onCreateQaInline}
        />
      </ClarityTooltipProvider>
    );

    // Starts on first category-ordered file (core: file-parry-ability-cpp, File 1 of 3),
    // click Next File to advance to File 2 of 3 (wiring: file-parry-ability-h)
    const navGroup = screen.getByRole('group', { name: /file navigation/i });
    expect(navGroup.textContent).toMatch(/file\s*1\s*of\s*\/?\s*3/i);
    fireEvent.click(screen.getByRole('button', { name: /next file/i }));
    expect(onSelectFileId).toHaveBeenCalledWith('file-parry-ability-h');

    // Open "+ Add Note" inline modal and save a note
    fireEvent.click(screen.getByRole('button', { name: /add note/i }));
    const questionInput = screen.getByLabelText(/question/i);
    fireEvent.change(questionInput, { target: { value: 'Check NetSerialize return value.' } });
    fireEvent.click(screen.getByRole('button', { name: /save note/i }));
    expect(onCreateQaInline).toHaveBeenCalledTimes(1);
    expect(onCreateQaInline.mock.calls[0][0].question).toContain('Check NetSerialize return value.');
  });

  it('handles empty files gracefully without crashing', () => {
    const emptyDoc = { ...SAMPLE_UNREAL_CL, files: [] };
    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={emptyDoc}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(screen.getByText(/no files loaded in this changelist/i)).toBeTruthy();
  });
});

describe('Standard Code Diff Conventions (Unified & Split)', () => {
  it('computes token-level word-diff ranges cleanly and preserves highlight.js HTML tags and entities', () => {
    const { oldRanges, newRanges } = computeWordDiffRanges(
      'const float Speed = BaseSpeed * 1.5f;',
      'const float Speed = BaseSpeed * 2.25f;'
    );
    expect(oldRanges.length).toBe(1);
    expect('const float Speed = BaseSpeed * 1.5f;'.slice(oldRanges[0][0], oldRanges[0][1])).toBe('1.5f');
    expect('const float Speed = BaseSpeed * 2.25f;'.slice(newRanges[0][0], newRanges[0][1])).toBe('2.25f');

    // Dissimilar full-line rewrites stay calm (no noisy word-diff fragments)
    const rewrite = computeWordDiffRanges('int x = 1;', 'return ComputeSomethingCompletelyDifferent();');
    expect(rewrite.oldRanges).toEqual([]);
    expect(rewrite.newRanges).toEqual([]);

    // Tag- and entity-safe HTML wrapping ('if (a < 10)' -> '10' is at [8, 10])
    const hljsHtml = '<span class="hljs-keyword">if</span> (a &lt; <span class="hljs-number">10</span>)';
    const wrapped = highlightWordDiffInHtml(hljsHtml, [[8, 10]], 'added');
    expect(wrapped).toContain('<span class="hljs-number"><span class="cc-diff-word-add">10</span></span>');
    expect(wrapped).toContain('&lt;');
  });

  it('renders human-readable hunk dividers with raw @@ title, crisp non-strikethrough removed lines, word-level diff highlights, and hatched empty split cells', () => {
    const file: CodeFile = {
      id: 'file-conv-test',
      path: 'Source/DashMover.cpp',
      language: 'cpp',
      status: 'modified',
      additions: 2,
      deletions: 1,
      lines: [
        { lineNumber: 1, oldLineNumber: 1, text: 'void HeaderLine1() {}', change: 'context' },
        { lineNumber: 2, oldLineNumber: 2, text: 'void HeaderLine2() {}', change: 'context' },
        { lineNumber: 3, oldLineNumber: 3, text: 'void HeaderLine3() {}', change: 'context' },
        { lineNumber: 4, oldLineNumber: 4, text: 'void HeaderLine4() {}', change: 'context' },
        { lineNumber: 5, oldLineNumber: 5, text: 'void HeaderLine5() {}', change: 'context' },
        { lineNumber: 6, oldLineNumber: 6, text: 'void HeaderLine6() {}', change: 'context' },
        { lineNumber: 7, oldLineNumber: 7, text: 'void HeaderLine7() {}', change: 'context' },
        { lineNumber: 8, oldLineNumber: 8, text: '  const float Boost = 1.5f;', change: 'removed' },
        { lineNumber: 8, text: '  const float Boost = 2.25f;', change: 'added' },
        { lineNumber: 9, text: '  ApplyBoost(Boost);', change: 'added' },
        { lineNumber: 10, oldLineNumber: 9, text: '}', change: 'context' },
      ],
    };

    const headers = computeUnifiedHunkHeaders(file.lines.slice(4), 'diff');
    expect(headers.get(0)?.headerText).toMatch(/^@@ -5,\d+ \+5,\d+ @@$/);
    expect(headers.get(0)?.hiddenLines).toBe(4);

    const doc = { ...SAMPLE_UNREAL_CL, files: [file] };
    const { container } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId={file.id}
          checkedFileIds={new Set()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // 1. Human-readable hunk separator (symbolContext · Lstart–Lend) appears with raw @@ range in title
    const hunkBar = container.querySelector('[data-diff-hunk-header="true"]');
    expect(hunkBar).not.toBeNull();
    expect(hunkBar?.textContent).toMatch(/HeaderLine7\s*·\s*L5–L10/);
    const hunkTitleEl = hunkBar?.querySelector('[title*="@@ -"]');
    expect(hunkTitleEl?.getAttribute('title')).toMatch(/@@ -\d+,\d+ \+\d+,\d+ @@/);
    expect(hunkBar?.textContent).toMatch(/unchanged lines? hidden/i);

    // 2. Removed lines never use line-through strikethrough styling
    expect(container.querySelector('.line-through')).toBeNull();

    // 3. Paired removed/added lines render intra-line word-diff spans
    const delWord = container.querySelector('.cc-diff-word-del');
    const addWord = container.querySelector('.cc-diff-word-add');
    expect(delWord?.textContent).toBe('1.5f');
    expect(addWord?.textContent).toBe('2.25f');

    // 4. Switch to Split mode: empty opposite side gets hatched filler & paired rows get word diffs
    fireEvent.click(screen.getByRole('button', { name: /^split$/i }));
    expect(container.querySelector('.cc-diff-empty-hatch')).not.toBeNull();
    expect(container.querySelector('.cc-diff-word-del')?.textContent).toBe('1.5f');
    expect(container.querySelector('.cc-diff-word-add')?.textContent).toBe('2.25f');
    // Zero per-line border-b gridlines on split code cells
    const splitTds = Array.from(container.querySelectorAll('tbody td'));
    expect(splitTds.length).toBeGreaterThan(0);
    expect(splitTds.every((td) => !td.className.includes('border-b'))).toBe(true);
  });
});
