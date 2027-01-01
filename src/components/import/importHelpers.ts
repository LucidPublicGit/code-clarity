import type { ClarityDocument } from '@shared/schema';
import { applyAutoDraft } from '@shared/autoDraft';
import { parseAndValidateClarityDocument } from '@shared/validate';
import type { BridgeTools } from '../AIAgentDrawer';

export interface SavedBundleSummary {
  filename: string;
  title: string;
  changelistId: string;
  updatedAt: string;
  filesCount: number;
}

export type ImportTab = 'perforce' | 'git' | 'github-pr' | 'diff' | 'bundle' | 'local-bundles';

export interface OrderedImportSource {
  id: ImportTab;
  statusTag?: 'Not installed' | 'Offline';
  unavailable?: boolean;
}

export const GIT_TARGET_PRESETS = ['HEAD', 'staged', 'unstaged', 'main..HEAD'] as const;

export function isNumericPrInput(value: string): boolean {
  return /^#?\d+$/.test(value.trim());
}

export function getDefaultImportTab({
  isRevision,
  bridgeOnline,
  bridgeTools,
}: {
  isRevision: boolean;
  bridgeOnline: boolean;
  bridgeTools: BridgeTools;
}): ImportTab {
  if (isRevision || !bridgeOnline) return 'diff';
  if (bridgeTools.p4) return 'perforce';
  if (bridgeTools.git) return 'git';
  if (bridgeTools.gh) return 'github-pr';
  return 'diff';
}

export function getOrderedImportSources({
  isRevision,
  bridgeOnline,
  bridgeTools,
  includeUnavailable,
  includeOfflineUnavailable = false,
}: {
  isRevision: boolean;
  bridgeOnline: boolean;
  bridgeTools: BridgeTools;
  includeUnavailable?: boolean;
  includeOfflineUnavailable?: boolean;
}): OrderedImportSource[] {
  const showUnavailable = includeUnavailable ?? includeOfflineUnavailable;

  if (!bridgeOnline) {
    if (!showUnavailable) {
      return [{ id: 'diff' }, { id: 'bundle' }];
    }
    return [
      { id: 'diff' },
      { id: 'bundle' },
      { id: 'git', statusTag: 'Offline', unavailable: true },
      { id: 'github-pr', statusTag: 'Offline', unavailable: true },
      { id: 'perforce', statusTag: 'Offline', unavailable: true },
    ];
  }

  const readyVcs: OrderedImportSource[] = [];
  const unavailableVcs: OrderedImportSource[] = [];

  if (bridgeTools.p4) {
    readyVcs.push({ id: 'perforce' });
  } else {
    unavailableVcs.push({ id: 'perforce', statusTag: 'Not installed', unavailable: true });
  }

  if (bridgeTools.git) {
    readyVcs.push({ id: 'git' });
  } else {
    unavailableVcs.unshift({ id: 'git', statusTag: 'Not installed', unavailable: true });
  }

  const trailingUnavailable = showUnavailable ? unavailableVcs : [];

  if (isRevision) {
    readyVcs.push({ id: 'github-pr' });
    return [{ id: 'diff' }, { id: 'bundle' }, ...readyVcs, ...trailingUnavailable];
  }

  const hasReadyVcsCli = bridgeTools.p4 || bridgeTools.git || bridgeTools.gh;
  if (hasReadyVcsCli) {
    readyVcs.push({ id: 'github-pr' });
    return [
      ...readyVcs,
      { id: 'diff' },
      { id: 'bundle' },
      { id: 'local-bundles' },
      ...trailingUnavailable,
    ];
  }

  return [
    { id: 'diff' },
    { id: 'bundle' },
    { id: 'local-bundles' },
    { id: 'github-pr' },
    ...trailingUnavailable,
  ];
}

export interface ImportModalProps {
  open: boolean;
  mode?: 'load' | 'revision';
  baseDoc?: ClarityDocument;
  bridgeOnline: boolean;
  bridgeTools: BridgeTools;
  onClose: () => void;
  onLoadedDocument: (doc: ClarityDocument) => void;
}

export const LAST_GIT_REPO_KEY = 'code-clarity.last-git-repo.v1';

export function loadLastGitRepo(): string {
  try {
    return localStorage.getItem(LAST_GIT_REPO_KEY) || '';
  } catch {
    return '';
  }
}

export function saveLastGitRepo(repoPath: string): void {
  const trimmed = repoPath.trim();
  if (!trimmed) return;
  try {
    localStorage.setItem(LAST_GIT_REPO_KEY, trimmed);
  } catch {
    // ignore storage failures
  }
}

export function maybeAutoDraftImport(
  doc: ClarityDocument,
  autoDraftEnabled: boolean
): ClarityDocument {
  if (!autoDraftEnabled) return doc;
  return applyAutoDraft(doc).doc;
}

export async function postVcsEndpoint(
  endpoint: string,
  payload: Record<string, unknown>,
  fallbackError: string
): Promise<ClarityDocument> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { document?: ClarityDocument; error?: string };
  if (!res.ok || !data.document) {
    throw new Error(data.error || fallbackError);
  }
  return data.document;
}

export async function fetchSavedBundleDoc(filename: string): Promise<ClarityDocument> {
  const res = await fetch(`/api/bundles/${encodeURIComponent(filename)}`);
  const data = (await res.json()) as { document?: unknown; error?: string };
  if (!res.ok || !data.document) {
    throw new Error(data.error || 'Could not load bundle');
  }
  const validated = parseAndValidateClarityDocument(data.document);
  if ('error' in validated) {
    throw new Error(`Invalid bundle "${filename}": ${validated.error}`);
  }
  return validated.doc;
}

export async function renameSavedBundleApi(
  filename: string,
  newFilename: string
): Promise<string> {
  const res = await fetch(`/api/bundles/${encodeURIComponent(filename)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newFilename }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    renamed?: boolean;
    filename?: string;
    error?: string;
  };
  if (!res.ok || !data.filename) {
    throw new Error(data.error || 'Could not rename bundle');
  }
  return data.filename;
}

export async function deleteSavedBundleApi(filename: string): Promise<void> {
  const res = await fetch(`/api/bundles/${encodeURIComponent(filename)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Could not delete bundle');
  }
}
