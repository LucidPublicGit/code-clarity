// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AssumptionItem, ClarityDocument, CodeFile } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { AssumptionsTab } from '@/components/readiness/AssumptionsTab';
import { ReviewReadinessView, type ReviewSessionState } from '@/components/ReviewReadinessView';
import { WorkspaceNavTabs } from '@/components/shell/WorkspaceNavTabs';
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

function makeDocWithAssumptions(assumptions: AssumptionItem[]): ClarityDocument {
  const base = structuredClone(SAMPLE_UNREAL_CL);
  return {
    ...base,
    id: 'risk-audit-ui-test',
    assumptions,
  };
}

function makeReviewSession(): ReviewSessionState {
  return {
    checkedFileIds: [],
    checkedConceptIds: [],
    verdict: 'comment',
    exportFormat: 'github',
    reviewerNotes: '',
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AssumptionsTab action-first clarity', () => {
  it('sorts flagged (TODO) before unverified (Needs Check) before verified (Handled in Diff) and renders status-aware mitigation boxes', () => {
    // Deliberately provide verified first and flagged last to prove action-first sorting
    const doc = makeDocWithAssumptions([
      {
        id: 'asm-verified',
        statement: 'Already clamped velocity vector in dash component.',
        category: 'state',
        severity: 'high',
        ifViolated: 'Excessive impulse on lag spike.',
        guardOrMitigation: 'Clamped via FMath::Clamp in CommitDash.',
        status: 'verified',
      },
      {
        id: 'asm-unverified',
        statement: 'Pool reset clears dash cooldown timer.',
        category: 'lifetime',
        severity: 'medium',
        ifViolated: 'Stale cooldown blocks next dash.',
        guardOrMitigation: 'Confirm Clear() resets CooldownRemaining.',
        status: 'unverified',
      },
      {
        id: 'asm-flagged',
        statement: 'Server validates dash direction is non-NaN.',
        category: 'networking',
        severity: 'high',
        ifViolated: 'NaN propagates into replicated physics state.',
        guardOrMitigation: 'Add GetSafeNormal2D() guard before ServerMove.',
        status: 'flagged',
      },
    ]);

    render(
      <AssumptionsTab
        doc={doc}
        isAuthorMode={true}
        auditingRisks={false}
        fileIndex={makeFileIndex(doc.files)}
        onUpdateDoc={vi.fn()}
        onJumpToAnchor={vi.fn()}
      />
    );

    // 1. Action-first order: flagged -> unverified -> verified
    const cards = screen.getAllByRole('article');
    expect(cards.map((c) => c.getAttribute('data-testid'))).toEqual([
      'assumption-card-asm-flagged',
      'assumption-card-asm-unverified',
      'assumption-card-asm-verified',
    ]);

    // 2. Status-aware mitigation box headings & tones (expanded cards use segmented switcher without redundant static badge)
    const flaggedCard = screen.getByTestId('assumption-card-asm-flagged');
    const flaggedMitigation = within(flaggedCard).getByTestId('risk-mitigation-box');
    expect(flaggedMitigation.textContent).toContain('Required Fix (TODO)');
    expect(flaggedMitigation.getAttribute('data-risk-tone')).toBe('danger');
    expect(within(flaggedCard).queryByTestId('risk-status-badge')).toBeNull();
    expect(within(flaggedCard).getByRole('button', { name: /^TODO$/i }).getAttribute('aria-pressed')).toBe('true');

    const unverifiedCard = screen.getByTestId('assumption-card-asm-unverified');
    const unverifiedMitigation = within(unverifiedCard).getByTestId('risk-mitigation-box');
    expect(unverifiedMitigation.textContent).toContain('Guard / Check Needed');
    expect(unverifiedMitigation.getAttribute('data-risk-tone')).toBe('signal');
    expect(within(unverifiedCard).queryByTestId('risk-status-badge')).toBeNull();
    expect(within(unverifiedCard).getByRole('button', { name: /^Needs Check$/i }).getAttribute('aria-pressed')).toBe('true');

    // Collapsed handled strip keeps static risk-status-badge; expanding swaps to switcher + mitigation box
    const verifiedCard = screen.getByTestId('assumption-card-asm-verified');
    expect(within(verifiedCard).getByTestId('risk-status-badge').textContent).toContain(
      'Handled in Diff'
    );
    const verifiedExpandBtn = within(verifiedCard).getByRole('button', { expanded: false });
    expect(verifiedExpandBtn.getAttribute('aria-expanded')).toBe('false');
    expect(within(verifiedCard).queryByTestId('risk-mitigation-box')).toBeNull();
    fireEvent.click(verifiedExpandBtn);
    expect(within(verifiedCard).queryByTestId('risk-status-badge')).toBeNull();
    expect(within(verifiedCard).getByRole('button', { name: /^Handled$/i }).getAttribute('aria-pressed')).toBe('true');
    const verifiedMitigation = within(verifiedCard).getByTestId('risk-mitigation-box');
    expect(verifiedMitigation.textContent).toContain('Handled in Changes');
    expect(verifiedMitigation.getAttribute('data-risk-tone')).toBe('positive');

    // 3. Disposition summary filter pills & collapsible 2D Severity Matrix column headers
    const summaryStrip = screen.getByTestId('risk-disposition-summary');
    expect(
      within(summaryStrip).getByRole('button', { name: /Action Needed \(TODO\)/i }).textContent
    ).toMatch(/1\s*Action Needed \(TODO\)/);
    expect(
      within(summaryStrip).getByRole('button', { name: /Needs Check/i }).textContent
    ).toMatch(/1\s*Needs Check/);
    expect(
      within(summaryStrip).getByRole('button', { name: /Handled in Diff/i }).textContent
    ).toMatch(/1\s*Handled in Diff/);

    expect(screen.getByRole('button', { name: /Unresolved only \(2\)/i })).toBeTruthy();

    // 2D Severity Matrix starts collapsed by default and opens on click
    const matrixToggle = screen.getByRole('button', { name: /Severity Matrix/i });
    expect(matrixToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(matrixToggle);
    expect(matrixToggle.getAttribute('aria-expanded')).toBe('true');

    expect(
      screen.getByRole('button', { name: /Filter Action Needed \(TODO\) \(Fix pending\)/i })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Filter Needs Check \(Unverified\)/i })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Filter Handled in Diff \(Mitigated\)/i })
    ).toBeTruthy();
  });

  it('toggling a risk from TODO (flagged) to Handled (verified) updates doc status and flips mitigation heading and styling', () => {
    const initialDoc = makeDocWithAssumptions([
      {
        id: 'asm-toggle',
        statement: 'Guard against zero-length dash vector.',
        category: 'networking',
        severity: 'high',
        ifViolated: 'Division by zero in normalization.',
        guardOrMitigation: 'Add IsNearlyZero() check before normalizing.',
        status: 'flagged',
      },
    ]);

    function ControlledAssumptionsTab() {
      const [doc, setDoc] = useState<ClarityDocument>(initialDoc);
      return (
        <AssumptionsTab
          doc={doc}
          isAuthorMode={true}
          auditingRisks={false}
          fileIndex={makeFileIndex(doc.files)}
          onUpdateDoc={(updater) => setDoc((prev) => updater(prev))}
          onJumpToAnchor={vi.fn()}
        />
      );
    }

    render(<ControlledAssumptionsTab />);

    const card = screen.getByTestId('assumption-card-asm-toggle');
    expect(card.getAttribute('data-risk-status')).toBe('flagged');
    expect(within(card).getByTestId('risk-mitigation-box').textContent).toContain(
      'Required Fix (TODO)'
    );
    expect(within(card).getByTestId('risk-mitigation-box').getAttribute('data-risk-tone')).toBe(
      'danger'
    );

    // Click the plain-English "Handled" toggle button
    const handledBtn = within(card).getByRole('button', { name: /^Handled$/i });
    fireEvent.click(handledBtn);

    const updatedCard = screen.getByTestId('assumption-card-asm-toggle');
    expect(updatedCard.getAttribute('data-risk-status')).toBe('verified');
    expect(within(updatedCard).queryByTestId('risk-status-badge')).toBeNull();
    expect(
      within(updatedCard).getByRole('button', { name: /^Handled$/i }).getAttribute('aria-pressed')
    ).toBe('true');
    const updatedMitigation = within(updatedCard).getByTestId('risk-mitigation-box');
    expect(updatedMitigation.textContent).toContain('Handled in Changes');
    expect(updatedMitigation.getAttribute('data-risk-tone')).toBe('positive');
    expect(updatedMitigation.className).toContain('border-[var(--cc-positive-border)]');

    // Collapsing the newly handled card shows the calm static Handled in Diff strip badge
    fireEvent.click(within(updatedCard).getByRole('button', { name: /Collapse handled risk details/i }));
    const collapsedCard = screen.getByTestId('assumption-card-asm-toggle');
    expect(within(collapsedCard).getByTestId('risk-status-badge').textContent).toContain(
      'Handled in Diff'
    );
  });
});

describe('ReviewReadinessView & RevisionsTab risk disposition badges', () => {
  it('shows TODO count in tab badge without duplicate Row 1 telemetry pills when flagged risks exist', () => {
    const doc = makeDocWithAssumptions([
      {
        id: 'a1',
        statement: 'Flagged high risk',
        category: 'networking',
        severity: 'high',
        ifViolated: 'Desync',
        guardOrMitigation: 'Add check',
        status: 'flagged',
      },
      {
        id: 'a2',
        statement: 'Already handled safeguard',
        category: 'state',
        severity: 'medium',
        ifViolated: 'Stale state',
        guardOrMitigation: 'Cleared in Clear()',
        status: 'verified',
      },
    ]);

    render(
      <ClarityTooltipProvider>
        <ReviewReadinessView
          doc={doc}
          isAuthorMode={false}
          auditingRisks={false}
          reviewSession={makeReviewSession()}
          subtabRequest={{ subtab: 'sign-off', nonce: 1 }}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToQa={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const risksTab = screen.getByRole('tab', { name: /Risks & Assumptions/i });
    expect(risksTab.textContent).toContain('1 TODO');

    // Redundant Row 1 telemetry pills are omitted in favor of sub-tab badges and tab-local summaries
    expect(screen.queryByText(/Handled:/i)).toBeNull();
    const headerRow = screen.getByRole('heading', { name: /Audit & Review/i }).parentElement!;
    expect(within(headerRow).queryByText(/TODO/i)).toBeNull();
    expect(within(headerRow).queryByText(/Handled:/i)).toBeNull();

    // RevisionsTab gate preserves /High Risks Verified/i accessible name and shows open + TODO detail
    const gateBtn = screen.getByRole('button', { name: /High Risks Verified/i });
    expect(gateBtn.textContent).toContain('1 open');
    expect(gateBtn.textContent).toContain('1 TODO');

    // Switching to Risks & Assumptions exposes the authoritative disposition summary
    fireEvent.click(risksTab);
    const summaryStrip = screen.getByTestId('risk-disposition-summary');
    expect(
      within(summaryStrip).getByRole('button', { name: /Action Needed \(TODO\)/i }).textContent
    ).toMatch(/1\s*Action Needed \(TODO\)/);
    expect(
      within(summaryStrip).getByRole('button', { name: /Handled in Diff/i }).textContent
    ).toMatch(/1\s*Handled in Diff/);
  });

  it('shows check badge without duplicate Row 1 telemetry pills when 0 TODOs remain but a high unverified risk exists', () => {
    const doc = makeDocWithAssumptions([
      {
        id: 'a1',
        statement: 'High unverified risk',
        category: 'security',
        severity: 'high',
        ifViolated: 'Bypass',
        guardOrMitigation: 'Verify caller auth',
        status: 'unverified',
      },
      {
        id: 'a2',
        statement: 'Handled safeguard',
        category: 'state',
        severity: 'low',
        ifViolated: 'Minor glitch',
        guardOrMitigation: 'Guarded in diff',
        status: 'verified',
      },
    ]);

    render(
      <ClarityTooltipProvider>
        <ReviewReadinessView
          doc={doc}
          isAuthorMode={false}
          auditingRisks={false}
          reviewSession={makeReviewSession()}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToQa={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const risksTab = screen.getByRole('tab', { name: /Risks & Assumptions/i });
    expect(risksTab.textContent).toContain('1 check');
    expect(screen.queryByText(/Handled:/i)).toBeNull();
    expect(screen.queryByText('1 to check')).toBeNull();

    fireEvent.click(risksTab);
    const summaryStrip = screen.getByTestId('risk-disposition-summary');
    expect(
      within(summaryStrip).getByRole('button', { name: /Needs Check/i }).textContent
    ).toMatch(/1\s*Needs Check/);
    expect(
      within(summaryStrip).getByRole('button', { name: /Handled in Diff/i }).textContent
    ).toMatch(/1\s*Handled in Diff/);
  });

  it('shows handled count in tab badge and All handled in diff in RevisionsTab when all risks are verified', () => {
    const doc = makeDocWithAssumptions([
      {
        id: 'a1',
        statement: 'Handled high risk',
        category: 'networking',
        severity: 'high',
        ifViolated: 'Desync',
        guardOrMitigation: 'Validated in ServerMove',
        status: 'verified',
      },
    ]);

    render(
      <ClarityTooltipProvider>
        <ReviewReadinessView
          doc={doc}
          isAuthorMode={false}
          auditingRisks={false}
          reviewSession={makeReviewSession()}
          subtabRequest={{ subtab: 'sign-off', nonce: 1 }}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToQa={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const risksTab = screen.getByRole('tab', { name: /Risks & Assumptions/i });
    expect(risksTab.textContent).not.toContain('TODO');
    expect(risksTab.textContent).not.toContain('check');
    expect(risksTab.textContent).toContain('1 handled');
    expect(screen.queryByText(/Handled:/i)).toBeNull();

    const gateBtn = screen.getByRole('button', { name: /High Risks Verified/i });
    expect(gateBtn.textContent).toContain('All handled in diff');
  });

  it('does not print "All handled in diff" in RevisionsTab Gate 4 when medium/low unverified checks remain', () => {
    const doc = makeDocWithAssumptions([
      {
        id: 'm1',
        statement: 'Medium unverified invariant',
        category: 'state',
        severity: 'medium',
        ifViolated: 'Edge case drift',
        guardOrMitigation: 'Verify reset path',
        status: 'unverified',
      },
      {
        id: 'l1',
        statement: 'Low handled safeguard',
        category: 'state',
        severity: 'low',
        ifViolated: 'Minor glitch',
        guardOrMitigation: 'Already guarded',
        status: 'verified',
      },
    ]);

    render(
      <ClarityTooltipProvider>
        <ReviewReadinessView
          doc={doc}
          isAuthorMode={false}
          auditingRisks={false}
          reviewSession={makeReviewSession()}
          subtabRequest={{ subtab: 'sign-off', nonce: 1 }}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToQa={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const gateBtn = screen.getByRole('button', { name: /High Risks Verified/i });
    expect(gateBtn.textContent).toContain('All Clear');
    expect(gateBtn.textContent).toContain('1 minor check left');
    expect(gateBtn.textContent).not.toContain('All handled in diff');
  });

  it('gates RevisionsTab Gate 4 and approve warning on medium flagged TODOs', () => {
    const doc = makeDocWithAssumptions([
      {
        id: 'm-flagged',
        statement: 'Medium flagged TODO risk',
        category: 'security',
        severity: 'medium',
        ifViolated: 'Missing bounds check',
        guardOrMitigation: 'Add bounds guard before merge',
        status: 'flagged',
      },
    ]);

    render(
      <ClarityTooltipProvider>
        <ReviewReadinessView
          doc={doc}
          isAuthorMode={false}
          auditingRisks={false}
          reviewSession={{ ...makeReviewSession(), verdict: 'approve' }}
          subtabRequest={{ subtab: 'sign-off', nonce: 1 }}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToQa={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const gateBtn = screen.getByRole('button', { name: /High Risks Verified/i });
    expect(gateBtn.textContent).toContain('1 open');
    expect(gateBtn.textContent).toContain('1 TODO');
    expect(gateBtn.textContent).not.toContain('All Clear');
    expect(screen.getByText(/1 open critical risk\(s\)/i)).toBeTruthy();
  });

  it('recedes If Violated box and uses positive snippet tone on verified cards in AssumptionsTab', () => {
    const targetFile = SAMPLE_UNREAL_CL.files[0];
    const targetLine = targetFile.lines.find((l) => l.change !== 'removed')?.lineNumber ?? 1;
    const doc = makeDocWithAssumptions([
      {
        id: 'asm-verified-recede',
        statement: 'Handled safeguard with code anchor',
        category: 'state',
        severity: 'high',
        ifViolated: 'Would cause stale state.',
        guardOrMitigation: 'Cleared in diff.',
        status: 'verified',
        anchor: {
          fileId: targetFile.id,
          startLine: targetLine,
          label: `${targetFile.path}:${targetLine}`,
        },
      },
      {
        id: 'asm-flagged-alert',
        statement: 'Flagged TODO with code anchor',
        category: 'state',
        severity: 'high',
        ifViolated: 'Would crash on null.',
        guardOrMitigation: 'Add null check.',
        status: 'flagged',
        anchor: {
          fileId: targetFile.id,
          startLine: targetLine,
          label: `${targetFile.path}:${targetLine}`,
        },
      },
    ]);

    render(
      <AssumptionsTab
        doc={doc}
        isAuthorMode={true}
        auditingRisks={false}
        fileIndex={makeFileIndex(doc.files)}
        onUpdateDoc={vi.fn()}
        onJumpToAnchor={vi.fn()}
      />
    );

    const verifiedCard = screen.getByTestId('assumption-card-asm-verified-recede');
    const verifiedExpandBtn = within(verifiedCard).getByRole('button', { expanded: false });
    expect(verifiedExpandBtn.getAttribute('aria-expanded')).toBe('false');
    expect(within(verifiedCard).queryByTestId('risk-if-violated-box')).toBeNull();
    fireEvent.click(verifiedExpandBtn);
    const verifiedIfViolated = within(verifiedCard).getByTestId('risk-if-violated-box');
    expect(verifiedIfViolated.className).toContain('border-[var(--cc-border-subtle)]');
    expect(verifiedIfViolated.className).not.toContain('border-[var(--cc-danger-border)]');
    expect(verifiedCard.querySelector('[data-snippet-tone="positive"]')).toBeTruthy();

    const flaggedCard = screen.getByTestId('assumption-card-asm-flagged-alert');
    const flaggedIfViolated = within(flaggedCard).getByTestId('risk-if-violated-box');
    expect(flaggedIfViolated.className).toContain('border-[var(--cc-danger-border)]');
    expect(flaggedCard.querySelector('[data-snippet-tone="danger"]')).toBeTruthy();
  });

  it('aligns matrix cell tones with RISK_STATUS_META (low+flagged uses danger, high+unverified uses signal)', () => {
    const doc = makeDocWithAssumptions([
      {
        id: 'asm-low-flagged',
        statement: 'Low severity flagged TODO',
        category: 'state',
        severity: 'low',
        ifViolated: 'Minor formatting drift',
        guardOrMitigation: 'Fix log prefix before merge',
        status: 'flagged',
      },
      {
        id: 'asm-high-unverified',
        statement: 'High severity unverified check',
        category: 'security',
        severity: 'high',
        ifViolated: 'Auth bypass on edge path',
        guardOrMitigation: 'Verify token expiry check',
        status: 'unverified',
      },
    ]);

    render(
      <AssumptionsTab
        doc={doc}
        isAuthorMode={false}
        auditingRisks={false}
        fileIndex={makeFileIndex(doc.files)}
        onUpdateDoc={vi.fn()}
        onJumpToAnchor={vi.fn()}
      />
    );

    const matrixToggle = screen.getByRole('button', { name: /Severity Matrix/i });
    expect(matrixToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(matrixToggle);
    expect(matrixToggle.getAttribute('aria-expanded')).toBe('true');

    const lowFlaggedCell = screen.getByRole('button', {
      name: /Filter Low severity, Action Needed \(TODO\) status: 1 assumption/i,
    });
    expect(lowFlaggedCell.className).toContain('--cc-danger');
    expect(lowFlaggedCell.className).not.toContain('--cc-signal');

    const highUnverifiedCell = screen.getByRole('button', {
      name: /Filter High severity, Needs Check status: 1 assumption/i,
    });
    expect(highUnverifiedCell.className).toContain('--cc-signal');
    expect(highUnverifiedCell.className).not.toContain('--cc-danger');
  });

  it('renders RevisionsTab Gate 4 with 0 risks without duplicating "No risks logged" and omits 0 open risks in approve warning when only Q&A is open', () => {
    const doc: ClarityDocument = {
      ...makeDocWithAssumptions([]),
      qa: [
        {
          id: 'qa-open-only',
          question: 'Should we keep the legacy fallback flag?',
          askedBy: 'reviewer',
          role: 'reviewer',
          status: 'unanswered',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };

    render(
      <ClarityTooltipProvider>
        <ReviewReadinessView
          doc={doc}
          isAuthorMode={false}
          auditingRisks={false}
          reviewSession={{ ...makeReviewSession(), verdict: 'approve' }}
          subtabRequest={{ subtab: 'sign-off', nonce: 1 }}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToQa={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const gateBtn = screen.getByRole('button', { name: /High Risks Verified/i });
    expect(gateBtn.textContent).toContain('0 risks');
    const noRisksMatches = gateBtn.textContent?.match(/No risks logged/g) ?? [];
    expect(noRisksMatches).toHaveLength(1);

    expect(screen.getByText(/1 open Q&A item\(s\)/i)).toBeTruthy();
    expect(screen.queryByText(/0 open critical risk\(s\)/i)).toBeNull();
  });

  it('shows combined "TODO · check" badge on Risks & Assumptions sub-tab when both flagged and unverified risks exist', () => {
    const doc = makeDocWithAssumptions([
      {
        id: 'a-todo',
        statement: 'Missing null guard',
        category: 'state',
        severity: 'high',
        ifViolated: 'Crash on null',
        guardOrMitigation: 'Add null guard',
        status: 'flagged',
      },
      {
        id: 'a-check',
        statement: 'Check lock ordering',
        category: 'threading',
        severity: 'medium',
        ifViolated: 'Potential deadlock',
        guardOrMitigation: 'Verify mutex order',
        status: 'unverified',
      },
    ]);

    render(
      <ClarityTooltipProvider>
        <ReviewReadinessView
          doc={doc}
          isAuthorMode={false}
          auditingRisks={false}
          reviewSession={makeReviewSession()}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToQa={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const risksTab = screen.getByRole('tab', { name: /Risks & Assumptions/i });
    expect(risksTab.textContent).toContain('1 TODO · 1 check');
  });

  it('guards inline assumption edit inputs so empty or whitespace-only values are never written to doc.assumptions', () => {
    const initialDoc = makeDocWithAssumptions([
      {
        id: 'asm-edit-guard',
        statement: 'Original invariant statement.',
        category: 'state',
        severity: 'high',
        ifViolated: 'Original violation impact.',
        guardOrMitigation: 'Original mitigation.',
        status: 'flagged',
      },
    ]);

    const onUpdateDoc = vi.fn();

    render(
      <AssumptionsTab
        doc={initialDoc}
        isAuthorMode={true}
        auditingRisks={false}
        fileIndex={makeFileIndex(initialDoc.files)}
        onUpdateDoc={onUpdateDoc}
        onJumpToAnchor={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Edit risk/i }));

    const statementInput = screen.getByLabelText('Risk or assumption statement') as HTMLInputElement;
    const violatedInput = screen.getByLabelText('Impact if violated') as HTMLInputElement;
    const mitigationInput = screen.getByLabelText('Required Fix (TODO)') as HTMLInputElement;

    // Clearing statement to whitespace-only and clicking Save blocks commit and shows role="alert"
    fireEvent.change(statementInput, { target: { value: '   ' } });
    fireEvent.change(violatedInput, { target: { value: '' } });
    fireEvent.change(mitigationInput, { target: { value: '\t  ' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
    expect(onUpdateDoc).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/statement is required/i);

    // Blurring does NOT silently revert the user's draft
    fireEvent.blur(statementInput);
    expect(statementInput.value).toBe('   ');

    // Typing a valid non-empty string does not mutate until Save Changes is clicked
    fireEvent.change(statementInput, { target: { value: '  Updated invariant statement.  ' } });
    expect(onUpdateDoc).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
    expect(onUpdateDoc).toHaveBeenCalledTimes(1);
    const updatedDoc = onUpdateDoc.mock.calls[0][0](initialDoc);
    expect(updatedDoc.assumptions?.[0].statement).toBe('Updated invariant statement.');
    expect(updatedDoc.assumptions?.[0].ifViolated).toBe('Original violation impact.');
    expect(updatedDoc.assumptions?.[0].guardOrMitigation).toBe('Original mitigation.');
  });

  it('honors auditBadgeTone="signal" in mobile WorkspaceNavTabs (renders Clock with signal tone, not red Flag)', () => {
    render(
      <WorkspaceNavTabs
        variant="mobile"
        activeTab="overview"
        tabBadges={{
          overview: 0,
          concepts: 0,
          flow: 0,
          diff: 0,
          debugger: 0,
          audit: 2,
          qa: 0,
        }}
        auditBadgeTone="signal"
        onSelectTab={vi.fn()}
      />
    );

    const badge = screen.getByLabelText('2 open critical risks (needs check)');
    expect(badge.className).toContain('--cc-signal');
    expect(badge.className).not.toContain('--cc-danger');
    expect(badge.querySelector('.lucide-clock')).toBeTruthy();
    expect(badge.querySelector('.lucide-flag')).toBeNull();
  });
});
