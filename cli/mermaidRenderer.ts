/**
 * Zero-browser headless dual-theme Mermaid SVG pre-renderer for CLI exports.
 *
 * Uses an isolated `happy-dom` Window with SVG geometry measurement polyfills
 * so Mermaid diagrams can be rendered into sanitized dark & light SVGs in pure
 * Node.js without launching a browser.
 */

import { sanitizeMermaidSvg } from '../shared/mermaidSanitizer';
import { getMermaidThemeVariables, type DiagramTheme } from '../shared/mermaidTheme';

export interface HeadlessMermaidRenderResult {
  svgs: Record<string, string>;
  renderedCount: number;
  failedCount: number;
  mode: 'headless' | 'unavailable';
}

export interface HeadlessMermaidRenderOptions {
  /** Optional map of chart source (raw or trimmed) to descriptive accessible title. */
  titlesByChart?: ReadonlyMap<string, string> | Record<string, string>;
  /** Fallback accessible title when no per-chart title is provided (default: `'Architecture diagram'`). */
  defaultTitle?: string;
}

interface SvgBBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SvgDomRect extends SvgBBox {
  top: number;
  left: number;
  right: number;
  bottom: number;
  toJSON(): SvgBBox & { top: number; left: number; right: number; bottom: number };
}

interface SvgNodeLike {
  nodeType?: number;
  nodeValue?: string | null;
  localName?: string;
  tagName?: string;
  textContent?: string | null;
  childNodes?: ArrayLike<SvgNodeLike>;
  children?: ArrayLike<SvgNodeLike>;
  parentElement?: SvgNodeLike | null;
  getAttribute?(name: string): string | null;
  setAttribute?(name: string, value: string): void;
  removeAttribute?(name: string): void;
}

interface HappyWindowLike extends Record<string, unknown> {
  document: {
    documentElement: SvgNodeLike | null;
    body: { innerHTML: string } | null;
    createElement?(tag: string): SvgNodeLike;
    createElementNS?(ns: string, tag: string): SvgNodeLike;
  };
  DOMParser: new () => {
    parseFromString(
      str: string,
      mime: string
    ): {
      documentElement: SvgNodeLike | null;
      querySelector(sel: string): unknown;
    };
  };
  XMLSerializer: new () => {
    serializeToString(node: SvgNodeLike): string;
  };
  close?: () => Promise<void> | void;
  happyDOM?: {
    close?: () => Promise<void> | void;
    abort?: () => Promise<void> | void;
  };
}

interface MermaidApiLike {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string): Promise<{ svg: string }>;
}

const SKIP_GEOM_TAGS = new Set([
  'style',
  'defs',
  'title',
  'desc',
  'script',
  'marker',
  'clippath',
  'mask',
  'pattern',
  'lineargradient',
  'radialgradient',
  'filter',
  'metadata',
]);

const DEFAULT_FALLBACK_BBOX: SvgBBox = { x: 0, y: 0, width: 120, height: 32 };
const MAX_SANE_VIEWBOX_DIM = 8000;
const MAX_SANE_VIEWBOX_OFFSET = 20000;
const MAX_GEOM_DEPTH = 40;

const WINDOW_GLOBAL_KEYS = [
  'window',
  'document',
  'self',
  'navigator',
  'HTMLElement',
  'Element',
  'Node',
  'NodeList',
  'HTMLCollection',
  'CharacterData',
  'SVGElement',
  'SVGGraphicsElement',
  'SVGTextElement',
  'SVGSVGElement',
  'SVGGElement',
  'SVGPathElement',
  'SVGRectElement',
  'SVGPolygonElement',
  'SVGPolylineElement',
  'SVGLineElement',
  'SVGCircleElement',
  'SVGEllipseElement',
  'SVGTSpanElement',
  'DOMParser',
  'XMLSerializer',
  'DocumentFragment',
  'Text',
  'Comment',
  'NodeFilter',
  'MutationObserver',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'DOMMatrix',
  'DOMRect',
  'CSS',
  'CSSStyleSheet',
  'CSSStyleDeclaration',
  'StyleSheet',
  'DOMImplementation',
] as const;

const SVG_PROTOTYPE_NAMES = [
  'SVGElement',
  'SVGGraphicsElement',
  'SVGTextElement',
  'SVGTSpanElement',
  'SVGSVGElement',
  'SVGGElement',
  'SVGPathElement',
  'SVGRectElement',
  'SVGPolygonElement',
  'SVGPolylineElement',
  'SVGLineElement',
  'SVGCircleElement',
  'SVGEllipseElement',
] as const;

function getTagName(el: SvgNodeLike): string {
  return (el.localName || el.tagName || '').toLowerCase();
}

function getAttr(el: SvgNodeLike, name: string): string | null {
  return typeof el.getAttribute === 'function' ? el.getAttribute(name) : null;
}

function parseNumber(raw: string | null | undefined, fallback = 0): number {
  if (!raw) return fallback;
  const match = raw.trim().match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
  if (!match) return fallback;
  const val = Number(match[0]);
  return Number.isFinite(val) ? val : fallback;
}

function parseFontSize(el: SvgNodeLike): number {
  let cursor: SvgNodeLike | null | undefined = el;
  for (let depth = 0; cursor && depth < 5; depth++) {
    const attrSize = getAttr(cursor, 'font-size');
    if (attrSize) {
      const parsed = parseNumber(attrSize, NaN);
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.min(72, Math.max(8, parsed));
      }
    }
    const style = getAttr(cursor, 'style');
    if (style) {
      const m = style.match(/font-size\s*:\s*([\d.]+)\s*(px|pt|em|rem)?/i);
      if (m) {
        const raw = Number(m[1]);
        if (Number.isFinite(raw) && raw > 0) {
          const unit = (m[2] || 'px').toLowerCase();
          const px = unit === 'em' || unit === 'rem' ? raw * 14 : unit === 'pt' ? raw * 1.333 : raw;
          return Math.min(72, Math.max(8, px));
        }
      }
    }
    cursor = cursor.parentElement;
  }
  return 14;
}

function collectDirectVisibleText(el: SvgNodeLike): string {
  const parts: string[] = [];
  const childNodes = el.childNodes;
  if (!childNodes) return '';
  for (let i = 0; i < childNodes.length; i++) {
    const child = childNodes[i];
    if (!child) continue;
    if (child.nodeType === 3) {
      if (typeof child.nodeValue === 'string') {
        parts.push(child.nodeValue);
      }
    } else if (child.nodeType === 1) {
      const tag = getTagName(child);
      if (!SKIP_GEOM_TAGS.has(tag)) {
        parts.push(collectDirectVisibleText(child));
      }
    }
  }
  return parts.join('');
}

function extractVisibleTextLines(el: SvgNodeLike): string[] {
  const tag = getTagName(el);
  if (SKIP_GEOM_TAGS.has(tag)) return [];

  const childNodes = el.childNodes;
  if (!childNodes || childNodes.length === 0) {
    return [];
  }

  let hasTspanChild = false;
  for (let i = 0; i < childNodes.length; i++) {
    const child = childNodes[i];
    if (child?.nodeType === 1 && getTagName(child) === 'tspan') {
      hasTspanChild = true;
      break;
    }
  }

  if (!hasTspanChild) {
    const text = collectDirectVisibleText(el);
    if (!text.trim()) return [];
    return text.split(/\r?\n/);
  }

  const lines: string[] = [];
  let currentLine = '';

  for (let i = 0; i < childNodes.length; i++) {
    const child = childNodes[i];
    if (!child) continue;
    if (child.nodeType === 3) {
      const val = child.nodeValue ?? '';
      if (val.includes('\n')) {
        const segs = val.split(/\r?\n/);
        currentLine += segs[0];
        for (let s = 1; s < segs.length; s++) {
          lines.push(currentLine);
          currentLine = segs[s];
        }
      } else {
        currentLine += val;
      }
    } else if (child.nodeType === 1) {
      const childTag = getTagName(child);
      if (SKIP_GEOM_TAGS.has(childTag)) continue;
      const childText = collectDirectVisibleText(child);
      if (childTag === 'tspan') {
        const dy = getAttr(child, 'dy');
        const y = getAttr(child, 'y');
        const x = getAttr(child, 'x');
        const startsNewLine =
          currentLine.trim().length > 0 &&
          ((dy !== null && parseNumber(dy, 0) !== 0) || y !== null || x !== null);
        if (startsNewLine) {
          lines.push(currentLine);
          currentLine = '';
        }
      }
      if (childText.includes('\n')) {
        const segs = childText.split(/\r?\n/);
        currentLine += segs[0];
        for (let s = 1; s < segs.length; s++) {
          lines.push(currentLine);
          currentLine = segs[s];
        }
      } else {
        currentLine += childText;
      }
    }
  }

  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  return lines.filter((line) => line.trim().length > 0);
}

function measureTextBBox(el: SvgNodeLike): SvgBBox | null {
  const lines = extractVisibleTextLines(el);
  if (lines.length === 0) return null;

  const fontSize = parseFontSize(el);
  const maxLineChars = Math.max(...lines.map((line) => line.replace(/\s+/g, ' ').trim().length));
  if (maxLineChars <= 0) return null;

  const width = maxLineChars * fontSize * 0.62;
  const height = lines.length * fontSize * 1.35;

  const rawX = parseNumber(getAttr(el, 'x'), 0);
  const rawY = parseNumber(getAttr(el, 'y'), 0);
  const anchor = (getAttr(el, 'text-anchor') || '').trim().toLowerCase();

  let x = rawX;
  if (anchor === 'middle') {
    x = rawX - width / 2;
  } else if (anchor === 'end') {
    x = rawX - width;
  }
  const y = rawY - fontSize * 0.85;

  return { x, y, width, height };
}

function parsePointsBBox(pointsRaw: string | null): SvgBBox | null {
  if (!pointsRaw) return null;
  const nums = pointsRaw.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
  if (!nums || nums.length < 2) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]);
    const y = Number(nums[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function parsePathBBox(d: string | null): SvgBBox | null {
  if (!d) return null;
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
  if (!tokens || tokens.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includePoint = (px: number, py: number) => {
    if (!Number.isFinite(px) || !Number.isFinite(py)) return;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  };

  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  let idx = 0;

  const readNum = (): number | null => {
    if (idx >= tokens.length) return null;
    const tok = tokens[idx];
    if (/^[A-Za-z]$/.test(tok)) return null;
    idx++;
    const n = Number(tok);
    return Number.isFinite(n) ? n : null;
  };

  while (idx < tokens.length) {
    const tok = tokens[idx];
    if (/^[A-Za-z]$/.test(tok)) {
      cmd = tok;
      idx++;
      if (cmd === 'Z' || cmd === 'z') {
        cx = sx;
        cy = sy;
        continue;
      }
    } else if (!cmd) {
      idx++;
      continue;
    }

    const isRel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'M' || upper === 'L' || upper === 'T') {
      const x = readNum();
      const y = readNum();
      if (x === null || y === null) break;
      cx = isRel ? cx + x : x;
      cy = isRel ? cy + y : y;
      includePoint(cx, cy);
      if (upper === 'M') {
        sx = cx;
        sy = cy;
        cmd = isRel ? 'l' : 'L';
      }
    } else if (upper === 'H') {
      const x = readNum();
      if (x === null) break;
      cx = isRel ? cx + x : x;
      includePoint(cx, cy);
    } else if (upper === 'V') {
      const y = readNum();
      if (y === null) break;
      cy = isRel ? cy + y : y;
      includePoint(cx, cy);
    } else if (upper === 'C') {
      const x1 = readNum();
      const y1 = readNum();
      const x2 = readNum();
      const y2 = readNum();
      const x = readNum();
      const y = readNum();
      if (x1 === null || y1 === null || x2 === null || y2 === null || x === null || y === null) {
        break;
      }
      includePoint(isRel ? cx + x1 : x1, isRel ? cy + y1 : y1);
      includePoint(isRel ? cx + x2 : x2, isRel ? cy + y2 : y2);
      cx = isRel ? cx + x : x;
      cy = isRel ? cy + y : y;
      includePoint(cx, cy);
    } else if (upper === 'S' || upper === 'Q') {
      const x1 = readNum();
      const y1 = readNum();
      const x = readNum();
      const y = readNum();
      if (x1 === null || y1 === null || x === null || y === null) break;
      includePoint(isRel ? cx + x1 : x1, isRel ? cy + y1 : y1);
      cx = isRel ? cx + x : x;
      cy = isRel ? cy + y : y;
      includePoint(cx, cy);
    } else if (upper === 'A') {
      const rx = readNum();
      const ry = readNum();
      const rot = readNum();
      const largeArc = readNum();
      const sweep = readNum();
      const x = readNum();
      const y = readNum();
      if (
        rx === null ||
        ry === null ||
        rot === null ||
        largeArc === null ||
        sweep === null ||
        x === null ||
        y === null
      ) {
        break;
      }
      includePoint(cx, cy);
      cx = isRel ? cx + x : x;
      cy = isRel ? cy + y : y;
      includePoint(cx, cy);
    } else {
      idx++;
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function parseTransformOps(
  transform: string | null
): Array<{ a: number; b: number; c: number; d: number; e: number; f: number }> {
  if (!transform) return [];
  const ops: Array<{ a: number; b: number; c: number; d: number; e: number; f: number }> = [];
  const re = /(translate|scale|matrix)\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;

  while ((match = re.exec(transform)) !== null) {
    const fn = match[1].toLowerCase();
    const args = (match[2].match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? [])
      .map(Number)
      .filter(Number.isFinite);
    if (fn === 'translate' && args.length >= 1) {
      ops.push({ a: 1, b: 0, c: 0, d: 1, e: args[0], f: args[1] ?? 0 });
    } else if (fn === 'scale' && args.length >= 1) {
      const sx = args[0];
      const sy = args[1] ?? sx;
      ops.push({ a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 });
    } else if (fn === 'matrix' && args.length >= 6) {
      ops.push({ a: args[0], b: args[1], c: args[2], d: args[3], e: args[4], f: args[5] });
    }
  }
  return ops;
}

function applyTransformToBBox(box: SvgBBox, transform: string | null): SvgBBox {
  const ops = parseTransformOps(transform);
  if (ops.length === 0) return box;

  const corners: Array<[number, number]> = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height],
  ];

  // Apply SVG transform list right-to-left
  for (let o = ops.length - 1; o >= 0; o--) {
    const m = ops[o];
    for (let c = 0; c < corners.length; c++) {
      const [px, py] = corners[c];
      corners[c] = [m.a * px + m.c * py + m.e, m.b * px + m.d * py + m.f];
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of corners) {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return box;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function computeElementBBoxOrNull(el: SvgNodeLike, depth = 0): SvgBBox | null {
  if (depth > MAX_GEOM_DEPTH) return null;
  const tag = getTagName(el);
  if (!tag || SKIP_GEOM_TAGS.has(tag)) return null;

  switch (tag) {
    case 'text':
    case 'tspan':
      return measureTextBBox(el);

    case 'rect':
    case 'image':
    case 'foreignobject': {
      const width = Math.max(0, parseNumber(getAttr(el, 'width'), 0));
      const height = Math.max(0, parseNumber(getAttr(el, 'height'), 0));
      if (width === 0 && height === 0) return null;
      return {
        x: parseNumber(getAttr(el, 'x'), 0),
        y: parseNumber(getAttr(el, 'y'), 0),
        width,
        height,
      };
    }

    case 'circle': {
      const r = Math.max(0, parseNumber(getAttr(el, 'r'), 0));
      if (r === 0) return null;
      const cx = parseNumber(getAttr(el, 'cx'), 0);
      const cy = parseNumber(getAttr(el, 'cy'), 0);
      return { x: cx - r, y: cy - r, width: r * 2, height: r * 2 };
    }

    case 'ellipse': {
      const rx = Math.max(0, parseNumber(getAttr(el, 'rx'), 0));
      const ry = Math.max(0, parseNumber(getAttr(el, 'ry'), 0));
      if (rx === 0 && ry === 0) return null;
      const cx = parseNumber(getAttr(el, 'cx'), 0);
      const cy = parseNumber(getAttr(el, 'cy'), 0);
      return { x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2 };
    }

    case 'line': {
      const x1 = parseNumber(getAttr(el, 'x1'), 0);
      const y1 = parseNumber(getAttr(el, 'y1'), 0);
      const x2 = parseNumber(getAttr(el, 'x2'), 0);
      const y2 = parseNumber(getAttr(el, 'y2'), 0);
      if (x1 === x2 && y1 === y2 && getAttr(el, 'x1') === null && getAttr(el, 'x2') === null) {
        return null;
      }
      return {
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        width: Math.abs(x2 - x1),
        height: Math.abs(y2 - y1),
      };
    }

    case 'polygon':
    case 'polyline':
      return parsePointsBBox(getAttr(el, 'points'));

    case 'path':
      return parsePathBBox(getAttr(el, 'd'));

    default: {
      const children = el.children;
      if (!children || children.length === 0) return null;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (!child) continue;
        const childTag = getTagName(child);
        if (SKIP_GEOM_TAGS.has(childTag)) continue;

        const childBox = computeElementBBoxOrNull(child, depth + 1);
        if (!childBox) continue;

        const transformed = applyTransformToBBox(childBox, getAttr(child, 'transform'));
        if (transformed.x < minX) minX = transformed.x;
        if (transformed.y < minY) minY = transformed.y;
        if (transformed.x + transformed.width > maxX) maxX = transformed.x + transformed.width;
        if (transformed.y + transformed.height > maxY) maxY = transformed.y + transformed.height;
      }

      if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    }
  }
}

function makeDomRect(box: SvgBBox): SvgDomRect {
  const rect: SvgDomRect = {
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    top: box.y,
    left: box.x,
    right: box.x + box.width,
    bottom: box.y + box.height,
    toJSON() {
      return {
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        top: box.y,
        left: box.x,
        right: box.x + box.width,
        bottom: box.y + box.height,
      };
    },
  };
  return rect;
}

function installSvgGeometryPolyfills(win: HappyWindowLike): void {
  const getBBoxImpl = function (this: SvgNodeLike): SvgBBox {
    const measured = computeElementBBoxOrNull(this, 0);
    if (measured) return measured;
    const tag = getTagName(this);
    if (tag === 'text' || tag === 'tspan') {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    return { ...DEFAULT_FALLBACK_BBOX };
  };

  const getComputedTextLengthImpl = function (this: SvgNodeLike): number {
    const tag = getTagName(this);
    if (SKIP_GEOM_TAGS.has(tag)) return 0;
    const lines = extractVisibleTextLines(this);
    if (lines.length === 0) return 0;
    const fontSize = parseFontSize(this);
    const totalChars = lines.reduce((sum, l) => sum + l.replace(/\s+/g, ' ').trim().length, 0);
    return totalChars * fontSize * 0.62;
  };

  const getBoundingClientRectImpl = function (this: SvgNodeLike): SvgDomRect {
    const measured = computeElementBBoxOrNull(this, 0);
    if (measured) {
      return makeDomRect(applyTransformToBBox(measured, getAttr(this, 'transform')));
    }
    return makeDomRect({ x: 0, y: 0, width: 0, height: 0 });
  };

  const getTotalLengthImpl = function (this: SvgNodeLike): number {
    const box = parsePathBBox(getAttr(this, 'd'));
    if (!box) return 0;
    return Math.hypot(box.width, box.height);
  };

  const getPointAtLengthImpl = function (
    this: SvgNodeLike,
    distance: number
  ): { x: number; y: number } {
    const box = parsePathBBox(getAttr(this, 'd'));
    if (!box) return { x: 0, y: 0 };
    const total = Math.hypot(box.width, box.height);
    const t = total > 0 ? Math.min(1, Math.max(0, distance / total)) : 0.5;
    return { x: box.x + box.width * t, y: box.y + box.height * t };
  };

  const patchedPrototypes = new Set<object>();
  for (const name of SVG_PROTOTYPE_NAMES) {
    const ctor = win[name] as { prototype?: Record<string, unknown> } | undefined;
    const proto = ctor?.prototype;
    if (!proto || patchedPrototypes.has(proto)) continue;
    patchedPrototypes.add(proto);

    proto.getBBox = getBBoxImpl;
    proto.getComputedTextLength = getComputedTextLengthImpl;
    proto.getBoundingClientRect = getBoundingClientRectImpl;

    if (name === 'SVGPathElement' || name === 'SVGElement' || name === 'SVGGraphicsElement') {
      if (typeof proto.getTotalLength !== 'function') {
        proto.getTotalLength = getTotalLengthImpl;
      }
      if (typeof proto.getPointAtLength !== 'function') {
        proto.getPointAtLength = getPointAtLengthImpl;
      }
    }
  }
}

function isSaneViewBox(rawViewBox: string | null): boolean {
  if (!rawViewBox) return false;
  const parts = rawViewBox
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return false;
  }
  const [vx, vy, vw, vh] = parts;
  return (
    vw > 0 &&
    vh > 0 &&
    vw <= MAX_SANE_VIEWBOX_DIM &&
    vh <= MAX_SANE_VIEWBOX_DIM &&
    Math.abs(vx) <= MAX_SANE_VIEWBOX_OFFSET &&
    Math.abs(vy) <= MAX_SANE_VIEWBOX_OFFSET
  );
}

function sanitizeAndVerifySvg(
  rawSvg: string,
  scopeId: string,
  win: HappyWindowLike,
  accessibleTitle: string
): string | null {
  const sanitized = sanitizeMermaidSvg(rawSvg, scopeId, accessibleTitle);
  if (!sanitized || !/<svg\b/i.test(sanitized)) {
    return null;
  }

  try {
    const parsed = new win.DOMParser().parseFromString(sanitized, 'image/svg+xml');
    if (parsed.querySelector('parsererror')) return null;
    const root = parsed.documentElement;
    if (!root || getTagName(root) !== 'svg') return null;

    const currentViewBox = getAttr(root, 'viewBox');
    let needsReserialize = false;

    if (!isSaneViewBox(currentViewBox)) {
      const measured = computeElementBBoxOrNull(root, 0);
      if (
        !measured ||
        !Number.isFinite(measured.width) ||
        !Number.isFinite(measured.height) ||
        measured.width <= 0 ||
        measured.height <= 0 ||
        measured.width > MAX_SANE_VIEWBOX_DIM ||
        measured.height > MAX_SANE_VIEWBOX_DIM
      ) {
        return null;
      }

      const pad = 16;
      const vx = measured.x - pad;
      const vy = measured.y - pad;
      const vw = measured.width + pad * 2;
      const vh = measured.height + pad * 2;
      if (vw > MAX_SANE_VIEWBOX_DIM || vh > MAX_SANE_VIEWBOX_DIM) {
        return null;
      }

      root.setAttribute?.(
        'viewBox',
        `${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`
      );
      root.setAttribute?.('width', '100%');
      root.removeAttribute?.('height');
      needsReserialize = true;
    }

    // Clamp absurd inline max-width or explicit width/height attributes if present
    const rawW = parseNumber(getAttr(root, 'width'), NaN);
    if (Number.isFinite(rawW) && rawW > MAX_SANE_VIEWBOX_DIM) {
      root.setAttribute?.('width', '100%');
      needsReserialize = true;
    }
    const rawH = parseNumber(getAttr(root, 'height'), NaN);
    if (Number.isFinite(rawH) && rawH > MAX_SANE_VIEWBOX_DIM) {
      root.removeAttribute?.('height');
      needsReserialize = true;
    }

    if (!needsReserialize) {
      return sanitized;
    }

    const updated = new win.XMLSerializer().serializeToString(root);
    const reSanitized = sanitizeMermaidSvg(updated, scopeId, accessibleTitle);
    return reSanitized && /<svg\b/i.test(reSanitized) ? reSanitized : null;
  } catch {
    return null;
  }
}

interface SavedGlobalDescriptor {
  key: string;
  hadOwn: boolean;
  descriptor: PropertyDescriptor | undefined;
}

function installWindowGlobals(win: HappyWindowLike): SavedGlobalDescriptor[] {
  const saved: SavedGlobalDescriptor[] = [];
  const g = globalThis as Record<string, unknown>;

  for (const key of WINDOW_GLOBAL_KEYS) {
    const value = key === 'window' || key === 'self' ? win : win[key];
    if (value === undefined) continue;

    const hadOwn = Object.prototype.hasOwnProperty.call(g, key);
    const descriptor = hadOwn ? Object.getOwnPropertyDescriptor(g, key) : undefined;

    if (descriptor && descriptor.configurable === false && descriptor.writable === false) {
      continue;
    }

    try {
      Object.defineProperty(g, key, {
        value,
        configurable: true,
        writable: true,
        enumerable: descriptor?.enumerable ?? false,
      });
      saved.push({ key, hadOwn, descriptor });
    } catch {
      // Skip non-overridable globals in restricted runtimes
    }
  }

  return saved;
}

function restoreWindowGlobals(saved: SavedGlobalDescriptor[]): void {
  const g = globalThis as Record<string, unknown>;
  for (let i = saved.length - 1; i >= 0; i--) {
    const { key, hadOwn, descriptor } = saved[i];
    try {
      if (!hadOwn) {
        delete g[key];
      } else if (descriptor) {
        Object.defineProperty(g, key, descriptor);
      }
    } catch {
      // Best-effort cleanup
    }
  }
}

function resolveAccessibleTitle(
  rawVariants: string[],
  trimmedChart: string,
  options?: HeadlessMermaidRenderOptions
): string {
  const titles = options?.titlesByChart;
  if (titles) {
    const lookup = (key: string): string | undefined =>
      titles instanceof Map
        ? titles.get(key)
        : Object.prototype.hasOwnProperty.call(titles, key)
          ? (titles as Record<string, string>)[key]
          : undefined;
    for (const variant of rawVariants) {
      const found = lookup(variant)?.trim();
      if (found) return found;
    }
    const foundTrimmed = lookup(trimmedChart)?.trim();
    if (foundTrimmed) return foundTrimmed;
  }
  return options?.defaultTitle?.trim() || 'Architecture diagram';
}

/**
 * Renders unique Mermaid charts in both dark and light themes inside an isolated
 * `happy-dom` Window, sanitizes every SVG via `sanitizeMermaidSvg`, and returns
 * a map compatible with `window.__CLARITY_MERMAID_SVGS__`.
 */
export async function renderMermaidChartsHeadless(
  charts: string[],
  options?: HeadlessMermaidRenderOptions
): Promise<HeadlessMermaidRenderResult> {
  // Deduplicate by trimmed source while preserving exact original keys for lookup parity
  const grouped = new Map<string, string[]>();
  for (const raw of charts) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const variants = grouped.get(trimmed);
    if (variants) {
      if (!variants.includes(raw)) variants.push(raw);
    } else {
      grouped.set(trimmed, [raw]);
    }
  }

  if (grouped.size === 0) {
    return {
      svgs: {},
      renderedCount: 0,
      failedCount: 0,
      mode: 'headless',
    };
  }

  let HappyWindowCtor: (new (options?: Record<string, unknown>) => HappyWindowLike) | undefined;

  try {
    const happyDomMod = await import('happy-dom');
    HappyWindowCtor = happyDomMod.Window as unknown as typeof HappyWindowCtor;
  } catch {
    return {
      svgs: {},
      renderedCount: 0,
      failedCount: grouped.size,
      mode: 'unavailable',
    };
  }

  if (!HappyWindowCtor) {
    return {
      svgs: {},
      renderedCount: 0,
      failedCount: grouped.size,
      mode: 'unavailable',
    };
  }

  const win = new HappyWindowCtor({ url: 'http://localhost/' });
  installSvgGeometryPolyfills(win);
  const savedGlobals = installWindowGlobals(win);

  let mermaidApi: MermaidApiLike | undefined;
  const svgs: Record<string, string> = {};
  const uniqueEntries = Array.from(grouped.entries());
  const succeededIndices = new Set<number>();
  const darkSvgsByIdx = new Map<number, string>();
  const lightSvgsByIdx = new Map<number, string>();

  try {
    try {
      const mermaidMod = await import('mermaid');
      mermaidApi = (mermaidMod.default ?? mermaidMod) as unknown as MermaidApiLike;
    } catch {
      return {
        svgs: {},
        renderedCount: 0,
        failedCount: grouped.size,
        mode: 'unavailable',
      };
    }

    if (!mermaidApi || typeof mermaidApi.render !== 'function') {
      return {
        svgs: {},
        renderedCount: 0,
        failedCount: grouped.size,
        mode: 'unavailable',
      };
    }

    const themes: readonly DiagramTheme[] = ['dark', 'light'];
    const nonce = Date.now().toString(36);

    for (const theme of themes) {
      mermaidApi.initialize({
        startOnLoad: false,
        // Mermaid's 'strict' and 'antiscript' modes invoke DOMPurify, which strips
        // root <svg> elements under happy-dom (returning empty/broken fragments).
        // Defense-in-depth is enforced via htmlLabels: false plus immediate DOM-based
        // sanitization in sanitizeAndVerifySvg -> sanitizeMermaidSvg().
        securityLevel: 'loose',
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        theme: 'base',
        fontFamily: 'Instrument Sans, -apple-system, BlinkMacSystemFont, sans-serif',
        themeVariables: getMermaidThemeVariables(theme),
      });

      for (let i = 0; i < uniqueEntries.length; i++) {
        const [trimmedChart, rawVariants] = uniqueEntries[i];
        const scopeId = `cc-cli-mmd-${theme}-${nonce}-${i}`;
        const accessibleTitle = resolveAccessibleTitle(rawVariants, trimmedChart, options);

        try {
          const { svg: rawSvg } = await mermaidApi.render(scopeId, trimmedChart);
          const verified = sanitizeAndVerifySvg(rawSvg, scopeId, win, accessibleTitle);
          if (verified) {
            for (const variant of rawVariants) {
              svgs[`${theme}\0${variant}`] = verified;
            }
            if (theme === 'dark') {
              darkSvgsByIdx.set(i, verified);
            } else {
              lightSvgsByIdx.set(i, verified);
            }
            succeededIndices.add(i);
          }
        } catch {
          // Individual diagram failures fall back cleanly to source in the standalone viewer
        } finally {
          if (win.document.body) {
            win.document.body.innerHTML = '';
          }
        }
      }
    }

    // Store default fallback key (`chart`) preferring dark theme, matching mermaidStandaloneStub
    for (let i = 0; i < uniqueEntries.length; i++) {
      const [, rawVariants] = uniqueEntries[i];
      const fallbackSvg = darkSvgsByIdx.get(i) ?? lightSvgsByIdx.get(i);
      if (fallbackSvg) {
        for (const variant of rawVariants) {
          svgs[variant] = fallbackSvg;
        }
      }
    }
  } finally {
    restoreWindowGlobals(savedGlobals);
    try {
      if (typeof win.close === 'function') {
        await win.close();
      } else if (typeof win.happyDOM?.close === 'function') {
        await win.happyDOM.close();
      }
    } catch {
      // Ignore teardown errors
    }
  }

  const renderedCount = succeededIndices.size;
  const failedCount = uniqueEntries.length - renderedCount;

  return {
    svgs,
    renderedCount,
    failedCount,
    mode: 'headless',
  };
}
