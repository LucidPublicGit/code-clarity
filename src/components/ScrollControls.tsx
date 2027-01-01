import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';
import { getScrollBehavior } from '../lib/motion';

interface ScrollControlsProps {
  rootRef: React.RefObject<HTMLDivElement | null>;
  activeKey: string;
  aiDrawerOpen?: boolean;
  hidden?: boolean;
}

interface LandmarkItem {
  top: number;
  label?: string;
}

const MIN_TARGET_HEIGHT = 180;
const LANDMARK_SELECTOR =
  '[data-scroll-landmark], [data-hunk-start], [data-step-active], section[id], article, h2, h3';

function isVerticallyScrollable(el: HTMLElement): boolean {
  if (el.dataset.scrollIgnore === 'true') return false;
  if (el.clientHeight < 40 || el.clientWidth < 40) return false;
  const style = window.getComputedStyle(el);
  const ov = style.overflowY;
  if (ov !== 'auto' && ov !== 'scroll' && ov !== 'overlay') return false;
  return el.scrollHeight > el.clientHeight + 16;
}

function isSubstantialScrollable(el: HTMLElement): boolean {
  if (!isVerticallyScrollable(el)) return false;
  if (el.dataset.scrollPrimary === 'true') return true;
  return el.clientHeight >= MIN_TARGET_HEIGHT;
}

function findPrimaryScrollable(root: HTMLElement | null): HTMLElement | null {
  if (!root) return null;
  const primaries: HTMLElement[] = [];
  const candidates: HTMLElement[] = [];
  const walk = (node: HTMLElement) => {
    if (isSubstantialScrollable(node)) {
      if (node.dataset.scrollPrimary === 'true') {
        primaries.push(node);
      }
      candidates.push(node);
    }
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      if (child instanceof HTMLElement) walk(child);
    }
  };
  walk(root);
  const pool = primaries.length > 0 ? primaries : candidates;
  if (pool.length === 0) return null;
  pool.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
  return pool[0];
}

function getStickyTopInset(container: HTMLElement): number {
  let inset = 12;
  const containerRect = container.getBoundingClientRect();
  const stickyCandidates = container.querySelectorAll<HTMLElement>('.sticky');
  for (let i = 0; i < stickyCandidates.length; i++) {
    const node = stickyCandidates[i];
    const rect = node.getBoundingClientRect();
    if (rect.height > 0 && rect.height < 120 && Math.abs(rect.top - containerRect.top) <= 6) {
      inset = Math.max(inset, Math.round(rect.height) + 10);
    }
  }
  return inset;
}

function collectLandmarks(container: HTMLElement): LandmarkItem[] {
  const containerRect = container.getBoundingClientRect();
  const stickyInset = getStickyTopInset(container);
  const nodes = container.querySelectorAll<HTMLElement>(LANDMARK_SELECTOR);
  const raw: LandmarkItem[] = [];

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node === container) continue;
    const rect = node.getBoundingClientRect();
    if (rect.height === 0 || rect.width === 0) continue;
    const relativeTop = Math.max(0, Math.round(rect.top - containerRect.top + container.scrollTop - stickyInset));
    const label = node.dataset.scrollLandmark || undefined;
    raw.push({ top: relativeTop, label });
  }

  raw.sort((a, b) => a.top - b.top);
  // Deduplicate landmarks that are closer than 48px to avoid tiny redundant hops
  const deduped: LandmarkItem[] = [];
  for (const item of raw) {
    if (deduped.length === 0 || item.top - deduped[deduped.length - 1].top >= 48) {
      deduped.push(item);
    }
  }
  return deduped;
}

export function ScrollControls({
  rootRef,
  activeKey,
  aiDrawerOpen,
  hidden = false,
}: ScrollControlsProps) {
  const targetRef = useRef<HTMLElement | null>(null);
  const targetRoRef = useRef<ResizeObserver | null>(null);
  const observedTargetRef = useRef<HTMLElement | null>(null);
  const observedChildRef = useRef<Element | null>(null);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [contextLabel, setContextLabel] = useState<string>('');
  const [collapsed, setCollapsed] = useState(true);

  const attachTargetObserver = useCallback((target: HTMLElement | null) => {
    const targetRo = targetRoRef.current;
    if (!targetRo) return;
    const firstChild = target?.firstElementChild ?? null;
    if (observedTargetRef.current === target && observedChildRef.current === firstChild) {
      return;
    }
    targetRo.disconnect();
    observedTargetRef.current = target;
    observedChildRef.current = firstChild;
    if (target) {
      targetRo.observe(target);
      if (firstChild) {
        targetRo.observe(firstChild);
      }
    }
  }, []);

  const resolveActiveTarget = useCallback((): HTMLElement | null => {
    let target = targetRef.current;
    if (!target || !target.isConnected || !isSubstantialScrollable(target)) {
      target = findPrimaryScrollable(rootRef.current);
      targetRef.current = target;
    }
    attachTargetObserver(target);
    return target;
  }, [rootRef, attachTargetObserver]);

  const syncMetrics = useCallback(() => {
    const target = resolveActiveTarget();
    if (!target) {
      setCanScrollUp(false);
      setCanScrollDown(false);
      setProgressPct(0);
      setContextLabel('');
      return;
    }
    const maxScroll = Math.max(1, target.scrollHeight - target.clientHeight);
    setCanScrollUp(target.scrollTop > 10);
    setCanScrollDown(target.scrollTop + target.clientHeight < target.scrollHeight - 10);
    setProgressPct(Math.round(Math.min(100, Math.max(0, (target.scrollTop / maxScroll) * 100))));
    setContextLabel(target.dataset.scrollLabel || '');
  }, [resolveActiveTarget]);

  // Reset and re-scan whenever active tab/document changes
  useEffect(() => {
    targetRef.current = null;
    attachTargetObserver(null);
    const raf = window.requestAnimationFrame(syncMetrics);
    const timer = window.setTimeout(syncMetrics, 220);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [activeKey, syncMetrics, attachTargetObserver]);

  // Track user interactions, scroll, ResizeObserver on root + active scroll container,
  // window resize, and childList-only structural DOM changes (zero attribute subtree walks).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    let rafId: number | null = null;
    let debounceTimer: number | null = null;

    const scheduleRafSync = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        syncMetrics();
      });
    };

    const scheduleDebouncedSync = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        scheduleRafSync();
      }, 120);
    };

    const pickFromEvent = (e: Event) => {
      let node = e.target as HTMLElement | null;
      while (node && node !== root) {
        if (node === targetRef.current || isSubstantialScrollable(node)) {
          targetRef.current = node;
          scheduleRafSync();
          return;
        }
        node = node.parentElement;
      }
      scheduleRafSync();
    };

    const onScrollCapture = (e: Event) => {
      const el = e.target;
      if (el instanceof HTMLElement) {
        if (el !== targetRef.current && isSubstantialScrollable(el)) {
          targetRef.current = el;
        }
      }
      scheduleRafSync();
    };

    let rootRo: ResizeObserver | null = null;
    let targetRo: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      rootRo = new ResizeObserver(scheduleRafSync);
      rootRo.observe(root);

      targetRo = new ResizeObserver(scheduleRafSync);
      targetRoRef.current = targetRo;
      if (targetRef.current) {
        attachTargetObserver(targetRef.current);
      }
    }

    let mo: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(() => {
        // Lightweight structural-only observer: defer re-check via debounced rAF without synchronous style reads
        scheduleDebouncedSync();
      });
      mo.observe(root, {
        childList: true,
        subtree: true,
      });
    }

    root.addEventListener('pointerdown', pickFromEvent, true);
    root.addEventListener('click', scheduleRafSync, true);
    root.addEventListener('scroll', onScrollCapture, true);
    root.addEventListener('scrollend', scheduleRafSync, true);
    window.addEventListener('resize', scheduleRafSync);

    // Initial sync once observers are attached
    scheduleRafSync();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      rootRo?.disconnect();
      targetRo?.disconnect();
      targetRoRef.current = null;
      observedTargetRef.current = null;
      observedChildRef.current = null;
      mo?.disconnect();
      root.removeEventListener('pointerdown', pickFromEvent, true);
      root.removeEventListener('click', scheduleRafSync, true);
      root.removeEventListener('scroll', onScrollCapture, true);
      root.removeEventListener('scrollend', scheduleRafSync, true);
      window.removeEventListener('resize', scheduleRafSync);
    };
  }, [rootRef, syncMetrics, attachTargetObserver]);

  const scrollSmart = (dir: -1 | 1) => {
    const el = resolveActiveTarget();
    if (!el) return;

    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    const currentTop = el.scrollTop;
    const gentleStep = Math.max(170, Math.round(el.clientHeight * 0.48));
    const maxLandmarkReach = Math.round(el.clientHeight * 0.85);
    const landmarks = collectLandmarks(el);

    let nextTop: number;
    if (dir === 1) {
      const nextLandmark = landmarks.find((l) => l.top > currentTop + 28);
      if (nextLandmark && nextLandmark.top - currentTop <= maxLandmarkReach) {
        nextTop = Math.min(maxScroll, nextLandmark.top);
      } else {
        nextTop = Math.min(maxScroll, currentTop + gentleStep);
      }
      // If very close to bottom, snap cleanly to bottom
      if (maxScroll - nextTop < 48) nextTop = maxScroll;
    } else {
      const prevLandmarks = landmarks.filter((l) => l.top < currentTop - 28);
      const prevLandmark = prevLandmarks[prevLandmarks.length - 1];
      if (prevLandmark && currentTop - prevLandmark.top <= maxLandmarkReach) {
        nextTop = Math.max(0, prevLandmark.top);
      } else {
        nextTop = Math.max(0, currentTop - gentleStep);
      }
      if (nextTop < 48) nextTop = 0;
    }

    el.scrollTo({ top: nextTop, behavior: getScrollBehavior('smooth') });
    window.setTimeout(syncMetrics, 550);
  };

  const scrollToEdge = (edge: 'top' | 'bottom') => {
    const el = resolveActiveTarget();
    if (!el) return;
    const top = edge === 'top' ? 0 : Math.max(0, el.scrollHeight - el.clientHeight);
    el.scrollTo({ top, behavior: getScrollBehavior('smooth') });
    window.setTimeout(syncMetrics, 550);
  };

  if (hidden || aiDrawerOpen || (!canScrollUp && !canScrollDown)) return null;

  return (
    <div
      style={{
        bottom: 'calc(1.75rem + env(safe-area-inset-bottom, 0px))',
      }}
      className="fixed z-30 right-[max(0.25rem,env(safe-area-inset-right,0px))] sm:right-[max(0.5rem,env(safe-area-inset-right,0px))] flex flex-col items-end gap-1"
      role="group"
      aria-label={contextLabel ? `Scroll controls for ${contextLabel}` : 'Active panel scroll controls'}
    >
      {collapsed ? (
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-expanded={false}
          title={
            contextLabel
              ? `Expand scroll controls (${contextLabel} · ${progressPct}%)`
              : `Expand scroll controls (${progressPct}%)`
          }
          aria-label={
            contextLabel ? `Expand scroll controls for ${contextLabel}` : 'Expand scroll controls'
          }
          className="cc-touch-target inline-flex items-center gap-1 rounded-full border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)]/88 px-2 py-1 text-[10px] font-mono text-[var(--cc-text-muted)] shadow-sm backdrop-blur-md transition-colors motion-reduce:transition-none hover:border-[var(--cc-border-strong)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]"
        >
          <ChevronsLeft className="w-3.5 h-3.5 shrink-0 opacity-75" aria-hidden="true" />
          <span className="tabular-nums">{progressPct}%</span>
        </button>
      ) : (
        <div className="cc-animate-fade flex flex-col items-center gap-0.5 rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)]/94 p-1 shadow-xl backdrop-blur-md">
          {/* Context label + progress percentage + touch-friendly minimize button */}
          <div className="w-full flex flex-col items-center gap-0.5 pb-0.5 border-b border-[var(--cc-border-subtle)]">
            {contextLabel && (
              <span
                className="text-[9.5px] font-mono uppercase tracking-wider text-[var(--cc-accent)] truncate max-w-[60px] px-0.5"
                title={`Active scroll pane: ${contextLabel}`}
              >
                {contextLabel}
              </span>
            )}
            <div className="w-full flex items-center justify-between gap-0.5 px-0.5">
              <span
                className="text-[10px] font-mono text-[var(--cc-text-muted)] tabular-nums"
                title={contextLabel ? `${contextLabel} · ${progressPct}%` : `Scroll ${progressPct}%`}
              >
                {progressPct}%
              </span>
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                aria-expanded={true}
                title="Minimize scroll controls"
                aria-label="Minimize scroll controls"
                className="cc-touch-target w-7 h-7 rounded-md flex items-center justify-center text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)] transition-colors motion-reduce:transition-none"
              >
                <ChevronsRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {canScrollUp && (
            <button
              type="button"
              onClick={() => scrollToEdge('top')}
              title="Jump to top"
              aria-label="Jump active panel to top"
              className="cc-touch-target w-9 h-8 rounded-lg flex items-center justify-center text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)] transition-colors motion-reduce:transition-none"
            >
              <ArrowUpToLine className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            disabled={!canScrollUp}
            onClick={() => scrollSmart(-1)}
            title="Scroll up to previous section or hunk"
            aria-label="Scroll up to previous section or hunk"
            className="cc-touch-target w-9 h-9 rounded-lg flex items-center justify-center text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)] disabled:opacity-30 transition-colors motion-reduce:transition-none"
          >
            <ChevronUp className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!canScrollDown}
            onClick={() => scrollSmart(1)}
            title="Scroll down to next section or hunk"
            aria-label="Scroll down to next section or hunk"
            className="cc-touch-target w-9 h-9 rounded-lg flex items-center justify-center text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)] disabled:opacity-30 transition-colors motion-reduce:transition-none"
          >
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          </button>
          {canScrollDown && (
            <button
              type="button"
              onClick={() => scrollToEdge('bottom')}
              title="Jump to bottom"
              aria-label="Jump active panel to bottom"
              className="cc-touch-target w-9 h-8 rounded-lg flex items-center justify-center text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)] transition-colors motion-reduce:transition-none"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
