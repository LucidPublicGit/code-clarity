import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Popover } from '@base-ui/react/popover';
import { ArrowUpRight, BookOpen, Check, Code2, Copy, X } from 'lucide-react';
import type { CodeAnchor, GlossaryTerm } from '@shared/schema';
import { copyTextToClipboard } from './clipboard';
import {
  findGlossaryMatch,
  getGlossaryCanonicalKey,
  splitTextWithGlossary,
  useGlossary,
  type GlossaryContextValue,
} from './glossaryContext';
import { highlightLine } from './highlight';
import type { ReadingDepth } from './readingDepth';

export interface RichProseProps {
  text: string;
  className?: string;
  compact?: boolean;
}

/**
 * Allows only explicit http(s):// URLs to prevent javascript:, data:, or file: injection.
 */
export function isSafeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

const HTML_ENTITY_RE = /&(lt|gt|amp|quot|#x27|#39|nbsp);/gi;

function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes('&')) return input;
  return input.replace(HTML_ENTITY_RE, (full, entity: string) => {
    switch (entity.toLowerCase()) {
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'amp':
        return '&';
      case 'quot':
        return '"';
      case '#x27':
      case '#39':
        return "'";
      case 'nbsp':
        return '\u00A0';
      default:
        return full;
    }
  });
}

const HLJS_SPAN_TAG_RE = /<span class="([^"]+)">|<\/span>/g;
const SAFE_HLJS_CLASS_TOKEN_RE = /^[a-z0-9_-]+$/i;

function sanitizeHljsClassName(raw: string): string | null {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  if (!tokens[0].startsWith('hljs-') && tokens[0] !== 'subst') return null;
  if (!tokens.every((t) => SAFE_HLJS_CLASS_TOKEN_RE.test(t))) return null;
  return tokens.join(' ');
}

/**
 * Pure-React parser for highlight.js `<span class="hljs-...">` output with HTML entity
 * decoding and zero `dangerouslySetInnerHTML`, keeping Markdown rendering 100% XSS-safe.
 */
export function renderHighlightedTokens(
  highlightedHtml: string,
  keyPrefix = 'hl'
): ReactNode[] {
  if (!highlightedHtml) return [];

  const stack: Array<{ className: string | null; children: ReactNode[] }> = [
    { className: null, children: [] },
  ];

  HLJS_SPAN_TAG_RE.lastIndex = 0;
  let lastIndex = 0;
  let keySeq = 0;
  let match: RegExpExecArray | null;

  while ((match = HLJS_SPAN_TAG_RE.exec(highlightedHtml)) !== null) {
    if (match.index > lastIndex) {
      const textChunk = decodeHtmlEntities(highlightedHtml.slice(lastIndex, match.index));
      if (textChunk) {
        stack[stack.length - 1].children.push(textChunk);
      }
    }

    if (match[0] === '</span>') {
      if (stack.length > 1) {
        const frame = stack.pop()!;
        const parent = stack[stack.length - 1];
        if (frame.className) {
          parent.children.push(
            <span key={`${keyPrefix}-${keySeq++}`} className={frame.className}>
              {frame.children}
            </span>
          );
        } else {
          parent.children.push(...frame.children);
        }
      }
    } else {
      const safeClass = sanitizeHljsClassName(match[1] ?? '');
      stack.push({ className: safeClass, children: [] });
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < highlightedHtml.length) {
    const tail = decodeHtmlEntities(highlightedHtml.slice(lastIndex));
    if (tail) {
      stack[stack.length - 1].children.push(tail);
    }
  }

  while (stack.length > 1) {
    const frame = stack.pop()!;
    const parent = stack[stack.length - 1];
    if (frame.className) {
      parent.children.push(
        <span key={`${keyPrefix}-${keySeq++}`} className={frame.className}>
          {frame.children}
        </span>
      );
    } else {
      parent.children.push(...frame.children);
    }
  }

  return stack[0].children;
}

const FENCE_LANG_ALIASES: Record<string, string> = {
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  h: 'cpp',
  'c#': 'csharp',
  cs: 'csharp',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  rs: 'rust',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  yml: 'yaml',
  'objective-c': 'c',
  objc: 'c',
};

function normalizeFenceLanguage(rawLang: string): string {
  const lower = rawLang.trim().toLowerCase();
  if (!lower) return 'plaintext';
  return FENCE_LANG_ALIASES[lower] ?? lower;
}

interface FencedCodeBlockProps {
  lang: string;
  code: string;
  compact: boolean;
}

function FencedCodeBlock({ lang, code, compact }: FencedCodeBlockProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    const res = await copyTextToClipboard(code);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!res.ok) {
      setCopyState('failed');
      timerRef.current = window.setTimeout(() => {
        setCopyState('idle');
        timerRef.current = null;
      }, 2400);
      return;
    }
    setCopyState('copied');
    timerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      timerRef.current = null;
    }, 1600);
  };

  const normalizedLang = normalizeFenceLanguage(lang);
  const lines = code.split(/\r?\n/);

  return (
    <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] overflow-hidden">
      <div
        className={`${
          compact ? 'px-2 py-0.5' : 'px-2.5 py-1'
        } border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]/70 flex items-center justify-between gap-2`}
      >
        <span className="text-[10px] font-mono uppercase tracking-wide text-[var(--cc-text-muted)] truncate">
          {lang || 'code'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={lang ? `Copy ${lang} code` : 'Copy code'}
          className="min-h-6 min-w-6 inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] text-[10px] font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)] transition-colors shrink-0"
        >
          {copyState === 'copied' ? (
            <>
              <Check className="w-2.5 h-2.5 text-[var(--cc-positive)]" />
              <span>Copied</span>
            </>
          ) : copyState === 'failed' ? (
            <span className="text-[var(--cc-danger)]">Copy failed</span>
          ) : (
            <>
              <Copy className="w-2.5 h-2.5 text-[var(--cc-text-muted)]" />
              <span>Copy</span>
            </>
          )}
        </button>
        <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {copyState === 'copied'
            ? 'Code copied to clipboard'
            : copyState === 'failed'
              ? 'Copy failed'
              : ''}
        </span>
      </div>
      <pre
        className={`${
          compact ? 'p-2 text-[11px]' : 'p-2.5 text-[11.5px]'
        } overflow-x-auto font-mono leading-relaxed text-[var(--cc-text-primary)] cc-scroll-thin`}
      >
        <code>
          {lines.map((line, lineIdx) => (
            <Fragment key={lineIdx}>
              {lineIdx > 0 && '\n'}
              {line.length > 0
                ? renderHighlightedTokens(highlightLine(line, normalizedLang), `l${lineIdx}`)
                : ''}
            </Fragment>
          ))}
        </code>
      </pre>
    </div>
  );
}

interface GlossaryTermPopoverProps {
  entry: GlossaryTerm;
  readingDepth: ReadingDepth;
  isCode?: boolean;
  suppressed?: boolean;
  onJumpToConcept?: (conceptId: string) => void;
  onJumpToAnchor?: (anchor: CodeAnchor) => void;
  children: ReactNode;
}

export function GlossaryTermPopover({
  entry,
  readingDepth,
  isCode = false,
  suppressed = false,
  onJumpToConcept,
  onJumpToAnchor,
  children,
}: GlossaryTermPopoverProps) {
  const [open, setOpen] = useState(false);
  const pinnedRef = useRef(false);
  const pointerDownRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);

  if (suppressed) {
    return isCode ? (
      <code className="cc-inline-code text-[var(--cc-accent)] text-[0.92em]">{children}</code>
    ) : (
      <>{children}</>
    );
  }

  const triggerClass = isCode
    ? 'group inline p-0 m-0 border-0 bg-transparent align-baseline cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-accent)]'
    : readingDepth === 'guided'
      ? 'inline p-0 m-0 border-0 bg-transparent text-inherit font-inherit align-baseline cursor-pointer underline decoration-dotted underline-offset-[3px] decoration-[var(--cc-accent-border)] hover:decoration-[var(--cc-accent)] rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-accent)]'
      : 'inline p-0 m-0 border-0 bg-transparent text-inherit font-inherit align-baseline cursor-pointer hover:underline hover:decoration-dotted hover:underline-offset-[3px] hover:decoration-[var(--cc-text-muted)] focus-visible:underline focus-visible:decoration-dotted focus-visible:underline-offset-[3px] rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cc-accent)]';

  const codeClass =
    readingDepth === 'guided'
      ? 'cc-inline-code text-[var(--cc-accent)] text-[0.92em] underline decoration-dotted underline-offset-2 decoration-[var(--cc-accent-border)]'
      : 'cc-inline-code text-[var(--cc-accent)] text-[0.92em] hover:underline focus-visible:underline group-hover:underline group-focus-visible:underline decoration-dotted underline-offset-2 decoration-[var(--cc-text-muted)]';

  const hasActions = Boolean(
    (entry.conceptId && onJumpToConcept) || (entry.anchor && onJumpToAnchor)
  );

  const handleOpenChange = (
    nextOpen: boolean,
    details: { reason?: string }
  ) => {
    const reason = details.reason;
    if (reason === 'trigger-press') {
      if (nextOpen) {
        pinnedRef.current = true;
        setOpen(true);
      } else if (!pinnedRef.current) {
        // Clicking while open via hover or focus pins the popover open
        pinnedRef.current = true;
        setOpen(true);
      } else {
        pinnedRef.current = false;
        setOpen(false);
      }
      return;
    }

    if (reason === 'trigger-hover') {
      if (nextOpen) {
        setOpen(true);
      } else if (!pinnedRef.current) {
        setOpen(false);
      }
      return;
    }

    if (!nextOpen) {
      pinnedRef.current = false;
    }
    setOpen(nextOpen);
  };

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger
        ref={triggerRef}
        type="button"
        openOnHover
        delay={220}
        closeDelay={160}
        aria-label={`${entry.term}: view glossary definition`}
        className={triggerClass}
        onPointerDown={() => {
          pointerDownRef.current = true;
        }}
        onFocus={() => {
          if (pointerDownRef.current) {
            pointerDownRef.current = false;
            return;
          }
          setOpen(true);
        }}
        onBlur={(e) => {
          pointerDownRef.current = false;
          const next = e.relatedTarget as Node | null;
          if (!pinnedRef.current && (!next || !popupRef.current?.contains(next))) {
            setOpen(false);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation();
            pinnedRef.current = false;
            setOpen(false);
          }
        }}
      >
        {isCode ? <code className={codeClass}>{children}</code> : children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" sideOffset={6} className="z-[80]">
          <Popover.Popup
            ref={popupRef}
            onBlur={(e) => {
              const next = e.relatedTarget as Node | null;
              if (
                !pinnedRef.current &&
                (!next ||
                  (!popupRef.current?.contains(next) && !triggerRef.current?.contains(next)))
              ) {
                setOpen(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                pinnedRef.current = false;
                setOpen(false);
                triggerRef.current?.focus();
              }
            }}
            className="w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface)] p-3 shadow-xl text-left space-y-2 outline-none"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <Popover.Title className="font-display text-xs font-semibold text-[var(--cc-text-primary)] leading-snug">
                  {entry.term}
                </Popover.Title>
                {entry.category && (
                  <span className="inline-block mt-1 text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)]">
                    {entry.category}
                  </span>
                )}
              </div>
              <Popover.Close
                type="button"
                aria-label="Close glossary definition"
                className="min-w-6 min-h-6 inline-flex items-center justify-center rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-elevated)] shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </Popover.Close>
            </div>
            <Popover.Description className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
              {entry.definition}
            </Popover.Description>
            {hasActions && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[var(--cc-border-subtle)]">
                {entry.conceptId && onJumpToConcept && (
                  <Popover.Close
                    type="button"
                    onClick={() => onJumpToConcept(entry.conceptId!)}
                    className="cc-touch-pill min-h-6 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[11px] font-medium text-[var(--cc-accent)] hover:opacity-90"
                  >
                    <BookOpen className="w-3 h-3 shrink-0" />
                    Open Concept
                    <ArrowUpRight className="w-3 h-3 shrink-0" />
                  </Popover.Close>
                )}
                {entry.anchor && onJumpToAnchor && (
                  <Popover.Close
                    type="button"
                    onClick={() => onJumpToAnchor(entry.anchor!)}
                    className="cc-touch-pill min-h-6 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[11px] font-medium text-[var(--cc-signal)] hover:opacity-90"
                  >
                    <Code2 className="w-3 h-3 shrink-0" />
                    Jump to Code
                    <ArrowUpRight className="w-3 h-3 shrink-0" />
                  </Popover.Close>
                )}
              </div>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

interface InlineGlossaryOptions {
  glossary: GlossaryContextValue;
  matchedTermKeys: Set<string>;
}

const INLINE_TOKEN_RE =
  /(`[^`\n]+`|\[[^\]\n]+\]\([^)\s\n]+\)|\*\*[^*\n]+?\*\*|\*(?!\s)[^*\n]+?(?<!\s)\*)/g;

const INLINE_NO_LINK_TOKEN_RE =
  /(`[^`\n]+`|\*\*[^*\n]+?\*\*|\*(?!\s)[^*\n]+?(?<!\s)\*)/g;

function renderPlainSegment(
  segment: string,
  keyPrefix: string,
  allowPopovers: boolean,
  glossaryOpts?: InlineGlossaryOptions
): ReactNode[] {
  if (!segment) return [];
  if (!allowPopovers || !glossaryOpts || glossaryOpts.glossary.terms.length === 0) {
    return [segment];
  }

  const parts = splitTextWithGlossary(
    segment,
    glossaryOpts.glossary.terms,
    glossaryOpts.matchedTermKeys
  );
  if (parts.length === 1 && parts[0].type === 'text') {
    return [parts[0].value];
  }

  return parts.map((part, idx) =>
    part.type === 'text' ? (
      <Fragment key={`${keyPrefix}-t-${idx}`}>{part.value}</Fragment>
    ) : (
      <GlossaryTermPopover
        key={`${keyPrefix}-g-${idx}`}
        entry={part.entry}
        readingDepth={glossaryOpts.glossary.readingDepth}
        onJumpToConcept={glossaryOpts.glossary.onJumpToConcept}
        onJumpToAnchor={glossaryOpts.glossary.onJumpToAnchor}
      >
        {part.value}
      </GlossaryTermPopover>
    )
  );
}

function renderInlineTokens(
  text: string,
  allowLinks: boolean,
  glossaryOpts?: InlineGlossaryOptions
): ReactNode[] {
  if (!text) return [];
  const pattern = allowLinks ? INLINE_TOKEN_RE : INLINE_NO_LINK_TOKEN_RE;
  pattern.lastIndex = 0;

  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let keyIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const plain = text.slice(lastIndex, match.index);
      nodes.push(...renderPlainSegment(plain, `pl-${keyIdx++}`, allowLinks, glossaryOpts));
    }

    const tok = match[0];
    const key = `md-${keyIdx++}`;

    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      const codeText = tok.slice(1, -1);
      const matchedEntry =
        allowLinks && glossaryOpts && glossaryOpts.glossary.terms.length > 0
          ? findGlossaryMatch(codeText, glossaryOpts.glossary.terms)
          : undefined;
      const canonicalKey = matchedEntry ? getGlossaryCanonicalKey(matchedEntry) : null;

      if (
        matchedEntry &&
        canonicalKey &&
        glossaryOpts &&
        !glossaryOpts.matchedTermKeys.has(canonicalKey)
      ) {
        glossaryOpts.matchedTermKeys.add(canonicalKey);
        nodes.push(
          <GlossaryTermPopover
            key={key}
            entry={matchedEntry}
            readingDepth={glossaryOpts.glossary.readingDepth}
            isCode
            onJumpToConcept={glossaryOpts.glossary.onJumpToConcept}
            onJumpToAnchor={glossaryOpts.glossary.onJumpToAnchor}
          >
            {codeText}
          </GlossaryTermPopover>
        );
      } else {
        nodes.push(
          <code key={key} className="cc-inline-code text-[var(--cc-accent)] text-[0.92em]">
            {codeText}
          </code>
        );
      }
    } else if (allowLinks && tok.startsWith('[')) {
      const linkMatch = tok.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (linkMatch) {
        const label = linkMatch[1];
        const safeHref = isSafeHttpUrl(linkMatch[2]);
        const renderedLabel = renderInlineTokens(label, false);
        if (safeHref) {
          nodes.push(
            <a
              key={key}
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--cc-accent)] underline underline-offset-2 decoration-[var(--cc-accent-border)] hover:opacity-85 transition-opacity"
            >
              {renderedLabel}
            </a>
          );
        } else {
          nodes.push(<Fragment key={key}>{renderedLabel}</Fragment>);
        }
      } else {
        nodes.push(tok);
      }
    } else if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--cc-text-primary)]">
          {renderPlainSegment(tok.slice(2, -2), `${key}-b`, allowLinks, glossaryOpts)}
        </strong>
      );
    } else if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      nodes.push(
        <em key={key} className="italic text-[var(--cc-text-secondary)]">
          {renderPlainSegment(tok.slice(1, -1), `${key}-i`, allowLinks, glossaryOpts)}
        </em>
      );
    } else {
      nodes.push(tok);
    }

    lastIndex = match.index + tok.length;
  }

  if (lastIndex < text.length) {
    nodes.push(
      ...renderPlainSegment(text.slice(lastIndex), `pl-${keyIdx++}`, allowLinks, glossaryOpts)
    );
  }

  return nodes;
}

export interface InlineMarkdownProps {
  text: string;
  glossary?: boolean;
}

/**
 * Pure-React inline Markdown component (`code`, **bold**, *italic*, safe http(s) links)
 * with optional first-occurrence-only GlossaryTermPopover integration via `useGlossary()`.
 */
export function InlineMarkdown({ text, glossary: enableGlossary = true }: InlineMarkdownProps) {
  const glossary = useGlossary();

  if (!text) return null;

  const glossaryOpts: InlineGlossaryOptions | undefined =
    enableGlossary && glossary.terms.length > 0
      ? { glossary, matchedTermKeys: new Set<string>() }
      : undefined;

  const nodes = renderInlineTokens(text, true, glossaryOpts);
  if (nodes.length === 1 && typeof nodes[0] === 'string') {
    return <>{nodes[0]}</>;
  }
  return <>{nodes}</>;
}

/**
 * Safely renders inline Markdown (`code`, **bold**, *italic*, and http(s):// [label](url) links)
 * as pure React nodes with zero `dangerouslySetInnerHTML`, plus first-occurrence auto-glossary
 * popovers when `options.glossary !== false`.
 */
export function renderInlineMarkdown(
  text: string,
  options?: { glossary?: boolean }
): ReactNode {
  if (!text) return text;
  return <InlineMarkdown text={text} glossary={options?.glossary ?? true} />;
}

type ProseBlock =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { kind: 'blockquote'; lines: string[] }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: Array<{ marker: string; text: string }> }
  | { kind: 'paragraph'; lines: string[] };

function parseProseBlocks(segment: string): ProseBlock[] {
  const lines = segment.split(/\r?\n/);
  const blocks: ProseBlock[] = [];

  let paragraphLines: string[] = [];
  let ulItems: string[] = [];
  let olItems: Array<{ marker: string; text: string }> = [];
  let quoteLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length > 0) {
      blocks.push({ kind: 'paragraph', lines: paragraphLines });
      paragraphLines = [];
    }
  };
  const flushUl = () => {
    if (ulItems.length > 0) {
      blocks.push({ kind: 'ul', items: ulItems });
      ulItems = [];
    }
  };
  const flushOl = () => {
    if (olItems.length > 0) {
      blocks.push({ kind: 'ol', items: olItems });
      olItems = [];
    }
  };
  const flushQuote = () => {
    if (quoteLines.length > 0) {
      blocks.push({ kind: 'blockquote', lines: quoteLines });
      quoteLines = [];
    }
  };
  const flushAll = () => {
    flushParagraph();
    flushUl();
    flushOl();
    flushQuote();
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushAll();
      continue;
    }

    if (trimmed.startsWith('#### ')) {
      flushAll();
      blocks.push({ kind: 'heading', level: 4, text: trimmed.slice(5) });
      continue;
    }
    if (trimmed.startsWith('### ')) {
      flushAll();
      blocks.push({ kind: 'heading', level: 3, text: trimmed.slice(4) });
      continue;
    }
    if (trimmed.startsWith('## ')) {
      flushAll();
      blocks.push({ kind: 'heading', level: 2, text: trimmed.slice(3) });
      continue;
    }
    if (trimmed.startsWith('# ')) {
      flushAll();
      blocks.push({ kind: 'heading', level: 1, text: trimmed.slice(2) });
      continue;
    }
    if (trimmed.startsWith('> ')) {
      flushParagraph();
      flushUl();
      flushOl();
      quoteLines.push(trimmed.slice(2));
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      flushParagraph();
      flushOl();
      flushQuote();
      ulItems.push(trimmed.replace(/^[-*]\s+/, ''));
      continue;
    }
    const orderedMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
    if (orderedMatch) {
      flushParagraph();
      flushUl();
      flushQuote();
      olItems.push({ marker: orderedMatch[1], text: orderedMatch[2] });
      continue;
    }

    flushUl();
    flushOl();
    flushQuote();
    paragraphLines.push(trimmed);
  }

  flushAll();
  return blocks;
}

const FENCE_SPLIT_RE = /(```[\w+#.-]*[ \t]*\r?\n[\s\S]*?```)/g;
const FENCE_MATCH_RE = /^```([\w+#.-]*)[ \t]*\r?\n([\s\S]*?)```$/;

/**
 * Pure-React, XSS-safe Markdown prose renderer supporting paragraphs, bulleted/numbered lists,
 * headings (`#` through `####`), blockquotes, syntax-highlighted fenced code blocks with copy
 * controls, inline Markdown (`code`, **bold**, *italic*, safe http(s) links), and auto-glossary
 * popovers.
 */
export function RichProse({ text, className = '', compact = false }: RichProseProps) {
  const glossary = useGlossary();

  if (!text) return null;

  const glossaryOpts: InlineGlossaryOptions | undefined =
    glossary.terms.length > 0
      ? { glossary, matchedTermKeys: new Set<string>() }
      : undefined;

  const renderInline = (line: string): ReactNode => {
    if (!line) return line;
    const nodes = renderInlineTokens(line, true, glossaryOpts);
    if (nodes.length === 1 && typeof nodes[0] === 'string') return nodes[0];
    return nodes;
  };

  const segments = text.split(FENCE_SPLIT_RE);
  const stackGap = compact ? 'space-y-1.5' : 'space-y-2.5';
  const listGap = compact ? 'space-y-1' : 'space-y-1.5';

  return (
    <div className={`${stackGap} ${className}`.trim()}>
      {segments.map((seg, segIdx) => {
        const fence = seg.match(FENCE_MATCH_RE);
        if (fence) {
          const lang = (fence[1] || '').trim();
          const code = fence[2].replace(/\r?\n$/, '');
          return (
            <FencedCodeBlock
              key={`fence-${segIdx}`}
              lang={lang}
              code={code}
              compact={compact}
            />
          );
        }

        const blocks = parseProseBlocks(seg);
        if (blocks.length === 0) return null;

        return (
          <div key={`prose-${segIdx}`} className={stackGap}>
            {blocks.map((block, bIdx) => {
              const key = `b-${segIdx}-${bIdx}`;
              switch (block.kind) {
                case 'heading':
                  if (block.level === 1) {
                    return (
                      <h2
                        key={key}
                        className="font-display text-sm font-semibold text-[var(--cc-text-primary)] pt-1"
                      >
                        {renderInline(block.text)}
                      </h2>
                    );
                  }
                  if (block.level === 2) {
                    return (
                      <h3
                        key={key}
                        className="font-display text-xs font-semibold text-[var(--cc-text-primary)] pt-0.5"
                      >
                        {renderInline(block.text)}
                      </h3>
                    );
                  }
                  if (block.level === 3) {
                    return (
                      <h4 key={key} className="text-xs font-semibold text-[var(--cc-accent)] pt-0.5">
                        {renderInline(block.text)}
                      </h4>
                    );
                  }
                  return (
                    <h5
                      key={key}
                      className="text-[11px] font-mono font-semibold uppercase tracking-wide text-[var(--cc-text-secondary)] pt-0.5"
                    >
                      {renderInline(block.text)}
                    </h5>
                  );
                case 'blockquote':
                  return (
                    <blockquote
                      key={key}
                      className="border-l-2 border-[var(--cc-accent-border)] pl-2.5 text-xs text-[var(--cc-text-muted)] space-y-1"
                    >
                      {block.lines.map((line, lIdx) => (
                        <p key={lIdx}>{renderInline(line)}</p>
                      ))}
                    </blockquote>
                  );
                case 'ul':
                  return (
                    <ul key={key} className={`${listGap} pl-1 list-none`}>
                      {block.items.map((item, iIdx) => (
                        <li key={iIdx} className="flex items-start gap-1.5">
                          <span aria-hidden="true" className="text-[var(--cc-accent)] mt-0.5 shrink-0">
                            •
                          </span>
                          <span className="flex-1">{renderInline(item)}</span>
                        </li>
                      ))}
                    </ul>
                  );
                case 'ol':
                  return (
                    <ol key={key} className={`${listGap} pl-1 list-none`}>
                      {block.items.map((item, iIdx) => (
                        <li key={iIdx} className="flex items-start gap-1.5">
                          <span className="text-[var(--cc-accent)] font-mono text-[0.92em] shrink-0">
                            {item.marker}
                          </span>
                          <span className="flex-1">{renderInline(item.text)}</span>
                        </li>
                      ))}
                    </ol>
                  );
                case 'paragraph':
                  return (
                    <p key={key}>
                      {block.lines.map((line, lIdx) => (
                        <Fragment key={lIdx}>
                          {lIdx > 0 && <br />}
                          {renderInline(line)}
                        </Fragment>
                      ))}
                    </p>
                  );
              }
            })}
          </div>
        );
      })}
    </div>
  );
}
