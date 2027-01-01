/**
 * Shared standalone HTML export utilities (single source of truth for browser & CLI).
 * Zero Node-only dependencies so both browser exports and Node CLI/server tools share it.
 */

import { escapeHtmlText, escapeScriptJson } from './jsonUtils';
import type { ClarityDocument } from './schema';

export { escapeHtmlText, escapeScriptJson };

export const STANDALONE_BUNDLE_PLACEHOLDER = '__CLARITY_BUNDLE_JSON__';

const STANDALONE_BUNDLE_SLOT_REGEX =
  /(<script\b[^>]*\bid=["']clarity-bundle["'][^>]*>\s*)__CLARITY_BUNDLE_JSON__(\s*<\/script>)/i;

/**
 * Formats and HTML-escapes the `<title>` text for an exported standalone viewer.
 */
export function formatStandaloneHtmlTitle(doc: ClarityDocument): string {
  const titleBase = doc.title?.trim() || doc.vcs?.changelistId || 'Code Clarity';
  return `${escapeHtmlText(titleBase)} — Code Clarity Briefing`;
}

/**
 * Collects and deduplicates all non-empty Mermaid chart definitions from both
 * `doc.concepts[].blocks` and `doc.qa[].answerBlocks`.
 */
export function collectMermaidCharts(doc: ClarityDocument): string[] {
  const charts = new Set<string>();
  for (const concept of doc.concepts) {
    for (const block of concept.blocks) {
      if (block.type === 'mermaid' && block.chart.trim()) {
        charts.add(block.chart);
      }
    }
  }
  for (const qa of doc.qa) {
    if (!Array.isArray(qa.answerBlocks)) continue;
    for (const block of qa.answerBlocks) {
      if (block.type === 'mermaid' && block.chart.trim()) {
        charts.add(block.chart);
      }
    }
  }
  return Array.from(charts);
}

/**
 * Injects or updates `data-default-theme="dark|light"` on the root `<html>` tag
 * so standalone HTML exports honor the author's active UI theme when no local
 * reviewer preference is saved yet. Idempotent if `data-default-theme` is already present.
 */
export function injectDefaultThemeHint(html: string, theme: 'dark' | 'light'): string {
  return html.replace(/<html\b([^>]*)>/i, (_match, attrs: string) => {
    const cleaned = attrs.replace(/\s+data-default-theme=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    return `<html${cleaned} data-default-theme="${theme}">`;
  });
}

/**
 * Pure helper that injects a ClarityDocument (and optional pre-rendered Mermaid SVGs)
 * into a built standalone HTML template (replacing `__CLARITY_BUNDLE_JSON__` and updating `<title>`).
 * Safe for use in both browser exports and CLI / unit tests.
 */
export function injectBundleIntoStandaloneTemplate(
  templateHtml: string,
  doc: ClarityDocument,
  preRenderedMermaid?: Record<string, string>
): string {
  if (!templateHtml.includes(STANDALONE_BUNDLE_PLACEHOLDER)) {
    throw new Error(
      'Standalone viewer template is missing its bundle placeholder. Run `npm run build:standalone` to build public/standalone-template.html.'
    );
  }

  const safeJson = escapeScriptJson(doc);
  const safeTitle = formatStandaloneHtmlTitle(doc);

  let output: string;
  if (STANDALONE_BUNDLE_SLOT_REGEX.test(templateHtml)) {
    output = templateHtml.replace(
      STANDALONE_BUNDLE_SLOT_REGEX,
      (_match, openTag: string, closeTag: string) => `${openTag}${safeJson}${closeTag}`
    );
  } else {
    const lastIdx = templateHtml.lastIndexOf(STANDALONE_BUNDLE_PLACEHOLDER);
    output =
      templateHtml.slice(0, lastIdx) +
      safeJson +
      templateHtml.slice(lastIdx + STANDALONE_BUNDLE_PLACEHOLDER.length);
  }

  output = output.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${safeTitle}</title>`);

  if (preRenderedMermaid && Object.keys(preRenderedMermaid).length > 0) {
    const safeMermaidJson = escapeScriptJson(preRenderedMermaid);
    const mermaidScript = `<script>window.__CLARITY_MERMAID_SVGS__=${safeMermaidJson};</script>`;
    if (/<\/body>/i.test(output)) {
      output = output.replace(/<\/body>/i, () => `${mermaidScript}\n</body>`);
    } else {
      output = `${output}\n${mermaidScript}`;
    }
  }

  return output;
}
