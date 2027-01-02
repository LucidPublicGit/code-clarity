import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileCode2,
  FileDiff,
  Link2,
  Pencil,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ClarityDocument,
  CodeFile,
  ConceptBreakdown,
  DebugTrace,
  TraceStep,
} from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { highlightLine } from '@/lib/highlight';
import { renderInlineMarkdown, RichProse } from '@/lib/markdown';
import { useReadingDepth } from '@/lib/readingDepth';
import type { ExternalPinpointRequest } from '@/components/debugger/types';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { FilePathLabel } from '../ScrollAffordance';

const DIFFICULTY_LABELS: Record<ConceptBreakdown['difficulty'], string> = {
  foundational: 'Foundational',
  intermediate: 'Intermediate',
  'deep-dive': 'Deep-Dive',
};

const detailAction = 'inline-flex min-h-11 max-w-full items-center gap-2 px-3 py-2 text-left text-sm';
const disclosureAction = `${detailAction} cc-btn-ghost w-full justify-between font-semibold`;
const contextLink = `${detailAction} w-full rounded-lg font-medium transition-colors hover:bg-[var(--cc-bg-elevated)]`;
const activeContextLink = ' bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]';
const contextGroup = 'space-y-1 px-2 py-2';
const contextHeading = 'px-3 text-sm font-medium text-[var(--cc-text-muted)]';
const contextLinks = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-x-1';
const editorField = 'cc-input min-h-11 w-full min-w-0 px-3 py-2 text-sm';
const editorLabel = 'grid min-w-0 gap-1.5 text-sm font-medium text-[var(--cc-text-secondary)]';

export interface PeekTraceStepInfo {
  trace: DebugTrace;
  step: TraceStep;
  file: CodeFile | null;
}

export interface ConceptReviewQuizCue {
  id: string;
  label: string;
  blockIndex?: number;
}

interface ConceptMetadataDraft {
  title: string;
  difficulty: ConceptBreakdown['difficulty'];
  category: string;
  estimatedMinutes: string;
  tldr: string;
  whyItMattersHere: string;
  prerequisites: string[];
  relatedFiles: string[];
  relatedTraceStepIds: string[];
}

function createMetadataDraft(concept: ConceptBreakdown): ConceptMetadataDraft {
  return {
    title: concept.title,
    difficulty: concept.difficulty,
    category: concept.category,
    estimatedMinutes:
      typeof concept.estimatedMinutes === 'number' && concept.estimatedMinutes > 0
        ? String(concept.estimatedMinutes)
        : '',
    tldr: concept.tldr,
    whyItMattersHere: concept.whyItMattersHere,
    prerequisites: [...(concept.prerequisites ?? [])],
    relatedFiles: [...concept.relatedFiles],
    relatedTraceStepIds: [...(concept.relatedTraceStepIds ?? [])],
  };
}

export interface ConceptDetailPanelProps {
  doc: ClarityDocument;
  concept: ConceptBreakdown;
  allConcepts?: ConceptBreakdown[];
  allFiles?: CodeFile[];
  allTraces?: DebugTrace[];
  isAuthorMode: boolean;
  editing: boolean;
  isUnderstood: boolean;
  checkedConceptIds?: Set<string>;
  canUpdate: boolean;
  canDelete: boolean;
  relatedCodeFiles: CodeFile[];
  peekFileId: string | null;
  peekFile: CodeFile | null;
  peekStepId: string | null;
  peekStep: PeekTraceStepInfo | null;
  reviewQuizItems?: ConceptReviewQuizCue[];
  onSelectConcept?: (conceptId: string) => void;
  onJumpToQuizBlock?: (blockIndex: number) => void;
  onToggleConceptChecked?: (conceptId: string) => void;
  onToggleEditing: () => void;
  onPatchConcept: (patch: Partial<ConceptBreakdown>) => void;
  onRequestDeleteConcept: () => void;
  onTogglePeekFile: (fileId: string) => void;
  onClosePeekFile: () => void;
  onTogglePeekStep: (stepId: string) => void;
  onClosePeekStep: () => void;
  onClosePeek?: () => void;
  onJumpToTraceStep: (stepId: string) => void;
  onOpenFileInDiff?: (fileId: string, line?: number) => void;
  onOpenFileInDebugger?: (fileId: string, line?: number) => void;
  onAskAboutConcept: (prompt: string, contextLabel: string) => void;
  onStartPinpoint?: (req: ExternalPinpointRequest) => void;
  previousConcept?: ConceptBreakdown | null;
  nextConcept?: ConceptBreakdown | null;
  endOfConceptLabel?: string;
  onEndOfConceptAction?: () => void;
  onOpenDiffBrowser?: () => void;
  children?: ReactNode;
}

function resolvePrerequisiteConcept(
  ref: string,
  concepts: ConceptBreakdown[]
): ConceptBreakdown | undefined {
  const trimmed = ref.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  return concepts.find(
    (c) =>
      c.id === trimmed ||
      c.id.toLowerCase() === lower ||
      c.title.trim().toLowerCase() === lower
  );
}

function wouldCreatePrerequisiteCycle(
  conceptId: string,
  candidateId: string,
  allConcepts: ConceptBreakdown[]
): boolean {
  if (conceptId === candidateId) return true;
  const byId = new Map(allConcepts.map((c) => [c.id, c]));
  const visited = new Set<string>();
  const stack: string[] = [candidateId];

  while (stack.length > 0) {
    const currentId = stack.pop()!;
    if (currentId === conceptId) return true;
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    const current = byId.get(currentId);
    if (!current?.prerequisites) continue;
    for (const ref of current.prerequisites) {
      const target = resolvePrerequisiteConcept(ref, allConcepts);
      if (target) {
        stack.push(target.id);
      }
    }
  }
  return false;
}

export function ConceptDetailPanel({
  doc,
  concept,
  allConcepts,
  allFiles,
  allTraces,
  isAuthorMode,
  editing,
  isUnderstood,
  checkedConceptIds,
  canUpdate,
  canDelete,
  relatedCodeFiles,
  peekFileId,
  peekFile,
  peekStepId,
  peekStep,
  reviewQuizItems,
  onSelectConcept,
  onJumpToQuizBlock,
  onToggleConceptChecked,
  onToggleEditing,
  onPatchConcept,
  onRequestDeleteConcept,
  onTogglePeekFile,
  onClosePeekFile,
  onTogglePeekStep,
  onClosePeekStep,
  onClosePeek,
  onJumpToTraceStep,
  onOpenFileInDiff,
  onOpenFileInDebugger,
  onAskAboutConcept,
  previousConcept,
  nextConcept,
  endOfConceptLabel,
  onEndOfConceptAction,
  onOpenDiffBrowser,
  children,
}: ConceptDetailPanelProps) {
  const [readingDepth] = useReadingDepth();
  const [contextOpen, setContextOpen] = useState(false);
  const [whyExpanded, setWhyExpanded] = useState(false);
  const [draft, setDraft] = useState<ConceptMetadataDraft>(() => createMetadataDraft(concept));
  const [validationError, setValidationError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const editToggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const tldrInputRef = useRef<HTMLTextAreaElement | null>(null);
  const disclosureIdBase = useId();
  const whyPanelId = `${disclosureIdBase}-why`;
  const connectedContextPanelId = `${disclosureIdBase}-context`;
  const authoringPanelId = `${disclosureIdBase}-authoring`;
  const canEdit = isAuthorMode && canUpdate;
  const isEditing = canEdit && editing;
  const isSkimming = readingDepth === 'skim';

  useEffect(() => {
    if (isEditing) {
      setDraft(createMetadataDraft(concept));
      setValidationError(null);
      setSavedNotice(false);
    }
    // Re-initialize buffered metadata draft only when opening edit mode or switching concepts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, concept.id]);

  const handleToggleContext = () => {
    const nextOpen = !contextOpen;
    setContextOpen(nextOpen);
    if (!nextOpen && (peekFileId || peekFile || peekStepId || peekStep)) {
      if (onClosePeek) {
        onClosePeek();
      } else {
        if (peekFileId || peekFile) onClosePeekFile();
        if (peekStepId || peekStep) onClosePeekStep();
      }
    }
  };

  useEffect(() => {
    setContextOpen(false);
    setWhyExpanded(false);
  }, [concept.id]);

  useEffect(() => {
    setWhyExpanded(false);
  }, [readingDepth]);
  const prerequisites = concept.prerequisites ?? [];
  const validPrerequisites = prerequisites.map((p) => p.trim()).filter(Boolean);
  const conceptCatalog = allConcepts ?? doc.concepts;
  const fileCatalog = allFiles ?? doc.files;
  const traceCatalog = allTraces ?? doc.traces;
  const otherConcepts = conceptCatalog.filter((c) => c.id !== concept.id);
  const allTraceSteps = traceCatalog.flatMap((trace) =>
    trace.steps.map((step) => ({ traceTitle: trace.title, step }))
  );
  const resolvedTraceSteps = (concept.relatedTraceStepIds ?? [])
    .map((stepId) => {
      const foundStep = doc.traces.flatMap((t) => t.steps).find((s) => s.id === stepId);
      return foundStep ? { stepId, step: foundStep } : null;
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  const hasConnectedContext =
    validPrerequisites.length > 0 || relatedCodeFiles.length > 0 || resolvedTraceSteps.length > 0;
  const contextSummaryParts: string[] = [];
  if (validPrerequisites.length > 0) {
    contextSummaryParts.push(
      `${validPrerequisites.length} ${validPrerequisites.length === 1 ? 'prerequisite' : 'prerequisites'}`
    );
  }
  if (relatedCodeFiles.length > 0) {
    contextSummaryParts.push(
      `${relatedCodeFiles.length} ${relatedCodeFiles.length === 1 ? 'file' : 'files'}`
    );
  }
  if (resolvedTraceSteps.length > 0) {
    contextSummaryParts.push(
      `${resolvedTraceSteps.length} trace ${resolvedTraceSteps.length === 1 ? 'step' : 'steps'}`
    );
  }

  const shortNameCounts = new Map<string, number>();
  for (const f of fileCatalog) {
    const key = shortName(f.path).toLowerCase();
    shortNameCounts.set(key, (shortNameCounts.get(key) ?? 0) + 1);
  }

  const updateDraft = (patch: Partial<ConceptMetadataDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    if (validationError) setValidationError(null);
    if (savedNotice) setSavedNotice(false);
  };

  const handleCancelMetadata = () => {
    setDraft(createMetadataDraft(concept));
    setValidationError(null);
    setSavedNotice(false);
    onToggleEditing();
    editToggleBtnRef.current?.focus();
  };

  const handleSaveMetadata = (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = draft.title.trim();
    if (!trimmedTitle) {
      setValidationError('Concept title is required.');
      setSavedNotice(false);
      titleInputRef.current?.focus();
      return;
    }
    const trimmedTldr = draft.tldr.trim();
    if (!trimmedTldr) {
      setValidationError('Takeaway (TL;DR) is required.');
      setSavedNotice(false);
      tldrInputRef.current?.focus();
      return;
    }
    const rawMinutes = draft.estimatedMinutes.trim();
    const parsedMinutes = rawMinutes ? Number.parseInt(rawMinutes, 10) : Number.NaN;
    const estimatedMinutes =
      Number.isFinite(parsedMinutes) && parsedMinutes > 0 ? parsedMinutes : undefined;

    setValidationError(null);
    setSavedNotice(true);
    setDraft((prev) => ({
      ...prev,
      title: trimmedTitle,
      category: prev.category.trim(),
      estimatedMinutes: estimatedMinutes ? String(estimatedMinutes) : '',
      tldr: trimmedTldr,
      whyItMattersHere: prev.whyItMattersHere.trim(),
    }));
    onPatchConcept({
      title: trimmedTitle,
      difficulty: draft.difficulty,
      category: draft.category.trim(),
      estimatedMinutes,
      tldr: trimmedTldr,
      whyItMattersHere: draft.whyItMattersHere.trim(),
      prerequisites: draft.prerequisites.length > 0 ? draft.prerequisites : undefined,
      relatedFiles: draft.relatedFiles,
      relatedTraceStepIds:
        draft.relatedTraceStepIds.length > 0 ? draft.relatedTraceStepIds : undefined,
    });
  };

  const handleMetadataFormKeyDown = (e: ReactKeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      handleCancelMetadata();
    }
  };

  const isFileSelected = (file: CodeFile): boolean => {
    const filePathLower = file.path.toLowerCase();
    const shortLower = shortName(file.path).toLowerCase();
    return draft.relatedFiles.some((ref) => {
      const refLower = ref.trim().toLowerCase();
      return (
        refLower === filePathLower ||
        refLower === shortLower ||
        filePathLower.endsWith(`/${refLower}`) ||
        filePathLower.endsWith(`\\${refLower}`)
      );
    });
  };

  const toggleRelatedFile = (file: CodeFile) => {
    const filePathLower = file.path.toLowerCase();
    const short = shortName(file.path);
    const shortLower = short.toLowerCase();
    const selected = isFileSelected(file);
    if (selected) {
      const next = draft.relatedFiles.filter((ref) => {
        const refLower = ref.trim().toLowerCase();
        return !(
          refLower === filePathLower ||
          refLower === shortLower ||
          filePathLower.endsWith(`/${refLower}`) ||
          filePathLower.endsWith(`\\${refLower}`)
        );
      });
      updateDraft({ relatedFiles: next });
    } else {
      const preferredLabel =
        (shortNameCounts.get(shortLower) ?? 0) > 1 ? file.path : short || file.path;
      updateDraft({ relatedFiles: [...draft.relatedFiles, preferredLabel] });
    }
  };

  const isPrerequisiteSelected = (candidate: ConceptBreakdown): boolean => {
    const idLower = candidate.id.toLowerCase();
    const titleLower = candidate.title.trim().toLowerCase();
    return draft.prerequisites.some((ref) => {
      const lower = ref.trim().toLowerCase();
      return lower === idLower || lower === titleLower;
    });
  };

  const togglePrerequisite = (candidate: ConceptBreakdown) => {
    const selected = isPrerequisiteSelected(candidate);
    if (selected) {
      const idLower = candidate.id.toLowerCase();
      const titleLower = candidate.title.trim().toLowerCase();
      const next = draft.prerequisites.filter((ref) => {
        const lower = ref.trim().toLowerCase();
        return lower !== idLower && lower !== titleLower;
      });
      updateDraft({ prerequisites: next });
      return;
    }
    if (wouldCreatePrerequisiteCycle(concept.id, candidate.id, conceptCatalog)) {
      return;
    }
    updateDraft({ prerequisites: [...draft.prerequisites, candidate.id] });
  };

  const toggleRelatedTraceStep = (stepId: string) => {
    const current = draft.relatedTraceStepIds;
    const next = current.includes(stepId)
      ? current.filter((id) => id !== stepId)
      : [...current, stepId];
    updateDraft({ relatedTraceStepIds: next });
  };

  const selectedPrerequisiteCount = otherConcepts.filter((other) =>
    isPrerequisiteSelected(other)
  ).length;
  const selectedRelatedFileCount = fileCatalog.filter((file) => isFileSelected(file)).length;
  const selectedTraceStepCount = allTraceSteps.filter(({ step }) =>
    draft.relatedTraceStepIds.includes(step.id)
  ).length;
  const linkedContextCount =
    selectedPrerequisiteCount + selectedRelatedFileCount + selectedTraceStepCount;
  const firstJumpableReviewQuiz = reviewQuizItems?.find(
    (item) => typeof item.blockIndex === 'number'
  );

  const unreviewedPrerequisites = validPrerequisites
    .map((trimmed) => {
      const matched = resolvePrerequisiteConcept(trimmed, conceptCatalog);
      if (matched) {
        if (checkedConceptIds?.has(matched.id)) return null;
        return { key: matched.id, label: matched.title, conceptId: matched.id };
      }
      if (checkedConceptIds?.has(trimmed)) return null;
      return { key: trimmed, label: trimmed, conceptId: null };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  const activeConceptIndex = conceptCatalog.findIndex((c) => c.id === concept.id);
  const resolvedPrevConcept =
    previousConcept !== undefined
      ? previousConcept
      : activeConceptIndex > 0
        ? conceptCatalog[activeConceptIndex - 1]
        : null;
  const resolvedNextConcept =
    nextConcept !== undefined
      ? nextConcept
      : activeConceptIndex >= 0 && activeConceptIndex < conceptCatalog.length - 1
        ? conceptCatalog[activeConceptIndex + 1]
        : null;

  let resolvedNextLabel = endOfConceptLabel;
  let resolvedNextAction = onEndOfConceptAction;
  const isDiffCta = !resolvedNextConcept && Boolean(onOpenDiffBrowser || onEndOfConceptAction);

  if (!resolvedNextAction) {
    if (resolvedNextConcept && onSelectConcept) {
      const shouldMark = !isUnderstood && Boolean(onToggleConceptChecked);
      resolvedNextLabel =
        resolvedNextLabel ??
        (shouldMark
          ? `Mark Understood & Next: ${resolvedNextConcept.title}`
          : `Next: ${resolvedNextConcept.title}`);
      resolvedNextAction = () => {
        if (shouldMark) onToggleConceptChecked?.(concept.id);
        onSelectConcept(resolvedNextConcept.id);
      };
    } else if (!resolvedNextConcept && onOpenDiffBrowser) {
      const shouldMark = !isUnderstood && Boolean(onToggleConceptChecked);
      resolvedNextLabel =
        resolvedNextLabel ??
        (shouldMark ? 'Mark Understood & Open Diff Browser' : 'Continue to Diff Browser');
      resolvedNextAction = () => {
        if (shouldMark) onToggleConceptChecked?.(concept.id);
        onOpenDiffBrowser();
      };
    }
  }

  const showProgressionFooter =
    !isEditing &&
    Boolean((resolvedPrevConcept && onSelectConcept) || (resolvedNextAction && resolvedNextLabel));

  return (
    <div className="min-w-0 space-y-4">
    <header className="min-w-0 space-y-3 border-b border-[var(--cc-border-subtle)] pb-4 [overflow-wrap:anywhere]">
      <div className={isSkimming ? 'space-y-2.5' : 'space-y-3'}>
        <div className="space-y-1.5">
          <ul className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs sm:text-sm text-[var(--cc-text-muted)]">
            {concept.category && <li>{concept.category}</li>}
            <li>{DIFFICULTY_LABELS[concept.difficulty] ?? concept.difficulty}</li>
            {typeof concept.estimatedMinutes === 'number' && concept.estimatedMinutes > 0 && (
              <li className="inline-flex items-center gap-1.5 tabular-nums">
                <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                ~{concept.estimatedMinutes} min
              </li>
            )}
          </ul>
          <h1 className="font-display text-[clamp(1.375rem,2.4vw,1.875rem)] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--cc-text-primary)]">
            {concept.title}
          </h1>
        </div>

        {!isEditing && (
          <>
            <div className="max-w-[65ch] space-y-1">
              <h2 className="text-sm font-semibold text-[var(--cc-text-primary)]">Takeaway</h2>
              <RichProse
                text={concept.tldr}
                compact={isSkimming}
                className="text-sm sm:text-[15px] leading-relaxed text-[var(--cc-text-secondary)]"
              />
            </div>
            {concept.whyItMattersHere.trim() && (
              isSkimming ? (
                <div className="max-w-[65ch] space-y-1">
                  <h2>
                    <button
                      type="button"
                      aria-expanded={whyExpanded}
                      aria-controls={whyPanelId}
                      onClick={() => setWhyExpanded((expanded) => !expanded)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-1.5 -ml-1.5 py-1 text-left text-sm font-semibold text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)] transition-colors"
                    >
                      <span>Why This Matters in This Change</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={`size-4 shrink-0 text-[var(--cc-text-muted)] transition-transform ${whyExpanded ? 'rotate-180' : ''}`}
                      />
                    </button>
                  </h2>
                  <div id={whyPanelId} hidden={!whyExpanded}>
                    {whyExpanded && (
                      <RichProse
                        text={concept.whyItMattersHere}
                        compact
                        className="text-sm leading-relaxed text-[var(--cc-text-secondary)]"
                      />
                    )}
                  </div>
                </div>
              ) : (
                <div className="max-w-[65ch] space-y-1">
                  <h2 className="text-sm font-semibold text-[var(--cc-text-primary)]">
                    Why This Matters in This Change
                  </h2>
                  <RichProse
                    text={concept.whyItMattersHere}
                    compact
                    className="text-sm leading-relaxed text-[var(--cc-text-secondary)]"
                  />
                </div>
              )
            )}
          </>
        )}
      </div>

      {concept.origin === 'auto-draft' && (
        <p className="inline-flex items-center gap-1.5 rounded-md border border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] px-2.5 py-1 text-xs font-medium text-[var(--cc-violet)]">
          <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
          <span>Auto-Filled Draft — verify or refine</span>
        </p>
      )}

      {concept.needsRecheck && (
        <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-3 py-2.5">
          <div role="status" className="flex min-w-0 flex-[1_1_16rem] items-start gap-2">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--cc-signal)]" />
            <div className="min-w-0 space-y-0.5">
              <div className="text-sm font-semibold text-[var(--cc-signal)]">
                Outdated — Needs Re-check
              </div>
              <p className="text-sm leading-relaxed text-[var(--cc-text-secondary)]">
                {concept.recheckReason?.trim()
                  ? renderInlineMarkdown(concept.recheckReason)
                  : 'Related files changed in a newer revision. Verify that this concept breakdown is still accurate.'}
              </p>
            </div>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => onPatchConcept({ needsRecheck: undefined, recheckReason: undefined })}
              className={`${detailAction} cc-btn-ghost font-medium`}
            >
              <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
              Mark verified
            </button>
          )}
        </div>
      )}

      {reviewQuizItems && reviewQuizItems.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-3 py-2">
          <div role="status" className="flex min-w-0 flex-[1_1_16rem] items-center gap-2 text-xs sm:text-sm">
            <RotateCcw aria-hidden="true" className="size-4 shrink-0 text-[var(--cc-signal)]" />
            <span className="font-semibold text-[var(--cc-signal)] shrink-0">Review Quiz</span>
            <span className="text-[var(--cc-text-secondary)] truncate">
              {reviewQuizItems.length === 1
                ? `"${reviewQuizItems[0].label}" is marked for review.`
                : `${reviewQuizItems.length} self-check quizzes marked for review.`}
            </span>
          </div>
          {onJumpToQuizBlock && firstJumpableReviewQuiz && (
            <button
              type="button"
              onClick={() => onJumpToQuizBlock(firstJumpableReviewQuiz.blockIndex!)}
              className="cc-btn-ghost cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[var(--cc-signal)] shrink-0"
            >
              <span>Jump to quiz</span>
              <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Learning tools">
          {onToggleConceptChecked && (
            <button
              type="button"
              aria-pressed={isUnderstood}
              onClick={() => onToggleConceptChecked(concept.id)}
              className={`${detailAction} rounded-lg border font-medium transition-colors ${
                isUnderstood
                  ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                  : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:border-[var(--cc-border-strong)] hover:text-[var(--cc-text-primary)]'
              }`}
            >
              <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
              {isUnderstood ? 'Understood' : 'Mark Understood'}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onAskAboutConcept(
                `Go deeper on "${concept.title}" in the context of this change. Give me another concrete example or a Mermaid diagram that clarifies the trickiest edge case.`,
                `Concept: ${concept.title}`
              )
            }
            className={`${detailAction} cc-btn-ai`}
          >
            <Sparkles aria-hidden="true" className="size-4 shrink-0" />
            Ask AI
          </button>
          {canEdit && (
            <button
              ref={editToggleBtnRef}
              type="button"
              aria-pressed={isEditing}
              aria-expanded={isEditing}
              aria-controls={authoringPanelId}
              onClick={onToggleEditing}
              className={`${detailAction} cc-btn-ghost font-medium sm:ml-auto`}
            >
              <Pencil aria-hidden="true" className="size-4 shrink-0" />
              {isEditing ? 'Done Editing' : 'Edit Concept'}
            </button>
          )}
      </div>

      {canEdit && (
        <div id={authoringPanelId} role="group" aria-label="Concept authoring" hidden={!isEditing}>
            {isEditing && (
              <form
                onSubmit={handleSaveMetadata}
                onKeyDown={handleMetadataFormKeyDown}
                noValidate
                className="space-y-4 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-3 sm:p-4"
              >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <label className={editorLabel}>
              Concept title
            <input
              ref={titleInputRef}
              type="text"
              value={draft.title}
              onChange={(e) => updateDraft({ title: e.target.value })}
              className={`${editorField} font-semibold`}
            />
            </label>
            <label className={editorLabel}>
              Concept difficulty
            <select
              value={draft.difficulty}
              onChange={(e) =>
                updateDraft({
                  difficulty: e.target.value as ConceptBreakdown['difficulty'],
                })
              }
              className={editorField}
            >
              <option value="foundational">{DIFFICULTY_LABELS.foundational}</option>
              <option value="intermediate">{DIFFICULTY_LABELS.intermediate}</option>
              <option value="deep-dive">{DIFFICULTY_LABELS['deep-dive']}</option>
            </select>
            </label>
            <label className={editorLabel}>
              Concept category
            <input
              type="text"
              value={draft.category}
              onChange={(e) => updateDraft({ category: e.target.value })}
              className={editorField}
            />
            </label>
            <label className={editorLabel}>
              Estimated reading time in minutes
            <input
              type="number"
              min={1}
              step={1}
              value={draft.estimatedMinutes}
              onChange={(e) => updateDraft({ estimatedMinutes: e.target.value })}
              className={`${editorField} tabular-nums`}
            />
            </label>
          </div>
          <label className={editorLabel}>
            Takeaway (TL;DR)
          <textarea
            ref={tldrInputRef}
            rows={2}
            value={draft.tldr}
            onChange={(e) => updateDraft({ tldr: e.target.value })}
            className={editorField}
          />
          </label>
          <label className={editorLabel}>
            Why This Matters in This Change
          <textarea
            rows={2}
            value={draft.whyItMattersHere}
            onChange={(e) => updateDraft({ whyItMattersHere: e.target.value })}
            className={editorField}
          />
          </label>

          {(otherConcepts.length > 0 || fileCatalog.length > 0 || allTraceSteps.length > 0) && (
            <details className="group/linked border-t border-[var(--cc-border-subtle)] pt-2">
              <summary className="cc-touch-pill flex cursor-pointer items-center justify-between gap-2 py-2 text-xs font-semibold text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]">
                <span className="inline-flex items-center gap-2">
                  <Link2 aria-hidden="true" className="size-3.5 shrink-0 text-[var(--cc-text-muted)]" />
                  <span>Linked Context ({linkedContextCount})</span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 text-[var(--cc-text-muted)] transition-transform group-open/linked:rotate-180"
                />
              </summary>
              <div className="space-y-3 pt-2">
                {otherConcepts.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-[var(--cc-text-secondary)] block">Prerequisites</span>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Concept prerequisites">
                      {otherConcepts.map((other) => {
                        const selected = isPrerequisiteSelected(other);
                        const cyclic =
                          !selected && wouldCreatePrerequisiteCycle(concept.id, other.id, conceptCatalog);
                        const tooltipLabel = cyclic
                          ? `Cannot add "${other.title}" because it would create a circular prerequisite chain`
                          : other.title;
                        return (
                          <ClarityTooltip key={other.id} label={tooltipLabel}>
                            <button
                              type="button"
                              disabled={cyclic}
                              aria-pressed={selected}
                              onClick={() => togglePrerequisite(other)}
                              className={`cc-touch-pill min-h-[24px] max-w-full rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                                selected
                                  ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-medium'
                                  : cyclic
                                    ? 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-faint)] opacity-50 cursor-not-allowed'
                                    : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                              }`}
                            >
                              {selected ? '✓ ' : '+ '}
                              {other.title}
                            </button>
                          </ClarityTooltip>
                        );
                      })}
                    </div>
                  </div>
                )}

                {fileCatalog.length > 0 && (
                  <div
                    className={`space-y-1.5 ${
                      otherConcepts.length > 0 ? 'pt-2.5 border-t border-[var(--cc-border-subtle)]' : ''
                    }`}
                  >
                    <span className="text-xs font-semibold text-[var(--cc-text-secondary)] block">Related Files</span>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Related files">
                      {fileCatalog.map((file) => {
                        const selected = isFileSelected(file);
                        return (
                          <ClarityTooltip key={file.id} label={file.path}>
                            <button
                              type="button"
                              aria-pressed={selected}
                              onClick={() => toggleRelatedFile(file)}
                              className={`cc-touch-pill min-h-[24px] max-w-full rounded-lg border px-2.5 py-2 text-left font-mono text-xs transition-colors ${
                                selected
                                  ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)] font-medium'
                                  : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                              }`}
                            >
                              {selected ? '✓ ' : '+ '}
                              {shortName(file.path) || file.path}
                            </button>
                          </ClarityTooltip>
                        );
                      })}
                    </div>
                  </div>
                )}

                {allTraceSteps.length > 0 && (
                  <div
                    className={`space-y-1.5 ${
                      otherConcepts.length > 0 || fileCatalog.length > 0
                        ? 'pt-2.5 border-t border-[var(--cc-border-subtle)]'
                        : ''
                    }`}
                  >
                    <span className="text-xs font-semibold text-[var(--cc-text-secondary)] block">Related Trace Steps</span>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Related trace steps">
                      {allTraceSteps.map(({ traceTitle, step }) => {
                        const selected = draft.relatedTraceStepIds.includes(step.id);
                        return (
                          <ClarityTooltip
                            key={step.id}
                            label={`${traceTitle} — ${step.phase}: ${step.title}`}
                          >
                            <button
                              type="button"
                              aria-pressed={selected}
                              onClick={() => toggleRelatedTraceStep(step.id)}
                              className={`cc-touch-pill min-h-[24px] max-w-full rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                                selected
                                  ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] font-medium'
                                  : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                              }`}
                            >
                              {selected ? '✓ ' : '+ '}
                              {step.phase}: {step.title}
                            </button>
                          </ClarityTooltip>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </details>
          )}

          {validationError && (
            <p
              role="alert"
              className="rounded-lg border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--cc-danger)]"
            >
              {validationError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cc-border-subtle)] pt-3">
            <div>
              {canDelete && (
                <button
                  type="button"
                  onClick={onRequestDeleteConcept}
                  className={`${detailAction} rounded-lg border border-[var(--cc-danger-border)] text-[var(--cc-danger)] hover:bg-[var(--cc-danger-soft)]`}
                >
                  <Trash2 aria-hidden="true" className="size-4 shrink-0" />
                  Delete Concept
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              {savedNotice && (
                <span
                  role="status"
                  aria-live="polite"
                  className="text-xs font-medium text-[var(--cc-positive)]"
                >
                  Saved
                </span>
              )}
              <button
                type="button"
                onClick={handleCancelMetadata}
                className="cc-btn-secondary cc-touch-pill inline-flex min-h-9 items-center px-3 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="cc-btn-primary cc-touch-pill inline-flex min-h-9 items-center px-3.5 py-1.5 text-xs font-semibold"
              >
                Save Changes
              </button>
            </div>
          </div>
              </form>
            )}
        </div>
      )}

      {hasConnectedContext && (
        <section
          aria-label="Connected Context"
          className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)]/85"
        >
          <h2>
            <button
              type="button"
              aria-expanded={contextOpen}
              aria-controls={connectedContextPanelId}
              onClick={handleToggleContext}
              className={disclosureAction}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Link2 aria-hidden="true" className="size-4 shrink-0 text-[var(--cc-text-muted)]" />
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span>Connected Context</span>
                  <span className="text-xs font-normal text-[var(--cc-text-muted)]">
                    {contextSummaryParts.join(' · ')}
                  </span>
                </span>
              </span>
              <ChevronDown aria-hidden="true" className={contextOpen ? 'size-4 shrink-0 rotate-180' : 'size-4 shrink-0'} />
            </button>
          </h2>

          <div id={connectedContextPanelId} hidden={!contextOpen}>
            {contextOpen && (
              <div className="divide-y divide-[var(--cc-border-subtle)] border-t border-[var(--cc-border-subtle)]">
                {validPrerequisites.length > 0 && (
                  <div className={contextGroup}>
                    <h3 className={contextHeading}>Prerequisites</h3>
                    <div className={contextLinks}>
                      {validPrerequisites.map((trimmed, index) => {
                        const matched = resolvePrerequisiteConcept(trimmed, conceptCatalog);
                        if (matched && onSelectConcept) {
                          const prereqDone = Boolean(checkedConceptIds?.has(matched.id));
                          return (
                            <button
                              key={matched.id + '-' + index}
                              type="button"
                              aria-description={prereqDone ? 'Understood' : undefined}
                              onClick={() => onSelectConcept(matched.id)}
                              className={contextLink + (prereqDone ? ' text-[var(--cc-positive)]' : '')}
                            >
                              {prereqDone ? (
                                <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
                              ) : (
                                <BookOpen aria-hidden="true" className="size-4 shrink-0" />
                              )}
                              <span className="min-w-0 flex-1">{matched.title}</span>
                              <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
                            </button>
                          );
                        }
                        return (
                          <span
                            key={trimmed + '-' + index}
                            className="flex min-w-0 items-center gap-2 px-3 py-2 text-sm text-[var(--cc-text-secondary)]"
                          >
                            <BookOpen aria-hidden="true" className="size-4 shrink-0 text-[var(--cc-text-muted)]" />
                            <span className="min-w-0">{renderInlineMarkdown(matched?.title ?? trimmed)}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                {relatedCodeFiles.length > 0 && (
                  <div className={contextGroup}>
                    <h3 className={contextHeading}>Files (inline preview)</h3>
                    <div className={contextLinks}>
                      {relatedCodeFiles.map((file) => {
                        const isPeeking = peekFileId === file.id;
                        const fileName = shortName(file.path) || file.path;
                        const displayName = (shortNameCounts.get(fileName.toLowerCase()) ?? 0) > 1
                          ? file.path
                          : fileName;
                        return (
                          <button
                            key={file.id}
                            type="button"
                            aria-pressed={isPeeking}
                            onClick={() => onTogglePeekFile(file.id)}
                            title={file.path}
                            className={contextLink + (isPeeking ? activeContextLink : '')}
                          >
                            <FileCode2 aria-hidden="true" className="size-4 shrink-0" />
                            <span className="min-w-0 flex-1 font-mono text-xs">{displayName}</span>
                            <span className="shrink-0 text-xs tabular-nums text-[var(--cc-text-muted)]">
                              +{file.additions}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {resolvedTraceSteps.length > 0 && (
                  <div className={contextGroup}>
                    <h3 className={contextHeading}>Trace steps (inline preview)</h3>
                    <div className={contextLinks}>
                      {resolvedTraceSteps.map(({ stepId, step: foundStep }) => {
                        const activePeek = peekStepId === stepId;
                        return (
                          <button
                            key={stepId}
                            type="button"
                            aria-pressed={activePeek}
                            onClick={() => onTogglePeekStep(stepId)}
                            className={contextLink + (activePeek ? activeContextLink : '')}
                          >
                            <Eye aria-hidden="true" className="size-4 shrink-0" />
                            <span className="min-w-0">{foundStep.phase}: {foundStep.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Inline File Peek Drawer */}
      {peekFile && (
        <div className="rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-code)] overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileCode2 className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
              <FilePathLabel path={peekFile.path} className="text-xs" />
            </div>
            <div className="flex items-center gap-1.5">
              {(onOpenFileInDiff || onOpenFileInDebugger) && (
                <button
                  type="button"
                  onClick={() => {
                    const firstAdded = peekFile.lines.find((l) => l.change !== 'context');
                    if (onOpenFileInDiff) {
                      onOpenFileInDiff(peekFile.id, firstAdded?.lineNumber);
                    } else {
                      onOpenFileInDebugger?.(peekFile.id, firstAdded?.lineNumber);
                    }
                  }}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2 py-0.5 text-xs"
                >
                  {onOpenFileInDiff ? 'Open in Diff Browser' : 'Open in Debugger'}
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={onClosePeekFile}
                aria-label="Close file preview"
                className="cc-btn-ghost cc-touch-target p-1.5 inline-flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div
            data-scroll-ignore="true"
            className="max-h-64 overflow-auto py-2 font-mono text-xs leading-[1.6] cc-scroll-thin"
          >
            <div className="min-w-max">
              {peekFile.lines
                .filter((l, idx) => {
                  if (l.change !== 'context') return true;
                  return peekFile.lines
                    .slice(Math.max(0, idx - 1), idx + 2)
                    .some((n) => n.change !== 'context');
                })
                .slice(0, 36)
                .map((line, idx) => (
                  <div
                    key={`${line.lineNumber}-${idx}`}
                    className={`flex px-3 ${
                      line.change === 'added'
                        ? 'bg-[var(--cc-positive-soft)]'
                        : line.change === 'removed'
                          ? 'bg-[var(--cc-danger-soft)] opacity-75 line-through'
                          : ''
                    }`}
                  >
                    <span className="w-8 shrink-0 text-right pr-2 text-[var(--cc-text-muted)] select-none tabular-nums">
                      {line.change === 'removed' ? line.oldLineNumber ?? '' : line.lineNumber}
                    </span>
                    <span
                      className={`w-3.5 shrink-0 select-none ${
                        line.change === 'added'
                          ? 'text-[var(--cc-positive)]'
                          : line.change === 'removed'
                            ? 'text-[var(--cc-danger)]'
                            : 'text-transparent'
                      }`}
                    >
                      {line.change === 'added' ? '+' : line.change === 'removed' ? '-' : ' '}
                    </span>
                    <span
                      className="whitespace-pre"
                      dangerouslySetInnerHTML={{
                        __html: highlightLine(line.text, peekFile.language),
                      }}
                    />
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Inline Trace Step Peek Drawer */}
      {peekStep && (
        <div className="rounded-xl border border-[var(--cc-signal-border)] bg-[var(--cc-bg-surface)] overflow-hidden">
          <div className="p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-mono font-medium text-[var(--cc-signal)]">
                  {peekStep.trace.title} · {peekStep.step.phase} (L{peekStep.step.startLine}–L
                  {peekStep.step.endLine})
                </div>
                <div className="font-display text-sm font-semibold tracking-[-0.01em] text-[var(--cc-text-primary)] mt-0.5">
                  {peekStep.step.title}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onJumpToTraceStep(peekStep.step.id)}
                  className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                >
                  Step in Debugger
                  <ArrowUpRight className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={onClosePeekStep}
                  aria-label="Close trace step preview"
                  className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <RichProse
              text={peekStep.step.narrative}
              compact
              className="text-xs text-[var(--cc-text-secondary)] leading-relaxed"
            />
          </div>
          {peekStep.file && (
            <div className="border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] py-2 font-mono text-xs overflow-x-auto cc-scroll-thin">
              <div className="min-w-max">
                {peekStep.file.lines
                  .filter(
                    (l) =>
                      l.lineNumber >= peekStep.step.startLine - 1 &&
                      l.lineNumber <= peekStep.step.endLine + 1
                  )
                  .map((line, i) => (
                    <div
                      key={`${line.lineNumber}-${i}`}
                      className={`flex px-3 ${
                        line.change !== 'removed' &&
                        line.lineNumber >= peekStep.step.startLine &&
                        line.lineNumber <= peekStep.step.endLine
                          ? 'bg-[var(--cc-signal-soft)]'
                          : line.change === 'removed'
                            ? 'bg-[var(--cc-danger-soft)] line-through opacity-75'
                            : 'opacity-70'
                      }`}
                    >
                      <span className="w-7 shrink-0 text-right pr-2.5 text-[var(--cc-text-muted)] select-none tabular-nums">
                        {line.change === 'removed' ? line.oldLineNumber ?? '' : line.lineNumber}
                      </span>
                      <span
                        className="whitespace-pre"
                        dangerouslySetInnerHTML={{
                          __html: highlightLine(line.text, peekStep.file!.language),
                        }}
                      />
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}
    </header>

    {!isEditing && unreviewedPrerequisites.length > 0 && (
      <div
        role="region"
        aria-label="Unreviewed prerequisites"
        className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] px-3.5 py-2.5 text-xs"
      >
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--cc-accent)] shrink-0">
          <BookOpen aria-hidden="true" className="size-3.5 shrink-0" />
          <span>
            {unreviewedPrerequisites.length === 1
              ? 'Review prerequisite first:'
              : 'Review prerequisites first:'}
          </span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {unreviewedPrerequisites.map((item, idx) =>
            item.conceptId && onSelectConcept ? (
              <button
                key={`${item.key}-${idx}`}
                type="button"
                onClick={() => onSelectConcept(item.conceptId!)}
                className="cc-touch-pill inline-flex items-center gap-1 rounded-md bg-[var(--cc-bg-surface)]/85 hover:bg-[var(--cc-bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--cc-text-primary)] hover:text-[var(--cc-accent)] transition-colors"
              >
                <span className="truncate max-w-[18rem]">{item.label}</span>
                <ArrowUpRight aria-hidden="true" className="size-3 shrink-0 text-[var(--cc-accent)]" />
              </button>
            ) : (
              <span
                key={`${item.key}-${idx}`}
                className="inline-flex items-center rounded-md bg-[var(--cc-bg-surface)]/80 px-2.5 py-1 text-xs text-[var(--cc-text-secondary)]"
              >
                {renderInlineMarkdown(item.label, { glossary: false })}
              </span>
            )
          )}
        </div>
      </div>
    )}

    {children}

    {showProgressionFooter && (
      <footer
        aria-label="Concept progression"
        className="mt-6 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--cc-border-subtle)] pt-4"
      >
        {resolvedPrevConcept && onSelectConcept ? (
          <button
            type="button"
            title={`Previous: ${resolvedPrevConcept.title}`}
            onClick={() => onSelectConcept(resolvedPrevConcept.id)}
            className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium"
          >
            <ChevronLeft aria-hidden="true" className="size-3.5 shrink-0" />
            <span>Previous</span>
          </button>
        ) : (
          <span className="text-xs font-mono text-[var(--cc-text-muted)] tabular-nums">
            {activeConceptIndex >= 0 && conceptCatalog.length > 0
              ? `Concept ${activeConceptIndex + 1} of ${conceptCatalog.length}`
              : ''}
          </span>
        )}

        {resolvedNextAction && resolvedNextLabel && (
          <button
            type="button"
            title={resolvedNextLabel}
            onClick={resolvedNextAction}
            className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium max-w-full sm:ml-auto"
          >
            {!isUnderstood && onToggleConceptChecked ? (
              <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
            ) : isDiffCta ? (
              <FileDiff aria-hidden="true" className="size-3.5 shrink-0" />
            ) : null}
            <span className="truncate">{resolvedNextLabel}</span>
            <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
          </button>
        )}
      </footer>
    )}
    </div>
  );
}
