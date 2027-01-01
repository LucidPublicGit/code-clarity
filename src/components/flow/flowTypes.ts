import type { ClarityDocument, DebugTrace, TraceStep } from '@shared/schema';

export interface FlowGraphViewProps {
  doc: ClarityDocument;
  activeTraceId: string;
  activeStepIndex: number;
  onJumpToDebugger: (traceId: string, stepIndex: number) => void;
  onJumpToConcept: (conceptId: string) => void;
  onAskAboutBlock: (prompt: string, contextLabel: string) => void;
  onOpenDebugger?: () => void;
  onAutoDraft?: () => void;
}

export type FlowViewMode = 'graph' | 'tree';

export interface FlowSelection {
  traceId: string;
  stepId: string;
}

export interface SelectedStepEntry {
  trace: DebugTrace;
  step: TraceStep;
  stepIndex: number;
}

export interface PositionedNode {
  trace: DebugTrace;
  traceIndex: number;
  step: TraceStep;
  stepIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SwimlaneLayout {
  trace: DebugTrace;
  y: number;
  height: number;
  width: number;
  padTop: number;
}

export interface SequentialEdge {
  id: string;
  from: PositionedNode;
  to: PositionedNode;
  traceId: string;
}

export interface RoutedBranchEdge {
  id: string;
  from: PositionedNode;
  to: PositionedNode;
  label: string;
  condition?: string;
  displayLabel: string;
  tone: 'normal' | 'warning' | 'danger';
  pathD: string;
  labelX: number;
  labelY: number;
  pillW: number;
}

export interface FlowGraphLayout {
  nodes: PositionedNode[];
  lanes: SwimlaneLayout[];
  seqEdges: SequentialEdge[];
  branchEdges: RoutedBranchEdge[];
  maxLaneRight: number;
  width: number;
  height: number;
}

export interface CallTreeNode {
  key: string;
  fn: string;
  fileId: string;
  fileName: string;
  line: number;
  module?: string;
  steps: SelectedStepEntry[];
  children: CallTreeNode[];
}

export interface VisibleTreeEntry {
  node: CallTreeNode;
  parentKey: string | null;
  hasChildren: boolean;
  isCollapsed: boolean;
}

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 1.6;
export const MAX_EDGE_LABEL_CHARS = 28;

export type FlowInspectorDock = 'bottom' | 'right';
export type FlowCodeContextMode = 'step' | 'expanded' | 'full';

export const DEFAULT_BOTTOM_HEIGHT_PCT = 38;
export const MIN_BOTTOM_HEIGHT_PCT = 25;
export const MAX_BOTTOM_HEIGHT_PCT = 75;

export const DEFAULT_RIGHT_WIDTH_PX = 440;
export const MIN_RIGHT_WIDTH_PX = 360;
export const MAX_RIGHT_WIDTH_PX = 780;
