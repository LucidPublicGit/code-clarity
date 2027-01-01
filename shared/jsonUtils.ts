/**
 * Pure JSON extraction, HTML/script escaping, and image URL sanitization utilities.
 * Zero Node-only dependencies so both browser and server/CLI code can share them.
 */

const FENCED_BLOCK_RE = /```(?:json|jsonc)?[ \t]*\r?\n?([\s\S]*?)```/gi;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const SAFE_DATA_IMAGE_RE =
  /^data:image\/(png|jpeg|jpg|gif|webp|avif);base64,[A-Za-z0-9+/]+={0,2}$/i;
const SCHEME_PREFIX_RE = /^[^/?#]*:/;

/**
 * Scans `text` for the first balanced JSON object `{ ... }` or array `[ ... ]`
 * that parses cleanly with `JSON.parse`, properly skipping double-quoted strings
 * and backslash escapes.
 */
function findFirstBalancedJson(text: string): unknown | null {
  for (let start = 0; start < text.length; start++) {
    const opener = text[start];
    if (opener !== '{' && opener !== '[') continue;

    const stack: Array<'}' | ']'> = [opener === '{' ? '}' : ']'];
    let inString = false;
    let escaped = false;

    for (let i = start + 1; i < text.length; i++) {
      const ch = text[i];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        stack.push('}');
      } else if (ch === '[') {
        stack.push(']');
      } else if (ch === '}' || ch === ']') {
        if (stack.length === 0 || stack[stack.length - 1] !== ch) {
          // Mismatched closer; abandon this start position and continue scanning.
          break;
        }
        stack.pop();
        if (stack.length === 0) {
          const candidate = text.slice(start, i + 1);
          try {
            return JSON.parse(candidate) as unknown;
          } catch {
            // Balanced delimiters were not valid JSON (e.g. prose `{not json}`); keep scanning.
            break;
          }
        }
      }
    }
  }

  return null;
}

/**
 * Extracts and parses JSON from raw LLM or text output:
 * 1. Tries `JSON.parse(trimmed)` directly.
 * 2. Checks fenced code blocks (```json ... ``` or ``` ... ```).
 * 3. Scans for the first balanced `{ ... }` or `[ ... ]` respecting string escapes.
 * Returns `null` if no valid JSON can be parsed.
 */
export function tryExtractJson(raw: string): unknown | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    // Fall through to fenced / balanced extraction
  }

  FENCED_BLOCK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = FENCED_BLOCK_RE.exec(trimmed)) !== null) {
    const inner = match[1].trim();
    if (!inner) continue;
    try {
      return JSON.parse(inner) as unknown;
    } catch {
      const nested = findFirstBalancedJson(inner);
      if (nested !== null) return nested;
    }
  }

  return findFirstBalancedJson(trimmed);
}

/**
 * Sanitizes an image `src` URL for safe rendering in `<img>` tags:
 * - Allows `https://` and `http://` URLs.
 * - Allows safe relative paths (`/foo`, `./foo`, `assets/...`) without `..` traversal,
 *   backslashes, or protocol-relative `//`.
 * - Allows base64 raster data URLs (`data:image/(png|jpeg|jpg|gif|webp|avif);base64,...`).
 * - Rejects `javascript:`, `vbscript:`, `data:text/html`, `data:image/svg+xml`,
 *   control characters, and malformed URLs.
 */
export function sanitizeImageSrc(src: string | undefined): string | null {
  if (typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (CONTROL_CHAR_RE.test(trimmed)) return null;

  // Data URLs: strictly allow raster image base64 payloads only (no SVG/HTML)
  if (/^data:/i.test(trimmed)) {
    return SAFE_DATA_IMAGE_RE.test(trimmed) ? trimmed : null;
  }

  // HTTP(S) URLs
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      return trimmed;
    } catch {
      return null;
    }
  }

  // Reject protocol-relative URLs and backslashes (browsers normalize \ to /)
  if (trimmed.startsWith('//') || trimmed.includes('\\')) {
    return null;
  }

  // Reject any other explicit URL scheme (javascript:, vbscript:, file:, blob:, etc.)
  if (SCHEME_PREFIX_RE.test(trimmed)) {
    return null;
  }

  // Safe relative path check (no .. traversal, including percent-encoded %2e%2e)
  const pathPart = trimmed.split(/[?#]/, 1)[0];
  if (!pathPart) return null;

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathPart);
  } catch {
    return null;
  }

  if (
    CONTROL_CHAR_RE.test(decodedPath) ||
    decodedPath.startsWith('//') ||
    decodedPath.includes('\\')
  ) {
    return null;
  }

  const rawSegments = pathPart.split('/');
  const decodedSegments = decodedPath.split('/');
  if (rawSegments.includes('..') || decodedSegments.includes('..')) {
    return null;
  }

  return trimmed;
}

/**
 * Serializes a value as JSON safe for embedding inside an HTML `<script>` tag.
 * Escapes `<`, `>`, `&`, U+2028, and U+2029 (which also neutralizes `</script` and `<!--`).
 */
export function escapeScriptJson(value: unknown): string {
  const json = JSON.stringify(value) ?? 'null';
  return json
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Escapes HTML special characters (`&`, `<`, `>`, `"`, `'`) for safe text/attribute insertion.
 */
export function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
