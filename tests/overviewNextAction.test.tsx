// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ClarityDocument, CodeFile } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { OverviewView, type OverviewViewProps } from '@/components/OverviewView';
import type { ReviewSessionState } from '@/components/ReviewReadinessView';

function makeFile(overrides: Partial<CodeFile> & { id: string; path: string }): CodeFile {
  return {
    language: 'cpp',
    status: 'modified',
    category: 'wiring',
    additions: 10,
    deletions: 2,
    lines: [{ lineNumber: 1, text: 'int x = 1;', change: 'added' }],
    ...overrides,
  };
}

function makeDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  const files: CodeFile[] = [
    makeFile({ id: 'file-wiring', path: 'Source/Net/DashNetSync.cpp', category: 'wiring', additions: 12 }),
    makeFile({ id: 'file-core', path: 'Source/Movement/DashController.cpp', category: 'core', additions: 24 }),
    makeFile({ id: 'file-test', path: 'Source/Tests/DashControllerTest.cpp', category: 'test', additions: 8 }),
  ];

  return {
    ...SAMPLE_UNREAL_CL,
    id: 'doc-next-action',
    files,
    assumptions: [],
    qa: [],
    conceptProposals: [],
    ...overrides,
  };
}

function makeSession(overrides: Partial<ReviewSessionState> = {}): ReviewSessionState {
  return {
    checkedFileIds: [],
    needsFollowUpFileIds: [],
    checkedConceptIds: [],
    verdict: 'comment',
    exportFormat: 'github',
    reviewerNotes: '',
    ...overrides,
  };
}

function renderOverview(props: Partial<OverviewViewProps> & { doc: ClarityDocument }) {
  const handlers = {
    onStartTrace: vi.fn(),
    onJumpToFile: vi.fn(),
    onOpenConcepts: vi.fn(),
    onOpenFlowGraph: vi.fn(),
    onOpenDiff: vi.fn(),
    onOpenAudit: vi.fn(),
    onOpenQa: vi.fn(),
    onOpenAi: vi.fn(),
  };

  const utils = render(
    <ClarityTooltipProvider>
      <OverviewView
        isAuthorMode={false}
        {...handlers}
        {...props}
      />
    </ClarityTooltipProvider>
  );

  return { ...utils, ...handlers };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('OverviewView — Single Primary Next Action', () => {
  it('starts fresh review on the highest-priority file and removes competing hero CTAs', () => {
    const doc = makeDoc();
    const { onJumpToFile, onStartTrace } = renderOverview({ doc });

    const primaryBtn = screen.getByTestId('overview-primary-next-action');
    expect(primaryBtn.textContent).toMatch(/Start File Review/i);
    expect(screen.getByTestId('overview-next-action-hint').textContent).toMatch(
      /3 files to review · start with DashController\.cpp/i
    );

    // Competing hero CTAs are absent while calm secondary walkthrough remains available
    expect(screen.queryByRole('button', { name: /Start with Concepts/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Browse Diffs/i })).toBeNull();

    fireEvent.click(primaryBtn);
    expect(onJumpToFile).toHaveBeenCalledWith('file-core');

    fireEvent.click(screen.getByRole('button', { name: /Walk Through Code/i }));
    expect(onStartTrace).toHaveBeenCalledWith(doc.traces[0].id);
  });

  it('prioritizes follow-up files ahead of remaining unreviewed files and sign-off', () => {
    const doc = makeDoc();
    const onJumpToFile = vi.fn();
    const onOpenAudit = vi.fn();

    const { rerender } = renderOverview({
      doc,
      onJumpToFile,
      onOpenAudit,
      reviewSession: makeSession({
        checkedFileIds: ['file-core'],
        needsFollowUpFileIds: ['file-test'],
      }),
    });

    const primaryBtn = screen.getByTestId('overview-primary-next-action');
    expect(primaryBtn.textContent).toMatch(/Review Follow-Up/i);
    expect(screen.getByTestId('overview-next-action-hint').textContent).toMatch(
      /1 follow-up file · DashControllerTest\.cpp/i
    );
    expect(screen.getByText(/Follow-ups/i)).toBeTruthy();

    fireEvent.click(primaryBtn);
    expect(onJumpToFile).toHaveBeenCalledWith('file-test');
    expect(onOpenAudit).not.toHaveBeenCalled();

    // Multiple follow-up files follow guided priority (wiring before test)
    onJumpToFile.mockClear();
    rerender(
      <ClarityTooltipProvider>
        <OverviewView
          doc={doc}
          isAuthorMode={false}
          reviewSession={makeSession({
            checkedFileIds: ['file-core'],
            needsFollowUpFileIds: ['file-test', 'file-wiring'],
          })}
          onStartTrace={vi.fn()}
          onJumpToFile={onJumpToFile}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenDiff={vi.fn()}
          onOpenAudit={onOpenAudit}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.getByTestId('overview-next-action-hint').textContent).toMatch(
      /2 follow-up files · next: DashNetSync\.cpp/i
    );
    fireEvent.click(screen.getByTestId('overview-primary-next-action'));
    expect(onJumpToFile).toHaveBeenCalledWith('file-wiring');
  });

  it('continues partial review on the next remaining file (preferring unreviewed critical risks)', () => {
    const doc = makeDoc({
      assumptions: [
        {
          id: 'asm-test-risk',
          statement: 'Ensure regression assertion covers zero-vector dash',
          category: 'correctness',
          severity: 'high',
          ifViolated: 'Silent regression',
          guardOrMitigation: 'Assert near-zero guard',
          status: 'flagged',
          anchor: { fileId: 'file-test', startLine: 1 },
        },
      ],
    });
    const onJumpToFile = vi.fn();

    renderOverview({
      doc,
      onJumpToFile,
      reviewSession: makeSession({
        checkedFileIds: ['file-core'],
      }),
    });

    const primaryBtn = screen.getByTestId('overview-primary-next-action');
    expect(primaryBtn.textContent).toMatch(/Continue File Review/i);
    expect(screen.getByTestId('overview-next-action-hint').textContent).toMatch(
      /2 of 3 files left · next: DashControllerTest\.cpp/i
    );

    fireEvent.click(primaryBtn);
    expect(onJumpToFile).toHaveBeenCalledWith('file-test');
  });

  it('falls back to onOpenDiff when onJumpToFile is not provided', () => {
    const doc = makeDoc({ traces: [] });
    const onOpenDiff = vi.fn();

    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={doc}
          isAuthorMode={false}
          reviewSession={makeSession({ checkedFileIds: ['file-core'] })}
          onStartTrace={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenDiff={onOpenDiff}
          onOpenAudit={vi.fn()}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    fireEvent.click(screen.getByTestId('overview-primary-next-action'));
    expect(onOpenDiff).toHaveBeenCalledWith('file-wiring');
  });

  it('leads to Sign-Off when all files are reviewed with no follow-ups', () => {
    const doc = makeDoc();
    const onOpenAudit = vi.fn();

    renderOverview({
      doc,
      onOpenAudit,
      reviewSession: makeSession({
        checkedFileIds: ['file-core', 'file-wiring', 'file-test'],
      }),
    });

    const primaryBtn = screen.getByTestId('overview-primary-next-action');
    expect(primaryBtn.textContent).toMatch(/Go to Sign-Off/i);
    expect(screen.getByTestId('overview-next-action-hint').textContent).toMatch(
      /All 3 files reviewed · review your verdict/i
    );

    fireEvent.click(primaryBtn);
    expect(onOpenAudit).toHaveBeenCalledWith('sign-off');
  });

  it('handles empty / no-files documents sensibly across traces, concepts, Q&A, author import, and standalone sign-off', () => {
    // 1. No files, but trace exists -> Walk Through Code
    const traceOnlyDoc = makeDoc({ files: [], concepts: [], qa: [] });
    const first = renderOverview({ doc: traceOnlyDoc });
    const traceBtn = screen.getByTestId('overview-primary-next-action');
    expect(traceBtn.textContent).toMatch(/Walk Through Code/i);
    fireEvent.click(traceBtn);
    expect(first.onStartTrace).toHaveBeenCalledWith(traceOnlyDoc.traces[0].id);
    first.unmount();

    // 2. No files or traces, but concepts exist -> Review Concepts
    const conceptsOnlyDoc = makeDoc({ files: [], traces: [], qa: [] });
    const second = renderOverview({ doc: conceptsOnlyDoc });
    const conceptBtn = screen.getByTestId('overview-primary-next-action');
    expect(conceptBtn.textContent).toMatch(/Review Concepts/i);
    fireEvent.click(conceptBtn);
    expect(second.onOpenConcepts).toHaveBeenCalledWith(conceptsOnlyDoc.concepts[0].id);
    second.unmount();

    // 3. No files/traces/concepts, but unanswered Q&A exists -> Review Open Q&A
    const qaOnlyDoc = makeDoc({
      files: [],
      traces: [],
      concepts: [],
      qa: [
        {
          id: 'qa-open-1',
          question: 'Should this change be gated by a feature flag?',
          askedBy: 'Reviewer',
          role: 'reviewer',
          status: 'unanswered',
          tags: [],
        },
      ],
    });
    const third = renderOverview({ doc: qaOnlyDoc });
    const qaBtn = screen.getByTestId('overview-primary-next-action');
    expect(qaBtn.textContent).toMatch(/Review Open Q&A/i);
    fireEvent.click(qaBtn);
    expect(third.onOpenQa).toHaveBeenCalledWith('qa-open-1');
    third.unmount();

    // 4. Completely empty in workspace/author mode (onOpenImport provided) -> Load a Changelist
    const emptyDoc = makeDoc({ files: [], traces: [], concepts: [], qa: [] });
    const onOpenImport = vi.fn();
    const onUpdateDocMeta = vi.fn();
    const fourth = renderOverview({
      doc: emptyDoc,
      isAuthorMode: true,
      onOpenImport,
      onUpdateDocMeta,
    });
    const importBtn = screen.getByTestId('overview-primary-next-action');
    expect(importBtn.textContent).toMatch(/Load a Changelist/i);
    expect(screen.getByRole('button', { name: /Edit Summary/i })).toBeTruthy();
    fireEvent.click(importBtn);
    expect(onOpenImport).toHaveBeenCalledTimes(1);
    fourth.unmount();

    // 5. Completely empty in standalone mode (no onOpenImport) -> Go to Sign-Off
    const fifth = renderOverview({ doc: emptyDoc, isAuthorMode: false });
    const signOffBtn = screen.getByTestId('overview-primary-next-action');
    expect(signOffBtn.textContent).toMatch(/Go to Sign-Off/i);
    expect(screen.queryByRole('button', { name: /Edit Summary/i })).toBeNull();
    fireEvent.click(signOffBtn);
    expect(fifth.onOpenAudit).toHaveBeenCalledWith('sign-off');
  });
});
