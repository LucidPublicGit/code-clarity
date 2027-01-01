import { useCallback } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { toast as sonnerToast, Toaster } from 'sonner';

export type ToastTone =
  | 'info'
  | 'success'
  | 'error'
  | 'neutral'
  | 'positive'
  | 'danger'
  | 'signal';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ShowToastOptions {
  action?: ToastAction;
  duration?: number;
}

export type ShowToastFn = (
  message: string,
  tone?: ToastTone,
  options?: ShowToastOptions
) => void;

export interface ToastState {
  message: string;
  tone: ToastTone;
}

export function useToast(durationMs = 3600) {
  const dismissToast = useCallback((id?: string | number) => {
    sonnerToast.dismiss(id);
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'info', toastOptions?: ShowToastOptions) => {
      const options = {
        duration:
          toastOptions?.duration ??
          (toastOptions?.action ? Math.max(durationMs, 5000) : durationMs),
        ...(toastOptions?.action
          ? {
              action: {
                label: toastOptions.action.label,
                onClick: toastOptions.action.onClick,
              },
            }
          : {}),
      };
      switch (tone) {
        case 'positive':
        case 'success':
          sonnerToast.success(message, options);
          break;
        case 'danger':
        case 'error':
          sonnerToast.error(message, options);
          break;
        case 'signal':
          sonnerToast.warning(message, options);
          break;
        case 'info':
          sonnerToast.info(message, options);
          break;
        case 'neutral':
        default:
          sonnerToast(message, options);
          break;
      }
    },
    [durationMs]
  );

  return { showToast, dismissToast };
}

export interface ToastBannerProps {
  theme?: 'light' | 'dark';
}

export function ClarityToaster({ theme = 'dark' }: ToastBannerProps) {
  return (
    <Toaster
      theme={theme === 'light' ? 'light' : 'dark'}
      position="bottom-center"
      closeButton
      offset="calc(2.5rem + env(safe-area-inset-bottom, 0px))"
      mobileOffset="calc(2.5rem + env(safe-area-inset-bottom, 0px))"
      icons={{
        success: <CheckCircle2 className="w-3.5 h-3.5 text-[var(--cc-positive)] shrink-0" />,
        error: <AlertCircle className="w-3.5 h-3.5 text-[var(--cc-danger)] shrink-0" />,
        warning: <AlertTriangle className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0" />,
        info: <Info className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            '!bg-[var(--cc-bg-elevated)] !text-[var(--cc-text-primary)] !border !border-[var(--cc-border-strong)] !rounded-xl !shadow-2xl !text-xs !font-medium !font-[var(--font-sans)]',
          success: '!border-[var(--cc-positive-border)] !text-[var(--cc-positive)]',
          error: '!border-[var(--cc-danger-border)] !text-[var(--cc-danger)]',
          warning: '!border-[var(--cc-signal-border)] !text-[var(--cc-signal)]',
          info: '!border-[var(--cc-accent-border)] !text-[var(--cc-text-primary)]',
          closeButton:
            '!bg-[var(--cc-bg-surface)] !border-[var(--cc-border-default)] !text-[var(--cc-text-muted)] hover:!text-[var(--cc-text-primary)] hover:!bg-[var(--cc-bg-hover)]',
          actionButton:
            '!bg-[var(--cc-accent-soft)] !text-[var(--cc-accent)] !border !border-[var(--cc-accent-border)] !rounded-md !font-semibold !text-[11px] !px-2 !py-1 hover:!opacity-90',
        },
      }}
    />
  );
}

export const ToastBanner = ClarityToaster;
