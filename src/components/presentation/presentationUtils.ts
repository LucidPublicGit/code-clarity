import type { ClarityDocument, CodeFile, DebugTrace, PresentationSlide, TraceStep } from '@shared/schema';
import type {
  AutoDeckCoverage,
  PrefixOffsets,
  SlideJumpResolution,
  TraceContext,
} from './presentationTypes';

const INTERACTIVE_CONTROL_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'textarea',
  'select',
  'summary',
  '[role="button"]',
  '[role="tab"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="combobox"]',
].join(', ');

const STAGE_FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export const TRACE_VIRTUALIZE_THRESHOLD = 250;
export const TRACE_BASE_LINE_HEIGHT = 23;
export const TRACE_SUBROW_ESTIMATED_HEIGHT = 28;
export const TRACE_VIRTUAL_OVERSCAN = 35;
export const TRACE_LIST_PADDING_TOP = 12;

export const AUTO_DECK_PRIMARY_STEP_CAP = 6;
export const AUTO_DECK_EXTRA_TRACE_CAP = 2;

export interface OmittedTraceStep {
  traceId: string;
  traceTitle: string;
  stepId: string;
  stepIndex: number;
  stepTitle: string;
  fileId: string;
}

export function computeOmittedTraceSteps(
  doc: ClarityDocument,
  slides: PresentationSlide[]
): OmittedTraceStep[] {
  const includedTraceSlides = slides.filter(
    (s) => s.kind === 'trace-step' && s.enabled !== false && Boolean(s.refId)
  );

  const omitted: OmittedTraceStep[] = [];
  for (const trace of doc.traces) {
    trace.steps.forEach((step, stepIndex) => {
      const isIncluded = includedTraceSlides.some(
        (s) => s.refId === step.id && (!s.traceId || s.traceId === trace.id)
      );
      if (!isIncluded) {
        omitted.push({
          traceId: trace.id,
          traceTitle: trace.title,
          stepId: step.id,
          stepIndex,
          stepTitle: step.title,
          fileId: step.fileId,
        });
      }
    });
  }

  return omitted;
}

export function formatWalkthroughDuration(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function estimateDeckMinutes(slideCount: number): number {
  const safeCount = Number.isFinite(slideCount) ? Math.max(1, Math.floor(slideCount)) : 1;
  return Math.max(1, Math.round(safeCount * 1.25));
}

export function computeAutoDeckCoverage(doc: ClarityDocument): AutoDeckCoverage {
  const totalTraces = doc.traces.length;
  const totalSteps = doc.traces.reduce((acc, t) => acc + t.steps.length, 0);
  const primaryTrace = doc.traces[0];
  const primaryTotalSteps = primaryTrace?.steps.length ?? 0;
  const primaryIncludedSteps = Math.min(primaryTotalSteps, AUTO_DECK_PRIMARY_STEP_CAP);
  const omittedPrimarySteps = Math.max(0, primaryTotalSteps - primaryIncludedSteps);

  const extraTraces = doc.traces.slice(1);
  const includedExtraTraces = extraTraces.slice(0, AUTO_DECK_EXTRA_TRACE_CAP);
  const includedExtraSteps = includedExtraTraces.reduce(
    (sum, t) => sum + (t.steps.length > 0 ? 1 : 0),
    0
  );
  const omittedExtraTraces = Math.max(0, extraTraces.length - AUTO_DECK_EXTRA_TRACE_CAP);
  const totalExtraSteps = extraTraces.reduce((sum, t) => sum + t.steps.length, 0);
  const omittedExtraSteps = Math.max(0, totalExtraSteps - includedExtraSteps);

  const includedSteps = primaryIncludedSteps + includedExtraSteps;
  const isTruncated = omittedPrimarySteps > 0 || omittedExtraSteps > 0 || omittedExtraTraces > 0;

  let coverageNote: string | null = null;
  if (omittedPrimarySteps > 0) {
    coverageNote = `Auto-deck covers first ${AUTO_DECK_PRIMARY_STEP_CAP} steps (of ${primaryTotalSteps}) — open Slides to include remaining steps`;
  } else if (omittedExtraTraces > 0 || omittedExtraSteps > 0) {
    coverageNote = `Auto-deck covers ${includedSteps} of ${totalSteps} trace steps across ${Math.min(totalTraces, 1 + AUTO_DECK_EXTRA_TRACE_CAP)} of ${totalTraces} traces — open Slides to include remaining steps`;
  }

  return {
    totalTraces,
    totalSteps,
    includedSteps,
    primaryTotalSteps,
    primaryIncludedSteps,
    omittedPrimarySteps,
    omittedExtraSteps,
    omittedExtraTraces,
    isTruncated,
    coverageNote,
  };
}

export function isInteractiveControl(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  return Boolean(el.closest(INTERACTIVE_CONTROL_SELECTOR));
}

export function getStageFocusables(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(STAGE_FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  );
}

export function buildDefaultSlides(doc: ClarityDocument): PresentationSlide[] {
  const slides: PresentationSlide[] = [];

  // 1. Overview slide
  slides.push({
    id: 'auto-overview',
    kind: 'overview',
    title: doc.title,
    subtitle: `${doc.vcs.changelistId} · ${doc.author}`,
    presenterNotes: doc.summary,
    enabled: true,
  });

  // 2. Change Map slide
  if (doc.changeMap || doc.files.length > 0) {
    slides.push({
      id: 'auto-change-map',
      kind: 'change-map',
      title: 'Change Map & Blast Radius',
      subtitle: doc.changeMap
        ? `${doc.changeMap.blastRadius.toUpperCase()} blast radius · ${doc.changeMap.subsystems.join(', ')}`
        : `${doc.files.length} changed files`,
      presenterNotes:
        doc.changeMap?.summary ??
        `Walk through the ${doc.files.length} changed files and highlight core vs. wiring changes.`,
      enabled: true,
    });
  }

  // 3. Confirmed concepts
  for (const concept of doc.concepts) {
    slides.push({
      id: `auto-concept-${concept.id}`,
      kind: 'concept',
      title: concept.title,
      subtitle: `${concept.category} · ${concept.difficulty}`,
      refId: concept.id,
      presenterNotes: concept.whyItMattersHere || concept.tldr,
      enabled: true,
    });
  }

  const coverage = computeAutoDeckCoverage(doc);

  // 4. Interactive Execution Flow Graph (when traces exist, right before trace steps)
  if (doc.traces.length > 0) {
    const baseSubtitle = `${doc.traces.length} trace${doc.traces.length === 1 ? '' : 's'} · ${coverage.totalSteps} step${coverage.totalSteps === 1 ? '' : 's'}`;
    const baseNotes =
      'Orient reviewers on the end-to-end call tree and What-If branches before stepping into individual lines of code.';
    slides.push({
      id: 'auto-flow-graph',
      kind: 'flow-graph',
      title: 'Execution Flow & Call Tree',
      subtitle: coverage.coverageNote ? `${baseSubtitle} · ${coverage.coverageNote}` : baseSubtitle,
      traceId: doc.traces[0].id,
      presenterNotes: coverage.coverageNote ? `${baseNotes}\n\n${coverage.coverageNote}.` : baseNotes,
      enabled: true,
    });
  }

  // 5. Key trace steps (all steps from primary trace up to AUTO_DECK_PRIMARY_STEP_CAP, plus entry step of additional traces)
  const primaryTrace = doc.traces[0];
  if (primaryTrace) {
    const primarySteps = primaryTrace.steps.slice(0, AUTO_DECK_PRIMARY_STEP_CAP);
    primarySteps.forEach((step, idx) => {
      const isLastCappedPrimary =
        coverage.omittedPrimarySteps > 0 && idx === primarySteps.length - 1;
      const baseSubtitle = `${primaryTrace.title} · ${step.phase}`;
      const baseNotes = step.whyThisMatters || step.narrative;
      slides.push({
        id: `auto-trace-${primaryTrace.id}-${step.id}`,
        kind: 'trace-step',
        title: step.title,
        subtitle:
          isLastCappedPrimary && coverage.coverageNote
            ? `${baseSubtitle} · ${coverage.coverageNote}`
            : baseSubtitle,
        traceId: primaryTrace.id,
        refId: step.id,
        presenterNotes:
          isLastCappedPrimary && coverage.coverageNote
            ? `${baseNotes}\n\n${coverage.coverageNote}.`
            : baseNotes,
        enabled: true,
      });
    });
  }
  for (const extraTrace of doc.traces.slice(1, 1 + AUTO_DECK_EXTRA_TRACE_CAP)) {
    const entry = extraTrace.steps[0];
    if (entry) {
      const remainingInExtra = Math.max(0, extraTrace.steps.length - 1);
      const extraNote =
        remainingInExtra > 0
          ? `Entry step of ${extraTrace.steps.length} — open Slides to include remaining ${remainingInExtra} step${remainingInExtra === 1 ? '' : 's'}`
          : null;
      const baseSubtitle = `${extraTrace.badge} · ${entry.phase}`;
      const baseNotes = entry.whyThisMatters || entry.narrative;
      slides.push({
        id: `auto-trace-${extraTrace.id}-${entry.id}`,
        kind: 'trace-step',
        title: `${extraTrace.title}: ${entry.title}`,
        subtitle: extraNote ? `${baseSubtitle} · ${extraNote}` : baseSubtitle,
        traceId: extraTrace.id,
        refId: entry.id,
        presenterNotes: extraNote ? `${baseNotes}\n\n${extraNote}.` : baseNotes,
        enabled: true,
      });
    }
  }

  // 6. Design decisions
  if (doc.decisions && doc.decisions.length > 0) {
    slides.push({
      id: 'auto-decisions',
      kind: 'decisions',
      title: 'Design Decisions & Trade-offs',
      subtitle: `${doc.decisions.length} architectural decision${doc.decisions.length === 1 ? '' : 's'}`,
      presenterNotes: doc.decisions
        .map((d) => `${d.title}: ${d.chosenApproach}`)
        .join('\n'),
      enabled: true,
    });
  }

  // 7. Verification
  if (doc.verification) {
    const passed = doc.verification.cases.filter((c) => c.status === 'pass').length;
    slides.push({
      id: 'auto-verification',
      kind: 'verification',
      title: 'Verification & Proof',
      subtitle: `${passed}/${doc.verification.cases.length} checks passing`,
      presenterNotes: doc.verification.summary,
      enabled: true,
    });
  }

  // 8. Live Q&A
  slides.push({
    id: 'auto-qa',
    kind: 'qa',
    title: 'Questions & Discussion',
    subtitle: `${doc.qa.length} recorded question${doc.qa.length === 1 ? '' : 's'}`,
    presenterNotes:
      'Press Q at any time to capture a live reviewer question directly into the changelist Q&A.',
    enabled: true,
  });

  return slides;
}

export function resolveTraceAndStep(
  doc: ClarityDocument,
  slide: PresentationSlide
): TraceContext {
  let trace: DebugTrace | null = null;
  let step: TraceStep | null = null;

  if (slide.traceId) {
    trace = doc.traces.find((t) => t.id === slide.traceId) ?? null;
  }
  if (trace && slide.refId) {
    step = trace.steps.find((s) => s.id === slide.refId) ?? null;
  }
  if (!step && slide.refId) {
    for (const candidateTrace of doc.traces) {
      const found = candidateTrace.steps.find((s) => s.id === slide.refId);
      if (found) {
        trace = candidateTrace;
        step = found;
        break;
      }
    }
  }
  if (!trace) {
    trace = doc.traces[0] ?? null;
  }
  if (!step && trace) {
    step = trace.steps[0] ?? null;
  }

  const file: CodeFile | null =
    (step ? doc.files.find((f) => f.id === step.fileId) : null) ??
    doc.files[0] ??
    null;

  return { trace, step, file };
}

/**
 * Resolves a reference jump from a trace step (What-If branch or linked concept)
 * against the active slide deck without unreachable branches:
 * 1. Exact matching slide by (targetTraceId, targetStepId) when targetStepId is set.
 * 2. Fallback to any active trace-step slide belonging to targetTraceId.
 * 3. Only open Branch Peek when the target trace/step is absent from the active deck.
 */
export function resolveRefJump(
  activeSlides: PresentationSlide[],
  kind: PresentationSlide['kind'],
  refId: string,
  targetTraceId?: string
): SlideJumpResolution {
  const normalizedRefId = refId.trim() || undefined;

  if (kind === 'trace-step') {
    if (normalizedRefId) {
      const exact = activeSlides.find(
        (s) =>
          s.kind === 'trace-step' &&
          s.refId === normalizedRefId &&
          (!targetTraceId || !s.traceId || s.traceId === targetTraceId)
      );
      if (exact) {
        return { action: 'jump', slideId: exact.id };
      }
    }

    if (targetTraceId) {
      const byTrace = activeSlides.find(
        (s) => s.kind === 'trace-step' && s.traceId === targetTraceId
      );
      if (byTrace) {
        return { action: 'jump', slideId: byTrace.id };
      }
      return { action: 'peek', traceId: targetTraceId, stepId: normalizedRefId };
    }

    return { action: 'none' };
  }

  if (normalizedRefId) {
    const exact = activeSlides.find((s) => s.kind === kind && s.refId === normalizedRefId);
    if (exact) {
      return { action: 'jump', slideId: exact.id };
    }
  }

  return { action: 'none' };
}

export function estimateTraceRowHeight(hasSubRow: boolean): number {
  return hasSubRow
    ? TRACE_BASE_LINE_HEIGHT + TRACE_SUBROW_ESTIMATED_HEIGHT
    : TRACE_BASE_LINE_HEIGHT;
}

export function buildMeasuredPrefixOffsets(
  rowCount: number,
  measuredHeights: Map<number, number>,
  getEstimatedHeight: (idx: number) => number
): PrefixOffsets {
  const offsets = new Array<number>(rowCount + 1);
  offsets[0] = 0;
  let running = 0;
  for (let i = 0; i < rowCount; i++) {
    const measured = measuredHeights.get(i);
    const height = measured !== undefined && measured > 0 ? measured : getEstimatedHeight(i);
    running += height;
    offsets[i + 1] = running;
  }
  return { offsets, totalHeight: running };
}

/**
 * Binary searches prefix-sum offsets to find the first row whose bottom edge is > targetOffset.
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
