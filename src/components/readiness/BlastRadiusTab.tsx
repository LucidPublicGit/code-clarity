import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileCode2,
  Filter,
  Layers,
  Network,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { ChangeMapBoundary, ClarityDocument, CodeFile, FileCategory } from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import { shortName } from '@shared/pathUtils';
import { renderInlineMarkdown } from '@/lib/markdown';
import { useReadingDepth } from '@/lib/readingDepth';
import type { FileIndex, ReadinessShowToastFn } from './types';
import { classifyFileGroup, FILE_STATUS_BADGE } from './shared';
import { BlastRadiusGraph } from './BlastRadiusGraph';
import { CrossFileImpactGraph } from './CrossFileImpactGraph';
import { ConfirmDialog } from './ConfirmDialog';
import {
  normalizeSubsystemKey,
  resolveBoundaryRiskSignal,
} from './blastRadiusHelpers';

function classifyFileLayer(file: CodeFile): FileCategory {
  if (
    file.category === 'core' ||
    file.category === 'wiring' ||
    file.category === 'test' ||
    file.category === 'config'
  ) {
    return file.category;
  }
  const group = classifyFileGroup(file);
  if (group === 'core' || group === 'wiring') return group;
  const lower = file.path.toLowerCase();
  if (/\.(json|yaml|yml|toml|ini|cfg|env|lock)$/.test(lower) || lower.includes('config')) {
    return 'config';
  }
  return 'test';
}

const LAYER_CONFIG: ReadonlyArray<{
  key: FileCategory;
  title: string;
  barClass: string;
  dotClass: string;
}> = [
  {
    key: 'core',
    title: 'Core Logic',
    barClass: 'bg-[var(--cc-accent)]',
    dotClass: 'bg-[var(--cc-accent)]',
  },
  {
    key: 'wiring',
    title: 'Wiring & Headers',
    barClass: 'bg-[var(--cc-signal)]',
    dotClass: 'bg-[var(--cc-signal)]',
  },
  {
    key: 'config',
    title: 'Config',
    barClass: 'bg-[var(--cc-violet)]',
    dotClass: 'bg-[var(--cc-violet)]',
  },
  {
    key: 'test',
    title: 'Tests',
    barClass: 'bg-[var(--cc-positive)]',
    dotClass: 'bg-[var(--cc-positive)]',
  },
];

export interface BlastRadiusTabProps {
  doc: ClarityDocument;
  isAuthorMode: boolean;
  fileIndex: FileIndex;
  checkedFileIds?: Set<string>;
  needsFollowUpFileIds?: Set<string>;
  onUpdateDoc: (updater: (prev: ClarityDocument) => ClarityDocument) => void;
  onJumpToFile: (fileId: string) => void;
  onShowToast?: ReadinessShowToastFn;
  onUndo?: () => void;
}

const RISK_CARD_STYLES = {
  danger: {
    box: 'border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)]',
    icon: 'text-[var(--cc-danger)]',
    badge: 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]',
    label: 'High Risk',
  },
  signal: {
    box: 'border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)]',
    icon: 'text-[var(--cc-signal)]',
    badge: 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]',
    label: 'Guarded',
  },
  accent: {
    box: 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)]',
    icon: 'text-[var(--cc-accent)]',
    badge: 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)]',
    label: 'Standard',
  },
} as const;

export function BlastRadiusTab({
  doc,
  isAuthorMode,
  fileIndex,
  checkedFileIds,
  needsFollowUpFileIds,
  onUpdateDoc,
  onJumpToFile,
  onShowToast,
  onUndo,
}: BlastRadiusTabProps) {
  const fieldPrefix = useId();
  const graphPanelId = useId();
  const boundariesPanelId = useId();
  const [readingDepth] = useReadingDepth();
  const [activeGraphView, setActiveGraphView] = useState<'files' | 'subsystems'>('files');
  const [graphExpanded, setGraphExpanded] = useState(() => readingDepth !== 'skim');
  const [boundariesExpanded, setBoundariesExpanded] = useState(false);
  const [editingChangeMap, setEditingChangeMap] = useState(false);
  const [changeMapDraft, setChangeMapDraft] = useState<{
    blastRadius: 'low' | 'medium' | 'high';
    summary: string;
    subsystemsText: string;
  }>(() => ({
    blastRadius: doc.changeMap?.blastRadius ?? 'medium',
    summary: doc.changeMap?.summary ?? doc.summary,
    subsystemsText: (doc.changeMap?.subsystems ?? []).join(', '),
  }));
  const [changeMapError, setChangeMapError] = useState<string | null>(null);
  const changeMapSummaryRef = useRef<HTMLTextAreaElement | null>(null);
  const [showAddBoundary, setShowAddBoundary] = useState(false);
  const [selectedSubsystem, setSelectedSubsystem] = useState<string | null>(null);
  const [selectedBoundaryId, setSelectedBoundaryId] = useState<string | null>(null);
  const [newBndFrom, setNewBndFrom] = useState('');
  const [newBndTo, setNewBndTo] = useState('');
  const [newBndProtocol, setNewBndProtocol] = useState('');
  const [newBndRisk, setNewBndRisk] = useState('');
  const [newBndSeverity, setNewBndSeverity] = useState<NonNullable<ChangeMapBoundary['severity']>>(
    'medium'
  );
  const [newBndErrors, setNewBndErrors] = useState<{
    from?: string;
    to?: string;
    protocol?: string;
    riskNote?: string;
  }>({});
  const newBndFromRef = useRef<HTMLInputElement | null>(null);
  const newBndToRef = useRef<HTMLInputElement | null>(null);
  const newBndProtocolRef = useRef<HTMLInputElement | null>(null);
  const newBndRiskRef = useRef<HTMLInputElement | null>(null);
  const [editingBoundaryId, setEditingBoundaryId] = useState<string | null>(null);
  const [boundaryEditDraft, setBoundaryEditDraft] = useState<{
    from: string;
    to: string;
    protocol: string;
    riskNote: string;
    severity: NonNullable<ChangeMapBoundary['severity']>;
  } | null>(null);
  const [boundaryEditErrors, setBoundaryEditErrors] = useState<{
    from?: string;
    to?: string;
    protocol?: string;
    riskNote?: string;
  }>({});
  const editBoundaryFromRef = useRef<HTMLInputElement | null>(null);
  const editBoundaryToRef = useRef<HTMLInputElement | null>(null);
  const editBoundaryProtocolRef = useRef<HTMLInputElement | null>(null);
  const editBoundaryRiskRef = useRef<HTMLTextAreaElement | null>(null);
  const [pendingDeleteBoundary, setPendingDeleteBoundary] = useState<{
    boundary: ChangeMapBoundary;
    index: number;
  } | null>(null);

  useEffect(() => {
    setGraphExpanded(readingDepth !== 'skim');
  }, [readingDepth]);

  useEffect(() => {
    setSelectedSubsystem(null);
    setSelectedBoundaryId(null);
    setBoundariesExpanded(false);
    setEditingChangeMap(false);
    setChangeMapError(null);
    setShowAddBoundary(false);
    setNewBndErrors({});
    setEditingBoundaryId(null);
    setBoundaryEditDraft(null);
    setBoundaryEditErrors({});
    setPendingDeleteBoundary(null);
  }, [doc.id]);

  const openChangeMapEditor = () => {
    setChangeMapDraft({
      blastRadius: doc.changeMap?.blastRadius ?? 'medium',
      summary: doc.changeMap?.summary ?? doc.summary,
      subsystemsText: (doc.changeMap?.subsystems ?? []).join(', '),
    });
    setChangeMapError(null);
    setBoundariesExpanded(true);
    setEditingChangeMap(true);
  };

  const closeChangeMapEditor = () => {
    setEditingChangeMap(false);
    setChangeMapError(null);
    setShowAddBoundary(false);
    setNewBndErrors({});
  };

  const saveChangeMapDraft = () => {
    const trimmedSummary = changeMapDraft.summary.trim();
    if (!trimmedSummary) {
      setChangeMapError('Change map summary is required.');
      changeMapSummaryRef.current?.focus();
      return;
    }
    const parsedSubsystems = changeMapDraft.subsystemsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    onUpdateDoc((prev) => ({
      ...prev,
      changeMap: {
        summary: trimmedSummary,
        blastRadius: changeMapDraft.blastRadius,
        subsystems: parsedSubsystems,
        boundaries: prev.changeMap?.boundaries ?? [],
      },
    }));
    setChangeMapError(null);
    setEditingChangeMap(false);
    setShowAddBoundary(false);
    setNewBndErrors({});
    onShowToast?.('Saved architectural scope', 'success');
  };

  useEffect(() => {
    if (!isAuthorMode) {
      setEditingChangeMap(false);
      setShowAddBoundary(false);
      setNewBndErrors({});
      setEditingBoundaryId(null);
      setBoundaryEditDraft(null);
      setBoundaryEditErrors({});
      setPendingDeleteBoundary(null);
    }
  }, [isAuthorMode]);

  useEffect(() => {
    if (editingBoundaryId) {
      editBoundaryFromRef.current?.focus();
    }
  }, [editingBoundaryId]);

  const boundaries = useMemo(() => doc.changeMap?.boundaries ?? [], [doc.changeMap?.boundaries]);

  useEffect(() => {
    if (boundaries.length === 0 && activeGraphView === 'subsystems') {
      setActiveGraphView('files');
    }
  }, [boundaries.length, activeGraphView]);

  const selectedBoundary = useMemo(
    () => (selectedBoundaryId ? boundaries.find((b) => b.id === selectedBoundaryId) ?? null : null),
    [boundaries, selectedBoundaryId]
  );

  const activeSubsystemKey = selectedSubsystem ? normalizeSubsystemKey(selectedSubsystem) : null;
  const hasGraphFilter = Boolean(activeSubsystemKey || selectedBoundary);

  const activeFilterLabel = selectedSubsystem
    ? selectedSubsystem
    : selectedBoundary
      ? `${selectedBoundary.from} → ${selectedBoundary.to} (${selectedBoundary.protocol})`
      : null;

  const matchingBoundaries = useMemo(() => {
    if (selectedBoundary) return [selectedBoundary];
    if (activeSubsystemKey) {
      return boundaries.filter(
        (b) =>
          normalizeSubsystemKey(b.from) === activeSubsystemKey ||
          normalizeSubsystemKey(b.to) === activeSubsystemKey
      );
    }
    return boundaries;
  }, [activeSubsystemKey, boundaries, selectedBoundary]);

  const matchingFileIds = useMemo(() => {
    if (!hasGraphFilter) return null;
    const ids = new Set<string>();
    for (const bnd of matchingBoundaries) {
      for (const fid of bnd.fileIds) {
        ids.add(fid);
      }
    }
    // If filtering by a subsystem tag that has no explicit boundary fileIds, match by path/summary tokens
    if (selectedSubsystem && ids.size === 0) {
      const tokens = selectedSubsystem
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3);
      for (const f of doc.files) {
        const haystack = `${f.path} ${f.summary ?? ''}`.toLowerCase();
        if (
          haystack.includes(selectedSubsystem.toLowerCase()) ||
          tokens.some((tok) => haystack.includes(tok))
        ) {
          ids.add(f.id);
        }
      }
    }
    return ids;
  }, [doc.files, hasGraphFilter, matchingBoundaries, selectedSubsystem]);

  const clearGraphFilter = () => {
    setSelectedSubsystem(null);
    setSelectedBoundaryId(null);
  };

  const handleSelectSubsystem = (sub: string | null) => {
    setSelectedSubsystem(sub);
    if (sub !== null) {
      setSelectedBoundaryId(null);
      if (boundaries.length > 0) setBoundariesExpanded(true);
    }
  };

  const handleSelectBoundary = (bndId: string | null) => {
    setSelectedBoundaryId(bndId);
    if (bndId !== null) {
      setSelectedSubsystem(null);
      setBoundariesExpanded(true);
    }
  };

  const groupedFiles = useMemo(() => {
    const groups: Record<FileCategory, CodeFile[]> = {
      core: [],
      wiring: [],
      config: [],
      test: [],
    };
    for (const file of doc.files) {
      groups[classifyFileLayer(file)].push(file);
    }
    return groups;
  }, [doc.files]);

  const handleUpdateFileMeta = (
    fileId: string,
    patch: Partial<Pick<CodeFile, 'category' | 'summary'>>
  ) => {
    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      files: prev.files.map((f) => (f.id === fileId ? { ...f, ...patch } : f)),
    }));
  };

  const handleAddBoundary = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedFrom = newBndFrom.trim();
    const trimmedTo = newBndTo.trim();
    const trimmedProtocol = newBndProtocol.trim();
    const trimmedRiskNote = newBndRisk.trim();
    const nextErrors: {
      from?: string;
      to?: string;
      protocol?: string;
      riskNote?: string;
    } = {};

    if (!trimmedFrom) {
      nextErrors.from = 'Source subsystem is required.';
    }
    if (!trimmedTo) {
      nextErrors.to = 'Target subsystem is required.';
    }
    if (!trimmedProtocol) {
      nextErrors.protocol = 'Protocol or contract is required.';
    }
    if (!trimmedRiskNote) {
      nextErrors.riskNote = 'Risk note is required.';
    }

    if (nextErrors.from || nextErrors.to || nextErrors.protocol || nextErrors.riskNote) {
      setNewBndErrors(nextErrors);
      if (nextErrors.from) {
        newBndFromRef.current?.focus();
      } else if (nextErrors.to) {
        newBndToRef.current?.focus();
      } else if (nextErrors.protocol) {
        newBndProtocolRef.current?.focus();
      } else {
        newBndRiskRef.current?.focus();
      }
      return;
    }

    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      changeMap: {
        summary: prev.changeMap?.summary ?? prev.summary,
        blastRadius: prev.changeMap?.blastRadius ?? 'medium',
        subsystems: prev.changeMap?.subsystems ?? [],
        boundaries: [
          ...(prev.changeMap?.boundaries ?? []),
          {
            id: createUniqueId('bnd'),
            from: trimmedFrom,
            to: trimmedTo,
            protocol: trimmedProtocol,
            riskNote: trimmedRiskNote,
            severity: newBndSeverity,
            fileIds: prev.files.slice(0, 1).map((f) => f.id),
          },
        ],
      },
    }));
    setNewBndFrom('');
    setNewBndTo('');
    setNewBndProtocol('');
    setNewBndRisk('');
    setNewBndSeverity('medium');
    setNewBndErrors({});
    setShowAddBoundary(false);
    setBoundariesExpanded(true);
  };

  const renderAddBoundaryForm = () => (
    <form
      noValidate
      onSubmit={handleAddBoundary}
      className="rounded-xl border border-[var(--cc-accent-border)] bg-[var(--cc-bg-surface)] p-3 grid grid-cols-1 sm:grid-cols-6 gap-2 text-xs"
    >
      <div>
        <input
          ref={newBndFromRef}
          type="text"
          aria-label="From subsystem"
          aria-required="true"
          aria-invalid={Boolean(newBndErrors.from)}
          aria-describedby={newBndErrors.from ? `${fieldPrefix}-new-bnd-from-error` : undefined}
          value={newBndFrom}
          onChange={(e) => {
            setNewBndFrom(e.target.value);
            if (newBndErrors.from && e.target.value.trim().length > 0) {
              setNewBndErrors((prev) => ({ ...prev, from: undefined }));
            }
          }}
          placeholder="From subsystem"
          className="cc-input w-full px-2.5 py-1.5"
        />
        {newBndErrors.from && (
          <p
            id={`${fieldPrefix}-new-bnd-from-error`}
            role="alert"
            className="mt-1 text-[11px] text-[var(--cc-danger)]"
          >
            {newBndErrors.from}
          </p>
        )}
      </div>
      <div>
        <input
          ref={newBndToRef}
          type="text"
          aria-label="To subsystem"
          aria-required="true"
          aria-invalid={Boolean(newBndErrors.to)}
          aria-describedby={newBndErrors.to ? `${fieldPrefix}-new-bnd-to-error` : undefined}
          value={newBndTo}
          onChange={(e) => {
            setNewBndTo(e.target.value);
            if (newBndErrors.to && e.target.value.trim().length > 0) {
              setNewBndErrors((prev) => ({ ...prev, to: undefined }));
            }
          }}
          placeholder="To subsystem"
          className="cc-input w-full px-2.5 py-1.5"
        />
        {newBndErrors.to && (
          <p
            id={`${fieldPrefix}-new-bnd-to-error`}
            role="alert"
            className="mt-1 text-[11px] text-[var(--cc-danger)]"
          >
            {newBndErrors.to}
          </p>
        )}
      </div>
      <div>
        <input
          ref={newBndProtocolRef}
          type="text"
          aria-label="Protocol or RPC"
          aria-required="true"
          aria-invalid={Boolean(newBndErrors.protocol)}
          aria-describedby={
            newBndErrors.protocol ? `${fieldPrefix}-new-bnd-protocol-error` : undefined
          }
          value={newBndProtocol}
          onChange={(e) => {
            setNewBndProtocol(e.target.value);
            if (newBndErrors.protocol && e.target.value.trim().length > 0) {
              setNewBndErrors((prev) => ({ ...prev, protocol: undefined }));
            }
          }}
          placeholder="Protocol / RPC"
          className="cc-input w-full px-2.5 py-1.5 font-mono"
        />
        {newBndErrors.protocol && (
          <p
            id={`${fieldPrefix}-new-bnd-protocol-error`}
            role="alert"
            className="mt-1 text-[11px] text-[var(--cc-danger)]"
          >
            {newBndErrors.protocol}
          </p>
        )}
      </div>
      <div>
        <input
          ref={newBndRiskRef}
          type="text"
          aria-label="Boundary risk note"
          aria-required="true"
          aria-invalid={Boolean(newBndErrors.riskNote)}
          aria-describedby={
            newBndErrors.riskNote ? `${fieldPrefix}-new-bnd-risk-error` : undefined
          }
          value={newBndRisk}
          onChange={(e) => {
            setNewBndRisk(e.target.value);
            if (newBndErrors.riskNote && e.target.value.trim().length > 0) {
              setNewBndErrors((prev) => ({ ...prev, riskNote: undefined }));
            }
          }}
          placeholder="Risk note"
          className="cc-input w-full px-2.5 py-1.5"
        />
        {newBndErrors.riskNote && (
          <p
            id={`${fieldPrefix}-new-bnd-risk-error`}
            role="alert"
            className="mt-1 text-[11px] text-[var(--cc-danger)]"
          >
            {newBndErrors.riskNote}
          </p>
        )}
      </div>
      <select
        aria-label="Boundary risk severity"
        value={newBndSeverity}
        onChange={(e) =>
          setNewBndSeverity(e.target.value as NonNullable<ChangeMapBoundary['severity']>)
        }
        className="cc-input px-2.5 py-1.5 self-start"
      >
        <option value="high">High risk</option>
        <option value="medium">Medium risk</option>
        <option value="low">Low risk</option>
      </select>
      <button
        type="submit"
        className="cc-btn-primary inline-flex items-center justify-center gap-1 px-3 py-1.5 self-start"
      >
        <Plus className="w-3.5 h-3.5" />
        Add Boundary
      </button>
    </form>
  );

  const handleDeleteBoundary = (bndId: string) => {
    if (selectedBoundaryId === bndId) {
      setSelectedBoundaryId(null);
    }
    if (editingBoundaryId === bndId) {
      cancelBoundaryEdit();
    }
    onUpdateDoc((prev) => {
      if (!prev.changeMap) return prev;
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        changeMap: {
          ...prev.changeMap,
          boundaries: prev.changeMap.boundaries.filter((b) => b.id !== bndId),
        },
      };
    });
  };

  const openBoundaryEdit = (bnd: ChangeMapBoundary) => {
    setEditingBoundaryId(bnd.id);
    setBoundaryEditDraft({
      from: bnd.from,
      to: bnd.to,
      protocol: bnd.protocol,
      riskNote: bnd.riskNote,
      severity: bnd.severity ?? 'medium',
    });
    setBoundaryEditErrors({});
  };

  const cancelBoundaryEdit = () => {
    setEditingBoundaryId(null);
    setBoundaryEditDraft(null);
    setBoundaryEditErrors({});
  };

  const handleBoundaryDraftChange = <
    K extends 'from' | 'to' | 'protocol' | 'riskNote' | 'severity',
  >(
    bnd: ChangeMapBoundary,
    field: K,
    nextValue: K extends 'severity' ? NonNullable<ChangeMapBoundary['severity']> : string
  ) => {
    setBoundaryEditDraft((prev) => ({
      from: prev?.from ?? bnd.from,
      to: prev?.to ?? bnd.to,
      protocol: prev?.protocol ?? bnd.protocol,
      riskNote: prev?.riskNote ?? bnd.riskNote,
      severity: prev?.severity ?? bnd.severity ?? 'medium',
      [field]: nextValue,
    }));
    if (
      (field === 'from' || field === 'to' || field === 'protocol' || field === 'riskNote') &&
      String(nextValue).trim().length > 0
    ) {
      const errorKey: 'from' | 'to' | 'protocol' | 'riskNote' = field;
      setBoundaryEditErrors((prev) =>
        prev[errorKey] ? { ...prev, [errorKey]: undefined } : prev
      );
    }
  };

  const handleSaveBoundaryEdit = (e: React.FormEvent, bnd: ChangeMapBoundary) => {
    e.preventDefault();
    const draft = boundaryEditDraft ?? {
      from: bnd.from,
      to: bnd.to,
      protocol: bnd.protocol,
      riskNote: bnd.riskNote,
      severity: bnd.severity ?? 'medium',
    };
    const trimmedFrom = draft.from.trim();
    const trimmedTo = draft.to.trim();
    const trimmedProtocol = draft.protocol.trim();
    const trimmedRiskNote = draft.riskNote.trim();
    const nextErrors: {
      from?: string;
      to?: string;
      protocol?: string;
      riskNote?: string;
    } = {};

    if (!trimmedFrom) {
      nextErrors.from = 'Source subsystem is required.';
    }
    if (!trimmedTo) {
      nextErrors.to = 'Target subsystem is required.';
    }
    if (!trimmedProtocol) {
      nextErrors.protocol = 'Protocol or contract is required.';
    }
    if (!trimmedRiskNote) {
      nextErrors.riskNote = 'Risk note is required.';
    }

    if (nextErrors.from || nextErrors.to || nextErrors.protocol || nextErrors.riskNote) {
      setBoundaryEditErrors(nextErrors);
      if (nextErrors.from) {
        editBoundaryFromRef.current?.focus();
      } else if (nextErrors.to) {
        editBoundaryToRef.current?.focus();
      } else if (nextErrors.protocol) {
        editBoundaryProtocolRef.current?.focus();
      } else {
        editBoundaryRiskRef.current?.focus();
      }
      return;
    }

    onUpdateDoc((prev) => {
      if (!prev.changeMap) return prev;
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        changeMap: {
          ...prev.changeMap,
          boundaries: prev.changeMap.boundaries.map((item) =>
            item.id === bnd.id
              ? {
                  ...item,
                  from: trimmedFrom,
                  to: trimmedTo,
                  protocol: trimmedProtocol,
                  riskNote: trimmedRiskNote,
                  severity: draft.severity,
                }
              : item
          ),
        },
      };
    });
    cancelBoundaryEdit();
  };

  const layerChurn = useMemo(() => {
    const raw = LAYER_CONFIG.map((cfg) => {
      const files = groupedFiles[cfg.key];
      const churn = files.reduce((acc, f) => acc + f.additions + f.deletions, 0);
      return {
        key: cfg.key,
        label: cfg.title,
        churn,
        fileCount: files.length,
        barClass: cfg.barClass,
        dotClass: cfg.dotClass,
      };
    });
    const total = raw.reduce((acc, seg) => acc + seg.churn, 0);
    const active = raw.filter((seg) => seg.fileCount > 0);
    const displaySegments = active.length > 0 ? active : raw;
    return {
      total,
      segments: displaySegments.map((seg) => ({
        ...seg,
        pct: total > 0 ? Math.round((seg.churn / total) * 100) : 0,
        widthPct: total > 0 ? (seg.churn / total) * 100 : 0,
      })),
    };
  }, [groupedFiles]);

  const columns = LAYER_CONFIG.map((cfg) => ({
    key: cfg.key,
    title: cfg.title,
    dot: cfg.dotClass,
    allFiles: groupedFiles[cfg.key],
    files: matchingFileIds
      ? groupedFiles[cfg.key].filter((f) => matchingFileIds.has(f.id))
      : groupedFiles[cfg.key],
  })).filter((col) => col.allFiles.length > 0);

  const columnGridClass =
    columns.length >= 4
      ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4'
      : columns.length === 3
        ? 'grid-cols-1 lg:grid-cols-3'
        : columns.length === 2
          ? 'grid-cols-1 lg:grid-cols-2'
          : 'grid-cols-1';

  return (
    <>
      {/* Architectural Scope & Subsystems */}
      <section className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="cc-eyebrow">Architectural Scope</span>
            <span className="text-[var(--cc-border-strong)]">·</span>
            <span className="text-xs text-[var(--cc-text-muted)] font-mono">
              {doc.vcs.changelistId}
              {doc.vcs.branchOrStream ? ` / ${doc.vcs.branchOrStream}` : ''}
            </span>
            {doc.changeMap?.origin === 'auto-draft' && (
              <span
                title="Automatically drafted from diff analysis"
                className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[10px] font-mono text-[var(--cc-text-muted)]"
              >
                Auto-draft
              </span>
            )}
          </div>
          {isAuthorMode && (
            <button
              type="button"
              onClick={() => {
                if (editingChangeMap) {
                  closeChangeMapEditor();
                } else {
                  openChangeMapEditor();
                }
              }}
              className="cc-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-xs"
            >
              <Pencil className="w-3 h-3" />
              {editingChangeMap ? 'Done' : 'Edit Map'}
            </button>
          )}
        </div>

        {editingChangeMap && isAuthorMode ? (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              saveChangeMapDraft();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeChangeMapEditor();
              }
            }}
            className="space-y-2.5 text-xs pt-1"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[var(--cc-text-muted)]">Impact Level:</span>
              {(
                [
                  { value: 'low', label: 'Low Impact' },
                  { value: 'medium', label: 'Medium Impact' },
                  { value: 'high', label: 'High Impact' },
                ] as const
              ).map((lvl) => {
                const isSelected = changeMapDraft.blastRadius === lvl.value;
                return (
                  <button
                    key={lvl.value}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() =>
                      setChangeMapDraft((prev) => ({ ...prev, blastRadius: lvl.value }))
                    }
                    className={`px-2.5 py-1 rounded-lg border transition-colors ${
                      isSelected
                        ? 'border-[var(--cc-border-strong)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-primary)] font-semibold'
                        : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                    }`}
                  >
                    {lvl.label}
                  </button>
                );
              })}
            </div>
            <div className="space-y-1">
              <textarea
                ref={changeMapSummaryRef}
                rows={2}
                aria-label="Change map summary"
                aria-invalid={changeMapError ? 'true' : undefined}
                value={changeMapDraft.summary}
                onChange={(e) => {
                  const val = e.target.value;
                  setChangeMapDraft((prev) => ({ ...prev, summary: val }));
                  if (changeMapError && val.trim()) setChangeMapError(null);
                }}
                className="cc-input w-full px-3 py-2"
              />
              {changeMapError && (
                <p role="alert" className="text-[11px] text-[var(--cc-danger)]">
                  {changeMapError}
                </p>
              )}
            </div>
            <input
              type="text"
              aria-label="Subsystems (comma-separated)"
              value={changeMapDraft.subsystemsText}
              onChange={(e) => {
                const val = e.target.value;
                setChangeMapDraft((prev) => ({ ...prev, subsystemsText: val }));
              }}
              placeholder="Subsystems (comma-separated)"
              className="cc-input w-full px-3 py-1.5"
            />
            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={closeChangeMapEditor}
                className="cc-btn-ghost px-2.5 py-1 text-xs"
              >
                Discard
              </button>
              <button type="submit" className="cc-btn-primary px-3 py-1 text-xs">
                Save Scope
              </button>
            </div>
          </form>
        ) : (
          <p className="text-[14px] text-[var(--cc-text-secondary)] leading-relaxed">
            {renderInlineMarkdown(doc.changeMap?.summary || doc.summary)}
          </p>
        )}

        {doc.changeMap?.subsystems && doc.changeMap.subsystems.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="cc-eyebrow mr-1">Subsystems</span>
            {doc.changeMap.subsystems.map((sub) => {
              const isSelected = activeSubsystemKey === normalizeSubsystemKey(sub);
              return (
                <button
                  key={sub}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleSelectSubsystem(isSelected ? null : sub)}
                  className={`px-2.5 py-0.5 rounded-md text-xs font-mono border transition-colors ${
                    isSelected
                      ? 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)] font-semibold'
                      : 'bg-[var(--cc-bg-elevated)] border-[var(--cc-border-subtle)] text-[var(--cc-text-secondary)] hover:border-[var(--cc-accent-border)] hover:text-[var(--cc-accent)]'
                  }`}
                >
                  {sub}
                </button>
              );
            })}
          </div>
        )}

        {/* Layer Churn Distribution Bar */}
        {doc.files.length > 0 && (
          <div className="pt-3 border-t border-[var(--cc-border-subtle)] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="cc-eyebrow">Layer Churn Distribution</span>
              <span className="font-mono text-[11px] text-[var(--cc-text-muted)] tabular-nums">
                {layerChurn.total} lines across {doc.files.length} file
                {doc.files.length === 1 ? '' : 's'}
              </span>
            </div>

            <div
              role="img"
              aria-label={
                layerChurn.total > 0
                  ? `Layer churn distribution: ${layerChurn.segments
                      .map((s) => `${s.label} ${s.churn} lines (${s.pct}%)`)
                      .join(', ')}`
                  : 'Layer churn distribution: 0 lines changed'
              }
              className="flex h-2.5 w-full rounded-full bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] overflow-hidden"
            >
              {layerChurn.total > 0 &&
                layerChurn.segments.map((seg) =>
                  seg.churn > 0 ? (
                    <div
                      key={seg.key}
                      className={`h-full ${seg.barClass} transition-all duration-300`}
                      style={{ width: `${seg.widthPct}%` }}
                      title={`${seg.label}: ${seg.churn} lines (${seg.pct}%)`}
                    />
                  ) : null
                )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums">
              {layerChurn.segments.map((seg) => (
                <span
                  key={seg.key}
                  className="inline-flex items-center gap-1.5 text-[var(--cc-text-secondary)]"
                >
                  <span className={`w-2 h-2 rounded-full ${seg.dotClass} shrink-0`} />
                  <span>{seg.label}</span>
                  <span className="text-[var(--cc-text-muted)]">
                    {seg.churn}L ({seg.pct}%)
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Unified Interactive Graph Map (File Dependencies | Subsystem Crossings when boundaries exist) */}
      <section className="space-y-3" aria-label="Cross-File Dependency and Impact Map">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-2">
              <Network className="w-4 h-4 text-[var(--cc-accent)]" />
              {boundaries.length > 0
                ? 'Cross-File Dependency & Impact Map'
                : 'Cross-File Dependency Map'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {boundaries.length > 0 && (
              <div
                role="group"
                aria-label="Dependency graph view"
                className="inline-flex rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={activeGraphView === 'files'}
                  onClick={() => {
                    setActiveGraphView('files');
                    setGraphExpanded(true);
                  }}
                  className={`cc-touch-pill px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                    activeGraphView === 'files'
                      ? 'bg-[var(--cc-bg-elevated)] border-[var(--cc-border-strong)] text-[var(--cc-text-primary)] font-semibold'
                      : 'border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                  }`}
                >
                  File Dependencies
                </button>
                <button
                  type="button"
                  aria-pressed={activeGraphView === 'subsystems'}
                  onClick={() => {
                    setActiveGraphView('subsystems');
                    setGraphExpanded(true);
                    setBoundariesExpanded(true);
                  }}
                  className={`cc-touch-pill px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                    activeGraphView === 'subsystems'
                      ? 'bg-[var(--cc-bg-elevated)] border-[var(--cc-border-strong)] text-[var(--cc-text-primary)] font-semibold'
                      : 'border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                  }`}
                >
                  Subsystem Crossings ({boundaries.length})
                </button>
              </div>
            )}

            <button
              type="button"
              aria-expanded={graphExpanded}
              aria-controls={graphPanelId}
              onClick={() => setGraphExpanded((prev) => !prev)}
              className="cc-touch-pill cc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
            >
              {graphExpanded ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  Hide Graph
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  Show Graph
                </>
              )}
            </button>
          </div>
        </div>

        <div id={graphPanelId} hidden={!graphExpanded}>
          {graphExpanded &&
            (activeGraphView === 'subsystems' && boundaries.length > 0 ? (
              <BlastRadiusGraph
                boundaries={boundaries}
                blastRadius={doc.changeMap?.blastRadius ?? 'medium'}
                selectedSubsystem={selectedSubsystem}
                selectedBoundaryId={selectedBoundaryId}
                onSelectSubsystem={handleSelectSubsystem}
                onSelectBoundary={handleSelectBoundary}
              />
            ) : (
              <CrossFileImpactGraph
                doc={doc}
                checkedFileIds={checkedFileIds}
                needsFollowUpFileIds={needsFollowUpFileIds}
                onJumpToFile={onJumpToFile}
              />
            ))}
        </div>
      </section>

      {/* Active Graph/Subsystem Filter Pill */}
      {hasGraphFilter && activeFilterLabel && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Filter className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" />
            <span className="font-semibold text-[var(--cc-accent)] truncate">
              Filtered by: {activeFilterLabel}
            </span>
            <span className="font-mono text-[11px] text-[var(--cc-text-secondary)] tabular-nums">
              · {matchingBoundaries.length} crossing{matchingBoundaries.length === 1 ? '' : 's'} ·{' '}
              {matchingFileIds?.size ?? 0} file{(matchingFileIds?.size ?? 0) === 1 ? '' : 's'}
            </span>
          </div>
          <button
            type="button"
            onClick={clearGraphFilter}
            className="cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--cc-accent-border)] bg-[var(--cc-bg-surface)] text-[11px] font-semibold text-[var(--cc-accent)] hover:bg-[var(--cc-bg-elevated)] transition-colors shrink-0"
          >
            <X className="w-3 h-3" />
            Clear
          </button>
        </div>
      )}

      {/* Flattened 3-Column Grouped File Breakdown */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[var(--cc-text-muted)]" />
            File Breakdown by Architectural Layer
          </h2>
          <span className="text-xs text-[var(--cc-text-muted)]">
            {hasGraphFilter
              ? 'Showing files linked to the active subsystem / boundary filter'
              : 'Click any file to inspect its diff'}
          </span>
        </div>

        {columns.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-6 text-center text-xs text-[var(--cc-text-muted)]">
            No files in this change.
          </div>
        ) : (
        <div className={`grid ${columnGridClass} gap-4`}>
          {columns.map((col) => (
            <div
              key={col.key}
              className="rounded-xl border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] overflow-hidden flex flex-col"
            >
              <div className="px-4 py-2.5 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${col.dot}`} />
                  <h3 className="cc-eyebrow text-[var(--cc-text-primary)]">{col.title}</h3>
                </div>
                <span className="text-xs font-mono text-[var(--cc-text-muted)] tabular-nums">
                  {hasGraphFilter ? `${col.files.length}/${col.allFiles.length}` : col.files.length}
                </span>
              </div>

              {col.files.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--cc-text-muted)]">
                  {hasGraphFilter && col.allFiles.length > 0
                    ? 'No matching files in this layer'
                    : 'No files in this layer'}
                </div>
              ) : (
                <div className="divide-y divide-[var(--cc-border-subtle)]">
                  {col.files.map((file) => (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => onJumpToFile(file.id)}
                      className={`w-full text-left px-4 py-3 hover:bg-[var(--cc-bg-elevated)] transition-colors group space-y-1.5 ${
                        hasGraphFilter ? 'border-l-2 border-l-[var(--cc-accent)]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--cc-text-primary)] group-hover:text-[var(--cc-accent)] truncate transition-colors">
                          {shortName(file.path)}
                        </span>
                        <span className="font-mono text-xs shrink-0 flex items-center gap-1 tabular-nums">
                          <span className="text-[var(--cc-positive)]">+{file.additions}</span>
                          <span className="text-[var(--cc-danger)]">-{file.deletions}</span>
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] leading-none font-mono uppercase ${FILE_STATUS_BADGE[file.status]}`}
                        >
                          {file.status}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--cc-text-muted)] truncate">
                          {file.path}
                        </span>
                      </div>
                      {file.summary && (
                        <p className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
                          {renderInlineMarkdown(file.summary)}
                        </p>
                      )}
                    </button>
                  ))}
                  {editingChangeMap && isAuthorMode && col.files.length > 0 && (
                    <div className="p-3 space-y-2 bg-[var(--cc-bg-code)]">
                      {col.files.map((file) => (
                        <div key={`edit-${file.id}`} className="space-y-1 text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[var(--cc-text-secondary)] truncate flex-1">
                              {shortName(file.path)}
                            </span>
                            <select
                              value={classifyFileLayer(file)}
                              aria-label={`Layer for ${shortName(file.path)}`}
                              onChange={(e) =>
                                handleUpdateFileMeta(file.id, {
                                  category: e.target.value as FileCategory,
                                })
                              }
                              className="cc-input px-1.5 py-0.5 text-xs"
                            >
                              <option value="core">Core Logic</option>
                              <option value="wiring">Wiring &amp; Headers</option>
                              <option value="test">Tests</option>
                              <option value="config">Config</option>
                            </select>
                          </div>
                          <input
                            type="text"
                            aria-label={`Summary for ${shortName(file.path)}`}
                            value={file.summary ?? ''}
                            onChange={(e) =>
                              handleUpdateFileMeta(file.id, { summary: e.target.value })
                            }
                            placeholder="Edit plain-English file summary…"
                            className="cc-input w-full px-2 py-1 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
        )}
      </section>

      {/* System Boundary Crossings (hidden in Reviewer mode when empty; single Author action when empty) */}
      {boundaries.length === 0 ? (
        isAuthorMode ? (
          <section className="space-y-3" aria-label="System Boundary Crossings">
            <div className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-[var(--cc-text-secondary)]">
                <Network className="w-4 h-4 text-[var(--cc-signal)] shrink-0" />
                <span>Document cross-subsystem contracts or RPCs touched by this change.</span>
              </div>
              <button
                type="button"
                aria-expanded={showAddBoundary}
                onClick={() => {
                  setNewBndErrors({});
                  setShowAddBoundary((v) => !v);
                }}
                className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs shrink-0"
              >
                {showAddBoundary ? (
                  <X className="w-3.5 h-3.5" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                {showAddBoundary ? 'Cancel' : 'Add Boundary Crossing'}
              </button>
            </div>

            {showAddBoundary && renderAddBoundaryForm()}
          </section>
        ) : null
      ) : (
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={boundariesExpanded}
            aria-controls={boundariesPanelId}
            onClick={() => setBoundariesExpanded((prev) => !prev)}
            className="cc-touch-pill inline-flex items-center gap-2 text-left text-sm font-semibold text-[var(--cc-text-primary)] hover:text-[var(--cc-accent)] transition-colors"
          >
            <Network className="w-4 h-4 text-[var(--cc-signal)] shrink-0" />
            <span>System Boundary Crossings</span>
            <span className="font-mono text-[10px] font-medium px-1.5 py-0.5 rounded-full border border-[var(--cc-border-default)] bg-[var(--cc-bg-surface)] text-[var(--cc-text-muted)] tabular-nums">
              {hasGraphFilter
                ? `${matchingBoundaries.length}/${boundaries.length}`
                : boundaries.length}
            </span>
            {boundariesExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--cc-text-muted)] shrink-0" />
            )}
          </button>
          <span className="text-[11px] text-[var(--cc-text-muted)]">
            {hasGraphFilter
              ? `${matchingBoundaries.length} of ${boundaries.length} crossing(s) shown`
              : `${boundaries.length} boundary crossing(s) mapped`}
          </span>
        </div>

        <div id={boundariesPanelId} hidden={!boundariesExpanded} className="space-y-3">
          {boundariesExpanded && (
            <>

        {editingChangeMap && isAuthorMode && renderAddBoundaryForm()}

        <div className="space-y-4">
          {matchingBoundaries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-6 text-center text-xs text-[var(--cc-text-muted)] space-y-2">
              <p>No boundary crossings match the active filter.</p>
              <button
                type="button"
                onClick={clearGraphFilter}
                className="text-[var(--cc-accent)] hover:underline font-medium"
              >
                Clear filter
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {matchingBoundaries.map((bnd) => {
                const riskSignal = resolveBoundaryRiskSignal(
                  bnd,
                  doc.changeMap?.blastRadius ?? 'medium'
                );
                const riskStyle = RISK_CARD_STYLES[riskSignal.tone];
                const isSelectedCard = selectedBoundaryId === bnd.id;

                return (
                  <div
                    key={bnd.id}
                    data-boundary-card={bnd.id}
                    className={`rounded-xl border bg-[var(--cc-bg-surface)] p-4 flex flex-col justify-between gap-3 transition-colors ${
                      isSelectedCard
                        ? 'border-[var(--cc-accent-border)] ring-1 ring-[var(--cc-accent)]/35'
                        : 'border-[var(--cc-border-subtle)]'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectSubsystem(
                                activeSubsystemKey === normalizeSubsystemKey(bnd.from)
                                  ? null
                                  : bnd.from
                              )
                            }
                            title={`Filter by ${bnd.from}`}
                            className="px-2 py-1 rounded-md bg-[var(--cc-bg-code)] border border-[var(--cc-border-default)] hover:border-[var(--cc-accent-border)] text-[var(--cc-accent)] truncate transition-colors"
                          >
                            {bnd.from}
                          </button>
                          <ArrowRight className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0" />
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectSubsystem(
                                activeSubsystemKey === normalizeSubsystemKey(bnd.to)
                                  ? null
                                  : bnd.to
                              )
                            }
                            title={`Filter by ${bnd.to}`}
                            className="px-2 py-1 rounded-md bg-[var(--cc-bg-code)] border border-[var(--cc-border-default)] hover:border-[var(--cc-positive-border)] text-[var(--cc-positive)] truncate transition-colors"
                          >
                            {bnd.to}
                          </button>
                        </div>
                        {isAuthorMode && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-expanded={editingBoundaryId === bnd.id}
                              onClick={() => {
                                if (editingBoundaryId === bnd.id) {
                                  cancelBoundaryEdit();
                                } else {
                                  openBoundaryEdit(bnd);
                                }
                              }}
                              title="Edit boundary"
                              aria-label={`Edit boundary ${bnd.from} to ${bnd.to}`}
                              className="cc-touch-target min-w-[32px] min-h-[32px] p-1.5 rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-signal)] hover:bg-[var(--cc-bg-hover)] transition-colors inline-flex items-center justify-center shrink-0"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const index = boundaries.findIndex((item) => item.id === bnd.id);
                                setPendingDeleteBoundary({
                                  boundary: bnd,
                                  index: index >= 0 ? index : 0,
                                });
                              }}
                              title="Delete boundary"
                              aria-label={`Delete boundary ${bnd.from} to ${bnd.to}`}
                              className="cc-touch-target min-w-[32px] min-h-[32px] p-1.5 rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:bg-[var(--cc-bg-hover)] transition-colors inline-flex items-center justify-center shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {editingBoundaryId === bnd.id && isAuthorMode ? (
                        (() => {
                          const fromVal = boundaryEditDraft?.from ?? bnd.from;
                          const toVal = boundaryEditDraft?.to ?? bnd.to;
                          const protocolVal = boundaryEditDraft?.protocol ?? bnd.protocol;
                          const riskVal = boundaryEditDraft?.riskNote ?? bnd.riskNote;
                          const severityVal =
                            boundaryEditDraft?.severity ?? bnd.severity ?? 'medium';
                          return (
                            <form
                              noValidate
                              onSubmit={(e) => handleSaveBoundaryEdit(e, bnd)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  cancelBoundaryEdit();
                                }
                              }}
                              className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-bg-code)] p-3 space-y-2 text-xs"
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <input
                                    ref={editBoundaryFromRef}
                                    type="text"
                                    aria-label="Edit from subsystem"
                                    aria-invalid={Boolean(boundaryEditErrors.from)}
                                    value={fromVal}
                                    onChange={(e) =>
                                      handleBoundaryDraftChange(bnd, 'from', e.target.value)
                                    }
                                    placeholder="From subsystem"
                                    className="cc-input w-full px-2.5 py-1.5"
                                  />
                                  {boundaryEditErrors.from && (
                                    <p
                                      role="alert"
                                      className="mt-1 text-[11px] text-[var(--cc-danger)]"
                                    >
                                      {boundaryEditErrors.from}
                                    </p>
                                  )}
                                </div>
                                <div>
                                  <input
                                    ref={editBoundaryToRef}
                                    type="text"
                                    aria-label="Edit to subsystem"
                                    aria-invalid={Boolean(boundaryEditErrors.to)}
                                    value={toVal}
                                    onChange={(e) =>
                                      handleBoundaryDraftChange(bnd, 'to', e.target.value)
                                    }
                                    placeholder="To subsystem"
                                    className="cc-input w-full px-2.5 py-1.5"
                                  />
                                  {boundaryEditErrors.to && (
                                    <p
                                      role="alert"
                                      className="mt-1 text-[11px] text-[var(--cc-danger)]"
                                    >
                                      {boundaryEditErrors.to}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <input
                                    ref={editBoundaryProtocolRef}
                                    type="text"
                                    aria-label="Edit protocol or RPC"
                                    aria-invalid={Boolean(boundaryEditErrors.protocol)}
                                    value={protocolVal}
                                    onChange={(e) =>
                                      handleBoundaryDraftChange(bnd, 'protocol', e.target.value)
                                    }
                                    placeholder="Protocol / RPC"
                                    className="cc-input w-full px-2.5 py-1.5 font-mono"
                                  />
                                  {boundaryEditErrors.protocol && (
                                    <p
                                      role="alert"
                                      className="mt-1 text-[11px] text-[var(--cc-danger)]"
                                    >
                                      {boundaryEditErrors.protocol}
                                    </p>
                                  )}
                                </div>
                                <select
                                  aria-label="Edit boundary risk severity"
                                  value={severityVal}
                                  onChange={(e) =>
                                    handleBoundaryDraftChange(
                                      bnd,
                                      'severity',
                                      e.target.value as NonNullable<ChangeMapBoundary['severity']>
                                    )
                                  }
                                  className="cc-input w-full px-2.5 py-1.5 self-start"
                                >
                                  <option value="high">High risk</option>
                                  <option value="medium">Medium risk</option>
                                  <option value="low">Low risk</option>
                                </select>
                              </div>
                              <div>
                                <textarea
                                  ref={editBoundaryRiskRef}
                                  rows={2}
                                  aria-label="Edit boundary risk note"
                                  aria-invalid={Boolean(boundaryEditErrors.riskNote)}
                                  value={riskVal}
                                  onChange={(e) =>
                                    handleBoundaryDraftChange(bnd, 'riskNote', e.target.value)
                                  }
                                  placeholder="Boundary risk note"
                                  className="cc-input w-full px-2.5 py-1.5"
                                />
                                {boundaryEditErrors.riskNote && (
                                  <p
                                    role="alert"
                                    className="mt-1 text-[11px] text-[var(--cc-danger)]"
                                  >
                                    {boundaryEditErrors.riskNote}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center justify-end gap-2 pt-0.5">
                                <button
                                  type="button"
                                  onClick={cancelBoundaryEdit}
                                  className="cc-btn-ghost px-2.5 py-1 text-xs"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  className="cc-btn-primary px-3 py-1 text-xs"
                                >
                                  Save Changes
                                </button>
                              </div>
                            </form>
                          );
                        })()
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              aria-pressed={isSelectedCard}
                              onClick={() =>
                                handleSelectBoundary(isSelectedCard ? null : bnd.id)
                              }
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[11px] font-mono text-[var(--cc-accent)] hover:opacity-90 transition-opacity"
                            >
                              {bnd.protocol}
                            </button>
                            <span
                              title={
                                riskSignal.explicit
                                  ? `Declared ${riskSignal.severity} severity`
                                  : `Inferred ${riskSignal.severity} severity`
                              }
                              className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-mono uppercase font-semibold ${riskStyle.badge}`}
                            >
                              {riskStyle.label}
                            </span>
                          </div>

                          <div
                            className={`rounded-lg border p-2.5 text-xs text-[var(--cc-text-primary)] leading-relaxed flex items-start gap-2 ${riskStyle.box}`}
                          >
                            <AlertTriangle
                              className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${riskStyle.icon}`}
                            />
                            <span>{renderInlineMarkdown(bnd.riskNote)}</span>
                          </div>
                        </>
                      )}
                    </div>

                    {bnd.fileIds.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--cc-border-subtle)]">
                        {bnd.fileIds.map((fid) => {
                          const file = fileIndex.byId.get(fid);
                          if (!file) return null;
                          return (
                            <button
                              key={fid}
                              type="button"
                              onClick={() => onJumpToFile(fid)}
                              title={`Inspect ${file.path} in Diff Browser`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] hover:border-[var(--cc-accent-border)] text-[10px] font-mono text-[var(--cc-text-secondary)] hover:text-[var(--cc-accent)] transition-colors"
                            >
                              <FileCode2 className="w-3 h-3 text-[var(--cc-accent)]" />
                              {shortName(file.path)}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
            </>
          )}
        </div>
      </section>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteBoundary)}
        title="Delete Boundary Crossing"
        description={
          pendingDeleteBoundary
            ? `Delete the boundary crossing "${pendingDeleteBoundary.boundary.from} → ${pendingDeleteBoundary.boundary.to}" (${pendingDeleteBoundary.boundary.protocol})?`
            : ''
        }
        confirmLabel="Delete Boundary"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          if (pendingDeleteBoundary) {
            const { boundary, index } = pendingDeleteBoundary;
            handleDeleteBoundary(boundary.id);
            onShowToast?.(`Deleted boundary "${boundary.from} → ${boundary.to}"`, 'info', {
              action: {
                label: 'Undo',
                onClick: () => {
                  if (onUndo) {
                    onUndo();
                    return;
                  }
                  onUpdateDoc((prev) => {
                    const existing = prev.changeMap?.boundaries ?? [];
                    if (existing.some((b) => b.id === boundary.id)) return prev;
                    const next = [...existing];
                    next.splice(Math.min(Math.max(0, index), next.length), 0, boundary);
                    return {
                      ...prev,
                      updatedAt: new Date().toISOString(),
                      changeMap: {
                        summary: prev.changeMap?.summary ?? prev.summary,
                        blastRadius: prev.changeMap?.blastRadius ?? 'medium',
                        subsystems: prev.changeMap?.subsystems ?? [],
                        boundaries: next,
                        ...(prev.changeMap?.origin ? { origin: prev.changeMap.origin } : {}),
                      },
                    };
                  });
                },
              },
            });
          }
          setPendingDeleteBoundary(null);
        }}
        onCancel={() => setPendingDeleteBoundary(null)}
      />
    </>
  );
}
