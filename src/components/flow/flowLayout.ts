import type { DebugTrace } from '@shared/schema';
import { routeBranchEdges, type RawBranchEdge } from './flowEdgeRouting';
import type {
  FlowGraphLayout,
  PositionedNode,
  SequentialEdge,
  SwimlaneLayout,
} from './flowTypes';

export {
  buildRoundedOrthogonalPath,
  estimatePillWidth,
  truncateEdgeLabel,
} from './flowEdgeRouting';
export {
  buildCallStackTree,
  collectExpandableTreeKeys,
  flattenVisibleTreeEntries,
  getFileSnippetLines,
  getFirstDescendantStep,
} from './flowTreeData';

/**
 * Deterministic swimlane layout (Left -> Right per scenario, stacked vertically).
 * Pre-computes non-overlapping corridor tracks, header-safe routing channels, and pill bounds.
 */
export function computeFlowGraphLayout(
  visibleTraces: DebugTrace[],
  showInlineCode: boolean
): FlowGraphLayout {
  const NODE_W = 268;
  const NODE_H = showInlineCode ? 184 : 124;
  const GAP_X = 48;
  const LANE_HEADER_H = 42;
  const BASE_LANE_PAD_TOP = 36;
  const LANE_PAD_BOTTOM = 24;
  const ORIGIN_X = 24;
  const ORIGIN_Y = 20;

  // Phase 1: Inspect branch topology before positioning lanes so inter-lane gaps & sub-header channels scale cleanly
  const traceIndexById = new Map<string, number>();
  visibleTraces.forEach((t, idx) => traceIndexById.set(t.id, idx));

  const gapEdgeCounts = new Array<number>(Math.max(0, visibleTraces.length)).fill(0);
  const sameLaneEdgeCounts = new Array<number>(Math.max(0, visibleTraces.length)).fill(0);
  const subHeaderEdgeCounts = new Array<number>(Math.max(0, visibleTraces.length)).fill(0);

  visibleTraces.forEach((trace, fromTraceIdx) => {
    trace.steps.forEach((step) => {
      for (const br of step.branches ?? []) {
        const toTraceIdx = traceIndexById.get(br.targetTraceId);
        if (toTraceIdx === undefined) continue;
        const targetTrace = visibleTraces[toTraceIdx];
        const targetStepId = br.targetStepId ?? targetTrace?.steps[0]?.id;
        if (!targetTrace || !targetStepId) continue;
        if (!targetTrace.steps.some((s) => s.id === targetStepId)) continue;

        const span = Math.abs(toTraceIdx - fromTraceIdx);
        if (span === 0) {
          sameLaneEdgeCounts[fromTraceIdx] += 1;
        } else if (span === 1) {
          const upperIdx = Math.min(fromTraceIdx, toTraceIdx);
          const lowerIdx = upperIdx + 1;
          gapEdgeCounts[upperIdx] += 1;
          subHeaderEdgeCounts[lowerIdx] += 1;
        } else {
          const goingDown = toTraceIdx > fromTraceIdx;
          subHeaderEdgeCounts[goingDown ? toTraceIdx : fromTraceIdx] += 1;
        }
      }
    });
  });

  // Phase 2: Position swimlanes & step nodes
  const nodes: PositionedNode[] = [];
  const nodeByKey = new Map<string, PositionedNode>();
  const lanes: SwimlaneLayout[] = [];

  let cursorY = ORIGIN_Y;
  let maxLaneW = 700;

  visibleTraces.forEach((trace, traceIndex) => {
    const padTop = Math.max(BASE_LANE_PAD_TOP, 16 + subHeaderEdgeCounts[traceIndex] * 12);
    const laneH = LANE_HEADER_H + padTop + NODE_H + LANE_PAD_BOTTOM;
    const laneW = Math.max(
      680,
      ORIGIN_X * 2 + trace.steps.length * NODE_W + Math.max(0, trace.steps.length - 1) * GAP_X
    );
    maxLaneW = Math.max(maxLaneW, laneW);

    lanes.push({ trace, y: cursorY, height: laneH, width: laneW, padTop });

    trace.steps.forEach((step, stepIndex) => {
      const x = ORIGIN_X + 16 + stepIndex * (NODE_W + GAP_X);
      const y = cursorY + LANE_HEADER_H + padTop;
      const pos: PositionedNode = {
        trace,
        traceIndex,
        step,
        stepIndex,
        x,
        y,
        w: NODE_W,
        h: NODE_H,
      };
      nodes.push(pos);
      nodeByKey.set(`${trace.id}:${step.id}`, pos);
    });

    const isLastLane = traceIndex === visibleTraces.length - 1;
    const totalGapEdges = gapEdgeCounts[traceIndex] + sameLaneEdgeCounts[traceIndex];
    const gapY = isLastLane
      ? sameLaneEdgeCounts[traceIndex] > 0
        ? 44 + sameLaneEdgeCounts[traceIndex] * 36
        : 40
      : totalGapEdges === 0
        ? 72
        : totalGapEdges === 1
          ? 88
          : Math.max(108, 32 + totalGapEdges * 38);

    cursorY += laneH + gapY;
  });

  const totalHeight = Math.max(320, cursorY);
  const maxLaneRight = 16 + maxLaneW;

  // Phase 3: Collect sequential arrows and raw branch definitions
  const seqEdges: SequentialEdge[] = [];
  const rawBranchEdges: RawBranchEdge[] = [];

  for (const node of nodes) {
    const nextStep = node.trace.steps[node.stepIndex + 1];
    if (nextStep) {
      const toNode = nodeByKey.get(`${node.trace.id}:${nextStep.id}`);
      if (toNode) {
        seqEdges.push({
          id: `seq-${node.trace.id}-${node.step.id}-${nextStep.id}`,
          from: node,
          to: toNode,
          traceId: node.trace.id,
        });
      }
    }

    for (const br of node.step.branches ?? []) {
      const targetTrace = visibleTraces.find((t) => t.id === br.targetTraceId);
      const targetStepId = br.targetStepId ?? targetTrace?.steps[0]?.id;
      if (!targetTrace || !targetStepId) continue;
      const toNode = nodeByKey.get(`${targetTrace.id}:${targetStepId}`);
      if (toNode) {
        rawBranchEdges.push({
          id: `br-${node.step.id}-${br.id}`,
          from: node,
          to: toNode,
          label: br.label,
          condition: br.condition,
          tone: br.tone ?? 'warning',
        });
      }
    }
  }

  // Phase 4: Route every branch edge cleanly without overlap, header piercing, or pill clipping
  const { branchEdges, maxRoutedX } = routeBranchEdges(
    rawBranchEdges,
    lanes,
    maxLaneRight,
    LANE_HEADER_H
  );

  return {
    nodes,
    lanes,
    seqEdges,
    branchEdges,
    maxLaneRight,
    width: Math.ceil(maxRoutedX),
    height: totalHeight,
  };
}
