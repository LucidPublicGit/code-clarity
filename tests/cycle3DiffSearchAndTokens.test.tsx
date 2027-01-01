// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AssumptionItem, ClarityDocument, CodeFile, CodeLine, QAItem } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { CodeViewport } from '@/components/debugger/CodeViewport';
import { OverviewGlossarySection } from '@/components/overview/OverviewGlossarySection';
import type { DiffDisplayMode, FocusedLineState } from '@/components/debugger/types';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

function makeSearchTestFile(): CodeFile {
  const lines: CodeLine[] = [
    { lineNumber: 1, oldLineNumber: 1, text: 'export function validateSession(token: string) {', change: 'context' },
    { lineNumber: 2, oldLineNumber: 2, text: '  const parsedToken = parseJwt(token);', change: 'context' },
    { lineNumber: 3, oldLineNumber: 3, text: '  if (!parsedToken) return null;', change: 'removed' },
    { lineNumber: 3, text: '  if (!parsedToken || parsedToken.expired) return null;', change: 'added' },
    { lineNumber: 4, oldLineNumber: 4, text: '  const userId = parsedToken.sub;', change: 'context' },
    { lineNumber: 5, oldLineNumber: 5, text: '  auditLog("session-check", userId);', change: 'context' },
    { lineNumber: 6, oldLineNumber: 6, text: '  return { userId, tokenKind: "bearer" };', change: 'added' },
    { lineNumber: 7, oldLineNumber: 6, text: '}', change: 'context' },
  ];

  return {
    id: 'file-session',
    path: 'src/auth/sessionValidator.ts',
    language: 'typescript',
    category: 'core',
    status: 'modified',
    additions: 2,
    deletions: 1,
    lines,
  };
}

function makeMultiHeatFile(): CodeFile {
  const lines: CodeLine[] = [];
  for (let i = 1; i <= 30; i++) {
    if (i === 4) {
      // Pure addition hunk
      lines.push({ lineNumber: 4, text: '  const addedOnly = true;', change: 'added' });
    } else if (i === 14) {
      // Pure deletion hunk
      lines.push({ lineNumber: 14, oldLineNumber: 14, text: '  const removedOnly = false;', change: 'removed' });
    } else if (i === 24) {
      // Mixed addition + deletion hunk
      lines.push({ lineNumber: 24, oldLineNumber: 24, text: '  const mode = "legacy";', change: 'removed' });
      lines.push({ lineNumber: 24, text: '  const mode = "strict";', change: 'added' });
    } else {
      lines.push({ lineNumber: i, oldLineNumber: i, text: `  // context line ${i}`, change: 'context' });
    }
  }

  return {
    id: 'file-heat',
    path: 'src/core/heatMap.ts',
    language: 'typescript',
    category: 'core',
    status: 'modified',
    additions: 2,
    deletions: 2,
    lines,
  };
}

interface HarnessProps {
  file: CodeFile;
  initialDiffMode?: DiffDisplayMode;
  initialSearchOpen?: boolean;
  initialSearchQuery?: string;
  risksByLine?: Map<number, AssumptionItem[]>;
  qasByLine?: Map<number, QAItem[]>;
}

function CodeViewportHarness({
  file,
  initialDiffMode = 'full',
  initialSearchOpen = false,
  initialSearchQuery = '',
  risksByLine = new Map(),
  qasByLine = new Map(),
}: HarnessProps) {
  const [diffMode, setDiffMode] = useState<DiffDisplayMode>(initialDiffMode);
  const [searchOpen, setSearchOpen] = useState(initialSearchOpen);
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [selectedLineNumber, setSelectedLineNumber] = useState<number | null>(null);
  const [focusedLine, setFocusedLine] = useState<FocusedLineState | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <ClarityTooltipProvider>
      <input type="text" aria-label="External unrelated input" />
      <CodeViewport
        activeFile={file}
        activeTraceId="trace-1"
        currentStep={null}
        safeStepIdx={0}
        manualFileId={file.id}
        focusedLine={focusedLine}
        diffMode={diffMode}
        wrapLines={false}
        spotlightEnabled={false}
        hideDebuggerControls={true}
        mobilePane="code"
        selectedLineNumber={selectedLineNumber}
        activeFileReviewed={false}
        canToggleFileReviewed={false}
        searchOpen={searchOpen}
        searchQuery={searchQuery}
        searchInputRef={searchInputRef}
        inlineAnnotationMap={new Map()}
        risksByLine={risksByLine}
        qasByLine={qasByLine}
        onJumpToActiveStep={vi.fn()}
        onSetFocusedLine={setFocusedLine}
        onSetDiffMode={setDiffMode}
        onToggleWrapLines={vi.fn()}
        onToggleSpotlight={vi.fn()}
        onSelectMobilePane={vi.fn()}
        onSelectLineNumber={setSelectedLineNumber}
        onSetSearchOpen={setSearchOpen}
        onSetSearchQuery={setSearchQuery}
        onPeekRisk={vi.fn()}
        onPeekQa={vi.fn()}
        onAskAboutCode={vi.fn()}
      />
    </ClarityTooltipProvider>
  );
}

describe('Wave 1 Improvement #2 — In-File Diff Search Bar (/ + Matching Lines Only)', () => {
  it('opens and focuses the search bar on "/" key, ignores "/" inside inputs or with modifiers, and closes on Escape', () => {
    const file = makeSearchTestFile();
    render(<CodeViewportHarness file={file} />);

    expect(screen.queryByRole('search', { name: /find in current file/i })).toBeNull();

    // "/" inside an external input should NOT open the diff search bar
    const externalInput = screen.getByLabelText('External unrelated input');
    externalInput.focus();
    fireEvent.keyDown(externalInput, { key: '/' });
    expect(screen.queryByRole('search', { name: /find in current file/i })).toBeNull();
    externalInput.blur();

    // Ctrl+/ should NOT trigger bare "/" shortcut
    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    expect(screen.queryByRole('search', { name: /find in current file/i })).toBeNull();

    // Pressing "/" opens and focuses the search input
    fireEvent.keyDown(window, { key: '/' });
    const searchRegion = screen.getByRole('search', { name: /find in current file/i });
    const searchInput = within(searchRegion).getByRole('textbox', { name: /find in current file/i });
    expect(document.activeElement).toBe(searchInput);

    // Pressing Escape inside the search input closes the search bar
    fireEvent.keyDown(searchInput, { key: 'Escape' });
    expect(screen.queryByRole('search', { name: /find in current file/i })).toBeNull();
  });

  it('highlights case-insensitive matches, distinguishes active match, and cycles with Enter / Shift+Enter with wrap-around', () => {
    const file = makeSearchTestFile();
    const { container } = render(<CodeViewportHarness file={file} />);

    fireEvent.keyDown(window, { key: '/' });
    const searchInput = screen.getByRole('textbox', { name: /find in current file/i });

    // Case-insensitive query "TOKEN" matches lines 1, 2, 3 (removed), 3 (added), 4, 6 -> 6 rows
    fireEvent.change(searchInput, { target: { value: 'TOKEN' } });

    const counter = container.querySelector('[data-search-counter="true"]');
    expect(counter?.textContent).toBe('1 / 6');

    const activeMarks = container.querySelectorAll('mark.cc-search-hit-active');
    const allMarks = container.querySelectorAll('mark.cc-search-hit');
    expect(activeMarks.length).toBeGreaterThanOrEqual(1);
    expect(allMarks.length).toBeGreaterThan(activeMarks.length);

    // Enter advances forward: 1 -> 2 -> 3
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    expect(counter?.textContent).toBe('2 / 6');
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    expect(counter?.textContent).toBe('3 / 6');

    // Shift+Enter goes backward: 3 -> 2 -> 1 -> wraps to 6
    fireEvent.keyDown(searchInput, { key: 'Enter', shiftKey: true });
    expect(counter?.textContent).toBe('2 / 6');
    fireEvent.keyDown(searchInput, { key: 'Enter', shiftKey: true });
    expect(counter?.textContent).toBe('1 / 6');
    fireEvent.keyDown(searchInput, { key: 'Enter', shiftKey: true });
    expect(counter?.textContent).toBe('6 / 6');

    // Enter wraps from 6 -> 1
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    expect(counter?.textContent).toBe('1 / 6');
  });

  it('toggles "Matching Lines Only" in Unified mode, preserves real line numbers, cycles matches, and shows empty state for 0 matches', () => {
    const file = makeSearchTestFile();
    const { container } = render(<CodeViewportHarness file={file} initialDiffMode="full" />);

    fireEvent.keyDown(window, { key: '/' });
    const searchInput = screen.getByRole('textbox', { name: /find in current file/i });
    const matchingOnlyBtn = screen.getByRole('button', { name: /show matching lines only/i });

    expect(matchingOnlyBtn.getAttribute('aria-pressed')).toBe('false');

    // Query "userId" matches line 4, line 5, line 6 (3 rows out of 8 total)
    fireEvent.change(searchInput, { target: { value: 'userId' } });
    expect(container.querySelectorAll('[data-code-row-idx], [data-removed-row-idx]').length).toBe(8);

    // Enable Matching Lines Only
    fireEvent.click(matchingOnlyBtn);
    expect(matchingOnlyBtn.getAttribute('aria-pressed')).toBe('true');

    const visibleRows = Array.from(
      container.querySelectorAll('[data-code-row-idx], [data-removed-row-idx]')
    );
    expect(visibleRows.length).toBe(3);
    // Original line numbers 4, 5, 6 are preserved in aria-label
    expect(visibleRows.map((el) => el.getAttribute('aria-label'))).toEqual([
      expect.stringMatching(/^Line 4:/),
      expect.stringMatching(/^Line 5:/),
      expect.stringMatching(/^Line 6:/),
    ]);
    // Non-matching lines like validateSession (line 1) and parseJwt (line 2) are hidden inside the code viewport
    const codeScroller = container.querySelector('[data-scroll-primary="true"]')!;
    expect(codeScroller.textContent).not.toContain('validateSession');
    expect(codeScroller.textContent).not.toContain('parseJwt');

    // Cycling with Enter stays 100% accurate in Matching Lines Only mode
    const counter = container.querySelector('[data-search-counter="true"]');
    expect(counter?.textContent).toBe('1 / 3');
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    expect(counter?.textContent).toBe('2 / 3');
    expect(container.querySelectorAll('[data-search-active="true"]').length).toBe(1);

    // 0 matches -> clean accessible empty state with recovery buttons
    fireEvent.change(searchInput, { target: { value: 'nonExistentSymbolXYZ' } });
    expect(counter?.textContent).toBe('0 / 0');
    const emptyState = screen.getByTestId('search-matching-empty-state');
    expect(emptyState.getAttribute('role')).toBe('status');
    expect(emptyState.textContent).toContain('No lines match');
    expect(emptyState.textContent).toContain('nonExistentSymbolXYZ');

    // Clicking "Show all lines" turns off Matching Lines Only and restores rows
    fireEvent.click(within(emptyState).getByRole('button', { name: /show all lines/i }));
    expect(matchingOnlyBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByTestId('search-matching-empty-state')).toBeNull();
    expect(container.querySelectorAll('[data-code-row-idx], [data-removed-row-idx]').length).toBe(8);
  });

  it('toggles "Matching Lines Only" in Split mode, hides non-matching rows, preserves line numbers, and shows empty state for 0 matches', () => {
    const file = makeSearchTestFile();
    const { container } = render(<CodeViewportHarness file={file} initialDiffMode="split" />);

    fireEvent.keyDown(window, { key: '/' });
    const searchInput = screen.getByRole('textbox', { name: /find in current file/i });
    const matchingOnlyBtn = screen.getByRole('button', { name: /show matching lines only/i });

    // "expired" matches only line 3 (added right side, paired with removed left side)
    fireEvent.change(searchInput, { target: { value: 'expired' } });
    fireEvent.click(matchingOnlyBtn);

    const rightPane = container.querySelector('[data-split-pane="right"]');
    expect(rightPane).not.toBeNull();
    const rightRows = rightPane!.querySelectorAll('[data-split-row-idx]');
    expect(rightRows.length).toBe(1);
    expect(rightPane!.textContent).toContain('expired');
    expect(rightPane!.textContent).not.toContain('validateSession');
    // Line 3 preserved
    expect(
      rightPane!.querySelector('[data-code-row-idx]')?.getAttribute('aria-label')
    ).toMatch(/^Line 3:/);

    // 0 matches in split mode -> clean empty state + Clear search button
    fireEvent.change(searchInput, { target: { value: 'noSuchMatchInSplit' } });
    const emptyState = screen.getByTestId('search-matching-empty-state');
    expect(emptyState.textContent).toContain('noSuchMatchInSplit');

    fireEvent.click(within(emptyState).getByRole('button', { name: /clear search/i }));
    expect((searchInput as HTMLInputElement).value).toBe('');
    expect(screen.queryByTestId('search-matching-empty-state')).toBeNull();
  });
});

describe('Wave 1 Improvement #2 — Semantic --cc-* CSS Tokens (No Raw Tailwind Colors)', () => {
  it('uses semantic --cc-minimap-* and --cc-focus-ring tokens in CodeViewport hunk minimap & symbol pills', () => {
    const file = makeMultiHeatFile();
    const risksByLine = new Map<number, AssumptionItem[]>([
      [
        4,
        [
          {
            id: 'risk-1',
            statement: 'Added flag must default safely.',
            category: 'correctness',
            severity: 'high',
            ifViolated: 'Crash',
            guardOrMitigation: 'Check flag',
            status: 'flagged',
            anchor: { fileId: file.id, startLine: 4 },
          },
        ],
      ],
    ]);
    const qasByLine = new Map<number, QAItem[]>([
      [
        24,
        [
          {
            id: 'qa-1',
            question: 'Why strict mode?',
            answer: 'Prevents silent coercion.',
            anchor: { fileId: file.id, startLine: 24 },
          },
        ],
      ],
    ]);

    const { container } = render(
      <CodeViewportHarness file={file} risksByLine={risksByLine} qasByLine={qasByLine} />
    );

    const strip = screen.getByTestId('hunk-navigation-strip');
    const html = strip.innerHTML;

    // Must use semantic --cc-* tokens
    expect(html).toContain('var(--cc-minimap-add)');
    expect(html).toContain('var(--cc-minimap-del)');
    expect(html).toContain('var(--cc-minimap-mixed)');
    expect(html).toContain('var(--cc-minimap-risk-dot)');
    expect(html).toContain('var(--cc-minimap-note-dot)');
    expect(html).toContain('var(--cc-focus-ring)');

    // Must NOT contain raw Tailwind palette classes
    expect(html).not.toMatch(/\bbg-emerald-/);
    expect(html).not.toMatch(/\bbg-rose-/);
    expect(html).not.toMatch(/\bbg-amber-/);
    expect(html).not.toMatch(/\bbg-indigo-/);
    expect(html).not.toMatch(/\bring-indigo-/);
    expect(html).not.toMatch(/\bring-rose-/);

    // Also verify no raw ring-indigo- anywhere in CodeViewport
    expect(container.innerHTML).not.toMatch(/\bring-indigo-/);
  });

  it('uses semantic --cc-glossary-highlight-* tokens in OverviewGlossarySection highlighted state', () => {
    const doc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      id: 'glossary-token-test-doc',
      glossary: [
        {
          id: 'term-saved-move',
          term: 'FSavedMove',
          definition: 'Buffered client movement input used for server reconciliation.',
        },
      ],
    };

    const { container } = render(
      <OverviewGlossarySection
        doc={doc}
        isAuthorMode={false}
        readingDepth="guided"
        glossaryTarget={{ termKey: 'term-saved-move', nonce: 1 }}
        onOpenConcepts={vi.fn()}
      />
    );

    const card = container.querySelector('[data-glossary-term="term-saved-move"]');
    expect(card).not.toBeNull();
    const className = card!.getAttribute('class') ?? '';

    expect(className).toContain('var(--cc-glossary-highlight-ring)');
    expect(className).toContain('var(--cc-glossary-highlight-bg)');
    expect(className).not.toMatch(/\bring-indigo-/);
    expect(className).not.toMatch(/\bbg-indigo-/);
  });

  it('defines all required semantic --cc-* tokens in both :root (Dark) and [data-theme="light"] in src/index.css', () => {
    const css = readFileSync(resolve(__dirname, '../src/index.css'), 'utf8');
    const lightIdx = css.indexOf('[data-theme="light"]');
    expect(lightIdx).toBeGreaterThan(0);

    const darkSection = css.slice(0, lightIdx);
    const lightSection = css.slice(lightIdx);

    const requiredTokens = [
      '--cc-minimap-add',
      '--cc-minimap-add-hover',
      '--cc-minimap-del',
      '--cc-minimap-del-hover',
      '--cc-minimap-mixed',
      '--cc-minimap-mixed-hover',
      '--cc-minimap-risk-dot',
      '--cc-minimap-risk-ring',
      '--cc-minimap-note-dot',
      '--cc-minimap-note-ring',
      '--cc-glossary-highlight-bg',
      '--cc-glossary-highlight-ring',
      '--cc-search-match-bg',
      '--cc-search-match-text',
      '--cc-search-match-active-bg',
      '--cc-search-match-active-text',
      '--cc-search-match-active-ring',
      '--cc-followup',
      '--cc-followup-soft',
      '--cc-followup-border',
    ];

    for (const token of requiredTokens) {
      expect(darkSection, `missing ${token} in :root`).toContain(token);
      expect(lightSection, `missing ${token} in [data-theme="light"]`).toContain(token);
    }
  });
});
