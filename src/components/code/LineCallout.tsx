import { Activity, AlertTriangle, Info, Radio } from 'lucide-react';
import type { InlineAnnotation } from '@shared/schema';

export type LineCalloutTone = NonNullable<InlineAnnotation['tone']>;

interface LineCalloutToneMeta {
  label: string;
  description: string;
  Icon: typeof Info;
  borderClass: string;
  surfaceTint: string;
  chipClass: string;
}

export const LINE_CALLOUT_TONE_META: Record<LineCalloutTone, LineCalloutToneMeta> = {
  info: {
    label: 'Note',
    description: 'Walkthrough explanation',
    Icon: Info,
    borderClass: 'border-[var(--cc-accent-border)]',
    surfaceTint: 'var(--cc-accent-soft)',
    chipClass:
      'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)]',
  },
  mutated: {
    label: 'State',
    description: 'Runtime state change',
    Icon: Activity,
    borderClass: 'border-[var(--cc-positive-border)]',
    surfaceTint: 'var(--cc-positive-soft)',
    chipClass:
      'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)]',
  },
  warning: {
    label: 'Caution',
    description: 'Guard or invariant',
    Icon: AlertTriangle,
    borderClass: 'border-[var(--cc-signal-border)]',
    surfaceTint: 'var(--cc-signal-soft)',
    chipClass:
      'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]',
  },
  net: {
    label: 'Network',
    description: 'Wire payload or replication',
    Icon: Radio,
    borderClass: 'border-[var(--cc-violet-border)]',
    surfaceTint: 'var(--cc-violet-soft)',
    chipClass:
      'bg-[var(--cc-violet-soft)] border-[var(--cc-violet-border)] text-[var(--cc-violet)]',
  },
};

export function normalizeLineCalloutTone(tone?: string): LineCalloutTone {
  if (tone === 'mutated' || tone === 'warning' || tone === 'net' || tone === 'info') {
    return tone;
  }
  return 'info';
}

export interface LineCalloutProps {
  label: string;
  tone?: string;
  lineNumber?: number;
  compact?: boolean;
}

/**
 * Anchored runtime walkthrough callout rendered above the code line it explains.
 * Styled as a slim UI callout card (sans-serif, semantic tone chip, and downward
 * pointer caret) rather than a `//` source-code comment. The line number is kept
 * in the accessible `aria-label` rather than duplicated visually in the chip.
 */
export function LineCallout({
  label,
  tone,
  lineNumber,
  compact = false,
}: LineCalloutProps) {
  const normalizedTone = normalizeLineCalloutTone(tone);
  const meta = LINE_CALLOUT_TONE_META[normalizedTone];
  const { Icon } = meta;

  const surfaceTintStyle = {
    backgroundImage: `linear-gradient(${meta.surfaceTint}, ${meta.surfaceTint})`,
  };

  return (
    <span
      role="note"
      data-line-callout={normalizedTone}
      data-callout-line={lineNumber}
      data-callout-placement="above"
      aria-label={
        lineNumber !== undefined
          ? `${meta.label} for line ${lineNumber}: ${label}`
          : `${meta.label}: ${label}`
      }
      style={surfaceTintStyle}
      className={`relative my-0.5 inline-flex items-center gap-1.5 max-w-full whitespace-normal break-words rounded-md border bg-[var(--cc-callout-bg)] shadow-xs font-sans leading-snug ${meta.borderClass} ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-[11.5px]'
      }`}
    >
      {/* Downward pointer caret visually anchoring this callout to the code line below */}
      <span
        aria-hidden="true"
        style={surfaceTintStyle}
        className={`pointer-events-none absolute -bottom-[4.5px] left-3 w-2 h-2 rotate-45 bg-[var(--cc-callout-bg)] border-r border-b ${meta.borderClass}`}
      />
      <span
        className={`inline-flex items-center gap-1 shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide leading-none ${meta.chipClass}`}
      >
        <Icon className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
        <span>{meta.label}</span>
      </span>
      <span className="text-[var(--cc-text-primary)] font-medium tabular-nums">{label}</span>
    </span>
  );
}
