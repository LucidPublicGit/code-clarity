import { useCallback, useEffect, useRef, useState } from 'react';

export interface FlowSplitterProps {
  orientation: 'horizontal' | 'vertical';
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  step?: number;
  largeStep?: number;
  valueText: string;
  ariaLabel: string;
  controlsId: string;
  onChange: (nextValue: number) => void;
  onResizeByDelta: (deltaPx: number) => void;
  className?: string;
}

export function FlowSplitter({
  orientation,
  value,
  min,
  max,
  defaultValue,
  step,
  largeStep,
  valueText,
  ariaLabel,
  controlsId,
  onChange,
  onResizeByDelta,
  className = '',
}: FlowSplitterProps) {
  const isHorizontal = orientation === 'horizontal';
  const resolvedStep = step ?? (isHorizontal ? 3 : 24);
  const resolvedLargeStep = largeStep ?? (isHorizontal ? 10 : 72);

  const [isDragging, setIsDragging] = useState(false);
  const onResizeByDeltaRef = useRef(onResizeByDelta);
  onResizeByDeltaRef.current = onResizeByDelta;

  const cleanupDragRef = useRef<(() => void) | null>(null);

  const clampValue = useCallback(
    (next: number) => Math.min(max, Math.max(min, next)),
    [min, max]
  );

  useEffect(() => {
    return () => {
      cleanupDragRef.current?.();
      cleanupDragRef.current = null;
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      cleanupDragRef.current?.();

      const activePointerId = e.pointerId;
      let lastCoord = isHorizontal ? e.clientY : e.clientX;
      setIsDragging(true);

      const prevUserSelect =
        typeof document !== 'undefined' ? document.body.style.userSelect : '';
      const prevCursor =
        typeof document !== 'undefined' ? document.body.style.cursor : '';

      if (typeof document !== 'undefined') {
        document.body.style.userSelect = 'none';
        document.body.style.cursor = isHorizontal ? 'row-resize' : 'col-resize';
      }

      const handlePointerMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== activePointerId) return;
        const currentCoord = isHorizontal ? moveEvent.clientY : moveEvent.clientX;
        const deltaPx = lastCoord - currentCoord;
        lastCoord = currentCoord;
        if (deltaPx !== 0) {
          onResizeByDeltaRef.current(deltaPx);
        }
      };

      const stopDrag = (endEvent?: PointerEvent) => {
        if (endEvent && endEvent.pointerId !== activePointerId) return;
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', stopDrag);
        window.removeEventListener('pointercancel', stopDrag);
        if (typeof document !== 'undefined') {
          document.body.style.userSelect = prevUserSelect;
          document.body.style.cursor = prevCursor;
        }
        cleanupDragRef.current = null;
        setIsDragging(false);
      };

      cleanupDragRef.current = stopDrag;
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', stopDrag);
      window.addEventListener('pointercancel', stopDrag);
    },
    [isHorizontal]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const delta = e.shiftKey ? resolvedLargeStep : resolvedStep;
      let handled = true;

      if (isHorizontal) {
        if (e.key === 'ArrowUp') {
          onChange(clampValue(value + delta));
        } else if (e.key === 'ArrowDown') {
          onChange(clampValue(value - delta));
        } else if (e.key === 'Home') {
          onChange(min);
        } else if (e.key === 'End') {
          onChange(max);
        } else if (e.key === 'Enter') {
          onChange(clampValue(defaultValue));
        } else {
          handled = false;
        }
      } else {
        if (e.key === 'ArrowLeft') {
          onChange(clampValue(value + delta));
        } else if (e.key === 'ArrowRight') {
          onChange(clampValue(value - delta));
        } else if (e.key === 'Home') {
          onChange(min);
        } else if (e.key === 'End') {
          onChange(max);
        } else if (e.key === 'Enter') {
          onChange(clampValue(defaultValue));
        } else {
          handled = false;
        }
      }

      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    [
      clampValue,
      defaultValue,
      isHorizontal,
      max,
      min,
      onChange,
      resolvedLargeStep,
      resolvedStep,
      value,
    ]
  );

  const handleDoubleClick = useCallback(() => {
    onChange(clampValue(defaultValue));
  }, [clampValue, defaultValue, onChange]);

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      aria-valuetext={valueText}
      aria-label={ariaLabel}
      aria-controls={controlsId}
      data-dragging={isDragging ? 'true' : 'false'}
      onPointerDown={handlePointerDown}
      onKeyDown={handleKeyDown}
      onDoubleClick={handleDoubleClick}
      title={`${ariaLabel} (drag, arrow keys, or double-click to reset)`}
      className={`group relative z-20 shrink-0 select-none touch-none flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[var(--cc-focus-ring)] focus-visible:outline-offset-[-1px] focus-visible:bg-[var(--cc-accent-soft)] ${
        isHorizontal
          ? "h-1.5 w-full cursor-row-resize border-y border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] hover:bg-[var(--cc-accent-soft)] before:content-[''] before:absolute before:inset-x-0 before:-top-[9px] before:-bottom-[9px]"
          : "w-1.5 h-full cursor-col-resize border-x border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] hover:bg-[var(--cc-accent-soft)] before:content-[''] before:absolute before:inset-y-0 before:-left-[9px] before:-right-[9px]"
      } ${isDragging ? 'bg-[var(--cc-accent-soft)]' : ''} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none rounded-full transition-all ${
          isHorizontal ? 'w-10 h-1' : 'h-10 w-1'
        } ${
          isDragging
            ? 'bg-[var(--cc-accent)] scale-110'
            : 'bg-[var(--cc-border-strong)] group-hover:bg-[var(--cc-accent)] group-focus-visible:bg-[var(--cc-accent)]'
        }`}
      />
    </div>
  );
}
