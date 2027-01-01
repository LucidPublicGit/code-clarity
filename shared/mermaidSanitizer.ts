import { sanitizeImageSrc } from './jsonUtils';
import { hasUnsafeInlineStyle, sanitizeAndScopeCss } from './mermaidCssSanitizer';

export { sanitizeImageSrc };

interface SvgAttrLike {
  name: string;
  localName: string;
  value: string;
  namespaceURI: string | null;
}

interface SvgElementLike {
  localName: string;
  textContent: string | null;
  attributes: ArrayLike<SvgAttrLike>;
  children: ArrayLike<SvgElementLike>;
  firstChild: unknown;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  removeAttributeNS(namespace: string | null, localName: string): void;
  remove(): void;
  insertBefore<T>(node: T, child: unknown): T;
}

interface SvgDocumentLike {
  documentElement: SvgElementLike | null;
  querySelector(selector: string): unknown;
  createElementNS(namespace: string, qualifiedName: string): SvgElementLike;
}

interface DomGlobalsLike {
  DOMParser?: new () => { parseFromString(str: string, type: string): SvgDocumentLike };
  XMLSerializer?: new () => { serializeToString(root: SvgElementLike): string };
}

const BLOCKED_SVG_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'applet',
  'frame',
  'frameset',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'optgroup',
  'audio',
  'video',
  'source',
  'track',
  'canvas',
  'portal',
  'template',
  'noscript',
  'handler',
  'listener',
  'animate',
  'set',
  'animatemotion',
  'animatetransform',
]);

const SAFE_FOREIGN_OBJECT_TAGS = new Set([
  'div',
  'span',
  'p',
  'br',
  'code',
  'pre',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'small',
  'sub',
  'sup',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'hr',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'label',
  'center',
  'a',
  'img',
]);

const URL_ATTR_NAMES = new Set(['href', 'xlink:href', 'src', 'action', 'formaction', 'poster', 'data']);
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const SAFE_SCOPE_ID_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const SAFE_LOCAL_FRAGMENT_RE = /^#[^\s#/?\\]+$/;

function resolveSafeScopeId(scopeId: string | undefined, root: SvgElementLike): string | null {
  const fromRoot = root.getAttribute('id')?.trim() ?? '';
  if (fromRoot && SAFE_SCOPE_ID_RE.test(fromRoot)) return fromRoot;
  const fromArg = scopeId?.trim() ?? '';
  if (fromArg && SAFE_SCOPE_ID_RE.test(fromArg)) return fromArg;
  return null;
}

function removeAttr(el: SvgElementLike, attr: SvgAttrLike): void {
  if (attr.namespaceURI) {
    el.removeAttributeNS(attr.namespaceURI, attr.localName);
  }
  el.removeAttribute(attr.name);
}

function isSafeLocalFragment(rawValue: string): boolean {
  if (CONTROL_CHAR_RE.test(rawValue)) return false;
  return SAFE_LOCAL_FRAGMENT_RE.test(rawValue.trim());
}

/**
 * Validates `<image>`, `<feImage>`, and SVG-embedded `<img>` URIs.
 * Permits only safe inline raster base64 data URIs or safe local/relative paths,
 * blocking external http(s) URLs, `javascript:`, `data:image/svg+xml`, and traversal.
 */
function isSafeEmbeddedSvgImageUri(rawValue: string): boolean {
  const safe = sanitizeImageSrc(rawValue);
  if (!safe) return false;
  if (/^https?:\/\//i.test(safe)) {
    return false;
  }
  return true;
}

type AnchorHrefKind = 'safe-external' | 'safe-local' | 'unsafe';

function classifyAnchorHref(rawValue: string): AnchorHrefKind {
  if (CONTROL_CHAR_RE.test(rawValue)) return 'unsafe';
  const trimmed = rawValue.trim();
  if (!trimmed) return 'unsafe';

  const normalized = trimmed.replace(/\s+/g, '').toLowerCase();
  if (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:')
  ) {
    return 'unsafe';
  }

  if (trimmed.startsWith('#')) {
    return SAFE_LOCAL_FRAGMENT_RE.test(trimmed) ? 'safe-local' : 'unsafe';
  }

  if (/^mailto:/i.test(trimmed)) {
    return trimmed.length > 7 && !/\s/.test(trimmed) ? 'safe-local' : 'unsafe';
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return 'safe-external';
      }
    } catch {
      return 'unsafe';
    }
  }

  return 'unsafe';
}

function isUnsafeGenericUri(rawValue: string): boolean {
  if (CONTROL_CHAR_RE.test(rawValue)) return true;
  const normalized = rawValue.replace(/[\u0000-\u001f\u007f\s]+/g, '').toLowerCase();
  if (!normalized) return false;
  if (normalized.startsWith('#')) return !isSafeLocalFragment(rawValue);
  if (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:text/html') ||
    normalized.startsWith('data:image/svg+xml')
  ) {
    return true;
  }
  if (normalized.startsWith('data:')) {
    return sanitizeImageSrc(rawValue) === null;
  }
  return false;
}

export function sanitizeMermaidSvg(
  rawSvg: string,
  scopeId?: string,
  accessibleTitle?: string
): string {
  const domGlobals = globalThis as unknown as DomGlobalsLike;
  if (!rawSvg || typeof domGlobals.DOMParser === 'undefined' || typeof domGlobals.XMLSerializer === 'undefined') {
    return '';
  }
  try {
    const parser = new domGlobals.DOMParser();
    const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return '';
    const root = doc.documentElement;
    if (!root || root.localName.toLowerCase() !== 'svg') return '';

    const safeScopeId = resolveSafeScopeId(scopeId, root);
    if (safeScopeId && root.getAttribute('id') !== safeScopeId) {
      root.setAttribute('id', safeScopeId);
    }

    const sanitizeElement = (el: SvgElementLike, insideForeignObject: boolean) => {
      const tag = el.localName.toLowerCase();
      if (BLOCKED_SVG_TAGS.has(tag)) {
        el.remove();
        return;
      }
      if (insideForeignObject && !SAFE_FOREIGN_OBJECT_TAGS.has(tag)) {
        el.remove();
        return;
      }

      if (tag === 'style') {
        if (!safeScopeId || !el.textContent?.trim()) {
          el.remove();
          return;
        }
        const scopedCss = sanitizeAndScopeCss(el.textContent, safeScopeId);
        if (!scopedCss) {
          el.remove();
          return;
        }
        el.textContent = scopedCss;
      }

      let anchorIsExternal = false;

      for (const attr of Array.from(el.attributes)) {
        const attrName = attr.name.toLowerCase();
        const attrLocal = attr.localName.toLowerCase();
        if (attrName.startsWith('on') || attrLocal.startsWith('on')) {
          removeAttr(el, attr);
          continue;
        }
        if (attrName === 'style' && hasUnsafeInlineStyle(attr.value)) {
          removeAttr(el, attr);
          continue;
        }

        const isHrefAttr =
          attrName === 'href' || attrName === 'xlink:href' || attrLocal === 'href';

        if (URL_ATTR_NAMES.has(attrName) || URL_ATTR_NAMES.has(attrLocal)) {
          if (tag === 'use' && isHrefAttr) {
            if (!isSafeLocalFragment(attr.value)) {
              removeAttr(el, attr);
            }
          } else if (
            (tag === 'image' || tag === 'feimage') &&
            (isHrefAttr || attrLocal === 'src')
          ) {
            if (!isSafeEmbeddedSvgImageUri(attr.value)) {
              removeAttr(el, attr);
            }
          } else if (tag === 'img' && attrLocal === 'src') {
            if (!isSafeEmbeddedSvgImageUri(attr.value)) {
              removeAttr(el, attr);
            }
          } else if (tag === 'a' && isHrefAttr) {
            const hrefKind = classifyAnchorHref(attr.value);
            if (hrefKind === 'unsafe') {
              removeAttr(el, attr);
            } else if (hrefKind === 'safe-external') {
              anchorIsExternal = true;
            }
          } else if (isUnsafeGenericUri(attr.value)) {
            removeAttr(el, attr);
          }
        }
      }

      if (tag === 'a') {
        el.setAttribute('rel', 'noopener noreferrer');
        if (anchorIsExternal) {
          el.setAttribute('target', '_blank');
        } else {
          el.removeAttribute('target');
        }
      }

      const nextInsideForeign = insideForeignObject || tag === 'foreignobject';
      for (const child of Array.from(el.children)) {
        sanitizeElement(child, nextInsideForeign);
      }
    };

    sanitizeElement(root, false);

    if (accessibleTitle !== undefined) {
      const cleanTitle = accessibleTitle.trim() || 'Mermaid diagram';
      root.setAttribute('role', 'img');
      root.setAttribute('aria-label', cleanTitle);
      const existingTitle = Array.from(root.children).find(
        (child) => child.localName.toLowerCase() === 'title'
      );
      if (existingTitle) {
        existingTitle.textContent = cleanTitle;
      } else {
        const titleEl = doc.createElementNS('http://www.w3.org/2000/svg', 'title');
        titleEl.textContent = cleanTitle;
        root.insertBefore(titleEl, root.firstChild);
      }
    }

    return new domGlobals.XMLSerializer().serializeToString(root);
  } catch {
    return '';
  }
}
