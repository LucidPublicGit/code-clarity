import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Pencil,
  Plus,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { ClarityDocument, VerificationCase } from '@shared/schema';
import { createUniqueId } from '@shared/idUtils';
import { sanitizeImageSrc } from '@shared/jsonUtils';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useReadingDepth } from '@/lib/readingDepth';
import { ConfirmDialog } from './ConfirmDialog';
import type { ReadinessShowToastFn } from './types';

export interface VerificationTabProps {
  doc: ClarityDocument;
  isAuthorMode: boolean;
  passCount: number;
  failCount: number;
  pendingVerCount: number;
  onUpdateDoc: (updater: (prev: ClarityDocument) => ClarityDocument) => void;
  onShowToast?: ReadinessShowToastFn;
  onUndo?: () => void;
}

export function VerificationTab({
  doc,
  isAuthorMode,
  passCount,
  failCount,
  pendingVerCount,
  onUpdateDoc,
  onShowToast,
  onUndo,
}: VerificationTabProps) {
  const fieldPrefix = useId();
  const [readingDepth] = useReadingDepth();
  const [expandedPassIds, setExpandedPassIds] = useState<Set<string>>(() => new Set());
  const [showAddVerification, setShowAddVerification] = useState(false);
  const [newVerName, setNewVerName] = useState('');
  const [newVerKind, setNewVerKind] = useState<VerificationCase['kind']>('automated');
  const [newVerStatus, setNewVerStatus] = useState<VerificationCase['status']>('pass');
  const [newVerCommand, setNewVerCommand] = useState('');
  const [newVerResult, setNewVerResult] = useState('');
  const [newVerImage, setNewVerImage] = useState('');
  const [addErrors, setAddErrors] = useState<{
    name?: string;
    result?: string;
  }>({});
  const newVerNameInputRef = useRef<HTMLInputElement | null>(null);
  const newVerResultInputRef = useRef<HTMLInputElement | null>(null);
  const [editingVerId, setEditingVerId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    name: string;
    kind: VerificationCase['kind'];
    commandOrSetup: string;
    result: string;
  } | null>(null);
  const [editErrors, setEditErrors] = useState<{
    name?: string;
    result?: string;
  }>({});
  const editNameInputRef = useRef<HTMLInputElement | null>(null);
  const editResultInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [pendingDeleteCase, setPendingDeleteCase] = useState<{
    item: VerificationCase;
    index: number;
  } | null>(null);
  const [copiedCommandId, setCopiedCommandId] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setExpandedPassIds(new Set());
    setEditingVerId(null);
    setEditDraft(null);
    setEditErrors({});
    setAddErrors({});
  }, [doc.id]);

  useEffect(() => {
    if (!isAuthorMode) {
      setShowAddVerification(false);
      setAddErrors({});
      setEditingVerId(null);
      setEditDraft(null);
      setEditErrors({});
    }
  }, [isAuthorMode]);

  useEffect(() => {
    if (editingVerId) {
      editNameInputRef.current?.focus();
    }
  }, [editingVerId]);

  const togglePassDetails = (id: string) => {
    setExpandedPassIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const verificationCases = doc.verification?.cases ?? [];

  const handleSetVerificationStatus = (id: string, status: VerificationCase['status']) => {
    onUpdateDoc((prev) => {
      const existing = prev.verification ?? { summary: 'Verification log', cases: [] };
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        verification: {
          ...existing,
          cases: existing.cases.map((c) => (c.id === id ? { ...c, status } : c)),
        },
      };
    });
  };

  const handlePatchVerification = (id: string, patch: Partial<VerificationCase>) => {
    onUpdateDoc((prev) => {
      if (!prev.verification) return prev;
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        verification: {
          ...prev.verification,
          cases: prev.verification.cases.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        },
      };
    });
  };

  const openInlineEdit = (vc: VerificationCase) => {
    setEditingVerId(vc.id);
    setEditDraft({
      name: vc.name,
      kind: vc.kind,
      commandOrSetup: vc.commandOrSetup ?? '',
      result: vc.result,
    });
    setEditErrors({});
  };

  const cancelInlineEdit = () => {
    setEditingVerId(null);
    setEditDraft(null);
    setEditErrors({});
  };

  const handleEditDraftChange = <K extends 'name' | 'kind' | 'commandOrSetup' | 'result'>(
    vc: VerificationCase,
    field: K,
    nextValue: K extends 'kind' ? VerificationCase['kind'] : string
  ) => {
    setEditDraft((prev) => ({
      name: prev?.name ?? vc.name,
      kind: prev?.kind ?? vc.kind,
      commandOrSetup: prev?.commandOrSetup ?? (vc.commandOrSetup ?? ''),
      result: prev?.result ?? vc.result,
      [field]: nextValue,
    }));
    if (field === 'name' && String(nextValue).trim().length > 0) {
      setEditErrors((prev) => (prev.name ? { ...prev, name: undefined } : prev));
    } else if (field === 'result' && String(nextValue).trim().length > 0) {
      setEditErrors((prev) => (prev.result ? { ...prev, result: undefined } : prev));
    }
  };

  const handleSaveInlineEdit = (e: React.FormEvent, vc: VerificationCase) => {
    e.preventDefault();
    const draft = editDraft ?? {
      name: vc.name,
      kind: vc.kind,
      commandOrSetup: vc.commandOrSetup ?? '',
      result: vc.result,
    };
    const trimmedName = draft.name.trim();
    const trimmedResult = draft.result.trim();
    const nextErrors: { name?: string; result?: string } = {};

    if (!trimmedName) {
      nextErrors.name = 'Verification case name is required.';
    }
    if (!trimmedResult) {
      nextErrors.result = 'Observed verification result is required.';
    }

    if (nextErrors.name || nextErrors.result) {
      setEditErrors(nextErrors);
      if (nextErrors.name) {
        editNameInputRef.current?.focus();
      } else {
        editResultInputRef.current?.focus();
      }
      return;
    }

    handlePatchVerification(vc.id, {
      name: trimmedName,
      kind: draft.kind,
      commandOrSetup: draft.commandOrSetup.trim() || undefined,
      result: trimmedResult,
    });
    cancelInlineEdit();
  };

  const closeAddVerification = () => {
    setAddErrors({});
    setShowAddVerification(false);
  };

  const handleAddVerificationCase = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newVerName.trim();
    const trimmedResult = newVerResult.trim();
    const nextErrors: { name?: string; result?: string } = {};

    if (!trimmedName) {
      nextErrors.name = 'Verification case name is required.';
    }
    if (!trimmedResult) {
      nextErrors.result = 'Observed verification result is required.';
    }

    if (nextErrors.name || nextErrors.result) {
      setAddErrors(nextErrors);
      if (nextErrors.name) {
        newVerNameInputRef.current?.focus();
      } else {
        newVerResultInputRef.current?.focus();
      }
      return;
    }

    const newCase: VerificationCase = {
      id: createUniqueId('ver'),
      name: trimmedName,
      kind: newVerKind,
      status: newVerStatus,
      commandOrSetup: newVerCommand.trim() || undefined,
      result: trimmedResult,
      imageSrc: newVerImage.trim() || undefined,
    };

    onUpdateDoc((prev) => {
      const existing = prev.verification ?? {
        summary: `Verification evidence for ${prev.vcs.changelistId}`,
        cases: [],
      };
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        verification: {
          ...existing,
          cases: [...existing.cases, newCase],
        },
      };
    });

    setNewVerName('');
    setNewVerCommand('');
    setNewVerResult('');
    setNewVerImage('');
    setAddErrors({});
    setShowAddVerification(false);
  };

  const handleDeleteVerificationCase = (id: string) => {
    onUpdateDoc((prev) => {
      if (!prev.verification) return prev;
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        verification: {
          ...prev.verification,
          cases: prev.verification.cases.filter((c) => c.id !== id),
        },
      };
    });
  };

  const handleCopyCommand = async (id: string, text: string) => {
    const result = await copyTextToClipboard(text);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (result.ok) {
      setCopiedCommandId(id);
      setCopyStatus({ tone: 'success', message: 'Copied verification command to clipboard.' });
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedCommandId((cur) => (cur === id ? null : cur));
        copyTimerRef.current = null;
      }, 1600);
    } else {
      setCopiedCommandId(null);
      setCopyStatus({
        tone: 'error',
        message: 'Copy failed — select and copy manually.',
      });
    }
  };

  const totalDistribution = passCount + failCount + pendingVerCount;
  const passDistPct = totalDistribution > 0 ? Math.round((passCount / totalDistribution) * 100) : 0;
  const failDistPct = totalDistribution > 0 ? Math.round((failCount / totalDistribution) * 100) : 0;
  const pendingDistPct =
    totalDistribution > 0 ? Math.round((pendingVerCount / totalDistribution) * 100) : 0;
  const passBarWidth = totalDistribution > 0 ? (passCount / totalDistribution) * 100 : 0;
  const failBarWidth = totalDistribution > 0 ? (failCount / totalDistribution) * 100 : 0;
  const pendingBarWidth = totalDistribution > 0 ? (pendingVerCount / totalDistribution) * 100 : 0;
  const passRateLabel =
    verificationCases.length > 0
      ? `${Math.round((passCount / verificationCases.length) * 100)}%`
      : '—';

  return (
    <>
      {/* Compact 3-Segment Pass / Fail / Pending Distribution Bar with inline Pass Rate */}
      <section className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] px-4 py-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="cc-eyebrow">Verification Distribution</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] font-mono text-[11px] tabular-nums">
              <span className="text-[var(--cc-text-muted)]">Pass Rate</span>
              <strong className="text-[var(--cc-accent)]">{passRateLabel}</strong>
              <span className="text-[var(--cc-text-muted)]">
                ({verificationCases.length} total)
              </span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-[var(--cc-positive)]">
              <span className="w-2 h-2 rounded-full bg-[var(--cc-positive)]" />
              {passCount} passed ({passDistPct}%)
            </span>
            <span className="inline-flex items-center gap-1.5 text-[var(--cc-danger)]">
              <span className="w-2 h-2 rounded-full bg-[var(--cc-danger)]" />
              {failCount} failed ({failDistPct}%)
            </span>
            <span className="inline-flex items-center gap-1.5 text-[var(--cc-signal)]">
              <span className="w-2 h-2 rounded-full bg-[var(--cc-signal)]" />
              {pendingVerCount} pending ({pendingDistPct}%)
            </span>
          </div>
        </div>
        <div
          role="img"
          aria-label={
            totalDistribution > 0
              ? `Verification distribution: ${passCount} passed (${passDistPct}%), ${failCount} failed (${failDistPct}%), ${pendingVerCount} pending (${pendingDistPct}%)`
              : 'Verification distribution: no verification cases logged'
          }
          className="flex h-2.5 w-full rounded-full bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-subtle)] overflow-hidden"
        >
          {passCount > 0 && (
            <div
              className="h-full bg-[var(--cc-positive)] transition-all duration-300"
              style={{ width: `${passBarWidth}%` }}
            />
          )}
          {failCount > 0 && (
            <div
              className="h-full bg-[var(--cc-danger)] transition-all duration-300"
              style={{ width: `${failBarWidth}%` }}
            />
          )}
          {pendingVerCount > 0 && (
            <div
              className="h-full bg-[var(--cc-signal)] transition-all duration-300"
              style={{ width: `${pendingBarWidth}%` }}
            />
          )}
        </div>
      </section>

      {/* Environment Banner + Add Button */}
      <section className="rounded-xl border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-[var(--cc-text-primary)]">
              Verification Evidence
            </h2>
            {doc.verification?.environment && (
              <span className="px-2 py-0.5 rounded-md bg-[var(--cc-accent-soft)] border border-[var(--cc-accent-border)] text-[11px] font-mono text-[var(--cc-accent)]">
                {doc.verification.environment}
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--cc-text-muted)]">
            {doc.verification?.summary ||
              'Automated tests, manual repro checks, and benchmark results proving this change works.'}
          </p>
        </div>
        {isAuthorMode && (
          <button
            type="button"
            onClick={() => {
              setAddErrors({});
              setShowAddVerification((v) => !v);
            }}
            className="cc-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--cc-positive)]" />
            Add Verification Check
          </button>
        )}
      </section>

      {/* Author Form to Add Verification Check */}
      {isAuthorMode && showAddVerification && (
        <form
          noValidate
          onSubmit={handleAddVerificationCase}
          className="rounded-xl border border-[var(--cc-positive-border)] bg-[var(--cc-bg-surface)] p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-[var(--cc-positive)]">
            Add Verification Check
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label
                htmlFor={`${fieldPrefix}-name`}
                className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
              >
                Case Name *
              </label>
              <input
                ref={newVerNameInputRef}
                id={`${fieldPrefix}-name`}
                type="text"
                aria-required="true"
                aria-invalid={Boolean(addErrors.name)}
                aria-describedby={addErrors.name ? `${fieldPrefix}-name-error` : undefined}
                value={newVerName}
                onChange={(e) => {
                  setNewVerName(e.target.value);
                  if (addErrors.name && e.target.value.trim().length > 0) {
                    setAddErrors((prev) => ({ ...prev, name: undefined }));
                  }
                }}
                placeholder="e.g. Packet-loss stress test (200ms / 10% loss)"
                className="cc-input w-full px-3 py-1.5 text-xs"
              />
              {addErrors.name && (
                <p
                  id={`${fieldPrefix}-name-error`}
                  role="alert"
                  className="mt-1 text-[11px] text-[var(--cc-danger)]"
                >
                  {addErrors.name}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor={`${fieldPrefix}-kind`}
                  className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                >
                  Kind
                </label>
                <select
                  id={`${fieldPrefix}-kind`}
                  value={newVerKind}
                  onChange={(e) => setNewVerKind(e.target.value as VerificationCase['kind'])}
                  className="cc-input w-full px-2 py-1.5 text-xs"
                >
                  <option value="automated">Automated</option>
                  <option value="manual">Manual</option>
                  <option value="benchmark">Benchmark</option>
                  <option value="visual">Visual</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor={`${fieldPrefix}-status`}
                  className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
                >
                  Status
                </label>
                <select
                  id={`${fieldPrefix}-status`}
                  value={newVerStatus}
                  onChange={(e) => setNewVerStatus(e.target.value as VerificationCase['status'])}
                  className="cc-input w-full px-2 py-1.5 text-xs"
                >
                  <option value="pass">Pass</option>
                  <option value="pending">Pending</option>
                  <option value="fail">Fail</option>
                </select>
              </div>
            </div>
            <div className="md:col-span-3">
              <label
                htmlFor={`${fieldPrefix}-command`}
                className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
              >
                Command or Setup (optional)
              </label>
              <input
                id={`${fieldPrefix}-command`}
                type="text"
                value={newVerCommand}
                onChange={(e) => setNewVerCommand(e.target.value)}
                placeholder="e.g. npm test -- --grep dash"
                className="cc-input w-full font-mono px-3 py-1.5 text-xs"
              />
            </div>
            <div className="md:col-span-2">
              <label
                htmlFor={`${fieldPrefix}-result`}
                className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
              >
                Observed Result *
              </label>
              <input
                ref={newVerResultInputRef}
                id={`${fieldPrefix}-result`}
                type="text"
                aria-required="true"
                aria-invalid={Boolean(addErrors.result)}
                aria-describedby={addErrors.result ? `${fieldPrefix}-result-error` : undefined}
                value={newVerResult}
                onChange={(e) => {
                  setNewVerResult(e.target.value);
                  if (addErrors.result && e.target.value.trim().length > 0) {
                    setAddErrors((prev) => ({ ...prev, result: undefined }));
                  }
                }}
                placeholder="e.g. All 12 assertions passed in 1.4s"
                className="cc-input w-full px-3 py-1.5 text-xs"
              />
              {addErrors.result && (
                <p
                  id={`${fieldPrefix}-result-error`}
                  role="alert"
                  className="mt-1 text-[11px] text-[var(--cc-danger)]"
                >
                  {addErrors.result}
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor={`${fieldPrefix}-image`}
                className="block text-[11px] text-[var(--cc-text-muted)] mb-1"
              >
                Screenshot URL / Data URI (optional)
              </label>
              <input
                id={`${fieldPrefix}-image`}
                type="text"
                value={newVerImage}
                onChange={(e) => setNewVerImage(e.target.value)}
                placeholder="https://… or data:image/png;base64,…"
                className="cc-input w-full px-3 py-1.5 text-xs"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={closeAddVerification}
              className="cc-btn-secondary px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
            <button type="submit" className="cc-btn-primary px-3 py-1.5 text-xs">
              Add Case
            </button>
          </div>
        </form>
      )}

      {/* Polite live region for clipboard copy announcements / inline error */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={
          copyStatus?.tone === 'error'
            ? 'rounded-lg border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] px-3 py-2 text-xs text-[var(--cc-text-primary)] flex items-center justify-between gap-2'
            : 'sr-only'
        }
      >
        {copyStatus?.tone === 'error' ? (
          <>
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-[var(--cc-danger)] shrink-0" />
              {copyStatus.message}
            </span>
            <button
              type="button"
              onClick={() => setCopyStatus(null)}
              aria-label="Dismiss clipboard error"
              className="text-[11px] text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] px-1"
            >
              ×
            </button>
          </>
        ) : (
          copyStatus?.message ?? ''
        )}
      </div>

      {/* Verification Cards */}
      {verificationCases.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] p-8 text-center space-y-3">
          <p className="text-xs text-[var(--cc-text-muted)]">
            {isAuthorMode
              ? 'No verification checks recorded yet. Attach test runs, manual repro checks, or benchmark proof.'
              : 'No verification checks documented for this change yet.'}
          </p>
          {isAuthorMode && (
            <div className="flex items-center justify-center">
              <button
                type="button"
                onClick={() => {
                  setAddErrors({});
                  setShowAddVerification(true);
                }}
                className="cc-btn-primary cc-touch-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Verification Check
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {verificationCases.map((vc) => {
            const safeImageSrc = vc.imageSrc ? sanitizeImageSrc(vc.imageSrc) : null;
            const isCompactPass = readingDepth === 'skim' && vc.status === 'pass';
            const detailsExpanded =
              !isCompactPass || editingVerId === vc.id || expandedPassIds.has(vc.id);
            const detailsPanelId = `${fieldPrefix}-details-${vc.id}`;
            return (
              <article
                key={vc.id}
                className={`rounded-xl border bg-[var(--cc-bg-surface)] ${
                  detailsExpanded ? 'p-4 space-y-3' : 'px-4 py-2.5'
                } ${
                  vc.status === 'fail'
                    ? 'border-[var(--cc-danger-border)]'
                    : vc.status === 'pending'
                      ? 'border-[var(--cc-signal-border)]'
                      : 'border-[var(--cc-border-subtle)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[var(--cc-bg-elevated)] border border-[var(--cc-border-default)] text-[10px] font-mono uppercase text-[var(--cc-text-secondary)] shrink-0">
                      {vc.kind}
                    </span>
                    <h3 className="text-sm font-semibold text-[var(--cc-text-primary)] truncate">
                      {vc.name}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {isCompactPass && (
                      <button
                        type="button"
                        aria-expanded={detailsExpanded}
                        aria-controls={detailsPanelId}
                        onClick={() => togglePassDetails(vc.id)}
                        className="cc-touch-pill inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[11px] font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)] hover:border-[var(--cc-border-default)] transition-colors"
                      >
                        {detailsExpanded ? (
                          <ChevronDown className="w-3 h-3 text-[var(--cc-text-muted)]" />
                        ) : (
                          <ChevronRight className="w-3 h-3 text-[var(--cc-text-muted)]" />
                        )}
                        Details
                      </button>
                    )}
                    <div
                      role="group"
                      aria-label={`Verification status for ${vc.name}`}
                      className="inline-flex rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-0.5"
                    >
                      {(
                        [
                          {
                            value: 'pass',
                            label: 'Pass',
                            activeCls:
                              'bg-[var(--cc-positive-soft)] text-[var(--cc-positive)] border-[var(--cc-positive-border)]',
                          },
                          {
                            value: 'pending',
                            label: 'Pending',
                            activeCls:
                              'bg-[var(--cc-signal-soft)] text-[var(--cc-signal)] border-[var(--cc-signal-border)]',
                          },
                          {
                            value: 'fail',
                            label: 'Fail',
                            activeCls:
                              'bg-[var(--cc-danger-soft)] text-[var(--cc-danger)] border-[var(--cc-danger-border)]',
                          },
                        ] as const
                      ).map((st) => {
                        const isSelected = vc.status === st.value;
                        return (
                          <button
                            key={st.value}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => handleSetVerificationStatus(vc.id, st.value)}
                            className={`cc-touch-pill px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                              isSelected
                                ? st.activeCls
                                : 'border-transparent text-[var(--cc-text-muted)] hover:text-[var(--cc-text-secondary)]'
                            }`}
                          >
                            {st.label}
                          </button>
                        );
                      })}
                    </div>
                    {isAuthorMode && (
                      <>
                        <button
                          type="button"
                          aria-expanded={editingVerId === vc.id}
                          onClick={() => {
                            if (editingVerId === vc.id) {
                              cancelInlineEdit();
                            } else {
                              openInlineEdit(vc);
                            }
                          }}
                          title="Edit verification case"
                          aria-label="Edit verification case"
                          className="cc-touch-target p-2 sm:p-1.5 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-signal)] hover:border-[var(--cc-signal-border)] transition-colors inline-flex items-center justify-center"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const index = verificationCases.findIndex((c) => c.id === vc.id);
                            setPendingDeleteCase({ item: vc, index: index >= 0 ? index : 0 });
                          }}
                          title="Delete case"
                          aria-label="Delete verification case"
                          className="cc-touch-target p-2 sm:p-1.5 rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:border-[var(--cc-danger-border)] transition-colors inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {detailsExpanded && (
                  <div id={detailsPanelId} className="space-y-3">
                    {editingVerId === vc.id && isAuthorMode && (() => {
                      const nameVal = editDraft?.name ?? vc.name;
                      const kindVal = editDraft?.kind ?? vc.kind;
                      const commandVal = editDraft?.commandOrSetup ?? (vc.commandOrSetup ?? '');
                      const resultVal = editDraft?.result ?? vc.result;
                      return (
                        <form
                          noValidate
                          onSubmit={(e) => handleSaveInlineEdit(e, vc)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              e.stopPropagation();
                              cancelInlineEdit();
                            }
                          }}
                          className="rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-bg-code)] p-3 space-y-2.5 text-xs"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div className="sm:col-span-2">
                              <input
                                ref={editNameInputRef}
                                type="text"
                                aria-label="Verification case name"
                                aria-invalid={Boolean(editErrors.name)}
                                value={nameVal}
                                onChange={(e) => handleEditDraftChange(vc, 'name', e.target.value)}
                                placeholder="Verification case name"
                                className="cc-input w-full px-2.5 py-1.5"
                              />
                              {editErrors.name && (
                                <p role="alert" className="mt-1 text-[11px] text-[var(--cc-danger)]">
                                  {editErrors.name}
                                </p>
                              )}
                            </div>
                            <select
                              aria-label="Verification case kind"
                              value={kindVal}
                              onChange={(e) =>
                                handleEditDraftChange(
                                  vc,
                                  'kind',
                                  e.target.value as VerificationCase['kind']
                                )
                              }
                              className="cc-input w-full px-2 py-1.5 self-start"
                            >
                              <option value="automated">Automated</option>
                              <option value="manual">Manual</option>
                              <option value="benchmark">Benchmark</option>
                              <option value="visual">Visual</option>
                            </select>
                          </div>
                          <input
                            type="text"
                            aria-label="Command or setup"
                            value={commandVal}
                            onChange={(e) =>
                              handleEditDraftChange(vc, 'commandOrSetup', e.target.value)
                            }
                            placeholder="Command or setup"
                            className="cc-input w-full px-2.5 py-1.5 font-mono"
                          />
                          <div>
                            <textarea
                              ref={editResultInputRef}
                              rows={2}
                              aria-label="Observed verification result"
                              aria-invalid={Boolean(editErrors.result)}
                              value={resultVal}
                              onChange={(e) => handleEditDraftChange(vc, 'result', e.target.value)}
                              placeholder="Observed verification result"
                              className="cc-input w-full px-2.5 py-1.5"
                            />
                            {editErrors.result && (
                              <p role="alert" className="mt-1 text-[11px] text-[var(--cc-danger)]">
                                {editErrors.result}
                              </p>
                            )}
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

                    {vc.commandOrSetup && (
                      <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] px-3 py-2 flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0 flex-1 overflow-x-auto">
                          <Terminal className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0 mt-0.5" />
                          <code className="font-mono text-[11px] text-[var(--cc-text-primary)] break-all">
                            {vc.commandOrSetup}
                          </code>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyCommand(vc.id, vc.commandOrSetup!)}
                          className="cc-btn-secondary shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
                        >
                          {copiedCommandId === vc.id ? (
                            <>
                              <Check className="w-3 h-3 text-[var(--cc-positive)]" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    <p className="text-xs text-[var(--cc-text-secondary)] leading-relaxed">
                      {vc.result}
                    </p>

                    {vc.imageSrc &&
                      (safeImageSrc ? (
                        <div className="rounded-lg border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] p-2 overflow-hidden">
                          <img
                            src={safeImageSrc}
                            alt={vc.name}
                            className="max-h-72 w-auto rounded object-contain mx-auto"
                          />
                        </div>
                      ) : (
                        <div
                          role="status"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-signal-border)] bg-[var(--cc-signal-soft)] px-2.5 py-1.5 text-[11px] text-[var(--cc-signal)] font-medium"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          Blocked unsafe or invalid image URL
                        </div>
                      ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteCase)}
        title="Delete Verification Case"
        description={
          pendingDeleteCase
            ? `Remove the verification case "${
                pendingDeleteCase.item.name.length > 120
                  ? `${pendingDeleteCase.item.name.slice(0, 117)}…`
                  : pendingDeleteCase.item.name
              }" from this briefing? You can restore it with Undo from the notification.`
            : ''
        }
        confirmLabel="Delete Case"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          if (pendingDeleteCase) {
            const { item: deleted, index: deletedIndex } = pendingDeleteCase;
            handleDeleteVerificationCase(deleted.id);
            if (editingVerId === deleted.id) {
              cancelInlineEdit();
            }
            onShowToast?.(`Deleted verification case "${deleted.name}"`, 'info', {
              action: {
                label: 'Undo',
                onClick: () => {
                  if (onUndo) {
                    onUndo();
                    return;
                  }
                  onUpdateDoc((prev) => {
                    const existing = prev.verification ?? {
                      summary: `Verification evidence for ${prev.vcs.changelistId}`,
                      cases: [],
                    };
                    if (existing.cases.some((c) => c.id === deleted.id)) return prev;
                    const next = [...existing.cases];
                    next.splice(Math.min(Math.max(0, deletedIndex), next.length), 0, deleted);
                    return {
                      ...prev,
                      updatedAt: new Date().toISOString(),
                      verification: {
                        ...existing,
                        cases: next,
                      },
                    };
                  });
                },
              },
            });
          }
          setPendingDeleteCase(null);
        }}
        onCancel={() => setPendingDeleteCase(null)}
      />
    </>
  );
}
