import type { CodeAnchor } from '@shared/schema';

export function formatCodeAnchorLabel(anchor: CodeAnchor): string {
  if (anchor.label?.trim()) return anchor.label.trim();
  if (anchor.filePath) {
    const base = anchor.filePath.split(/[/\\]/).pop() || anchor.filePath;
    if (anchor.startLine && anchor.endLine && anchor.endLine !== anchor.startLine) {
      return `${base}:${anchor.startLine}-${anchor.endLine}`;
    }
    if (anchor.startLine) return `${base}:${anchor.startLine}`;
    return base;
  }
  return 'Jump to code';
}
