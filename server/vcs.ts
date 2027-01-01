import type http from 'node:http';
import { parseUnifiedDiff } from '../shared/diffParser';
import { applyRevisionDiff } from '../shared/revisionDiff';
import type { ClarityDocument } from '../shared/schema';
import { validateClarityDocument } from '../shared/validate';
import {
  assertSafeGithubPr,
  assertSafeP4Change,
  assertSafeVcsRef,
  parseGitHubPrUrl,
} from '../shared/vcsArgs';
import {
  ROOT_DIR,
  checkBinary,
  readJsonBody,
  sanitizeUpstreamError,
  sendJson,
  validateWorkingDirectory,
} from './security';
import {
  runGitDiffDocument,
  runGitHubPrDiffDocument,
  runPerforceDiffDocument,
} from './vcsRunner';

export { parseGitHubPrUrl };

export async function probeVcsTools(): Promise<{
  git: boolean;
  p4: boolean;
  gh: boolean;
}> {
  const [git, p4, gh] = await Promise.all([
    checkBinary('git'),
    checkBinary('p4'),
    checkBinary('gh'),
  ]);
  return { git, p4, gh };
}

export async function importGitDocument(options: {
  repoPath?: string;
  target?: string;
  title?: string;
}): Promise<{ document?: ClarityDocument; error?: string }> {
  const rawRepoPath = (options.repoPath || process.cwd()).trim();
  const target = (options.target || 'HEAD').trim();

  try {
    assertSafeVcsRef(target, 'git target');
  } catch (err) {
    return { error: err instanceof Error ? err.message : `Invalid git target "${target}".` };
  }

  const cwdCheck = await validateWorkingDirectory(rawRepoPath, 'Repository path');
  if (cwdCheck.error || !cwdCheck.path) {
    return { error: cwdCheck.error || 'Working directory is invalid or not permitted.' };
  }

  try {
    const document = await runGitDiffDocument({
      repoPath: cwdCheck.path,
      target,
      title: options.title,
    });
    return { document };
  } catch (err) {
    return {
      error: sanitizeUpstreamError(
        err instanceof Error ? err.message : String(err),
        `Failed to import git target "${target}".`
      ),
    };
  }
}

export async function importPerforceDocument(options: {
  cwd?: string;
  changelist?: string;
  port?: string;
  client?: string;
  user?: string;
  title?: string;
}): Promise<{ document?: ClarityDocument; error?: string }> {
  const rawCwd = (options.cwd || process.cwd()).trim();
  const cl = (options.changelist || '').trim();
  const port = options.port?.trim();
  const client = options.client?.trim();
  const user = options.user?.trim();

  try {
    if (port) assertSafeVcsRef(port, 'Perforce port');
    if (client) assertSafeVcsRef(client, 'Perforce client');
    if (user) assertSafeVcsRef(user, 'Perforce user');
    if (cl) assertSafeP4Change(cl);
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Invalid Perforce parameter.' };
  }

  const cwdCheck = await validateWorkingDirectory(rawCwd, 'Working directory');
  if (cwdCheck.error || !cwdCheck.path) {
    return { error: cwdCheck.error || 'Working directory is invalid or not permitted.' };
  }

  try {
    const document = await runPerforceDiffDocument({
      cwd: cwdCheck.path,
      changelist: cl,
      port,
      client,
      user,
      title: options.title,
    });
    return { document };
  } catch (err) {
    return {
      error: sanitizeUpstreamError(
        err instanceof Error ? err.message : String(err),
        'Failed to import Perforce changelist.'
      ),
    };
  }
}

export async function importGitHubPrDocument(options: {
  prUrlOrNumber: string;
  repoPath?: string;
  title?: string;
}): Promise<{ document?: ClarityDocument; error?: string }> {
  const prRef = options.prUrlOrNumber.trim();
  if (!prRef) {
    return { error: 'Missing prUrlOrNumber.' };
  }
  try {
    assertSafeGithubPr(prRef);
  } catch (err) {
    return { error: err instanceof Error ? err.message : `Invalid PR reference "${prRef}".` };
  }

  let cwd = ROOT_DIR;
  if (options.repoPath?.trim()) {
    const cwdCheck = await validateWorkingDirectory(options.repoPath, 'Repository path');
    if (cwdCheck.error || !cwdCheck.path) {
      return { error: cwdCheck.error || 'Working directory is invalid or not permitted.' };
    }
    cwd = cwdCheck.path;
  }

  try {
    const document = await runGitHubPrDiffDocument({
      prUrlOrNumber: prRef,
      cwd,
      title: options.title,
    });
    return { document };
  } catch (err) {
    return {
      error: sanitizeUpstreamError(
        err instanceof Error ? err.message : String(err),
        `Failed to import GitHub PR "${prRef}".`
      ),
    };
  }
}

export async function handleGitImport(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): Promise<void> {
  const body = await readJsonBody<{ repoPath?: string; target?: string; title?: string }>(req);
  const result = await importGitDocument(body);
  if (result.error || !result.document) {
    sendJson(req, res, 400, { error: result.error || 'Failed to import Git diff.' }, allowedOrigins);
    return;
  }
  sendJson(req, res, 200, { document: result.document }, allowedOrigins);
}

export async function handlePerforceImport(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): Promise<void> {
  const body = await readJsonBody<{
    cwd?: string;
    changelist?: string;
    port?: string;
    client?: string;
    user?: string;
    title?: string;
  }>(req);
  const result = await importPerforceDocument(body);
  if (result.error || !result.document) {
    sendJson(
      req,
      res,
      400,
      { error: result.error || 'Failed to import Perforce changelist.' },
      allowedOrigins
    );
    return;
  }
  sendJson(req, res, 200, { document: result.document }, allowedOrigins);
}

export async function handleGitHubPrImport(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): Promise<void> {
  const body = await readJsonBody<{
    prUrlOrNumber?: string;
    repoPath?: string;
    title?: string;
  }>(req);
  if (!body.prUrlOrNumber?.trim()) {
    sendJson(req, res, 400, { error: 'Missing prUrlOrNumber.' }, allowedOrigins);
    return;
  }
  const result = await importGitHubPrDocument({
    prUrlOrNumber: body.prUrlOrNumber,
    repoPath: body.repoPath,
    title: body.title,
  });
  if (result.error || !result.document) {
    sendJson(
      req,
      res,
      400,
      { error: result.error || 'Failed to import GitHub PR.' },
      allowedOrigins
    );
    return;
  }
  sendJson(req, res, 200, { document: result.document }, allowedOrigins);
}

export async function handleVcsRevision(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>
): Promise<void> {
  const body = await readJsonBody<{
    baseDocument?: ClarityDocument;
    source?: 'git' | 'perforce' | 'github-pr' | 'diff';
    repoPath?: string;
    target?: string;
    cwd?: string;
    changelist?: string;
    port?: string;
    client?: string;
    user?: string;
    prUrlOrNumber?: string;
    rawDiff?: string;
    roundLabel?: string;
    summary?: string;
    resolvedQaIds?: string[];
  }>(req);

  if (!body.baseDocument) {
    sendJson(req, res, 400, { error: 'Missing baseDocument payload.' }, allowedOrigins);
    return;
  }

  const baseValidation = validateClarityDocument(body.baseDocument);
  if (!baseValidation.valid) {
    const topErrors = baseValidation.errors.slice(0, 10);
    sendJson(
      req,
      res,
      400,
      {
        error: `Invalid baseDocument: ${topErrors[0] ?? 'schema validation failed'}`,
        errors: topErrors,
      },
      allowedOrigins
    );
    return;
  }

  if (
    body.source !== 'git' &&
    body.source !== 'perforce' &&
    body.source !== 'github-pr' &&
    body.source !== 'diff'
  ) {
    sendJson(
      req,
      res,
      400,
      { error: 'Invalid source. Expected "git", "perforce", "github-pr", or "diff".' },
      allowedOrigins
    );
    return;
  }

  let updatedDoc: ClarityDocument | undefined;
  if (body.source === 'git') {
    const result = await importGitDocument({
      repoPath: body.repoPath,
      target: body.target,
      title: body.baseDocument.title,
    });
    if (result.error || !result.document) {
      sendJson(
        req,
        res,
        400,
        { error: result.error || 'Failed to import updated Git revision.' },
        allowedOrigins
      );
      return;
    }
    updatedDoc = result.document;
  } else if (body.source === 'perforce') {
    const result = await importPerforceDocument({
      cwd: body.cwd,
      changelist: body.changelist,
      port: body.port,
      client: body.client,
      user: body.user,
      title: body.baseDocument.title,
    });
    if (result.error || !result.document) {
      sendJson(
        req,
        res,
        400,
        { error: result.error || 'Failed to import updated Perforce revision.' },
        allowedOrigins
      );
      return;
    }
    updatedDoc = result.document;
  } else if (body.source === 'github-pr') {
    if (!body.prUrlOrNumber?.trim()) {
      sendJson(
        req,
        res,
        400,
        { error: 'Missing prUrlOrNumber for source "github-pr".' },
        allowedOrigins
      );
      return;
    }
    const result = await importGitHubPrDocument({
      prUrlOrNumber: body.prUrlOrNumber,
      repoPath: body.repoPath,
      title: body.baseDocument.title,
    });
    if (result.error || !result.document) {
      sendJson(
        req,
        res,
        400,
        { error: result.error || 'Failed to import updated GitHub PR revision.' },
        allowedOrigins
      );
      return;
    }
    updatedDoc = result.document;
  } else {
    const rawDiff = body.rawDiff?.trim() ?? '';
    if (!rawDiff) {
      sendJson(req, res, 400, { error: 'Missing rawDiff content for source "diff".' }, allowedOrigins);
      return;
    }
    updatedDoc = parseUnifiedDiff(body.rawDiff ?? '', {
      vcsType: body.baseDocument.vcs?.type ?? 'diff',
      changelistId: body.baseDocument.vcs?.changelistId,
      title: body.baseDocument.title,
      author: body.baseDocument.author,
      repoName: body.baseDocument.vcs?.repoName,
      branchOrStream: body.baseDocument.vcs?.branchOrStream,
    });
  }

  const mergedDoc = applyRevisionDiff(body.baseDocument, updatedDoc, {
    roundLabel: body.roundLabel,
    summary: body.summary,
    resolvedQaIds: body.resolvedQaIds,
  });

  sendJson(req, res, 200, { document: mergedDoc }, allowedOrigins);
}
