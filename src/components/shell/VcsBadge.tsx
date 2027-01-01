import { FileText, GitBranch, Server, type LucideIcon } from 'lucide-react';
import type { VcsType } from '@shared/schema';
import { cn } from '@/lib/cn';

export interface VcsDisplayMeta {
  label: 'Git' | 'Perforce' | 'Diff';
  shortLabel: 'Git' | 'P4' | 'Diff';
  Icon: LucideIcon;
  toneClasses: string;
  iconColorClass: string;
}

const VCS_DISPLAY_META: Record<VcsType, VcsDisplayMeta> = {
  git: {
    label: 'Git',
    shortLabel: 'Git',
    Icon: GitBranch,
    toneClasses:
      'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]',
    iconColorClass: 'text-[var(--cc-accent)]',
  },
  perforce: {
    label: 'Perforce',
    shortLabel: 'P4',
    Icon: Server,
    toneClasses:
      'border-[var(--cc-violet-border)] bg-[var(--cc-violet-soft)] text-[var(--cc-violet)]',
    iconColorClass: 'text-[var(--cc-violet)]',
  },
  diff: {
    label: 'Diff',
    shortLabel: 'Diff',
    Icon: FileText,
    toneClasses:
      'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)]',
    iconColorClass: 'text-[var(--cc-text-secondary)]',
  },
};

export function getVcsDisplayMeta(type: VcsType): VcsDisplayMeta {
  return VCS_DISPLAY_META[type] ?? VCS_DISPLAY_META.diff;
}

export interface VcsBadgeProps {
  type: VcsType;
  compact?: boolean;
  className?: string;
}

export function VcsBadge({ type, compact = false, className }: VcsBadgeProps) {
  const { label, shortLabel, Icon, toneClasses, iconColorClass } = getVcsDisplayMeta(type);
  const hasDistinctShortLabel = shortLabel !== label;

  return (
    <span
      title={label}
      className={cn(
        'inline-flex items-center gap-1 rounded-md border font-mono font-medium leading-none whitespace-nowrap shrink-0 select-none',
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]',
        toneClasses,
        className
      )}
    >
      <Icon
        className={cn(compact ? 'w-3 h-3' : 'w-3.5 h-3.5', 'shrink-0', iconColorClass)}
        aria-hidden="true"
      />
      {!hasDistinctShortLabel ? (
        <span>{label}</span>
      ) : compact ? (
        <>
          <span aria-hidden="true">{shortLabel}</span>
          <span className="sr-only">{label}</span>
        </>
      ) : (
        <>
          <span aria-hidden="true" className="sm:hidden">{shortLabel}</span>
          <span className="sr-only sm:not-sr-only">{label}</span>
        </>
      )}
    </span>
  );
}
