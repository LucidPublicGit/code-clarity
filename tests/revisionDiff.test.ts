import { describe, expect, it } from 'vitest';
import {
  applyRevisionDiff,
  createReviewFeedbackPatch,
  mergeReviewFeedbackPatch,
} from '../shared/revisionDiff';
import type { ClarityDocument, CodeLine, QAItem } from '../shared/schema';

function makeLines(texts: string[], startLine = 1): CodeLine[] {
  return texts.map((text, idx) => ({
    lineNumber: startLine + idx,
    text,
    change: 'context',
  }));
}

function makeBaseDoc(): ClarityDocument {
  const file1Lines: CodeLine[] = [
    { lineNumber: 1, text: 'import { State } from "./state";', change: 'context' },
    { lineNumber: 2, text: '', change: 'context' },
    { lineNumber: 3, text: 'export function reconcile(state: State) {', change: 'context' },
    { lineNumber: 4, text: '  const delta = state.target - state.current;', change: 'added' },
    { lineNumber: 5, text: '  state.current += delta;', change: 'added' },
    { lineNumber: 6, text: '  return state.current;', change: 'context' },
    { lineNumber: 7, text: '}', change: 'context' },
  ];

  const file2Lines = makeLines([
    'import { reconcile } from "./reconcile";',
    'export function tick(state: any) {',
    '  return reconcile(state);',
    '}',
  ]);

  return {
    schemaVersion: '1.0',
    id: 'doc-1',
    title: 'Reconciliation Update',
    summary: 'Updates state reconciliation.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'git',
      changelistId: 'cl-100',
      stats: { filesChanged: 2, additions: 2, deletions: 0 },
    },
    files: [
      {
        id: 'file-1',
        path: 'src/reconcile.ts',
        language: 'typescript',
        status: 'modified',
        additions: 2,
        deletions: 0,
        lines: file1Lines,
      },
      {
        id: 'file-2',
        path: 'src/tick.ts',
        language: 'typescript',
        status: 'modified',
        additions: 0,
        deletions: 0,
        lines: file2Lines,
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [
      {
        id: 'trace-1',
        title: 'Reconcile Flow',
        badge: 'Core',
        description: 'Walks through reconcile()',
        steps: [
          {
            id: 'step-1',
            title: 'Compute and apply delta',
            phase: 'Reconcile',
            fileId: 'file-1',
            startLine: 4,
            endLine: 6,
            narrative: 'Computes delta and updates state.current.',
            whyThisMatters: 'Prevents drift.',
            callStack: [
              { fn: 'tick', fileId: 'file-2', fileName: 'src/tick.ts', line: 3 },
              { fn: 'reconcile', fileId: 'file-1', fileName: 'src/reconcile.ts', line: 5 },
            ],
            watches: [],
            inlineAnnotations: [
              { line: 4, label: 'compute delta', tone: 'info' },
              { line: 5, label: 'mutates current', tone: 'mutated' },
            ],
          },
          {
            id: 'step-2',
            title: 'Entry from tick',
            phase: 'Entry',
            fileId: 'file-2',
            startLine: 2,
            endLine: 4,
            narrative: 'Calls reconcile.',
            whyThisMatters: 'Tick entry point.',
            callStack: [
              { fn: 'tick', fileId: 'file-2', fileName: 'src/tick.ts', line: 3 },
            ],
            watches: [],
          },
        ],
      },
    ],
    qa: [
      {
        id: 'qa-1',
        question: 'Can delta overflow?',
        askedBy: 'bob',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['math'],
        anchor: {
          fileId: 'file-1',
          filePath: 'src/reconcile.ts',
          startLine: 4,
          endLine: 5,
          label: 'reconcile delta',
        },
        createdAt: '2026-01-01T01:00:00.000Z',
      },
      {
        id: 'qa-2',
        question: 'Is tick called on main thread?',
        askedBy: 'bob',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['threading'],
        anchor: {
          filePath: 'src/tick.ts',
          startLine: 3,
          label: 'tick call',
        },
        createdAt: '2026-01-01T01:05:00.000Z',
      },
    ],
    assumptions: [
      {
        id: 'asm-1',
        statement: 'state.current is finite',
        category: 'state',
        severity: 'medium',
        ifViolated: 'NaN propagates',
        guardOrMitigation: 'Validated upstream',
        status: 'unverified',
        anchor: {
          fileId: 'file-1',
          filePath: 'src/reconcile.ts',
          startLine: 5,
          endLine: 6,
          label: 'state mutation',
        },
      },
      {
        id: 'asm-2',
        statement: 'tick runs once per frame',
        category: 'threading',
        severity: 'low',
        ifViolated: 'Double reconcile',
        guardOrMitigation: 'Frame loop guard',
        status: 'verified',
        anchor: {
          fileId: 'file-2',
          filePath: 'src/tick.ts',
          startLine: 2,
          endLine: 4,
          label: 'tick function',
        },
      },
    ],
  };
}

describe('applyRevisionDiff line remapping', () => {
  it('shifts startLine/endLine, inlineAnnotations, callStack, and qa/assumption anchors when lines are inserted above without flagging needsRecheck', () => {
    const baseDoc = makeBaseDoc();

    const updatedDoc: ClarityDocument = {
      ...baseDoc,
      files: [
        {
          ...baseDoc.files[0],
          id: 'new-file-1-id',
          additions: 5,
          lines: [
            { lineNumber: 1, text: '// Header comment 1', change: 'added' },
            { lineNumber: 2, text: '// Header comment 2', change: 'added' },
            { lineNumber: 3, text: '// Header comment 3', change: 'added' },
            { lineNumber: 4, text: 'import { State } from "./state";', change: 'context' },
            { lineNumber: 5, text: '', change: 'context' },
            { lineNumber: 6, text: 'export function reconcile(state: State) {', change: 'context' },
            { lineNumber: 7, text: '  const delta = state.target - state.current;', change: 'added' },
            { lineNumber: 8, text: '  state.current += delta;', change: 'added' },
            { lineNumber: 9, text: '  return state.current;', change: 'context' },
            { lineNumber: 10, text: '}', change: 'context' },
          ],
        },
        {
          ...baseDoc.files[1],
          id: 'new-file-2-id',
          additions: 1,
          lines: [
            { lineNumber: 1, text: '// tick header', change: 'added' },
            { lineNumber: 2, text: 'import { reconcile } from "./reconcile";', change: 'context' },
            { lineNumber: 3, text: 'export function tick(state: any) {', change: 'context' },
            { lineNumber: 4, text: '  return reconcile(state);', change: 'context' },
            { lineNumber: 5, text: '}', change: 'context' },
          ],
        },
      ],
    };

    const merged = applyRevisionDiff(baseDoc, updatedDoc);

    const step1 = merged.traces[0].steps[0];
    expect(step1.startLine).toBe(7);
    expect(step1.endLine).toBe(9);
    expect(step1.needsRecheck).toBeUndefined();
    expect(step1.recheckReason).toBeUndefined();
    expect(step1.inlineAnnotations).toEqual([
      { line: 7, label: 'compute delta', tone: 'info' },
      { line: 8, label: 'mutates current', tone: 'mutated' },
    ]);
    expect(step1.callStack).toEqual([
      { fn: 'tick', fileId: 'file-2', fileName: 'src/tick.ts', line: 4 },
      { fn: 'reconcile', fileId: 'file-1', fileName: 'src/reconcile.ts', line: 8 },
    ]);

    const qa1 = merged.qa[0];
    expect(qa1.anchor?.startLine).toBe(7);
    expect(qa1.anchor?.endLine).toBe(8);
    expect(qa1.anchor?.needsRecheck).toBeUndefined();

    const qa2 = merged.qa[1];
    expect(qa2.anchor?.startLine).toBe(4);
    expect(qa2.anchor?.needsRecheck).toBeUndefined();

    const asm1 = merged.assumptions?.[0];
    expect(asm1?.anchor?.startLine).toBe(8);
    expect(asm1?.anchor?.endLine).toBe(9);
    expect(asm1?.anchor?.needsRecheck).toBeUndefined();
  });

  it('sets needsRecheck and recheckReason when lines inside a trace step or anchor are modified or deleted', () => {
    const baseDoc = makeBaseDoc();

    // Modify line 4 and delete line 5 in src/reconcile.ts
    const updatedDoc: ClarityDocument = {
      ...baseDoc,
      files: [
        {
          ...baseDoc.files[0],
          additions: 1,
          deletions: 1,
          lines: [
            { lineNumber: 1, text: 'import { State } from "./state";', change: 'context' },
            { lineNumber: 2, text: '', change: 'context' },
            { lineNumber: 3, text: 'export function reconcile(state: State) {', change: 'context' },
            { lineNumber: 4, text: '  state.current = state.target;', change: 'added' },
            { lineNumber: 5, text: '  return state.current;', change: 'context' },
            { lineNumber: 6, text: '}', change: 'context' },
          ],
        },
        baseDoc.files[1],
      ],
    };

    const merged = applyRevisionDiff(baseDoc, updatedDoc, { roundLabel: 'Round 2' });

    const step1 = merged.traces[0].steps[0];
    expect(step1.needsRecheck).toBe(true);
    expect(step1.recheckReason).toBe('Target lines changed in Round 2');
    expect(step1.endLine).toBe(5);

    const step2 = merged.traces[0].steps[1];
    expect(step2.needsRecheck).toBeUndefined();

    expect(merged.qa[0].anchor?.needsRecheck).toBe(true);
    expect(merged.qa[0].anchor?.recheckReason).toBe('Target lines changed in Round 2');
    expect(merged.qa[1].anchor?.needsRecheck).toBeUndefined();

    expect(merged.assumptions?.[0].anchor?.needsRecheck).toBe(true);
    expect(merged.assumptions?.[0].anchor?.recheckReason).toBe('Target lines changed in Round 2');
    expect(merged.assumptions?.[1].anchor?.needsRecheck).toBeUndefined();
  });

  it('sets needsRecheck when a referenced file is removed from the revision', () => {
    const baseDoc = makeBaseDoc();

    const updatedDoc: ClarityDocument = {
      ...baseDoc,
      files: [baseDoc.files[0]], // file-2 (src/tick.ts) removed
    };

    const merged = applyRevisionDiff(baseDoc, updatedDoc);

    const step1 = merged.traces[0].steps[0];
    expect(step1.needsRecheck).toBeUndefined();

    const step2 = merged.traces[0].steps[1];
    expect(step2.needsRecheck).toBe(true);
    expect(step2.recheckReason).toBe('File removed in Round 2');

    expect(merged.qa[1].anchor?.needsRecheck).toBe(true);
    expect(merged.qa[1].anchor?.recheckReason).toBe('File removed in Round 2');

    expect(merged.assumptions?.[1].anchor?.needsRecheck).toBe(true);
    expect(merged.assumptions?.[1].anchor?.recheckReason).toBe('File removed in Round 2');
  });

  it('increments sequential revision rounds cleanly as Round 2, Round 3, Round 4 with unique IDs', () => {
    const baseDoc = makeBaseDoc();

    const r2 = applyRevisionDiff(baseDoc, baseDoc);
    const r3 = applyRevisionDiff(r2, baseDoc);
    const r4 = applyRevisionDiff(r3, baseDoc);

    expect(r4.revisions?.map((r) => ({ id: r.id, roundLabel: r.roundLabel }))).toEqual([
      { id: 'rev-2', roundLabel: 'Round 2' },
      { id: 'rev-3', roundLabel: 'Round 3' },
      { id: 'rev-4', roundLabel: 'Round 4' },
    ]);
  });

  it('matches renamed files, preserves file.id, and updates anchor.filePath and callStack[].fileName', () => {
    const baseDoc = makeBaseDoc();
    // Add basename-only frame to verify both full-path and basename callStack updates
    baseDoc.traces[0].steps[0].callStack = [
      { fn: 'tick', fileId: 'file-2', fileName: 'tick.ts', line: 3 },
      { fn: 'reconcile', fileId: 'file-1', fileName: 'src/reconcile.ts', line: 5 },
    ];
    baseDoc.qa[0].anchor = {
      fileId: 'file-1',
      filePath: 'src/reconcile.ts',
      startLine: 4,
      endLine: 5,
      label: 'reconcile.ts:4-5',
    };

    const updatedDoc: ClarityDocument = {
      ...baseDoc,
      files: [
        {
          ...baseDoc.files[0],
          id: 'brand-new-id-reconciler',
          path: 'src/core/stateReconciler.ts',
          status: 'renamed',
          additions: 3,
          lines: [
            { lineNumber: 1, text: '// Moved to core/', change: 'added' },
            { lineNumber: 2, text: 'import { State } from "./state";', change: 'context' },
            { lineNumber: 3, text: '', change: 'context' },
            { lineNumber: 4, text: 'export function reconcile(state: State) {', change: 'context' },
            { lineNumber: 5, text: '  const delta = state.target - state.current;', change: 'added' },
            { lineNumber: 6, text: '  state.current += delta;', change: 'added' },
            { lineNumber: 7, text: '  return state.current;', change: 'context' },
            { lineNumber: 8, text: '}', change: 'context' },
          ],
        },
        {
          ...baseDoc.files[1],
          id: 'brand-new-id-tick',
          path: 'src/core/frameTick.ts',
          status: 'renamed',
          lines: baseDoc.files[1].lines,
        },
      ],
    };

    const merged = applyRevisionDiff(baseDoc, updatedDoc);

    // File IDs are preserved even though paths and incoming IDs changed
    expect(merged.files.map((f) => ({ id: f.id, path: f.path }))).toEqual([
      { id: 'file-1', path: 'src/core/stateReconciler.ts' },
      { id: 'file-2', path: 'src/core/frameTick.ts' },
    ]);

    // callStack fileNames updated for both basename-only and full-path frames, with shifted line numbers
    expect(merged.traces[0].steps[0].callStack).toEqual([
      { fn: 'tick', fileId: 'file-2', fileName: 'frameTick.ts', line: 3 },
      { fn: 'reconcile', fileId: 'file-1', fileName: 'src/core/stateReconciler.ts', line: 6 },
    ]);

    // QA & Assumption anchors updated to the renamed paths and remapped labels/lines
    expect(merged.qa[0].anchor).toMatchObject({
      fileId: 'file-1',
      filePath: 'src/core/stateReconciler.ts',
      startLine: 5,
      endLine: 6,
      label: 'stateReconciler.ts:5-6',
    });
    expect(merged.qa[1].anchor).toMatchObject({
      filePath: 'src/core/frameTick.ts',
      startLine: 3,
    });
    expect(merged.assumptions?.[0].anchor).toMatchObject({
      fileId: 'file-1',
      filePath: 'src/core/stateReconciler.ts',
      startLine: 6,
      endLine: 7,
    });

    // Revision fileDeltas records rename notes
    const latestRev = merged.revisions?.[merged.revisions.length - 1];
    expect(latestRev?.fileDeltas[0].note).toContain('Renamed from src/reconcile.ts → src/core/stateReconciler.ts');
  });

  it('updates anchor.label line numbers (single line and ranges) when lines shift', () => {
    const baseDoc = makeBaseDoc();
    baseDoc.files[0] = {
      id: 'file-1',
      path: 'Source/Foo.cpp',
      language: 'cpp',
      status: 'modified',
      additions: 2,
      deletions: 0,
      lines: [
        { lineNumber: 54, text: 'void Foo::Serialize() {', change: 'context' },
        { lineNumber: 55, text: '  bool bOutSuccess = true;', change: 'added' },
        { lineNumber: 56, text: '  Dir.NetSerialize(Ar, Map, bOutSuccess);', change: 'added' },
        { lineNumber: 57, text: '  return bOutSuccess;', change: 'context' },
        { lineNumber: 58, text: '}', change: 'context' },
      ],
    };
    baseDoc.qa[0].anchor = {
      fileId: 'file-1',
      filePath: 'Source/Foo.cpp',
      startLine: 56,
      label: 'Foo.cpp:56',
    };
    baseDoc.assumptions![0].anchor = {
      fileId: 'file-1',
      filePath: 'Source/Foo.cpp',
      startLine: 55,
      endLine: 57,
      label: 'Source/Foo.cpp:55-57',
    };

    const updatedDoc: ClarityDocument = {
      ...baseDoc,
      files: [
        {
          ...baseDoc.files[0],
          additions: 8,
          lines: [
            // Insert 6 lines above line 54 -> +6 line shift (56 -> 62, 55-57 -> 61-63)
            { lineNumber: 54, text: '// extra 1', change: 'added' },
            { lineNumber: 55, text: '// extra 2', change: 'added' },
            { lineNumber: 56, text: '// extra 3', change: 'added' },
            { lineNumber: 57, text: '// extra 4', change: 'added' },
            { lineNumber: 58, text: '// extra 5', change: 'added' },
            { lineNumber: 59, text: '// extra 6', change: 'added' },
            { lineNumber: 60, text: 'void Foo::Serialize() {', change: 'context' },
            { lineNumber: 61, text: '  bool bOutSuccess = true;', change: 'added' },
            { lineNumber: 62, text: '  Dir.NetSerialize(Ar, Map, bOutSuccess);', change: 'added' },
            { lineNumber: 63, text: '  return bOutSuccess;', change: 'context' },
            { lineNumber: 64, text: '}', change: 'context' },
          ],
        },
        baseDoc.files[1],
      ],
    };

    const merged = applyRevisionDiff(baseDoc, updatedDoc);

    expect(merged.qa[0].anchor?.startLine).toBe(62);
    expect(merged.qa[0].anchor?.label).toBe('Foo.cpp:62');
    expect(merged.qa[0].anchor?.needsRecheck).toBeUndefined();

    expect(merged.assumptions?.[0].anchor?.startLine).toBe(61);
    expect(merged.assumptions?.[0].anchor?.endLine).toBe(63);
    expect(merged.assumptions?.[0].anchor?.label).toBe('Source/Foo.cpp:61-63');
    expect(merged.assumptions?.[0].anchor?.needsRecheck).toBeUndefined();
  });

  it('updates ConceptBreakdown.relatedFiles on rename and flags needsRecheck + affectedConceptIds on file changes or removal', () => {
    const baseDoc = makeBaseDoc();
    baseDoc.concepts = [
      {
        id: 'concept-reconcile',
        title: 'Delta Reconciliation',
        category: 'State',
        difficulty: 'intermediate',
        tldr: 'Applies target delta.',
        whyItMattersHere: 'Prevents drift.',
        relatedFiles: ['src/reconcile.ts', 'reconcile.ts'],
        blocks: [],
      },
      {
        id: 'concept-tick',
        title: 'Frame Tick Entry',
        category: 'Loop',
        difficulty: 'foundational',
        tldr: 'Runs once per frame.',
        whyItMattersHere: 'Drives reconcile.',
        relatedFiles: ['src/tick.ts'],
        blocks: [],
      },
    ];

    // Rename & modify reconcile.ts, and remove tick.ts completely
    const updatedDoc: ClarityDocument = {
      ...baseDoc,
      files: [
        {
          ...baseDoc.files[0],
          id: 'new-reconcile-id',
          path: 'src/state/reconcileV2.ts',
          status: 'renamed',
          additions: 3,
          lines: [
            ...baseDoc.files[0].lines,
            { lineNumber: 8, text: '// trailing note', change: 'added' },
          ],
        },
      ],
    };

    const merged = applyRevisionDiff(baseDoc, updatedDoc, { roundLabel: 'Round 2' });

    const cReconcile = merged.concepts.find((c) => c.id === 'concept-reconcile');
    expect(cReconcile?.relatedFiles).toEqual(['src/state/reconcileV2.ts', 'reconcileV2.ts']);
    expect(cReconcile?.needsRecheck).toBe(true);
    expect(cReconcile?.recheckReason).toContain('Referenced file(s) changed in Round 2');

    const cTick = merged.concepts.find((c) => c.id === 'concept-tick');
    expect(cTick?.needsRecheck).toBe(true);
    expect(cTick?.recheckReason).toContain('Referenced file(s) removed in Round 2');

    const latestRev = merged.revisions?.[merged.revisions.length - 1];
    expect(latestRev?.affectedConceptIds).toEqual(['concept-reconcile', 'concept-tick']);
  });
});

describe('createReviewFeedbackPatch and mergeReviewFeedbackPatch', () => {
  it('creates a feedback patch and merges Q&A with deduplication and assumption status updates', () => {
    const baseDoc = makeBaseDoc();

    const duplicateById: QAItem = {
      id: 'qa-1',
      question: 'Completely different text but same id',
      askedBy: 'carol',
      role: 'reviewer',
      status: 'unanswered',
      tags: [],
      createdAt: '2026-01-02T00:00:00.000Z',
    };

    const duplicateByText: QAItem = {
      id: 'qa-dup-text',
      question: '  can delta overflow?  ',
      askedBy: 'carol',
      role: 'reviewer',
      status: 'unanswered',
      tags: ['math'],
      createdAt: '2026-01-02T00:01:00.000Z',
    };

    const brandNewQa: QAItem = {
      id: 'qa-3',
      question: 'Should we clamp delta to maxStep?',
      askedBy: 'carol',
      role: 'reviewer',
      status: 'unanswered',
      tags: ['safety'],
      anchor: {
        fileId: 'file-1',
        filePath: 'src/reconcile.ts',
        startLine: 4,
        label: 'delta clamp',
      },
      createdAt: '2026-01-02T00:02:00.000Z',
    };

    const patch = createReviewFeedbackPatch({
      document: baseDoc,
      reviewer: 'carol',
      verdict: 'needs-changes',
      reviewerNotes: 'Please clamp delta and verify NaN guard.',
      checkedFileIds: ['file-1', 'file-1'],
      checkedConceptIds: ['concept-1'],
      qa: [duplicateById, duplicateByText, brandNewQa],
      flaggedAssumptions: [
        { id: 'asm-1', status: 'flagged', note: 'No NaN check found in caller.' },
        { id: 'asm-2', status: 'verified' }, // unchanged status, no note
      ],
      createdAt: '2026-01-02T00:05:00.000Z',
    });

    expect(patch.schemaVersion).toBe('1.0');
    expect(patch.kind).toBe('review-feedback');
    expect(patch.documentId).toBe('doc-1');
    expect(patch.changelistId).toBe('cl-100');
    expect(patch.checkedFileIds).toEqual(['file-1']);
    expect(patch.verdict).toBe('needs-changes');

    const result = mergeReviewFeedbackPatch(baseDoc, patch);
    expect(result.addedQaCount).toBe(1);
    expect(result.updatedAssumptionsCount).toBe(1);
    expect(result.recordedSignOff).toBe(true);
    expect(result.document.qa).toHaveLength(4);
    expect(result.document.qa[2].id).toBe('qa-3');

    const signOffQa = result.document.qa[3];
    expect(signOffQa.id).toBe('qa-feedback-2026-01-02T00:05:00.000Z-carol');
    expect(signOffQa.question).toBe('[Review Sign-Off: NEEDS-CHANGES] Feedback from carol');
    expect(signOffQa.status).toBe('unanswered');
    expect(signOffQa.tags).toEqual(['review-signoff', 'needs-changes']);
    expect(signOffQa.answer).toContain('Please clamp delta and verify NaN guard.');
    expect(signOffQa.answer).toContain('Checklist: 1/2 files · 1/0 concepts verified.');

    const updatedAsm1 = result.document.assumptions?.find((a) => a.id === 'asm-1');
    expect(updatedAsm1?.status).toBe('flagged');
    expect(updatedAsm1?.guardOrMitigation).toContain('No NaN check found in caller.');

    // Merging the same patch a second time is idempotent
    const secondResult = mergeReviewFeedbackPatch(result.document, patch);
    expect(secondResult.addedQaCount).toBe(0);
    expect(secondResult.updatedAssumptionsCount).toBe(0);
    expect(secondResult.recordedSignOff).toBe(false);
    expect(secondResult.document.qa).toHaveLength(4);
  });

  it('records approve sign-off idempotently and safely handles malformed qa entries', () => {
    const baseDoc = makeBaseDoc();

    const malformedPatch = {
      schemaVersion: '1.0' as const,
      kind: 'review-feedback' as const,
      documentId: baseDoc.id,
      changelistId: baseDoc.vcs.changelistId,
      reviewer: 'Dana Reviewer',
      createdAt: '2026-01-03T12:00:00.000Z',
      verdict: 'approve' as const,
      reviewerNotes: 'Looks solid after clamping delta.',
      checkedFileIds: ['file-1', 'file-2'],
      checkedConceptIds: [],
      qa: [
        null,
        { id: 'qa-bad-1', question: 42 },
        { id: 'qa-bad-2', question: '   ' },
        {
          id: 'qa-no-tags',
          question: 'Can we add a unit test for NaN inputs?',
          askedBy: 'Dana Reviewer',
          role: 'reviewer',
          status: 'unanswered',
          // tags intentionally missing to verify defensive normalization
          createdAt: '2026-01-03T11:55:00.000Z',
        },
        {
          id: 'qa-mixed-tags',
          question: 'Should tick log a warning on empty state?',
          askedBy: 'Dana Reviewer',
          role: 'reviewer',
          status: 'unanswered',
          tags: ['observability', 123, null, 'tick'],
          createdAt: '2026-01-03T11:56:00.000Z',
        },
      ],
    } as unknown as Parameters<typeof mergeReviewFeedbackPatch>[1];

    const first = mergeReviewFeedbackPatch(baseDoc, malformedPatch);
    expect(first.addedQaCount).toBe(2);
    expect(first.recordedSignOff).toBe(true);

    const noTagsItem = first.document.qa.find((q) => q.id === 'qa-no-tags');
    expect(noTagsItem?.tags).toEqual([]);

    const mixedTagsItem = first.document.qa.find((q) => q.id === 'qa-mixed-tags');
    expect(mixedTagsItem?.tags).toEqual(['observability', 'tick']);

    const signOff = first.document.qa.find(
      (q) => q.id === 'qa-feedback-2026-01-03T12:00:00.000Z-dana-reviewer'
    );
    expect(signOff).toBeDefined();
    expect(signOff?.status).toBe('answered');
    expect(signOff?.tags).toEqual(['review-signoff', 'approve']);
    expect(signOff?.answer).toContain('Looks solid after clamping delta.');
    expect(signOff?.answer).toContain('Checklist: 2/2 files · 0/0 concepts verified.');

    const second = mergeReviewFeedbackPatch(first.document, malformedPatch);
    expect(second.addedQaCount).toBe(0);
    expect(second.recordedSignOff).toBe(false);
    expect(second.document.qa).toHaveLength(first.document.qa.length);
  });
});
