import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getScrollBehavior } from '../lib/motion';

export interface ScrollEdgeState {
  canLeft: boolean;
  canRight: boolean;
  canUp: boolean;
  canDown: boolean;
  hasOverflowX: boolean;
  hasOverflowY: boolean;
  progressX: number;
  progressY: number;
}

const EMPTY_STATE: ScrollEdgeState = {
  canLeft: false,
  canRight: false,
  canUp: false,
  canDown: false,
  hasOverflowX: false,
  hasOverflowY: false,
  progressX: 0,
  progressY: 0,
};

/**
 * Observes scroll position, container resize, and child mutations so touch & desktop
 * users always receive accurate edge-fade and scroll-indicator feedback even when
 * mobile OS overlay scrollbars auto-hide.
 */
export function useScrollEdges(ref: React.RefObject<HTMLElement | null>, depsKey?: string | number) {
  const [edges, setEdges] = useState<ScrollEdgeState>(EMPTY_STATE);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) {
      setEdges(EMPTY_STATE);
      return;
    }
    const maxX = Math.max(0, el.scrollWidth - el.clientWidth);
    const maxY = Math.max(0, el.scrollHeight - el.clientHeight);
    const hasOverflowX = maxX > 6;
    const hasOverflowY = maxY > 6;
    const next: ScrollEdgeState = {
      canLeft: hasOverflowX && el.scrollLeft > 4,
      canRight: hasOverflowX && el.scrollLeft < maxX - 4,
      canUp: hasOverflowY && el.scrollTop > 4,
      canDown: hasOverflowY && el.scrollTop < maxY - 4,
      hasOverflowX,
      hasOverflowY,
      progressX: hasOverflowX ? Math.min(1, Math.max(0, el.scrollLeft / maxX)) : 0,
      progressY: hasOverflowY ? Math.min(1, Math.max(0, el.scrollTop / maxY)) : 0,
    };
    setEdges((prev) =>
      prev.canLeft === next.canLeft &&
      prev.canRight === next.canRight &&
      prev.canUp === next.canUp &&
      prev.canDown === next.canDown &&
      prev.hasOverflowX === next.hasOverflowX &&
      prev.hasOverflowY === next.hasOverflowY &&
      Math.abs(prev.progressX - next.progressX) < 0.02 &&
      Math.abs(prev.progressY - next.progressY) < 0.02
        ? prev
        : next
    );
  }, [ref]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const raf = window.requestAnimationFrame(measure);
    const onScroll = () => measure();
    el.addEventListener('scroll', onScroll, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
      if (el.firstElementChild) ro.observe(el.firstElementChild);
    }

    let mo: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(measure);
      mo.observe(el, { childList: true, subtree: true, attributes: false });
    }

    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(raf);
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [ref, measure, depsKey]);

  return edges;
}

interface ScrollFadeRowProps {
  children: ReactNode;
  className?: string;
  scrollerClassName?: string;
  fadeFrom?: string;
  role?: string;
  ariaLabel?: string;
  showChevrons?: boolean;
  hideLeftFade?: boolean;
  depsKey?: string | number;
}

/**
 * Horizontal scroll container with visible dark edge fades and subtle directional
 * indicators whenever content overflows horizontally (critical on iOS/Android where
 * native scrollbars auto-hide). Interactive chevron buttons live outside aria-hidden
 * gradient masks and scale to 44px targets on coarse pointers.
 */
export function ScrollFadeRow({
  children,
  className = '',
  scrollerClassName = '',
  fadeFrom = 'from-[var(--cc-bg-shell)]',
  role,
  ariaLabel,
  showChevrons = false,
  hideLeftFade = false,
  depsKey,
}: ScrollFadeRowProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const edges = useScrollEdges(scrollerRef, depsKey);

  const nudge = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({
      left: dir * Math.max(140, Math.round(el.clientWidth * 0.55)),
      behavior: getScrollBehavior('smooth'),
    });
  };

  return (
    <div className={`relative min-w-0 ${className}`}>
      <div
        ref={scrollerRef}
        role={role}
        aria-label={ariaLabel}
        className={`overflow-x-auto cc-scroll-thin ${scrollerClassName}`}
      >
        {children}
      </div>

      {edges.canLeft && !hideLeftFade && (
        <>
          <div
            className={`pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r ${fadeFrom} via-transparent to-transparent flex items-center justify-start pl-0.5 z-10`}
            aria-hidden="true"
          >
            {!showChevrons && (
              <ChevronLeft className="w-3 h-3 text-[var(--cc-text-muted)] opacity-85" />
            )}
          </div>
          {showChevrons && (
            <button
              type="button"
              onClick={() => nudge(-1)}
              aria-label="Scroll left"
              className="cc-touch-target absolute left-1 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-[var(--cc-bg-elevated)]/95 border border-[var(--cc-border-default)] flex items-center justify-center text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] shadow-md"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}
        </>
      )}

      {edges.canRight && (
        <>
          <div
            className={`pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l ${fadeFrom} via-transparent to-transparent flex items-center justify-end pr-0.5 z-10`}
            aria-hidden="true"
          >
            {!showChevrons && (
              <ChevronRight className="w-3 h-3 text-[var(--cc-text-muted)] opacity-85" />
            )}
          </div>
          {showChevrons && (
            <button
              type="button"
              onClick={() => nudge(1)}
              aria-label="Scroll right"
              className="cc-touch-target absolute right-1 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-[var(--cc-bg-elevated)]/95 border border-[var(--cc-border-default)] flex items-center justify-center text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] shadow-md"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Displays a file path while ALWAYS keeping the basename crisp and readable on narrow
 * screens instead of right-truncating deep paths into `Source/Project/Private/...`.
 */
export function FilePathLabel({
  path,
  className = '',
  dirClassName = 'text-[var(--cc-text-muted)]',
  nameClassName = 'text-[var(--cc-text-primary)] font-semibold',
}: {
  path: string;
  className?: string;
  dirClassName?: string;
  nameClassName?: string;
}) {
  const normalized = path.replace(/\\/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  const dir = lastSlash >= 0 ? normalized.slice(0, lastSlash + 1) : '';
  const name = lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;

  return (
    <span
      className={`inline-flex items-baseline min-w-0 max-w-full font-mono ${className}`}
      title={path}
    >
      {dir && (
        <span className={`hidden sm:inline truncate min-w-0 ${dirClassName}`}>{dir}</span>
      )}
      <span className={`shrink-0 truncate max-w-full ${nameClassName}`}>{name}</span>
    </span>
  );
}
