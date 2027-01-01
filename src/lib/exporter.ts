import type { ClarityDocument } from '@shared/schema';
import {
  STANDALONE_BUNDLE_PLACEHOLDER,
  collectMermaidCharts,
  escapeHtmlText,
  escapeScriptJson,
  formatStandaloneHtmlTitle,
  injectBundleIntoStandaloneTemplate,
  injectDefaultThemeHint,
} from '@shared/htmlExport';
import { sanitizeMermaidSvg } from '@shared/mermaidSanitizer';
import {
  getMermaidInitConfig,
  resetMermaidThemeCache,
} from '@/components/learning/MermaidCard';

export {
  STANDALONE_BUNDLE_PLACEHOLDER,
  collectMermaidCharts,
  escapeHtmlText,
  escapeScriptJson,
  formatStandaloneHtmlTitle,
  injectBundleIntoStandaloneTemplate,
  injectDefaultThemeHint,
};

const BASE_URL =
  (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const STANDALONE_TEMPLATE_URL = `${BASE_URL}standalone-template.html`;

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportClarityJson(doc: ClarityDocument) {
  const slug = doc.id.replace(/[^a-zA-Z0-9._-]+/g, '-').toLowerCase() || 'changelist';
  const payload = JSON.stringify(
    { ...doc, updatedAt: new Date().toISOString() },
    null,
    2
  );
  triggerDownload(`${slug}.clarity.json`, payload, 'application/json');
}

/**
 * Lazily renders all Mermaid diagrams in `doc.concepts` and `doc.qa[].answerBlocks`
 * for both dark and light themes so exported standalone HTML viewers display crisp
 * SVGs without bundling the Mermaid runtime.
 */
async function preRenderMermaidSvgs(doc: ClarityDocument): Promise<Record<string, string>> {
  const charts = collectMermaidCharts(doc);
  if (charts.length === 0 || typeof document === 'undefined') {
    return {};
  }

  const svgs: Record<string, string> = {};
  const darkSvgs = new Map<string, string>();
  const lightSvgs = new Map<string, string>();
  try {
    const mermaid = (await import('mermaid')).default;
    const nonce = Date.now().toString(36);
    const themes = ['dark', 'light'] as const;

    try {
      for (const theme of themes) {
        mermaid.initialize(getMermaidInitConfig(theme));

        for (let i = 0; i < charts.length; i++) {
          const chart = charts[i];
          const scopeId = `cc-exp-mmd-${theme}-${nonce}-${i}`;
          try {
            const { svg: rawSvg } = await mermaid.render(scopeId, chart);
            const sanitized = rawSvg ? sanitizeMermaidSvg(rawSvg, scopeId, 'Architecture diagram') : '';
            if (sanitized) {
              svgs[`${theme}\0${chart}`] = sanitized;
              if (theme === 'dark') {
                darkSvgs.set(chart, sanitized);
              } else {
                lightSvgs.set(chart, sanitized);
              }
            }
          } catch {
            // Leave individual failed diagrams unpopulated so the viewer falls back cleanly to source.
          }
        }
      }

      // Store default fallback key (`chart`) preferring dark theme, matching cli/mermaidRenderer and mermaidStandaloneStub.
      for (const chart of charts) {
        const fallbackSvg = darkSvgs.get(chart) ?? lightSvgs.get(chart);
        if (fallbackSvg) {
          svgs[chart] = fallbackSvg;
        }
      }
    } finally {
      // Restore Mermaid initialization to match the host app's active theme and sync live cache.
      const currentTheme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
      try {
        mermaid.initialize(getMermaidInitConfig(currentTheme));
        resetMermaidThemeCache({ syncedTheme: currentTheme });
      } catch {
        resetMermaidThemeCache();
      }
    }
  } catch {
    // Non-fatal: standalone viewer gracefully displays Mermaid source if pre-rendering is unavailable.
  }

  return svgs;
}

/**
 * Exports a self-contained, single-file interactive React `.clarity.html` viewer
 * by fetching the pre-built `/standalone-template.html` shell, pre-rendering any
 * Mermaid diagrams for dark & light themes, and injecting `doc`.
 */
export async function exportStandaloneHtml(doc: ClarityDocument): Promise<void> {
  const slug = doc.id.replace(/[^a-zA-Z0-9._-]+/g, '-').toLowerCase() || 'changelist';

  let res: Response;
  try {
    res = await fetch(STANDALONE_TEMPLATE_URL, { cache: 'no-store' });
  } catch (err) {
    throw new Error(
      `Could not load the standalone export template (${STANDALONE_TEMPLATE_URL}). In dev mode, run \`npm run build:standalone\` once to generate public/standalone-template.html, then retry. (${err instanceof Error ? err.message : String(err)})`
    );
  }

  if (!res.ok) {
    throw new Error(
      `Standalone viewer template is missing at ${STANDALONE_TEMPLATE_URL} (HTTP ${res.status}). Run \`npm run build:standalone\` to generate public/standalone-template.html, then try exporting again.`
    );
  }

  const templateHtml = await res.text();
  if (!templateHtml.includes(STANDALONE_BUNDLE_PLACEHOLDER)) {
    throw new Error(
      `Standalone viewer template at ${STANDALONE_TEMPLATE_URL} is not built yet (received the dev app shell instead of the standalone bundle). Run \`npm run build:standalone\` to generate public/standalone-template.html, then retry.`
    );
  }

  const preRenderedMermaid = await preRenderMermaidSvgs(doc);
  const injected = injectBundleIntoStandaloneTemplate(templateHtml, doc, preRenderedMermaid);
  const currentTheme =
    typeof document !== 'undefined' && document.documentElement?.dataset.theme === 'light'
      ? 'light'
      : 'dark';
  const html = injectDefaultThemeHint(injected, currentTheme);
  triggerDownload(`${slug}.clarity.html`, html, 'text/html;charset=utf-8');
}
