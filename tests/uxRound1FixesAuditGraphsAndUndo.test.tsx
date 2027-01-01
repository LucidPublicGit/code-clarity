// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ChangeMapBoundary, ClarityDocument, CodeFile, VerificationCase } from '@shared/schema';
import { saveReadingDepth } from '@/lib/readingDepth';
import { BlastRadiusGraph } from '@/components/readiness/BlastRadiusGraph';
import { CrossFileImpactGraph } from '@/components/readiness/CrossFileImpactGraph';
import { RevisionsTab } from '@/components/readiness/RevisionsTab';
import { BlastRadiusTab } from '@/components/readiness/BlastRadiusTab';
import { DecisionsTab } from '@/components/readiness/DecisionsTab';
import { AssumptionsTab } from '@/components/readiness/AssumptionsTab';
import { VerificationTab } from '@/components/readiness/VerificationTab';
import { ReviewReadinessView } from '@/components/ReviewReadinessView';
import { buildFileIndex } from '@/components/readiness/shared';
import type { ReviewSessionState } from '@/components/readiness/types';

function makeFiles(): CodeFile[] {
  return [
    {
      id: 'f-core',
      path: 'src/core/session.ts',
      language: 'typescript',
      category: 'core',
      status: 'modified',
      additions: 20,
      deletions: 5,
      summary: 'Validates session tokens.',
      lines: [
        { lineNumber: 1, text: "import { loadCfg } from '../config/auth';", change: 'added' },
        { lineNumber: 2, text: 'export function verify(tok: string) { return tok.startsWith(loadCfg().iss); }', change: 'added' },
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
      summary: 'Calls session validator in HTTP pipeline.',
      lines: [
        { lineNumber: 1, text: "import { verify } from '../core/session';", change: 'added' },
        { lineNumber: 2, text: 'export function guard(h: string) { return verify(h); }', change: 'added' },
      ],
    },
    {
      id: 'f-config',
      path: 'src/config/auth.ts',
      language: 'typescript',
      category: 'config',
      status: 'modified',
      additions: 6,
      deletions: 1,
      summary: 'Configures issuer and leeway.',
      lines: [{ lineNumber: 1, text: 'export function loadCfg() { return { iss: "cc" }; }', change: 'added' }],
    },
    {
      id: 'f-test',
      path: 'tests/session.test.ts',
      language: 'typescript',
      category: 'test',
      status: 'added',
      additions: 15,
      deletions: 0,
      summary: 'Unit tests for session verification.',
      lines: [{ lineNumber: 1, text: 'expect(verify("cc:1")).toBe(true);', change: 'added' }],
    },
  ];
}

function makeBoundaries(): ChangeMapBoundary[] {
  return [
    {
      id: 'bnd-1',
      from: 'HTTP Middleware',
      to: 'Auth Core',
      protocol: 'verify()',
      riskNote: 'Clock skew mismatch rejects valid tokens.',
      severity: 'high',
      fileIds: ['f-core', 'f-wiring'],
    },
    {
      id: 'bnd-2',
      from: 'Auth Core',
      to: 'Config Loader',
      protocol: 'loadCfg()',
      riskNote: 'Blank issuer would allow all tokens.',
      severity: 'medium',
      fileIds: ['f-core', 'f-config'],
    },
  ];
}

function makeDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  const files = overrides.files ?? makeFiles();
  return {
    schemaVersion: '1.0',
    id: 'round1-audit-graphs-undo-doc',
    title: 'Harden session token verification',
    summary: 'Validates token audience and issuer across HTTP middleware and auth core.',
    createdAt: '2026-04-10T10:00:00.000Z',
    updatedAt: '2026-04-10T10:00:00.000Z',
    author: 'alex',
    vcs: {
      type: 'git',
      changelistId: 'PR #901',
      branchOrStream: 'feat/session-hardening',
      stats: { filesChanged: files.length, additions: 51, deletions: 8 },
    },
    files,
    conceptProposals: [],
    concepts: [],
    traces: [],
    changeMap: {
      summary: 'Auth token validation crosses middleware, core validator, and config.',
      blastRadius: 'high',
      subsystems: ['HTTP Middleware', 'Auth Core', 'Config Loader'],
      boundaries: makeBoundaries(),
    },
    assumptions: [
      {
        id: 'asm-1',
        statement: 'Issuer string is non-empty before prefix check.',
        category: 'security',
        severity: 'high',
        ifViolated: 'All tokens pass validation.',
        guardOrMitigation: 'Reject blank issuer at startup.',
        status: 'flagged',
      },
    ],
    decisions: [
      {
        id: 'dec-1',
        title: 'Validate token issuer synchronously',
        context: 'Hot path middleware cannot afford extra network hops.',
        chosenApproach: 'Check cached issuer prefix synchronously.',
        rationale: 'Zero network latency with hot-reloadable config.',
        alternatives: [
          {
            name: 'Remote introspection RPC',
            summary: 'Call identity service on each request.',
            pros: ['Immediate revocation'],
            cons: ['Adds 15ms p95 latency'],
            rejectedBecause: 'Unacceptable latency on every API call.',
          },
        ],
      },
    ],
    verification: {
      summary: 'Vitest unit and integration suite.',
      cases: [
        {
          id: 'ver-1',
          name: 'Token issuer unit suite',
          kind: 'automated',
          status: 'pass',
          commandOrSetup: 'npm test -- session',
          result: '10/10 assertions passed.',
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
    checkedFileIds: ['f-core', 'f-wiring', 'f-config', 'f-test'],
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

describe('Round 1 Fix C — Audit Graphs WAI-ARIA & Roving Tabindex, Sign-Off Unrun Guard, Buffered BlastRadius & Undo Toasts', () => {
  describe('AC-1: Audit SVG Graphs WAI-ARIA & Roving Tabindex', () => {
    it('BlastRadiusGraph uses role="group" (not role="img"), exposes strictly one tabIndex="0" SVG node, and navigates with Arrow/Home/End keys', () => {
      const onSelectSubsystem = vi.fn();
      const onSelectBoundary = vi.fn();
      const { container } = render(
        <BlastRadiusGraph
          boundaries={makeBoundaries()}
          blastRadius="high"
          onSelectSubsystem={onSelectSubsystem}
          onSelectBoundary={onSelectBoundary}
        />
      );

      // Root SVG uses role="group" so child role="button" elements are exposed to AT
      const svg = screen.getByRole('group', {
        name: /Subsystem boundary crossings diagram with 2 crossings/i,
      });
      expect(svg.tagName.toLowerCase()).toBe('svg');
      expect(container.querySelector('svg[role="img"]')).toBeNull();

      // Strictly ONE interactive SVG element has tabIndex="0"; all others have tabIndex="-1"
      const interactiveEls = within(svg).getAllByRole('button') as unknown as SVGGElement[];
      expect(interactiveEls.length).toBeGreaterThanOrEqual(5); // 3 subsystems + 2 protocol pills
      const zeroTabEls = interactiveEls.filter((el) => el.getAttribute('tabindex') === '0');
      const negTabEls = interactiveEls.filter((el) => el.getAttribute('tabindex') === '-1');
      expect(zeroTabEls).toHaveLength(1);
      expect(negTabEls).toHaveLength(interactiveEls.length - 1);

      // Focus the single tab stop and traverse forward via ArrowRight & ArrowDown
      interactiveEls[0].focus();
      expect(document.activeElement).toBe(interactiveEls[0]);

      fireEvent.keyDown(interactiveEls[0], { key: 'ArrowRight' });
      expect(document.activeElement).toBe(interactiveEls[1]);
      expect(interactiveEls[0].getAttribute('tabindex')).toBe('-1');
      expect(interactiveEls[1].getAttribute('tabindex')).toBe('0');

      fireEvent.keyDown(interactiveEls[1], { key: 'ArrowDown' });
      expect(document.activeElement).toBe(interactiveEls[2]);
      expect(interactiveEls[2].getAttribute('tabindex')).toBe('0');

      // ArrowLeft & ArrowUp traverse backward
      fireEvent.keyDown(interactiveEls[2], { key: 'ArrowLeft' });
      expect(document.activeElement).toBe(interactiveEls[1]);
      fireEvent.keyDown(interactiveEls[1], { key: 'ArrowUp' });
      expect(document.activeElement).toBe(interactiveEls[0]);

      // End jumps to the last pill; Home returns to the first node
      const lastEl = interactiveEls[interactiveEls.length - 1];
      fireEvent.keyDown(interactiveEls[0], { key: 'End' });
      expect(document.activeElement).toBe(lastEl);
      expect(lastEl.getAttribute('tabindex')).toBe('0');
      expect(
        interactiveEls.filter((el) => el.getAttribute('tabindex') === '0')
      ).toHaveLength(1);

      // Enter activates the focused protocol pill
      fireEvent.keyDown(lastEl, { key: 'Enter' });
      expect(onSelectBoundary).toHaveBeenCalledWith('bnd-2');

      fireEvent.keyDown(lastEl, { key: 'Home' });
      expect(document.activeElement).toBe(interactiveEls[0]);

      // Space activates the focused subsystem node
      fireEvent.keyDown(interactiveEls[0], { key: ' ' });
      expect(onSelectSubsystem).toHaveBeenCalledTimes(1);
    });

    it('CrossFileImpactGraph exposes strictly one tabIndex="0" SVG node and moves focus with Arrow/Home/End keys', () => {
      const doc = makeDoc();
      const onJumpToFile = vi.fn();

      render(<CrossFileImpactGraph doc={doc} onJumpToFile={onJumpToFile} />);

      const svg = screen.getByRole('group', {
        name: /Cross-file impact graph with 4 changed files/i,
      });
      const fileNodes = within(svg).getAllByRole('button') as unknown as SVGGElement[];
      expect(fileNodes).toHaveLength(4);

      // Strictly ONE tabIndex="0" node across the entire SVG graph
      expect(fileNodes.filter((el) => el.getAttribute('tabindex') === '0')).toHaveLength(1);
      expect(fileNodes.filter((el) => el.getAttribute('tabindex') === '-1')).toHaveLength(3);

      fileNodes[0].focus();
      expect(document.activeElement).toBe(fileNodes[0]);

      fireEvent.keyDown(fileNodes[0], { key: 'ArrowRight' });
      expect(document.activeElement).toBe(fileNodes[1]);
      expect(fileNodes[0].getAttribute('tabindex')).toBe('-1');
      expect(fileNodes[1].getAttribute('tabindex')).toBe('0');

      fireEvent.keyDown(fileNodes[1], { key: 'ArrowDown' });
      expect(document.activeElement).toBe(fileNodes[2]);

      fireEvent.keyDown(fileNodes[2], { key: 'End' });
      expect(document.activeElement).toBe(fileNodes[3]);
      expect(fileNodes[3].getAttribute('tabindex')).toBe('0');
      expect(fileNodes.filter((el) => el.getAttribute('tabindex') === '0')).toHaveLength(1);

      fireEvent.keyDown(fileNodes[3], { key: 'ArrowLeft' });
      expect(document.activeElement).toBe(fileNodes[2]);

      fireEvent.keyDown(fileNodes[2], { key: 'Home' });
      expect(document.activeElement).toBe(fileNodes[0]);

      // Enter triggers onJumpToFile for the focused file node
      fireEvent.keyDown(fileNodes[0], { key: 'Enter' });
      expect(onJumpToFile).toHaveBeenCalledWith(fileNodes[0].getAttribute('data-file-node'));
    });
  });

  describe('AC-2: Sign-Off Approve Guard Includes Unrun Verification Checks', () => {
    it('warns on Approve when verification checks are pending or not-run (even when failedChecks === 0) with View Verification jump', () => {
      const docWithNotRun = makeDoc({
        assumptions: [],
        verification: {
          summary: 'Verification suite',
          cases: [
            {
              id: 'ver-pass',
              name: 'Unit suite',
              kind: 'automated',
              status: 'pass',
              result: 'Passed',
            },
            {
              id: 'ver-not-run',
              name: 'Staging soak test',
              kind: 'manual',
              status: 'not-run' as VerificationCase['status'],
              result: 'Not executed yet',
            },
            {
              id: 'ver-pending',
              name: 'Load test',
              kind: 'benchmark',
              status: 'pending',
              result: 'Queued',
            },
          ],
        },
      });
      const onSelectSubtab = vi.fn();

      render(
        <RevisionsTab
          doc={docWithNotRun}
          isAuthorMode={false}
          reviewSession={makeSession({ verdict: 'approve' })}
          fileIndex={buildFileIndex(docWithNotRun.files)}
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
      expect(warning.textContent).toMatch(/2 verification checks not run yet/i);

      const jumpBtn = within(warning).getByRole('button', { name: /View Verification/i });
      fireEvent.click(jumpBtn);
      expect(onSelectSubtab).toHaveBeenCalledWith('verification');
    });

    it('enumerates both failed and unrun checks without duplicating the View Verification button', () => {
      const docMixed = makeDoc({
        assumptions: [],
        verification: {
          summary: 'Mixed results',
          cases: [
            {
              id: 'ver-fail',
              name: 'Failing check',
              kind: 'automated',
              status: 'fail',
              result: 'Assertion failed',
            },
            {
              id: 'ver-pending',
              name: 'Pending check',
              kind: 'manual',
              status: 'pending',
              result: 'Not run yet',
            },
          ],
        },
      });

      render(
        <RevisionsTab
          doc={docMixed}
          isAuthorMode={false}
          reviewSession={makeSession({ verdict: 'approve' })}
          fileIndex={buildFileIndex(docMixed.files)}
          qaMap={new Map()}
          openQaCount={0}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToFile={vi.fn()}
          onSelectSubtab={vi.fn()}
        />
      );

      const warning = screen.getByTestId('approve-verdict-warning');
      expect(warning.textContent).toMatch(/1 failed verification check/i);
      expect(warning.textContent).toMatch(/1 verification check not run yet/i);
      expect(within(warning).getAllByRole('button', { name: /View Verification/i })).toHaveLength(1);
    });
  });

  describe('AC-3: Buffered BlastRadiusTab Editor, ConfirmDialogs & Undo Toasts Across Audit', () => {
    it('BlastRadiusTab buffers boundary edits, validates non-empty fields, discards on Cancel/Escape, commits on Save, and guards delete with ConfirmDialog + Undo toast', () => {
      const initialDoc = makeDoc();
      const onUpdateSpy = vi.fn();
      const onShowToast = vi.fn();
      let latestDoc = initialDoc;

      function Harness() {
        const [doc, setDoc] = useState(initialDoc);
        latestDoc = doc;
        return (
          <BlastRadiusTab
            doc={doc}
            isAuthorMode={true}
            fileIndex={buildFileIndex(doc.files)}
            onUpdateDoc={(updater) => {
              onUpdateSpy();
              setDoc((prev) => updater(prev));
            }}
            onJumpToFile={vi.fn()}
            onShowToast={onShowToast}
          />
        );
      }

      render(<Harness />);

      // Expand System Boundary Crossings section
      fireEvent.click(screen.getByRole('button', { name: /System Boundary Crossings/i }));

      // Open inline boundary editor -> focuses From subsystem input
      fireEvent.click(
        screen.getByRole('button', { name: 'Edit boundary HTTP Middleware to Auth Core' })
      );
      const fromInput = screen.getByLabelText('Edit from subsystem') as HTMLInputElement;
      expect(document.activeElement).toBe(fromInput);

      // Typing does NOT mutate live doc
      fireEvent.change(fromInput, { target: { value: 'Unsaved Gateway' } });
      expect(onUpdateSpy).not.toHaveBeenCalled();

      // Cancel discards draft
      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
      expect(screen.queryByLabelText('Edit from subsystem')).toBeNull();
      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(latestDoc.changeMap?.boundaries[0].from).toBe('HTTP Middleware');

      // Re-open, type, and press Escape -> discards draft
      fireEvent.click(
        screen.getByRole('button', { name: 'Edit boundary HTTP Middleware to Auth Core' })
      );
      const escInput = screen.getByLabelText('Edit from subsystem') as HTMLInputElement;
      fireEvent.change(escInput, { target: { value: 'Discarded on Escape' } });
      fireEvent.keyDown(escInput, { key: 'Escape' });
      expect(screen.queryByLabelText('Edit from subsystem')).toBeNull();
      expect(onUpdateSpy).not.toHaveBeenCalled();

      // Re-open, blank required fields, click Save Changes -> blocks with role="alert" messages
      fireEvent.click(
        screen.getByRole('button', { name: 'Edit boundary HTTP Middleware to Auth Core' })
      );
      const editFrom = screen.getByLabelText('Edit from subsystem') as HTMLInputElement;
      const editTo = screen.getByLabelText('Edit to subsystem') as HTMLInputElement;
      const editProtocol = screen.getByLabelText('Edit protocol or RPC') as HTMLInputElement;
      const editRisk = screen.getByLabelText('Edit boundary risk note') as HTMLTextAreaElement;

      fireEvent.change(editFrom, { target: { value: '   ' } });
      fireEvent.change(editTo, { target: { value: '' } });
      fireEvent.change(editProtocol, { target: { value: '  ' } });
      fireEvent.change(editRisk, { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

      expect(onUpdateSpy).not.toHaveBeenCalled();
      const alerts = screen.getAllByRole('alert');
      expect(alerts).toHaveLength(4);

      // Fill valid trimmed values and Save Changes -> commits once and closes editor
      fireEvent.change(editFrom, { target: { value: '  Edge Gateway  ' } });
      fireEvent.change(editTo, { target: { value: '  Token Validator  ' } });
      fireEvent.change(editProtocol, { target: { value: '  verifyToken()  ' } });
      fireEvent.change(editRisk, { target: { value: '  Must reject expired JWTs.  ' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

      expect(onUpdateSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByLabelText('Edit from subsystem')).toBeNull();
      expect(latestDoc.changeMap?.boundaries[0]).toMatchObject({
        from: 'Edge Gateway',
        to: 'Token Validator',
        protocol: 'verifyToken()',
        riskNote: 'Must reject expired JWTs.',
      });

      // Delete boundary -> guarded by ConfirmDialog
      fireEvent.click(
        screen.getByRole('button', { name: 'Delete boundary Edge Gateway to Token Validator' })
      );
      const dialog = screen.getByRole('alertdialog');
      expect(dialog.textContent).toContain('Delete Boundary Crossing');
      expect(latestDoc.changeMap?.boundaries).toHaveLength(2);

      // Cancel preserves boundary
      fireEvent.click(within(dialog).getByRole('button', { name: /^Cancel$/i }));
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(latestDoc.changeMap?.boundaries).toHaveLength(2);

      // Confirm deletes boundary and emits Undo-capable toast
      fireEvent.click(
        screen.getByRole('button', { name: 'Delete boundary Edge Gateway to Token Validator' })
      );
      fireEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: /Delete Boundary/i })
      );
      expect(latestDoc.changeMap?.boundaries).toHaveLength(1);
      expect(onShowToast).toHaveBeenCalledWith(
        'Deleted boundary "Edge Gateway → Token Validator"',
        'info',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Undo' }),
        })
      );

      // Clicking Undo restores the deleted boundary via fallback
      act(() => {
        onShowToast.mock.calls[0][2].action.onClick();
      });
      expect(latestDoc.changeMap?.boundaries).toHaveLength(2);
      expect(latestDoc.changeMap?.boundaries[0].from).toBe('Edge Gateway');
    });

    it('DecisionsTab guards alternative deletion with ConfirmDialog + Undo toast and emits Undo toast on decision deletion', () => {
      const initialDoc = makeDoc();
      const onShowToast = vi.fn();
      let latestDoc = initialDoc;

      function Harness() {
        const [doc, setDoc] = useState(initialDoc);
        latestDoc = doc;
        return (
          <DecisionsTab
            doc={doc}
            isAuthorMode={true}
            onUpdateDoc={(updater) => setDoc((prev) => updater(prev))}
            onShowToast={onShowToast}
          />
        );
      }

      render(<Harness />);

      // Alternative deletion opens ConfirmDialog
      fireEvent.click(
        screen.getByRole('button', { name: 'Delete alternative Remote introspection RPC' })
      );
      const altDialog = screen.getByRole('alertdialog');
      expect(altDialog.textContent).toContain('Delete Rejected Alternative');
      expect(latestDoc.decisions?.[0].alternatives).toHaveLength(1);

      // Cancel preserves alternative
      fireEvent.click(within(altDialog).getByRole('button', { name: /^Cancel$/i }));
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(latestDoc.decisions?.[0].alternatives).toHaveLength(1);

      // Confirm deletes alternative and emits Undo toast
      fireEvent.click(
        screen.getByRole('button', { name: 'Delete alternative Remote introspection RPC' })
      );
      fireEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: /Delete Alternative/i })
      );
      expect(latestDoc.decisions?.[0].alternatives).toHaveLength(0);
      expect(onShowToast).toHaveBeenCalledWith(
        'Deleted alternative "Remote introspection RPC"',
        'info',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Undo' }),
        })
      );

      // Undo restores alternative
      act(() => {
        onShowToast.mock.calls[0][2].action.onClick();
      });
      expect(latestDoc.decisions?.[0].alternatives).toHaveLength(1);
      expect(latestDoc.decisions?.[0].alternatives[0].name).toBe('Remote introspection RPC');

      onShowToast.mockClear();

      // Decision deletion emits Undo toast and restores on Undo
      fireEvent.click(screen.getByRole('button', { name: 'Delete decision' }));
      fireEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: /Delete Decision/i })
      );
      expect(latestDoc.decisions).toHaveLength(0);
      expect(onShowToast).toHaveBeenCalledWith(
        'Deleted decision "Validate token issuer synchronously"',
        'info',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Undo' }),
        })
      );

      act(() => {
        onShowToast.mock.calls[0][2].action.onClick();
      });
      expect(latestDoc.decisions).toHaveLength(1);
      expect(latestDoc.decisions?.[0].id).toBe('dec-1');
    });

    it('AssumptionsTab and VerificationTab emit Undo-capable delete toasts and ReviewReadinessView forwards onShowToast and onUndo', () => {
      const initialDoc = makeDoc();
      const onShowToast = vi.fn();
      const onUndo = vi.fn();
      let latestDoc = initialDoc;

      function AssumptionsHarness() {
        const [doc, setDoc] = useState(initialDoc);
        latestDoc = doc;
        return (
          <AssumptionsTab
            doc={doc}
            isAuthorMode={true}
            auditingRisks={false}
            fileIndex={buildFileIndex(doc.files)}
            onUpdateDoc={(updater) => setDoc((prev) => updater(prev))}
            onJumpToAnchor={vi.fn()}
            onShowToast={onShowToast}
          />
        );
      }

      const { unmount } = render(<AssumptionsHarness />);
      fireEvent.click(screen.getByRole('button', { name: 'Delete risk' }));
      fireEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: /Delete Risk/i })
      );
      expect(latestDoc.assumptions).toHaveLength(0);
      expect(onShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Deleted risk'),
        'info',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Undo' }),
        })
      );

      act(() => {
        onShowToast.mock.calls[0][2].action.onClick();
      });
      expect(latestDoc.assumptions).toHaveLength(1);
      expect(latestDoc.assumptions?.[0].id).toBe('asm-1');
      unmount();

      onShowToast.mockClear();

      // VerificationTab mounted via ReviewReadinessView receives forwarded onShowToast & onUndo
      function ReadinessHarness() {
        const [doc, setDoc] = useState(initialDoc);
        latestDoc = doc;
        return (
          <ReviewReadinessView
            doc={doc}
            isAuthorMode={true}
            auditingRisks={false}
            reviewSession={makeSession()}
            subtabRequest={{ subtab: 'verification', nonce: 1 }}
            onUpdateReviewSession={vi.fn()}
            onUpdateDoc={(updater) => setDoc((prev) => updater(prev))}
            onJumpToAnchor={vi.fn()}
            onJumpToFile={vi.fn()}
            onShowToast={onShowToast}
            onUndo={onUndo}
          />
        );
      }

      render(<ReadinessHarness />);
      fireEvent.click(screen.getByRole('button', { name: 'Delete verification case' }));
      fireEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: /Delete Case/i })
      );
      expect(latestDoc.verification?.cases).toHaveLength(0);
      expect(onShowToast).toHaveBeenCalledWith(
        'Deleted verification case "Token issuer unit suite"',
        'info',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Undo' }),
        })
      );

      // When onUndo is provided, clicking Undo invokes onUndo
      act(() => {
        onShowToast.mock.calls[0][2].action.onClick();
      });
      expect(onUndo).toHaveBeenCalledTimes(1);
    });

    it('buffers top-level Edit Map scope edits, preserves trailing commas while typing subsystems, validates non-empty summary, and commits only on Save Scope', () => {
      const initialDoc = makeDoc();
      let latestDoc = initialDoc;
      const onUpdateDoc = vi.fn((updater: (prev: ClarityDocument) => ClarityDocument) => {
        latestDoc = updater(latestDoc);
      });
      const onShowToast = vi.fn();

      function Harness() {
        const [doc, setDoc] = useState(initialDoc);
        return (
          <BlastRadiusTab
            doc={doc}
            isAuthorMode={true}
            fileIndex={buildFileIndex(doc.files)}
            checkedFileIds={new Set()}
            onUpdateDoc={(updater) => {
              onUpdateDoc(updater);
              setDoc((prev) => updater(prev));
            }}
            onJumpToFile={vi.fn()}
            onShowToast={onShowToast}
          />
        );
      }

      render(<Harness />);
      fireEvent.click(screen.getByRole('button', { name: /Edit Map/i }));

      const summaryInput = screen.getByLabelText('Change map summary') as HTMLTextAreaElement;
      const subsystemsInput = screen.getByLabelText(
        'Subsystems (comma-separated)'
      ) as HTMLInputElement;

      // Typing & clicking impact level must NOT mutate live doc
      fireEvent.click(screen.getByRole('button', { name: /Low Impact/i }));
      fireEvent.change(subsystemsInput, { target: { value: 'Auth, Session, ' } });
      expect(subsystemsInput.value).toBe('Auth, Session, ');
      expect(onUpdateDoc).not.toHaveBeenCalled();

      // Blank summary blocked with inline role="alert"
      fireEvent.change(summaryInput, { target: { value: '   ' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Scope/i }));
      expect(screen.getByRole('alert').textContent).toMatch(/summary is required/i);
      expect(onUpdateDoc).not.toHaveBeenCalled();

      // Escape discards unsaved scope draft cleanly
      fireEvent.keyDown(summaryInput, { key: 'Escape' });
      expect(screen.queryByLabelText('Change map summary')).toBeNull();
      expect(latestDoc.changeMap?.blastRadius).toBe('high');

      // Re-open, enter valid edits with comma-separated subsystems, and Save Scope
      fireEvent.click(screen.getByRole('button', { name: /Edit Map/i }));
      const reopenedSummary = screen.getByLabelText('Change map summary') as HTMLTextAreaElement;
      const reopenedSubsystems = screen.getByLabelText(
        'Subsystems (comma-separated)'
      ) as HTMLInputElement;
      fireEvent.click(screen.getByRole('button', { name: /Low Impact/i }));
      fireEvent.change(reopenedSummary, {
        target: { value: '  Hardened token & session boundaries  ' },
      });
      fireEvent.change(reopenedSubsystems, { target: { value: 'Auth, Session, Audit' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Scope/i }));

      expect(onUpdateDoc).toHaveBeenCalledTimes(1);
      expect(latestDoc.changeMap?.blastRadius).toBe('low');
      expect(latestDoc.changeMap?.summary).toBe('Hardened token & session boundaries');
      expect(latestDoc.changeMap?.subsystems).toEqual(['Auth', 'Session', 'Audit']);
      expect(screen.queryByLabelText('Change map summary')).toBeNull();
    });

    it('uses honest Undo-consistent wording in AssumptionsTab, DecisionsTab, and VerificationTab delete dialogs', () => {
      const doc = makeDoc();
      render(
        <ReviewReadinessView
          doc={doc}
          isAuthorMode={true}
          auditingRisks={false}
          reviewSession={makeSession()}
          subtabRequest={{ subtab: 'assumptions', nonce: 1 }}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
          onJumpToFile={vi.fn()}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: 'Delete risk' }));
      const riskDialog = screen.getByRole('alertdialog');
      expect(riskDialog.textContent).toMatch(/restore it with Undo/i);
      expect(riskDialog.textContent).not.toMatch(/Permanently delete/i);
      fireEvent.click(within(riskDialog).getByRole('button', { name: 'Cancel' }));
      cleanup();

      render(
        <ReviewReadinessView
          doc={doc}
          isAuthorMode={true}
          auditingRisks={false}
          reviewSession={makeSession()}
          subtabRequest={{ subtab: 'decisions', nonce: 2 }}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
          onJumpToFile={vi.fn()}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: 'Delete decision' }));
      const decDialog = screen.getByRole('alertdialog');
      expect(decDialog.textContent).toMatch(/restore it with Undo/i);
      expect(decDialog.textContent).not.toMatch(/Permanently delete/i);
      fireEvent.click(within(decDialog).getByRole('button', { name: 'Cancel' }));
      cleanup();

      render(
        <ReviewReadinessView
          doc={doc}
          isAuthorMode={true}
          auditingRisks={false}
          reviewSession={makeSession()}
          subtabRequest={{ subtab: 'verification', nonce: 3 }}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
          onJumpToFile={vi.fn()}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: 'Delete verification case' }));
      const verDialog = screen.getByRole('alertdialog');
      expect(verDialog.textContent).toMatch(/restore it with Undo/i);
      expect(verDialog.textContent).not.toMatch(/Permanently delete/i);
    });
  });
});
