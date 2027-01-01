import hljs from 'highlight.js/lib/core';
import cpp from 'highlight.js/lib/languages/cpp';
import c from 'highlight.js/lib/languages/c';
import csharp from 'highlight.js/lib/languages/csharp';
import typescript from 'highlight.js/lib/languages/typescript';
import javascript from 'highlight.js/lib/languages/javascript';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import go from 'highlight.js/lib/languages/go';
import json from 'highlight.js/lib/languages/json';
import bash from 'highlight.js/lib/languages/bash';
import diff from 'highlight.js/lib/languages/diff';
import yaml from 'highlight.js/lib/languages/yaml';

hljs.registerLanguage('cpp', cpp);
hljs.registerLanguage('c', c);
hljs.registerLanguage('csharp', csharp);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('python', python);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('go', go);
hljs.registerLanguage('json', json);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('diff', diff);
hljs.registerLanguage('yaml', yaml);

const lineCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 8000;

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/**
 * Synchronous, O(1) LRU-cached syntax highlighting per line so debugger stepping is <1ms.
 */
export function highlightLine(code: string, language: string): string {
  if (!code) return '&nbsp;';
  const lang = hljs.getLanguage(language) ? language : 'plaintext';
  if (lang === 'plaintext') return escapeHtml(code);

  const key = `${lang}\0${code}`;
  const cached = lineCache.get(key);
  if (cached !== undefined) {
    // Refresh recency in O(1) using Map insertion order.
    lineCache.delete(key);
    lineCache.set(key, cached);
    return cached;
  }

  let html: string;
  try {
    html = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
  } catch {
    html = escapeHtml(code);
  }

  if (lineCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = lineCache.keys().next().value;
    if (oldestKey !== undefined) {
      lineCache.delete(oldestKey);
    }
  }
  lineCache.set(key, html);
  return html;
}

export function highlightBlock(code: string, language: string): string {
  const lang = hljs.getLanguage(language) ? language : 'plaintext';
  if (lang === 'plaintext') return escapeHtml(code);
  try {
    return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
  } catch {
    return escapeHtml(code);
  }
}
