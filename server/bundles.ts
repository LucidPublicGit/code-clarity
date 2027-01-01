import type http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ClarityDocument } from '../shared/schema';
import { validateClarityDocument } from '../shared/validate';
import {
  BUNDLES_DIR,
  HttpError,
  readJsonBody,
  resolveSafeBundlePath,
  sendJson,
} from './security';

export function sanitizeBundleName(rawName: string): string {
  return rawName
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.clarity\.json$/i, '')
    .replace(/^\.+/, '')
    .replace(/\.{2,}/g, '-')
    .replace(/\.+$/, '');
}

export async function handleSaveBundle(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>,
  bundlesDir: string = BUNDLES_DIR
): Promise<void> {
  const body = await readJsonBody<{ filename?: string; document?: ClarityDocument }>(req);
  if (!body.document) {
    sendJson(req, res, 400, { error: 'Missing document payload.' }, allowedOrigins);
    return;
  }
  const validation = validateClarityDocument(body.document);
  if (!validation.valid) {
    const topErrors = validation.errors.slice(0, 10);
    sendJson(
      req,
      res,
      400,
      {
        error: `Invalid Clarity bundle: ${topErrors[0] ?? 'schema validation failed'}`,
        errors: topErrors,
      },
      allowedOrigins
    );
    return;
  }
  const safeName = sanitizeBundleName(body.filename || body.document.id || 'bundle');
  if (!safeName) {
    sendJson(req, res, 400, { error: 'Invalid bundle filename.' }, allowedOrigins);
    return;
  }
  await fs.mkdir(bundlesDir, { recursive: true });
  const { safeName: finalFilename, fullPath } = resolveSafeBundlePath(
    `${safeName}.clarity.json`,
    bundlesDir
  );
  const rand = crypto.randomBytes(6).toString('hex');
  const tempPath = path.join(
    path.dirname(fullPath),
    `.${path.basename(fullPath)}.tmp-${process.pid}-${rand}`
  );
  const serialized = JSON.stringify(body.document, null, 2);
  try {
    await fs.writeFile(tempPath, serialized, 'utf-8');
    await fs.rename(tempPath, fullPath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    throw err;
  }
  sendJson(req, res, 200, { savedPath: fullPath, filename: finalFilename }, allowedOrigins);
}

export async function handleListBundles(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>,
  bundlesDir: string = BUNDLES_DIR
): Promise<void> {
  try {
    await fs.mkdir(bundlesDir, { recursive: true });
    const entries = await fs.readdir(bundlesDir);
    const jsonFiles = entries.filter((name) => name.endsWith('.clarity.json')).sort();
    const safeItems = await Promise.all(
      jsonFiles.map(async (filename) => {
        let fullPath: string;
        try {
          ({ fullPath } = resolveSafeBundlePath(filename, bundlesDir));
        } catch {
          // Skip symlinks escaping the bundle root or malformed filenames
          return null;
        }
        try {
          const stat = await fs.stat(fullPath);
          if (!stat.isFile()) return null;
          const raw = await fs.readFile(fullPath, 'utf-8');
          const parsed = JSON.parse(raw) as Partial<ClarityDocument>;
          return {
            filename,
            title: parsed.title || filename,
            changelistId: parsed.vcs?.changelistId || '',
            updatedAt: parsed.updatedAt || stat.mtime.toISOString(),
            filesCount: Array.isArray(parsed.files) ? parsed.files.length : 0,
          };
        } catch {
          return {
            filename,
            title: filename,
            changelistId: '',
            updatedAt: '',
            filesCount: 0,
          };
        }
      })
    );
    const detailed = safeItems.filter((item): item is NonNullable<typeof item> => item !== null);
    sendJson(
      req,
      res,
      200,
      { bundles: detailed.map((item) => item.filename), items: detailed },
      allowedOrigins
    );
  } catch {
    sendJson(req, res, 200, { bundles: [], items: [] }, allowedOrigins);
  }
}

export async function handleReadBundle(
  filename: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>,
  bundlesDir: string = BUNDLES_DIR
): Promise<void> {
  const { safeName, fullPath } = resolveSafeBundlePath(filename, bundlesDir);
  let raw: string;
  try {
    raw = await fs.readFile(fullPath, 'utf-8');
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      sendJson(req, res, 404, { error: `Bundle "${safeName}" not found.` }, allowedOrigins);
      return;
    }
    throw err;
  }

  try {
    const document = JSON.parse(raw) as ClarityDocument;
    sendJson(req, res, 200, { document, filename: safeName }, allowedOrigins);
  } catch (err) {
    if (err instanceof SyntaxError) {
      sendJson(
        req,
        res,
        422,
        { error: `Bundle "${safeName}" is corrupted and contains invalid JSON.` },
        allowedOrigins
      );
      return;
    }
    throw err;
  }
}

export async function handleDeleteBundle(
  filename: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>,
  bundlesDir: string = BUNDLES_DIR
): Promise<void> {
  const { safeName, fullPath } = resolveSafeBundlePath(filename, bundlesDir);
  try {
    await fs.unlink(fullPath);
    sendJson(req, res, 200, { deleted: true, filename: safeName }, allowedOrigins);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      sendJson(req, res, 404, { error: `Bundle "${safeName}" not found.` }, allowedOrigins);
      return;
    }
    throw err;
  }
}

export async function handleRenameBundle(
  filename: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOrigins?: Set<string>,
  bundlesDir: string = BUNDLES_DIR
): Promise<void> {
  const { safeName, fullPath } = resolveSafeBundlePath(filename, bundlesDir);
  const body = await readJsonBody<{ newFilename?: string; filename?: string; name?: string }>(req);
  const rawNew = (body.newFilename || body.filename || body.name || '').trim();
  if (!rawNew) {
    sendJson(req, res, 400, { error: 'Missing newFilename.' }, allowedOrigins);
    return;
  }

  const sanitized = sanitizeBundleName(rawNew);
  if (!sanitized) {
    sendJson(req, res, 400, { error: 'Invalid target bundle filename.' }, allowedOrigins);
    return;
  }

  const targetName = `${sanitized}.clarity.json`;
  const { fullPath: targetFullPath } = resolveSafeBundlePath(targetName, bundlesDir);

  try {
    await fs.stat(fullPath);
  } catch {
    sendJson(req, res, 404, { error: `Bundle "${safeName}" not found.` }, allowedOrigins);
    return;
  }

  if (targetFullPath === fullPath) {
    sendJson(
      req,
      res,
      200,
      { renamed: true, oldFilename: safeName, filename: targetName },
      allowedOrigins
    );
    return;
  }

  try {
    await fs.stat(targetFullPath);
    sendJson(req, res, 409, { error: `Bundle "${targetName}" already exists.` }, allowedOrigins);
    return;
  } catch {
    // Target does not exist yet — safe to rename
  }

  await fs.rename(fullPath, targetFullPath);
  sendJson(
    req,
    res,
    200,
    { renamed: true, oldFilename: safeName, filename: targetName },
    allowedOrigins
  );
}
