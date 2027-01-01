// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile, CodeLine, DebugTrace } from '@shared/schema';
import { TraceStepEditor } from '@/components/TraceStepEditor';
import {
  CallStackFramesSection,
  InlineAnnotationsSection,
  WatchVariablesSection,
  WhatIfBranchesSection,
} from '@/components/debugger/TraceEditorSubforms';
import { LineMetaBadges } from '@/components/debugger/LineMetaBadges';

function makeEditorDoc(overrides?: { needsRecheck?: boolean; recheckReason?: string }): ClarityDocument {
  const file1Lines: CodeLine[] = Array.from({ length: 30 }, (_, i) => ({
    lineNumber: i + 1,
    oldLineNumber: i + 1,
    text: `const value_${i + 1} = ${i + 1};`,
    change: i === 5 ? 'added' : 'context',
  }));
  const file2Lines: CodeLine[] = Array.from({ length: 20 }, (_, i) => ({
    lineNumber: i + 1,
    oldLineNumber: i + 1,
    text: `export function helper_${i + 1}() { return ${i + 1}; }`,
    change: 'context',
  }));

  return {
    id: 'doc-wave2-editor',
    version: '1.0',
    title: 'Wave 2 Editor UX Verification',
    summary: 'Verifies progressive disclosure, recheck behavior, and universal placeholders.',
    source: { kind: 'git', repo: 'acme/app', branch: 'main', commit: 'abc1234' },
    files: [
      {
        id: 'file-main',
        path: 'src/core/scheduler.ts',
        language: 'typescript',
        status: 'modified',
        summary: 'Core scheduler logic',
        additions: 1,
        deletions: 0,
        lines: file1Lines,
      },
      {
        id: 'file-helper',
        path: 'src/core/helpers.ts',
        language: 'typescript',
        status: 'modified',
        summary: 'Helper functions',
        additions: 0,
        deletions: 0,
        lines: file2Lines,
      },
    ],
    traces: [
      {
        id: 'trace-primary',
        title: 'Primary Execution Path',
        badge: '2 Steps',
        description: 'Walks through request scheduling and retry guard.',
        steps: [
          {
            id: 'step-1',
            title: 'Evaluate readiness gate',
            phase: 'Guard',
            fileId: 'file-main',
            startLine: 5,
            endLine: 10,
            narrative: 'Checks readiness and retry budget before dispatching work.',
            whyThisMatters: 'Prevents duplicate work when retries are exhausted.',
            needsRecheck: overrides?.needsRecheck,
            recheckReason: overrides?.recheckReason,
            watches: [
              { name: 'isReady', value: 'true', previousValue: 'false', changed: true, type: 'boolean' },
              { name: 'retryCount', value: '1', type: 'number' },
            ],
            branches: [
              {
                id: 'branch-1',
                label: 'What if retries are exhausted?',
                condition: '!isReady || retryCount > 0',
                targetTraceId: 'trace-fallback',
                targetStepId: 'step-fb-1',
                tone: 'warning',
              },
            ],
            callStack: [
              { fn: 'dispatchTask', fileId: 'file-main', fileName: 'scheduler.ts', line: 5, module: 'core' },
              { fn: 'runQueue', fileId: 'file-helper', fileName: 'helpers.ts', line: 2, module: 'core' },
            ],
            inlineAnnotations: [
              { line: 6, label: 'state.updated = true', tone: 'mutated' },
            ],
            checkPrompt: {
              kind: 'mcq',
              question: 'What happens when retryCount hits the ceiling?',
              expectedAnswer: 'The task routes to the fallback queue.',
              options: [
                { id: 'opt-1', label: 'Routes to fallback queue', isCorrect: true },
                { id: 'opt-2', label: 'Loops indefinitely', isCorrect: false },
              ],
            },
            linkedConceptIds: ['concept-1'],
            linkedQaIds: ['qa-1'],
          },
          {
            id: 'step-2',
            title: 'Commit scheduled state',
            phase: 'Commit',
            fileId: 'file-main',
            startLine: 12,
            endLine: 15,
            narrative: 'Persists updated queue cursor.',
            whyThisMatters: 'Guarantees at-least-once handoff.',
            watches: [],
            callStack: [
              { fn: 'commitCursor', fileId: 'file-main', fileName: 'scheduler.ts', line: 12 },
            ],
          },
        ],
      },
      {
        id: 'trace-fallback',
        title: 'Fallback Path',
        badge: '1 Step',
        description: 'Handles exhausted retry budgets.',
        steps: [
          {
            id: 'step-fb-1',
            title: 'Enqueue dead-letter item',
            phase: 'Fallback',
            fileId: 'file-helper',
            startLine: 1,
            endLine: 4,
            narrative: 'Moves item to fallback queue.',
            whyThisMatters: 'Avoids blocking healthy jobs.',
            watches: [],
            callStack: [],
          },
        ],
      },
    ],
    concepts: [
      {
        id: 'concept-1',
        title: 'Retry Budget Isolation',
        category: 'Resilience',
        difficulty: 'foundational',
        tldr: 'Keeps failed items from starving healthy traffic.',
        whyItMattersHere: 'Caps retry latency in scheduler.ts.',
        relatedFiles: ['src/core/scheduler.ts'],
        blocks: [],
      },
    ],
    qa: [
      {
        id: 'qa-1',
        question: 'Why does retryCount increment before dispatch?',
        answer: 'Ensures crash recovery never exceeds the configured retry limit.',
        tags: ['retries'],
      },
    ],
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Improvement #9 — Progressive Disclosure in TraceStepEditor, LineMetaBadges Parity & Global Visual Calm', () => {
  it('1. keeps Core Step Details expanded upfront while collapsing all 6 secondary sections with live count badges and light backdrop', () => {
    const doc = makeEditorDoc();

    function ControlledEditor() {
      const [trace, setTrace] = useState<DebugTrace>(doc.traces[0]);
      return (
        <TraceStepEditor
          doc={{ ...doc, traces: [trace, doc.traces[1]] }}
          trace={trace}
          stepIndex={0}
          onUpdateTrace={setTrace}
          onClose={vi.fn()}
        />
      );
    }

    render(<ControlledEditor />);

    // Backdrop is lightened without heavy backdrop-blur-sm obscuring code line numbers
    const backdrop = document.querySelector('.cc-animate-fade');
    expect(backdrop).not.toBeNull();
    expect(backdrop?.className).toContain('bg-[var(--cc-scrim)]/45');
    expect(backdrop?.className).not.toContain('backdrop-blur-sm');

    // Core Step Details is expanded directly upfront (not inside a <details>)
    const coreSection = document.querySelector('[data-editor-section="core-step-details"]');
    expect(coreSection).not.toBeNull();
    expect(coreSection?.tagName).toBe('SECTION');
    expect(within(coreSection as HTMLElement).getByText('Core Step Details')).toBeTruthy();
    expect((screen.getByDisplayValue('Evaluate readiness gate') as HTMLInputElement).closest('details')).toBeNull();
    expect((screen.getByDisplayValue('Guard') as HTMLInputElement).closest('details')).toBeNull();
    expect(screen.getByLabelText('Start line (1–30)').closest('details')).toBeNull();
    expect(screen.getByLabelText('End line').closest('details')).toBeNull();

    // Trace Scenario Settings is collapsed at top
    const scenarioDetails = document.querySelector(
      'details[data-editor-section="scenario-settings"]'
    ) as HTMLDetailsElement | null;
    expect(scenarioDetails).not.toBeNull();
    expect(scenarioDetails?.open).toBe(false);

    // All 6 secondary sections are collapsed <details> accordions with live count/status badges
    const expectedSecondary: Array<{ id: string; title: string; badge: string }> = [
      { id: 'watch-variables', title: 'Watch Variables', badge: '2' },
      { id: 'what-if-branches', title: 'What-If Branches', badge: '1' },
      { id: 'call-stack-frames', title: 'Call Stack Frames', badge: '2' },
      { id: 'line-callouts', title: 'Line Callouts', badge: '1' },
      { id: 'comprehension-check', title: 'Comprehension Check', badge: 'On · MCQ' },
      { id: 'linked-references', title: 'Linked References', badge: '2' },
    ];

    for (const sec of expectedSecondary) {
      const details = document.querySelector(
        `details[data-editor-section="${sec.id}"]`
      ) as HTMLDetailsElement | null;
      expect(details, `missing <details> for ${sec.id}`).not.toBeNull();
      expect(details?.open, `${sec.id} should be collapsed by default`).toBe(false);

      const summary = details!.querySelector('summary');
      expect(summary?.textContent).toContain(sec.title);

      const badge = details!.querySelector(`[data-section-badge="${sec.id}"]`);
      expect(badge?.textContent).toBe(sec.badge);
    }

    // Expanding Watch Variables reveals its inputs and live-updates the badge when adding a watch
    const watchDetails = document.querySelector(
      'details[data-editor-section="watch-variables"]'
    ) as HTMLDetailsElement;
    const watchSummary = watchDetails.querySelector('summary')!;
    fireEvent.click(watchSummary);
    expect(watchDetails.open).toBe(true);

    const watch1Name = within(watchDetails).getByLabelText('Watch 1 variable name') as HTMLInputElement;
    expect(watch1Name.value).toBe('isReady');

    fireEvent.click(within(watchDetails).getByRole('button', { name: /Add Watch/i }));
    expect(watchDetails.querySelector('[data-section-badge="watch-variables"]')?.textContent).toBe('3');
    expect(within(watchDetails).getByLabelText('Watch 3 variable name')).toBeTruthy();

    // Toggling Comprehension Check off updates badge to Off
    const checkDetails = document.querySelector(
      'details[data-editor-section="comprehension-check"]'
    ) as HTMLDetailsElement;
    fireEvent.click(checkDetails.querySelector('summary')!);
    expect(checkDetails.open).toBe(true);
    fireEvent.click(within(checkDetails).getByLabelText('Enable comprehension check'));
    expect(checkDetails.querySelector('[data-section-badge="comprehension-check"]')?.textContent).toBe('Off');
  });

  it('2. preserves needsRecheck when editing step title, and clears it on Mark Checked or line changes', () => {
    // 2a. Title edit preserves needsRecheck; Mark Checked clears it
    const docA = makeEditorDoc({
      needsRecheck: true,
      recheckReason: 'Lines 5–10 changed in commit deadbeef.',
    });
    const updatesA: DebugTrace[] = [];

    function HarnessA() {
      const [trace, setTrace] = useState<DebugTrace>(docA.traces[0]);
      return (
        <TraceStepEditor
          doc={{ ...docA, traces: [trace, docA.traces[1]] }}
          trace={trace}
          stepIndex={0}
          onUpdateTrace={(next) => {
            updatesA.push(next);
            setTrace(next);
          }}
          onClose={vi.fn()}
        />
      );
    }

    const viewA = render(<HarnessA />);

    expect(screen.getByText('Needs Re-check')).toBeTruthy();
    expect(screen.getByText('Lines 5–10 changed in commit deadbeef.')).toBeTruthy();
    const markCheckedBtn = screen.getByRole('button', { name: /Mark Checked/i });
    expect(markCheckedBtn).toBeTruthy();

    // Fix a typo in the step title -> needsRecheck and recheckReason MUST remain intact
    const titleInput = screen.getByDisplayValue('Evaluate readiness gate') as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: 'Evaluate readiness gate (updated)' } });

    expect(updatesA.length).toBeGreaterThanOrEqual(1);
    const afterTitleEdit = updatesA[updatesA.length - 1].steps[0];
    expect(afterTitleEdit.title).toBe('Evaluate readiness gate (updated)');
    expect(afterTitleEdit.needsRecheck).toBe(true);
    expect(afterTitleEdit.recheckReason).toBe('Lines 5–10 changed in commit deadbeef.');
    expect(screen.getByRole('button', { name: /Mark Checked/i })).toBeTruthy();

    // Clicking Mark Checked explicitly clears needsRecheck & recheckReason
    fireEvent.click(screen.getByRole('button', { name: /Mark Checked/i }));
    const afterMarkChecked = updatesA[updatesA.length - 1].steps[0];
    expect(afterMarkChecked.needsRecheck).toBeUndefined();
    expect(afterMarkChecked.recheckReason).toBeUndefined();
    expect(screen.queryByRole('button', { name: /Mark Checked/i })).toBeNull();

    viewA.unmount();

    // 2b. Editing startLine / endLine automatically clears needsRecheck
    const docB = makeEditorDoc({
      needsRecheck: true,
      recheckReason: 'Line range shifted after refactor.',
    });
    const updatesB: DebugTrace[] = [];

    function HarnessB() {
      const [trace, setTrace] = useState<DebugTrace>(docB.traces[0]);
      return (
        <TraceStepEditor
          doc={{ ...docB, traces: [trace, docB.traces[1]] }}
          trace={trace}
          stepIndex={0}
          onUpdateTrace={(next) => {
            updatesB.push(next);
            setTrace(next);
          }}
          onClose={vi.fn()}
        />
      );
    }

    render(<HarnessB />);
    expect(screen.getByRole('button', { name: /Mark Checked/i })).toBeTruthy();

    const startInput = screen.getByLabelText('Start line (1–30)') as HTMLInputElement;
    fireEvent.change(startInput, { target: { value: '7' } });
    fireEvent.blur(startInput);

    expect(updatesB.length).toBe(1);
    expect(updatesB[0].steps[0].startLine).toBe(7);
    expect(updatesB[0].steps[0].needsRecheck).toBeUndefined();
    expect(updatesB[0].steps[0].recheckReason).toBeUndefined();
    expect(screen.queryByRole('button', { name: /Mark Checked/i })).toBeNull();
  });

  it('3. uses universal language-agnostic placeholders in TraceEditorSubforms (no hardcoded Unreal/C++ examples)', () => {
    const doc = makeEditorDoc();

    const { container } = render(
      <div>
        <WatchVariablesSection
          watches={[{ name: 'status', value: 'ok' }]}
          keys={['w-1']}
          onAdd={vi.fn()}
          onUpdate={vi.fn()}
          onRemove={vi.fn()}
        />
        <WhatIfBranchesSection
          branches={[
            {
              id: 'b-1',
              label: 'Fallback branch',
              condition: '',
              targetTraceId: doc.traces[0].id,
            },
          ]}
          fallbackKeys={['b-1']}
          availableTraces={doc.traces}
          onAdd={vi.fn()}
          onUpdate={vi.fn()}
          onRemove={vi.fn()}
        />
        <CallStackFramesSection
          frames={[{ fn: 'dispatchTask', fileId: 'file-main', fileName: 'scheduler.ts', line: 5 }]}
          keys={['f-1']}
          files={doc.files}
          onAdd={vi.fn()}
          onUpdate={vi.fn()}
          onRemove={vi.fn()}
        />
        <InlineAnnotationsSection
          annotations={[{ line: 6, label: '', tone: 'mutated' }]}
          keys={['a-1']}
          fileBounds={{ min: 1, max: 30 }}
          onAdd={vi.fn()}
          onUpdate={vi.fn()}
          onRemove={vi.fn()}
        />
      </div>
    );

    const watchTypeInput = screen.getByLabelText('Watch 1 type') as HTMLInputElement;
    const branchCondInput = screen.getByLabelText('Branch 1 condition') as HTMLInputElement;
    const frameModInput = screen.getByLabelText('Call stack frame 1 module') as HTMLInputElement;
    const calloutLabelInput = screen.getByLabelText('Line callout 1 label') as HTMLInputElement;

    expect(watchTypeInput.placeholder).toBe('Type (e.g. string | number)');
    expect(branchCondInput.placeholder).toBe('Condition expression (e.g. !isReady || retryCount > 0)');
    expect(frameModInput.placeholder).toBe('Module (optional, e.g. core)');
    expect(calloutLabelInput.placeholder).toBe('Callout note (e.g. state.updated = true)');

    const html = container.innerHTML;
    expect(html).not.toContain('FVector');
    expect(html).not.toContain('bCanDash');
    expect(html).not.toContain('bWantsDash');
    expect(html).not.toContain('e.g. Engine');
  });

  it('4. renders Add Note (not Add Q&A) on LineMetaBadges selected-line action bar across unified, split, and removed lines', () => {
    const file: CodeFile = {
      id: 'file-badges',
      path: 'src/core/scheduler.ts',
      language: 'typescript',
      status: 'modified',
      additions: 1,
      deletions: 1,
      lines: [
        { lineNumber: 12, text: 'return dispatch(task);', change: 'added' },
        { lineNumber: 12, oldLineNumber: 11, text: 'return legacyDispatch(task);', change: 'removed' },
      ],
    };

    for (const variant of ['unified', 'split'] as const) {
      const onOpenInlineQa = vi.fn();
      const { unmount } = render(
        <LineMetaBadges
          file={file}
          line={file.lines[0]}
          isSelectedLine={true}
          variant={variant}
          onPeekRisk={vi.fn()}
          onPeekQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onOpenInlineQa={onOpenInlineQa}
        />
      );

      const addNoteBtn = screen.getByRole('button', { name: /^Add Note$/i });
      expect(addNoteBtn).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Add Q&A/i })).toBeNull();

      fireEvent.click(addNoteBtn);
      expect(onOpenInlineQa).toHaveBeenCalledTimes(1);
      expect(onOpenInlineQa).toHaveBeenCalledWith(
        expect.objectContaining({ file, lineNumber: 12 })
      );
      unmount();
    }

    // Removed line keeps descriptive accessible label using "Add Note" terminology
    const onOpenInlineQaRemoved = vi.fn();
    render(
      <LineMetaBadges
        file={file}
        line={file.lines[1]}
        isSelectedLine={true}
        variant="unified"
        onPeekRisk={vi.fn()}
        onPeekQa={vi.fn()}
        onAskAboutCode={vi.fn()}
        onOpenInlineQa={onOpenInlineQaRemoved}
      />
    );

    const removedAddNoteBtn = screen.getByRole('button', { name: 'Add Note for removed line 11' });
    expect(removedAddNoteBtn.textContent).toContain('Add Note');
    expect(removedAddNoteBtn.getAttribute('title')).toBe('Add Note anchored to line 11 (removed)');
    expect(screen.queryByRole('button', { name: /Add Q&A/i })).toBeNull();
  });

  it('5. refines src/index.css with .cc-meta-tag, 11px .cc-eyebrow/.cc-kbd, and coarse-pointer 36px .cc-touch-pill without regressing themes or reduced motion', () => {
    const css = readFileSync(resolve(__dirname, '../src/index.css'), 'utf8');

    // Static metadata pill helper .cc-meta-tag exists in both dark and light themes
    expect(css).toMatch(/\.cc-meta-tag\s*\{[^}]*border:\s*1px solid var\(--cc-border-subtle\)/);
    expect(css).toMatch(/\[data-theme="light"\]\s+\.cc-meta-tag\s*\{/);

    // .cc-eyebrow and .cc-kbd enforce crisp 11px readability floor
    expect(css).toMatch(/\.cc-eyebrow\s*\{[^}]*font-size:\s*11px;/);
    expect(css).toMatch(/\.cc-kbd\s*\{[^}]*font-size:\s*11px;/);

    // Coarse-pointer media query keeps .cc-touch-target & .cc-touch-btn at 44px while tuning .cc-touch-pill to 36px
    const coarseMatch = css.match(/@media\s*\(pointer:\s*coarse\)\s*\{([\s\S]*?)\n\}/);
    expect(coarseMatch).not.toBeNull();
    const coarseBlock = coarseMatch![1];
    expect(coarseBlock).toMatch(/\.cc-touch-target\s*\{[^}]*min-height:\s*44px;/);
    expect(coarseBlock).toMatch(/\.cc-touch-btn\s*\{[^}]*min-height:\s*44px;/);
    expect(coarseBlock).toMatch(/\.cc-touch-pill\s*\{[^}]*min-height:\s*36px;/);
    expect(coarseBlock).not.toMatch(/\.cc-touch-pill\s*\{[^}]*min-height:\s*44px;/);

    // Dark (:root) and Light ([data-theme="light"]) core tokens remain intact
    const lightIdx = css.indexOf('[data-theme="light"]');
    expect(lightIdx).toBeGreaterThan(0);
    const darkRoot = css.slice(0, lightIdx);
    const lightBlock = css.slice(lightIdx);
    for (const token of ['--cc-bg-surface', '--cc-border-subtle', '--cc-text-primary', '--cc-scrim']) {
      expect(darkRoot).toContain(token);
      expect(lightBlock).toContain(token);
    }

    // prefers-reduced-motion rule remains intact
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/);
  });
});
