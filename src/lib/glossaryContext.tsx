import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { CodeAnchor, GlossaryTerm } from '@shared/schema';
import type { ReadingDepth } from './readingDepth';

export interface GlossaryContextValue {
  terms: GlossaryTerm[];
  readingDepth: ReadingDepth;
  onJumpToConcept?: (conceptId: string) => void;
  onJumpToAnchor?: (anchor: CodeAnchor) => void;
}

export interface GlossaryProviderProps {
  value?: GlossaryContextValue;
  terms?: GlossaryTerm[];
  readingDepth?: ReadingDepth;
  onJumpToConcept?: (conceptId: string) => void;
  onJumpToAnchor?: (anchor: CodeAnchor) => void;
  children: ReactNode;
}

export type GlossaryTextSegment =
  | { type: 'text'; value: string }
  | { type: 'term'; value: string; entry: GlossaryTerm };

const DEFAULT_GLOSSARY_CONTEXT: GlossaryContextValue = {
  terms: [],
  readingDepth: 'guided',
};

const GlossaryContext = createContext<GlossaryContextValue>(DEFAULT_GLOSSARY_CONTEXT);

export function GlossaryProvider({
  value,
  terms,
  readingDepth,
  onJumpToConcept,
  onJumpToAnchor,
  children,
}: GlossaryProviderProps) {
  const resolvedValue = useMemo<GlossaryContextValue>(() => {
    if (value) return value;
    return {
      terms: terms ?? DEFAULT_GLOSSARY_CONTEXT.terms,
      readingDepth: readingDepth ?? DEFAULT_GLOSSARY_CONTEXT.readingDepth,
      onJumpToConcept,
      onJumpToAnchor,
    };
  }, [value, terms, readingDepth, onJumpToConcept, onJumpToAnchor]);

  return <GlossaryContext.Provider value={resolvedValue}>{children}</GlossaryContext.Provider>;
}

export function useGlossary(): GlossaryContextValue {
  return useContext(GlossaryContext);
}

export function getGlossaryCanonicalKey(entry: GlossaryTerm): string {
  const id = entry.id?.trim();
  if (id) return id.toLowerCase();
  return entry.term.trim().toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[A-Za-z0-9_]/.test(ch);
}

/**
 * Finds an exact case-insensitive glossary match against `term` or any `aliases`.
 */
export function findGlossaryMatch(
  token: string,
  terms: GlossaryTerm[]
): GlossaryTerm | undefined {
  const normalized = token.trim().toLowerCase();
  if (!normalized || !Array.isArray(terms) || terms.length === 0) return undefined;

  for (const entry of terms) {
    if (!entry || typeof entry.term !== 'string') continue;
    if (entry.term.trim().toLowerCase() === normalized) {
      return entry;
    }
    if (Array.isArray(entry.aliases)) {
      for (const alias of entry.aliases) {
        if (typeof alias === 'string' && alias.trim().toLowerCase() === normalized) {
          return entry;
        }
      }
    }
  }

  return undefined;
}

interface GlossaryCandidate {
  phrase: string;
  lowerPhrase: string;
  entry: GlossaryTerm;
  canonicalKey: string;
}

/**
 * Splits prose text into plain text and glossary term matches using word-boundary,
 * longest-term-first, case-insensitive matching. Each distinct glossary term is
 * matched at most once per call (or across a shared `matchedTermKeys` set) to
 * keep prose visually calm and honor Mayer's Coherence principle.
 */
export function splitTextWithGlossary(
  text: string,
  terms: GlossaryTerm[],
  matchedTermKeys?: Set<string>
): GlossaryTextSegment[] {
  if (!text) return [];
  if (!Array.isArray(terms) || terms.length === 0) {
    return [{ type: 'text', value: text }];
  }

  const candidateByLower = new Map<string, GlossaryCandidate>();
  for (const entry of terms) {
    if (!entry || typeof entry.term !== 'string') continue;
    const canonicalKey = getGlossaryCanonicalKey(entry);
    if (!canonicalKey) continue;

    const phrases = [entry.term, ...(Array.isArray(entry.aliases) ? entry.aliases : [])];
    for (const rawPhrase of phrases) {
      if (typeof rawPhrase !== 'string') continue;
      const phrase = rawPhrase.trim();
      if (!phrase) continue;
      const lowerPhrase = phrase.toLowerCase();
      if (!candidateByLower.has(lowerPhrase)) {
        candidateByLower.set(lowerPhrase, {
          phrase,
          lowerPhrase,
          entry,
          canonicalKey,
        });
      }
    }
  }

  if (candidateByLower.size === 0) {
    return [{ type: 'text', value: text }];
  }

  // Sort longest phrase first so multi-word or longer symbol terms always win over prefixes.
  const sortedCandidates = Array.from(candidateByLower.values()).sort(
    (a, b) => b.phrase.length - a.phrase.length
  );

  const pattern = new RegExp(
    sortedCandidates.map((c) => escapeRegExp(c.phrase)).join('|'),
    'gi'
  );

  const usedKeys = matchedTermKeys ?? new Set<string>();
  const segments: GlossaryTextSegment[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  const pushText = (chunk: string) => {
    if (!chunk) return;
    const last = segments[segments.length - 1];
    if (last && last.type === 'text') {
      last.value += chunk;
    } else {
      segments.push({ type: 'text', value: chunk });
    }
  };

  while ((match = pattern.exec(text)) !== null) {
    const matchedText = match[0];
    const start = match.index;
    const end = start + matchedText.length;

    const beforeChar = start > 0 ? text[start - 1] : undefined;
    const afterChar = end < text.length ? text[end] : undefined;
    const firstChar = matchedText[0];
    const lastChar = matchedText[matchedText.length - 1];

    const leftBlocked = isWordChar(beforeChar);
    const rightBlocked =
      isWordChar(afterChar) ||
      (!isWordChar(lastChar) && (lastChar === '+' || lastChar === '#') && afterChar === lastChar);
    const startsWithNonWordBlocked = !isWordChar(firstChar) && beforeChar === firstChar;

    if (leftBlocked || rightBlocked || startsWithNonWordBlocked) {
      pattern.lastIndex = start + 1;
      continue;
    }

    const candidate = candidateByLower.get(matchedText.toLowerCase());
    if (!candidate || usedKeys.has(candidate.canonicalKey)) {
      continue;
    }

    if (start > cursor) {
      pushText(text.slice(cursor, start));
    }
    segments.push({
      type: 'term',
      value: matchedText,
      entry: candidate.entry,
    });
    usedKeys.add(candidate.canonicalKey);
    cursor = end;
  }

  if (cursor < text.length) {
    pushText(text.slice(cursor));
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: text }];
}
