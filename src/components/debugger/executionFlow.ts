import type { CodeFile, DebugTrace, StackFrame, TraceStep } from '@shared/schema';
import { shortName } from '@shared/pathUtils';

export interface ParsedStackSymbol {
  /** Short leaf method or function name without owner prefix or trailing `()`. */
  method: string;
  /** Owning class, namespace, object, or module prefix, or `null` for plain functions. */
  owner: string | null;
  /** Normalized full symbol string (trimmed, trailing `()` stripped; `'anonymous'` when empty). */
  full: string;
}

export type FlowTransitionKind = 'start' | 'call-in' | 'return' | 'same-fn' | 'switch';

export const FLOW_TRANSITION_LABELS: Record<FlowTransitionKind, string> = {
  start: 'Entry',
  'call-in': 'Calls into',
  return: 'Returns to',
  'same-fn': 'Continues',
  switch: 'Switches to',
};

export type FlowFrameRole = 'Entry' | 'Caller' | 'Active';

export interface FlowFrameNode {
  /** Underlying schema stack frame (or synthesized fallback when `callStack` is empty). */
  frame: StackFrame;
  /** Parsed owner/method breakdown of `frame.fn`. */
  symbol: ParsedStackSymbol;
  /** Normalized function key (`normalizeFunctionKey(frame.fn)`) for cross-step matching. */
  fnKey: string;
  /** 0-based depth from the outermost caller (`0` = entry caller, `length - 1` = active leaf). */
  depthFromRoot: number;
  /** Original index in `step.callStack` (`0` = active executing leaf). */
  originalIndex: number;
  /** True for the currently executing leaf frame (last item in `framesTopDown`). */
  isActiveLeaf: boolean;
  /** True for the outermost caller frame when the stack has more than one frame. */
  isEntryFrame: boolean;
  /** Human-readable stack role for badges and labels. */
  role: FlowFrameRole;
  /** True when `frame.fileId` does not belong to the changelist `files`. */
  isExternal: boolean;
  /** True for `stepIndex > 0` when this function did not appear in the previous step's frames. */
  isNewFrame: boolean;
  /** Sorted unique 0-based step indices in the trace whose frames include this function. */
  relatedStepIndices: number[];
}

export interface StepFlowTransition {
  kind: FlowTransitionKind;
  label: string;
  detail: string;
  fromStepIndex: number | null;
  fromMethod: string | null;
  toMethod: string;
  fileChanged: boolean;
  boundaryShift: { from: string; to: string } | null;
}

export interface StepFlowEntry {
  stepIndex: number;
  step: TraceStep;
  /** Call stack ordered top-down: index `0` is outermost entry caller, last is active executing leaf. */
  framesTopDown: FlowFrameNode[];
  /** Convenience reference to the active executing leaf (`framesTopDown[framesTopDown.length - 1]`). */
  activeFrame: FlowFrameNode;
  /** Outermost entry frame when the stack has multiple frames, otherwise `null`. */
  entryFrame: FlowFrameNode | null;
  /** Stack nesting depth (`Math.max(0, framesTopDown.length - 1)`). */
  depth: number;
  /** Display file basename derived from `file.path` or `step.fileId`. */
  fileLabel: string;
  /** True when `step.fileId` exists in the provided changelist `files`. */
  fileExists: boolean;
  /** Step-to-step execution transition relative to `stepIndex - 1`. */
  transition: StepFlowTransition;
}

export interface FileLineStepLandmark {
  stepIndex: number;
  stepId: string;
  title: string;
  phase: string;
  method: string;
  transitionKind: FlowTransitionKind;
  isActiveStep: boolean;
}

export interface FileLineCallerLandmark {
  frame: StackFrame;
  symbol: ParsedStackSymbol;
  role: FlowFrameRole;
  depthFromRoot: number;
  isEntryFrame: boolean;
  isNewFrame: boolean;
}

export interface FileStepLandmarks {
  stepsByLine: Map<number, FileLineStepLandmark[]>;
  callersByLine: Map<number, FileLineCallerLandmark[]>;
  stepCountInFile: number;
}

const IDENTIFIER_TAIL_RE = /^[A-Za-z_$~][\w$]*$/;
const SLASH_TAIL_RE = /^[A-Za-z_$][\w$]*$/;

/**
 * Normalize a raw stack frame function string for stable cross-step matching:
 * trims surrounding whitespace and strips trailing `()` while preserving case
 * and C++ call operator names such as `operator()`.
 */
export function normalizeFunctionKey(fn: string): string {
  const trimmed = fn.trim();
  if (!trimmed) return '';
  const trailingParens = /^(.*?)(\s*\(\s*\))$/.exec(trimmed);
  if (trailingParens) {
    const prefix = trailingParens[1].trim();
    if (/(?:^|::|\s)operator$/.test(prefix)) {
      return trimmed;
    }
    return prefix;
  }
  return trimmed;
}

/**
 * Split a raw stack frame symbol into `{ method, owner, full }`.
 * Handles C++ `::` scopes (including destructors `~Foo` and `operator...`),
 * pointer arrows `->`, dotted `Class.method` / `pkg/sub.Method`, module
 * slashes `mod/fn`, plain function names, and empty/whitespace input safely.
 */
export function parseStackSymbol(raw: string): ParsedStackSymbol {
  const normalized = normalizeFunctionKey(raw);
  if (!normalized) {
    return { method: 'anonymous', owner: null, full: 'anonymous' };
  }

  // 1. C++ / Rust / Ruby scope resolution (`::`) — highest precedence so `Foo::operator->`
  //    and `Foo::operator/` split on `::` rather than the operator token.
  const scopeIdx = normalized.lastIndexOf('::');
  if (scopeIdx > 0 && scopeIdx + 2 < normalized.length) {
    const left = normalized.slice(0, scopeIdx).trim();
    const right = normalized.slice(scopeIdx + 2).trim();
    if (left && right && !/\s/.test(left.slice(-1)) && !/\s/.test(right[0])) {
      return { method: right, owner: left, full: normalized };
    }
  }

  // Avoid splitting prose titles (e.g. fallback step titles like "Validate / Apply"
  // or "Client -> Server") on non-scope separators.
  const hasWhitespace = /\s/.test(normalized);
  if (!hasWhitespace) {
    // 2. Pointer arrow (`->`) such as `ptr->dispatch`
    const arrowIdx = normalized.lastIndexOf('->');
    if (arrowIdx > 0 && arrowIdx + 2 < normalized.length) {
      const left = normalized.slice(0, arrowIdx);
      const right = normalized.slice(arrowIdx + 2);
      if (left && IDENTIFIER_TAIL_RE.test(right)) {
        return { method: right, owner: left, full: normalized };
      }
    }

    // 3. Dotted member / package method (`Class.method`, `pkg.sub.Class.method`, `pkg/sub.Method`)
    const dotIdx = normalized.lastIndexOf('.');
    if (dotIdx > 0 && dotIdx + 1 < normalized.length) {
      const left = normalized.slice(0, dotIdx);
      const right = normalized.slice(dotIdx + 1);
      if (left && !left.endsWith('.') && IDENTIFIER_TAIL_RE.test(right)) {
        return { method: right, owner: left, full: normalized };
      }
    }

    // 4. Module/function slash separator (`auth/verifyToken`) when no dot matched
    const slashIdx = normalized.lastIndexOf('/');
    if (slashIdx > 0 && slashIdx + 1 < normalized.length) {
      const left = normalized.slice(0, slashIdx);
      const right = normalized.slice(slashIdx + 1);
      if (left && !left.endsWith('/') && SLASH_TAIL_RE.test(right)) {
        return { method: right, owner: left, full: normalized };
      }
    }
  }

  return { method: normalized, owner: null, full: normalized };
}

/**
 * Format a parsed method or function name as a call expression.
 * Returns `method` unchanged when it already ends with `)` (e.g., `operator()`,
 * `Bar(int)`, `fn(a, b)`); otherwise appends `()`.
 */
export function formatMethodCall(method: string): string {
  return method.endsWith(')') ? method : `${method}()`;
}

function isCallInTransition(
  prevFrames: readonly FlowFrameNode[],
  currFrames: readonly FlowFrameNode[],
  prevActiveKey: string
): boolean {
  if (
    prevActiveKey !== '' &&
    currFrames.some((node) => !node.isActiveLeaf && node.fnKey === prevActiveKey)
  ) {
    return true;
  }
  if (currFrames.length > prevFrames.length && prevFrames.length > 0) {
    return prevFrames.every((prevNode, idx) => {
      const currNode = currFrames[idx];
      return currNode !== undefined && currNode.fnKey === prevNode.fnKey && prevNode.fnKey !== '';
    });
  }
  return false;
}

interface RawStepDraft {
  stepIndex: number;
  step: TraceStep;
  fileLabel: string;
  fileExists: boolean;
  rawTopDown: Array<{
    frame: StackFrame;
    symbol: ParsedStackSymbol;
    fnKey: string;
    originalIndex: number;
  }>;
  fnKeyCounts: Map<string, number>;
}

/**
 * Derive top-down call chains, step-to-step execution transitions, module boundary
 * shifts, newly pushed frame flags, and cross-step function relationships for a trace.
 */
export function computeStepFlowEntries(
  trace: DebugTrace | null,
  files: readonly CodeFile[]
): StepFlowEntry[] {
  if (!trace || trace.steps.length === 0) {
    return [];
  }

  const fileById = new Map<string, CodeFile>();
  const fileIdSet = new Set<string>();
  for (const file of files) {
    fileById.set(file.id, file);
    fileIdSet.add(file.id);
  }

  // Pass 1: normalize top-down frames and collect sorted unique step indices per function key.
  const stepIndicesByFnKey = new Map<string, number[]>();
  const drafts: RawStepDraft[] = trace.steps.map((step, stepIndex) => {
    const file = fileById.get(step.fileId);
    const fileLabel = shortName(file?.path ?? step.fileId) || step.fileId;
    const fileExists = fileIdSet.has(step.fileId);
    const rawStack = Array.isArray(step.callStack) ? step.callStack : [];

    const rawTopDown: RawStepDraft['rawTopDown'] = [];
    if (rawStack.length > 0) {
      for (let i = rawStack.length - 1; i >= 0; i--) {
        const frame = rawStack[i];
        rawTopDown.push({
          frame,
          symbol: parseStackSymbol(frame.fn),
          fnKey: normalizeFunctionKey(frame.fn),
          originalIndex: i,
        });
      }
    } else {
      const fallbackFrame: StackFrame = {
        fn: step.title.trim() || 'anonymous',
        fileId: step.fileId,
        fileName: fileLabel,
        line: step.startLine,
      };
      rawTopDown.push({
        frame: fallbackFrame,
        symbol: parseStackSymbol(fallbackFrame.fn),
        fnKey: normalizeFunctionKey(fallbackFrame.fn),
        originalIndex: 0,
      });
    }

    const fnKeyCounts = new Map<string, number>();
    for (const item of rawTopDown) {
      const prevCount = fnKeyCounts.get(item.fnKey) ?? 0;
      fnKeyCounts.set(item.fnKey, prevCount + 1);
      if (prevCount === 0) {
        const existing = stepIndicesByFnKey.get(item.fnKey);
        if (existing) {
          existing.push(stepIndex);
        } else {
          stepIndicesByFnKey.set(item.fnKey, [stepIndex]);
        }
      }
    }

    return {
      stepIndex,
      step,
      fileLabel,
      fileExists,
      rawTopDown,
      fnKeyCounts,
    };
  });

  // Pass 2: assemble FlowFrameNode arrays and step-to-step transitions.
  const entries: StepFlowEntry[] = [];
  for (let stepIndex = 0; stepIndex < drafts.length; stepIndex++) {
    const draft = drafts[stepIndex];
    const prevDraft = stepIndex > 0 ? drafts[stepIndex - 1] : null;
    const prevEntry = stepIndex > 0 ? entries[stepIndex - 1] : null;
    const totalFrames = draft.rawTopDown.length;
    const seenFnCounts = new Map<string, number>();

    const framesTopDown: FlowFrameNode[] = draft.rawTopDown.map((item, depthFromRoot) => {
      const isActiveLeaf = depthFromRoot === totalFrames - 1;
      const isEntryFrame = depthFromRoot === 0 && totalFrames > 1;
      const role: FlowFrameRole = isActiveLeaf ? 'Active' : isEntryFrame ? 'Entry' : 'Caller';
      const isExternal = !fileIdSet.has(item.frame.fileId);
      const occurrence = (seenFnCounts.get(item.fnKey) ?? 0) + 1;
      seenFnCounts.set(item.fnKey, occurrence);
      const prevCount = prevDraft?.fnKeyCounts.get(item.fnKey) ?? 0;
      const isNewFrame = prevDraft !== null && occurrence > prevCount;
      const relatedStepIndices = [...(stepIndicesByFnKey.get(item.fnKey) ?? [stepIndex])];

      return {
        frame: item.frame,
        symbol: item.symbol,
        fnKey: item.fnKey,
        depthFromRoot,
        originalIndex: item.originalIndex,
        isActiveLeaf,
        isEntryFrame,
        role,
        isExternal,
        isNewFrame,
        relatedStepIndices,
      };
    });

    const activeFrame = framesTopDown[framesTopDown.length - 1];
    const entryFrame = totalFrames > 1 ? framesTopDown[0] : null;
    const depth = Math.max(0, framesTopDown.length - 1);

    let transition: StepFlowTransition;
    if (!prevEntry) {
      transition = {
        kind: 'start',
        label: FLOW_TRANSITION_LABELS.start,
        detail: `Starts in ${formatMethodCall(activeFrame.symbol.method)}`,
        fromStepIndex: null,
        fromMethod: null,
        toMethod: activeFrame.symbol.method,
        fileChanged: false,
        boundaryShift: null,
      };
    } else {
      const prevActiveFrame = prevEntry.activeFrame;
      const prevActiveKey = prevActiveFrame.fnKey;
      const currActiveKey = activeFrame.fnKey;
      const prevMethod = prevActiveFrame.symbol.method;
      const currMethod = activeFrame.symbol.method;
      const fileChanged = draft.step.fileId !== prevEntry.step.fileId;

      const prevMod = prevActiveFrame.frame.module?.trim() ?? '';
      const currMod = activeFrame.frame.module?.trim() ?? '';
      const boundaryShift =
        prevMod && currMod && prevMod !== currMod ? { from: prevMod, to: currMod } : null;

      let kind: FlowTransitionKind;
      let detail: string;

      const isRecursiveCallIn =
        currActiveKey !== '' &&
        framesTopDown.length > prevEntry.framesTopDown.length &&
        prevEntry.framesTopDown.every((node, i) => framesTopDown[i].fnKey === node.fnKey);
      const isRecursiveReturn =
        currActiveKey !== '' &&
        framesTopDown.length < prevEntry.framesTopDown.length &&
        framesTopDown.every((node, i) => prevEntry.framesTopDown[i].fnKey === node.fnKey);

      if (currActiveKey === prevActiveKey && isRecursiveCallIn) {
        kind = 'call-in';
        detail = `${formatMethodCall(prevMethod)} calls into ${formatMethodCall(currMethod)}`;
      } else if (currActiveKey === prevActiveKey && isRecursiveReturn) {
        kind = 'return';
        detail = `Returns from ${formatMethodCall(prevMethod)} to ${formatMethodCall(currMethod)}`;
      } else if (currActiveKey === prevActiveKey) {
        kind = 'same-fn';
        detail = `Continues in ${formatMethodCall(currMethod)}`;
      } else if (isCallInTransition(prevEntry.framesTopDown, framesTopDown, prevActiveKey)) {
        kind = 'call-in';
        detail = `${formatMethodCall(prevMethod)} calls into ${formatMethodCall(currMethod)}`;
      } else if (
        currActiveKey !== '' &&
        prevEntry.framesTopDown.some((node) => !node.isActiveLeaf && node.fnKey === currActiveKey)
      ) {
        kind = 'return';
        detail = `Returns from ${formatMethodCall(prevMethod)} to ${formatMethodCall(currMethod)}`;
      } else {
        kind = 'switch';
        detail = `${formatMethodCall(prevMethod)} → ${formatMethodCall(currMethod)}`;
      }

      transition = {
        kind,
        label: FLOW_TRANSITION_LABELS[kind],
        detail,
        fromStepIndex: prevEntry.stepIndex,
        fromMethod: prevMethod,
        toMethod: currMethod,
        fileChanged,
        boundaryShift,
      };
    }

    entries.push({
      stepIndex,
      step: draft.step,
      framesTopDown,
      activeFrame,
      entryFrame,
      depth,
      fileLabel: draft.fileLabel,
      fileExists: draft.fileExists,
      transition,
    });
  }

  return entries;
}

/**
 * Build per-line code-gutter step and ancestor caller landmarks for a single file.
 */
export function buildFileStepLandmarks(
  flowEntries: readonly StepFlowEntry[],
  activeStepIndex: number,
  activeFileId: string | null
): FileStepLandmarks {
  const stepsByLine = new Map<number, FileLineStepLandmark[]>();
  const callersByLine = new Map<number, FileLineCallerLandmark[]>();

  if (!activeFileId || flowEntries.length === 0) {
    return { stepsByLine, callersByLine, stepCountInFile: 0 };
  }

  let stepCountInFile = 0;
  for (const entry of flowEntries) {
    if (entry.step.fileId !== activeFileId) continue;
    stepCountInFile += 1;

    const landmark: FileLineStepLandmark = {
      stepIndex: entry.stepIndex,
      stepId: entry.step.id,
      title: entry.step.title,
      phase: entry.step.phase,
      method: entry.activeFrame.symbol.method,
      transitionKind: entry.transition.kind,
      isActiveStep: entry.stepIndex === activeStepIndex,
    };

    const existing = stepsByLine.get(entry.step.startLine);
    if (existing) {
      existing.push(landmark);
    } else {
      stepsByLine.set(entry.step.startLine, [landmark]);
    }
  }

  const activeEntry =
    activeStepIndex >= 0 && activeStepIndex < flowEntries.length
      ? flowEntries[activeStepIndex]
      : null;

  if (activeEntry) {
    for (const node of activeEntry.framesTopDown) {
      if (node.isActiveLeaf || node.frame.fileId !== activeFileId) continue;
      const callerLandmark: FileLineCallerLandmark = {
        frame: node.frame,
        symbol: node.symbol,
        role: node.role,
        depthFromRoot: node.depthFromRoot,
        isEntryFrame: node.isEntryFrame,
        isNewFrame: node.isNewFrame,
      };
      const existing = callersByLine.get(node.frame.line);
      if (existing) {
        existing.push(callerLandmark);
      } else {
        callersByLine.set(node.frame.line, [callerLandmark]);
      }
    }
  }

  return { stepsByLine, callersByLine, stepCountInFile };
}

/**
 * Count how many steps in a trace target each `fileId`.
 */
export function countStepsByFile(trace: DebugTrace | null): Map<string, number> {
  const counts = new Map<string, number>();
  if (!trace) return counts;

  for (const step of trace.steps) {
    if (!step.fileId) continue;
    counts.set(step.fileId, (counts.get(step.fileId) ?? 0) + 1);
  }

  return counts;
}

/**
 * Return the non-active ancestor frame matching `focusedLine.fileId` and `focusedLine.line`,
 * or `null` when inspecting the active executing leaf or when no ancestor frame matches.
 */
export function findInspectedCallerFrame(
  activeEntry: StepFlowEntry | null,
  focusedLine: { fileId: string; line: number } | null
): FlowFrameNode | null {
  if (!activeEntry || !focusedLine) return null;

  const activeLeaf = activeEntry.activeFrame;
  if (
    activeLeaf.frame.fileId === focusedLine.fileId &&
    activeLeaf.frame.line === focusedLine.line
  ) {
    return null;
  }

  for (let i = activeEntry.framesTopDown.length - 1; i >= 0; i--) {
    const node = activeEntry.framesTopDown[i];
    if (node.isActiveLeaf) continue;
    if (node.frame.fileId === focusedLine.fileId && node.frame.line === focusedLine.line) {
      return node;
    }
  }

  return null;
}
