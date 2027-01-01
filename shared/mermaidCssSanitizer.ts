const DANGEROUS_CSS_RE =
  /javascript\s*:|vbscript\s*:|expression\s*\(|@import|@font-face|@charset|-moz-binding\s*:|behavior\s*:|data\s*:\s*text\/html/i;
const BLOCKED_STYLE_DECL_RE =
  /url\s*\(|expression\s*\(|(?:^|[^a-z-])behavior\s*:|-moz-binding\s*:|@import|@font-face|@charset|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html/i;
const SAFE_INLINE_URL_RE = /^url\(\s*['"]?#[A-Za-z_][A-Za-z0-9_-]*['"]?\s*\)$/i;

function decodeCssEscapes(input: string): string {
  return input.replace(
    /\\([0-9a-fA-F]{1,6})\s?|\\([^\n\r\f])/g,
    (_, hex: string | undefined, ch: string | undefined) => {
      if (hex) {
        const code = parseInt(hex, 16);
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return '';
      }
      return ch ?? '';
    }
  );
}

export function hasUnsafeInlineStyle(rawStyle: string): boolean {
  const withoutComments = rawStyle.replace(/\/\*[\s\S]*?\*\//g, '');
  const decoded = decodeCssEscapes(withoutComments);
  if (DANGEROUS_CSS_RE.test(withoutComments) || DANGEROUS_CSS_RE.test(decoded)) {
    return true;
  }
  const urlMatches = decoded.match(/url\s*\([^)]*\)/gi);
  if (urlMatches) {
    for (const match of urlMatches) {
      if (!SAFE_INLINE_URL_RE.test(match.trim())) {
        return true;
      }
    }
  }
  if (/url\s*\(/i.test(decoded) && !urlMatches) {
    return true;
  }
  return false;
}

function splitCssTopLevel(input: string, delimiter: ';' | ','): string[] {
  const parts: string[] = [];
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;
  let bracketDepth = 0;
  let start = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      parenDepth++;
    } else if (ch === ')' && parenDepth > 0) {
      parenDepth--;
    } else if (ch === '[') {
      bracketDepth++;
    } else if (ch === ']' && bracketDepth > 0) {
      bracketDepth--;
    } else if (ch === delimiter && parenDepth === 0 && bracketDepth === 0) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }

  parts.push(input.slice(start));
  return parts;
}

function sanitizeCssDeclarations(rawBody: string): string {
  const safe: string[] = [];
  for (const rawDecl of splitCssTopLevel(rawBody, ';')) {
    const decl = rawDecl.trim();
    if (!decl) continue;
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    if (/[{}<>]/.test(decl)) continue;

    const decoded = decodeCssEscapes(decl);
    const propName = decodeCssEscapes(decl.slice(0, colonIdx)).trim().toLowerCase();
    if (!propName || !/^-?[a-z_][a-z0-9_-]*$/.test(propName)) continue;
    if (propName === 'behavior' || propName === '-moz-binding') continue;
    if (BLOCKED_STYLE_DECL_RE.test(decl) || BLOCKED_STYLE_DECL_RE.test(decoded)) continue;

    safe.push(decl);
  }
  return safe.join('; ');
}

function scopeCssSelector(rawSelector: string, safeScopeId: string): string | null {
  const selector = rawSelector.trim();
  if (!selector) return null;
  if (/[{};@<]/.test(selector)) return null;

  const decoded = decodeCssEscapes(selector).trim();
  if (/[{};@<]/.test(decoded)) return null;

  const prefix = `#${safeScopeId}`;
  const alreadyScopedRe = new RegExp(`^#${safeScopeId}(?=$|[\\s.:\\[>+~])`);
  if (alreadyScopedRe.test(selector)) {
    return selector;
  }

  if (/^:root$/i.test(selector)) {
    return prefix;
  }
  if (/^svg(?=$|[.:\[\s>+~])/i.test(selector)) {
    return `${prefix}${selector.slice(3)}`;
  }

  return `${prefix} ${selector}`;
}

function sanitizeKeyframesBody(rawBody: string): string {
  const stops: string[] = [];
  let quote: '"' | "'" | null = null;
  let braceDepth = 0;
  let preludeStart = 0;
  let blockStart = 0;
  let currentPrelude = '';

  for (let i = 0; i < rawBody.length; i++) {
    const ch = rawBody[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      if (braceDepth === 0) {
        currentPrelude = rawBody.slice(preludeStart, i).trim();
        blockStart = i + 1;
      }
      braceDepth++;
    } else if (ch === '}' && braceDepth > 0) {
      braceDepth--;
      if (braceDepth === 0) {
        const stopBody = rawBody.slice(blockStart, i);
        const safeStops = currentPrelude
          .split(',')
          .map((s) => s.trim())
          .filter((s) => /^(?:from|to|\d{1,3}(?:\.\d+)?%)$/i.test(s));
        const safeDecls = sanitizeCssDeclarations(stopBody);
        if (safeStops.length > 0 && safeDecls) {
          stops.push(`${safeStops.join(', ')}{${safeDecls}}`);
        }
        preludeStart = i + 1;
      }
    }
  }

  return stops.join(' ');
}

export function sanitizeAndScopeCss(rawCss: string, safeScopeId: string): string {
  const withoutComments = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const output: string[] = [];

  let quote: '"' | "'" | null = null;
  let braceDepth = 0;
  let statementStart = 0;
  let blockStart = 0;
  let currentPrelude = '';

  for (let i = 0; i < withoutComments.length; i++) {
    const ch = withoutComments[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (braceDepth === 0 && ch === ';') {
      statementStart = i + 1;
      continue;
    }

    if (ch === '{') {
      if (braceDepth === 0) {
        currentPrelude = withoutComments.slice(statementStart, i).trim();
        blockStart = i + 1;
      }
      braceDepth++;
      continue;
    }

    if (ch === '}' && braceDepth > 0) {
      braceDepth--;
      if (braceDepth === 0) {
        const body = withoutComments.slice(blockStart, i);
        statementStart = i + 1;

        const prelude = currentPrelude.trim();
        if (!prelude) continue;

        const decodedPrelude = decodeCssEscapes(prelude).trim();
        if (decodedPrelude.startsWith('@')) {
          const atName = decodedPrelude.slice(1).match(/^[a-zA-Z-]+/)?.[0]?.toLowerCase() ?? '';
          if (atName === 'media' || atName === 'supports') {
            if (BLOCKED_STYLE_DECL_RE.test(decodedPrelude) || /[<>]/.test(decodedPrelude)) {
              continue;
            }
            const inner = sanitizeAndScopeCss(body, safeScopeId);
            if (inner) {
              output.push(`${prelude}{${inner}}`);
            }
          } else if (atName === 'keyframes' || atName === '-webkit-keyframes') {
            if (!/^@(?:-webkit-)?keyframes\s+[A-Za-z_][A-Za-z0-9_-]*$/i.test(decodedPrelude)) {
              continue;
            }
            const inner = sanitizeKeyframesBody(body);
            if (inner) {
              output.push(`${decodedPrelude}{${inner}}`);
            }
          }
          continue;
        }

        const safeDecls = sanitizeCssDeclarations(body);
        if (!safeDecls) continue;

        const scopedSelectors = splitCssTopLevel(prelude, ',')
          .map((sel) => scopeCssSelector(sel, safeScopeId))
          .filter((sel): sel is string => Boolean(sel));

        if (scopedSelectors.length > 0) {
          output.push(`${scopedSelectors.join(', ')}{${safeDecls}}`);
        }
      }
    }
  }

  return output.join('\n');
}
