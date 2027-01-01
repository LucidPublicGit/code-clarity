import { useEffect, useState } from 'react';

export function useIsDesktop(query = '(min-width: 1024px)'): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, [query]);

  return isDesktop;
}

/**
 * Automatically collapses the left rail when viewport width drops below `breakpointPx`
 * while both left and right rails are simultaneously open, protecting the center pane.
 */
export function useCompactRailCollapse(
  showLeftRail: boolean,
  showRightRail: boolean,
  onCollapseLeft: () => void,
  breakpointPx = 1280
): void {
  useEffect(() => {
    if (typeof window === 'undefined' || !showLeftRail || !showRightRail) return;
    const collapseIfSqueezed = () => {
      if (window.innerWidth < breakpointPx) {
        onCollapseLeft();
      }
    };
    collapseIfSqueezed();
    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia(`(min-width: ${breakpointPx}px)`)
        : null;
    const onMediaChange = (e: MediaQueryListEvent) => {
      if (!e.matches) {
        onCollapseLeft();
      }
    };
    window.addEventListener('resize', collapseIfSqueezed);
    mql?.addEventListener?.('change', onMediaChange);
    return () => {
      window.removeEventListener('resize', collapseIfSqueezed);
      mql?.removeEventListener?.('change', onMediaChange);
    };
  }, [showLeftRail, showRightRail, onCollapseLeft, breakpointPx]);
}
