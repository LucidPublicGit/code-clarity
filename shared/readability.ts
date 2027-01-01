/**
 * Deterministic, zero-token readability & technical jargon-density analyzer
 * for Code Clarity documents. Safe for use in both browser and Node environments.
 */

import type { ClarityDocument, LearningBlock } from './schema';

export interface ReadabilityReport {
  avgSentenceWords: number;
  longSentenceCount: number;
  fleschKincaidGrade: number;
  totalWords: number;
  jargonDensityPct: number;
  undefinedJargonTerms: string[];
  definedGlossaryTerms: string[];
  hints: string[];
}

const COMMON_ACRONYMS = new Set([
  'API',
  'URL',
  'URI',
  'CLI',
  'JSON',
  'HTML',
  'CSS',
  'SQL',
  'CPU',
  'GPU',
  'RAM',
  'ROM',
  'DOM',
  'HTTP',
  'HTTPS',
  'REST',
  'CRUD',
  'UUID',
  'UTF',
  'XML',
  'YAML',
  'TODO',
  'NOTE',
  'UI',
  'UX',
  'PR',
  'CL',
  'CI',
  'CD',
  'OK',
  'EOF',
  'FPS',
  'IDE',
  'SDK',
  'SSH',
  'TLS',
  'SSL',
  'TCP',
  'UDP',
  'DNS',
  'CSV',
  'SVG',
  'PNG',
  'JPG',
  'PDF',
  'XSS',
  'VCS',
  'WIP',
  'TBD',
  'FAQ',
  'RFC',
  'SLA',
  'SLO',
  'NAN',
  'NULL',
  'TRUE',
  'FALSE',
  'UE5',
  'ASAP',
  'ES6',
  'TSX',
  'JSX',
  'SSD',
  'NAS',
  'JWT',
  'GUI',
  'WAI',
  'ARIA',
  'WCAG',
  'A11Y',
  'UTC',
  'ISO',
]);

const COMMON_NON_JARGON = new Set([
  'iOS',
  'macOS',
  'iPadOS',
  'tvOS',
  'watchOS',
  'iPhone',
  'iPad',
  'JavaScript',
  'TypeScript',
  'GitHub',
  'GitLab',
  'SQLite',
]);

const PASCAL_CAMEL_RE = /^[A-Z][a-z]+[A-Z][A-Za-z0-9_]*$/;
const ENGINE_PREFIX_SYMBOL_RE = /^[UAFTEIS][A-Z]{1,6}[a-z][A-Za-z0-9_]+$/;
const HUNGARIAN_MEMBER_RE = /^(?:b|m_|s_|g_)[A-Z][A-Za-z0-9_]{2,}$/;
const LOWER_CAMEL_RE = /^[a-z][a-z0-9]{1,}[A-Z][A-Za-z0-9_]*$/;
const SNAKE_CASE_RE = /^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*$/;
const ALL_CAPS_ACRONYM_RE = /^[A-Z]{3,}$/;
const TOKEN_EXTRACT_RE = /[A-Za-z0-9_]+/g;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function cleanProseText(raw: string): string {
  return raw
    // Drop fenced code blocks so raw source doesn't skew prose sentence length
    .replace(/```[\s\S]*?```/g, ' ')
    // Unwrap markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1')
    // Strip raw URLs
    .replace(/https?:\/\/\S+/gi, ' ')
    // Unwrap inline code ticks while keeping symbol names intact
    .replace(/`([^`]+)`/g, '$1')
    // Strip markdown heading/list/quote prefixes and emphasis characters
    .replace(/^\s{0,3}(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s?)/gm, '')
    .replace(/[*~]/g, ' ');
}

const COMMON_ABBREVIATION_RE = /\b(?:e\.g|i\.e|vs|etc)\./gi;
const ABBREV_DOT_SENTINEL = '\uE000';

export function splitIntoSentences(cleaned: string): string[] {
  const sentences: string[] = [];
  const lines = cleaned.split(/\r?\n+/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Protect common abbreviations (`e.g.`, `i.e.`, `vs.`, `etc.`) so they do not
    // artificially split sentences and skew average sentence length / reading grade.
    const protectedLine = trimmed.replace(COMMON_ABBREVIATION_RE, (match) =>
      match.replace(/\./g, ABBREV_DOT_SENTINEL)
    );
    // Split on sentence-ending punctuation followed by whitespace or end-of-line
    // so identifiers like `Number.isFinite`, `Foo.cpp`, or `1.50` stay intact.
    const parts = protectedLine.split(/(?<=[.!?])(?:\s+|$)/);
    for (const part of parts) {
      const candidate = part.replace(/\uE000/g, '.').trim();
      if (candidate.length > 0) {
        sentences.push(candidate);
      }
    }
  }

  return sentences;
}

function countWordSyllables(rawWord: string): number {
  const letters = rawWord.toLowerCase().replace(/[^a-z]/g, '');
  if (!letters) return 0;
  if (letters.length <= 3) return 1;

  let trimmed = letters;
  if (trimmed.endsWith('e') && !trimmed.endsWith('le')) {
    trimmed = trimmed.slice(0, -1);
  } else if (trimmed.endsWith('le') && trimmed.length > 2) {
    const beforeLe = trimmed[trimmed.length - 3];
    if (/[aeiouy]/.test(beforeLe)) {
      trimmed = trimmed.slice(0, -1);
    }
  }

  const groups = trimmed.match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
}

function isJargonToken(token: string): boolean {
  if (COMMON_ACRONYMS.has(token) || COMMON_NON_JARGON.has(token)) return false;
  if (PASCAL_CAMEL_RE.test(token)) return true;
  if (ENGINE_PREFIX_SYMBOL_RE.test(token)) return true;
  if (HUNGARIAN_MEMBER_RE.test(token)) return true;
  if (LOWER_CAMEL_RE.test(token)) return true;
  if (SNAKE_CASE_RE.test(token)) return true;
  if (ALL_CAPS_ACRONYM_RE.test(token)) return true;
  return false;
}

function extractJargonTokensFromText(text: string): string[] {
  const matches = text.match(TOKEN_EXTRACT_RE);
  if (!matches) return [];
  const tokens: string[] = [];
  for (const token of matches) {
    if (isJargonToken(token)) {
      tokens.push(token);
    }
  }
  return tokens;
}

function pushNonEmpty(value: unknown, target: string[]): void {
  if (typeof value === 'string' && value.trim()) {
    target.push(value);
  }
}

function collectBlockProse(blocks: unknown, target: string[]): void {
  if (!Array.isArray(blocks)) return;
  for (const rawBlock of blocks) {
    if (!rawBlock || typeof rawBlock !== 'object') continue;
    const block = rawBlock as Partial<LearningBlock>;
    if (block.type === 'mental-model') {
      pushNonEmpty(block.analogy, target);
      pushNonEmpty(block.explanation, target);
      pushNonEmpty(block.keyInsight, target);
    } else if (block.type === 'callout') {
      pushNonEmpty(block.body, target);
      pushNonEmpty(block.answer, target);
      pushNonEmpty(block.hint, target);
      if (Array.isArray(block.options)) {
        for (const option of block.options) {
          if (!option || typeof option !== 'object') continue;
          pushNonEmpty(option.label, target);
          pushNonEmpty(option.explanation, target);
        }
      }
    } else if (block.type === 'code-example') {
      pushNonEmpty(block.caption, target);
      if (Array.isArray(block.callouts)) {
        for (const callout of block.callouts) {
          if (!callout || typeof callout !== 'object') continue;
          pushNonEmpty(callout.text, target);
        }
      }
      if (block.pinpointCheck && typeof block.pinpointCheck === 'object') {
        pushNonEmpty(block.pinpointCheck.prompt, target);
        pushNonEmpty(block.pinpointCheck.explanation, target);
        pushNonEmpty(block.pinpointCheck.hint, target);
      }
    } else if (block.type === 'comparison') {
      pushNonEmpty(block.leftLabel, target);
      pushNonEmpty(block.rightLabel, target);
      if (Array.isArray(block.rows)) {
        for (const row of block.rows) {
          if (!row || typeof row !== 'object') continue;
          pushNonEmpty(row.aspect, target);
          pushNonEmpty(row.left, target);
          pushNonEmpty(row.right, target);
        }
      }
    } else if (block.type === 'interactive-flow') {
      if (Array.isArray(block.stages)) {
        for (const rawStage of block.stages) {
          if (!rawStage || typeof rawStage !== 'object') continue;
          const stage = rawStage as Record<string, unknown>;
          pushNonEmpty(stage.label, target);
          pushNonEmpty(stage.title, target);
          pushNonEmpty(stage.summary, target);
          pushNonEmpty(stage.detail, target);
          pushNonEmpty(stage.transitionLabel, target);
        }
      }
    }
  }
}

function collectDocumentProse(doc: Partial<ClarityDocument>): string[] {
  const chunks: string[] = [];

  pushNonEmpty(doc.summary, chunks);

  if (Array.isArray(doc.concepts)) {
    for (const concept of doc.concepts) {
      if (!concept || typeof concept !== 'object') continue;
      pushNonEmpty(concept.tldr, chunks);
      pushNonEmpty(concept.whyItMattersHere, chunks);
      collectBlockProse(concept.blocks, chunks);
    }
  }

  if (Array.isArray(doc.traces)) {
    for (const trace of doc.traces) {
      if (!trace || typeof trace !== 'object') continue;
      pushNonEmpty(trace.description, chunks);
      if (!Array.isArray(trace.steps)) continue;
      for (const step of trace.steps) {
        if (!step || typeof step !== 'object') continue;
        pushNonEmpty(step.narrative, chunks);
        pushNonEmpty(step.whyThisMatters, chunks);
        if (step.checkPrompt && typeof step.checkPrompt === 'object') {
          pushNonEmpty(step.checkPrompt.question, chunks);
          pushNonEmpty(step.checkPrompt.expectedAnswer, chunks);
          pushNonEmpty(step.checkPrompt.hint, chunks);
          if (Array.isArray(step.checkPrompt.options)) {
            for (const option of step.checkPrompt.options) {
              if (!option || typeof option !== 'object') continue;
              pushNonEmpty(option.label, chunks);
              pushNonEmpty(option.explanation, chunks);
            }
          }
        }
      }
    }
  }

  if (Array.isArray(doc.qa)) {
    for (const item of doc.qa) {
      if (!item || typeof item !== 'object') continue;
      pushNonEmpty(item.question, chunks);
      pushNonEmpty(item.answer, chunks);
      collectBlockProse(item.answerBlocks, chunks);
    }
  }

  if (doc.changeMap && typeof doc.changeMap === 'object') {
    pushNonEmpty(doc.changeMap.summary, chunks);
    if (Array.isArray(doc.changeMap.boundaries)) {
      for (const boundary of doc.changeMap.boundaries) {
        if (!boundary || typeof boundary !== 'object') continue;
        pushNonEmpty(boundary.riskNote, chunks);
      }
    }
  }

  if (Array.isArray(doc.assumptions)) {
    for (const assumption of doc.assumptions) {
      if (!assumption || typeof assumption !== 'object') continue;
      pushNonEmpty(assumption.statement, chunks);
      pushNonEmpty(assumption.ifViolated, chunks);
      pushNonEmpty(assumption.guardOrMitigation, chunks);
    }
  }

  if (Array.isArray(doc.decisions)) {
    for (const decision of doc.decisions) {
      if (!decision || typeof decision !== 'object') continue;
      pushNonEmpty(decision.title, chunks);
      pushNonEmpty(decision.context, chunks);
      pushNonEmpty(decision.chosenApproach, chunks);
      pushNonEmpty(decision.rationale, chunks);
      if (Array.isArray(decision.alternatives)) {
        for (const alt of decision.alternatives) {
          if (!alt || typeof alt !== 'object') continue;
          pushNonEmpty(alt.rejectedBecause, chunks);
        }
      }
    }
  }

  return chunks;
}

function collectDefinedTermSet(doc: Partial<ClarityDocument>): {
  definedKeys: Set<string>;
  definedGlossaryTerms: string[];
} {
  const definedKeys = new Set<string>();
  const definedGlossaryTerms: string[] = [];
  const seenDisplayTerms = new Set<string>();

  const registerLabel = (label: string) => {
    const trimmed = label.trim();
    if (!trimmed) return;
    definedKeys.add(trimmed.toLowerCase());
    for (const token of extractJargonTokensFromText(trimmed)) {
      definedKeys.add(token.toLowerCase());
    }
  };

  if (Array.isArray(doc.glossary)) {
    for (const entry of doc.glossary) {
      if (!entry || typeof entry !== 'object') continue;
      if (typeof entry.term === 'string' && entry.term.trim()) {
        const cleanTerm = entry.term.trim();
        registerLabel(cleanTerm);
        const key = cleanTerm.toLowerCase();
        if (!seenDisplayTerms.has(key)) {
          seenDisplayTerms.add(key);
          definedGlossaryTerms.push(cleanTerm);
        }
      }
      if (Array.isArray(entry.aliases)) {
        for (const alias of entry.aliases) {
          if (typeof alias === 'string' && alias.trim()) {
            registerLabel(alias);
          }
        }
      }
    }
  }

  if (Array.isArray(doc.concepts)) {
    for (const concept of doc.concepts) {
      if (!concept || typeof concept !== 'object') continue;
      if (typeof concept.title === 'string' && concept.title.trim()) {
        registerLabel(concept.title);
      }
    }
  }

  return { definedKeys, definedGlossaryTerms };
}

/**
 * Analyzes prose readability and technical jargon density across a ClarityDocument.
 * Returns deterministic metrics plus concise actionable hints when prose is dense
 * or recurring domain jargon lacks glossary scaffolding.
 */
export function analyzeDocumentReadability(doc: ClarityDocument): ReadabilityReport {
  const safeDoc: Partial<ClarityDocument> = doc && typeof doc === 'object' ? doc : {};
  const chunks = collectDocumentProse(safeDoc);
  const { definedKeys, definedGlossaryTerms } = collectDefinedTermSet(safeDoc);

  let totalSentences = 0;
  let totalWords = 0;
  let totalSyllables = 0;
  let longSentenceCount = 0;
  let jargonOccurrences = 0;

  const jargonCounts = new Map<string, { display: string; count: number }>();

  for (const chunk of chunks) {
    const cleaned = cleanProseText(chunk);
    const sentences = splitIntoSentences(cleaned);

    for (const sentence of sentences) {
      const tokens = sentence.match(TOKEN_EXTRACT_RE);
      if (!tokens || tokens.length === 0) continue;

      let sentenceWords = 0;
      for (const token of tokens) {
        if (!/[A-Za-z0-9]/.test(token)) continue;
        sentenceWords++;
        totalWords++;
        totalSyllables += countWordSyllables(token) || 1;

        if (isJargonToken(token)) {
          jargonOccurrences++;
          const key = token.toLowerCase();
          const existing = jargonCounts.get(key);
          if (existing) {
            existing.count++;
          } else {
            jargonCounts.set(key, { display: token, count: 1 });
          }
        }
      }

      if (sentenceWords > 0) {
        totalSentences++;
        if (sentenceWords > 32) {
          longSentenceCount++;
        }
      }
    }
  }

  const avgSentenceWords = totalSentences > 0 ? round1(totalWords / totalSentences) : 0;
  const rawGrade =
    totalWords > 0 && totalSentences > 0
      ? 0.39 * (totalWords / totalSentences) + 11.8 * (totalSyllables / totalWords) - 15.59
      : 0;
  const fleschKincaidGrade = totalWords > 0 ? round1(Math.max(0, rawGrade)) : 0;
  const jargonDensityPct = totalWords > 0 ? round1((jargonOccurrences / totalWords) * 100) : 0;

  const undefinedJargonTerms = Array.from(jargonCounts.entries())
    .filter(([key, meta]) => meta.count >= 2 && !definedKeys.has(key))
    .sort((a, b) => b[1].count - a[1].count || a[1].display.localeCompare(b[1].display))
    .slice(0, 10)
    .map(([, meta]) => meta.display);

  const hints: string[] = [];

  if (avgSentenceWords > 24 || longSentenceCount >= 4) {
    hints.push(
      `Prose sentences average ${avgSentenceWords} words (${longSentenceCount} sentence(s) over 32 words); split long explanations into shorter sentences or bullet points.`
    );
  }

  if (undefinedJargonTerms.length >= 3) {
    const sample = undefinedJargonTerms.slice(0, 5).join(', ');
    hints.push(
      `${undefinedJargonTerms.length} recurring technical terms lack glossary definitions (${sample}); add glossary entries to pre-train unfamiliar reviewers.`
    );
  }

  if (totalWords >= 30 && fleschKincaidGrade > 14.5) {
    hints.push(
      `Estimated Flesch-Kincaid reading level is grade ${fleschKincaidGrade} (> 14.5); consider tighter phrasing or glossary scaffolding for domain terminology.`
    );
  }

  return {
    avgSentenceWords,
    longSentenceCount,
    fleschKincaidGrade,
    totalWords,
    jargonDensityPct,
    undefinedJargonTerms,
    definedGlossaryTerms,
    hints,
  };
}
