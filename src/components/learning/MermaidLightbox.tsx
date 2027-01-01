import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { Download, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { cn } from '@/lib/cn';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const PAN_EDGE_MARGIN = 48;
const KEYBOARD_PAN_STEP = 48;

const LIGHTBOX_FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getLightboxFocusables(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(LIGHTBOX_FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hidden &&
      el.style.display !== 'none' &&
      !el.hasAttribute('data-base-ui-focus-guard') &&
      !el.closest('[aria-hidden="true"]')
  );
}

interface Dimensions {
  width: number;
  height: number;
}

interface PanOffset {
  x: number;
  y: number;
}

function clampZoom(value: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(value * 100) / 100));
}

function clampPanToViewport(
  next: PanOffset,
  zoom: number,
  diagramSize: Dimensions,
  viewportSize: Dimensions
): PanOffset {
  const vw = viewportSize.width > 0 ? viewportSize.width : 800;
  const vh = viewportSize.height > 0 ? viewportSize.height : 500;
  const dw = diagramSize.width > 0 ? diagramSize.width : 540;
  const dh = diagramSize.height > 0 ? diagramSize.height : 320;

  const scaledW = dw * zoom;
  const scaledH = dh * zoom;

  const maxPanX =
    scaledW > vw ? (scaledW - vw) / 2 + PAN_EDGE_MARGIN : Math.max(0, (vw - scaledW) / 2);
  const maxPanY =
    scaledH > vh ? (scaledH - vh) / 2 + PAN_EDGE_MARGIN : Math.max(0, (vh - scaledH) / 2);

  return {
    x: Math.round(Math.max(-maxPanX, Math.min(maxPanX, next.x))),
    y: Math.round(Math.max(-maxPanY, Math.min(maxPanY, next.y))),
  };
}

function measureUnscaledDiagram(contentEl: HTMLElement, currentZoom: number): Dimensions | null {
  if (contentEl.offsetWidth > 0 && contentEl.offsetHeight > 0) {
    return {
      width: contentEl.offsetWidth,
      height: contentEl.offsetHeight,
    };
  }

  const safeZoom = currentZoom > 0 ? currentZoom : 1;
  const rect = contentEl.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    return {
      width: Math.round(rect.width / safeZoom),
      height: Math.round(rect.height / safeZoom),
    };
  }

  const svgEl = contentEl.querySelector('svg');
  if (svgEl) {
    const viewBoxAttr = svgEl.getAttribute('viewBox');
    if (viewBoxAttr) {
      const parts = viewBoxAttr
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3])) {
        if (parts[2] > 0 && parts[3] > 0) {
          return { width: Math.ceil(parts[2]), height: Math.ceil(parts[3]) };
        }
      }
    }
    const attrW = Number.parseFloat(svgEl.getAttribute('width') ?? '');
    const attrH = Number.parseFloat(svgEl.getAttribute('height') ?? '');
    if (Number.isFinite(attrW) && Number.isFinite(attrH) && attrW > 0 && attrH > 0) {
      return { width: Math.ceil(attrW), height: Math.ceil(attrH) };
    }
  }

  return null;
}

export function MermaidLightbox({
  title,
  caption,
  depsKey,
  onClose,
  onDownloadSvg,
  children,
}: {
  title: string;
  caption?: string;
  depsKey: string;
  onClose: () => void;
  onDownloadSvg: (viewportEl: HTMLDivElement | null) => void;
  children: ReactNode;
}) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<PanOffset>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [diagramSize, setDiagramSize] = useState<Dimensions>({ width: 0, height: 0 });
  const [viewportSize, setViewportSize] = useState<Dimensions>({ width: 0, height: 0 });

  const popupRef = useRef<HTMLDivElement | null>(null);
  const invokerRef = useRef<HTMLElement | null>(
    typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null
  );
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const diagramContentRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const focusLightbox = useCallback((container: HTMLDivElement | null) => {
    if (!container) return;
    if (container.contains(document.activeElement)) return;
    const focusables = getLightboxFocusables(container);
    if (focusables.length > 0) {
      focusables[0].focus();
    } else {
      container.focus();
    }
  }, []);

  const handlePopupRef = useCallback(
    (node: HTMLDivElement | null) => {
      popupRef.current = node;
      focusLightbox(node);
    },
    [focusLightbox]
  );

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const resetView = useCallback(() => {
    zoomRef.current = 1;
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const adjustZoom = useCallback(
    (delta: number) => {
      const nextZoom = clampZoom(zoomRef.current + delta);
      zoomRef.current = nextZoom;
      setZoom(nextZoom);
      setPan((prevPan) => clampPanToViewport(prevPan, nextZoom, diagramSize, viewportSize));
    },
    [diagramSize, viewportSize]
  );

  const nudgePan = useCallback(
    (dx: number, dy: number) => {
      setPan((prev) =>
        clampPanToViewport(
          { x: prev.x + dx, y: prev.y + dy },
          zoomRef.current,
          diagramSize,
          viewportSize
        )
      );
    },
    [diagramSize, viewportSize]
  );

  useEffect(() => {
    setPan((prev) => clampPanToViewport(prev, zoom, diagramSize, viewportSize));
  }, [zoom, diagramSize, viewportSize]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 0.15 : -0.15;
      setZoom((prev) => clampZoom(prev + factor));
    };

    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      viewport.removeEventListener('wheel', handleWheel);
    };
  }, []);

  useEffect(() => {
    const previouslyFocused = invokerRef.current;

    focusLightbox(popupRef.current);
    const raf = window.requestAnimationFrame(() => focusLightbox(popupRef.current));

    return () => {
      window.cancelAnimationFrame(raf);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [focusLightbox]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }

      if (e.key === 'Tab') {
        const container = popupRef.current;
        if (!container) return;
        const focusables = getLightboxFocusables(container);
        if (focusables.length === 0) {
          e.preventDefault();
          e.stopPropagation();
          container.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !container.contains(active)) {
            e.preventDefault();
            e.stopPropagation();
            last.focus();
          }
        } else if (!active || active === last || !container.contains(active)) {
          e.preventDefault();
          e.stopPropagation();
          first.focus();
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        e.stopPropagation();
        adjustZoom(0.25);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        e.stopPropagation();
        adjustZoom(-0.25);
      } else if (e.key === '0') {
        e.preventDefault();
        e.stopPropagation();
        resetView();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        nudgePan(KEYBOARD_PAN_STEP, 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        nudgePan(-KEYBOARD_PAN_STEP, 0);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        nudgePan(0, KEYBOARD_PAN_STEP);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        nudgePan(0, -KEYBOARD_PAN_STEP);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [adjustZoom, resetView, nudgePan, onClose]);

  useEffect(() => {
    const contentEl = diagramContentRef.current;
    const viewportEl = viewportRef.current;
    if (!contentEl || !viewportEl) return;

    const measure = () => {
      const nextDiagram = measureUnscaledDiagram(contentEl, zoomRef.current);
      if (nextDiagram) {
        setDiagramSize((prev) =>
          prev.width === nextDiagram.width && prev.height === nextDiagram.height
            ? prev
            : nextDiagram
        );
      }
      const nextVw = viewportEl.clientWidth;
      const nextVh = viewportEl.clientHeight;
      if (nextVw > 0 && nextVh > 0) {
        setViewportSize((prev) =>
          prev.width === nextVw && prev.height === nextVh
            ? prev
            : { width: nextVw, height: nextVh }
        );
      }
    };

    measure();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(measure);
      resizeObserver.observe(contentEl);
      resizeObserver.observe(viewportEl);
    }

    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(measure);
      mutationObserver.observe(contentEl, { childList: true, subtree: true });
    }

    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [depsKey]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    setIsDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !drag.active) return;
    const rawNext: PanOffset = {
      x: drag.originX + (e.clientX - drag.startX),
      y: drag.originY + (e.clientY - drag.startY),
    };
    setPan(clampPanToViewport(rawNext, zoomRef.current, diagramSize, viewportSize));
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    dragStateRef.current = null;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture?.(drag.pointerId)) {
      e.currentTarget.releasePointerCapture(drag.pointerId);
    }
  };

  return (
    <Dialog.Root
      open={true}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="cc-animate-fade fixed inset-0 z-[65] bg-[var(--cc-scrim)] backdrop-blur-sm" />
        <Dialog.Viewport className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-8">
          <Dialog.Popup
            ref={handlePopupRef}
            tabIndex={-1}
            aria-modal="true"
            data-cc-nested-lightbox="true"
            finalFocus={invokerRef}
            className="cc-animate-modal w-full max-w-6xl max-h-[88dvh] rounded-2xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] shadow-2xl flex flex-col overflow-hidden outline-none"
          >
            <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <Dialog.Title className="text-sm font-semibold text-[var(--cc-text-primary)] truncate">
                  <span className="sr-only">Expanded diagram: </span>
                  {title}
                </Dialog.Title>
                {caption && (
                  <Dialog.Description className="text-xs text-[var(--cc-text-muted)] truncate">
                    {caption}
                  </Dialog.Description>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="inline-flex items-center rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] p-0.5">
                  <button
                    type="button"
                    onClick={() => adjustZoom(-0.25)}
                    disabled={zoom <= MIN_ZOOM}
                    aria-label="Zoom out"
                    title="Zoom out (-)"
                    className="cc-btn-ghost p-1.5 disabled:opacity-35"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs font-mono text-[var(--cc-text-secondary)] tabular-nums min-w-[3.2rem] text-center">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => adjustZoom(0.25)}
                    disabled={zoom >= MAX_ZOOM}
                    aria-label="Zoom in"
                    title="Zoom in (+)"
                    className="cc-btn-ghost p-1.5 disabled:opacity-35"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={resetView}
                  aria-label="Reset zoom and pan"
                  title="Reset view to 100% (0)"
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
                >
                  <RotateCcw className="w-3 h-3 text-[var(--cc-text-secondary)]" aria-hidden="true" />
                  <span>Reset view</span>
                  <span className="font-mono text-[var(--cc-text-muted)]">100%</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadSvg(viewportRef.current)}
                  aria-label="Download diagram SVG"
                  title="Download SVG"
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--cc-text-secondary)]" />
                  <span className="hidden sm:inline">.svg</span>
                </button>
                <Dialog.Close
                  aria-label="Close expanded diagram"
                  className="cc-btn-ghost cc-touch-target p-1.5 inline-flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </Dialog.Close>
              </div>
            </div>
            <div
              ref={viewportRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{ touchAction: 'none' }}
              className={cn(
                'flex-1 min-h-[260px] overflow-hidden touch-none cc-overscroll-contain p-4 sm:p-6 cc-dot-grid flex items-center justify-center select-none',
                isDragging ? 'cursor-grabbing' : 'cursor-grab'
              )}
            >
              <div
                ref={diagramContentRef}
                className="shrink-0 transition-transform duration-75 will-change-transform"
                style={{
                  minWidth: 'min(100%, 540px)',
                  transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                  transformOrigin: 'center center',
                }}
              >
                {children}
              </div>
            </div>
            <div className="shrink-0 px-4 py-1.5 border-t border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--cc-text-muted)]">
              <span>Drag or Arrow keys to pan · +/- or Ctrl/Cmd + Scroll to zoom · 0 to reset</span>
              <span className="tabular-nums">Esc to close</span>
            </div>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
