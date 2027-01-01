import type { LearningBlock } from '@shared/schema';

export type InteractiveFlowStage = Extract<
  LearningBlock,
  { type: 'interactive-flow' }
>['stages'][number];

export interface FlowNodePosition {
  cx: number;
  cy: number;
  laneIdx: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface FlowRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface FlowEdgeGeometry {
  pathD: string;
  labelX: number;
  labelY: number;
  pillText?: string;
  pillWidth: number;
  isLoopback: boolean;
}

const PILL_HEIGHT = 20;
const PILL_CLEARANCE = 2;

function rectsIntersect(a: FlowRect, b: FlowRect, pad = 0): boolean {
  return (
    a.left < b.right + pad &&
    a.right > b.left - pad &&
    a.top < b.bottom + pad &&
    a.bottom > b.top - pad
  );
}

function getLaneOverheadChannelY(laneIdx: number): number {
  const { TOP_PAD, LANE_H } = FLOW_GEOMETRY;
  // Lane band starts at TOP_PAD + laneIdx * LANE_H + 4; stage node starts 34px below that.
  // Centering the 20px pill at bandY + 16 keeps it strictly inside [bandY + 6, nodeTop - 8],
  // clear of every stage node, lane band border, and laneIdx * LANE_H divider line.
  return TOP_PAD + laneIdx * LANE_H + 20;
}

/**
 * Checks whether a transition pill centered at `(labelX, labelY)` with `pillWidth` x `20px`
 * collides with any stage node rect, lane divider line/band border, lane header label rect,
 * SVG boundary, or previously placed transition pill.
 */
export function hasFlowPillCollision(
  labelX: number,
  labelY: number,
  pillWidth: number,
  nodePositions: FlowNodePosition[],
  laneCount: number,
  svgWidth: number,
  svgHeight: number,
  placedPills: FlowRect[] = []
): boolean {
  const { LANE_LABEL_W, TOP_PAD, LANE_H } = FLOW_GEOMETRY;
  const halfW = pillWidth / 2;
  const halfH = PILL_HEIGHT / 2;
  const pill: FlowRect = {
    left: labelX - halfW,
    right: labelX + halfW,
    top: labelY - halfH,
    bottom: labelY + halfH,
  };

  // Stay strictly clear of the left lane-header column and outer SVG bounds
  if (
    pill.left < LANE_LABEL_W + 4 ||
    pill.right > svgWidth - 6 ||
    pill.top < 4 ||
    pill.bottom > svgHeight - 4
  ) {
    return true;
  }

  // Never intersect any stage node bounding box
  for (const node of nodePositions) {
    if (rectsIntersect(pill, node, PILL_CLEARANCE)) {
      return true;
    }
  }

  // Never intersect any inter-lane divider band [TOP_PAD + k*LANE_H - 4, TOP_PAD + k*LANE_H + 4]
  // or nominal lane boundary k * LANE_H
  for (let k = 1; k < laneCount; k++) {
    const bandDividerY = TOP_PAD + k * LANE_H;
    if (
      pill.top < bandDividerY + 4 + PILL_CLEARANCE &&
      pill.bottom > bandDividerY - 4 - PILL_CLEARANCE
    ) {
      return true;
    }
    const rawDividerY = k * LANE_H;
    if (
      pill.top < rawDividerY + PILL_CLEARANCE &&
      pill.bottom > rawDividerY - PILL_CLEARANCE
    ) {
      return true;
    }
  }

  // Never overlap an already-placed transition pill
  for (const existing of placedPills) {
    if (rectsIntersect(pill, existing, PILL_CLEARANCE)) {
      return true;
    }
  }

  return false;
}

function clampPillX(x: number, pillWidth: number, svgWidth: number): number {
  const { LANE_LABEL_W } = FLOW_GEOMETRY;
  const minX = LANE_LABEL_W + pillWidth / 2 + 6;
  const maxX = Math.max(minX, svgWidth - pillWidth / 2 - 8);
  return Math.max(minX, Math.min(maxX, x));
}

function findCollisionFreePillPosition(params: {
  from: FlowNodePosition;
  to: FlowNodePosition;
  pillWidth: number;
  nodePositions: FlowNodePosition[];
  laneCount: number;
  svgWidth: number;
  svgHeight: number;
  placedPills: FlowRect[];
  isLoopback: boolean;
}): { labelX: number; labelY: number } {
  const {
    from,
    to,
    pillWidth,
    nodePositions,
    laneCount,
    svgWidth,
    svgHeight,
    placedPills,
    isLoopback,
  } = params;

  const gapCenterX = (from.right + to.left) / 2;
  const midY = (from.cy + to.cy) / 2;
  const laneSpan = Math.abs(to.laneIdx - from.laneIdx);
  const isCrossJump = laneSpan > 1 || isLoopback || to.cx < from.cx;

  const minLane = Math.min(from.laneIdx, to.laneIdx);
  const maxLane = Math.max(from.laneIdx, to.laneIdx);

  // Build ordered candidate Y coordinates:
  // - Overhead inter-lane channels for spanned lanes (closest to midY first)
  // - Direct inter-column gap midpoint & vertical offsets
  // - Remaining lane overhead channels as final collision-free fallback
  const spannedChannels: number[] = [];
  for (let l = minLane; l <= maxLane; l++) {
    spannedChannels.push(getLaneOverheadChannelY(l));
  }
  spannedChannels.sort((a, b) => Math.abs(a - midY) - Math.abs(b - midY));

  const remainingChannels: number[] = [];
  for (let l = 0; l < laneCount; l++) {
    if (l < minLane || l > maxLane) {
      remainingChannels.push(getLaneOverheadChannelY(l));
    }
  }
  remainingChannels.sort((a, b) => Math.abs(a - midY) - Math.abs(b - midY));

  const gapOffsets = [midY, midY - 14, midY + 14, midY - 28, midY + 28];

  const candidateYs = isCrossJump
    ? [...spannedChannels, ...gapOffsets, ...remainingChannels]
    : [midY, ...spannedChannels, ...gapOffsets.slice(1), ...remainingChannels];

  const candidateXs = [
    gapCenterX,
    gapCenterX - 18,
    gapCenterX + 18,
    gapCenterX - 36,
    gapCenterX + 36,
  ].map((x) => clampPillX(x, pillWidth, svgWidth));

  // Deduplicate clamped Xs while preserving priority order
  const uniqueXs = candidateXs.filter((x, i) => candidateXs.indexOf(x) === i);

  for (const y of candidateYs) {
    for (const x of uniqueXs) {
      if (
        !hasFlowPillCollision(
          x,
          y,
          pillWidth,
          nodePositions,
          laneCount,
          svgWidth,
          svgHeight,
          placedPills
        )
      ) {
        return { labelX: x, labelY: y };
      }
    }
  }

  // Fallback ignoring placedPills only if every nearby channel was saturated by earlier pills,
  // still strictly guaranteeing zero collisions with nodes, dividers, and lane headers.
  for (const y of [...spannedChannels, ...remainingChannels]) {
    const x = uniqueXs[0];
    if (!hasFlowPillCollision(x, y, pillWidth, nodePositions, laneCount, svgWidth, svgHeight, [])) {
      return { labelX: x, labelY: y };
    }
  }

  return {
    labelX: uniqueXs[0],
    labelY: getLaneOverheadChannelY(to.laneIdx),
  };
}

// Generous column spacing + dedicated top overhead clearance inside every lane guarantees
// zero overlap between any transition pill and any stage node bounding box.
export const FLOW_GEOMETRY = {
  LANE_LABEL_W: 152,
  NODE_W: 156,
  NODE_H: 60,
  STAGE_COL_W: 236,
  RIGHT_PAD: 24,
  TOP_PAD: 18,
  BOTTOM_PAD: 20,
  LANE_H: 114,
  NODE_TOP_INSET: 34,
} as const;

export function wrapSvgText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }

  if (lines.length < maxLines) {
    const consumedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
    const remaining = words.slice(consumedWords).join(' ');
    if (remaining) {
      lines.push(
        remaining.length > maxCharsPerLine
          ? `${remaining.slice(0, Math.max(1, maxCharsPerLine - 1))}…`
          : remaining
      );
    }
  }

  return lines.length > 0 ? lines : [text.slice(0, maxCharsPerLine)];
}

export function computeFlowLayout(lanes: string[], stages: InteractiveFlowStage[]) {
  const effectiveLanes = lanes.length > 0 ? lanes : ['Flow'];
  const {
    LANE_LABEL_W,
    NODE_W,
    NODE_H,
    STAGE_COL_W,
    RIGHT_PAD,
    TOP_PAD,
    BOTTOM_PAD,
    LANE_H,
    NODE_TOP_INSET,
  } = FLOW_GEOMETRY;

  const svgWidth = LANE_LABEL_W + Math.max(1, stages.length) * STAGE_COL_W + RIGHT_PAD;
  const svgHeight = TOP_PAD + effectiveLanes.length * LANE_H + BOTTOM_PAD;

  // Support both outgoing transitionLabel (stages[0..n-2]) and incoming convention (stages[1..n-1])
  const usesIncomingTransitionLabels =
    stages.length >= 2 &&
    stages[0]?.transitionLabel === undefined &&
    stages[stages.length - 1]?.transitionLabel !== undefined;

  const nodePositions: FlowNodePosition[] = stages.map((stage, idx) => {
    const laneIdx = Math.max(0, Math.min(effectiveLanes.length - 1, stage.laneIndex));
    const bandY = TOP_PAD + laneIdx * LANE_H + 4;
    const cx = LANE_LABEL_W + idx * STAGE_COL_W + STAGE_COL_W / 2;
    const top = bandY + NODE_TOP_INSET;
    const bottom = top + NODE_H;
    const cy = top + NODE_H / 2;
    return {
      cx,
      cy,
      laneIdx,
      left: cx - NODE_W / 2,
      right: cx + NODE_W / 2,
      top,
      bottom,
    };
  });

  const placedPills: FlowRect[] = [];

  const edges: FlowEdgeGeometry[] = stages.slice(0, -1).map((stage, idx) => {
    const from = nodePositions[idx];
    const to = nodePositions[idx + 1];
    const isLoopback = to.laneIdx < from.laneIdx;

    const startX = from.right + 1;
    const startY = from.cy;
    const endX = to.left - 5;
    const endY = to.cy;
    const dx = Math.max(24, endX - startX);

    const edgeLabel = usesIncomingTransitionLabels
      ? stages[idx + 1]?.transitionLabel
      : stage.transitionLabel;
    const pillText = edgeLabel?.trim();
    const pillWidth = pillText ? Math.min(138, Math.max(66, pillText.length * 6.2 + 16)) : 0;

    let pathD: string;
    let labelX: number;
    let labelY: number;

    if (from.laneIdx === to.laneIdx) {
      labelX = clampPillX((startX + endX) / 2, pillWidth, svgWidth);
      labelY = from.top - 18;
      if (pillText) {
        // Elevate same-lane labeled transitions into the overhead clearance channel
        // so the pill [labelY - 10, labelY + 10] stays strictly above every node.
        const archStartY = from.top + 14;
        const archEndY = to.top + 14;
        const archCtrlY = from.top - 29;
        pathD = `M ${startX} ${archStartY} C ${startX + 18} ${archCtrlY}, ${endX - 18} ${archCtrlY}, ${endX} ${archEndY}`;
        if (
          hasFlowPillCollision(
            labelX,
            labelY,
            pillWidth,
            nodePositions,
            effectiveLanes.length,
            svgWidth,
            svgHeight,
            placedPills
          )
        ) {
          const placed = findCollisionFreePillPosition({
            from,
            to,
            pillWidth,
            nodePositions,
            laneCount: effectiveLanes.length,
            svgWidth,
            svgHeight,
            placedPills,
            isLoopback: false,
          });
          labelX = placed.labelX;
          labelY = placed.labelY;
        }
      } else {
        pathD = `M ${startX} ${startY} L ${endX} ${endY}`;
      }
    } else {
      const curveTension = isLoopback ? 0.65 : 0.58;
      const ctrl1X = startX + dx * curveTension;
      const ctrl2X = endX - dx * curveTension;
      pathD = `M ${startX} ${startY} C ${ctrl1X} ${startY}, ${ctrl2X} ${endY}, ${endX} ${endY}`;

      if (pillText) {
        const placed = findCollisionFreePillPosition({
          from,
          to,
          pillWidth,
          nodePositions,
          laneCount: effectiveLanes.length,
          svgWidth,
          svgHeight,
          placedPills,
          isLoopback,
        });
        labelX = placed.labelX;
        labelY = placed.labelY;
      } else {
        labelX = (startX + endX) / 2;
        labelY = (startY + endY) / 2;
      }
    }

    if (pillText && pillWidth > 0) {
      placedPills.push({
        left: labelX - pillWidth / 2,
        right: labelX + pillWidth / 2,
        top: labelY - PILL_HEIGHT / 2,
        bottom: labelY + PILL_HEIGHT / 2,
      });
    }

    return { pathD, labelX, labelY, pillText, pillWidth, isLoopback };
  });

  return { effectiveLanes, svgWidth, svgHeight, nodePositions, edges };
}

export function getFlowStageTone(highlight?: 'normal' | 'warning' | 'success') {
  if (highlight === 'warning') {
    return {
      stroke: 'var(--cc-signal)',
      soft: 'var(--cc-signal-soft)',
      border: 'var(--cc-signal-border)',
    };
  }
  if (highlight === 'success') {
    return {
      stroke: 'var(--cc-positive)',
      soft: 'var(--cc-positive-soft)',
      border: 'var(--cc-positive-border)',
    };
  }
  return {
    stroke: 'var(--cc-accent)',
    soft: 'var(--cc-accent-soft)',
    border: 'var(--cc-accent-border)',
  };
}
