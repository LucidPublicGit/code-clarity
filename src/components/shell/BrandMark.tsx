export interface BrandMarkProps {
  title?: string;
  subtitle?: string;
  titleClassName?: string;
}

export function BrandMark({
  title = 'Code Clarity',
  subtitle,
  titleClassName = 'hidden xl:inline',
}: BrandMarkProps) {
  return (
    <div className="flex items-center gap-2 shrink-0">
      <div
        className="w-7 h-7 rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] flex items-center justify-center shadow-xs"
        aria-hidden="true"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 18 18"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M9 2L15.5 5.75V12.25L9 16L2.5 12.25V5.75L9 2Z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            d="M9 2V9M9 9L15.5 5.75M9 9L2.5 5.75"
            stroke="var(--cc-accent)"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <circle cx="9" cy="9" r="1.6" fill="var(--cc-signal)" />
        </svg>
      </div>
      <div className="flex flex-col leading-none">
        <span
          className={`font-display font-semibold text-sm tracking-tight text-[var(--cc-text-primary)] ${titleClassName}`}
        >
          {title}
        </span>
        {subtitle && (
          <span className="text-[10px] text-[var(--cc-text-muted)] mt-0.5">{subtitle}</span>
        )}
      </div>
    </div>
  );
}
