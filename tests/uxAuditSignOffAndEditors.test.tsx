// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile, QAItem } from '@shared/schema';
import { saveReadingDepth } from '@/lib/readingDepth';
import { RevisionsTab } from '@/components/readiness/RevisionsTab';
import { AssumptionsTab } from '@/components/readiness/AssumptionsTab';
import { DecisionsTab } from '@/components/readiness/DecisionsTab';
import { VerificationTab } from '@/components/readiness/VerificationTab';
import { buildFileIndex } from '@/components/readiness/shared';
import type { ReviewSessionState } from '@/components/readiness/types';

function makeFiles(): CodeFile[] {
  return [
    {
      id: 'f-core',
      path: 'src/core/retry.ts',
      language: 'typescript',
      category: 'core',
      status: 'modified',
      additions: 18,
      deletions: 4,
      summary: 'Adds bounded retry backoff.',
      lines: [
        { lineNumber: 1, text: 'export function retryWithBackoff(n: number) {', change: 'context' },
        { lineNumber: 2, text: '  return Math.min(n * 2, 16);', change: 'added' },
        { lineNumber: 3, text: '}', change: 'context' },
      ],
    },
    {
      id: 'f-test',
      path: 'tests/retry.test.ts',
      language: 'typescript',
      category: 'test',
      status: 'modified',
      additions: 12,
      deletions: 0,
      summary: 'Covers retry cap.',
      lines: [{ lineNumber: 1, text: 'expect(retryWithBackoff(10)).toBe(16);', change: 'added' }],
    },
  ];
}

function makeDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  const files = overrides.files ?? makeFiles();
  return {
    schemaVersion: '1.0',
    id: 'audit-signoff-editors-doc',
    title: 'Add bounded retry backoff',
    summary: 'Caps exponential retry backoff at 16s to avoid unbounded stalls.',
    createdAt: '2026-04-06T10:00:00.000Z',
    updatedAt: '2026-04-06T10:00:00.000Z',
    author: 'alex',
    vcs: {
      type: 'git',
      changelistId: 'PR #812',
      branchOrStream: 'feat/bounded-backoff',
      stats: { filesChanged: files.length, additions: 30, deletions: 4 },
    },
    files,
    conceptProposals: [],
    concepts: [],
    traces: [],
    assumptions: [
      {
        id: 'asm-1',
        statement: 'Retry ceiling stays below request timeout.',
        category: 'performance',
        severity: 'high',
        ifViolated: 'Requests time out mid-retry.',
        guardOrMitigation: 'Verify cap against gateway timeout.',
        status: 'verified',
      },
    ],
    decisions: [
      {
        id: 'dec-1',
        title: 'Cap retry delay at 16 seconds',
        context: 'Upstream gateway drops idle connections after 30 seconds.',
        chosenApproach: 'Clamp exponential backoff to 16s max.',
        rationale: 'Keeps total retry latency comfortably inside gateway timeout.',
        alternatives: [],
      },
    ],
    verification: {
      summary: 'Unit test run on Node 22.',
      cases: [
        {
          id: 'ver-1',
          name: 'Backoff ceiling unit test',
          kind: 'automated',
          status: 'pass',
          commandOrSetup: 'npm test -- retry',
          result: '12/12 assertions passed.',
        },
      ],
    },
    glossary: [],
    qa: [],
    revisions: [],
    ...overrides,
  };
}

function makeSession(overrides: Partial<ReviewSessionState> = {}): ReviewSessionState {
  return {
    checkedFileIds: ['f-core', 'f-test'],
    needsFollowUpFileIds: [],
    checkedConceptIds: [],
    verdict: 'approve',
    exportFormat: 'github',
    reviewerNotes: '',
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  saveReadingDepth('guided');
  vi.restoreAllMocks();
});

describe('Improvement #2 — Audit Sign-Off Honest Gate Guards & Buffered Save/Cancel Inline Editors', () => {
  describe('RevisionsTab — Honest Approve Verdict Guard, Segmented Group A11y & Gate Denominator', () => {
    it('warns on Approve when failedChecks > 0 and offers a quick-jump to Verification', () => {
      const doc = makeDoc({
        verification: {
          summary: 'CI check results',
          cases: [
            {
              id: 'ver-fail',
              name: 'Retry stress test',
              kind: 'automated',
              status: 'fail',
              result: 'Timed out after 30s.',
            },
          ],
        },
      });
      const onSelectSubtab = vi.fn();

      render(
        <RevisionsTab
          doc={doc}
          isAuthorMode={false}
          reviewSession={makeSession({ verdict: 'approve' })}
          fileIndex={buildFileIndex(doc.files)}
          qaMap={new Map()}
          openQaCount={0}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToFile={vi.fn()}
          onSelectSubtab={onSelectSubtab}
        />
      );

      const warning = screen.getByTestId('approve-verdict-warning');
      expect(warning.getAttribute('role')).toBe('alert');
      expect(warning.textContent).toMatch(/1 failed verification check/i);

      fireEvent.click(within(warning).getByRole('button', { name: /View Verification/i }));
      expect(onSelectSubtab).toHaveBeenCalledWith('verification');
    });

    it('warns on Approve when followUpFiles > 0 and jumps to the flagged file', () => {
      const doc = makeDoc();
      const onJumpToFile = vi.fn();

      render(
        <RevisionsTab
          doc={doc}
          isAuthorMode={false}
          reviewSession={makeSession({
            verdict: 'approve',
            checkedFileIds: ['f-test'],
            needsFollowUpFileIds: ['f-core'],
          })}
          fileIndex={buildFileIndex(doc.files)}
          qaMap={new Map()}
          openQaCount={0}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToFile={onJumpToFile}
        />
      );

      const warning = screen.getByTestId('approve-verdict-warning');
      expect(warning.textContent).toMatch(/1 file flagged Needs Follow-Up/i);
      // Should not double-count the follow-up file as an unreviewed file
      expect(warning.textContent).not.toMatch(/unreviewed file/i);

      fireEvent.click(within(warning).getByRole('button', { name: /Inspect Follow-Up/i }));
      expect(onJumpToFile).toHaveBeenCalledWith('f-core');
    });

    it('warns on Approve when files remain unreviewed and jumps to the first unreviewed file', () => {
      const doc = makeDoc();
      const onJumpToFile = vi.fn();

      render(
        <RevisionsTab
          doc={doc}
          isAuthorMode={false}
          reviewSession={makeSession({
            verdict: 'approve',
            checkedFileIds: ['f-core'],
            needsFollowUpFileIds: [],
          })}
          fileIndex={buildFileIndex(doc.files)}
          qaMap={new Map()}
          openQaCount={0}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToFile={onJumpToFile}
        />
      );

      const warning = screen.getByTestId('approve-verdict-warning');
      expect(warning.textContent).toMatch(/1 unreviewed file/i);

      fireEvent.click(within(warning).getByRole('button', { name: /Review Files/i }));
      expect(onJumpToFile).toHaveBeenCalledWith('f-test');
    });

    it('enumerates multiple active blockers with quick-jumps and hides warning when all blockers clear', () => {
      const qaItem: QAItem = {
        id: 'qa-open-1',
        question: 'Should jitter be added to backoff?',
        askedBy: 'Sam',
        role: 'reviewer',
        status: 'unanswered',
        tags: [],
        createdAt: '2026-04-06T10:10:00.000Z',
      };
      const docWithBlockers = makeDoc({
        assumptions: [
          {
            id: 'asm-crit',
            statement: 'Mutex released on retry error.',
            category: 'threading',
            severity: 'high',
            ifViolated: 'Deadlock on error path.',
            guardOrMitigation: 'Use RAII guard.',
            status: 'flagged',
          },
        ],
        qa: [qaItem],
      });
      const onSelectSubtab = vi.fn();
      const onJumpToQa = vi.fn();

      const { rerender } = render(
        <RevisionsTab
          doc={docWithBlockers}
          isAuthorMode={false}
          reviewSession={makeSession({ verdict: 'approve' })}
          fileIndex={buildFileIndex(docWithBlockers.files)}
          qaMap={new Map([[qaItem.id, qaItem]])}
          openQaCount={1}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToQa={onJumpToQa}
          onSelectSubtab={onSelectSubtab}
        />
      );

      const warning = screen.getByTestId('approve-verdict-warning');
      expect(warning.textContent).toMatch(/1 open critical risk\(s\)/i);
      expect(warning.textContent).toMatch(/1 open Q&A item\(s\)/i);

      fireEvent.click(within(warning).getByRole('button', { name: /Review Risks/i }));
      expect(onSelectSubtab).toHaveBeenCalledWith('assumptions');

      fireEvent.click(within(warning).getByRole('button', { name: /Open Q&A/i }));
      expect(onJumpToQa).toHaveBeenCalledWith('qa-open-1');

      // Re-render with zero blockers -> warning disappears cleanly
      const cleanDoc = makeDoc();
      rerender(
        <RevisionsTab
          doc={cleanDoc}
          isAuthorMode={false}
          reviewSession={makeSession({ verdict: 'approve' })}
          fileIndex={buildFileIndex(cleanDoc.files)}
          qaMap={new Map()}
          openQaCount={0}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToQa={onJumpToQa}
          onSelectSubtab={onSelectSubtab}
        />
      );
      expect(screen.queryByTestId('approve-verdict-warning')).toBeNull();
    });

    it('exposes role="group" with descriptive aria-labels on Review Verdict and Export Format strips', () => {
      const doc = makeDoc();

      render(
        <RevisionsTab
          doc={doc}
          isAuthorMode={false}
          reviewSession={makeSession()}
          fileIndex={buildFileIndex(doc.files)}
          qaMap={new Map()}
          openQaCount={0}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToFile={vi.fn()}
        />
      );

      const verdictGroup = screen.getByRole('group', { name: 'Review verdict' });
      expect(within(verdictGroup).getByRole('button', { name: 'Approve' })).toBeTruthy();
      expect(within(verdictGroup).getByRole('button', { name: 'Comment' })).toBeTruthy();
      expect(within(verdictGroup).getByRole('button', { name: 'Needs Changes' })).toBeTruthy();

      const formatGroup = screen.getByRole('group', { name: 'Export format' });
      expect(within(formatGroup).getByRole('button', { name: 'GitHub PR' })).toBeTruthy();
      expect(within(formatGroup).getByRole('button', { name: 'Swarm' })).toBeTruthy();
      expect(within(formatGroup).getByRole('button', { name: 'Slack' })).toBeTruthy();
    });

    it('computes gate ratio out of /4 when recallSummary.total === 0 and out of /5 when self-checks exist', () => {
      const docWithoutSelfChecks = makeDoc();
      const { rerender } = render(
        <RevisionsTab
          doc={docWithoutSelfChecks}
          isAuthorMode={false}
          reviewSession={makeSession({ checkedFileIds: [] })}
          fileIndex={buildFileIndex(docWithoutSelfChecks.files)}
          qaMap={new Map()}
          openQaCount={0}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToFile={vi.fn()}
        />
      );

      // 3 of 4 required gates clear (files not checked), no optional self-checks -> /4, never /5
      expect(screen.getByText('3/4 Gates Clear')).toBeTruthy();
      expect(screen.queryByText(/\/5 Gates Clear/)).toBeNull();

      // All 4 required gates clear -> 4/4 Gates Clear
      rerender(
        <RevisionsTab
          doc={docWithoutSelfChecks}
          isAuthorMode={false}
          reviewSession={makeSession({ checkedFileIds: ['f-core', 'f-test'] })}
          fileIndex={buildFileIndex(docWithoutSelfChecks.files)}
          qaMap={new Map()}
          openQaCount={0}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToFile={vi.fn()}
        />
      );
      expect(screen.getByText('4/4 Gates Clear')).toBeTruthy();
      expect(screen.queryByText(/5 Gates Clear/)).toBeNull();

      // When a self-check exists in the briefing -> denominator becomes /5
      const docWithSelfCheck = makeDoc({
        concepts: [
          {
            id: 'c-1',
            title: 'Exponential Backoff Cap',
            category: 'Resilience',
            difficulty: 'foundational',
            tldr: 'Caps delay growth.',
            whyItMattersHere: 'Prevents gateway drops.',
            relatedFiles: ['src/core/retry.ts'],
            blocks: [
              {
                type: 'callout',
                variant: 'check',
                title: 'Cap Check',
                body: 'What is the maximum backoff delay?',
                answer: '16 seconds.',
              },
            ],
          },
        ],
      });

      rerender(
        <RevisionsTab
          doc={docWithSelfCheck}
          isAuthorMode={false}
          reviewSession={makeSession({
            checkedFileIds: ['f-core', 'f-test'],
            checkedConceptIds: ['c-1'],
          })}
          fileIndex={buildFileIndex(docWithSelfCheck.files)}
          qaMap={new Map()}
          openQaCount={0}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToFile={vi.fn()}
        />
      );
      expect(screen.getByText('4/5 Gates Clear')).toBeTruthy();
    });
  });

  describe('Buffered Save/Cancel Inline Editors with Validation & Focus', () => {
    it('AssumptionsTab buffers drafts, focuses first input, discards on Cancel/Escape, validates blank statement, and persists trimmed edits on Save', () => {
      const initialDoc = makeDoc({
        assumptions: [
          {
            id: 'asm-buf',
            statement: 'Backoff ceiling stays below timeout.',
            category: 'performance',
            severity: 'high',
            ifViolated: 'Requests time out mid-retry.',
            guardOrMitigation: 'Verify cap against gateway timeout.',
            status: 'flagged',
          },
        ],
      });
      const onUpdateSpy = vi.fn();

      function Harness() {
        const [doc, setDoc] = useState(initialDoc);
        return (
          <AssumptionsTab
            doc={doc}
            isAuthorMode={true}
            auditingRisks={false}
            fileIndex={buildFileIndex(doc.files)}
            onUpdateDoc={(updater) => {
              onUpdateSpy();
              setDoc((prev) => updater(prev));
            }}
            onJumpToAnchor={vi.fn()}
          />
        );
      }

      render(<Harness />);

      // Open edit mode -> focuses statement input
      fireEvent.click(screen.getByRole('button', { name: 'Edit risk' }));
      const statementInput = screen.getByLabelText('Risk or assumption statement') as HTMLInputElement;
      expect(document.activeElement).toBe(statementInput);

      // Typing does NOT mutate live doc
      fireEvent.change(statementInput, { target: { value: 'Unsaved draft statement' } });
      expect(onUpdateSpy).not.toHaveBeenCalled();

      // Cancel discards draft
      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
      expect(screen.queryByLabelText('Risk or assumption statement')).toBeNull();
      expect(screen.getByText('Backoff ceiling stays below timeout.')).toBeTruthy();
      expect(onUpdateSpy).not.toHaveBeenCalled();

      // Re-open, type, and press Escape -> discards draft
      fireEvent.click(screen.getByRole('button', { name: 'Edit risk' }));
      const reopenedInput = screen.getByLabelText('Risk or assumption statement') as HTMLInputElement;
      fireEvent.change(reopenedInput, { target: { value: 'Discarded via Escape' } });
      fireEvent.keyDown(reopenedInput, { key: 'Escape' });
      expect(screen.queryByLabelText('Risk or assumption statement')).toBeNull();
      expect(onUpdateSpy).not.toHaveBeenCalled();

      // Re-open, clear statement, click Save Changes -> blocks with role="alert"
      fireEvent.click(screen.getByRole('button', { name: 'Edit risk' }));
      const validInput = screen.getByLabelText('Risk or assumption statement') as HTMLInputElement;
      const violatedInput = screen.getByLabelText('Impact if violated') as HTMLInputElement;
      fireEvent.change(validInput, { target: { value: '   ' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('alert').textContent).toMatch(/statement is required/i);

      // Fill valid trimmed values and Save Changes -> persists once and closes editor
      fireEvent.change(validInput, { target: { value: '  Retry ceiling capped at 16s.  ' } });
      fireEvent.change(violatedInput, { target: { value: '  Gateway drops connection.  ' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
      expect(onUpdateSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Risk or assumption statement')).toBeNull();
      expect(screen.getByText('Retry ceiling capped at 16s.')).toBeTruthy();
      expect(screen.getByText('Gateway drops connection.')).toBeTruthy();
    });

    it('DecisionsTab buffers drafts, focuses title input, discards on Cancel/Escape, validates title & chosenApproach, and persists trimmed edits on Save', () => {
      const initialDoc = makeDoc();
      const onUpdateSpy = vi.fn();

      function Harness() {
        const [doc, setDoc] = useState(initialDoc);
        return (
          <DecisionsTab
            doc={doc}
            isAuthorMode={true}
            onUpdateDoc={(updater) => {
              onUpdateSpy();
              setDoc((prev) => updater(prev));
            }}
          />
        );
      }

      render(<Harness />);

      // Open edit mode -> focuses title input
      fireEvent.click(screen.getByRole('button', { name: 'Edit decision' }));
      const titleInput = screen.getByLabelText('Decision title') as HTMLInputElement;
      expect(document.activeElement).toBe(titleInput);

      // Typing does NOT mutate live doc
      fireEvent.change(titleInput, { target: { value: 'Temporary draft title' } });
      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(screen.getByText('Cap retry delay at 16 seconds')).toBeTruthy();

      // Cancel discards draft
      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
      expect(screen.queryByLabelText('Decision title')).toBeNull();
      expect(onUpdateSpy).not.toHaveBeenCalled();

      // Re-open, edit, press Escape -> discards draft
      fireEvent.click(screen.getByRole('button', { name: 'Edit decision' }));
      const escInput = screen.getByLabelText('Decision title') as HTMLInputElement;
      fireEvent.change(escInput, { target: { value: 'Escape discard' } });
      fireEvent.keyDown(escInput, { key: 'Escape' });
      expect(screen.queryByLabelText('Decision title')).toBeNull();
      expect(onUpdateSpy).not.toHaveBeenCalled();

      // Re-open, blank both required fields, click Save Changes -> blocks with 2 role="alert" messages
      fireEvent.click(screen.getByRole('button', { name: 'Edit decision' }));
      const editTitle = screen.getByLabelText('Decision title') as HTMLInputElement;
      const editChosen = screen.getByLabelText('Chosen approach') as HTMLInputElement;
      fireEvent.change(editTitle, { target: { value: '   ' } });
      fireEvent.change(editChosen, { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
      expect(onUpdateSpy).not.toHaveBeenCalled();
      const alerts = screen.getAllByRole('alert');
      expect(alerts).toHaveLength(2);
      expect(alerts.map((a) => a.textContent).join(' ')).toMatch(/title is required/i);
      expect(alerts.map((a) => a.textContent).join(' ')).toMatch(/chosen approach is required/i);

      // Fill valid trimmed values and Save Changes -> persists once and closes editor
      fireEvent.change(editTitle, { target: { value: '  Bound retry backoff to 16s  ' } });
      fireEvent.change(editChosen, { target: { value: '  Use Math.min(delay, 16)  ' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
      expect(onUpdateSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Decision title')).toBeNull();
      expect(screen.getByText('Bound retry backoff to 16s')).toBeTruthy();
      expect(screen.getByText('Use Math.min(delay, 16)')).toBeTruthy();
    });

    it('VerificationTab buffers drafts, focuses name input, discards on Cancel/Escape, validates name & result, and persists trimmed edits on Save', () => {
      const initialDoc = makeDoc();
      const onUpdateSpy = vi.fn();

      function Harness() {
        const [doc, setDoc] = useState(initialDoc);
        return (
          <VerificationTab
            doc={doc}
            isAuthorMode={true}
            passCount={1}
            failCount={0}
            pendingVerCount={0}
            onUpdateDoc={(updater) => {
              onUpdateSpy();
              setDoc((prev) => updater(prev));
            }}
          />
        );
      }

      render(<Harness />);

      // Open edit mode -> focuses name input
      fireEvent.click(screen.getByRole('button', { name: 'Edit verification case' }));
      const nameInput = screen.getByLabelText('Verification case name') as HTMLInputElement;
      expect(document.activeElement).toBe(nameInput);

      // Changing fields does NOT mutate live doc
      fireEvent.change(nameInput, { target: { value: 'Unsaved verification name' } });
      fireEvent.change(screen.getByLabelText('Verification case kind'), {
        target: { value: 'benchmark' },
      });
      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(screen.getByText('Backoff ceiling unit test')).toBeTruthy();

      // Cancel discards draft
      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
      expect(screen.queryByLabelText('Verification case name')).toBeNull();
      expect(onUpdateSpy).not.toHaveBeenCalled();

      // Re-open, edit, press Escape -> discards draft
      fireEvent.click(screen.getByRole('button', { name: 'Edit verification case' }));
      const escInput = screen.getByLabelText('Verification case name') as HTMLInputElement;
      fireEvent.change(escInput, { target: { value: 'Escape discard' } });
      fireEvent.keyDown(escInput, { key: 'Escape' });
      expect(screen.queryByLabelText('Verification case name')).toBeNull();
      expect(onUpdateSpy).not.toHaveBeenCalled();

      // Re-open, clear name & result, click Save Changes -> blocks with 2 role="alert" messages
      fireEvent.click(screen.getByRole('button', { name: 'Edit verification case' }));
      const editName = screen.getByLabelText('Verification case name') as HTMLInputElement;
      const editResult = screen.getByLabelText('Observed verification result') as HTMLTextAreaElement;
      const editCmd = screen.getByLabelText('Command or setup') as HTMLInputElement;
      fireEvent.change(editName, { target: { value: '  ' } });
      fireEvent.change(editResult, { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
      expect(onUpdateSpy).not.toHaveBeenCalled();
      const alerts = screen.getAllByRole('alert');
      expect(alerts).toHaveLength(2);
      expect(alerts.map((a) => a.textContent).join(' ')).toMatch(/name is required/i);
      expect(alerts.map((a) => a.textContent).join(' ')).toMatch(/result is required/i);

      // Fill valid trimmed values, change kind, clear optional command -> persists once and closes editor
      fireEvent.change(editName, { target: { value: '  Retry latency benchmark  ' } });
      fireEvent.change(screen.getByLabelText('Verification case kind'), {
        target: { value: 'benchmark' },
      });
      fireEvent.change(editCmd, { target: { value: '   ' } });
      fireEvent.change(editResult, { target: { value: '  p99 stayed under 16s  ' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

      expect(onUpdateSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Verification case name')).toBeNull();
      expect(screen.getByText('Retry latency benchmark')).toBeTruthy();
      expect(screen.getByText('benchmark')).toBeTruthy();
      expect(screen.getByText('p99 stayed under 16s')).toBeTruthy();
    });
  });
});
