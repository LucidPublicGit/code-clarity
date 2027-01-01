// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile, DesignDecision } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { saveReadingDepth } from '@/lib/readingDepth';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { ReviewReadinessView, type ReviewSessionState } from '@/components/ReviewReadinessView';
import { RevisionsTab } from '@/components/readiness/RevisionsTab';
import { RevisionMultiplesMatrix } from '@/components/readiness/RevisionMultiplesMatrix';
import { AssumptionsTab } from '@/components/readiness/AssumptionsTab';
import { DecisionsTab } from '@/components/readiness/DecisionsTab';
import { BlastRadiusTab } from '@/components/readiness/BlastRadiusTab';
import { CrossFileImpactGraph } from '@/components/readiness/CrossFileImpactGraph';
import { VerificationTab } from '@/components/readiness/VerificationTab';
import { buildFileIndex } from '@/components/readiness/shared';

function makeGitDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  const files: CodeFile[] = [
    {
      id: 'f-core',
      path: 'src/auth/validator.ts',
      language: 'typescript',
      category: 'core',
      status: 'modified',
      additions: 22,
      deletions: 4,
      summary: 'Enforces strict audience checks on session tokens.',
      lines: [
        { lineNumber: 1, text: "import { authConfig } from '../config/authConfig';", change: 'added' },
        { lineNumber: 2, text: 'export function validateToken(token: string) {', change: 'context' },
        { lineNumber: 3, text: '  return token.startsWith(authConfig.issuer);', change: 'added' },
        { lineNumber: 4, text: '}', change: 'context' },
      ],
    },
    {
      id: 'f-wiring',
      path: 'src/api/middleware.ts',
      language: 'typescript',
      category: 'wiring',
      status: 'modified',
      additions: 10,
      deletions: 2,
      summary: 'Connects validator to HTTP route handlers.',
      lines: [
        { lineNumber: 1, text: "import { validateToken } from '../auth/validator';", change: 'added' },
        { lineNumber: 2, text: 'export function guard(h: string) { return validateToken(h); }', change: 'added' },
      ],
    },
    {
      id: 'f-config',
      path: 'src/config/authConfig.ts',
      language: 'typescript',
      category: 'config',
      status: 'modified',
      additions: 6,
      deletions: 1,
      summary: 'Configures token issuer and skew tolerance.',
      lines: [
        { lineNumber: 1, text: 'export const authConfig = { issuer: "clarity" };', change: 'added' },
      ],
    },
    {
      id: 'f-test',
      path: 'tests/validator.test.ts',
      language: 'typescript',
      category: 'test',
      status: 'added',
      additions: 18,
      deletions: 0,
      summary: 'Verifies valid and rejected tokens.',
      lines: [
        { lineNumber: 1, text: "import { validateToken } from '../src/auth/validator';", change: 'added' },
        { lineNumber: 2, text: 'expect(validateToken("clarity:ok")).toBe(true);', change: 'added' },
      ],
    },
  ];

  const decisions: DesignDecision[] = [
    {
      id: 'dec-1',
      title: 'Validate token issuer synchronously in middleware',
      context: 'Middleware must reject invalid tokens before hitting downstream services.',
      chosenApproach: 'Check issuer prefix synchronously against cached authConfig.',
      rationale: 'Zero network hop on every request while keeping config reloadable.',
      alternatives: [
        {
          name: 'Remote introspection endpoint',
          summary: 'Call an auth service on every incoming request.',
          pros: ['Instant revocation'],
          cons: ['Adds 15ms p95 latency per request'],
          rejectedBecause: 'Too much latency on the hot API path.',
        },
      ],
    },
    {
      id: 'dec-2',
      title: 'Fail closed on missing config',
      context: 'Empty issuer strings could accidentally accept every token.',
      chosenApproach: 'Reject all tokens when authConfig.issuer is blank.',
      rationale: 'Prevents accidental auth bypass on misconfigured deploys.',
      alternatives: [
        {
          name: 'Fallback to default dev issuer',
          summary: 'Allow a hardcoded default issuer when config is missing.',
          pros: ['Easier local setup'],
          cons: ['Dangerous if deployed to production'],
          rejectedBecause: 'Unsafe security default in production environments.',
        },
      ],
    },
  ];

  return {
    schemaVersion: '1.0',
    id: 'ux-simplify-wave1-audit-doc',
    title: 'Harden session token validation',
    summary: 'Validates token audience and issuer before entering API routes.',
    createdAt: '2026-04-01T10:00:00.000Z',
    updatedAt: '2026-04-01T10:00:00.000Z',
    author: 'alex',
    vcs: {
      type: 'git',
      changelistId: 'PR #512',
      branchOrStream: 'feat/token-validation',
      stats: { filesChanged: 4, additions: 56, deletions: 7 },
    },
    files,
    conceptProposals: [],
    concepts: [],
    traces: [],
    changeMap: {
      summary: 'Updates token validation across core logic, middleware wiring, config, and tests.',
      blastRadius: 'medium',
      subsystems: ['Auth Core', 'API Middleware'],
      boundaries: [],
    },
    assumptions: [
      {
        id: 'asm-flagged',
        statement: 'Reject empty issuer strings before matching tokens.',
        category: 'security',
        severity: 'high',
        ifViolated: 'Every bearer token would pass startsWith("").',
        guardOrMitigation: 'Add non-empty issuer check before prefix match.',
        status: 'flagged',
        anchor: {
          fileId: 'f-core',
          filePath: 'src/auth/validator.ts',
          startLine: 3,
          label: 'validator.ts:3',
        },
      },
      {
        id: 'asm-check',
        statement: 'Middleware preserves original error status codes.',
        category: 'state',
        severity: 'medium',
        ifViolated: 'Clients receive 500 instead of 401.',
        guardOrMitigation: 'Verify error handler maps failed guard to 401.',
        status: 'unverified',
      },
      {
        id: 'asm-handled',
        statement: 'Unit tests cover mismatched issuer prefixes.',
        category: 'state',
        severity: 'low',
        ifViolated: 'Regressions go undetected.',
        guardOrMitigation: 'Covered by validator.test.ts.',
        status: 'verified',
      },
    ],
    decisions,
    verification: {
      environment: 'Node 22 · Vitest',
      cases: [
        {
          id: 'ver-1',
          name: 'Token validator unit suite',
          kind: 'automated',
          status: 'pass',
          commandOrSetup: 'npm test -- validator',
          result: '14/14 assertions passed.',
        },
      ],
    },
    qa: [],
    revisions: [],
    ...overrides,
  };
}

function makeSession(overrides: Partial<ReviewSessionState> = {}): ReviewSessionState {
  return {
    checkedFileIds: [],
    checkedConceptIds: [],
    verdict: 'comment',
    exportFormat: 'github',
    reviewerNotes: '',
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  saveReadingDepth('guided');
});

describe('UX Simplification Wave 1 — Audit & Review Sub-Tabs', () => {
  describe('AC-1: RevisionsTab & RevisionMultiplesMatrix', () => {
    it('omits empty Revision Rounds column and hides Merge Feedback in Reviewer mode when 0 revisions exist, and labels Gate #3 Self-Checks', () => {
      const doc = makeGitDoc({ revisions: [] });

      render(
        <ClarityTooltipProvider>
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
            onRequestRevisionUpload={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      // No empty Revision Rounds placeholder column in Reviewer mode when 0 revisions
      expect(screen.queryByText(/Revision Rounds/i)).toBeNull();
      expect(screen.queryByText(/Only the initial snapshot/i)).toBeNull();
      expect(screen.queryByRole('button', { name: /Upload Round 2 Revision/i })).toBeNull();

      // Merge Feedback is gated strictly to Author mode
      expect(screen.getByRole('button', { name: /Export Feedback/i })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Merge Feedback/i })).toBeNull();
      expect(screen.queryByLabelText(/upload reviewer feedback json file/i)).toBeNull();

      // Gate #3 uses plain English "Self-Checks" (never "Active Recall") and softens when 0 self-checks
      const checklist = screen.getByLabelText('Merge-Readiness Checklist');
      expect(within(checklist).getByText('Self-Checks')).toBeTruthy();
      expect(within(checklist).queryByText(/Active Recall/i)).toBeNull();
      expect(within(checklist).getByText('Optional')).toBeTruthy();

      // Adaptive Git/GitHub copy avoids hardcoded "Perforce Swarm" / "this CL"
      expect(screen.getByText(/Reviewer Sign-Off & PR Comment Exporter/i)).toBeTruthy();
      expect(screen.queryByText(/Perforce Swarm/i)).toBeNull();
      expect(screen.queryByText(/\bthis CL\b/)).toBeNull();
      // Still offers GitHub PR, Swarm, and Slack format buttons
      expect(screen.getByRole('button', { name: 'GitHub PR' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Swarm' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Slack' })).toBeTruthy();
    });

    it('shows compact Upload Round 2 Revision and Merge Feedback controls in Author mode when 0 revisions exist', () => {
      const doc = makeGitDoc({ revisions: [] });
      const onRequestRevisionUpload = vi.fn();

      render(
        <ClarityTooltipProvider>
          <RevisionsTab
            doc={doc}
            isAuthorMode={true}
            reviewSession={makeSession()}
            fileIndex={buildFileIndex(doc.files)}
            qaMap={new Map()}
            openQaCount={0}
            onUpdateReviewSession={vi.fn()}
            onUpdateDoc={vi.fn()}
            onJumpToFile={vi.fn()}
            onRequestRevisionUpload={onRequestRevisionUpload}
          />
        </ClarityTooltipProvider>
      );

      // Still omits the empty 5-column Revision Rounds placeholder
      expect(screen.queryByText(/Revision Rounds \(0\)/i)).toBeNull();

      // Author-only compact 1-line action in header toolbar
      const uploadRound2Btn = screen.getByRole('button', { name: /Upload Round 2 Revision/i });
      fireEvent.click(uploadRound2Btn);
      expect(onRequestRevisionUpload).toHaveBeenCalledTimes(1);

      // Author-only Merge Feedback button + file input
      expect(screen.getByRole('button', { name: /Merge Feedback/i })).toBeTruthy();
      expect(screen.getByLabelText(/upload reviewer feedback json file/i)).toBeTruthy();
    });

    it('replaces data-vis textbook jargon in RevisionMultiplesMatrix with plain-English copy', () => {
      const revisions = SAMPLE_UNREAL_CL.revisions ?? [];
      expect(revisions.length).toBeGreaterThanOrEqual(2);

      render(
        <ClarityTooltipProvider>
          <RevisionMultiplesMatrix
            doc={SAMPLE_UNREAL_CL}
            revisions={revisions}
            fileIndex={buildFileIndex(SAMPLE_UNREAL_CL.files)}
            onJumpToFile={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      expect(screen.getByText('Round-by-Round Progress')).toBeTruthy();
      expect(screen.getByText('File Changes Across Rounds')).toBeTruthy();
      expect(screen.getByText(/Consistent scale:/i)).toBeTruthy();
      expect(screen.getAllByText('Items to Re-check').length).toBeGreaterThanOrEqual(1);

      expect(screen.queryByText(/Small Multiples/i)).toBeNull();
      expect(screen.queryByText(/Shared delta scale/i)).toBeNull();
      expect(screen.queryByText(/Recheck burden/i)).toBeNull();
    });
  });

  describe('AC-2: Calm AssumptionsTab', () => {
    it('defaults the 2D Severity Matrix collapsed in Guided mode, provides 3 interactive disposition filter pills, avoids duplicate status badges, and drops Invariants jargon', () => {
      saveReadingDepth('guided');
      const doc = makeGitDoc();

      render(
        <AssumptionsTab
          doc={doc}
          isAuthorMode={false}
          auditingRisks={false}
          fileIndex={buildFileIndex(doc.files)}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
        />
      );

      // Plain language heading & search copy (no "Invariants" jargon anywhere)
      expect(screen.getByRole('heading', { name: /Risks & Assumptions/i })).toBeTruthy();
      expect(screen.getByPlaceholderText('Search risks & assumptions…')).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/\bInvariants?\b/i);

      // 2D Risk Matrix defaults collapsed even in Guided mode
      const matrixToggle = screen.getByRole('button', { name: /Severity Matrix/i });
      expect(matrixToggle.getAttribute('aria-expanded')).toBe('false');
      expect(
        screen.queryByRole('button', { name: /Filter High severity, Action Needed \(TODO\) status/i })
      ).toBeNull();

      // 3 interactive plain-English disposition filter pills work immediately as the primary filter strip
      const summaryStrip = screen.getByTestId('risk-disposition-summary');
      const todoPill = within(summaryStrip).getByRole('button', { name: /Action Needed \(TODO\)/i });
      const checkPill = within(summaryStrip).getByRole('button', { name: /Needs Check/i });
      const handledPill = within(summaryStrip).getByRole('button', { name: /Handled in Diff/i });
      expect(todoPill).toBeTruthy();
      expect(checkPill).toBeTruthy();
      expect(handledPill).toBeTruthy();

      // Expanded cards (flagged & unverified) render 3-button switcher WITHOUT duplicating static status badge
      const flaggedCard = screen.getByTestId('assumption-card-asm-flagged');
      expect(within(flaggedCard).queryByTestId('risk-status-badge')).toBeNull();
      expect(within(flaggedCard).getByRole('button', { name: /^Handled$/i })).toBeTruthy();
      expect(within(flaggedCard).getByRole('button', { name: /^Needs Check$/i })).toBeTruthy();
      expect(within(flaggedCard).getByRole('button', { name: /^TODO$/i })).toBeTruthy();

      // Collapsed 1-line handled strip keeps static status badge and omits the 3-button switcher
      const handledCard = screen.getByTestId('assumption-card-asm-handled');
      expect(within(handledCard).getByTestId('risk-status-badge').textContent).toContain(
        'Handled in Diff'
      );
      expect(within(handledCard).queryByRole('button', { name: /^TODO$/i })).toBeNull();

      // Expanding the handled strip swaps to the 3-button switcher without duplicating the static badge
      fireEvent.click(within(handledCard).getByRole('button', { expanded: false }));
      expect(within(handledCard).queryByTestId('risk-status-badge')).toBeNull();
      expect(within(handledCard).getByRole('button', { name: /^Handled$/i })).toBeTruthy();

      // Clicking a disposition filter pill filters cards directly
      fireEvent.click(todoPill);
      expect(todoPill.getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByTestId('assumption-card-asm-flagged')).toBeTruthy();
      expect(screen.queryByTestId('assumption-card-asm-check')).toBeNull();
      expect(screen.queryByTestId('assumption-card-asm-handled')).toBeNull();

      // Expanding the Severity Matrix toggle reveals the 2D grid on demand
      fireEvent.click(matrixToggle);
      expect(matrixToggle.getAttribute('aria-expanded')).toBe('true');
      expect(
        screen.getByRole('button', { name: /Filter High severity, Action Needed \(TODO\) status/i })
      ).toBeTruthy();
    });

    it('shows a compact 3-field quick-flag form in Reviewer mode and the full authoring form in Author mode', () => {
      const initialDoc = makeGitDoc();

      function ControlledTab({ isAuthorMode }: { isAuthorMode: boolean }) {
        const [doc, setDoc] = useState(initialDoc);
        return (
          <AssumptionsTab
            doc={doc}
            isAuthorMode={isAuthorMode}
            auditingRisks={false}
            fileIndex={buildFileIndex(doc.files)}
            onUpdateDoc={(updater) => setDoc((prev) => updater(prev))}
            onJumpToAnchor={vi.fn()}
          />
        );
      }

      // Reviewer mode: compact Flag a Risk form (no Category / Initial Status / If Violated / Line # wall)
      const { unmount } = render(<ControlledTab isAuthorMode={false} />);
      fireEvent.click(screen.getByRole('button', { name: /Flag a Risk/i }));
      expect(screen.getByLabelText(/Risk or Assumption \*/i)).toBeTruthy();
      expect(screen.getByLabelText(/^Severity$/i)).toBeTruthy();
      expect(screen.getByLabelText(/File \(optional\)/i)).toBeTruthy();
      expect(screen.queryByLabelText(/^Category$/i)).toBeNull();
      expect(screen.queryByLabelText(/Initial Status/i)).toBeNull();
      expect(screen.queryByLabelText(/Line #/i)).toBeNull();

      fireEvent.change(screen.getByLabelText(/Risk or Assumption \*/i), {
        target: { value: 'Check clock skew across regions' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^Flag Risk$/i }));
      expect(screen.getByText('Check clock skew across regions')).toBeTruthy();
      unmount();

      // Author mode: full Add Risk / Assumption form
      render(<ControlledTab isAuthorMode={true} />);
      fireEvent.click(screen.getByRole('button', { name: /Add Risk \/ Assumption/i }));
      expect(screen.getByLabelText(/Risk or Assumption \*/i)).toBeTruthy();
      expect(screen.getByLabelText(/^Category$/i)).toBeTruthy();
      expect(screen.getByLabelText(/Initial Status/i)).toBeTruthy();
      expect(screen.getByLabelText(/If Violated/i)).toBeTruthy();
    });
  });

  describe('AC-3: Flattened DecisionsTab', () => {
    it('shows rejected alternatives immediately in 1 click on expand, uses #1/#2 instead of ADR-01, and hides authoring form in Reviewer mode', () => {
      const doc = makeGitDoc();

      const { rerender } = render(
        <DecisionsTab doc={doc} isAuthorMode={false} onUpdateDoc={vi.fn()} />
      );

      // Uses plain #1 / #2 badges instead of ADR-01 / ADR-02
      expect(screen.getByText('#1')).toBeTruthy();
      expect(screen.getByText('#2')).toBeTruthy();
      expect(screen.queryByText(/ADR-0?1/i)).toBeNull();
      expect(screen.queryByText(/ADR-0?2/i)).toBeNull();

      // Decision #1 is expanded by default in Guided mode and shows Rejected Alternatives immediately (no 2nd nested toggle!)
      expect(screen.getByText('Remote introspection endpoint')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Rejected Alternatives/i })).toBeNull();

      // Decision #2 starts collapsed; expanding it in 1 click immediately displays its rejected alternative
      expect(screen.queryByText('Fallback to default dev issuer')).toBeNull();
      const dec2Toggle = screen.getByRole('button', { name: /Fail closed on missing config/i });
      expect(dec2Toggle.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(dec2Toggle);
      expect(dec2Toggle.getAttribute('aria-expanded')).toBe('true');
      expect(screen.getByText('Fallback to default dev issuer')).toBeTruthy();
      expect(screen.getByText(/Unsafe security default in production environments/i)).toBeTruthy();

      // Reviewer mode hides the authoring button & form
      expect(screen.queryByRole('button', { name: /Add Decision/i })).toBeNull();
      expect(screen.queryByText(/Record New Design Decision/i)).toBeNull();

      // Author mode exposes Add Decision -> Record New Design Decision form
      rerender(<DecisionsTab doc={doc} isAuthorMode={true} onUpdateDoc={vi.fn()} />);
      const addDecisionBtn = screen.getByRole('button', { name: /Add Decision/i });
      fireEvent.click(addDecisionBtn);
      expect(screen.getByText('Record New Design Decision')).toBeTruthy();
    });
  });

  describe('AC-4: BlastRadiusTab, CrossFileImpactGraph, ReviewReadinessView & VerificationTab', () => {
    it('hides empty Subsystem Crossings tab and System Boundary Crossings section in Reviewer mode, and aligns layer names with CrossFileImpactGraph', () => {
      const doc = makeGitDoc({
        changeMap: {
          summary: 'Scoped auth hardening.',
          blastRadius: 'low',
          subsystems: ['Auth Core'],
          boundaries: [],
        },
      });

      const { rerender } = render(
        <BlastRadiusTab
          doc={doc}
          isAuthorMode={false}
          fileIndex={buildFileIndex(doc.files)}
          onUpdateDoc={vi.fn()}
          onJumpToFile={vi.fn()}
        />
      );

      // Reviewer mode hides empty Subsystem Crossings tab & empty System Boundary Crossings (0) section
      expect(screen.queryByRole('button', { name: /Subsystem Crossings/i })).toBeNull();
      expect(screen.queryByText(/System Boundary Crossings/i)).toBeNull();
      expect(screen.queryByText(/No explicit system boundary crossings/i)).toBeNull();

      // Consistent 4-layer terminology across BlastRadiusTab & CrossFileImpactGraph
      const graphSvg = screen.getByRole('group', { name: /Cross-file impact graph/i });
      expect(graphSvg.textContent).toContain('CORE LOGIC (1)');
      expect(graphSvg.textContent).toContain('WIRING & HEADERS (1)');
      expect(graphSvg.textContent).toContain('CONFIG (1)');
      expect(graphSvg.textContent).toContain('TESTS (1)');

      expect(screen.getByRole('heading', { name: 'Core Logic' })).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Wiring & Headers' })).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Config' })).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Tests' })).toBeTruthy();

      // Author mode shows a single concise Add Boundary Crossing button instead of duplicate empty states
      rerender(
        <BlastRadiusTab
          doc={doc}
          isAuthorMode={true}
          fileIndex={buildFileIndex(doc.files)}
          onUpdateDoc={vi.fn()}
          onJumpToFile={vi.fn()}
        />
      );
      expect(screen.queryByRole('button', { name: /Subsystem Crossings/i })).toBeNull();
      expect(screen.queryByText(/No explicit system boundary crossings/i)).toBeNull();
      const addBoundaryBtn = screen.getByRole('button', { name: /Add Boundary Crossing/i });
      fireEvent.click(addBoundaryBtn);
      expect(screen.getByLabelText('From subsystem')).toBeTruthy();
    });

    it('renders consistent layer labels in CrossFileImpactGraph table view', () => {
      const doc = makeGitDoc();
      render(<CrossFileImpactGraph doc={doc} onJumpToFile={vi.fn()} />);

      fireEvent.click(screen.getByRole('button', { name: 'Table' }));
      const table = screen.getByRole('table');
      expect(within(table).getByText('Core Logic')).toBeTruthy();
      expect(within(table).getByText('Wiring & Headers')).toBeTruthy();
      expect(within(table).getByText('Config')).toBeTruthy();
      expect(within(table).getByText('Tests')).toBeTruthy();
    });

    it('displays plain Low Impact, Medium Impact, and High Impact badges in ReviewReadinessView', () => {
      for (const [level, expectedLabel] of [
        ['low', 'Low Impact'],
        ['medium', 'Medium Impact'],
        ['high', 'High Impact'],
      ] as const) {
        const doc = makeGitDoc({
          changeMap: {
            summary: 'Impact test.',
            blastRadius: level,
            subsystems: [],
            boundaries: [],
          },
        });

        const { unmount } = render(
          <ClarityTooltipProvider>
            <ReviewReadinessView
              doc={doc}
              isAuthorMode={false}
              auditingRisks={false}
              reviewSession={makeSession()}
              onUpdateReviewSession={vi.fn()}
              onUpdateDoc={vi.fn()}
              onJumpToAnchor={vi.fn()}
              onJumpToFile={vi.fn()}
              onJumpToQa={vi.fn()}
            />
          </ClarityTooltipProvider>
        );

        expect(screen.getByText(expectedLabel)).toBeTruthy();
        expect(screen.queryByText(/LOW BLAST|MEDIUM BLAST|HIGH BLAST/)).toBeNull();
        unmount();
      }
    });

    it('hides Add Verification Check authoring button & form in Reviewer mode while keeping status toggles, and replaces "this CL" with "this change"', () => {
      const doc = makeGitDoc({
        verification: {
          cases: [
            {
              id: 'ver-1',
              name: 'Token validator unit suite',
              kind: 'automated',
              status: 'pending',
              result: 'Awaiting local re-run.',
            },
          ],
        },
      });
      const onUpdateDoc = vi.fn();

      const { rerender } = render(
        <VerificationTab
          doc={doc}
          isAuthorMode={false}
          passCount={0}
          failCount={0}
          pendingVerCount={1}
          onUpdateDoc={onUpdateDoc}
        />
      );

      // Authoring button hidden in Reviewer mode
      expect(screen.queryByRole('button', { name: /Add Verification Check/i })).toBeNull();
      // Copy uses "this change" rather than hardcoded "this CL"
      expect(screen.getByText(/proving this change works/i)).toBeTruthy();
      expect(screen.queryByText(/\bthis CL\b/)).toBeNull();

      // Reviewer can still toggle Pass / Pending / Fail
      fireEvent.click(screen.getByRole('button', { name: /^Pass$/i }));
      expect(onUpdateDoc).toHaveBeenCalledTimes(1);

      // Author mode shows Add Verification Check button & form
      rerender(
        <VerificationTab
          doc={doc}
          isAuthorMode={true}
          passCount={0}
          failCount={0}
          pendingVerCount={1}
          onUpdateDoc={onUpdateDoc}
        />
      );
      const addCheckBtn = screen.getByRole('button', { name: /Add Verification Check/i });
      fireEvent.click(addCheckBtn);
      expect(screen.getByLabelText(/Case Name \*/i)).toBeTruthy();
      expect(screen.getByLabelText(/Screenshot URL \/ Data URI/i)).toBeTruthy();
    });
  });
});
