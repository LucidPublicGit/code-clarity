// @vitest-environment happy-dom
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AISettings, ClarityDocument, CodeFile } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { AIAgentDrawer, type BridgeTools } from '@/components/AIAgentDrawer';
import { FlowGraphView } from '@/components/FlowGraphView';
import { FlowGraphCanvas } from '@/components/flow/FlowGraphCanvas';
import { computeFlowGraphLayout } from '@/components/flow/flowLayout';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { DiffFileTreePane } from '@/components/diff/DiffFileTreePane';

const OFFLINE_TOOLS: BridgeTools = {
  git: false,
  p4: false,
  gh: false,
  claude: false,
  codex: false,
  gemini: false,
};

function makeSettings(overrides: Partial<AISettings> = {}): AISettings {
  return {
    provider: 'demo',
    apiKey: '',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    useLocalBridge: true,
    ...overrides,
  };
}

function makeDiffFiles(): [CodeFile, CodeFile] {
  const first: CodeFile = {
    id: 'file-alpha',
    path: 'src/core/alphaEngine.ts',
    language: 'typescript',
    category: 'core',
    status: 'modified',
    summary: 'Updates alpha threshold.',
    additions: 1,
    deletions: 1,
    lines: [
      { lineNumber: 1, oldLineNumber: 1, text: 'export function runAlpha() {', change: 'context' },
      { lineNumber: 2, oldLineNumber: 2, text: '  const threshold = 10;', change: 'context' },
      { lineNumber: 3, oldLineNumber: 3, text: '  return threshold + 1;', change: 'removed' },
      { lineNumber: 3, text: '  return threshold + 2;', change: 'added' },
      { lineNumber: 4, oldLineNumber: 4, text: '}', change: 'context' },
    ],
  };

  const second: CodeFile = {
    id: 'file-beta',
    path: 'src/wiring/betaRoute.ts',
    language: 'typescript',
    category: 'wiring',
    status: 'modified',
    summary: 'Calls runAlpha from beta route.',
    additions: 1,
    deletions: 0,
    lines: [
      { lineNumber: 1, oldLineNumber: 1, text: 'export function handleBeta() {', change: 'context' },
      { lineNumber: 2, oldLineNumber: 2, text: '  const ok = true;', change: 'context' },
      { lineNumber: 3, oldLineNumber: 3, text: '  if (!ok) return 0;', change: 'context' },
      { lineNumber: 4, text: '  return runAlpha();', change: 'added' },
      { lineNumber: 5, oldLineNumber: 4, text: '}', change: 'context' },
    ],
  };

  return [first, second];
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Round 3 Fix 2 — AI Drawer Promote-Group Escape Isolation', () => {
  it('closes only the open Promote group on element Escape and Base UI document Escape, restores trigger focus, and closes drawer on subsequent Escape', async () => {
    const onClose = vi.fn();

    render(
      <AIAgentDrawer
        open={true}
        doc={{ ...SAMPLE_UNREAL_CL, id: 'round3-promote-escape-doc' }}
        settings={makeSettings()}
        bridgeOnline={false}
        bridgeTools={OFFLINE_TOOLS}
        isAuthorMode={true}
        queuedPrompt={null}
        onClose={onClose}
        onUpdateSettings={vi.fn()}
        onSaveReplyToQa={vi.fn()}
        onProposeConceptFromText={vi.fn()}
        onPromoteRisk={vi.fn()}
        onScanProposals={vi.fn()}
      />
    );

    const drawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });

    // Trigger a demo reply so AssistantReplyActions with Promote renders
    fireEvent.click(within(drawer).getByRole('button', { name: 'Find edge cases' }));
    const promoteBtn = await within(drawer).findByRole('button', { name: 'Promote' });
    expect(promoteBtn.getAttribute('aria-expanded')).toBe('false');

    // 1. Open Promote -> group marked with data-cc-ai-promote-open="true"
    fireEvent.click(promoteBtn);
    expect(promoteBtn.getAttribute('aria-expanded')).toBe('true');
    const promoteGroup = within(drawer).getByRole('group', { name: 'Promote reply actions' });
    expect(promoteGroup.getAttribute('data-cc-ai-promote-open')).toBe('true');

    // Element-level Escape inside the Promote group closes ONLY the group and restores focus to Promote trigger
    const flagTodoBtn = within(promoteGroup).getByRole('button', { name: 'Flag as TODO' });
    flagTodoBtn.focus();
    fireEvent.keyDown(flagTodoBtn, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
    expect(promoteBtn.getAttribute('aria-expanded')).toBe('false');
    expect(within(drawer).queryByRole('group', { name: 'Promote reply actions' })).toBeNull();
    expect(document.activeElement).toBe(promoteBtn);

    // 2. Re-open Promote and press Escape via Base UI document-level Escape (cancels Drawer.Root escape-key dismissal)
    fireEvent.click(promoteBtn);
    expect(
      within(drawer)
        .getByRole('group', { name: 'Promote reply actions' })
        .getAttribute('data-cc-ai-promote-open')
    ).toBe('true');

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
    expect(promoteBtn.getAttribute('aria-expanded')).toBe('false');
    expect(within(drawer).queryByRole('group', { name: 'Promote reply actions' })).toBeNull();
    expect(document.activeElement).toBe(promoteBtn);

    // 3. Pressing Escape again when neither Settings nor Promote is open closes AIAgentDrawer normally
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Round 3 Fix 2 — Single Authoritative FlowGraph Spatial Keyboard Handler', () => {
  it('FlowGraphView handles zoom/fit/center strictly once per keypress while FlowGraphCanvas does not duplicate spatial shortcuts', () => {
    const { container, unmount } = render(
      <ClarityTooltipProvider>
        <FlowGraphView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId={SAMPLE_UNREAL_CL.traces[0].id}
          activeStepIndex={6}
          onJumpToDebugger={vi.fn()}
          onJumpToConcept={vi.fn()}
          onAskAboutBlock={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const canvasSection = container.querySelector<HTMLElement>(
      'section[data-scroll-label="Flow Graph"]'
    )!;
    Object.defineProperty(canvasSection, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(canvasSection, 'clientHeight', { configurable: true, value: 260 });
    const scrollToSpy = vi.fn();
    canvasSection.scrollTo = scrollToSpy;

    const zoomReadout = () =>
      screen.getByRole('button', { name: 'Reset zoom to 100 percent' }).textContent;

    const activeNode = screen.getByRole('button', { name: /^Step 7 of 8: / });
    activeNode.focus();

    // Pressing keys on the focused node inside FlowGraphCanvas triggers FlowGraphView's single window handler once
    fireEvent.keyDown(activeNode, { key: '+' });
    expect(zoomReadout()).toBe('115%');
    fireEvent.keyDown(activeNode, { key: '=' });
    expect(zoomReadout()).toBe('130%');
    fireEvent.keyDown(activeNode, { key: '-' });
    expect(zoomReadout()).toBe('115%');
    fireEvent.keyDown(activeNode, { key: '0' });
    expect(zoomReadout()).toBe('100%');

    fireEvent.keyDown(activeNode, { key: 'c' });
    expect(scrollToSpy).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(activeNode, { key: 'f' });
    expect(zoomReadout()).toBe('25%');

    unmount();

    // Standalone FlowGraphCanvas no longer duplicates +/-/0/f/c spatial shortcuts,
    // while keeping node-level Arrow/Home/End navigation intact
    const trace = SAMPLE_UNREAL_CL.traces[0];
    const layout = computeFlowGraphLayout([trace], false);
    const onZoomChange = vi.fn();
    const onSelect = vi.fn();
    const canvasRef = createRef<HTMLElement | null>();

    render(
      <FlowGraphCanvas
        canvasRef={canvasRef}
        layout={layout}
        zoom={1}
        onZoomChange={onZoomChange}
        selected={{ traceId: trace.id, stepId: trace.steps[0].id }}
        selectedEntry={{ trace, step: trace.steps[0], stepIndex: 0 }}
        onSelect={onSelect}
        fileById={new Map(SAMPLE_UNREAL_CL.files.map((f) => [f.id, f]))}
        showInlineCode={false}
        traceFilter="all"
        inspectorOpen={false}
      />
    );

    const firstNode = screen.getByRole('button', { name: new RegExp(`^Step 1 of ${trace.steps.length}:`) });
    firstNode.focus();

    for (const key of ['+', '=', '-', '_', '0', 'f', 'c']) {
      fireEvent.keyDown(firstNode, { key });
    }
    expect(onZoomChange).not.toHaveBeenCalled();

    // ArrowRight still moves to Step 2 cleanly
    fireEvent.keyDown(firstNode, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledWith({ traceId: trace.id, stepId: trace.steps[1].id });
  });
});

describe('Round 3 Fix 2 — Diff Browser C Default-Line Fallback & File-Filter Escape', () => {
  it('pressing C in DiffBrowserView without clicking/focusing a line opens the inline Q&A composer using getDefaultNoteLine, including right after switching files', () => {
    const [alphaFile, betaFile] = makeDiffFiles();
    const doc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      id: 'round3-diff-c-fallback',
      files: [alphaFile, betaFile],
      assumptions: [],
      qa: [],
      changeMap: undefined,
    };

    render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId={alphaFile.id}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // Immediately press 'c' with no line clicked/focused -> falls back to first changed line (line 3)
    fireEvent.keyDown(window, { key: 'c' });
    expect(screen.getByText(/Add Code Note at/i)).toBeTruthy();
    expect(screen.getByText(/alphaEngine\.ts:3/i)).toBeTruthy();

    // Close the inline composer
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(screen.queryByText(/Add Code Note at/i)).toBeNull();

    // Switch to second file with ']', then immediately press 'c' -> opens composer at betaRoute.ts:4
    fireEvent.keyDown(window, { key: ']' });
    fireEvent.keyDown(window, { key: 'c' });
    expect(screen.getByText(/Add Code Note at/i)).toBeTruthy();
    expect(screen.getByText(/betaRoute\.ts:4/i)).toBeTruthy();
  });

  it('pressing Escape in DiffFileTreePane file filter clears a non-empty filter query (stopping propagation) and blurs on a second Escape', () => {
    const [alphaFile, betaFile] = makeDiffFiles();
    const parentEscapeSpy = vi.fn();

    render(
      <div
        onKeyDown={(e) => {
          if (e.key === 'Escape') parentEscapeSpy();
        }}
      >
        <DiffFileTreePane
          files={[alphaFile, betaFile]}
          activeFile={alphaFile}
          fileMetaById={new Map()}
          showLeftRail={true}
          mobilePane="files"
          onSelectFile={vi.fn()}
        />
      </div>
    );

    const filterInput = screen.getByRole('textbox', {
      name: 'Filter changed files',
    }) as HTMLInputElement;

    filterInput.focus();
    expect(document.activeElement).toBe(filterInput);

    // Type a filter narrowing to betaRoute.ts
    fireEvent.change(filterInput, { target: { value: 'beta' } });
    expect(filterInput.value).toBe('beta');
    expect(screen.queryByTitle('src/core/alphaEngine.ts')).toBeNull();
    expect(screen.getByTitle('src/wiring/betaRoute.ts')).toBeTruthy();

    // First Escape clears the query, restores full file list, stops propagation, and keeps focus on input
    fireEvent.keyDown(filterInput, { key: 'Escape' });
    expect(filterInput.value).toBe('');
    expect(parentEscapeSpy).not.toHaveBeenCalled();
    expect(screen.getByTitle('src/core/alphaEngine.ts')).toBeTruthy();
    expect(document.activeElement).toBe(filterInput);

    // Second Escape when already empty blurs the filter input
    fireEvent.keyDown(filterInput, { key: 'Escape' });
    expect(document.activeElement).not.toBe(filterInput);
  });
});
