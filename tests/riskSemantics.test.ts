import { describe, expect, it } from 'vitest';
import {
  anchorMatchesFile,
  boundaryMatchesFile,
  buildCrossFileImpactGraph,
  countFileCriticalRisks,
  countFileHandledRisks,
  fileHasFlaggedTodo,
} from '@shared/reviewGuidance';
import {
  buildReviewSummaryJson,
  evaluateMergeReadiness,
  formatReviewSummary,
} from '@shared/reviewSummary';
import { computeRoundMetrics } from '@shared/revisionDiff';
import { createReviewFeedbackPatch } from '@shared/revisionPatch';
import {
  RISK_STATUS_META,
  formatInlineRiskBadgeLabel,
  getRiskStatusMeta,
  isOpenCriticalRisk,
  isRiskHandled,
  isRiskPending,
  sortRisksActionFirst,
  summarizeRiskDispositions,
} from '@shared/riskSemantics';
import type { ClarityDocument, CodeFile } from '@shared/schema';
import { CLARITY_WRITING_RULES } from '@shared/writingGuide';
import { buildAgentPrompt } from '../cli/cliArgs';
import { formatBundleDigest } from '../cli/enrichment';

function makeTestFile(overrides: Partial<CodeFile> & { id: string; path: string }): CodeFile {
  return {
    language: 'typescript',
    status: 'modified',
    additions: 4,
    deletions: 1,
    lines: [{ lineNumber: 1, text: 'export const ok = true;', change: 'added' }],
    ...overrides,
  };
}

function makeTestDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  const files = overrides.files ?? [
    makeTestFile({ id: 'file-auth', path: 'src/auth/SessionGuard.ts', category: 'core' }),
  ];
  return {
    schemaVersion: '1.0',
    id: 'doc-risk-sem-1',
    title: 'Risk Semantics Alignment Test',
    summary: 'Validates canonical risk semantics across shared and CLI utilities.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'tester',
    vcs: {
      type: 'git',
      changelistId: 'PR #404',
      stats: { filesChanged: files.length, additions: 4, deletions: 1 },
    },
    files,
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
    ...overrides,
  };
}

describe('riskSemantics', () => {
  it('maps each v1.0 status to distinct disposition metadata', () => {
    expect(RISK_STATUS_META.flagged).toMatchObject({
      shortLabel: 'TODO',
      label: 'Action Needed (TODO)',
      mitigationHeading: 'Required Fix (TODO)',
      tone: 'danger',
      isPending: true,
      isHandled: false,
    });
    expect(RISK_STATUS_META.unverified).toMatchObject({
      shortLabel: 'Needs Check',
      label: 'Needs Check',
      mitigationHeading: 'Guard / Check Needed',
      tone: 'signal',
      isPending: true,
      isHandled: false,
    });
    expect(RISK_STATUS_META.verified).toMatchObject({
      shortLabel: 'Handled',
      label: 'Handled in Diff',
      mitigationHeading: 'Handled in Changes',
      tone: 'positive',
      isPending: false,
      isHandled: true,
    });
    expect(getRiskStatusMeta('verified').sortRank).toBeGreaterThan(
      getRiskStatusMeta('unverified').sortRank
    );
    expect(getRiskStatusMeta('unverified').sortRank).toBeGreaterThan(
      getRiskStatusMeta('flagged').sortRank
    );
  });

  it('distinguishes open critical risks from verified safeguards', () => {
    expect(isOpenCriticalRisk({ severity: 'high', status: 'flagged' })).toBe(true);
    expect(isOpenCriticalRisk({ severity: 'low', status: 'flagged' })).toBe(true);
    expect(isOpenCriticalRisk({ severity: 'high', status: 'unverified' })).toBe(true);
    expect(isOpenCriticalRisk({ severity: 'medium', status: 'unverified' })).toBe(false);
    expect(isOpenCriticalRisk({ severity: 'high', status: 'verified' })).toBe(false);
    expect(isRiskPending({ status: 'flagged' })).toBe(true);
    expect(isRiskPending({ status: 'unverified' })).toBe(true);
    expect(isRiskPending({ status: 'verified' })).toBe(false);
    expect(isRiskHandled({ status: 'verified' })).toBe(true);
  });

  it('sorts risks action-first by status then severity while preserving tie order', () => {
    const input = [
      { id: 'v-high', severity: 'high' as const, status: 'verified' as const },
      { id: 'u-low', severity: 'low' as const, status: 'unverified' as const },
      { id: 'f-med', severity: 'medium' as const, status: 'flagged' as const },
      { id: 'f-high-1', severity: 'high' as const, status: 'flagged' as const },
      { id: 'u-high', severity: 'high' as const, status: 'unverified' as const },
      { id: 'f-high-2', severity: 'high' as const, status: 'flagged' as const },
    ];

    expect(sortRisksActionFirst(input).map((item) => item.id)).toEqual([
      'f-high-1',
      'f-high-2',
      'f-med',
      'u-high',
      'u-low',
      'v-high',
    ]);
  });

  it('summarizes disposition counts accurately including empty input', () => {
    expect(summarizeRiskDispositions(undefined)).toEqual({
      total: 0,
      todoCount: 0,
      needsCheckCount: 0,
      handledCount: 0,
      pendingCount: 0,
      openCriticalCount: 0,
      highPendingCount: 0,
    });

    const summary = summarizeRiskDispositions([
      { severity: 'high', status: 'verified' },
      { severity: 'high', status: 'flagged' },
      { severity: 'medium', status: 'verified' },
      { severity: 'high', status: 'unverified' },
      { severity: 'low', status: 'unverified' },
    ]);

    expect(summary).toEqual({
      total: 5,
      todoCount: 1,
      needsCheckCount: 2,
      handledCount: 2,
      pendingCount: 3,
      openCriticalCount: 2,
      highPendingCount: 2,
    });
  });

  it('formats inline risk badge labels with explicit status cues', () => {
    expect(formatInlineRiskBadgeLabel('high', 'flagged')).toBe('High · TODO');
    expect(formatInlineRiskBadgeLabel('medium', 'flagged')).toBe('Med · TODO');
    expect(formatInlineRiskBadgeLabel('high', 'unverified')).toBe('High · Check');
    expect(formatInlineRiskBadgeLabel('low', 'unverified')).toBe('Low · Check');
    expect(formatInlineRiskBadgeLabel('high', 'verified')).toBe('Handled');
    expect(formatInlineRiskBadgeLabel('low', 'verified')).toBe('Handled');
  });

  it('countFileCriticalRisks & countFileHandledRisks match basename-only anchors and boundaries consistently', () => {
    const file = makeTestFile({
      id: 'file-session',
      path: 'src/auth/SessionGuard.ts',
      category: 'core',
    });
    const other = makeTestFile({
      id: 'file-other',
      path: 'src/net/Transport.ts',
      category: 'wiring',
    });

    const doc = makeTestDoc({
      files: [file, other],
      assumptions: [
        {
          id: 'asm-basename-flagged',
          statement: 'Basename-only flagged TODO matches SessionGuard.ts',
          category: 'state',
          severity: 'medium',
          ifViolated: 'Stale session token.',
          guardOrMitigation: 'Invalidate token on logout.',
          status: 'flagged',
          anchor: { filePath: 'sessionguard.ts', startLine: 1 },
        },
        {
          id: 'asm-basename-handled',
          statement: 'Basename-only verified safeguard matches SessionGuard.ts',
          category: 'security',
          severity: 'high',
          ifViolated: 'Token replay.',
          guardOrMitigation: 'Nonce checked before accept.',
          status: 'verified',
          anchor: { filePath: 'SessionGuard.ts', startLine: 1 },
        },
      ],
      changeMap: {
        summary: 'Session boundary',
        blastRadius: 'high',
        subsystems: ['auth'],
        boundaries: [
          {
            id: 'b-by-path',
            from: 'client',
            to: 'auth',
            protocol: 'HTTPS',
            riskNote: 'Matches by normalized path',
            severity: 'high',
            fileIds: ['src/auth/SessionGuard.ts'],
          },
          {
            id: 'b-by-basename',
            from: 'auth',
            to: 'store',
            protocol: 'RPC',
            riskNote: 'Matches by basename',
            severity: 'high',
            fileIds: ['SessionGuard.ts'],
          },
          {
            id: 'b-med-ignored',
            from: 'auth',
            to: 'logs',
            protocol: 'IPC',
            riskNote: 'Medium severity boundary excluded from critical count',
            severity: 'medium',
            fileIds: ['SessionGuard.ts'],
          },
        ],
      },
    });

    // 1 flagged basename-only assumption + 2 high-severity boundaries (path + basename)
    expect(countFileCriticalRisks(doc, file)).toBe(3);
    expect(countFileHandledRisks(doc, file)).toBe(1);
    expect(countFileCriticalRisks(doc, other)).toBe(0);
    expect(countFileHandledRisks(doc, other)).toBe(0);
  });

  it('countFileCriticalRisks & countFileHandledRisks do not double-count duplicate basenames in different directories', () => {
    const authIndex = makeTestFile({
      id: 'file-auth-index',
      path: 'src/auth/index.ts',
      category: 'core',
    });
    const billingIndex = makeTestFile({
      id: 'file-billing-index',
      path: 'src/billing/index.ts',
      category: 'core',
    });

    const doc = makeTestDoc({
      files: [authIndex, billingIndex],
      assumptions: [
        {
          id: 'asm-auth-path-flagged',
          statement: 'Auth index must validate session token.',
          category: 'security',
          severity: 'high',
          ifViolated: 'Unauthorized access.',
          guardOrMitigation: 'Verify JWT.',
          status: 'flagged',
          anchor: { filePath: 'src/auth/index.ts', startLine: 1 },
        },
        {
          id: 'asm-auth-path-handled',
          statement: 'Auth index enforces rate limit.',
          category: 'security',
          severity: 'medium',
          ifViolated: 'Brute force.',
          guardOrMitigation: 'Limiter middleware applied.',
          status: 'verified',
          anchor: { filePath: 'src\\auth\\index.ts', startLine: 1 },
        },
        {
          id: 'asm-basename-only-flagged',
          statement: 'Shared index barrel export check.',
          category: 'state',
          severity: 'medium',
          ifViolated: 'Missing export.',
          guardOrMitigation: 'Export public symbols.',
          status: 'flagged',
          anchor: { filePath: 'index.ts', startLine: 1 },
        },
      ],
      changeMap: {
        summary: 'Duplicate basename boundary check',
        blastRadius: 'high',
        subsystems: ['auth', 'billing'],
        boundaries: [
          {
            id: 'b-auth-only',
            from: 'gateway',
            to: 'auth',
            protocol: 'HTTPS',
            riskNote: 'Scoped to src/auth/index.ts only',
            severity: 'high',
            fileIds: ['src/auth/index.ts'],
          },
          {
            id: 'b-basename-only',
            from: 'app',
            to: 'barrel',
            protocol: 'IPC',
            riskNote: 'Basename-only ref matches index.ts',
            severity: 'high',
            fileIds: ['index.ts'],
          },
        ],
      },
    });

    // authIndex gets: asm-auth-path-flagged + asm-basename-only-flagged + b-auth-only + b-basename-only = 4
    expect(countFileCriticalRisks(doc, authIndex)).toBe(4);
    expect(countFileHandledRisks(doc, authIndex)).toBe(1);

    // billingIndex gets ONLY the true basename-only items (asm-basename-only-flagged + b-basename-only = 2),
    // never double-counting src/auth/index.ts anchors or boundaries
    expect(countFileCriticalRisks(doc, billingIndex)).toBe(2);
    expect(countFileHandledRisks(doc, billingIndex)).toBe(0);
  });

  it('evaluateMergeReadiness blocks on medium/low flagged TODOs and clears when handled', () => {
    const blockedDoc = makeTestDoc({
      assumptions: [
        {
          id: 'asm-med-todo',
          statement: 'Pool reset must clear pending flag.',
          category: 'lifetime',
          severity: 'medium',
          ifViolated: 'Stale flag leaks across pooled objects.',
          guardOrMitigation: 'Reset bPending in Clear().',
          status: 'flagged',
        },
        {
          id: 'asm-low-todo',
          statement: 'Telemetry counter should not overflow 32-bit int.',
          category: 'performance',
          severity: 'low',
          ifViolated: 'Counter wraps.',
          guardOrMitigation: 'Promote to uint64.',
          status: 'flagged',
        },
      ],
    });

    const blocked = evaluateMergeReadiness(blockedDoc, { verdict: 'approve' });
    expect(blocked.ready).toBe(false);
    expect(blocked.metrics.openCriticalRisks).toBe(2);
    expect(blocked.blockers.map((b) => b.kind)).toEqual(['open-critical-risks']);
    expect(computeRoundMetrics(blockedDoc).highRiskOpen).toBe(2);

    const handledDoc = makeTestDoc({
      assumptions: blockedDoc.assumptions!.map((a) => ({ ...a, status: 'verified' as const })),
    });
    const cleared = evaluateMergeReadiness(handledDoc, { verdict: 'approve' });
    expect(cleared.ready).toBe(true);
    expect(cleared.metrics.openCriticalRisks).toBe(0);
    expect(cleared.blockers).toEqual([]);
    expect(computeRoundMetrics(handledDoc).highRiskOpen).toBe(0);
  });

  it('buildReviewSummaryJson always includes risks.handled (including 0) and formats Swarm/Slack cleanly', () => {
    const zeroHandledDoc = makeTestDoc({
      assumptions: [
        {
          id: 'asm-1',
          statement: 'Fix missing guard.',
          category: 'state',
          severity: 'medium',
          ifViolated: 'Invalid state.',
          guardOrMitigation: 'Add early return.',
          status: 'flagged',
        },
      ],
    });

    const jsonZero = buildReviewSummaryJson({
      doc: zeroHandledDoc,
      checkedFileIds: new Set(['file-auth']),
      checkedConceptIds: new Set(),
      reviewerNotes: '',
      verdict: 'comment',
    });
    expect(jsonZero.risks).toEqual({
      flagged: 1,
      unverified: 0,
      handled: 0,
      total: 1,
    });

    const swarmOut = formatReviewSummary({
      doc: zeroHandledDoc,
      format: 'swarm',
      checkedFileIds: new Set(['file-auth']),
      checkedConceptIds: new Set(),
      reviewerNotes: '',
      verdict: 'needs-changes',
    });
    expect(swarmOut).toContain('Risks: 1 open (1 TODO) · 0/1 handled in diff');
    expect(swarmOut).toContain('  Required Fix (TODO): Add early return.');
    expect(swarmOut).not.toContain('— Note:');

    const slackZeroOut = formatReviewSummary({
      doc: zeroHandledDoc,
      format: 'slack',
      checkedFileIds: new Set(['file-auth']),
      checkedConceptIds: new Set(),
      reviewerNotes: '',
      verdict: 'needs-changes',
    });
    expect(slackZeroOut).toContain('• Risks: 1 open (1 TODO) · 0 handled in diff');

    const githubZeroOut = formatReviewSummary({
      doc: zeroHandledDoc,
      format: 'github',
      checkedFileIds: new Set(['file-auth']),
      checkedConceptIds: new Set(),
      reviewerNotes: '',
      verdict: 'needs-changes',
    });
    expect(githubZeroOut).toContain('**Risk Status:** 1 open (1 TODO) · 0/1 handled in diff');

    const mixedDoc = makeTestDoc({
      assumptions: [
        ...zeroHandledDoc.assumptions!,
        {
          id: 'asm-2',
          statement: 'Verify caller validates input.',
          category: 'state',
          severity: 'high',
          ifViolated: 'Bad payload.',
          guardOrMitigation: 'Check caller contract.',
          status: 'unverified',
        },
        {
          id: 'asm-3',
          statement: 'Timeout guard already added.',
          category: 'performance',
          severity: 'medium',
          ifViolated: 'Hang.',
          guardOrMitigation: '5s AbortSignal timeout.',
          status: 'verified',
        },
      ],
    });

    const slackOut = formatReviewSummary({
      doc: mixedDoc,
      format: 'slack',
      checkedFileIds: new Set(['file-auth']),
      checkedConceptIds: new Set(),
      reviewerNotes: '',
      verdict: 'comment',
    });
    expect(slackOut).toContain('• Risks: 2 open (1 TODO, 1 to check) · 1 handled in diff');

    // createReviewFeedbackPatch exports all assumption statuses when flaggedAssumptions is omitted
    const patch = createReviewFeedbackPatch({
      document: mixedDoc,
      reviewer: 'reviewer',
      verdict: 'comment',
    });
    expect(patch.flaggedAssumptions).toEqual([
      { id: 'asm-1', status: 'flagged' },
      { id: 'asm-2', status: 'unverified' },
      { id: 'asm-3', status: 'verified' },
    ]);

    // formatBundleDigest breaks out risk disposition counts
    const digest = formatBundleDigest(mixedDoc);
    expect(digest).toContain('3 risks (1 TODO, 1 check, 1 handled)');

    // Writing guide and agent prompt document the 3-status contract
    expect(CLARITY_WRITING_RULES).toContain('flagged');
    expect(CLARITY_WRITING_RULES).toContain('unverified');
    expect(CLARITY_WRITING_RULES).toContain('verified');
    const prompt = buildAgentPrompt('HEAD', 'review.clarity.json');
    expect(prompt).toContain('"flagged"');
    expect(prompt).toContain('"unverified"');
    expect(prompt).toContain('"verified"');
  });

  it('exports anchorMatchesFile, boundaryMatchesFile, and fileHasFlaggedTodo with slash-guarded basename matching', () => {
    const authIndex = makeTestFile({
      id: 'file-auth-index',
      path: 'src/auth/index.ts',
      category: 'core',
    });
    const billingIndex = makeTestFile({
      id: 'file-billing-index',
      path: 'src/billing/index.ts',
      category: 'core',
    });

    // anchorMatchesFile
    expect(anchorMatchesFile(undefined, authIndex)).toBe(false);
    expect(anchorMatchesFile({ fileId: 'file-auth-index' }, authIndex)).toBe(true);
    expect(anchorMatchesFile({ filePath: 'src\\auth\\index.ts' }, authIndex)).toBe(true);
    expect(anchorMatchesFile({ filePath: 'src/auth/index.ts' }, billingIndex)).toBe(false);
    expect(anchorMatchesFile({ filePath: 'index.ts' }, authIndex)).toBe(true);
    expect(anchorMatchesFile({ filePath: 'index.ts' }, billingIndex)).toBe(true);

    // boundaryMatchesFile
    const authBoundary = {
      id: 'b-auth',
      from: 'gateway',
      to: 'auth',
      protocol: 'HTTPS',
      riskNote: 'Scoped to auth index',
      severity: 'high' as const,
      fileIds: ['src/auth/index.ts'],
    };
    const basenameBoundary = {
      id: 'b-base',
      from: 'app',
      to: 'barrel',
      protocol: 'IPC',
      riskNote: 'Basename-only ref',
      severity: 'medium' as const,
      fileIds: ['index.ts'],
    };
    expect(boundaryMatchesFile(authBoundary, authIndex)).toBe(true);
    expect(boundaryMatchesFile(authBoundary, billingIndex)).toBe(false);
    expect(boundaryMatchesFile(basenameBoundary, billingIndex)).toBe(true);

    // fileHasFlaggedTodo
    const docWithFlaggedAndBoundary = makeTestDoc({
      files: [authIndex, billingIndex],
      assumptions: [
        {
          id: 'asm-billing-unverified',
          statement: 'Billing check still unverified.',
          category: 'state',
          severity: 'high',
          ifViolated: 'Wrong total.',
          guardOrMitigation: 'Verify rounding.',
          status: 'unverified',
          anchor: { fileId: 'file-billing-index', filePath: 'src/billing/index.ts', startLine: 1 },
        },
        {
          id: 'asm-billing-verified',
          statement: 'Billing idempotency handled.',
          category: 'state',
          severity: 'high',
          ifViolated: 'Duplicate charge.',
          guardOrMitigation: 'Idempotency key checked.',
          status: 'verified',
          anchor: { fileId: 'file-billing-index', filePath: 'src/billing/index.ts', startLine: 1 },
        },
      ],
      changeMap: {
        summary: 'Auth & billing boundaries',
        blastRadius: 'high',
        subsystems: ['auth', 'billing'],
        boundaries: [authBoundary, basenameBoundary],
      },
    });

    // authIndex has ONLY a high-severity boundary (no flagged assumption) -> false (never falsely labeled TODO)
    expect(fileHasFlaggedTodo(docWithFlaggedAndBoundary, authIndex)).toBe(false);
    // billingIndex has only unverified/verified assumptions + medium boundary -> false
    expect(fileHasFlaggedTodo(docWithFlaggedAndBoundary, billingIndex)).toBe(false);

    const boundaryOnlyGraph = buildCrossFileImpactGraph(docWithFlaggedAndBoundary);
    expect(boundaryOnlyGraph.nodes.find((n) => n.fileId === 'file-auth-index')?.hasTodo).toBe(false);
    expect(boundaryOnlyGraph.nodes.find((n) => n.fileId === 'file-billing-index')?.hasTodo).toBe(false);

    const docWithBillingTodo = makeTestDoc({
      files: [authIndex, billingIndex],
      assumptions: [
        {
          id: 'asm-billing-todo',
          statement: 'Fix missing null check in billing.',
          category: 'state',
          severity: 'low',
          ifViolated: 'Crash on null customer.',
          guardOrMitigation: 'Add early return.',
          status: 'flagged',
          anchor: { filePath: 'src/billing/index.ts', startLine: 1 },
        },
      ],
    });
    expect(fileHasFlaggedTodo(docWithBillingTodo, billingIndex)).toBe(true);
    expect(fileHasFlaggedTodo(docWithBillingTodo, authIndex)).toBe(false);

    const todoGraph = buildCrossFileImpactGraph(docWithBillingTodo);
    expect(todoGraph.nodes.find((n) => n.fileId === 'file-billing-index')?.hasTodo).toBe(true);
    expect(todoGraph.nodes.find((n) => n.fileId === 'file-auth-index')?.hasTodo).toBe(false);
  });

  it('formatReviewSummary avoids count-vs-list mismatch for medium unverified-only risks and reports both open and handled counts in Swarm', () => {
    const mediumUnverifiedOnlyDoc = makeTestDoc({
      assumptions: [
        {
          id: 'asm-med-check',
          statement: 'Cache TTL is appropriate for burst traffic.',
          category: 'performance',
          severity: 'medium',
          ifViolated: 'Extra cache misses.',
          guardOrMitigation: 'Verify TTL against peak load.',
          status: 'unverified',
        },
      ],
    });

    const base = {
      doc: mediumUnverifiedOnlyDoc,
      checkedFileIds: new Set(['file-auth']),
      checkedConceptIds: new Set<string>(),
      reviewerNotes: '',
      verdict: 'comment' as const,
    };

    const slack = formatReviewSummary({ ...base, format: 'slack' });
    expect(slack).toContain('• Risks: 0 open · 1 minor check · 0 handled in diff');
    expect(slack).not.toContain('*Flagged / Unverified Risks:*');

    const github = formatReviewSummary({ ...base, format: 'github' });
    expect(github).toContain('**Risk Status:** 0 open · 1 minor check · 0/1 handled in diff');
    expect(github).not.toContain('#### ⚠️ Flagged / Unverified Assumptions');

    const swarm = formatReviewSummary({ ...base, format: 'swarm' });
    expect(swarm).toContain('Risks: 0 open · 1 minor check · 0/1 handled in diff');
    expect(swarm).not.toContain('High-Severity / Flagged Assumptions:');

    // Mixed doc: Swarm must emit BOTH open risk count and handled count
    const mixedDoc = makeTestDoc({
      assumptions: [
        {
          id: 'asm-todo',
          statement: 'Fix missing guard.',
          category: 'state',
          severity: 'medium',
          ifViolated: 'Invalid state.',
          guardOrMitigation: 'Add early return.',
          status: 'flagged',
        },
        {
          id: 'asm-high-check',
          statement: 'Verify caller validates input.',
          category: 'state',
          severity: 'high',
          ifViolated: 'Bad payload.',
          guardOrMitigation: 'Check caller contract.',
          status: 'unverified',
        },
        {
          id: 'asm-handled',
          statement: 'Timeout guard already added.',
          category: 'performance',
          severity: 'medium',
          ifViolated: 'Hang.',
          guardOrMitigation: '5s AbortSignal timeout.',
          status: 'verified',
        },
      ],
    });

    const swarmMixed = formatReviewSummary({
      doc: mixedDoc,
      format: 'swarm',
      checkedFileIds: new Set(['file-auth']),
      checkedConceptIds: new Set(),
      reviewerNotes: '',
      verdict: 'needs-changes',
    });
    expect(swarmMixed).toContain(
      'Risks: 2 open (1 TODO, 1 to check) · Risks Handled in Diff: 1/3 verified'
    );
    expect(swarmMixed).toContain('High-Severity / Flagged Assumptions:');
    expect(swarmMixed).toContain('  Required Fix (TODO): Add early return.');
    expect(swarmMixed).toContain('  Guard / Check Needed — Note: Check caller contract.');
  });
});
