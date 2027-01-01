import type { AssumptionItem, ClarityDocument, CodeAnchor, CodeFile } from '@shared/schema';
import type { ReviewExportFormat, ReviewVerdict } from '@/lib/reviewExporter';

export interface ReviewSessionState {
  checkedFileIds: string[];
  needsFollowUpFileIds?: string[];
  checkedConceptIds: string[];
  verdict: ReviewVerdict;
  exportFormat: ReviewExportFormat;
  reviewerNotes: string;
}

export type ReadinessTab = 'change-map' | 'assumptions' | 'decisions' | 'verification' | 'sign-off';

export type ReadinessShowToastFn = (
  message: string,
  tone?: 'info' | 'success' | 'error',
  options?: { action?: { label: string; onClick: () => void }; duration?: number }
) => void;

export interface ReviewReadinessViewProps {
  doc: ClarityDocument;
  isAuthorMode: boolean;
  auditingRisks: boolean;
  aiProviderLabel?: string;
  reviewSession: ReviewSessionState;
  subtabRequest?: { subtab: ReadinessTab; nonce: number } | null;
  onActiveSubtabChange?: (subtab: ReadinessTab) => void;
  onUpdateReviewSession: (updater: (prev: ReviewSessionState) => ReviewSessionState) => void;
  onUpdateDoc: (updater: (prev: ClarityDocument) => ClarityDocument) => void;
  onRunAiRiskAudit?: () => void;
  onJumpToAnchor: (anchor: CodeAnchor) => void;
  onJumpToFile: (fileId: string) => void;
  onJumpToQa?: (qaId: string) => void;
  onRequestRevisionUpload?: () => void;
  onShowToast?: ReadinessShowToastFn;
  onUndo?: () => void;
  baseAssumptions?: AssumptionItem[];
  onFeedbackExported?: () => void;
}

export interface FileIndex {
  byId: Map<string, CodeFile>;
  byPath: Map<string, CodeFile>;
  byBaseNameLower: Map<string, CodeFile>;
}
