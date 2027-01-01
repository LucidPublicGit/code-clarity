import type {
  ClarityDocument,
  CodeAnchor,
  CodeFile,
  DebugTrace,
  PresentationSlide,
  TraceStep,
} from '@shared/schema';

export interface PresentationModeProps {
  open: boolean;
  doc: ClarityDocument;
  isAuthorMode: boolean;
  onClose: () => void;
  onUpdateSlides: (slides: PresentationSlide[]) => void;
  onCaptureQuestion: (question: string, askedBy: string, anchor?: CodeAnchor) => void;
}

export interface BranchPeekState {
  traceId: string;
  stepId?: string;
}

export interface TraceContext {
  trace: DebugTrace | null;
  step: TraceStep | null;
  file: CodeFile | null;
}

export interface PrefixOffsets {
  offsets: number[];
  totalHeight: number;
}

export interface AutoDeckCoverage {
  totalTraces: number;
  totalSteps: number;
  includedSteps: number;
  primaryTotalSteps: number;
  primaryIncludedSteps: number;
  omittedPrimarySteps: number;
  omittedExtraSteps: number;
  omittedExtraTraces: number;
  isTruncated: boolean;
  coverageNote: string | null;
}

export type SlideJumpResolution =
  | { action: 'jump'; slideId: string }
  | { action: 'peek'; traceId: string; stepId?: string }
  | { action: 'none' };

export const SLIDE_KIND_META: Record<
  PresentationSlide['kind'],
  { label: string; dotClass: string }
> = {
  overview: { label: 'Overview', dotClass: 'bg-[var(--cc-accent)]' },
  'change-map': { label: 'Change Map', dotClass: 'bg-[var(--cc-text-secondary)]' },
  'flow-graph': { label: 'Flow Graph', dotClass: 'bg-[var(--cc-accent)]' },
  concept: { label: 'Concept', dotClass: 'bg-[var(--cc-accent)]' },
  'trace-step': { label: 'Live Code Trace', dotClass: 'bg-[var(--cc-signal)]' },
  decisions: { label: 'Design Decisions', dotClass: 'bg-[var(--cc-positive)]' },
  verification: { label: 'Verification', dotClass: 'bg-[var(--cc-positive)]' },
  qa: { label: 'Live Q&A', dotClass: 'bg-[var(--cc-signal)]' },
};
