/**
 * Shared pure review-guidance utilities (Node/CLI/browser safe; zero DOM or fs deps).
 *
 * Provides:
 * - Architectural reading-order prioritization (`CATEGORY_ORDER`, `orderFilesByCategory`)
 * - File-level open critical & handled risk counting (`countFileCriticalRisks`, `countFileHandledRisks`)
 * - Empirically calibrated reading-time estimation (`estimateFileReadingMinutes`)
 * - Guided reading path & cognitive budget tracking (`computeGuidedReadingPath`)
 * - Cross-file related-changes detection (`findRelatedChangedFiles`)
 */

import type {
  ChangeMapBoundary,
  ClarityDocument,
  CodeAnchor,
  CodeFile,
  ConceptBreakdown,
  FileCategory,
} from './schema';
import { baseName, dirName } from './pathUtils';
import { isOpenCriticalRisk, isRiskHandled } from './riskSemantics';

/**
 * Architectural reading priority for changed files:
 * core logic first, then wiring/interfaces, config/build, and tests last.
 */
export const CATEGORY_ORDER: Record<FileCategory, number> = {
  core: 0,
  wiring: 1,
  config: 2,
  test: 3,
};

const CATEGORY_LABELS: Record<FileCategory | 'other', string> = {
  core: 'Core logic',
  wiring: 'Wiring & interfaces',
  config: 'Config & build',
  test: 'Tests',
  other: 'Other',
};

const UNKNOWN_CATEGORY_RANK = 4;

/** Cognitive budget threshold in minutes (Cohen / SmartBear 2006 ~60 min ceiling). */
const COGNITIVE_BUDGET_MINUTES = 60;

export interface GuidedFileStep {
  file: CodeFile;
  order: number;
  category: FileCategory | 'other';
  /** Open critical risk count (`flagged` or `high` + `unverified` assumptions, plus high-severity boundaries). */
  criticalRiskCount: number;
  churn: number;
  estimatedMinutes: number;
  reviewed: boolean;
  reason: string;
}

export interface GuidedReadingPath {
  steps: GuidedFileStep[];
  totalMinutes: number;
  remainingMinutes: number;
  reviewedCount: number;
  totalCount: number;
  unreviewedCriticalCount: number;
  isOverCognitiveBudget: boolean;
  isRemainingOverBudget: boolean;
  nextUnreviewedCriticalFile: GuidedFileStep | null;
  nextRecommendedFile: GuidedFileStep | null;
}

export type RelatedFileRelation =
  | 'test-counterpart'
  | 'header-impl'
  | 'imports'
  | 'shared-boundary'
  | 'shared-concept'
  | 'same-module';

export interface RelatedChangedFile {
  file: CodeFile;
  relation: RelatedFileRelation;
  label: string;
  score: number;
}

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase();
}

function getCategoryRank(category?: FileCategory): number {
  if (category && category in CATEGORY_ORDER) {
    return CATEGORY_ORDER[category];
  }
  return UNKNOWN_CATEGORY_RANK;
}

function resolveCategory(category?: FileCategory): FileCategory | 'other' {
  if (category && category in CATEGORY_ORDER) {
    return category;
  }
  return 'other';
}

/**
 * Returns a new array of files stably sorted by architectural category priority
 * (`core` -> `wiring` -> `config` -> `test` -> unknown/missing).
 */
export function orderFilesByCategory(files: CodeFile[]): CodeFile[] {
  return files
    .map((file, index) => ({ file, index, rank: getCategoryRank(file.category) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.file);
}

function anchorMatchesFileNormalized(
  anchor: { fileId?: string; filePath?: string } | undefined,
  file: CodeFile,
  normalizedTargetPath: string,
  targetBaseName: string
): boolean {
  if (!anchor) return false;
  if (anchor.fileId && anchor.fileId === file.id) return true;
  if (anchor.filePath) {
    const raw = anchor.filePath;
    const normalizedAnchorPath = normalizePath(raw);
    if (normalizedAnchorPath === normalizedTargetPath) return true;
    if (!raw.includes('/') && !raw.includes('\\')) {
      const anchorBase = baseName(normalizedAnchorPath).toLowerCase();
      if (anchorBase && targetBaseName && anchorBase === targetBaseName) return true;
    }
  }
  return false;
}

function boundaryMatchesFileIdsNormalized(
  boundaryFileIds: readonly string[],
  file: CodeFile,
  normalizedTargetPath: string,
  targetBaseName: string
): boolean {
  for (const ref of boundaryFileIds) {
    if (!ref) continue;
    if (ref === file.id) return true;
    const normalizedRef = normalizePath(ref);
    if (normalizedRef === normalizedTargetPath) return true;
    if (!ref.includes('/') && !ref.includes('\\')) {
      const refBase = baseName(normalizedRef).toLowerCase();
      if (refBase && targetBaseName && refBase === targetBaseName) return true;
    }
  }
  return false;
}

/**
 * Matches a `CodeAnchor` against a `CodeFile` by `fileId`, normalized `filePath`,
 * or slash-guarded basename-only fallback (so `src/a/index.ts` never matches `src/b/index.ts`).
 */
export function anchorMatchesFile(
  anchor: CodeAnchor | undefined,
  file: CodeFile
): boolean {
  const normalizedTargetPath = normalizePath(file.path);
  const targetBaseName = baseName(normalizedTargetPath).toLowerCase();
  return anchorMatchesFileNormalized(anchor, file, normalizedTargetPath, targetBaseName);
}

/**
 * Matches a `ChangeMapBoundary` against a `CodeFile` by `fileId`, normalized path,
 * or slash-guarded basename-only fallback.
 */
export function boundaryMatchesFile(
  boundary: ChangeMapBoundary,
  file: CodeFile
): boolean {
  const normalizedTargetPath = normalizePath(file.path);
  const targetBaseName = baseName(normalizedTargetPath).toLowerCase();
  return boundaryMatchesFileIdsNormalized(
    boundary.fileIds,
    file,
    normalizedTargetPath,
    targetBaseName
  );
}

/**
 * Matches a `ConceptBreakdown` against a `CodeFile` by `fileId`, normalized path
 * in `concept.relatedFiles`, or slash-guarded basename-only fallback.
 */
export function conceptMatchesFile(
  concept: ConceptBreakdown,
  file: CodeFile
): boolean {
  const normalizedTargetPath = normalizePath(file.path);
  const targetBaseName = baseName(normalizedTargetPath).toLowerCase();
  return (concept.relatedFiles ?? []).some((ref) => {
    if (!ref) return false;
    if (ref === file.id || ref === file.path) return true;
    const normalizedRef = normalizePath(ref);
    if (normalizedRef === normalizedTargetPath) return true;
    if (!ref.includes('/') && !ref.includes('\\')) {
      const refBase = baseName(normalizedRef).toLowerCase();
      return Boolean(refBase && targetBaseName && refBase === targetBaseName);
    }
    return false;
  });
}

/**
 * Counts `flagged` (TODO) assumptions attached to `file` via `anchorMatchesFile`.
 */
export function countFileTodoRisks(doc: ClarityDocument, file: CodeFile): number {
  if (!doc.assumptions) return 0;
  let count = 0;
  for (const assumption of doc.assumptions) {
    if (assumption.status === 'flagged' && anchorMatchesFile(assumption.anchor, file)) {
      count++;
    }
  }
  return count;
}

/**
 * Formats a compact, unambiguous file- or CL-level risk count label distinguishing
 * explicit `TODO` (`flagged`) items from other open critical risks (high checks / boundaries).
 */
export function formatFileRiskCountLabel(criticalCount: number, todoCount: number): string {
  const safeCritical = Math.max(0, criticalCount);
  const safeTodo = Math.max(0, Math.min(todoCount, safeCritical));
  const otherOpen = safeCritical - safeTodo;
  if (safeTodo > 0 && otherOpen > 0) {
    return `${safeTodo} TODO · ${otherOpen} open`;
  }
  if (safeTodo > 0) {
    return `${safeTodo} TODO`;
  }
  return `${safeCritical} open`;
}

/**
 * Returns `true` when `file` has at least one `flagged` (TODO) assumption
 * attached to it via `anchorMatchesFile`.
 */
export function fileHasFlaggedTodo(doc: ClarityDocument, file: CodeFile): boolean {
  return countFileTodoRisks(doc, file) > 0;
}

/**
 * Counts open critical risks associated with a file:
 * - `doc.assumptions` matching `file.id`, normalized `file.path`, or basename where
 *   `isOpenCriticalRisk(assumption)` is true (`flagged` OR `high` + `unverified`);
 *   already-`verified` (handled) safeguards are excluded.
 * - `doc.changeMap?.boundaries` matching `file.id`, `file.path`, or basename where `severity === 'high'`
 */
export function countFileCriticalRisks(doc: ClarityDocument, file: CodeFile): number {
  let count = 0;
  const normalizedTargetPath = normalizePath(file.path);
  const targetBaseName = baseName(normalizedTargetPath).toLowerCase();

  if (doc.assumptions) {
    for (const assumption of doc.assumptions) {
      if (!isOpenCriticalRisk(assumption)) {
        continue;
      }
      if (
        anchorMatchesFileNormalized(assumption.anchor, file, normalizedTargetPath, targetBaseName)
      ) {
        count++;
      }
    }
  }

  if (doc.changeMap?.boundaries) {
    for (const boundary of doc.changeMap.boundaries) {
      if (
        boundary.severity === 'high' &&
        boundaryMatchesFileIdsNormalized(
          boundary.fileIds,
          file,
          normalizedTargetPath,
          targetBaseName
        )
      ) {
        count++;
      }
    }
  }

  return count;
}

/**
 * Counts already-handled (`verified`) safeguards anchored to a file
 * (matched by `fileId`, normalized `filePath`, or basename), so UIs can surface
 * verified protections calmly without inflating open critical risk counts.
 */
export function countFileHandledRisks(doc: ClarityDocument, file: CodeFile): number {
  let count = 0;
  const normalizedTargetPath = normalizePath(file.path);
  const targetBaseName = baseName(normalizedTargetPath).toLowerCase();

  if (doc.assumptions) {
    for (const assumption of doc.assumptions) {
      if (!isRiskHandled(assumption)) {
        continue;
      }
      if (
        anchorMatchesFileNormalized(assumption.anchor, file, normalizedTargetPath, targetBaseName)
      ) {
        count++;
      }
    }
  }

  return count;
}

/**
 * Estimates focused review time in minutes for a single changed file.
 *
 * Grounded in Cohen / SmartBear (2006) empirical code inspection pacing
 * (~300–500 LOC/hr, roughly 10 raw diff lines/min across additions + deletions),
 * plus +2 minutes per open critical risk requiring deeper verification, with a 1-minute floor.
 */
export function estimateFileReadingMinutes(file: CodeFile, criticalRiskCount: number): number {
  const changedLines = Math.max(0, (file.additions || 0) + (file.deletions || 0));
  const safeRisks = Math.max(0, criticalRiskCount);
  return Math.max(1, Math.ceil(changedLines / 10) + safeRisks * 2);
}

function buildStepReason(
  file: CodeFile,
  category: FileCategory | 'other',
  criticalRiskCount: number
): string {
  const categoryLabel = CATEGORY_LABELS[category];
  if (criticalRiskCount > 0) {
    const riskWord = criticalRiskCount === 1 ? 'open critical risk' : 'open critical risks';
    return `${criticalRiskCount} ${riskWord} · ${categoryLabel}`;
  }
  return `${categoryLabel} · +${file.additions}/-${file.deletions}`;
}

/**
 * Computes a guided architectural reading path and cognitive time budget across all
 * files in a ClarityDocument.
 *
 * Ordering:
 * 1. Category rank (`core` -> `wiring` -> `config` -> `test` -> `other`)
 * 2. Open critical risk count descending
 * 3. Diff churn (`additions + deletions`) descending
 * 4. Original file index ascending (stable tie-breaker)
 */
export function computeGuidedReadingPath(
  doc: ClarityDocument,
  checkedFileIds?: ReadonlySet<string>
): GuidedReadingPath {
  const enriched = doc.files.map((file, index) => {
    const category = resolveCategory(file.category);
    const rank = getCategoryRank(file.category);
    const criticalRiskCount = countFileCriticalRisks(doc, file);
    const churn = Math.max(0, (file.additions || 0) + (file.deletions || 0));
    const estimatedMinutes = estimateFileReadingMinutes(file, criticalRiskCount);
    const reviewed = checkedFileIds ? checkedFileIds.has(file.id) : false;
    return {
      file,
      index,
      rank,
      category,
      criticalRiskCount,
      churn,
      estimatedMinutes,
      reviewed,
    };
  });

  enriched.sort(
    (a, b) =>
      a.rank - b.rank ||
      b.criticalRiskCount - a.criticalRiskCount ||
      b.churn - a.churn ||
      a.index - b.index
  );

  const steps: GuidedFileStep[] = enriched.map((item, idx) => ({
    file: item.file,
    order: idx + 1,
    category: item.category,
    criticalRiskCount: item.criticalRiskCount,
    churn: item.churn,
    estimatedMinutes: item.estimatedMinutes,
    reviewed: item.reviewed,
    reason: buildStepReason(item.file, item.category, item.criticalRiskCount),
  }));

  let totalMinutes = 0;
  let remainingMinutes = 0;
  let reviewedCount = 0;
  let unreviewedCriticalCount = 0;
  let nextUnreviewedCriticalFile: GuidedFileStep | null = null;
  let nextRecommendedFile: GuidedFileStep | null = null;

  for (const step of steps) {
    totalMinutes += step.estimatedMinutes;
    if (step.reviewed) {
      reviewedCount++;
    } else {
      remainingMinutes += step.estimatedMinutes;
      if (!nextRecommendedFile) {
        nextRecommendedFile = step;
      }
      if (step.criticalRiskCount > 0) {
        unreviewedCriticalCount++;
        if (!nextUnreviewedCriticalFile) {
          nextUnreviewedCriticalFile = step;
        }
      }
    }
  }

  return {
    steps,
    totalMinutes,
    remainingMinutes,
    reviewedCount,
    totalCount: steps.length,
    unreviewedCriticalCount,
    isOverCognitiveBudget: totalMinutes > COGNITIVE_BUDGET_MINUTES,
    isRemainingOverBudget: remainingMinutes > COGNITIVE_BUDGET_MINUTES,
    nextUnreviewedCriticalFile,
    nextRecommendedFile,
  };
}

// ---------------------------------------------------------------------------
// Cross-File Related-Changes Detection
// ---------------------------------------------------------------------------

const HEADER_EXTENSIONS = new Set(['.h', '.hpp', '.hh', '.hxx']);
const IMPL_EXTENSIONS = new Set(['.c', '.cpp', '.cc', '.cxx', '.mm', '.m']);

interface ParsedFileParts {
  name: string;
  nameLower: string;
  stem: string;
  stemLower: string;
  extLower: string;
  dir: string;
  dirLower: string;
  normalizedPath: string;
  pathWithoutExtLower: string;
  testNormalizedStemLower: string;
  isTestName: boolean;
}

function parseFileParts(filePath: string): ParsedFileParts {
  const name = baseName(filePath);
  const nameLower = name.toLowerCase();
  const lastDot = name.lastIndexOf('.');
  const stem = lastDot > 0 ? name.slice(0, lastDot) : name;
  const extLower = lastDot > 0 ? name.slice(lastDot).toLowerCase() : '';
  const dir = dirName(filePath);
  const dirLower = normalizePath(dir);
  const normalizedPath = normalizePath(filePath);
  const stemLower = stem.toLowerCase();
  const pathWithoutExtLower = dirLower ? `${dirLower}/${stemLower}` : stemLower;

  let normalizedStem = stem;
  let isTestName = false;

  // Strip dot/underscore/hyphen test or spec suffixes (e.g. foo.test, foo_spec, foo-test)
  const sepSuffixMatch = normalizedStem.match(/^(.+)[._-](?:test|tests|spec|specs)$/i);
  if (sepSuffixMatch && sepSuffixMatch[1]) {
    normalizedStem = sepSuffixMatch[1];
    isTestName = true;
  } else {
    // Strip prefix test_ / spec_ (e.g. test_foo.py)
    const sepPrefixMatch = normalizedStem.match(/^(?:test|spec)[._-](.+)$/i);
    if (sepPrefixMatch && sepPrefixMatch[1]) {
      normalizedStem = sepPrefixMatch[1];
      isTestName = true;
    } else {
      // Strip CamelCase Test / Tests / Spec suffix (e.g. FooTest.cpp, FooSpec.cpp)
      const camelSuffixMatch = normalizedStem.match(/^(.+?)(?:Tests?|Spec)$/);
      if (camelSuffixMatch && camelSuffixMatch[1]) {
        normalizedStem = camelSuffixMatch[1];
        isTestName = true;
      } else {
        // Strip CamelCase Test prefix (e.g. TestFoo.cpp)
        const camelPrefixMatch = normalizedStem.match(/^Test([A-Z].+)$/);
        if (camelPrefixMatch && camelPrefixMatch[1]) {
          normalizedStem = camelPrefixMatch[1];
          isTestName = true;
        }
      }
    }
  }

  return {
    name,
    nameLower,
    stem,
    stemLower,
    extLower,
    dir,
    dirLower,
    normalizedPath,
    pathWithoutExtLower,
    testNormalizedStemLower: normalizedStem.toLowerCase(),
    isTestName,
  };
}

function isTestCounterpart(
  aFile: CodeFile,
  a: ParsedFileParts,
  bFile: CodeFile,
  b: ParsedFileParts
): boolean {
  if (!a.testNormalizedStemLower || a.testNormalizedStemLower !== b.testNormalizedStemLower) {
    return false;
  }
  const aIsTest = a.isTestName || aFile.category === 'test';
  const bIsTest = b.isTestName || bFile.category === 'test';
  return aIsTest !== bIsTest;
}

function isHeaderImplPair(a: ParsedFileParts, b: ParsedFileParts): boolean {
  if (!a.stemLower || a.stemLower !== b.stemLower) {
    return false;
  }
  return (
    (HEADER_EXTENSIONS.has(a.extLower) && IMPL_EXTENSIONS.has(b.extLower)) ||
    (IMPL_EXTENSIONS.has(a.extLower) && HEADER_EXTENSIONS.has(b.extLower))
  );
}

/**
 * Extracts normalized import/include/require specifiers referenced in a file's diff lines.
 */
function extractImportSpecifiers(file: CodeFile): string[] {
  const specifiers: string[] = [];
  const patterns: RegExp[] = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /#\s*include\s*[<"]([^>"]+)[>"]/g,
    /^\s*from\s+([A-Za-z0-9_.]+)\s+import\b/g,
    /^\s*import\s+([A-Za-z0-9_.]+)/g,
  ];

  for (const line of file.lines) {
    const text = line.text;
    for (const pattern of patterns) {
      pattern.lastIndex = 0;
      let match = pattern.exec(text);
      while (match) {
        const raw = match[1]?.trim();
        if (raw) {
          specifiers.push(raw);
        }
        match = pattern.exec(text);
      }
    }
  }

  return specifiers;
}

const JS_TO_TS_EXT_MAP: Record<string, readonly string[]> = {
  '.js': ['.ts', '.tsx', '.js', '.jsx'],
  '.jsx': ['.tsx', '.jsx'],
  '.mjs': ['.mts', '.mjs'],
  '.cjs': ['.cts', '.cjs'],
};

/**
 * Resolves a relative POSIX specifier (`./...`, `../...`, `.`, `..`) against
 * `sourceDir`, returning a normalized repo-relative POSIX path or `null` if
 * the specifier traverses above the repository root.
 */
function resolveRelativePosixPath(sourceDir: string, relativeSpec: string): string | null {
  const cleanDir = sourceDir.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  const stack = cleanDir ? cleanDir.split('/').filter(Boolean) : [];
  const parts = relativeSpec.replace(/\\/g, '/').replace(/\/+$/, '').split('/');

  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length === 0) {
        return null;
      }
      stack.pop();
    } else {
      stack.push(part);
    }
  }

  return stack.join('/');
}

function specifierMatchesFile(
  specifier: string,
  target: ParsedFileParts,
  sourceDir?: string
): boolean {
  const rawNormalized = specifier.replace(/\\/g, '/').trim();
  if (!rawNormalized) return false;

  const isRelative =
    rawNormalized === '.' ||
    rawNormalized === '..' ||
    rawNormalized.startsWith('./') ||
    rawNormalized.startsWith('../');

  if (isRelative && sourceDir !== undefined) {
    const resolved = resolveRelativePosixPath(sourceDir, rawNormalized);
    if (resolved === null) return false;

    const resolvedLower = resolved.toLowerCase();

    // Exact resolved file path (e.g. `./types.ts` -> `src/a/types.ts`)
    if (resolvedLower === target.normalizedPath) {
      return true;
    }

    // Resolved directory + stem without extension (e.g. `./types` -> `src/a/types` matches `src/a/types.ts`)
    if (resolvedLower === target.pathWithoutExtLower) {
      return true;
    }

    // Directory import resolving to `dir/index.*` (e.g. `./dir` or `../dir` -> `src/a/dir/index.ts`)
    if (target.stemLower === 'index' && resolvedLower === target.dirLower) {
      return true;
    }

    // ESM TypeScript imports using `.js`/`.mjs`/`.cjs`/`.jsx` extension for `.ts`/`.tsx`/`.mts`/`.cts`
    const resolvedBase = baseName(resolvedLower);
    const dotIdx = resolvedBase.lastIndexOf('.');
    if (dotIdx > 0) {
      const specExt = resolvedBase.slice(dotIdx);
      const allowedTargetExts = JS_TO_TS_EXT_MAP[specExt];
      if (allowedTargetExts && allowedTargetExts.includes(target.extLower)) {
        const resolvedWithoutExt = resolvedLower.slice(0, resolvedLower.length - specExt.length);
        if (resolvedWithoutExt === target.pathWithoutExtLower) {
          return true;
        }
      }
    }

    return false;
  }

  const normalized = rawNormalized.replace(/\/+$/, '');
  if (!normalized) return false;

  const specBase = baseName(normalized).toLowerCase();
  if (!specBase) return false;

  // Exact filename match (e.g. `#include "foo.h"`, `from './foo.ts'`)
  if (specBase === target.nameLower) {
    return true;
  }

  // Matches stem directly (e.g. `from './foo'`, `from './foo.test'` for `foo.test.ts`)
  const matchesStem = (candidateStem: string): boolean => {
    if (!candidateStem || candidateStem !== target.stemLower) return false;
    if (target.stemLower === 'index') {
      // Avoid noisy matches on generic `index` unless parent folder name also matches
      const targetParent = baseName(target.dir).toLowerCase();
      const specParent = baseName(dirName(normalized)).toLowerCase();
      return Boolean(targetParent) && targetParent === specParent;
    }
    return true;
  };

  if (matchesStem(specBase)) {
    return true;
  }

  const lastDot = specBase.lastIndexOf('.');
  if (lastDot > 0) {
    const specStem = specBase.slice(0, lastDot);
    if (matchesStem(specStem)) {
      return true;
    }
    // Dotted module path without slashes (e.g. Python `from pkg.sub.foo import bar`)
    if (!normalized.includes('/')) {
      const lastSegment = specBase.slice(lastDot + 1);
      if (matchesStem(lastSegment)) {
        return true;
      }
    }
  }

  return false;
}

function fileImportsTarget(
  specifiers: string[],
  target: ParsedFileParts,
  sourceDir?: string
): boolean {
  for (const spec of specifiers) {
    if (specifierMatchesFile(spec, target, sourceDir)) {
      return true;
    }
  }
  return false;
}

function buildSharedConceptAndTracePeers(
  doc: ClarityDocument,
  activeFileId: string
): Set<string> {
  const peers = new Set<string>();
  const pathToId = new Map<string, string>();
  const validIds = new Set<string>();

  for (const file of doc.files) {
    validIds.add(file.id);
    pathToId.set(normalizePath(file.path), file.id);
  }

  const resolveRefToFileId = (ref?: string): string | null => {
    if (!ref) return null;
    if (validIds.has(ref)) return ref;
    return pathToId.get(normalizePath(ref)) ?? null;
  };

  for (const concept of doc.concepts) {
    const fileIds = new Set<string>();
    for (const ref of concept.relatedFiles) {
      const id = resolveRefToFileId(ref);
      if (id) fileIds.add(id);
    }
    for (const block of concept.blocks) {
      if ('anchor' in block && block.anchor) {
        const byId = resolveRefToFileId(block.anchor.fileId);
        if (byId) fileIds.add(byId);
        const byPath = resolveRefToFileId(block.anchor.filePath);
        if (byPath) fileIds.add(byPath);
      }
    }
    if (fileIds.has(activeFileId)) {
      for (const id of fileIds) {
        if (id !== activeFileId) peers.add(id);
      }
    }
  }

  for (const trace of doc.traces) {
    const fileIds = new Set<string>();
    for (const step of trace.steps) {
      const id = resolveRefToFileId(step.fileId);
      if (id) fileIds.add(id);
    }
    if (fileIds.has(activeFileId)) {
      for (const id of fileIds) {
        if (id !== activeFileId) peers.add(id);
      }
    }
  }

  return peers;
}

function buildSharedBoundaryPeers(doc: ClarityDocument, activeFileId: string): Set<string> {
  const peers = new Set<string>();
  if (!doc.changeMap?.boundaries) return peers;

  for (const boundary of doc.changeMap.boundaries) {
    if (boundary.fileIds.includes(activeFileId)) {
      for (const id of boundary.fileIds) {
        if (id !== activeFileId) {
          peers.add(id);
        }
      }
    }
  }

  return peers;
}

/**
 * Finds changed files in the same document that are structurally or semantically
 * related to `activeFileId`, deduplicated by file ID (keeping highest-priority relation),
 * sorted by score descending then diff churn descending, up to `limit`.
 */
export function findRelatedChangedFiles(
  doc: ClarityDocument,
  activeFileId: string,
  limit = 6
): RelatedChangedFile[] {
  if (limit <= 0) return [];

  const activeFile = doc.files.find((f) => f.id === activeFileId);
  if (!activeFile) return [];

  const activeParts = parseFileParts(activeFile.path);
  const activeImports = extractImportSpecifiers(activeFile);
  const boundaryPeers = buildSharedBoundaryPeers(doc, activeFileId);
  const conceptPeers = buildSharedConceptAndTracePeers(doc, activeFileId);

  const results: RelatedChangedFile[] = [];

  for (const candidate of doc.files) {
    if (candidate.id === activeFileId) continue;

    const candidateParts = parseFileParts(candidate.path);

    if (isTestCounterpart(activeFile, activeParts, candidate, candidateParts)) {
      results.push({
        file: candidate,
        relation: 'test-counterpart',
        label: 'Test counterpart',
        score: 100,
      });
      continue;
    }

    if (isHeaderImplPair(activeParts, candidateParts)) {
      results.push({
        file: candidate,
        relation: 'header-impl',
        label: 'Header / implementation',
        score: 95,
      });
      continue;
    }

    const candidateImports = extractImportSpecifiers(candidate);
    if (
      fileImportsTarget(activeImports, candidateParts, activeParts.dir) ||
      fileImportsTarget(candidateImports, activeParts, candidateParts.dir)
    ) {
      results.push({
        file: candidate,
        relation: 'imports',
        label: 'Imports / includes',
        score: 85,
      });
      continue;
    }

    if (boundaryPeers.has(candidate.id)) {
      results.push({
        file: candidate,
        relation: 'shared-boundary',
        label: 'Shared boundary',
        score: 75,
      });
      continue;
    }

    if (conceptPeers.has(candidate.id)) {
      results.push({
        file: candidate,
        relation: 'shared-concept',
        label: 'Shared concept / trace',
        score: 65,
      });
      continue;
    }

    if (activeParts.dir.length > 0 && activeParts.dir === candidateParts.dir) {
      results.push({
        file: candidate,
        relation: 'same-module',
        label: 'Same directory',
        score: 45,
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const churnA = Math.max(0, (a.file.additions || 0) + (a.file.deletions || 0));
    const churnB = Math.max(0, (b.file.additions || 0) + (b.file.deletions || 0));
    if (churnB !== churnA) return churnB - churnA;
    return a.file.path.localeCompare(b.file.path);
  });

  return results.slice(0, limit);
}

// ---------------------------------------------------------------------------
// Cross-File Impact Graph
// ---------------------------------------------------------------------------

export type ImpactGraphLayer = FileCategory;

export interface ImpactGraphNode {
  fileId: string;
  path: string;
  layer: ImpactGraphLayer;
  criticalRiskCount: number;
  todoCount: number;
  hasTodo: boolean;
  churn: number;
  additions: number;
  deletions: number;
  status: CodeFile['status'];
  order: number;
}

export interface ImpactGraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  relation: RelatedFileRelation;
  label: string;
  score: number;
}

export interface CrossFileImpactGraph {
  nodes: ImpactGraphNode[];
  edges: ImpactGraphEdge[];
  layers: Record<ImpactGraphLayer, ImpactGraphNode[]>;
}

function resolveImpactLayer(category?: FileCategory): ImpactGraphLayer {
  if (category && category in CATEGORY_ORDER) {
    return category;
  }
  return 'wiring';
}

/**
 * Builds a deterministic cross-file impact graph grouped by architectural layer
 * (`core` | `wiring` | `config` | `test`), reusing `findRelatedChangedFiles` and
 * `countFileCriticalRisks`.
 */
export function buildCrossFileImpactGraph(doc: ClarityDocument): CrossFileImpactGraph {
  const layers: Record<ImpactGraphLayer, ImpactGraphNode[]> = {
    core: [],
    wiring: [],
    config: [],
    test: [],
  };

  const orderedFiles = orderFilesByCategory(doc.files);
  const nodes: ImpactGraphNode[] = orderedFiles.map((file, idx) => {
    const layer = resolveImpactLayer(file.category);
    const additions = Math.max(0, file.additions || 0);
    const deletions = Math.max(0, file.deletions || 0);
    const todoCount = countFileTodoRisks(doc, file);
    const node: ImpactGraphNode = {
      fileId: file.id,
      path: file.path,
      layer,
      criticalRiskCount: countFileCriticalRisks(doc, file),
      todoCount,
      hasTodo: todoCount > 0,
      churn: additions + deletions,
      additions,
      deletions,
      status: file.status,
      order: idx + 1,
    };
    layers[layer].push(node);
    return node;
  });

  const edgeByPair = new Map<string, ImpactGraphEdge>();
  const maxRelations = Math.max(doc.files.length, 1);
  const partsById = new Map<string, ParsedFileParts>();
  const specsById = new Map<string, string[]>();
  for (const file of orderedFiles) {
    partsById.set(file.id, parseFileParts(file.path));
    specsById.set(file.id, extractImportSpecifiers(file));
  }

  for (const file of orderedFiles) {
    const related = findRelatedChangedFiles(doc, file.id, maxRelations);
    for (const rel of related) {
      const a = file.id;
      const b = rel.file.id;
      const [canonA, canonB] = a < b ? [a, b] : [b, a];
      const pairKey = `${canonA}::${canonB}`;
      let sourceId = canonA;
      let targetId = canonB;

      if (rel.relation === 'imports') {
        const partsA = partsById.get(canonA);
        const partsB = partsById.get(canonB);
        const specsA = specsById.get(canonA) ?? [];
        const specsB = specsById.get(canonB) ?? [];
        const aImportsB = partsA && partsB ? fileImportsTarget(specsA, partsB, partsA.dir) : false;
        const bImportsA = partsA && partsB ? fileImportsTarget(specsB, partsA, partsB.dir) : false;
        if (bImportsA && !aImportsB) {
          sourceId = canonB;
          targetId = canonA;
        }
      }

      const existing = edgeByPair.get(pairKey);
      if (!existing || rel.score > existing.score) {
        edgeByPair.set(pairKey, {
          id: `edge:${sourceId}:${targetId}`,
          sourceId,
          targetId,
          relation: rel.relation,
          label: rel.label,
          score: rel.score,
        });
      }
    }
  }

  const edges = Array.from(edgeByPair.values()).sort(
    (a, b) =>
      b.score - a.score ||
      a.sourceId.localeCompare(b.sourceId) ||
      a.targetId.localeCompare(b.targetId)
  );

  return { nodes, edges, layers };
}
