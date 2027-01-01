/**
 * Learning block, Mermaid header, code anchor, and optional section validators
 * for Code Clarity (`.clarity.json`) documents.
 */

import { sanitizeImageSrc } from './jsonUtils';
import type { LearningBlock } from './schema';

const VALID_BLOCK_TYPES = new Set([
  'mental-model',
  'mermaid',
  'interactive-flow',
  'bar-chart',
  'comparison',
  'code-example',
  'callout',
  'image',
]);
const VALID_FLOW_HIGHLIGHTS = new Set(['normal', 'warning', 'success']);
const VALID_BAR_TONES = new Set(['sky', 'emerald', 'amber', 'rose', 'violet']);
const VALID_COMPARISON_TONES = new Set(['neutral', 'danger', 'positive', 'accent']);
const VALID_CALLOUT_VARIANTS = new Set(['tip', 'warning', 'pitfall', 'check']);
const VALID_BLAST_RADII = new Set(['low', 'medium', 'high']);
const VALID_ASSUMPTION_CATEGORIES = new Set([
  'networking',
  'threading',
  'lifetime',
  'state',
  'security',
  'performance',
]);
const VALID_SEVERITIES = new Set(['high', 'medium', 'low']);
const VALID_ASSUMPTION_STATUSES = new Set(['verified', 'unverified', 'flagged']);
const VALID_VERIFICATION_KINDS = new Set(['automated', 'manual', 'benchmark', 'visual']);
const VALID_VERIFICATION_STATUSES = new Set(['pass', 'fail', 'pending']);
const VALID_REVISION_FILE_STATUSES = new Set(['added', 'modified', 'deleted']);
export const VALID_CONTENT_ORIGINS = new Set(['authored', 'ai', 'auto-draft']);
const VALID_CODE_CALLOUT_TONES = new Set(['info', 'warning', 'positive']);
export const VALID_RECALL_GRADES = new Set(['got-it', 'review']);
export const VALID_CHECK_KINDS = new Set(['free-text', 'mcq', 'code-pinpoint']);
export { VALID_VERIFICATION_KINDS, VALID_VERIFICATION_STATUSES };

export const MERMAID_HEADER_RE =
  /^(flowchart(?:-[\w-]+)?|graph|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|mindmap|timeline|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|sankey-beta|xychart-beta|block-beta|packet-beta|kanban|architecture-beta|radar-beta|zenuml)(?=\s|$)/;

export type IssueRecorder = (path: string, message: string) => void;

export interface FileBounds {
  min: number;
  max: number;
  count: number;
}

export interface DocumentIdIndex {
  fileBounds: Map<string, FileBounds>;
  conceptIds: Set<string>;
  traceIds: Set<string>;
  traceStepIds: Map<string, Set<string>>;
  allStepIds: Set<string>;
  qaIds: Set<string>;
  decisionIds: Set<string>;
  verificationCaseIds: Set<string>;
  boundaryIds: Set<string>;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function isPosInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function requireNonEmptyStrings(
  record: Record<string, unknown>,
  basePath: string,
  keys: readonly string[],
  addError: IssueRecorder
): void {
  for (const key of keys) {
    if (!isNonEmptyString(record[key])) {
      addError(basePath ? `${basePath}.${key}` : key, 'must be a non-empty string');
    }
  }
}

export function checkOptionalString(
  record: Record<string, unknown>,
  basePath: string,
  key: string,
  addError: IssueRecorder
): void {
  if (record[key] !== undefined && typeof record[key] !== 'string') {
    addError(`${basePath}.${key}`, 'must be a string if provided');
  }
}

export function checkOptionalOrigin(
  record: Record<string, unknown>,
  basePath: string,
  addError: IssueRecorder
): void {
  if (
    record.origin !== undefined &&
    (typeof record.origin !== 'string' || !VALID_CONTENT_ORIGINS.has(record.origin))
  ) {
    addError(
      basePath ? `${basePath}.origin` : 'origin',
      `invalid origin ${JSON.stringify(record.origin)} (expected authored|ai|auto-draft)`
    );
  }
}

export function checkOptionalRecheckFields(
  record: Record<string, unknown>,
  basePath: string,
  addError: IssueRecorder
): void {
  if (record.needsRecheck !== undefined && typeof record.needsRecheck !== 'boolean') {
    addError(`${basePath}.needsRecheck`, 'must be a boolean if provided');
  }
  checkOptionalString(record, basePath, 'recheckReason', addError);
}

export function validateMcqOptions(
  options: unknown,
  basePath: string,
  addError: IssueRecorder
): void {
  if (!Array.isArray(options) || options.length < 2) {
    addError(basePath, 'must be an array with at least 2 options');
    return;
  }

  const seenIds = new Set<string>();
  let hasCorrect = false;
  options.forEach((opt, idx) => {
    const op = `${basePath}[${idx}]`;
    if (!isRecord(opt)) {
      addError(op, 'must be an object');
      return;
    }
    if (!isNonEmptyString(opt.id)) {
      addError(`${op}.id`, 'must be a non-empty string');
    } else if (seenIds.has(opt.id)) {
      addError(`${op}.id`, `duplicate option id "${opt.id}"`);
    } else {
      seenIds.add(opt.id);
    }
    if (!isNonEmptyString(opt.label)) {
      addError(`${op}.label`, 'must be a non-empty string');
    }
    if (typeof opt.isCorrect !== 'boolean') {
      addError(`${op}.isCorrect`, 'must be a boolean');
    } else if (opt.isCorrect) {
      hasCorrect = true;
    }
    checkOptionalString(opt, op, 'explanation', addError);
  });

  if (!hasCorrect) {
    addError(basePath, 'must include at least one option with isCorrect: true');
  }
}

export function validatePinpointTarget(
  pinpoint: unknown,
  basePath: string,
  addError: IssueRecorder,
  index?: DocumentIdIndex,
  fallbackFileId?: string
): void {
  if (!isRecord(pinpoint)) {
    addError(basePath, 'must be an object');
    return;
  }

  let effectiveFileId = fallbackFileId;
  if (pinpoint.fileId !== undefined) {
    if (!isNonEmptyString(pinpoint.fileId)) {
      addError(`${basePath}.fileId`, 'must be a non-empty string if provided');
    } else {
      effectiveFileId = pinpoint.fileId;
      if (index && !index.fileBounds.has(pinpoint.fileId)) {
        addError(`${basePath}.fileId`, `references unknown fileId "${pinpoint.fileId}"`);
      }
    }
  }

  if (!Array.isArray(pinpoint.targetLines) || pinpoint.targetLines.length === 0) {
    addError(`${basePath}.targetLines`, 'must be a non-empty array of positive integers');
  } else {
    const bounds =
      index && effectiveFileId ? index.fileBounds.get(effectiveFileId) : undefined;
    pinpoint.targetLines.forEach((line, idx) => {
      const lp = `${basePath}.targetLines[${idx}]`;
      if (!isPosInt(line)) {
        addError(lp, 'must be a positive integer');
      } else if (bounds && bounds.count > 0 && (line < bounds.min || line > bounds.max)) {
        addError(
          lp,
          `line ${line} is outside file "${effectiveFileId}" range [${bounds.min}, ${bounds.max}]`
        );
      }
    });
  }

  if (pinpoint.tolerance !== undefined && !isNonNegInt(pinpoint.tolerance)) {
    addError(`${basePath}.tolerance`, 'must be a non-negative integer if provided');
  }
}

const REQUIRED_ROUND_METRIC_KEYS = [
  'filesChanged',
  'additions',
  'deletions',
  'totalQa',
  'openQa',
  'answeredQa',
  'highRiskOpen',
  'flaggedAssumptions',
  'unverifiedAssumptions',
  'verifiedAssumptions',
  'verificationPass',
  'verificationFail',
  'verificationPending',
] as const;

const OPTIONAL_ROUND_METRIC_KEYS = [
  'recheckSteps',
  'recheckConcepts',
  'recheckAnchors',
] as const;

export function validateRevisionRoundMetrics(
  metrics: unknown,
  basePath: string,
  addError: IssueRecorder
): void {
  if (!isRecord(metrics)) {
    addError(basePath, 'must be an object');
    return;
  }
  for (const key of REQUIRED_ROUND_METRIC_KEYS) {
    if (!isNonNegInt(metrics[key])) {
      addError(`${basePath}.${key}`, 'must be a non-negative integer');
    }
  }
  for (const key of OPTIONAL_ROUND_METRIC_KEYS) {
    if (metrics[key] !== undefined && !isNonNegInt(metrics[key])) {
      addError(`${basePath}.${key}`, 'must be a non-negative integer if provided');
    }
  }
}

export function hasRecognizedMermaidHeader(chart: string): boolean {
  const lines = chart.split(/\r?\n/);
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (trimmed === '' || trimmed.startsWith('%%')) {
      i++;
      continue;
    }
    if (trimmed === '---') {
      i++;
      while (i < lines.length && lines[i].trim() !== '---') {
        i++;
      }
      if (i < lines.length && lines[i].trim() === '---') {
        i++;
      }
      continue;
    }
    return MERMAID_HEADER_RE.test(trimmed);
  }

  return false;
}

function validateInteractiveFlowBlock(
  block: Record<string, unknown>,
  pathLabel: string,
  addError: IssueRecorder
): void {
  if (
    !Array.isArray(block.lanes) ||
    block.lanes.length === 0 ||
    !block.lanes.every(isNonEmptyString)
  ) {
    addError(`${pathLabel}.lanes`, 'must be a non-empty array of non-empty strings');
  }
  const laneCount = Array.isArray(block.lanes) ? block.lanes.length : 0;
  if (!Array.isArray(block.stages) || block.stages.length === 0) {
    addError(`${pathLabel}.stages`, 'must be a non-empty array');
    return;
  }

  const seenStageIds = new Set<string>();
  block.stages.forEach((stage, idx) => {
    const sp = `${pathLabel}.stages[${idx}]`;
    if (!isRecord(stage)) {
      addError(sp, 'must be an object');
      return;
    }
    if (!isNonEmptyString(stage.id)) {
      addError(`${sp}.id`, 'must be a non-empty string');
    } else if (seenStageIds.has(stage.id)) {
      addError(`${sp}.id`, `duplicate stage id "${stage.id}" in interactive-flow`);
    } else {
      seenStageIds.add(stage.id);
    }
    requireNonEmptyStrings(stage, sp, ['label', 'summary'], addError);
    if (!isNonNegInt(stage.laneIndex) || (laneCount > 0 && stage.laneIndex >= laneCount)) {
      addError(
        `${sp}.laneIndex`,
        `must be an integer in [0, ${Math.max(0, laneCount - 1)}], got ${JSON.stringify(stage.laneIndex)}`
      );
    }
    checkOptionalString(stage, sp, 'stateBadge', addError);
    checkOptionalString(stage, sp, 'transitionLabel', addError);
    if (
      stage.highlight !== undefined &&
      (typeof stage.highlight !== 'string' || !VALID_FLOW_HIGHLIGHTS.has(stage.highlight))
    ) {
      addError(`${sp}.highlight`, `invalid value ${JSON.stringify(stage.highlight)}`);
    }
  });
}

function validateBarChartBlock(
  block: Record<string, unknown>,
  pathLabel: string,
  addError: IssueRecorder,
  addWarning: IssueRecorder
): void {
  if (!isNonEmptyString(block.unit)) {
    addError(`${pathLabel}.unit`, 'must be a non-empty string');
  }
  checkOptionalString(block, pathLabel, 'subtitle', addError);
  if (
    block.targetValue !== undefined &&
    (typeof block.targetValue !== 'number' || !Number.isFinite(block.targetValue))
  ) {
    addError(`${pathLabel}.targetValue`, 'must be a finite number if provided');
  }
  checkOptionalString(block, pathLabel, 'targetLabel', addError);
  if (block.higherIsBetter !== undefined && typeof block.higherIsBetter !== 'boolean') {
    addError(`${pathLabel}.higherIsBetter`, 'must be a boolean if provided');
  }
  if (block.showDelta !== undefined && typeof block.showDelta !== 'boolean') {
    addError(`${pathLabel}.showDelta`, 'must be a boolean if provided');
  }
  const itemCount = Array.isArray(block.items) ? block.items.length : 0;
  if (block.baselineIndex !== undefined) {
    if (!isNonNegInt(block.baselineIndex) || (itemCount > 0 && block.baselineIndex >= itemCount)) {
      addError(
        `${pathLabel}.baselineIndex`,
        `must be an integer in [0, ${Math.max(0, itemCount - 1)}], got ${JSON.stringify(block.baselineIndex)}`
      );
    }
  }
  if (!Array.isArray(block.items) || block.items.length === 0) {
    addError(`${pathLabel}.items`, 'must be a non-empty array');
    return;
  }

  let validValueCount = 0;
  let allZero = true;
  let hasNegativeValue = false;
  let hasSegments = false;

  block.items.forEach((item, idx) => {
    const ip = `${pathLabel}.items[${idx}]`;
    if (!isRecord(item)) {
      addError(ip, 'must be an object');
      return;
    }
    if (!isNonEmptyString(item.label)) addError(`${ip}.label`, 'must be a non-empty string');
    const hasFiniteValue = typeof item.value === 'number' && Number.isFinite(item.value);
    if (!hasFiniteValue) {
      addError(`${ip}.value`, 'must be a finite number');
    } else {
      const val = item.value as number;
      validValueCount++;
      if (val !== 0) allZero = false;
      if (val < 0) hasNegativeValue = true;
    }
    checkOptionalString(item, ip, 'detail', addError);
    if (
      item.tone !== undefined &&
      (typeof item.tone !== 'string' || !VALID_BAR_TONES.has(item.tone))
    ) {
      addError(`${ip}.tone`, `invalid tone ${JSON.stringify(item.tone)}`);
    }
    if (item.segments !== undefined) {
      if (!Array.isArray(item.segments)) {
        addError(`${ip}.segments`, 'must be an array if provided');
      } else if (item.segments.length > 0) {
        hasSegments = true;
        let segmentSum = 0;
        let allSegmentsValid = true;
        item.segments.forEach((seg, sIdx) => {
          const segPath = `${ip}.segments[${sIdx}]`;
          if (!isRecord(seg)) {
            addError(segPath, 'must be an object');
            allSegmentsValid = false;
            return;
          }
          if (!isNonEmptyString(seg.label)) {
            addError(`${segPath}.label`, 'must be a non-empty string');
          }
          if (typeof seg.value !== 'number' || !Number.isFinite(seg.value) || seg.value < 0) {
            addError(`${segPath}.value`, 'must be a finite non-negative number');
            allSegmentsValid = false;
          } else {
            segmentSum += seg.value;
          }
          if (
            seg.tone !== undefined &&
            (typeof seg.tone !== 'string' || !VALID_BAR_TONES.has(seg.tone))
          ) {
            addError(`${segPath}.tone`, `invalid tone ${JSON.stringify(seg.tone)}`);
          }
        });

        if (allSegmentsValid && hasFiniteValue) {
          const itemVal = item.value as number;
          if (itemVal > 0 && Math.abs(segmentSum - itemVal) > Math.max(0.01, itemVal * 0.05)) {
            addWarning(
              `${ip}.segments`,
              `segment values sum to ${Number(segmentSum.toFixed(4))}, which diverges from item.value (${itemVal})`
            );
          }
        }
      }
    }
  });

  if (validValueCount > 0 && allZero) {
    addWarning(
      `${pathLabel}.items`,
      'all bar-chart values are 0; bars will have no visual scale'
    );
  }
  if (hasNegativeValue && hasSegments) {
    addWarning(
      `${pathLabel}.items`,
      'negative bar-chart values appear alongside stacked segments, which can distort stacked bar scaling'
    );
  }
}

function validateComparisonBlock(
  block: Record<string, unknown>,
  pathLabel: string,
  addError: IssueRecorder
): void {
  requireNonEmptyStrings(block, pathLabel, ['leftLabel', 'rightLabel'], addError);
  for (const toneKey of ['leftTone', 'rightTone'] as const) {
    if (
      block[toneKey] !== undefined &&
      (typeof block[toneKey] !== 'string' || !VALID_COMPARISON_TONES.has(block[toneKey] as string))
    ) {
      addError(
        `${pathLabel}.${toneKey}`,
        `invalid tone ${JSON.stringify(block[toneKey])} (expected neutral|danger|positive|accent)`
      );
    }
  }
  if (!Array.isArray(block.rows) || block.rows.length === 0) {
    addError(`${pathLabel}.rows`, 'must be a non-empty array');
    return;
  }
  block.rows.forEach((row, idx) => {
    const rp = `${pathLabel}.rows[${idx}]`;
    if (!isRecord(row)) {
      addError(rp, 'must be an object');
      return;
    }
    if (!isNonEmptyString(row.aspect)) {
      addError(`${rp}.aspect`, 'must be a non-empty string');
    }
    if (typeof row.left !== 'string') addError(`${rp}.left`, 'must be a string');
    if (typeof row.right !== 'string') addError(`${rp}.right`, 'must be a string');
  });
}

function validateCodeExampleBlock(
  block: Record<string, unknown>,
  pathLabel: string,
  addError: IssueRecorder,
  addWarning: IssueRecorder,
  index?: DocumentIdIndex
): void {
  if (!isNonEmptyString(block.language)) {
    addError(`${pathLabel}.language`, 'must be a non-empty string');
  }
  const hasCode = typeof block.code === 'string';
  if (!hasCode) {
    addError(`${pathLabel}.code`, 'must be a string');
  }
  checkOptionalString(block, pathLabel, 'caption', addError);

  const codeLineCount = hasCode && (block.code as string).length > 0
    ? (block.code as string).split(/\r?\n/).length
    : 0;

  if (block.highlightLines !== undefined) {
    if (!Array.isArray(block.highlightLines)) {
      addError(`${pathLabel}.highlightLines`, 'must be an array of positive integers');
    } else {
      block.highlightLines.forEach((line, idx) => {
        const lp = `${pathLabel}.highlightLines[${idx}]`;
        if (!isPosInt(line)) {
          addError(lp, 'must be a positive integer');
        } else if (hasCode && line > codeLineCount) {
          addError(lp, `line ${line} exceeds code block line count (${codeLineCount})`);
        }
      });
    }
  }

  if (block.callouts !== undefined) {
    if (!Array.isArray(block.callouts)) {
      addError(`${pathLabel}.callouts`, 'must be an array');
    } else {
      block.callouts.forEach((callout, idx) => {
        const cp = `${pathLabel}.callouts[${idx}]`;
        if (!isRecord(callout)) {
          addError(cp, 'must be an object');
          return;
        }
        if (!isPosInt(callout.line)) {
          addError(`${cp}.line`, 'must be a positive integer');
        } else if (hasCode && callout.line > codeLineCount) {
          addError(`${cp}.line`, `line ${callout.line} exceeds code block line count (${codeLineCount})`);
        }
        if (!isNonEmptyString(callout.text)) {
          addError(`${cp}.text`, 'must be a non-empty string');
        }
        if (
          callout.tone !== undefined &&
          (typeof callout.tone !== 'string' || !VALID_CODE_CALLOUT_TONES.has(callout.tone))
        ) {
          addError(
            `${cp}.tone`,
            `invalid callout tone ${JSON.stringify(callout.tone)} (expected info|warning|positive)`
          );
        }
      });
    }
  }

  if (block.anchor !== undefined) {
    if (index) {
      validateAnchor(block.anchor, `${pathLabel}.anchor`, index, addError, addWarning);
    } else if (!isRecord(block.anchor)) {
      addError(`${pathLabel}.anchor`, 'must be an object');
    } else if (!isNonEmptyString(block.anchor.label)) {
      addError(`${pathLabel}.anchor.label`, 'must be a non-empty string');
    }
  }

  if (block.pinpointCheck !== undefined) {
    const pp = `${pathLabel}.pinpointCheck`;
    if (!isRecord(block.pinpointCheck)) {
      addError(pp, 'must be an object');
    } else {
      requireNonEmptyStrings(block.pinpointCheck, pp, ['prompt', 'explanation'], addError);
      checkOptionalString(block.pinpointCheck, pp, 'hint', addError);
      if (
        !Array.isArray(block.pinpointCheck.targetLines) ||
        block.pinpointCheck.targetLines.length === 0
      ) {
        addError(`${pp}.targetLines`, 'must be a non-empty array of positive integers');
      } else {
        block.pinpointCheck.targetLines.forEach((line, idx) => {
          const lp = `${pp}.targetLines[${idx}]`;
          if (!isPosInt(line)) {
            addError(lp, 'must be a positive integer');
          } else if (hasCode && line > codeLineCount) {
            addError(lp, `line ${line} exceeds code block line count (${codeLineCount})`);
          }
        });
      }
    }
  }
}

export function validateLearningBlock(
  block: unknown,
  pathLabel: string,
  addError: IssueRecorder,
  addWarning: IssueRecorder,
  index?: DocumentIdIndex,
  addPedagogicalHint?: IssueRecorder
): void {
  if (!isRecord(block)) {
    addError(pathLabel, 'must be an object');
    return;
  }

  const type = block.type;
  if (typeof type !== 'string' || !VALID_BLOCK_TYPES.has(type)) {
    addError(
      `${pathLabel}.type`,
      `invalid learning block type ${JSON.stringify(type)} (expected one of: ${Array.from(VALID_BLOCK_TYPES).join(', ')})`
    );
    return;
  }

  const typed = block as unknown as LearningBlock;
  if (!isNonEmptyString(block.title)) {
    addError(`${pathLabel}.title`, 'must be a non-empty string');
  }

  switch (typed.type) {
    case 'mental-model':
      requireNonEmptyStrings(block, pathLabel, ['analogy', 'explanation', 'keyInsight'], addError);
      break;
    case 'mermaid':
      if (!isNonEmptyString(block.chart)) {
        addError(`${pathLabel}.chart`, 'must be a non-empty string');
      } else if (!hasRecognizedMermaidHeader(block.chart)) {
        addWarning(
          `${pathLabel}.chart`,
          'Mermaid chart does not start with a recognized diagram header (e.g. flowchart, sequenceDiagram, stateDiagram-v2)'
        );
      }
      checkOptionalString(block, pathLabel, 'caption', addError);
      break;
    case 'interactive-flow':
      validateInteractiveFlowBlock(block, pathLabel, addError);
      break;
    case 'bar-chart':
      validateBarChartBlock(block, pathLabel, addError, addWarning);
      break;
    case 'comparison':
      validateComparisonBlock(block, pathLabel, addError);
      break;
    case 'code-example':
      validateCodeExampleBlock(block, pathLabel, addError, addWarning, index);
      break;
    case 'callout': {
      if (typeof block.variant !== 'string' || !VALID_CALLOUT_VARIANTS.has(block.variant)) {
        addError(
          `${pathLabel}.variant`,
          `invalid variant ${JSON.stringify(block.variant)} (expected tip|warning|pitfall|check)`
        );
      }
      if (!isNonEmptyString(block.body)) addError(`${pathLabel}.body`, 'must be a non-empty string');
      checkOptionalString(block, pathLabel, 'answer', addError);
      checkOptionalString(block, pathLabel, 'hint', addError);
      if (
        block.checkKind !== undefined &&
        (typeof block.checkKind !== 'string' || !VALID_CHECK_KINDS.has(block.checkKind))
      ) {
        addError(
          `${pathLabel}.checkKind`,
          `invalid checkKind ${JSON.stringify(block.checkKind)} (expected free-text|mcq|code-pinpoint)`
        );
      }
      if (block.options !== undefined) {
        validateMcqOptions(block.options, `${pathLabel}.options`, addError);
      } else if (block.checkKind === 'mcq') {
        addError(`${pathLabel}.options`, 'must be provided when checkKind is "mcq"');
      }
      const anchorFileId =
        isRecord(block.anchor) && isNonEmptyString(block.anchor.fileId)
          ? block.anchor.fileId
          : undefined;
      if (block.pinpoint !== undefined) {
        validatePinpointTarget(block.pinpoint, `${pathLabel}.pinpoint`, addError, index, anchorFileId);
      } else if (block.checkKind === 'code-pinpoint') {
        addError(`${pathLabel}.pinpoint`, 'must be provided when checkKind is "code-pinpoint"');
      }
      if (block.anchor !== undefined) {
        if (index) {
          validateAnchor(block.anchor, `${pathLabel}.anchor`, index, addError, addWarning);
        } else if (!isRecord(block.anchor)) {
          addError(`${pathLabel}.anchor`, 'must be an object');
        } else if (!isNonEmptyString(block.anchor.label)) {
          addError(`${pathLabel}.anchor.label`, 'must be a non-empty string');
        }
      }
      if (block.variant === 'check') {
        const hasAnswer = isNonEmptyString(block.answer);
        const hasOptions = Array.isArray(block.options) && block.options.length >= 2;
        const hasPinpoint =
          isRecord(block.pinpoint) &&
          Array.isArray(block.pinpoint.targetLines) &&
          block.pinpoint.targetLines.length > 0;
        if (!hasAnswer && !hasOptions && !hasPinpoint) {
          addPedagogicalHint?.(
            pathLabel,
            'callout[variant="check"] has no answer, MCQ options, or code-pinpoint target; add one so reviewers can verify their prediction'
          );
        }
      }
      break;
    }
    case 'image':
      if (!isNonEmptyString(block.src)) {
        addError(`${pathLabel}.src`, 'must be a non-empty string');
      } else if (!sanitizeImageSrc(block.src)) {
        addError(`${pathLabel}.src`, `unsafe or invalid image URL ${JSON.stringify(block.src)}`);
      }
      if (typeof block.alt !== 'string') {
        addError(`${pathLabel}.alt`, 'must be a string');
      } else if (block.alt.trim() === '') {
        addWarning(`${pathLabel}.alt`, 'empty alt text reduces accessibility for screen readers');
      }
      break;
  }
}

export function validateAnchor(
  anchor: unknown,
  pathLabel: string,
  index: DocumentIdIndex,
  addError: IssueRecorder,
  addWarning: IssueRecorder
): void {
  if (!isRecord(anchor)) {
    addError(pathLabel, 'must be an object');
    return;
  }
  if (!isNonEmptyString(anchor.label)) {
    addError(`${pathLabel}.label`, 'must be a non-empty string');
  }
  if (anchor.fileId !== undefined) {
    if (!isNonEmptyString(anchor.fileId)) {
      addError(`${pathLabel}.fileId`, 'must be a non-empty string if provided');
    } else if (!index.fileBounds.has(anchor.fileId)) {
      addError(`${pathLabel}.fileId`, `references unknown fileId "${anchor.fileId}"`);
    }
  }
  if (anchor.startLine !== undefined && !isPosInt(anchor.startLine)) {
    addError(`${pathLabel}.startLine`, 'must be a positive integer');
  }
  if (anchor.endLine !== undefined && !isPosInt(anchor.endLine)) {
    addError(`${pathLabel}.endLine`, 'must be a positive integer');
  }
  if (
    isPosInt(anchor.startLine) &&
    isPosInt(anchor.endLine) &&
    anchor.startLine > anchor.endLine
  ) {
    addError(
      pathLabel,
      `startLine (${anchor.startLine}) must be <= endLine (${anchor.endLine})`
    );
  }
  if (isNonEmptyString(anchor.fileId) && index.fileBounds.has(anchor.fileId)) {
    const bounds = index.fileBounds.get(anchor.fileId)!;
    if (bounds.count > 0) {
      if (
        isPosInt(anchor.startLine) &&
        (anchor.startLine < bounds.min || anchor.startLine > bounds.max)
      ) {
        addError(
          `${pathLabel}.startLine`,
          `line ${anchor.startLine} is outside file "${anchor.fileId}" range [${bounds.min}, ${bounds.max}]`
        );
      }
      if (
        isPosInt(anchor.endLine) &&
        (anchor.endLine < bounds.min || anchor.endLine > bounds.max)
      ) {
        addError(
          `${pathLabel}.endLine`,
          `line ${anchor.endLine} is outside file "${anchor.fileId}" range [${bounds.min}, ${bounds.max}]`
        );
      }
    }
  }
  if (
    anchor.traceId !== undefined &&
    isNonEmptyString(anchor.traceId) &&
    !index.traceIds.has(anchor.traceId)
  ) {
    addWarning(`${pathLabel}.traceId`, `references unknown traceId "${anchor.traceId}"`);
  }
  if (
    anchor.stepId !== undefined &&
    isNonEmptyString(anchor.stepId) &&
    !index.allStepIds.has(anchor.stepId)
  ) {
    addWarning(`${pathLabel}.stepId`, `references unknown stepId "${anchor.stepId}"`);
  }
  if (
    anchor.conceptId !== undefined &&
    isNonEmptyString(anchor.conceptId) &&
    !index.conceptIds.has(anchor.conceptId)
  ) {
    addWarning(`${pathLabel}.conceptId`, `references unknown conceptId "${anchor.conceptId}"`);
  }
  checkOptionalRecheckFields(anchor, pathLabel, addError);
}

export function validateOptionalSections(
  raw: Record<string, unknown>,
  index: DocumentIdIndex,
  addError: IssueRecorder,
  addWarning: IssueRecorder,
  addPedagogicalHint?: IssueRecorder
): string[] {
  const optionalSections: string[] = [];

  if (raw.changeMap !== undefined) {
    optionalSections.push('changeMap');
    if (!isRecord(raw.changeMap)) {
      addError('changeMap', 'must be an object');
    } else {
      checkOptionalOrigin(raw.changeMap, 'changeMap', addError);
      if (!isNonEmptyString(raw.changeMap.summary)) {
        addError('changeMap.summary', 'must be a non-empty string');
      }
      if (
        typeof raw.changeMap.blastRadius !== 'string' ||
        !VALID_BLAST_RADII.has(raw.changeMap.blastRadius)
      ) {
        addError(
          'changeMap.blastRadius',
          `expected low|medium|high, got ${JSON.stringify(raw.changeMap.blastRadius)}`
        );
      }
      if (!isStringArray(raw.changeMap.subsystems)) {
        addError('changeMap.subsystems', 'must be an array of strings');
      }
      if (!Array.isArray(raw.changeMap.boundaries)) {
        addError('changeMap.boundaries', 'must be an array');
      } else {
        const seenBoundaryIds = new Set<string>();
        raw.changeMap.boundaries.forEach((b, idx) => {
          const bp = `changeMap.boundaries[${idx}]`;
          if (!isRecord(b)) {
            addError(bp, 'must be an object');
            return;
          }
          if (!isNonEmptyString(b.id)) {
            addError(`${bp}.id`, 'must be a non-empty string');
          } else if (seenBoundaryIds.has(b.id)) {
            addError(`${bp}.id`, `duplicate boundary id "${b.id}"`);
          } else {
            seenBoundaryIds.add(b.id);
          }
          requireNonEmptyStrings(b, bp, ['from', 'to', 'protocol', 'riskNote'], addError);
          if (b.severity === undefined) {
            addPedagogicalHint?.(
              `${bp}.severity`,
              'omitted; set explicit severity (high|medium|low) so boundary risk does not rely on keyword heuristics'
            );
          } else if (typeof b.severity !== 'string' || !VALID_SEVERITIES.has(b.severity)) {
            addError(
              `${bp}.severity`,
              `invalid severity ${JSON.stringify(b.severity)} (expected high|medium|low)`
            );
          }
          if (!isStringArray(b.fileIds)) {
            addError(`${bp}.fileIds`, 'must be an array of strings');
          } else {
            for (const fid of b.fileIds) {
              if (!index.fileBounds.has(fid)) {
                addError(`${bp}.fileIds`, `references unknown fileId "${fid}"`);
              }
            }
          }
        });
      }
    }
  }

  if (raw.assumptions !== undefined) {
    optionalSections.push('assumptions');
    if (!Array.isArray(raw.assumptions)) {
      addError('assumptions', 'must be an array');
    } else {
      const seenAssumptionIds = new Set<string>();
      raw.assumptions.forEach((a, idx) => {
        const ap = `assumptions[${idx}]`;
        if (!isRecord(a)) {
          addError(ap, 'must be an object');
          return;
        }
        checkOptionalOrigin(a, ap, addError);
        if (!isNonEmptyString(a.id)) {
          addError(`${ap}.id`, 'must be a non-empty string');
        } else if (seenAssumptionIds.has(a.id)) {
          addError(`${ap}.id`, `duplicate assumption id "${a.id}"`);
        } else {
          seenAssumptionIds.add(a.id);
        }
        requireNonEmptyStrings(
          a,
          ap,
          ['statement', 'ifViolated', 'guardOrMitigation'],
          addError
        );
        if (typeof a.category !== 'string' || !VALID_ASSUMPTION_CATEGORIES.has(a.category)) {
          addError(`${ap}.category`, `invalid category ${JSON.stringify(a.category)}`);
        }
        if (typeof a.severity !== 'string' || !VALID_SEVERITIES.has(a.severity)) {
          addError(`${ap}.severity`, `invalid severity ${JSON.stringify(a.severity)}`);
        }
        if (typeof a.status !== 'string' || !VALID_ASSUMPTION_STATUSES.has(a.status)) {
          addError(`${ap}.status`, `invalid status ${JSON.stringify(a.status)}`);
        }
        if (a.anchor !== undefined) {
          validateAnchor(a.anchor, `${ap}.anchor`, index, addError, addWarning);
        }
      });
    }
  }

  if (raw.decisions !== undefined) {
    optionalSections.push('decisions');
    if (!Array.isArray(raw.decisions)) {
      addError('decisions', 'must be an array');
    } else {
      const seenDecisionIds = new Set<string>();
      raw.decisions.forEach((d, idx) => {
        const dp = `decisions[${idx}]`;
        if (!isRecord(d)) {
          addError(dp, 'must be an object');
          return;
        }
        checkOptionalOrigin(d, dp, addError);
        if (!isNonEmptyString(d.id)) {
          addError(`${dp}.id`, 'must be a non-empty string');
        } else if (seenDecisionIds.has(d.id)) {
          addError(`${dp}.id`, `duplicate decision id "${d.id}"`);
        } else {
          seenDecisionIds.add(d.id);
        }
        requireNonEmptyStrings(
          d,
          dp,
          ['title', 'context', 'chosenApproach', 'rationale'],
          addError
        );
        if (!Array.isArray(d.alternatives)) {
          addError(`${dp}.alternatives`, 'must be an array');
        } else {
          d.alternatives.forEach((alt, aIdx) => {
            const altp = `${dp}.alternatives[${aIdx}]`;
            if (!isRecord(alt)) {
              addError(altp, 'must be an object');
              return;
            }
            requireNonEmptyStrings(alt, altp, ['name', 'summary', 'rejectedBecause'], addError);
            if (!isStringArray(alt.pros)) {
              addError(`${altp}.pros`, 'must be an array of strings');
            }
            if (!isStringArray(alt.cons)) {
              addError(`${altp}.cons`, 'must be an array of strings');
            }
          });
        }
      });
    }
  }

  if (raw.verification !== undefined) {
    optionalSections.push('verification');
    if (!isRecord(raw.verification)) {
      addError('verification', 'must be an object');
    } else {
      checkOptionalOrigin(raw.verification, 'verification', addError);
      if (!isNonEmptyString(raw.verification.summary)) {
        addError('verification.summary', 'must be a non-empty string');
      }
      if (!Array.isArray(raw.verification.cases)) {
        addError('verification.cases', 'must be an array');
      } else {
        const seenCaseIds = new Set<string>();
        raw.verification.cases.forEach((c, idx) => {
          const cp = `verification.cases[${idx}]`;
          if (!isRecord(c)) {
            addError(cp, 'must be an object');
            return;
          }
          if (!isNonEmptyString(c.id)) {
            addError(`${cp}.id`, 'must be a non-empty string');
          } else if (seenCaseIds.has(c.id)) {
            addError(`${cp}.id`, `duplicate verification case id "${c.id}"`);
          } else {
            seenCaseIds.add(c.id);
          }
          requireNonEmptyStrings(c, cp, ['name', 'result'], addError);
          if (typeof c.kind !== 'string' || !VALID_VERIFICATION_KINDS.has(c.kind)) {
            addError(`${cp}.kind`, `invalid verification kind ${JSON.stringify(c.kind)}`);
          }
          if (typeof c.status !== 'string' || !VALID_VERIFICATION_STATUSES.has(c.status)) {
            addError(`${cp}.status`, `invalid verification status ${JSON.stringify(c.status)}`);
          }
          if (c.imageSrc !== undefined) {
            if (typeof c.imageSrc !== 'string') {
              addError(`${cp}.imageSrc`, 'must be a string if provided');
            } else if (c.imageSrc.trim().length > 0 && !sanitizeImageSrc(c.imageSrc)) {
              addError(
                `${cp}.imageSrc`,
                `unsafe or invalid image URL ${JSON.stringify(c.imageSrc)}`
              );
            }
          }
        });
      }
    }
  }

  if (raw.revisions !== undefined) {
    optionalSections.push('revisions');
    if (!Array.isArray(raw.revisions)) {
      addError('revisions', 'must be an array');
    } else {
      const seenRevisionIds = new Set<string>();
      raw.revisions.forEach((rev, idx) => {
        const rp = `revisions[${idx}]`;
        if (!isRecord(rev)) {
          addError(rp, 'must be an object');
          return;
        }
        if (!isNonEmptyString(rev.id)) {
          addError(`${rp}.id`, 'must be a non-empty string');
        } else if (seenRevisionIds.has(rev.id)) {
          addError(`${rp}.id`, `duplicate revision id "${rev.id}"`);
        } else {
          seenRevisionIds.add(rev.id);
        }
        requireNonEmptyStrings(rev, rp, ['roundLabel', 'createdAt', 'summary'], addError);
        if (!isStringArray(rev.resolvedQaIds)) {
          addError(`${rp}.resolvedQaIds`, 'must be an array of strings');
        } else {
          for (const qid of rev.resolvedQaIds) {
            if (!index.qaIds.has(qid)) {
              addWarning(`${rp}.resolvedQaIds`, `references unknown qaId "${qid}"`);
            }
          }
        }
        if (rev.affectedConceptIds !== undefined) {
          if (!isStringArray(rev.affectedConceptIds)) {
            addError(`${rp}.affectedConceptIds`, 'must be an array of strings');
          } else {
            for (const cid of rev.affectedConceptIds) {
              if (!index.conceptIds.has(cid)) {
                addWarning(`${rp}.affectedConceptIds`, `references unknown conceptId "${cid}"`);
              }
            }
          }
        }
        if (rev.metrics !== undefined) {
          validateRevisionRoundMetrics(rev.metrics, `${rp}.metrics`, addError);
        }
        if (rev.baselineMetrics !== undefined) {
          validateRevisionRoundMetrics(rev.baselineMetrics, `${rp}.baselineMetrics`, addError);
        }
        if (!Array.isArray(rev.fileDeltas)) {
          addError(`${rp}.fileDeltas`, 'must be an array');
        } else {
          rev.fileDeltas.forEach((fd, fIdx) => {
            const fdp = `${rp}.fileDeltas[${fIdx}]`;
            if (!isRecord(fd)) {
              addError(fdp, 'must be an object');
              return;
            }
            if (!isNonEmptyString(fd.filePath)) {
              addError(`${fdp}.filePath`, 'must be a non-empty string');
            }
            if (typeof fd.status !== 'string' || !VALID_REVISION_FILE_STATUSES.has(fd.status)) {
              addError(
                `${fdp}.status`,
                `expected added|modified|deleted, got ${JSON.stringify(fd.status)}`
              );
            }
            if (!isNonNegInt(fd.additions)) {
              addError(`${fdp}.additions`, 'must be a non-negative integer');
            }
            if (!isNonNegInt(fd.deletions)) {
              addError(`${fdp}.deletions`, 'must be a non-negative integer');
            }
          });
        }
      });
    }
  }

  if (raw.glossary !== undefined) {
    optionalSections.push('glossary');
    if (!Array.isArray(raw.glossary)) {
      addError('glossary', 'must be an array');
    } else {
      const seenGlossaryIds = new Set<string>();
      raw.glossary.forEach((entry, idx) => {
        const gp = `glossary[${idx}]`;
        if (!isRecord(entry)) {
          addError(gp, 'must be an object');
          return;
        }
        if (entry.id !== undefined) {
          if (!isNonEmptyString(entry.id)) {
            addError(`${gp}.id`, 'must be a non-empty string if provided');
          } else if (seenGlossaryIds.has(entry.id)) {
            addError(`${gp}.id`, `duplicate glossary id "${entry.id}"`);
          } else {
            seenGlossaryIds.add(entry.id);
          }
        }
        requireNonEmptyStrings(entry, gp, ['term', 'definition'], addError);
        if (entry.aliases !== undefined) {
          if (!Array.isArray(entry.aliases)) {
            addError(`${gp}.aliases`, 'must be an array of non-empty strings');
          } else {
            entry.aliases.forEach((alias, aIdx) => {
              if (!isNonEmptyString(alias)) {
                addError(`${gp}.aliases[${aIdx}]`, 'must be a non-empty string');
              }
            });
          }
        }
        checkOptionalString(entry, gp, 'category', addError);
        if (entry.conceptId !== undefined) {
          if (!isNonEmptyString(entry.conceptId)) {
            addError(`${gp}.conceptId`, 'must be a non-empty string if provided');
          } else if (!index.conceptIds.has(entry.conceptId)) {
            addWarning(`${gp}.conceptId`, `references unknown conceptId "${entry.conceptId}"`);
          }
        }
        if (entry.anchor !== undefined) {
          validateAnchor(entry.anchor, `${gp}.anchor`, index, addError, addWarning);
        }
        checkOptionalOrigin(entry, gp, addError);
      });
    }
  }

  return optionalSections;
}
