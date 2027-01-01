/**
 * Pure, dependency-free validator for Code Clarity (`.clarity.json`) documents.
 * Safe for use in both browser apps and Node CLI/server tools.
 */

import { sanitizeImageSrc } from './jsonUtils';
import { analyzeDocumentReadability, type ReadabilityReport } from './readability';
import type { ClarityDocument } from './schema';
import {
  MERMAID_HEADER_RE,
  VALID_CHECK_KINDS,
  VALID_RECALL_GRADES,
  VALID_VERIFICATION_KINDS,
  VALID_VERIFICATION_STATUSES,
  checkOptionalOrigin,
  checkOptionalRecheckFields,
  checkOptionalString,
  isNonEmptyString,
  isNonNegInt,
  isPosInt,
  isRecord,
  isStringArray,
  requireNonEmptyStrings,
  validateAnchor,
  validateLearningBlock,
  validateMcqOptions,
  validateOptionalSections,
  validatePinpointTarget,
  type DocumentIdIndex,
  type FileBounds,
  type IssueRecorder,
} from './validateBlocks';

export { MERMAID_HEADER_RE, type ReadabilityReport };

const VALID_VCS_TYPES = new Set(['perforce', 'git', 'diff']);
const VALID_FILE_STATUSES = new Set(['added', 'modified', 'deleted', 'renamed']);
const VALID_FILE_CATEGORIES = new Set(['core', 'wiring', 'test', 'config']);
const VALID_LINE_CHANGES = new Set(['context', 'added', 'removed']);
const VALID_DIFFICULTIES = new Set(['foundational', 'intermediate', 'deep-dive']);
const VALID_PROPOSAL_STATUSES = new Set(['pending', 'approved', 'dismissed']);
const VALID_WATCH_SCOPES = new Set(['local', 'member', 'net', 'global']);
const VALID_ANNOTATION_TONES = new Set(['info', 'mutated', 'warning', 'net']);
const VALID_BRANCH_TONES = new Set(['normal', 'warning', 'danger']);
const VALID_QA_ROLES = new Set(['author', 'reviewer', 'local']);
const VALID_QA_STATUSES = new Set(['answered', 'unanswered']);
const VALID_SLIDE_KINDS = new Set([
  'overview',
  'change-map',
  'flow-graph',
  'concept',
  'trace-step',
  'decisions',
  'verification',
  'qa',
]);

export interface ValidationIssue {
  level: 'error' | 'warning';
  path: string;
  message: string;
}

export interface ValidationSummary {
  title: string;
  changelistId: string;
  vcsType: string;
  files: number;
  lines: number;
  proposals: number;
  pendingProposals: number;
  concepts: number;
  traces: number;
  steps: number;
  qa: number;
  revisions: number;
  optionalSections: string[];
  readability?: ReadabilityReport;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  pedagogicalHints?: string[];
  issues: ValidationIssue[];
  summary?: ValidationSummary;
}

function collectDocumentIds(
  raw: Record<string, unknown>,
  fileBounds: Map<string, FileBounds>
): { index: DocumentIdIndex; revisionIds: Set<string> } {
  const conceptIds = new Set<string>();
  const traceIds = new Set<string>();
  const traceStepIds = new Map<string, Set<string>>();
  const allStepIds = new Set<string>();
  const qaIds = new Set<string>();
  const revisionIds = new Set<string>();
  const decisionIds = new Set<string>();
  const verificationCaseIds = new Set<string>();
  const boundaryIds = new Set<string>();

  const collectIds = (items: unknown, target: Set<string>) => {
    if (!Array.isArray(items)) return;
    items.forEach((item) => {
      if (isRecord(item) && isNonEmptyString(item.id)) target.add(item.id);
    });
  };

  collectIds(raw.concepts, conceptIds);
  if (Array.isArray(raw.traces)) {
    raw.traces.forEach((t) => {
      if (isRecord(t) && isNonEmptyString(t.id)) {
        traceIds.add(t.id);
        const stepSet = new Set<string>();
        if (Array.isArray(t.steps)) {
          t.steps.forEach((s) => {
            if (isRecord(s) && isNonEmptyString(s.id)) {
              stepSet.add(s.id);
              allStepIds.add(s.id);
            }
          });
        }
        traceStepIds.set(t.id, stepSet);
      }
    });
  }
  collectIds(raw.qa, qaIds);
  collectIds(raw.revisions, revisionIds);
  collectIds(raw.decisions, decisionIds);
  if (isRecord(raw.verification)) collectIds(raw.verification.cases, verificationCaseIds);
  if (isRecord(raw.changeMap)) collectIds(raw.changeMap.boundaries, boundaryIds);

  return {
    index: {
      fileBounds,
      conceptIds,
      traceIds,
      traceStepIds,
      allStepIds,
      qaIds,
      decisionIds,
      verificationCaseIds,
      boundaryIds,
    },
    revisionIds,
  };
}

function validateTraceStep(
  step: unknown,
  sp: string,
  traceId: unknown,
  seenStepIdsInTrace: Set<string>,
  index: DocumentIdIndex,
  addError: IssueRecorder,
  addWarning: IssueRecorder
): void {
  if (!isRecord(step)) {
    addError(sp, 'must be an object');
    return;
  }
  if (!isNonEmptyString(step.id)) {
    addError(`${sp}.id`, 'must be a non-empty string');
  } else if (seenStepIdsInTrace.has(step.id)) {
    addError(`${sp}.id`, `duplicate step id "${step.id}" in trace "${traceId}"`);
  } else {
    seenStepIdsInTrace.add(step.id);
  }
  requireNonEmptyStrings(step, sp, ['title', 'phase', 'narrative', 'whyThisMatters'], addError);

  if (!isNonEmptyString(step.fileId)) {
    addError(`${sp}.fileId`, 'must be a non-empty string');
  } else if (!index.fileBounds.has(step.fileId)) {
    addError(`${sp}.fileId`, `references unknown fileId "${step.fileId}"`);
  }

  const startValid = isPosInt(step.startLine);
  const endValid = isPosInt(step.endLine);
  if (!startValid) addError(`${sp}.startLine`, 'must be a positive integer');
  if (!endValid) addError(`${sp}.endLine`, 'must be a positive integer');
  if (startValid && endValid) {
    const startLine = step.startLine as number;
    const endLine = step.endLine as number;
    if (startLine > endLine) {
      addError(sp, `startLine (${startLine}) must be <= endLine (${endLine})`);
    }
    if (isNonEmptyString(step.fileId) && index.fileBounds.has(step.fileId)) {
      const bounds = index.fileBounds.get(step.fileId)!;
      if (bounds.count > 0) {
        if (startLine < bounds.min || startLine > bounds.max) {
          addError(
            `${sp}.startLine`,
            `line ${startLine} is outside file "${step.fileId}" range [${bounds.min}, ${bounds.max}]`
          );
        }
        if (endLine < bounds.min || endLine > bounds.max) {
          addError(
            `${sp}.endLine`,
            `line ${endLine} is outside file "${step.fileId}" range [${bounds.min}, ${bounds.max}]`
          );
        }
      }
    }
  }

  if (!Array.isArray(step.callStack)) {
    addError(`${sp}.callStack`, 'must be an array');
  } else {
    step.callStack.forEach((frame, fIdx) => {
      const fp = `${sp}.callStack[${fIdx}]`;
      if (!isRecord(frame)) {
        addError(fp, 'must be an object');
        return;
      }
      if (!isNonEmptyString(frame.fn)) addError(`${fp}.fn`, 'must be a non-empty string');
      if (!isNonEmptyString(frame.fileId)) {
        addError(`${fp}.fileId`, 'must be a non-empty string');
      } else if (!index.fileBounds.has(frame.fileId)) {
        addError(`${fp}.fileId`, `references unknown fileId "${frame.fileId}"`);
      }
      if (!isNonEmptyString(frame.fileName)) {
        addError(`${fp}.fileName`, 'must be a non-empty string');
      }
      if (!isPosInt(frame.line)) {
        addError(`${fp}.line`, 'must be a positive integer');
      } else if (isNonEmptyString(frame.fileId) && index.fileBounds.has(frame.fileId)) {
        const bounds = index.fileBounds.get(frame.fileId)!;
        if (bounds.count > 0 && (frame.line < bounds.min || frame.line > bounds.max)) {
          addError(
            `${fp}.line`,
            `line ${frame.line} is outside file "${frame.fileId}" range [${bounds.min}, ${bounds.max}]`
          );
        }
      }
    });
  }

  if (!Array.isArray(step.watches)) {
    addError(`${sp}.watches`, 'must be an array');
  } else {
    step.watches.forEach((watch, wIdx) => {
      const wp = `${sp}.watches[${wIdx}]`;
      if (!isRecord(watch)) {
        addError(wp, 'must be an object');
        return;
      }
      if (!isNonEmptyString(watch.name)) {
        addError(`${wp}.name`, 'must be a non-empty string');
      }
      if (typeof watch.value !== 'string') addError(`${wp}.value`, 'must be a string');
      if (
        watch.scope !== undefined &&
        (typeof watch.scope !== 'string' || !VALID_WATCH_SCOPES.has(watch.scope))
      ) {
        addError(`${wp}.scope`, `invalid watch scope ${JSON.stringify(watch.scope)}`);
      }
    });
  }

  if (step.inlineAnnotations !== undefined) {
    if (!Array.isArray(step.inlineAnnotations)) {
      addError(`${sp}.inlineAnnotations`, 'must be an array');
    } else {
      const stepBounds =
        isNonEmptyString(step.fileId) ? index.fileBounds.get(step.fileId) : undefined;
      step.inlineAnnotations.forEach((ann, aIdx) => {
        const ap = `${sp}.inlineAnnotations[${aIdx}]`;
        if (!isRecord(ann)) {
          addError(ap, 'must be an object');
          return;
        }
        if (!isPosInt(ann.line)) {
          addError(`${ap}.line`, 'must be a positive integer');
        } else if (
          stepBounds &&
          stepBounds.count > 0 &&
          (ann.line < stepBounds.min || ann.line > stepBounds.max)
        ) {
          addError(
            `${ap}.line`,
            `line ${ann.line} is outside file "${step.fileId}" range [${stepBounds.min}, ${stepBounds.max}]`
          );
        }
        if (!isNonEmptyString(ann.label)) {
          addError(`${ap}.label`, 'must be a non-empty string');
        }
        if (
          ann.tone !== undefined &&
          (typeof ann.tone !== 'string' || !VALID_ANNOTATION_TONES.has(ann.tone))
        ) {
          addError(`${ap}.tone`, `invalid annotation tone ${JSON.stringify(ann.tone)}`);
        }
      });
    }
  }

  if (step.branches !== undefined) {
    if (!Array.isArray(step.branches)) {
      addError(`${sp}.branches`, 'must be an array');
    } else {
      step.branches.forEach((branch, bIdx) => {
        const bp = `${sp}.branches[${bIdx}]`;
        if (!isRecord(branch)) {
          addError(bp, 'must be an object');
          return;
        }
        requireNonEmptyStrings(branch, bp, ['id', 'label', 'condition'], addError);
        if (!isNonEmptyString(branch.targetTraceId)) {
          addError(`${bp}.targetTraceId`, 'must be a non-empty string');
        } else if (!index.traceIds.has(branch.targetTraceId)) {
          addError(
            `${bp}.targetTraceId`,
            `references unknown traceId "${branch.targetTraceId}"`
          );
        } else if (branch.targetStepId !== undefined) {
          if (!isNonEmptyString(branch.targetStepId)) {
            addError(`${bp}.targetStepId`, 'must be a non-empty string if provided');
          } else if (!index.traceStepIds.get(branch.targetTraceId)?.has(branch.targetStepId)) {
            addError(
              `${bp}.targetStepId`,
              `step "${branch.targetStepId}" not found in trace "${branch.targetTraceId}"`
            );
          }
        }
        if (
          branch.tone !== undefined &&
          (typeof branch.tone !== 'string' || !VALID_BRANCH_TONES.has(branch.tone))
        ) {
          addError(`${bp}.tone`, `invalid branch tone ${JSON.stringify(branch.tone)}`);
        }
      });
    }
  }

  if (step.checkPrompt !== undefined) {
    const cpPath = `${sp}.checkPrompt`;
    if (!isRecord(step.checkPrompt)) {
      addError(cpPath, 'must be an object');
    } else {
      requireNonEmptyStrings(step.checkPrompt, cpPath, ['question', 'expectedAnswer'], addError);
      checkOptionalString(step.checkPrompt, cpPath, 'hint', addError);
      if (
        step.checkPrompt.kind !== undefined &&
        (typeof step.checkPrompt.kind !== 'string' || !VALID_CHECK_KINDS.has(step.checkPrompt.kind))
      ) {
        addError(
          `${cpPath}.kind`,
          `invalid kind ${JSON.stringify(step.checkPrompt.kind)} (expected free-text|mcq|code-pinpoint)`
        );
      }
      if (step.checkPrompt.options !== undefined) {
        validateMcqOptions(step.checkPrompt.options, `${cpPath}.options`, addError);
      } else if (step.checkPrompt.kind === 'mcq') {
        addError(`${cpPath}.options`, 'must be provided when kind is "mcq"');
      }
      const fallbackFileId = isNonEmptyString(step.fileId) ? step.fileId : undefined;
      if (step.checkPrompt.pinpoint !== undefined) {
        validatePinpointTarget(
          step.checkPrompt.pinpoint,
          `${cpPath}.pinpoint`,
          addError,
          index,
          fallbackFileId
        );
      } else if (step.checkPrompt.kind === 'code-pinpoint') {
        addError(`${cpPath}.pinpoint`, 'must be provided when kind is "code-pinpoint"');
      }
    }
  }

  checkOptionalRecheckFields(step, sp, addError);

  if (step.linkedConceptIds !== undefined) {
    if (!isStringArray(step.linkedConceptIds)) {
      addError(`${sp}.linkedConceptIds`, 'must be an array of strings');
    } else {
      for (const cid of step.linkedConceptIds) {
        if (!index.conceptIds.has(cid)) {
          addWarning(`${sp}.linkedConceptIds`, `references unknown conceptId "${cid}"`);
        }
      }
    }
  }
  if (step.linkedQaIds !== undefined) {
    if (!isStringArray(step.linkedQaIds)) {
      addError(`${sp}.linkedQaIds`, 'must be an array of strings');
    } else {
      for (const qid of step.linkedQaIds) {
        if (!index.qaIds.has(qid)) {
          addWarning(`${sp}.linkedQaIds`, `references unknown qaId "${qid}"`);
        }
      }
    }
  }
}

function validatePresentation(
  presentation: unknown,
  index: DocumentIdIndex,
  addError: IssueRecorder,
  addWarning: IssueRecorder
): void {
  if (!Array.isArray(presentation)) {
    addError('presentation', 'must be an array');
    return;
  }
  const seenSlideIds = new Set<string>();
  presentation.forEach((slide, idx) => {
    const sp = `presentation[${idx}]`;
    if (!isRecord(slide)) {
      addError(sp, 'must be an object');
      return;
    }
    if (!isNonEmptyString(slide.id)) addError(`${sp}.id`, 'must be a non-empty string');
    else if (seenSlideIds.has(slide.id)) addError(`${sp}.id`, `duplicate slide id "${slide.id}"`);
    else seenSlideIds.add(slide.id);

    if (typeof slide.kind !== 'string' || !VALID_SLIDE_KINDS.has(slide.kind)) {
      addError(`${sp}.kind`, `invalid slide kind ${JSON.stringify(slide.kind)}`);
    }
    if (!isNonEmptyString(slide.title)) addError(`${sp}.title`, 'must be a non-empty string');
    checkOptionalString(slide, sp, 'subtitle', addError);
    checkOptionalString(slide, sp, 'presenterNotes', addError);
    if (slide.enabled !== undefined && typeof slide.enabled !== 'boolean') {
      addError(`${sp}.enabled`, 'must be a boolean if provided');
    }
    if (slide.traceId !== undefined) {
      if (!isNonEmptyString(slide.traceId)) {
        addError(`${sp}.traceId`, 'must be a non-empty string if provided');
      } else if (!index.traceIds.has(slide.traceId)) {
        addWarning(`${sp}.traceId`, `references unknown traceId "${slide.traceId}"`);
      }
    }
    if (slide.refId === undefined) return;
    if (!isNonEmptyString(slide.refId)) {
      addError(`${sp}.refId`, 'must be a non-empty string if provided');
      return;
    }
    if (typeof slide.kind !== 'string') return;
    const refId = slide.refId;
    switch (slide.kind) {
      case 'concept':
        if (!index.conceptIds.has(refId)) addWarning(`${sp}.refId`, `references unknown conceptId "${refId}"`);
        break;
      case 'trace-step':
        if (isNonEmptyString(slide.traceId) && index.traceIds.has(slide.traceId)) {
          if (!index.traceStepIds.get(slide.traceId)?.has(refId)) {
            addWarning(`${sp}.refId`, `step "${refId}" not found in trace "${slide.traceId}"`);
          }
        } else if (!index.allStepIds.has(refId)) {
          addWarning(`${sp}.refId`, `references unknown trace step "${refId}"`);
        }
        break;
      case 'qa':
        if (!index.qaIds.has(refId)) addWarning(`${sp}.refId`, `references unknown qaId "${refId}"`);
        break;
      case 'decisions':
        if (!index.decisionIds.has(refId)) addWarning(`${sp}.refId`, `references unknown decisionId "${refId}"`);
        break;
      case 'verification':
        if (!index.verificationCaseIds.has(refId)) {
          addWarning(`${sp}.refId`, `references unknown verification case "${refId}"`);
        }
        break;
      case 'overview':
      case 'change-map':
      case 'flow-graph': {
        const knownAny =
          index.fileBounds.has(refId) ||
          index.conceptIds.has(refId) ||
          index.traceIds.has(refId) ||
          index.allStepIds.has(refId) ||
          index.qaIds.has(refId) ||
          index.decisionIds.has(refId) ||
          index.verificationCaseIds.has(refId) ||
          index.boundaryIds.has(refId);
        if (!knownAny) addWarning(`${sp}.refId`, `references unknown id "${refId}"`);
        break;
      }
    }
  });
}

/**
 * Validates a decoded `.clarity.json` payload against the ClarityDocument v1.0 schema,
 * including cross-references, line bounds, and safe image URLs.
 */
export function validateClarityDocument(raw: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const pedagogicalHints: string[] = [];

  const addError: IssueRecorder = (path, message) => {
    issues.push({ level: 'error', path, message });
    errors.push(path ? `${path}: ${message}` : message);
  };

  const addWarning: IssueRecorder = (path, message) => {
    issues.push({ level: 'warning', path, message });
    warnings.push(path ? `${path}: ${message}` : message);
  };

  const addPedagogicalHint: IssueRecorder = (path, message) => {
    pedagogicalHints.push(path ? `${path}: ${message}` : message);
  };

  if (!isRecord(raw)) {
    addError('', 'Root document must be a JSON object.');
    return { valid: false, errors, warnings, pedagogicalHints, issues };
  }

  if (raw.schemaVersion !== '1.0') {
    addError('schemaVersion', `expected "1.0", got ${JSON.stringify(raw.schemaVersion)}`);
  }
  requireNonEmptyStrings(
    raw,
    '',
    ['id', 'title', 'summary', 'createdAt', 'updatedAt', 'author'],
    addError
  );

  // VCS metadata
  if (!isRecord(raw.vcs)) {
    addError('vcs', 'must be an object');
  } else {
    if (typeof raw.vcs.type !== 'string' || !VALID_VCS_TYPES.has(raw.vcs.type)) {
      addError('vcs.type', `expected perforce|git|diff, got ${JSON.stringify(raw.vcs.type)}`);
    }
    if (!isNonEmptyString(raw.vcs.changelistId)) {
      addError('vcs.changelistId', 'must be a non-empty string');
    }
    if (!isRecord(raw.vcs.stats)) {
      addError('vcs.stats', 'must be an object');
    } else {
      for (const statKey of ['filesChanged', 'additions', 'deletions'] as const) {
        if (!isNonNegInt(raw.vcs.stats[statKey])) {
          addError(`vcs.stats.${statKey}`, 'must be a non-negative integer');
        }
      }
    }
  }

  // Files
  const fileBounds = new Map<string, FileBounds>();
  const filePaths = new Set<string>();
  const fileBasenames = new Set<string>();
  let totalLines = 0;
  let computedAdditions = 0;
  let computedDeletions = 0;

  if (!Array.isArray(raw.files)) {
    addError('files', 'must be an array');
  } else {
    raw.files.forEach((file, idx) => {
      const fp = `files[${idx}]`;
      if (!isRecord(file)) {
        addError(fp, 'must be an object');
        return;
      }
      if (!isNonEmptyString(file.id)) {
        addError(`${fp}.id`, 'must be a non-empty string');
      } else if (fileBounds.has(file.id)) {
        addError(`${fp}.id`, `duplicate file id "${file.id}"`);
      }
      if (!isNonEmptyString(file.path)) {
        addError(`${fp}.path`, 'must be a non-empty string');
      } else {
        filePaths.add(file.path);
        const base = file.path.split('/').pop();
        if (base) fileBasenames.add(base);
      }
      if (!isNonEmptyString(file.language)) {
        addError(`${fp}.language`, 'must be a non-empty string');
      }
      if (typeof file.status !== 'string' || !VALID_FILE_STATUSES.has(file.status)) {
        addError(`${fp}.status`, `invalid file status ${JSON.stringify(file.status)}`);
      }
      if (
        file.category !== undefined &&
        (typeof file.category !== 'string' || !VALID_FILE_CATEGORIES.has(file.category))
      ) {
        addError(`${fp}.category`, `invalid file category ${JSON.stringify(file.category)}`);
      }
      if (!isNonNegInt(file.additions)) {
        addError(`${fp}.additions`, 'must be a non-negative integer');
      } else {
        computedAdditions += file.additions;
      }
      if (!isNonNegInt(file.deletions)) {
        addError(`${fp}.deletions`, 'must be a non-negative integer');
      } else {
        computedDeletions += file.deletions;
      }

      let minLine = Number.POSITIVE_INFINITY;
      let maxLine = 0;
      let lineCount = 0;

      if (!Array.isArray(file.lines)) {
        addError(`${fp}.lines`, 'must be an array');
      } else {
        lineCount = file.lines.length;
        totalLines += lineCount;
        file.lines.forEach((line, lIdx) => {
          const lp = `${fp}.lines[${lIdx}]`;
          if (!isRecord(line)) {
            addError(lp, 'must be an object');
            return;
          }
          if (!isPosInt(line.lineNumber)) {
            addError(`${lp}.lineNumber`, 'must be a positive integer');
          } else {
            if (line.lineNumber < minLine) minLine = line.lineNumber;
            if (line.lineNumber > maxLine) maxLine = line.lineNumber;
          }
          if (line.oldLineNumber !== undefined && !isPosInt(line.oldLineNumber)) {
            addError(`${lp}.oldLineNumber`, 'must be a positive integer if provided');
          }
          if (typeof line.text !== 'string') {
            addError(`${lp}.text`, 'must be a string');
          }
          if (typeof line.change !== 'string' || !VALID_LINE_CHANGES.has(line.change)) {
            addError(
              `${lp}.change`,
              `expected context|added|removed, got ${JSON.stringify(line.change)}`
            );
          }
        });
      }

      if (isNonEmptyString(file.id) && !fileBounds.has(file.id)) {
        fileBounds.set(file.id, {
          min: Number.isFinite(minLine) ? minLine : 1,
          max: maxLine,
          count: lineCount,
        });
      }
    });
  }

  // Warn if vcs.stats drifted from files array
  if (isRecord(raw.vcs) && isRecord(raw.vcs.stats) && Array.isArray(raw.files)) {
    if (
      raw.vcs.stats.filesChanged !== raw.files.length ||
      raw.vcs.stats.additions !== computedAdditions ||
      raw.vcs.stats.deletions !== computedDeletions
    ) {
      addWarning(
        'vcs.stats',
        `(${raw.vcs.stats.filesChanged} files, +${raw.vcs.stats.additions}/-${raw.vcs.stats.deletions}) differs from files[] totals (${raw.files.length} files, +${computedAdditions}/-${computedDeletions})`
      );
    }
  }

  const { index, revisionIds } = collectDocumentIds(raw, fileBounds);

  // Concept proposals
  let pendingProposals = 0;
  if (!Array.isArray(raw.conceptProposals)) {
    addError('conceptProposals', 'must be an array');
  } else {
    const seenProposalIds = new Set<string>();
    raw.conceptProposals.forEach((prop, idx) => {
      const pp = `conceptProposals[${idx}]`;
      if (!isRecord(prop)) {
        addError(pp, 'must be an object');
        return;
      }
      if (!isNonEmptyString(prop.id)) {
        addError(`${pp}.id`, 'must be a non-empty string');
      } else if (seenProposalIds.has(prop.id)) {
        addError(`${pp}.id`, `duplicate proposal id "${prop.id}"`);
      } else {
        seenProposalIds.add(prop.id);
      }
      requireNonEmptyStrings(prop, pp, ['title', 'category', 'relevance'], addError);
      if (typeof prop.difficulty !== 'string' || !VALID_DIFFICULTIES.has(prop.difficulty)) {
        addError(
          `${pp}.difficulty`,
          `expected foundational|intermediate|deep-dive, got ${JSON.stringify(prop.difficulty)}`
        );
      }
      if (!isStringArray(prop.touchedSymbols)) {
        addError(`${pp}.touchedSymbols`, 'must be an array of strings');
      }
      if (typeof prop.status !== 'string' || !VALID_PROPOSAL_STATUSES.has(prop.status)) {
        addError(
          `${pp}.status`,
          `invalid concept proposal status ${JSON.stringify(prop.status)} (expected pending|approved|dismissed)`
        );
      } else if (prop.status === 'pending') {
        pendingProposals++;
      }
      checkOptionalOrigin(prop, pp, addError);
    });
  }

  // Concepts
  let hasActiveRecallCheck = false;
  if (!Array.isArray(raw.concepts)) {
    addError('concepts', 'must be an array');
  } else {
    const seenConceptIds = new Set<string>();
    raw.concepts.forEach((concept, idx) => {
      const cp = `concepts[${idx}]`;
      if (!isRecord(concept)) {
        addError(cp, 'must be an object');
        return;
      }
      if (!isNonEmptyString(concept.id)) {
        addError(`${cp}.id`, 'must be a non-empty string');
      } else if (seenConceptIds.has(concept.id)) {
        addError(`${cp}.id`, `duplicate concept id "${concept.id}"`);
      } else {
        seenConceptIds.add(concept.id);
      }
      requireNonEmptyStrings(concept, cp, ['title', 'category', 'tldr', 'whyItMattersHere'], addError);
      if (typeof concept.difficulty !== 'string' || !VALID_DIFFICULTIES.has(concept.difficulty)) {
        addError(
          `${cp}.difficulty`,
          `expected foundational|intermediate|deep-dive, got ${JSON.stringify(concept.difficulty)}`
        );
      }
      checkOptionalOrigin(concept, cp, addError);
      checkOptionalRecheckFields(concept, cp, addError);
      if (concept.prerequisites !== undefined) {
        if (!Array.isArray(concept.prerequisites)) {
          addError(`${cp}.prerequisites`, 'must be an array of non-empty strings');
        } else {
          concept.prerequisites.forEach((prereq, pIdx) => {
            if (!isNonEmptyString(prereq)) {
              addError(`${cp}.prerequisites[${pIdx}]`, 'must be a non-empty string');
            }
          });
        }
      }
      if (concept.estimatedMinutes !== undefined) {
        if (
          typeof concept.estimatedMinutes !== 'number' ||
          !Number.isFinite(concept.estimatedMinutes) ||
          concept.estimatedMinutes <= 0
        ) {
          addError(`${cp}.estimatedMinutes`, 'must be a positive number if provided');
        }
      }
      if (!isStringArray(concept.relatedFiles)) {
        addError(`${cp}.relatedFiles`, 'must be an array of strings');
      } else {
        for (const rf of concept.relatedFiles) {
          if (!fileBounds.has(rf) && !filePaths.has(rf) && !fileBasenames.has(rf)) {
            addWarning(
              `${cp}.relatedFiles`,
              `"${rf}" does not match any file id, path, or filename in files[]`
            );
          }
        }
      }
      if (concept.relatedTraceStepIds !== undefined) {
        if (!isStringArray(concept.relatedTraceStepIds)) {
          addError(`${cp}.relatedTraceStepIds`, 'must be an array of strings');
        } else {
          for (const stepId of concept.relatedTraceStepIds) {
            if (!index.allStepIds.has(stepId)) {
              addWarning(`${cp}.relatedTraceStepIds`, `references unknown stepId "${stepId}"`);
            }
          }
        }
      }
      if (!Array.isArray(concept.blocks)) {
        addError(`${cp}.blocks`, 'must be an array');
      } else {
        if (concept.blocks.length > 5) {
          addPedagogicalHint(
            `${cp}.blocks`,
            `has ${concept.blocks.length} blocks (> 5); consider chunking or splitting into 2 focused concepts to stay within working-memory limits`
          );
        }
        let hasVisualMechanism = false;
        let hasCodeExample = false;
        let nonCheckBlockCount = 0;
        concept.blocks.forEach((block, bIdx) => {
          if (isRecord(block)) {
            if (
              block.type === 'interactive-flow' ||
              block.type === 'mermaid' ||
              block.type === 'comparison'
            ) {
              hasVisualMechanism = true;
            }
            if (block.type === 'code-example') {
              hasCodeExample = true;
              const hasAnchor = block.anchor !== undefined;
              const hasHighlights =
                Array.isArray(block.highlightLines) && block.highlightLines.length > 0;
              const hasCallouts =
                Array.isArray(block.callouts) && block.callouts.length > 0;
              if (!hasAnchor && !hasHighlights && !hasCallouts) {
                addPedagogicalHint(
                  `${cp}.blocks[${bIdx}]`,
                  'code-example has no anchor, highlightLines, or callouts; consider annotating key lines or anchoring to the diff'
                );
              }
            }
            if (!(block.type === 'callout' && block.variant === 'check')) {
              nonCheckBlockCount++;
            }
            if (
              (block.type === 'callout' && block.variant === 'check') ||
              (block.type === 'code-example' && block.pinpointCheck !== undefined)
            ) {
              hasActiveRecallCheck = true;
            }
          }
          validateLearningBlock(
            block,
            `${cp}.blocks[${bIdx}]`,
            addError,
            addWarning,
            index,
            addPedagogicalHint
          );
        });
        if (concept.blocks.length >= 2) {
          if (
            !hasVisualMechanism &&
            (concept.blocks.length >= 3 || nonCheckBlockCount >= 2 || !hasCodeExample)
          ) {
            addPedagogicalHint(
              `${cp}.blocks`,
              'has no visual lifecycle/flow or comparison block (interactive-flow, mermaid, or comparison); consider adding one to illustrate the mechanism and state transitions'
            );
          }
          const hasRelatedTraceSteps =
            Array.isArray(concept.relatedTraceStepIds) && concept.relatedTraceStepIds.length > 0;
          if (!hasCodeExample && !hasRelatedTraceSteps) {
            addPedagogicalHint(
              `${cp}.blocks`,
              'has no concrete code grounding (no code-example block and no relatedTraceStepIds); consider adding a line-annotated code-example or linking relatedTraceStepIds'
            );
          }
        }
      }
    });
  }

  // Traces
  let totalSteps = 0;
  if (!Array.isArray(raw.traces)) {
    addError('traces', 'must be an array');
  } else {
    const seenTraceIds = new Set<string>();
    raw.traces.forEach((trace, tIdx) => {
      const tp = `traces[${tIdx}]`;
      if (!isRecord(trace)) {
        addError(tp, 'must be an object');
        return;
      }
      if (!isNonEmptyString(trace.id)) {
        addError(`${tp}.id`, 'must be a non-empty string');
      } else if (seenTraceIds.has(trace.id)) {
        addError(`${tp}.id`, `duplicate trace id "${trace.id}"`);
      } else {
        seenTraceIds.add(trace.id);
      }
      checkOptionalOrigin(trace, tp, addError);
      requireNonEmptyStrings(trace, tp, ['title', 'badge', 'description'], addError);
      if (!Array.isArray(trace.steps)) {
        addError(`${tp}.steps`, 'must be an array');
        return;
      }

      const seenStepIdsInTrace = new Set<string>();
      totalSteps += trace.steps.length;
      let traceCheckPromptCount = 0;
      trace.steps.forEach((step, sIdx) => {
        if (isRecord(step) && step.checkPrompt !== undefined) {
          hasActiveRecallCheck = true;
          traceCheckPromptCount++;
        }
        validateTraceStep(
          step,
          `${tp}.steps[${sIdx}]`,
          trace.id,
          seenStepIdsInTrace,
          index,
          addError,
          addWarning
        );
      });
      if (trace.steps.length >= 3 && traceCheckPromptCount === 0) {
        addPedagogicalHint(
          `${tp}.steps`,
          `has ${trace.steps.length} steps with no checkPrompt; consider adding an active-recall checkPrompt on 1-2 pivotal steps`
        );
      }
    });
  }

  // Q&A
  if (!Array.isArray(raw.qa)) {
    addError('qa', 'must be an array');
  } else {
    const seenQaIds = new Set<string>();
    raw.qa.forEach((item, idx) => {
      const qp = `qa[${idx}]`;
      if (!isRecord(item)) {
        addError(qp, 'must be an object');
        return;
      }
      if (!isNonEmptyString(item.id)) {
        addError(`${qp}.id`, 'must be a non-empty string');
      } else if (seenQaIds.has(item.id)) {
        addError(`${qp}.id`, `duplicate qa id "${item.id}"`);
      } else {
        seenQaIds.add(item.id);
      }
      requireNonEmptyStrings(item, qp, ['question', 'askedBy', 'createdAt'], addError);
      if (typeof item.role !== 'string' || !VALID_QA_ROLES.has(item.role)) {
        addError(`${qp}.role`, `expected author|reviewer|local, got ${JSON.stringify(item.role)}`);
      }
      if (typeof item.status !== 'string' || !VALID_QA_STATUSES.has(item.status)) {
        addError(
          `${qp}.status`,
          `expected answered|unanswered, got ${JSON.stringify(item.status)}`
        );
      }
      if (!isStringArray(item.tags)) {
        addError(`${qp}.tags`, 'must be an array of strings');
      }
      if (item.anchor !== undefined) {
        validateAnchor(item.anchor, `${qp}.anchor`, index, addError, addWarning);
      }
      if (item.answerBlocks !== undefined) {
        if (!Array.isArray(item.answerBlocks)) {
          addError(`${qp}.answerBlocks`, 'must be an array');
        } else {
          item.answerBlocks.forEach((block, bIdx) => {
            if (
              isRecord(block) &&
              ((block.type === 'callout' && block.variant === 'check') ||
                (block.type === 'code-example' && block.pinpointCheck !== undefined))
            ) {
              hasActiveRecallCheck = true;
            }
            validateLearningBlock(
              block,
              `${qp}.answerBlocks[${bIdx}]`,
              addError,
              addWarning,
              index,
              addPedagogicalHint
            );
          });
        }
      }
      if (
        item.resolvedInRevisionId !== undefined &&
        isNonEmptyString(item.resolvedInRevisionId) &&
        revisionIds.size > 0 &&
        !revisionIds.has(item.resolvedInRevisionId)
      ) {
        addWarning(
          `${qp}.resolvedInRevisionId`,
          `references unknown revision "${item.resolvedInRevisionId}"`
        );
      }
    });
  }

  if (Array.isArray(raw.concepts) && raw.concepts.length > 0 && !hasActiveRecallCheck) {
    addPedagogicalHint(
      'concepts',
      `none of the ${raw.concepts.length} concept(s) include an active-recall check (callout[variant="check"], code-example.pinpointCheck, or trace checkPrompt); consider adding at least one`
    );
  }

  const optionalSections = validateOptionalSections(
    raw,
    index,
    addError,
    addWarning,
    addPedagogicalHint
  );
  if (raw.presentation !== undefined) {
    optionalSections.push('presentation');
    validatePresentation(raw.presentation, index, addError, addWarning);
  }

  const doc = raw as Partial<ClarityDocument>;
  const readability = analyzeDocumentReadability(doc as ClarityDocument);
  for (const hint of readability.hints) {
    addPedagogicalHint('readability', hint);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    pedagogicalHints,
    issues,
    summary: {
      title: typeof doc.title === 'string' ? doc.title : '(untitled)',
      changelistId: doc.vcs?.changelistId ?? '(unknown)',
      vcsType: doc.vcs?.type ?? '(unknown)',
      files: Array.isArray(doc.files) ? doc.files.length : 0,
      lines: totalLines,
      proposals: Array.isArray(doc.conceptProposals) ? doc.conceptProposals.length : 0,
      pendingProposals,
      concepts: Array.isArray(doc.concepts) ? doc.concepts.length : 0,
      traces: Array.isArray(doc.traces) ? doc.traces.length : 0,
      steps: totalSteps,
      qa: Array.isArray(doc.qa) ? doc.qa.length : 0,
      revisions: Array.isArray(doc.revisions) ? doc.revisions.length : 0,
      optionalSections,
      readability,
    },
  };
}

const VALID_REVIEW_VERDICTS = new Set(['approve', 'comment', 'needs-changes']);
const VALID_FLAGGED_ASSUMPTION_STATUSES = new Set(['verified', 'unverified', 'flagged']);

/**
 * Validates a `ReviewFeedbackPatch.recallResults` array.
 */
export function validateRecallResults(
  recallResults: unknown,
  basePath: string,
  addError: IssueRecorder
): void {
  if (!Array.isArray(recallResults)) {
    addError(basePath, 'must be an array');
    return;
  }
  const seenIds = new Set<string>();
  recallResults.forEach((entry, idx) => {
    const ep = `${basePath}[${idx}]`;
    if (!isRecord(entry)) {
      addError(ep, 'must be an object');
      return;
    }
    if (!isNonEmptyString(entry.id)) {
      addError(`${ep}.id`, 'must be a non-empty string');
    } else if (seenIds.has(entry.id)) {
      addError(`${ep}.id`, `duplicate recall result id "${entry.id}"`);
    } else {
      seenIds.add(entry.id);
    }
    if (typeof entry.selfGrade !== 'string' || !VALID_RECALL_GRADES.has(entry.selfGrade)) {
      addError(
        `${ep}.selfGrade`,
        `invalid selfGrade ${JSON.stringify(entry.selfGrade)} (expected got-it|review)`
      );
    }
    checkOptionalString(entry, ep, 'label', addError);
    checkOptionalString(entry, ep, 'prediction', addError);
    checkOptionalString(entry, ep, 'updatedAt', addError);
    checkOptionalString(entry, ep, 'selectedOptionId', addError);
    if (entry.selectedLine !== undefined && !isPosInt(entry.selectedLine)) {
      addError(`${ep}.selectedLine`, 'must be a positive integer if provided');
    }
    if (entry.attemptCount !== undefined && !isNonNegInt(entry.attemptCount)) {
      addError(`${ep}.attemptCount`, 'must be a non-negative integer if provided');
    }
  });
}

/**
 * Validates a `ReviewFeedbackPatch` payload (including optional `recallResults`).
 */
export function validateReviewFeedbackPatch(raw: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  const addError: IssueRecorder = (path, message) => {
    issues.push({ level: 'error', path, message });
    errors.push(path ? `${path}: ${message}` : message);
  };

  if (!isRecord(raw)) {
    addError('', 'ReviewFeedbackPatch must be a JSON object.');
    return { valid: false, errors, warnings, issues };
  }

  if (raw.schemaVersion !== '1.0') {
    addError('schemaVersion', `expected "1.0", got ${JSON.stringify(raw.schemaVersion)}`);
  }
  if (raw.kind !== 'review-feedback') {
    addError('kind', `expected "review-feedback", got ${JSON.stringify(raw.kind)}`);
  }
  requireNonEmptyStrings(raw, '', ['documentId', 'changelistId', 'reviewer', 'createdAt'], addError);
  if (typeof raw.verdict !== 'string' || !VALID_REVIEW_VERDICTS.has(raw.verdict)) {
    addError(
      'verdict',
      `expected approve|comment|needs-changes, got ${JSON.stringify(raw.verdict)}`
    );
  }
  if (typeof raw.reviewerNotes !== 'string') {
    addError('reviewerNotes', 'must be a string');
  }
  if (!isStringArray(raw.checkedFileIds)) {
    addError('checkedFileIds', 'must be an array of strings');
  }
  if (raw.needsFollowUpFileIds !== undefined && !isStringArray(raw.needsFollowUpFileIds)) {
    addError('needsFollowUpFileIds', 'must be an array of strings');
  }
  if (!isStringArray(raw.checkedConceptIds)) {
    addError('checkedConceptIds', 'must be an array of strings');
  }
  if (!Array.isArray(raw.qa)) {
    addError('qa', 'must be an array');
  } else {
    const seenQaIds = new Set<string>();
    raw.qa.forEach((item, idx) => {
      const qp = `qa[${idx}]`;
      if (!isRecord(item)) {
        addError(qp, 'must be an object');
        return;
      }
      if (!isNonEmptyString(item.id)) {
        addError(`${qp}.id`, 'must be a non-empty string');
      } else if (seenQaIds.has(item.id)) {
        addError(`${qp}.id`, `duplicate qa id "${item.id}"`);
      } else {
        seenQaIds.add(item.id);
      }
      requireNonEmptyStrings(item, qp, ['question', 'askedBy', 'createdAt'], addError);
      if (typeof item.role !== 'string' || !VALID_QA_ROLES.has(item.role)) {
        addError(`${qp}.role`, `expected author|reviewer|local, got ${JSON.stringify(item.role)}`);
      }
      if (typeof item.status !== 'string' || !VALID_QA_STATUSES.has(item.status)) {
        addError(
          `${qp}.status`,
          `expected answered|unanswered, got ${JSON.stringify(item.status)}`
        );
      }
      if (!isStringArray(item.tags)) {
        addError(`${qp}.tags`, 'must be an array of strings');
      }
      checkOptionalString(item, qp, 'answer', addError);
    });
  }
  if (raw.flaggedAssumptions !== undefined) {
    if (!Array.isArray(raw.flaggedAssumptions)) {
      addError('flaggedAssumptions', 'must be an array');
    } else {
      raw.flaggedAssumptions.forEach((item, idx) => {
        const ip = `flaggedAssumptions[${idx}]`;
        if (!isRecord(item)) {
          addError(ip, 'must be an object');
          return;
        }
        if (!isNonEmptyString(item.id)) addError(`${ip}.id`, 'must be a non-empty string');
        if (
          typeof item.status !== 'string' ||
          !VALID_FLAGGED_ASSUMPTION_STATUSES.has(item.status)
        ) {
          addError(
            `${ip}.status`,
            `invalid status ${JSON.stringify(item.status)} (expected verified|unverified|flagged)`
          );
        }
        checkOptionalString(item, ip, 'note', addError);
      });
    }
  }
  if (raw.recallResults !== undefined) {
    validateRecallResults(raw.recallResults, 'recallResults', addError);
  }
  if (raw.verificationUpdates !== undefined) {
    if (!Array.isArray(raw.verificationUpdates)) {
      addError('verificationUpdates', 'must be an array');
    } else {
      raw.verificationUpdates.forEach((entry, idx) => {
        const vp = `verificationUpdates[${idx}]`;
        if (!isRecord(entry)) {
          addError(vp, 'must be an object');
          return;
        }
        if (!isNonEmptyString(entry.id)) {
          addError(`${vp}.id`, 'must be a non-empty string');
        }
        if (
          typeof entry.status !== 'string' ||
          !VALID_VERIFICATION_STATUSES.has(entry.status)
        ) {
          addError(
            `${vp}.status`,
            `invalid verification status ${JSON.stringify(entry.status)} (expected pass|fail|pending)`
          );
        }
        checkOptionalString(entry, vp, 'result', addError);
      });
    }
  }
  if (raw.addedVerificationCases !== undefined) {
    if (!Array.isArray(raw.addedVerificationCases)) {
      addError('addedVerificationCases', 'must be an array');
    } else {
      const seenCaseIds = new Set<string>();
      raw.addedVerificationCases.forEach((c, idx) => {
        const cp = `addedVerificationCases[${idx}]`;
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
        checkOptionalString(c, cp, 'commandOrSetup', addError);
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
  if (raw.verificationStatusUpdates !== undefined) {
    if (!isRecord(raw.verificationStatusUpdates)) {
      addError('verificationStatusUpdates', 'must be an object');
    } else {
      for (const [caseId, status] of Object.entries(raw.verificationStatusUpdates)) {
        if (!caseId.trim()) {
          addError('verificationStatusUpdates', 'contains an empty verification case id key');
          continue;
        }
        if (typeof status !== 'string' || !VALID_VERIFICATION_STATUSES.has(status)) {
          addError(
            `verificationStatusUpdates.${caseId}`,
            `invalid verification status ${JSON.stringify(status)} (expected pass|fail|pending)`
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    issues,
  };
}

/**
 * Parses (if given a JSON string) and validates a ClarityDocument payload.
 * Returns `{ doc, warnings, pedagogicalHints }` on success or `{ error, errors }` on failure.
 */
export function parseAndValidateClarityDocument(
  raw: unknown
):
  | { doc: ClarityDocument; warnings: string[]; pedagogicalHints: string[] }
  | { error: string; errors: string[] } {
  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw) as unknown;
    } catch (err) {
      const msg = `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`;
      return { error: msg, errors: [msg] };
    }
  }

  const result = validateClarityDocument(candidate);
  if (!result.valid) {
    const summaryError =
      result.errors.length === 1
        ? result.errors[0]
        : `Invalid Clarity document (${result.errors.length} errors): ${result.errors.slice(0, 3).join('; ')}`;
    return { error: summaryError, errors: result.errors };
  }

  return {
    doc: candidate as ClarityDocument,
    warnings: result.warnings,
    pedagogicalHints: result.pedagogicalHints ?? [],
  };
}
