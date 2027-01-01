import { AlertDialog } from '@base-ui/react/alert-dialog';
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertTriangle, X } from 'lucide-react';
import { cn } from '@/lib/cn';

const iconToneVariants = cva(
  'shrink-0 w-9 h-9 rounded-lg border flex items-center justify-center',
  {
    variants: {
      tone: {
        warning:
          'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]',
        signal:
          'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]',
        danger:
          'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]',
        accent:
          'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)]',
        positive:
          'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)]',
      },
    },
    defaultVariants: {
      tone: 'warning',
    },
  }
);

const confirmToneVariants = cva(
  'cc-touch-pill px-3.5 py-1.5 rounded-lg text-xs transition-opacity',
  {
    variants: {
      tone: {
        warning:
          'border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] hover:opacity-90 font-semibold',
        signal:
          'border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] hover:opacity-90 font-semibold',
        danger:
          'border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] text-[var(--cc-danger)] hover:opacity-90 font-semibold',
        accent: 'cc-btn-primary',
        positive:
          'border border-[var(--cc-positive-border)] bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] hover:opacity-90 font-semibold',
      },
    },
    defaultVariants: {
      tone: 'warning',
    },
  }
);

export type ConfirmDialogTone = NonNullable<VariantProps<typeof confirmToneVariants>['tone']>;

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmDialogTone;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'warning',
  secondaryAction,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onCancel();
      }}
    >
      {open && (
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="cc-animate-fade fixed inset-0 z-[75] bg-[var(--cc-scrim)] backdrop-blur-[2px]" />
          <AlertDialog.Popup
            className={cn(
              'cc-animate-modal fixed left-1/2 top-1/2 z-[75] -translate-x-1/2 -translate-y-1/2',
              'w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--cc-border-default)]',
              'bg-[var(--cc-bg-surface)] text-[var(--cc-text-primary)] shadow-2xl p-5 space-y-4 outline-none focus-visible:outline-2 focus-visible:outline-[var(--cc-focus-ring)] focus-visible:outline-offset-2'
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className={cn(iconToneVariants({ tone }))} aria-hidden="true">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="space-y-1 min-w-0">
                  <AlertDialog.Title className="font-display text-sm font-semibold text-[var(--cc-text-primary)]">
                    {title}
                  </AlertDialog.Title>
                  <AlertDialog.Description className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
                    {description}
                  </AlertDialog.Description>
                </div>
              </div>
              <button
                type="button"
                onClick={onCancel}
                aria-label="Close confirmation dialog"
                className="cc-touch-target min-w-6 min-h-6 inline-flex items-center justify-center p-1 rounded-md text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)] transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-[var(--cc-border-subtle)]">
              {secondaryAction && (
                <button
                  type="button"
                  onClick={secondaryAction.onClick}
                  className="cc-btn-secondary cc-touch-pill px-3 py-1.5 text-xs mr-auto"
                >
                  {secondaryAction.label}
                </button>
              )}
              <button
                type="button"
                onClick={onCancel}
                className="cc-btn-secondary cc-touch-pill px-3.5 py-1.5 text-xs"
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className={cn(confirmToneVariants({ tone }))}
              >
                {confirmLabel}
              </button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      )}
    </AlertDialog.Root>
  );
}
