import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  BookmarkPlus,
  ChevronDown,
  Clock,
  CornerUpLeft,
  Flag,
  Loader2,
  RotateCcw,
  Settings2,
  Sparkles,
} from 'lucide-react';
import type { AISettings, AssumptionItem } from '@shared/schema';
import { cn } from '@/lib/cn';
import { RichProse } from '@/lib/markdown';
import { getScrollBehavior } from '@/lib/motion';
import { MermaidDiagram } from '@/components/LearningBlocks';
import {
  deriveConceptTitle,
  PROVIDER_LABELS,
  type ChatMessage,
} from './aiDrawerTypes';

const MERMAID_FENCE_SPLIT_RE = /(```mermaid[ \t]*\r?\n[\s\S]*?```)/gi;
const MERMAID_FENCE_MATCH_RE = /^```mermaid[ \t]*\r?\n([\s\S]*?)```$/i;
const NEAR_BOTTOM_THRESHOLD_PX = 64;

function isElementNearBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_THRESHOLD_PX;
}

function RichChatBody({ text }: { text: string }) {
  const segments = text.split(MERMAID_FENCE_SPLIT_RE);
  return (
    <div className="space-y-2">
      {segments.map((seg, segIdx) => {
        const mermaidMatch = seg.match(MERMAID_FENCE_MATCH_RE);
        if (mermaidMatch) {
          return (
            <div
              key={segIdx}
              className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-2.5 overflow-x-auto cc-scroll-thin"
            >
              <MermaidDiagram chart={mermaidMatch[1].trimEnd()} />
            </div>
          );
        }
        if (!seg.trim()) return null;
        return <RichProse key={segIdx} text={seg} compact />;
      })}
    </div>
  );
}

interface AssistantReplyActionsProps {
  msg: ChatMessage;
  question: string;
  isAuthorMode: boolean;
  menuOpen: boolean;
  onSetMenuOpen: (open: boolean) => void;
  onRegisterTrigger?: (el: HTMLButtonElement | null) => void;
  onSaveReplyToQa: (question: string, answer: string, contextLabel?: string) => void;
  onProposeConceptFromText: (title: string, relevance: string) => void;
  onPromoteRisk?: (
    statement: string,
    guard: string,
    contextLabel?: string,
    status?: AssumptionItem['status'],
    severity?: AssumptionItem['severity']
  ) => void;
}

function AssistantReplyActions({
  msg,
  question,
  isAuthorMode,
  menuOpen,
  onSetMenuOpen,
  onRegisterTrigger,
  onSaveReplyToQa,
  onProposeConceptFromText,
  onPromoteRisk,
}: AssistantReplyActionsProps) {
  const [savedQa, setSavedQa] = useState(false);
  const [flaggedTodo, setFlaggedTodo] = useState(false);
  const [loggedCheck, setLoggedCheck] = useState(false);
  const [queuedConcept, setQueuedConcept] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const hasSecondaryActions = Boolean(onPromoteRisk) || isAuthorMode;
  const menuId = `cc-ai-promote-${msg.id}`;

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onSetMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [menuOpen, onSetMenuOpen]);

  const promoteRisk = (
    status: AssumptionItem['status'],
    severity: AssumptionItem['severity']
  ) => {
    if (!onPromoteRisk) return;
    const firstLine =
      msg.text
        .split('\n')
        .map((l) => l.replace(/^[-*#>\d.\s]+/, '').replace(/[*`]/g, '').trim())
        .find((l) => l.length > 15) ?? msg.text.slice(0, 140);
    onPromoteRisk(
      firstLine.slice(0, 180),
      msg.text.slice(0, 260),
      msg.contextLabel,
      status,
      severity
    );
  };

  return (
    <div
      ref={containerRef}
      onKeyDown={(e) => {
        if (menuOpen && e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          onSetMenuOpen(false);
          triggerRef.current?.focus();
        }
      }}
      className="mt-3 pt-2.5 border-t border-[var(--cc-border-subtle)] space-y-2"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={savedQa}
          onClick={() => {
            if (savedQa) return;
            onSaveReplyToQa(question, msg.text, msg.contextLabel);
            setSavedQa(true);
            setAnnouncement('Reply saved to Q&A.');
          }}
          className={cn(
            'inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] rounded-lg border text-xs font-medium transition-colors',
            savedQa
              ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] cursor-default'
              : 'cc-btn-secondary'
          )}
        >
          {savedQa ? (
            <span>Saved ✓</span>
          ) : (
            <>
              <BookmarkPlus className="w-3.5 h-3.5 text-[var(--cc-violet)]" aria-hidden="true" />
              <span>Save to Q&amp;A</span>
            </>
          )}
        </button>

        {hasSecondaryActions && (
          <button
            ref={(el) => {
              triggerRef.current = el;
              onRegisterTrigger?.(el);
            }}
            type="button"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => onSetMenuOpen(!menuOpen)}
            className={cn(
              'inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded-lg border text-xs font-medium transition-colors',
              menuOpen
                ? 'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)]'
                : 'border-[var(--cc-border-default)] bg-transparent text-[var(--cc-text-secondary)] hover:border-[var(--cc-violet-border)] hover:bg-[var(--cc-violet-soft)]/50 hover:text-[var(--cc-violet)]'
            )}
          >
            <span>Promote</span>
            <ChevronDown
              className={cn(
                'w-3.5 h-3.5 transition-transform motion-reduce:transition-none',
                menuOpen && 'rotate-180'
              )}
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      {hasSecondaryActions && menuOpen && (
        <div
          id={menuId}
          role="group"
          aria-label="Promote reply actions"
          data-cc-ai-promote-open="true"
          className="rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] p-1.5 flex flex-wrap gap-1.5"
        >
          {onPromoteRisk && (
            <>
              <button
                type="button"
                disabled={flaggedTodo}
                onClick={() => {
                  if (flaggedTodo) return;
                  promoteRisk('flagged', 'high');
                  setFlaggedTodo(true);
                  setAnnouncement('Flagged as TODO.');
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] rounded-md border text-xs font-medium transition-colors',
                  flaggedTodo
                    ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] cursor-default'
                    : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)]'
                )}
              >
                {flaggedTodo ? (
                  <span>Flagged ✓</span>
                ) : (
                  <>
                    <Flag className="w-3.5 h-3.5 text-[var(--cc-danger)]" aria-hidden="true" />
                    <span>Flag as TODO</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={loggedCheck}
                onClick={() => {
                  if (loggedCheck) return;
                  promoteRisk('unverified', 'medium');
                  setLoggedCheck(true);
                  setAnnouncement('Logged as risk check.');
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] rounded-md border text-xs font-medium transition-colors',
                  loggedCheck
                    ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] cursor-default'
                    : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)]'
                )}
              >
                {loggedCheck ? (
                  <span>Logged ✓</span>
                ) : (
                  <>
                    <Clock className="w-3.5 h-3.5 text-[var(--cc-signal)]" aria-hidden="true" />
                    <span>Log Risk Check</span>
                  </>
                )}
              </button>
            </>
          )}

          {isAuthorMode && (
            <button
              type="button"
              disabled={queuedConcept}
              onClick={() => {
                if (queuedConcept) return;
                onProposeConceptFromText(
                  deriveConceptTitle(question, msg.text, msg.contextLabel),
                  msg.text.replace(/[#*`]/g, '').slice(0, 220)
                );
                setQueuedConcept(true);
                setAnnouncement('Concept queued.');
              }}
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] rounded-md border text-xs font-medium transition-colors',
                queuedConcept
                  ? 'border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] cursor-default'
                  : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)]'
              )}
            >
              {queuedConcept ? (
                <span>Queued ✓</span>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-[var(--cc-violet)]" aria-hidden="true" />
                  <span>Queue Concept</span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}

interface AIChatMessagesProps {
  messages: ChatMessage[];
  busy: boolean;
  streamingMsgId: string | null;
  settings: AISettings;
  isAuthorMode: boolean;
  dismissPromoteRef?: { current: (() => boolean) | null };
  onSaveReplyToQa: (question: string, answer: string, contextLabel?: string) => void;
  onProposeConceptFromText: (title: string, relevance: string) => void;
  onPromoteRisk?: (
    statement: string,
    guard: string,
    contextLabel?: string,
    status?: AssumptionItem['status'],
    severity?: AssumptionItem['severity']
  ) => void;
  onRetryPrompt?: (errorMsgId: string, prompt: string, contextLabel?: string) => void;
  onRestorePrompt?: (prompt: string, contextLabel?: string) => void;
  onOpenSettings?: () => void;
}

export function AIChatMessages({
  messages,
  busy,
  streamingMsgId,
  settings,
  isAuthorMode,
  dismissPromoteRef,
  onSaveReplyToQa,
  onProposeConceptFromText,
  onPromoteRisk,
  onRetryPrompt,
  onRestorePrompt,
  onOpenSettings,
}: AIChatMessagesProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const jumpingToLatestRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  const lastUserMsgIdRef = useRef<string | null>(null);
  const prevBusyRef = useRef(busy);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [streamStatusAnnouncement, setStreamStatusAnnouncement] = useState('');
  const [openPromoteMsgId, setOpenPromoteMsgId] = useState<string | null>(null);
  const openPromoteMsgIdRef = useRef<string | null>(null);
  openPromoteMsgIdRef.current = openPromoteMsgId;
  const promoteTriggerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const dismissOpenPromote = useCallback((): boolean => {
    const activeId = openPromoteMsgIdRef.current;
    if (!activeId) return false;
    openPromoteMsgIdRef.current = null;
    setOpenPromoteMsgId(null);
    promoteTriggerRefs.current.get(activeId)?.focus();
    return true;
  }, []);

  useEffect(() => {
    if (!dismissPromoteRef) return;
    dismissPromoteRef.current = dismissOpenPromote;
    return () => {
      if (dismissPromoteRef.current === dismissOpenPromote) {
        dismissPromoteRef.current = null;
      }
    };
  }, [dismissPromoteRef, dismissOpenPromote]);

  useEffect(() => {
    if (openPromoteMsgId && !messages.some((m) => m.id === openPromoteMsgId)) {
      openPromoteMsgIdRef.current = null;
      setOpenPromoteMsgId(null);
    }
  }, [messages, openPromoteMsgId]);

  const isStreamingDelta = Boolean(busy && streamingMsgId);

  const scrollToBottom = useCallback((behavior: ScrollBehavior) => {
    const container = scrollContainerRef.current;
    if (container && typeof container.scrollTo === 'function') {
      container.scrollTo({ top: container.scrollHeight, behavior });
      return;
    }
    if (container) {
      container.scrollTop = container.scrollHeight;
      return;
    }
    listEndRef.current?.scrollIntoView({ behavior });
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const nearBottom = isElementNearBottom(el);
    if (nearBottom) {
      jumpingToLatestRef.current = false;
      isNearBottomRef.current = true;
      setIsNearBottom(true);
    } else if (jumpingToLatestRef.current) {
      if (el.scrollTop < lastScrollTopRef.current) {
        jumpingToLatestRef.current = false;
        isNearBottomRef.current = false;
        setIsNearBottom(false);
      }
    } else {
      isNearBottomRef.current = false;
      setIsNearBottom(false);
    }
    lastScrollTopRef.current = el.scrollTop;
  }, []);

  const handleJumpToLatest = useCallback(() => {
    jumpingToLatestRef.current = true;
    isNearBottomRef.current = true;
    setIsNearBottom(true);
    scrollToBottom(getScrollBehavior('smooth'));
  }, [scrollToBottom]);

  useEffect(() => {
    const lastMsg = messages[messages.length - 1];
    const justSentUserMsg =
      lastMsg?.role === 'user' && lastMsg.id !== lastUserMsgIdRef.current;
    if (justSentUserMsg) {
      lastUserMsgIdRef.current = lastMsg.id;
      jumpingToLatestRef.current = false;
      isNearBottomRef.current = true;
      setIsNearBottom(true);
    }

    if (!justSentUserMsg && !isNearBottomRef.current) {
      return;
    }

    const behavior: ScrollBehavior = isStreamingDelta
      ? 'auto'
      : getScrollBehavior('smooth');
    scrollToBottom(behavior);
  }, [messages, busy, isStreamingDelta, scrollToBottom]);

  // Announce response lifecycle transitions calmly without spamming on every streamed token delta
  useEffect(() => {
    const wasBusy = prevBusyRef.current;
    prevBusyRef.current = busy;
    if (!wasBusy && busy) {
      setStreamStatusAnnouncement('AI is generating a response.');
    } else if (wasBusy && !busy) {
      const lastMsg = messages[messages.length - 1];
      if (lastMsg?.role === 'assistant') {
        setStreamStatusAnnouncement('AI response complete.');
      } else if (lastMsg?.role === 'error') {
        setStreamStatusAnnouncement('AI request failed.');
      } else {
        setStreamStatusAnnouncement('AI response stopped.');
      }
    }
  }, [busy, messages]);

  const findPrecedingUserPrompt = (idx: number): { text: string; contextLabel?: string } | null => {
    for (let i = idx - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        return { text: messages[i].text, contextLabel: messages[i].contextLabel };
      }
    }
    return null;
  };

  return (
    <div
      ref={scrollContainerRef}
      role="log"
      aria-live={isStreamingDelta ? 'off' : 'polite'}
      aria-busy={busy}
      aria-label="AI chat messages"
      onScroll={handleScroll}
      className="relative flex-1 min-h-0 overflow-y-auto cc-overscroll-contain p-4 space-y-3 bg-[var(--cc-bg-canvas)]"
    >
      {messages.map((msg, idx) => {
        const precedingUser = msg.role !== 'user' ? findPrecedingUserPrompt(idx) : null;
        const recoveryPrompt = msg.failedPrompt ?? precedingUser?.text;
        const recoveryContext = msg.failedContextLabel ?? msg.contextLabel ?? precedingUser?.contextLabel;

        return (
          <div
            key={msg.id}
            className={`rounded-xl p-3.5 text-[13px] leading-relaxed ${
              msg.role === 'user'
                ? 'bg-[var(--cc-violet-soft)] border border-[var(--cc-violet-border)] text-[var(--cc-text-primary)] ml-6'
                : msg.role === 'error'
                  ? 'bg-[var(--cc-danger-soft)] border border-[var(--cc-danger-border)] text-[var(--cc-danger)]'
                  : 'bg-[var(--cc-bg-surface)] border border-[var(--cc-border-default)] text-[var(--cc-text-secondary)] mr-2'
            }`}
          >
            {msg.contextLabel && (
              <div className="inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--cc-bg-surface)]/80 border border-[var(--cc-violet-border)] text-[11px] font-mono text-[var(--cc-violet)] mb-1.5">
                Focus: {msg.contextLabel}
              </div>
            )}
            <RichChatBody text={msg.text} />

            {msg.role === 'error' && (onRetryPrompt || onRestorePrompt || onOpenSettings) && (
              <div className="mt-3 pt-2.5 border-t border-[var(--cc-danger-border)] flex flex-wrap items-center gap-1.5">
                {onRetryPrompt && recoveryPrompt && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRetryPrompt(msg.id, recoveryPrompt, recoveryContext)}
                    className="cc-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] text-xs disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[var(--cc-violet)]" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                )}
                {onRestorePrompt && recoveryPrompt && (
                  <button
                    type="button"
                    onClick={() => onRestorePrompt(recoveryPrompt, recoveryContext)}
                    className="cc-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] text-xs"
                  >
                    <CornerUpLeft className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" aria-hidden="true" />
                    <span>Restore to input</span>
                  </button>
                )}
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="cc-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] text-xs"
                  >
                    <Settings2 className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" aria-hidden="true" />
                    <span>Open Settings</span>
                  </button>
                )}
              </div>
            )}

            {msg.role === 'assistant' && idx > 0 && msg.id !== streamingMsgId && (
              <AssistantReplyActions
                msg={msg}
                question={precedingUser?.text ?? 'AI Agent Exploration'}
                isAuthorMode={isAuthorMode}
                menuOpen={openPromoteMsgId === msg.id}
                onSetMenuOpen={(nextOpen) => {
                  const nextId = nextOpen ? msg.id : openPromoteMsgIdRef.current === msg.id ? null : openPromoteMsgIdRef.current;
                  openPromoteMsgIdRef.current = nextId;
                  setOpenPromoteMsgId(nextId);
                }}
                onRegisterTrigger={(el) => {
                  if (el) promoteTriggerRefs.current.set(msg.id, el);
                  else promoteTriggerRefs.current.delete(msg.id);
                }}
                onSaveReplyToQa={onSaveReplyToQa}
                onProposeConceptFromText={onProposeConceptFromText}
                onPromoteRisk={onPromoteRisk}
              />
            )}
          </div>
        );
      })}
      {busy && !messages.some((m) => m.id === streamingMsgId) && (
        <div
          role="status"
          className="rounded-xl bg-[var(--cc-bg-surface)] border border-[var(--cc-violet-border)] p-3 text-xs text-[var(--cc-text-muted)] flex items-center gap-2"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--cc-violet)]" />
          Thinking with {PROVIDER_LABELS[settings.provider]}
          {settings.model && settings.provider !== 'demo' ? ` (${settings.model})` : ''}…
        </div>
      )}
      <div ref={listEndRef} />
      {!isNearBottom && messages.length > 0 && (
        <div className="sticky bottom-2 z-10 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={handleJumpToLatest}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)]/95 backdrop-blur-sm px-3 py-1.5 text-xs font-medium text-[var(--cc-text-primary)] shadow-md hover:border-[var(--cc-violet-border)] hover:text-[var(--cc-violet)] transition-colors"
          >
            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Jump to latest</span>
          </button>
        </div>
      )}
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {streamStatusAnnouncement}
      </span>
    </div>
  );
}
