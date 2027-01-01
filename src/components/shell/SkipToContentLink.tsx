export interface SkipToContentLinkProps {
  targetId?: string;
  label?: string;
}

export function SkipToContentLink({
  targetId = 'main-content',
  label = 'Skip to main content',
}: SkipToContentLinkProps) {
  return (
    <a href={`#${targetId}`} className="cc-skip-link">
      {label}
    </a>
  );
}
