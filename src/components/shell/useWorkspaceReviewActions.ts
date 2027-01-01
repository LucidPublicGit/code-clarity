import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type {
  AISettings,
  AssumptionItem,
  ClarityDocument,
  CodeAnchor,
  CodeFile,
  FileReviewStatus,
  QAItem,
} from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import { anchorMatchesFile } from '@shared/reviewGuidance';
import { summarizeRiskDispositions } from '@shared/riskSemantics';
import { answerQAWithAI } from '@/lib/aiClient';
import type { ReviewSessionState } from '@/components/ReviewReadinessView';
import type { TabId } from '@/lib/workspaceShell';
import type { ShowToastOptions, ToastTone } from './ToastBanner';

export interface UseWorkspaceReviewActionsParams {
  doc: ClarityDocument;
  isAuthorMode: boolean;
  aiSettings: AISettings;
  bridgeOnline: boolean;
  reviewSession: ReviewSessionState;
  setReviewSession: Dispatch<SetStateAction<ReviewSessionState>>;
  updateDoc: (updater: (prev: ClarityDocument) => ClarityDocument) => void;
  setHighlightedQaId: (id: string | null) => void;
  onUndo?: () => void;
  showToast: (message: string, tone?: ToastTone, options?: ShowToastOptions) => void;
  touchUpdatedAt?: boolean;
}

function normalizeAnswerBlocks(blocks: QAItem['answerBlocks']): QAItem['answerBlocks'] {
  return Array.isArray(blocks) && blocks.length > 0 ? blocks : undefined;
}

function stripBasicMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?|```/g, ''))
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveAnchorFromContextLabel(
  contextLabel: string | undefined,
  files: CodeFile[]
): CodeAnchor | undefined {
  const trimmed = contextLabel?.trim();
  if (!trimmed) return undefined;

  const lineMatch = trimmed.match(/^(.*?):(\d+)(?:-(\d+))?$/);
  const filePart = lineMatch ? lineMatch[1].trim() : trimmed;
  const startLine = lineMatch ? Number.parseInt(lineMatch[2], 10) : undefined;
  const endLine = lineMatch?.[3] ? Number.parseInt(lineMatch[3], 10) : undefined;
  const validStartLine =
    startLine !== undefined && Number.isFinite(startLine) && startLine > 0 ? startLine : undefined;
  const validEndLine =
    validStartLine !== undefined &&
    endLine !== undefined &&
    Number.isFinite(endLine) &&
    endLine >= validStartLine
      ? endLine
      : undefined;

  const matchedFile = filePart
    ? files.find((f) => anchorMatchesFile({ filePath: filePart, label: trimmed }, f))
    : undefined;

  if (matchedFile) {
    return {
      fileId: matchedFile.id,
      filePath: matchedFile.path,
      ...(validStartLine !== undefined ? { startLine: validStartLine } : {}),
      ...(validEndLine !== undefined ? { endLine: validEndLine } : {}),
      label: trimmed,
    };
  }

  return { label: trimmed };
}

export function useWorkspaceReviewActions({
  doc,
  isAuthorMode,
  aiSettings,
  bridgeOnline,
  reviewSession,
  setReviewSession,
  updateDoc,
  setHighlightedQaId,
  onUndo,
  showToast,
  touchUpdatedAt = true,
}: UseWorkspaceReviewActionsParams) {
  const [answeringQaId, setAnsweringQaId] = useState<string | null>(null);

  const stamp = useCallback(
    () => (touchUpdatedAt ? { updatedAt: new Date().toISOString() } : {}),
    [touchUpdatedAt]
  );

  const handleAddQa = useCallback(
    (item: Omit<QAItem, 'id' | 'createdAt'>) => {
      const normalizedBlocks = normalizeAnswerBlocks(item.answerBlocks);
      const { answerBlocks: _discardBlocks, ...rest } = item;
      const created: QAItem = {
        ...rest,
        status: normalizedBlocks ? 'answered' : rest.status,
        ...(normalizedBlocks ? { answerBlocks: normalizedBlocks } : {}),
        id: createUniqueId('qa'),
        createdAt: new Date().toISOString(),
      };
      updateDoc((prev) => ({
        ...prev,
        ...stamp(),
        qa: [created, ...prev.qa],
      }));
      setHighlightedQaId(created.id);
      showToast(
        isAuthorMode ? 'Added to CL Q&A' : 'Saved to your local reviewer session',
        isAuthorMode ? 'info' : 'success'
      );
    },
    [isAuthorMode, setHighlightedQaId, showToast, stamp, updateDoc]
  );

  const handleUpdateQa = useCallback(
    (qaId: string, patch: Partial<QAItem>) => {
      const hasAnswerBlocksPatch = Object.prototype.hasOwnProperty.call(patch, 'answerBlocks');
      updateDoc((prev) => ({
        ...prev,
        ...stamp(),
        qa: prev.qa.map((item) => {
          if (item.id !== qaId) return item;
          const merged: QAItem = { ...item, ...patch };
          if (hasAnswerBlocksPatch) {
            const nextBlocks = normalizeAnswerBlocks(patch.answerBlocks);
            if (nextBlocks) {
              merged.answerBlocks = nextBlocks;
            } else {
              delete merged.answerBlocks;
            }
          }
          if (merged.answer === undefined) {
            delete merged.answer;
          }
          return merged;
        }),
      }));
      showToast('Updated Q&A entry');
    },
    [showToast, stamp, updateDoc]
  );

  const handleDeleteQa = useCallback(
    (qaId: string) => {
      const deletedIndex = doc.qa.findIndex((item) => item.id === qaId);
      const deleted = deletedIndex >= 0 ? doc.qa[deletedIndex] : undefined;
      updateDoc((prev) => ({
        ...prev,
        ...stamp(),
        qa: prev.qa.filter((item) => item.id !== qaId),
      }));
      showToast(
        'Removed Q&A thread',
        'info',
        deleted
          ? {
              action: {
                label: 'Undo',
                onClick: () => {
                  if (onUndo && isAuthorMode) {
                    onUndo();
                  } else {
                    updateDoc((prev) => {
                      if (prev.qa.some((item) => item.id === deleted.id)) return prev;
                      const next = [...prev.qa];
                      next.splice(Math.min(deletedIndex, next.length), 0, deleted);
                      return { ...prev, ...stamp(), qa: next };
                    });
                  }
                  setHighlightedQaId(deleted.id);
                },
              },
            }
          : undefined
      );
    },
    [doc.qa, isAuthorMode, onUndo, setHighlightedQaId, showToast, stamp, updateDoc]
  );

  const handleAskAiToAnswer = useCallback(
    async (qa: QAItem) => {
      setAnsweringQaId(qa.id);
      try {
        const answer = await answerQAWithAI({
          qa,
          doc,
          settings: aiSettings,
          bridgeOnline,
        });
        const trimmedAnswer = answer.trim();
        updateDoc((prev) => ({
          ...prev,
          ...stamp(),
          qa: prev.qa.map((item) => {
            if (item.id !== qa.id) return item;
            const hasAiTag = item.tags.some((t) => t.toLowerCase() === 'ai-assisted');
            return {
              ...item,
              answer: trimmedAnswer || answer,
              status: 'answered',
              tags: hasAiTag ? item.tags : [...item.tags, 'ai-assisted'],
            };
          }),
        }));
        showToast('AI answer drafted', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'AI answer failed', 'error');
      } finally {
        setAnsweringQaId(null);
      }
    },
    [aiSettings, bridgeOnline, doc, showToast, stamp, updateDoc]
  );

  const handleTogglePin = useCallback(
    (qaId: string) => {
      updateDoc((prev) => ({
        ...prev,
        qa: prev.qa.map((q) => (q.id === qaId ? { ...q, pinned: !q.pinned } : q)),
      }));
    },
    [updateDoc]
  );

  const handlePromoteRisk = useCallback(
    (
      statement: string,
      guard: string,
      contextLabel?: string,
      status: AssumptionItem['status'] = 'unverified',
      severity: AssumptionItem['severity'] = 'medium'
    ) => {
      const cleanStatement = stripBasicMarkdown(statement) || 'AI-flagged risk';
      const cleanGuard = stripBasicMarkdown(guard) || 'Needs explicit verification during review.';
      updateDoc((prev) => ({
        ...prev,
        ...stamp(),
        assumptions: [
          {
            id: createUniqueId('asm-chat'),
            statement: cleanStatement,
            category: 'state',
            severity,
            ifViolated: 'Edge-case finding flagged during AI review exploration.',
            guardOrMitigation: cleanGuard,
            status,
            anchor: resolveAnchorFromContextLabel(contextLabel, prev.files),
          },
          ...(prev.assumptions ?? []),
        ],
      }));
      showToast('Logged AI finding to Audit & Risk Matrix', 'success');
    },
    [showToast, stamp, updateDoc]
  );

  const handleUpdateRiskStatus = useCallback(
    (riskId: string, status: AssumptionItem['status']) => {
      updateDoc((prev) => ({
        ...prev,
        ...stamp(),
        assumptions: (prev.assumptions ?? []).map((a) =>
          a.id === riskId ? { ...a, status } : a
        ),
      }));
    },
    [stamp, updateDoc]
  );

  const handleUpdateRiskMitigation = useCallback(
    (riskId: string, guardOrMitigation: string) => {
      updateDoc((prev) => ({
        ...prev,
        ...stamp(),
        assumptions: (prev.assumptions ?? []).map((a) =>
          a.id === riskId ? { ...a, guardOrMitigation } : a
        ),
      }));
    },
    [stamp, updateDoc]
  );

  const checkedFileSet = useMemo(
    () => new Set(reviewSession.checkedFileIds),
    [reviewSession.checkedFileIds]
  );
  const needsFollowUpFileSet = useMemo(
    () => new Set(reviewSession.needsFollowUpFileIds ?? []),
    [reviewSession.needsFollowUpFileIds]
  );
  const checkedConceptSet = useMemo(
    () => new Set(reviewSession.checkedConceptIds),
    [reviewSession.checkedConceptIds]
  );

  const toggleReviewedFile = useCallback(
    (fileId: string) => {
      setReviewSession((prev) => {
        const isReviewed = prev.checkedFileIds.includes(fileId);
        if (isReviewed) {
          return {
            ...prev,
            checkedFileIds: prev.checkedFileIds.filter((id) => id !== fileId),
          };
        }
        return {
          ...prev,
          checkedFileIds: [...prev.checkedFileIds, fileId],
          needsFollowUpFileIds: (prev.needsFollowUpFileIds ?? []).filter((id) => id !== fileId),
        };
      });
    },
    [setReviewSession]
  );

  const toggleNeedsFollowUpFile = useCallback(
    (fileId: string) => {
      setReviewSession((prev) => {
        const currentFollowUp = prev.needsFollowUpFileIds ?? [];
        const isFlagged = currentFollowUp.includes(fileId);
        if (isFlagged) {
          return {
            ...prev,
            needsFollowUpFileIds: currentFollowUp.filter((id) => id !== fileId),
          };
        }
        return {
          ...prev,
          checkedFileIds: prev.checkedFileIds.filter((id) => id !== fileId),
          needsFollowUpFileIds: [...currentFollowUp, fileId],
        };
      });
    },
    [setReviewSession]
  );

  const setFileReviewStatus = useCallback(
    (fileId: string, status: FileReviewStatus) => {
      setReviewSession((prev) => {
        const nextChecked = prev.checkedFileIds.filter((id) => id !== fileId);
        const nextFollowUp = (prev.needsFollowUpFileIds ?? []).filter((id) => id !== fileId);
        if (status === 'reviewed') {
          nextChecked.push(fileId);
        } else if (status === 'needs-followup') {
          nextFollowUp.push(fileId);
        }
        return {
          ...prev,
          checkedFileIds: nextChecked,
          needsFollowUpFileIds: nextFollowUp,
        };
      });
    },
    [setReviewSession]
  );

  const toggleReviewedConcept = useCallback(
    (conceptId: string) => {
      setReviewSession((prev) => ({
        ...prev,
        checkedConceptIds: prev.checkedConceptIds.includes(conceptId)
          ? prev.checkedConceptIds.filter((id) => id !== conceptId)
          : [...prev.checkedConceptIds, conceptId],
      }));
    },
    [setReviewSession]
  );

  const riskSummary = useMemo(
    () => summarizeRiskDispositions(doc.assumptions),
    [doc.assumptions]
  );

  const auditBadgeTone: 'danger' | 'signal' = riskSummary.todoCount > 0 ? 'danger' : 'signal';

  const tabBadges = useMemo<Record<TabId, number>>(() => {
    const pendingProposalsCount = doc.conceptProposals.filter((p) => p.status === 'pending').length;
    const unansweredQaCount = doc.qa.filter((q) => q.status === 'unanswered').length;
    return {
      overview: 0,
      concepts: isAuthorMode ? pendingProposalsCount : 0,
      flow: 0,
      diff: 0,
      debugger: 0,
      audit: riskSummary.openCriticalCount,
      qa: unansweredQaCount,
    };
  }, [doc.conceptProposals, doc.qa, isAuthorMode, riskSummary.openCriticalCount]);

  return {
    answeringQaId,
    checkedFileSet,
    needsFollowUpFileSet,
    checkedConceptSet,
    tabBadges,
    auditBadgeTone,
    handleAddQa,
    handleUpdateQa,
    handleDeleteQa,
    handleAskAiToAnswer,
    handleTogglePin,
    handlePromoteRisk,
    handleUpdateRiskStatus,
    handleUpdateRiskMitigation,
    toggleReviewedFile,
    toggleNeedsFollowUpFile,
    setFileReviewStatus,
    toggleReviewedConcept,
  };
}
