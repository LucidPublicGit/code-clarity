import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Code2,
  Flag,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AssumptionItem, ClarityDocument, CodeAnchor } from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import { shortName } from '@shared/pathUtils';
import {
  RISK_STATUS_META,
  getRiskStatusMeta,
  sortRisksActionFirst,
  summarizeRiskDispositions,
  type RiskTone,
} from '@shared/riskSemantics';
import { renderInlineMarkdown } from '@/lib/markdown';
import { getScrollBehavior } from '@/lib/motion';
import { useReadingDepth } from '@/lib/readingDepth';
import type { FileIndex, ReadinessShowToastFn } from './types';
import {
  AnchorCodeSnippet,
  DEFAULT_RECHECK_REASON,
  hasResolvableAnchorSnippet,
  SEVERITY_STYLES,
} from './shared';
import { ConfirmDialog } from './ConfirmDialog';

const CATEGORY_LABELS: Record<string, string> = {
  correctness: 'Correctness',
  performance: 'Performance',
  security: 'Security',
  concurrency: 'Concurrency',
  threading: 'Threading',
  lifetime: 'Lifetime',
  state: 'State',
  compatibility: 'Compatibility',
  'api-contract': 'API Contract',
  api_contract: 'API Contract',
  api: 'API Contract',
  'error-handling': 'Error Handling',
  error_handling: 'Error Handling',
  networking: 'Networking',
  memory: 'Memory',
  'data-integrity': 'Data Integrity',
  data_integrity: 'Data Integrity',
};

function formatRiskCategory(category: string): string {
  const key = category.trim().toLowerCase();
  if (CATEGORY_LABELS[key]) return CATEGORY_LABELS[key];
  return category
    .trim()
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

const RISK_TONE_STYLES: Record<
  RiskTone,
  {
    badge: string;
    mitigationBorder: string;
    mitigationHeading: string;
    card: string;
    icon: typeof Flag;
  }
> = {
  danger: {
    badge:
      'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)]',
    mitigationBorder: 'border-[var(--cc-danger-border)]',
    mitigationHeading: 'text-[var(--cc-danger)]',
    card: 'border-[var(--cc-danger-border)] bg-[var(--cc-bg-surface)]',
    icon: Flag,
  },
  signal: {
    badge:
      'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)]',
    mitigationBorder: 'border-[var(--cc-signal-border)]',
    mitigationHeading: 'text-[var(--cc-signal)]',
    card: 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)]',
    icon: Clock,
  },
  positive: {
    badge:
      'bg-[var(--cc-positive-soft)]/70 border-[var(--cc-positive-border)] text-[var(--cc-positive)]',
    mitigationBorder: 'border-[var(--cc-positive-border)]',
    mitigationHeading: 'text-[var(--cc-positive)]',
    card: 'border-[var(--cc-positive-border)]/60 bg-[var(--cc-bg-surface)]/80',
    icon: CheckCircle2,
  },
};

export interface AssumptionsTabProps {
  doc: ClarityDocument;
  isAuthorMode: boolean;
  auditingRisks: boolean;
  aiProviderLabel?: string;
  fileIndex: FileIndex;
  highlightedAssumptionId?: string | null;
  highlightNonce?: number;
  onUpdateDoc: (updater: (prev: ClarityDocument) => ClarityDocument) => void;
  onRunAiRiskAudit?: () => void;
  onJumpToAnchor: (anchor: CodeAnchor) => void;
  onShowToast?: ReadinessShowToastFn;
  onUndo?: () => void;
}

export function AssumptionsTab({
  doc,
  isAuthorMode,
  auditingRisks,
  aiProviderLabel,
  fileIndex,
  highlightedAssumptionId = null,
  highlightNonce,
  onUpdateDoc,
  onRunAiRiskAudit,
  onJumpToAnchor,
  onShowToast,
  onUndo,
}: AssumptionsTabProps) {
  const fieldPrefix = useId();
  const matrixPanelId = useId();
  const canRunAiAudit = isAuthorMode && Boolean(onRunAiRiskAudit);
  const [readingDepth] = useReadingDepth();

  const [matrixExpanded, setMatrixExpanded] = useState(false);
  const [expandedHandledIds, setExpandedHandledIds] = useState<Set<string>>(() => new Set());
  const [expandedSnippetIds, setExpandedSnippetIds] = useState<Set<string>>(() => new Set());
  const [editingAsmId, setEditingAsmId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    statement: string;
    ifViolated: string;
    guardOrMitigation: string;
  } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const editStatementInputRef = useRef<HTMLInputElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [activeHighlightedId, setActiveHighlightedId] = useState<string | null>(null);
  const [pendingDeleteAssumption, setPendingDeleteAssumption] = useState<{
    item: AssumptionItem;
    index: number;
  } | null>(null);
  const [unresolvedOnly, setUnresolvedOnly] = useState(false);
  const [severityFilter, setSeverityFilter] = useState<'all' | AssumptionItem['severity']>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AssumptionItem['status']>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddAssumption, setShowAddAssumption] = useState(false);
  const [newAsmStatement, setNewAsmStatement] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const newAsmStatementRef = useRef<HTMLInputElement | null>(null);
  const [newAsmCategory, setNewAsmCategory] = useState<AssumptionItem['category']>('state');
  const [newAsmSeverity, setNewAsmSeverity] = useState<AssumptionItem['severity']>('medium');
  const [newAsmStatus, setNewAsmStatus] = useState<AssumptionItem['status']>('unverified');
  const [newAsmIfViolated, setNewAsmIfViolated] = useState('');
  const [newAsmGuard, setNewAsmGuard] = useState('');
  const firstFileId = doc.files[0]?.id ?? '';
  const [newAsmFileId, setNewAsmFileId] = useState<string>(firstFileId);
  const [newAsmLine, setNewAsmLine] = useState('');

  useEffect(() => {
    setNewAsmFileId(firstFileId);
  }, [doc.id, firstFileId]);

  useEffect(() => {
    if (readingDepth === 'skim') {
      setMatrixExpanded(false);
    }
    setExpandedSnippetIds(new Set());
  }, [readingDepth]);

  useEffect(() => {
    setMatrixExpanded(false);
    setSearchQuery('');
    setEditingAsmId(null);
    setEditDraft(null);
    setEditError(null);
    setAddError(null);
    setExpandedHandledIds(new Set());
    setExpandedSnippetIds(new Set());
    setActiveHighlightedId(null);
  }, [doc.id]);

  useEffect(() => {
    if (!highlightedAssumptionId) {
      setActiveHighlightedId(null);
      return;
    }
    const targetItem = (doc.assumptions ?? []).find((a) => a.id === highlightedAssumptionId);
    if (!targetItem) return;

    setUnresolvedOnly(false);
    setSeverityFilter('all');
    setStatusFilter('all');
    setSearchQuery('');
    if (targetItem.status === 'verified') {
      setExpandedHandledIds((prev) => {
        if (prev.has(targetItem.id)) return prev;
        const next = new Set(prev);
        next.add(targetItem.id);
        return next;
      });
    }
    setActiveHighlightedId(targetItem.id);

    const rafId = window.requestAnimationFrame(() => {
      const cardEl = cardRefs.current.get(targetItem.id);
      if (cardEl && typeof cardEl.scrollIntoView === 'function') {
        cardEl.scrollIntoView({
          behavior: getScrollBehavior('smooth'),
          block: 'center',
        });
      }
    });
    const timerId = window.setTimeout(() => {
      setActiveHighlightedId((current) => (current === targetItem.id ? null : current));
    }, 2800);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [doc.assumptions, highlightedAssumptionId, highlightNonce]);

  useEffect(() => {
    setAddError(null);
    if (!isAuthorMode) {
      setEditingAsmId(null);
      setEditDraft(null);
      setEditError(null);
    }
  }, [isAuthorMode]);

  useEffect(() => {
    if (editingAsmId) {
      editStatementInputRef.current?.focus();
    }
  }, [editingAsmId]);

  const toggleHandledExpanded = (id: string) => {
    setExpandedHandledIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSnippetExpanded = (id: string) => {
    setExpandedSnippetIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const assumptions = doc.assumptions ?? [];

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const dispositionSummary = useMemo(
    () => summarizeRiskDispositions(assumptions),
    [assumptions]
  );

  const filteredAssumptions = useMemo(() => {
    const filtered = assumptions.filter((a) => {
      if (unresolvedOnly && a.status === 'verified') return false;
      if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (normalizedSearch) {
        const meta = getRiskStatusMeta(a.status);
        const haystack = [
          a.statement,
          a.category,
          formatRiskCategory(a.category),
          a.severity,
          a.status,
          meta.label,
          meta.shortLabel,
          a.ifViolated,
          a.guardOrMitigation,
          a.anchor?.label ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(normalizedSearch)) return false;
      }
      return true;
    });
    return sortRisksActionFirst(filtered);
  }, [assumptions, normalizedSearch, unresolvedOnly, severityFilter, statusFilter]);

  const unresolvedCount = dispositionSummary.pendingCount;

  const riskMatrix = useMemo(() => {
    const counts: Record<
      AssumptionItem['severity'],
      Record<AssumptionItem['status'], number>
    > = {
      high: { flagged: 0, unverified: 0, verified: 0 },
      medium: { flagged: 0, unverified: 0, verified: 0 },
      low: { flagged: 0, unverified: 0, verified: 0 },
    };
    for (const a of assumptions) {
      counts[a.severity][a.status] += 1;
    }
    return counts;
  }, [assumptions]);

  const matrixSeverities: Array<{ value: AssumptionItem['severity']; label: string }> = [
    { value: 'high', label: 'High' },
    { value: 'medium', label: 'Medium' },
    { value: 'low', label: 'Low' },
  ];

  const matrixStatuses: Array<AssumptionItem['status']> = [
    'flagged',
    'unverified',
    'verified',
  ];

  const getMatrixCellStyle = (
    st: AssumptionItem['status'],
    count: number
  ): string => {
    if (count === 0) {
      return 'bg-[var(--cc-bg-code)] border-[var(--cc-border-subtle)] text-[var(--cc-text-faint)] hover:border-[var(--cc-border-default)] hover:text-[var(--cc-text-muted)]';
    }
    const tone = RISK_STATUS_META[st].tone;
    if (tone === 'danger') {
      return 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)] font-semibold hover:opacity-90';
    }
    if (tone === 'signal') {
      return 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-semibold hover:opacity-90';
    }
    return 'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)] font-semibold hover:opacity-90';
  };

  const hasMatrixFilter = unresolvedOnly || severityFilter !== 'all' || statusFilter !== 'all';
  const hasActiveFilter = hasMatrixFilter || normalizedSearch.length > 0;

  const clearAllFilters = () => {
    setUnresolvedOnly(false);
    setSeverityFilter('all');
    setStatusFilter('all');
    setSearchQuery('');
  };

  const handleToggleSeverityRow = (sev: AssumptionItem['severity']) => {
    const isAlreadyActive = !unresolvedOnly && severityFilter === sev && statusFilter === 'all';
    setUnresolvedOnly(false);
    setStatusFilter('all');
    setSeverityFilter(isAlreadyActive ? 'all' : sev);
  };

  const handleToggleStatusCol = (st: AssumptionItem['status']) => {
    const isAlreadyActive = !unresolvedOnly && statusFilter === st && severityFilter === 'all';
    setUnresolvedOnly(false);
    setSeverityFilter('all');
    setStatusFilter(isAlreadyActive ? 'all' : st);
  };

  const handleToggleMatrixCell = (
    sev: AssumptionItem['severity'],
    st: AssumptionItem['status']
  ) => {
    const isAlreadyActive = !unresolvedOnly && severityFilter === sev && statusFilter === st;
    setUnresolvedOnly(false);
    if (isAlreadyActive) {
      setSeverityFilter('all');
      setStatusFilter('all');
    } else {
      setSeverityFilter(sev);
      setStatusFilter(st);
    }
  };

  const handleSetAssumptionStatus = (id: string, status: AssumptionItem['status']) => {
    if (status === 'verified') {
      setExpandedHandledIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    }
    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      assumptions: (prev.assumptions ?? []).map((a) => (a.id === id ? { ...a, status } : a)),
    }));
  };

  const handlePatchAssumption = (id: string, patch: Partial<AssumptionItem>) => {
    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      assumptions: (prev.assumptions ?? []).map((a) => (a.id === id ? { ...a, ...patch } : a)),
    }));
  };

  const openInlineEdit = (item: AssumptionItem) => {
    setEditingAsmId(item.id);
    setEditDraft({
      statement: item.statement,
      ifViolated: item.ifViolated,
      guardOrMitigation: item.guardOrMitigation,
    });
    setEditError(null);
  };

  const cancelInlineEdit = () => {
    setEditingAsmId(null);
    setEditDraft(null);
    setEditError(null);
  };

  const handleInlineDraftChange = (
    item: AssumptionItem,
    field: 'statement' | 'ifViolated' | 'guardOrMitigation',
    nextValue: string
  ) => {
    setEditDraft((prev) => ({
      statement: prev?.statement ?? item.statement,
      ifViolated: prev?.ifViolated ?? item.ifViolated,
      guardOrMitigation: prev?.guardOrMitigation ?? item.guardOrMitigation,
      [field]: nextValue,
    }));
    if (field === 'statement' && nextValue.trim().length > 0) {
      setEditError(null);
    }
  };

  const handleSaveInlineEdit = (e: React.FormEvent, item: AssumptionItem) => {
    e.preventDefault();
    const draft = editDraft ?? {
      statement: item.statement,
      ifViolated: item.ifViolated,
      guardOrMitigation: item.guardOrMitigation,
    };
    const trimmedStatement = draft.statement.trim();
    if (!trimmedStatement) {
      setEditError('Risk or assumption statement is required.');
      editStatementInputRef.current?.focus();
      return;
    }

    handlePatchAssumption(item.id, {
      statement: trimmedStatement,
      ifViolated: draft.ifViolated.trim() || item.ifViolated,
      guardOrMitigation: draft.guardOrMitigation.trim() || item.guardOrMitigation,
    });
    cancelInlineEdit();
  };

  const handleDeleteAssumption = (id: string) => {
    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      assumptions: (prev.assumptions ?? []).filter((a) => a.id !== id),
    }));
  };

  const closeAddAssumption = () => {
    setShowAddAssumption(false);
    setAddError(null);
  };

  const handleAddAssumption = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedStatement = newAsmStatement.trim();
    if (!trimmedStatement) {
      setAddError('Risk or assumption statement is required.');
      newAsmStatementRef.current?.focus();
      return;
    }

    const selectedFile = newAsmFileId ? fileIndex.byId.get(newAsmFileId) : undefined;
    const parsedLine = isAuthorMode ? Number.parseInt(newAsmLine, 10) : Number.NaN;
    const hasValidLine = Number.isFinite(parsedLine) && parsedLine > 0;
    const anchor: CodeAnchor | undefined = selectedFile
      ? {
          fileId: selectedFile.id,
          filePath: selectedFile.path,
          startLine: hasValidLine ? parsedLine : undefined,
          endLine: hasValidLine ? parsedLine : undefined,
          label: `${shortName(selectedFile.path) || selectedFile.path}${hasValidLine ? `:${parsedLine}` : ''}`,
        }
      : undefined;

    const item: AssumptionItem = isAuthorMode
      ? {
          id: createUniqueId('asm'),
          statement: trimmedStatement,
          category: newAsmCategory,
          severity: newAsmSeverity,
          ifViolated: newAsmIfViolated.trim() || 'Potential runtime bug or unexpected behavior.',
          guardOrMitigation: newAsmGuard.trim() || 'Needs explicit verification during review.',
          status: newAsmStatus,
          anchor,
        }
      : {
          id: createUniqueId('asm'),
          statement: trimmedStatement,
          category: 'state',
          severity: newAsmSeverity,
          ifViolated: 'Flagged during review for follow-up.',
          guardOrMitigation: 'Needs author response or fix before merge.',
          status: 'flagged',
          anchor,
        };

    onUpdateDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      assumptions: [item, ...(prev.assumptions ?? [])],
    }));

    setNewAsmStatement('');
    setNewAsmIfViolated('');
    setNewAsmGuard('');
    setNewAsmLine('');
    setAddError(null);
    setShowAddAssumption(false);
  };

  return (
    <>
      {/* Toolbar */}
      <section className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--cc-text-primary)] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[var(--cc-danger)]" />
              Risks &amp; Assumptions
            </h2>
            <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
              {canRunAiAudit
                ? 'Review key risks and assumptions in this change. Update status or run an AI Risk Audit to surface hidden edge cases.'
                : 'Review key risks and assumptions in this change and update each item’s status as you verify it.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canRunAiAudit && (
              <button
                type="button"
                onClick={onRunAiRiskAudit}
                disabled={auditingRisks}
                className="cc-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-60 disabled:cursor-wait"
              >
                {auditingRisks ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {auditingRisks
                  ? 'Auditing Diff…'
                  : `Run AI Risk Audit${aiProviderLabel ? ` (${aiProviderLabel})` : ''}`}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setAddError(null);
                setShowAddAssumption((v) => !v);
              }}
              className="cc-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              {isAuthorMode ? (
                <>
                  <Plus className="w-3.5 h-3.5 text-[var(--cc-positive)]" />
                  Add Risk / Assumption
                </>
              ) : (
                <>
                  <Flag className="w-3.5 h-3.5 text-[var(--cc-danger)]" />
                  Flag a Risk
                </>
              )}
            </button>
          </div>
        </div>

        {/* Compact Search & Quick Triage Bar */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[var(--cc-border-subtle)] text-xs">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[var(--cc-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search risks and assumptions"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search risks & assumptions…"
              className="cc-input w-full pl-8 pr-7 py-1.5 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            aria-pressed={unresolvedOnly}
            aria-label={`Unresolved only (${unresolvedCount})`}
            onClick={() => {
              setUnresolvedOnly((v) => !v);
              setStatusFilter('all');
              setSeverityFilter('all');
            }}
            className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
              unresolvedOnly
                ? dispositionSummary.todoCount > 0
                  ? 'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)] font-semibold'
                  : 'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-semibold'
                : 'bg-[var(--cc-bg-code)] border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
            }`}
          >
            {unresolvedOnly &&
              (dispositionSummary.todoCount > 0 ? (
                <Flag className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : (
                <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
              ))}
            <span>Unresolved only</span>
          </button>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="cc-touch-pill inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[11px] font-mono font-semibold text-[var(--cc-accent)] hover:opacity-90 transition-opacity"
            >
              <X className="w-3 h-3" />
              Reset filters ({filteredAssumptions.length}/{assumptions.length})
            </button>
          )}
        </div>
      </section>

      {/* Author Full Form vs. Reviewer Compact Quick-Flag Form */}
      {showAddAssumption && (
        <form
          noValidate
          onSubmit={handleAddAssumption}
          className="rounded-xl border border-[var(--cc-accent-border)] bg-[var(--cc-bg-surface)] p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-[var(--cc-accent)]">
            {isAuthorMode ? 'Add Risk / Assumption' : 'Flag a Risk'}
          </div>
          {isAuthorMode ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-3">
                <label
                  htmlFor={`${fieldPrefix}-statement`}
                  className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                >
                  Risk or Assumption *
                </label>
                <input
                  ref={newAsmStatementRef}
                  id={`${fieldPrefix}-statement`}
                  type="text"
                  aria-required="true"
                  aria-invalid={Boolean(addError)}
                  aria-describedby={addError ? `${fieldPrefix}-statement-error` : undefined}
                  value={newAsmStatement}
                  onChange={(e) => {
                    setNewAsmStatement(e.target.value);
                    if (addError && e.target.value.trim().length > 0) {
                      setAddError(null);
                    }
                  }}
                  placeholder="e.g. Auth middleware always runs before route handlers"
                  className="cc-input w-full px-3 py-1.5 text-xs"
                />
                {addError && (
                  <p
                    id={`${fieldPrefix}-statement-error`}
                    role="alert"
                    className="mt-1 text-[11px] text-[var(--cc-danger)]"
                  >
                    {addError}
                  </p>
                )}
              </div>
              <div>
                <label
                  htmlFor={`${fieldPrefix}-category`}
                  className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                >
                  Category
                </label>
                <select
                  id={`${fieldPrefix}-category`}
                  value={newAsmCategory}
                  onChange={(e) => setNewAsmCategory(e.target.value as AssumptionItem['category'])}
                  className="cc-input w-full px-2.5 py-1.5 text-xs"
                >
                  <option value="networking">Networking</option>
                  <option value="threading">Threading</option>
                  <option value="lifetime">Lifetime</option>
                  <option value="state">State</option>
                  <option value="security">Security</option>
                  <option value="performance">Performance</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor={`${fieldPrefix}-severity`}
                  className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                >
                  Severity
                </label>
                <select
                  id={`${fieldPrefix}-severity`}
                  value={newAsmSeverity}
                  onChange={(e) => setNewAsmSeverity(e.target.value as AssumptionItem['severity'])}
                  className="cc-input w-full px-2.5 py-1.5 text-xs"
                >
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor={`${fieldPrefix}-status`}
                  className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                >
                  Initial Status
                </label>
                <select
                  id={`${fieldPrefix}-status`}
                  value={newAsmStatus}
                  onChange={(e) => setNewAsmStatus(e.target.value as AssumptionItem['status'])}
                  className="cc-input w-full px-2.5 py-1.5 text-xs"
                >
                  <option value="flagged">{RISK_STATUS_META.flagged.label}</option>
                  <option value="unverified">{RISK_STATUS_META.unverified.label}</option>
                  <option value="verified">{RISK_STATUS_META.verified.label}</option>
                </select>
              </div>
              <div className="md:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={`${fieldPrefix}-violated`}
                    className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                  >
                    If Violated
                  </label>
                  <input
                    id={`${fieldPrefix}-violated`}
                    type="text"
                    value={newAsmIfViolated}
                    onChange={(e) => setNewAsmIfViolated(e.target.value)}
                    placeholder="What fails if this risk occurs…"
                    className="cc-input w-full px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${fieldPrefix}-guard`}
                    className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                  >
                    {getRiskStatusMeta(newAsmStatus).mitigationHeading}
                  </label>
                  <input
                    id={`${fieldPrefix}-guard`}
                    type="text"
                    value={newAsmGuard}
                    onChange={(e) => setNewAsmGuard(e.target.value)}
                    placeholder={
                      newAsmStatus === 'flagged'
                        ? 'Required fix or safeguard needed before merge…'
                        : newAsmStatus === 'verified'
                          ? 'How this risk is already handled in the diff…'
                          : 'Guard or check to verify during review…'
                    }
                    className="cc-input w-full px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
              {doc.files.length > 0 && (
                <>
                  <div className="md:col-span-2">
                    <label
                      htmlFor={`${fieldPrefix}-file`}
                      className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                    >
                      Anchor File (optional)
                    </label>
                    <select
                      id={`${fieldPrefix}-file`}
                      value={newAsmFileId}
                      onChange={(e) => setNewAsmFileId(e.target.value)}
                      className="cc-input w-full px-2.5 py-1.5 text-xs"
                    >
                      <option value="">No file anchor</option>
                      {doc.files.map((f) => (
                        <option key={f.id} value={f.id}>
                          {shortName(f.path) || f.path}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor={`${fieldPrefix}-line`}
                      className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                    >
                      Line # (optional)
                    </label>
                    <input
                      id={`${fieldPrefix}-line`}
                      type="number"
                      min={1}
                      value={newAsmLine}
                      onChange={(e) => setNewAsmLine(e.target.value)}
                      placeholder="e.g. 56"
                      className="cc-input w-full px-3 py-1.5 text-xs"
                    />
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-3">
                <label
                  htmlFor={`${fieldPrefix}-statement`}
                  className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                >
                  Risk or Assumption *
                </label>
                <input
                  ref={newAsmStatementRef}
                  id={`${fieldPrefix}-statement`}
                  type="text"
                  aria-required="true"
                  aria-invalid={Boolean(addError)}
                  aria-describedby={addError ? `${fieldPrefix}-statement-error` : undefined}
                  value={newAsmStatement}
                  onChange={(e) => {
                    setNewAsmStatement(e.target.value);
                    if (addError && e.target.value.trim().length > 0) {
                      setAddError(null);
                    }
                  }}
                  placeholder="Describe the edge case or concern to flag…"
                  className="cc-input w-full px-3 py-1.5 text-xs"
                />
                {addError && (
                  <p
                    id={`${fieldPrefix}-statement-error`}
                    role="alert"
                    className="mt-1 text-[11px] text-[var(--cc-danger)]"
                  >
                    {addError}
                  </p>
                )}
              </div>
              <div>
                <label
                  htmlFor={`${fieldPrefix}-severity`}
                  className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                >
                  Severity
                </label>
                <select
                  id={`${fieldPrefix}-severity`}
                  value={newAsmSeverity}
                  onChange={(e) => setNewAsmSeverity(e.target.value as AssumptionItem['severity'])}
                  className="cc-input w-full px-2.5 py-1.5 text-xs"
                >
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
              {doc.files.length > 0 && (
                <div className="md:col-span-2">
                  <label
                    htmlFor={`${fieldPrefix}-file`}
                    className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                  >
                    File (optional)
                  </label>
                  <select
                    id={`${fieldPrefix}-file`}
                    value={newAsmFileId}
                    onChange={(e) => setNewAsmFileId(e.target.value)}
                    className="cc-input w-full px-2.5 py-1.5 text-xs"
                  >
                    <option value="">No file linked</option>
                    {doc.files.map((f) => (
                      <option key={f.id} value={f.id}>
                        {shortName(f.path) || f.path}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={closeAddAssumption}
              className="cc-btn-secondary px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
            <button type="submit" className="cc-btn-primary px-3 py-1.5 text-xs">
              {isAuthorMode ? 'Save Risk / Assumption' : 'Flag Risk'}
            </button>
          </div>
        </form>
      )}

      {/* Primary Disposition Filter Strip + Collapsible 2D Severity Matrix */}
      <section
        aria-label="Severity by status risk matrix"
        className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-4 py-3 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            data-testid="risk-disposition-summary"
            role="group"
            aria-label="Filter risks by disposition"
            className="inline-flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums"
          >
            {(
              [
                {
                  status: 'flagged',
                  label: RISK_STATUS_META.flagged.label,
                  count: dispositionSummary.todoCount,
                  icon: Flag,
                  activeCls:
                    'bg-[var(--cc-danger-soft)] border-[var(--cc-danger-border)] text-[var(--cc-danger)] font-semibold ring-1 ring-[var(--cc-danger)]/30',
                  populatedCls:
                    'bg-[var(--cc-danger-soft)]/70 border-[var(--cc-danger-border)] text-[var(--cc-danger)] font-medium hover:bg-[var(--cc-danger-soft)]',
                },
                {
                  status: 'unverified',
                  label: RISK_STATUS_META.unverified.label,
                  count: dispositionSummary.needsCheckCount,
                  icon: Clock,
                  activeCls:
                    'bg-[var(--cc-signal-soft)] border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-semibold ring-1 ring-[var(--cc-signal)]/30',
                  populatedCls:
                    'bg-[var(--cc-signal-soft)]/70 border-[var(--cc-signal-border)] text-[var(--cc-signal)] font-medium hover:bg-[var(--cc-signal-soft)]',
                },
                {
                  status: 'verified',
                  label: RISK_STATUS_META.verified.label,
                  count: dispositionSummary.handledCount,
                  icon: CheckCircle2,
                  activeCls:
                    'bg-[var(--cc-positive-soft)] border-[var(--cc-positive-border)] text-[var(--cc-positive)] font-semibold ring-1 ring-[var(--cc-positive)]/30',
                  populatedCls:
                    'bg-[var(--cc-positive-soft)]/60 border-[var(--cc-positive-border)] text-[var(--cc-positive)] hover:bg-[var(--cc-positive-soft)]',
                },
              ] as const
            ).map((pill) => {
              const Icon = pill.icon;
              const isSelected =
                !unresolvedOnly && severityFilter === 'all' && statusFilter === pill.status;
              return (
                <button
                  key={pill.status}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleToggleStatusCol(pill.status)}
                  className={`cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors ${
                    isSelected
                      ? pill.activeCls
                      : pill.count > 0
                        ? pill.populatedCls
                        : 'bg-[var(--cc-bg-code)] border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]'
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="font-mono font-semibold">{pill.count}</span>
                  <span>{pill.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {matrixExpanded && (
              <span className="hidden sm:inline text-[11px] text-[var(--cc-text-muted)]">
                Click any cell, row, or column to filter
              </span>
            )}
            <button
              type="button"
              aria-expanded={matrixExpanded}
              aria-controls={matrixPanelId}
              onClick={() => setMatrixExpanded((v) => !v)}
              className="cc-touch-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[11px] font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)] transition-colors"
            >
              {matrixExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--cc-text-muted)]" />
              )}
              <span>Severity Matrix</span>
            </button>
          </div>
        </div>

        <div id={matrixPanelId} hidden={!matrixExpanded} className="overflow-x-auto">
          {matrixExpanded && (
            <div className="min-w-[320px] space-y-1.5">
            {/* Column Headers (with interactive All reset + clickable Status columns) */}
            <div className="grid grid-cols-[88px_repeat(3,minmax(0,1fr))] gap-1.5 items-stretch text-[11px] font-mono text-[var(--cc-text-muted)]">
              <button
                type="button"
                aria-pressed={!hasMatrixFilter}
                onClick={() => {
                  setUnresolvedOnly(false);
                  setSeverityFilter('all');
                  setStatusFilter('all');
                }}
                className={`min-h-[38px] rounded-md border text-[10.5px] font-mono font-semibold uppercase tracking-wider transition-colors flex items-center justify-center ${
                  !hasMatrixFilter
                    ? 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)]'
                    : 'bg-[var(--cc-bg-code)] border-[var(--cc-border-subtle)] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)]'
                }`}
              >
                All ({assumptions.length})
              </button>
              {matrixStatuses.map((col) => {
                const colMeta = RISK_STATUS_META[col];
                const isColActive =
                  !unresolvedOnly && severityFilter === 'all' && statusFilter === col;
                return (
                  <button
                    key={col}
                    type="button"
                    aria-pressed={isColActive}
                    aria-label={`Filter ${colMeta.label} (${colMeta.columnSubtitle})`}
                    onClick={() => handleToggleStatusCol(col)}
                    className={`min-h-[38px] rounded-md border px-1.5 py-1 transition-colors flex flex-col items-center justify-center leading-tight ${
                      isColActive
                        ? 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] text-[var(--cc-accent)] font-semibold'
                        : 'border-transparent hover:border-[var(--cc-border-subtle)] hover:bg-[var(--cc-bg-code)] text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]'
                    }`}
                  >
                    <span className="text-[10.5px] font-mono uppercase tracking-wider font-semibold">
                      {colMeta.shortLabel}
                    </span>
                    <span className="text-[9.5px] font-sans normal-case tracking-normal text-[var(--cc-text-muted)]">
                      {colMeta.columnSubtitle}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Matrix Rows (with clickable Severity row headers) */}
            {matrixSeverities.map((row) => {
              const isRowActive =
                !unresolvedOnly && severityFilter === row.value && statusFilter === 'all';
              return (
                <div
                  key={row.value}
                  className="grid grid-cols-[88px_repeat(3,minmax(0,1fr))] gap-1.5 items-center"
                >
                  <button
                    type="button"
                    aria-pressed={isRowActive}
                    onClick={() => handleToggleSeverityRow(row.value)}
                    className={`cc-touch-target min-h-8 rounded-lg border px-2 inline-flex items-center gap-1.5 text-xs font-mono font-semibold transition-colors ${
                      SEVERITY_STYLES[row.value].text
                    } ${
                      isRowActive
                        ? 'bg-[var(--cc-accent-soft)] border-[var(--cc-accent-border)] ring-1 ring-[var(--cc-accent)]/40'
                        : 'border-transparent hover:border-[var(--cc-border-subtle)] hover:bg-[var(--cc-bg-code)]'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${SEVERITY_STYLES[row.value].dot}`} />
                    {row.label}
                  </button>

                  {matrixStatuses.map((col) => {
                    const colMeta = RISK_STATUS_META[col];
                    const count = riskMatrix[row.value][col];
                    const isSelected =
                      !unresolvedOnly &&
                      severityFilter === row.value &&
                      statusFilter === col;
                    return (
                      <button
                        key={`${row.value}-${col}`}
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={`Filter ${row.label} severity, ${colMeta.label} status: ${count} assumption${count === 1 ? '' : 's'}`}
                        onClick={() => handleToggleMatrixCell(row.value, col)}
                        className={`cc-touch-target min-h-8 rounded-lg border text-xs font-mono tabular-nums transition-all flex items-center justify-center ${getMatrixCellStyle(
                          col,
                          count
                        )} ${
                          isSelected
                            ? 'ring-2 ring-[var(--cc-focus-ring)] ring-offset-1 ring-offset-[var(--cc-bg-surface)]'
                            : ''
                        }`}
                      >
                        {count}
                      </button>
                    );
                  })}
                </div>
              );
            })}
            </div>
          )}
        </div>
      </section>

      {/* Polite live region for filtered assumption count updates */}
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        Showing {filteredAssumptions.length} of {assumptions.length}{' '}
        {assumptions.length === 1 ? 'assumption' : 'assumptions'}
      </p>

      {/* Assumption Cards */}
      {filteredAssumptions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-8 text-center space-y-3">
          {assumptions.length === 0 ? (
            <>
              <p className="text-xs text-[var(--cc-text-muted)]">
                No risks or assumptions documented yet.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddError(null);
                    setShowAddAssumption(true);
                  }}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  {isAuthorMode ? (
                    <>
                      <Plus className="w-3.5 h-3.5 text-[var(--cc-positive)]" />
                      Add Risk / Assumption
                    </>
                  ) : (
                    <>
                      <Flag className="w-3.5 h-3.5 text-[var(--cc-danger)]" />
                      Flag a Risk
                    </>
                  )}
                </button>
                {isAuthorMode && canRunAiAudit && (
                  <button
                    type="button"
                    onClick={onRunAiRiskAudit}
                    disabled={auditingRisks}
                    className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-60 disabled:cursor-wait"
                  >
                    {auditingRisks ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {auditingRisks ? 'Auditing Diff…' : 'Run AI Risk Audit'}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="text-xs text-[var(--cc-text-muted)]">
                No risks or assumptions match the active filters.
              </p>
              <div className="flex items-center justify-center">
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="cc-btn-secondary cc-touch-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <X className="w-3.5 h-3.5" />
                  Clear Filters
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredAssumptions.map((item) => {
            const statusMeta = getRiskStatusMeta(item.status);
            const toneStyle = RISK_TONE_STYLES[statusMeta.tone];
            const StatusIcon = toneStyle.icon;
            const isHandled = item.status === 'verified';
            const isCardExpanded =
              !isHandled || expandedHandledIds.has(item.id) || editingAsmId === item.id;
            const hasSnippet = hasResolvableAnchorSnippet(fileIndex, item.anchor);
            const showInlineSnippet =
              hasSnippet && (readingDepth !== 'skim' || expandedSnippetIds.has(item.id));
            const showHeaderAnchorPin =
              Boolean(item.anchor) && (!isCardExpanded || !showInlineSnippet);
            const cardBodyId = `${fieldPrefix}-body-${item.id}`;

            const statusControls = (
              <div className="flex items-center gap-1.5 shrink-0">
                <div
                  role="group"
                  aria-label={`Verification status for ${item.statement}`}
                  className="inline-flex rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-0.5"
                >
                  {(
                    [
                      {
                        value: 'verified',
                        label: RISK_STATUS_META.verified.shortLabel,
                        title: 'Mark as Handled in Diff',
                        icon: CheckCircle2,
                        activeCls:
                          'bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] border-[var(--cc-positive-border)]',
                      },
                      {
                        value: 'unverified',
                        label: RISK_STATUS_META.unverified.shortLabel,
                        title: 'Mark as Needs Check',
                        icon: Clock,
                        activeCls:
                          'bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] border-[var(--cc-signal-border)]',
                      },
                      {
                        value: 'flagged',
                        label: RISK_STATUS_META.flagged.shortLabel,
                        title: 'Flag as Action Needed (TODO)',
                        icon: Flag,
                        activeCls:
                          'bg-[var(--cc-danger-soft)] text-[var(--cc-danger)] border-[var(--cc-danger-border)]',
                      },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const isSelected = item.status === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        title={opt.title}
                        aria-pressed={isSelected}
                        onClick={() => handleSetAssumptionStatus(item.id, opt.value)}
                        className={`cc-touch-pill inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                          isSelected
                            ? opt.activeCls
                            : 'border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-secondary)]'
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {isAuthorMode && (
                  <>
                    <button
                      type="button"
                      aria-expanded={editingAsmId === item.id}
                      onClick={() => {
                        if (editingAsmId === item.id) {
                          cancelInlineEdit();
                        } else {
                          openInlineEdit(item);
                        }
                      }}
                      title="Edit risk"
                      aria-label="Edit risk"
                      className="cc-touch-target p-2 sm:p-1.5 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-signal)] hover:border-[var(--cc-signal-border)] transition-colors inline-flex items-center justify-center"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const index = assumptions.findIndex((a) => a.id === item.id);
                        setPendingDeleteAssumption({ item, index: index >= 0 ? index : 0 });
                      }}
                      title="Delete risk"
                      aria-label="Delete risk"
                      className="cc-touch-target p-2 sm:p-1.5 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:border-[var(--cc-danger-border)] transition-colors inline-flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            );

            const isHighlighted = activeHighlightedId === item.id;

            if (!isCardExpanded) {
              return (
                <article
                  key={item.id}
                  ref={(node) => {
                    if (node) cardRefs.current.set(item.id, node);
                    else cardRefs.current.delete(item.id);
                  }}
                  data-testid={`assumption-card-${item.id}`}
                  data-risk-status={item.status}
                  data-highlighted={isHighlighted ? 'true' : undefined}
                  className={`rounded-xl border px-3.5 py-2.5 transition-all ${toneStyle.card} ${
                    isHighlighted
                      ? 'ring-2 ring-[var(--cc-accent)] ring-offset-1 ring-offset-[var(--cc-bg-canvas)]'
                      : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-expanded={false}
                      aria-controls={cardBodyId}
                      onClick={() => toggleHandledExpanded(item.id)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left group"
                    >
                      <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)] group-hover:text-[var(--cc-text-primary)] transition-colors" />
                      <span
                        data-testid="risk-status-badge"
                        className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-mono font-semibold ${toneStyle.badge}`}
                      >
                        <StatusIcon className="w-3 h-3 shrink-0" />
                        {statusMeta.label}
                      </span>
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 text-[11px] font-mono uppercase font-semibold ${SEVERITY_STYLES[item.severity].text}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${SEVERITY_STYLES[item.severity].dot}`}
                        />
                        {item.severity}
                      </span>
                      <h3 className="font-display text-xs sm:text-sm font-medium text-[var(--cc-text-secondary)] group-hover:text-[var(--cc-text-primary)] truncate transition-colors">
                        {renderInlineMarkdown(item.statement)}
                      </h3>
                    </button>

                    {showHeaderAnchorPin && item.anchor && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onJumpToAnchor(item.anchor!)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] hover:border-[var(--cc-accent-border)] text-[11px] font-mono text-[var(--cc-accent)] transition-colors"
                        >
                          <MapPin className="w-3 h-3" />
                          {item.anchor.label}
                        </button>
                      </div>
                    )}
                  </div>
                  {item.anchor?.needsRecheck && (
                    <div
                      data-recheck-notice="true"
                      className="mt-2 rounded-lg border border-[var(--cc-signal-border)]/70 bg-[var(--cc-signal-soft)] px-2.5 py-1.5 text-[11px] text-[var(--cc-text-secondary)] leading-snug flex items-start gap-1.5"
                    >
                      <AlertTriangle
                        className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="font-semibold text-[var(--cc-signal)]">
                          Outdated · Needs re-check:{' '}
                        </span>
                        {item.anchor.recheckReason?.trim() || DEFAULT_RECHECK_REASON}
                      </span>
                    </div>
                  )}
                </article>
              );
            }

            return (
              <article
                key={item.id}
                ref={(node) => {
                  if (node) cardRefs.current.set(item.id, node);
                  else cardRefs.current.delete(item.id);
                }}
                data-testid={`assumption-card-${item.id}`}
                data-risk-status={item.status}
                data-highlighted={isHighlighted ? 'true' : undefined}
                className={`rounded-xl border p-4 space-y-3 transition-all ${toneStyle.card} ${
                  isHighlighted
                    ? 'ring-2 ring-[var(--cc-accent)] ring-offset-1 ring-offset-[var(--cc-bg-canvas)]'
                    : ''
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1 min-w-[240px]">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      {isHandled && (
                        <button
                          type="button"
                          aria-expanded={true}
                          aria-controls={cardBodyId}
                          aria-label="Collapse handled risk details"
                          onClick={() => toggleHandledExpanded(item.id)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[10.5px] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] transition-colors"
                        >
                          <ChevronDown className="w-3 h-3" />
                          Collapse
                        </button>
                      )}
                      <span
                        className={`inline-flex items-center gap-1.5 uppercase font-semibold ${SEVERITY_STYLES[item.severity].text}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${SEVERITY_STYLES[item.severity].dot}`}
                        />
                        {item.severity}
                      </span>
                      <span className="text-[var(--cc-border-strong)]">·</span>
                      <span className="text-[var(--cc-text-muted)]">
                        {formatRiskCategory(item.category)}
                      </span>
                      {item.origin === 'auto-draft' && (
                        <span
                          title="Automatically drafted from diff analysis"
                          className="px-1.5 py-0.5 rounded bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] text-[10px] font-mono text-[var(--cc-text-muted)]"
                        >
                          Auto-draft
                        </span>
                      )}
                      {showHeaderAnchorPin && item.anchor && (
                        <button
                          type="button"
                          onClick={() => onJumpToAnchor(item.anchor!)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--cc-bg-code)] border border-[var(--cc-border-subtle)] hover:border-[var(--cc-accent-border)] text-[11px] font-mono text-[var(--cc-accent)] transition-colors"
                        >
                          <MapPin className="w-3 h-3" />
                          {item.anchor.label}
                        </button>
                      )}
                    </div>
                    <h3 className="font-display text-sm font-semibold text-[var(--cc-text-primary)] leading-snug">
                      {renderInlineMarkdown(item.statement)}
                    </h3>
                  </div>

                  {/* Interactive Status Toggle */}
                  {statusControls}
                </div>

                <div id={cardBodyId} className="space-y-3">
                {item.anchor?.needsRecheck && (
                  <div
                    data-recheck-notice="true"
                    className="rounded-lg border border-[var(--cc-signal-border)]/70 bg-[var(--cc-signal-soft)] px-3 py-2 text-xs text-[var(--cc-text-secondary)] leading-snug flex items-start gap-2"
                  >
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-[var(--cc-signal)] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="font-semibold text-[var(--cc-signal)]">
                        Outdated · Needs re-check:{' '}
                      </span>
                      {item.anchor.recheckReason?.trim() || DEFAULT_RECHECK_REASON}
                    </span>
                  </div>
                )}
                {editingAsmId === item.id && isAuthorMode && (() => {
                  const statementVal = editDraft?.statement ?? item.statement;
                  const violatedVal = editDraft?.ifViolated ?? item.ifViolated;
                  const mitigationVal = editDraft?.guardOrMitigation ?? item.guardOrMitigation;
                  const hasStatementError = Boolean(editError);
                  return (
                    <form
                      noValidate
                      onSubmit={(e) => handleSaveInlineEdit(e, item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          cancelInlineEdit();
                        }
                      }}
                      className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-bg-code)] p-3 space-y-2.5 text-xs"
                    >
                      <div>
                        <input
                          ref={editStatementInputRef}
                          type="text"
                          aria-label="Risk or assumption statement"
                          aria-invalid={hasStatementError}
                          value={statementVal}
                          onChange={(e) =>
                            handleInlineDraftChange(item, 'statement', e.target.value)
                          }
                          placeholder="Risk or assumption statement…"
                          className="cc-input w-full px-2.5 py-1.5"
                        />
                        {editError && (
                          <p role="alert" className="mt-1 text-[11px] text-[var(--cc-danger)]">
                            {editError}
                          </p>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          aria-label="Impact if violated"
                          value={violatedVal}
                          onChange={(e) =>
                            handleInlineDraftChange(item, 'ifViolated', e.target.value)
                          }
                          placeholder="If violated..."
                          className="cc-input w-full px-2.5 py-1.5"
                        />
                        <input
                          type="text"
                          aria-label={statusMeta.mitigationHeading}
                          value={mitigationVal}
                          onChange={(e) =>
                            handleInlineDraftChange(item, 'guardOrMitigation', e.target.value)
                          }
                          placeholder={statusMeta.mitigationHeading}
                          className="cc-input w-full px-2.5 py-1.5"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={cancelInlineEdit}
                          className="cc-btn-ghost px-2.5 py-1 text-xs"
                        >
                          Cancel
                        </button>
                        <button type="submit" className="cc-btn-primary px-3 py-1 text-xs">
                          Save Changes
                        </button>
                      </div>
                    </form>
                  );
                })()}

                {/* Memoized inline code excerpt for anchored risk (collapsible in Expert Skim) */}
                {hasSnippet &&
                  (showInlineSnippet ? (
                    <div className="space-y-1.5">
                      {readingDepth === 'skim' && (
                        <button
                          type="button"
                          aria-expanded={true}
                          onClick={() => toggleSnippetExpanded(item.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] transition-colors"
                        >
                          <ChevronUp className="w-3 h-3" />
                          Hide code preview
                        </button>
                      )}
                      <AnchorCodeSnippet
                        anchor={item.anchor}
                        fileIndex={fileIndex}
                        onJumpToAnchor={onJumpToAnchor}
                        tone={statusMeta.tone}
                        hideRecheckNotice
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-expanded={false}
                      onClick={() => toggleSnippetExpanded(item.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[11px] font-mono text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)] transition-colors"
                    >
                      <Code2 className="w-3.5 h-3.5 text-[var(--cc-accent)]" />
                      Show code preview
                      {item.anchor?.label ? ` (${item.anchor.label})` : ''}
                    </button>
                  ))}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div
                    data-testid="risk-if-violated-box"
                    className={`rounded-lg border ${
                      statusMeta.isHandled
                        ? 'border-[var(--cc-border-subtle)]'
                        : 'border-[var(--cc-danger-border)]'
                    } bg-[var(--cc-bg-code)] p-3 space-y-1`}
                  >
                    <div
                      className={`text-[10px] font-mono uppercase tracking-wider font-semibold ${
                        statusMeta.isHandled
                          ? 'text-[var(--cc-text-muted)]'
                          : 'text-[var(--cc-danger)]'
                      }`}
                    >
                      If Violated
                    </div>
                    <p className="text-[var(--cc-text-secondary)] leading-relaxed">
                      {renderInlineMarkdown(item.ifViolated)}
                    </p>
                  </div>
                  <div
                    data-testid="risk-mitigation-box"
                    data-risk-tone={statusMeta.tone}
                    className={`rounded-lg border ${toneStyle.mitigationBorder} bg-[var(--cc-bg-code)] p-3 space-y-1`}
                  >
                    <div
                      className={`text-[10px] font-mono uppercase tracking-wider font-semibold ${toneStyle.mitigationHeading}`}
                    >
                      {statusMeta.mitigationHeading}
                    </div>
                    <p className="text-[var(--cc-text-secondary)] leading-relaxed">
                      {renderInlineMarkdown(item.guardOrMitigation)}
                    </p>
                  </div>
                </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteAssumption)}
        title="Delete Risk"
        description={
          pendingDeleteAssumption
            ? `Remove the risk "${
                pendingDeleteAssumption.item.statement.length > 120
                  ? `${pendingDeleteAssumption.item.statement.slice(0, 117)}…`
                  : pendingDeleteAssumption.item.statement
              }" from this briefing? You can restore it with Undo from the notification.`
            : ''
        }
        confirmLabel="Delete Risk"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          if (pendingDeleteAssumption) {
            const { item: deleted, index: deletedIndex } = pendingDeleteAssumption;
            handleDeleteAssumption(deleted.id);
            if (editingAsmId === deleted.id) {
              cancelInlineEdit();
            }
            const label =
              deleted.statement.length > 60
                ? `${deleted.statement.slice(0, 57)}…`
                : deleted.statement;
            onShowToast?.(`Deleted risk "${label}"`, 'info', {
              action: {
                label: 'Undo',
                onClick: () => {
                  if (onUndo) {
                    onUndo();
                    return;
                  }
                  onUpdateDoc((prev) => {
                    const existing = prev.assumptions ?? [];
                    if (existing.some((a) => a.id === deleted.id)) return prev;
                    const next = [...existing];
                    next.splice(Math.min(Math.max(0, deletedIndex), next.length), 0, deleted);
                    return {
                      ...prev,
                      updatedAt: new Date().toISOString(),
                      assumptions: next,
                    };
                  });
                },
              },
            });
          }
          setPendingDeleteAssumption(null);
        }}
        onCancel={() => setPendingDeleteAssumption(null)}
      />
    </>
  );
}
