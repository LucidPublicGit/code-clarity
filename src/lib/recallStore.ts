import { useEffect, useMemo, useState } from 'react';
import type { ClarityDocument, RecallResult } from '@shared/schema';

export const RECALL_STORAGE_PREFIX = 'code-clarity.recall.v2:';
export const RECALL_CHANGE_EVENT = 'code-clarity:recall';

export type RecallSelfGrade = 'none' | 'got-it' | 'review';

export interface RecallEntry {
  id: string;
  label?: string;
  prediction: string;
  selfGrade: RecallSelfGrade;
  updatedAt: string;
  selectedOptionId?: string;
  selectedLine?: number;
  attemptCount?: number;
}

export interface RecallSummaryItem {
  id: string;
  label: string;
  kind: 'concept' | 'trace-step' | 'qa';
  targetId: string;
  traceId?: string;
  stepIndex?: number;
  selfGrade: RecallSelfGrade;
  prediction?: string;
}

export interface DocRecallSummary {
  total: number;
  gotIt: number;
  needsReview: number;
  unanswered: number;
  items: RecallSummaryItem[];
}

function getStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    const storage = globalThis.localStorage;
    if (
      !storage ||
      typeof storage.getItem !== 'function' ||
      typeof storage.setItem !== 'function' ||
      typeof storage.removeItem !== 'function'
    ) {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

function dispatchRecallChange(docId: string): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') {
    return;
  }
  try {
    const event =
      typeof CustomEvent === 'function'
        ? new CustomEvent(RECALL_CHANGE_EVENT, { detail: { docId } })
        : new Event(RECALL_CHANGE_EVENT);
    window.dispatchEvent(event);
  } catch {
    // Ignore event dispatch failures in restricted environments
  }
}

function slugifySegment(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Deterministic 32-bit FNV-1a hash encoded in base-36 for compact, collision-resistant keys.
 */
function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36).padStart(7, '0');
}

function isValidSelfGrade(value: unknown): value is RecallSelfGrade {
  return value === 'none' || value === 'got-it' || value === 'review';
}

function normalizeOptionalLine(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const line = Math.floor(value);
  return line > 0 ? line : undefined;
}

function normalizeOptionalAttemptCount(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const count = Math.floor(value);
  return count >= 0 ? count : undefined;
}

function normalizeRecallEntry(id: string, raw: unknown): RecallEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<RecallEntry>;
  const resolvedId =
    typeof candidate.id === 'string' && candidate.id.trim().length > 0
      ? candidate.id.trim()
      : id.trim();
  if (!resolvedId) return null;

  const entry: RecallEntry = {
    id: resolvedId,
    prediction: typeof candidate.prediction === 'string' ? candidate.prediction : '',
    selfGrade: isValidSelfGrade(candidate.selfGrade) ? candidate.selfGrade : 'none',
    updatedAt:
      typeof candidate.updatedAt === 'string' && candidate.updatedAt.trim().length > 0
        ? candidate.updatedAt
        : '',
  };

  if (typeof candidate.label === 'string' && candidate.label.trim().length > 0) {
    entry.label = candidate.label.trim();
  }
  if (
    typeof candidate.selectedOptionId === 'string' &&
    candidate.selectedOptionId.trim().length > 0
  ) {
    entry.selectedOptionId = candidate.selectedOptionId.trim();
  }
  const normalizedLine = normalizeOptionalLine(candidate.selectedLine);
  if (normalizedLine !== undefined) {
    entry.selectedLine = normalizedLine;
  }
  const normalizedAttempts = normalizeOptionalAttemptCount(candidate.attemptCount);
  if (normalizedAttempts !== undefined) {
    entry.attemptCount = normalizedAttempts;
  }

  return entry;
}

/**
 * Builds a content-stable active-recall key from `scopeKey` and `title` so reordering
 * learning blocks within a concept does not wipe a reviewer's progress.
 * Falls back to `fallbackIndex` only when `title` is empty.
 */
export function buildRecallKey(
  scopeKey: string,
  title: string,
  fallbackIndex: number
): string {
  const scopeSlug = slugifySegment(scopeKey) || 'scope';
  const normalizedTitle = title.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalizedTitle) {
    return `${scopeSlug}:idx-${Math.max(0, fallbackIndex)}`;
  }
  const titleSlug = slugifySegment(normalizedTitle).slice(0, 48);
  const hash = fnv1a32(`${scopeSlug}::${normalizedTitle}`);
  return titleSlug ? `${scopeSlug}:${titleSlug}-${hash}` : `${scopeSlug}:${hash}`;
}

/**
 * Builds a stable active-recall key for a trace step `checkPrompt`.
 */
export function buildTraceStepRecallKey(traceId: string, stepId: string): string {
  const safeTrace = traceId.trim() || 'trace';
  const safeStep = stepId.trim() || 'step';
  return `trace-step:${safeTrace}:${safeStep}`;
}

/**
 * Loads all persisted active-recall entries for a document.
 */
export function loadDocRecallMap(docId: string): Record<string, RecallEntry> {
  if (!docId || !docId.trim()) return {};
  const storage = getStorage();
  if (!storage) return {};

  try {
    const raw = storage.getItem(`${RECALL_STORAGE_PREFIX}${docId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }

    const result: Record<string, RecallEntry> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const normalized = normalizeRecallEntry(key, value);
      if (normalized) {
        result[normalized.id] = normalized;
      }
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Persists a single active-recall entry for a document and broadcasts a live-sync event.
 */
export function saveDocRecallEntry(
  docId: string,
  entry: RecallEntry
): Record<string, RecallEntry> {
  const existing = loadDocRecallMap(docId);
  const cleanId = entry.id.trim();
  if (!docId || !docId.trim() || !cleanId) {
    return existing;
  }

  const normalizedOptionId =
    typeof entry.selectedOptionId === 'string' && entry.selectedOptionId.trim().length > 0
      ? entry.selectedOptionId.trim()
      : undefined;
  const normalizedLine = normalizeOptionalLine(entry.selectedLine);
  const normalizedAttempts = normalizeOptionalAttemptCount(entry.attemptCount);

  const normalized: RecallEntry = {
    id: cleanId,
    ...(entry.label?.trim() ? { label: entry.label.trim() } : {}),
    prediction: typeof entry.prediction === 'string' ? entry.prediction : '',
    selfGrade: isValidSelfGrade(entry.selfGrade) ? entry.selfGrade : 'none',
    updatedAt:
      typeof entry.updatedAt === 'string' && entry.updatedAt.trim().length > 0
        ? entry.updatedAt
        : new Date().toISOString(),
    ...(normalizedOptionId !== undefined ? { selectedOptionId: normalizedOptionId } : {}),
    ...(normalizedLine !== undefined ? { selectedLine: normalizedLine } : {}),
    ...(normalizedAttempts !== undefined ? { attemptCount: normalizedAttempts } : {}),
  };

  const next: Record<string, RecallEntry> = {
    ...existing,
    [cleanId]: normalized,
  };

  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(`${RECALL_STORAGE_PREFIX}${docId}`, JSON.stringify(next));
    } catch {
      // Ignore storage quota / private browsing errors
    }
  }

  dispatchRecallChange(docId);
  return next;
}

/**
 * Imports graded `RecallResult[]` (e.g., from a `.review.json` patch) into the
 * document's local recall store idempotently.
 */
export function importDocRecallResults(
  docId: string,
  results: RecallResult[]
): { importedCount: number; updatedCount: number; map: Record<string, RecallEntry> } {
  const existing = loadDocRecallMap(docId);
  if (!docId || !docId.trim() || !Array.isArray(results) || results.length === 0) {
    return { importedCount: 0, updatedCount: 0, map: existing };
  }

  const next: Record<string, RecallEntry> = { ...existing };
  let importedCount = 0;
  let updatedCount = 0;

  for (const raw of results) {
    if (!raw || typeof raw !== 'object') continue;
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!id) continue;
    if (raw.selfGrade !== 'got-it' && raw.selfGrade !== 'review') continue;

    const incomingLabel =
      typeof raw.label === 'string' && raw.label.trim().length > 0
        ? raw.label.trim()
        : undefined;
    const incomingPrediction =
      typeof raw.prediction === 'string' ? raw.prediction : '';
    const incomingUpdatedAt =
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim().length > 0
        ? raw.updatedAt.trim()
        : new Date().toISOString();
    const incomingOptionId =
      typeof raw.selectedOptionId === 'string' && raw.selectedOptionId.trim().length > 0
        ? raw.selectedOptionId.trim()
        : undefined;
    const incomingLine = normalizeOptionalLine(raw.selectedLine);
    const incomingAttempts = normalizeOptionalAttemptCount(raw.attemptCount);

    const prev = next[id];
    if (!prev) {
      next[id] = {
        id,
        ...(incomingLabel ? { label: incomingLabel } : {}),
        prediction: incomingPrediction,
        selfGrade: raw.selfGrade,
        updatedAt: incomingUpdatedAt,
        ...(incomingOptionId !== undefined ? { selectedOptionId: incomingOptionId } : {}),
        ...(incomingLine !== undefined ? { selectedLine: incomingLine } : {}),
        ...(incomingAttempts !== undefined ? { attemptCount: incomingAttempts } : {}),
      };
      importedCount++;
      continue;
    }

    const nextPrediction = incomingPrediction || prev.prediction;
    const nextLabel = incomingLabel ?? prev.label;
    const nextOptionId = incomingOptionId ?? prev.selectedOptionId;
    const nextLine = incomingLine ?? prev.selectedLine;
    const nextAttempts = incomingAttempts ?? prev.attemptCount;
    const changed =
      prev.selfGrade !== raw.selfGrade ||
      prev.prediction !== nextPrediction ||
      prev.label !== nextLabel ||
      prev.selectedOptionId !== nextOptionId ||
      prev.selectedLine !== nextLine ||
      prev.attemptCount !== nextAttempts;

    if (changed) {
      next[id] = {
        id,
        ...(nextLabel ? { label: nextLabel } : {}),
        prediction: nextPrediction,
        selfGrade: raw.selfGrade,
        updatedAt: incomingUpdatedAt,
        ...(nextOptionId !== undefined ? { selectedOptionId: nextOptionId } : {}),
        ...(nextLine !== undefined ? { selectedLine: nextLine } : {}),
        ...(nextAttempts !== undefined ? { attemptCount: nextAttempts } : {}),
      };
      updatedCount++;
    }
  }

  if (importedCount > 0 || updatedCount > 0) {
    const storage = getStorage();
    if (storage) {
      try {
        storage.setItem(`${RECALL_STORAGE_PREFIX}${docId}`, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
    }
    dispatchRecallChange(docId);
  }

  return { importedCount, updatedCount, map: next };
}

/**
 * Clears all persisted active-recall entries for a document and broadcasts a live-sync event.
 */
export function clearDocRecallMap(docId: string): void {
  if (!docId || !docId.trim()) return;
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(`${RECALL_STORAGE_PREFIX}${docId}`);
    } catch {
      // Ignore storage errors
    }
  }
  dispatchRecallChange(docId);
}

/**
 * Subscribes to in-tab (`code-clarity:recall`) and cross-tab (`storage`) active-recall updates.
 */
export function subscribeRecallChanges(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }

  const onRecallEvent = () => {
    listener();
  };

  const onStorageEvent = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(RECALL_STORAGE_PREFIX)) {
      listener();
    }
  };

  window.addEventListener(RECALL_CHANGE_EVENT, onRecallEvent);
  window.addEventListener('storage', onStorageEvent);

  return () => {
    window.removeEventListener(RECALL_CHANGE_EVENT, onRecallEvent);
    window.removeEventListener('storage', onStorageEvent);
  };
}

export interface EnumeratedRecallItem {
  id: string;
  label: string;
  kind: 'concept' | 'trace-step' | 'qa';
  targetId: string;
  traceId?: string;
  stepIndex?: number;
}

/**
 * Enumerates all active recall items currently defined on a document across
 * concept check callouts & code-pinpoint checks (`doc.concepts[*].blocks`),
 * trace step check prompts (`doc.traces[*].steps[*].checkPrompt`), and Q&A
 * answer-block checks (`doc.qa[*].answerBlocks`).
 */
export function enumerateDocRecallItems(doc: ClarityDocument): EnumeratedRecallItem[] {
  const items: EnumeratedRecallItem[] = [];
  const seenIds = new Set<string>();

  for (const concept of doc.concepts ?? []) {
    for (let blockIdx = 0; blockIdx < (concept.blocks?.length ?? 0); blockIdx++) {
      const block = concept.blocks[blockIdx];
      let id: string | null = null;
      let label = concept.title;

      if (block.type === 'callout' && block.variant === 'check') {
        id = buildRecallKey(concept.id, block.title, blockIdx);
        label = block.title.trim() || concept.title;
      } else if (block.type === 'code-example' && block.pinpointCheck) {
        id = buildRecallKey(concept.id, `pinpoint:${block.title}`, blockIdx);
        label = block.title.trim() || block.pinpointCheck.prompt.trim() || concept.title;
      }

      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);

      items.push({
        id,
        label,
        kind: 'concept',
        targetId: concept.id,
      });
    }
  }

  for (const trace of doc.traces ?? []) {
    for (let stepIdx = 0; stepIdx < (trace.steps?.length ?? 0); stepIdx++) {
      const step = trace.steps[stepIdx];
      if (!step.checkPrompt) continue;
      if (
        !step.checkPrompt.question.trim() &&
        !step.checkPrompt.pinpoint &&
        !(step.checkPrompt.options && step.checkPrompt.options.length > 0)
      ) {
        continue;
      }

      const id = buildTraceStepRecallKey(trace.id, step.id);
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      items.push({
        id,
        label: step.title.trim() || step.checkPrompt.question.trim(),
        kind: 'trace-step',
        targetId: step.id,
        traceId: trace.id,
        stepIndex: stepIdx,
      });
    }
  }

  for (const qa of doc.qa ?? []) {
    for (let blockIdx = 0; blockIdx < (qa.answerBlocks?.length ?? 0); blockIdx++) {
      const block = qa.answerBlocks![blockIdx];
      let id: string | null = null;

      if (block.type === 'callout' && block.variant === 'check') {
        id = buildRecallKey(qa.id, block.title, blockIdx);
      } else if (block.type === 'code-example' && block.pinpointCheck) {
        id = buildRecallKey(qa.id, `pinpoint:${block.title}`, blockIdx);
      }

      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);

      items.push({
        id,
        label: qa.question,
        kind: 'qa',
        targetId: qa.id,
      });
    }
  }

  return items;
}

/**
 * Computes a unified active-recall mastery summary across concept check callouts &
 * code-pinpoint checks (`doc.concepts[*].blocks`), trace step check prompts
 * (`doc.traces[*].steps[*].checkPrompt`), and Q&A answer-block checks
 * (`doc.qa[*].answerBlocks`).
 */
export function computeDocRecallSummary(
  doc: ClarityDocument,
  map?: Record<string, RecallEntry>
): DocRecallSummary {
  const resolvedMap = map ?? loadDocRecallMap(doc.id);
  const enumerated = enumerateDocRecallItems(doc);
  const items: RecallSummaryItem[] = enumerated.map((item) => {
    const entry = resolvedMap[item.id];
    const selfGrade: RecallSelfGrade = entry?.selfGrade ?? 'none';
    const prediction = entry?.prediction?.trim() ? entry.prediction : undefined;

    return {
      ...item,
      selfGrade,
      ...(prediction ? { prediction } : {}),
    };
  });

  let gotIt = 0;
  let needsReview = 0;
  for (const item of items) {
    if (item.selfGrade === 'got-it') gotIt++;
    else if (item.selfGrade === 'review') needsReview++;
  }

  const total = items.length;
  const unanswered = Math.max(0, total - gotIt - needsReview);

  return {
    total,
    gotIt,
    needsReview,
    unanswered,
    items,
  };
}

/**
 * Converts graded (`got-it` / `review`) active-recall entries for a document into
 * portable `RecallResult[]` matching `@shared/schema`.
 * Only exports entries whose keys match the document's active enumerated recall items,
 * preventing synthetic preview keys or orphaned renamed-title keys from leaking.
 */
export function exportRecallResults(
  doc: ClarityDocument,
  map?: Record<string, RecallEntry>
): RecallResult[] {
  const resolvedMap = map ?? loadDocRecallMap(doc.id);
  const activeItems = enumerateDocRecallItems(doc);
  const results: RecallResult[] = [];

  for (const item of activeItems) {
    const entry = resolvedMap[item.id];
    if (!entry) continue;
    if (entry.selfGrade !== 'got-it' && entry.selfGrade !== 'review') continue;
    const prediction = entry.prediction.trim();
    results.push({
      id: item.id,
      label: entry.label || item.label,
      selfGrade: entry.selfGrade,
      ...(prediction ? { prediction } : {}),
      ...(entry.updatedAt ? { updatedAt: entry.updatedAt } : {}),
      ...(entry.selectedOptionId ? { selectedOptionId: entry.selectedOptionId } : {}),
      ...(entry.selectedLine !== undefined ? { selectedLine: entry.selectedLine } : {}),
      ...(entry.attemptCount !== undefined ? { attemptCount: entry.attemptCount } : {}),
    });
  }

  return results;
}

/**
 * React hook that live-syncs active-recall mastery telemetry across all views
 * (Overview, Concepts, Debugger, Sign-Off) via the `code-clarity:recall` event.
 */
export function useDocRecallSummary(doc: ClarityDocument): DocRecallSummary {
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    return subscribeRecallChanges(() => {
      setRevision((prev) => prev + 1);
    });
  }, []);

  return useMemo(() => {
    void revision;
    return computeDocRecallSummary(doc);
  }, [doc, revision]);
}
