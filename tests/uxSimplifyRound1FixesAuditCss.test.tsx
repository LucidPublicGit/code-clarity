// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AssumptionItem, ClarityDocument, CodeFile } from '@shared/schema';
import { saveReadingDepth } from '@/lib/readingDepth';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { BlastRadiusTab } from '@/components/readiness/BlastRadiusTab';
import { AssumptionsTab } from '@/components/readiness/AssumptionsTab';
import { DecisionsTab } from '@/components/readiness/DecisionsTab';
import {
  AnchorCodeSnippet,
  buildFileIndex,
  DEFAULT_RECHECK_REASON,
} from '@/components/readiness/shared';
import { OverviewGlossarySection } from '@/components/overview/OverviewGlossarySection';
import { QAView } from '@/components/QAView';

function makeDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  const files: CodeFile[] = [
    {
      id: 'f-auth',
      path: 'src/auth/middleware.ts',
      language: 'typescript',
      category: 'core',
      status: 'modified',
      additions: 14,
      deletions: 3,
      summary: 'Enforces auth middleware before route handlers execute.',
      lines: [
        { lineNumber: 1, text: 'export function requireAuth(req: Request) {', change: 'context' },
        { lineNumber: 2, text: '  if (!req.headers.get("authorization")) return 401;', change: 'added' },
        { lineNumber: 3, text: '  return 200;', change: 'context' },
        { lineNumber: 4, text: '}', change: 'context' },
      ],
    },
  ];

  return {
    schemaVersion: '1.0',
    id: 'round1-fixes-audit-css-doc',
    title: 'Enforce route authentication middleware',
    summary: 'Ensures every API route checks auth credentials before handling requests.',
    createdAt: '2026-04-02T10:00:00.000Z',
    updatedAt: '2026-04-02T10:00:00.000Z',
    author: 'alex',
    vcs: {
      type: 'git',
      changelistId: 'PR #604',
      branchOrStream: 'feat/auth-middleware',
      stats: { filesChanged: 1, additions: 14, deletions: 3 },
    },
    files,
    conceptProposals: [],
    concepts: [],
    traces: [],
    changeMap: {
      summary: 'Scoped to auth middleware with zero cross-subsystem boundaries yet.',
      blastRadius: 'low',
      subsystems: ['Auth Middleware'],
      boundaries: [],
    },
    assumptions: [
      {
        id: 'asm-1',
        statement: 'Auth middleware always runs before route handlers.',
        category: 'security',
        severity: 'high',
        ifViolated: 'Protected routes could execute without credential checks.',
        guardOrMitigation: 'Verify route registration order in integration tests.',
        status: 'flagged',
        anchor: {
          fileId: 'f-auth',
          filePath: 'src/auth/middleware.ts',
          startLine: 2,
          label: 'middleware.ts:2',
        },
      },
    ],
    decisions: [],
    glossary: [],
    qa: [
      {
        id: 'qa-1',
        question: 'Should healthcheck routes bypass auth middleware?',
        answer: 'Yes, `/healthz` is mounted before `requireAuth`.',
        askedBy: 'Alex',
        role: 'author',
        status: 'answered',
        tags: ['edge-case'],
        createdAt: '2026-04-02T10:05:00.000Z',
      },
    ],
    revisions: [],
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  saveReadingDepth('guided');
  vi.restoreAllMocks();
});

describe('Round 1 Fix Packet D — BlastRadiusTab Cancel Bug, Neutral Placeholders, Risk Copy & CSS Tokens', () => {
  describe('AC-1: BlastRadiusTab empty-boundary Cancel toggle', () => {
    it('does not trap the Add Boundary Crossing / Cancel toggle when Edit Map is active on a 0-boundary document', () => {
      const initialDoc = makeDoc();

      function ControlledBlastRadius() {
        const [doc, setDoc] = useState(initialDoc);
        return (
          <BlastRadiusTab
            doc={doc}
            isAuthorMode={true}
            fileIndex={buildFileIndex(doc.files)}
            onUpdateDoc={(updater) => setDoc((prev) => updater(prev))}
            onJumpToFile={vi.fn()}
          />
        );
      }

      render(<ControlledBlastRadius />);

      // Initial state: 0 boundaries, add-boundary form closed, button honestly says Add Boundary Crossing
      const initialAddBtn = screen.getByRole('button', { name: /Add Boundary Crossing/i });
      expect(initialAddBtn.getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByLabelText('From subsystem')).toBeNull();

      // Clicking Edit Map must NOT force the add-boundary form open or desync the button
      fireEvent.click(screen.getByRole('button', { name: /Edit Map/i }));
      expect(screen.getByRole('button', { name: /^Done$/i })).toBeTruthy();
      expect(screen.queryByLabelText('From subsystem')).toBeNull();
      const addBtnWhileEditing = screen.getByRole('button', { name: /Add Boundary Crossing/i });
      expect(addBtnWhileEditing.getAttribute('aria-expanded')).toBe('false');

      // Opening Add Boundary Crossing while Edit Map is active shows the form and switches button to Cancel
      fireEvent.click(addBtnWhileEditing);
      expect(screen.getByLabelText('From subsystem')).toBeTruthy();
      const cancelBtn = screen.getByRole('button', { name: /^Cancel$/i });
      expect(cancelBtn.getAttribute('aria-expanded')).toBe('true');

      // Clicking Cancel cleanly closes the form even while editingChangeMap (Done) is still active
      fireEvent.click(cancelBtn);
      expect(screen.queryByLabelText('From subsystem')).toBeNull();
      expect(screen.getByRole('button', { name: /^Done$/i })).toBeTruthy();
      const reopenedBtn = screen.getByRole('button', { name: /Add Boundary Crossing/i });
      expect(reopenedBtn.getAttribute('aria-expanded')).toBe('false');

      // Re-opening Add Boundary Crossing and clicking Done cleanly closes the add-boundary form as well
      fireEvent.click(reopenedBtn);
      expect(screen.getByLabelText('From subsystem')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /^Done$/i }));
      expect(screen.queryByLabelText('From subsystem')).toBeNull();
      expect(screen.getByRole('button', { name: /Edit Map/i })).toBeTruthy();
      expect(
        screen.getByRole('button', { name: /Add Boundary Crossing/i }).getAttribute('aria-expanded')
      ).toBe('false');
    });
  });

  describe('AC-2: Consistent Risk terminology & domain-neutral placeholders across Audit, Overview & Q&A', () => {
    it('uses domain-neutral placeholders and Edit risk / Delete Risk terminology in AssumptionsTab', () => {
      const doc = makeDoc();
      const onUpdateDoc = vi.fn();

      const { container } = render(
        <AssumptionsTab
          doc={doc}
          isAuthorMode={true}
          auditingRisks={false}
          fileIndex={buildFileIndex(doc.files)}
          onUpdateDoc={onUpdateDoc}
          onJumpToAnchor={vi.fn()}
        />
      );

      // Open Author add form and verify universal placeholder (zero Unreal SavedMove references)
      fireEvent.click(screen.getByRole('button', { name: /Add Risk \/ Assumption/i }));
      const statementInput = screen.getByLabelText(/Risk or Assumption \*/i) as HTMLInputElement;
      expect(statementInput.placeholder).toBe(
        'e.g. Auth middleware always runs before route handlers'
      );
      expect(container.innerHTML).not.toMatch(/SavedMove|FSavedMove|NetworkMoveData/i);

      // Card action buttons use "Edit risk" and "Delete risk"
      const editBtn = screen.getByRole('button', { name: 'Edit risk' });
      expect(editBtn.getAttribute('title')).toBe('Edit risk');
      expect(screen.queryByRole('button', { name: /Edit assumption/i })).toBeNull();

      const deleteBtn = screen.getByRole('button', { name: 'Delete risk' });
      expect(deleteBtn.getAttribute('title')).toBe('Delete risk');
      expect(screen.queryByRole('button', { name: /Delete assumption/i })).toBeNull();

      // ConfirmDialog uses "Delete Risk" title, risk wording, and confirm button
      fireEvent.click(deleteBtn);
      const dialog = screen.getByRole('alertdialog');
      expect(dialog.textContent).toContain('Delete Risk');
      expect(dialog.textContent).toContain('Permanently delete the risk');
      expect(dialog.textContent).not.toContain('Delete Assumption');
      expect(within(dialog).getByRole('button', { name: /^Delete Risk$/i })).toBeTruthy();
    });

    it('uses universal domain-neutral placeholders in DecisionsTab, OverviewGlossarySection, and QAView', () => {
      const doc = makeDoc();

      // 1. DecisionsTab
      const { container: decContainer, unmount: unmountDec } = render(
        <DecisionsTab doc={doc} isAuthorMode={true} onUpdateDoc={vi.fn()} />
      );
      fireEvent.click(screen.getAllByRole('button', { name: /Add Decision/i })[0]);
      const decisionTitleInput = screen.getByLabelText(/Decision Title \*/i) as HTMLInputElement;
      expect(decisionTitleInput.placeholder).toBe(
        'e.g. Optimistic UI updates vs. waiting for server confirmation'
      );
      expect(decContainer.innerHTML).not.toMatch(/NetworkMoveData|SavedMove|Reliable RPC/i);
      unmountDec();

      // 2. OverviewGlossarySection
      const { container: glossContainer, unmount: unmountGloss } = render(
        <OverviewGlossarySection
          doc={doc}
          isAuthorMode={true}
          readingDepth="guided"
          onOpenConcepts={vi.fn()}
          onUpdateDoc={vi.fn()}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: /Add Term/i }));
      const termInput = screen.getByLabelText('Glossary term') as HTMLInputElement;
      expect(termInput.placeholder).toBe('Term (e.g. Idempotency Key)');
      expect(glossContainer.innerHTML).not.toMatch(/FSavedMove|SavedMove/i);
      unmountGloss();

      // 3. QAView (both Composer and inline Edit form)
      const { container: qaContainer } = render(
        <ClarityTooltipProvider>
          <QAView
            doc={doc}
            highlightedQaId={null}
            pendingAnchor={null}
            isAuthorMode={true}
            answeringQaId={null}
            onClearPendingAnchor={vi.fn()}
            onAddQa={vi.fn()}
            onUpdateQa={vi.fn()}
            onDeleteQa={vi.fn()}
            onAskAiToAnswer={vi.fn()}
            onTogglePin={vi.fn()}
            onJumpToAnchor={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      // Composer placeholders
      fireEvent.click(screen.getByRole('button', { name: /Add Q&A/i }));
      const composerAskedBy = screen.getByLabelText('Asked by') as HTMLInputElement;
      const composerTags = screen.getByLabelText('Tags') as HTMLInputElement;
      expect(composerAskedBy.placeholder).toBe('Asked by (e.g. Alex (Reviewer))');
      expect(composerTags.placeholder).toBe('Tags (comma-separated: edge-case, error-handling)');

      // Inline Edit placeholders
      fireEvent.click(screen.getByRole('button', { name: /Edit answer/i }));
      const editAskedBy = screen.getByLabelText('Edit asked by') as HTMLInputElement;
      const editTags = screen.getByLabelText('Edit tags') as HTMLInputElement;
      expect(editAskedBy.placeholder).toBe('Asked by (e.g. Alex (Reviewer))');
      expect(editTags.placeholder).toBe('Tags (comma-separated: edge-case, error-handling)');

      expect(qaContainer.innerHTML).not.toMatch(/Jordan - Netcode|bandwidth, edge-case/i);
    });
  });

  describe('AC-3: Zero hardcoded hex/rgba literals outside theme token blocks in src/index.css', () => {
    it('declares all button, surface pattern, scrollbar, and syntax tokens in both themes and uses var(--cc-*) exclusively in utility rules', () => {
      const css = readFileSync(resolve(__dirname, '../src/index.css'), 'utf8');

      const rootStart = css.indexOf(':root {');
      const lightStart = css.indexOf('[data-theme="light"] {');
      const baseRulesStart = css.indexOf('html,\n  body,');

      expect(rootStart).toBeGreaterThan(-1);
      expect(lightStart).toBeGreaterThan(rootStart);
      expect(baseRulesStart).toBeGreaterThan(lightStart);

      const darkTokensBlock = css.slice(rootStart, lightStart);
      const lightTokensBlock = css.slice(lightStart, baseRulesStart);
      const rulesOutsideThemeTokens = css.slice(baseRulesStart);

      // Every newly tokenized semantic variable is declared in both :root and [data-theme="light"]
      const requiredTokens = [
        '--cc-btn-primary-bg',
        '--cc-btn-primary-text',
        '--cc-btn-primary-hover-bg',
        '--cc-btn-secondary-bg',
        '--cc-btn-secondary-border',
        '--cc-btn-secondary-text',
        '--cc-btn-secondary-hover-bg',
        '--cc-btn-secondary-hover-border',
        '--cc-btn-secondary-shadow',
        '--cc-skip-link-shadow',
        '--cc-dot-grid-dot',
        '--cc-stage-vignette-glow',
        '--cc-stage-vignette-dot',
        '--cc-scrollbar-thumb',
        '--cc-scrollbar-thumb-hover',
        '--cc-scrollbar-thumb-active',
        '--cc-scrollbar-track',
        '--cc-scrollbar-webkit-track',
        '--cc-syntax-keyword',
        '--cc-syntax-comment',
        '--cc-diff-empty-stripe',
      ];

      for (const token of requiredTokens) {
        expect(darkTokensBlock, `missing ${token} in :root`).toContain(token);
        expect(lightTokensBlock, `missing ${token} in [data-theme="light"]`).toContain(token);
      }

      // Utility classes explicitly reference var(--cc-*) tokens
      expect(rulesOutsideThemeTokens).toMatch(
        /\.cc-btn-primary\s*\{[^}]*background-color:\s*var\(--cc-btn-primary-bg\)/
      );
      expect(rulesOutsideThemeTokens).toMatch(
        /\.cc-btn-primary\s*\{[^}]*color:\s*var\(--cc-btn-primary-text\)/
      );
      expect(rulesOutsideThemeTokens).toMatch(
        /\.cc-dot-grid\s*\{[^}]*var\(--cc-dot-grid-dot\)/
      );
      expect(rulesOutsideThemeTokens).toMatch(
        /\.cc-stage-vignette\s*\{[^}]*var\(--cc-stage-vignette-glow\)/
      );
      expect(rulesOutsideThemeTokens).toMatch(
        /\.cc-diff-empty-hatch\s*\{[^}]*var\(--cc-diff-empty-stripe\)/
      );

      // Zero raw #hex or rgba()/rgb()/hsl() literals anywhere outside the :root and [data-theme="light"] token blocks
      const rawColorMatches = rulesOutsideThemeTokens.match(
        /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g
      );
      expect(rawColorMatches).toBeNull();
    });
  });

  describe('Round 2 AC-3: Recheck banner parity & human-readable categories in AnchorCodeSnippet and AssumptionsTab', () => {
    it('renders inline [data-recheck-notice="true"] with recheckReason and fallback in AnchorCodeSnippet', () => {
      const doc = makeDoc();
      const fileIndex = buildFileIndex(doc.files);

      const { container, rerender } = render(
        <AnchorCodeSnippet
          anchor={{
            fileId: 'f-auth',
            filePath: 'src/auth/middleware.ts',
            startLine: 2,
            label: 'middleware.ts:2',
            needsRecheck: true,
            recheckReason: 'Target lines changed in Round 2',
          }}
          fileIndex={fileIndex}
          onJumpToAnchor={vi.fn()}
        />
      );

      const notice = container.querySelector('[data-recheck-notice="true"]');
      expect(notice).toBeTruthy();
      expect(notice?.textContent).toContain('Outdated · Needs re-check');
      expect(notice?.textContent).toContain('Target lines changed in Round 2');

      // Falls back cleanly to DEFAULT_RECHECK_REASON when recheckReason is omitted
      rerender(
        <AnchorCodeSnippet
          anchor={{
            fileId: 'f-auth',
            filePath: 'src/auth/middleware.ts',
            startLine: 2,
            label: 'middleware.ts:2',
            needsRecheck: true,
          }}
          fileIndex={fileIndex}
          onJumpToAnchor={vi.fn()}
        />
      );

      const fallbackNotice = container.querySelector('[data-recheck-notice="true"]');
      expect(fallbackNotice).toBeTruthy();
      expect(fallbackNotice?.textContent).toContain('Outdated · Needs re-check');
      expect(fallbackNotice?.textContent).toContain(DEFAULT_RECHECK_REASON);
    });

    it('renders a single inline [data-recheck-notice="true"] on AssumptionsTab cards in Guided, Skim, unresolved, and collapsed states, formats category labels, and refines risk copy', () => {
      const doc = makeDoc({
        assumptions: [
          {
            id: 'asm-recheck-resolved',
            statement: 'Auth middleware runs before handlers.',
            category: 'security',
            severity: 'high',
            ifViolated: 'Unauthenticated access.',
            guardOrMitigation: 'Verify route order.',
            status: 'flagged',
            anchor: {
              fileId: 'f-auth',
              filePath: 'src/auth/middleware.ts',
              startLine: 2,
              label: 'middleware.ts:2',
              needsRecheck: true,
              recheckReason: 'Middleware wrapper moved in Round 2',
            },
          },
          {
            id: 'asm-recheck-unresolved',
            statement: 'Legacy fallback route was removed cleanly.',
            category: 'api-contract' as AssumptionItem['category'],
            severity: 'medium',
            ifViolated: 'Clients hit 404.',
            guardOrMitigation: 'Confirm redirect.',
            status: 'unverified',
            anchor: {
              fileId: 'f-deleted',
              filePath: 'src/auth/legacy.ts',
              startLine: 10,
              label: 'legacy.ts:10',
              needsRecheck: true,
              recheckReason: 'File removed in Round 2',
            },
          },
          {
            id: 'asm-recheck-handled',
            statement: 'Token parser validates expiry.',
            category: 'error-handling' as AssumptionItem['category'],
            severity: 'low',
            ifViolated: 'Expired tokens accepted.',
            guardOrMitigation: 'Checked in jwtVerify.',
            status: 'verified',
            anchor: {
              fileId: 'f-auth',
              filePath: 'src/auth/middleware.ts',
              startLine: 3,
              label: 'middleware.ts:3',
              needsRecheck: true,
              recheckReason: 'Expiry check shifted in Round 2',
            },
          },
        ],
      });

      const fileIndex = buildFileIndex(doc.files);

      // 1. Guided mode: resolved card displays notice ONCE (not duplicated inside AnchorCodeSnippet),
      // unresolved card displays notice, collapsed handled card also displays notice, and categories format cleanly
      saveReadingDepth('guided');
      const { rerender } = render(
        <AssumptionsTab
          doc={doc}
          isAuthorMode={true}
          auditingRisks={false}
          fileIndex={fileIndex}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
        />
      );

      const resolvedCard = screen.getByTestId('assumption-card-asm-recheck-resolved');
      const resolvedNotices = resolvedCard.querySelectorAll('[data-recheck-notice="true"]');
      expect(resolvedNotices).toHaveLength(1);
      expect(resolvedNotices[0].textContent).toContain('Outdated · Needs re-check');
      expect(resolvedNotices[0].textContent).toContain('Middleware wrapper moved in Round 2');
      expect(within(resolvedCard).getByText('Security')).toBeTruthy();

      const unresolvedCard = screen.getByTestId('assumption-card-asm-recheck-unresolved');
      const unresolvedNotices = unresolvedCard.querySelectorAll('[data-recheck-notice="true"]');
      expect(unresolvedNotices).toHaveLength(1);
      expect(unresolvedNotices[0].textContent).toContain('File removed in Round 2');
      expect(within(unresolvedCard).getByText('API Contract')).toBeTruthy();

      const handledCard = screen.getByTestId('assumption-card-asm-recheck-handled');
      const handledNotices = handledCard.querySelectorAll('[data-recheck-notice="true"]');
      expect(handledNotices).toHaveLength(1);
      expect(handledNotices[0].textContent).toContain('Expiry check shifted in Round 2');

      // Author add form and inline edit use refined plain-language copy
      fireEvent.click(screen.getByRole('button', { name: /Add Risk \/ Assumption/i }));
      expect(screen.getByPlaceholderText('What fails if this risk occurs…')).toBeTruthy();
      fireEvent.click(within(resolvedCard).getByRole('button', { name: 'Edit risk' }));
      expect(within(resolvedCard).getByLabelText('Risk or assumption statement')).toBeTruthy();

      // 2. Expert Skim mode: even when AnchorCodeSnippet is collapsed behind "Show code preview",
      // the card still renders the visible inline [data-recheck-notice="true"] banner
      saveReadingDepth('skim');
      rerender(
        <AssumptionsTab
          doc={doc}
          isAuthorMode={false}
          auditingRisks={false}
          fileIndex={fileIndex}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
        />
      );

      const skimResolvedCard = screen.getByTestId('assumption-card-asm-recheck-resolved');
      expect(within(skimResolvedCard).getByRole('button', { name: /Show code preview/i })).toBeTruthy();
      const skimNotices = skimResolvedCard.querySelectorAll('[data-recheck-notice="true"]');
      expect(skimNotices).toHaveLength(1);
      expect(skimNotices[0].textContent).toContain('Outdated · Needs re-check');
      expect(skimNotices[0].textContent).toContain('Middleware wrapper moved in Round 2');
    });
  });
});
