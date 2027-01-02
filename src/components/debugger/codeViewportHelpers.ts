import type { AssumptionItem, CodeFile, CodeLine, QAItem, TraceStep } from '@shared/schema';
import { shortName } from '@shared/pathUtils';
import { isRiskPending } from '@shared/riskSemantics';
import type { FileStepLandmarks } from './executionFlow';
import {
  buildPrefixOffsets,
  estimateSplitRowHeight,
  estimateUnifiedRowHeight,
  findRowIndexAtOffset,
  OVERSCAN_DEFAULT,
  OVERSCAN_WRAPPED,
  type DiffDisplayMode,
  type FocusedLineState,
  type PrefixOffsets,
  type SplitRow,
} from './types';

export const LINE_CLICK_DRAG_THRESHOLD_PX = 6;

const SEARCH_HIT_CLASS = 'cc-search-hit rounded-[2px] px-[1px]';
const SEARCH_HIT_ACTIVE_CLASS =
  'cc-search-hit cc-search-hit-active font-semibold rounded-[2px] px-[1px]';

const HTML_ENTITY_DECODE_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&#x2f;': '/',
  '&#x2F;': '/',
  '&apos;': "'",
  '&nbsp;': ' ',
};

const HTML_ENTITY_RE = /^&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);$/;

function decodeHtmlEntity(entity: string): string {
  const mapped = HTML_ENTITY_DECODE_MAP[entity];
  if (mapped !== undefined) return mapped;
  if (entity.startsWith('&#x') || entity.startsWith('&#X')) {
    const cp = Number.parseInt(entity.slice(3, -1), 16);
    if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
      return String.fromCodePoint(cp);
    }
  } else if (entity.startsWith('&#')) {
    const cp = Number.parseInt(entity.slice(2, -1), 10);
    if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
      return String.fromCodePoint(cp);
    }
  }
  return entity;
}

type HtmlSearchToken =
  | { kind: 'tag'; raw: string }
  | { kind: 'text'; raw: string; start: number; end: number };

function tokenizeHtmlForRanges(html: string): {
  tokens: HtmlSearchToken[];
  plainText: string;
} {
  const tokens: HtmlSearchToken[] = [];
  let plainText = '';

  let i = 0;
  while (i < html.length) {
    const ch = html[i];
    if (ch === '<') {
      const closeIdx = html.indexOf('>', i + 1);
      if (closeIdx !== -1) {
        tokens.push({ kind: 'tag', raw: html.slice(i, closeIdx + 1) });
        i = closeIdx + 1;
        continue;
      }
    }

    if (ch === '&') {
      const semiIdx = html.indexOf(';', i + 1);
      if (semiIdx !== -1 && semiIdx - i <= 12) {
        const candidate = html.slice(i, semiIdx + 1);
        if (HTML_ENTITY_RE.test(candidate)) {
          const decoded = decodeHtmlEntity(candidate);
          const start = plainText.length;
          plainText += decoded;
          tokens.push({ kind: 'text', raw: candidate, start, end: plainText.length });
          i = semiIdx + 1;
          continue;
        }
      }
    }

    const codeUnit = html.charCodeAt(i);
    const raw =
      codeUnit >= 0xd800 && codeUnit <= 0xdbff && i + 1 < html.length
        ? html.slice(i, i + 2)
        : ch;
    const start = plainText.length;
    plainText += raw;
    tokens.push({ kind: 'text', raw, start, end: plainText.length });
    i += raw.length;
  }

  return { tokens, plainText };
}

function wrapHtmlRanges(
  tokens: HtmlSearchToken[],
  ranges: Array<[number, number]>,
  openTag: string,
  closeTag: string
): string {
  if (ranges.length === 0) return tokens.map((t) => t.raw).join('');

  let out = '';
  let rangeIdx = 0;
  let openRangeIdx = -1;

  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (tok.kind === 'tag') {
      if (openRangeIdx !== -1) {
        out += closeTag;
        openRangeIdx = -1;
      }
      out += tok.raw;
      continue;
    }

    while (rangeIdx < ranges.length && ranges[rangeIdx][1] <= tok.start) {
      rangeIdx++;
    }

    const matchedRangeIdx =
      rangeIdx < ranges.length &&
      tok.start < ranges[rangeIdx][1] &&
      tok.end > ranges[rangeIdx][0]
        ? rangeIdx
        : -1;

    if (matchedRangeIdx !== openRangeIdx) {
      if (openRangeIdx !== -1) {
        out += closeTag;
      }
      if (matchedRangeIdx !== -1) {
        out += openTag;
      }
      openRangeIdx = matchedRangeIdx;
    }

    out += tok.raw;
  }

  if (openRangeIdx !== -1) {
    out += closeTag;
  }

  return out;
}

/**
 * Highlights case-insensitive substring matches inside syntax-highlighted HTML
 * without ever corrupting `<span class="hljs-...">` tags or HTML entities
 * (`&lt;`, `&gt;`, `&amp;`, `&quot;`, etc.), and without interpolating `query`
 * into the returned markup (XSS-safe). Matches spanning syntax-highlight tag
 * boundaries are cleanly split into properly nested `<mark>` segments.
 */
export function highlightSearchInHtml(
  html: string,
  query: string,
  isActiveMatch: boolean
): string {
  const needle = query.trim().toLowerCase();
  if (!needle || !html) return html;

  const { tokens, plainText } = tokenizeHtmlForRanges(html);
  const plainLower = plainText.toLowerCase();

  const ranges: Array<[number, number]> = [];
  let searchFrom = 0;
  while (searchFrom <= plainLower.length - needle.length) {
    const hit = plainLower.indexOf(needle, searchFrom);
    if (hit === -1) break;
    ranges.push([hit, hit + needle.length]);
    searchFrom = hit + needle.length;
  }

  if (ranges.length === 0) return html;

  const markOpen = `<mark class="${isActiveMatch ? SEARCH_HIT_ACTIVE_CLASS : SEARCH_HIT_CLASS}">`;
  return wrapHtmlRanges(tokens, ranges, markOpen, '</mark>');
}

const WORD_DIFF_TOKEN_RE = /(\d+(?:\.\d+)?[A-Za-z_]*|[A-Za-z_][A-Za-z0-9_]*|\s+|[^\sA-Za-z0-9_])/g;

function tokenizeForWordDiff(text: string): Array<{ text: string; start: number; end: number }> {
  const result: Array<{ text: string; start: number; end: number }> = [];
  let match: RegExpExecArray | null;
  WORD_DIFF_TOKEN_RE.lastIndex = 0;
  while ((match = WORD_DIFF_TOKEN_RE.exec(text)) !== null) {
    result.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return result;
}

function mergeAdjacentRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  if (ranges.length <= 1) return ranges;
  const merged: Array<[number, number]> = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = ranges[i];
    if (cur[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], cur[1]);
    } else {
      merged.push([cur[0], cur[1]]);
    }
  }
  return merged;
}

/**
 * Computes intra-line changed character ranges between a paired removed line and
 * added line (standard GitHub / VS Code word-level diff highlighting).
 * Returns empty ranges when lines are identical, too long, or too dissimilar
 * (<30% shared non-whitespace content) so full-line rewrites stay visually calm.
 */
export function computeWordDiffRanges(
  oldText: string,
  newText: string
): { oldRanges: Array<[number, number]>; newRanges: Array<[number, number]> } {
  if (!oldText || !newText || oldText === newText) {
    return { oldRanges: [], newRanges: [] };
  }
  if (oldText.length > 420 || newText.length > 420) {
    return { oldRanges: [], newRanges: [] };
  }

  const oldTokens = tokenizeForWordDiff(oldText);
  const newTokens = tokenizeForWordDiff(newText);
  if (oldTokens.length === 0 || newTokens.length === 0) {
    return { oldRanges: [], newRanges: [] };
  }

  // Trim shared prefix and suffix tokens first for O(delta) fast path
  let prefix = 0;
  const minLen = Math.min(oldTokens.length, newTokens.length);
  while (prefix < minLen && oldTokens[prefix].text === newTokens[prefix].text) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldTokens[oldTokens.length - 1 - suffix].text === newTokens[newTokens.length - 1 - suffix].text
  ) {
    suffix++;
  }

  const oldMid = oldTokens.slice(prefix, oldTokens.length - suffix);
  const newMid = newTokens.slice(prefix, newTokens.length - suffix);
  const m = oldMid.length;
  const n = newMid.length;

  // Guard LCS table size on pathological token counts
  if (m * n > 20_000) {
    const oldRanges: Array<[number, number]> =
      m > 0 ? [[oldMid[0].start, oldMid[m - 1].end]] : [];
    const newRanges: Array<[number, number]> =
      n > 0 ? [[newMid[0].start, newMid[n - 1].end]] : [];
    return { oldRanges, newRanges };
  }

  const dp = new Uint16Array((m + 1) * (n + 1));
  const stride = n + 1;
  for (let i = m - 1; i >= 0; i--) {
    const rowOff = i * stride;
    const nextRowOff = (i + 1) * stride;
    for (let j = n - 1; j >= 0; j--) {
      if (oldMid[i].text === newMid[j].text) {
        dp[rowOff + j] = dp[nextRowOff + j + 1] + 1;
      } else {
        const down = dp[nextRowOff + j];
        const right = dp[rowOff + j + 1];
        dp[rowOff + j] = down >= right ? down : right;
      }
    }
  }

  const oldChanged: Array<[number, number]> = [];
  const newChanged: Array<[number, number]> = [];
  let matchedChars = 0;

  for (let k = 0; k < prefix; k++) {
    matchedChars += oldTokens[k].text.trim().length;
  }
  for (let k = 0; k < suffix; k++) {
    matchedChars += oldTokens[oldTokens.length - 1 - k].text.trim().length;
  }

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldMid[i].text === newMid[j].text) {
      matchedChars += oldMid[i].text.trim().length;
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
      oldChanged.push([oldMid[i].start, oldMid[i].end]);
      i++;
    } else {
      newChanged.push([newMid[j].start, newMid[j].end]);
      j++;
    }
  }
  while (i < m) {
    oldChanged.push([oldMid[i].start, oldMid[i].end]);
    i++;
  }
  while (j < n) {
    newChanged.push([newMid[j].start, newMid[j].end]);
    j++;
  }

  const maxNonWsChars = Math.max(
    oldText.replace(/\s+/g, '').length,
    newText.replace(/\s+/g, '').length,
    1
  );
  // If less than 30% of non-whitespace content is shared, treat as full-line rewrite (no noisy highlights)
  if (matchedChars / maxNonWsChars < 0.3) {
    return { oldRanges: [], newRanges: [] };
  }

  return {
    oldRanges: mergeAdjacentRanges(oldChanged),
    newRanges: mergeAdjacentRanges(newChanged),
  };
}

/**
 * Applies intra-line word-diff highlight spans inside syntax-highlighted HTML
 * without breaking highlight.js `<span>` nesting or HTML entities.
 */
export function highlightWordDiffInHtml(
  html: string,
  ranges: Array<[number, number]>,
  kind: 'added' | 'removed'
): string {
  if (!html || ranges.length === 0) return html;
  const { tokens } = tokenizeHtmlForRanges(html);
  const cls = kind === 'added' ? 'cc-diff-word-add' : 'cc-diff-word-del';
  return wrapHtmlRanges(tokens, ranges, `<span class="${cls}">`, '</span>');
}

/**
 * Pairs adjacent `removed` and `added` line blocks in unified view so modified
 * lines get crisp intra-line word-diff highlights (just like GitHub / VS Code).
 */
export function computeUnifiedWordDiffMap(
  visibleLines: CodeLine[]
): Map<number, Array<[number, number]>> {
  const map = new Map<number, Array<[number, number]>>();
  let i = 0;
  while (i < visibleLines.length) {
    if (visibleLines[i].change !== 'removed') {
      i++;
      continue;
    }
    const removedIndices: number[] = [];
    while (i < visibleLines.length && visibleLines[i].change === 'removed') {
      removedIndices.push(i);
      i++;
    }
    const addedIndices: number[] = [];
    while (i < visibleLines.length && visibleLines[i].change === 'added') {
      addedIndices.push(i);
      i++;
    }
    const pairCount = Math.min(removedIndices.length, addedIndices.length);
    for (let k = 0; k < pairCount; k++) {
      const rIdx = removedIndices[k];
      const aIdx = addedIndices[k];
      const { oldRanges, newRanges } = computeWordDiffRanges(
        visibleLines[rIdx].text,
        visibleLines[aIdx].text
      );
      if (oldRanges.length > 0) map.set(rIdx, oldRanges);
      if (newRanges.length > 0) map.set(aIdx, newRanges);
    }
  }
  return map;
}

const SYMBOL_MAX_LEN = 48;

const CONTROL_FLOW_KEYWORDS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'else',
  'return',
  'sizeof',
  'typeof',
  'delete',
  'new',
  'throw',
  'case',
  'do',
]);

function trimSymbolLabel(raw: string): string {
  const normalized = raw.trim().replace(/\s+/g, ' ');
  if (normalized.length <= SYMBOL_MAX_LEN) return normalized;
  return `${normalized.slice(0, SYMBOL_MAX_LEN - 1).trimEnd()}…`;
}

function matchDeclarationSymbol(lineText: string): string | undefined {
  const trimmed = lineText.trim();
  if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('#')) {
    return undefined;
  }

  // TS/JS function declarations: export async function foo(...)
  let m = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*[<(]/);
  if (m) return trimSymbolLabel(`function ${m[1]}`);

  // TS/JS arrow / const function: export const foo = async (...) =>
  m = trimmed.match(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/);
  if (m) return trimSymbolLabel(m[1]);

  // Python def: async def foo(...)
  m = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_][\w$]*)\s*\(/);
  if (m) return trimSymbolLabel(`def ${m[1]}`);

  // Rust fn: pub async fn foo<T>(...)
  m = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_][\w$]*)\s*[<(]/);
  if (m) return trimSymbolLabel(`fn ${m[1]}`);

  // Go func: func (r *Recv) Foo(...) or func Foo(...)
  m = trimmed.match(/^func\s+(?:\([^)]+\)\s+)?([A-Za-z_][\w$]*)\s*[([<]/);
  if (m) return trimSymbolLabel(`func ${m[1]}`);

  // Class / struct / interface / enum / trait / impl
  m = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|struct|interface|enum|trait|impl)\s+(?:[A-Z0-9_]+_API\s+)?([A-Za-z_$][\w$:<>]*)/);
  if (m) return trimSymbolLabel(m[1]);

  // C++ qualified method/constructor/destructor: void Foo::Bar(...) or Foo::Foo(...)
  if (!trimmed.endsWith(';')) {
    m = trimmed.match(/^(?:(?:virtual|static|inline|constexpr|explicit|FORCEINLINE|extern)\s+)*(?:[\w:*&<>]+\s+)*([A-Za-z_~][\w]*::[A-Za-z_~][\w]*)\s*\(/);
    if (m) return trimSymbolLabel(m[1]);
  }

  // C++/C#/Java/TS method signature: public async Task Foo(...) / void Bar(...)
  m = trimmed.match(/^(?:(?:public|private|protected|internal|static|virtual|override|inline|constexpr|async|extern|readonly|sealed|abstract|final)\s+)*(?:[\w<>:*&[\]]+\s+)([A-Za-z_][\w]*)\s*\(/);
  if (m && !CONTROL_FLOW_KEYWORDS.has(m[1])) {
    return trimSymbolLabel(m[1]);
  }

  return undefined;
}

/**
 * Infers the enclosing symbol (function, method, class, struct) for a given
 * line number in a file. Checks `file.hunkSymbols` first (within 25 lines),
 * then scans backwards up to 40 lines in `file.lines` for common declaration
 * patterns across TS/JS/C++/C#/Java/Rust/Go/Python.
 */
export function inferEnclosingSymbol(file: CodeFile, startLine: number): string | undefined {
  if (file.hunkSymbols && file.hunkSymbols.length > 0) {
    let best: { lineNumber: number; symbol: string } | null = null;
    for (const entry of file.hunkSymbols) {
      if (entry.lineNumber <= startLine && startLine - entry.lineNumber <= 25) {
        if (!best || entry.lineNumber > best.lineNumber) {
          best = entry;
        }
      }
    }
    if (best?.symbol.trim()) {
      return trimSymbolLabel(best.symbol);
    }
  }

  if (file.lines.length === 0) return undefined;

  let anchorIdx = -1;
  for (let i = 0; i < file.lines.length; i++) {
    const ln = file.lines[i].lineNumber;
    if (ln <= startLine) {
      anchorIdx = i;
    } else if (ln > startLine) {
      break;
    }
  }
  if (anchorIdx < 0) return undefined;

  const minIdx = Math.max(0, anchorIdx - 40);
  for (let i = anchorIdx; i >= minIdx; i--) {
    const matched = matchDeclarationSymbol(file.lines[i].text);
    if (matched) return matched;
  }

  return undefined;
}

export interface UnifiedHunkHeader {
  hunkIndex: number;
  startLine: number;
  endLine: number;
  firstChangedLine: number;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  symbolContext?: string;
  additions: number;
  deletions: number;
  riskCount: number;
  todoRiskCount: number;
  noteCount: number;
  headerText: string;
  hiddenLines: number;
}

/**
 * Formats a concise WCAG 1.4.1 visible label for pending risks in a hunk so
 * mixed hunks (both flagged TODOs and unverified checks) never collapse checks
 * into an inaccurate "N TODO" count.
 */
export function formatHunkRiskLabel(riskCount: number, todoRiskCount: number): string {
  const checkCount = Math.max(0, riskCount - todoRiskCount);
  if (todoRiskCount > 0 && checkCount > 0) {
    return `${todoRiskCount} TODO · ${checkCount} check`;
  }
  if (todoRiskCount > 0) {
    return `${todoRiskCount} TODO`;
  }
  return `${riskCount} check`;
}

/**
 * Formats an accessible screen-reader description for pending risks in a hunk.
 */
export function formatHunkRiskAriaLabel(
  riskCount: number,
  todoRiskCount: number,
  suffix = ''
): string {
  const checkCount = Math.max(0, riskCount - todoRiskCount);
  let base: string;
  if (todoRiskCount > 0 && checkCount > 0) {
    base = `${todoRiskCount} ${todoRiskCount === 1 ? 'TODO risk' : 'TODO risks'} and ${checkCount} ${
      checkCount === 1 ? 'risk to check' : 'risks to check'
    }`;
  } else if (todoRiskCount > 0) {
    base = `${todoRiskCount} ${todoRiskCount === 1 ? 'TODO risk' : 'TODO risks'}`;
  } else {
    base = `${riskCount} ${riskCount === 1 ? 'risk to check' : 'risks to check'}`;
  }
  return suffix ? `${base}${suffix}` : base;
}

function partitionContiguousHunkStarts(visibleLines: CodeLine[]): number[] {
  const hunkStarts: number[] = [];
  for (let i = 0; i < visibleLines.length; i++) {
    if (i === 0) {
      hunkStarts.push(0);
      continue;
    }
    const prev = visibleLines[i - 1];
    const cur = visibleLines[i];
    const prevNew = prev.change === 'removed' ? (prev.oldLineNumber ?? prev.lineNumber) : prev.lineNumber;
    const curNew = cur.change === 'removed' ? (cur.oldLineNumber ?? cur.lineNumber) : cur.lineNumber;
    const prevOld = prev.oldLineNumber ?? prev.lineNumber;
    const curOld = cur.oldLineNumber ?? cur.lineNumber;
    const isContiguous =
      (cur.change !== 'removed' && prev.change !== 'removed' && cur.lineNumber <= prev.lineNumber + 1) ||
      (cur.change === 'removed' && prev.change === 'removed' && curOld <= prevOld + 1) ||
      Math.abs(curNew - prevNew) <= 1;
    if (!isContiguous) {
      hunkStarts.push(i);
    }
  }
  return hunkStarts;
}

export function buildHunkHeaderFromSlice(params: {
  slice: CodeLine[];
  hunkIndex: number;
  hiddenLines: number;
  file?: CodeFile | null;
  risksByLine?: Map<number, AssumptionItem[]>;
  qasByLine?: Map<number, QAItem[]>;
}): UnifiedHunkHeader {
  const { slice, hunkIndex, hiddenLines, file, risksByLine, qasByLine } = params;

  let oldStart = 0;
  let oldCount = 0;
  let newStart = 0;
  let newCount = 0;
  let startLine = 0;
  let endLine = 0;
  let firstChangedLine = 0;
  let additions = 0;
  let deletions = 0;
  const seenLines = new Set<number>();
  let riskCount = 0;
  let todoRiskCount = 0;
  let noteCount = 0;

  for (const line of slice) {
    if (line.change !== 'added') {
      const oldLn = line.oldLineNumber ?? line.lineNumber;
      if (oldStart === 0) oldStart = oldLn;
      oldCount++;
    }
    if (line.change !== 'removed') {
      if (newStart === 0) newStart = line.lineNumber;
      newCount++;
      if (startLine === 0) startLine = line.lineNumber;
      endLine = line.lineNumber;
      if (!seenLines.has(line.lineNumber)) {
        seenLines.add(line.lineNumber);
        const lineRisks = risksByLine?.get(line.lineNumber);
        if (lineRisks && lineRisks.length > 0) {
          for (const risk of lineRisks) {
            if (isRiskPending(risk)) {
              riskCount++;
              if (risk.status === 'flagged') {
                todoRiskCount++;
              }
            }
          }
        }
        noteCount += qasByLine?.get(line.lineNumber)?.length ?? 0;
      }
    }
    if (line.change === 'added') {
      additions++;
      if (firstChangedLine === 0) firstChangedLine = line.lineNumber;
    } else if (line.change === 'removed') {
      deletions++;
      if (firstChangedLine === 0) firstChangedLine = line.oldLineNumber ?? line.lineNumber;
    }
  }

  if (oldStart === 0) oldStart = Math.max(1, newStart);
  if (newStart === 0) newStart = Math.max(1, oldStart);
  if (startLine === 0) startLine = oldStart;
  if (endLine === 0) {
    const last = slice[slice.length - 1];
    endLine = last ? (last.oldLineNumber ?? last.lineNumber) : startLine;
  }
  if (firstChangedLine === 0) firstChangedLine = startLine;

  const symbolContext = file ? inferEnclosingSymbol(file, firstChangedLine) : undefined;
  const baseRange = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;
  const headerText = symbolContext ? `${baseRange} ${symbolContext}` : baseRange;

  return {
    hunkIndex,
    startLine,
    endLine,
    firstChangedLine,
    oldStart,
    oldCount,
    newStart,
    newCount,
    symbolContext,
    additions,
    deletions,
    riskCount,
    todoRiskCount,
    noteCount,
    headerText,
    hiddenLines,
  };
}

/**
 * Computes standard unified-diff `@@ -oldStart,oldCount +newStart,newCount @@`
 * separator headers whenever `Diff` mode hides unchanged lines between hunks
 * (or before the first hunk).
 */
export function computeUnifiedHunkHeaders(
  visibleLines: CodeLine[],
  diffMode: DiffDisplayMode,
  options?: {
    file?: CodeFile | null;
    risksByLine?: Map<number, AssumptionItem[]>;
    qasByLine?: Map<number, QAItem[]>;
  }
): Map<number, UnifiedHunkHeader> {
  const headers = new Map<number, UnifiedHunkHeader>();
  if (diffMode !== 'diff' || visibleLines.length === 0) return headers;

  const hunkStarts = partitionContiguousHunkStarts(visibleLines);

  for (let h = 0; h < hunkStarts.length; h++) {
    const start = hunkStarts[h];
    const end = h + 1 < hunkStarts.length ? hunkStarts[h + 1] : visibleLines.length;
    const slice = visibleLines.slice(start, end);
    if (slice.length === 0) continue;

    let firstOld = 0;
    let firstNew = 0;
    for (const line of slice) {
      if (line.change !== 'added' && firstOld === 0) firstOld = line.oldLineNumber ?? line.lineNumber;
      if (line.change !== 'removed' && firstNew === 0) firstNew = line.lineNumber;
      if (firstOld !== 0 && firstNew !== 0) break;
    }
    if (firstOld === 0) firstOld = Math.max(1, firstNew);
    if (firstNew === 0) firstNew = Math.max(1, firstOld);

    let hiddenLines = 0;
    if (h === 0) {
      hiddenLines = Math.max(0, Math.min(firstOld, firstNew) - 1);
    } else {
      const prevLine = visibleLines[start - 1];
      const prevAnchor =
        prevLine.change === 'removed'
          ? (prevLine.oldLineNumber ?? prevLine.lineNumber)
          : prevLine.lineNumber;
      const curAnchor = slice[0].change === 'removed' ? firstOld : firstNew;
      hiddenLines = Math.max(0, curAnchor - prevAnchor - 1);
    }

    // Show hunk header before every hunk in Diff mode when there's a gap or multiple hunks
    if (hiddenLines > 0 || hunkStarts.length > 1) {
      headers.set(
        start,
        buildHunkHeaderFromSlice({
          slice,
          hunkIndex: h,
          hiddenLines,
          file: options?.file,
          risksByLine: options?.risksByLine,
          qasByLine: options?.qasByLine,
        })
      );
    }
  }

  return headers;
}

/**
 * Extracts structured hunk metadata for all changed hunks in a file — even when
 * a file has only 1 hunk with 0 hidden lines or is viewed in Full / Split mode —
 * powering the Hunk Symbol-Jump Pills and Change-Heat Minimap.
 */
export function extractFileHunks(
  file: CodeFile | null,
  visibleLines: CodeLine[],
  risksByLine?: Map<number, AssumptionItem[]>,
  qasByLine?: Map<number, QAItem[]>
): UnifiedHunkHeader[] {
  if (!file || file.lines.length === 0) return [];
  const hasAnyChange = file.lines.some((line) => line.change !== 'context');
  if (!hasAnyChange) return [];

  // Use diff-windowed lines when visibleLines is the full file so distinct hunks stay separated
  const sourceLines =
    visibleLines.length === 0 || visibleLines.length === file.lines.length
      ? computeVisibleLines(file, 'diff', null)
      : visibleLines;
  if (sourceLines.length === 0) return [];

  const hunkStarts = partitionContiguousHunkStarts(sourceLines);
  const hunks: UnifiedHunkHeader[] = [];

  for (let h = 0; h < hunkStarts.length; h++) {
    const start = hunkStarts[h];
    const end = h + 1 < hunkStarts.length ? hunkStarts[h + 1] : sourceLines.length;
    const slice = sourceLines.slice(start, end);
    if (slice.length === 0) continue;

    // Skip pure-context slices (e.g. a trace-step window with no diff changes)
    const sliceHasChange = slice.some((line) => line.change !== 'context');
    if (!sliceHasChange) continue;

    let firstOld = 0;
    let firstNew = 0;
    for (const line of slice) {
      if (line.change !== 'added' && firstOld === 0) firstOld = line.oldLineNumber ?? line.lineNumber;
      if (line.change !== 'removed' && firstNew === 0) firstNew = line.lineNumber;
      if (firstOld !== 0 && firstNew !== 0) break;
    }
    if (firstOld === 0) firstOld = Math.max(1, firstNew);
    if (firstNew === 0) firstNew = Math.max(1, firstOld);

    let hiddenLines = 0;
    if (h === 0) {
      hiddenLines = Math.max(0, Math.min(firstOld, firstNew) - 1);
    } else {
      const prevLine = sourceLines[start - 1];
      const prevAnchor =
        prevLine.change === 'removed'
          ? (prevLine.oldLineNumber ?? prevLine.lineNumber)
          : prevLine.lineNumber;
      const curAnchor = slice[0].change === 'removed' ? firstOld : firstNew;
      hiddenLines = Math.max(0, curAnchor - prevAnchor - 1);
    }

    hunks.push(
      buildHunkHeaderFromSlice({
        slice,
        hunkIndex: hunks.length,
        hiddenLines,
        file,
        risksByLine,
        qasByLine,
      })
    );
  }

  return hunks;
}

/**
 * Builds a focused Ask-AI prompt and concise context label for an entire diff hunk,
 * including file path, line range, optional symbol context, +A/-D churn, and up to
 * 45 lines of the hunk's unified diff snippet.
 */
export function buildHunkAskAiPayload(
  file: CodeFile,
  hunk: UnifiedHunkHeader
): { prompt: string; contextLabel: string } {
  const shortFileName = shortName(file.path) || file.path;
  const contextLabel = `${shortFileName}:L${hunk.startLine}-${hunk.endLine}${
    hunk.symbolContext ? ` (${hunk.symbolContext})` : ''
  }`;

  const oldEnd = hunk.oldStart + Math.max(1, hunk.oldCount) - 1;
  const snippetLines: string[] = [];
  for (const line of file.lines) {
    const inNewRange =
      line.change !== 'removed' &&
      line.lineNumber >= hunk.startLine &&
      line.lineNumber <= hunk.endLine;
    const oldLn = line.oldLineNumber ?? line.lineNumber;
    const inOldRange =
      line.change === 'removed' && oldLn >= hunk.oldStart && oldLn <= oldEnd;

    if (inNewRange || inOldRange) {
      const prefix = line.change === 'added' ? '+' : line.change === 'removed' ? '-' : ' ';
      snippetLines.push(`${prefix}${line.text}`);
      if (snippetLines.length >= 45) break;
    }
  }

  const symbolClause = hunk.symbolContext ? ` inside \`${hunk.symbolContext}\`` : '';
  const diffBlock = snippetLines.length > 0 ? `\n\n\`\`\`diff\n${snippetLines.join('\n')}\n\`\`\`` : '';

  const prompt = `Explain this diff hunk in \`${file.path}\` (L${hunk.startLine}-L${hunk.endLine}${symbolClause}, +${hunk.additions}/-${hunk.deletions}): what changed, why it matters, and are there any edge cases or subtle risks?${diffBlock}`;

  return { prompt, contextLabel };
}

export interface VirtualWindow {
  startIdx: number;
  endIdx: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
}

export function hasActiveTextSelection(): boolean {
  if (typeof window === 'undefined' || typeof window.getSelection !== 'function') {
    return false;
  }
  return Boolean(window.getSelection()?.toString().length);
}

export function computeVisibleLines(
  activeFile: CodeFile | null,
  diffMode: DiffDisplayMode,
  currentStep: TraceStep | null,
  focusedLine?: FocusedLineState | null
): CodeLine[] {
  if (!activeFile) return [];
  if (diffMode !== 'diff') return activeFile.lines;
  const focusedTargetLine =
    focusedLine && focusedLine.fileId === activeFile.id ? focusedLine.line : null;
  const interesting = new Set<number>();
  activeFile.lines.forEach((line, idx) => {
    const inStep =
      currentStep &&
      currentStep.fileId === activeFile.id &&
      line.lineNumber >= currentStep.startLine &&
      line.lineNumber <= currentStep.endLine;
    const isFocused =
      focusedTargetLine !== null &&
      line.change !== 'removed' &&
      line.lineNumber === focusedTargetLine;
    if (line.change !== 'context' || inStep || isFocused) {
      for (let offset = -3; offset <= 3; offset++) {
        const near = idx + offset;
        if (near >= 0 && near < activeFile.lines.length) {
          interesting.add(near);
        }
      }
    }
  });
  return activeFile.lines.filter((_, idx) => interesting.has(idx));
}

export function computeHunkRowIndices(visibleLines: CodeLine[]): number[] {
  const starts: number[] = [];
  let inChange = false;
  visibleLines.forEach((line, idx) => {
    if (line.change !== 'context') {
      if (!inChange) {
        starts.push(idx);
        inChange = true;
      }
    } else {
      inChange = false;
    }
  });
  return starts;
}

export function computeSplitHunkRowIndices(splitRows: SplitRow[]): number[] {
  const starts: number[] = [];
  let inChange = false;
  splitRows.forEach((row, idx) => {
    const isChange =
      (row.left !== null && row.left.change !== 'context') ||
      (row.right !== null && row.right.change !== 'context');
    if (isChange) {
      if (!inChange) {
        starts.push(idx);
        inChange = true;
      }
    } else {
      inChange = false;
    }
  });
  return starts;
}

export interface FoldedSplitResult {
  rows: SplitRow[];
  headers: Map<number, UnifiedHunkHeader>;
  hiddenLineCount: number;
}

/**
 * Folds unchanged context rows in Split view outside a ±contextRadius window
 * around changed rows (and the active trace step, if any), returning the folded
 * rows and `@@ -oldStart,oldCount +newStart,newCount @@` separator headers for
 * each folded gap.
 */
export function computeFoldedSplitRows(
  allSplitRows: SplitRow[],
  options?: {
    contextRadius?: number;
    currentStep?: TraceStep | null;
    activeFileId?: string | null;
    file?: CodeFile | null;
    focusedLine?: FocusedLineState | null;
    risksByLine?: Map<number, AssumptionItem[]>;
    qasByLine?: Map<number, QAItem[]>;
  }
): FoldedSplitResult {
  const emptyHeaders = new Map<number, UnifiedHunkHeader>();
  if (allSplitRows.length === 0) {
    return { rows: [], headers: emptyHeaders, hiddenLineCount: 0 };
  }

  const contextRadius = options?.contextRadius ?? 3;
  const currentStep = options?.currentStep ?? null;
  const activeFileId = options?.activeFileId ?? null;
  const focusedLine = options?.focusedLine ?? null;
  const focusedTargetLine =
    focusedLine && activeFileId && focusedLine.fileId === activeFileId ? focusedLine.line : null;
  const risksByLine = options?.risksByLine;
  const qasByLine = options?.qasByLine;

  const interesting = new Set<number>();
  let hasAnyChange = false;

  for (let idx = 0; idx < allSplitRows.length; idx++) {
    const row = allSplitRows[idx];
    const isChange =
      (row.left !== null && row.left.change !== 'context') ||
      (row.right !== null && row.right.change !== 'context');
    const inStep = Boolean(
      currentStep &&
        activeFileId &&
        currentStep.fileId === activeFileId &&
        row.right &&
        row.right.lineNumber >= currentStep.startLine &&
        row.right.lineNumber <= currentStep.endLine
    );
    const isFocused = Boolean(
      focusedTargetLine !== null &&
        ((row.right !== null && row.right.lineNumber === focusedTargetLine) ||
          (row.left?.change === 'removed' &&
            (row.left.oldLineNumber ?? row.left.lineNumber) === focusedTargetLine))
    );
    if (isChange) hasAnyChange = true;
    if (isChange || inStep || isFocused) {
      for (let offset = -contextRadius; offset <= contextRadius; offset++) {
        const near = idx + offset;
        if (near >= 0 && near < allSplitRows.length) {
          interesting.add(near);
        }
      }
    }
  }

  if (!hasAnyChange || interesting.size >= allSplitRows.length) {
    return { rows: allSplitRows, headers: emptyHeaders, hiddenLineCount: 0 };
  }

  const keptOrigIndices: number[] = [];
  const rows: SplitRow[] = [];
  for (let idx = 0; idx < allSplitRows.length; idx++) {
    if (interesting.has(idx)) {
      keptOrigIndices.push(idx);
      rows.push(allSplitRows[idx]);
    }
  }

  // Partition keptOrigIndices into contiguous slices to build hunk headers
  const sliceStarts: number[] = [];
  for (let i = 0; i < keptOrigIndices.length; i++) {
    if (i === 0 || keptOrigIndices[i] > keptOrigIndices[i - 1] + 1) {
      sliceStarts.push(i);
    }
  }

  const headers = new Map<number, UnifiedHunkHeader>();
  for (let s = 0; s < sliceStarts.length; s++) {
    const start = sliceStarts[s];
    const end = s + 1 < sliceStarts.length ? sliceStarts[s + 1] : rows.length;
    const origStart = keptOrigIndices[start];
    const hiddenLines =
      s === 0 ? origStart : Math.max(0, origStart - keptOrigIndices[start - 1] - 1);

    if (hiddenLines <= 0) continue;

    let oldStart = 0;
    let oldCount = 0;
    let newStart = 0;
    let newCount = 0;
    let startLine = 0;
    let endLine = 0;
    let firstChangedLine = 0;
    let additions = 0;
    let deletions = 0;
    const seenLines = new Set<number>();
    let riskCount = 0;
    let todoRiskCount = 0;
    let noteCount = 0;

    for (let k = start; k < end; k++) {
      const r = rows[k];
      if (r.left) {
        const oldLn = r.left.oldLineNumber ?? r.left.lineNumber;
        if (oldStart === 0) oldStart = oldLn;
        oldCount++;
        if (r.left.change === 'removed') {
          deletions++;
          if (firstChangedLine === 0) firstChangedLine = oldLn;
        }
      }
      if (r.right) {
        if (newStart === 0) newStart = r.right.lineNumber;
        newCount++;
        if (startLine === 0) startLine = r.right.lineNumber;
        endLine = r.right.lineNumber;
        if (!seenLines.has(r.right.lineNumber)) {
          seenLines.add(r.right.lineNumber);
          const lineRisks = risksByLine?.get(r.right.lineNumber);
          if (lineRisks && lineRisks.length > 0) {
            for (const risk of lineRisks) {
              if (isRiskPending(risk)) {
                riskCount++;
                if (risk.status === 'flagged') {
                  todoRiskCount++;
                }
              }
            }
          }
          noteCount += qasByLine?.get(r.right.lineNumber)?.length ?? 0;
        }
        if (r.right.change === 'added') {
          additions++;
          if (firstChangedLine === 0) firstChangedLine = r.right.lineNumber;
        }
      }
    }

    if (oldStart === 0) oldStart = Math.max(1, newStart);
    if (newStart === 0) newStart = Math.max(1, oldStart);
    if (startLine === 0) startLine = oldStart;
    if (endLine === 0) endLine = startLine;
    if (firstChangedLine === 0) firstChangedLine = startLine;

    let symbolContext = options?.file
      ? inferEnclosingSymbol(options.file, firstChangedLine)
      : undefined;
    if (!symbolContext) {
      let anchorRowIdx = origStart;
      for (let k = start; k < end; k++) {
        const r = rows[k];
        if (
          (r.right && r.right.change !== 'context') ||
          (r.left && r.left.change !== 'context')
        ) {
          anchorRowIdx = keptOrigIndices[k];
          break;
        }
      }
      const minRowIdx = Math.max(0, anchorRowIdx - 40);
      for (let rIdx = anchorRowIdx; rIdx >= minRowIdx; rIdx--) {
        const row = allSplitRows[rIdx];
        const text = row.right?.text ?? row.left?.text ?? '';
        const matched = matchDeclarationSymbol(text);
        if (matched) {
          symbolContext = matched;
          break;
        }
      }
    }

    const baseRange = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;
    const headerText = symbolContext ? `${baseRange} ${symbolContext}` : baseRange;

    headers.set(start, {
      hunkIndex: s,
      startLine,
      endLine,
      firstChangedLine,
      oldStart,
      oldCount,
      newStart,
      newCount,
      symbolContext,
      additions,
      deletions,
      riskCount,
      todoRiskCount,
      noteCount,
      headerText,
      hiddenLines,
    });
  }

  return {
    rows,
    headers,
    hiddenLineCount: allSplitRows.length - rows.length,
  };
}

/**
 * Returns the 1-based hunk index of `focusedLine` within `activeHunkIndices`,
 * or `null` if no hunk is currently focused.
 */
export function computeCurrentHunkIndex(params: {
  activeFile: CodeFile | null;
  diffMode: DiffDisplayMode;
  activeHunkIndices: number[];
  focusedLine: FocusedLineState | null;
  splitRows: SplitRow[];
  visibleLines: CodeLine[];
}): number | null {
  const { activeFile, diffMode, activeHunkIndices, focusedLine, splitRows, visibleLines } = params;
  if (!activeFile || !focusedLine || focusedLine.fileId !== activeFile.id) return null;
  if (activeHunkIndices.length === 0) return null;

  let curRowIdx = -1;
  if (focusedLine.rowIndex !== undefined && focusedLine.mode === diffMode) {
    curRowIdx = focusedLine.rowIndex;
  } else if (diffMode === 'split') {
    curRowIdx = splitRows.findIndex(
      (row) =>
        row.right?.lineNumber === focusedLine.line ||
        (row.left?.change === 'removed' &&
          (row.left.oldLineNumber ?? row.left.lineNumber) === focusedLine.line)
    );
  } else {
    curRowIdx = visibleLines.findIndex(
      (l) => l.change !== 'removed' && l.lineNumber === focusedLine.line
    );
  }

  if (curRowIdx < 0) return null;

  const exactIdx = activeHunkIndices.indexOf(curRowIdx);
  if (exactIdx !== -1) return exactIdx + 1;

  // Check if curRowIdx lies inside a contiguous changed block starting at activeHunkIndices[k]
  for (let k = activeHunkIndices.length - 1; k >= 0; k--) {
    const startIdx = activeHunkIndices[k];
    if (curRowIdx < startIdx) continue;
    let contiguousChange = true;
    for (let r = startIdx; r <= curRowIdx; r++) {
      const isChange =
        diffMode === 'split'
          ? Boolean(
              (splitRows[r]?.left && splitRows[r].left!.change !== 'context') ||
                (splitRows[r]?.right && splitRows[r].right!.change !== 'context')
            )
          : Boolean(visibleLines[r] && visibleLines[r].change !== 'context');
      if (!isChange) {
        contiguousChange = false;
        break;
      }
    }
    if (contiguousChange) return k + 1;
  }

  return null;
}

export function findJumpHunkTarget(params: {
  dir: -1 | 1;
  activeFile: CodeFile;
  diffMode: DiffDisplayMode;
  activeHunkIndices: number[];
  focusedLine: FocusedLineState | null;
  currentStep: TraceStep | null;
  splitRows: SplitRow[];
  visibleLines: CodeLine[];
}): { targetRowIdx: number; targetLine: number } | null {
  const {
    dir,
    activeFile,
    diffMode,
    activeHunkIndices,
    focusedLine,
    currentStep,
    splitRows,
    visibleLines,
  } = params;
  if (activeHunkIndices.length === 0) return null;

  let curRowIdx = -1;
  if (focusedLine && focusedLine.fileId === activeFile.id) {
    if (focusedLine.rowIndex !== undefined && focusedLine.mode === diffMode) {
      curRowIdx = focusedLine.rowIndex;
    } else if (diffMode === 'split') {
      curRowIdx = splitRows.findIndex(
        (row) =>
          row.right?.lineNumber === focusedLine.line ||
          (row.right === null &&
            row.left?.change === 'removed' &&
            (row.left.oldLineNumber ?? row.left.lineNumber) === focusedLine.line)
      );
    } else {
      curRowIdx = visibleLines.findIndex(
        (l) => l.change !== 'removed' && l.lineNumber === focusedLine.line
      );
    }
  } else if (currentStep && currentStep.fileId === activeFile.id) {
    if (diffMode === 'split') {
      curRowIdx = splitRows.findIndex((row) => row.right?.lineNumber === currentStep.startLine);
    } else {
      curRowIdx = visibleLines.findIndex(
        (l) => l.change !== 'removed' && l.lineNumber === currentStep.startLine
      );
    }
  }

  let targetRowIdx: number;
  if (dir === 1) {
    targetRowIdx = activeHunkIndices.find((i) => i > curRowIdx) ?? activeHunkIndices[0];
  } else {
    const before = activeHunkIndices.filter((i) => i < curRowIdx);
    targetRowIdx =
      before.length > 0
        ? before[before.length - 1]
        : activeHunkIndices[activeHunkIndices.length - 1];
  }

  const targetLine =
    diffMode === 'split'
      ? splitRows[targetRowIdx]?.right?.lineNumber ??
        splitRows[targetRowIdx]?.left?.oldLineNumber ??
        splitRows[targetRowIdx]?.left?.lineNumber ??
        0
      : visibleLines[targetRowIdx]?.lineNumber ??
        visibleLines[targetRowIdx]?.oldLineNumber ??
        0;

  return { targetRowIdx, targetLine };
}

export function computeViewportPrefixOffsets(params: {
  isVirtualized: boolean;
  diffMode: DiffDisplayMode;
  splitRows: SplitRow[];
  visibleLines: CodeLine[];
  wrapLines: boolean;
  viewportWidth: number;
  inlineAnnotationMap: Map<number, { label: string; tone?: string }>;
  risksByLine: Map<number, AssumptionItem[]>;
  qasByLine: Map<number, QAItem[]>;
  selectedLineNumber: number | null;
  fileStepLandmarks?: FileStepLandmarks | null;
}): PrefixOffsets {
  const {
    isVirtualized,
    diffMode,
    splitRows,
    visibleLines,
    wrapLines,
    viewportWidth,
    inlineAnnotationMap,
    risksByLine,
    qasByLine,
    selectedLineNumber,
    fileStepLandmarks,
  } = params;
  if (!isVirtualized) {
    return { offsets: [0], totalHeight: 0 };
  }
  const width = viewportWidth || 900;
  if (diffMode === 'split') {
    const heights = new Array<number>(splitRows.length);
    for (let i = 0; i < splitRows.length; i++) {
      const row = splitRows[i];
      const r = row.right;
      const rAnn = r ? inlineAnnotationMap.get(r.lineNumber) : undefined;
      const rRisks = r ? risksByLine.get(r.lineNumber) : undefined;
      const rQas = r ? qasByLine.get(r.lineNumber) : undefined;
      const rStepLandmarkCount = r
        ? (fileStepLandmarks?.stepsByLine.get(r.lineNumber)?.length ?? 0)
        : 0;
      const rCallerLandmarkCount = r
        ? (fileStepLandmarks?.callersByLine.get(r.lineNumber)?.length ?? 0)
        : 0;
      const isSelected = Boolean(r && selectedLineNumber === r.lineNumber);
      heights[i] = estimateSplitRowHeight(
        row.left?.text ?? null,
        r?.text ?? null,
        wrapLines,
        width,
        {
          hasAnnotation: Boolean(rAnn),
          annotationLength: rAnn?.label.length ?? 0,
          riskCount: rRisks?.length ?? 0,
          qaCount: rQas?.length ?? 0,
          isSelected,
          stepLandmarkCount: rStepLandmarkCount,
          callerLandmarkCount: rCallerLandmarkCount,
        }
      );
    }
    return buildPrefixOffsets(heights);
  }

  const heights = new Array<number>(visibleLines.length);
  for (let i = 0; i < visibleLines.length; i++) {
    const line = visibleLines[i];
    const isRemoved = line.change === 'removed';
    const ann = !isRemoved ? inlineAnnotationMap.get(line.lineNumber) : undefined;
    const lineRisks = !isRemoved ? risksByLine.get(line.lineNumber) : undefined;
    const lineQas = !isRemoved ? qasByLine.get(line.lineNumber) : undefined;
    const stepLandmarkCount = !isRemoved
      ? (fileStepLandmarks?.stepsByLine.get(line.lineNumber)?.length ?? 0)
      : 0;
    const callerLandmarkCount = !isRemoved
      ? (fileStepLandmarks?.callersByLine.get(line.lineNumber)?.length ?? 0)
      : 0;
    const isSelected = !isRemoved && selectedLineNumber === line.lineNumber;
    heights[i] = estimateUnifiedRowHeight(line.text, wrapLines, width, {
      hasAnnotation: Boolean(ann),
      annotationLength: ann?.label.length ?? 0,
      riskCount: lineRisks?.length ?? 0,
      qaCount: lineQas?.length ?? 0,
      isSelected,
      stepLandmarkCount,
      callerLandmarkCount,
    });
  }
  return buildPrefixOffsets(heights);
}

export function computeVirtualWindow(params: {
  isVirtualized: boolean;
  totalRowCount: number;
  prefixOffsets: PrefixOffsets;
  wrapLines: boolean;
  diffMode: DiffDisplayMode;
  scrollTop: number;
  viewportHeight: number;
}): VirtualWindow {
  const {
    isVirtualized,
    totalRowCount,
    prefixOffsets,
    wrapLines,
    diffMode,
    scrollTop,
    viewportHeight,
  } = params;
  if (!isVirtualized || totalRowCount === 0) {
    return {
      startIdx: 0,
      endIdx: totalRowCount,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
    };
  }
  const { offsets, totalHeight } = prefixOffsets;
  const overscan = wrapLines ? OVERSCAN_WRAPPED : OVERSCAN_DEFAULT;
  const headerOffset = diffMode === 'split' ? 32 : 8;
  const effectiveScrollTop = Math.max(0, scrollTop - headerOffset);
  const viewportBottom = effectiveScrollTop + (viewportHeight || 600);

  const firstVisible = findRowIndexAtOffset(offsets, effectiveScrollTop);
  const lastVisible = findRowIndexAtOffset(offsets, viewportBottom);

  const startIdx = Math.max(0, firstVisible - overscan);
  const endIdx = Math.min(totalRowCount, lastVisible + 1 + overscan);
  return {
    startIdx,
    endIdx,
    topSpacerHeight: offsets[startIdx] ?? 0,
    bottomSpacerHeight: Math.max(0, totalHeight - (offsets[endIdx] ?? totalHeight)),
  };
}

export function computeSearchMatches(
  normalizedSearch: string,
  diffMode: DiffDisplayMode,
  splitRows: SplitRow[],
  visibleLines: CodeLine[]
): number[] {
  if (!normalizedSearch) return [];
  const matches: number[] = [];
  if (diffMode === 'split') {
    splitRows.forEach((row, idx) => {
      const leftMatch = row.left?.text.toLowerCase().includes(normalizedSearch);
      const rightMatch = row.right?.text.toLowerCase().includes(normalizedSearch);
      if (leftMatch || rightMatch) matches.push(idx);
    });
  } else {
    visibleLines.forEach((line, idx) => {
      if (line.text.toLowerCase().includes(normalizedSearch)) {
        matches.push(idx);
      }
    });
  }
  return matches;
}

export function computeInteractiveRowIndices(
  diffMode: DiffDisplayMode,
  splitRows: SplitRow[],
  visibleLines: CodeLine[]
): number[] {
  const list: number[] = [];
  if (diffMode === 'split') {
    for (let i = 0; i < splitRows.length; i++) {
      if (splitRows[i].right !== null || splitRows[i].left?.change === 'removed') {
        list.push(i);
      }
    }
  } else {
    for (let i = 0; i < visibleLines.length; i++) {
      list.push(i);
    }
  }
  return list;
}

export function computeActiveTabbableRowIdx(params: {
  interactiveRowIndices: number[];
  windowStartIdx: number;
  windowEndIdx: number;
  rovingRowIdx: number | null;
  diffMode: DiffDisplayMode;
  splitRows: SplitRow[];
  visibleLines: CodeLine[];
  selectedLineNumber: number | null;
  isViewingStepFile: boolean;
  currentStep: TraceStep | null;
}): number {
  const {
    interactiveRowIndices,
    windowStartIdx,
    windowEndIdx,
    rovingRowIdx,
    diffMode,
    splitRows,
    visibleLines,
    selectedLineNumber,
    isViewingStepFile,
    currentStep,
  } = params;
  if (interactiveRowIndices.length === 0) return -1;
  const inWindow = (idx: number) => idx >= windowStartIdx && idx < windowEndIdx;

  if (rovingRowIdx !== null && inWindow(rovingRowIdx)) {
    const isValid =
      diffMode === 'split'
        ? Boolean(
            splitRows[rovingRowIdx]?.right ||
              splitRows[rovingRowIdx]?.left?.change === 'removed'
          )
        : Boolean(visibleLines[rovingRowIdx]);
    if (isValid) return rovingRowIdx;
  }

  if (selectedLineNumber !== null) {
    const selIdx =
      diffMode === 'split'
        ? splitRows.findIndex((row) => row.right?.lineNumber === selectedLineNumber)
        : visibleLines.findIndex(
            (l) => l.change !== 'removed' && l.lineNumber === selectedLineNumber
          );
    if (selIdx >= 0 && inWindow(selIdx)) return selIdx;
  }

  if (isViewingStepFile && currentStep) {
    const stepIdx =
      diffMode === 'split'
        ? splitRows.findIndex((row) => row.right?.lineNumber === currentStep.startLine)
        : visibleLines.findIndex(
            (l) => l.change !== 'removed' && l.lineNumber === currentStep.startLine
          );
    if (stepIdx >= 0 && inWindow(stepIdx)) return stepIdx;
  }

  const firstInWindow = interactiveRowIndices.find((idx) => inWindow(idx));
  return firstInWindow ?? interactiveRowIndices[0];
}
