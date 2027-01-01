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

export type ImportSourceGroup = 'git' | 'perforce' | 'files';

export type PreferredVcsTab = 'git' | 'github-pr' | 'perforce';

export interface OrderedImportSource {
  id: ImportTab;
  group: ImportSourceGroup;
  ready?: boolean;
  statusTag?: 'URL only' | 'Not installed' | 'Offline';
  unavailable?: boolean;
}

export const GIT_TARGET_PRESETS = ['HEAD', 'staged', 'unstaged', 'main..HEAD'] as const;

export const GIT_TARGET_PRESET_DETAILS: ReadonlyArray<{
  value: (typeof GIT_TARGET_PRESETS)[number];
  hint: string;
}> = [
  { value: 'HEAD', hint: 'Latest commit' },
  { value: 'staged', hint: 'Staged changes' },
  { value: 'unstaged', hint: 'Working tree edits' },
  { value: 'main..HEAD', hint: 'Branch vs main' },
];

export function isNumericPrInput(value: string): boolean {
  return /^#?\d+$/.test(value.trim());
}

export const PREFERRED_VCS_KEY = 'code-clarity.preferred-vcs.v1';

export function loadPreferredVcs(): PreferredVcsTab | null {
  try {
    const raw = localStorage.getItem(PREFERRED_VCS_KEY);
    if (raw === 'git' || raw === 'github-pr' || raw === 'perforce') {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

export function savePreferredVcs(tab: PreferredVcsTab): void {
  try {
    localStorage.setItem(PREFERRED_VCS_KEY, tab);
  } catch {
    // ignore storage failures
  }
}

export function getDefaultImportTab({
  isRevision,
  bridgeOnline,
  bridgeTools,
  baseDoc,
  preferredVcs,
}: {
  isRevision: boolean;
  bridgeOnline: boolean;
  bridgeTools: BridgeTools;
  baseDoc?: ClarityDocument;
  preferredVcs?: PreferredVcsTab | null;
}): ImportTab {
  if (!bridgeOnline) return 'diff';

  if (isRevision) {
    if (baseDoc?.vcs.type === 'perforce' && bridgeTools.p4) return 'perforce';
    if (baseDoc?.vcs.type === 'git') {
      if (/^PR\s*#?\d+/i.test((baseDoc.vcs.changelistId ?? '').trim())) return 'github-pr';
      if (bridgeTools.git) return 'git';
    }
    return 'diff';
  }

  if (preferredVcs === 'git' && bridgeTools.git) return 'git';
  if (preferredVcs === 'perforce' && bridgeTools.p4) return 'perforce';
  if (preferredVcs === 'github-pr') return 'github-pr';

  if (bridgeTools.git) return 'git';
  if (bridgeTools.p4) return 'perforce';
  if (bridgeTools.gh) return 'github-pr';
  return 'diff';
}

export function getOrderedImportSources({
  isRevision,
  bridgeOnline,
  bridgeTools,
}: {
  isRevision: boolean;
  bridgeOnline: boolean;
  bridgeTools: BridgeTools;
}): OrderedImportSource[] {
  const gitSource: OrderedImportSource = !bridgeOnline
    ? { id: 'git', group: 'git', unavailable: true, statusTag: 'Offline' }
    : bridgeTools.git
      ? { id: 'git', group: 'git', ready: true }
      : { id: 'git', group: 'git', unavailable: true, statusTag: 'Not installed' };

  const githubPrSource: OrderedImportSource = !bridgeOnline
    ? { id: 'github-pr', group: 'git', unavailable: true, statusTag: 'Offline' }
    : bridgeTools.gh
      ? { id: 'github-pr', group: 'git', ready: true }
      : { id: 'github-pr', group: 'git', ready: true, statusTag: 'URL only' };

  const perforceSource: OrderedImportSource = !bridgeOnline
    ? { id: 'perforce', group: 'perforce', unavailable: true, statusTag: 'Offline' }
    : bridgeTools.p4
      ? { id: 'perforce', group: 'perforce', ready: true }
      : { id: 'perforce', group: 'perforce', unavailable: true, statusTag: 'Not installed' };

  const fileSources: OrderedImportSource[] = [
    { id: 'diff', group: 'files', ready: true },
    { id: 'bundle', group: 'files', ready: true },
  ];

  if (bridgeOnline && !isRevision) {
    fileSources.push({ id: 'local-bundles', group: 'files', ready: true });
  }

  if (!bridgeOnline) {
    return [...fileSources, gitSource, githubPrSource, perforceSource];
  }

  return [gitSource, githubPrSource, perforceSource, ...fileSources];
}

export interface ImportModalProps {
  open: boolean;
  mode?: 'load' | 'revision';
  baseDoc?: ClarityDocument;
  bridgeOnline: boolean;
  bridgeTools: BridgeTools;
  probingBridge?: boolean;
  onRefreshBridge?: () => void | Promise<boolean | void>;
  onClose: () => void;
  onLoadedDocument: (doc: ClarityDocument) => boolean | void;
}

export const LAST_GIT_REPO_KEY = 'code-clarity.last-git-repo.v1';
export const RECENT_GIT_REPOS_KEY = 'code-clarity.recent-git-repos.v1';
const MAX_RECENT_GIT_REPOS = 5;

export function loadLastGitRepo(): string {
  try {
    return localStorage.getItem(LAST_GIT_REPO_KEY) || '';
  } catch {
    return '';
  }
}

export function loadRecentGitRepos(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_GIT_REPOS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const deduped: string[] = [];
        for (const item of parsed) {
          if (typeof item !== 'string') continue;
          const trimmed = item.trim();
          if (trimmed && !deduped.includes(trimmed)) {
            deduped.push(trimmed);
            if (deduped.length >= MAX_RECENT_GIT_REPOS) break;
          }
        }
        if (deduped.length > 0) return deduped;
      }
    }
  } catch {
    // ignore storage or parse failures
  }
  const fallback = loadLastGitRepo().trim();
  return fallback ? [fallback] : [];
}

export function saveLastGitRepo(repoPath: string): void {
  const trimmed = repoPath.trim();
  if (!trimmed) return;
  try {
    const existing = loadRecentGitRepos();
    const nextRecent = [trimmed, ...existing.filter((p) => p !== trimmed)].slice(
      0,
      MAX_RECENT_GIT_REPOS
    );
    localStorage.setItem(LAST_GIT_REPO_KEY, trimmed);
    localStorage.setItem(RECENT_GIT_REPOS_KEY, JSON.stringify(nextRecent));
  } catch {
    // ignore storage failures
  }
}

export function removeRecentGitRepo(repoPath: string): string[] {
  const trimmed = repoPath.trim();
  const nextRecent = loadRecentGitRepos().filter((p) => p !== trimmed);
  try {
    localStorage.setItem(RECENT_GIT_REPOS_KEY, JSON.stringify(nextRecent));
    if (loadLastGitRepo().trim() === trimmed) {
      if (nextRecent.length > 0) {
        localStorage.setItem(LAST_GIT_REPO_KEY, nextRecent[0]);
      } else {
        localStorage.removeItem(LAST_GIT_REPO_KEY);
      }
    }
  } catch {
    // ignore storage failures
  }
  return nextRecent;
}

export interface P4ConnectionProfile {
  cwd: string;
  port: string;
  client: string;
  user: string;
}

export const P4_PROFILE_KEY = 'code-clarity.p4-profile.v1';

const EMPTY_P4_PROFILE: P4ConnectionProfile = {
  cwd: '',
  port: '',
  client: '',
  user: '',
};

export function loadP4ConnectionProfile(): P4ConnectionProfile {
  try {
    const raw = localStorage.getItem(P4_PROFILE_KEY);
    if (!raw) return { ...EMPTY_P4_PROFILE };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...EMPTY_P4_PROFILE };
    const record = parsed as Record<string, unknown>;
    return {
      cwd: typeof record.cwd === 'string' ? record.cwd : '',
      port: typeof record.port === 'string' ? record.port : '',
      client: typeof record.client === 'string' ? record.client : '',
      user: typeof record.user === 'string' ? record.user : '',
    };
  } catch {
    return { ...EMPTY_P4_PROFILE };
  }
}

export function saveP4ConnectionProfile(profile: P4ConnectionProfile): void {
  const normalized: P4ConnectionProfile = {
    cwd: profile.cwd.trim(),
    port: profile.port.trim(),
    client: profile.client.trim(),
    user: profile.user.trim(),
  };
  if (!normalized.cwd && !normalized.port && !normalized.client && !normalized.user) {
    clearP4ConnectionProfile();
    return;
  }
  try {
    localStorage.setItem(P4_PROFILE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage failures
  }
}

export function clearP4ConnectionProfile(): void {
  try {
    localStorage.removeItem(P4_PROFILE_KEY);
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
