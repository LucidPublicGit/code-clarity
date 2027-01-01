import { useEffect, useState } from 'react';

export interface NumericDraftInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number | undefined;
  onCommit: (next: number | undefined) => void;
  allowUndefined?: boolean;
}

export function NumericDraftInput({
  value,
  onCommit,
  allowUndefined = false,
  ...rest
}: NumericDraftInputProps) {
  const [draft, setDraft] = useState<string>(value === undefined ? '' : String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(value === undefined ? '' : String(value));
    }
  }, [value, focused]);

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        rest.onFocus?.(e);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const trimmed = raw.trim();
        if (trimmed === '') {
          if (allowUndefined) {
            onCommit(undefined);
          }
          return;
        }
        if (trimmed === '-' || trimmed === '.' || trimmed === '-.') {
          return;
        }
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed)) {
          onCommit(parsed);
        }
      }}
      onBlur={(e) => {
        setFocused(false);
        const trimmed = draft.trim();
        if (trimmed === '') {
          if (allowUndefined) {
            onCommit(undefined);
            setDraft('');
          } else {
            setDraft(value === undefined ? '0' : String(value));
          }
        } else {
          const parsed = Number(trimmed);
          if (Number.isFinite(parsed)) {
            onCommit(parsed);
            setDraft(String(parsed));
          } else {
            setDraft(value === undefined ? '' : String(value));
          }
        }
        rest.onBlur?.(e);
      }}
    />
  );
}
