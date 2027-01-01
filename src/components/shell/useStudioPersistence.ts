import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { ClarityDocument } from '@shared/schema';
import { loadActiveDocument, saveActiveDocument } from '@/lib/storage';
import { loadReviewSession, saveReviewSession } from '@/lib/workspaceShell';
import type { ReviewSessionState } from '@/components/ReviewReadinessView';

export interface UseStudioPersistenceParams {
  doc: ClarityDocument;
  hydrating: boolean;
  setHydrating: Dispatch<SetStateAction<boolean>>;
  skipInitialHydration?: boolean;
  dirtySinceExport: boolean;
  setDirtySinceExport: Dispatch<SetStateAction<boolean>>;
  hasUserMutatedDocRef: MutableRefObject<boolean>;
  lastSyncedDocRef: MutableRefObject<ClarityDocument>;
  replaceHistoryDoc: (next: ClarityDocument) => void;
  resetForDocument: (
    nextDoc: ClarityDocument,
    options?: { preserveRoute?: boolean; resetTab?: boolean }
  ) => void;
  clearNavHistory: () => void;
}

/**
 * Manages Studio IndexedDB hydration, autosave, per-document review session persistence,
 * and beforeunload protection for unexported edits.
 */
export function useStudioPersistence({
  doc,
  hydrating,
  setHydrating,
  skipInitialHydration = false,
  dirtySinceExport,
  setDirtySinceExport,
  hasUserMutatedDocRef,
  lastSyncedDocRef,
  replaceHistoryDoc,
  resetForDocument,
  clearNavHistory,
}: UseStudioPersistenceParams) {
  const [loaded, setLoaded] = useState(() => ({ id: doc.id, session: loadReviewSession(doc) }));
  const [reviewSession, setReviewSession] = useState<ReviewSessionState>(loaded.session);
  const [reviewFailed, setReviewFailed] = useState(false);
  const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const requestId = useRef(0);

  if (loaded.id !== doc.id) {
    const session = loadReviewSession(doc);
    setLoaded({ id: doc.id, session });
    setReviewSession(session);
    setReviewFailed(false);
  }

  const saveDraft = useCallback(async (next: ClarityDocument) => {
    lastSyncedDocRef.current = next;
    const request = ++requestId.current;
    setDraftStatus('saving');
    const result = await saveActiveDocument(next).catch(() => ({ ok: false }));
    if (requestId.current !== request) return;
    setDraftStatus(result.ok ? 'saved' : 'failed');
    return result.ok;
  }, [lastSyncedDocRef]);

  const resetSaveStatus = useCallback(() => {
    requestId.current++;
    setDraftStatus('idle');
  }, []);
  // Hydrate active document from IndexedDB on mount without racing user edits/drops or hash routes
  useEffect(() => {
    if (skipInitialHydration) return;
    let cancelled = false;
    void loadActiveDocument()
      .then((stored) => {
        if (cancelled) return;
        if (stored && !hasUserMutatedDocRef.current) {
          lastSyncedDocRef.current = stored;
          setDraftStatus('saved');
          replaceHistoryDoc(stored);
          resetForDocument(stored, { preserveRoute: true, resetTab: false });
        }
      })
      .finally(() => {
        if (!cancelled) setHydrating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [skipInitialHydration, hasUserMutatedDocRef, lastSyncedDocRef, replaceHistoryDoc, resetForDocument, setHydrating]);

  useEffect(() => {
    if (hydrating || Object.is(doc, lastSyncedDocRef.current)) return;
    setDirtySinceExport(true);
    saveDraft(doc);
  }, [doc, hydrating, lastSyncedDocRef, setDirtySinceExport, saveDraft]);

  // Persist review checklist/verdict/notes per document across tab switches and reloads
  useEffect(() => {
    if (!hydrating && reviewSession !== loaded.session) {
      setReviewFailed(!saveReviewSession(loaded.id, reviewSession));
    }
  }, [loaded, hydrating, reviewSession]);

  const lastDocIdRef = useRef(doc.id);
  useEffect(() => {
    if (doc.id !== lastDocIdRef.current) {
      lastDocIdRef.current = doc.id;
      clearNavHistory();
    }
  }, [doc.id, clearNavHistory]);

  const draftFailed = draftStatus === 'failed';
  const needsProtection = dirtySinceExport || draftFailed || reviewFailed;

  // Warn before closing tab if the user made unexported edits
  useEffect(() => {
    if (!needsProtection) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [needsProtection]);

  return {
    reviewSession, setReviewSession, saveDraft, resetSaveStatus, needsProtection, reviewFailed, draftFailed,
    persistenceLabel: hydrating ? 'Restoring…' : {
      idle: 'Sample briefing', saving: 'Saving…', saved: 'Draft saved locally', failed: 'Draft not saved',
    }[draftStatus],
    persistenceError: draftFailed && reviewFailed ? 'Draft and review not saved. Download each before leaving.'
      : draftFailed ? 'Draft not saved. Download a copy before leaving.'
      : reviewFailed ? 'Review not saved. Export feedback before leaving.' : undefined,
    retrySave: async () => {
      const reviewOk = !reviewFailed || saveReviewSession(loaded.id, reviewSession);
      setReviewFailed(!reviewOk);
      const draftOk = draftFailed ? await saveDraft(doc) : true;
      return draftOk === undefined ? undefined : draftOk && reviewOk;
    },
  };
}
