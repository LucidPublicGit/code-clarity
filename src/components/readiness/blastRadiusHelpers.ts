import type { ChangeMapBoundary, CodeFile } from '@shared/schema';

export type SubsystemRole = 'source' | 'hub' | 'target';
export type BoundaryRiskTone = 'danger' | 'signal' | 'accent';

export interface SubsystemNode {
  key: string;
  label: string;
  role: SubsystemRole;
  colIndex: number;
  inDegree: number;
  outDegree: number;
  x: number;
  y: number;
  w: number;
  h: number;
  cy: number;
}

export interface BoundaryGraphColumn {
  role: SubsystemRole;
  title: string;
  centerX: number;
}

export interface RoutedBoundaryEdge {
  boundary: ChangeMapBoundary;
  straightLine: { x1: number; y1: number; x2: number; y2: number } | null;
  pathD: string;
  pillX: number;
  pillY: number;
  pillW: number;
  displayProtocol: string;
}

export interface BoundaryGraphLayout {
  svgWidth: number;
  svgHeight: number;
  columns: BoundaryGraphColumn[];
  nodes: SubsystemNode[];
  edges: RoutedBoundaryEdge[];
}

export interface LayerChurnSegment {
  key: 'core' | 'wiring' | 'tests-config';
  label: string;
  churn: number;
  fileCount: number;
  pct: number;
  widthPct: number;
  barClass: string;
  dotClass: string;
}

export interface LayerChurnSummary {
  total: number;
  segments: LayerChurnSegment[];
}

export interface BoundaryRiskSignal {
  tone: BoundaryRiskTone;
  severity: 'high' | 'medium' | 'low';
  explicit: boolean;
}

const HIGH_RISK_PATTERN =
  /\b(desync|corrupt|race|crash|leak|deadlock|overflow|security|auth|must not|unsafe)\b/i;

export function normalizeSubsystemKey(name: string): string {
  return name.trim().toLowerCase() || 'unnamed';
}

export function truncateGraphLabel(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export function hasExplicitBoundarySeverity(
  boundary: Pick<ChangeMapBoundary, 'severity'>
): boolean {
  return (
    boundary.severity === 'high' ||
    boundary.severity === 'medium' ||
    boundary.severity === 'low'
  );
}

export function resolveBoundaryRiskSignal(
  boundaryOrRiskNote: Pick<ChangeMapBoundary, 'riskNote' | 'severity'> | string,
  blastRadius: 'low' | 'medium' | 'high' = 'medium'
): BoundaryRiskSignal {
  if (typeof boundaryOrRiskNote !== 'string' && hasExplicitBoundarySeverity(boundaryOrRiskNote)) {
    const severity = boundaryOrRiskNote.severity!;
    const tone: BoundaryRiskTone =
      severity === 'high' ? 'danger' : severity === 'medium' ? 'signal' : 'accent';
    return { tone, severity, explicit: true };
  }

  const riskNote =
    typeof boundaryOrRiskNote === 'string' ? boundaryOrRiskNote : boundaryOrRiskNote.riskNote;

  if (HIGH_RISK_PATTERN.test(riskNote)) {
    return { tone: 'danger', severity: 'high', explicit: false };
  }
  if (blastRadius === 'high') {
    return { tone: 'danger', severity: 'high', explicit: false };
  }
  if (blastRadius === 'low') {
    return { tone: 'accent', severity: 'low', explicit: false };
  }
  return { tone: 'signal', severity: 'medium', explicit: false };
}

export function getBoundaryRiskTone(
  boundaryOrRiskNote: Pick<ChangeMapBoundary, 'riskNote' | 'severity'> | string,
  blastRadius: 'low' | 'medium' | 'high' = 'medium'
): BoundaryRiskTone {
  return resolveBoundaryRiskSignal(boundaryOrRiskNote, blastRadius).tone;
}

export function computeLayerChurn(
  groupedFiles: Record<'core' | 'wiring' | 'tests-config', CodeFile[]>
): LayerChurnSummary {
  const sumChurn = (files: CodeFile[]) =>
    files.reduce((acc, f) => acc + f.additions + f.deletions, 0);
  const core = sumChurn(groupedFiles.core);
  const wiring = sumChurn(groupedFiles.wiring);
  const testsConfig = sumChurn(groupedFiles['tests-config']);
  const total = core + wiring + testsConfig;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
  const widthPct = (n: number) => (total > 0 ? (n / total) * 100 : 0);

  return {
    total,
    segments: [
      {
        key: 'core',
        label: 'Core Logic',
        churn: core,
        fileCount: groupedFiles.core.length,
        pct: pct(core),
        widthPct: widthPct(core),
        barClass: 'bg-[var(--cc-accent)]',
        dotClass: 'bg-[var(--cc-accent)]',
      },
      {
        key: 'wiring',
        label: 'Wiring / Headers',
        churn: wiring,
        fileCount: groupedFiles.wiring.length,
        pct: pct(wiring),
        widthPct: widthPct(wiring),
        barClass: 'bg-[var(--cc-violet)]',
        dotClass: 'bg-[var(--cc-violet)]',
      },
      {
        key: 'tests-config',
        label: 'Tests & Config',
        churn: testsConfig,
        fileCount: groupedFiles['tests-config'].length,
        pct: pct(testsConfig),
        widthPct: widthPct(testsConfig),
        barClass: 'bg-[var(--cc-positive)]',
        dotClass: 'bg-[var(--cc-positive)]',
      },
    ],
  };
}

export function buildBoundaryGraphLayout(boundaries: ChangeMapBoundary[]): BoundaryGraphLayout {
  interface RawNode {
    key: string;
    label: string;
    order: number;
    inDegree: number;
    outDegree: number;
  }

  const normalizeKey = normalizeSubsystemKey;
  const rawMap = new Map<string, RawNode>();

  const ensureNode = (rawName: string): RawNode => {
    const trimmed = rawName.trim() || 'Unnamed';
    const key = normalizeKey(trimmed);
    const existing = rawMap.get(key);
    if (existing) return existing;
    const created: RawNode = {
      key,
      label: trimmed,
      order: rawMap.size,
      inDegree: 0,
      outDegree: 0,
    };
    rawMap.set(key, created);
    return created;
  };

  for (const bnd of boundaries) {
    const src = ensureNode(bnd.from);
    const tgt = ensureNode(bnd.to);
    src.outDegree += 1;
    tgt.inDegree += 1;
  }

  const sources: RawNode[] = [];
  const hubs: RawNode[] = [];
  const targets: RawNode[] = [];

  for (const raw of rawMap.values()) {
    if (raw.inDegree > 0 && raw.outDegree > 0) {
      hubs.push(raw);
    } else if (raw.inDegree > 0 && raw.outDegree === 0) {
      targets.push(raw);
    } else {
      sources.push(raw);
    }
  }

  // Handle pure cycle graphs where every node has both in-degree and out-degree
  if (sources.length === 0 && targets.length === 0 && hubs.length > 1) {
    const splitAt = Math.ceil(hubs.length / 2);
    sources.push(...hubs.slice(0, splitAt));
    targets.push(...hubs.slice(splitAt));
    hubs.length = 0;
  }

  const activeBuckets: Array<{ role: SubsystemRole; items: RawNode[] }> = [];
  if (sources.length > 0) activeBuckets.push({ role: 'source', items: sources });
  if (hubs.length > 0) activeBuckets.push({ role: 'hub', items: hubs });
  if (targets.length > 0) activeBuckets.push({ role: 'target', items: targets });

  const colCount = activeBuckets.length;
  const svgWidth = colCount === 3 ? 960 : colCount === 2 ? 880 : 640;
  const nodeW = colCount === 3 ? 200 : colCount === 2 ? 236 : 240;
  const nodeH = 48;
  const colXs =
    colCount === 3 ? [16, 380, 744] : colCount === 2 ? [16, 628] : [200];
  const maxProtocolChars = colCount === 3 ? 22 : colCount === 2 ? 36 : 32;
  const maxPillW = colCount === 3 ? 148 : colCount === 2 ? 280 : 240;

  // Barycenter sort for columns > 0 to reduce edge crossings
  const rowIndexByKey = new Map<string, number>();
  activeBuckets[0]?.items.forEach((item, idx) => rowIndexByKey.set(item.key, idx));

  for (let c = 1; c < activeBuckets.length; c++) {
    const bucket = activeBuckets[c];
    bucket.items.sort((a, b) => {
      const score = (nodeKey: string) => {
        const predecessors: number[] = [];
        for (const bnd of boundaries) {
          if (normalizeKey(bnd.to) === nodeKey) {
            const predIdx = rowIndexByKey.get(normalizeKey(bnd.from));
            if (predIdx !== undefined) predecessors.push(predIdx);
          }
        }
        if (predecessors.length === 0) return Number.POSITIVE_INFINITY;
        return predecessors.reduce((sum, v) => sum + v, 0) / predecessors.length;
      };
      const diff = score(a.key) - score(b.key);
      return Number.isFinite(diff) && diff !== 0 ? diff : a.order - b.order;
    });
    bucket.items.forEach((item, idx) => rowIndexByKey.set(item.key, idx));
  }

  const headerH = 30;
  const topPad = 14;
  const bottomPad = 24;
  const rowPitch = 76;
  const maxColRows = Math.max(1, ...activeBuckets.map((b) => b.items.length));
  const contentHeight = maxColRows * rowPitch;

  const columns: BoundaryGraphColumn[] = activeBuckets.map((bucket, colIdx) => {
    const title =
      colCount === 3
        ? bucket.role === 'source'
          ? 'SOURCE SUBSYSTEMS'
          : bucket.role === 'hub'
            ? 'BRIDGE / HUB'
            : 'TARGET SUBSYSTEMS'
        : colCount === 2
          ? colIdx === 0
            ? bucket.role === 'hub'
              ? 'BRIDGE / HUB'
              : 'FROM SUBSYSTEM'
            : bucket.role === 'hub'
              ? 'BRIDGE / HUB'
              : 'TO SUBSYSTEM'
          : 'SUBSYSTEM';
    return {
      role: bucket.role,
      title,
      centerX: colXs[colIdx] + nodeW / 2,
    };
  });

  const nodes: SubsystemNode[] = [];
  const nodeByKey = new Map<string, SubsystemNode>();

  activeBuckets.forEach((bucket, colIdx) => {
    const x = colXs[colIdx];
    const colOffset = ((maxColRows - bucket.items.length) * rowPitch) / 2;
    bucket.items.forEach((raw, rowIdx) => {
      const y = headerH + topPad + colOffset + rowIdx * rowPitch;
      const node: SubsystemNode = {
        key: raw.key,
        label: raw.label,
        role: bucket.role,
        colIndex: colIdx,
        inDegree: raw.inDegree,
        outDegree: raw.outDegree,
        x,
        y,
        w: nodeW,
        h: nodeH,
        cy: y + nodeH / 2,
      };
      nodes.push(node);
      nodeByKey.set(node.key, node);
    });
  });

  // Track port slots per node and parallel edge counts per unordered node pair
  const outTotal = new Map<string, number>();
  const inTotal = new Map<string, number>();
  const pairTotal = new Map<string, number>();

  for (const bnd of boundaries) {
    const sk = normalizeKey(bnd.from);
    const tk = normalizeKey(bnd.to);
    outTotal.set(sk, (outTotal.get(sk) ?? 0) + 1);
    inTotal.set(tk, (inTotal.get(tk) ?? 0) + 1);
    const pairKey = [sk, tk].sort().join('::');
    pairTotal.set(pairKey, (pairTotal.get(pairKey) ?? 0) + 1);
  }

  const outUsed = new Map<string, number>();
  const inUsed = new Map<string, number>();
  const pairUsed = new Map<string, number>();
  const placedPills: Array<{ x: number; y: number; w: number }> = [];

  let maxY = headerH + topPad + contentHeight + bottomPad;
  let skipBypassIdx = 0;

  const portOffset = (idx: number, total: number) => {
    if (total <= 1) return 0;
    const step = Math.min(10, 24 / (total - 1));
    return (idx - (total - 1) / 2) * step;
  };

  const edges: RoutedBoundaryEdge[] = [];

  for (const bnd of boundaries) {
    const sk = normalizeKey(bnd.from);
    const tk = normalizeKey(bnd.to);
    const srcNode = nodeByKey.get(sk);
    const tgtNode = nodeByKey.get(tk);
    if (!srcNode || !tgtNode) continue;

    const outIdx = outUsed.get(sk) ?? 0;
    outUsed.set(sk, outIdx + 1);
    const inIdx = inUsed.get(tk) ?? 0;
    inUsed.set(tk, inIdx + 1);

    const pairKey = [sk, tk].sort().join('::');
    const pIdx = pairUsed.get(pairKey) ?? 0;
    pairUsed.set(pairKey, pIdx + 1);
    const pCount = pairTotal.get(pairKey) ?? 1;

    const outOff = portOffset(outIdx, outTotal.get(sk) ?? 1);
    const inOff = portOffset(inIdx, inTotal.get(tk) ?? 1);

    const displayProtocol = truncateGraphLabel(bnd.protocol, maxProtocolChars);
    const pillW = Math.min(maxPillW, Math.max(88, displayProtocol.length * 6.8 + 24));

    let straightLine: RoutedBoundaryEdge['straightLine'] = null;
    let pathD = '';
    let pillX = svgWidth / 2;
    let pillY = srcNode.cy;

    if (tgtNode.colIndex === srcNode.colIndex + 1) {
      const x1 = srcNode.x + srcNode.w;
      const y1 = srcNode.cy + outOff;
      const x2 = tgtNode.x - 6;
      const y2 = tgtNode.cy + inOff;

      if (Math.abs(y1 - y2) < 1 && pCount === 1) {
        straightLine = { x1, y1, x2, y2 };
        pathD = `M ${x1} ${y1} L ${x2} ${y2}`;
        pillX = (x1 + x2) / 2;
        pillY = y1;
      } else {
        const dx = x2 - x1;
        const spread = pCount > 1 ? (pIdx - (pCount - 1) / 2) * 34 : 0;
        const c1x = x1 + dx * 0.44;
        const c1y = y1 + spread;
        const c2x = x2 - dx * 0.44;
        const c2y = y2 + spread;
        pathD = `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`;
        pillX = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2;
        pillY = 0.125 * y1 + 0.375 * c1y + 0.375 * c2y + 0.125 * y2;
      }
    } else if (tgtNode.colIndex > srcNode.colIndex + 1) {
      // Long-span edge skipping the middle Hub column: arc cleanly beneath the Hub column
      const x1 = srcNode.x + srcNode.w;
      const y1 = srcNode.cy + outOff;
      const x2 = tgtNode.x - 6;
      const y2 = tgtNode.cy + inOff;
      const bypassY = headerH + topPad + contentHeight + 16 + skipBypassIdx * 34;
      skipBypassIdx += 1;
      pathD = `M ${x1} ${y1} C ${x1 + 96} ${bypassY}, ${x2 - 96} ${bypassY}, ${x2} ${y2}`;
      pillX = (x1 + x2) / 2;
      pillY = 0.125 * y1 + 0.75 * bypassY + 0.125 * y2;
    } else if (tgtNode.colIndex < srcNode.colIndex) {
      // Backward edge (e.g., feedback / reconciliation loop)
      const x1 = srcNode.x;
      const y1 = srcNode.cy + 10;
      const x2 = tgtNode.x + tgtNode.w + 6;
      const y2 = tgtNode.cy + 10;
      const arcY = Math.max(y1, y2) + 34 + pIdx * 24;
      pathD = `M ${x1} ${y1} C ${x1 - 56} ${arcY}, ${x2 + 56} ${arcY}, ${x2} ${y2}`;
      pillX = (x1 + x2) / 2;
      pillY = 0.125 * y1 + 0.75 * arcY + 0.125 * y2;
    } else if (srcNode.key === tgtNode.key) {
      // Self-loop above the node
      const x1 = srcNode.x + srcNode.w * 0.32;
      const y1 = srcNode.y;
      const x2 = srcNode.x + srcNode.w * 0.68;
      const y2 = srcNode.y - 4;
      const loopY = Math.max(headerH + 4, srcNode.y - 38);
      pathD = `M ${x1} ${y1} C ${x1 - 12} ${loopY}, ${x2 + 12} ${loopY}, ${x2} ${y2}`;
      pillX = srcNode.x + srcNode.w / 2;
      pillY = Math.max(headerH + 14, loopY + 6);
    } else {
      // Same-column edge between distinct nodes: bow gently to the right
      const x1 = srcNode.x + srcNode.w;
      const y1 = srcNode.cy;
      const x2 = tgtNode.x + tgtNode.w + 6;
      const y2 = tgtNode.cy;
      const bowX = Math.min(svgWidth - 20, x1 + 64 + pIdx * 24);
      pathD = `M ${x1} ${y1} C ${bowX} ${y1}, ${bowX} ${y2}, ${x2} ${y2}`;
      pillX = bowX;
      pillY = (y1 + y2) / 2;
    }

    // Clamp pillX within viewport and nudge pillY to prevent overlapping pills
    pillX = Math.max(pillW / 2 + 8, Math.min(svgWidth - pillW / 2 - 8, pillX));
    while (
      placedPills.some(
        (p) => Math.abs(p.x - pillX) < (p.w + pillW) / 2 + 6 && Math.abs(p.y - pillY) < 26
      )
    ) {
      pillY += 28;
    }
    placedPills.push({ x: pillX, y: pillY, w: pillW });
    maxY = Math.max(maxY, pillY + 22);

    edges.push({
      boundary: bnd,
      straightLine,
      pathD,
      pillX,
      pillY,
      pillW,
      displayProtocol,
    });
  }

  return {
    svgWidth,
    svgHeight: Math.ceil(maxY),
    columns,
    nodes,
    edges,
  };
}
