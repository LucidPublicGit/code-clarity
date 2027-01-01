// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ClarityDocument, CodeFile, VerificationCase } from '@shared/schema';
import {
  createReviewFeedbackPatch as createSharedReviewFeedbackPatch,
  mergeReviewFeedbackPatch as mergeSharedReviewFeedbackPatch,
} from '@shared/revisionPatch';
import {
  RECALL_STORAGE_PREFIX,
  buildRecallKey,
  buildTraceStepRecallKey,
  enumerateDocRecallItems,
  exportRecallResults,
  loadDocRecallMap,
  saveDocRecallEntry,
} from '@/lib/recallStore';
import {
  applyReviewFeedbackPatchToDocument,
  importPatchRecallResults,
  mergeReviewFeedbackPatch,
  type ReviewFeedbackPatch,
} from '@/lib/reviewExporter';
import { ConceptBlocksEditor } from '@/components/concepts/ConceptBlocksEditor';
import type { StableKeyManager } from '@/components/concepts/conceptHelpers';
import { RevisionsTab } from '@/components/readiness/RevisionsTab';
import type { FileIndex, ReviewSessionState } from '@/components/readiness/types';

function makeFileIndex(files: CodeFile[]): FileIndex {
  const byId = new Map<string, CodeFile>();
  const byPath = new Map<string, CodeFile>();
  const byBaseNameLower = new Map<string, CodeFile>();
  for (const f of files) {
    byId.set(f.id, f);
    byPath.set(f.path, f);
    const base = f.path.split(/[/\\]/).pop()?.toLowerCase() ?? f.path.toLowerCase();
    byBaseNameLower.set(base, f);
  }
  return { byId, byPath, byBaseNameLower };
}

function makeTestDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'doc-integrity-1',
    title: 'Verification Merge & Recall Integrity CL',
    summary: 'Validates shared patch merging and recall export isolation.',
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'git',
      changelistId: 'PR #912',
      branchOrStream: 'main',
      stats: { filesChanged: 1, additions: 12, deletions: 2 },
    },
    files: [
      {
        id: 'file-core',
        path: 'src/core/reconcile.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 12,
        deletions: 2,
        lines: [
          { lineNumber: 1, text: 'export function reconcile(x: number) {', change: 'context' },
          { lineNumber: 2, text: '  return Math.max(0, x);', change: 'added' },
          { lineNumber: 3, text: '}', change: 'context' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [
      {
        id: 'concept-1',
        title: 'Clamped State Reconciliation',
        category: 'State',
        difficulty: 'intermediate',
        tldr: 'Prevents negative values from poisoning cooldowns.',
        whyItMattersHere: 'Avoids infinite retry loops.',
        relatedFiles: ['src/core/reconcile.ts'],
        blocks: [
          {
            type: 'callout',
            variant: 'check',
            title: 'Why clamp to zero?',
            body: 'What fails if x is negative?',
            answer: 'Negative cooldown triggers immediate re-entry.',
          },
          {
            type: 'code-example',
            title: 'Clamp Guard',
            language: 'typescript',
            code: 'return Math.max(0, x);',
            pinpointCheck: {
              prompt: 'Which line guards negative values?',
              targetLine: 1,
              explanation: 'Line 1 clamps x to >= 0.',
            },
          },
        ],
      },
    ],
    traces: [
      {
        id: 'trace-1',
        title: 'Reconcile Path',
        badge: 'Core',
        description: 'Walks reconcile()',
        steps: [
          {
            id: 'step-1',
            title: 'Apply clamp',
            phase: 'Guard',
            fileId: 'file-core',
            startLine: 1,
            endLine: 3,
            narrative: 'Clamps x.',
            whyThisMatters: 'Prevents underflow.',
            callStack: [],
            watches: [],
            checkPrompt: {
              question: 'What does reconcile(-5) return?',
              expectedAnswer: '0',
            },
          },
        ],
      },
    ],
    assumptions: [
      {
        id: 'asm-1',
        statement: 'x is always finite before clamping.',
        category: 'state',
        severity: 'high',
        ifViolated: 'NaN propagates.',
        guardOrMitigation: 'Check Number.isFinite(x).',
        status: 'unverified',
      },
    ],
    verification: {
      summary: 'Reconcile test suite',
      environment: 'Node 22',
      cases: [
        {
          id: 'ver-1',
          name: 'Clamps negative numbers',
          kind: 'automated',
          status: 'pending',
          result: 'Not yet run',
        },
        {
          id: 'ver-2',
          name: 'Handles zero cleanly',
          kind: 'automated',
          status: 'fail',
          result: 'Old failure',
        },
      ],
    },
    qa: [
      {
        id: 'qa-1',
        question: 'Should NaN also map to 0?',
        askedBy: 'bob',
        role: 'reviewer',
        status: 'unanswered',
        tags: ['edge-case'],
        createdAt: '2026-04-01T01:00:00.000Z',
        answerBlocks: [
          {
            type: 'callout',
            variant: 'check',
            title: 'NaN guard check',
            body: 'Does Math.max(0, NaN) return 0?',
            answer: 'No, it returns NaN.',
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('Improvement #2: Verification Merge Integrity, Pure State Updaters & Recall Isolation', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('AC-1: shared/revisionPatch.ts verification serialization & merge', () => {
    it('serializes verificationUpdates, addedVerificationCases, verificationStatusUpdates, and recallResults cleanly', () => {
      const doc = makeTestDoc();
      const addedCase: VerificationCase = {
        id: ' ver-added-1 ',
        name: '  NaN input rejected  ',
        kind: 'automated',
        status: 'pass',
        commandOrSetup: '  npm test  ',
        result: '  1/1 passed  ',
      };

      const patch = createSharedReviewFeedbackPatch({
        document: doc,
        reviewer: 'carol',
        verdict: 'approve',
        reviewerNotes: 'Verified locally.',
        verificationStatusUpdates: { ' ver-2 ': 'pass' },
        verificationUpdates: [{ id: ' ver-1 ', status: 'pass', result: '  Green in CI  ' }],
        addedVerificationCases: [addedCase, addedCase],
        recallResults: [
          {
            id: '  trace-step:trace-1:step-1  ',
            label: '  Apply clamp  ',
            selfGrade: 'got-it',
            prediction: '  Returns 0  ',
          },
        ],
        createdAt: '2026-04-02T10:00:00.000Z',
      });

      expect(patch.verificationStatusUpdates).toEqual({ 'ver-2': 'pass' });
      expect(patch.verificationUpdates).toEqual([
        { id: 'ver-1', status: 'pass', result: 'Green in CI' },
      ]);
      expect(patch.addedVerificationCases).toEqual([
        {
          id: 'ver-added-1',
          name: 'NaN input rejected',
          kind: 'automated',
          status: 'pass',
          commandOrSetup: 'npm test',
          result: '1/1 passed',
        },
      ]);
      expect(patch.recallResults).toEqual([
        {
          id: 'trace-step:trace-1:step-1',
          label: 'Apply clamp',
          selfGrade: 'got-it',
          prediction: 'Returns 0',
        },
      ]);
    });

    it('merges verificationStatusUpdates, verificationUpdates, and addedVerificationCases into doc.verification idempotently', () => {
      const baseDoc = makeTestDoc();
      const patch = createSharedReviewFeedbackPatch({
        document: baseDoc,
        reviewer: 'carol',
        verdict: 'approve',
        reviewerNotes: 'All verification checks pass now.',
        verificationStatusUpdates: {
          'ver-1': 'fail', // overridden by verificationUpdates below
          'ver-2': 'pass',
        },
        verificationUpdates: [
          { id: 'ver-1', status: 'pass', result: 'Passed in 4ms' },
        ],
        addedVerificationCases: [
          {
            id: 'ver-3',
            name: 'NaN boundary guard',
            kind: 'manual',
            status: 'pass',
            result: 'Confirmed returns 0',
          },
        ],
        createdAt: '2026-04-02T12:00:00.000Z',
      });

      const first = mergeSharedReviewFeedbackPatch(baseDoc, patch);
      expect(first.updatedVerificationCount).toBe(2);
      expect(first.addedVerificationCount).toBe(1);
      expect(first.recordedSignOff).toBe(true);
      expect(first.document.verification?.environment).toBe('Node 22');
      expect(first.document.verification?.cases).toHaveLength(3);
      expect(first.document.verification?.cases.find((c) => c.id === 'ver-1')).toMatchObject({
        status: 'pass',
        result: 'Passed in 4ms',
      });
      expect(first.document.verification?.cases.find((c) => c.id === 'ver-2')).toMatchObject({
        status: 'pass',
        result: 'Old failure',
      });
      expect(first.document.verification?.cases.find((c) => c.id === 'ver-3')).toMatchObject({
        name: 'NaN boundary guard',
        status: 'pass',
        result: 'Confirmed returns 0',
      });

      const signOff = first.document.qa.find((q) => q.tags.includes('review-signoff'));
      expect(signOff?.answer).toContain('Verification: 3 pass · 0 fail · 0 pending.');

      // Re-merging is completely idempotent
      const second = mergeSharedReviewFeedbackPatch(first.document, patch);
      expect(second.updatedVerificationCount).toBe(0);
      expect(second.addedVerificationCount).toBe(0);
      expect(second.recordedSignOff).toBe(false);
      expect(second.document.verification?.cases).toHaveLength(3);
    });
  });

  describe('AC-2: Pure merge helper avoids localStorage side-effects', () => {
    it('applyReviewFeedbackPatchToDocument performs zero localStorage writes while importPatchRecallResults imports once', () => {
      const doc = makeTestDoc();
      const setItemSpy = vi.spyOn(localStorage, 'setItem');
      const recallKey = buildTraceStepRecallKey('trace-1', 'step-1');

      const patch: ReviewFeedbackPatch = {
        schemaVersion: '1.0',
        kind: 'review-feedback',
        documentId: doc.id,
        changelistId: doc.vcs.changelistId,
        reviewer: 'dana',
        createdAt: '2026-04-03T09:00:00.000Z',
        verdict: 'approve',
        reviewerNotes: 'Clean.',
        checkedFileIds: ['file-core'],
        checkedConceptIds: ['concept-1'],
        qa: [],
        verificationUpdates: [{ id: 'ver-1', status: 'pass', result: 'Verified' }],
        recallResults: [
          {
            id: recallKey,
            label: 'Apply clamp',
            selfGrade: 'got-it',
            prediction: 'Returns 0',
          },
        ],
      };

      const pureResult = applyReviewFeedbackPatchToDocument(doc, patch);
      expect(pureResult.updatedVerificationCount).toBe(1);
      expect(pureResult.importedRecallCount).toBe(0);
      expect(pureResult.recallVerifiedCount).toBe(1);
      expect(setItemSpy).not.toHaveBeenCalled();
      expect(loadDocRecallMap(doc.id)).toEqual({});

      // Calling mergeReviewFeedbackPatch with applyRecallSideEffect: false is also pure
      const pureViaOption = mergeReviewFeedbackPatch(doc, patch, {
        applyRecallSideEffect: false,
      });
      expect(pureViaOption.importedRecallCount).toBe(0);
      expect(setItemSpy).not.toHaveBeenCalled();

      // Explicit side-effect helper writes once and is idempotent on repeat
      const importedFirst = importPatchRecallResults(doc.id, patch);
      expect(importedFirst.importedRecallCount).toBe(1);
      expect(setItemSpy).toHaveBeenCalledTimes(1);
      expect(loadDocRecallMap(doc.id)[recallKey]?.selfGrade).toBe('got-it');

      const importedSecond = importPatchRecallResults(doc.id, patch);
      expect(importedSecond.importedRecallCount).toBe(0);
      expect(setItemSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('AC-4: Recall store preview isolation & active-key export filtering', () => {
    it('exportRecallResults excludes synthetic preview keys and orphaned renamed-title keys while preserving active keys', () => {
      const doc = makeTestDoc();
      const activeItems = enumerateDocRecallItems(doc);
      expect(activeItems).toHaveLength(4); // callout check + pinpoint check + trace step + qa check

      const activeCalloutKey = buildRecallKey('concept-1', 'Why clamp to zero?', 0);
      const activeTraceKey = buildTraceStepRecallKey('trace-1', 'step-1');
      const syntheticPreviewKey = buildRecallKey('concept-1-preview-blk-0', 'Why clamp to zero?', 0);
      const orphanedRenamedKey = buildRecallKey('concept-1', 'Old Renamed Check Title', 0);

      saveDocRecallEntry(doc.id, {
        id: activeCalloutKey,
        label: 'Why clamp to zero?',
        prediction: 'Prevents negative cooldowns.',
        selfGrade: 'got-it',
        updatedAt: '2026-04-04T00:00:00.000Z',
      });
      saveDocRecallEntry(doc.id, {
        id: activeTraceKey,
        label: 'Apply clamp',
        prediction: '0',
        selfGrade: 'review',
        updatedAt: '2026-04-04T00:01:00.000Z',
      });
      saveDocRecallEntry(doc.id, {
        id: syntheticPreviewKey,
        label: 'Preview Check',
        prediction: 'Should never export',
        selfGrade: 'got-it',
        updatedAt: '2026-04-04T00:02:00.000Z',
      });
      saveDocRecallEntry(doc.id, {
        id: orphanedRenamedKey,
        label: 'Old Renamed Check Title',
        prediction: 'Stale title should never export',
        selfGrade: 'got-it',
        updatedAt: '2026-04-04T00:03:00.000Z',
      });

      const exported = exportRecallResults(doc);
      expect(exported.map((r) => r.id)).toEqual([activeCalloutKey, activeTraceKey]);
      expect(exported.some((r) => r.id === syntheticPreviewKey)).toBe(false);
      expect(exported.some((r) => r.id === orphanedRenamedKey)).toBe(false);
    });

    it('ConceptBlocksEditor preview keeps recall interactions ephemeral without writing to localStorage', () => {
      const doc = makeTestDoc();
      const keyManager: StableKeyManager = {
        getStableKeys: (_listId, count, prefix) =>
          Array.from({ length: count }, (_, idx) => `${prefix}-${idx + 1}`),
        swapStableKeys: () => {},
        removeStableKey: () => {},
        appendStableKey: () => {},
        deleteKeyList: () => {},
      };
      const blockKeys = keyManager.getStableKeys(`blocks:${doc.concepts[0].id}`, doc.concepts[0].blocks.length, 'blk');
      const setItemSpy = vi.spyOn(localStorage, 'setItem');

      render(
        React.createElement(ConceptBlocksEditor, {
          docId: doc.id,
          files: doc.files,
          concept: doc.concepts[0],
          newBlockKind: 'callout',
          previewBlockKeys: new Set([blockKeys[0]]),
          segmentSectionOverrides: {},
          keyManager,
          onChangeNewBlockKind: vi.fn(),
          onAddBlock: vi.fn(),
          onUpdateBlock: vi.fn(),
          onMoveBlock: vi.fn(),
          onDeleteBlock: vi.fn(),
          onToggleBlockPreview: vi.fn(),
          onSetSegmentSectionOpen: vi.fn(),
        })
      );

      // Reveal answer and self-grade inside the previewed check callout
      const revealBtn = screen.getByRole('button', { name: /reveal answer/i });
      fireEvent.click(revealBtn);
      const gotItBtn = screen.getByRole('button', { name: /got it/i });
      fireEvent.click(gotItBtn);

      const v2Writes = setItemSpy.mock.calls.filter(([key]) =>
        String(key).startsWith(RECALL_STORAGE_PREFIX)
      );
      expect(v2Writes).toHaveLength(0);
      expect(localStorage.getItem(`${RECALL_STORAGE_PREFIX}${doc.id}`)).toBeNull();
      expect(loadDocRecallMap(doc.id)).toEqual({});
      expect(exportRecallResults(doc)).toEqual([]);
    });
  });

  describe('AC-2 & AC-3: RevisionsTab export baseline, pure merge, and actionable gate cards', () => {
    const defaultSession: ReviewSessionState = {
      checkedFileIds: [],
      checkedConceptIds: [],
      verdict: 'comment',
      exportFormat: 'github',
      reviewerNotes: '',
    };

    it('exports reviewer-added verification cases in addedVerificationCases when baseVerificationCaseIds is provided', async () => {
      const baseDoc = makeTestDoc();
      const docWithAddedCase: ClarityDocument = {
        ...baseDoc,
        verification: {
          ...baseDoc.verification!,
          cases: [
            ...baseDoc.verification!.cases,
            {
              id: 'ver-reviewer-added',
              name: 'Reviewer soak test',
              kind: 'manual',
              status: 'pass',
              result: 'Passed 100 iterations',
            },
          ],
        },
      };

      let capturedBlob: Blob | null = null;
      const createObjectURLSpy = vi
        .spyOn(URL, 'createObjectURL')
        .mockImplementation((obj: Blob | MediaSource) => {
          capturedBlob = obj as Blob;
          return 'blob:mock-review-patch';
        });
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

      render(
        React.createElement(RevisionsTab, {
          doc: docWithAddedCase,
          isAuthorMode: false,
          reviewSession: defaultSession,
          fileIndex: makeFileIndex(docWithAddedCase.files),
          qaMap: new Map(docWithAddedCase.qa.map((q) => [q.id, q])),
          unverifiedHighCount: 1,
          openQaCount: 1,
          baseVerificationCaseIds: ['ver-1', 'ver-2'],
          onUpdateReviewSession: vi.fn(),
          onUpdateDoc: vi.fn(),
          onJumpToFile: vi.fn(),
        })
      );

      fireEvent.click(screen.getByRole('button', { name: /export feedback/i }));
      expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
      expect(capturedBlob).not.toBeNull();

      const exportedText = await capturedBlob!.text();
      const exportedPatch = JSON.parse(exportedText) as ReviewFeedbackPatch;
      expect(exportedPatch.verificationUpdates?.map((u) => u.id)).toEqual(['ver-1', 'ver-2']);
      expect(exportedPatch.addedVerificationCases).toEqual([
        {
          id: 'ver-reviewer-added',
          name: 'Reviewer soak test',
          kind: 'manual',
          status: 'pass',
          result: 'Passed 100 iterations',
        },
      ]);
    });

    it('merges a .review.json file with a pure state updater (single localStorage write even under StrictMode double-invocation)', async () => {
      const doc = makeTestDoc();
      const recallKey = buildTraceStepRecallKey('trace-1', 'step-1');
      const setItemSpy = vi.spyOn(localStorage, 'setItem');

      let latestDoc = doc;
      // Simulate React StrictMode invoking the state updater function twice
      const onUpdateDoc = vi.fn((updater: (prev: ClarityDocument) => ClarityDocument) => {
        const firstRun = updater(latestDoc);
        const secondRun = updater(latestDoc);
        expect(firstRun.verification?.cases).toEqual(secondRun.verification?.cases);
        latestDoc = secondRun;
      });

      render(
        React.createElement(RevisionsTab, {
          doc,
          isAuthorMode: true,
          reviewSession: defaultSession,
          fileIndex: makeFileIndex(doc.files),
          qaMap: new Map(doc.qa.map((q) => [q.id, q])),
          unverifiedHighCount: 1,
          openQaCount: 1,
          onUpdateReviewSession: vi.fn(),
          onUpdateDoc,
          onJumpToFile: vi.fn(),
        })
      );

      const patchPayload: ReviewFeedbackPatch = {
        schemaVersion: '1.0',
        kind: 'review-feedback',
        documentId: doc.id,
        changelistId: doc.vcs.changelistId,
        reviewer: 'erin',
        createdAt: '2026-04-05T10:00:00.000Z',
        verdict: 'approve',
        reviewerNotes: 'Looks great.',
        checkedFileIds: ['file-core'],
        checkedConceptIds: ['concept-1'],
        qa: [],
        verificationUpdates: [{ id: 'ver-1', status: 'pass', result: 'Verified locally' }],
        recallResults: [
          {
            id: recallKey,
            label: 'Apply clamp',
            selfGrade: 'got-it',
            prediction: '0',
          },
        ],
      };

      const fileInput = screen.getByLabelText(/upload reviewer feedback json file/i);
      const mockFile = new File([JSON.stringify(patchPayload)], 'cl.review.json', {
        type: 'application/json',
      });
      fireEvent.change(fileInput, { target: { files: [mockFile] } });

      await waitFor(() => {
        expect(onUpdateDoc).toHaveBeenCalledTimes(1);
      });

      // Exactly one localStorage write for the recall import — zero writes inside updater
      expect(setItemSpy).toHaveBeenCalledTimes(1);
      expect(latestDoc.verification?.cases.find((c) => c.id === 'ver-1')?.status).toBe('pass');
      expect(loadDocRecallMap(doc.id)[recallKey]?.selfGrade).toBe('got-it');
    });

    it('renders actionable Merge-Readiness Gate cards as clickable buttons that invoke navigation callbacks', () => {
      const doc = makeTestDoc();
      const onJumpToFile = vi.fn();
      const onJumpToQa = vi.fn();
      const onSelectSubtab = vi.fn();
      const onJumpToTab = vi.fn();

      render(
        React.createElement(RevisionsTab, {
          doc,
          isAuthorMode: false,
          reviewSession: defaultSession,
          fileIndex: makeFileIndex(doc.files),
          qaMap: new Map(doc.qa.map((q) => [q.id, q])),
          unverifiedHighCount: 1,
          openQaCount: 1,
          onUpdateReviewSession: vi.fn(),
          onUpdateDoc: vi.fn(),
          onJumpToFile,
          onJumpToQa,
          onSelectSubtab,
          onJumpToTab,
        })
      );

      fireEvent.click(screen.getByRole('button', { name: /files reviewed/i }));
      expect(onJumpToFile).toHaveBeenCalledWith('file-core');

      fireEvent.click(screen.getByRole('button', { name: /concepts understood/i }));
      expect(onJumpToTab).toHaveBeenCalledWith('concepts');

      fireEvent.click(screen.getByRole('button', { name: /self-checks/i }));
      expect(onJumpToTab).toHaveBeenCalledWith('concepts');

      fireEvent.click(screen.getByRole('button', { name: /high risks verified/i }));
      expect(onSelectSubtab).toHaveBeenCalledWith('assumptions');

      fireEvent.click(screen.getByRole('button', { name: /checks & q&a/i }));
      expect(onSelectSubtab).toHaveBeenCalledWith('verification');
    });
  });
});
