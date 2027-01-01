import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AISettings, ClarityDocument, QAItem, VerificationCase } from '@shared/schema';
import { DEFAULT_AI_SETTINGS } from '@/lib/aiClient';
import {
  RECALL_STORAGE_PREFIX,
  buildRecallKey,
  buildTraceStepRecallKey,
  clearDocRecallMap,
  computeDocRecallSummary,
  exportRecallResults,
  loadDocRecallMap,
  saveDocRecallEntry,
  subscribeRecallChanges,
} from '@/lib/recallStore';
import {
  auditAssumptionsWithAI,
  createReviewFeedbackPatch,
  formatReviewFeedbackMergeSummary,
  formatReviewSummary,
  mergeReviewFeedbackPatch,
  type ReviewFeedbackPatch,
} from '@/lib/reviewExporter';
import {
  detectDroppedReviewFeedbackPatch,
  parseDroppedWorkspaceFile,
} from '@/components/shell/reviewPatchImport';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeReviewDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'doc-rev-1',
    title: 'Add Client-Predicted Dash with Net Reconciliation',
    summary: 'Adds dash impulse and serializes dash direction in ServerMove.',
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'perforce',
      changelistId: 'CL #48219',
      branchOrStream: '//Game/Main',
      stats: { filesChanged: 2, additions: 14, deletions: 3 },
    },
    files: [
      {
        id: 'file-move',
        path: 'Source/Movement/DashMovement.cpp',
        language: 'cpp',
        category: 'core',
        status: 'modified',
        additions: 10,
        deletions: 2,
        lines: [
          { lineNumber: 40, text: 'void UDashMovement::RequestDash(FVector Dir) {', change: 'context' },
          { lineNumber: 41, text: '  if (bIsCoolingDown) return;', change: 'added' },
          { lineNumber: 42, text: '  DashDirection = Dir.GetSafeNormal2D();', change: 'added' },
          { lineNumber: 43, text: '  bWantsDash = true;', change: 'added' },
          { lineNumber: 44, text: '}', change: 'context' },
        ],
      },
      {
        id: 'file-net',
        path: 'Source/Movement/DashMoveData.h',
        language: 'cpp',
        category: 'wiring',
        status: 'modified',
        additions: 4,
        deletions: 1,
        lines: [
          { lineNumber: 12, text: 'struct FDashMoveData {', change: 'context' },
          { lineNumber: 13, text: '  void Clear();', change: 'added' },
          { lineNumber: 14, text: '  bool bWantsDash = false;', change: 'added' },
          { lineNumber: 15, text: '};', change: 'context' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [
      {
        id: 'c-pred',
        title: 'Client Prediction & Replay',
        category: 'Networking',
        difficulty: 'intermediate',
        tldr: 'Client predicts and replays moves on mismatch.',
        whyItMattersHere: 'Prevents rubber-banding during dashes.',
        relatedFiles: ['DashMovement.cpp'],
        blocks: [],
      },
      {
        id: 'c-net',
        title: 'Bit-Packed Move Serialization',
        category: 'Networking',
        difficulty: 'deep-dive',
        tldr: 'Packs dash flag and direction efficiently.',
        whyItMattersHere: 'Keeps ServerMove bandwidth bounded.',
        relatedFiles: ['DashMoveData.h'],
        blocks: [],
      },
    ],
    traces: [],
    assumptions: [
      {
        id: 'asm-high-open',
        statement: 'DashDirection is non-zero before triggering cooldown.',
        category: 'state',
        severity: 'high',
        ifViolated: 'Burns cooldown on stationary input.',
        guardOrMitigation: 'Guard with SizeSquared2D() check.',
        status: 'unverified',
        anchor: {
          fileId: 'file-move',
          filePath: 'Source/Movement/DashMovement.cpp',
          startLine: 42,
          endLine: 43,
          label: 'DashMovement.cpp:42-43',
        },
      },
      {
        id: 'asm-med-flagged',
        statement: 'FDashMoveData::Clear() zeroes all new members.',
        category: 'lifetime',
        severity: 'medium',
        ifViolated: 'Pooled moves carry stale flags.',
        guardOrMitigation: 'Check Clear() resets bWantsDash.',
        status: 'flagged',
        anchor: {
          fileId: 'file-net',
          filePath: 'Source/Movement/DashMoveData.h',
          startLine: 13,
          label: '',
        },
      },
      {
        id: 'asm-low-unverified',
        statement: 'Debug telemetry counter wraps safely.',
        category: 'performance',
        severity: 'low',
        ifViolated: 'Metric resets.',
        guardOrMitigation: 'Use uint64.',
        status: 'unverified',
      },
      {
        id: 'asm-high-verified',
        statement: 'Server validates cooldown timestamps.',
        category: 'security',
        severity: 'high',
        ifViolated: 'Speed hack.',
        guardOrMitigation: 'Verified in unit test.',
        status: 'verified',
      },
    ],
    verification: {
      summary: 'Networked dash verification matrix',
      environment: 'UE 5.5 · Win64 Dev',
      cases: [
        {
          id: 'ver-1',
          name: 'Zero-vector dash rejected',
          kind: 'automated',
          status: 'pass',
          result: 'Passed in 12ms',
        },
        {
          id: 'ver-2',
          name: '200ms lag replay soak test',
          kind: 'manual',
          status: 'pending',
          result: 'Queued for QA pass',
        },
        {
          id: 'ver-3',
          name: 'Bandwidth budget check',
          kind: 'benchmark',
          status: 'fail',
          result: 'Exceeded 16-bit delta budget',
        },
      ],
    },
    qa: [
      {
        id: 'qa-open',
        question: 'Should RequestDash fall back to ActorForwardVector on zero input?',
        askedBy: 'bob',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['edge-case'],
        anchor: {
          fileId: 'file-move',
          filePath: 'Source/Movement/DashMovement.cpp',
          startLine: 42,
          label: 'DashMovement.cpp:42',
        },
        createdAt: '2026-03-01T01:00:00.000Z',
      },
      {
        id: 'qa-local',
        question: 'Personal reminder: double-check anim notify timing.',
        askedBy: 'me',
        role: 'local',
        status: 'answered',
        answer: 'Will verify on staging build.',
        tags: [],
        createdAt: '2026-03-01T01:05:00.000Z',
      },
      {
        id: 'qa-answered',
        question: 'Why 1.5s cooldown?',
        askedBy: 'bob',
        role: 'reviewer',
        status: 'answered',
        answer: 'Matches combat design spec.',
        tags: ['design'],
        createdAt: '2026-03-01T01:10:00.000Z',
      },
    ],
    ...overrides,
  };
}

describe('src/lib/reviewExporter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('formatReviewSummary (Swarm, GitHub PR, and Slack targets)', () => {
    it('formats Perforce Swarm review summaries across verdicts, filtering relevant assumptions and Q&A', () => {
      const doc = makeReviewDoc();
      const summary = formatReviewSummary({
        doc,
        format: 'swarm',
        checkedFileIds: new Set(['file-move']),
        checkedConceptIds: new Set(['c-pred']),
        reviewerNotes: '  Please fix the bandwidth regression and zero-vector guard.  ',
        verdict: 'needs-changes',
      });

      expect(summary).toContain('[NEEDS CHANGES] Code Clarity Review — CL #48219: Add Client-Predicted Dash with Net Reconciliation');
      expect(summary).toContain('Stream: //Game/Main | Diff: +14/-3 (2 files)');
      expect(summary).toContain('Files Reviewed (1/2):');
      expect(summary).toContain('- [x] DashMovement.cpp (+10/-2)');
      expect(summary).toContain('- [ ] DashMoveData.h (+4/-1)');
      expect(summary).toContain('Concepts Verified (1/2):');
      expect(summary).toContain('- [x] Client Prediction & Replay');
      expect(summary).toContain('- [ ] Bit-Packed Move Serialization');

      // High-risk unverified and medium flagged assumptions included; low unverified & high verified excluded
      expect(summary).toContain('[HIGH / UNVERIFIED] DashDirection is non-zero before triggering cooldown. @ DashMovement.cpp:42-43');
      expect(summary).toContain('Note: Guard with SizeSquared2D() check.');
      expect(summary).toContain('[MEDIUM / FLAGGED] FDashMoveData::Clear() zeroes all new members. @ DashMoveData.h:13');
      expect(summary).not.toContain('Debug telemetry counter wraps safely.');
      expect(summary).not.toContain('Server validates cooldown timestamps.');

      // Open and local Q&A included; answered reviewer Q&A excluded
      expect(summary).toContain('[UNANSWERED] (DashMovement.cpp:42) Should RequestDash fall back to ActorForwardVector on zero input?');
      expect(summary).toContain('[LOCAL NOTE] Personal reminder: double-check anim notify timing.');
      expect(summary).not.toContain('Why 1.5s cooldown?');

      expect(summary).toContain('Verification Status: 1 passed, 1 failed, 1 pending');
      expect(summary).toContain('Reviewer Notes:\nPlease fix the bandwidth regression and zero-vector guard.');
    });

    it('formats GitHub PR Markdown with verdict badges, checklists, ifViolated notes, and verification evidence', () => {
      const doc = makeReviewDoc();
      const approved = formatReviewSummary({
        doc,
        format: 'github',
        checkedFileIds: new Set(['file-move', 'file-net']),
        checkedConceptIds: new Set(['c-pred', 'c-net']),
        reviewerNotes: 'LGTM after benchmark fix.',
        verdict: 'approve',
      });

      expect(approved).toContain('### ✅ Approved — `CL #48219`: Add Client-Predicted Dash with Net Reconciliation');
      expect(approved).toContain('**Verdict:** Approved · **Scope:** 2 file(s) (`+14` / `-3`) · `//Game/Main`');
      expect(approved).toContain('#### Review Checklist (2/2 files, 2/2 concepts)');
      expect(approved).toContain('- [x] `DashMovement.cpp` (`+10` / `-2`)');
      expect(approved).toContain('- [x] Concept: **Client Prediction & Replay**');
      expect(approved).toContain('#### ⚠️ Flagged / Unverified Assumptions');
      expect(approved).toContain('- **[HIGH · unverified]** DashDirection is non-zero before triggering cooldown. (`DashMovement.cpp:42-43`)');
      expect(approved).toContain('  - *If violated:* Burns cooldown on stationary input.');
      expect(approved).toContain('#### 💬 Open / Local Q&A');
      expect(approved).toContain('- **Open** (`DashMovement.cpp:42`): Should RequestDash fall back to ActorForwardVector on zero input?');
      expect(approved).toContain('- **Local**: Personal reminder: double-check anim notify timing.');
      expect(approved).toContain('**Verification Evidence:** 1 passed · 1 failed · 1 pending');
      expect(approved).toContain('#### Reviewer Notes\nLGTM after benchmark fix.');

      const commented = formatReviewSummary({
        doc: makeReviewDoc({ assumptions: [], qa: [], verification: undefined }),
        format: 'github',
        checkedFileIds: new Set(),
        checkedConceptIds: new Set(),
        reviewerNotes: '   ',
        verdict: 'comment',
      });
      expect(commented).toContain('### 💬 Commented — `CL #48219`');
      expect(commented).not.toContain('#### ⚠️ Flagged / Unverified Assumptions');
      expect(commented).not.toContain('#### 💬 Open / Local Q&A');
      expect(commented).not.toContain('**Verification Evidence:**');
      expect(commented).not.toContain('#### Reviewer Notes');
    });

    it('formats Slack mrkdwn summaries for all verdicts including compact coverage and risk bullets', () => {
      const doc = makeReviewDoc();
      const slackComment = formatReviewSummary({
        doc,
        format: 'slack',
        checkedFileIds: new Set(['file-move']),
        checkedConceptIds: new Set(['c-net']),
        reviewerNotes: 'Left two questions on dash input.',
        verdict: 'comment',
      });

      expect(slackComment).toContain(':speech_balloon: *Commented* — `CL #48219` *Add Client-Predicted Dash with Net Reconciliation*');
      expect(slackComment).toContain('_//Game/Main · +14/-3 across 2 file(s)_');
      expect(slackComment).toContain('*Verified Coverage:* 1/2 files · 1/2 concepts');
      expect(slackComment).toContain('• Files: `DashMovement.cpp` (+10/-2)');
      expect(slackComment).toContain('• Concepts: Bit-Packed Move Serialization');
      expect(slackComment).toContain('• Verification: 1 pass, 1 fail, 1 pending');
      expect(slackComment).toContain('*Flagged / Unverified Risks:*');
      expect(slackComment).toContain('• [HIGH · unverified] DashDirection is non-zero before triggering cooldown. (`DashMovement.cpp:42-43`)');
      expect(slackComment).toContain('*Open / Local Q&A:*');
      expect(slackComment).toContain('• [OPEN] Should RequestDash fall back to ActorForwardVector on zero input? (`DashMovement.cpp:42`)');
      expect(slackComment).toContain('• [LOCAL] Personal reminder: double-check anim notify timing.');
      expect(slackComment).toContain('*Reviewer Notes:*\nLeft two questions on dash input.');

      const slackApprove = formatReviewSummary({
        doc,
        format: 'slack',
        checkedFileIds: new Set(),
        checkedConceptIds: new Set(),
        reviewerNotes: '',
        verdict: 'approve',
      });
      expect(slackApprove).toContain(':white_check_mark: *Approved*');

      const slackNeedsChanges = formatReviewSummary({
        doc,
        format: 'slack',
        checkedFileIds: new Set(),
        checkedConceptIds: new Set(),
        reviewerNotes: '',
        verdict: 'needs-changes',
      });
      expect(slackNeedsChanges).toContain(':octagonal_sign: *Needs Changes*');
    });
  });

  describe('createReviewFeedbackPatch & mergeReviewFeedbackPatch', () => {
    it('round-trips Q&A, assumption updates, sign-off verdict, verification status toggles, and added verification cases', () => {
      const baseDoc = makeReviewDoc();

      const newQa: QAItem = {
        id: 'qa-reviewer-1',
        question: 'Does Clear() also run on server-side move pool eviction?',
        askedBy: 'carol',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['memory'],
        createdAt: '2026-03-02T10:00:00.000Z',
      };

      const addedCase: VerificationCase = {
        id: 'ver-4',
        name: '  Simulated 5% packet loss replay  ',
        kind: 'automated',
        status: 'pass',
        commandOrSetup: '  net.PktLoss=5  ',
        result: '  0 desyncs over 500 dashes  ',
        imageSrc: 'https://example.com/replay.png',
      };

      const patch = createReviewFeedbackPatch({
        document: baseDoc,
        reviewer: 'carol',
        verdict: 'needs-changes',
        reviewerNotes: 'Verified soak test locally; please address Clear() question.',
        checkedFileIds: ['file-move', 'file-net'],
        checkedConceptIds: ['c-pred'],
        qa: [newQa],
        flaggedAssumptions: [
          { id: 'asm-high-open', status: 'flagged', note: 'Confirmed missing SizeSquared2D guard.' },
        ],
        verificationUpdates: [
          { id: 'ver-2', status: 'pass', result: 'Verified 200ms soak test cleanly.' },
          { id: 'ver-3', status: 'pass' },
        ],
        addedVerificationCases: [addedCase, addedCase], // duplicate should be deduped by creator
        createdAt: '2026-03-02T10:05:00.000Z',
      });

      expect(patch.schemaVersion).toBe('1.0');
      expect(patch.kind).toBe('review-feedback');
      expect(patch.verificationUpdates).toEqual([
        { id: 'ver-2', status: 'pass', result: 'Verified 200ms soak test cleanly.' },
        { id: 'ver-3', status: 'pass' },
      ]);
      expect(patch.addedVerificationCases).toEqual([
        {
          id: 'ver-4',
          name: 'Simulated 5% packet loss replay',
          kind: 'automated',
          status: 'pass',
          commandOrSetup: 'net.PktLoss=5',
          result: '0 desyncs over 500 dashes',
          imageSrc: 'https://example.com/replay.png',
        },
      ]);

      const merged = mergeReviewFeedbackPatch(baseDoc, patch);
      expect(merged.addedQaCount).toBe(1);
      expect(merged.updatedAssumptionsCount).toBe(1);
      expect(merged.updatedVerificationCount).toBe(2);
      expect(merged.addedVerificationCount).toBe(1);
      expect(merged.recordedSignOff).toBe(true);
      expect(merged.summary).toBe(
        'Merged 1 Q&A item(s), 1 assumption update(s), 1 added / 2 updated verification case(s), and recorded NEEDS-CHANGES sign-off from carol.'
      );

      // Verify Q&A + sign-off merged
      expect(merged.document.qa.some((q) => q.id === 'qa-reviewer-1')).toBe(true);
      const signOff = merged.document.qa.find((q) => q.id === 'qa-feedback-2026-03-02T10:05:00.000Z-carol');
      expect(signOff).toBeDefined();
      expect(signOff?.tags).toEqual(['review-signoff', 'needs-changes']);

      // Verify assumption updated
      const updatedAsm = merged.document.assumptions?.find((a) => a.id === 'asm-high-open');
      expect(updatedAsm?.status).toBe('flagged');
      expect(updatedAsm?.guardOrMitigation).toContain('Confirmed missing SizeSquared2D guard.');

      // Verify verification cases updated & appended while preserving environment/summary
      expect(merged.document.verification?.environment).toBe('UE 5.5 · Win64 Dev');
      expect(merged.document.verification?.cases).toHaveLength(4);
      expect(merged.document.verification?.cases.find((c) => c.id === 'ver-2')).toMatchObject({
        status: 'pass',
        result: 'Verified 200ms soak test cleanly.',
      });
      expect(merged.document.verification?.cases.find((c) => c.id === 'ver-3')).toMatchObject({
        status: 'pass',
        result: 'Exceeded 16-bit delta budget', // unchanged when update omits result
      });
      expect(merged.document.verification?.cases.find((c) => c.id === 'ver-4')).toMatchObject({
        name: 'Simulated 5% packet loss replay',
        status: 'pass',
      });

      // Idempotent re-merge: applying the exact same patch again is a total no-op
      const remerged = mergeReviewFeedbackPatch(merged.document, patch);
      expect(remerged.addedQaCount).toBe(0);
      expect(remerged.updatedAssumptionsCount).toBe(0);
      expect(remerged.addedVerificationCount).toBe(0);
      expect(remerged.updatedVerificationCount).toBe(0);
      expect(remerged.recordedSignOff).toBe(false);
      expect(remerged.document.qa).toHaveLength(merged.document.qa.length);
      expect(remerged.document.verification?.cases).toHaveLength(4);
    });

    it('derives verificationUpdates vs addedVerificationCases automatically when baseVerificationCaseIds is provided', () => {
      const baseDoc = makeReviewDoc();
      const reviewerWorkingDoc: ClarityDocument = {
        ...baseDoc,
        verification: {
          ...baseDoc.verification!,
          cases: [
            baseDoc.verification!.cases[0],
            { ...baseDoc.verification!.cases[1], status: 'pass', result: 'Soak test passed' },
            baseDoc.verification!.cases[2],
            {
              id: 'ver-new-from-reviewer',
              name: 'Client rollback stress test',
              kind: 'manual',
              status: 'pass',
              result: 'No snapping observed',
            },
          ],
        },
      };

      const patch = createReviewFeedbackPatch({
        document: reviewerWorkingDoc,
        reviewer: 'dana',
        verdict: 'approve',
        baseVerificationCaseIds: ['ver-1', 'ver-2', 'ver-3'],
        createdAt: '2026-03-03T12:00:00.000Z',
      });

      expect(patch.verificationUpdates?.map((u) => u.id)).toEqual(['ver-1', 'ver-2', 'ver-3']);
      expect(patch.addedVerificationCases?.map((c) => c.id)).toEqual(['ver-new-from-reviewer']);

      const first = mergeReviewFeedbackPatch(baseDoc, patch);
      expect(first.updatedVerificationCount).toBe(1); // only ver-2 actually changed
      expect(first.addedVerificationCount).toBe(1);
      expect(first.document.verification?.cases).toHaveLength(4);

      // Second merge is idempotent
      const second = mergeReviewFeedbackPatch(first.document, patch);
      expect(second.updatedVerificationCount).toBe(0);
      expect(second.addedVerificationCount).toBe(0);
      expect(second.recordedSignOff).toBe(false);
      expect(second.document.verification?.cases).toHaveLength(4);
    });

    it('supports legacy verificationStatusUpdates map, initializes missing verification reports, and deduplicates overlapping IDs', () => {
      const docWithoutVerification = makeReviewDoc({ verification: undefined });

      const patch: ReviewFeedbackPatch = {
        schemaVersion: '1.0',
        kind: 'review-feedback',
        documentId: docWithoutVerification.id,
        changelistId: docWithoutVerification.vcs.changelistId,
        reviewer: 'evan',
        createdAt: '2026-03-04T09:00:00.000Z',
        verdict: 'comment',
        checkedFileIds: ['file-move'],
        checkedConceptIds: [],
        qa: [],
        addedVerificationCases: [
          {
            id: 'ver-fresh',
            name: 'Smoke test on Linux',
            kind: 'invalid-kind' as 'manual', // normalized to manual
            status: 'bad-status' as 'pending', // normalized to pending
            result: 'Pending CI runner',
          },
          { id: '', name: 'Invalid empty id', kind: 'manual', status: 'pass', result: 'ignored' },
        ],
      };

      const first = mergeReviewFeedbackPatch(docWithoutVerification, patch);
      expect(first.addedVerificationCount).toBe(1);
      expect(first.document.verification?.summary).toBe('Verification evidence for CL #48219');
      expect(first.document.verification?.cases).toEqual([
        {
          id: 'ver-fresh',
          name: 'Smoke test on Linux',
          kind: 'manual',
          status: 'pending',
          result: 'Pending CI runner',
        },
      ]);

      // Apply a second patch using both legacy verificationStatusUpdates and verificationUpdates (array wins)
      const secondPatch: ReviewFeedbackPatch = {
        ...patch,
        createdAt: '2026-03-04T09:30:00.000Z',
        verificationStatusUpdates: { 'ver-fresh': 'fail' },
        verificationUpdates: [{ id: 'ver-fresh', status: 'pass', result: 'CI green' }],
        addedVerificationCases: [
          {
            id: 'ver-fresh',
            name: 'Smoke test on Linux',
            kind: 'manual',
            status: 'fail',
            result: 'Should not override explicit verificationUpdates',
          },
        ],
      };

      const second = mergeReviewFeedbackPatch(first.document, secondPatch);
      expect(second.addedVerificationCount).toBe(0);
      expect(second.updatedVerificationCount).toBe(1);
      expect(second.document.verification?.cases).toHaveLength(1);
      expect(second.document.verification?.cases[0]).toMatchObject({
        id: 'ver-fresh',
        status: 'pass',
        result: 'CI green',
      });
    });

    it('remains 100% backwards-compatible with legacy .review.json patches that omit all verification fields', () => {
      const baseDoc = makeReviewDoc();

      const legacyPatch: ReviewFeedbackPatch = {
        schemaVersion: '1.0',
        kind: 'review-feedback',
        documentId: baseDoc.id,
        changelistId: baseDoc.vcs.changelistId,
        reviewer: 'frank',
        createdAt: '2026-03-05T08:00:00.000Z',
        verdict: 'approve',
        reviewerNotes: 'Legacy patch without verification properties.',
        checkedFileIds: ['file-move', 'file-net'],
        checkedConceptIds: ['c-pred', 'c-net'],
        qa: [
          {
            id: 'qa-legacy-1',
            question: 'Can we document the 1.5s constant?',
            askedBy: 'frank',
            role: 'reviewer',
            status: 'unanswered',
            tags: ['docs'],
            createdAt: '2026-03-05T07:55:00.000Z',
          },
        ],
        flaggedAssumptions: [{ id: 'asm-high-open', status: 'verified' }],
      };

      const merged = mergeReviewFeedbackPatch(baseDoc, legacyPatch);
      expect(merged.addedQaCount).toBe(1);
      expect(merged.updatedAssumptionsCount).toBe(1);
      expect(merged.addedVerificationCount).toBe(0);
      expect(merged.updatedVerificationCount).toBe(0);
      expect(merged.recordedSignOff).toBe(true);
      expect(merged.document.verification).toEqual(baseDoc.verification);
      expect(merged.summary).toBe(
        'Merged 1 Q&A item(s), 1 assumption update(s), and recorded APPROVE sign-off from frank.'
      );

      // Re-merging legacy patch is idempotent
      const remerged = mergeReviewFeedbackPatch(merged.document, legacyPatch);
      expect(remerged.addedQaCount).toBe(0);
      expect(remerged.updatedAssumptionsCount).toBe(0);
      expect(remerged.addedVerificationCount).toBe(0);
      expect(remerged.updatedVerificationCount).toBe(0);
      expect(remerged.recordedSignOff).toBe(false);
    });

    it('formats merge summaries cleanly across all verification count permutations', () => {
      expect(
        formatReviewFeedbackMergeSummary(
          {
            addedQaCount: 0,
            updatedAssumptionsCount: 0,
            addedVerificationCount: 2,
            updatedVerificationCount: 0,
            recordedSignOff: false,
          },
          { reviewer: 'grace', verdict: 'comment' }
        )
      ).toBe('Merged 0 Q&A item(s), 0 assumption update(s), 2 added verification case(s) from grace.');

      expect(
        formatReviewFeedbackMergeSummary(
          {
            addedQaCount: 1,
            updatedAssumptionsCount: 0,
            addedVerificationCount: 0,
            updatedVerificationCount: 3,
            recordedSignOff: true,
          },
          { reviewer: '   ', verdict: undefined }
        )
      ).toBe(
        'Merged 1 Q&A item(s), 0 assumption update(s), 3 updated verification case(s), and recorded COMMENT sign-off from Reviewer.'
      );
    });
  });

  describe('auditAssumptionsWithAI', () => {
    it('generates offline heuristic assumptions in demo mode without network calls', async () => {
      const doc = makeReviewDoc({ assumptions: [] });
      const demoSettings: AISettings = { ...DEFAULT_AI_SETTINGS, provider: 'demo' };

      const assumptions = await auditAssumptionsWithAI({
        doc,
        settings: demoSettings,
        bridgeOnline: false,
      });

      expect(assumptions.length).toBeGreaterThan(0);
      expect(assumptions.every((a) => a.status === 'unverified' && a.statement.length > 0)).toBe(true);
      expect(assumptions.some((a) => a.statement.includes('Clear()'))).toBe(true);
    });

    it('throws a clear error when AI audit response is not a valid JSON array', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify({ choices: [{ message: { content: 'Not JSON at all' } }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        )
      );

      await expect(
        auditAssumptionsWithAI({
          doc: makeReviewDoc(),
          settings: {
            ...DEFAULT_AI_SETTINGS,
            provider: 'openai-compatible',
            apiKey: 'sk-test',
            useLocalBridge: false,
          },
          bridgeOnline: false,
        })
      ).rejects.toThrow(/did not return a valid JSON array/i);
    });
  });

  describe('src/lib/recallStore & .review.json recall round-trip', () => {
    function makeDocWithChecks(id = 'doc-recall-1'): ClarityDocument {
      return makeReviewDoc({
        id,
        concepts: [
          {
            id: 'c-pred',
            title: 'Client Prediction & Replay',
            category: 'Networking',
            difficulty: 'intermediate',
            tldr: 'Client predicts and replays moves on mismatch.',
            whyItMattersHere: 'Prevents rubber-banding during dashes.',
            relatedFiles: ['DashMovement.cpp'],
            blocks: [
              {
                type: 'mental-model',
                title: 'Tape Recorder Analogy',
                analogy: 'Client records inputs and replays if server disagrees.',
                explanation: 'Stores unacked moves in SavedMoves.',
                keyInsight: 'Every input field must be serialized and restored.',
              },
              {
                type: 'callout',
                variant: 'check',
                title: 'Why restore PendingDashDirection in PrepMoveFor?',
                body: 'What breaks if PrepMoveFor omits PendingDashDirection?',
                answer: 'Replayed dashes silently vanish after server correction.',
              },
              {
                type: 'callout',
                variant: 'tip',
                title: 'Bandwidth Tip',
                body: 'Gate optional fields behind a single bit.',
              },
            ],
          },
          {
            id: 'c-net',
            title: 'Bit-Packed Move Serialization',
            category: 'Networking',
            difficulty: 'deep-dive',
            tldr: 'Packs dash flag and direction efficiently.',
            whyItMattersHere: 'Keeps ServerMove bandwidth bounded.',
            relatedFiles: ['DashMoveData.h'],
            blocks: [
              {
                type: 'callout',
                variant: 'check',
                title: 'Wire Cost on Walking Frames',
                body: 'How many extra bits are sent when bWantsDash is false?',
                answer: 'Only 1 single flag bit.',
              },
            ],
          },
        ],
        traces: [
          {
            id: 'trace-dash',
            title: 'Dash Happy Path',
            badge: 'Happy Path',
            description: 'Traces a client-predicted dash.',
            steps: [
              {
                id: 'step-guard',
                title: 'Guard Zero Direction',
                phase: 'Input',
                fileId: 'file-move',
                startLine: 41,
                endLine: 43,
                narrative: 'Checks cooldown and normalizes direction.',
                whyThisMatters: 'Avoids burning cooldown on zero vector.',
                callStack: [],
                watches: [],
                checkPrompt: {
                  question: 'What happens if Dir is zero before normalization?',
                  expectedAnswer: 'It should bail out before setting bWantsDash.',
                },
              },
              {
                id: 'step-clear',
                title: 'Reset Pooled Move',
                phase: 'Cleanup',
                fileId: 'file-net',
                startLine: 13,
                endLine: 14,
                narrative: 'Resets pooled fields.',
                whyThisMatters: 'Prevents stale flags.',
                callStack: [],
                watches: [],
              },
            ],
          },
        ],
      });
    }

    it('generates content-stable keys across block reordering and isolates entries per document', () => {
      const storage = createMemoryStorage();
      vi.stubGlobal('localStorage', storage);

      // Reordering the same titled block from index 1 to index 4 yields the exact same key
      const keyBeforeReorder = buildRecallKey(
        'c-pred',
        'Why restore PendingDashDirection in PrepMoveFor?',
        1
      );
      const keyAfterReorder = buildRecallKey(
        'c-pred',
        '  Why restore PendingDashDirection in PrepMoveFor?  ',
        4
      );
      expect(keyBeforeReorder).toBe(keyAfterReorder);

      // Different scopes or empty-title fallbacks stay distinct
      expect(buildRecallKey('c-other', 'Why restore PendingDashDirection in PrepMoveFor?', 1)).not.toBe(
        keyBeforeReorder
      );
      expect(buildRecallKey('c-pred', '   ', 0)).toBe('c-pred:idx-0');
      expect(buildRecallKey('c-pred', '', 2)).toBe('c-pred:idx-2');

      // Doc-scoped persistence: doc-a and doc-b do not collide
      saveDocRecallEntry('doc-a', {
        id: keyBeforeReorder,
        label: 'Why restore PendingDashDirection in PrepMoveFor?',
        prediction: 'Replay loses dash direction.',
        selfGrade: 'got-it',
        updatedAt: '2026-03-10T00:00:00.000Z',
      });
      saveDocRecallEntry('doc-b', {
        id: keyBeforeReorder,
        label: 'Why restore PendingDashDirection in PrepMoveFor?',
        prediction: 'Needs another look.',
        selfGrade: 'review',
        updatedAt: '2026-03-10T00:01:00.000Z',
      });

      expect(storage.getItem(`${RECALL_STORAGE_PREFIX}doc-a`)).toBeTruthy();
      expect(loadDocRecallMap('doc-a')[keyBeforeReorder]?.selfGrade).toBe('got-it');
      expect(loadDocRecallMap('doc-b')[keyBeforeReorder]?.selfGrade).toBe('review');

      // Clearing doc-a leaves doc-b intact
      clearDocRecallMap('doc-a');
      expect(loadDocRecallMap('doc-a')).toEqual({});
      expect(loadDocRecallMap('doc-b')[keyBeforeReorder]?.selfGrade).toBe('review');
    });

    it('unifies concept check callouts and trace step checkPrompts in computeDocRecallSummary & exportRecallResults, and broadcasts updates', () => {
      const storage = createMemoryStorage();
      const target = new EventTarget();
      vi.stubGlobal('localStorage', storage);
      vi.stubGlobal('window', target);

      const listener = vi.fn();
      const unsubscribe = subscribeRecallChanges(listener);

      const doc = makeDocWithChecks('doc-unified-1');
      const conceptKey1 = buildRecallKey(
        'c-pred',
        'Why restore PendingDashDirection in PrepMoveFor?',
        1
      );
      const conceptKey2 = buildRecallKey('c-net', 'Wire Cost on Walking Frames', 0);
      const traceStepKey = buildTraceStepRecallKey('trace-dash', 'step-guard');

      // Initial summary before any answers
      const initial = computeDocRecallSummary(doc);
      expect(initial.total).toBe(3);
      expect(initial.gotIt).toBe(0);
      expect(initial.needsReview).toBe(0);
      expect(initial.unanswered).toBe(3);
      expect(initial.items.map((i) => ({ kind: i.kind, targetId: i.targetId }))).toEqual([
        { kind: 'concept', targetId: 'c-pred' },
        { kind: 'concept', targetId: 'c-net' },
        { kind: 'trace-step', targetId: 'step-guard' },
      ]);
      expect(initial.items[2]).toMatchObject({
        id: traceStepKey,
        traceId: 'trace-dash',
        stepIndex: 0,
      });

      // Save 1 got-it, 1 review, and 1 ungraded prediction-only entry
      saveDocRecallEntry(doc.id, {
        id: conceptKey1,
        label: 'Why restore PendingDashDirection in PrepMoveFor?',
        prediction: 'Client replay loses the dash.',
        selfGrade: 'got-it',
        updatedAt: '2026-03-10T01:00:00.000Z',
      });
      saveDocRecallEntry(doc.id, {
        id: traceStepKey,
        label: 'Guard Zero Direction',
        prediction: 'Normalizes to NaN?',
        selfGrade: 'review',
        updatedAt: '2026-03-10T01:05:00.000Z',
      });
      saveDocRecallEntry(doc.id, {
        id: conceptKey2,
        label: 'Wire Cost on Walking Frames',
        prediction: 'Draft thought not graded yet',
        selfGrade: 'none',
        updatedAt: '2026-03-10T01:06:00.000Z',
      });

      expect(listener).toHaveBeenCalledTimes(3);

      const updated = computeDocRecallSummary(doc);
      expect(updated.total).toBe(3);
      expect(updated.gotIt).toBe(1);
      expect(updated.needsReview).toBe(1);
      expect(updated.unanswered).toBe(1);

      // Only graded entries ('got-it' | 'review') are exported
      const exported = exportRecallResults(doc);
      expect(exported).toHaveLength(2);
      expect(exported).toEqual([
        {
          id: conceptKey1,
          label: 'Why restore PendingDashDirection in PrepMoveFor?',
          selfGrade: 'got-it',
          prediction: 'Client replay loses the dash.',
          updatedAt: '2026-03-10T01:00:00.000Z',
        },
        {
          id: traceStepKey,
          label: 'Guard Zero Direction',
          selfGrade: 'review',
          prediction: 'Normalizes to NaN?',
          updatedAt: '2026-03-10T01:05:00.000Z',
        },
      ]);

      unsubscribe();
      clearDocRecallMap(doc.id);
      expect(listener).toHaveBeenCalledTimes(3); // no calls after unsubscribe
    });

    it('round-trips recallResults in createReviewFeedbackPatch and mergeReviewFeedbackPatch idempotently', () => {
      const storage = createMemoryStorage();
      vi.stubGlobal('localStorage', storage);

      const doc = makeDocWithChecks('doc-roundtrip-recall');
      const conceptKey = buildRecallKey(
        'c-pred',
        'Why restore PendingDashDirection in PrepMoveFor?',
        1
      );
      const traceStepKey = buildTraceStepRecallKey('trace-dash', 'step-guard');

      // Reviewer completes recall checks in their browser
      saveDocRecallEntry(doc.id, {
        id: conceptKey,
        label: 'Why restore PendingDashDirection in PrepMoveFor?',
        prediction: 'Dash vanishes on replay.',
        selfGrade: 'got-it',
        updatedAt: '2026-03-11T09:00:00.000Z',
      });
      saveDocRecallEntry(doc.id, {
        id: traceStepKey,
        label: 'Guard Zero Direction',
        prediction: 'Need to re-read zero vector handling.',
        selfGrade: 'review',
        updatedAt: '2026-03-11T09:05:00.000Z',
      });

      // Reviewer exports .review.json patch (auto-populates recallResults from recallStore)
      const patch = createReviewFeedbackPatch({
        document: doc,
        reviewer: 'mia',
        verdict: 'comment',
        reviewerNotes: 'Flagged one step for re-check.',
        createdAt: '2026-03-11T09:10:00.000Z',
      });

      expect(patch.recallResults).toHaveLength(2);
      expect(patch.recallResults?.map((r) => [r.id, r.selfGrade])).toEqual([
        [conceptKey, 'got-it'],
        [traceStepKey, 'review'],
      ]);

      // Simulate author's fresh local browser with empty recall storage
      storage.clear();
      expect(loadDocRecallMap(doc.id)).toEqual({});

      const merged = mergeReviewFeedbackPatch(doc, patch);
      expect(merged.importedRecallCount).toBe(2);
      expect(merged.recallVerifiedCount).toBe(1);
      expect(merged.recallNeedsReviewCount).toBe(1);
      expect(merged.summary).toContain('2 recall check(s) (1 verified, 1 needs review)');

      // Author's local recall store now contains the imported reviewer comprehension results
      const authorSummary = computeDocRecallSummary(doc);
      expect(authorSummary.gotIt).toBe(1);
      expect(authorSummary.needsReview).toBe(1);
      expect(authorSummary.unanswered).toBe(1);

      // Re-merging the exact same patch is idempotent
      const remerged = mergeReviewFeedbackPatch(merged.document, patch);
      expect(remerged.importedRecallCount).toBe(0);
      expect(remerged.recordedSignOff).toBe(false);
    });

    it('detectDroppedReviewFeedbackPatch preserves normalized recallResults and round-trips through mergeReviewFeedbackPatch', () => {
      const storage = createMemoryStorage();
      vi.stubGlobal('localStorage', storage);

      const doc = makeDocWithChecks('doc-dropped-recall');
      const conceptKey = buildRecallKey(
        'c-pred',
        'Why restore PendingDashDirection in PrepMoveFor?',
        1
      );
      const traceStepKey = buildTraceStepRecallKey('trace-dash', 'step-guard');

      // 1. Standard .review.json payload with mixed valid, duplicate, and invalid recallResults entries
      const rawDroppedPayload = {
        schemaVersion: '1.0',
        kind: 'review-feedback',
        documentId: doc.id,
        changelistId: doc.vcs.changelistId,
        reviewer: 'nina',
        createdAt: '2026-03-12T10:00:00.000Z',
        verdict: 'comment',
        reviewerNotes: 'Completed active recall checks.',
        checkedFileIds: ['file-move'],
        checkedConceptIds: ['c-pred'],
        qa: [],
        recallResults: [
          {
            id: `  ${conceptKey}  `,
            label: '  Why restore PendingDashDirection in PrepMoveFor?  ',
            selfGrade: 'got-it',
            prediction: '  Replayed dashes vanish without restore.  ',
            updatedAt: '2026-03-12T09:55:00.000Z',
          },
          {
            id: conceptKey,
            selfGrade: 'review',
            prediction: 'Duplicate id should be ignored',
          },
          {
            id: traceStepKey,
            label: 'Guard Zero Direction',
            selfGrade: 'review',
            prediction: '  ',
            updatedAt: '2026-03-12T09:58:00.000Z',
          },
          {
            id: 'invalid-grade-entry',
            selfGrade: 'none',
          },
          {
            id: '   ',
            selfGrade: 'got-it',
          },
        ],
      };

      const detected = detectDroppedReviewFeedbackPatch('CL48219.review.json', rawDroppedPayload);
      expect(detected.kind).toBe('patch');
      if (detected.kind !== 'patch') throw new Error('Expected patch detection');

      expect(detected.patch.recallResults).toEqual([
        {
          id: conceptKey,
          label: 'Why restore PendingDashDirection in PrepMoveFor?',
          selfGrade: 'got-it',
          prediction: 'Replayed dashes vanish without restore.',
          updatedAt: '2026-03-12T09:55:00.000Z',
        },
        {
          id: traceStepKey,
          label: 'Guard Zero Direction',
          selfGrade: 'review',
          updatedAt: '2026-03-12T09:58:00.000Z',
        },
      ]);

      // Round-trip via parseDroppedWorkspaceFile + mergeReviewFeedbackPatch
      const parsedFile = parseDroppedWorkspaceFile(
        'CL48219.review.json',
        JSON.stringify(rawDroppedPayload)
      );
      expect(parsedFile.kind).toBe('review-patch');
      if (parsedFile.kind !== 'review-patch') throw new Error('Expected review-patch outcome');

      const merged = mergeReviewFeedbackPatch(doc, parsedFile.patch);
      expect(merged.importedRecallCount).toBe(2);
      expect(merged.recallVerifiedCount).toBe(1);
      expect(merged.recallNeedsReviewCount).toBe(1);

      const summary = computeDocRecallSummary(doc);
      expect(summary.gotIt).toBe(1);
      expect(summary.needsReview).toBe(1);
      expect(summary.unanswered).toBe(1);
      expect(loadDocRecallMap(doc.id)[conceptKey]?.prediction).toBe(
        'Replayed dashes vanish without restore.'
      );

      // 2. Recall-only patch without explicit kind or qa is still recognized
      const recallOnly = detectDroppedReviewFeedbackPatch('feedback.json', {
        reviewer: 'omar',
        recallResults: [{ id: traceStepKey, selfGrade: 'got-it' }],
      });
      expect(recallOnly.kind).toBe('patch');
      if (recallOnly.kind === 'patch') {
        expect(recallOnly.patch.recallResults).toEqual([
          { id: traceStepKey, selfGrade: 'got-it' },
        ]);
      }

      // 3. Empty/invalid recallResults array is omitted on normalizedPatch
      const emptyRecall = detectDroppedReviewFeedbackPatch('empty.review.json', {
        kind: 'review-feedback',
        qa: [],
        recallResults: [{ id: '', selfGrade: 'invalid' }],
      });
      expect(emptyRecall.kind).toBe('patch');
      if (emptyRecall.kind === 'patch') {
        expect('recallResults' in emptyRecall.patch).toBe(false);
      }
    });
  });
});
