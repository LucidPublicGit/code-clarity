export type VcsType = 'perforce' | 'git' | 'diff';

export type ContentOrigin = 'authored' | 'ai' | 'auto-draft';

export interface VcsMetadata {
  type: VcsType;
  changelistId: string;
  repoName?: string;
  branchOrStream?: string;
  commitMessage?: string;
  stats: {
    filesChanged: number;
    additions: number;
    deletions: number;
  };
}

export type CodeLineChange = 'context' | 'added' | 'removed';

export interface CodeLine {
  lineNumber: number;
  oldLineNumber?: number;
  text: string;
  change: CodeLineChange;
}

export type FileCategory = 'core' | 'wiring' | 'test' | 'config';

export type FileReviewStatus = 'unreviewed' | 'reviewed' | 'needs-followup';

export interface CodeFile {
  id: string;
  path: string;
  language: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  category?: FileCategory;
  summary?: string;
  additions: number;
  deletions: number;
  lines: CodeLine[];
  hunkSymbols?: Array<{ lineNumber: number; symbol: string }>;
}

export interface ConceptProposal {
  id: string;
  title: string;
  category: string;
  difficulty: 'foundational' | 'intermediate' | 'deep-dive';
  relevance: string;
  touchedSymbols: string[];
  status: 'pending' | 'approved' | 'dismissed';
  origin?: ContentOrigin;
}

export interface CodeExampleCallout {
  line: number;
  text: string;
  tone?: 'info' | 'warning' | 'positive';
}

export interface McqOption {
  id: string;
  label: string;
  isCorrect: boolean;
  explanation?: string;
}

export interface PinpointTarget {
  fileId?: string;
  targetLines: number[];
  tolerance?: number;
}

export interface CodeExamplePinpointCheck {
  prompt: string;
  targetLines: number[];
  explanation: string;
  hint?: string;
}

export type LearningBlock =
  | {
      type: 'mental-model';
      title: string;
      analogy: string;
      explanation: string;
      keyInsight: string;
    }
  | {
      type: 'mermaid';
      title: string;
      caption?: string;
      chart: string;
    }
  | {
      type: 'interactive-flow';
      title: string;
      caption?: string;
      lanes: string[];
      stages: {
        id: string;
        label: string;
        laneIndex: number;
        summary: string;
        stateBadge?: string;
        transitionLabel?: string;
        highlight?: 'normal' | 'warning' | 'success';
      }[];
    }
  | {
      type: 'bar-chart';
      title: string;
      subtitle?: string;
      unit: string;
      baselineIndex?: number;
      targetValue?: number;
      targetLabel?: string;
      higherIsBetter?: boolean;
      showDelta?: boolean;
      items: {
        label: string;
        value: number;
        detail?: string;
        tone?: 'sky' | 'emerald' | 'amber' | 'rose' | 'violet';
        segments?: {
          label: string;
          value: number;
          tone?: 'sky' | 'emerald' | 'amber' | 'rose' | 'violet';
        }[];
      }[];
    }
  | {
      type: 'comparison';
      title: string;
      leftLabel: string;
      rightLabel: string;
      leftTone?: 'neutral' | 'danger' | 'positive' | 'accent';
      rightTone?: 'neutral' | 'danger' | 'positive' | 'accent';
      rows: {
        aspect: string;
        left: string;
        right: string;
      }[];
    }
  | {
      type: 'code-example';
      title: string;
      language: string;
      caption?: string;
      code: string;
      highlightLines?: number[];
      callouts?: CodeExampleCallout[];
      anchor?: CodeAnchor;
      pinpointCheck?: CodeExamplePinpointCheck;
    }
  | {
      type: 'callout';
      variant: 'tip' | 'warning' | 'pitfall' | 'check';
      title: string;
      body: string;
      answer?: string;
      anchor?: CodeAnchor;
      checkKind?: 'free-text' | 'mcq' | 'code-pinpoint';
      options?: McqOption[];
      pinpoint?: PinpointTarget;
      hint?: string;
    }
  | {
      type: 'image';
      title: string;
      src: string;
      alt: string;
      caption?: string;
    };

export interface ConceptBreakdown {
  id: string;
  title: string;
  category: string;
  difficulty: 'foundational' | 'intermediate' | 'deep-dive';
  tldr: string;
  whyItMattersHere: string;
  relatedFiles: string[];
  relatedTraceStepIds?: string[];
  prerequisites?: string[];
  estimatedMinutes?: number;
  blocks: LearningBlock[];
  needsRecheck?: boolean;
  recheckReason?: string;
  origin?: ContentOrigin;
}

export interface StackFrame {
  fn: string;
  fileId: string;
  fileName: string;
  line: number;
  module?: string;
}

export interface WatchVariable {
  name: string;
  value: string;
  previousValue?: string;
  type?: string;
  changed?: boolean;
  scope?: 'local' | 'member' | 'net' | 'global';
}

export interface InlineAnnotation {
  line: number;
  label: string;
  tone?: 'info' | 'mutated' | 'warning' | 'net';
}

export interface TraceBranch {
  id: string;
  label: string;
  condition: string;
  targetTraceId: string;
  targetStepId?: string;
  tone?: 'normal' | 'warning' | 'danger';
}

export interface TraceStepCheckPrompt {
  question: string;
  expectedAnswer: string;
  hint?: string;
  kind?: 'free-text' | 'mcq' | 'code-pinpoint';
  options?: McqOption[];
  pinpoint?: PinpointTarget;
}

export interface TraceStep {
  id: string;
  title: string;
  phase: string;
  fileId: string;
  startLine: number;
  endLine: number;
  narrative: string;
  whyThisMatters: string;
  callStack: StackFrame[];
  watches: WatchVariable[];
  inlineAnnotations?: InlineAnnotation[];
  branches?: TraceBranch[];
  checkPrompt?: TraceStepCheckPrompt;
  linkedConceptIds?: string[];
  linkedQaIds?: string[];
  needsRecheck?: boolean;
  recheckReason?: string;
}

export interface DebugTrace {
  id: string;
  title: string;
  badge: string;
  description: string;
  steps: TraceStep[];
  origin?: ContentOrigin;
}

export interface CodeAnchor {
  fileId?: string;
  filePath?: string;
  startLine?: number;
  endLine?: number;
  traceId?: string;
  stepId?: string;
  conceptId?: string;
  label: string;
  needsRecheck?: boolean;
  recheckReason?: string;
}

export interface QAItem {
  id: string;
  question: string;
  askedBy: string;
  role: 'author' | 'reviewer' | 'local';
  status: 'answered' | 'unanswered';
  pinned?: boolean;
  tags: string[];
  anchor?: CodeAnchor;
  answer?: string;
  answerBlocks?: LearningBlock[];
  resolvedInRevisionId?: string;
  createdAt: string;
}

export interface ChangeMapBoundary {
  id: string;
  from: string;
  to: string;
  protocol: string;
  riskNote: string;
  severity?: 'high' | 'medium' | 'low';
  fileIds: string[];
}

export interface ChangeMap {
  summary: string;
  blastRadius: 'low' | 'medium' | 'high';
  subsystems: string[];
  boundaries: ChangeMapBoundary[];
  origin?: ContentOrigin;
}

export interface AssumptionItem {
  id: string;
  statement: string;
  category: 'networking' | 'threading' | 'lifetime' | 'state' | 'security' | 'performance';
  severity: 'high' | 'medium' | 'low';
  ifViolated: string;
  guardOrMitigation: string;
  status: 'verified' | 'unverified' | 'flagged';
  anchor?: CodeAnchor;
  origin?: ContentOrigin;
}

export interface DecisionAlternative {
  name: string;
  summary: string;
  pros: string[];
  cons: string[];
  rejectedBecause: string;
}

export interface DesignDecision {
  id: string;
  title: string;
  context: string;
  chosenApproach: string;
  rationale: string;
  alternatives: DecisionAlternative[];
  origin?: ContentOrigin;
}

export interface VerificationCase {
  id: string;
  name: string;
  kind: 'automated' | 'manual' | 'benchmark' | 'visual';
  status: 'pass' | 'fail' | 'pending';
  commandOrSetup?: string;
  result: string;
  imageSrc?: string;
}

export interface VerificationReport {
  summary: string;
  environment?: string;
  cases: VerificationCase[];
  origin?: ContentOrigin;
}

export interface RevisionFileDelta {
  filePath: string;
  status: 'added' | 'modified' | 'deleted';
  additions: number;
  deletions: number;
  note?: string;
}

export interface GlossaryTerm {
  id?: string;
  term: string;
  aliases?: string[];
  definition: string;
  category?: string;
  conceptId?: string;
  anchor?: CodeAnchor;
  origin?: ContentOrigin;
}

export interface VerificationStatusUpdate {
  id: string;
  status: VerificationCase['status'];
  result?: string;
}

export interface RevisionRoundMetrics {
  filesChanged: number;
  additions: number;
  deletions: number;
  totalQa: number;
  openQa: number;
  answeredQa: number;
  highRiskOpen: number;
  flaggedAssumptions: number;
  unverifiedAssumptions: number;
  verifiedAssumptions: number;
  verificationPass: number;
  verificationFail: number;
  verificationPending: number;
  recheckSteps?: number;
  recheckConcepts?: number;
  recheckAnchors?: number;
}

export interface RevisionDelta {
  id: string;
  roundLabel: string;
  createdAt: string;
  summary: string;
  resolvedQaIds: string[];
  fileDeltas: RevisionFileDelta[];
  affectedConceptIds?: string[];
  metrics?: RevisionRoundMetrics;
  baselineMetrics?: RevisionRoundMetrics;
}

export interface PresentationSlide {
  id: string;
  kind:
    | 'overview'
    | 'change-map'
    | 'flow-graph'
    | 'concept'
    | 'trace-step'
    | 'decisions'
    | 'verification'
    | 'qa';
  title: string;
  subtitle?: string;
  refId?: string;
  traceId?: string;
  presenterNotes?: string;
  enabled?: boolean;
}

export interface ClarityDocument {
  schemaVersion: '1.0';
  id: string;
  title: string;
  summary: string;
  createdAt: string;
  updatedAt: string;
  author: string;
  vcs: VcsMetadata;
  files: CodeFile[];
  conceptProposals: ConceptProposal[];
  concepts: ConceptBreakdown[];
  traces: DebugTrace[];
  qa: QAItem[];
  changeMap?: ChangeMap;
  assumptions?: AssumptionItem[];
  decisions?: DesignDecision[];
  verification?: VerificationReport;
  revisions?: RevisionDelta[];
  presentation?: PresentationSlide[];
  glossary?: GlossaryTerm[];
}

export interface RecallResult {
  id: string;
  label?: string;
  selfGrade: 'got-it' | 'review';
  prediction?: string;
  updatedAt?: string;
  selectedOptionId?: string;
  selectedLine?: number;
  attemptCount?: number;
}

export interface ReviewFeedbackPatch {
  schemaVersion: '1.0';
  kind: 'review-feedback';
  documentId: string;
  changelistId: string;
  reviewer: string;
  createdAt: string;
  verdict: 'approve' | 'comment' | 'needs-changes';
  reviewerNotes: string;
  checkedFileIds: string[];
  needsFollowUpFileIds?: string[];
  checkedConceptIds: string[];
  qa: QAItem[];
  flaggedAssumptions?: Array<{
    id: string;
    status: AssumptionItem['status'];
    note?: string;
    guardOrMitigation?: string;
  }>;
  addedAssumptions?: AssumptionItem[];
  recallResults?: RecallResult[];
  verificationUpdates?: VerificationStatusUpdate[];
  addedVerificationCases?: VerificationCase[];
  verificationStatusUpdates?: Record<string, VerificationCase['status']>;
}

export type AIProviderKind =
  | 'demo'
  | 'truefoundry'
  | 'openai-compatible'
  | 'anthropic'
  | 'gemini'
  | 'cli-claude'
  | 'cli-codex'
  | 'cli-gemini';

export interface AISettings {
  provider: AIProviderKind;
  apiKey: string;
  baseUrl: string;
  model: string;
  useLocalBridge: boolean;
}
