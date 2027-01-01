import type { ClarityDocument, CodeFile, CodeLine, VcsType } from './schema';

const EXT_TO_LANG: Record<string, string> = {
  h: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  c: 'c',
  cs: 'csharp',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  py: 'python',
  rs: 'rust',
  go: 'go',
  json: 'json',
  sh: 'bash',
  zsh: 'bash',
  md: 'markdown',
  yaml: 'yaml',
  yml: 'yaml',
  ini: 'ini',
  usf: 'cpp',
  ush: 'cpp',
  hlsl: 'cpp',
};

export function inferFileCategory(filePath: string): 'core' | 'wiring' | 'test' | 'config' {
  const lower = filePath.toLowerCase();
  if (/(^|\/)(test|tests|spec|__tests__|automation)\b|\.test\.|\.spec\.|spec\.cpp$/.test(lower)) {
    return 'test';
  }
  if (/\.(json|yaml|yml|ini|toml|xml|build\.cs|uproject|uplugin|cmake)$/.test(lower)) {
    return 'config';
  }
  if (/\.(h|hpp|d\.ts)$|module\.cpp$|index\.(ts|js)$|register|wiring|routes/.test(lower)) {
    return 'wiring';
  }
  return 'core';
}

export function inferLanguage(filePath: string): string {
  const clean = filePath.split('#')[0];
  const dot = clean.lastIndexOf('.');
  if (dot === -1) return 'plaintext';
  const ext = clean.slice(dot + 1).toLowerCase();
  return EXT_TO_LANG[ext] ?? 'plaintext';
}

function slugifyFileId(path: string, idx: number): string {
  const base = path
    .replace(/^\/\//, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  return base ? `file-${base}` : `file-${idx + 1}`;
}

/**
 * Unquotes a Git C-quoted path (e.g. `"a/foo \"bar\"\\baz.ts"` or UTF-8 octal escapes).
 */
function unquoteGitPath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 2 || !trimmed.startsWith('"') || !trimmed.endsWith('"')) {
    return trimmed;
  }

  const inner = trimmed.slice(1, -1);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let out = '';
  let i = 0;

  while (i < inner.length) {
    if (inner[i] !== '\\' || i + 1 >= inner.length) {
      out += inner[i++];
      continue;
    }

    // Collect consecutive octal byte escapes (e.g. \342\200\224) and decode as UTF-8
    if (/^[0-7]{3}/.test(inner.slice(i + 1, i + 4))) {
      const bytes: number[] = [];
      while (i + 3 < inner.length && inner[i] === '\\' && /^[0-7]{3}/.test(inner.slice(i + 1, i + 4))) {
        bytes.push(Number.parseInt(inner.slice(i + 1, i + 4), 8));
        i += 4;
      }
      out += decoder.decode(new Uint8Array(bytes));
      continue;
    }

    const next = inner[i + 1];
    switch (next) {
      case '\\':
        out += '\\';
        break;
      case '"':
        out += '"';
        break;
      case 't':
        out += '\t';
        break;
      case 'n':
        out += '\n';
        break;
      case 'r':
        out += '\r';
        break;
      default:
        out += next;
        break;
    }
    i += 2;
  }

  return out;
}

function stripDiffPrefix(rawPath: string, prefix: 'a/' | 'b/'): string {
  if (rawPath === '/dev/null') return '/dev/null';
  if (rawPath.startsWith(prefix)) return rawPath.slice(prefix.length);
  return rawPath;
}

/**
 * Extracts a path from a unified diff `--- <path>` or `+++ <path>` header line
 * (after the 4-character prefix), handling C-quoted paths, timestamps after `\t`,
 * and optional `a/` / `b/` prefixes.
 */
function parseUnifiedHeaderPath(rawRest: string, prefix: 'a/' | 'b/'): string {
  const trimmed = rawRest.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('"')) {
    let escaped = false;
    let endQuote = -1;
    for (let i = 1; i < trimmed.length; i++) {
      if (escaped) {
        escaped = false;
      } else if (trimmed[i] === '\\') {
        escaped = true;
      } else if (trimmed[i] === '"') {
        endQuote = i;
        break;
      }
    }
    const quotedToken = endQuote !== -1 ? trimmed.slice(0, endQuote + 1) : trimmed;
    return stripDiffPrefix(unquoteGitPath(quotedToken), prefix);
  }

  const beforeTab = trimmed.split('\t', 1)[0].trim();
  return stripDiffPrefix(beforeTab, prefix);
}

/**
 * Parses `diff --git ...` headers supporting:
 * - Standard `a/... b/...` (including paths containing spaces)
 * - C-quoted paths (`diff --git "a/foo bar.ts" "b/foo bar.ts"`, mixed quoted/unquoted, escaped quotes/backslashes)
 * - `--no-prefix` diffs (`diff --git src/foo.ts src/foo.ts` or spaced paths)
 */
function parseGitDiffHeader(line: string): { oldPath: string; newPath: string } | null {
  if (!line.startsWith('diff --git ')) return null;
  const rest = line.slice('diff --git '.length).trim();
  if (!rest) return null;

  // Case 1: One or both paths are C-quoted
  if (rest.startsWith('"')) {
    let escaped = false;
    let endQuote = -1;
    for (let i = 1; i < rest.length; i++) {
      if (escaped) {
        escaped = false;
      } else if (rest[i] === '\\') {
        escaped = true;
      } else if (rest[i] === '"') {
        endQuote = i;
        break;
      }
    }
    if (endQuote !== -1) {
      const firstRaw = rest.slice(0, endQuote + 1);
      const secondRaw = rest.slice(endQuote + 1).trim();
      if (secondRaw) {
        return {
          oldPath: stripDiffPrefix(unquoteGitPath(firstRaw), 'a/'),
          newPath: stripDiffPrefix(unquoteGitPath(secondRaw), 'b/'),
        };
      }
    }
  } else if (rest.endsWith('"')) {
    // Unquoted first path, quoted second path: find `"..."` at the end
    const spaceQuoteIdx = rest.indexOf(' "');
    if (spaceQuoteIdx !== -1) {
      const firstRaw = rest.slice(0, spaceQuoteIdx).trim();
      const secondRaw = rest.slice(spaceQuoteIdx + 1).trim();
      if (firstRaw && secondRaw) {
        return {
          oldPath: stripDiffPrefix(unquoteGitPath(firstRaw), 'a/'),
          newPath: stripDiffPrefix(unquoteGitPath(secondRaw), 'b/'),
        };
      }
    }
  }

  // Case 2: Standard `a/... b/...` (handles spaces in paths cleanly)
  if (rest.startsWith('a/')) {
    const candidates: number[] = [];
    let searchFrom = 2;
    while (searchFrom < rest.length) {
      const idx = rest.indexOf(' b/', searchFrom);
      if (idx === -1) break;
      candidates.push(idx);
      searchFrom = idx + 1;
    }

    if (candidates.length > 0) {
      // Prefer exact identical path split when file is not renamed
      for (const idx of candidates) {
        const left = rest.slice(2, idx);
        const right = rest.slice(idx + 3);
        if (left === right) {
          return { oldPath: left, newPath: right };
        }
      }
      const splitIdx = candidates[candidates.length - 1];
      return {
        oldPath: rest.slice(2, splitIdx).trim(),
        newPath: rest.slice(splitIdx + 3).trim(),
      };
    }
  }

  // Case 3: `--no-prefix` diffs (e.g. `diff --git src/foo.ts src/foo.ts` or spaced identical paths)
  if (rest.length % 2 === 1) {
    const mid = (rest.length - 1) / 2;
    if (rest[mid] === ' ') {
      const left = rest.slice(0, mid);
      const right = rest.slice(mid + 1);
      if (left === right) {
        return { oldPath: left, newPath: right };
      }
    }
  }

  const parts = rest.split(/\s+/);
  if (parts.length >= 2) {
    return {
      oldPath: stripDiffPrefix(parts[0], 'a/'),
      newPath: stripDiffPrefix(parts.slice(1).join(' '), 'b/'),
    };
  }

  return null;
}

/**
 * Determines whether `lines[idx]` (`--- ...`) and `lines[idx + 1]` (`+++ ...`)
 * form a real unified diff file header rather than removed/added code lines inside a hunk.
 */
function isUnifiedFileHeaderPair(lines: string[], idx: number): boolean {
  if (!lines[idx]?.startsWith('--- ') || !lines[idx + 1]?.startsWith('+++ ')) {
    return false;
  }
  if (idx + 2 >= lines.length) {
    return true;
  }
  const after = lines[idx + 2];
  if (
    after.startsWith('@@ ') ||
    after.startsWith('diff --git ') ||
    /^====\s+/.test(after) ||
    (after === '' && idx + 2 === lines.length - 1)
  ) {
    return true;
  }
  if (after.startsWith('--- ') && lines[idx + 3]?.startsWith('+++ ')) {
    return true;
  }
  return false;
}

function createCodeFile(filePath: string, status: CodeFile['status'] = 'modified'): CodeFile {
  return {
    id: '',
    path: filePath,
    language: inferLanguage(filePath),
    category: inferFileCategory(filePath),
    status,
    additions: 0,
    deletions: 0,
    lines: [],
  };
}

function updateCodeFilePath(file: CodeFile, nextPath: string): void {
  file.path = nextPath;
  file.language = inferLanguage(nextPath);
  file.category = inferFileCategory(nextPath);
}

/**
 * Parses unified diffs from:
 * - `git diff` / `git show` (including quoted/spaced paths and `--no-prefix`)
 * - `p4 describe -du <cl>` / `p4 diff -du`
 * - single-file or multi-file standard unified diffs (`--- a/...`, `+++ b/...`)
 */
export function parseUnifiedDiff(
  rawDiff: string,
  options?: {
    vcsType?: VcsType;
    changelistId?: string;
    title?: string;
    author?: string;
    repoName?: string;
    branchOrStream?: string;
  }
): ClarityDocument {
  const lines = rawDiff.replace(/\r\n/g, '\n').split('\n');
  const files: CodeFile[] = [];
  const usedFileIds = new Set<string>();

  const allocateUniqueFileId = (filePath: string, idx: number): string => {
    const baseId = slugifyFileId(filePath, idx);
    if (!usedFileIds.has(baseId)) {
      usedFileIds.add(baseId);
      return baseId;
    }
    let suffix = 2;
    while (usedFileIds.has(`${baseId}-${suffix}`)) {
      suffix++;
    }
    const uniqueId = `${baseId}-${suffix}`;
    usedFileIds.add(uniqueId);
    return uniqueId;
  };

  let currentFile: CodeFile | null = null;
  let currentFileHasExplicitHeader = false;
  let newLineNum = 1;
  let oldLineNum = 1;
  let commitMessageLines: string[] = [];
  let inDiffBody = false;

  const flushFile = () => {
    if (currentFile) {
      currentFile.id = allocateUniqueFileId(currentFile.path, files.length);
      files.push(currentFile);
      currentFile = null;
      currentFileHasExplicitHeader = false;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Perforce `p4 describe -du` header: "==== //Depot/Path/File.cpp#12 (text) ===="
    const p4Header = line.match(/^====\s+(.+?)(?:#\d+)?\s*(?:\([^)]+\))?\s*====$/);
    if (p4Header) {
      inDiffBody = true;
      flushFile();
      const filePath = p4Header[1].trim();
      currentFile = createCodeFile(filePath, 'modified');
      currentFileHasExplicitHeader = true;
      newLineNum = 1;
      oldLineNum = 1;
      continue;
    }

    // Git diff header: "diff --git ..." (prefixed, quoted, spaced, or --no-prefix)
    const gitHeader = parseGitDiffHeader(line);
    if (gitHeader) {
      inDiffBody = true;
      flushFile();
      const filePath = gitHeader.newPath || gitHeader.oldPath;
      currentFile = createCodeFile(filePath, 'modified');
      currentFileHasExplicitHeader = true;
      newLineNum = 1;
      oldLineNum = 1;
      continue;
    }

    // Paired `--- <old>` / `+++ <new>` unified diff header
    if (isUnifiedFileHeaderPair(lines, i)) {
      inDiffBody = true;
      const oldPath = parseUnifiedHeaderPath(line.slice(4), 'a/');
      const newPath = parseUnifiedHeaderPath(lines[i + 1].slice(4), 'b/');

      // If this pair immediately follows `diff --git` or `====` before any hunks,
      // attach it to the current file (and refine its path/status) rather than splitting.
      if (currentFile && currentFileHasExplicitHeader && currentFile.lines.length === 0) {
        if (oldPath === '/dev/null' && newPath && newPath !== '/dev/null') {
          if (currentFile.status === 'modified') currentFile.status = 'added';
          updateCodeFilePath(currentFile, newPath);
        } else if (newPath === '/dev/null' && oldPath && oldPath !== '/dev/null') {
          currentFile.status = 'deleted';
          updateCodeFilePath(currentFile, oldPath);
        } else if (newPath && newPath !== '/dev/null') {
          updateCodeFilePath(currentFile, newPath);
        }
        i++; // consume the paired `+++ ` line
        continue;
      }

      // Standalone unified diff file header (single-file or multi-file without `diff --git`)
      flushFile();
      let resolvedPath = '';
      let status: CodeFile['status'] = 'modified';
      if (oldPath === '/dev/null' && newPath && newPath !== '/dev/null') {
        resolvedPath = newPath;
        status = 'added';
      } else if (newPath === '/dev/null' && oldPath && oldPath !== '/dev/null') {
        resolvedPath = oldPath;
        status = 'deleted';
      } else {
        resolvedPath = (newPath && newPath !== '/dev/null' ? newPath : oldPath) || '';
      }

      if (resolvedPath && resolvedPath !== '/dev/null') {
        currentFile = createCodeFile(resolvedPath, status);
        currentFileHasExplicitHeader = false;
        newLineNum = 1;
        oldLineNum = 1;
      }
      i++; // consume the paired `+++ ` line
      continue;
    }

    // Fallback: standalone `+++ ` header without a preceding `--- `
    if (line.startsWith('+++ ') && !currentFile) {
      inDiffBody = true;
      const rawPath = parseUnifiedHeaderPath(line.slice(4), 'b/');
      if (rawPath && rawPath !== '/dev/null') {
        currentFile = createCodeFile(rawPath, 'modified');
        currentFileHasExplicitHeader = false;
        newLineNum = 1;
        oldLineNum = 1;
      }
      continue;
    }

    if (!inDiffBody) {
      if (line.trim()) commitMessageLines.push(line);
      continue;
    }

    if (!currentFile) continue;

    if (line.startsWith('new file mode')) {
      currentFile.status = 'added';
      continue;
    }
    if (line.startsWith('deleted file mode')) {
      currentFile.status = 'deleted';
      continue;
    }
    if (line.startsWith('rename to ')) {
      currentFile.status = 'renamed';
      const renamedPath = unquoteGitPath(line.slice('rename to '.length));
      if (renamedPath) {
        updateCodeFilePath(currentFile, renamedPath);
      }
      continue;
    }
    if (
      line.startsWith('index ') ||
      line.startsWith('rename from ') ||
      line.startsWith('similarity index ') ||
      line.startsWith('dissimilarity index ') ||
      line.startsWith('old mode') ||
      line.startsWith('new mode') ||
      line.startsWith('Binary files ') ||
      (currentFileHasExplicitHeader &&
        currentFile.lines.length === 0 &&
        (line.startsWith('--- ') || line.startsWith('+++ ')))
    ) {
      continue;
    }

    // Hunk header: @@ -12,7 +14,11 @@ optional context
    const hunkMatch = line.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)$/);
    if (hunkMatch) {
      currentFileHasExplicitHeader = false;
      oldLineNum = Number.parseInt(hunkMatch[1], 10);
      newLineNum = Number.parseInt(hunkMatch[2], 10);
      const context = hunkMatch[3]?.trim() ?? '';
      if (context) {
        if (!currentFile.hunkSymbols) {
          currentFile.hunkSymbols = [];
        }
        if (!currentFile.hunkSymbols.some((entry) => entry.lineNumber === newLineNum)) {
          currentFile.hunkSymbols.push({ lineNumber: newLineNum, symbol: context });
        }
      }
      continue;
    }

    if (line.startsWith('+')) {
      if (newLineNum < 1) newLineNum = 1;
      const codeLine: CodeLine = {
        lineNumber: newLineNum++,
        text: line.slice(1),
        change: 'added',
      };
      currentFile.lines.push(codeLine);
      currentFile.additions++;
      continue;
    }

    if (line.startsWith('-')) {
      const oldLine = oldLineNum > 0 ? oldLineNum : 1;
      const lineNumber = newLineNum > 0 ? newLineNum : oldLine;
      oldLineNum++;
      const codeLine: CodeLine = {
        lineNumber,
        oldLineNumber: oldLine,
        text: line.slice(1),
        change: 'removed',
      };
      currentFile.lines.push(codeLine);
      currentFile.deletions++;
      continue;
    }

    if (line.startsWith(' ')) {
      if (newLineNum < 1) newLineNum = 1;
      if (oldLineNum < 1) oldLineNum = 1;
      const codeLine: CodeLine = {
        lineNumber: newLineNum++,
        oldLineNumber: oldLineNum++,
        text: line.slice(1),
        change: 'context',
      };
      currentFile.lines.push(codeLine);
      continue;
    }
  }

  flushFile();

  // Fallback: if user pasted raw code instead of a unified diff, wrap it as a single snippet file.
  if (files.length === 0 && rawDiff.trim().length > 0) {
    const rawLines = rawDiff.replace(/\r\n/g, '\n').split('\n');
    files.push({
      id: 'file-snippet-1',
      path: 'Snippet.cpp',
      language: 'cpp',
      status: 'added',
      additions: rawLines.length,
      deletions: 0,
      lines: rawLines.map((text, idx) => ({
        lineNumber: idx + 1,
        text,
        change: 'added',
      })),
    });
  }

  const additions = files.reduce((acc, f) => acc + f.additions, 0);
  const deletions = files.reduce((acc, f) => acc + f.deletions, 0);

  // Extract a clean title from Perforce/Git preamble if not provided
  const inferredP4Cl = rawDiff.match(/^Change\s+(\d+)\s+by\s+([^\s@]+)/m);
  const vcsType: VcsType =
    options?.vcsType ?? (inferredP4Cl || rawDiff.includes('==== //') ? 'perforce' : rawDiff.includes('diff --git') ? 'git' : 'diff');

  const changelistId =
    options?.changelistId ?? (inferredP4Cl ? `CL #${inferredP4Cl[1]}` : vcsType === 'git' ? 'GIT-DIFF' : 'IMPORTED');

  const cleanPreamble = commitMessageLines
    .filter((l) => !l.startsWith('Affected files') && !l.startsWith('Differences ...'))
    .slice(0, 6)
    .join('\n')
    .trim();

  const firstFile = files[0];
  const firstAddedLine =
    firstFile?.lines.find((l) => l.change === 'added')?.lineNumber ??
    firstFile?.lines[0]?.lineNumber ??
    1;

  // Seed one initial trace step per changed file (prioritizing core/largest diffs, up to 24 files)
  const prioritizedFiles = [...files].sort((a, b) => {
    const score = (f: CodeFile) =>
      (f.category === 'core' ? 1000 : f.category === 'wiring' ? 500 : 0) + f.additions + f.deletions;
    return score(b) - score(a);
  });
  const seedSteps = prioritizedFiles.slice(0, 24).map((file, idx) => {
    const firstChange = file.lines.find((l) => l.change === 'added' || l.change === 'removed');
    const focusLine = firstChange?.lineNumber ?? file.lines[0]?.lineNumber ?? 1;
    const maxFileLine = file.lines.reduce((max, l) => Math.max(max, l.lineNumber), focusLine);
    const endLine = Math.max(focusLine, Math.min(focusLine + 4, maxFileLine));
    const shortName = file.path.split('/').pop() ?? file.path;
    return {
      id: `imported-step-${idx + 1}`,
      title: `Inspect changes in ${shortName}`,
      phase: idx === 0 ? 'Entry Point' : `File ${idx + 1}`,
      fileId: file.id,
      startLine: focusLine,
      endLine,
      narrative: `Imported ${file.additions} additions and ${file.deletions} deletions in ${file.path}. Use the AI Agent panel to generate a full step-by-step execution trace and propose core concepts.`,
      whyThisMatters: 'Reviewing each modified hunk in execution order helps verify intent and spot subtle edge cases.',
      callStack: [
        {
          fn: `${shortName}:${focusLine}`,
          fileId: file.id,
          fileName: shortName,
          line: focusLine,
        },
      ],
      watches: [
        {
          name: 'file.additions',
          value: `+${file.additions}`,
          type: 'int',
          changed: true,
          scope: 'local' as const,
        },
        {
          name: 'file.deletions',
          value: `-${file.deletions}`,
          type: 'int',
          changed: file.deletions > 0,
          scope: 'local' as const,
        },
      ],
    };
  });

  const now = new Date().toISOString();

  return {
    schemaVersion: '1.0',
    id: `cl-${Date.now()}`,
    title: options?.title || (inferredP4Cl ? `Perforce Changelist ${inferredP4Cl[1]}` : `Imported Changelist (${files.length} files)`),
    summary:
      cleanPreamble ||
      `Imported ${files.length} changed file(s) (+${additions} / -${deletions}). Open the AI Agent panel to propose core concepts for confirmation, build a deep debugger walkthrough, or answer reviewer questions.`,
    createdAt: now,
    updatedAt: now,
    author: options?.author ?? (inferredP4Cl ? inferredP4Cl[2] : 'Author'),
    vcs: {
      type: vcsType,
      changelistId,
      repoName: options?.repoName,
      branchOrStream: options?.branchOrStream,
      commitMessage: cleanPreamble || undefined,
      stats: {
        filesChanged: files.length,
        additions,
        deletions,
      },
    },
    files,
    conceptProposals: [
      {
        id: `prop-imported-1`,
        title: `Architecture & Data Flow in ${firstFile?.path.split('/').pop() ?? 'this CL'}`,
        category: 'Core Mechanics',
        difficulty: 'intermediate',
        relevance: `Touches ${files.length} file(s) (+${additions}/-${deletions}). Confirm to generate a visual breakdown with diagrams and examples.`,
        touchedSymbols: files.slice(0, 4).map((f) => f.path.split('/').pop() ?? f.path),
        status: 'pending',
      },
    ],
    concepts: [],
    traces: seedSteps.length
      ? [
          {
            id: 'trace-imported-overview',
            title: 'Imported Diff Walkthrough',
            badge: 'Auto-Seeded',
            description:
              'Initial file-by-file jump path generated directly from your diff. Prompt the AI Agent to turn this into an execution-order fake-debug trace.',
            steps: seedSteps,
          },
        ]
      : [],
    qa: [
      {
        id: 'qa-imported-1',
        question: 'What are the highest-risk edge cases or regressions introduced by this changelist?',
        askedBy: 'Review Checklist',
        role: 'reviewer',
        status: 'unanswered',
        pinned: true,
        tags: ['risk', 'review'],
        anchor: firstFile
          ? {
              fileId: firstFile.id,
              filePath: firstFile.path,
              startLine: firstAddedLine,
              label: `${firstFile.path.split('/').pop()}:${firstAddedLine}`,
            }
          : undefined,
        createdAt: now,
      },
    ],
  };
}
