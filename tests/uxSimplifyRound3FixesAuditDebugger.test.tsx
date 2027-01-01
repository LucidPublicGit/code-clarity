// @vitest-environment happy-dom
import { createRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile, ConceptBreakdown, DebugTrace } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import {
  CallStackFramesSection,
  InlineAnnotationsSection,
  WatchVariablesSection,
  WhatIfBranchesSection,
} from '@/components/debugger/TraceEditorSubforms';
import { ViewportToolsCluster } from '@/components/debugger/CodeViewportToolbar';
import { DebuggerModals } from '@/components/debugger/DebuggerModals';
import { DEFAULT_RECHECK_REASON } from '@/components/debugger/types';
import { DecisionsTab } from '@/components/readiness/DecisionsTab';
import { BlastRadiusTab } from '@/components/readiness/BlastRadiusTab';
import { RevisionMultiplesMatrix } from '@/components/readiness/RevisionMultiplesMatrix';
import type { FileIndex } from '@/components/readiness/types';

function makeFileIndex(files: CodeFile[]): FileIndex {
  const byId = new Map<string, CodeFile>();
  const byPath = new Map<string, CodeFile>();
  const byBaseNameLower = new Map<string, CodeFile>();
  for (const f of files) {
    byId.set(f.id, f);
    byPath.set(f.path, f);
    const parts = f.path.split(/[/\\]/);
    const base = (parts[parts.length - 1] || f.path).toLowerCase();
    if (!byBaseNameLower.has(base)) {
      byBaseNameLower.set(base, f);
    }
  }
  return { byId, byPath, byBaseNameLower };
}

function makeDoc(): ClarityDocument {
  const files: CodeFile[] = [
    {
      id: 'file-core',
      path: 'src/core/engine.ts',
      language: 'typescript',
      status: 'modified',
      category: 'core',
      summary: 'Core retry engine.',
      additions: 12,
      deletions: 4,
      lines: [
        { lineNumber: 1, text: 'export function runEngine() {', change: 'context' },
        { lineNumber: 2, text: '  return true;', change: 'added' },
        { lineNumber: 3, text: '}', change: 'context' },
      ],
    },
    {
      id: 'file-wiring',
      path: 'src/routes/entry.ts',
      language: 'typescript',
      status: 'modified',
      category: 'wiring',
      summary: 'Route handler wiring.',
      additions: 3,
      deletions: 1,
      lines: [{ lineNumber: 1, text: 'export const entry = 1;', change: 'added' }],
    },
  ];

  const traces: DebugTrace[] = [
    {
      id: 'trace-1',
      title: 'Primary Flow',
      badge: '1 Step',
      description: 'Main path.',
      steps: [
        {
          id: 'step-1',
          title: 'Run engine',
          phase: 'Execute',
          fileId: 'file-core',
          startLine: 1,
          endLine: 3,
          narrative: 'Executes core logic.',
          whyThisMatters: 'Verifies invariant.',
          callStack: [],
          watches: [],
        },
      ],
    },
  ];

  return {
    ...SAMPLE_UNREAL_CL,
    id: 'doc-round3-audit-debugger',
    files,
    traces,
    decisions: [],
    changeMap: {
      summary: 'Scoped engine update.',
      blastRadius: 'low',
      subsystems: ['Core'],
      boundaries: [],
    },
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Round 3 Fix Packet R3-C — Audit & Debugger Plain Language, Decisions Disclosure, TraceEditorSubforms De-Duplication, Focus Lines & Concept Peek Parity', () => {
  it('1. de-duplicates expanded TraceEditorSubforms accordion headings, removes 0-item dashed empty-state boxes, and renders Title Case scope labels', () => {
    const doc = makeDoc();

    // 1a. Populated sections: no repeated heading+count inside expanded <details> body & Title Case watch scopes
    const { unmount } = render(
      <div>
        <WatchVariablesSection
          watches={[{ name: 'retries', value: '3', scope: 'net' }]}
          keys={['w-1']}
          onAdd={vi.fn()}
          onUpdate={vi.fn()}
          onRemove={vi.fn()}
        />
        <WhatIfBranchesSection
          branches={[
            {
              id: 'b-1',
              label: 'Fallback path',
              condition: 'retries === 0',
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
          frames={[{ fn: 'runEngine', fileId: 'file-core', fileName: 'engine.ts', line: 2 }]}
          keys={['f-1']}
          files={doc.files}
          onAdd={vi.fn()}
          onUpdate={vi.fn()}
          onRemove={vi.fn()}
        />
        <InlineAnnotationsSection
          annotations={[{ line: 2, label: 'Updated flag', tone: 'info' }]}
          keys={['a-1']}
          fileBounds={{ min: 1, max: 3 }}
          onAdd={vi.fn()}
          onUpdate={vi.fn()}
          onRemove={vi.fn()}
        />
      </div>
    );

    const sections: Array<{ id: string; duplicateHeading: string; addButton: RegExp }> = [
      { id: 'watch-variables', duplicateHeading: 'Watch Variables (1)', addButton: /Add Watch Variable/i },
      { id: 'what-if-branches', duplicateHeading: 'What-If Branches (1)', addButton: /Add What-If Branch/i },
      { id: 'call-stack-frames', duplicateHeading: 'Call Stack Frames (1)', addButton: /Add Stack Frame/i },
      { id: 'line-callouts', duplicateHeading: 'Line Callouts (1)', addButton: /Add Line Callout/i },
    ];

    for (const sec of sections) {
      const details = document.querySelector(
        `details[data-editor-section="${sec.id}"]`
      ) as HTMLDetailsElement;
      expect(details).not.toBeNull();
      fireEvent.click(details.querySelector('summary')!);
      expect(details.open).toBe(true);
      // Summary carries title + count badge, while expanded body never repeats "Title (N)"
      expect(within(details).queryByText(sec.duplicateHeading)).toBeNull();
      expect(within(details).getByRole('button', { name: sec.addButton })).toBeTruthy();
    }

    // Watch Variable scope <option> labels are Title Case while keeping schema values intact
    const scopeSelect = screen.getByLabelText('Watch 1 scope') as HTMLSelectElement;
    expect(scopeSelect.value).toBe('net');
    const scopeOptions = Array.from(scopeSelect.options).map((o) => ({
      value: o.value,
      label: o.textContent,
    }));
    expect(scopeOptions).toEqual([
      { value: '', label: 'Scope (optional)' },
      { value: 'local', label: 'Local' },
      { value: 'member', label: 'Member' },
      { value: 'net', label: 'Network' },
      { value: 'global', label: 'Global' },
    ]);

    unmount();

    // 1b. Empty (0-item) sections: no dashed empty-state box, no repeated "Title (0)", direct sleek Add buttons
    const onAddWatch = vi.fn();
    const onAddBranch = vi.fn();
    const onAddFrame = vi.fn();
    const onAddCallout = vi.fn();

    const { container } = render(
      <div>
        <WatchVariablesSection
          watches={[]}
          keys={[]}
          onAdd={onAddWatch}
          onUpdate={vi.fn()}
          onRemove={vi.fn()}
        />
        <WhatIfBranchesSection
          branches={[]}
          fallbackKeys={[]}
          availableTraces={doc.traces}
          onAdd={onAddBranch}
          onUpdate={vi.fn()}
          onRemove={vi.fn()}
        />
        <CallStackFramesSection
          frames={[]}
          keys={[]}
          files={doc.files}
          onAdd={onAddFrame}
          onUpdate={vi.fn()}
          onRemove={vi.fn()}
        />
        <InlineAnnotationsSection
          annotations={[]}
          keys={[]}
          fileBounds={{ min: 1, max: 3 }}
          onAdd={onAddCallout}
          onUpdate={vi.fn()}
          onRemove={vi.fn()}
        />
      </div>
    );

    expect(container.querySelectorAll('.border-dashed')).toHaveLength(0);
    expect(screen.queryByText(/Watch Variables \(0\)/)).toBeNull();
    expect(screen.queryByText(/What-If Branches \(0\)/)).toBeNull();
    expect(screen.queryByText(/Call Stack Frames \(0\)/)).toBeNull();
    expect(screen.queryByText(/Line Callouts \(0\)/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Add Watch Variable/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add What-If Branch/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add Stack Frame/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add Line Callout/i }));
    expect(onAddWatch).toHaveBeenCalledTimes(1);
    expect(onAddBranch).toHaveBeenCalledTimes(1);
    expect(onAddFrame).toHaveBeenCalledTimes(1);
    expect(onAddCallout).toHaveBeenCalledTimes(1);
  });

  it('2. progressively discloses the 5 optional Rejected Alternative inputs in DecisionsTab Add Decision and resets cleanly on cancel/submit', () => {
    const initialDoc = makeDoc();

    function DecisionsHarness() {
      const [doc, setDoc] = useState(initialDoc);
      return <DecisionsTab doc={doc} isAuthorMode={true} onUpdateDoc={setDoc} />;
    }

    render(<DecisionsHarness />);

    // Open Add Decision form
    fireEvent.click(screen.getAllByRole('button', { name: /Add Decision/i })[0]);

    // All 5 optional Rejected Alternative inputs are hidden initially behind the disclosure toggle
    expect(screen.queryByLabelText('Rejected alternative name')).toBeNull();
    expect(screen.queryByLabelText('Rejected alternative summary')).toBeNull();
    expect(screen.queryByLabelText('Rejected alternative pros (comma-separated)')).toBeNull();
    expect(screen.queryByLabelText('Rejected alternative cons (comma-separated)')).toBeNull();
    expect(screen.queryByLabelText('Reason alternative was rejected')).toBeNull();

    const addAltBtn = screen.getByRole('button', {
      name: /Add Rejected Alternative \(optional\)/i,
    });
    expect(addAltBtn.getAttribute('aria-expanded')).toBe('false');

    // Clicking the disclosure toggle reveals all 5 optional inputs + Remove Alternative button
    fireEvent.click(addAltBtn);
    expect(screen.getByLabelText('Rejected alternative name')).toBeTruthy();
    expect(screen.getByLabelText('Rejected alternative summary')).toBeTruthy();
    expect(screen.getByLabelText('Rejected alternative pros (comma-separated)')).toBeTruthy();
    expect(screen.getByLabelText('Rejected alternative cons (comma-separated)')).toBeTruthy();
    expect(screen.getByLabelText('Reason alternative was rejected')).toBeTruthy();

    // Typing an alternative then clicking Cancel resets the toggle & clears the alternative draft
    fireEvent.change(screen.getByLabelText('Rejected alternative name'), {
      target: { value: 'Polling loop' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));

    // Re-opening Add Decision starts with the 5 inputs hidden again
    fireEvent.click(screen.getAllByRole('button', { name: /Add Decision/i })[0]);
    expect(screen.queryByLabelText('Rejected alternative name')).toBeNull();

    // Expanding again confirms the draft was cleared, and clicking Remove Alternative collapses it cleanly
    fireEvent.click(screen.getByRole('button', { name: /Add Rejected Alternative \(optional\)/i }));
    expect((screen.getByLabelText('Rejected alternative name') as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Remove Alternative/i }));
    expect(screen.queryByLabelText('Rejected alternative name')).toBeNull();

    // Submitting a decision with a disclosed alternative persists it and resets the toggle on next open
    fireEvent.change(screen.getByLabelText(/Decision Title \*/i), {
      target: { value: 'Use bounded retry queue' },
    });
    fireEvent.change(screen.getByLabelText(/Chosen Approach \*/i), {
      target: { value: 'Cap in-flight retries at 5.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add Rejected Alternative \(optional\)/i }));
    fireEvent.change(screen.getByLabelText('Rejected alternative name'), {
      target: { value: 'Unbounded retries' },
    });
    fireEvent.change(screen.getByLabelText('Reason alternative was rejected'), {
      target: { value: 'Risks memory exhaustion during outages.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Decision/i }));

    expect(screen.getByText('Use bounded retry queue')).toBeTruthy();
    expect(screen.getByText('Unbounded retries')).toBeTruthy();

    // Opening Add Decision again starts cleanly collapsed
    fireEvent.click(screen.getByRole('button', { name: /^Add Decision$/i }));
    expect(screen.queryByLabelText('Rejected alternative name')).toBeNull();
  });

  it('3. displays Title Case layer options (Core Logic, Wiring & Headers, Tests, Config) in BlastRadiusTab edit mode while keeping schema values', () => {
    const initialDoc = makeDoc();
    let updatedDoc = initialDoc;

    function BlastRadiusHarness() {
      const [doc, setDoc] = useState(initialDoc);
      return (
        <BlastRadiusTab
          doc={doc}
          isAuthorMode={true}
          fileIndex={makeFileIndex(doc.files)}
          onUpdateDoc={(updater) => {
            setDoc((prev) => {
              const next = updater(prev);
              updatedDoc = next;
              return next;
            });
          }}
          onJumpToFile={vi.fn()}
        />
      );
    }

    render(<BlastRadiusHarness />);

    fireEvent.click(screen.getByRole('button', { name: /Edit Map/i }));
    const layerSelect = screen.getByLabelText('Layer for engine.ts') as HTMLSelectElement;
    expect(layerSelect.value).toBe('core');

    const options = Array.from(layerSelect.options).map((o) => ({
      value: o.value,
      label: o.textContent,
    }));
    expect(options).toEqual([
      { value: 'core', label: 'Core Logic' },
      { value: 'wiring', label: 'Wiring & Headers' },
      { value: 'test', label: 'Tests' },
      { value: 'config', label: 'Config' },
    ]);

    fireEvent.change(layerSelect, { target: { value: 'config' } });
    expect(updatedDoc.files.find((f) => f.id === 'file-core')?.category).toBe('config');
  });

  it('4. renders Open in Diff (never Jump to File in Debugger) in RevisionMultiplesMatrix and Focus Lines (never Focus Step) in CodeViewportToolbar', () => {
    const onJumpToFile = vi.fn();

    render(
      <ClarityTooltipProvider>
        <RevisionMultiplesMatrix
          doc={SAMPLE_UNREAL_CL}
          revisions={SAMPLE_UNREAL_CL.revisions!}
          fileIndex={makeFileIndex(SAMPLE_UNREAL_CL.files)}
          onJumpToFile={onJumpToFile}
        />
      </ClarityTooltipProvider>
    );

    const matrixTable = screen.getByRole('table');
    const r2CellBtn = screen.getByRole('button', {
      name: /ParryGameplayAbility\.cpp, Round 2 \(Post-Combat Netcode Review\)/i,
    });
    fireEvent.click(r2CellBtn);

    expect(
      within(matrixTable).queryByRole('button', { name: /Jump to File in Debugger/i })
    ).toBeNull();
    const openInDiffBtn = within(matrixTable).getByRole('button', { name: /^Open in Diff$/i });
    fireEvent.click(openInDiffBtn);
    expect(onJumpToFile).toHaveBeenCalledWith('file-parry-ability-cpp');

    cleanup();

    const onToggleSpotlight = vi.fn();
    render(
      <ClarityTooltipProvider>
        <ViewportToolsCluster
          activeFile={SAMPLE_UNREAL_CL.files[0]}
          diffMode="full"
          wrapLines={false}
          spotlightEnabled={true}
          hideDebuggerControls={false}
          hunkCount={1}
          searchOpen={false}
          searchInputRef={createRef<HTMLInputElement>()}
          onJumpHunk={vi.fn()}
          onSetDiffMode={vi.fn()}
          onToggleWrapLines={vi.fn()}
          onToggleSpotlight={onToggleSpotlight}
          onSetSearchOpen={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.queryByRole('button', { name: /Focus Step/i })).toBeNull();
    const focusLinesBtn = screen.getByRole('button', { name: /^Focus Lines$/i });
    expect(focusLinesBtn.textContent).toContain('Focus Lines');
    fireEvent.click(focusLinesBtn);
    expect(onToggleSpotlight).toHaveBeenCalledTimes(1);
  });

  it('5. renders visible inline [data-recheck-notice="true"] banner in DebuggerModals Concept Peek when peekConcept.needsRecheck is true', () => {
    const baseConcept: ConceptBreakdown = {
      id: 'concept-recheck-1',
      title: 'Retry Backoff Window',
      category: 'Resilience',
      difficulty: 'intermediate',
      tldr: 'Spaces retries using capped exponential backoff.',
      whyItMattersHere: 'Prevents thundering herd spikes after transient outages.',
      relatedFiles: ['src/core/engine.ts'],
      blocks: [],
      needsRecheck: true,
      recheckReason: 'Backoff ceiling changed from 2s to 5s in Revision 3.',
    };

    const baseProps = {
      docId: 'doc-r3',
      peekRisk: null,
      peekQa: null,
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

    // With explicit recheckReason
    const { rerender } = render(<DebuggerModals {...baseProps} peekConcept={baseConcept} />);
    const notice = document.querySelector('[data-recheck-notice="true"]');
    expect(notice).not.toBeNull();
    expect(notice?.getAttribute('role')).toBe('status');
    expect(notice?.textContent).toContain('Outdated · Needs re-check');
    expect(notice?.textContent).toContain('Backoff ceiling changed from 2s to 5s in Revision 3.');

    // With needsRecheck: true and empty/whitespace recheckReason -> falls back to DEFAULT_RECHECK_REASON
    rerender(
      <DebuggerModals
        {...baseProps}
        peekConcept={{ ...baseConcept, recheckReason: '   ' }}
      />
    );
    const fallbackNotice = document.querySelector('[data-recheck-notice="true"]');
    expect(fallbackNotice).not.toBeNull();
    expect(fallbackNotice?.textContent).toContain('Outdated · Needs re-check');
    expect(fallbackNotice?.textContent).toContain(DEFAULT_RECHECK_REASON);

    // With needsRecheck: false -> omits recheck banner cleanly
    rerender(
      <DebuggerModals
        {...baseProps}
        peekConcept={{ ...baseConcept, needsRecheck: false }}
      />
    );
    expect(document.querySelector('[data-recheck-notice="true"]')).toBeNull();
  });
});
