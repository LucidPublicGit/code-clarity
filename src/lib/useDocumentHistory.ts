import { useCallback, useReducer, useRef } from 'react';
import type { ClarityDocument } from '@shared/schema';

export type DocumentUpdater =
  | ClarityDocument
  | ((prev: ClarityDocument) => ClarityDocument);

export interface SetDocOptions {
  recordHistory?: boolean;
}

export interface DocumentHistoryState {
  past: ClarityDocument[];
  present: ClarityDocument;
  future: ClarityDocument[];
  maxHistory: number;
}

export type DocumentHistoryAction =
  | {
      type: 'SET';
      updater: DocumentUpdater;
      recordHistory?: boolean;
    }
  | { type: 'REPLACE'; doc: ClarityDocument }
  | { type: 'UNDO' }
  | { type: 'REDO' };

export function createHistoryState(
  initialDoc: ClarityDocument,
  maxHistory = 40
): DocumentHistoryState {
  const normalizedMax = Number.isFinite(maxHistory)
    ? Math.max(0, Math.floor(maxHistory))
    : 40;
  return {
    past: [],
    present: initialDoc,
    future: [],
    maxHistory: normalizedMax,
  };
}

export function historyReducer(
  state: DocumentHistoryState,
  action: DocumentHistoryAction
): DocumentHistoryState {
  switch (action.type) {
    case 'SET': {
      const nextDoc =
        typeof action.updater === 'function'
          ? action.updater(state.present)
          : action.updater;

      if (Object.is(nextDoc, state.present)) {
        return state;
      }

      const recordHistory = action.recordHistory ?? true;
      if (!recordHistory) {
        return {
          ...state,
          present: nextDoc,
        };
      }

      if (state.maxHistory <= 0) {
        return {
          ...state,
          past: [],
          present: nextDoc,
          future: [],
        };
      }

      const nextPast = [...state.past, state.present];
      const trimmedPast =
        nextPast.length > state.maxHistory
          ? nextPast.slice(nextPast.length - state.maxHistory)
          : nextPast;

      return {
        ...state,
        past: trimmedPast,
        present: nextDoc,
        future: [],
      };
    }

    case 'REPLACE': {
      return {
        ...state,
        past: [],
        present: action.doc,
        future: [],
      };
    }

    case 'UNDO': {
      if (state.past.length === 0) {
        return state;
      }
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const nextFuture = [state.present, ...state.future];
      return {
        ...state,
        past: nextPast,
        present: previous,
        future: nextFuture,
      };
    }

    case 'REDO': {
      if (state.future.length === 0) {
        return state;
      }
      const next = state.future[0];
      const nextFuture = state.future.slice(1);
      const nextPast = [...state.past, state.present];
      const trimmedPast =
        state.maxHistory > 0 && nextPast.length > state.maxHistory
          ? nextPast.slice(nextPast.length - state.maxHistory)
          : nextPast;
      return {
        ...state,
        past: trimmedPast,
        present: next,
        future: nextFuture,
      };
    }
  }
}

export interface UseDocumentHistoryResult {
  doc: ClarityDocument;
  setDoc: (updater: DocumentUpdater, options?: SetDocOptions) => void;
  replaceDoc: (nextDoc: ClarityDocument) => void;
  undo: () => boolean;
  redo: () => boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
}

export function useDocumentHistory(
  initialDoc: ClarityDocument,
  maxHistory = 40
): UseDocumentHistoryResult {
  const [state, dispatch] = useReducer(
    historyReducer,
    { initialDoc, maxHistory },
    (init) => createHistoryState(init.initialDoc, init.maxHistory)
  );

  const canUndoRef = useRef(false);
  const canRedoRef = useRef(false);
  canUndoRef.current = state.past.length > 0;
  canRedoRef.current = state.future.length > 0;

  const setDoc = useCallback((updater: DocumentUpdater, options?: SetDocOptions) => {
    dispatch({
      type: 'SET',
      updater,
      recordHistory: options?.recordHistory,
    });
  }, []);

  const replaceDoc = useCallback((nextDoc: ClarityDocument) => {
    dispatch({ type: 'REPLACE', doc: nextDoc });
  }, []);

  const undo = useCallback(() => {
    if (!canUndoRef.current) return false;
    dispatch({ type: 'UNDO' });
    return true;
  }, []);

  const redo = useCallback(() => {
    if (!canRedoRef.current) return false;
    dispatch({ type: 'REDO' });
    return true;
  }, []);

  return {
    doc: state.present,
    setDoc,
    replaceDoc,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    undoCount: state.past.length,
    redoCount: state.future.length,
  };
}
