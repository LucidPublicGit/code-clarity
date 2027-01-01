// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile, CodeLine } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';

afterEach(() => {
  cleanup();
});

function makeMultiHunkLines(): CodeLine[] {
  const lines: CodeLine[] = [];
  for (let i = 1; i <= 28; i++) {
    if (i === 5) {
      lines.push({ lineNumber: 5, oldLineNumber: 5, text: '  const speed = 1.0;', change: 'removed' });
      lines.push({ lineNumber: 5, text: '  const speed = 2.0;', change: 'added' });
    } else if (i === 15) {
      lines.push({ lineNumber: 15, text: '  clampVelocity(speed);', change: 'added' });
    } else if (i === 25) {
      lines.push({ lineNumber: 25, text: '  emitTelemetry(speed);', change: 'added' });
    } else {
      lines.push({
        lineNumber: i,
        oldLineNumber: i,
        text: `  // context line ${i}`,
        change: 'context',
      });
    }
  }
  return lines;
}

function makeTestDoc(files: CodeFile[], overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    ...SAMPLE_UNREAL_CL,
    id: 'diff-nav-test-doc',
    files,
    traces: [],
    qa: [],
    assumptions: [],
    changeMap: undefined,
    ...overrides,
  };
}

describe('Improvement #1 — Diff Spatial Orientation, Filtered Navigation, Hunk Jumping & Split Folding', () => {
  it('orders files by architectural category (core -> wiring -> test -> config), shows search for >=2 files, and navigates filtered files with [ / ]', () => {
    const onSelectFileId = vi.fn();
    const files: CodeFile[] = [
      {
        id: 'file-cfg',
        path: 'config/settings.json',
        language: 'json',
        category: 'config',
        status: 'modified',
        additions: 1,
        deletions: 0,
        lines: [{ lineNumber: 1, text: '{ "enabled": true }', change: 'added' }],
      },
      {
        id: 'file-test',
        path: 'tests/auth.test.ts',
        language: 'typescript',
        category: 'test',
        status: 'modified',
        additions: 2,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'expect(true).toBe(true);', change: 'added' }],
      },
      {
        id: 'file-wiring',
        path: 'src/routes/authRouter.ts',
        language: 'typescript',
        category: 'wiring',
        status: 'modified',
        additions: 3,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'router.post("/login", handleLogin);', change: 'added' }],
      },
      {
        id: 'file-core',
        path: 'src/core/authEngine.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 4,
        deletions: 1,
        lines: [{ lineNumber: 1, text: 'export function verifyToken() {}', change: 'added' }],
      },
    ];

    const doc = makeTestDoc(files, {
      assumptions: [
        {
          id: 'risk-core',
          statement: 'Token signature is checked before parsing claims.',
          category: 'security',
          severity: 'high',
          ifViolated: 'Forged tokens accepted.',
          guardOrMitigation: 'Verify HMAC first.',
          status: 'flagged',
          anchor: { fileId: 'file-core', startLine: 1 },
        },
        {
          id: 'risk-wiring',
          statement: 'Rate limiter wraps login route.',
          category: 'security',
          severity: 'high',
          ifViolated: 'Brute force possible.',
          guardOrMitigation: 'Apply limiter middleware.',
          status: 'flagged',
          anchor: { fileId: 'file-wiring', startLine: 1 },
        },
      ],
    });

    const { container } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-core"
          checkedFileIds={new Set()}
          onSelectFileId={onSelectFileId}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Search input is visible whenever files.length >= 2
    const fileSearchInput = screen.getByPlaceholderText(/filter files/i);
    expect(fileSearchInput).toBeTruthy();

    // Architectural category groups render in order: core -> wiring -> config -> test
    const groups = Array.from(container.querySelectorAll('[data-file-category-group]')).map((el) =>
      el.getAttribute('data-file-category-group')
    );
    expect(groups).toEqual(['core', 'wiring', 'config', 'test']);

    // Activate Critical filter (only file-core and file-wiring match)
    const filterGroup = screen.getByRole('group', { name: /filter changed files/i });
    fireEvent.click(within(filterGroup).getByRole('button', { name: /critical/i }));

    // ] navigates to next filtered file (file-wiring), skipping test & config
    fireEvent.keyDown(window, { key: ']' });
    expect(onSelectFileId).toHaveBeenLastCalledWith('file-wiring');

    // Another ] at end of filtered list stays on file-wiring (does not leak into non-critical files)
    const callCountBefore = onSelectFileId.mock.calls.length;
    fireEvent.keyDown(window, { key: ']' });
    expect(onSelectFileId).toHaveBeenCalledTimes(callCountBefore);

    // [ navigates back to file-core and updates aria-live="polite" announcement
    fireEvent.keyDown(window, { key: '[' });
    expect(onSelectFileId).toHaveBeenLastCalledWith('file-core');
    const liveStatus = container.querySelector('[data-diff-live-status="true"]');
    expect(liveStatus?.getAttribute('aria-live')).toBe('polite');
    expect(liveStatus?.textContent).toMatch(/authEngine\.ts/i);
  });

  it('disambiguates duplicate basenames with parent directory context while keeping unique basenames concise', () => {
    const files: CodeFile[] = [
      {
        id: 'f-auth-idx',
        path: 'src/auth/index.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 1,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'export const auth = true;', change: 'added' }],
      },
      {
        id: 'f-billing-idx',
        path: 'src/billing/index.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 1,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'export const billing = true;', change: 'added' }],
      },
      {
        id: 'f-unique',
        path: 'src/utils/formatters.ts',
        language: 'typescript',
        category: 'wiring',
        status: 'modified',
        additions: 1,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'export const fmt = (x: string) => x;', change: 'added' }],
      },
    ];

    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={makeTestDoc(files)}
          activeFileId="f-auth-idx"
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.getByText('auth/index.ts')).toBeTruthy();
    expect(screen.getByText('billing/index.ts')).toBeTruthy();
    expect(screen.getByText('formatters.ts')).toBeTruthy();
  });

  it('keeps reviewer in Diff Browser with an in-place notice when clicking a boundary belonging to the active file', () => {
    const onOpenAuditRisks = vi.fn();
    const file: CodeFile = {
      id: 'file-net',
      path: 'Source/Net/PacketSync.cpp',
      language: 'cpp',
      category: 'core',
      status: 'modified',
      additions: 2,
      deletions: 0,
      lines: [
        { lineNumber: 1, oldLineNumber: 1, text: 'void Sync() {', change: 'context' },
        { lineNumber: 2, text: '  SendPacket();', change: 'added' },
        { lineNumber: 3, oldLineNumber: 2, text: '}', change: 'context' },
      ],
    };

    const doc = makeTestDoc([file], {
      changeMap: {
        summary: 'Network boundary update.',
        blastRadius: 'high',
        subsystems: ['Networking'],
        boundaries: [
          {
            id: 'bnd-1',
            from: 'ClientMove',
            to: 'ServerMove',
            protocol: 'Unreal RPC',
            riskNote: 'Alters bit-packed payload layout.',
            severity: 'high',
            fileIds: ['file-net'],
          },
        ],
      },
    });

    const { container } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-net"
          onOpenAuditRisks={onOpenAuditRisks}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    fireEvent.click(screen.getByText(/ClientMove → ServerMove/i));
    expect(onOpenAuditRisks).not.toHaveBeenCalled();

    const notice = container.querySelector('[data-boundary-notice="true"]');
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toMatch(/ClientMove → ServerMove/i);
    expect(notice?.textContent).toMatch(/PacketSync\.cpp/i);
  });

  it('supports Alt+ArrowDown / Alt+ArrowUp hunk jumping with current/total counter, polite announcements, and input suppression', () => {
    const file: CodeFile = {
      id: 'file-hunks',
      path: 'src/engine/physics.ts',
      language: 'typescript',
      category: 'core',
      status: 'modified',
      additions: 3,
      deletions: 1,
      lines: makeMultiHunkLines(),
    };

    const { container } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={makeTestDoc([file])}
          activeFileId="file-hunks"
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const hunkCounter = container.querySelector('[data-hunk-counter="true"]');
    expect(hunkCounter?.textContent).toBe('3 hunks');

    // Alt+ArrowDown jumps to Hunk 1 of 3
    fireEvent.keyDown(window, { key: 'ArrowDown', altKey: true });
    expect(hunkCounter?.textContent).toBe('1 / 3 hunks');

    const viewportLive = container.querySelector('[data-viewport-status="true"]');
    expect(viewportLive?.getAttribute('aria-live')).toBe('polite');
    expect(viewportLive?.textContent).toMatch(/Hunk 1 of 3/i);

    // Alt+ArrowDown advances to Hunk 2 of 3
    fireEvent.keyDown(window, { key: 'ArrowDown', altKey: true });
    expect(hunkCounter?.textContent).toBe('2 / 3 hunks');

    // Alt+ArrowUp goes back to Hunk 1 of 3
    fireEvent.keyDown(window, { key: 'ArrowUp', altKey: true });
    expect(hunkCounter?.textContent).toBe('1 / 3 hunks');

    // Ignored when typing inside an input
    const input = document.createElement('input');
    document.body.appendChild(input);
    try {
      fireEvent.keyDown(input, { key: 'ArrowDown', altKey: true });
      expect(hunkCounter?.textContent).toBe('1 / 3 hunks');
    } finally {
      input.remove();
    }
  });

  it('folds unchanged context lines in Split diff by default, toggles cleanly via toolbar, and applies WCAG scroll-pt / >=24px target classes', () => {
    const file: CodeFile = {
      id: 'file-split-fold',
      path: 'src/engine/mover.ts',
      language: 'typescript',
      category: 'core',
      status: 'modified',
      additions: 3,
      deletions: 1,
      lines: makeMultiHunkLines(),
    };

    const { container } = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={makeTestDoc([file])}
          activeFileId="file-split-fold"
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // WCAG 2.2 AA Focus Not Obscured: scroll-pt-10 scroll-pb-12 on scrollable code container
    const scrollContainer = container.querySelector(
      '[data-scroll-primary="true"][data-scroll-label="Code"]'
    );
    expect(scrollContainer?.className).toContain('scroll-pt-10');
    expect(scrollContainer?.className).toContain('scroll-pb-12');

    // WCAG 2.5.8 target size classes on toolbar buttons
    const nextHunkBtn = screen.getByRole('button', { name: /next diff hunk/i });
    expect(nextHunkBtn.className).toContain('min-h-[24px]');
    expect(nextHunkBtn.className).toContain('min-w-[24px]');

    // Switch to Split mode: unchanged context lines are folded with separator headers
    fireEvent.click(screen.getByRole('button', { name: /^split$/i }));
    const foldHeaders = container.querySelectorAll('[data-split-fold-header="true"]');
    expect(foldHeaders.length).toBeGreaterThan(0);
    // Distant context line 10 (between hunk at line 5 and hunk at line 15) is folded
    expect(container.textContent).not.toContain('// context line 10');

    // Toggle "Show all" in toolbar to unfold all lines
    const toggleBtn = screen.getByRole('button', { name: /show all lines in split diff/i });
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggleBtn);

    expect(container.querySelectorAll('[data-split-fold-header="true"]').length).toBe(0);
    expect(container.textContent).toContain('// context line 10');

    // Toggle back to "Fold unchanged"
    const foldBtn = screen.getByRole('button', { name: /fold unchanged lines in split diff/i });
    expect(foldBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(foldBtn);
    expect(container.querySelectorAll('[data-split-fold-header="true"]').length).toBeGreaterThan(0);
  });

  it('handles outside-filter Prev/Next fallbacks, zero/one/multiple filtered matches, and normal boundaries in DiffControlBar', () => {
    const onSelectFileId = vi.fn();
    const files: CodeFile[] = [
      {
        id: 'file-core',
        path: 'src/core/authEngine.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 4,
        deletions: 1,
        lines: [{ lineNumber: 1, text: 'export function verifyToken() {}', change: 'added' }],
      },
      {
        id: 'file-wiring',
        path: 'src/routes/authRouter.ts',
        language: 'typescript',
        category: 'wiring',
        status: 'modified',
        additions: 3,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'router.post("/login", handleLogin);', change: 'added' }],
      },
      {
        id: 'file-cfg',
        path: 'config/settings.json',
        language: 'json',
        category: 'config',
        status: 'modified',
        additions: 1,
        deletions: 0,
        lines: [{ lineNumber: 1, text: '{ "enabled": true }', change: 'added' }],
      },
    ];

    const doc = makeTestDoc(files, {
      assumptions: [
        {
          id: 'risk-core',
          statement: 'Token signature is checked before parsing claims.',
          category: 'security',
          severity: 'high',
          ifViolated: 'Forged tokens accepted.',
          guardOrMitigation: 'Verify HMAC first.',
          status: 'flagged',
          anchor: { fileId: 'file-core', startLine: 1 },
        },
        {
          id: 'risk-wiring',
          statement: 'Rate limiter wraps login route.',
          category: 'security',
          severity: 'high',
          ifViolated: 'Brute force possible.',
          guardOrMitigation: 'Apply limiter middleware.',
          status: 'flagged',
          anchor: { fileId: 'file-wiring', startLine: 1 },
        },
      ],
    });

    const renderView = (activeFileId: string) =>
      render(
        <ClarityTooltipProvider>
          <DiffBrowserView
            doc={doc}
            activeFileId={activeFileId}
            checkedFileIds={new Set()}
            onSelectFileId={onSelectFileId}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

    // 1. Normal boundaries across 3 files (core -> wiring -> cfg)
    const { rerender } = renderView('file-core');
    const navGroup = screen.getByRole('group', { name: /file navigation/i });
    const getPrev = () => within(navGroup).getByRole('button', { name: /previous file/i });
    const getNext = () => within(navGroup).getByRole('button', { name: /next file/i });

    expect(navGroup.textContent).toMatch(/file\s*1\s*of\s*\/?\s*3/i);
    expect((getPrev() as HTMLButtonElement).disabled).toBe(true);
    expect((getNext() as HTMLButtonElement).disabled).toBe(false);

    // Middle file: both enabled
    rerender(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-wiring"
          checkedFileIds={new Set()}
          onSelectFileId={onSelectFileId}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(navGroup.textContent).toMatch(/file\s*2\s*of\s*\/?\s*3/i);
    expect((getPrev() as HTMLButtonElement).disabled).toBe(false);
    expect((getNext() as HTMLButtonElement).disabled).toBe(false);

    // Last file: Prev enabled, Next disabled
    rerender(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-cfg"
          checkedFileIds={new Set()}
          onSelectFileId={onSelectFileId}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(navGroup.textContent).toMatch(/file\s*3\s*of\s*\/?\s*3/i);
    expect((getPrev() as HTMLButtonElement).disabled).toBe(false);
    expect((getNext() as HTMLButtonElement).disabled).toBe(true);

    // 2. Outside-filter with multiple matches (Critical filter -> 2 matches: file-core, file-wiring; active is file-cfg)
    const filterGroup = screen.getByRole('group', { name: /filter changed files/i });
    fireEvent.click(within(filterGroup).getByRole('button', { name: /critical/i }));

    expect(navGroup.textContent).toMatch(/outside filter/i);
    expect(navGroup.textContent).toMatch(/2\s*matches/i);
    expect(navGroup.textContent).not.toMatch(/file\s*0\s*of/i);
    expect((getPrev() as HTMLButtonElement).disabled).toBe(false);
    expect((getNext() as HTMLButtonElement).disabled).toBe(false);

    // Clicking Next jumps to first filtered match (file-core)
    fireEvent.click(getNext());
    expect(onSelectFileId).toHaveBeenLastCalledWith('file-core');
    expect(navGroup.textContent).toMatch(/file\s*1\s*of\s*\/?\s*2/i);
    expect((getPrev() as HTMLButtonElement).disabled).toBe(true);
    expect((getNext() as HTMLButtonElement).disabled).toBe(false);

    // Return to outside-filter file-cfg and click Prev -> jumps to last filtered match (file-wiring)
    rerender(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-core"
          checkedFileIds={new Set()}
          onSelectFileId={onSelectFileId}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    rerender(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-cfg"
          checkedFileIds={new Set()}
          onSelectFileId={onSelectFileId}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(navGroup.textContent).toMatch(/outside filter/i);
    fireEvent.click(getPrev());
    expect(onSelectFileId).toHaveBeenLastCalledWith('file-wiring');
    expect(navGroup.textContent).toMatch(/file\s*2\s*of\s*\/?\s*2/i);
    expect((getPrev() as HTMLButtonElement).disabled).toBe(false);
    expect((getNext() as HTMLButtonElement).disabled).toBe(true);

    // 3. Outside-filter with single match (search "authEngine" while file-wiring is active)
    const fileSearchInput = screen.getByPlaceholderText(/filter files/i);
    fireEvent.change(fileSearchInput, { target: { value: 'authEngine' } });

    expect(navGroup.textContent).toMatch(/outside filter/i);
    expect(navGroup.textContent).toMatch(/1\s*match(?!es)/i);
    expect((getPrev() as HTMLButtonElement).disabled).toBe(false);
    expect((getNext() as HTMLButtonElement).disabled).toBe(false);

    // Clicking Next enters the single match, disabling both Prev and Next
    fireEvent.click(getNext());
    expect(onSelectFileId).toHaveBeenLastCalledWith('file-core');
    expect(navGroup.textContent).toMatch(/file\s*1\s*of\s*\/?\s*1/i);
    expect((getPrev() as HTMLButtonElement).disabled).toBe(true);
    expect((getNext() as HTMLButtonElement).disabled).toBe(true);

    // 4. Zero matches: both disabled and clearly labeled
    fireEvent.change(fileSearchInput, { target: { value: 'does-not-exist-xyz' } });

    expect(navGroup.textContent).toMatch(/no matches/i);
    expect(navGroup.textContent).not.toMatch(/file\s*0\s*of/i);
    expect((getPrev() as HTMLButtonElement).disabled).toBe(true);
    expect((getNext() as HTMLButtonElement).disabled).toBe(true);
  });
});
