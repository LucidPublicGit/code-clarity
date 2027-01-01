import {
  ChevronsDownUp,
  ChevronsUpDown,
  Code2,
  EyeOff,
  GitFork,
  ListTree,
  Maximize2,
  PanelBottom,
  PanelRight,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DebugTrace } from '@shared/schema';
import { getModKey } from '@/lib/workspaceShell';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  type FlowInspectorDock,
  type FlowViewMode,
} from './flowTypes';

export interface FlowToolbarProps {
  traces: DebugTrace[];
  viewMode: FlowViewMode;
  onViewModeChange: (mode: FlowViewMode) => void;
  traceFilter: string;
  onTraceFilterChange: (filter: string) => void;
  showInlineCode: boolean;
  onToggleInlineCode: () => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onFitToView: () => void;
  canExpandAllTree: boolean;
  canCollapseAllTree: boolean;
  onExpandAllTree: () => void;
  onCollapseAllTree: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  inspectorDock?: FlowInspectorDock;
  onInspectorDockChange?: (dock: FlowInspectorDock) => void;
}

export function FlowToolbar({
  traces,
  viewMode,
  onViewModeChange,
  traceFilter,
  onTraceFilterChange,
  showInlineCode,
  onToggleInlineCode,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onFitToView,
  canExpandAllTree,
  canCollapseAllTree,
  onExpandAllTree,
  onCollapseAllTree,
  inspectorOpen,
  onToggleInspector,
  inspectorDock = 'bottom',
  onInspectorDockChange,
}: FlowToolbarProps) {
  return (
    <div className="shrink-0 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] px-2.5 sm:px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        {/* Graph vs Call Tree switcher */}
        <div
          role="group"
          aria-label="Flow view mode"
          className="inline-flex items-center gap-0.5 bg-[var(--cc-bg-canvas)] p-0.5 rounded-lg border border-[var(--cc-border-subtle)]"
        >
          <button
            type="button"
            aria-pressed={viewMode === 'graph'}
            onClick={() => onViewModeChange('graph')}
            className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              viewMode === 'graph'
                ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-default)]'
                : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
            }`}
          >
            <GitFork className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Execution Graph</span>
            <span className="sm:hidden">Graph</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'tree'}
            onClick={() => onViewModeChange('tree')}
            className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              viewMode === 'tree'
                ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-default)]'
                : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
            }`}
          >
            <ListTree className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Call Stack Tree</span>
            <span className="sm:hidden">Tree</span>
          </button>
        </div>

        {/* Scenario Filter (shown when multiple scenarios exist) */}
        {traces.length > 1 && (
          <select
            aria-label="Filter execution scenarios"
            value={traceFilter}
            onChange={(e) => onTraceFilterChange(e.target.value)}
            className="cc-input text-xs font-medium px-2.5 py-1 max-w-[180px] sm:max-w-xs truncate"
          >
            <option value="all">All Scenarios ({traces.length})</option>
            {traces.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* View Controls */}
      <div className="flex flex-wrap items-center gap-1.5">
        {viewMode === 'graph' ? (
          <>
            <ClarityTooltip
              label={
                showInlineCode
                  ? 'Hide inline code snippets inside flow nodes'
                  : 'Show inline code snippets inside flow nodes'
              }
            >
              <button
                type="button"
                aria-pressed={showInlineCode}
                onClick={onToggleInlineCode}
                className={`cc-touch-pill inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs font-medium transition-colors ${
                  showInlineCode
                    ? 'border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)]'
                    : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)]'
                }`}
              >
                <Code2
                  className={`w-3.5 h-3.5 ${
                    showInlineCode ? 'text-[var(--cc-accent)]' : 'text-[var(--cc-text-muted)]'
                  }`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Code Snippets</span>
                <span className="sm:hidden">Code</span>
              </button>
            </ClarityTooltip>

            <div
              role="group"
              aria-label="Graph zoom controls"
              className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] px-0.5 py-0.5"
            >
              <ClarityTooltip label={`Zoom out (${getModKey()} + Scroll)`}>
                <button
                  type="button"
                  disabled={zoom <= MIN_ZOOM}
                  onClick={onZoomOut}
                  className="cc-touch-pill p-1 text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] disabled:opacity-35 disabled:cursor-not-allowed rounded inline-flex items-center justify-center"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </ClarityTooltip>
              <ClarityTooltip label="Reset zoom to 100%">
                <button
                  type="button"
                  onClick={onZoomReset}
                  className="cc-touch-pill text-xs font-mono text-[var(--cc-text-secondary)] px-1 hover:text-[var(--cc-text-primary)] tabular-nums"
                  aria-label="Reset zoom to 100 percent"
                >
                  {Math.round(zoom * 100)}%
                </button>
              </ClarityTooltip>
              <ClarityTooltip label={`Zoom in (${getModKey()} + Scroll)`}>
                <button
                  type="button"
                  disabled={zoom >= MAX_ZOOM}
                  onClick={onZoomIn}
                  className="cc-touch-pill p-1 text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] disabled:opacity-35 disabled:cursor-not-allowed rounded inline-flex items-center justify-center"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </ClarityTooltip>
              <ClarityTooltip label="Fit entire flow graph to viewport">
                <button
                  type="button"
                  onClick={onFitToView}
                  className="cc-touch-pill inline-flex items-center gap-1 pl-1.5 ml-0.5 pr-1.5 border-l border-[var(--cc-border-subtle)] text-xs text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]"
                  aria-label="Fit entire flow graph to viewport"
                >
                  <Maximize2 className="w-3 h-3" aria-hidden="true" />
                  <span className="hidden md:inline">Fit</span>
                </button>
              </ClarityTooltip>
            </div>
          </>
        ) : (
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] px-0.5 py-0.5">
            <ClarityTooltip label="Expand all call stack frames">
              <button
                type="button"
                disabled={!canExpandAllTree}
                onClick={onExpandAllTree}
                className="cc-touch-pill inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] disabled:opacity-40 disabled:cursor-not-allowed rounded"
              >
                <ChevronsUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Expand All</span>
              </button>
            </ClarityTooltip>
            <ClarityTooltip label="Collapse all call stack frames">
              <button
                type="button"
                disabled={!canCollapseAllTree}
                onClick={onCollapseAllTree}
                className="cc-touch-pill inline-flex items-center gap-1 px-2 py-1 border-l border-[var(--cc-border-subtle)] text-xs font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] disabled:opacity-40 disabled:cursor-not-allowed rounded-r"
              >
                <ChevronsDownUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Collapse All</span>
              </button>
            </ClarityTooltip>
          </div>
        )}

        {/* Mobile Inspector Toggle (always available on < lg, and fallback when dock switcher is absent) */}
        <ClarityTooltip label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}>
          <button
            type="button"
            onClick={onToggleInspector}
            aria-pressed={inspectorOpen}
            className={`${
              onInspectorDockChange ? 'lg:hidden ' : ''
            }cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
              inspectorOpen
                ? 'border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)]'
                : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-elevated)]'
            }`}
          >
            <PanelBottom
              className={`w-3.5 h-3.5 ${
                inspectorOpen ? 'text-[var(--cc-accent)]' : 'text-[var(--cc-text-muted)]'
              }`}
              aria-hidden="true"
            />
            <span>Inspector</span>
          </button>
        </ClarityTooltip>

        {/* Desktop Inspector Dock Switcher */}
        {onInspectorDockChange && (
          <div
            role="group"
            aria-label="Inspector dock position"
            className="hidden lg:inline-flex items-center gap-0.5 bg-[var(--cc-bg-canvas)] p-0.5 rounded-lg border border-[var(--cc-border-subtle)]"
          >
            <ClarityTooltip label="Dock inspector at bottom">
              <button
                type="button"
                aria-pressed={inspectorOpen && inspectorDock === 'bottom'}
                aria-label="Dock inspector at bottom"
                onClick={() => onInspectorDockChange('bottom')}
                className={`cc-touch-pill inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                  inspectorOpen && inspectorDock === 'bottom'
                    ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-default)]'
                    : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <PanelBottom className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bottom</span>
              </button>
            </ClarityTooltip>
            <ClarityTooltip label="Dock inspector on right">
              <button
                type="button"
                aria-pressed={inspectorOpen && inspectorDock === 'right'}
                aria-label="Dock inspector on right"
                onClick={() => onInspectorDockChange('right')}
                className={`cc-touch-pill inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                  inspectorOpen && inspectorDock === 'right'
                    ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-default)]'
                    : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <PanelRight className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Right</span>
              </button>
            </ClarityTooltip>
            <ClarityTooltip label="Hide inspector">
              <button
                type="button"
                aria-pressed={!inspectorOpen}
                aria-label="Hide inspector"
                onClick={() => {
                  if (inspectorOpen) onToggleInspector();
                }}
                className={`cc-touch-pill inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                  !inspectorOpen
                    ? 'bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] border border-[var(--cc-border-default)]'
                    : 'border border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                }`}
              >
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Off</span>
              </button>
            </ClarityTooltip>
          </div>
        )}
      </div>
    </div>
  );
}
