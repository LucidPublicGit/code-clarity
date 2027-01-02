import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FileCode2,
  Flag,
  Network,
  Table2,
} from 'lucide-react';
import type { ClarityDocument, CodeFile } from '@shared/schema';
import {
  buildCrossFileImpactGraph,
  formatFileRiskCountLabel,
  type ImpactGraphLayer,
  type RelatedFileRelation,
} from '@shared/reviewGuidance';
import { baseName, dirName } from '@shared/pathUtils';

export interface CrossFileImpactGraphProps {
  doc: ClarityDocument;
  checkedFileIds?: Set<string>;
  needsFollowUpFileIds?: Set<string>;
  onJumpToFile: (fileId: string) => void;
  compact?: boolean;
  className?: string;
}

type LayerKey = ImpactGraphLayer;
type ViewMode = 'graph' | 'table';

interface LayerMeta {
  key: LayerKey;
  label: string;
  columnTitle: string;
  accent: string;
  border: string;
  soft: string;
}

const LAYER_ORDER: LayerKey[] = ['core', 'wiring', 'config', 'test'];

const LAYER_META: Record<LayerKey, LayerMeta> = {
  core: {
    key: 'core',
    label: 'Core Logic',
    columnTitle: 'CORE LOGIC',
    accent: 'var(--cc-accent)',
    border: 'var(--cc-accent-border)',
    soft: 'var(--cc-accent-soft)',
  },
  wiring: {
    key: 'wiring',
    label: 'Wiring & Headers',
    columnTitle: 'WIRING & HEADERS',
    accent: 'var(--cc-violet)',
    border: 'var(--cc-violet-border)',
    soft: 'var(--cc-violet-soft)',
  },
  config: {
    key: 'config',
    label: 'Config',
    columnTitle: 'CONFIG',
    accent: 'var(--cc-signal)',
    border: 'var(--cc-signal-border)',
    soft: 'var(--cc-signal-soft)',
  },
  test: {
    key: 'test',
    label: 'Tests',
    columnTitle: 'TESTS',
    accent: 'var(--cc-positive)',
    border: 'var(--cc-positive-border)',
    soft: 'var(--cc-positive-soft)',
  },
};

interface RelationStyle {
  label: string;
  stroke: string;
  dashed: string | undefined;
  hasArrow: boolean;
}

const RELATION_STYLE: Record<RelatedFileRelation, RelationStyle> = {
  imports: {
    label: 'Imports',
    stroke: 'var(--cc-accent)',
    dashed: undefined,
    hasArrow: true,
  },
  'test-counterpart': {
    label: 'Test pair',
    stroke: 'var(--cc-positive)',
    dashed: undefined,
    hasArrow: false,
  },
  'header-impl': {
    label: 'Header / impl',
    stroke: 'var(--cc-violet)',
    dashed: undefined,
    hasArrow: false,
  },
  'shared-boundary': {
    label: 'Shared boundary',
    stroke: 'var(--cc-signal)',
    dashed: '5 4',
    hasArrow: false,
  },
  'shared-concept': {
    label: 'Shared concept',
    stroke: 'var(--cc-text-muted)',
    dashed: '4 4',
    hasArrow: false,
  },
  'same-module': {
    label: 'Same module',
    stroke: 'var(--cc-text-faint)',
    dashed: '2.5 3.5',
    hasArrow: false,
  },
};

interface GraphFileNode {
  file: CodeFile;
  fileName: string;
  dirPath: string;
  layer: LayerKey;
  criticalRiskCount: number;
  todoCount: number;
  hasTodo: boolean;
  churn: number;
  colIndex: number;
  rowIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
  cy: number;
}

interface GraphColumn {
  layer: LayerKey;
  meta: LayerMeta;
  centerX: number;
  fileCount: number;
}

interface GraphEdge {
  id: string;
  fromId: string;
  toId: string;
  relation: RelatedFileRelation;
  label: string;
  score: number;
  pathD: string;
}

interface NeighborSummary {
  fileId: string;
  fileName: string;
  relation: RelatedFileRelation;
  label: string;
}

function truncateMiddleOrEnd(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 4) return text.slice(0, maxChars);
  return `${text.slice(0, maxChars - 1)}…`;
}

function computePortOffset(idx: number, total: number, maxSpan: number): number {
  if (total <= 1) return 0;
  const step = Math.min(8, maxSpan / (total - 1));
  return (idx - (total - 1) / 2) * step;
}

export function CrossFileImpactGraph({
  doc,
  checkedFileIds,
  needsFollowUpFileIds,
  onJumpToFile,
  compact = false,
  className = '',
}: CrossFileImpactGraphProps) {
  const svgIdPrefix = useId().replace(/:/g, '');
  const [viewMode, setViewMode] = useState<ViewMode>('graph');
  const [hoveredFileId, setHoveredFileId] = useState<string | null>(null);
  const [focusedFileId, setFocusedFileId] = useState<string | null>(null);
  const [rovingFileId, setRovingFileId] = useState<string | null>(null);
  const nodeRefs = useRef<Map<string, SVGGElement>>(new Map());

  const layout = useMemo(() => {
    const sharedGraph = buildCrossFileImpactGraph(doc);
    const fileById = new Map<string, CodeFile>();
    for (const file of doc.files) {
      fileById.set(file.id, file);
    }

    const buckets = new Map<LayerKey, typeof sharedGraph.nodes>();
    for (const key of LAYER_ORDER) {
      const layerNodes = [...sharedGraph.layers[key]];
      // Sort within each layer: critical risk desc, churn desc, path asc
      layerNodes.sort((a, b) => {
        const riskDiff = b.criticalRiskCount - a.criticalRiskCount;
        if (riskDiff !== 0) return riskDiff;
        const churnDiff = b.churn - a.churn;
        if (churnDiff !== 0) return churnDiff;
        return a.path.localeCompare(b.path);
      });
      buckets.set(key, layerNodes);
    }

    const activeLayers = LAYER_ORDER.filter((key) => (buckets.get(key)?.length ?? 0) > 0);
    const colCount = activeLayers.length;

    const nodeW = compact
      ? colCount >= 4
        ? 194
        : colCount === 3
          ? 216
          : 244
      : colCount >= 4
        ? 212
        : colCount === 3
          ? 236
          : 264;
    const nodeH = compact ? 48 : 56;
    const rowPitch = compact ? 62 : 72;
    const colGap = compact ? (colCount >= 4 ? 54 : 70) : colCount >= 4 ? 66 : 84;
    const padX = 24;
    const rightGutter = 28;
    const headerH = 34;
    const topPad = 14;
    const bottomPad = 24;

    const minWidth = compact ? 520 : 600;
    const naturalWidth =
      padX + colCount * nodeW + Math.max(0, colCount - 1) * colGap + padX + rightGutter;
    const svgWidth = Math.max(minWidth, naturalWidth);

    const colXs: number[] = [];
    if (colCount === 1) {
      colXs.push(Math.round((svgWidth - nodeW) / 2));
    } else if (colCount > 1) {
      const totalSpan = colCount * nodeW + (colCount - 1) * colGap;
      const startX = Math.max(padX, Math.round((svgWidth - rightGutter - totalSpan) / 2));
      for (let c = 0; c < colCount; c++) {
        colXs.push(startX + c * (nodeW + colGap));
      }
    }

    const maxRows = Math.max(1, ...activeLayers.map((k) => buckets.get(k)?.length ?? 0));
    const columns: GraphColumn[] = [];
    const nodes: GraphFileNode[] = [];
    const nodeById = new Map<string, GraphFileNode>();

    activeLayers.forEach((layer, colIdx) => {
      const layerNodes = buckets.get(layer) ?? [];
      const x = colXs[colIdx];
      columns.push({
        layer,
        meta: LAYER_META[layer],
        centerX: x + nodeW / 2,
        fileCount: layerNodes.length,
      });

      layerNodes.forEach((sharedNode, rowIdx) => {
        const file = fileById.get(sharedNode.fileId);
        if (!file) return;
        const y = headerH + topPad + rowIdx * rowPitch;
        const node: GraphFileNode = {
          file,
          fileName: baseName(sharedNode.path) || sharedNode.path,
          dirPath: dirName(sharedNode.path),
          layer: sharedNode.layer,
          criticalRiskCount: sharedNode.criticalRiskCount,
          todoCount: sharedNode.todoCount,
          hasTodo: sharedNode.hasTodo,
          churn: sharedNode.churn,
          colIndex: colIdx,
          rowIndex: rowIdx,
          x,
          y,
          w: nodeW,
          h: nodeH,
          cy: y + nodeH / 2,
        };
        nodes.push(node);
        nodeById.set(sharedNode.fileId, node);
      });
    });

    // Consume deduplicated cross-file edges from buildCrossFileImpactGraph(doc)
    interface OrientedEdge {
      id: string;
      fromId: string;
      toId: string;
      relation: RelatedFileRelation;
      label: string;
      score: number;
    }

    const neighborsByFileId = new Map<string, NeighborSummary[]>();
    for (const node of nodes) {
      neighborsByFileId.set(node.file.id, []);
    }

    const orientedEdges: OrientedEdge[] = [];
    for (const sharedEdge of sharedGraph.edges) {
      const srcNode = nodeById.get(sharedEdge.sourceId);
      const tgtNode = nodeById.get(sharedEdge.targetId);
      if (!srcNode || !tgtNode) continue;

      let fromId = sharedEdge.sourceId;
      let toId = sharedEdge.targetId;

      if (sharedEdge.relation !== 'imports') {
        // Non-directed relations route cleanly left-to-right (or top-to-bottom within same column)
        const shouldFlip =
          srcNode.colIndex > tgtNode.colIndex ||
          (srcNode.colIndex === tgtNode.colIndex && srcNode.rowIndex > tgtNode.rowIndex);
        if (shouldFlip) {
          fromId = sharedEdge.targetId;
          toId = sharedEdge.sourceId;
        }
      }

      orientedEdges.push({
        id: sharedEdge.id,
        fromId,
        toId,
        relation: sharedEdge.relation,
        label: sharedEdge.label,
        score: sharedEdge.score,
      });
    }

    const incidentCounts = new Map<string, number>();
    for (const edge of orientedEdges) {
      incidentCounts.set(edge.fromId, (incidentCounts.get(edge.fromId) ?? 0) + 1);
      incidentCounts.set(edge.toId, (incidentCounts.get(edge.toId) ?? 0) + 1);

      const fromNode = nodeById.get(edge.fromId);
      const toNode = nodeById.get(edge.toId);
      if (fromNode && toNode) {
        neighborsByFileId.get(edge.fromId)?.push({
          fileId: toNode.file.id,
          fileName: toNode.fileName,
          relation: edge.relation,
          label: edge.label,
        });
        neighborsByFileId.get(edge.toId)?.push({
          fileId: fromNode.file.id,
          fileName: fromNode.fileName,
          relation: edge.relation,
          label: edge.label,
        });
      }
    }

    const usedPorts = new Map<string, number>();
    const nextPortOffset = (fileId: string): number => {
      const idx = usedPorts.get(fileId) ?? 0;
      usedPorts.set(fileId, idx + 1);
      return computePortOffset(idx, incidentCounts.get(fileId) ?? 1, nodeH * 0.45);
    };

    const contentBottom = headerH + topPad + (maxRows - 1) * rowPitch + nodeH;
    let maxY = contentBottom + bottomPad;
    let longSpanCounter = 0;

    const edges: GraphEdge[] = [];
    for (const raw of orientedEdges) {
      const src = nodeById.get(raw.fromId);
      const tgt = nodeById.get(raw.toId);
      if (!src || !tgt) continue;

      const srcOff = nextPortOffset(src.file.id);
      const tgtOff = nextPortOffset(tgt.file.id);
      const hasArrow = RELATION_STYLE[raw.relation].hasArrow;
      const arrowPad = hasArrow ? 6 : 2;
      const colDiff = tgt.colIndex - src.colIndex;
      let pathD = '';

      if (colDiff === 0) {
        // Same-column arc along the right gutter of that column
        const x1 = src.x + src.w;
        const y1 = src.cy + srcOff;
        const x2 = tgt.x + tgt.w + (hasArrow ? 4 : 0);
        const y2 = tgt.cy + tgtOff;
        const rowDelta = Math.abs(tgt.rowIndex - src.rowIndex);
        const bow = Math.min(26, 14 + rowDelta * 4);
        const cx = x1 + bow;
        pathD = `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
      } else {
        // Anchor on the facing edges so left-to-right and right-to-left arrows enter cleanly
        const goingRight = colDiff > 0;
        const x1 = goingRight ? src.x + src.w : src.x;
        const y1 = src.cy + srcOff;
        const x2 = goingRight ? tgt.x - arrowPad : tgt.x + tgt.w + arrowPad;
        const y2 = tgt.cy + tgtOff;
        const dx = x2 - x1;

        if (Math.abs(colDiff) === 1) {
          // Adjacent columns: crisp horizontal S-curve
          pathD = `M ${x1} ${y1} C ${x1 + dx * 0.45} ${y1}, ${x2 - dx * 0.45} ${y2}, ${x2} ${y2}`;
        } else {
          // Non-adjacent columns: gentle arc beneath/above to avoid slicing through intermediate labels
          const midY = (y1 + y2) / 2;
          const arcDirection = longSpanCounter % 2 === 0 ? 1 : -1;
          const arcMagnitude = 28 + Math.min(36, Math.floor(longSpanCounter / 2) * 12);
          longSpanCounter += 1;
          const ctrlY = Math.max(headerH + 8, midY + arcDirection * arcMagnitude);
          pathD = `M ${x1} ${y1} C ${x1 + dx * 0.3} ${ctrlY}, ${x2 - dx * 0.3} ${ctrlY}, ${x2} ${y2}`;
          maxY = Math.max(maxY, ctrlY + 18);
        }
      }

      edges.push({
        id: raw.id,
        fromId: raw.fromId,
        toId: raw.toId,
        relation: raw.relation,
        label: raw.label,
        score: raw.score,
        pathD,
      });
    }

    const totalCriticalRiskFiles = nodes.filter((n) => n.criticalRiskCount > 0).length;

    return {
      svgWidth,
      svgHeight: Math.ceil(maxY),
      columns,
      nodes,
      nodeById,
      edges,
      neighborsByFileId,
      totalCriticalRiskFiles,
    };
  }, [doc, compact]);

  const nodeIds = useMemo(() => layout.nodes.map((n) => n.file.id), [layout.nodes]);
  const activeRovingFileId =
    rovingFileId && nodeIds.includes(rovingFileId) ? rovingFileId : (nodeIds[0] ?? null);

  const activeFileId = hoveredFileId ?? focusedFileId;
  const activeNode = activeFileId ? layout.nodeById.get(activeFileId) ?? null : null;

  const { connectedFileIds, connectedEdgeIds } = useMemo(() => {
    const fileIds = new Set<string>();
    const edgeIds = new Set<string>();
    if (!activeFileId) {
      return { connectedFileIds: fileIds, connectedEdgeIds: edgeIds };
    }
    fileIds.add(activeFileId);
    for (const edge of layout.edges) {
      if (edge.fromId === activeFileId || edge.toId === activeFileId) {
        edgeIds.add(edge.id);
        fileIds.add(edge.fromId);
        fileIds.add(edge.toId);
      }
    }
    return { connectedFileIds: fileIds, connectedEdgeIds: edgeIds };
  }, [activeFileId, layout.edges]);

  const arrowMarkerId = `${svgIdPrefix}-import-arrow`;

  const handleContainerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && (hoveredFileId || focusedFileId)) {
      e.preventDefault();
      setHoveredFileId(null);
      setFocusedFileId(null);
      if (document.activeElement instanceof SVGElement) {
        document.activeElement.blur();
      }
    }
  };

  const handleNodeKeyDown = (e: KeyboardEvent<SVGGElement>, fileId: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      onJumpToFile(fileId);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setHoveredFileId(null);
      setFocusedFileId(null);
      e.currentTarget.blur();
    } else if (nodeIds.length > 0) {
      const currentIdx = nodeIds.indexOf(fileId);
      if (currentIdx === -1) return;

      let nextIdx: number | null = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        nextIdx = (currentIdx + 1) % nodeIds.length;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        nextIdx = (currentIdx - 1 + nodeIds.length) % nodeIds.length;
      } else if (e.key === 'Home') {
        nextIdx = 0;
      } else if (e.key === 'End') {
        nextIdx = nodeIds.length - 1;
      }

      if (nextIdx !== null) {
        e.preventDefault();
        e.stopPropagation();
        const nextId = nodeIds[nextIdx];
        setRovingFileId(nextId);
        setFocusedFileId(nextId);
        nodeRefs.current.get(nextId)?.focus();
      }
    }
  };

  const getReviewStatus = (fileId: string): {
    label: string;
    tone: 'positive' | 'signal' | 'muted';
    isChecked: boolean;
    needsFollowUp: boolean;
  } => {
    const isChecked = Boolean(checkedFileIds?.has(fileId));
    const needsFollowUp = Boolean(needsFollowUpFileIds?.has(fileId));
    if (needsFollowUp && isChecked) {
      return {
        label: 'Reviewed · Follow-up',
        tone: 'signal',
        isChecked: true,
        needsFollowUp: true,
      };
    }
    if (needsFollowUp) {
      return {
        label: 'Follow-up',
        tone: 'signal',
        isChecked: false,
        needsFollowUp: true,
      };
    }
    if (isChecked) {
      return {
        label: 'Reviewed',
        tone: 'positive',
        isChecked: true,
        needsFollowUp: false,
      };
    }
    return {
      label: 'Unreviewed',
      tone: 'muted',
      isChecked: false,
      needsFollowUp: false,
    };
  };

  if (doc.files.length === 0) {
    return (
      <div
        className={`rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-5 text-center space-y-1.5 ${className}`}
      >
        <div className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)]">
          <Network className="w-4 h-4" aria-hidden="true" />
        </div>
        <p className="text-xs font-medium text-[var(--cc-text-primary)]">
          No changed files to map
        </p>
        <p className="text-[11px] text-[var(--cc-text-muted)]">
          Add files to this change to inspect cross-file dependencies and impact.
        </p>
      </div>
    );
  }

  const maxCharsForName = compact ? 20 : 23;
  const maxCharsForDir = compact ? 22 : 25;

  const activeNeighbors = activeNode ? layout.neighborsByFileId.get(activeNode.file.id) ?? [] : [];
  const activeStatus = activeNode ? getReviewStatus(activeNode.file.id) : null;

  return (
    <section
      aria-label="Cross-File Impact Graph"
      onKeyDown={handleContainerKeyDown}
      className={`rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] ${
        compact ? 'p-3 space-y-2' : 'p-4 space-y-3'
      } ${className}`}
    >
      {/* Header & View Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="cc-eyebrow">Cross-File Impact Map</span>
          <span className="font-mono text-[10.5px] text-[var(--cc-text-muted)]">
            {layout.nodes.length} file{layout.nodes.length === 1 ? '' : 's'} ·{' '}
            {layout.edges.length} link{layout.edges.length === 1 ? '' : 's'}
            {layout.totalCriticalRiskFiles > 0
              ? ` · ${layout.totalCriticalRiskFiles} with open risks`
              : ''}
          </span>
        </div>

        <div
          role="group"
          aria-label="Impact map display mode"
          className="inline-flex items-center rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-code)] p-0.5"
        >
          <button
            type="button"
            aria-pressed={viewMode === 'graph'}
            onClick={() => setViewMode('graph')}
            className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
              viewMode === 'graph'
                ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-strong)]'
                : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] border border-transparent'
            }`}
          >
            <Network className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Graph</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'table'}
            onClick={() => setViewMode('table')}
            className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
              viewMode === 'table'
                ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-strong)]'
                : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] border border-transparent'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Table</span>
          </button>
        </div>
      </div>

      {/* Legend (Graph mode) */}
      {viewMode === 'graph' && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[10.5px] font-mono text-[var(--cc-text-muted)]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true">
                <line
                  x1="0"
                  y1="4"
                  x2="13"
                  y2="4"
                  stroke="var(--cc-accent)"
                  strokeWidth="1.75"
                />
                <path d="M 12 1.2 L 17 4 L 12 6.8 z" fill="var(--cc-accent)" />
              </svg>
              Imports
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block w-3.5 h-0.5 rounded-full"
                style={{ backgroundColor: 'var(--cc-positive)' }}
                aria-hidden="true"
              />
              Test pair
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block w-3.5 h-0.5 rounded-full"
                style={{ backgroundColor: 'var(--cc-violet)' }}
                aria-hidden="true"
              />
              Header / impl
            </span>
            <span className="inline-flex items-center gap-1.5">
              <svg width="16" height="6" viewBox="0 0 16 6" aria-hidden="true">
                <line
                  x1="0"
                  y1="3"
                  x2="16"
                  y2="3"
                  stroke="var(--cc-text-muted)"
                  strokeWidth="1.5"
                  strokeDasharray="3.5 2.5"
                />
              </svg>
              Shared context
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2 h-2 rounded-full border"
                style={{
                  borderColor: 'var(--cc-danger)',
                  backgroundColor: 'var(--cc-danger-soft)',
                }}
                aria-hidden="true"
              />
              Risk heat
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: 'var(--cc-positive)' }}
                aria-hidden="true"
              />
              Reviewed
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: 'var(--cc-followup, var(--cc-signal))' }}
                aria-hidden="true"
              />
              Follow-up
            </span>
          </div>
        </div>
      )}

      {/* Interactive Layered SVG Graph */}
      {viewMode === 'graph' ? (
        <>
          <div
            className={`rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] overflow-auto ${
              compact ? 'max-h-[380px]' : 'max-h-[540px]'
            }`}
          >
            <svg
              viewBox={`0 0 ${layout.svgWidth} ${layout.svgHeight}`}
              role="group"
              aria-label={`Cross-file impact graph with ${layout.nodes.length} changed files across ${layout.columns.length} architectural layers and ${layout.edges.length} cross-file links. Use Arrow keys to navigate file nodes and Enter or Space to open a file in the Diff Browser.`}
              className="w-full min-w-[540px] h-auto block"
            >
              <title>
                {`Cross-File Impact Map (${layout.nodes.length} files, ${layout.edges.length} links)`}
              </title>
              <defs>
                <marker
                  id={arrowMarkerId}
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--cc-accent)" />
                </marker>
              </defs>

              {/* Architectural Layer Column Headers */}
              {layout.columns.map((col) => (
                <g key={col.layer}>
                  <text
                    x={col.centerX}
                    y={18}
                    textAnchor="middle"
                    fill={col.meta.accent}
                    fontSize="10"
                    fontWeight="600"
                    fontFamily="var(--font-mono)"
                    letterSpacing="0.08em"
                  >
                    {`${col.meta.columnTitle} (${col.fileCount})`}
                  </text>
                  <line
                    x1={col.centerX - 38}
                    y1={25}
                    x2={col.centerX + 38}
                    y2={25}
                    stroke={col.meta.border}
                    strokeWidth="1.25"
                    opacity={0.75}
                  />
                </g>
              ))}

              {/* Cross-File Relation Edges Layer */}
              <g aria-hidden="true">
                {layout.edges.map((edge) => {
                  const style = RELATION_STYLE[edge.relation];
                  const isConnected = !activeFileId || connectedEdgeIds.has(edge.id);
                  const isHighlighted = Boolean(activeFileId && connectedEdgeIds.has(edge.id));
                  const baseOpacity =
                    edge.relation === 'imports' ||
                    edge.relation === 'test-counterpart' ||
                    edge.relation === 'header-impl'
                      ? 0.72
                      : 0.45;
                  const edgeOpacity = activeFileId ? (isConnected ? 0.96 : 0.12) : baseOpacity;

                  return (
                    <path
                      key={edge.id}
                      d={edge.pathD}
                      data-edge-from={edge.fromId}
                      data-edge-to={edge.toId}
                      data-relation={edge.relation}
                      fill="none"
                      stroke={style.stroke}
                      strokeWidth={isHighlighted ? 2.25 : 1.5}
                      strokeDasharray={style.dashed}
                      strokeLinecap="round"
                      markerEnd={style.hasArrow ? `url(#${arrowMarkerId})` : undefined}
                      opacity={edgeOpacity}
                      style={{ transition: 'opacity 150ms ease, stroke-width 150ms ease' }}
                    >
                      <title>{edge.label}</title>
                    </path>
                  );
                })}
              </g>

              {/* File Nodes Layer */}
              {layout.nodes.map((node) => {
                const layerMeta = LAYER_META[node.layer];
                const status = getReviewStatus(node.file.id);
                const isHovered = hoveredFileId === node.file.id;
                const isFocused = focusedFileId === node.file.id;
                const isActive = activeFileId === node.file.id;
                const isNeighbor = Boolean(
                  activeFileId && !isActive && connectedFileIds.has(node.file.id)
                );
                const isDimmed = Boolean(activeFileId && !connectedFileIds.has(node.file.id));
                const neighborCount = (layout.neighborsByFileId.get(node.file.id) ?? []).length;

                const hasRisk = node.criticalRiskCount > 0;
                const riskColor = node.hasTodo ? 'var(--cc-danger)' : 'var(--cc-signal)';
                const riskSoft = node.hasTodo ? 'var(--cc-danger-soft)' : 'var(--cc-signal-soft)';
                const riskBorder = node.hasTodo
                  ? 'var(--cc-danger-border)'
                  : 'var(--cc-signal-border)';
                const riskBadgeText = formatFileRiskCountLabel(
                  node.criticalRiskCount,
                  node.todoCount
                );
                const riskBadgeWidth = Math.max(54, riskBadgeText.length * 6 + 20);

                const riskAria = hasRisk
                  ? `${node.criticalRiskCount} critical risk${node.criticalRiskCount === 1 ? '' : 's'} (${node.hasTodo ? 'TODO' : 'open'})`
                  : 'no critical risks';

                const ariaLabel = `${node.fileName}, ${layerMeta.label} layer, +${node.file.additions} -${node.file.deletions}, ${riskAria}, ${status.label}, ${neighborCount} related file${neighborCount === 1 ? '' : 's'}. Open in Diff Browser`;

                const badgeReserve =
                  (hasRisk ? riskBadgeWidth + 6 : 0) +
                  (status.isChecked ? 16 : 0) +
                  (status.needsFollowUp ? 16 : 0);
                const nameLimit = Math.max(
                  10,
                  maxCharsForName - Math.ceil(badgeReserve / 8)
                );

                // Compute right-aligned status indicator coordinates
                let rightCursor = node.x + node.w - 10;
                const riskBadgeCenterX = hasRisk ? rightCursor - riskBadgeWidth / 2 : null;
                if (hasRisk) rightCursor -= riskBadgeWidth + 4;
                const followUpCenterX = status.needsFollowUp ? rightCursor - 6 : null;
                if (status.needsFollowUp) rightCursor -= 16;
                const checkedCenterX = status.isChecked ? rightCursor - 6 : null;

                return (
                  <g
                    key={node.file.id}
                    ref={(el) => {
                      if (el) nodeRefs.current.set(node.file.id, el);
                      else nodeRefs.current.delete(node.file.id);
                    }}
                    role="button"
                    tabIndex={activeRovingFileId === node.file.id ? 0 : -1}
                    aria-label={ariaLabel}
                    data-file-node={node.file.id}
                    data-layer={node.layer}
                    data-risk-count={node.criticalRiskCount}
                    className="cursor-pointer outline-none"
                    opacity={isDimmed ? 0.28 : 1}
                    style={{ transition: 'opacity 150ms ease' }}
                    onClick={() => {
                      setRovingFileId(node.file.id);
                      onJumpToFile(node.file.id);
                    }}
                    onKeyDown={(e) => handleNodeKeyDown(e, node.file.id)}
                    onMouseEnter={() => setHoveredFileId(node.file.id)}
                    onMouseLeave={() =>
                      setHoveredFileId((cur) => (cur === node.file.id ? null : cur))
                    }
                    onFocus={() => {
                      setRovingFileId(node.file.id);
                      setFocusedFileId(node.file.id);
                    }}
                    onBlur={() =>
                      setFocusedFileId((cur) => (cur === node.file.id ? null : cur))
                    }
                  >
                    <title>{`${node.file.path} (${layerMeta.label} · +${node.file.additions}/-${node.file.deletions} · ${riskAria} · ${status.label}) — Click to open in Diff Browser`}</title>

                    {/* Risk-Heat Ring */}
                    {hasRisk && (
                      <rect
                        x={node.x - 2.5}
                        y={node.y - 2.5}
                        width={node.w + 5}
                        height={node.h + 5}
                        rx={12}
                        fill="none"
                        stroke={riskColor}
                        strokeWidth={node.hasTodo ? 2 : 1.5}
                        opacity={isActive ? 0.95 : 0.72}
                      />
                    )}

                    {/* WCAG 2.2 SC 2.4.13 High-Contrast Focus Indicator */}
                    {isFocused && (
                      <rect
                        x={node.x - 5}
                        y={node.y - 5}
                        width={node.w + 10}
                        height={node.h + 10}
                        rx={14}
                        fill="none"
                        stroke="var(--cc-focus-ring)"
                        strokeWidth={2.5}
                      />
                    )}

                    {/* Node Card Body */}
                    <rect
                      x={node.x}
                      y={node.y}
                      width={node.w}
                      height={node.h}
                      rx={10}
                      fill={
                        isActive || isHovered
                          ? 'var(--cc-bg-elevated)'
                          : 'var(--cc-bg-surface)'
                      }
                      stroke={
                        isActive || isHovered
                          ? layerMeta.accent
                          : isNeighbor
                            ? layerMeta.accent
                            : hasRisk
                              ? riskBorder
                              : layerMeta.border
                      }
                      strokeWidth={isActive || isNeighbor ? 1.75 : 1.25}
                    />

                    {/* Architectural Layer Status Dot */}
                    <circle
                      cx={node.x + 11}
                      cy={node.y + (compact ? 15.5 : 18.5)}
                      r={3}
                      fill={layerMeta.accent}
                      aria-hidden="true"
                    />

                    {/* File Basename */}
                    <text
                      x={node.x + 19}
                      y={node.y + (compact ? 19 : 22)}
                      fill="var(--cc-text-primary)"
                      fontSize={compact ? '11' : '11.5'}
                      fontWeight="600"
                      fontFamily="var(--font-mono)"
                    >
                      {truncateMiddleOrEnd(node.fileName, Math.max(9, nameLimit - 1))}
                    </text>

                    {/* Directory + Churn Sub-line */}
                    <text
                      x={node.x + 19}
                      y={node.y + (compact ? 36 : 41)}
                      fill="var(--cc-text-muted)"
                      fontSize="9.5"
                      fontFamily="var(--font-mono)"
                    >
                      {`${truncateMiddleOrEnd(node.dirPath || '.', maxCharsForDir - 11)} · +${node.file.additions}/-${node.file.deletions}`}
                    </text>

                    {/* Reviewed Checkmark Indicator */}
                    {status.isChecked && checkedCenterX !== null && (
                      <g aria-hidden="true">
                        <circle
                          cx={checkedCenterX}
                          cy={node.y + (compact ? 15 : 17)}
                          r={6.5}
                          fill="var(--cc-positive-soft)"
                          stroke="var(--cc-positive-border)"
                          strokeWidth="1"
                        />
                        <path
                          d={`M ${checkedCenterX - 3} ${node.y + (compact ? 15 : 17)} l 2 2 l 4 -4`}
                          fill="none"
                          stroke="var(--cc-positive)"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </g>
                    )}

                    {/* Follow-Up Indicator */}
                    {status.needsFollowUp && followUpCenterX !== null && (
                      <g aria-hidden="true">
                        <circle
                          cx={followUpCenterX}
                          cy={node.y + (compact ? 15 : 17)}
                          r={6.5}
                          fill="var(--cc-signal-soft)"
                          stroke="var(--cc-signal-border)"
                          strokeWidth="1"
                        />
                        <circle
                          cx={followUpCenterX}
                          cy={node.y + (compact ? 15 : 17)}
                          r={2.5}
                          fill="var(--cc-followup, var(--cc-signal))"
                        />
                      </g>
                    )}

                    {/* Risk Count Badge */}
                    {hasRisk && riskBadgeCenterX !== null && (() => {
                      const pillLeft = riskBadgeCenterX - riskBadgeWidth / 2;
                      const pillTop = node.y + (compact ? 7 : 9);
                      const pillMidY = pillTop + 8;
                      const iconCx = pillLeft + 8;
                      return (
                        <g role="img" aria-label={riskAria}>
                          <rect
                            x={pillLeft}
                            y={pillTop}
                            width={riskBadgeWidth}
                            height={16}
                            rx={8}
                            fill={riskSoft}
                            stroke={riskBorder}
                            strokeWidth="1"
                          />
                          {node.hasTodo ? (
                            <polygon
                              points={`${iconCx},${pillMidY - 3.2} ${iconCx + 3.2},${pillMidY} ${iconCx},${pillMidY + 3.2} ${iconCx - 3.2},${pillMidY}`}
                              fill={riskColor}
                              aria-hidden="true"
                            />
                          ) : (
                            <circle
                              cx={iconCx}
                              cy={pillMidY}
                              r={2.8}
                              fill="none"
                              stroke={riskColor}
                              strokeWidth="1.4"
                              aria-hidden="true"
                            />
                          )}
                          <text
                            x={riskBadgeCenterX + 4.5}
                            y={node.y + (compact ? 18.5 : 20.5)}
                            textAnchor="middle"
                            fill={riskColor}
                            fontSize="9"
                            fontWeight="700"
                            fontFamily="var(--font-mono)"
                          >
                            {riskBadgeText}
                          </text>
                        </g>
                      );
                    })()}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Live Summary Bar (Hover / Focus Details, dismissible on Esc or blur) */}
          <div
            role="status"
            aria-live="polite"
            className="min-h-[38px] rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
          >
            {activeNode && activeStatus ? (
              <>
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <FileCode2
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: LAYER_META[activeNode.layer].accent }}
                    aria-hidden="true"
                  />
                  <span
                    className="font-mono font-medium text-[var(--cc-text-primary)] truncate max-w-[320px] sm:max-w-[440px]"
                    title={activeNode.file.path}
                  >
                    {activeNode.file.path}
                  </span>
                  <span
                    className="px-1.5 py-0.5 rounded font-mono text-[10px] border"
                    style={{
                      color: LAYER_META[activeNode.layer].accent,
                      backgroundColor: LAYER_META[activeNode.layer].soft,
                      borderColor: LAYER_META[activeNode.layer].border,
                    }}
                  >
                    {LAYER_META[activeNode.layer].label}
                  </span>
                  <span className="font-mono text-[10.5px]">
                    <span style={{ color: 'var(--cc-positive)' }}>
                      +{activeNode.file.additions}
                    </span>
                    <span className="text-[var(--cc-text-faint)]">/</span>
                    <span style={{ color: 'var(--cc-danger)' }}>
                      -{activeNode.file.deletions}
                    </span>
                  </span>
                  {activeNode.criticalRiskCount > 0 && (
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] border"
                      style={{
                        color: activeNode.hasTodo ? 'var(--cc-danger)' : 'var(--cc-signal)',
                        backgroundColor: activeNode.hasTodo
                          ? 'var(--cc-danger-soft)'
                          : 'var(--cc-signal-soft)',
                        borderColor: activeNode.hasTodo
                          ? 'var(--cc-danger-border)'
                          : 'var(--cc-signal-border)',
                      }}
                    >
                      {activeNode.hasTodo ? (
                        <Flag className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <Clock className="w-3 h-3" aria-hidden="true" />
                      )}
                      {activeNode.criticalRiskCount} critical risk
                      {activeNode.criticalRiskCount === 1 ? '' : 's'}
                      {activeNode.hasTodo ? ' · TODO' : ' · open'}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-[10.5px] font-mono text-[var(--cc-text-muted)]">
                  <span
                    style={{
                      color:
                        activeStatus.tone === 'positive'
                          ? 'var(--cc-positive)'
                          : activeStatus.tone === 'signal'
                            ? 'var(--cc-followup, var(--cc-signal))'
                            : 'var(--cc-text-muted)',
                    }}
                  >
                    {activeStatus.label}
                  </span>
                  <span>·</span>
                  <span>
                    {activeNeighbors.length} connected file
                    {activeNeighbors.length === 1 ? '' : 's'}
                  </span>
                  <span className="hidden sm:inline text-[var(--cc-text-faint)]">
                    · Enter to open · Esc to dismiss
                  </span>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full text-[var(--cc-text-muted)]">
                <span>
                  Hover or focus any file node to trace cross-file impact. Click or press{' '}
                  <kbd className="cc-kbd">Enter</kbd> to open in Diff Browser.
                </span>
                <span className="font-mono text-[10px] text-[var(--cc-text-faint)]">
                  Switch to Table view for full keyboard grid
                </span>
              </div>
            )}
          </div>
        </>
      ) : (
        /* Accessible HTML Table Fallback */
        <div
          className={`rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] overflow-auto ${
            compact ? 'max-h-[380px]' : 'max-h-[540px]'
          }`}
        >
          <table className="w-full text-left border-collapse text-xs">
            <caption className="sr-only">
              Changed files grouped by architectural layer with churn, critical risks, review
              status, related files, and Diff Browser jump actions.
            </caption>
            <thead className="sticky top-0 z-10 bg-[var(--cc-bg-elevated)] border-b border-[var(--cc-border-default)]">
              <tr className="text-[10.5px] font-mono uppercase tracking-wider text-[var(--cc-text-muted)]">
                <th scope="col" className="px-3 py-2 font-medium">
                  Layer
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  File
                </th>
                <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                  Churn
                </th>
                <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                  Critical Risks
                </th>
                <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                  Status
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Related Files
                </th>
                <th scope="col" className="px-3 py-2 font-medium text-right whitespace-nowrap">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cc-border-subtle)]">
              {layout.nodes.map((node) => {
                const layerMeta = LAYER_META[node.layer];
                const status = getReviewStatus(node.file.id);
                const neighbors = layout.neighborsByFileId.get(node.file.id) ?? [];

                return (
                  <tr
                    key={node.file.id}
                    className="hover:bg-[var(--cc-bg-surface)] transition-colors"
                  >
                    <td className="px-3 py-2 align-top whitespace-nowrap">
                      <span
                        className="inline-flex items-center px-2 py-0.5 rounded font-mono text-[10px] border"
                        style={{
                          color: layerMeta.accent,
                          backgroundColor: layerMeta.soft,
                          borderColor: layerMeta.border,
                        }}
                      >
                        {layerMeta.label}
                      </span>
                    </td>
                    <td className="px-3 py-2 align-top">
                      <div className="font-mono font-medium text-[var(--cc-text-primary)]">
                        {node.fileName}
                      </div>
                      {node.dirPath && (
                        <div className="font-mono text-[10.5px] text-[var(--cc-text-muted)]">
                          {node.dirPath}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top font-mono text-[11px] whitespace-nowrap">
                      <span style={{ color: 'var(--cc-positive)' }}>
                        +{node.file.additions}
                      </span>
                      <span className="text-[var(--cc-text-faint)]"> / </span>
                      <span style={{ color: 'var(--cc-danger)' }}>
                        -{node.file.deletions}
                      </span>
                    </td>
                    <td className="px-3 py-2 align-top whitespace-nowrap">
                      {node.criticalRiskCount > 0 ? (
                        <span
                          aria-label={`${node.criticalRiskCount} open critical risk${node.criticalRiskCount === 1 ? '' : 's'} (${node.hasTodo ? 'TODO' : 'open'})`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10.5px] border"
                          style={{
                            color: node.hasTodo ? 'var(--cc-danger)' : 'var(--cc-signal)',
                            backgroundColor: node.hasTodo
                              ? 'var(--cc-danger-soft)'
                              : 'var(--cc-signal-soft)',
                            borderColor: node.hasTodo
                              ? 'var(--cc-danger-border)'
                              : 'var(--cc-signal-border)',
                          }}
                        >
                          {node.hasTodo ? (
                            <Flag className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <Clock className="w-3 h-3" aria-hidden="true" />
                          )}
                          {formatFileRiskCountLabel(node.criticalRiskCount, node.todoCount)}
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] text-[var(--cc-text-faint)]">
                          0
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top whitespace-nowrap">
                      <span
                        className="inline-flex items-center gap-1 text-[11px] font-medium"
                        style={{
                          color:
                            status.tone === 'positive'
                              ? 'var(--cc-positive)'
                              : status.tone === 'signal'
                                ? 'var(--cc-followup, var(--cc-signal))'
                                : 'var(--cc-text-muted)',
                        }}
                      >
                        {status.needsFollowUp ? (
                          <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : status.isChecked ? (
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : null}
                        {status.label}
                      </span>
                    </td>
                    <td className="px-3 py-2 align-top">
                      {neighbors.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {neighbors.slice(0, 4).map((neighbor) => (
                            <span
                              key={`${node.file.id}-${neighbor.fileId}`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] font-mono text-[10px] text-[var(--cc-text-secondary)]"
                              title={`${neighbor.fileName} (${neighbor.label})`}
                            >
                              <span>{truncateMiddleOrEnd(neighbor.fileName, 18)}</span>
                              <span className="text-[var(--cc-text-faint)]">
                                · {RELATION_STYLE[neighbor.relation].label}
                              </span>
                            </span>
                          ))}
                          {neighbors.length > 4 && (
                            <span className="font-mono text-[10px] text-[var(--cc-text-muted)] self-center">
                              +{neighbors.length - 4} more
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="font-mono text-[11px] text-[var(--cc-text-faint)]">
                          None
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onJumpToFile(node.file.id)}
                        aria-label={`Open ${node.fileName} in Diff Browser`}
                        className="cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
                      >
                        <span>Open in Diff</span>
                        <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
