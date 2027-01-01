/**
 * Path display helpers shared across web UI, standalone viewer, CLI, and server.
 */

/** Return the final path segment (basename) for either POSIX or Windows paths. */
export function baseName(filePath: string): string {
  if (!filePath) return '';
  const normalized = filePath.replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

/** Alias for `baseName` matching existing call sites. */
export function shortName(filePath: string): string {
  return baseName(filePath);
}

/** Return the directory prefix of a path (or empty string if at root). */
export function dirName(filePath: string): string {
  if (!filePath) return '';
  const normalized = filePath.replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = normalized.lastIndexOf('/');
  return idx > 0 ? normalized.slice(0, idx) : '';
}
