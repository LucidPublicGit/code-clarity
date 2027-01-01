// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile, CodeLine } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { clearDocRecallMap } from '@/lib/recallStore';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { DebuggerView } from '@/components/DebuggerView';
import { DiffFileTreePane } from '@/components/diff/DiffFileTreePane';
import { DebuggerModals } from '@/components/debugger/DebuggerModals';

function buildMultiHunkFile(id = 'file-multi-hunk'): CodeFile {
  const lines: CodeLine[] = [];
  for (let i = 1; i <= 34; i++) {
    if (i === 1) {
      lines.push({ lineNumber: i, oldLineNumber: i, text: 'export function alphaWorker() {', change: 'context' });
    } else if (i === 5) {
      lines.push({ lineNumber: i, oldLineNumber: i, text: '  const speed = 10;', change: 'removed' });
      lines.push({ lineNumber: i, text: '  const speed = 24;', change: 'added' });
    } else if (i === 20) {
      lines.push({ lineNumber: i, oldLineNumber: i, text: 'export function betaWorker() {', change: 'context' });
    } else if (i === 25) {
      lines.push({ lineNumber: i, oldLineNumber: i, text: '  const timeout = 100;', change: 'removed' });
      lines.push({ lineNumber: i, text: '  const timeout = 250;', change: 'added' });
    } else {
      lines.push({ lineNumber: i, oldLineNumber: i, text: `  // context line ${i}`, change: 'context' });
    }
  }
  return {
    id,
    path: 'src/workers/multiHunk.ts',
    language: 'typescript',
    status: 'modified',
    category: 'core',
    summary: 'Two separated hunks in one file',
    additions: 2,
    deletions: 2,
    lines,
  };
}

function buildSingleHunkFile(id = 'file-single-hunk'): CodeFile {
  return {
    id,
    path: 'src/workers/singleHunk.ts',
    language: 'typescript',
    status: 'modified',
    category: 'wiring',
    summary: 'One compact hunk in one file',
    additions: 1,
    deletions: 1,
    lines: [
      { lineNumber: 1, oldLineNumber: 1, text: 'export function boot() {', change: 'context' },
      { lineNumber: 2, oldLineNumber: 2, text: '  return 1;', change: 'removed' },
      { lineNumber: 2, text: '  return 2;', change: 'added' },
      { lineNumber: 3, oldLineNumber: 3, text: '}', change: 'context' },
    ],
  };
}

function buildFocusedDoc(): ClarityDocument {
  const multiFile = buildMultiHunkFile();
  const singleFile = buildSingleHunkFile();

  return {
    ...SAMPLE_UNREAL_CL,
    id: 'doc-ux-simplify-wave1',
    files: [multiFile, singleFile],
    assumptions: [
      {
        id: 'risk-multi',
        statement: 'Speed increase must remain clamped on worker sync',
        severity: 'high',
        status: 'unverified',
        ifViolated: 'Worker overshoots budget',
        guardOrMitigation: 'Verify clamp in alphaWorker',
        anchor: {
          fileId: multiFile.id,
          filePath: multiFile.path,
          startLine: 5,
          label: 'multiHunk.ts:5',
        },
      },
      {
        id: 'risk-single',
        statement: 'Boot return code changes health probe behavior',
        severity: 'high',
        status: 'flagged',
        ifViolated: 'Health check fails',
        guardOrMitigation: 'Update probe expectation',
        anchor: {
          fileId: singleFile.id,
          filePath: singleFile.path,
          startLine: 2,
          label: 'singleHunk.ts:2',
        },
      },
    ],
    qa: [
      {
        id: 'qa-multi',
        question: 'Why was speed raised from 10 to 24?',
        answer: 'Matches 60Hz tick stride.',
        askedBy: 'Reviewer',
        role: 'local',
        status: 'answered',
        tags: ['code-anchored'],
        createdAt: '2026-01-01T00:00:00Z',
        anchor: {
          fileId: multiFile.id,
          filePath: multiFile.path,
          startLine: 5,
          label: 'multiHunk.ts:5',
        },
      },
    ],
    traces: [
      {
        id: 'trace-ux-1',
        title: 'Worker Execution Path',
        badge: 'Happy Path',
        description: 'Steps through alphaWorker and betaWorker',
        steps: [
          {
            id: 'step-with-check',
            phase: 'Compute',
            title: 'Apply updated speed',
            fileId: multiFile.id,
            startLine: 5,
            endLine: 5,
            narrative: 'Applies the updated worker speed constant.',
            whyThisMatters: 'Higher speed shifts the per-tick distance budget.',
            watches: [
              { name: 'speed', value: '24', previousValue: '10', changed: true, scope: 'local' },
            ],
            callStack: [
              { fn: 'alphaWorker', fileId: multiFile.id, fileName: 'multiHunk.ts', line: 5 },
            ],
            checkPrompt: {
              question: 'What is the new value of speed?',
              expectedAnswer: 'Speed increases from 10 to 24.',
              hint: 'Check line 5 in alphaWorker.',
            },
          },
          {
            id: 'step-no-check',
            phase: 'Timeout',
            title: 'Update timeout threshold',
            fileId: multiFile.id,
            startLine: 25,
            endLine: 25,
            narrative: 'Updates the worker timeout.',
            whyThisMatters: 'Prevents premature retries under load.',
            watches: [
              { name: 'timeout', value: '250', previousValue: '100', changed: true, scope: 'local' },
            ],
            callStack: [
              { fn: 'betaWorker', fileId: multiFile.id, fileName: 'multiHunk.ts', line: 25 },
            ],
          },
          {
            id: 'step-pinpoint',
            phase: 'Verify',
            title: 'Locate timeout update',
            fileId: multiFile.id,
            startLine: 25,
            endLine: 25,
            narrative: 'Find where timeout is updated.',
            whyThisMatters: 'Ensures retries wait long enough.',
            watches: [],
            callStack: [
              { fn: 'betaWorker', fileId: multiFile.id, fileName: 'multiHunk.ts', line: 25 },
            ],
            checkPrompt: {
              question: 'Click the line that sets the new timeout value.',
              expectedAnswer: 'Line 25 raises timeout to 250ms.',
              hint: 'Look inside betaWorker.',
              pinpoint: {
                fileId: multiFile.id,
                targetLines: [25],
                tolerance: 0,
              },
            },
          },
        ],
      },
    ],
  };
}

afterEach(() => {
  cleanup();
  clearDocRecallMap('doc-ux-simplify-wave1');
  clearDocRecallMap(SAMPLE_UNREAL_CL.id);
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('UX Simplify Wave 1 — Diff & Debugger Chrome, Triage Colocation & Recall Collisions', () => {
  it('1. hides Change-Heat Minimap in Debugger mode and on 1-hunk Diff files, and shows it on multi-hunk Diff files', () => {
    const doc = buildFocusedDoc();

    // Multi-hunk file in Diff Browser -> Minimap IS shown
    const diffMulti = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-multi-hunk"
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(diffMulti.queryByTestId('hunk-navigation-strip')).not.toBeNull();
    // Hunk jump counter popover control stays visible in Diff mode
    expect(diffMulti.container.querySelector('[data-hunk-counter="true"]')).not.toBeNull();
    diffMulti.unmount();

    // Single-hunk file in Diff Browser -> Minimap is HIDDEN across all screen sizes
    const diffSingle = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-single-hunk"
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(diffSingle.queryByTestId('hunk-navigation-strip')).toBeNull();
    expect(diffSingle.container.querySelector('[data-hunk-counter="true"]')).not.toBeNull();
    diffSingle.unmount();

    // Multi-hunk file in Debugger mode -> Minimap is HIDDEN and diff-specific Split/hunk nav are tucked away
    const dbg = render(
      <ClarityTooltipProvider>
        <DebuggerView
          doc={doc}
          activeTraceId="trace-ux-1"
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
    expect(dbg.queryByTestId('hunk-navigation-strip')).toBeNull();
    expect(dbg.container.querySelector('[data-hunk-counter="true"]')).not.toBeNull();
    expect(dbg.queryByRole('button', { name: /^Split$/i })).toBeNull();
    expect(dbg.getByRole('button', { name: /^Full$/i })).toBeTruthy();
    expect(dbg.getByRole('button', { name: /^Diff$/i })).toBeTruthy();
  });

  it('2. colocates Mark Reviewed and Needs Follow-Up in CodeViewportToolbar and toggles them mutually exclusively (and DiffFileTreePane avoids duplicate follow-up icon + pill)', () => {
    const doc = buildFocusedDoc();

    function DiffHarness() {
      const [checked, setChecked] = useState<Set<string>>(() => new Set());
      const [followUp, setFollowUp] = useState<Set<string>>(() => new Set());

      const toggleReviewed = (fileId: string) => {
        setChecked((prev) => {
          const next = new Set(prev);
          if (next.has(fileId)) next.delete(fileId);
          else {
            next.add(fileId);
            setFollowUp((fu) => {
              const nextFu = new Set(fu);
              nextFu.delete(fileId);
              return nextFu;
            });
          }
          return next;
        });
      };

      const toggleFollowUp = (fileId: string) => {
        setFollowUp((prev) => {
          const next = new Set(prev);
          if (next.has(fileId)) next.delete(fileId);
          else {
            next.add(fileId);
            setChecked((chk) => {
              const nextChk = new Set(chk);
              nextChk.delete(fileId);
              return nextChk;
            });
          }
          return next;
        });
      };

      return (
        <ClarityTooltipProvider>
          <DiffBrowserView
            doc={doc}
            activeFileId="file-multi-hunk"
            checkedFileIds={checked}
            needsFollowUpFileIds={followUp}
            onToggleFileReviewed={toggleReviewed}
            onToggleNeedsFollowUp={toggleFollowUp}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
    }

    render(<DiffHarness />);

    const viewportToolbar = screen.getByTestId('code-viewport-toolbar');
    const triageGroup = within(viewportToolbar).getByTestId('file-triage-controls');

    const markReviewedBtn = within(triageGroup).getByRole('button', { name: /mark reviewed/i });
    const followUpBtn = within(triageGroup).getByRole('button', { name: /needs follow-up/i });

    // Only one Needs Follow-Up button exists (not duplicated in DiffControlBar)
    expect(screen.getAllByRole('button', { name: /^Needs Follow-Up$/i })).toHaveLength(1);

    // Toggle Needs Follow-Up ON
    expect(markReviewedBtn.getAttribute('aria-pressed')).toBe('false');
    expect(followUpBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(followUpBtn);
    expect(followUpBtn.getAttribute('aria-pressed')).toBe('true');
    expect(markReviewedBtn.getAttribute('aria-pressed')).toBe('false');

    // Toggle Mark Reviewed ON -> clears Needs Follow-Up
    fireEvent.click(markReviewedBtn);
    expect(markReviewedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(followUpBtn.getAttribute('aria-pressed')).toBe('false');

    // Toggle Needs Follow-Up back ON -> clears Reviewed
    fireEvent.click(followUpBtn);
    expect(followUpBtn.getAttribute('aria-pressed')).toBe('true');
    expect(markReviewedBtn.getAttribute('aria-pressed')).toBe('false');

    // Verify DiffFileTreePane card shows ONLY one compact Follow-Up pill (no redundant AlertCircle svg)
    const fileTree = document.getElementById('diff-pane-files')!;
    const activeCard = within(fileTree).getByTitle('src/workers/multiHunk.ts');
    expect(activeCard.querySelectorAll('[data-file-followup-pill="true"]')).toHaveLength(1);
    expect(activeCard.querySelector('.lucide-circle-alert')).toBeNull();
    expect(activeCard.querySelector('.lucide-alert-circle')).toBeNull();
  });

  it('3. visibly disables Play in DebuggerControlBar with helpful label when predictMode is active', () => {
    const doc = buildFocusedDoc();

    function DbgHarness() {
      const [stepIdx, setStepIdx] = useState(0);
      return (
        <ClarityTooltipProvider>
          <DebuggerView
            doc={doc}
            activeTraceId="trace-ux-1"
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

    const playBtnBefore = screen.getByRole('button', { name: /start auto-play/i }) as HTMLButtonElement;
    expect(playBtnBefore.disabled).toBe(false);

    // Enable Predict Mode
    fireEvent.click(screen.getByRole('button', { name: /^Predict$/i }));

    const blockedPlayBtn = screen.getByRole('button', {
      name: /turn off predict mode to auto-play/i,
    }) as HTMLButtonElement;
    expect(blockedPlayBtn.disabled).toBe(true);
    expect(blockedPlayBtn.getAttribute('title')).toMatch(/turn off predict mode to auto-play/i);

    // Turning Predict Mode off re-enables Play
    fireEvent.click(screen.getByRole('button', { name: /^Predict$/i }));
    const reenabledPlayBtn = screen.getByRole('button', { name: /start auto-play/i }) as HTMLButtonElement;
    expect(reenabledPlayBtn.disabled).toBe(false);
  });

  it('4. suppresses duplicate Predict Mode · State Masked card on steps with checkPrompt, reveals step state cleanly, and eliminates the 3-way pinpoint split + search/pinpoint banner stacking', () => {
    const doc = buildFocusedDoc();

    function DbgHarness({ initialStep = 0 }: { initialStep?: number }) {
      const [stepIdx, setStepIdx] = useState(initialStep);
      return (
        <ClarityTooltipProvider>
          <DebuggerView
            doc={doc}
            activeTraceId="trace-ux-1"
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

    const { container } = render(<DbgHarness initialStep={0} />);

    // Enable Predict Mode on step 0 (which HAS checkPrompt)
    fireEvent.click(screen.getByRole('button', { name: /^Predict$/i }));

    // Predict & Verify card is shown, and duplicate "Predict Mode · State Masked" card is SUPPRESSED
    expect(screen.getByText(/Predict & Verify/i)).toBeTruthy();
    expect(screen.queryByText(/Predict Mode · State Masked/i)).toBeNull();
    // Why callout is masked until revealed
    expect(screen.queryByText(/Higher speed shifts the per-tick distance budget/i)).toBeNull();

    // Clicking Reveal Answer inside Predict & Verify unlocks BOTH answer and step state
    fireEvent.click(screen.getByRole('button', { name: /Reveal Answer/i }));
    expect(screen.getByText(/Speed increases from 10 to 24/i)).toBeTruthy();
    expect(screen.getByText(/Higher speed shifts the per-tick distance budget/i)).toBeTruthy();

    // Advancing to step 1 (NO checkPrompt) shows the single Predict Mode · State Masked card
    fireEvent.click(screen.getByRole('button', { name: /Next Step/i }));
    expect(screen.getByText(/Predict Mode · State Masked/i)).toBeTruthy();

    // Advance to step 2 (pinpoint checkPrompt), turn off Predict Mode, test Search vs Pinpoint mutual exclusivity and resolved feedback deduplication
    fireEvent.click(screen.getByRole('button', { name: /^Predict$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Next Step/i }));

    // Open search first, then start pinpoint -> search closes and pinpoint banner takes over cleanly
    fireEvent.click(screen.getByRole('button', { name: /find in file/i }));
    expect(screen.getByRole('search', { name: /find in current file/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Pinpoint in Code/i }));
    expect(screen.queryByRole('search', { name: /find in current file/i })).toBeNull();
    expect(container.querySelector('[data-pinpoint-banner="true"]')).not.toBeNull();

    // Opening search while pinpointing hides the pinpoint banner so both never stack
    fireEvent.click(screen.getByRole('button', { name: /find in file/i }));
    expect(screen.getByRole('search', { name: /find in current file/i })).toBeTruthy();
    expect(container.querySelector('[data-pinpoint-banner="true"]')).toBeNull();

    // Closing search restores the active picking pinpoint banner
    fireEvent.click(screen.getByRole('button', { name: /close search/i }));
    expect(container.querySelector('[data-pinpoint-banner="true"]')).not.toBeNull();

    // Answering the pinpoint on line 25 dismisses the picking banner and shows explanation ONCE (not duplicated in UnifiedDiffPane)
    fireEvent.click(screen.getByRole('button', { name: /^Line 25:/i }));
    expect(container.querySelector('[data-pinpoint-banner="true"]')).toBeNull();
    expect(container.querySelector('[data-pinpoint-feedback]')).toBeNull();
    expect(screen.getAllByText(/Line 25 raises timeout to 250ms\./i)).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^Got it$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Review again$/i })).toBeTruthy();
  });

  it('5. standardizes All Files, All Risks, Notes / Add Note labels, calmer hunk headers, and distinct Focus Lines icon/label (not Crosshair)', () => {
    const doc = buildFocusedDoc();

    // 5a. DiffBrowserView: All Files, All Risks, Notes, Add Note, and calmer hunk headers
    const diffView = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-multi-hunk"
          onOpenAuditRisks={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const diffInspector = document.getElementById('diff-pane-inspector')!;
    expect(within(diffInspector).getByRole('button', { name: /All Files/i })).toBeTruthy();
    expect(within(diffInspector).queryByText(/All CL/i)).toBeNull();
    expect(within(diffInspector).getByRole('button', { name: /^All Risks$/i })).toBeTruthy();
    expect(within(diffInspector).queryByText(/Audit Risks/i)).toBeNull();
    expect(within(diffInspector).getByRole('button', { name: /^Add Note$/i })).toBeTruthy();
    expect(within(diffInspector).getByRole('button', { name: /Open in Q&A/i })).toBeTruthy();

    // Calmer hunk header prefers symbolContext · Lstart–Lend and hides @@ behind title tooltip
    const hunkHeaders = diffView.container.querySelectorAll('[data-diff-hunk-header="true"]');
    expect(hunkHeaders.length).toBeGreaterThanOrEqual(2);
    expect(hunkHeaders[0].textContent).toContain('function alphaWorker');
    expect(hunkHeaders[0].textContent).toMatch(/L\d+–L\d+/);
    expect(hunkHeaders[0].textContent).not.toContain('@@');
    expect(hunkHeaders[0].querySelector('[title*="@@ -"]')).not.toBeNull();

    // Hover/focus reveal wrapper on per-hunk Ask AI / Add Note actions
    const hoverActions = hunkHeaders[0].querySelector('[data-hunk-hover-actions="true"]');
    expect(hoverActions).not.toBeNull();
    expect(hoverActions?.className).toContain('group-hover/hunk:opacity-100');
    expect(hoverActions?.className).toContain('group-focus-within/hunk:opacity-100');

    // Line hover quick action uses "Add Note" (not "Add Q&A")
    const codeRow = diffView.container.querySelector('[data-code-row-idx]')!;
    fireEvent.mouseEnter(codeRow.parentElement!.parentElement!);
    expect(screen.queryByRole('button', { name: /Add Q&A/i })).toBeNull();

    // Opening Add Note modal shows "Add Code Note" and "Save Note"
    fireEvent.click(within(diffInspector).getByRole('button', { name: /^Add Note$/i }));
    expect(screen.getByText(/Add Code Note at/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Save Note$/i })).toBeTruthy();

    diffView.unmount();

    // 5b. DebuggerView: Focus Lines label with Focus icon (not Crosshair), Notes & All Risks in Inspector
    const dbgView = render(
      <ClarityTooltipProvider>
        <DebuggerView
          doc={doc}
          activeTraceId="trace-ux-1"
          activeStepIndex={0}
          onOpenAuditRisks={vi.fn()}
          onSelectTrace={vi.fn()}
          onSelectStep={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const focusLinesBtn = dbgView.getByRole('button', { name: /^Focus Lines$/i });
    expect(focusLinesBtn).toBeTruthy();
    expect(dbgView.queryByRole('button', { name: /^Spotlight$/i })).toBeNull();
    expect(dbgView.queryByRole('button', { name: /^Focus Step$/i })).toBeNull();
    expect(focusLinesBtn.querySelector('.lucide-crosshair')).toBeNull();
    expect(focusLinesBtn.querySelector('.lucide-focus')).not.toBeNull();

    const dbgInspector = document.getElementById('debugger-pane-inspector')!;
    expect(within(dbgInspector).getByRole('button', { name: /All Risks/i })).toBeTruthy();
    expect(within(dbgInspector).getByRole('button', { name: /Notes/i })).toBeTruthy();
    expect(within(dbgInspector).queryByText(/Anchored Q&A/i)).toBeNull();

    dbgView.unmount();

    // 5c. DebuggerModals: Risk peek uses "All Risks" (not "Open in Audit Matrix"), Q&A peek uses "Open in Q&A"
    render(
      <DebuggerModals
        docId={doc.id}
        peekConcept={null}
        peekRisk={doc.assumptions![0]}
        peekQa={null}
        inlineQaDraft={null}
        onCloseConcept={vi.fn()}
        onCloseRisk={vi.fn()}
        onCloseQa={vi.fn()}
        onCloseInlineQa={vi.fn()}
        onChangeInlineQa={vi.fn()}
        onSaveInlineQa={vi.fn()}
        onJumpToConcept={vi.fn()}
        onJumpToQa={vi.fn()}
        onOpenAuditRisks={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: /^All Risks$/i })).toBeTruthy();
    expect(screen.queryByText(/Open in Audit Matrix/i)).toBeNull();
  });

  it('keeps DiffFileTreePane standalone follow-up badge compact with no redundant AlertCircle icon', () => {
    const file = buildSingleHunkFile();
    render(
      <DiffFileTreePane
        files={[file]}
        activeFile={file}
        checkedFileIds={new Set()}
        needsFollowUpFileIds={new Set([file.id])}
        fileMetaById={new Map([[file.id, { criticalCount: 0, notesCount: 0 }]])}
        showLeftRail={true}
        mobilePane="files"
        onSelectFile={vi.fn()}
      />
    );
    const card = screen.getByTitle(file.path);
    expect(within(card).getByText('Follow-Up')).toBeTruthy();
    expect(card.querySelector('.lucide-circle-alert')).toBeNull();
    expect(card.querySelector('.lucide-alert-circle')).toBeNull();
  });

  it('preserves accessible keyboard shortcuts ([, ], Cmd/Ctrl+F, ArrowLeft/ArrowRight/Space/R)', () => {
    const doc = buildFocusedDoc();

    const diffView = render(
      <ClarityTooltipProvider>
        <DiffBrowserView
          doc={doc}
          activeFileId="file-multi-hunk"
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onAddQaAtLine={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const navGroup = diffView.getByRole('group', { name: /file navigation/i });
    expect(navGroup.textContent).toMatch(/1.*2/);

    // ] advances to next file, [ returns to previous file
    fireEvent.keyDown(window, { key: ']' });
    expect(navGroup.textContent).toMatch(/2.*2/);
    fireEvent.keyDown(window, { key: '[' });
    expect(navGroup.textContent).toMatch(/1.*2/);

    // Cmd/Ctrl+F opens in-file search
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    expect(diffView.getByRole('search', { name: /find in current file/i })).toBeTruthy();
    diffView.unmount();

    // Debugger shortcuts: ArrowRight, ArrowLeft, R, Space
    function DbgShortcutsHarness() {
      const [stepIdx, setStepIdx] = useState(0);
      return (
        <ClarityTooltipProvider>
          <DebuggerView
            doc={doc}
            activeTraceId="trace-ux-1"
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

    render(<DbgShortcutsHarness />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { name: /Update timeout threshold/i })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByRole('heading', { name: /Apply updated speed/i })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'r' });
    expect(screen.getByRole('heading', { name: /Apply updated speed/i })).toBeTruthy();

    // Space starts/pauses auto-play when Predict Mode is off
    fireEvent.keyDown(window, { key: ' ' });
    expect(screen.getByRole('button', { name: /pause auto-play/i }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(window, { key: ' ' });
    expect(screen.getByRole('button', { name: /start auto-play/i }).getAttribute('aria-pressed')).toBe('false');
  });
});
