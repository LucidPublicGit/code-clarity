import { useCallback, useState } from 'react';
import type {
  AISettings,
  ClarityDocument,
  ConceptBreakdown,
  ConceptProposal,
  DebugTrace,
  PresentationSlide,
} from '@shared/schema';
import { applyAutoDraft } from '@shared/autoDraft';
import { createUniqueId } from '@shared/idUtils';
import { generateConceptBreakdown, proposeConceptsFromCL } from '@/lib/aiClient';
import { generateTracesFromCL } from '@/lib/traceGenerator';
import { auditAssumptionsWithAI } from '@/lib/reviewExporter';
import type { TabId } from '@/lib/workspaceShell';
import type { ShowToastOptions, ToastTone } from './ToastBanner';
import { formatAutoDraftSummaryToast } from './reviewPatchImport';

export interface UseAuthorActionsParams {
  doc: ClarityDocument;
  aiSettings: AISettings;
  bridgeOnline: boolean;
  activeTraceId: string;
  selectedConceptId: string | null;
  setDoc: (next: ClarityDocument | ((prev: ClarityDocument) => ClarityDocument)) => void;
  setActiveTab: (tab: TabId) => void;
  setSelectedConceptId: (id: string | null) => void;
  handleSelectTrace: (traceId: string) => void;
  setDirtySinceExport: (dirty: boolean) => void;
  onUndo?: () => void;
  showToast: (message: string, tone?: ToastTone, options?: ShowToastOptions) => void;
}

export function useAuthorActions({
  doc,
  aiSettings,
  bridgeOnline,
  activeTraceId,
  selectedConceptId,
  setDoc,
  setActiveTab,
  setSelectedConceptId,
  handleSelectTrace,
  setDirtySinceExport,
  onUndo,
  showToast,
}: UseAuthorActionsParams) {
  const [generatingProposalId, setGeneratingProposalId] = useState<string | null>(null);
  const [scanningProposals, setScanningProposals] = useState(false);
  const [generatingTraces, setGeneratingTraces] = useState(false);
  const [auditingRisks, setAuditingRisks] = useState(false);

  const handleAutoDraft = useCallback(() => {
    const result = applyAutoDraft(doc);
    const toastMessage = formatAutoDraftSummaryToast(result.summary);
    if (!toastMessage) {
      showToast('All auto-draftable sections are already populated.', 'info');
      return;
    }
    setDoc(result.doc);
    showToast(toastMessage, 'success');
  }, [doc, setDoc, showToast]);

  const handleSaveToLocalBundles = useCallback(async () => {
    try {
      const res = await fetch('/api/bundles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document: { ...doc, updatedAt: new Date().toISOString() } }),
      });
      const data = (await res.json()) as { filename?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to save bundle');
      setDirtySinceExport(false);
      showToast(`Saved locally to bundles/local/${data.filename}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save bundle locally', 'error');
    }
  }, [doc, setDirtySinceExport, showToast]);

  const handleApproveProposal = useCallback(
    async (proposal: ConceptProposal) => {
      setGeneratingProposalId(proposal.id);
      try {
        const breakdown = await generateConceptBreakdown({
          proposal,
          doc,
          settings: aiSettings,
          bridgeOnline,
        });
        setDoc((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          conceptProposals: prev.conceptProposals.map((p) =>
            p.id === proposal.id ? { ...p, status: 'approved' } : p
          ),
          concepts: [...prev.concepts, breakdown],
        }));
        setSelectedConceptId(breakdown.id);
        showToast(`Confirmed & added concept: ${breakdown.title}`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to generate concept', 'error');
      } finally {
        setGeneratingProposalId(null);
      }
    },
    [aiSettings, bridgeOnline, doc, setDoc, setSelectedConceptId, showToast]
  );

  const handleDismissProposal = useCallback(
    (proposalId: string) => {
      setDoc((prev) => ({
        ...prev,
        conceptProposals: prev.conceptProposals.map((p) =>
          p.id === proposalId ? { ...p, status: 'dismissed' } : p
        ),
      }));
    },
    [setDoc]
  );

  const handleAddCustomProposal = useCallback(
    (title: string, relevance: string) => {
      const next: ConceptProposal = {
        id: createUniqueId('prop-custom'),
        title,
        category: 'Author Pick',
        difficulty: 'intermediate',
        relevance,
        touchedSymbols: [],
        status: 'pending',
      };
      setDoc((prev) => ({ ...prev, conceptProposals: [next, ...prev.conceptProposals] }));
      showToast(`Added "${title}" to confirmation queue`);
    },
    [setDoc, showToast]
  );

  const handleUpdateConcept = useCallback(
    (updated: ConceptBreakdown) => {
      setDoc((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        concepts: prev.concepts.map((c) => (c.id === updated.id ? updated : c)),
      }));
    },
    [setDoc]
  );

  const handleDeleteConcept = useCallback(
    (conceptId: string) => {
      const deletedIndex = doc.concepts.findIndex((c) => c.id === conceptId);
      const deleted = deletedIndex >= 0 ? doc.concepts[deletedIndex] : undefined;
      const remaining = doc.concepts.filter((c) => c.id !== conceptId);
      setDoc((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        concepts: prev.concepts.filter((c) => c.id !== conceptId),
      }));
      if (selectedConceptId === conceptId || !remaining.some((c) => c.id === selectedConceptId)) {
        setSelectedConceptId(remaining[0]?.id ?? null);
      }
      showToast(
        deleted ? `Deleted concept "${deleted.title}"` : 'Deleted concept',
        'info',
        deleted
          ? {
              action: {
                label: 'Undo',
                onClick: () => {
                  if (onUndo) {
                    onUndo();
                  } else {
                    setDoc((prev) => {
                      if (prev.concepts.some((c) => c.id === deleted.id)) return prev;
                      const next = [...prev.concepts];
                      next.splice(Math.min(deletedIndex, next.length), 0, deleted);
                      return {
                        ...prev,
                        updatedAt: new Date().toISOString(),
                        concepts: next,
                      };
                    });
                  }
                  setSelectedConceptId(deleted.id);
                },
              },
            }
          : undefined
      );
    },
    [doc.concepts, onUndo, selectedConceptId, setDoc, setSelectedConceptId, showToast]
  );

  const handleScanProposals = useCallback(async () => {
    setScanningProposals(true);
    try {
      const proposals = await proposeConceptsFromCL({ doc, settings: aiSettings, bridgeOnline });
      if (proposals.length === 0) {
        showToast('No new concept proposals returned.', 'info');
        return;
      }
      setDoc((prev) => ({ ...prev, conceptProposals: [...proposals, ...prev.conceptProposals] }));
      setActiveTab('concepts');
      showToast(`Proposed ${proposals.length} concept(s) — confirm before generating.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not scan for concepts', 'error');
    } finally {
      setScanningProposals(false);
    }
  }, [aiSettings, bridgeOnline, doc, setActiveTab, setDoc, showToast]);

  const handleGenerateTraces = useCallback(async () => {
    setGeneratingTraces(true);
    try {
      const generated = await generateTracesFromCL({ doc, settings: aiSettings, bridgeOnline });
      if (generated.length === 0) {
        showToast('No trace scenarios could be generated.');
        return;
      }
      setDoc((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        traces: [...generated, ...prev.traces],
      }));
      handleSelectTrace(generated[0].id);
      showToast(`Generated ${generated.length} execution trace scenario(s)`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Trace generation failed', 'error');
    } finally {
      setGeneratingTraces(false);
    }
  }, [aiSettings, bridgeOnline, doc, handleSelectTrace, setDoc, showToast]);

  const handleUpdateTrace = useCallback(
    (updated: DebugTrace) => {
      setDoc((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        traces: prev.traces.map((t) => (t.id === updated.id ? updated : t)),
      }));
    },
    [setDoc]
  );

  const handleAddTrace = useCallback(
    (created: DebugTrace) => {
      setDoc((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        traces: [...prev.traces, created],
      }));
      handleSelectTrace(created.id);
      showToast(`Created trace "${created.title}"`, 'success');
    },
    [handleSelectTrace, setDoc, showToast]
  );

  const handleDeleteTrace = useCallback(
    (traceId: string) => {
      const deletedIndex = doc.traces.findIndex((t) => t.id === traceId);
      const deleted = deletedIndex >= 0 ? doc.traces[deletedIndex] : undefined;
      const remaining = doc.traces.filter((t) => t.id !== traceId);
      setDoc((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        traces: prev.traces.filter((t) => t.id !== traceId),
      }));
      if (activeTraceId === traceId || !remaining.some((t) => t.id === activeTraceId)) {
        handleSelectTrace(remaining[0]?.id ?? '');
      }
      showToast(
        deleted ? `Deleted trace "${deleted.title}"` : 'Deleted trace scenario',
        'info',
        deleted
          ? {
              action: {
                label: 'Undo',
                onClick: () => {
                  if (onUndo) {
                    onUndo();
                  } else {
                    setDoc((prev) => {
                      if (prev.traces.some((t) => t.id === deleted.id)) return prev;
                      const next = [...prev.traces];
                      next.splice(Math.min(deletedIndex, next.length), 0, deleted);
                      return {
                        ...prev,
                        updatedAt: new Date().toISOString(),
                        traces: next,
                      };
                    });
                  }
                  handleSelectTrace(deleted.id);
                },
              },
            }
          : undefined
      );
    },
    [activeTraceId, doc.traces, handleSelectTrace, onUndo, setDoc, showToast]
  );

  const handleRunAiRiskAudit = useCallback(async () => {
    setAuditingRisks(true);
    try {
      const findings = await auditAssumptionsWithAI({ doc, settings: aiSettings, bridgeOnline });
      if (findings.length === 0) {
        showToast('AI risk audit found no additional unlogged assumptions.');
        return;
      }
      setDoc((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        assumptions: [...findings, ...(prev.assumptions ?? [])],
      }));
      showToast(`Added ${findings.length} assumption/risk item(s) to audit matrix`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Risk audit failed', 'error');
    } finally {
      setAuditingRisks(false);
    }
  }, [aiSettings, bridgeOnline, doc, setDoc, showToast]);

  const handleUpdateSlides = useCallback(
    (slides: PresentationSlide[]) => {
      setDoc((prev) => ({ ...prev, updatedAt: new Date().toISOString(), presentation: slides }));
    },
    [setDoc]
  );

  return {
    generatingProposalId,
    scanningProposals,
    generatingTraces,
    auditingRisks,
    handleAutoDraft,
    handleSaveToLocalBundles,
    handleApproveProposal,
    handleDismissProposal,
    handleAddCustomProposal,
    handleUpdateConcept,
    handleDeleteConcept,
    handleScanProposals,
    handleGenerateTraces,
    handleUpdateTrace,
    handleAddTrace,
    handleDeleteTrace,
    handleRunAiRiskAudit,
    handleUpdateSlides,
  };
}
