import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyAutoDraft, autoDraftBundle } from '@shared/autoDraft';
import { parseUnifiedDiff } from '@shared/diffParser';
import type { AISettings, ClarityDocument } from '@shared/schema';
import { validateClarityDocument } from '@shared/validate';
import { DEFAULT_AI_SETTINGS } from '@/lib/aiClient';
import { buildDeterministicTraces, generateTracesFromCL } from '@/lib/traceGenerator';

const MULTI_FILE_DIFF = `diff --git a/src/interfaces/syncTypes.h b/src/interfaces/syncTypes.h
index 1111111..2222222 100644
--- a/src/interfaces/syncTypes.h
+++ b/src/interfaces/syncTypes.h
@@ -10,4 +10,7 @@ struct FSyncPacket {
   uint32 SequenceId = 0;
+  bool bWantsDash = false;
+  float DashSpeed = 1200.f;
+  bool NetSerialize(FArchive& Ar);
 };
diff --git a/src/movement/DashController.cpp b/src/movement/DashController.cpp
index 3333333..4444444 100644
--- a/src/movement/DashController.cpp
+++ b/src/movement/DashController.cpp
@@ -19,6 +19,14 @@
 void UDashController::RequestDash(const FVector& InputDir) {
   const float Speed = BaseSpeed;
+  if (!bCanDash || InputDir.IsNearlyZero()) {
+    return;
+  }
+  auto* MoveComp = static_cast<UDashMovement*>(OwnerComp);
+  bWantsDash = true;
+  DashSpeed = 1200.f;
+  NetSerialize(PendingArchive);
   ApplyVelocity(Speed);
 }
diff --git a/src/movement/DashSync.ts b/src/movement/DashSync.ts
index 5555555..6666666 100644
--- a/src/movement/DashSync.ts
+++ b/src/movement/DashSync.ts
@@ -1,4 +1,11 @@
 export async function syncDashState(payload: string) {
+  const isValid = payload.length > 0;
+  if (!isValid) {
+    return false;
+  }
+  const res = await fetch('/api/dash-sync', { method: 'POST', body: payload });
+  container.innerHTML = payload;
+  return res.ok;
 }
diff --git a/tests/dashController.test.ts b/tests/dashController.test.ts
index 7777777..8888888 100644
--- a/tests/dashController.test.ts
+++ b/tests/dashController.test.ts
@@ -1,3 +1,8 @@
 describe('DashController', () => {
+  it('rejects zero-length input', () => {
+    const rejected = runDash(0);
+    expect(rejected).toBe(false);
+  });
 });
`;

const MINIMAL_SINGLE_FILE_DIFF = `diff --git a/src/math/clamp.ts b/src/math/clamp.ts
index 1111111..2222222 100644
--- a/src/math/clamp.ts
+++ b/src/math/clamp.ts
@@ -1,3 +1,5 @@
 export function clampPositive(value: number): number {
+  const clamped = value < 0 ? 0 : value;
+  return clamped;
 }
`;

describe('src/lib/traceGenerator', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('buildDeterministicTraces on parsed diffs', () => {
    it('generates Happy Path and Edge Case traces across multi-file diffs with inferred symbols, call stacks, watches, and valid schema', () => {
      const parsed = parseUnifiedDiff(MULTI_FILE_DIFF, {
        vcsType: 'git',
        changelistId: 'PR #77',
        title: 'Dash Movement & Network Sync',
        author: 'alice',
      });
      // Add a concept to verify linkedConceptIds matching
      parsed.concepts = [
        {
          id: 'concept-dash',
          title: 'DashController State Machine',
          category: 'Movement',
          difficulty: 'intermediate',
          tldr: 'Controls dash entry and net sync.',
          whyItMattersHere: 'Prevents invalid dashes.',
          relatedFiles: ['DashController.cpp'],
          blocks: [],
        },
      ];

      const traces = buildDeterministicTraces(parsed);
      expect(traces).toHaveLength(2);

      const [happy, edge] = traces;
      expect(happy.badge).toBe('Happy Path');
      expect(edge.badge).toBe('Edge Case');
      expect(happy.steps.length).toBeGreaterThanOrEqual(2);
      expect(edge.steps.length).toBeGreaterThanOrEqual(2);

      // Happy path spreads across distinct files and prioritizes core files first
      const happyFileIds = happy.steps.map((s) => s.fileId);
      expect(new Set(happyFileIds).size).toBeGreaterThanOrEqual(3);
      expect(happy.steps[0].fileId).toContain('dashcontroller');

      // Symbol inference finds C++ class::method and TS function names in call stacks
      const allFrameFns = traces.flatMap((t) => t.steps.flatMap((s) => s.callStack.map((f) => f.fn)));
      expect(allFrameFns.some((fn) => fn.includes('UDashController::RequestDash()'))).toBe(true);
      expect(allFrameFns.some((fn) => fn.includes('syncDashState()'))).toBe(true);

      // Call stacks grow in depth across steps (capped at 3 frames)
      expect(happy.steps[0].callStack).toHaveLength(1);
      expect(happy.steps[1].callStack).toHaveLength(2);
      expect(happy.steps[2].callStack).toHaveLength(3);

      // Watches infer assignments/conditions from diff hunks with happy vs edge semantics
      const happyWatches = happy.steps.flatMap((s) => s.watches);
      expect(happyWatches.some((w) => w.name === 'bWantsDash' || w.name === 'bCanDash' || w.name === 'isValid')).toBe(true);
      const edgeWatches = edge.steps.flatMap((s) => s.watches);
      expect(edgeWatches.length).toBeGreaterThan(0);

      // Linked concepts attach to steps touching DashController.cpp
      const dashStep = happy.steps.find((s) => s.fileId.includes('dashcontroller'));
      expect(dashStep?.linkedConceptIds).toContain('concept-dash');

      // Interactive cross-linked branches between Happy Path and Edge Case
      const happyBranch = happy.steps.flatMap((s) => s.branches ?? [])[0];
      expect(happyBranch).toBeDefined();
      expect(happyBranch?.targetTraceId).toBe(edge.id);
      expect(happyBranch?.targetStepId).toBe(edge.steps[0].id);

      const edgeReturnBranch = edge.steps[edge.steps.length - 1].branches?.[0];
      expect(edgeReturnBranch?.targetTraceId).toBe(happy.id);

      // Resulting document passes full schema validation with 0 errors
      const docWithTraces: ClarityDocument = { ...parsed, traces };
      const validation = validateClarityDocument(docWithTraces);
      expect(validation.errors).toEqual([]);
      expect(validation.valid).toBe(true);
    });

    it('handles empty files and removal-only diffs by returning an empty trace array', () => {
      const emptyDoc = parseUnifiedDiff('');
      expect(emptyDoc.files).toEqual([]);
      expect(buildDeterministicTraces(emptyDoc)).toEqual([]);

      const removedOnlyDoc: ClarityDocument = {
        ...parseUnifiedDiff(MINIMAL_SINGLE_FILE_DIFF),
        files: [
          {
            id: 'file-deleted',
            path: 'src/legacy.ts',
            language: 'typescript',
            status: 'deleted',
            additions: 0,
            deletions: 2,
            lines: [
              { lineNumber: 1, oldLineNumber: 1, text: 'export const oldA = 1;', change: 'removed' },
              { lineNumber: 2, oldLineNumber: 2, text: 'export const oldB = 2;', change: 'removed' },
            ],
          },
        ],
      };
      expect(buildDeterministicTraces(removedOnlyDoc)).toEqual([]);
    });

    it('synthesizes fallback watches and annotations for minimal context-only or comment-only hunks', () => {
      const base = parseUnifiedDiff(MINIMAL_SINGLE_FILE_DIFF);
      const contextOnlyDoc: ClarityDocument = {
        ...base,
        files: [
          {
            id: 'file-ctx',
            path: 'src/noop.ts',
            language: 'typescript',
            category: 'core',
            status: 'modified',
            additions: 0,
            deletions: 0,
            lines: [
              { lineNumber: 1, text: '// documentation comment only', change: 'context' },
              { lineNumber: 2, text: 'export const VERSION_TAG = "1.0";', change: 'context' },
            ],
          },
        ],
      };

      const traces = buildDeterministicTraces(contextOnlyDoc);
      expect(traces).toHaveLength(2);
      expect(traces[0].steps).toHaveLength(1);
      expect(traces[0].steps[0].watches.length).toBeGreaterThan(0);
      expect(traces[0].steps[0].inlineAnnotations?.length).toBeGreaterThan(0);

      // Pure comments-only context hunk triggers executionState + activeRange fallback watches & fallback annotation
      const commentsOnlyDoc: ClarityDocument = {
        ...contextOnlyDoc,
        files: [
          {
            ...contextOnlyDoc.files[0],
            lines: [
              { lineNumber: 5, text: '// header comment', change: 'context' },
              { lineNumber: 6, text: '// another comment', change: 'context' },
            ],
          },
        ],
      };
      const commentTraces = buildDeterministicTraces(commentsOnlyDoc);
      expect(commentTraces[0].steps[0].watches.map((w) => w.name)).toEqual([
        'executionState',
        'activeRange',
      ]);
      expect(commentTraces[0].steps[0].watches[0].value).toBe('READY');
      expect(commentTraces[1].steps[0].watches[0].value).toBe('FALLBACK_GUARD');
      expect(commentTraces[0].steps[0].inlineAnnotations?.[0].label).toContain('executes');
      expect(commentTraces[1].steps[0].inlineAnnotations?.[0].label).toContain('edge path enters');
    });
  });

  describe('generateTracesFromCL', () => {
    it('returns empty array on empty files and deterministic traces in demo mode', async () => {
      const demoSettings: AISettings = { ...DEFAULT_AI_SETTINGS, provider: 'demo' };
      const emptyDoc = parseUnifiedDiff('');
      expect(
        await generateTracesFromCL({ doc: emptyDoc, settings: demoSettings, bridgeOnline: false })
      ).toEqual([]);

      const parsed = parseUnifiedDiff(MINIMAL_SINGLE_FILE_DIFF);
      const traces = await generateTracesFromCL({
        doc: parsed,
        settings: demoSettings,
        bridgeOnline: false,
      });
      expect(traces).toHaveLength(2);
      expect(validateClarityDocument({ ...parsed, traces }).valid).toBe(true);
    });

    it('sanitizes wrapped { traces } AI payloads and throws a descriptive error on unusable output', async () => {
      const doc = parseUnifiedDiff(MINIMAL_SINGLE_FILE_DIFF);
      const settings: AISettings = {
        ...DEFAULT_AI_SETTINGS,
        provider: 'openai-compatible',
        apiKey: 'sk-test',
        useLocalBridge: false,
      };

      const wrappedPayload = JSON.stringify({
        traces: [
          {
            id: 'ai-trace-1',
            title: 'Clamp Path',
            badge: 'Happy Path',
            description: 'Walks clampPositive.',
            steps: [
              {
                fileId: 'clamp.ts',
                startLine: 1,
                endLine: 3,
                callStack: [], // should synthesize fallback frame
                watches: [{ name: 'clamped', value: 0, scope: 'invalid-scope' }],
                linkedConceptIds: ['nonexistent-concept'],
              },
            ],
          },
        ],
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify({ choices: [{ message: { content: wrappedPayload } }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        )
      );

      const sanitized = await generateTracesFromCL({ doc, settings, bridgeOnline: false });
      expect(sanitized).toHaveLength(1);
      expect(sanitized[0].steps[0].callStack).toHaveLength(1);
      expect(sanitized[0].steps[0].watches[0]).toMatchObject({
        name: 'clamped',
        value: '0',
        scope: undefined,
      });
      expect(sanitized[0].steps[0].linkedConceptIds).toBeUndefined();
      expect(validateClarityDocument({ ...doc, traces: sanitized }).valid).toBe(true);

      // Unusable AI response throws clear error
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify({ choices: [{ message: { content: '{"traces": []}' } }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        )
      );

      await expect(
        generateTracesFromCL({ doc, settings, bridgeOnline: false })
      ).rejects.toThrow(/did not match this changelist/i);
    });
  });
});

describe('shared/autoDraft — applyAutoDraft & autoDraftBundle', () => {
  it('populates changeMap, assumptions, decisions, verification, conceptProposals, traces, and presentation with zero validation errors', () => {
    const parsed = parseUnifiedDiff(MULTI_FILE_DIFF, {
      vcsType: 'git',
      changelistId: 'PR #88',
      title: 'Dash Movement & Network Sync',
      author: 'alice',
    });

    // Clear auto-seeded category & conceptProposals to exercise full auto-draft pipeline
    const scaffold: ClarityDocument = {
      ...parsed,
      files: parsed.files.map(({ category: _c, ...rest }) => rest),
      conceptProposals: [],
    };

    const fixedNow = '2026-04-01T12:00:00.000Z';
    const { doc, summary } = applyAutoDraft(scaffold, { now: fixedNow });

    expect(doc.updatedAt).toBe(fixedNow);
    expect(summary.categorizedFiles).toBe(4);
    expect(summary.changeMapAdded).toBe(true);
    expect(summary.assumptionsAdded).toBe(4); // static_cast (lifetime), NetSerialize (networking), async/await (threading), innerHTML (security)
    expect(summary.decisionsAdded).toBe(1);
    expect(summary.verificationAdded).toBe(true);
    expect(summary.conceptProposalsAdded).toBeGreaterThan(0);
    expect(summary.tracesDrafted).toBe(true);
    expect(summary.presentationAdded).toBe(true);
    expect(summary.sectionsPopulated).toEqual([
      'changeMap',
      'assumptions',
      'decisions',
      'verification',
      'conceptProposals',
      'traces',
      'presentation',
    ]);

    // ChangeMap boundaries wire interfaces -> core and core -> tests
    expect(doc.changeMap?.blastRadius).toBe('medium');
    expect(doc.changeMap?.boundaries.map((b) => b.id)).toEqual([
      'bnd-auto-wiring-core',
      'bnd-auto-core-tests',
    ]);

    // Static-check assumptions cover all 4 heuristic categories with valid anchors
    expect(doc.assumptions?.map((a) => a.category)).toEqual([
      'lifetime',
      'networking',
      'threading',
      'security',
    ]);
    for (const asm of doc.assumptions ?? []) {
      expect(asm.status).toBe('unverified');
      expect(asm.anchor?.fileId).toBeTruthy();
      expect(asm.anchor?.startLine).toBeGreaterThanOrEqual(1);
    }

    // Decision chooses interface/core boundary separation when both categories exist
    expect(doc.decisions?.[0].id).toBe('dec-auto-boundary');

    // Verification includes both automated test case and manual walkthrough
    expect(doc.verification?.cases.map((c) => c.id)).toEqual([
      'ver-auto-tests',
      'ver-auto-walkthrough',
    ]);

    // Concept proposals are all pending and extract symbols from changed lines
    expect(doc.conceptProposals.every((p) => p.status === 'pending')).toBe(true);
    expect(doc.conceptProposals.some((p) => p.touchedSymbols.length > 0)).toBe(true);

    // Replaces default trace-imported-overview with trace-auto-draft
    expect(doc.traces).toHaveLength(1);
    expect(doc.traces[0].id).toBe('trace-auto-draft');
    expect(doc.traces[0].steps.length).toBeGreaterThan(0);

    // Presentation includes overview, change-map, trace-step slides, and qa
    expect(doc.presentation?.map((s) => s.kind)).toContain('overview');
    expect(doc.presentation?.map((s) => s.kind)).toContain('change-map');
    expect(doc.presentation?.map((s) => s.kind)).toContain('trace-step');
    expect(doc.presentation?.map((s) => s.kind)).toContain('qa');

    // Must pass validateClarityDocument with 0 errors and 0 warnings
    const validation = validateClarityDocument(doc);
    expect(validation.errors).toEqual([]);
    expect(validation.warnings).toEqual([]);
    expect(validation.valid).toBe(true);
  });

  it('is strictly idempotent when applied multiple times with the same timestamp', () => {
    const parsed = parseUnifiedDiff(MULTI_FILE_DIFF, {
      vcsType: 'git',
      changelistId: 'PR #89',
      title: 'Idempotent Draft',
      author: 'alice',
    });
    const scaffold: ClarityDocument = { ...parsed, conceptProposals: [] };
    const fixedNow = '2026-04-02T00:00:00.000Z';

    const first = applyAutoDraft(scaffold, { now: fixedNow });
    const second = applyAutoDraft(first.doc, { now: fixedNow });

    expect(second.doc).toEqual(first.doc);
    expect(second.summary).toEqual({
      categorizedFiles: 0,
      changeMapAdded: false,
      assumptionsAdded: 0,
      decisionsAdded: 0,
      verificationAdded: false,
      conceptProposalsAdded: 0,
      tracesDrafted: false,
      presentationAdded: false,
      sectionsPopulated: [],
    });

    // autoDraftBundle convenience wrapper returns identical document
    expect(autoDraftBundle(first.doc, { now: fixedNow })).toEqual(first.doc);
  });

  it('never overwrites existing authored changeMap, assumptions, decisions, verification, concepts/proposals, traces, or presentation', () => {
    const parsed = parseUnifiedDiff(MINIMAL_SINGLE_FILE_DIFF, {
      vcsType: 'git',
      changelistId: 'PR #90',
      title: 'Authored Document',
      author: 'alice',
    });

    const authored: ClarityDocument = {
      ...parsed,
      changeMap: {
        summary: 'Custom authored change map',
        blastRadius: 'low',
        subsystems: ['custom-math'],
        boundaries: [],
      },
      assumptions: [
        {
          id: 'asm-authored',
          statement: 'Authored invariant',
          category: 'state',
          severity: 'low',
          ifViolated: 'Minor drift',
          guardOrMitigation: 'Already checked',
          status: 'verified',
        },
      ],
      decisions: [
        {
          id: 'dec-authored',
          title: 'Custom Decision',
          context: 'Authored context',
          chosenApproach: 'Authored approach',
          rationale: 'Authored rationale',
          alternatives: [],
        },
      ],
      verification: {
        summary: 'Custom verification summary',
        cases: [
          {
            id: 'ver-authored',
            name: 'Authored test',
            kind: 'automated',
            status: 'pass',
            result: 'Green',
          },
        ],
      },
      conceptProposals: [
        {
          id: 'prop-authored',
          title: 'Authored Proposal',
          category: 'Math',
          difficulty: 'foundational',
          relevance: 'Authored relevance',
          touchedSymbols: ['clampPositive'],
          status: 'approved',
        },
      ],
      traces: [
        {
          id: 'trace-custom-authored',
          title: 'Hand-Crafted Trace',
          badge: 'Custom',
          description: 'Authored walkthrough.',
          steps: [
            {
              id: 'step-custom-1',
              title: 'Authored Step',
              phase: 'Entry',
              fileId: parsed.files[0].id,
              startLine: 1,
              endLine: 3,
              narrative: 'Authored narrative.',
              whyThisMatters: 'Authored impact.',
              callStack: [
                {
                  fn: 'clampPositive',
                  fileId: parsed.files[0].id,
                  fileName: 'clamp.ts',
                  line: 2,
                },
              ],
              watches: [],
            },
          ],
        },
      ],
      presentation: [
        {
          id: 'slide-custom',
          kind: 'overview',
          title: 'Custom Deck Cover',
          enabled: true,
        },
      ],
    };

    const { doc, summary } = applyAutoDraft(authored, { now: '2026-04-03T00:00:00.000Z' });

    expect(summary.sectionsPopulated).toEqual([]);
    expect(doc.changeMap).toEqual(authored.changeMap);
    expect(doc.assumptions).toEqual(authored.assumptions);
    expect(doc.decisions).toEqual(authored.decisions);
    expect(doc.verification).toEqual(authored.verification);
    expect(doc.conceptProposals).toEqual(authored.conceptProposals);
    expect(doc.traces).toEqual(authored.traces);
    expect(doc.presentation).toEqual(authored.presentation);
    expect(validateClarityDocument(doc).valid).toBe(true);
  });

  it('produces schema-valid documents on single-file minimal diffs (localized scope decision + fallback boundary)', () => {
    const parsed = parseUnifiedDiff(MINIMAL_SINGLE_FILE_DIFF, {
      vcsType: 'git',
      changelistId: 'PR #91',
      title: 'Clamp Positive Helper',
      author: 'bob',
    });
    const scaffold: ClarityDocument = { ...parsed, conceptProposals: [] };

    const { doc } = applyAutoDraft(scaffold, { now: '2026-04-04T00:00:00.000Z' });

    expect(doc.changeMap?.blastRadius).toBe('low');
    expect(doc.changeMap?.boundaries[0]?.id).toBe('bnd-auto-primary');
    expect(doc.decisions?.[0]?.id).toBe('dec-auto-scope');
    expect(doc.verification?.cases.map((c) => c.id)).toEqual(['ver-auto-walkthrough']);
    expect(doc.conceptProposals).toHaveLength(1);

    const validation = validateClarityDocument(doc);
    expect(validation.errors).toEqual([]);
    expect(validation.warnings).toEqual([]);
    expect(validation.valid).toBe(true);
  });
});
