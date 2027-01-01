import {
  MAX_EDGE_LABEL_CHARS,
  type PositionedNode,
  type RoutedBranchEdge,
  type SwimlaneLayout,
} from './flowTypes';

export interface RawBranchEdge {
  id: string;
  from: PositionedNode;
  to: PositionedNode;
  label: string;
  condition?: string;
  tone: 'normal' | 'warning' | 'danger';
}

export function truncateEdgeLabel(label: string): string {
  const trimmed = label.trim();
  if (trimmed.length <= MAX_EDGE_LABEL_CHARS) return trimmed;
  const sliced = trimmed.slice(0, MAX_EDGE_LABEL_CHARS - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const cleanCut = lastSpace >= 18 ? sliced.slice(0, lastSpace) : sliced;
  return `${cleanCut.trimEnd()}…`;
}

export function estimatePillWidth(displayLabel: string): number {
  return Math.min(220, Math.max(88, Math.ceil(displayLabel.length * 6.8 + 24)));
}

/**
 * Builds an SVG path string through an orthogonal polyline with smooth quadratic
 * corners whose radius automatically clamps to half of the adjacent segment lengths.
 */
export function buildRoundedOrthogonalPath(
  rawPoints: Array<{ x: number; y: number }>,
  maxRadius = 11
): string {
  if (rawPoints.length === 0) return '';

  // Deduplicate consecutive identical points
  const deduped: Array<{ x: number; y: number }> = [rawPoints[0]];
  for (let i = 1; i < rawPoints.length; i += 1) {
    const prev = deduped[deduped.length - 1];
    const curr = rawPoints[i];
    if (Math.hypot(curr.x - prev.x, curr.y - prev.y) > 0.5) {
      deduped.push(curr);
    }
  }

  // Collapse collinear intermediate points
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < deduped.length; i += 1) {
    const curr = deduped[i];
    if (pts.length >= 2) {
      const a = pts[pts.length - 2];
      const b = pts[pts.length - 1];
      const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - curr.x) < 0.5;
      const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - curr.y) < 0.5;
      if (sameX || sameY) {
        pts[pts.length - 1] = curr;
        continue;
      }
    }
    pts.push(curr);
  }

  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

  const segments: string[] = [`M ${pts[0].x} ${pts[0].y}`];
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const d1 = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const d2 = Math.hypot(next.x - curr.x, next.y - curr.y);
    const r = Math.min(maxRadius, d1 / 2, d2 / 2);

    if (r < 1) {
      segments.push(`L ${curr.x} ${curr.y}`);
      continue;
    }

    const ux1 = (curr.x - prev.x) / d1;
    const uy1 = (curr.y - prev.y) / d1;
    const ux2 = (next.x - curr.x) / d2;
    const uy2 = (next.y - curr.y) / d2;

    const sx = Number((curr.x - ux1 * r).toFixed(2));
    const sy = Number((curr.y - uy1 * r).toFixed(2));
    const ex = Number((curr.x + ux2 * r).toFixed(2));
    const ey = Number((curr.y + uy2 * r).toFixed(2));

    segments.push(`L ${sx} ${sy} Q ${curr.x} ${curr.y} ${ex} ${ey}`);
  }

  const last = pts[pts.length - 1];
  segments.push(`L ${last.x} ${last.y}`);
  return segments.join(' ');
}

/**
 * Routes every branch edge cleanly without overlap, header piercing, or pill clipping.
 */
export function routeBranchEdges(
  rawBranchEdges: RawBranchEdge[],
  lanes: SwimlaneLayout[],
  maxLaneRight: number,
  laneHeaderH: number
): { branchEdges: RoutedBranchEdge[]; maxRoutedX: number } {
  const getLaneHeaderClearBounds = (laneIdx: number) => {
    const lane = lanes[laneIdx];
    const laneLeft = 16;
    const laneRight = laneLeft + lane.width;
    const titleW = Math.ceil(lane.trace.title.length * 7.3);
    const badgeW = Math.ceil(lane.trace.badge.length * 6.8) + 20;
    const leftTextEnd = laneLeft + 16 + 8 + 8 + titleW + 8 + badgeW + 24;
    const rightTextStart = laneRight - 204;
    return {
      laneLeft,
      laneRight,
      clearMinX: leftTextEnd,
      clearMaxX: rightTextStart,
      hasInnerClearZone: leftTextEnd + 28 <= rightTextStart,
    };
  };

  const usedHeaderCrossings = new Map<number, number[]>();
  const outerLaneCrossCount = new Map<number, number>();
  const subHeaderSlots = new Map<number, { down: number; up: number }>();

  const getSubHeaderSlot = (laneIdx: number, direction: 'down' | 'up') => {
    const entry = subHeaderSlots.get(laneIdx) ?? { down: 0, up: 0 };
    const slot = entry[direction];
    entry[direction] = slot + 1;
    subHeaderSlots.set(laneIdx, entry);
    return slot;
  };

  const pickHeaderCrossX = (laneIdx: number, preferredX: number): number => {
    const bounds = getLaneHeaderClearBounds(laneIdx);
    const used = usedHeaderCrossings.get(laneIdx) ?? [];

    if (bounds.hasInnerClearZone) {
      let candidate = Math.min(bounds.clearMaxX, Math.max(bounds.clearMinX, preferredX));
      const hasConflict = (x: number) => used.some((ux) => Math.abs(ux - x) < 32);

      if (hasConflict(candidate)) {
        let found = false;
        for (let step = 1; step <= 16; step += 1) {
          const rightTry = candidate + step * 36;
          if (rightTry <= bounds.clearMaxX && !hasConflict(rightTry)) {
            candidate = rightTry;
            found = true;
            break;
          }
          const leftTry = candidate - step * 36;
          if (leftTry >= bounds.clearMinX && !hasConflict(leftTry)) {
            candidate = leftTry;
            found = true;
            break;
          }
        }
        if (!found) {
          const outerIdx = outerLaneCrossCount.get(laneIdx) ?? 0;
          outerLaneCrossCount.set(laneIdx, outerIdx + 1);
          candidate = bounds.laneRight + 22 + outerIdx * 28;
        }
      }

      used.push(candidate);
      usedHeaderCrossings.set(laneIdx, used);
      return candidate;
    }

    const outerIdx = outerLaneCrossCount.get(laneIdx) ?? 0;
    outerLaneCrossCount.set(laneIdx, outerIdx + 1);
    const fallbackX = bounds.laneRight + 22 + outerIdx * 28;
    used.push(fallbackX);
    usedHeaderCrossings.set(laneIdx, used);
    return fallbackX;
  };

  const routedBranchEdges: RoutedBranchEdge[] = [];
  let maxRoutedX = maxLaneRight + 48;

  const adjacentByCorridor = new Map<number, RawBranchEdge[]>();
  const sameLaneByTrace = new Map<number, RawBranchEdge[]>();
  const multiLaneEdges: RawBranchEdge[] = [];

  for (const edge of rawBranchEdges) {
    const span = Math.abs(edge.to.traceIndex - edge.from.traceIndex);
    if (span === 0) {
      const list = sameLaneByTrace.get(edge.from.traceIndex) ?? [];
      list.push(edge);
      sameLaneByTrace.set(edge.from.traceIndex, list);
    } else if (span === 1) {
      const upperIdx = Math.min(edge.from.traceIndex, edge.to.traceIndex);
      const list = adjacentByCorridor.get(upperIdx) ?? [];
      list.push(edge);
      adjacentByCorridor.set(upperIdx, list);
    } else {
      multiLaneEdges.push(edge);
    }
  }

  // Route adjacent-lane edges (span === 1)
  for (const [upperIdx, edgesInGap] of adjacentByCorridor.entries()) {
    const lowerIdx = upperIdx + 1;
    const upperLane = lanes[upperIdx];
    const lowerLane = lanes[lowerIdx];
    if (!upperLane || !lowerLane) continue;

    const sameLaneOffset = sameLaneByTrace.get(upperIdx)?.length ?? 0;
    const gapTop = upperLane.y + upperLane.height + sameLaneOffset * 34;
    const gapBottom = lowerLane.y;
    const gapH = Math.max(60, gapBottom - gapTop);

    const sorted = [...edgesInGap].sort((a, b) => {
      const aDown = a.to.traceIndex > a.from.traceIndex ? 0 : 1;
      const bDown = b.to.traceIndex > b.from.traceIndex ? 0 : 1;
      if (aDown !== bDown) return aDown - bDown;
      return a.from.x - b.from.x;
    });

    const count = sorted.length;
    sorted.forEach((edge, trackIdx) => {
      const goingDown = edge.to.traceIndex > edge.from.traceIndex;
      const displayLabel = truncateEdgeLabel(edge.label);
      const pillW = estimatePillWidth(displayLabel);

      const corridorY =
        count === 1
          ? gapTop + gapH / 2
          : gapTop + 26 + (trackIdx * Math.max(36, gapH - 52)) / (count - 1);

      let pts: Array<{ x: number; y: number }>;
      let segStartX: number;
      let segEndX: number;

      if (goingDown) {
        const x1 = edge.from.x + edge.from.w / 2;
        const y1 = edge.from.y + edge.from.h;
        const x2 = edge.to.x + edge.to.w / 2;
        const y2 = edge.to.y - 2;
        const crossX = pickHeaderCrossX(lowerIdx, x2);

        if (Math.abs(crossX - x2) < 2) {
          pts = [
            { x: x1, y: y1 },
            { x: x1, y: corridorY },
            { x: x2, y: corridorY },
            { x: x2, y: y2 },
          ];
          segStartX = x1;
          segEndX = x2;
        } else {
          const downSlot = getSubHeaderSlot(lowerIdx, 'down');
          const subHeaderY = lowerLane.y + laneHeaderH + 11 + downSlot * 12;
          pts = [
            { x: x1, y: y1 },
            { x: x1, y: corridorY },
            { x: crossX, y: corridorY },
            { x: crossX, y: subHeaderY },
            { x: x2, y: subHeaderY },
            { x: x2, y: y2 },
          ];
          segStartX = x1;
          segEndX = crossX;
        }
      } else {
        const x1 = edge.from.x + edge.from.w / 2;
        const y1 = edge.from.y;
        const x2 = edge.to.x + edge.to.w / 2;
        const y2 = edge.to.y + edge.to.h + 2;
        const crossX = pickHeaderCrossX(lowerIdx, x1);

        if (Math.abs(crossX - x1) < 2) {
          pts = [
            { x: x1, y: y1 },
            { x: x1, y: corridorY },
            { x: x2, y: corridorY },
            { x: x2, y: y2 },
          ];
          segStartX = x1;
          segEndX = x2;
        } else {
          const upSlot = getSubHeaderSlot(lowerIdx, 'up');
          const subHeaderY = Math.max(
            lowerLane.y + laneHeaderH + 11,
            lowerLane.y + laneHeaderH + lowerLane.padTop - 12 - upSlot * 12
          );
          pts = [
            { x: x1, y: y1 },
            { x: x1, y: subHeaderY },
            { x: crossX, y: subHeaderY },
            { x: crossX, y: corridorY },
            { x: x2, y: corridorY },
            { x: x2, y: y2 },
          ];
          segStartX = crossX;
          segEndX = x2;
        }
      }

      const rawLabelX = (segStartX + segEndX) / 2;
      const labelX = Math.max(16 + pillW / 2 + 8, rawLabelX);
      const labelY = corridorY;

      for (const p of pts) {
        maxRoutedX = Math.max(maxRoutedX, p.x + 32);
      }
      maxRoutedX = Math.max(maxRoutedX, labelX + pillW / 2 + 24);

      routedBranchEdges.push({
        id: edge.id,
        from: edge.from,
        to: edge.to,
        label: edge.label,
        condition: edge.condition,
        displayLabel,
        tone: edge.tone,
        pathD: buildRoundedOrthogonalPath(pts, 11),
        labelX,
        labelY,
        pillW,
      });
    });
  }

  // Route same-lane edges (span === 0) cleanly beneath the lane
  for (const [traceIdx, edgesInLane] of sameLaneByTrace.entries()) {
    const lane = lanes[traceIdx];
    if (!lane) continue;
    edgesInLane.forEach((edge, idx) => {
      const displayLabel = truncateEdgeLabel(edge.label);
      const pillW = estimatePillWidth(displayLabel);
      const x1 = edge.from.x + edge.from.w / 2;
      const y1 = edge.from.y + edge.from.h;
      const x2 = edge.to.x + edge.to.w / 2;
      const y2 = edge.to.y + edge.to.h + 2;
      const corridorY = lane.y + lane.height + 24 + idx * 34;

      const pts = [
        { x: x1, y: y1 },
        { x: x1, y: corridorY },
        { x: x2, y: corridorY },
        { x: x2, y: y2 },
      ];
      const labelX = Math.max(16 + pillW / 2 + 8, (x1 + x2) / 2);
      maxRoutedX = Math.max(maxRoutedX, labelX + pillW / 2 + 24);

      routedBranchEdges.push({
        id: edge.id,
        from: edge.from,
        to: edge.to,
        label: edge.label,
        condition: edge.condition,
        displayLabel,
        tone: edge.tone,
        pathD: buildRoundedOrthogonalPath(pts, 11),
        labelX,
        labelY: corridorY,
        pillW,
      });
    });
  }

  // Route multi-lane edges (span > 1) via right bypass channel using sub-header channels so headers are never pierced
  const usedMultiLabelYs: number[] = [];
  multiLaneEdges.forEach((edge, multiIdx) => {
    const goingDown = edge.to.traceIndex > edge.from.traceIndex;
    const fromLane = lanes[edge.from.traceIndex];
    const toLane = lanes[edge.to.traceIndex];
    if (!fromLane || !toLane) return;

    const displayLabel = truncateEdgeLabel(edge.label);
    const pillW = estimatePillWidth(displayLabel);
    const bypassX = maxLaneRight + Math.ceil(pillW / 2) + 32 + multiIdx * 42;
    const sx = edge.from.x + edge.from.w / 2;
    const tx = edge.to.x + edge.to.w / 2;

    let sy: number;
    let ty: number;
    let exitY: number;
    let enterY: number;

    if (goingDown) {
      sy = edge.from.y + edge.from.h;
      exitY = fromLane.y + fromLane.height + 16;
      const downSlot = getSubHeaderSlot(edge.to.traceIndex, 'down');
      enterY = toLane.y + laneHeaderH + 11 + downSlot * 12;
      ty = edge.to.y - 2;
    } else {
      sy = edge.from.y;
      const upSlot = getSubHeaderSlot(edge.from.traceIndex, 'up');
      exitY = Math.max(
        fromLane.y + laneHeaderH + 11,
        fromLane.y + laneHeaderH + fromLane.padTop - 12 - upSlot * 12
      );
      enterY = toLane.y + toLane.height + 16;
      ty = edge.to.y + edge.to.h + 2;
    }

    const pts = [
      { x: sx, y: sy },
      { x: sx, y: exitY },
      { x: bypassX, y: exitY },
      { x: bypassX, y: enterY },
      { x: tx, y: enterY },
      { x: tx, y: ty },
    ];

    let labelY = (exitY + enterY) / 2;
    while (usedMultiLabelYs.some((uy) => Math.abs(uy - labelY) < 30)) {
      labelY += 32;
    }
    usedMultiLabelYs.push(labelY);

    maxRoutedX = Math.max(maxRoutedX, bypassX + Math.ceil(pillW / 2) + 28);

    routedBranchEdges.push({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      label: edge.label,
      condition: edge.condition,
      displayLabel,
      tone: edge.tone,
      pathD: buildRoundedOrthogonalPath(pts, 11),
      labelX: bypassX,
      labelY,
      pillW,
    });
  });

  return { branchEdges: routedBranchEdges, maxRoutedX };
}
