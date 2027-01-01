import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseUnifiedDiff } from '../shared/diffParser';
import type { ClarityDocument } from '../shared/schema';
import {
  assertSafeGithubPr,
  assertSafeP4Change,
  assertSafeVcsRef,
  parseGitHubPrUrl,
} from '../shared/vcsArgs';
import {
  HttpError,
  checkBinary,
  fetchSafeGitHubText,
  sanitizeUpstreamError,
} from './security';

const execFileAsync = promisify(execFile);

const VCS_MAX_BUFFER = 25 * 1024 * 1024;
const GIT_DIFF_TIMEOUT_MS = 20_000;
const GIT_META_TIMEOUT_MS = 3_000;
const P4_DIFF_TIMEOUT_MS = 25_000;
const GH_DIFF_TIMEOUT_MS = 25_000;
const GH_META_TIMEOUT_MS = 15_000;
const GITHUB_FETCH_TIMEOUT_MS = 20_000;

export interface GitDiffRunOptions {
  repoPath: string;
  target?: string;
  title?: string;
  author?: string;
}

export interface PerforceDiffRunOptions {
  cwd: string;
  changelist?: string;
  port?: string;
  client?: string;
  user?: string;
  title?: string;
  author?: string;
}

export interface GitHubPrDiffRunOptions {
  prUrlOrNumber: string;
  cwd: string;
  title?: string;
  author?: string;
}

function isAbortOrTimeoutError(err: unknown): boolean {
  return err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
}

export async function runGitDiffDocument(options: GitDiffRunOptions): Promise<ClarityDocument> {
  const repoPath = path.resolve(options.repoPath);
  const target = assertSafeVcsRef(options.target || 'HEAD', 'git target');

  let gitArgs: string[];
  if (target === 'staged') {
    gitArgs = ['-C', repoPath, 'diff', '--cached', '--unified=6', '--'];
  } else if (target === 'unstaged') {
    gitArgs = ['-C', repoPath, 'diff', '--unified=6', '--'];
  } else if (target.includes('..')) {
    gitArgs = ['-C', repoPath, 'diff', '--unified=6', target, '--'];
  } else {
    gitArgs = ['-C', repoPath, 'show', '--unified=6', target, '--'];
  }

  const { stdout } = await execFileAsync('git', gitArgs, {
    maxBuffer: VCS_MAX_BUFFER,
    timeout: GIT_DIFF_TIMEOUT_MS,
    shell: false,
  });

  if (!stdout.trim()) {
    throw new Error(`No diff output returned for git target "${target}" in ${repoPath}.`);
  }

  let branchName = '';
  try {
    const branchOut = await execFileAsync(
      'git',
      ['-C', repoPath, 'rev-parse', '--abbrev-ref', 'HEAD'],
      { timeout: GIT_META_TIMEOUT_MS, shell: false }
    );
    branchName = branchOut.stdout.trim();
  } catch {
    // ignore detached HEAD or non-branch ref
  }

  let author = options.author;
  if (!author && target !== 'staged' && target !== 'unstaged' && !target.includes('..')) {
    try {
      const authorOut = await execFileAsync(
        'git',
        ['-C', repoPath, 'show', '-s', '--format=%an', target, '--'],
        { timeout: GIT_META_TIMEOUT_MS, shell: false }
      );
      author = authorOut.stdout.trim() || undefined;
    } catch {
      // ignore author lookup failure
    }
  }

  const repoName = path.basename(repoPath);
  return parseUnifiedDiff(stdout, {
    vcsType: 'git',
    changelistId: target,
    title: options.title || `Git ${target} (${repoName})`,
    author,
    repoName,
    branchOrStream: branchName || undefined,
  });
}

export function parseZtagOpenedDepotFiles(raw: string): string[] {
  const files: string[] = [];
  const seen = new Set<string>();
  for (const line of raw.split(/\r?\n/)) {
    const match = /^\.\.\.\s+depotFile\s+(.+)$/.exec(line.trim());
    if (match) {
      const depotPath = match[1].trim();
      if (depotPath && depotPath.startsWith('//') && !seen.has(depotPath)) {
        seen.add(depotPath);
        files.push(depotPath);
      }
    }
  }
  return files;
}

export async function runPerforceDiffDocument(
  options: PerforceDiffRunOptions
): Promise<ClarityDocument> {
  const rawCl = (options.changelist || '').trim();
  const rawPort = options.port?.trim();
  const rawClient = options.client?.trim();
  const rawUser = options.user?.trim();

  const port = rawPort ? assertSafeVcsRef(rawPort, 'Perforce port') : undefined;
  const client = rawClient ? assertSafeVcsRef(rawClient, 'Perforce client') : undefined;
  const user = rawUser ? assertSafeVcsRef(rawUser, 'Perforce user') : undefined;
  const cl = rawCl ? assertSafeP4Change(rawCl) : '';
  const isNamedCl = Boolean(cl && cl.toLowerCase() !== 'default');
  const cwd = path.resolve(options.cwd);

  const globalArgs: string[] = [];
  if (port) globalArgs.push('-p', port);
  if (client) globalArgs.push('-c', client);
  if (user) globalArgs.push('-u', user);

  const cmdArgs = isNamedCl
    ? [...globalArgs, 'describe', '-du', cl]
    : [...globalArgs, 'diff', '-du'];

  let stdout = '';
  let describeHeader = '';
  try {
    const res = await execFileAsync('p4', cmdArgs, {
      cwd,
      maxBuffer: VCS_MAX_BUFFER,
      timeout: P4_DIFF_TIMEOUT_MS,
      shell: false,
    });
    stdout = res.stdout;
    if (isNamedCl) describeHeader = res.stdout;
  } catch (err) {
    if (!isNamedCl) throw err;
  }

  // Pending shelved CLs have no committed diff under `p4 describe -du`; retry with `-S -du`.
  if (isNamedCl && (!stdout.trim() || !stdout.includes('==== '))) {
    try {
      const shelvedRes = await execFileAsync('p4', [...globalArgs, 'describe', '-S', '-du', cl], {
        cwd,
        maxBuffer: VCS_MAX_BUFFER,
        timeout: P4_DIFF_TIMEOUT_MS,
        shell: false,
      });
      if (shelvedRes.stdout.trim() && shelvedRes.stdout.includes('==== ')) {
        stdout = shelvedRes.stdout;
      }
    } catch {
      // Keep original stdout / fall through to pending unshelved fallback below
    }
  }

  // Pending unshelved numbered CLs have neither committed nor shelved diffs under `p4 describe`;
  // list opened files in that CL and diff them directly with `p4 diff -du`.
  if (isNamedCl && (!stdout.trim() || !stdout.includes('==== '))) {
    try {
      const openedRes = await execFileAsync(
        'p4',
        [...globalArgs, '-ztag', 'opened', '-c', cl],
        {
          cwd,
          maxBuffer: VCS_MAX_BUFFER,
          timeout: P4_DIFF_TIMEOUT_MS,
          shell: false,
        }
      );
      const depotFiles = parseZtagOpenedDepotFiles(openedRes.stdout);
      if (depotFiles.length > 0) {
        const diffRes = await execFileAsync(
          'p4',
          [...globalArgs, 'diff', '-du', ...depotFiles],
          {
            cwd,
            maxBuffer: VCS_MAX_BUFFER,
            timeout: P4_DIFF_TIMEOUT_MS,
            shell: false,
          }
        );
        if (diffRes.stdout.trim()) {
          stdout = describeHeader.trim()
            ? `${describeHeader.trimEnd()}\n${diffRes.stdout}`
            : diffRes.stdout;
        }
      }
    } catch {
      // Fall through to empty check below
    }
  }

  if (!stdout.trim()) {
    throw new Error(
      `No diff output returned from p4 ${isNamedCl ? `describe -du ${cl} (or -S -du / opened diff)` : 'diff -du'}. Check P4PORT/P4CLIENT or opened/shelved files.`
    );
  }

  return parseUnifiedDiff(stdout, {
    vcsType: 'perforce',
    changelistId: isNamedCl ? `CL #${cl}` : 'Pending Default CL',
    title: options.title || (isNamedCl ? `Perforce CL #${cl}` : 'Perforce Pending Changes'),
    author: options.author,
    repoName: client || path.basename(cwd),
  });
}

export async function runGitHubPrDiffDocument(
  options: GitHubPrDiffRunOptions
): Promise<ClarityDocument> {
  const prRef = assertSafeGithubPr(options.prUrlOrNumber);
  const cwd = path.resolve(options.cwd);
  const parsedUrl = parseGitHubPrUrl(prRef);

  let rawDiff = '';
  let prTitle: string | undefined;
  let prAuthor: string | undefined;
  let prHeadRef: string | undefined;
  let prNumber: string | undefined = parsedUrl?.number;
  let repoName: string | undefined = parsedUrl
    ? `${parsedUrl.owner}/${parsedUrl.repo}`
    : path.basename(cwd);
  let ghError = '';

  const ghInstalled = await checkBinary('gh');
  if (ghInstalled) {
    try {
      const diffRes = await execFileAsync('gh', ['pr', 'diff', prRef], {
        cwd,
        maxBuffer: VCS_MAX_BUFFER,
        timeout: GH_DIFF_TIMEOUT_MS,
        shell: false,
      });
      rawDiff = diffRes.stdout;

      try {
        const viewRes = await execFileAsync(
          'gh',
          ['pr', 'view', prRef, '--json', 'title,body,author,headRefName,number,url'],
          { cwd, timeout: GH_META_TIMEOUT_MS, shell: false }
        );
        const meta = JSON.parse(viewRes.stdout) as {
          title?: string;
          author?: { login?: string; name?: string };
          headRefName?: string;
          number?: number;
          url?: string;
        };
        if (meta.title) prTitle = meta.title;
        if (meta.author?.name || meta.author?.login) {
          prAuthor = meta.author.name || meta.author.login;
        }
        if (meta.headRefName) prHeadRef = meta.headRefName;
        if (meta.number) prNumber = String(meta.number);
        if (meta.url) {
          const fromMeta = parseGitHubPrUrl(meta.url);
          if (fromMeta) repoName = `${fromMeta.owner}/${fromMeta.repo}`;
        }
      } catch {
        // Metadata lookup is best-effort
      }
    } catch (err) {
      ghError = sanitizeUpstreamError(
        err instanceof Error ? err.message : String(err),
        'gh CLI failed'
      );
    }
  }

  if (!rawDiff.trim() && parsedUrl) {
    const publicDiffUrl = `https://github.com/${encodeURIComponent(parsedUrl.owner)}/${encodeURIComponent(parsedUrl.repo)}/pull/${encodeURIComponent(parsedUrl.number)}.diff`;
    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(parsedUrl.owner)}/${encodeURIComponent(parsedUrl.repo)}/pulls/${encodeURIComponent(parsedUrl.number)}`;
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    const headers: Record<string, string> = { 'User-Agent': 'code-clarity' };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const diffUrl = token ? apiUrl : publicDiffUrl;
    const diffAccept = token ? 'application/vnd.github.v3.diff' : 'text/plain';

    try {
      rawDiff = await fetchSafeGitHubText(diffUrl, {
        headers: { ...headers, Accept: diffAccept },
        timeoutMs: GITHUB_FETCH_TIMEOUT_MS,
      });
    } catch (err) {
      if (isAbortOrTimeoutError(err)) {
        throw new Error(
          `Timed out after ${GITHUB_FETCH_TIMEOUT_MS / 1000}s fetching PR diff from GitHub${ghError ? `. gh error: ${ghError}` : ''}`
        );
      }
      if (err instanceof HttpError) {
        throw new Error(
          `Failed to fetch PR diff from GitHub: ${err.message}${ghError ? `. gh error: ${ghError}` : ''}`
        );
      }
      const msg = sanitizeUpstreamError(
        err instanceof Error ? err.message : String(err),
        'Network error or timeout fetching PR diff from GitHub'
      );
      throw new Error(
        `Failed to fetch PR diff from GitHub: ${msg}${ghError ? `. gh error: ${ghError}` : ''}`
      );
    }

    try {
      const metaText = await fetchSafeGitHubText(apiUrl, {
        headers: { ...headers, Accept: 'application/vnd.github+json' },
        timeoutMs: GITHUB_FETCH_TIMEOUT_MS,
      });
      const meta = JSON.parse(metaText) as {
        title?: string;
        user?: { login?: string };
        head?: { ref?: string };
        number?: number;
      };
      if (meta.title) prTitle = meta.title;
      if (meta.user?.login) prAuthor = meta.user.login;
      if (meta.head?.ref) prHeadRef = meta.head.ref;
      if (meta.number) prNumber = String(meta.number);
    } catch {
      // Metadata lookup is best-effort
    }
  }

  if (!rawDiff.trim()) {
    throw new Error(
      ghInstalled
        ? `No diff output returned for PR "${prRef}"${ghError ? `: ${ghError}` : '.'}`
        : 'GitHub CLI (`gh`) is not installed. Pass a full GitHub PR URL (https://github.com/<owner>/<repo>/pull/<num>) or install `gh`.'
    );
  }

  const changelistId = prNumber ? `PR #${prNumber}` : `PR ${prRef}`;
  return parseUnifiedDiff(rawDiff, {
    vcsType: 'git',
    changelistId,
    title: options.title || prTitle || `GitHub ${changelistId}`,
    author: options.author || prAuthor,
    repoName,
    branchOrStream: prHeadRef,
  });
}
