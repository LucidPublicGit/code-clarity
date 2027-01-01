import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileCode2,
  GitFork,
  Upload,
  X,
} from 'lucide-react';
import type {
  AssumptionItem,
  ChangeMapBoundary,
  ClarityDocument,
  CodeAnchor,
  CodeFile,
  QAItem,
} from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import {
  boundaryMatchesFile,
  computeGuidedReadingPath,
  conceptMatchesFile,
  countFileCriticalRisks,
  fileHasFlaggedTodo,
} from '@shared/reviewGuidance';
import { isOpenCriticalRisk, sortRisksActionFirst } from '@shared/riskSemantics';
import { CodeViewport, useCodeViewportNavigation } from './debugger/CodeViewport';
import { DebuggerModals } from './debugger/DebuggerModals';
import { useCompactRailCollapse } from './shell/useIsDesktop';
import {
  buildFileLocalityData,
  fileMatchesAnchor,
  type DiffDisplayMode,
  type FocusedLineState,
  type InlineQaDraft,
  type MobilePane,
} from './debugger/types';
import { DiffControlBar, type DiffGuidedReviewSummary } from './diff/DiffControlBar';
import {
  DiffFileTreePane,
  orderFilesByCategory,
  type DiffFileMeta,
  type FileFilterMode,
} from './diff/DiffFileTreePane';
import { DiffInspectorPane } from './diff/DiffInspectorPane';

export interface DiffBrowserTarget {
  fileId: string;
  line?: number;
  nonce: number;
}

export interface DiffBrowserViewProps {
  doc: ClarityDocument;
  activeFileId?: string | null;
  diffTarget?: DiffBrowserTarget | null;
  shortcutsDisabled?: boolean;
  onOverlayChange?: (open: boolean) => void;
  checkedFileIds?: Set<string>;
  needsFollowUpFileIds?: Set<string>;
  aiProviderLabel?: string;
  isAuthorMode?: boolean;
  onSelectFileId?: (fileId: string) => void;
  onToggleFileReviewed?: (fileId: string) => void;
  onToggleNeedsFollowUp?: (fileId: string) => void;
  onJumpToConcept: (conceptId: string) => void;
  onJumpToQa: (qaId: string) => void;
  onOpenAuditRisks?: () => void;
  onUpdateRiskStatus?: (riskId: string, status: AssumptionItem['status']) => void;
  onUpdateRiskMitigation?: (riskId: string, guardOrMitigation: string) => void;
  onStepInDebugger?: (traceId: string, stepIndex: number) => void;
  onAskAboutCode: (prompt: string, contextLabel: string) => void;
  onAddQaAtLine: (file: CodeFile, lineNumber: number) => void;
  onCreateQaInline?: (item: Omit<QAItem, 'id' | 'createdAt'>) => void;
  onOpenImport?: () => void;
}

function isCriticalBoundary(b: ChangeMapBoundary): boolean {
  return b.severity === 'high';
}

function getDefaultNoteLine(file: CodeFile, selectedLineNumber: number | null): number {
  if (selectedLineNumber && selectedLineNumber > 0) return selectedLineNumber;
  const firstChanged = file.lines.find((line) => line.change !== 'context');
  if (firstChanged) return firstChanged.lineNumber;
  return file.lines[0]?.lineNumber ?? 1;
}

export function DiffBrowserView({
  doc,
  activeFileId,
  diffTarget,
  shortcutsDisabled = false,
  onOverlayChange,
  checkedFileIds,
  needsFollowUpFileIds,
  aiProviderLabel,
  isAuthorMode = false,
  onSelectFileId,
  onToggleFileReviewed,
  onToggleNeedsFollowUp,
  onJumpToConcept,
  onJumpToQa,
  onOpenAuditRisks,
  onUpdateRiskStatus,
  onUpdateRiskMitigation,
  onStepInDebugger,
  onAskAboutCode,
  onAddQaAtLine,
  onCreateQaInline,
  onOpenImport,
}: DiffBrowserViewProps) {
  const [internalFileId, setInternalFileId] = useState<string | null>(
    () => activeFileId ?? orderFilesByCategory(doc.files)[0]?.id ?? null
  );
  const [focusedLine, setFocusedLine] = useState<FocusedLineState | null>(null);
  const [diffMode, setDiffMode] = useState<DiffDisplayMode>('diff');
  const [wrapLines, setWrapLines] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [showLeftRail, setShowLeftRail] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [showRightRail, setShowRightRail] = useState(true);
  const [mobilePane, setMobilePane] = useState<MobilePane>('code');
  const [selectedLineNumber, setSelectedLineNumber] = useState<number | null>(null);

  // In-file search state (⌘F / Ctrl+F)
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Lifted file-tree filter state so [ / ] and Prev/Next navigate filtered files
  const [fileFilterMode, setFileFilterMode] = useState<FileFilterMode>('all');
  const [fileSearchQuery, setFileSearchQuery] = useState('');

  // In-place boundary highlight notice & polite SR status announcements
  const [boundaryNotice, setBoundaryNotice] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  // In-place peek modals & inline note modal
  const [peekConceptId, setPeekConceptId] = useState<string | null>(null);
  const [peekQaId, setPeekQaId] = useState<string | null>(null);
  const [peekRiskId, setPeekRiskId] = useState<string | null>(null);
  const [inlineQaDraft, setInlineQaDraft] = useState<InlineQaDraft | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const lastTargetNonceRef = useRef<number>(-1);
  const prevDocIdRef = useRef<string>(doc.id);
  const focusNonceRef = useRef<number>(1);

  const nextFocusNonce = useCallback(() => {
    focusNonceRef.current += 1;
    return focusNonceRef.current;
  }, []);

  const toggleLeftRail = useCallback(() => {
    setShowLeftRail((prev) => {
      const next = !prev;
      if (next && typeof window !== 'undefined' && window.innerWidth < 1280) {
        setShowRightRail(false);
      }
      return next;
    });
  }, []);

  const toggleRightRail = useCallback(() => {
    setShowRightRail((prev) => {
      const next = !prev;
      if (next && typeof window !== 'undefined' && window.innerWidth < 1280) {
        setShowLeftRail(false);
      }
      return next;
    });
  }, []);

  const collapseLeftRail = useCallback(() => setShowLeftRail(false), []);
  useCompactRailCollapse(showLeftRail, showRightRail, collapseLeftRail);

  // Notify parent when any internal modal is open
  const hasInternalOverlay = Boolean(
    peekConceptId || peekRiskId || peekQaId || inlineQaDraft
  );
  useEffect(() => {
    onOverlayChange?.(hasInternalOverlay);
    return () => onOverlayChange?.(false);
  }, [hasInternalOverlay, onOverlayChange]);

  // Reset transient state when switching documents
  useEffect(() => {
    if (prevDocIdRef.current === doc.id) return;
    prevDocIdRef.current = doc.id;
    setInternalFileId(activeFileId ?? orderFilesByCategory(doc.files)[0]?.id ?? null);
    setFocusedLine(null);
    setSelectedLineNumber(null);
    setSearchOpen(false);
    setSearchQuery('');
    setFileFilterMode('all');
    setFileSearchQuery('');
    setBoundaryNotice(null);
    setLiveAnnouncement('');
    setPeekConceptId(null);
    setPeekQaId(null);
    setPeekRiskId(null);
    setInlineQaDraft(null);
  }, [doc.id, doc.files, activeFileId]);

  // Sync controlled activeFileId prop when provided
  useEffect(() => {
    if (!activeFileId) return;
    if (doc.files.some((f) => f.id === activeFileId)) {
      setInternalFileId(activeFileId);
    }
  }, [activeFileId, doc.files]);

  // Sync external diffTarget jumps
  useEffect(() => {
    if (!diffTarget || diffTarget.nonce === lastTargetNonceRef.current) return;
    lastTargetNonceRef.current = diffTarget.nonce;
    const resolved =
      doc.files.find((f) => f.id === diffTarget.fileId || f.path === diffTarget.fileId) ?? null;
    if (!resolved) return;
    setInternalFileId(resolved.id);
    onSelectFileId?.(resolved.id);
    setFocusedLine(
      diffTarget.line
        ? { fileId: resolved.id, line: diffTarget.line, nonce: diffTarget.nonce }
        : null
    );
    setSelectedLineNumber(diffTarget.line ?? null);
    setMobilePane('code');
  }, [diffTarget, doc.files, onSelectFileId]);

  const activeFile = useMemo(() => {
    if (doc.files.length === 0) return null;
    const targetId = internalFileId ?? activeFileId ?? orderFilesByCategory(doc.files)[0]?.id;
    return doc.files.find((f) => f.id === targetId) ?? orderFilesByCategory(doc.files)[0] ?? doc.files[0];
  }, [doc.files, internalFileId, activeFileId]);

  const allOpenCriticalAssumptions = useMemo(
    () => (doc.assumptions ?? []).filter(isOpenCriticalRisk),
    [doc.assumptions]
  );

  const allSortedAssumptions = useMemo(
    () => sortRisksActionFirst(doc.assumptions ?? []),
    [doc.assumptions]
  );

  const allCriticalBoundaries = useMemo(
    () => (doc.changeMap?.boundaries ?? []).filter(isCriticalBoundary),
    [doc.changeMap?.boundaries]
  );

  // Per-file metadata for left-rail badges & Critical filter
  const fileMetaById = useMemo(() => {
    const map = new Map<string, DiffFileMeta>();
    for (const file of doc.files) {
      const notesCount = doc.qa.filter((q) => fileMatchesAnchor(file, q.anchor)).length;
      const todoCount = (doc.assumptions ?? []).filter(
        (a) => a.status === 'flagged' && fileMatchesAnchor(file, a.anchor)
      ).length;
      map.set(file.id, {
        criticalCount: countFileCriticalRisks(doc, file),
        notesCount,
        hasTodo: todoCount > 0 || fileHasFlaggedTodo(doc, file),
        todoCount,
      });
    }
    return map;
  }, [doc]);

  const effectiveFileFilter: FileFilterMode =
    (fileFilterMode === 'unreviewed' && !checkedFileIds) ||
    (fileFilterMode === 'needs-followup' && !needsFollowUpFileIds)
      ? 'all'
      : fileFilterMode;
  const normalizedFileSearch = fileSearchQuery.trim().toLowerCase();
  const isFileFilterActive = effectiveFileFilter !== 'all' || Boolean(normalizedFileSearch);

  const navigableFiles = useMemo(() => {
    if (!isFileFilterActive) return orderFilesByCategory(doc.files);
    const matched = doc.files.filter((file) => {
      if (effectiveFileFilter === 'critical') {
        const meta = fileMetaById.get(file.id);
        if (!meta || meta.criticalCount === 0) return false;
      } else if (effectiveFileFilter === 'unreviewed' && checkedFileIds) {
        if (checkedFileIds.has(file.id)) return false;
      } else if (effectiveFileFilter === 'needs-followup' && needsFollowUpFileIds) {
        if (checkedFileIds?.has(file.id) || !needsFollowUpFileIds.has(file.id)) return false;
      }

      if (normalizedFileSearch) {
        const pathMatch = file.path.toLowerCase().includes(normalizedFileSearch);
        const categoryMatch = file.category?.toLowerCase().includes(normalizedFileSearch) ?? false;
        if (!pathMatch && !categoryMatch) return false;
      }

      return true;
    });
    return orderFilesByCategory(matched);
  }, [
    isFileFilterActive,
    doc.files,
    effectiveFileFilter,
    fileMetaById,
    checkedFileIds,
    needsFollowUpFileIds,
    normalizedFileSearch,
  ]);

  const guidedPath = useMemo(
    () => computeGuidedReadingPath(doc, checkedFileIds),
    [doc, checkedFileIds]
  );

  const activeGuidedStep = useMemo(
    () => (activeFile ? guidedPath.steps.find((s) => s.file.id === activeFile.id) ?? null : null),
    [guidedPath.steps, activeFile]
  );

  const nextCriticalStep = useMemo(() => {
    const first = guidedPath.nextUnreviewedCriticalFile;
    if (!first) return null;
    if (activeFile && first.file.id === activeFile.id) {
      return (
        guidedPath.steps.find(
          (s) => !s.reviewed && s.criticalRiskCount > 0 && s.file.id !== activeFile.id
        ) ?? null
      );
    }
    return first;
  }, [guidedPath, activeFile]);

  const nextRecommendedStep = useMemo(() => {
    const first = guidedPath.nextRecommendedFile;
    if (!first) return null;
    if (activeFile && first.file.id === activeFile.id) {
      return (
        guidedPath.steps.find((s) => !s.reviewed && s.file.id !== activeFile.id) ?? first
      );
    }
    return first;
  }, [guidedPath, activeFile]);

  const activeFileIndex = useMemo(
    () => (activeFile ? navigableFiles.findIndex((f) => f.id === activeFile.id) : -1),
    [navigableFiles, activeFile]
  );

  const handleSelectFile = useCallback(
    (fileId: string) => {
      setInternalFileId(fileId);
      onSelectFileId?.(fileId);
      setFocusedLine(null);
      setSelectedLineNumber(null);
      setBoundaryNotice(null);
      setMobilePane('code');
      const target = doc.files.find((f) => f.id === fileId);
      if (target) {
        const navIdx = navigableFiles.findIndex((f) => f.id === fileId);
        const label = shortName(target.path) || target.path;
        setLiveAnnouncement(
          navIdx >= 0
            ? `Switched to ${label}, file ${navIdx + 1} of ${navigableFiles.length}`
            : `Switched to ${label}`
        );
      }
    },
    [onSelectFileId, doc.files, navigableFiles]
  );

  const handlePrevFile = useCallback(() => {
    if (navigableFiles.length === 0) return;
    if (activeFileIndex === -1) {
      const last = navigableFiles[navigableFiles.length - 1];
      if (last) handleSelectFile(last.id);
      return;
    }
    if (activeFileIndex <= 0) return;
    const prevFile = navigableFiles[activeFileIndex - 1];
    if (prevFile) handleSelectFile(prevFile.id);
  }, [activeFileIndex, navigableFiles, handleSelectFile]);

  const handleNextFile = useCallback(() => {
    if (navigableFiles.length === 0) return;
    if (activeFileIndex === -1) {
      const first = navigableFiles[0];
      if (first) handleSelectFile(first.id);
      return;
    }
    if (activeFileIndex >= navigableFiles.length - 1) return;
    const nextFile = navigableFiles[activeFileIndex + 1];
    if (nextFile) handleSelectFile(nextFile.id);
  }, [activeFileIndex, navigableFiles, handleSelectFile]);

  const nextUnreviewedFile = useMemo(() => {
    if (!checkedFileIds || navigableFiles.length <= 1) return null;
    const startIdx = activeFileIndex >= 0 ? activeFileIndex : 0;
    for (let offset = 1; offset < navigableFiles.length; offset++) {
      const idx = (startIdx + offset) % navigableFiles.length;
      const candidate = navigableFiles[idx];
      if (candidate && !checkedFileIds.has(candidate.id)) {
        return candidate;
      }
    }
    return null;
  }, [checkedFileIds, navigableFiles, activeFileIndex]);

  const activeFileTraceTarget = useMemo(() => {
    if (!activeFile) return null;
    if (selectedLineNumber !== null) {
      for (const trace of doc.traces) {
        const exactIdx = trace.steps.findIndex(
          (s) =>
            s.fileId === activeFile.id &&
            selectedLineNumber >= s.startLine &&
            selectedLineNumber <= s.endLine
        );
        if (exactIdx !== -1) {
          return { traceId: trace.id, stepIndex: exactIdx, traceTitle: trace.title };
        }
      }
    }
    for (const trace of doc.traces) {
      const stepIndex = trace.steps.findIndex((s) => s.fileId === activeFile.id);
      if (stepIndex !== -1) {
        return { traceId: trace.id, stepIndex, traceTitle: trace.title };
      }
    }
    return null;
  }, [activeFile, doc.traces, selectedLineNumber]);

  const handleSetSearchOpen = useCallback(
    (updater: boolean | ((prev: boolean) => boolean)) => {
      const next = typeof updater === 'function' ? updater(searchOpen) : updater;
      setSearchOpen(next);
      if (next) {
        setMobilePane('code');
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      }
    },
    [searchOpen]
  );

  // Keyboard shortcuts: [ / ] prev/next file, v/f triage, c add note, ⌘F / Ctrl+F find in file, Esc close search
  useEffect(() => {
    if (
      shortcutsDisabled ||
      Boolean(inlineQaDraft) ||
      Boolean(peekConceptId) ||
      Boolean(peekRiskId) ||
      Boolean(peekQaId)
    ) {
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        setMobilePane('code');
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
        return;
      }

      if (e.key === 'Escape' && searchOpen) {
        e.preventDefault();
        setSearchOpen(false);
        return;
      }

      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const lowerKey = e.key.toLowerCase();
      if (e.key === '[') {
        e.preventDefault();
        handlePrevFile();
      } else if (e.key === ']') {
        e.preventDefault();
        handleNextFile();
      } else if (lowerKey === 'v' && activeFile && onToggleFileReviewed) {
        e.preventDefault();
        onToggleFileReviewed(activeFile.id);
      } else if (lowerKey === 'f' && activeFile && onToggleNeedsFollowUp) {
        e.preventDefault();
        onToggleNeedsFollowUp(activeFile.id);
      } else if (lowerKey === 'c' && activeFile) {
        const targetLine =
          selectedLineNumber ??
          (focusedLine && focusedLine.fileId === activeFile.id ? focusedLine.line : null) ??
          getDefaultNoteLine(activeFile, selectedLineNumber);
        e.preventDefault();
        setInlineQaDraft({
          file: activeFile,
          lineNumber: targetLine,
          question: '',
          answer: '',
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutsDisabled,
    inlineQaDraft,
    peekConceptId,
    peekRiskId,
    peekQaId,
    searchOpen,
    handlePrevFile,
    handleNextFile,
    activeFile,
    onToggleFileReviewed,
    onToggleNeedsFollowUp,
    selectedLineNumber,
    focusedLine,
  ]);

  // Locality data for active file (strictly diff-focused: currentStep = null)
  const { inlineAnnotationMap, fileAssumptions, fileQas, risksByLine, qasByLine } = useMemo(
    () => buildFileLocalityData(doc, activeFile, null),
    [doc, activeFile]
  );

  // Shared viewport hunk/split-fold navigation connecting the unified DiffControlBar and CodeViewport
  const viewportNavigation = useCodeViewportNavigation({
    activeFile,
    currentStep: null,
    focusedLine,
    selectedLineNumber,
    diffMode,
    searchOpen,
    searchQuery,
    risksByLine,
    qasByLine,
    onSetFocusedLine: setFocusedLine,
  });

  const fileSortedAssumptions = useMemo(
    () => sortRisksActionFirst(fileAssumptions),
    [fileAssumptions]
  );

  const fileOpenCriticalAssumptions = useMemo(
    () => fileAssumptions.filter(isOpenCriticalRisk),
    [fileAssumptions]
  );

  const fileCriticalBoundaries = useMemo(
    () =>
      activeFile
        ? allCriticalBoundaries.filter((b) => boundaryMatchesFile(b, activeFile))
        : [],
    [activeFile, allCriticalBoundaries]
  );

  const relatedConcepts = useMemo(
    () =>
      activeFile
        ? doc.concepts.filter((concept) => conceptMatchesFile(concept, activeFile))
        : [],
    [doc.concepts, activeFile]
  );

  // CL diff totals
  const { totalAdditions, totalDeletions } = useMemo(() => {
    let additions = 0;
    let deletions = 0;
    for (const file of doc.files) {
      additions += file.additions;
      deletions += file.deletions;
    }
    return { totalAdditions: additions, totalDeletions: deletions };
  }, [doc.files]);

  const reviewedCount = useMemo(
    () =>
      checkedFileIds
        ? navigableFiles.filter((f) => checkedFileIds.has(f.id)).length
        : undefined,
    [checkedFileIds, navigableFiles]
  );

  const needsFollowUpCount = useMemo(
    () =>
      needsFollowUpFileIds
        ? doc.files.filter((f) => needsFollowUpFileIds.has(f.id) && !checkedFileIds?.has(f.id)).length
        : undefined,
    [needsFollowUpFileIds, checkedFileIds, doc.files]
  );

  const totalCriticalCount = allOpenCriticalAssumptions.length + allCriticalBoundaries.length;
  const totalTodoCount = useMemo(
    () => allOpenCriticalAssumptions.filter((a) => a.status === 'flagged').length,
    [allOpenCriticalAssumptions]
  );
  const hasAnyTodo = totalTodoCount > 0;
  const nextCriticalHasTodo = Boolean(
    nextCriticalStep && fileMetaById.get(nextCriticalStep.file.id)?.hasTodo
  );

  const guidedReviewSummary = useMemo<DiffGuidedReviewSummary | null>(() => {
    if (guidedPath.totalCount === 0) return null;
    let smartNext: DiffGuidedReviewSummary['smartNext'] = null;
    if (nextCriticalStep) {
      smartNext = {
        kind: 'critical',
        fileId: nextCriticalStep.file.id,
        fileName: shortName(nextCriticalStep.file.path) || nextCriticalStep.file.path,
        riskCount: nextCriticalStep.criticalRiskCount,
        hasTodo: nextCriticalHasTodo,
      };
    } else if (nextRecommendedStep && nextRecommendedStep.file.id !== activeFile?.id) {
      smartNext = {
        kind: 'recommended',
        fileId: nextRecommendedStep.file.id,
        fileName: shortName(nextRecommendedStep.file.path) || nextRecommendedStep.file.path,
        estimatedMinutes: nextRecommendedStep.estimatedMinutes,
      };
    } else if (nextUnreviewedFile) {
      smartNext = {
        kind: 'unreviewed',
        fileId: nextUnreviewedFile.id,
        fileName: shortName(nextUnreviewedFile.path) || nextUnreviewedFile.path,
      };
    }

    return {
      totalCount: guidedPath.totalCount,
      remainingMinutes: guidedPath.remainingMinutes,
      isRemainingOverBudget: guidedPath.isRemainingOverBudget,
      activeStepOrder: activeGuidedStep?.order,
      activeStepMinutes: activeGuidedStep?.estimatedMinutes,
      smartNext,
      allReviewed: Boolean(guidedPath.totalCount > 0 && !guidedPath.nextRecommendedFile),
    };
  }, [
    guidedPath,
    activeGuidedStep,
    nextCriticalStep,
    nextCriticalHasTodo,
    nextRecommendedStep,
    nextUnreviewedFile,
    activeFile?.id,
  ]);
  const activeFileCriticalCount =
    fileOpenCriticalAssumptions.length + fileCriticalBoundaries.length;
  const activeFileReviewed = Boolean(activeFile && checkedFileIds?.has(activeFile.id));
  const activeFileNeedsFollowUp = Boolean(
    activeFile && !activeFileReviewed && needsFollowUpFileIds?.has(activeFile.id)
  );

  const peekConcept = peekConceptId
    ? doc.concepts.find((c) => c.id === peekConceptId) ?? null
    : null;
  const peekQa = peekQaId ? doc.qa.find((q) => q.id === peekQaId) ?? null : null;
  const peekRisk = peekRiskId
    ? (doc.assumptions ?? []).find((a) => a.id === peekRiskId) ?? null
    : null;

  const handleFocusCritical = useCallback(() => {
    setShowRightRail(true);
    setMobilePane('inspector');
  }, []);

  const handleAskAboutActiveFile = useCallback(() => {
    if (!activeFile) return;
    const fileName = shortName(activeFile.path) || activeFile.path;
    const contextLabel = selectedLineNumber ? `${fileName}:${selectedLineNumber}` : fileName;
    const prompt = selectedLineNumber
      ? `Review the changes in ${activeFile.path} around line ${selectedLineNumber} (+${activeFile.additions} / -${activeFile.deletions}). Explain what changed, key risks, and anything subtle to watch out for.`
      : `Review the diff in ${activeFile.path} (+${activeFile.additions} / -${activeFile.deletions}). Summarize what changed, key risks, and edge cases to check.`;
    onAskAboutCode(prompt, contextLabel);
  }, [activeFile, selectedLineNumber, onAskAboutCode]);

  const handleSelectCriticalRisk = useCallback(
    (risk: AssumptionItem) => {
      const targetFile =
        doc.files.find((f) => fileMatchesAnchor(f, risk.anchor)) ?? activeFile;
      if (targetFile) {
        if (targetFile.id !== activeFile?.id) {
          setInternalFileId(targetFile.id);
          onSelectFileId?.(targetFile.id);
        }
        if (risk.anchor?.startLine) {
          setFocusedLine({
            fileId: targetFile.id,
            line: risk.anchor.startLine,
            nonce: nextFocusNonce(),
          });
          setSelectedLineNumber(risk.anchor.startLine);
        }
        setMobilePane('code');
      }
      setPeekRiskId(risk.id);
    },
    [doc.files, activeFile, onSelectFileId, nextFocusNonce]
  );

  const handleSelectBoundary = useCallback(
    (boundary: ChangeMapBoundary) => {
      const matchedFile = doc.files.find((f) => boundaryMatchesFile(boundary, f));
      const boundaryLabel = `${boundary.from} → ${boundary.to}`;
      if (matchedFile) {
        const label = shortName(matchedFile.path) || matchedFile.path;
        if (matchedFile.id !== activeFile?.id) {
          handleSelectFile(matchedFile.id);
          setBoundaryNotice(`Boundary "${boundaryLabel}" in ${label}`);
          setLiveAnnouncement(`Switched to ${label} for boundary ${boundaryLabel}`);
          return;
        }
        // Already viewing matchedFile: stay in Diff Browser and focus the first changed line
        const focusLineNum = getDefaultNoteLine(matchedFile, null);
        setFocusedLine({
          fileId: matchedFile.id,
          line: focusLineNum,
          nonce: nextFocusNonce(),
        });
        setSelectedLineNumber(focusLineNum);
        setMobilePane('code');
        const msg = `Viewing boundary "${boundaryLabel}" in ${label} (line ${focusLineNum})`;
        setBoundaryNotice(msg);
        setLiveAnnouncement(msg);
        return;
      }
      if (onOpenAuditRisks) {
        onOpenAuditRisks();
      }
    },
    [doc.files, activeFile?.id, handleSelectFile, nextFocusNonce, onOpenAuditRisks]
  );

  const handleSelectNote = useCallback(
    (qa: QAItem) => {
      const targetFile =
        doc.files.find((f) => fileMatchesAnchor(f, qa.anchor)) ?? activeFile;
      if (targetFile) {
        if (targetFile.id !== activeFile?.id) {
          setInternalFileId(targetFile.id);
          onSelectFileId?.(targetFile.id);
        }
        if (qa.anchor?.startLine) {
          setFocusedLine({
            fileId: targetFile.id,
            line: qa.anchor.startLine,
            nonce: nextFocusNonce(),
          });
          setSelectedLineNumber(qa.anchor.startLine);
        }
        setMobilePane('code');
      }
      setPeekQaId(qa.id);
    },
    [doc.files, activeFile, onSelectFileId, nextFocusNonce]
  );

  const handleAddNoteForActiveFile = useCallback(() => {
    if (!activeFile) return;
    const lineNumber = getDefaultNoteLine(activeFile, selectedLineNumber);
    setInlineQaDraft({
      file: activeFile,
      lineNumber,
      question: '',
      answer: '',
    });
  }, [activeFile, selectedLineNumber]);

  const handleOpenInlineQa = useCallback(
    (
      draftOrFile: InlineQaDraft | CodeFile,
      lineNumber?: number,
      options?: { endLine?: number; hunkHeader?: string }
    ) => {
      if ('lineNumber' in draftOrFile && 'file' in draftOrFile) {
        setInlineQaDraft(draftOrFile);
      } else if (typeof lineNumber === 'number') {
        setInlineQaDraft({
          file: draftOrFile,
          lineNumber,
          endLine: options?.endLine,
          hunkHeader: options?.hunkHeader,
          question: '',
          answer: '',
        });
      }
    },
    []
  );

  const handleSaveInlineQa = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!inlineQaDraft || !inlineQaDraft.question.trim()) return;
      if (onCreateQaInline) {
        const trimmedAnswer = isAuthorMode ? inlineQaDraft.answer.trim() : '';
        const isMultiLine =
          typeof inlineQaDraft.endLine === 'number' &&
          inlineQaDraft.endLine > inlineQaDraft.lineNumber;
        const fileShortName = shortName(inlineQaDraft.file.path);
        const anchor: CodeAnchor = {
          fileId: inlineQaDraft.file.id,
          filePath: inlineQaDraft.file.path,
          startLine: inlineQaDraft.lineNumber,
          ...(isMultiLine ? { endLine: inlineQaDraft.endLine } : {}),
          label: isMultiLine
            ? `${fileShortName}:L${inlineQaDraft.lineNumber}-${inlineQaDraft.endLine}`
            : `${fileShortName}:${inlineQaDraft.lineNumber}`,
        };
        onCreateQaInline({
          question: inlineQaDraft.question.trim(),
          askedBy: isAuthorMode ? doc.author : 'Reviewer',
          role: isAuthorMode ? 'author' : 'local',
          status: trimmedAnswer ? 'answered' : 'unanswered',
          tags: isMultiLine ? ['code-anchored', 'hunk-anchored'] : ['code-anchored'],
          anchor,
          answer: trimmedAnswer || undefined,
        });
      } else {
        onAddQaAtLine(inlineQaDraft.file, inlineQaDraft.lineNumber);
      }
      setInlineQaDraft(null);
    },
    [inlineQaDraft, onCreateQaInline, isAuthorMode, doc.author, onAddQaAtLine]
  );

  const handleJumpToAnchor = useCallback(
    (anchor: CodeAnchor) => {
      setPeekConceptId(null);
      setPeekQaId(null);
      setPeekRiskId(null);
      if (anchor.stepId && onStepInDebugger) {
        const preferredTrace = anchor.traceId
          ? doc.traces.find((t) => t.id === anchor.traceId)
          : undefined;
        const candidateTraces = preferredTrace
          ? [preferredTrace, ...doc.traces.filter((t) => t.id !== preferredTrace.id)]
          : doc.traces;
        for (const trace of candidateTraces) {
          const stepIndex = trace.steps.findIndex((s) => s.id === anchor.stepId);
          if (stepIndex !== -1) {
            onStepInDebugger(trace.id, stepIndex);
            return;
          }
        }
      }
      const resolvedFile = doc.files.find((f) => fileMatchesAnchor(f, anchor));
      if (resolvedFile) {
        setInternalFileId(resolvedFile.id);
        onSelectFileId?.(resolvedFile.id);
        setFocusedLine(
          anchor.startLine
            ? {
                fileId: resolvedFile.id,
                line: anchor.startLine,
                nonce: nextFocusNonce(),
              }
            : null
        );
        setSelectedLineNumber(anchor.startLine ?? null);
        setMobilePane('code');
        return;
      }
      if (anchor.conceptId) {
        onJumpToConcept(anchor.conceptId);
      }
    },
    [doc.files, doc.traces, onStepInDebugger, onSelectFileId, nextFocusNonce, onJumpToConcept]
  );

  const workbenchGridClass =
    showLeftRail && showRightRail
      ? 'lg:grid-cols-[216px_minmax(0,1fr)_316px] xl:grid-cols-[228px_minmax(0,1fr)_332px]'
      : showLeftRail
        ? 'lg:grid-cols-[216px_minmax(0,1fr)] xl:grid-cols-[228px_minmax(0,1fr)]'
        : showRightRail
          ? 'lg:grid-cols-[minmax(0,1fr)_316px] xl:grid-cols-[minmax(0,1fr)_332px]'
          : 'lg:grid-cols-1';

  if (doc.files.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-8 bg-[var(--cc-bg-canvas)] text-center">
        <div className="max-w-md space-y-3">
          <div className="w-11 h-11 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] flex items-center justify-center mx-auto">
            <FileCode2 className="w-5 h-5 text-[var(--cc-text-muted)]" />
          </div>
          <h2 className="font-display text-base font-semibold text-[var(--cc-text-primary)]">
            No files loaded in this changelist
          </h2>
          <p className="text-xs text-[var(--cc-text-muted)] leading-relaxed">
            {onOpenImport
              ? 'Load a Git, Perforce, or GitHub PR diff to inspect changed files, critical risks, and anchored notes.'
              : 'This briefing does not include any diff files to inspect.'}
          </p>
          {onOpenImport && (
            <button
              type="button"
              onClick={onOpenImport}
              className="cc-btn-primary cc-touch-pill inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              Load Changelist
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[var(--cc-bg-canvas)] overflow-hidden relative">
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        data-diff-live-status="true"
      >
        {liveAnnouncement}
      </div>

      <DiffControlBar
        activeFile={activeFile}
        activeFileIndex={activeFileIndex}
        fileCount={navigableFiles.length}
        totalAdditions={totalAdditions}
        totalDeletions={totalDeletions}
        reviewedCount={reviewedCount}
        criticalCount={totalCriticalCount}
        todoCount={totalTodoCount}
        hasTodo={hasAnyTodo}
        activeFileCriticalCount={activeFileCriticalCount}
        activeFileNotesCount={fileQas.length}
        aiProviderLabel={aiProviderLabel}
        showLeftRail={showLeftRail}
        showRightRail={showRightRail}
        mobilePane={mobilePane}
        guidedReview={guidedReviewSummary}
        viewportToolbar={{
          activeFileReviewed,
          activeFileNeedsFollowUp,
          needsFollowUpCount,
          canToggleFileReviewed: Boolean(onToggleFileReviewed),
          diffMode: viewportNavigation.effectiveDiffMode,
          wrapLines,
          hunkCount: viewportNavigation.activeHunkIndices.length,
          currentHunkIndex: viewportNavigation.currentHunkIndex,
          hunks: viewportNavigation.fileHunks,
          activeHunkHeaderIndex: viewportNavigation.activeHunkHeaderIndex,
          foldSplitUnchanged: viewportNavigation.isSplitFolded,
          canFoldSplit: viewportNavigation.canFoldSplit,
          searchOpen,
          searchInputRef,
          onToggleFileReviewed,
          onToggleNeedsFollowUp,
          onJumpHunk: viewportNavigation.jumpHunk,
          onJumpToHunkHeader: viewportNavigation.jumpToHunkHeader,
          onToggleFoldSplit: viewportNavigation.toggleFoldSplit,
          onSetDiffMode: setDiffMode,
          onToggleWrapLines: () => setWrapLines((v) => !v),
          onSetSearchOpen: handleSetSearchOpen,
        }}
        onToggleLeftRail={toggleLeftRail}
        onToggleRightRail={toggleRightRail}
        onSelectMobilePane={setMobilePane}
        onPrevFile={handlePrevFile}
        onNextFile={handleNextFile}
        onSelectFile={handleSelectFile}
        traceTarget={activeFileTraceTarget}
        onStepInDebugger={onStepInDebugger}
        onFocusCritical={handleFocusCritical}
        onAskAboutActiveFile={handleAskAboutActiveFile}
      />

      {boundaryNotice && (
        <div
          role="status"
          data-boundary-notice="true"
          className="shrink-0 px-3 py-1.5 border-b border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-text-primary)] flex items-center justify-between gap-2 text-xs"
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <GitFork className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0" />
            <span className="truncate font-medium">{boundaryNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setBoundaryNotice(null)}
            aria-label="Dismiss boundary notice"
            className="min-h-[24px] min-w-[24px] inline-flex items-center justify-center rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Collapsible 3-Pane Diff Browser Workbench */}
      <div
        className={`flex-1 min-h-0 grid grid-cols-1 ${workbenchGridClass} lg:divide-x divide-[var(--cc-border-subtle)] overflow-hidden`}
      >
        <DiffFileTreePane
          files={doc.files}
          activeFile={activeFile}
          checkedFileIds={checkedFileIds}
          needsFollowUpFileIds={needsFollowUpFileIds}
          fileMetaById={fileMetaById}
          showLeftRail={showLeftRail}
          mobilePane={mobilePane}
          panelId="diff-pane-files"
          tabId="diff-pane-tab-files"
          filterMode={fileFilterMode}
          searchQuery={fileSearchQuery}
          onFilterModeChange={setFileFilterMode}
          onSearchQueryChange={setFileSearchQuery}
          onSelectFile={handleSelectFile}
        />

        <CodeViewport
          activeFile={activeFile}
          activeTraceId=""
          currentStep={null}
          safeStepIdx={0}
          manualFileId={activeFile?.id ?? null}
          focusedLine={focusedLine}
          diffMode={diffMode}
          wrapLines={wrapLines}
          spotlightEnabled={false}
          hideDebuggerControls={true}
          toolbarMode="integrated"
          navigation={viewportNavigation}
          shortcutsDisabled={shortcutsDisabled || hasInternalOverlay}
          mobilePane={mobilePane}
          panelId="diff-pane-code"
          tabId="diff-pane-tab-code"
          selectedLineNumber={selectedLineNumber}
          activeFileReviewed={activeFileReviewed}
          activeFileNeedsFollowUp={activeFileNeedsFollowUp}
          needsFollowUpCount={needsFollowUpCount}
          canToggleFileReviewed={Boolean(onToggleFileReviewed)}
          searchOpen={searchOpen}
          searchQuery={searchQuery}
          searchInputRef={searchInputRef}
          inlineAnnotationMap={inlineAnnotationMap}
          risksByLine={risksByLine}
          qasByLine={qasByLine}
          onToggleFileReviewed={onToggleFileReviewed}
          onToggleNeedsFollowUp={onToggleNeedsFollowUp}
          onJumpToActiveStep={() => setFocusedLine(null)}
          onSetFocusedLine={setFocusedLine}
          onSetDiffMode={setDiffMode}
          onToggleWrapLines={() => setWrapLines((v) => !v)}
          onToggleSpotlight={() => {}}
          onSelectMobilePane={setMobilePane}
          onSelectLineNumber={setSelectedLineNumber}
          onSetSearchOpen={handleSetSearchOpen}
          onSetSearchQuery={setSearchQuery}
          onPeekRisk={setPeekRiskId}
          onPeekQa={setPeekQaId}
          onAskAboutCode={onAskAboutCode}
          onOpenInlineQa={handleOpenInlineQa}
        />

        <DiffInspectorPane
          doc={doc}
          activeFile={activeFile}
          activeFileReviewed={activeFileReviewed}
          activeFileNeedsFollowUp={activeFileNeedsFollowUp}
          canToggleFileReviewed={Boolean(onToggleFileReviewed)}
          aiProviderLabel={aiProviderLabel}
          fileCriticalAssumptions={fileSortedAssumptions}
          allCriticalAssumptions={allSortedAssumptions}
          fileCriticalBoundaries={fileCriticalBoundaries}
          allCriticalBoundaries={allCriticalBoundaries}
          fileNotes={fileQas}
          relatedConcepts={relatedConcepts}
          selectedLineNumber={selectedLineNumber}
          showRightRail={showRightRail}
          mobilePane={mobilePane}
          panelId="diff-pane-inspector"
          tabId="diff-pane-tab-inspector"
          onSelectFileId={handleSelectFile}
          onToggleFileReviewed={onToggleFileReviewed}
          onToggleNeedsFollowUp={onToggleNeedsFollowUp}
          onAskAboutCode={onAskAboutCode}
          onSelectCriticalRisk={handleSelectCriticalRisk}
          onSelectBoundary={handleSelectBoundary}
          onOpenAuditRisks={onOpenAuditRisks}
          onUpdateRiskStatus={onUpdateRiskStatus}
          onSelectNote={handleSelectNote}
          onJumpToQa={onJumpToQa}
          onAddNoteForActiveFile={handleAddNoteForActiveFile}
          onPeekConcept={setPeekConceptId}
        />
      </div>

      <DebuggerModals
        docId={doc.id}
        isAuthorMode={isAuthorMode}
        peekConcept={peekConcept}
        peekRisk={peekRisk}
        peekQa={peekQa}
        inlineQaDraft={inlineQaDraft}
        onCloseConcept={() => setPeekConceptId(null)}
        onCloseRisk={() => setPeekRiskId(null)}
        onCloseQa={() => setPeekQaId(null)}
        onCloseInlineQa={() => setInlineQaDraft(null)}
        onChangeInlineQa={setInlineQaDraft}
        onSaveInlineQa={handleSaveInlineQa}
        onJumpToConcept={onJumpToConcept}
        onJumpToQa={onJumpToQa}
        onJumpToAnchor={handleJumpToAnchor}
        onOpenAuditRisks={onOpenAuditRisks}
        onUpdateRiskStatus={onUpdateRiskStatus}
        onUpdateRiskMitigation={onUpdateRiskMitigation}
      />
    </div>
  );
}
