import type {
  AssumptionItem,
  ClarityDocument,
  CodeAnchor,
  CodeFile,
  CodeLine,
  DebugTrace,
  QAItem,
  TraceStep,
} from '@shared/schema';
import { anchorMatchesFile } from '@shared/reviewGuidance';

export interface DebuggerTarget {
  fileId: string;
  line?: number;
  nonce: number;
}

export interface ExternalPinpointRequest {
  id: string;
  recallKey: string;
  prompt: string;
  fileId: string;
  targetLines: number[];
  tolerance?: number;
  explanation: string;
  hint?: string;
  label?: string;
}

export interface DebuggerViewProps {
  doc: ClarityDocument;
  activeTraceId: string;
  activeStepIndex: number;
  debuggerTarget?: DebuggerTarget | null;
  externalPinpoint?: ExternalPinpointRequest | null;
  onClearExternalPinpoint?: () => void;
  shortcutsDisabled?: boolean;
  onOverlayChange?: (open: boolean) => void;
  checkedFileIds?: Set<string>;
  aiProviderLabel?: string;
  onToggleFileReviewed?: (fileId: string) => void;
  onSelectTrace: (traceId: string) => void;
  onSelectStep: (index: number) => void;
  onJumpToConcept: (conceptId: string) => void;
  onJumpToQa: (qaId: string) => void;
  onOpenAuditRisks?: () => void;
  onOpenFlowGraph?: () => void;
  onOpenInDiff?: (fileId: string, line?: number) => void;
  onAskAboutCode: (prompt: string, contextLabel: string) => void;
  onAddQaAtLine: (file: CodeFile, lineNumber: number, step?: TraceStep) => void;
  onCreateQaInline?: (item: Omit<QAItem, 'id' | 'createdAt'>) => void;
  isAuthorMode?: boolean;
  generatingTraces?: boolean;
  onGenerateTraces?: () => void;
  onUpdateTrace?: (updated: DebugTrace) => void;
  onAddTrace?: (created: DebugTrace) => void;
  onDeleteTrace?: (traceId: string) => void;
  onJumpToBranch?: (targetTraceId: string, targetStepId?: string) => void;
  onOpenImport?: () => void;
}

export type DiffDisplayMode = 'full' | 'diff' | 'split';
export type MobilePane = 'code' | 'files' | 'inspector';

export interface FocusedLineState {
  fileId: string;
  line: number;
  rowIndex?: number;
  mode?: DiffDisplayMode;
  nonce: number;
}

export interface InlineQaDraft {
  file: CodeFile;
  lineNumber: number;
  endLine?: number;
  hunkHeader?: string;
  question: string;
  answer: string;
}

export type OpenInlineQaHandler =
  | ((draft: InlineQaDraft) => void)
  | ((
      file: CodeFile,
      lineNumber: number,
      options?: { endLine?: number; hunkHeader?: string }
    ) => void);

export interface PinpointChallengeState {
  active: boolean;
  prompt: string;
  pickedLine: number | null;
  status: 'picking' | 'correct' | 'miss' | 'revealed';
  targetLines: number[];
  tolerance: number;
  explanation: string;
  hint?: string;
  attemptCount: number;
  recallKey?: string;
  label?: string;
}

export function isLineWithinPinpointTarget(
  lineNumber: number,
  targetLines: number[],
  tolerance = 0
): boolean {
  const safeTolerance = Math.max(0, Math.floor(tolerance));
  return targetLines.some((target) => Math.abs(lineNumber - target) <= safeTolerance);
}

export function formatPinpointDirectionHint(pickedLine: number, targetLines: number[]): string {
  if (targetLines.length === 0) return `Not line ${pickedLine} — try another line.`;
  let closest = targetLines[0];
  let minDiff = Math.abs(closest - pickedLine);
  for (let i = 1; i < targetLines.length; i++) {
    const diff = Math.abs(targetLines[i] - pickedLine);
    if (diff < minDiff) {
      minDiff = diff;
      closest = targetLines[i];
    }
  }
  const direction = closest > pickedLine ? 'lower' : 'higher';
  return `Not line ${pickedLine} — look ~${minDiff} ${minDiff === 1 ? 'line' : 'lines'} ${direction}`;
}

export interface SplitRow {
  left: CodeLine | null;
  right: CodeLine | null;
}

export const VIRTUALIZE_THRESHOLD = 250;
export const BASE_ROW_HEIGHT = 24;
export const OVERSCAN_DEFAULT = 36;
export const OVERSCAN_WRAPPED = 48;
export const DEFAULT_RECHECK_REASON = 'Target lines changed in a recent revision';

export function fileMatchesAnchor(
  file: CodeFile,
  anchor?: { fileId?: string; filePath?: string }
): boolean {
  return anchorMatchesFile(anchor as CodeAnchor | undefined, file);
}

export function buildSplitRows(lines: CodeLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const cur = lines[i];
    if (cur.change === 'context') {
      rows.push({ left: cur, right: cur });
      i++;
      continue;
    }
    const removed: CodeLine[] = [];
    const added: CodeLine[] = [];
    while (i < lines.length && lines[i].change === 'removed') {
      removed.push(lines[i]);
      i++;
    }
    while (i < lines.length && lines[i].change === 'added') {
      added.push(lines[i]);
      i++;
    }
    const maxLen = Math.max(removed.length, added.length);
    for (let k = 0; k < maxLen; k++) {
      rows.push({ left: removed[k] ?? null, right: added[k] ?? null });
    }
  }
  return rows;
}

function estimateWrappedLineCount(textLength: number, charsPerLine: number): number {
  if (textLength <= 0) return 1;
  return Math.max(1, Math.ceil(textLength / Math.max(20, charsPerLine)));
}

export interface RowMetaEstimateInput {
  hasAnnotation: boolean;
  annotationLength: number;
  riskCount: number;
  qaCount: number;
  isSelected: boolean;
  stepLandmarkCount?: number;
  callerLandmarkCount?: number;
}

function estimateMetaSubRowHeight(meta: RowMetaEstimateInput, availableWidth: number): number {
  const stepLandmarkCount = meta.stepLandmarkCount ?? 0;
  const callerLandmarkCount = meta.callerLandmarkCount ?? 0;
  const badgeCount =
    (meta.hasAnnotation ? 1 : 0) +
    meta.riskCount +
    meta.qaCount +
    stepLandmarkCount +
    callerLandmarkCount +
    (meta.isSelected ? 2 : 0);
  if (badgeCount === 0) return 0;

  const estimatedWidth =
    (meta.hasAnnotation ? Math.min(440, 108 + meta.annotationLength * 6.8) : 0) +
    meta.riskCount * 96 +
    meta.qaCount * 76 +
    stepLandmarkCount * 116 +
    callerLandmarkCount * 136 +
    (meta.isSelected ? 220 : 0) +
    Math.max(0, badgeCount - 1) * 6;

  const usableWidth = Math.max(220, Math.min(620, availableWidth - 96));
  const pillRows = Math.max(1, Math.ceil(estimatedWidth / usableWidth));
  const rowHeight = meta.hasAnnotation ? 32 : 28;
  return pillRows * rowHeight + 10;
}

export function estimateUnifiedRowHeight(
  text: string,
  wrapLines: boolean,
  viewportWidth: number,
  meta: RowMetaEstimateInput
): number {
  let codeHeight = BASE_ROW_HEIGHT;
  if (wrapLines) {
    const gutterWidth = viewportWidth < 640 ? 78 : 118;
    const charsPerLine = Math.max(24, Math.floor((Math.max(260, viewportWidth) - gutterWidth) / 7.5));
    const wrappedLines = estimateWrappedLineCount(text.length, charsPerLine);
    codeHeight = Math.max(BASE_ROW_HEIGHT, Math.ceil(wrappedLines * 20.6) + 4);
  }
  return codeHeight + estimateMetaSubRowHeight(meta, viewportWidth);
}

export function estimateSplitRowHeight(
  leftText: string | null,
  rightText: string | null,
  wrapLines: boolean,
  viewportWidth: number,
  rightMeta: RowMetaEstimateInput
): number {
  const effectiveWidth = Math.max(640, viewportWidth);
  const colWidth = effectiveWidth / 2;
  let codeHeight = BASE_ROW_HEIGHT + 1;
  if (wrapLines) {
    const charsPerCol = Math.max(18, Math.floor((colWidth - 68) / 7.5));
    const leftLines = estimateWrappedLineCount(leftText?.length ?? 0, charsPerCol);
    const rightLines = estimateWrappedLineCount(rightText?.length ?? 0, charsPerCol);
    codeHeight = Math.max(BASE_ROW_HEIGHT + 1, Math.ceil(Math.max(leftLines, rightLines) * 20.6) + 5);
  }
  return codeHeight + estimateMetaSubRowHeight(rightMeta, colWidth);
}

export interface PrefixOffsets {
  offsets: number[];
  totalHeight: number;
}

export function buildPrefixOffsets(heights: number[]): PrefixOffsets {
  const offsets = new Array<number>(heights.length + 1);
  offsets[0] = 0;
  let running = 0;
  for (let i = 0; i < heights.length; i++) {
    running += heights[i];
    offsets[i + 1] = running;
  }
  return { offsets, totalHeight: running };
}

/**
 * Binary searches prefix-sum offsets to find the first row whose bottom edge is >= targetOffset.
 */
export function findRowIndexAtOffset(offsets: number[], targetOffset: number): number {
  const rowCount = offsets.length - 1;
  if (rowCount <= 0) return 0;
  if (targetOffset <= 0) return 0;
  if (targetOffset >= offsets[rowCount]) return rowCount - 1;

  let lo = 0;
  let hi = rowCount - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid + 1] <= targetOffset) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

export interface FileLocalityData {
  inlineAnnotationMap: Map<number, { label: string; tone?: string }>;
  fileAssumptions: AssumptionItem[];
  fileQas: QAItem[];
  risksByLine: Map<number, AssumptionItem[]>;
  qasByLine: Map<number, QAItem[]>;
}

export function buildFileLocalityData(
  doc: ClarityDocument,
  activeFile: CodeFile | null,
  currentStep: TraceStep | null
): FileLocalityData {
  const inlineAnnotationMap = new Map<number, { label: string; tone?: string }>();
  if (currentStep && activeFile && currentStep.fileId === activeFile.id) {
    for (const ann of currentStep.inlineAnnotations ?? []) {
      inlineAnnotationMap.set(ann.line, ann);
    }
  }

  const fileAssumptions = activeFile
    ? (doc.assumptions ?? []).filter((a) => fileMatchesAnchor(activeFile, a.anchor))
    : [];

  const fileQas: QAItem[] = [];
  if (activeFile) {
    const seen = new Set<string>();
    for (const q of doc.qa) {
      const linkedToStep = currentStep?.linkedQaIds?.includes(q.id);
      if (linkedToStep || fileMatchesAnchor(activeFile, q.anchor)) {
        if (!seen.has(q.id)) {
          seen.add(q.id);
          fileQas.push(q);
        }
      }
    }
  }

  const risksByLine = new Map<number, AssumptionItem[]>();
  for (const a of fileAssumptions) {
    const ln = a.anchor?.startLine;
    if (ln) {
      const arr = risksByLine.get(ln) ?? [];
      arr.push(a);
      risksByLine.set(ln, arr);
    }
  }

  const qasByLine = new Map<number, QAItem[]>();
  for (const q of fileQas) {
    const ln = q.anchor?.startLine;
    if (ln) {
      const arr = qasByLine.get(ln) ?? [];
      arr.push(q);
      qasByLine.set(ln, arr);
    }
  }

  return { inlineAnnotationMap, fileAssumptions, fileQas, risksByLine, qasByLine };
}
