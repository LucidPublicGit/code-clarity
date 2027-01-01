import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  CornerDownRight,
  HelpCircle,
  Loader2,
  Maximize2,
  Minimize2,
  Pencil,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ClarityDocument,
  CodeAnchor,
  LearningBlock,
  QAItem,
} from '@shared/schema';
import { copyTextToClipboard } from '@/lib/clipboard';
import { RichProse } from '@/lib/markdown';
import { getScrollBehavior } from '@/lib/motion';
import { useReadingDepth } from '@/lib/readingDepth';
import type { ExternalPinpointRequest } from '@/components/debugger/types';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { ScrollFadeRow } from './ScrollAffordance';
import { LearningBlockList } from './LearningBlocks';
import { AnchorEditorSubform } from './concepts/LearningBlockFieldsEditor';
import { ConfirmDialog } from './readiness/ConfirmDialog';
import {
  AnchorCodeSnippet,
  buildFileIndex,
  hasResolvableAnchorSnippet,
  resolveFileForAnchor,
} from './readiness/shared';
import {
  AnswerBlocksAuthoringSection,
  BLOCK_TYPE_LABELS,
  cloneLearningBlocks,
  sanitizeAnswerBlocks,
} from './qa/QAVisualBlockAuthoring';

export interface QAViewProps {
  doc: ClarityDocument;
  highlightedQaId: string | null;
  pendingAnchor: CodeAnchor | null;
  isAuthorMode: boolean;
  answeringQaId: string | null;
  aiProviderLabel?: string;
  onClearPendingAnchor: () => void;
  onAddQa: (item: Omit<QAItem, 'id' | 'createdAt'>) => void;
  onUpdateQa: (qaId: string, patch: Partial<QAItem>) => void;
  onDeleteQa: (qaId: string) => void;
  onAskAiToAnswer: (qa: QAItem) => void;
  onTogglePin: (qaId: string) => void;
  onJumpToAnchor: (anchor: CodeAnchor) => void;
  onStartPinpoint?: (req: ExternalPinpointRequest) => void;
}

type FilterKind = 'all' | 'author' | 'reviewer' | 'local' | 'unanswered';

export function QAView({
  doc,
  highlightedQaId,
  pendingAnchor,
  isAuthorMode,
  answeringQaId,
  aiProviderLabel,
  onClearPendingAnchor,
  onAddQa,
  onUpdateQa,
  onDeleteQa,
  onAskAiToAnswer,
  onTogglePin,
  onJumpToAnchor,
  onStartPinpoint,
}: QAViewProps) {
  const [readingDepth] = useReadingDepth();
  const [filter, setFilter] = useState<FilterKind>('all');
  const [search, setSearch] = useState('');
  const [showComposer, setShowComposer] = useState(Boolean(pendingAnchor));
  const [question, setQuestion] = useState('');
  const [composerQuestionError, setComposerQuestionError] = useState<string | null>(null);
  const [askedBy, setAskedBy] = useState(isAuthorMode ? doc.author : 'Reviewer');
  const [askedByTouched, setAskedByTouched] = useState(false);
  const [answer, setAnswer] = useState('');
  const [composerBlocks, setComposerBlocks] = useState<LearningBlock[]>([]);
  const [composerAnchor, setComposerAnchor] = useState<CodeAnchor | undefined>(undefined);
  const [showComposerAnchor, setShowComposerAnchor] = useState(false);
  const [tagsRaw, setTagsRaw] = useState('');
  const [compactView, setCompactView] = useState<boolean>(() => readingDepth === 'skim');
  const [threadFoldOverrides, setThreadFoldOverrides] = useState<Record<string, boolean>>({});
  const [snippetVisibilityOverrides, setSnippetVisibilityOverrides] = useState<
    Record<string, boolean>
  >({});
  const prevReadingDepthRef = useRef(readingDepth);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingDeleteQa, setPendingDeleteQa] = useState<QAItem | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Sync default askedBy whenever Author/Reviewer mode switches (unless user typed a custom name)
  useEffect(() => {
    if (!askedByTouched) {
      setAskedBy(isAuthorMode ? doc.author : 'Reviewer');
    }
  }, [isAuthorMode, doc.author, askedByTouched]);

  // Clear open author-only drafts when switching into Reviewer mode
  useEffect(() => {
    if (!isAuthorMode) {
      setEditingAnswerId(null);
      setDraftReply('');
      setAnswer('');
      setTagsRaw('');
      setComposerBlocks([]);
    }
  }, [isAuthorMode]);

  const fileIndex = useMemo(() => buildFileIndex(doc.files), [doc.files]);

  const defaultDocLanguage = doc.files[0]?.language || 'ts';

  // Manual inline answer/edit state
  const [editingAnswerId, setEditingAnswerId] = useState<string | null>(null);
  const [draftQuestion, setDraftQuestion] = useState('');
  const [draftQuestionError, setDraftQuestionError] = useState<string | null>(null);
  const [draftAskedBy, setDraftAskedBy] = useState('');
  const [draftAnchor, setDraftAnchor] = useState<CodeAnchor | undefined>(undefined);
  const [draftTagsRaw, setDraftTagsRaw] = useState('');
  const [draftAnswer, setDraftAnswer] = useState('');
  const [draftReply, setDraftReply] = useState('');
  const [draftAnswerBlocks, setDraftAnswerBlocks] = useState<LearningBlock[]>([]);

  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const composerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const composerInvokingTriggerRef = useRef<HTMLButtonElement | null>(null);
  const composerQuestionInputRef = useRef<HTMLInputElement | null>(null);
  const returnComposerFocusRef = useRef<boolean>(false);
  const prevComposerOpenRef = useRef<boolean>(false);

  const inlineReplyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const inlineQuestionInputRef = useRef<HTMLInputElement | null>(null);
  const cardEditTriggerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const cardWriteReplyTriggerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const inlineInvokingTriggerRef = useRef<{ qaId: string; kind: 'header' | 'banner' } | null>(null);
  const returnInlineFocusQaRef = useRef<{ qaId: string; kind: 'header' | 'banner' } | null>(null);

  const prevDocIdRef = useRef<string>(doc.id);
  const pendingAnchorRef = useRef<CodeAnchor | null>(pendingAnchor);
  pendingAnchorRef.current = pendingAnchor;

  // Reset transient Q&A filters, inline drafts, fold state, and dialogs when switching documents
  useEffect(() => {
    if (prevDocIdRef.current === doc.id) return;
    prevDocIdRef.current = doc.id;
    setFilter('all');
    setSearch('');
    setEditingAnswerId(null);
    setDraftQuestion('');
    setDraftQuestionError(null);
    setDraftAskedBy('');
    setDraftAnchor(undefined);
    setDraftTagsRaw('');
    setDraftAnswer('');
    setDraftReply('');
    setDraftAnswerBlocks([]);
    setShowComposer(Boolean(pendingAnchorRef.current));
    setQuestion('');
    setComposerQuestionError(null);
    setAnswer('');
    setTagsRaw('');
    setComposerBlocks([]);
    setComposerAnchor(undefined);
    setShowComposerAnchor(false);
    setThreadFoldOverrides({});
    setSnippetVisibilityOverrides({});
    setPendingDeleteQa(null);
    setAskedByTouched(false);
    setCopiedId(null);
    setCopyStatus(null);
  }, [doc.id]);

  // Auto-sync compactView when readingDepth toggles while preserving manual overrides
  useEffect(() => {
    if (prevReadingDepthRef.current === readingDepth) return;
    prevReadingDepthRef.current = readingDepth;
    setCompactView(readingDepth === 'skim');
  }, [readingDepth]);

  // Scroll highlighted Q&A into view automatically (and expand it if currently folded)
  useEffect(() => {
    if (!highlightedQaId) return;
    setThreadFoldOverrides((prev) => {
      if (!compactView && prev[highlightedQaId] !== true) return prev;
      return { ...prev, [highlightedQaId]: false };
    });
    const el = cardRefs.current.get(highlightedQaId);
    if (el) {
      el.scrollIntoView({ behavior: getScrollBehavior('smooth'), block: 'center' });
    }
  }, [highlightedQaId, compactView]);

  const handleSetCompactView = (nextCompact: boolean) => {
    setCompactView(nextCompact);
    setThreadFoldOverrides({});
  };

  const revisionMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of doc.revisions ?? []) {
      map.set(r.id, r.roundLabel);
    }
    return map;
  }, [doc.revisions]);

  const filterCounts = useMemo(() => {
    let reviewer = 0;
    let author = 0;
    let local = 0;
    let unanswered = 0;
    for (const item of doc.qa) {
      if (item.role === 'reviewer') reviewer += 1;
      else if (item.role === 'author') author += 1;
      else if (item.role === 'local') local += 1;
      if (item.status === 'unanswered') unanswered += 1;
    }
    return {
      all: doc.qa.length,
      reviewer,
      author,
      local,
      unanswered,
    };
  }, [doc.qa]);

  const composerOpen = showComposer || Boolean(pendingAnchor);

  // Auto-focus composer question input on open and restore trigger focus on cancel
  useLayoutEffect(() => {
    const wasOpen = prevComposerOpenRef.current;
    prevComposerOpenRef.current = composerOpen;
    if (composerOpen && !wasOpen) {
      composerQuestionInputRef.current?.focus();
    } else if (!composerOpen && wasOpen && returnComposerFocusRef.current) {
      returnComposerFocusRef.current = false;
      const target = composerInvokingTriggerRef.current?.isConnected
        ? composerInvokingTriggerRef.current
        : composerTriggerRef.current;
      target?.focus();
    }
  }, [composerOpen]);

  // Auto-focus inline Reply/Edit textarea on open and restore invoking trigger focus on cancel
  useLayoutEffect(() => {
    if (editingAnswerId !== null) {
      inlineReplyTextareaRef.current?.focus();
      return;
    }
    if (returnInlineFocusQaRef.current) {
      const { qaId, kind } = returnInlineFocusQaRef.current;
      returnInlineFocusQaRef.current = null;
      const target =
        kind === 'banner'
          ? cardWriteReplyTriggerRefs.current.get(qaId) ?? cardEditTriggerRefs.current.get(qaId)
          : cardEditTriggerRefs.current.get(qaId) ?? cardWriteReplyTriggerRefs.current.get(qaId);
      target?.focus();
    }
  }, [editingAnswerId]);

  const effectiveFilter: FilterKind =
    filter !== 'all' && filterCounts[filter] === 0 ? 'all' : filter;

  // Sync filter state cleanly back to 'all' whenever the active filter becomes empty
  useEffect(() => {
    if (filter !== 'all' && filterCounts[filter] === 0) {
      setFilter('all');
    }
  }, [filter, filterCounts]);

  const filterPills = useMemo(() => {
    const pills: Array<[FilterKind, string]> = [['all', `All (${filterCounts.all})`]];
    if (filterCounts.author > 0) {
      pills.push(['author', `Author (${filterCounts.author})`]);
    }
    if (filterCounts.reviewer > 0) {
      pills.push(['reviewer', `Reviewer (${filterCounts.reviewer})`]);
    }
    if (filterCounts.local > 0) {
      pills.push(['local', `My Notes (${filterCounts.local})`]);
    }
    if (filterCounts.unanswered > 0) {
      pills.push(['unanswered', `Unanswered (${filterCounts.unanswered})`]);
    }
    return pills;
  }, [filterCounts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...doc.qa]
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
      .filter((item) => {
        if (effectiveFilter === 'unanswered' && item.status !== 'unanswered') return false;
        if (effectiveFilter === 'author' && item.role !== 'author') return false;
        if (effectiveFilter === 'reviewer' && item.role !== 'reviewer') return false;
        if (effectiveFilter === 'local' && item.role !== 'local') return false;
        if (!q) return true;
        return (
          item.question.toLowerCase().includes(q) ||
          (item.answer ?? '').toLowerCase().includes(q) ||
          item.askedBy.toLowerCase().includes(q) ||
          item.tags.some((t) => t.toLowerCase().includes(q)) ||
          (item.answerBlocks ?? []).some((b) => b.title.toLowerCase().includes(q))
        );
      });
  }, [doc.qa, effectiveFilter, search]);

  // Progressive disclosure in Guided mode for 5+ Q&A threads:
  // keep all unanswered threads, highlightedQaId, and the first 3 answered threads with inline snippets visible,
  // while auto-collapsing inline snippets on answered threads beyond the first 3.
  const defaultGuidedSnippetIds = useMemo(() => {
    const visible = new Set<string>();
    if (doc.qa.length < 5) {
      for (const item of filtered) {
        visible.add(item.id);
      }
      return visible;
    }

    let answeredCount = 0;
    for (const item of filtered) {
      const isUnanswered = item.status === 'unanswered';
      if (isUnanswered || item.id === highlightedQaId) {
        visible.add(item.id);
        if (!isUnanswered) {
          answeredCount += 1;
        }
      } else if (answeredCount < 3) {
        visible.add(item.id);
        answeredCount += 1;
      }
    }
    return visible;
  }, [doc.qa.length, filtered, highlightedQaId]);

  const isComposerQuestionEmpty = question.trim().length === 0;

  const openComposer = (triggerEl?: HTMLButtonElement | null) => {
    composerInvokingTriggerRef.current = triggerEl ?? composerTriggerRef.current;
    setComposerQuestionError(null);
    setShowComposer(true);
  };

  const closeComposer = (returnFocus = false) => {
    returnComposerFocusRef.current = returnFocus;
    setShowComposer(false);
    setComposerQuestionError(null);
    setComposerBlocks([]);
    setComposerAnchor(undefined);
    setShowComposerAnchor(false);
    onClearPendingAnchor();
  };

  const submitComposer = () => {
    const trimmedQuestion = question.trim();
    if (!trimmedQuestion) {
      setComposerQuestionError('Please enter a question before saving.');
      composerQuestionInputRef.current?.focus();
      return;
    }
    const activeAnchor = pendingAnchor ?? composerAnchor ?? undefined;

    if (!isAuthorMode) {
      onAddQa({
        question: trimmedQuestion,
        askedBy: askedBy.trim() || 'Reviewer',
        role: 'local',
        status: 'unanswered',
        tags: [],
        anchor: activeAnchor,
      });
    } else {
      const trimmedAnswer = answer.trim();
      const cleanedBlocks = sanitizeAnswerBlocks(composerBlocks);
      const hasContent = Boolean(trimmedAnswer || cleanedBlocks);
      onAddQa({
        question: trimmedQuestion,
        askedBy: askedBy.trim() || doc.author,
        role: 'author',
        status: hasContent ? 'answered' : 'unanswered',
        tags: tagsRaw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        anchor: activeAnchor,
        answer: trimmedAnswer || undefined,
        ...(cleanedBlocks ? { answerBlocks: cleanedBlocks } : {}),
      });
    }

    setQuestion('');
    setComposerQuestionError(null);
    setAnswer('');
    setComposerBlocks([]);
    setComposerAnchor(undefined);
    setShowComposerAnchor(false);
    setTagsRaw('');
    onClearPendingAnchor();
    returnComposerFocusRef.current = false;
    setShowComposer(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitComposer();
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeComposer(true);
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      submitComposer();
    }
  };

  const copyQaSnippet = async (item: QAItem) => {
    const answerBody = item.answer
      ? item.answer
      : item.answerBlocks && item.answerBlocks.length > 0
        ? item.answerBlocks.map((b) => `- **${b.title}** (${BLOCK_TYPE_LABELS[b.type]})`).join('\n')
        : '_Unanswered_';
    const md = [
      `### Q: ${item.question}`,
      `*Asked by ${item.askedBy}${item.anchor ? ` · ${item.anchor.label}` : ''}*`,
      '',
      answerBody,
    ].join('\n');
    const result = await copyTextToClipboard(md);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (result.ok) {
      setCopiedId(item.id);
      setCopyStatus({ tone: 'success', message: 'Copied Q&A Markdown snippet to clipboard.' });
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId((cur) => (cur === item.id ? null : cur));
        copyTimerRef.current = null;
      }, 1600);
    } else {
      setCopiedId(null);
      setCopyStatus({
        tone: 'error',
        message: 'Copy failed — select and copy manually.',
      });
    }
  };

  const cancelInlineEditor = (returnFocus = false) => {
    if (returnFocus && editingAnswerId) {
      returnInlineFocusQaRef.current =
        inlineInvokingTriggerRef.current?.qaId === editingAnswerId
          ? inlineInvokingTriggerRef.current
          : { qaId: editingAnswerId, kind: 'header' };
    } else {
      returnInlineFocusQaRef.current = null;
    }
    setEditingAnswerId(null);
    setDraftQuestion('');
    setDraftQuestionError(null);
    setDraftAskedBy('');
    setDraftAnchor(undefined);
    setDraftTagsRaw('');
    setDraftAnswer('');
    setDraftReply('');
    setDraftAnswerBlocks([]);
  };

  const saveManualAnswer = (qaId: string) => {
    const existing = doc.qa.find((q) => q.id === qaId);

    // Reviewer replying to an Author Note: append reply/follow-up only; never mutate author metadata or prompt
    if (!isAuthorMode && existing?.role === 'author') {
      const trimmedReply = draftReply.trim();
      if (!trimmedReply) return;
      const existingAnswer = existing.answer?.trim();
      const replyAuthor = askedBy.trim() || 'Reviewer';
      const nextAnswer = existingAnswer
        ? `${existingAnswer}\n\n---\n**${replyAuthor} follow-up:**\n${trimmedReply}`
        : trimmedReply;
      onUpdateQa(qaId, {
        answer: nextAnswer,
        status: 'answered',
      });
      cancelInlineEditor(false);
      return;
    }

    const trimmedQuestion = draftQuestion.trim();
    if (!trimmedQuestion) {
      setDraftQuestionError('Question cannot be empty.');
      inlineQuestionInputRef.current?.focus();
      return;
    }

    // Reviewer editing a local/reviewer question: clean edit without author-only tags or 8-type block builder
    if (!isAuthorMode) {
      const trimmedAnswer = draftAnswer.trim();
      const hasBlocks = Boolean(existing?.answerBlocks && existing.answerBlocks.length > 0);
      const hasContent = Boolean(trimmedAnswer || hasBlocks);
      onUpdateQa(qaId, {
        question: trimmedQuestion,
        anchor: draftAnchor,
        answer: trimmedAnswer || undefined,
        status: hasContent ? 'answered' : 'unanswered',
      });
      cancelInlineEditor(false);
      return;
    }

    // Author mode: full editing parity
    const trimmedAskedBy = draftAskedBy.trim();
    const nextTags = draftTagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const trimmed = draftAnswer.trim();
    const cleanedBlocks = sanitizeAnswerBlocks(draftAnswerBlocks);
    const hasContent = Boolean(trimmed || cleanedBlocks);
    onUpdateQa(qaId, {
      question: trimmedQuestion,
      askedBy: trimmedAskedBy || existing?.askedBy || doc.author,
      anchor: draftAnchor,
      tags: nextTags,
      answer: trimmed || undefined,
      answerBlocks: cleanedBlocks,
      status: hasContent ? 'answered' : 'unanswered',
    });
    cancelInlineEditor(false);
  };

  const openInlineEditor = (item: QAItem, triggerKind: 'header' | 'banner' = 'header') => {
    inlineInvokingTriggerRef.current = { qaId: item.id, kind: triggerKind };
    returnInlineFocusQaRef.current = null;
    setDraftQuestionError(null);
    setThreadFoldOverrides((prev) => ({ ...prev, [item.id]: false }));
    setEditingAnswerId(item.id);
    if (!isAuthorMode && item.role === 'author') {
      setDraftReply('');
      return;
    }
    setDraftQuestion(item.question);
    setDraftAskedBy(item.askedBy);
    setDraftAnchor(item.anchor ? { ...item.anchor } : undefined);
    setDraftTagsRaw(item.tags.join(', '));
    setDraftAnswer(item.answer ?? '');
    setDraftAnswerBlocks(item.answerBlocks ? cloneLearningBlocks(item.answerBlocks) : []);
  };

  const handleInlineEditorKeyDown = (e: KeyboardEvent<HTMLDivElement>, qaId: string) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelInlineEditor(true);
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      saveManualAnswer(qaId);
    }
  };

  return (
    <div
      data-scroll-primary="true"
      data-scroll-label="Q&A"
      className="h-full overflow-y-auto bg-[var(--cc-bg-canvas)] px-3 py-4 pb-16 sm:px-5 sm:py-6 lg:px-8 lg:py-8"
    >
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Header + Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cc-border-subtle)] pb-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-[var(--cc-text-primary)] tracking-tight flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-[var(--cc-accent)]" />
              Author &amp; Reviewer Q&amp;A
            </h1>
            <p className="text-xs text-[var(--cc-text-muted)] mt-1">
              {isAuthorMode
                ? 'Document anticipated questions, write or AI-draft answers, and anchor threads to exact code lines.'
                : 'Read curated answers, reply manually, or ask your AI agent locally.'}
            </p>
          </div>
          <button
            ref={composerTriggerRef}
            type="button"
            onClick={(e) => {
              if (composerOpen) {
                closeComposer(false);
              } else {
                openComposer(e.currentTarget);
              }
            }}
            className="cc-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            {isAuthorMode ? 'Add Q&A' : 'Ask Question'}
          </button>
        </div>

        {/* Composer */}
        {composerOpen && (
          <form
            onSubmit={handleSubmit}
            onKeyDown={handleComposerKeyDown}
            className="rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface)] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="cc-eyebrow text-[var(--cc-accent)]">
                {isAuthorMode ? 'New Documented Q&A' : 'Ask a Question'}
              </span>
              {pendingAnchor && (
                <div className="inline-flex items-center gap-1.5 text-xs font-mono px-2 py-0.5 rounded-md bg-[var(--cc-signal-soft)] border border-[var(--cc-signal-border)] text-[var(--cc-signal)]">
                  Anchored to {pendingAnchor.label}
                  <button
                    type="button"
                    onClick={onClearPendingAnchor}
                    aria-label="Clear pending code anchor"
                    className="cc-touch-target text-[var(--cc-signal)] hover:text-[var(--cc-text-primary)] ml-1 px-1.5 inline-flex items-center justify-center"
                  >
                    ×
                  </button>
                </div>
              )}
            </div>
            <div className="space-y-1">
              <input
                ref={composerQuestionInputRef}
                type="text"
                aria-label="Question"
                aria-invalid={Boolean(composerQuestionError)}
                aria-describedby={composerQuestionError ? 'qa-composer-question-error' : undefined}
                required
                placeholder={
                  isAuthorMode
                    ? 'What question might a reviewer ask here?'
                    : 'What would you like to ask about this changelist?'
                }
                value={question}
                onChange={(e) => {
                  const next = e.target.value;
                  setQuestion(next);
                  if (next.trim().length > 0) {
                    setComposerQuestionError(null);
                  } else if (next.length > 0) {
                    setComposerQuestionError('Please enter a question before saving.');
                  }
                }}
                className="cc-input w-full px-3 py-2 text-sm"
              />
              {composerQuestionError && (
                <p
                  id="qa-composer-question-error"
                  role="alert"
                  className="text-[11px] font-medium text-[var(--cc-danger)]"
                >
                  {composerQuestionError}
                </p>
              )}
            </div>
            {isAuthorMode ? (
              <>
                <textarea
                  rows={3}
                  aria-label="Optional answer"
                  placeholder="Optional answer now — supports Markdown (`code`, **bold**, bullets, fenced snippets). Leave blank to reply or click 'Ask AI' after saving."
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  className="cc-input w-full px-3 py-2 text-xs"
                />
                <AnswerBlocksAuthoringSection
                  scopeId="composer"
                  blocks={composerBlocks}
                  files={doc.files}
                  defaultLanguage={
                    resolveFileForAnchor(fileIndex, pendingAnchor ?? composerAnchor)?.language ||
                    defaultDocLanguage
                  }
                  isAuthorMode={isAuthorMode}
                  onChange={setComposerBlocks}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    aria-label="Asked by"
                    placeholder="Asked by (e.g. Alex (Reviewer))"
                    value={askedBy}
                    onChange={(e) => {
                      setAskedByTouched(true);
                      setAskedBy(e.target.value);
                    }}
                    className="cc-input px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    aria-label="Tags"
                    placeholder="Tags (comma-separated: edge-case, error-handling)"
                    value={tagsRaw}
                    onChange={(e) => setTagsRaw(e.target.value)}
                    className="cc-input px-3 py-1.5 text-xs"
                  />
                </div>
              </>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="text"
                    aria-label="Your name"
                    placeholder="Your name (optional, defaults to Reviewer)"
                    value={askedBy}
                    onChange={(e) => {
                      setAskedByTouched(true);
                      setAskedBy(e.target.value);
                    }}
                    className="cc-input flex-1 min-w-[200px] px-3 py-1.5 text-xs"
                  />
                  {!pendingAnchor && doc.files.length > 0 && (
                    <button
                      type="button"
                      aria-expanded={showComposerAnchor}
                      onClick={() => setShowComposerAnchor((v) => !v)}
                      className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs shrink-0"
                    >
                      <Code2 aria-hidden="true" className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
                      {composerAnchor
                        ? `Anchor: ${composerAnchor.label}`
                        : 'Anchor to code (optional)'}
                    </button>
                  )}
                </div>
                {!pendingAnchor && showComposerAnchor && doc.files.length > 0 && (
                  <AnchorEditorSubform
                    anchor={composerAnchor}
                    files={doc.files}
                    labelPrefix="Question"
                    onChange={setComposerAnchor}
                  />
                )}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => closeComposer(true)}
                className="cc-btn-ghost px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isComposerQuestionEmpty}
                className="cc-btn-primary px-3.5 py-1.5 text-xs disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Save Question
              </button>
            </div>
          </form>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
          <ScrollFadeRow
            className="bg-[var(--cc-bg-shell)] rounded-lg border border-[var(--cc-border-subtle)] min-w-0"
            scrollerClassName="flex items-center gap-1 p-0.5"
            fadeFrom="from-[var(--cc-bg-shell)]"
            depsKey={`${effectiveFilter}:${filterPills.length}`}
          >
            {filterPills.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={effectiveFilter === key}
                onClick={() => setFilter(key)}
                className={`cc-touch-pill shrink-0 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  effectiveFilter === key
                    ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-default)]'
                    : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </ScrollFadeRow>

          <div className="flex items-center gap-2 sm:flex-1 sm:justify-end">
            <div className="relative flex-1 sm:min-w-[180px] sm:max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--cc-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="Search questions, answers, and tags"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search questions, answers, tags…"
                className="cc-input w-full pl-8 pr-8 py-1.5 text-xs"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear Q&A search"
                  onClick={() => setSearch('')}
                  className="min-h-[24px] min-w-[24px] inline-flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div
              role="group"
              aria-label="Thread view density"
              className="inline-flex shrink-0 items-center rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={!compactView}
                onClick={() => handleSetCompactView(false)}
                className={`cc-touch-pill inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  !compactView
                    ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-default)]'
                    : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <Maximize2 aria-hidden="true" className="w-3 h-3" />
                Expanded
              </button>
              <button
                type="button"
                aria-pressed={compactView}
                onClick={() => handleSetCompactView(true)}
                className={`cc-touch-pill inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  compactView
                    ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-default)]'
                    : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <Minimize2 aria-hidden="true" className="w-3 h-3" />
                Compact
              </button>
            </div>
          </div>
        </div>

        {/* Polite live region for filter/search count updates */}
        <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          Showing {filtered.length} of {doc.qa.length} Q&amp;A{' '}
          {doc.qa.length === 1 ? 'item' : 'items'}
        </p>

        {/* Polite live region for clipboard copy announcements / inline error */}
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={
            copyStatus?.tone === 'error'
              ? 'rounded-lg border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] px-3 py-2 text-xs text-[var(--cc-text-primary)] flex items-center justify-between gap-2'
              : 'sr-only'
          }
        >
          {copyStatus?.tone === 'error' ? (
            <>
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--cc-danger)] shrink-0" />
                {copyStatus.message}
              </span>
              <button
                type="button"
                onClick={() => setCopyStatus(null)}
                aria-label="Dismiss clipboard error"
                className="min-w-6 min-h-6 inline-flex items-center justify-center rounded text-[11px] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]"
              >
                ×
              </button>
            </>
          ) : (
            copyStatus?.message ?? ''
          )}
        </div>

        {/* Q&A Cards */}
        <div className="space-y-3">
          {filtered.map((item) => {
            const isHighlighted = highlightedQaId === item.id;
            const isAnswering = answeringQaId === item.id;
            const isEditingThis = editingAnswerId === item.id;
            const isReviewerReplyingToAuthor = !isAuthorMode && item.role === 'author';
            const isCollapsed = !isEditingThis && (threadFoldOverrides[item.id] ?? compactView);
            const hasAnswerBlocks = Boolean(item.answerBlocks && item.answerBlocks.length > 0);
            const hasAnswerContent = Boolean(item.answer || hasAnswerBlocks);
            const isAiAssisted =
              hasAnswerContent && item.tags.some((t) => t.toLowerCase() === 'ai-assisted');
            const canDelete = isAuthorMode || item.role === 'local';
            const resolvedLabel = item.resolvedInRevisionId
              ? revisionMap.get(item.resolvedInRevisionId) ?? item.resolvedInRevisionId
              : null;
            const hasSnippet = hasResolvableAnchorSnippet(fileIndex, item.anchor);
            const defaultSnippetVisible =
              readingDepth === 'skim' ? false : defaultGuidedSnippetIds.has(item.id);
            const isSnippetVisible =
              snippetVisibilityOverrides[item.id] ?? defaultSnippetVisible;
            const showSnippet = hasSnippet && !isCollapsed && isSnippetVisible;
            const safeDomId = item.id.replace(/[^a-zA-Z0-9_-]/g, '-');
            const threadBodyId = `qa-thread-body-${safeDomId}`;
            const snippetPanelId = `qa-snippet-${safeDomId}`;
            const roleLabel =
              item.role === 'author'
                ? 'Author'
                : item.role === 'local'
                  ? 'My Note'
                  : 'Reviewer';
            const trimmedAskedBy = item.askedBy.trim();
            const showAskedBy =
              Boolean(trimmedAskedBy) && trimmedAskedBy.toLowerCase() !== roleLabel.toLowerCase();

            return (
              <article
                key={item.id}
                ref={(el) => {
                  if (el) cardRefs.current.set(item.id, el);
                  else cardRefs.current.delete(item.id);
                }}
                className={`group rounded-xl border transition-colors ${
                  isCollapsed ? 'p-3 space-y-2' : 'p-4 space-y-3'
                } ${
                  isHighlighted
                    ? 'border-[var(--cc-accent)] bg-[var(--cc-bg-elevated)] ring-1 ring-[var(--cc-accent)]/40'
                    : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs min-w-0">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--cc-text-secondary)]">
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          item.role === 'author'
                            ? 'bg-[var(--cc-accent)]'
                            : item.role === 'local'
                              ? 'bg-[var(--cc-positive)]'
                              : 'bg-[var(--cc-signal)]'
                        }`}
                      />
                      {roleLabel}
                    </span>
                    {showAskedBy && (
                      <span className="text-[var(--cc-text-muted)]">· {trimmedAskedBy}</span>
                    )}
                    {isAiAssisted && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cc-accent)]">
                        <span aria-hidden="true" className="text-[var(--cc-text-faint)]">
                          ·
                        </span>
                        <Sparkles aria-hidden="true" className="w-3 h-3 shrink-0" />
                        AI-assisted
                      </span>
                    )}
                    {resolvedLabel && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cc-positive)]">
                        <span aria-hidden="true" className="text-[var(--cc-text-faint)]">
                          ·
                        </span>
                        <CheckCircle2 aria-hidden="true" className="w-3 h-3 shrink-0" />
                        Resolved in {resolvedLabel}
                      </span>
                    )}
                    {item.anchor && (
                      <span className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title={`Jump to ${item.anchor.label}`}
                          onClick={() => onJumpToAnchor(item.anchor!)}
                          className="min-h-[24px] inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded-md bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] text-[var(--cc-signal)] hover:border-[var(--cc-signal-border)] transition-colors"
                        >
                          {item.anchor.label}
                          <ArrowUpRight aria-hidden="true" className="w-3 h-3 shrink-0" />
                        </button>
                        {hasSnippet && (
                          <button
                            type="button"
                            aria-expanded={showSnippet}
                            aria-controls={snippetPanelId}
                            title={
                              showSnippet
                                ? 'Hide inline code preview'
                                : 'Show inline code preview'
                            }
                            onClick={() => {
                              if (isCollapsed) {
                                setThreadFoldOverrides((prev) => ({
                                  ...prev,
                                  [item.id]: false,
                                }));
                                setSnippetVisibilityOverrides((prev) => ({
                                  ...prev,
                                  [item.id]: true,
                                }));
                              } else {
                                setSnippetVisibilityOverrides((prev) => ({
                                  ...prev,
                                  [item.id]: !isSnippetVisible,
                                }));
                              }
                            }}
                            className={`cc-touch-pill min-h-[24px] inline-flex items-center gap-1 font-sans text-[11px] font-medium px-1.5 py-0.5 rounded-md transition-colors ${
                              showSnippet
                                ? 'bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                                : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)]'
                            }`}
                          >
                            <Code2 aria-hidden="true" className="w-3 h-3 shrink-0" />
                            {showSnippet ? 'Hide preview' : 'Preview'}
                          </button>
                        )}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {isAuthorMode && (
                      <ClarityTooltip label={item.pinned ? 'Unpin' : 'Pin to top'}>
                        <button
                          type="button"
                          aria-pressed={Boolean(item.pinned)}
                          onClick={() => onTogglePin(item.id)}
                          aria-label={item.pinned ? 'Unpin Q&A' : 'Pin Q&A'}
                          className={`cc-touch-target p-2 sm:p-1.5 rounded-lg border transition-all inline-flex items-center justify-center ${
                            item.pinned
                              ? 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)]'
                              : 'border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] opacity-60 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)]'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                      </ClarityTooltip>
                    )}
                    {isReviewerReplyingToAuthor ? (
                      <button
                        ref={(el) => {
                          if (el) cardEditTriggerRefs.current.set(item.id, el);
                          else cardEditTriggerRefs.current.delete(item.id);
                        }}
                        type="button"
                        onClick={() => openInlineEditor(item, 'header')}
                        title="Add a follow-up reply without modifying the author note"
                        aria-label="Reply to author note"
                        className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                      >
                        <CornerDownRight aria-hidden="true" className="w-3 h-3 text-[var(--cc-text-muted)]" />
                        Reply
                      </button>
                    ) : (
                      <button
                        ref={(el) => {
                          if (el) cardEditTriggerRefs.current.set(item.id, el);
                          else cardEditTriggerRefs.current.delete(item.id);
                        }}
                        type="button"
                        onClick={() => openInlineEditor(item, 'header')}
                        title={hasAnswerContent ? 'Edit answer' : 'Write manual answer'}
                        aria-label={hasAnswerContent ? 'Edit answer' : 'Write manual answer'}
                        className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                      >
                        <Pencil aria-hidden="true" className="w-3 h-3 text-[var(--cc-text-muted)]" />
                        {hasAnswerContent ? 'Edit' : 'Reply'}
                      </button>
                    )}
                    <ClarityTooltip
                      label={
                        copiedId === item.id
                          ? 'Copied Markdown'
                          : 'Copy Markdown snippet to share back'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => void copyQaSnippet(item)}
                        aria-label={copiedId === item.id ? 'Copied Markdown' : 'Copy Markdown'}
                        className={`cc-touch-target p-2 sm:p-1.5 rounded-lg border transition-all inline-flex items-center justify-center ${
                          copiedId === item.id
                            ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)]'
                            : 'border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] opacity-60 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)]'
                        }`}
                      >
                        {copiedId === item.id ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </ClarityTooltip>
                    {canDelete && (
                      <ClarityTooltip label="Delete Q&A thread">
                        <button
                          type="button"
                          onClick={() => setPendingDeleteQa(item)}
                          aria-label="Delete Q&A thread"
                          className="cc-touch-target p-2 sm:p-1.5 rounded-lg border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] opacity-60 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:text-[var(--cc-danger)] hover:border-[var(--cc-danger-border)] transition-all inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </ClarityTooltip>
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <h2 className="font-display text-[15px] font-semibold text-[var(--cc-text-primary)] leading-snug">
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      aria-controls={threadBodyId}
                      title={isCollapsed ? 'Expand thread' : 'Collapse thread'}
                      onClick={() =>
                        setThreadFoldOverrides((prev) => ({
                          ...prev,
                          [item.id]: !isCollapsed,
                        }))
                      }
                      className="w-full min-h-[24px] min-w-[24px] flex items-start gap-2 text-left rounded-md px-1 py-0.5 -mx-1 -my-0.5 hover:bg-[var(--cc-bg-elevated)]/70 transition-colors cursor-pointer group/qrow"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-0.5 inline-flex items-center justify-center text-[var(--cc-text-muted)] group-hover/qrow:text-[var(--cc-text-primary)] shrink-0"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">{item.question}</span>
                    </button>
                  </h2>
                  {isCollapsed && (
                    <div className="pl-6 flex flex-wrap items-center gap-2 text-[11px] text-[var(--cc-text-muted)]">
                      <span
                        className={
                          hasAnswerContent
                            ? 'text-[var(--cc-positive)] font-medium'
                            : 'text-[var(--cc-signal)] font-medium'
                        }
                      >
                        {hasAnswerContent ? 'Answered' : 'Unanswered'}
                      </span>
                      {hasAnswerBlocks && (
                        <span className="font-mono">
                          · {item.answerBlocks!.length}{' '}
                          {item.answerBlocks!.length === 1 ? 'visual block' : 'visual blocks'}
                        </span>
                      )}
                      {item.tags.length > 0 && (
                        <span className="font-mono truncate">
                          · {item.tags.slice(0, 3).map((tag) => `#${tag}`).join(' ')}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {!isCollapsed && (
                  <div id={threadBodyId} className="space-y-3">
                    {/* Shared inline code excerpt across Audit & Q&A */}
                    {hasSnippet && showSnippet && item.anchor && (
                      <div id={snippetPanelId}>
                        <AnchorCodeSnippet
                          anchor={item.anchor}
                          fileIndex={fileIndex}
                          onJumpToAnchor={onJumpToAnchor}
                          tone="signal"
                        />
                      </div>
                    )}

                    {isEditingThis && isReviewerReplyingToAuthor ? (
                      <>
                        {item.answer && (
                          <div className="rounded-lg bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] p-3.5 text-[13px] text-[var(--cc-text-secondary)] leading-relaxed">
                            <RichProse text={item.answer} />
                          </div>
                        )}
                        {hasAnswerBlocks && (
                          <LearningBlockList
                            blocks={item.answerBlocks!}
                            scopeKey={item.id}
                            docId={doc.id}
                            files={doc.files}
                            readingDepth={readingDepth}
                            collapsible
                            onJumpToAnchor={onJumpToAnchor}
                            onStartPinpoint={onStartPinpoint}
                          />
                        )}
                        <div
                          onKeyDown={(e) => handleInlineEditorKeyDown(e, item.id)}
                          className="space-y-2.5 rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="cc-eyebrow text-[var(--cc-accent)]">
                              Add Reply / Follow-Up
                            </span>
                            {item.answer && (
                              <span className="text-[11px] text-[var(--cc-text-muted)]">
                                Appends below the author&apos;s note
                              </span>
                            )}
                          </div>
                          <textarea
                            ref={inlineReplyTextareaRef}
                            rows={3}
                            aria-label="Add reply or follow-up"
                            value={draftReply}
                            onChange={(e) => setDraftReply(e.target.value)}
                            placeholder="Write a follow-up question, clarification, or note for the author…"
                            className="cc-input w-full px-3 py-2 text-xs"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => cancelInlineEditor(true)}
                              className="cc-btn-ghost px-2.5 py-1 text-xs"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={!draftReply.trim()}
                              onClick={() => saveManualAnswer(item.id)}
                              className="cc-btn-primary px-3 py-1 text-xs disabled:opacity-50"
                            >
                              Add Reply
                            </button>
                          </div>
                        </div>
                      </>
                    ) : isEditingThis && !isAuthorMode ? (
                      <div
                        onKeyDown={(e) => handleInlineEditorKeyDown(e, item.id)}
                        className="space-y-2.5 rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] p-3"
                      >
                        <div className="space-y-1">
                          <input
                            ref={inlineQuestionInputRef}
                            type="text"
                            aria-label="Edit question"
                            aria-invalid={Boolean(draftQuestionError)}
                            aria-describedby={
                              draftQuestionError ? `qa-edit-question-error-${safeDomId}` : undefined
                            }
                            value={draftQuestion}
                            onChange={(e) => {
                              const next = e.target.value;
                              setDraftQuestion(next);
                              setDraftQuestionError(
                                next.trim().length === 0 ? 'Question cannot be empty.' : null
                              );
                            }}
                            placeholder="Question"
                            className="cc-input w-full px-3 py-1.5 text-xs font-medium"
                          />
                          {draftQuestionError && (
                            <p
                              id={`qa-edit-question-error-${safeDomId}`}
                              role="alert"
                              className="text-[11px] font-medium text-[var(--cc-danger)]"
                            >
                              {draftQuestionError}
                            </p>
                          )}
                        </div>
                        <textarea
                          ref={inlineReplyTextareaRef}
                          rows={3}
                          aria-label="Edit answer"
                          value={draftAnswer}
                          onChange={(e) => setDraftAnswer(e.target.value)}
                          placeholder="Write your reply or note (Markdown supported)…"
                          className="cc-input w-full px-3 py-2 text-xs"
                        />
                        {doc.files.length > 0 && (
                          <AnchorEditorSubform
                            anchor={draftAnchor}
                            files={doc.files}
                            labelPrefix="Edit Q&A"
                            onChange={setDraftAnchor}
                          />
                        )}
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => cancelInlineEditor(true)}
                            className="cc-btn-ghost px-2.5 py-1 text-xs"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => saveManualAnswer(item.id)}
                            className="cc-btn-primary px-3 py-1 text-xs"
                          >
                            Save Changes
                          </button>
                        </div>
                      </div>
                    ) : isEditingThis ? (
                      <div
                        onKeyDown={(e) => handleInlineEditorKeyDown(e, item.id)}
                        className="space-y-2.5 rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] p-3"
                      >
                        <div className="space-y-1">
                          <input
                            ref={inlineQuestionInputRef}
                            type="text"
                            aria-label="Edit question"
                            aria-invalid={Boolean(draftQuestionError)}
                            aria-describedby={
                              draftQuestionError ? `qa-edit-question-error-${safeDomId}` : undefined
                            }
                            value={draftQuestion}
                            onChange={(e) => {
                              const next = e.target.value;
                              setDraftQuestion(next);
                              setDraftQuestionError(
                                next.trim().length === 0 ? 'Question cannot be empty.' : null
                              );
                            }}
                            placeholder="Question"
                            className="cc-input w-full px-3 py-1.5 text-xs font-medium"
                          />
                          {draftQuestionError && (
                            <p
                              id={`qa-edit-question-error-${safeDomId}`}
                              role="alert"
                              className="text-[11px] font-medium text-[var(--cc-danger)]"
                            >
                              {draftQuestionError}
                            </p>
                          )}
                        </div>
                        <textarea
                          ref={inlineReplyTextareaRef}
                          rows={3}
                          aria-label="Edit answer"
                          value={draftAnswer}
                          onChange={(e) => setDraftAnswer(e.target.value)}
                          placeholder="Write a clear, concise Markdown answer grounded in the changelist (`code`, **bold**, bullets)…"
                          className="cc-input w-full px-3 py-2 text-xs"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            aria-label="Edit asked by"
                            value={draftAskedBy}
                            onChange={(e) => setDraftAskedBy(e.target.value)}
                            placeholder="Asked by (e.g. Alex (Reviewer))"
                            className="cc-input w-full px-3 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            aria-label="Edit tags"
                            value={draftTagsRaw}
                            onChange={(e) => setDraftTagsRaw(e.target.value)}
                            placeholder="Tags (comma-separated: edge-case, error-handling)"
                            className="cc-input w-full px-3 py-1.5 text-xs"
                          />
                        </div>
                        <AnchorEditorSubform
                          anchor={draftAnchor}
                          files={doc.files}
                          labelPrefix="Edit Q&A"
                          onChange={setDraftAnchor}
                        />
                        <AnswerBlocksAuthoringSection
                          scopeId={`edit-${item.id}`}
                          blocks={draftAnswerBlocks}
                          files={doc.files}
                          defaultLanguage={
                            resolveFileForAnchor(fileIndex, draftAnchor ?? item.anchor)?.language ||
                            defaultDocLanguage
                          }
                          isAuthorMode={isAuthorMode}
                          onChange={setDraftAnswerBlocks}
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => cancelInlineEditor(true)}
                            className="cc-btn-ghost px-2.5 py-1 text-xs"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => saveManualAnswer(item.id)}
                            className="cc-btn-primary px-3 py-1 text-xs"
                          >
                            Save Answer
                          </button>
                        </div>
                      </div>
                    ) : hasAnswerContent ? (
                      <>
                        {item.answer && (
                          <div className="rounded-lg bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] p-3.5 text-[13px] text-[var(--cc-text-secondary)] leading-relaxed">
                            <RichProse text={item.answer} />
                          </div>
                        )}
                        {hasAnswerBlocks && (
                          <LearningBlockList
                            blocks={item.answerBlocks!}
                            scopeKey={item.id}
                            docId={doc.id}
                            files={doc.files}
                            readingDepth={readingDepth}
                            collapsible
                            onJumpToAnchor={onJumpToAnchor}
                            onStartPinpoint={onStartPinpoint}
                          />
                        )}
                      </>
                    ) : (
                      <div className="rounded-lg border border-dashed border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] p-3 flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs text-[var(--cc-signal)]">
                          Not answered yet — reply manually or let AI draft an answer grounded in this CL.
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            ref={(el) => {
                              if (el) cardWriteReplyTriggerRefs.current.set(item.id, el);
                              else cardWriteReplyTriggerRefs.current.delete(item.id);
                            }}
                            type="button"
                            onClick={() => openInlineEditor(item, 'banner')}
                            className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                          >
                            <Pencil className="w-3 h-3" />
                            Write Reply
                          </button>
                          <button
                            type="button"
                            disabled={isAnswering}
                            onClick={() => onAskAiToAnswer(item)}
                            className="cc-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-50"
                          >
                            {isAnswering ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                Answering…
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5" />
                                Ask AI{aiProviderLabel ? ` (${aiProviderLabel})` : ''}
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {item.tags.map((tag) => (
                          <span
                            key={tag}
                            className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {filtered.length === 0 && (
            <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-10 text-center space-y-3">
              <div className="w-10 h-10 rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-elevated)] flex items-center justify-center mx-auto">
                <HelpCircle className="w-5 h-5 text-[var(--cc-text-muted)]" />
              </div>
              {doc.qa.length === 0 ? (
                <>
                  <div className="space-y-1">
                    <div className="font-display text-sm font-semibold text-[var(--cc-text-primary)]">
                      No questions yet
                    </div>
                    <p className="text-xs text-[var(--cc-text-muted)]">
                      Ask a question about any file, line, or design choice in this changelist.
                    </p>
                  </div>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={(e) => openComposer(e.currentTarget)}
                      className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Ask a Question
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1">
                    <div className="font-display text-sm font-semibold text-[var(--cc-text-primary)]">
                      No matching questions
                    </div>
                    <p className="text-xs text-[var(--cc-text-muted)]">
                      No questions match the active search or filter.
                    </p>
                  </div>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('');
                        setFilter('all');
                      }}
                      className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
                    >
                      <X className="w-3.5 h-3.5" />
                      Clear Filters
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDeleteQa)}
        title="Delete Q&A Thread"
        description={
          pendingDeleteQa
            ? `Remove the Q&A thread "${
                pendingDeleteQa.question.length > 120
                  ? `${pendingDeleteQa.question.slice(0, 117)}…`
                  : pendingDeleteQa.question
              }" from this briefing? You can restore it with Undo from the notification.`
            : ''
        }
        confirmLabel="Delete Thread"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          if (pendingDeleteQa) {
            onDeleteQa(pendingDeleteQa.id);
          }
          setPendingDeleteQa(null);
        }}
        onCancel={() => setPendingDeleteQa(null)}
      />
    </div>
  );
}
