import { describe, expect, it } from 'vitest';
import type { ClarityDocument } from '@shared/schema';
import { validateClarityDocument } from '@shared/validate';
import {
  createHistoryState,
  historyReducer,
} from '@/lib/useDocumentHistory';

function makeDoc(id: string, title = `Doc ${id}`): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id,
    title,
    summary: `Summary for ${title}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'git',
      changelistId: id,
      stats: { filesChanged: 1, additions: 1, deletions: 0 },
    },
    files: [
      {
        id: 'file-1',
        path: 'src/index.ts',
        language: 'typescript',
        status: 'modified',
        additions: 1,
        deletions: 0,
        lines: [{ lineNumber: 1, text: 'export const ok = true;', change: 'added' }],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
  };
}

describe('historyReducer', () => {
  it('creates schema-valid test documents without type casts', () => {
    const validation = validateClarityDocument(makeDoc('valid-0'));
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
  });
  it('initializes with empty past and future stacks', () => {
    const doc0 = makeDoc('0');
    const state = createHistoryState(doc0);

    expect(state.present).toBe(doc0);
    expect(state.past).toEqual([]);
    expect(state.future).toEqual([]);
    expect(state.maxHistory).toBe(40);
  });

  it('pushes history on SET with direct value and functional updater', () => {
    const doc0 = makeDoc('0');
    const doc1 = makeDoc('1');

    let state = createHistoryState(doc0);
    state = historyReducer(state, { type: 'SET', updater: doc1 });

    expect(state.present).toBe(doc1);
    expect(state.past).toEqual([doc0]);
    expect(state.future).toEqual([]);

    state = historyReducer(state, {
      type: 'SET',
      updater: (prev) => ({ ...prev, title: `${prev.title} edited` }),
    });

    expect(state.present.title).toBe('Doc 1 edited');
    expect(state.past).toEqual([doc0, doc1]);
    expect(state.future).toEqual([]);
  });

  it('does not push history when SET returns the same reference', () => {
    const doc0 = makeDoc('0');
    const state = createHistoryState(doc0);

    const next = historyReducer(state, {
      type: 'SET',
      updater: (prev) => prev,
    });

    expect(next).toBe(state);
    expect(next.past).toEqual([]);
  });

  it('supports SET with recordHistory: false without mutating stacks', () => {
    const doc0 = makeDoc('0');
    const doc1 = makeDoc('1');
    const doc1Silent = makeDoc('1-silent');

    let state = createHistoryState(doc0);
    state = historyReducer(state, { type: 'SET', updater: doc1 });
    state = historyReducer(state, {
      type: 'SET',
      updater: doc1Silent,
      recordHistory: false,
    });

    expect(state.present).toBe(doc1Silent);
    expect(state.past).toEqual([doc0]);
    expect(state.future).toEqual([]);
  });

  it('undoes and redoes through multiple states', () => {
    const doc0 = makeDoc('0');
    const doc1 = makeDoc('1');
    const doc2 = makeDoc('2');

    let state = createHistoryState(doc0);
    state = historyReducer(state, { type: 'SET', updater: doc1 });
    state = historyReducer(state, { type: 'SET', updater: doc2 });

    // Undo to doc1
    state = historyReducer(state, { type: 'UNDO' });
    expect(state.present).toBe(doc1);
    expect(state.past).toEqual([doc0]);
    expect(state.future).toEqual([doc2]);

    // Undo to doc0
    state = historyReducer(state, { type: 'UNDO' });
    expect(state.present).toBe(doc0);
    expect(state.past).toEqual([]);
    expect(state.future).toEqual([doc1, doc2]);

    // Undo when past is empty is a no-op
    const sameAfterEmptyUndo = historyReducer(state, { type: 'UNDO' });
    expect(sameAfterEmptyUndo).toBe(state);

    // Redo to doc1
    state = historyReducer(state, { type: 'REDO' });
    expect(state.present).toBe(doc1);
    expect(state.past).toEqual([doc0]);
    expect(state.future).toEqual([doc2]);

    // Redo to doc2
    state = historyReducer(state, { type: 'REDO' });
    expect(state.present).toBe(doc2);
    expect(state.past).toEqual([doc0, doc1]);
    expect(state.future).toEqual([]);

    // Redo when future is empty is a no-op
    const sameAfterEmptyRedo = historyReducer(state, { type: 'REDO' });
    expect(sameAfterEmptyRedo).toBe(state);
  });

  it('clears redo stack when branching with a new SET after UNDO', () => {
    const doc0 = makeDoc('0');
    const doc1 = makeDoc('1');
    const doc2 = makeDoc('2');
    const docBranch = makeDoc('branch');

    let state = createHistoryState(doc0);
    state = historyReducer(state, { type: 'SET', updater: doc1 });
    state = historyReducer(state, { type: 'SET', updater: doc2 });
    state = historyReducer(state, { type: 'UNDO' });
    expect(state.future).toEqual([doc2]);

    state = historyReducer(state, { type: 'SET', updater: docBranch });
    expect(state.present).toBe(docBranch);
    expect(state.past).toEqual([doc0, doc1]);
    expect(state.future).toEqual([]);
  });

  it('enforces maxHistory cap by dropping oldest entries', () => {
    const docs = Array.from({ length: 6 }, (_, i) => makeDoc(String(i)));

    let state = createHistoryState(docs[0], 3);
    for (let i = 1; i < docs.length; i += 1) {
      state = historyReducer(state, { type: 'SET', updater: docs[i] });
    }

    expect(state.present).toBe(docs[5]);
    expect(state.past).toEqual([docs[2], docs[3], docs[4]]);
    expect(state.past.length).toBe(3);
  });

  it('clears both undo and redo stacks on REPLACE', () => {
    const doc0 = makeDoc('0');
    const doc1 = makeDoc('1');
    const doc2 = makeDoc('2');
    const freshDoc = makeDoc('fresh');

    let state = createHistoryState(doc0);
    state = historyReducer(state, { type: 'SET', updater: doc1 });
    state = historyReducer(state, { type: 'SET', updater: doc2 });
    state = historyReducer(state, { type: 'UNDO' });

    expect(state.past.length).toBe(1);
    expect(state.future.length).toBe(1);

    state = historyReducer(state, { type: 'REPLACE', doc: freshDoc });
    expect(state.present).toBe(freshDoc);
    expect(state.past).toEqual([]);
    expect(state.future).toEqual([]);
  });
});
