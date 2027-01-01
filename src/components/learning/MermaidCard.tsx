import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, Maximize2 } from 'lucide-react';
import {
  type DiagramTheme,
  getMermaidThemeVariables,
} from '@/lib/mermaidTheme';
import { STANDALONE_MERMAID_FALLBACK_ERROR } from '@/lib/mermaidStandaloneStub';
import { renderInlineMarkdown } from '@/lib/markdown';
import { ScrollFadeRow } from '../ScrollAffordance';
import { MermaidLightbox } from './MermaidLightbox';
import { sanitizeMermaidSvg } from './mermaidSanitizer';
import { useCopyFeedback } from './useCopyFeedback';

const mermaidSvgCache = new Map<string, string>();
let mermaidInitializedTheme: DiagramTheme | null = null;

/**
 * Shared Mermaid initialization config used by both live studio diagrams and
 * standalone HTML pre-rendering so live and exported SVGs stay visually identical.
 */
export function getMermaidInitConfig(theme: DiagramTheme) {
  return {
    startOnLoad: false,
    theme: 'base' as const,
    securityLevel: 'strict' as const,
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    fontFamily: 'Instrument Sans, -apple-system, BlinkMacSystemFont, sans-serif',
    themeVariables: getMermaidThemeVariables(theme),
  };
}

/**
 * Synchronizes or invalidates the module-level Mermaid theme tracker after external
 * Mermaid initialization (such as standalone HTML dark/light pre-rendering).
 */
export function resetMermaidThemeCache(options?: {
  clearSvgCache?: boolean;
  syncedTheme?: DiagramTheme | null;
}): void {
  mermaidInitializedTheme = options?.syncedTheme ?? null;
  if (options?.clearSvgCache) {
    mermaidSvgCache.clear();
  }
}

/** Returns the currently cached Mermaid initialized theme (for tests/diagnostics). */
export function getMermaidInitializedTheme(): DiagramTheme | null {
  return mermaidInitializedTheme;
}

function getCurrentTheme(): DiagramTheme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

async function renderMermaidCached(
  chart: string,
  uniqueId: string,
  theme: DiagramTheme
): Promise<string> {
  const cacheKey = `${theme}\0${chart}`;
  const existing = mermaidSvgCache.get(cacheKey);
  if (existing) return existing;

  const mermaid = (await import('mermaid')).default;
  if (mermaidInitializedTheme !== theme) {
    mermaid.initialize(getMermaidInitConfig(theme));
    mermaidInitializedTheme = theme;
  }

  const cleanId = `cc-mmd-${theme}-${uniqueId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const { svg } = await mermaid.render(cleanId, chart);
  const sanitized = sanitizeMermaidSvg(svg, cleanId);
  if (!sanitized) {
    throw new Error('Diagram SVG failed safety sanitization');
  }
  mermaidSvgCache.set(cacheKey, sanitized);
  return sanitized;
}

export function MermaidDiagram({ chart, title }: { chart: string; title?: string }) {
  const uid = useId();
  const [theme, setTheme] = useState<DiagramTheme>(getCurrentTheme);
  const cacheKey = `${theme}\0${chart}`;
  const [svg, setSvg] = useState<string>(() => mermaidSvgCache.get(cacheKey) ?? '');
  const [error, setError] = useState<string | null>(null);
  const [standaloneFallback, setStandaloneFallback] = useState(false);
  const copyFeedback = useCopyFeedback('Mermaid source');

  useEffect(() => {
    const handleThemeChange = () => {
      setTheme(getCurrentTheme());
    };
    window.addEventListener('code-clarity:theme', handleThemeChange);
    return () => {
      window.removeEventListener('code-clarity:theme', handleThemeChange);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const cached = mermaidSvgCache.get(cacheKey);
    if (cached) {
      setSvg(cached);
      setError(null);
      setStandaloneFallback(false);
      return;
    }
    setStandaloneFallback(false);
    renderMermaidCached(chart, uid, theme)
      .then((rendered) => {
        if (active) {
          setSvg(rendered);
          setError(null);
          setStandaloneFallback(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof Error && err.message === STANDALONE_MERMAID_FALLBACK_ERROR) {
          setStandaloneFallback(true);
          setError(null);
        } else {
          setError(err instanceof Error ? err.message : 'Diagram render error');
        }
      });
    return () => {
      active = false;
    };
  }, [cacheKey, chart, theme, uid]);

  const safeSvg = useMemo(
    () => (svg ? sanitizeMermaidSvg(svg, undefined, title || 'Mermaid diagram') : ''),
    [svg, title]
  );

  if (standaloneFallback) {
    return (
      <div className="rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden">
        <div className="px-3.5 py-2 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-mono text-[var(--cc-text-muted)]">
            Mermaid source (pre-rendered diagram unavailable in standalone export)
          </span>
          <div className="flex items-center gap-2">
            {copyFeedback.status === 'error' && copyFeedback.errorMessage && (
              <span className="text-[11px] text-[var(--cc-danger)]">
                {copyFeedback.errorMessage}
              </span>
            )}
            <button
              type="button"
              onClick={() => void copyFeedback.copy(chart)}
              aria-label="Copy Mermaid source"
              className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 text-xs"
            >
              {copyFeedback.copied ? (
                <>
                  <Check className="w-3 h-3 text-[var(--cc-positive)]" />
                  Copied
                </>
              ) : copyFeedback.status === 'error' ? (
                <>
                  <AlertTriangle className="w-3 h-3 text-[var(--cc-danger)]" />
                  Copy failed
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-[var(--cc-text-muted)]" />
                  Copy Mermaid source
                </>
              )}
            </button>
          </div>
          <span className="sr-only" role="status" aria-live="polite">
            {copyFeedback.announcement}
          </span>
        </div>
        <pre className="p-3.5 text-xs font-mono text-[var(--cc-text-secondary)] whitespace-pre-wrap leading-relaxed overflow-x-auto">
          {chart}
        </pre>
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-xs text-[var(--cc-danger)] bg-[var(--cc-danger-soft)] border border-[var(--cc-danger-border)] rounded-lg p-3">
        Could not render Mermaid diagram: {error}
      </div>
    );
  }
  if (!safeSvg) {
    return (
      <div
        className="h-36 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-4 flex flex-col items-center justify-center gap-3 animate-pulse"
        role="status"
        aria-label="Rendering diagram"
      >
        <div className="flex items-center gap-3">
          <div className="h-8 w-24 rounded-md bg-[var(--cc-bg-elevated)]" />
          <div className="h-0.5 w-8 bg-[var(--cc-border-default)]" />
          <div className="h-8 w-28 rounded-md bg-[var(--cc-bg-elevated)]" />
          <div className="h-0.5 w-8 bg-[var(--cc-border-default)]" />
          <div className="h-8 w-24 rounded-md bg-[var(--cc-bg-elevated)]" />
        </div>
        <span className="text-xs font-mono text-[var(--cc-text-muted)]">Rendering diagram…</span>
      </div>
    );
  }
  return (
    <div
      className="flex justify-center [&>svg]:max-w-full [&>svg]:h-auto"
      dangerouslySetInnerHTML={{ __html: safeSvg }}
    />
  );
}

export function MermaidCard({
  title,
  caption,
  chart,
  hideCardTitle = false,
}: {
  title: string;
  caption?: string;
  chart: string;
  hideCardTitle?: boolean;
}) {
  const [showSource, setShowSource] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const inlineDiagramRef = useRef<HTMLDivElement | null>(null);
  const copyFeedback = useCopyFeedback(`${title} Mermaid source`);

  const handleDownloadSvg = (preferredContainer?: HTMLDivElement | null) => {
    const svgEl =
      preferredContainer?.querySelector('svg') ??
      inlineDiagramRef.current?.querySelector('svg');
    if (!svgEl || typeof XMLSerializer === 'undefined') return;
    const serialized = new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const slug =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'diagram';
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <div className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden">
        <div
          className={`flex flex-wrap items-center gap-3 px-4 border-b border-[var(--cc-border-subtle)] ${
            hideCardTitle
              ? `py-1.5 ${caption ? 'justify-between' : 'justify-end'}`
              : 'py-2.5 bg-[var(--cc-bg-shell)] justify-between'
          }`}
        >
          {!hideCardTitle ? (
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[var(--cc-text-primary)]">
                {renderInlineMarkdown(title, { glossary: false })}
              </h3>
              {caption && (
                <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                  {renderInlineMarkdown(caption, { glossary: false })}
                </p>
              )}
            </div>
          ) : (
            caption && (
              <p className="text-xs text-[var(--cc-text-muted)] min-w-0">
                {renderInlineMarkdown(caption, { glossary: false })}
              </p>
            )
          )}
          <div className="flex flex-wrap items-center gap-1.5 max-w-full">
            <button
              type="button"
              onClick={() => void copyFeedback.copy(chart)}
              aria-label={`Copy ${title} Mermaid source`}
              title="Copy Mermaid source"
              className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs"
            >
              {copyFeedback.copied ? (
                <>
                  <Check className="w-3 h-3 text-[var(--cc-positive)]" />
                  Copied
                </>
              ) : copyFeedback.status === 'error' ? (
                <>
                  <AlertTriangle className="w-3 h-3 text-[var(--cc-danger)]" />
                  Copy failed
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-[var(--cc-text-muted)]" />
                  Copy Source
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowSource((v) => !v)}
              className="cc-btn-secondary cc-touch-pill text-xs px-2.5 py-1"
            >
              {showSource ? 'Diagram' : 'Source'}
            </button>
            {!showSource && (
              <>
                <button
                  type="button"
                  onClick={() => handleDownloadSvg(inlineDiagramRef.current)}
                  title="Download SVG"
                  aria-label={`Download ${title} diagram SVG`}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                >
                  <Download className="w-3 h-3 text-[var(--cc-text-secondary)]" />
                  <span>.svg</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(true)}
                  title="Expand diagram full screen"
                  aria-label={`Expand ${title} diagram`}
                  className="cc-btn-secondary cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-[var(--cc-text-secondary)]" />
                </button>
              </>
            )}
          </div>
          <span className="sr-only" role="status" aria-live="polite">
            {copyFeedback.announcement}
          </span>
        </div>
        {copyFeedback.status === 'error' && copyFeedback.errorMessage && (
          <div className="px-4 py-1.5 border-b border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[11px] text-[var(--cc-danger)]">
            Could not copy Mermaid source: {copyFeedback.errorMessage}
          </div>
        )}
        <ScrollFadeRow
          className="bg-[var(--cc-bg-code)]"
          scrollerClassName="p-4"
          fadeFrom="from-[var(--cc-bg-code)]"
          showChevrons
          depsKey={`${showSource}:${expanded}:${chart.length}`}
        >
          {showSource ? (
            <pre className="text-xs font-mono text-[var(--cc-text-secondary)] whitespace-pre-wrap leading-relaxed">
              {chart}
            </pre>
          ) : expanded ? (
            <div className="h-24 flex items-center justify-center text-xs font-mono text-[var(--cc-text-muted)]">
              Viewing diagram in fullscreen…
            </div>
          ) : (
            <div ref={inlineDiagramRef}>
              <MermaidDiagram chart={chart} title={title} />
            </div>
          )}
        </ScrollFadeRow>
      </div>

      {expanded && (
        <MermaidLightbox
          title={title}
          caption={caption}
          depsKey={chart}
          onClose={() => setExpanded(false)}
          onDownloadSvg={handleDownloadSvg}
        >
          <MermaidDiagram chart={chart} title={title} />
        </MermaidLightbox>
      )}
    </>
  );
}
