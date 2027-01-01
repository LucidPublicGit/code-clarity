/**
 * Shared validation helpers for VCS arguments (Git refs/ranges, Perforce changelists,
 * and GitHub PR references) to prevent CLI option injection and path-traversal hazards.
 */

const MAX_VCS_REF_LENGTH = 256;
const MAX_GITHUB_PR_LENGTH = 512;
const CONTROL_OR_WHITESPACE_RE = /[\u0000-\u0020\u007f]|\s/;
const SAFE_VCS_REF_SEGMENT_RE = /^[A-Za-z0-9._/@^~:+={}-]+$/;
const P4_CHANGE_RE = /^(?:\d{1,12}|default)$/i;
const GITHUB_PR_NUMBER_RE = /^\d{1,10}$/;
const GITHUB_PR_URL_RE =
  /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d{1,10})(?:\/(?:files|commits|checks))?(?:[?#][A-Za-z0-9_=&%./-]*)?$/i;

function isValidRefSegment(segment: string): boolean {
  if (
    !segment ||
    segment === '.' ||
    segment.startsWith('-') ||
    segment.startsWith('/') ||
    segment.endsWith('/')
  ) {
    return false;
  }
  if (segment.includes('..') || segment.includes('//') || segment.includes('\\')) {
    return false;
  }
  if (!SAFE_VCS_REF_SEGMENT_RE.test(segment)) {
    return false;
  }
  const parts = segment.split('/');
  if (parts.some((part) => part === '' || part === '.')) {
    return false;
  }
  return true;
}

/**
 * Validates a Git ref / revision range or Perforce connection/workspace identifier:
 * - Non-empty, max 256 characters.
 * - No leading `-` (prevents CLI option injection).
 * - No control characters, NUL bytes, whitespace, backslashes, or shell metacharacters.
 * - Rejects `..` path traversal hazards (`../foo`, `foo/../bar`, `..`, `...`) while
 *   allowing standard Git two-dot and three-dot revision ranges (`HEAD~1..HEAD`, `a...b`).
 */
export function isSafeVcsRef(value: string): boolean {
  if (typeof value !== 'string') return false;
  if (value.length === 0 || value.length > MAX_VCS_REF_LENGTH) return false;
  if (value.startsWith('-')) return false;
  if (CONTROL_OR_WHITESPACE_RE.test(value)) return false;
  if (value.includes('\\')) return false;

  if (value.includes('..')) {
    if (/\.{4,}/.test(value)) return false;
    const rangeMatches = value.match(/\.{2,3}/g);
    if (!rangeMatches || rangeMatches.length !== 1) return false;

    const op = rangeMatches[0];
    const opIdx = value.indexOf(op);
    const left = value.slice(0, opIdx);
    const right = value.slice(opIdx + op.length);
    if (!left || !right) return false;
    return isValidRefSegment(left) && isValidRefSegment(right);
  }

  return isValidRefSegment(value);
}

/**
 * Validates a Perforce changelist identifier: 1–12 digits (`^\d{1,12}$`) or `'default'`.
 */
export function isSafeP4Change(value: string): boolean {
  if (typeof value !== 'string') return false;
  if (CONTROL_OR_WHITESPACE_RE.test(value)) return false;
  return P4_CHANGE_RE.test(value);
}

export interface ParsedGitHubPrUrl {
  owner: string;
  repo: string;
  number: string;
}

/**
 * Parses an `https://github.com/<owner>/<repo>/pull/<number>` URL into its
 * components, returning `null` for non-HTTPS URLs, invalid hosts, path traversal
 * segments, or non-PR URLs.
 */
export function parseGitHubPrUrl(input: string): ParsedGitHubPrUrl | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_GITHUB_PR_LENGTH) return null;
  if (CONTROL_OR_WHITESPACE_RE.test(trimmed)) return null;

  const urlMatch = trimmed.match(GITHUB_PR_URL_RE);
  if (!urlMatch) return null;

  const owner = urlMatch[1];
  const repo = urlMatch[2];
  const number = urlMatch[3];
  if (owner === '.' || owner === '..' || repo === '.' || repo === '..') {
    return null;
  }
  return { owner, repo, number };
}

/**
 * Validates a GitHub PR reference: either a numeric PR number (`123`) or an
 * `https://github.com/<owner>/<repo>/pull/<number>` URL, with no leading `-`
 * or shell metacharacters.
 */
export function isSafeGithubPr(value: string): boolean {
  if (typeof value !== 'string') return false;
  if (value.length === 0 || value.length > MAX_GITHUB_PR_LENGTH) return false;
  if (value.startsWith('-')) return false;
  if (CONTROL_OR_WHITESPACE_RE.test(value)) return false;

  if (GITHUB_PR_NUMBER_RE.test(value)) {
    return true;
  }

  return parseGitHubPrUrl(value) !== null;
}

/**
 * Trims and validates a VCS ref / target / parameter, throwing an `Error` if unsafe.
 */
export function assertSafeVcsRef(value: string, label = 'VCS ref'): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) {
    throw new Error(`Invalid ${label}: must be a non-empty string.`);
  }
  if (trimmed.startsWith('-')) {
    throw new Error(`Invalid ${label} "${trimmed}": cannot start with "-".`);
  }
  if (!isSafeVcsRef(trimmed)) {
    throw new Error(`Invalid ${label} "${trimmed}".`);
  }
  return trimmed;
}

/**
 * Trims and validates a Perforce changelist identifier, throwing an `Error` if unsafe.
 */
export function assertSafeP4Change(value: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!isSafeP4Change(trimmed)) {
    throw new Error('Invalid Perforce changelist number.');
  }
  return trimmed;
}

/**
 * Trims and validates a GitHub PR reference, throwing an `Error` if unsafe.
 */
export function assertSafeGithubPr(value: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) {
    throw new Error('Invalid GitHub PR reference: must be a non-empty string.');
  }
  if (trimmed.startsWith('-')) {
    throw new Error(`Invalid PR reference "${trimmed}": cannot start with "-".`);
  }
  if (!isSafeGithubPr(trimmed)) {
    throw new Error(`Invalid GitHub PR reference "${trimmed}".`);
  }
  return trimmed;
}
