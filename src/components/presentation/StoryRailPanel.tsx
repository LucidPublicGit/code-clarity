import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Drawer } from '@base-ui/react/drawer';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  ListOrdered,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { ClarityDocument, PresentationSlide } from '@shared/schema';
import { cn } from '@/lib/cn';
import { ClarityTooltip } from '@/components/ui/ClarityTooltip';
import { SLIDE_KIND_META } from './presentationTypes';
import { computeOmittedTraceSteps, type OmittedTraceStep } from './presentationUtils';

export interface StoryRailPanelProps {
  doc: ClarityDocument;
  deckSlides: PresentationSlide[];
  activeSlides: PresentationSlide[];
  currentSlide: PresentationSlide;
  isAuthorMode: boolean;
  hasCustomDeck: boolean;
  mobileOpen: boolean;
  editingSlideId: string | null;
  newSlideKind: PresentationSlide['kind'];
  onClose: () => void;
  onResetAutoDeck: () => void;
  onChangeNewSlideKind: (kind: PresentationSlide['kind']) => void;
  onAddSlide: () => void;
  onAddOmittedTraceSteps?: (steps: OmittedTraceStep[]) => void;
  onPatchSlide: (slideId: string, patch: Partial<PresentationSlide>) => void;
  onToggleSlideEnabled: (slideId: string) => void;
  onDeleteSlide: (slideId: string) => void;
  onMoveSlide: (slideIndex: number, direction: -1 | 1) => void;
  onSetEditingSlideId: (updater: string | null | ((prev: string | null) => string | null)) => void;
  onJumpToSlideId: (slideId: string) => void;
}

interface SlideInlineEditorProps {
  doc: ClarityDocument;
  slide: PresentationSlide;
  onSave: (patch: Partial<PresentationSlide>) => void;
  onCancel: () => void;
}

function SlideInlineEditor({ doc, slide, onSave, onCancel }: SlideInlineEditorProps) {
  const [title, setTitle] = useState(slide.title);
  const [subtitle, setSubtitle] = useState(slide.subtitle ?? '');
  const [presenterNotes, setPresenterNotes] = useState(slide.presenterNotes ?? '');
  const [traceId, setTraceId] = useState(slide.traceId ?? doc.traces[0]?.id);
  const [refId, setRefId] = useState(
    slide.refId ??
      (slide.kind === 'concept'
        ? doc.concepts[0]?.id
        : slide.kind === 'trace-step'
          ? (doc.traces.find((t) => t.id === slide.traceId) ?? doc.traces[0])?.steps[0]?.id
          : undefined)
  );
  const [error, setError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTitle(slide.title);
    setSubtitle(slide.subtitle ?? '');
    setPresenterNotes(slide.presenterNotes ?? '');
    setTraceId(slide.traceId ?? doc.traces[0]?.id);
    setRefId(
      slide.refId ??
        (slide.kind === 'concept'
          ? doc.concepts[0]?.id
          : slide.kind === 'trace-step'
            ? (doc.traces.find((t) => t.id === slide.traceId) ?? doc.traces[0])?.steps[0]?.id
            : undefined)
    );
    setError(null);
  }, [slide.id]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Slide title is required.');
      titleInputRef.current?.focus();
      return;
    }

    const patch: Partial<PresentationSlide> = {
      title: trimmedTitle,
      subtitle: subtitle.trim() || undefined,
      presenterNotes: presenterNotes.trim() || undefined,
    };

    if (slide.kind === 'flow-graph' && doc.traces.length > 0) {
      patch.traceId = traceId;
    } else if (slide.kind === 'concept' && doc.concepts.length > 0) {
      patch.refId = refId;
    } else if (slide.kind === 'trace-step' && doc.traces.length > 0) {
      patch.traceId = traceId;
      patch.refId = refId;
    }

    setError(null);
    onSave(patch);
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };

  const boundTrace = doc.traces.find((t) => t.id === traceId) ?? doc.traces[0];

  return (
    <form onSubmit={handleSubmit} onKeyDown={handleKeyDown} noValidate className="space-y-1.5">
      <input
        ref={titleInputRef}
        type="text"
        aria-label="Slide title"
        value={title}
        onChange={(e) => {
          setTitle(e.target.value);
          if (error) setError(null);
        }}
        placeholder="Slide title"
        className="w-full bg-[var(--cc-bg-code)] border border-[var(--cc-border-default)] rounded px-2 py-1 text-xs text-[var(--cc-text-primary)]"
      />
      <input
        type="text"
        aria-label="Slide subtitle"
        value={subtitle}
        onChange={(e) => setSubtitle(e.target.value)}
        placeholder="Subtitle"
        className="w-full bg-[var(--cc-bg-code)] border border-[var(--cc-border-default)] rounded px-2 py-1 text-[11px] text-[var(--cc-text-secondary)]"
      />
      <textarea
        rows={2}
        aria-label="Speaker notes"
        value={presenterNotes}
        onChange={(e) => setPresenterNotes(e.target.value)}
        placeholder="Speaker notes (optional)"
        className="w-full bg-[var(--cc-bg-code)] border border-[var(--cc-border-default)] rounded px-2 py-1 text-[11px] text-[var(--cc-text-secondary)] resize-none leading-relaxed"
      />
      {slide.kind === 'flow-graph' && doc.traces.length > 0 && (
        <select
          value={traceId ?? doc.traces[0].id}
          aria-label="Initial flow graph trace"
          onChange={(e) => setTraceId(e.target.value)}
          className="w-full bg-[var(--cc-bg-code)] border border-[var(--cc-border-default)] rounded px-2 py-1 text-[11px] text-[var(--cc-accent)]"
        >
          {doc.traces.map((t) => (
            <option key={t.id} value={t.id}>
              Focus trace: {t.title}
            </option>
          ))}
        </select>
      )}
      {slide.kind === 'concept' && doc.concepts.length > 0 && (
        <select
          value={refId ?? doc.concepts[0].id}
          aria-label="Bound concept"
          onChange={(e) => {
            const c = doc.concepts.find((x) => x.id === e.target.value);
            setRefId(e.target.value);
            if (c) setTitle(c.title);
          }}
          className="w-full bg-[var(--cc-bg-code)] border border-[var(--cc-border-default)] rounded px-2 py-1 text-[11px] text-[var(--cc-accent)]"
        >
          {doc.concepts.map((c) => (
            <option key={c.id} value={c.id}>
              Concept: {c.title}
            </option>
          ))}
        </select>
      )}
      {slide.kind === 'trace-step' && doc.traces.length > 0 && (
        <div className="space-y-1">
          <select
            value={traceId ?? doc.traces[0].id}
            aria-label="Bound trace"
            onChange={(e) => {
              const tr = doc.traces.find((t) => t.id === e.target.value);
              const st = tr?.steps[0];
              setTraceId(e.target.value);
              setRefId(st?.id);
              if (st) setTitle(`Live Trace: ${st.title}`);
            }}
            className="w-full bg-[var(--cc-bg-code)] border border-[var(--cc-border-default)] rounded px-2 py-1 text-[11px] text-[var(--cc-signal)]"
          >
            {doc.traces.map((t) => (
              <option key={t.id} value={t.id}>
                Trace: {t.title}
              </option>
            ))}
          </select>
          <select
            value={refId ?? ''}
            aria-label="Bound trace step"
            onChange={(e) => {
              const st = boundTrace?.steps.find((s) => s.id === e.target.value);
              setRefId(e.target.value);
              if (st) setTitle(`Live Trace: ${st.title}`);
            }}
            className="w-full bg-[var(--cc-bg-code)] border border-[var(--cc-border-default)] rounded px-2 py-1 text-[11px] text-[var(--cc-text-primary)]"
          >
            {boundTrace?.steps.map((s, sIdx) => (
              <option key={s.id} value={s.id}>
                Step {sIdx + 1}: {s.title}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="rounded border border-[var(--cc-danger-border)] bg-[var(--cc-danger-soft)] px-2 py-1 text-[11px] font-medium text-[var(--cc-danger)]"
        >
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-1.5 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="cc-btn-secondary cc-touch-pill min-h-[24px] px-2 py-1 text-[11px] font-medium"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="cc-btn-primary cc-touch-pill min-h-[24px] px-2.5 py-1 text-[11px] font-semibold"
        >
          Save Changes
        </button>
      </div>
    </form>
  );
}

export function StoryRailPanel({
  doc,
  deckSlides,
  activeSlides,
  currentSlide,
  isAuthorMode,
  hasCustomDeck,
  mobileOpen,
  editingSlideId,
  newSlideKind,
  onClose,
  onResetAutoDeck,
  onChangeNewSlideKind,
  onAddSlide,
  onAddOmittedTraceSteps,
  onPatchSlide,
  onToggleSlideEnabled,
  onDeleteSlide,
  onMoveSlide,
  onSetEditingSlideId,
  onJumpToSlideId,
}: StoryRailPanelProps) {
  const [omittedExpanded, setOmittedExpanded] = useState(false);
  const [isCustomizing, setIsCustomizing] = useState(false);

  const omittedSteps = useMemo(
    () => computeOmittedTraceSteps(doc, deckSlides),
    [doc, deckSlides]
  );

  const panelContent = (
    <>
      <div className="px-4 py-3 border-b border-[var(--cc-border-subtle)] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--cc-text-primary)] flex items-center gap-1.5">
            <ListOrdered className="w-3.5 h-3.5 text-[var(--cc-accent)] shrink-0" aria-hidden="true" />
            <span>Slides ({activeSlides.length})</span>
          </h2>
          <p className="text-[11px] text-[var(--cc-text-muted)] mt-0.5 truncate">
            {isAuthorMode
              ? isCustomizing
                ? 'Reorder, hide, or add slides to this deck'
                : 'Select a slide to jump, or customize deck'
              : 'Select any slide to jump directly'}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isAuthorMode && (
            <button
              type="button"
              onClick={() => setIsCustomizing((v) => !v)}
              aria-pressed={isCustomizing}
              className={cn(
                'cc-touch-pill inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors',
                isCustomizing
                  ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)] text-[var(--cc-accent)]'
                  : 'border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)] text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-hover)] hover:text-[var(--cc-text-primary)]'
              )}
            >
              <SlidersHorizontal className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Customize</span>
            </button>
          )}
          {isAuthorMode && hasCustomDeck && isCustomizing && (
            <ClarityTooltip label="Reset to auto-generated slide deck">
              <button
                type="button"
                onClick={onResetAutoDeck}
                aria-label="Reset to auto-generated slide deck"
                className="cc-btn-secondary cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </ClarityTooltip>
          )}
          <ClarityTooltip label="Close Slides">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Slides"
              className="cc-btn-ghost cc-touch-target p-2 sm:p-1.5 inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </ClarityTooltip>
        </div>
      </div>

      {/* Omitted trace steps indicator: Author mode shows deck controls; Reviewer mode shows calm read-only Debugger summary */}
      {omittedSteps.length > 0 && (
        <div
          data-omitted-steps-banner="true"
          className="px-3 py-2 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setOmittedExpanded((v) => !v)}
              aria-expanded={omittedExpanded}
              className="min-w-0 flex-1 inline-flex items-center gap-1.5 text-left text-[11px] font-medium text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]"
            >
              {omittedExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--cc-text-muted)]" />
              )}
              <span className="truncate">
                {isAuthorMode
                  ? `${omittedSteps.length} trace step${omittedSteps.length === 1 ? '' : 's'} not in deck`
                  : `${omittedSteps.length} more step${omittedSteps.length === 1 ? '' : 's'} in Debugger`}
              </span>
            </button>
            {isAuthorMode && onAddOmittedTraceSteps && (
              <button
                type="button"
                onClick={() => onAddOmittedTraceSteps(omittedSteps)}
                className="cc-btn-secondary cc-touch-pill shrink-0 inline-flex items-center gap-1 px-2 py-1 text-[11px]"
              >
                <Plus className="w-3 h-3 shrink-0" />
                Include all {omittedSteps.length}
              </button>
            )}
          </div>
          {omittedExpanded && (
            <div className="max-h-44 overflow-y-auto cc-scroll-thin space-y-1 pt-0.5">
              {!isAuthorMode && (
                <p className="text-[10.5px] text-[var(--cc-text-muted)] px-0.5 pb-1">
                  This briefing highlights key steps. Exit presentation to inspect all steps in the Debugger.
                </p>
              )}
              {omittedSteps.map((item) => (
                <div
                  key={`${item.traceId}:${item.stepId}`}
                  className="flex items-center justify-between gap-1.5 rounded-md border border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] px-2 py-1.5 text-[11px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-[var(--cc-text-primary)] truncate">
                      S{item.stepIndex + 1} · {item.stepTitle}
                    </div>
                    <div className="text-[10px] text-[var(--cc-text-muted)] truncate">
                      {item.traceTitle}
                    </div>
                  </div>
                  {isAuthorMode && onAddOmittedTraceSteps && (
                    <ClarityTooltip label={`Include "${item.stepTitle}" in deck`}>
                      <button
                        type="button"
                        onClick={() => onAddOmittedTraceSteps([item])}
                        aria-label={`Include step ${item.stepTitle} in deck`}
                        className="cc-btn-secondary cc-touch-target min-w-6 min-h-6 inline-flex items-center justify-center p-1 rounded shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </ClarityTooltip>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Author-only Add Slide bar (revealed in Customize mode) */}
      {isAuthorMode && isCustomizing && (
        <div className="px-3 py-2 border-b border-[var(--cc-border-subtle)] bg-[var(--cc-bg-surface)] flex items-center gap-1.5">
          <select
            value={newSlideKind}
            aria-label="New slide type"
            onChange={(e) => onChangeNewSlideKind(e.target.value as PresentationSlide['kind'])}
            className="flex-1 bg-[var(--cc-bg-code)] border border-[var(--cc-border-default)] rounded-md px-2 py-1 text-[11px] text-[var(--cc-text-primary)]"
          >
            <option value="overview">Overview</option>
            <option value="change-map">Change Map</option>
            <option value="flow-graph">Flow Graph</option>
            <option value="concept">Concept</option>
            <option value="trace-step">Trace Step</option>
            <option value="decisions">Design Decisions</option>
            <option value="verification">Verification</option>
            <option value="qa">Q&amp;A</option>
          </select>
          <button
            type="button"
            onClick={onAddSlide}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md cc-btn-primary text-[11px]"
          >
            <Plus className="w-3 h-3" />
            Add
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1.5">
        {deckSlides.map((slide, deckIdx) => {
          const isEnabled = slide.enabled !== false;
          const activeIdx = activeSlides.findIndex((s) => s.id === slide.id);
          const isCurrent = slide.id === currentSlide.id;
          const meta = SLIDE_KIND_META[slide.kind];
          const isEditingSlide = editingSlideId === slide.id;

          if (!isAuthorMode && !isEnabled) return null;

          const authorActionButtons = isAuthorMode && !isEditingSlide && (
            <div
              data-slide-author-actions="true"
              className={cn(
                isCustomizing
                  ? 'mt-2 pt-1.5 border-t border-[var(--cc-border-subtle)] flex items-center justify-end gap-0.5'
                  : cn(
                      'absolute top-1.5 right-1.5 flex items-center gap-0.5 px-1 py-0.5 rounded-md border border-[var(--cc-border-default)] bg-[var(--cc-bg-elevated)]/95 backdrop-blur-sm shadow-sm transition-opacity',
                      isEnabled
                        ? 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto'
                        : 'opacity-100'
                    )
              )}
            >
              <ClarityTooltip label="Edit slide title">
                <button
                  type="button"
                  onClick={() =>
                    onSetEditingSlideId((cur) => (cur === slide.id ? null : slide.id))
                  }
                  aria-label="Edit slide title"
                  className="cc-touch-target min-w-6 min-h-6 p-1.5 sm:p-1 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)] inline-flex items-center justify-center"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </ClarityTooltip>
              <ClarityTooltip label={isEnabled ? 'Hide slide' : 'Show slide'}>
                <button
                  type="button"
                  onClick={() => onToggleSlideEnabled(slide.id)}
                  aria-label={isEnabled ? 'Hide slide' : 'Show slide'}
                  className={cn(
                    'cc-touch-target min-w-6 min-h-6 p-1.5 sm:p-1 rounded transition-colors inline-flex items-center justify-center',
                    isEnabled
                      ? 'text-[var(--cc-accent)] hover:bg-[var(--cc-bg-hover)]'
                      : 'text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)]'
                  )}
                >
                  {isEnabled ? (
                    <Eye className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" />
                  )}
                </button>
              </ClarityTooltip>
              <ClarityTooltip label="Move slide up">
                <button
                  type="button"
                  disabled={deckIdx === 0}
                  onClick={() => onMoveSlide(deckIdx, -1)}
                  aria-label="Move slide up"
                  className="cc-touch-target min-w-6 min-h-6 p-1.5 sm:p-1 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)] disabled:opacity-30 inline-flex items-center justify-center"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
              </ClarityTooltip>
              <ClarityTooltip label="Move slide down">
                <button
                  type="button"
                  disabled={deckIdx >= deckSlides.length - 1}
                  onClick={() => onMoveSlide(deckIdx, 1)}
                  aria-label="Move slide down"
                  className="cc-touch-target min-w-6 min-h-6 p-1.5 sm:p-1 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)] hover:bg-[var(--cc-bg-hover)] disabled:opacity-30 inline-flex items-center justify-center"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </ClarityTooltip>
              {deckSlides.length > 1 && (
                <ClarityTooltip label="Delete slide">
                  <button
                    type="button"
                    onClick={() => onDeleteSlide(slide.id)}
                    aria-label="Delete slide"
                    className="cc-touch-target min-w-6 min-h-6 p-1.5 sm:p-1 rounded text-[var(--cc-text-muted)] hover:text-[var(--cc-danger)] hover:bg-[var(--cc-bg-hover)] inline-flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </ClarityTooltip>
              )}
            </div>
          );

          return (
            <div
              key={slide.id}
              className={cn(
                'group relative rounded-lg border p-2.5 transition-all',
                isCurrent
                  ? 'border-[var(--cc-accent-border)] bg-[var(--cc-accent-soft)]'
                  : isEnabled
                    ? 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-elevated)] hover:border-[var(--cc-border-default)]'
                    : 'border-[var(--cc-border-subtle)] bg-[var(--cc-bg-code)] opacity-55'
              )}
            >
              {isEditingSlide && isAuthorMode ? (
                <SlideInlineEditor
                  key={slide.id}
                  doc={doc}
                  slide={slide}
                  onSave={(patch) => {
                    onPatchSlide(slide.id, patch);
                    onSetEditingSlideId(null);
                  }}
                  onCancel={() => onSetEditingSlideId(null)}
                />
              ) : (
                <>
                  <button
                    type="button"
                    disabled={!isEnabled}
                    aria-label={
                      activeIdx >= 0 ? `Jump to slide ${activeIdx + 1}: ${slide.title}` : undefined
                    }
                    onClick={() => {
                      onJumpToSlideId(slide.id);
                      if (
                        !isAuthorMode ||
                        (typeof window !== 'undefined' && window.innerWidth < 1024)
                      ) {
                        onClose();
                      }
                    }}
                    className="w-full min-w-0 text-left disabled:cursor-not-allowed"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] text-[var(--cc-text-muted)] w-4 shrink-0">
                        {activeIdx >= 0 ? activeIdx + 1 : '—'}
                      </span>
                      <span className="cc-meta-tag uppercase tracking-wider text-[10px]">
                        <span className={cn('w-1.5 h-1.5 rounded-full', meta.dotClass)} />
                        {meta.label}
                      </span>
                      {!isEnabled && (
                        <span className="text-[10px] font-mono text-[var(--cc-text-muted)]">
                          Hidden
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-[var(--cc-text-primary)] mt-1 truncate">
                      {slide.title}
                    </div>
                    {slide.subtitle && (
                      <div className="text-[11px] text-[var(--cc-text-muted)] truncate mt-0.5">
                        {slide.subtitle}
                      </div>
                    )}
                  </button>
                  {authorActionButtons}
                </>
              )}
            </div>
          );
        })}
      </div>
    </>
  );

  if (mobileOpen) {
    return (
      <Drawer.Root
        open={mobileOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onClose();
        }}
        swipeDirection="right"
      >
        <Drawer.Portal>
          <Drawer.Backdrop className="cc-animate-fade fixed inset-0 z-[60] bg-[var(--cc-scrim)] backdrop-blur-[1px]" />
          <Drawer.Viewport className="fixed inset-0 z-[60] flex justify-end">
            <Drawer.Popup
              className={cn(
                'cc-animate-drawer w-[min(22rem,88vw)] h-full shrink-0',
                'border-l border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)]',
                'flex flex-col min-h-0 shadow-2xl cc-safe-pt-header cc-safe-pb-2 outline-none'
              )}
            >
              <Drawer.Title className="sr-only">Slides</Drawer.Title>
              <Drawer.Content className="flex flex-col flex-1 min-h-0">
                {panelContent}
              </Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="cc-animate-fade absolute inset-0 z-20 bg-[var(--cc-scrim)]/45 backdrop-blur-[1px]"
      />
      <aside
        role="complementary"
        aria-label="Slides"
        data-story-rail-overlay="true"
        className="cc-animate-drawer absolute inset-y-0 right-0 z-30 w-[min(22rem,88vw)] lg:w-96 border-l border-[var(--cc-border-subtle)] bg-[var(--cc-bg-shell)] flex flex-col min-h-0 shadow-2xl"
      >
        {panelContent}
      </aside>
    </>
  );
}
