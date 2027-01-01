import { useCallback, useEffect, useRef, useState } from 'react';
import { copyTextToClipboard } from '@/lib/clipboard';

export type CopyFeedbackStatus = 'idle' | 'copied' | 'error';

export function useCopyFeedback(label: string) {
  const [status, setStatus] = useState<CopyFeedbackStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const copy = useCallback(async (text: string) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const result = await copyTextToClipboard(text);
    if (result.ok) {
      setStatus('copied');
      setErrorMessage(null);
      timerRef.current = window.setTimeout(() => {
        setStatus('idle');
        timerRef.current = null;
      }, 1800);
      return true;
    }

    setStatus('error');
    setErrorMessage(result.error || 'Could not copy to clipboard');
    timerRef.current = window.setTimeout(() => {
      setStatus('idle');
      setErrorMessage(null);
      timerRef.current = null;
    }, 4000);
    return false;
  }, []);

  const announcement =
    status === 'copied'
      ? `${label} copied to clipboard.`
      : status === 'error'
        ? `Failed to copy ${label}: ${errorMessage ?? 'clipboard unavailable'}.`
        : '';

  return {
    status,
    copied: status === 'copied',
    errorMessage,
    announcement,
    copy,
  };
}
