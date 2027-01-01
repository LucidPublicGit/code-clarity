// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile } from '@shared/schema';
import { saveReadingDepth } from '@/lib/readingDepth';
import { AssumptionsTab } from '@/components/readiness/AssumptionsTab';
import { DecisionsTab } from '@/components/readiness/DecisionsTab';
import { VerificationTab } from '@/components/readiness/VerificationTab';
import { BlastRadiusTab } from '@/components/readiness/BlastRadiusTab';
import { buildFileIndex } from '@/components/readiness/shared';

function makeFiles(): CodeFile[] {
  return [
    {
      id: 'f-core',
      path: 'src/core/auth.ts',
      language: 'typescript',
      category: 'core',
      status: 'modified',
      additions: 14,
      deletions: 2,
      summary: 'Validates session tokens.',
      lines: [
        { lineNumber: 1, text: 'export function verifyToken(token: string) {', change: 'context' },
        { lineNumber: 2, text: '  return token.trim().length > 0;', change: 'added' },
        { lineNumber: 3, text: '}', change: 'context' },
      ],
    },
  ];
}

function makeDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  const files = overrides.files ?? makeFiles();
  return {
    schemaVersion: '1.0',
    id: 'round3-create-form-validation-doc',
    title: 'Validate audit creation forms inline',
    summary: 'Ensures all 4 audit creation forms use noValidate + inline role="alert" validation.',
    createdAt: '2026-04-12T10:00:00.000Z',
    updatedAt: '2026-04-12T10:00:00.000Z',
    author: 'alex',
    vcs: {
      type: 'git',
      changelistId: 'PR #990',
      branchOrStream: 'feat/audit-form-validation',
      stats: { filesChanged: files.length, additions: 14, deletions: 2 },
    },
    files,
    conceptProposals: [],
    concepts: [],
    traces: [],
    changeMap: {
      summary: 'Scoped to auth boundary validation.',
      blastRadius: 'medium',
      subsystems: ['API Gateway', 'Auth Core'],
      boundaries: [],
    },
    assumptions: [],
    decisions: [],
    verification: {
      summary: 'Vitest verification log.',
      cases: [],
    },
    glossary: [],
    qa: [],
    revisions: [],
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  saveReadingDepth('guided');
  vi.restoreAllMocks();
});

describe('Round 3 Fix 3 — Consistent noValidate + Inline role="alert" Validation Across Audit Creation Forms', () => {
  describe('AC-1: AssumptionsTab Create Risk Form (Author & Reviewer modes)', () => {
    it('uses noValidate, blocks empty/whitespace submit with role="alert", aria-invalid="true", and focus, clears on change/cancel, and submits valid input in Author mode', () => {
      const initialDoc = makeDoc();
      const onUpdateSpy = vi.fn();
      let latestDoc = initialDoc;

      function Harness() {
        const [doc, setDoc] = useState(initialDoc);
        latestDoc = doc;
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

      const { container } = render(<Harness />);

      fireEvent.click(screen.getAllByRole('button', { name: /Add Risk \/ Assumption/i })[0]);

      const form = container.querySelector('form') as HTMLFormElement;
      expect(form).toBeTruthy();
      expect(form.noValidate).toBe(true);

      const statementInput = screen.getByLabelText(/Risk or Assumption \*/i) as HTMLInputElement;
      expect(statementInput.required).toBe(false);
      expect(statementInput.getAttribute('aria-invalid')).toBe('false');

      // Submitting empty fails with inline role="alert", aria-invalid="true", and focus
      fireEvent.click(screen.getByRole('button', { name: /Save Risk \/ Assumption/i }));
      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('alert').textContent).toMatch(/statement is required/i);
      expect(statementInput.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(statementInput);

      // Whitespace-only input also fails validation
      fireEvent.change(statementInput, { target: { value: '   \t  ' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Risk \/ Assumption/i }));
      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('alert').textContent).toMatch(/statement is required/i);
      expect(statementInput.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(statementInput);

      // Cancel clears error state when re-opened
      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
      fireEvent.click(screen.getAllByRole('button', { name: /Add Risk \/ Assumption/i })[0]);
      expect(screen.queryByRole('alert')).toBeNull();

      // Re-trigger alert, then enter valid input -> clears alert immediately and submits cleanly
      const reopenedInput = screen.getByLabelText(/Risk or Assumption \*/i) as HTMLInputElement;
      fireEvent.click(screen.getByRole('button', { name: /Save Risk \/ Assumption/i }));
      expect(screen.getByRole('alert')).toBeTruthy();

      fireEvent.change(reopenedInput, {
        target: { value: '  Auth token expiry is checked before route execution.  ' },
      });
      expect(screen.queryByRole('alert')).toBeNull();
      expect(reopenedInput.getAttribute('aria-invalid')).toBe('false');

      fireEvent.click(screen.getByRole('button', { name: /Save Risk \/ Assumption/i }));
      expect(onUpdateSpy).toHaveBeenCalledTimes(1);
      expect(latestDoc.assumptions).toHaveLength(1);
      expect(latestDoc.assumptions?.[0].statement).toBe(
        'Auth token expiry is checked before route execution.'
      );
      expect(screen.queryByLabelText(/Risk or Assumption \*/i)).toBeNull();
    });

    it('validates the Reviewer quick-flag form inline with noValidate, role="alert", aria-invalid="true", and focus', () => {
      const initialDoc = makeDoc();
      const onUpdateSpy = vi.fn();
      let latestDoc = initialDoc;

      function Harness() {
        const [doc, setDoc] = useState(initialDoc);
        latestDoc = doc;
        return (
          <AssumptionsTab
            doc={doc}
            isAuthorMode={false}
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

      const { container } = render(<Harness />);

      fireEvent.click(screen.getAllByRole('button', { name: /Flag a Risk/i })[0]);

      const form = container.querySelector('form') as HTMLFormElement;
      expect(form.noValidate).toBe(true);

      const statementInput = screen.getByLabelText(/Risk or Assumption \*/i) as HTMLInputElement;
      expect(statementInput.required).toBe(false);

      fireEvent.change(statementInput, { target: { value: '   ' } });
      fireEvent.click(screen.getByRole('button', { name: /^Flag Risk$/i }));
      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('alert').textContent).toMatch(/statement is required/i);
      expect(statementInput.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(statementInput);

      fireEvent.change(statementInput, {
        target: { value: 'Missing rate limit on login retries' },
      });
      expect(screen.queryByRole('alert')).toBeNull();
      expect(statementInput.getAttribute('aria-invalid')).toBe('false');

      fireEvent.click(screen.getByRole('button', { name: /^Flag Risk$/i }));
      expect(onUpdateSpy).toHaveBeenCalledTimes(1);
      expect(latestDoc.assumptions).toHaveLength(1);
      expect(latestDoc.assumptions?.[0]).toMatchObject({
        statement: 'Missing rate limit on login retries',
        status: 'flagged',
      });
    });
  });

  describe('AC-2: DecisionsTab Create Decision Form', () => {
    it('uses noValidate, validates title and chosenApproach inline with role="alert", aria-invalid="true", focus-to-first-invalid-field, clears on change/cancel, and submits cleanly', () => {
      const initialDoc = makeDoc();
      const onUpdateSpy = vi.fn();
      let latestDoc = initialDoc;

      function Harness() {
        const [doc, setDoc] = useState(initialDoc);
        latestDoc = doc;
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

      const { container } = render(<Harness />);

      fireEvent.click(screen.getAllByRole('button', { name: /Add Decision/i })[0]);

      const form = container.querySelector('form') as HTMLFormElement;
      expect(form).toBeTruthy();
      expect(form.noValidate).toBe(true);

      const titleInput = screen.getByLabelText(/Decision Title \*/i) as HTMLInputElement;
      const chosenInput = screen.getByLabelText(/Chosen Approach \*/i) as HTMLTextAreaElement;
      expect(titleInput.required).toBe(false);
      expect(chosenInput.required).toBe(false);

      // Submit with whitespace-only required fields -> 2 alerts, both aria-invalid="true", focus moves to title
      fireEvent.change(titleInput, { target: { value: '   ' } });
      fireEvent.change(chosenInput, { target: { value: '\n  ' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Decision/i }));

      expect(onUpdateSpy).not.toHaveBeenCalled();
      const alerts = screen.getAllByRole('alert');
      expect(alerts).toHaveLength(2);
      expect(alerts.map((a) => a.textContent).join(' ')).toMatch(/title is required/i);
      expect(alerts.map((a) => a.textContent).join(' ')).toMatch(/chosen approach is required/i);
      expect(titleInput.getAttribute('aria-invalid')).toBe('true');
      expect(chosenInput.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(titleInput);

      // Filling title clears title alert; submitting again focuses chosenApproach
      fireEvent.change(titleInput, { target: { value: 'Use short-lived JWTs' } });
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(titleInput.getAttribute('aria-invalid')).toBe('false');

      fireEvent.click(screen.getByRole('button', { name: /Save Decision/i }));
      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(chosenInput.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(chosenInput);

      // Cancel clears errors on re-open
      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
      fireEvent.click(screen.getAllByRole('button', { name: /Add Decision/i })[0]);
      expect(screen.queryByRole('alert')).toBeNull();

      // Enter valid values and submit cleanly
      const reopenedTitle = screen.getByLabelText(/Decision Title \*/i) as HTMLInputElement;
      const reopenedChosen = screen.getByLabelText(/Chosen Approach \*/i) as HTMLTextAreaElement;
      fireEvent.change(reopenedTitle, { target: { value: '  Use short-lived JWTs  ' } });
      fireEvent.change(reopenedChosen, { target: { value: '  Sign 15-minute Ed25519 tokens  ' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Decision/i }));

      expect(onUpdateSpy).toHaveBeenCalledTimes(1);
      expect(latestDoc.decisions).toHaveLength(1);
      expect(latestDoc.decisions?.[0]).toMatchObject({
        title: 'Use short-lived JWTs',
        chosenApproach: 'Sign 15-minute Ed25519 tokens',
      });
      expect(screen.queryByLabelText(/Decision Title \*/i)).toBeNull();
    });
  });

  describe('AC-3: VerificationTab Create Verification Case Form', () => {
    it('uses noValidate, validates name and result inline with role="alert", aria-invalid="true", focus-to-first-invalid-field, clears on change/cancel, and submits cleanly', () => {
      const initialDoc = makeDoc();
      const onUpdateSpy = vi.fn();
      let latestDoc = initialDoc;

      function Harness() {
        const [doc, setDoc] = useState(initialDoc);
        latestDoc = doc;
        return (
          <VerificationTab
            doc={doc}
            isAuthorMode={true}
            passCount={0}
            failCount={0}
            pendingVerCount={0}
            onUpdateDoc={(updater) => {
              onUpdateSpy();
              setDoc((prev) => updater(prev));
            }}
          />
        );
      }

      const { container } = render(<Harness />);

      fireEvent.click(screen.getAllByRole('button', { name: /Add Verification Check/i })[0]);

      const form = container.querySelector('form') as HTMLFormElement;
      expect(form).toBeTruthy();
      expect(form.noValidate).toBe(true);

      const nameInput = screen.getByLabelText(/Case Name \*/i) as HTMLInputElement;
      const resultInput = screen.getByLabelText(/Observed Result \*/i) as HTMLInputElement;
      expect(nameInput.required).toBe(false);
      expect(resultInput.required).toBe(false);

      // Submit empty/whitespace required fields -> 2 alerts, both aria-invalid="true", focus moves to Case Name
      fireEvent.change(nameInput, { target: { value: '  ' } });
      fireEvent.change(resultInput, { target: { value: '\t' } });
      fireEvent.click(screen.getByRole('button', { name: /^Add Case$/i }));

      expect(onUpdateSpy).not.toHaveBeenCalled();
      const alerts = screen.getAllByRole('alert');
      expect(alerts).toHaveLength(2);
      expect(alerts.map((a) => a.textContent).join(' ')).toMatch(/name is required/i);
      expect(alerts.map((a) => a.textContent).join(' ')).toMatch(/result is required/i);
      expect(nameInput.getAttribute('aria-invalid')).toBe('true');
      expect(resultInput.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(nameInput);

      // Filling Case Name clears its alert; submitting again focuses Observed Result
      fireEvent.change(nameInput, { target: { value: 'Token expiry regression suite' } });
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(nameInput.getAttribute('aria-invalid')).toBe('false');

      fireEvent.click(screen.getByRole('button', { name: /^Add Case$/i }));
      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(resultInput.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(resultInput);

      // Cancel clears errors on re-open
      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
      fireEvent.click(screen.getAllByRole('button', { name: /Add Verification Check/i })[0]);
      expect(screen.queryByRole('alert')).toBeNull();

      // Enter valid values and submit cleanly
      const reopenedName = screen.getByLabelText(/Case Name \*/i) as HTMLInputElement;
      const reopenedResult = screen.getByLabelText(/Observed Result \*/i) as HTMLInputElement;
      fireEvent.change(reopenedName, { target: { value: '  Token expiry regression suite  ' } });
      fireEvent.change(reopenedResult, { target: { value: '  18/18 tests passed in 0.9s  ' } });
      fireEvent.click(screen.getByRole('button', { name: /^Add Case$/i }));

      expect(onUpdateSpy).toHaveBeenCalledTimes(1);
      expect(latestDoc.verification?.cases).toHaveLength(1);
      expect(latestDoc.verification?.cases[0]).toMatchObject({
        name: 'Token expiry regression suite',
        result: '18/18 tests passed in 0.9s',
      });
      expect(screen.queryByLabelText(/Case Name \*/i)).toBeNull();
    });
  });

  describe('AC-4: BlastRadiusTab Create Boundary Crossing Form', () => {
    it('uses noValidate, validates from/to/protocol/riskNote inline with role="alert", aria-invalid="true", focus progression, clears on change/cancel, and submits cleanly when 0 boundaries exist', () => {
      const initialDoc = makeDoc();
      const onUpdateSpy = vi.fn();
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
          />
        );
      }

      const { container } = render(<Harness />);

      fireEvent.click(screen.getByRole('button', { name: /Add Boundary Crossing/i }));

      const form = container.querySelector('form') as HTMLFormElement;
      expect(form).toBeTruthy();
      expect(form.noValidate).toBe(true);

      const fromInput = screen.getByLabelText('From subsystem') as HTMLInputElement;
      const toInput = screen.getByLabelText('To subsystem') as HTMLInputElement;
      const protocolInput = screen.getByLabelText('Protocol or RPC') as HTMLInputElement;
      const riskInput = screen.getByLabelText('Boundary risk note') as HTMLInputElement;
      expect(fromInput.required).toBe(false);
      expect(toInput.required).toBe(false);
      expect(protocolInput.required).toBe(false);
      expect(riskInput.required).toBe(false);

      // Submit with empty/whitespace fields -> 4 alerts, all aria-invalid="true", focus on From subsystem
      fireEvent.change(fromInput, { target: { value: '   ' } });
      fireEvent.change(toInput, { target: { value: '' } });
      fireEvent.change(protocolInput, { target: { value: '  ' } });
      fireEvent.change(riskInput, { target: { value: '\t' } });
      fireEvent.click(screen.getByRole('button', { name: /^Add Boundary$/i }));

      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(screen.getAllByRole('alert')).toHaveLength(4);
      expect(fromInput.getAttribute('aria-invalid')).toBe('true');
      expect(toInput.getAttribute('aria-invalid')).toBe('true');
      expect(protocolInput.getAttribute('aria-invalid')).toBe('true');
      expect(riskInput.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(fromInput);

      // Fill From -> clears From alert; submit moves focus to To
      fireEvent.change(fromInput, { target: { value: 'API Gateway' } });
      expect(screen.getAllByRole('alert')).toHaveLength(3);
      expect(fromInput.getAttribute('aria-invalid')).toBe('false');
      fireEvent.click(screen.getByRole('button', { name: /^Add Boundary$/i }));
      expect(document.activeElement).toBe(toInput);

      // Fill To -> clears To alert; submit moves focus to Protocol
      fireEvent.change(toInput, { target: { value: 'Auth Core' } });
      expect(screen.getAllByRole('alert')).toHaveLength(2);
      expect(toInput.getAttribute('aria-invalid')).toBe('false');
      fireEvent.click(screen.getByRole('button', { name: /^Add Boundary$/i }));
      expect(document.activeElement).toBe(protocolInput);

      // Fill Protocol -> clears Protocol alert; submit moves focus to Risk Note
      fireEvent.change(protocolInput, { target: { value: 'verifyToken()' } });
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(protocolInput.getAttribute('aria-invalid')).toBe('false');
      fireEvent.click(screen.getByRole('button', { name: /^Add Boundary$/i }));
      expect(document.activeElement).toBe(riskInput);

      // Cancel clears errors when re-opened
      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
      fireEvent.click(screen.getByRole('button', { name: /Add Boundary Crossing/i }));
      expect(screen.queryByRole('alert')).toBeNull();

      // Enter valid risk note (other fields retained) -> submit creates boundary cleanly
      const reopenedRisk = screen.getByLabelText('Boundary risk note') as HTMLInputElement;
      fireEvent.change(reopenedRisk, {
        target: { value: '  Rejects expired or malformed tokens.  ' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^Add Boundary$/i }));

      expect(onUpdateSpy).toHaveBeenCalledTimes(1);
      expect(latestDoc.changeMap?.boundaries).toHaveLength(1);
      expect(latestDoc.changeMap?.boundaries[0]).toMatchObject({
        from: 'API Gateway',
        to: 'Auth Core',
        protocol: 'verifyToken()',
        riskNote: 'Rejects expired or malformed tokens.',
      });
    });

    it('also enforces inline noValidate + role="alert" validation in the Edit Map add-boundary form when boundaries already exist', () => {
      const initialDoc = makeDoc({
        changeMap: {
          summary: 'Existing boundary map.',
          blastRadius: 'medium',
          subsystems: ['API Gateway', 'Auth Core'],
          boundaries: [
            {
              id: 'bnd-existing',
              from: 'API Gateway',
              to: 'Auth Core',
              protocol: 'verifyToken()',
              riskNote: 'Existing contract.',
              severity: 'medium',
              fileIds: ['f-core'],
            },
          ],
        },
      });
      const onUpdateSpy = vi.fn();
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
          />
        );
      }

      render(<Harness />);

      // Edit Map opens the change-map editor and expands System Boundary Crossings with the add-boundary form
      fireEvent.click(screen.getByRole('button', { name: /Edit Map/i }));

      const fromInput = screen.getByLabelText('From subsystem') as HTMLInputElement;
      const toInput = screen.getByLabelText('To subsystem') as HTMLInputElement;
      const protocolInput = screen.getByLabelText('Protocol or RPC') as HTMLInputElement;
      const riskInput = screen.getByLabelText('Boundary risk note') as HTMLInputElement;

      const addBoundaryForm = fromInput.closest('form') as HTMLFormElement;
      expect(addBoundaryForm.noValidate).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: /^Add Boundary$/i }));
      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(screen.getAllByRole('alert')).toHaveLength(4);
      expect(document.activeElement).toBe(fromInput);

      // Fill all 4 fields -> clears all alerts and appends new boundary
      fireEvent.change(fromInput, { target: { value: 'Auth Core' } });
      fireEvent.change(toInput, { target: { value: 'Key Store' } });
      fireEvent.change(protocolInput, { target: { value: 'getPublicKey()' } });
      fireEvent.change(riskInput, { target: { value: 'Cache miss adds key fetch latency.' } });
      expect(screen.queryByRole('alert')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /^Add Boundary$/i }));
      expect(onUpdateSpy).toHaveBeenCalledTimes(1);
      expect(latestDoc.changeMap?.boundaries).toHaveLength(2);
      expect(latestDoc.changeMap?.boundaries[1]).toMatchObject({
        from: 'Auth Core',
        to: 'Key Store',
        protocol: 'getPublicKey()',
        riskNote: 'Cache miss adds key fetch latency.',
      });
    });

    it('validates secondary Add Rejected Alternative form in DecisionsTab with noValidate, role="alert", and focus-to-input', () => {
      const initialDoc = makeDoc({
        decisions: [
          {
            id: 'dec-existing',
            title: 'Use short-lived access tokens',
            context: 'Reduce blast radius of leaked tokens.',
            chosenApproach: '15-minute JWTs with rotating refresh tokens.',
            rationale: 'Limits replay window without blocking UX.',
            alternatives: [],
          },
        ],
      });
      let latestDoc = initialDoc;
      const onUpdateSpy = vi.fn((updater: (prev: ClarityDocument) => ClarityDocument) => {
        latestDoc = updater(latestDoc);
      });

      function Harness() {
        const [doc, setDoc] = useState(initialDoc);
        return (
          <DecisionsTab
            doc={doc}
            isAuthorMode={true}
            onUpdateDoc={(updater) => {
              onUpdateSpy(updater);
              setDoc((prev) => updater(prev));
            }}
          />
        );
      }

      render(<Harness />);
      fireEvent.click(screen.getByRole('button', { name: /^Alternative$/i }));
      const nameInput = screen.getByLabelText('Rejected alternative name') as HTMLInputElement;
      const altForm = nameInput.closest('form') as HTMLFormElement;
      expect(altForm.noValidate).toBe(true);

      // Submitting blank alternative name renders role="alert" and focuses input
      fireEvent.click(within(altForm).getByRole('button', { name: /^Add$/i }));
      expect(onUpdateSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('alert').textContent).toMatch(/Alternative name is required/i);
      expect(nameInput.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(nameInput);

      // Typing clears alert and submits cleanly
      fireEvent.change(nameInput, { target: { value: '  Stateless cookie  ' } });
      expect(screen.queryByRole('alert')).toBeNull();
      fireEvent.click(within(altForm).getByRole('button', { name: /^Add$/i }));
      expect(onUpdateSpy).toHaveBeenCalledTimes(1);
      expect(
        latestDoc.decisions?.[0].alternatives.some((a) => a.name === 'Stateless cookie')
      ).toBe(true);
    });
  });
});
