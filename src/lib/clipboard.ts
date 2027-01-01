/**
 * Resilient clipboard helper that reports real success/failure instead of silently swallowing errors.
 */

export interface CopyResult {
  ok: boolean;
  error?: string;
}

export async function copyTextToClipboard(text: string): Promise<CopyResult> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return { ok: true };
    }
  } catch (err) {
    // Fall through to legacy textarea copy fallback before failing.
    const fallbackOk = legacyExecCommandCopy(text);
    if (fallbackOk) return { ok: true };
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Clipboard permission denied',
    };
  }

  if (legacyExecCommandCopy(text)) {
    return { ok: true };
  }
  return { ok: false, error: 'Clipboard API unavailable in this browser context' };
}

function legacyExecCommandCopy(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
