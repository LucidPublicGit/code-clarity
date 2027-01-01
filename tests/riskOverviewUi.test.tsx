// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile } from '@shared/schema';
import {
  computeGuidedReadingPath,
  countFileCriticalRisks,
  countFileHandledRisks,
} from '@shared/reviewGuidance';
import { OverviewView } from '@/components/OverviewView';
import { CrossFileImpactGraph } from '@/components/readiness/CrossFileImpactGraph';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';

function makeFile(overrides: Partial<CodeFile> & { id: string; path: string }): CodeFile {
  return {
    language: 'typescript',
    status: 'modified',
    additions: 12,
    deletions: 3,
    lines: [{ lineNumber: 1, text: 'export const ok = true;', change: 'added' }],
    ...overrides,
  };
}

function makeDoc(overrides?: Partial<ClarityDocument>): ClarityDocument {
  const files = overrides?.files ?? [
    makeFile({
      id: 'file-open',
      path: 'src/core/PaymentGuard.ts',
      category: 'core',
      summary: 'Validates idempotency keys and refund limits.',
    }),
    makeFile({
      id: 'file-handled',
      path: 'src/core/RateLimiter.ts',
      category: 'core',
      summary: 'Enforces per-tenant request bursts.',
    }),
  ];

  return {
    schemaVersion: '1.0',
    id: 'doc-risk-overview-test',
    title: 'Harden Payment Guard & Rate Limiter',
    summary: 'Separates pending risk fixes from already-verified safeguards.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alex',
    vcs: {
      type: 'git',
      changelistId: 'PR #418',
      branchOrStream: 'feat/risk-clarity',
      stats: {
        filesChanged: files.length,
        additions: files.reduce((s, f) => s + f.additions, 0),
        deletions: files.reduce((s, f) => s + f.deletions, 0),
      },
    },
    files,
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
    assumptions: [
      {
        id: 'asm-unverified-high',
        statement: 'Idempotency store rejects duplicate charge retries.',
        category: 'state',
        severity: 'high',
        ifViolated: 'Customers could be double-billed during timeout retries.',
        guardOrMitigation: 'Verify Redis NX TTL exceeds gateway retry window.',
        status: 'unverified',
        anchor: {
          fileId: 'file-open',
          startLine: 18,
          label: 'PaymentGuard.ts:18',
        },
      },
      {
        id: 'asm-flagged-todo',
        statement: 'Refund cap check runs before issuing gateway reversal.',
        category: 'security',
        severity: 'medium',
        ifViolated: 'Partial refunds could exceed original captured total.',
        guardOrMitigation: 'Add transactional SUM(refunds) guard before POST /refund.',
        status: 'flagged',
        anchor: {
          fileId: 'file-open',
          startLine: 42,
          label: 'PaymentGuard.ts:42',
        },
      },
      {
        id: 'asm-verified-high-handled',
        statement: 'Rate limiter resets burst bucket atomically via Lua script.',
        category: 'threading',
        severity: 'high',
        ifViolated: 'Concurrent requests could bypass tenant burst quota.',
        guardOrMitigation: 'Handled in Lua EVALSHA script with unit coverage.',
        status: 'verified',
        anchor: {
          fileId: 'file-handled',
          startLine: 12,
          label: 'RateLimiter.ts:12',
        },
      },
      {
        id: 'asm-verified-open-file',
        statement: 'Currency code is normalized to uppercase ISO-4217.',
        category: 'state',
        severity: 'high',
        ifViolated: 'Lowercase currency codes fail settlement lookup.',
        guardOrMitigation: 'Normalized on ingress in PaymentGuard.ts.',
        status: 'verified',
        anchor: {
          filePath: '/SRC\\Core\\paymentguard.ts/',
          startLine: 5,
          label: 'PaymentGuard.ts:5',
        },
      },
    ],
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('shared/reviewGuidance — open vs. handled risk counting', () => {
  it('excludes verified high-severity assumptions from countFileCriticalRisks and counts them in countFileHandledRisks', () => {
    const doc = makeDoc({
      changeMap: {
        summary: 'Payment boundary',
        blastRadius: 'high',
        subsystems: ['payments'],
        boundaries: [
          {
            id: 'b-payment-gateway',
            from: 'payments',
            to: 'stripe',
            protocol: 'HTTPS',
            riskNote: 'External charge boundary',
            severity: 'high',
            fileIds: ['file-open'],
          },
        ],
      },
    });

    const openFile = doc.files[0];
    const handledFile = doc.files[1];

    // file-open has: 1 flagged (medium) + 1 unverified (high) + 1 high boundary = 3 open critical risks
    // Its verified high-severity assumption (matched by path) MUST be excluded.
    expect(countFileCriticalRisks(doc, openFile)).toBe(3);
    expect(countFileHandledRisks(doc, openFile)).toBe(1);

    // file-handled has ONLY 1 verified high-severity assumption -> 0 open critical risks, 1 handled
    expect(countFileCriticalRisks(doc, handledFile)).toBe(0);
    expect(countFileHandledRisks(doc, handledFile)).toBe(1);

    // Guided reading path treats only file-open as an unreviewed critical file
    const path = computeGuidedReadingPath(doc);
    expect(path.unreviewedCriticalCount).toBe(1);
    expect(path.nextUnreviewedCriticalFile?.file.id).toBe('file-open');
    expect(path.steps[0].reason).toContain('3 open critical risks');
  });
});

describe('OverviewView — Open vs. Handled Risk Separation', () => {
  it('surfaces flagged (Action Needed TODO) and high+unverified (Needs Check) with action previews while excluding verified safeguards from attention items', () => {
    const doc = makeDoc();
    const onOpenAudit = vi.fn();

    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={doc}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onJumpToFile={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={onOpenAudit}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const triageSection = document.querySelector('[data-scroll-landmark="Triage"]') as HTMLElement;
    expect(triageSection).toBeTruthy();

    // Header shows calm muted handled safeguards summary pill linking to Audit Risks
    const handledSummaryBtn = within(triageSection).getByRole('button', {
      name: /2 safeguards handled in diff/i,
    });
    expect(handledSummaryBtn).toBeTruthy();
    fireEvent.click(handledSummaryBtn);
    expect(onOpenAudit).toHaveBeenCalledWith('assumptions');

    // Flagged TODO item renders Action Needed (TODO) + Required Fix (TODO) preview
    expect(within(triageSection).getByText('Action Needed (TODO)')).toBeTruthy();
    expect(within(triageSection).getByText(/Required Fix \(TODO\):/i)).toBeTruthy();
    expect(
      within(triageSection).getByText(/Add transactional SUM\(refunds\) guard/i)
    ).toBeTruthy();

    // High + unverified item renders Needs Check + Guard / Check Needed preview
    expect(within(triageSection).getByText('Needs Check')).toBeTruthy();
    expect(within(triageSection).getByText(/Guard \/ Check Needed:/i)).toBeTruthy();
    expect(
      within(triageSection).getByText(/Verify Redis NX TTL exceeds gateway retry window/i)
    ).toBeTruthy();

    // Action-first ordering: flagged (TODO) appears before unverified (Needs Check)
    const triageText = triageSection.textContent ?? '';
    expect(triageText.indexOf('Action Needed (TODO)')).toBeLessThan(
      triageText.indexOf('Needs Check')
    );

    // Verified safeguards are NOT listed as attention items in Needs Attention Before Merge
    expect(
      within(triageSection).queryByText(/Rate limiter resets burst bucket atomically/i)
    ).toBeNull();
    expect(
      within(triageSection).queryByText(/Currency code is normalized to uppercase/i)
    ).toBeNull();

    // Guided Reading Path chips disambiguate mixed TODO + open critical risks as "1 TODO · 1 open"
    const guidedPanel = screen.getByTestId('overview-guided-reading-path');
    expect(within(guidedPanel).getByText('1 TODO · 1 open')).toBeTruthy();

    // Concise 3-step review guide links Audit & Review directly to assumptions when open risks exist
    fireEvent.click(screen.getByRole('button', { name: /How to Review This Change/i }));
    const guidePanel = document.getElementById('cc-overview-review-guide')!;
    expect(guidePanel.querySelectorAll('ol > li')).toHaveLength(3);
    const auditBtn = within(guidePanel).getByRole('button', { name: /Audit & Review/i });
    fireEvent.click(auditBtn);
    expect(onOpenAudit).toHaveBeenLastCalledWith('assumptions');
  });

  it('does not count verified safeguards as red critical risks in Changelist Footprint and keeps rows calm without per-file handled badges', () => {
    const doc = makeDoc();

    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={doc}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onJumpToFile={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={vi.fn()}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // PaymentGuard.ts has 2 open critical risks (1 flagged + 1 high unverified); its verified safeguard is excluded from red counts and per-row badges
    const openRow = screen.getByTitle('Open src/core/PaymentGuard.ts in Diff Browser');
    const openRiskBadge = within(openRow).getByLabelText('2 open critical risks');
    expect(openRiskBadge.textContent).toContain('1 TODO · 1 open');
    expect(openRiskBadge.getAttribute('title')).toContain('1 TODO · 1 open');
    expect(within(openRow).queryByLabelText(/safeguard handled/i)).toBeNull();

    // RateLimiter.ts has ONLY a verified high-severity safeguard -> NO red critical risk badge and calm row without per-row handled badge
    const handledRow = screen.getByTitle('Open src/core/RateLimiter.ts in Diff Browser');
    expect(handledRow.querySelector('[aria-label*="critical risk"]')).toBeNull();
    expect(within(handledRow).queryByLabelText(/safeguard handled/i)).toBeNull();

    // Handled safeguards remain summarized once in the Triage header pill
    const triageSection = document.querySelector('[data-scroll-landmark="Triage"]') as HTMLElement;
    expect(
      within(triageSection).getByRole('button', { name: /2 safeguards handled in diff/i })
    ).toBeTruthy();
  });

  it('shows "Ready to Review", handled summary pill, and routes Review Guide Audit link to change-map when all assumptions are verified', () => {
    const doc = makeDoc({
      assumptions: [
        {
          id: 'asm-only-verified',
          statement: 'All inputs validated at boundary.',
          category: 'security',
          severity: 'high',
          ifViolated: 'Injection',
          guardOrMitigation: 'Zod schema enforced.',
          status: 'verified',
          anchor: { fileId: 'file-handled', startLine: 1, label: 'RateLimiter.ts:1' },
        },
      ],
    });
    const onOpenAudit = vi.fn();

    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={doc}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onJumpToFile={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={onOpenAudit}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.getByText('Ready to Review')).toBeTruthy();
    expect(screen.queryByText('Needs Attention Before Merge')).toBeNull();
    const handledSummaryBtn = screen.getByRole('button', { name: /1 safeguard handled in diff/i });
    expect(handledSummaryBtn).toBeTruthy();
    fireEvent.click(handledSummaryBtn);
    expect(onOpenAudit).toHaveBeenCalledWith('assumptions');

    fireEvent.click(screen.getByRole('button', { name: /How to Review This Change/i }));
    const guidePanel = document.getElementById('cc-overview-review-guide')!;
    fireEvent.click(within(guidePanel).getByRole('button', { name: /Audit & Review/i }));
    expect(onOpenAudit).toHaveBeenLastCalledWith('change-map');
  });

  it('provides an inline jump-to-code button on anchored attention risks without nesting buttons', () => {
    const doc = makeDoc();
    const onOpenAudit = vi.fn();
    const onJumpToAnchor = vi.fn();

    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={doc}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToAnchor={onJumpToAnchor}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={onOpenAudit}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const triageSection = document.querySelector('[data-scroll-landmark="Triage"]') as HTMLElement;
    const jumpBtn = within(triageSection).getByRole('button', {
      name: /Jump to PaymentGuard\.ts:42/i,
    });
    expect(jumpBtn.closest('button')).toBe(jumpBtn);
    fireEvent.click(jumpBtn);
    expect(onJumpToAnchor).toHaveBeenCalledWith({
      fileId: 'file-open',
      startLine: 42,
      label: 'PaymentGuard.ts:42',
    });
    expect(onOpenAudit).not.toHaveBeenCalled();
  });

  it('styles file open-risk badge in signal/amber when only high+unverified checks exist (0 flagged TODOs, 0 high boundaries)', () => {
    const doc = makeDoc({
      assumptions: [
        {
          id: 'asm-check-only-high',
          statement: 'Verify Redis NX TTL exceeds gateway retry window.',
          category: 'state',
          severity: 'high',
          ifViolated: 'Duplicate charge on timeout retry.',
          guardOrMitigation: 'Verify TTL config.',
          status: 'unverified',
          anchor: {
            fileId: 'file-open',
            startLine: 18,
            label: 'PaymentGuard.ts:18',
          },
        },
      ],
    });

    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={doc}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onJumpToFile={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={vi.fn()}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const openRow = screen.getByTitle('Open src/core/PaymentGuard.ts in Diff Browser');
    const openRiskBadge = within(openRow).getByLabelText('1 open critical risk');
    expect(openRiskBadge.className).toContain('--cc-signal');
    expect(openRiskBadge.className).not.toContain('--cc-danger');
  });

  it('CrossFileImpactGraph colors risk rings and badges by disposition (1 TODO = danger, 2 unverified = signal)', () => {
    const doc = makeDoc({
      assumptions: [
        {
          id: 'asm-single-todo',
          statement: 'Missing null guard in PaymentGuard.',
          category: 'state',
          severity: 'medium',
          ifViolated: 'Crash on null payload.',
          guardOrMitigation: 'Add null guard.',
          status: 'flagged',
          anchor: { fileId: 'file-open', startLine: 10, label: 'PaymentGuard.ts:10' },
        },
        {
          id: 'asm-check-1',
          statement: 'Check burst quota window.',
          category: 'threading',
          severity: 'high',
          ifViolated: 'Burst leak.',
          guardOrMitigation: 'Verify TTL.',
          status: 'unverified',
          anchor: { fileId: 'file-handled', startLine: 5, label: 'RateLimiter.ts:5' },
        },
        {
          id: 'asm-check-2',
          statement: 'Check Redis fallback.',
          category: 'networking',
          severity: 'high',
          ifViolated: 'Open fail.',
          guardOrMitigation: 'Verify fallback.',
          status: 'unverified',
          anchor: { fileId: 'file-handled', startLine: 12, label: 'RateLimiter.ts:12' },
        },
      ],
    });

    render(<CrossFileImpactGraph doc={doc} onJumpToFile={vi.fn()} />);

    const svg = screen.getByRole('group', { name: /Cross-file impact graph/i });
    const todoNode = svg.querySelector('[data-file-node="file-open"]') as SVGGElement;
    const checkOnlyNode = svg.querySelector('[data-file-node="file-handled"]') as SVGGElement;

    // 1 flagged TODO -> danger ring & "!1 TODO" badge
    expect(todoNode.querySelector('rect[fill="none"][stroke="var(--cc-danger)"]')).toBeTruthy();
    expect(todoNode.textContent).toContain('1 TODO');

    // 2 high+unverified checks (0 TODOs) -> signal ring (NOT danger) & "!2 open" badge
    expect(checkOnlyNode.querySelector('rect[fill="none"][stroke="var(--cc-signal)"]')).toBeTruthy();
    expect(checkOnlyNode.querySelector('rect[fill="none"][stroke="var(--cc-danger)"]')).toBeNull();
    expect(checkOnlyNode.textContent).toContain('2 open');

    // Table view shows explicit "1 TODO" and "2 open" badges with aria-labels
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const table = screen.getByRole('table');
    expect(within(table).getByLabelText('1 open critical risk (TODO)').textContent).toContain(
      '1 TODO'
    );
    expect(within(table).getByLabelText('2 open critical risks (open)').textContent).toContain(
      '2 open'
    );
  });
});
