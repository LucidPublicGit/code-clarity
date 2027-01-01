import type { ReactElement, ReactNode } from 'react';
import { Tooltip } from '@base-ui/react/tooltip';
import { cn } from '@/lib/cn';

export interface ClarityTooltipProviderProps {
  children: ReactNode;
  delay?: number;
  closeDelay?: number;
  timeout?: number;
}

export function ClarityTooltipProvider({
  children,
  delay = 260,
  closeDelay,
  timeout,
}: ClarityTooltipProviderProps) {
  return (
    <Tooltip.Provider delay={delay} closeDelay={closeDelay} timeout={timeout}>
      {children}
    </Tooltip.Provider>
  );
}

export interface ClarityTooltipProps {
  label: string;
  shortcut?: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  children: ReactElement;
}

export function ClarityTooltip({
  label,
  shortcut,
  side = 'bottom',
  children,
}: ClarityTooltipProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner side={side} sideOffset={6} className="z-[90]">
          <Tooltip.Popup
            className={cn(
              'cc-animate-fade pointer-events-none select-none',
              'inline-flex items-center gap-1.5 max-w-xs px-2.5 py-1.5 rounded-lg',
              'border border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)]',
              'text-[11px] font-medium leading-snug text-[var(--cc-text-primary)] shadow-xl'
            )}
          >
            <span>{label}</span>
            {shortcut && (
              <kbd className="cc-kbd cc-desktop-kbd shrink-0 text-[10px] leading-none">
                {shortcut}
              </kbd>
            )}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
