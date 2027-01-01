// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  ClarityDocument,
  CodeFile,
  ConceptBreakdown,
  DebugTrace,
  GlossaryTerm,
  LearningBlock,
  QAItem,
} from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { GlossaryProvider } from '@/lib/glossaryContext';
import { renderInlineMarkdown, RichProse } from '@/lib/markdown';
import {
  buildRecallKey,
  buildTraceStepRecallKey,
  clearDocRecallMap,
  loadDocRecallMap,
  saveDocRecallEntry,
} from '@/lib/recallStore';
import { CalloutCard } from '@/components/learning/ImageAndCalloutCards';
import { CodeExampleCard } from '@/components/learning/CodeAndTableCards';
import { DebuggerView, type ExternalPinpointRequest } from '@/components/DebuggerView';
import { RevisionsTab } from '@/components/readiness/RevisionsTab';
import { RevisionMultiplesMatrix } from '@/components/readiness/RevisionMultiplesMatrix';
import type { FileIndex, ReviewSessionState } from '@/components/readiness/types';
import { ConceptDetailPanel } from '@/components/concepts/ConceptDetailPanel';
import { ConceptBlocksEditor } from '@/components/concepts/ConceptBlocksEditor';
import { useStableKeyManager } from '@/components/concepts/conceptHelpers';
import { TraceStepEditor } from '@/components/TraceStepEditor';
import { OverviewView } from '@/components/OverviewView';
import { QAView } from '@/components/QAView';
import { PresentationMode } from '@/components/PresentationMode';
import { TraceStepSlide } from '@/components/presentation/TraceStepSlide';
import { computeOmittedTraceSteps } from '@/components/presentation/presentationUtils';
import { ConfirmDialog } from '@/components/readiness/ConfirmDialog';
import { CommandPalette } from '@/components/CommandPalette';
import { ClarityTooltip, ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { StandaloneRoot, STANDALONE_THEME_STORAGE_KEY } from '@/standaloneMain';

function makeFileIndex(files: CodeFile[]): FileIndex {
  const byId = new Map<string, CodeFile>();
  const byPath = new Map<string, CodeFile>();
  const byBaseNameLower = new Map<string, CodeFile>();
  for (const f of files) {
    byId.set(f.id, f);
    byPath.set(f.path, f);
    const parts = f.path.split(/[/\\]/);
    const base = (parts[parts.length - 1] || f.path).toLowerCase();
    if (!byBaseNameLower.has(base)) {
      byBaseNameLower.set(base, f);
    }
  }
  return { byId, byPath, byBaseNameLower };
}

describe('Next-Wave UI Integration Suite', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  describe('CalloutCard — Diagnostic MCQ Active Recall', () => {
    const docId = 'ui-mcq-doc';
    const recallId = 'concept-bitpacking:mcq-check';
    const mcqOptions = [
      {
        id: 'opt-correct',
        label: '1 bit on walking frames vs. 81 bits on dash frames',
        isCorrect: true,
        explanation: 'SerializeOptionalValue writes 1 bit when false and skips the 80-bit payload.',
      },
      {
        id: 'opt-wrong',
        label: '81 bits on every movement tick',
        isCorrect: false,
        explanation: 'FArchive bitstreams are variable-length and skip unexecuted branches.',
      },
      {
        id: 'opt-zero',
        label: '0 bits on walking frames',
        isCorrect: false,
        explanation: 'A 1-bit presence flag is still needed so the reader stays aligned.',
      },
    ];

    it('never auto-spoils on mount, shows diagnostic distractor + correct explanations, persists recallStore metadata, and supports Retry', () => {
      // Pre-seed a prior completed attempt to verify we NEVER auto-spoil on reload
      saveDocRecallEntry(docId, {
        id: recallId,
        label: 'Bit Budget Check',
        prediction: mcqOptions[0].label,
        selfGrade: 'got-it',
        selectedOptionId: 'opt-correct',
        attemptCount: 1,
        updatedAt: '2026-12-20T00:00:00Z',
      });

      render(
        <CalloutCard
          type="callout"
          variant="check"
          title="Bit Budget Check"
          body="How many bits does Serialize() write on walking vs. dash ticks?"
          checkKind="mcq"
          options={mcqOptions}
          answer="Walking frames write 1 bit; dash frames write 81 bits."
          hint="Check the if (bWantsDash) guard."
          docId={docId}
          recallId={recallId}
        />
      );

      // Never auto-spoil: diagnostic explanations and Check Answer outcome must stay hidden on mount
      expect(screen.queryByText(/FArchive bitstreams are variable-length/)).toBeNull();
      expect(screen.queryByText(/SerializeOptionalValue writes 1 bit/)).toBeNull();
      expect(screen.getByRole('button', { name: /Check Answer/i })).toBeTruthy();

      // Pick a wrong option and submit
      const wrongBtn = screen.getByRole('button', { name: /81 bits on every movement tick/i });
      fireEvent.click(wrongBtn);
      expect(wrongBtn.getAttribute('aria-pressed')).toBe('true');

      fireEvent.click(screen.getByRole('button', { name: /Check Answer/i }));

      // Both the wrong-choice distractor explanation and the correct-answer explanation appear
      expect(screen.getByText(/Not quite \(B\)/)).toBeTruthy();
      expect(screen.getByText(/FArchive bitstreams are variable-length/)).toBeTruthy();
      expect(screen.getByText(/Correct answer \(A\)/)).toBeTruthy();
      expect(screen.getByText(/SerializeOptionalValue writes 1 bit/)).toBeTruthy();

      // Verify recallStore persistence (attemptCount incremented from 1 -> 2, selfGrade -> 'review')
      let saved = loadDocRecallMap(docId)[recallId];
      expect(saved).toMatchObject({
        selectedOptionId: 'opt-wrong',
        attemptCount: 2,
        selfGrade: 'review',
      });

      // Retry resets selection and hides explanations
      fireEvent.click(screen.getByRole('button', { name: /Retry \/ Re-test/i }));
      expect(screen.queryByText(/Not quite \(B\)/)).toBeNull();

      // Select the right option and submit
      const rightBtn = screen.getByRole('button', {
        name: /1 bit on walking frames vs\. 81 bits on dash frames/i,
      });
      fireEvent.click(rightBtn);
      fireEvent.click(screen.getByRole('button', { name: /Check Answer/i }));

      expect(screen.getByText(/Correct \(A\)/)).toBeTruthy();
      saved = loadDocRecallMap(docId)[recallId];
      expect(saved).toMatchObject({
        selectedOptionId: 'opt-correct',
        attemptCount: 3,
        selfGrade: 'got-it',
      });
    });
  });

  describe('CodeExampleCard — Spoiler-Free Code-Pinpoint', () => {
    it('hides highlightLines & callouts during Pinpoint Check, gives directional miss hint, highlights target with --cc-positive, and persists got-it', () => {
      const docId = 'ui-pinpoint-doc';
      const scopeKey = 'concept-bitpacking';
      const title = 'Conditional Serialization';
      const code = [
        'bool FActionNetworkMoveData::Serialize(FArchive& Ar)',
        '{',
        '    Super::Serialize(Ar);',
        '    SerializeOptionalValue<bool>(Ar.IsSaving(), Ar, bWantsDash, false);',
        '    if (bWantsDash)',
        '    {',
        '        Ar << SavedDashCooldown;',
        '    }',
        '    return !Ar.IsError();',
        '}',
      ].join('\n');

      const { container } = render(
        <CodeExampleCard
          type="code-example"
          title={title}
          language="cpp"
          code={code}
          highlightLines={[4, 5]}
          callouts={[{ line: 4, text: '1-bit presence flag callout', tone: 'positive' }]}
          pinpointCheck={{
            prompt: 'Click the line that guards the conditional dash payload.',
            targetLines: [5],
            explanation: 'Line 5 skips the 80-bit dash payload on walking ticks.',
            hint: 'Look right below SerializeOptionalValue.',
          }}
          docId={docId}
          scopeKey={scopeKey}
          blockIndex={0}
        />
      );

      // Before entering pinpoint mode, highlightLines and callouts are visible
      expect(container.querySelectorAll('[data-highlighted="true"]').length).toBe(2);
      expect(screen.getByText('1-bit presence flag callout')).toBeTruthy();

      // Enter Pinpoint Check mode -> spoilers (highlights & callouts) must hide
      fireEvent.click(screen.getByRole('button', { name: /Pinpoint Check/i }));
      expect(container.querySelectorAll('[data-highlighted="true"]').length).toBe(0);
      expect(screen.queryByText('1-bit presence flag callout')).toBeNull();

      // Click wrong line 2 -> directional hint ("look ~3 lines lower")
      const line2 = container.querySelector('[data-line-number="2"]') as HTMLElement;
      fireEvent.click(line2);
      expect(line2.getAttribute('data-pinpoint-status')).toBe('miss');
      expect(screen.getAllByText(/look ~3 lines lower/i).length).toBeGreaterThan(0);

      // Click target line 5 -> positive highlight, explanation shown, recallStore persisted
      const line5 = container.querySelector('[data-line-number="5"]') as HTMLElement;
      fireEvent.click(line5);
      expect(line5.getAttribute('data-pinpoint-status')).toBe('correct');
      expect(line5.className).toContain('--cc-positive');
      expect(screen.getByText(/Line 5 skips the 80-bit dash payload/)).toBeTruthy();

      const expectedRecallId = buildRecallKey(scopeKey, `pinpoint:${title}`, 0);
      const saved = loadDocRecallMap(docId)[expectedRecallId];
      expect(saved).toMatchObject({
        selfGrade: 'got-it',
        selectedLine: 5,
        attemptCount: 2,
      });
    });
  });

  describe('DebuggerView — Code-Pinpoint, MCQ & Free-Text predictionDraft in InspectorPane', () => {
    it('arms Pinpoint in Code on step-hp-7, reports miss direction, confirms hit on line 68, handles MCQ on step-hp-6, and persists predictionDraft on reveal', () => {
      clearDocRecallMap(SAMPLE_UNREAL_CL.id);

      function Harness({
        initialTraceId,
        initialStepIdx,
      }: {
        initialTraceId: string;
        initialStepIdx: number;
      }) {
        const [traceId, setTraceId] = useState(initialTraceId);
        const [stepIdx, setStepIdx] = useState(initialStepIdx);
        return (
          <DebuggerView
            doc={SAMPLE_UNREAL_CL}
            activeTraceId={traceId}
            activeStepIndex={stepIdx}
            onSelectTrace={setTraceId}
            onSelectStep={setStepIdx}
            onJumpToConcept={() => {}}
            onJumpToQa={() => {}}
            onAskAboutCode={() => {}}
            onAddQaAtLine={() => {}}
          />
        );
      }

      // 1) step-hp-7 (index 6 in trace-happy-path) -> Code-Pinpoint on line 73
      const { container, unmount } = render(
        <Harness initialTraceId="trace-happy-path" initialStepIdx={6} />
      );

      fireEvent.click(screen.getByRole('button', { name: /Pinpoint in Code/i }));
      expect(screen.getByText(/Click target line in code/i)).toBeTruthy();

      // Click wrong line 71 (2 lines above 73)
      const line71Button = screen.getByRole('button', { name: /Line 71/i });
      fireEvent.click(line71Button);
      expect(screen.getAllByText(/look ~2 lines lower/i).length).toBeGreaterThan(0);

      // Click target line 73 (FMath::Clamp anti-cheat clamp)
      const line73Button = screen.getByRole('button', { name: /Line 73/i });
      fireEvent.click(line73Button);
      expect(screen.getByText(/Pinpointed L73/i)).toBeTruthy();
      expect(container.querySelector('[data-pinpoint-status="correct"]')).not.toBeNull();

      const step7Key = buildTraceStepRecallKey('trace-happy-path', 'step-hp-7');
      expect(loadDocRecallMap(SAMPLE_UNREAL_CL.id)[step7Key]).toMatchObject({
        selfGrade: 'got-it',
        selectedLine: 73,
      });

      unmount();

      // 2) step-hp-6 (index 5 in trace-happy-path) -> MCQ check in InspectorPane
      const mcqView = render(<Harness initialTraceId="trace-happy-path" initialStepIdx={5} />);
      const opt1025 = screen.getByRole('button', {
        name: /10\.25s \(0\.60s ping clamped to 0\.15s/i,
      });
      fireEvent.click(opt1025);
      fireEvent.click(screen.getByRole('button', { name: /Check Answer/i }));
      expect(screen.getByText(/Correct \(A\)/i)).toBeTruthy();
      const step6Key = buildTraceStepRecallKey('trace-happy-path', 'step-hp-6');
      expect(loadDocRecallMap(SAMPLE_UNREAL_CL.id)[step6Key]).toMatchObject({
        selfGrade: 'got-it',
        selectedOptionId: 'opt-step6-1025',
      });
      mcqView.unmount();

      // 3) step-err-2 (index 1 in trace-correction-replay) -> free-text predictionDraft persists on reveal
      render(<Harness initialTraceId="trace-correction-replay" initialStepIdx={1} />);
      const predictionInput = screen.getByLabelText('Your prediction') as HTMLInputElement;
      fireEvent.change(predictionInput, {
        target: { value: 'Dash vanishes during replay because bWantsDash is false' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Reveal Answer/i }));

      expect(screen.getByText(/Expected Answer/i)).toBeTruthy();
      expect(predictionInput.value).toBe('Dash vanishes during replay because bWantsDash is false');
      const stepErr2Key = buildTraceStepRecallKey('trace-correction-replay', 'step-err-2');
      expect(loadDocRecallMap(SAMPLE_UNREAL_CL.id)[stepErr2Key]?.prediction).toBe(
        'Dash vanishes during replay because bWantsDash is false'
      );
    });

    it('uses distinct revealed status on Reveal, locks Diff mode during pinpointing, and arms externalPinpoint from CalloutCard without spoiling focusedLine', () => {
      clearDocRecallMap(SAMPLE_UNREAL_CL.id);

      // 1) Reveal during Debugger Pinpoint sets data-pinpoint-status="revealed", disables Diff, and saves selfGrade: 'review'
      const { container, unmount } = render(
        <DebuggerView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId="trace-happy-path"
          activeStepIndex={6}
          onSelectTrace={() => {}}
          onSelectStep={() => {}}
          onJumpToConcept={() => {}}
          onJumpToQa={() => {}}
          onAskAboutCode={() => {}}
          onAddQaAtLine={() => {}}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Pinpoint in Code/i }));

      const diffBtn = screen.getByRole('button', { name: /^Diff$/i }) as HTMLButtonElement;
      expect(diffBtn.disabled).toBe(true);

      const pinpointBanner = container.querySelector('[data-pinpoint-banner="true"]') as HTMLElement;
      expect(pinpointBanner).not.toBeNull();
      fireEvent.click(within(pinpointBanner).getByRole('button', { name: /^Reveal$/i }));

      const revealedBadge = container.querySelector('[data-pinpoint-status="revealed"]');
      expect(revealedBadge).not.toBeNull();
      expect(screen.getAllByText(/Revealed · L73/i).length).toBeGreaterThan(0);
      expect(container.querySelector('[data-pinpoint-status="correct"]')).toBeNull();

      const step7Key = buildTraceStepRecallKey('trace-happy-path', 'step-hp-7');
      expect(loadDocRecallMap(SAMPLE_UNREAL_CL.id)[step7Key]).toMatchObject({
        selfGrade: 'review',
        selectedLine: 73,
      });

      unmount();

      // 2) CalloutCard[checkKind="code-pinpoint"] invokes onStartPinpoint, and Debugger arms externalPinpoint without spoiling focusedLine
      const onStartPinpoint = vi.fn<(req: ExternalPinpointRequest) => void>();
      const calloutRecallKey = 'concept-rewind-ringbuffer:callout-clamp:0';

      const calloutView = render(
        <CalloutCard
          type="callout"
          variant="check"
          checkKind="code-pinpoint"
          title="Locate Anti-Cheat Clamp"
          body="Pinpoint the FMath::Clamp rewind cap in ParryGameplayAbility.cpp."
          answer="Line 73 clamps ClientPingSeconds."
          pinpoint={{
            fileId: 'file-parry-ability-cpp',
            targetLines: [73],
            tolerance: 0,
          }}
          docId={SAMPLE_UNREAL_CL.id}
          recallId={calloutRecallKey}
          onStartPinpoint={onStartPinpoint}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Pinpoint in Debugger/i }));
      expect(onStartPinpoint).toHaveBeenCalledTimes(1);
      const capturedReq = onStartPinpoint.mock.calls[0][0];
      expect(capturedReq).toMatchObject({
        recallKey: calloutRecallKey,
        fileId: 'file-parry-ability-cpp',
        targetLines: [73],
      });
      calloutView.unmount();

      // Arm capturedReq in DebuggerView starting on step 0
      const dbg = render(
        <DebuggerView
          doc={SAMPLE_UNREAL_CL}
          activeTraceId="trace-happy-path"
          activeStepIndex={0}
          externalPinpoint={capturedReq}
          onClearExternalPinpoint={() => {}}
          onSelectTrace={() => {}}
          onSelectStep={() => {}}
          onJumpToConcept={() => {}}
          onJumpToQa={() => {}}
          onAskAboutCode={() => {}}
          onAddQaAtLine={() => {}}
        />
      );

      // Pinpoint banner is armed on the target file without spoiling the answer line
      expect(dbg.container.querySelector('[data-pinpoint-banner="true"]')).not.toBeNull();
      expect(dbg.container.querySelector('[data-pinpoint-status="correct"]')).toBeNull();
      expect(dbg.container.querySelector('[data-pinpoint-status="revealed"]')).toBeNull();
      expect(
        (screen.getByRole('button', { name: /^Diff$/i }) as HTMLButtonElement).disabled
      ).toBe(true);

      // Clicking line 73 solves the external pinpoint and persists under the callout's recallKey
      fireEvent.click(screen.getByRole('button', { name: /Line 73/i }));
      expect(dbg.container.querySelector('[data-pinpoint-status="correct"]')).not.toBeNull();
      expect(loadDocRecallMap(SAMPLE_UNREAL_CL.id)[calloutRecallKey]).toMatchObject({
        selfGrade: 'got-it',
        selectedLine: 73,
      });
    });
  });

  describe('RichProse + GlossaryProvider — Highlighted Fenced Code & Accessible Glossary Popover', () => {
    const terms: GlossaryTerm[] = [
      {
        id: 'term-saved-move',
        term: 'FSavedMove',
        definition: 'Per-tick client snapshot used for ServerMove packing and deterministic replay.',
        category: 'Unreal Networking',
        conceptId: 'concept-ue-prediction',
      },
    ];

    const markdownSample = [
      'Each frame records dash state into FSavedMove before sending the packet.',
      '',
      '```c++',
      'int dashSpeed = 1800; // burst',
      '```',
    ].join('\n');

    it('renders syntax-highlighted c++ with Copy button, opens Base UI Glossary Popover in guided mode, and respects skim depth', async () => {
      const onJumpToConcept = vi.fn();

      const { container, rerender } = render(
        <GlossaryProvider
          terms={terms}
          readingDepth="guided"
          onJumpToConcept={onJumpToConcept}
        >
          <RichProse text={markdownSample} />
        </GlossaryProvider>
      );

      // Syntax-highlighted fenced c++ block + Copy button
      expect(container.querySelector('.hljs-type, .hljs-keyword, .hljs-number')).not.toBeNull();
      expect(screen.getByRole('button', { name: /Copy c\+\+ code/i })).toBeTruthy();

      // Guided mode: glossary trigger has dotted underline styling
      const trigger = screen.getByRole('button', { name: /FSavedMove: view glossary definition/i });
      expect(trigger.className).toContain('decoration-dotted');
      expect(trigger.className).not.toContain('hover:underline');

      // Click opens accessible Base UI Popover with definition & Open Concept button
      fireEvent.click(trigger);
      await waitFor(() => {
        expect(
          screen.getByText(/Per-tick client snapshot used for ServerMove packing/i)
        ).toBeTruthy();
      });

      const openConceptBtn = screen.getByRole('button', { name: /Open Concept/i });
      fireEvent.click(openConceptBtn);
      expect(onJumpToConcept).toHaveBeenCalledWith('concept-ue-prediction');

      // Skim reading depth removes always-on underline (uses hover-only underline)
      rerender(
        <GlossaryProvider
          terms={terms}
          readingDepth="skim"
          onJumpToConcept={onJumpToConcept}
        >
          <RichProse text={markdownSample} />
        </GlossaryProvider>
      );

      const skimTrigger = screen.getByRole('button', {
        name: /FSavedMove: view glossary definition/i,
      });
      expect(skimTrigger.className).toContain('hover:underline');
      expect(skimTrigger.className).not.toMatch(/(^|\s)underline(\s|$)/);
    });

    it('activates glossary triggers via renderInlineMarkdown, opens popover on focus/hover/click, closes on Escape, and announces Copy failed in FencedCodeBlock', async () => {
      function InlineSample() {
        return <p>{renderInlineMarkdown('Check FSavedMove here')}</p>;
      }

      const { unmount } = render(
        <GlossaryProvider terms={terms} readingDepth="guided">
          <InlineSample />
        </GlossaryProvider>
      );

      const trigger = screen.getByRole('button', { name: /FSavedMove: view glossary definition/i });

      // Focus opens the popover
      fireEvent.focus(trigger);
      await waitFor(() => {
        expect(
          screen.getByText(/Per-tick client snapshot used for ServerMove packing/i)
        ).toBeTruthy();
      });

      // Escape closes the popover
      fireEvent.keyDown(trigger, { key: 'Escape' });
      await waitFor(() => {
        expect(
          screen.queryByText(/Per-tick client snapshot used for ServerMove packing/i)
        ).toBeNull();
      });

      // Click opens/pins the popover, and Escape closes it
      fireEvent.click(trigger);
      await waitFor(() => {
        expect(
          screen.getByText(/Per-tick client snapshot used for ServerMove packing/i)
        ).toBeTruthy();
      });
      fireEvent.keyDown(trigger, { key: 'Escape' });
      await waitFor(() => {
        expect(
          screen.queryByText(/Per-tick client snapshot used for ServerMove packing/i)
        ).toBeNull();
      });

      unmount();

      // FencedCodeBlock Copy failure shows "Copy failed" + polite aria-live announcement
      const origClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
      const origExecCommand = document.execCommand;
      try {
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: vi.fn().mockRejectedValue(new Error('Permission denied')),
          },
          configurable: true,
        });
        document.execCommand = vi.fn().mockReturnValue(false);

        render(<RichProse text={'```ts\nconst dash = 1800;\n```'} />);
        fireEvent.click(screen.getByRole('button', { name: /Copy ts code/i }));

        await waitFor(() => {
          expect(screen.getAllByText('Copy failed').length).toBeGreaterThanOrEqual(2);
        });
        const statusRegion = screen.getByRole('status');
        expect(statusRegion.getAttribute('aria-live')).toBe('polite');
        expect(statusRegion.textContent).toBe('Copy failed');
      } finally {
        if (origClipboard) {
          Object.defineProperty(navigator, 'clipboard', origClipboard);
        } else {
          delete (navigator as unknown as Record<string, unknown>).clipboard;
        }
        document.execCommand = origExecCommand;
      }
    });
  });

  describe('OverviewView — Domain Glossary Jump to Code & Author Mode CRUD', () => {
    it('invokes onJumpToAnchor / onJumpToFile from Jump to Code and supports adding, editing, and deleting glossary terms in Author Mode', () => {
      const onJumpToAnchor = vi.fn();
      const onJumpToFile = vi.fn();
      let latestDoc: ClarityDocument = SAMPLE_UNREAL_CL;

      function OverviewHarness({ useAnchorHandler }: { useAnchorHandler: boolean }) {
        const [doc, setDoc] = useState<ClarityDocument>(SAMPLE_UNREAL_CL);
        return (
          <OverviewView
            doc={doc}
            isAuthorMode={true}
            onStartTrace={() => {}}
            onJumpToFile={onJumpToFile}
            onJumpToAnchor={useAnchorHandler ? onJumpToAnchor : undefined}
            onOpenConcepts={() => {}}
            onOpenFlowGraph={() => {}}
            onOpenAudit={() => {}}
            onOpenPresentation={() => {}}
            onOpenQa={() => {}}
            onOpenAi={() => {}}
            onUpdateDoc={(updater) => {
              setDoc((prev) => {
                const next = updater(prev);
                latestDoc = next;
                return next;
              });
            }}
          />
        );
      }

      const { rerender } = render(<OverviewHarness useAnchorHandler={true} />);

      // Expand Domain Glossary strip
      fireEvent.click(screen.getByRole('button', { name: /Domain Glossary/i }));

      // Jump to Code invokes onJumpToAnchor with the first entry's anchor
      const jumpButtons = screen.getAllByRole('button', { name: /Jump to Code/i });
      fireEvent.click(jumpButtons[0]);
      expect(onJumpToAnchor).toHaveBeenCalledWith(SAMPLE_UNREAL_CL.glossary![0].anchor);

      // When onJumpToAnchor is omitted, Jump to Code falls back to onJumpToFile
      rerender(<OverviewHarness useAnchorHandler={false} />);
      fireEvent.click(screen.getAllByRole('button', { name: /Jump to Code/i })[0]);
      expect(onJumpToFile).toHaveBeenCalledWith('file-parry-ability-h');

      // Author Mode: Add a new glossary term
      const initialCount = latestDoc.glossary?.length ?? 0;
      fireEvent.click(screen.getByRole('button', { name: /Add Term/i }));
      fireEvent.change(screen.getByLabelText('Glossary term'), {
        target: { value: 'DashCooldownGuard' },
      });
      fireEvent.change(screen.getByLabelText('Glossary definition'), {
        target: { value: 'Server clamp preventing negative dash cooldowns.' },
      });
      const addSubmitButtons = screen.getAllByRole('button', { name: /Add Term/i });
      fireEvent.click(addSubmitButtons[addSubmitButtons.length - 1]);

      expect(latestDoc.glossary).toHaveLength(initialCount + 1);
      expect(latestDoc.glossary?.some((g) => g.term === 'DashCooldownGuard')).toBe(true);

      // Author Mode: Edit the newly added glossary term
      fireEvent.click(screen.getByRole('button', { name: 'Edit glossary term DashCooldownGuard' }));
      fireEvent.change(screen.getByLabelText('Glossary definition'), {
        target: { value: 'Authoritative FMath::Max(0.0f, SavedDashCooldown) anti-cheat clamp.' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Save Term/i }));

      expect(
        latestDoc.glossary?.find((g) => g.term === 'DashCooldownGuard')?.definition
      ).toBe('Authoritative FMath::Max(0.0f, SavedDashCooldown) anti-cheat clamp.');

      // Author Mode: Delete the glossary term (requires ConfirmDialog confirmation)
      fireEvent.click(
        screen.getByRole('button', { name: 'Delete glossary term DashCooldownGuard' })
      );
      const confirmDialog = screen.getByRole('alertdialog');
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete Term' }));
      expect(latestDoc.glossary).toHaveLength(initialCount);
      expect(latestDoc.glossary?.some((g) => g.term === 'DashCooldownGuard')).toBe(false);
    });
  });

  describe('QAView — Authoring Parity', () => {
    it('edits askedBy and anchor, adds code-example pinpointCheck, and clears stale MCQ options when switching callout checkKind to free-text', () => {
      const updates: Array<{ qaId: string; patch: Partial<QAItem> }> = [];

      const seedDoc: ClarityDocument = {
        ...SAMPLE_UNREAL_CL,
        qa: [
          {
            id: 'qa-parity-1',
            question: 'How is dash cooldown clamped on the server?',
            askedBy: 'Jordan',
            role: 'reviewer',
            status: 'answered',
            tags: ['security'],
            answer: 'FMath::Max clamps negative values.',
            answerBlocks: [
              {
                type: 'code-example',
                title: 'Clamp Snippet',
                language: 'cpp',
                code: 'const float Raw = MoveData->SavedDashCooldown;\nDashCooldownRemaining = FMath::Max(0.0f, Raw);',
              },
              {
                type: 'callout',
                variant: 'check',
                checkKind: 'mcq',
                title: 'Clamp Behavior Check',
                body: 'What happens if a tampered packet sends -5.0f?',
                answer: 'Clamped to 0.0f.',
                options: [
                  { id: 'opt-1', label: 'Clamped to 0.0f', isCorrect: true, explanation: 'Correct.' },
                  { id: 'opt-2', label: 'Grants instant dash', isCorrect: false, explanation: 'No.' },
                ],
              },
            ],
            createdAt: '2026-12-20T00:00:00Z',
          },
        ],
      };

      function QaHarness() {
        const [doc, setDoc] = useState<ClarityDocument>(seedDoc);
        return (
          <QAView
            doc={doc}
            highlightedQaId={null}
            pendingAnchor={null}
            isAuthorMode={true}
            answeringQaId={null}
            onClearPendingAnchor={() => {}}
            onAddQa={() => {}}
            onUpdateQa={(qaId, patch) => {
              updates.push({ qaId, patch });
              setDoc((prev) => ({
                ...prev,
                qa: prev.qa.map((item) => (item.id === qaId ? { ...item, ...patch } : item)),
              }));
            }}
            onDeleteQa={() => {}}
            onAskAiToAnswer={() => {}}
            onTogglePin={() => {}}
            onJumpToAnchor={() => {}}
          />
        );
      }

      render(<QaHarness />);

      fireEvent.click(screen.getByRole('button', { name: 'Edit answer' }));

      // Edit askedBy
      fireEvent.change(screen.getByLabelText('Edit asked by'), {
        target: { value: 'Maya Lin' },
      });

      // Edit top-level Q&A anchor
      fireEvent.change(screen.getByLabelText('Edit Q&A anchor file'), {
        target: { value: 'file-parry-ability-cpp' },
      });
      fireEvent.change(screen.getByLabelText('Edit Q&A anchor start line'), {
        target: { value: '73' },
      });

      // Enable pinpointCheck on block 1 (code-example)
      const pinpointCheckbox = screen.getByLabelText(/Enable Interactive Pinpoint Check/i);
      fireEvent.click(pinpointCheckbox);
      fireEvent.change(screen.getByLabelText('Block 1 code snippet pinpoint prompt'), {
        target: { value: 'Click the line that clamps SavedDashCooldown.' },
      });
      fireEvent.change(screen.getByLabelText('Block 1 code snippet pinpoint target lines'), {
        target: { value: '2' },
      });

      // Switch block 2 (callout) checkKind from 'mcq' -> 'free-text' (must clear stale options)
      fireEvent.change(screen.getByLabelText('Block 2 callout check kind'), {
        target: { value: 'free-text' },
      });

      fireEvent.click(screen.getByRole('button', { name: /Save Answer/i }));

      expect(updates).toHaveLength(1);
      const { qaId, patch } = updates[0];
      expect(qaId).toBe('qa-parity-1');
      expect(patch.askedBy).toBe('Maya Lin');
      expect(patch.anchor).toMatchObject({
        fileId: 'file-parry-ability-cpp',
        startLine: 73,
      });

      const savedCode = patch.answerBlocks?.[0];
      expect(savedCode?.type).toBe('code-example');
      if (savedCode?.type === 'code-example') {
        expect(savedCode.pinpointCheck).toMatchObject({
          prompt: 'Click the line that clamps SavedDashCooldown.',
          targetLines: [2],
        });
      }

      const savedCallout = patch.answerBlocks?.[1];
      expect(savedCallout?.type).toBe('callout');
      if (savedCallout?.type === 'callout') {
        expect(savedCallout.checkKind).toBe('free-text');
        expect(savedCallout.options).toBeUndefined();
      }
    });
  });

  describe('RevisionMultiplesMatrix inside RevisionsTab', () => {
    it('renders Round 1 Baseline → Round 2 → Round 3 convergence cards, filters Multi-round hotspots, opens side-by-side drawer, and triggers onJumpToFile', () => {
      const onJumpToFile = vi.fn();
      const onJumpToQa = vi.fn();
      const reviewSession: ReviewSessionState = {
        checkedFileIds: ['file-parry-ability-h'],
        checkedConceptIds: ['concept-gas-prediction'],
        reviewerNotes: '',
        verdict: 'comment',
        exportFormat: 'github',
      };
      const qaMap = new Map<string, QAItem>(SAMPLE_UNREAL_CL.qa.map((q) => [q.id, q]));

      render(
        <RevisionsTab
          doc={SAMPLE_UNREAL_CL}
          isAuthorMode={false}
          reviewSession={reviewSession}
          fileIndex={makeFileIndex(SAMPLE_UNREAL_CL.files)}
          qaMap={qaMap}
          unverifiedHighCount={1}
          openQaCount={1}
          onUpdateReviewSession={() => {}}
          onUpdateDoc={() => {}}
          onJumpToFile={onJumpToFile}
          onJumpToQa={onJumpToQa}
        />
      );

      // Matrix starts collapsed by default via Compare Rounds disclosure
      const compareRoundsBtn = screen.getByRole('button', { name: /Compare Rounds/i });
      expect(compareRoundsBtn.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(compareRoundsBtn);
      expect(compareRoundsBtn.getAttribute('aria-expanded')).toBe('true');

      // Verify Round 1 Baseline → Round 2 → Round 3 convergence cards & Converging status
      expect(
        screen.getByRole('article', { name: /Round 1 Baseline \(Initial AI Draft\) convergence summary/i })
      ).toBeTruthy();
      expect(
        screen.getByRole('article', { name: /Round 2 \(Post-Combat Netcode Review\) convergence summary/i })
      ).toBeTruthy();
      expect(
        screen.getByRole('article', { name: /Round 3 \(Pre-Submit Hardening\) convergence summary/i })
      ).toBeTruthy();
      expect(screen.getByText('Converging')).toBeTruthy();

      // Files appear initially in the matrix
      const matrixTable = screen.getByRole('table');
      expect(within(matrixTable).getByText('ParryGameplayAbility.h')).toBeTruthy();
      expect(within(matrixTable).getByText('ParryGameplayAbility.cpp')).toBeTruthy();

      // Toggle Multi-round hotspots -> only .cpp (touched across multiple rounds) remains visible
      const hotspotsBtn = screen.getByRole('button', { name: /Multi-round hotspots/i });
      fireEvent.click(hotspotsBtn);
      expect(hotspotsBtn.getAttribute('aria-pressed')).toBe('true');
      expect(within(matrixTable).queryByText('ParryGameplayAbility.h')).toBeNull();
      expect(within(matrixTable).getByText('ParryGameplayAbility.cpp')).toBeTruthy();

      // Click a file cell in Round 2 -> opens side-by-side round notes drawer
      const r2CellBtn = screen.getByRole('button', {
        name: /ParryGameplayAbility\.cpp, Round 2 \(Post-Combat Netcode Review\)/i,
      });
      fireEvent.click(r2CellBtn);

      expect(
        within(matrixTable).getByText(
          /Added 150ms latency clamp \(L73\) and frontal cone DotProduct guard \(L78-79\)/i
        )
      ).toBeTruthy();

      // Click Open in Diff -> invokes onJumpToFile with exact fileId
      fireEvent.click(within(matrixTable).getByRole('button', { name: /Open in Diff/i }));
      expect(onJumpToFile).toHaveBeenCalledWith('file-parry-ability-cpp');
    });

    it('renders Round 1 Baseline → Round 2 matrix when revisions.length === 1 with baselineMetrics, flags Verification failing when verificationFail > 0, and updates live recall summary on grade', () => {
      clearDocRecallMap(SAMPLE_UNREAL_CL.id);

      const singleRevWithBaselineDoc: ClarityDocument = {
        ...SAMPLE_UNREAL_CL,
        revisions: [
          {
            ...SAMPLE_UNREAL_CL.revisions![1],
            baselineMetrics: SAMPLE_UNREAL_CL.revisions![0].metrics,
          },
        ],
      };

      const qaMap = new Map<string, QAItem>(
        singleRevWithBaselineDoc.qa.map((q) => [q.id, q])
      );
      const reviewSession: ReviewSessionState = {
        checkedFileIds: ['file-parry-ability-h'],
        checkedConceptIds: ['concept-gas-prediction'],
        reviewerNotes: '',
        verdict: 'comment',
        exportFormat: 'slack',
      };

      const { unmount } = render(
        <RevisionsTab
          doc={singleRevWithBaselineDoc}
          isAuthorMode={false}
          reviewSession={reviewSession}
          fileIndex={makeFileIndex(singleRevWithBaselineDoc.files)}
          qaMap={qaMap}
          unverifiedHighCount={1}
          openQaCount={1}
          onUpdateReviewSession={() => {}}
          onUpdateDoc={() => {}}
          onJumpToFile={() => {}}
          onJumpToQa={() => {}}
        />
      );

      // Matrix section renders even with revisions.length === 1 because baselineMetrics exists (collapsed by default)
      expect(screen.getByRole('region', { name: /Round-by-Round Comparison/i })).toBeTruthy();
      const compareRoundsBtn = screen.getByRole('button', { name: /Compare Rounds/i });
      expect(compareRoundsBtn.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(compareRoundsBtn);
      expect(compareRoundsBtn.getAttribute('aria-expanded')).toBe('true');

      expect(
        screen.getByRole('article', { name: /Round 1 Baseline convergence summary/i })
      ).toBeTruthy();
      expect(
        screen.getByRole('article', { name: /Round 2 \(Post-Combat Netcode Review\) convergence summary/i })
      ).toBeTruthy();

      // Live summary preview initially shows 0 mastered active recall items
      expect(screen.getByText(/Active recall: 0\//i)).toBeTruthy();

      // Grading a recall item immediately updates the live Slack summary preview
      act(() => {
        saveDocRecallEntry(singleRevWithBaselineDoc.id, {
          id: buildTraceStepRecallKey('trace-happy-path', 'step-hp-7'),
          label: 'Server Authoritative Execution',
          prediction: 'Line 68',
          selfGrade: 'got-it',
          selectedLine: 68,
          attemptCount: 1,
          updatedAt: '2026-12-21T00:00:00Z',
        });
      });

      expect(screen.getByText(/Active recall: 1\//i)).toBeTruthy();
      unmount();

      // Convergence regression: verificationFail > 0 MUST show "Verification failing" and NEVER "Converging"
      const failingRevisions = [
        SAMPLE_UNREAL_CL.revisions![0],
        {
          ...SAMPLE_UNREAL_CL.revisions![1],
          metrics: {
            ...SAMPLE_UNREAL_CL.revisions![1].metrics!,
            highRiskOpen: 0,
            openQa: 0,
            verificationFail: 1,
          },
        },
      ];

      render(
        <RevisionMultiplesMatrix
          doc={{ ...SAMPLE_UNREAL_CL, revisions: failingRevisions }}
          revisions={failingRevisions}
          fileIndex={makeFileIndex(SAMPLE_UNREAL_CL.files)}
          onJumpToFile={() => {}}
        />
      );

      expect(screen.getByText('Verification failing')).toBeTruthy();
      expect(screen.queryByText('Converging')).toBeNull();
    });
  });

  describe('Authoring GUI Parity — ConceptDetailPanel, ConceptBlocksEditor & TraceStepEditor', () => {
    it('ConceptDetailPanel edits estimatedMinutes and prerequisites', () => {
      const patches: Array<Partial<ConceptBreakdown>> = [];

      function ConceptDetailHarness() {
        const [concept, setConcept] = useState<ConceptBreakdown>(SAMPLE_UNREAL_CL.concepts[0]);
        return (
          <ConceptDetailPanel
            doc={SAMPLE_UNREAL_CL}
            concept={concept}
            allConcepts={SAMPLE_UNREAL_CL.concepts}
            allFiles={SAMPLE_UNREAL_CL.files}
            allTraces={SAMPLE_UNREAL_CL.traces}
            isAuthorMode
            editing
            isUnderstood={false}
            canUpdate
            canDelete={false}
            relatedCodeFiles={SAMPLE_UNREAL_CL.files}
            peekFileId={null}
            peekFile={null}
            peekStepId={null}
            peekStep={null}
            onToggleEditing={() => {}}
            onPatchConcept={(patch) => {
              patches.push(patch);
              setConcept((prev) => ({ ...prev, ...patch }));
            }}
            onRequestDeleteConcept={() => {}}
            onTogglePeekFile={() => {}}
            onClosePeekFile={() => {}}
            onTogglePeekStep={() => {}}
            onClosePeekStep={() => {}}
            onJumpToTraceStep={() => {}}
            onAskAboutConcept={() => {}}
          />
        );
      }

      render(<ConceptDetailHarness />);

      // Edit estimatedMinutes and save buffered draft
      const minutesInput = screen.getByLabelText('Estimated reading time in minutes');
      fireEvent.change(minutesInput, { target: { value: '9' } });
      expect(patches).toHaveLength(0);
      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
      expect(patches.some((p) => p.estimatedMinutes === 9)).toBe(true);

      // Toggle a prerequisite chip (use concept[1] whose prerequisite is concept[0], so let's test concept[1] removing prereq)
      cleanup();

      const secondPatches: Array<Partial<ConceptBreakdown>> = [];
      function SecondConceptHarness() {
        const [concept, setConcept] = useState<ConceptBreakdown>(SAMPLE_UNREAL_CL.concepts[1]);
        return (
          <ConceptDetailPanel
            doc={SAMPLE_UNREAL_CL}
            concept={concept}
            allConcepts={SAMPLE_UNREAL_CL.concepts}
            allFiles={SAMPLE_UNREAL_CL.files}
            allTraces={SAMPLE_UNREAL_CL.traces}
            isAuthorMode
            editing
            isUnderstood={false}
            canUpdate
            canDelete={false}
            relatedCodeFiles={SAMPLE_UNREAL_CL.files}
            peekFileId={null}
            peekFile={null}
            peekStepId={null}
            peekStep={null}
            onToggleEditing={() => {}}
            onPatchConcept={(patch) => {
              secondPatches.push(patch);
              setConcept((prev) => ({ ...prev, ...patch }));
            }}
            onRequestDeleteConcept={() => {}}
            onTogglePeekFile={() => {}}
            onClosePeekFile={() => {}}
            onTogglePeekStep={() => {}}
            onClosePeekStep={() => {}}
            onJumpToTraceStep={() => {}}
            onAskAboutConcept={() => {}}
          />
        );
      }

      render(<SecondConceptHarness />);
      const prereqGroup = screen.getByRole('group', { name: 'Concept prerequisites' });
      const prereqBtn = within(prereqGroup).getByRole('button', {
        name: /GAS Prediction Keys, Tag-Gated Windows & Server Authority/i,
      });
      expect(prereqBtn.getAttribute('aria-pressed')).toBe('true');

      // Deselect prerequisite, save, then re-select and save
      fireEvent.click(prereqBtn);
      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
      expect(secondPatches[secondPatches.length - 1].prerequisites).toBeUndefined();
      fireEvent.click(prereqBtn);
      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
      expect(secondPatches[secondPatches.length - 1].prerequisites).toEqual([
        'concept-gas-prediction',
      ]);
    });

    it('ConceptBlocksEditor edits code-example highlightLines and inline callouts', () => {
      const latestBlockRef: { current: LearningBlock | null } = { current: null };

      function BlocksEditorHarness() {
        const keyManager = useStableKeyManager();
        const [concept, setConcept] = useState<ConceptBreakdown>({
          id: 'c-edit',
          title: 'Editable Concept',
          category: 'Testing',
          difficulty: 'foundational',
          tldr: 'Tests code block authoring.',
          whyItMattersHere: 'Verifies highlightLines and callouts UI parity.',
          relatedFiles: ['ActionCharacterMovementComponent.cpp'],
          blocks: [
            {
              type: 'code-example',
              title: 'Editable Snippet',
              language: 'cpp',
              code: 'int a = 1;\nint b = 2;\nint c = a + b;',
            },
          ],
        });

        return (
          <ConceptBlocksEditor
            docId="doc-edit"
            files={SAMPLE_UNREAL_CL.files}
            concept={concept}
            newBlockKind="callout"
            previewBlockKeys={new Set()}
            segmentSectionOverrides={{}}
            keyManager={keyManager}
            onChangeNewBlockKind={() => {}}
            onAddBlock={() => {}}
            onUpdateBlock={(idx, nextBlock) => {
              latestBlockRef.current = nextBlock;
              setConcept((prev) => ({
                ...prev,
                blocks: prev.blocks.map((b, i) => (i === idx ? nextBlock : b)),
              }));
            }}
            onMoveBlock={() => {}}
            onDeleteBlock={() => {}}
            onToggleBlockPreview={() => {}}
            onSetSegmentSectionOpen={() => {}}
          />
        );
      }

      render(<BlocksEditorHarness />);

      // Edit highlightLines
      const highlightInput = screen.getByLabelText('Block 1 highlight lines');
      fireEvent.change(highlightInput, { target: { value: '1, 3' } });
      expect(latestBlockRef.current?.type).toBe('code-example');
      if (latestBlockRef.current?.type === 'code-example') {
        expect(latestBlockRef.current.highlightLines).toEqual([1, 3]);
      }

      // Add an inline callout and edit its line + text
      fireEvent.click(screen.getByRole('button', { name: /Add Callout/i }));
      const calloutLineInput = screen.getByLabelText('Block 1 callout 1 line');
      const calloutTextInput = screen.getByLabelText('Block 1 callout 1 text');
      fireEvent.change(calloutLineInput, { target: { value: '3' } });
      fireEvent.change(calloutTextInput, { target: { value: 'Computes summed burst speed.' } });

      expect(latestBlockRef.current?.type).toBe('code-example');
      if (latestBlockRef.current?.type === 'code-example') {
        expect(latestBlockRef.current.callouts).toEqual([
          { line: 3, text: 'Computes summed burst speed.', tone: 'info' },
        ]);
      }
    });

    it('TraceStepEditor edits checkPrompt and watch.scope', () => {
      const latestTraceRef: { current: DebugTrace | null } = { current: null };

      function TraceEditorHarness() {
        const [trace, setTrace] = useState<DebugTrace>(SAMPLE_UNREAL_CL.traces[0]);
        return (
          <TraceStepEditor
            doc={SAMPLE_UNREAL_CL}
            trace={trace}
            stepIndex={0}
            onUpdateTrace={(next) => {
              latestTraceRef.current = next;
              setTrace(next);
            }}
            onClose={() => {}}
          />
        );
      }

      render(<TraceEditorHarness />);

      // Enable checkPrompt on step 0 (which starts without one), switch to MCQ, and edit question
      const enableCheck = screen.getByLabelText('Enable comprehension check');
      fireEvent.click(enableCheck);
      const kindSelect = screen.getByLabelText('Comprehension check kind');
      fireEvent.change(kindSelect, { target: { value: 'mcq' } });
      const questionInput = screen.getByLabelText('Comprehension check question');
      fireEvent.change(questionInput, {
        target: { value: 'Why must SetNetworkMoveDataContainer run in the constructor?' },
      });

      expect(latestTraceRef.current?.steps[0].checkPrompt?.kind).toBe('mcq');
      expect(latestTraceRef.current?.steps[0].checkPrompt?.question).toBe(
        'Why must SetNetworkMoveDataContainer run in the constructor?'
      );

      // Edit watch.scope on Watch 1
      const scopeSelect = screen.getByLabelText('Watch 1 scope');
      fireEvent.change(scopeSelect, { target: { value: 'net' } });
      expect(latestTraceRef.current?.steps[0].watches[0].scope).toBe('net');
    });

    it('ConceptBlocksEditor and TraceStepEditor clear stale options and pinpoint fields when switching check modes', () => {
      // 1) ConceptBlocksEditor callout mode-switch cleanup
      const latestBlockRef: { current: LearningBlock | null } = { current: null };

      function CalloutModeHarness() {
        const keyManager = useStableKeyManager();
        const [concept, setConcept] = useState<ConceptBreakdown>({
          id: 'c-mode-clean',
          title: 'Mode Cleanup Concept',
          category: 'Testing',
          difficulty: 'foundational',
          tldr: 'Verifies mode-switch cleanup.',
          whyItMattersHere: 'Prevents stale options/pinpoint payloads.',
          relatedFiles: ['ActionCharacterMovementComponent.cpp'],
          blocks: [
            {
              type: 'callout',
              variant: 'check',
              checkKind: 'mcq',
              title: 'Mode Check',
              body: 'Pick one.',
              answer: 'Option A.',
              options: [
                { id: 'o1', label: 'A', isCorrect: true, explanation: 'Yes.' },
                { id: 'o2', label: 'B', isCorrect: false, explanation: 'No.' },
              ],
            },
          ],
        });

        return (
          <ConceptBlocksEditor
            docId="doc-mode-clean"
            files={SAMPLE_UNREAL_CL.files}
            concept={concept}
            newBlockKind="callout"
            previewBlockKeys={new Set()}
            segmentSectionOverrides={{}}
            keyManager={keyManager}
            onChangeNewBlockKind={() => {}}
            onAddBlock={() => {}}
            onUpdateBlock={(idx, nextBlock) => {
              latestBlockRef.current = nextBlock;
              setConcept((prev) => ({
                ...prev,
                blocks: prev.blocks.map((b, i) => (i === idx ? nextBlock : b)),
              }));
            }}
            onMoveBlock={() => {}}
            onDeleteBlock={() => {}}
            onToggleBlockPreview={() => {}}
            onSetSegmentSectionOpen={() => {}}
          />
        );
      }

      const conceptView = render(<CalloutModeHarness />);
      const checkKindSelect = screen.getByLabelText('Block 1 check kind');

      // mcq -> free-text clears options
      fireEvent.change(checkKindSelect, { target: { value: 'free-text' } });
      expect(latestBlockRef.current?.type).toBe('callout');
      if (latestBlockRef.current?.type === 'callout') {
        expect(latestBlockRef.current.checkKind).toBe('free-text');
        expect(latestBlockRef.current.options).toBeUndefined();
      }

      // free-text -> code-pinpoint populates pinpoint and keeps options undefined
      fireEvent.change(checkKindSelect, { target: { value: 'code-pinpoint' } });
      if (latestBlockRef.current?.type === 'callout') {
        expect(latestBlockRef.current.checkKind).toBe('code-pinpoint');
        expect(latestBlockRef.current.pinpoint).toBeDefined();
        expect(latestBlockRef.current.options).toBeUndefined();
      }

      // code-pinpoint -> free-text clears pinpoint
      fireEvent.change(checkKindSelect, { target: { value: 'free-text' } });
      if (latestBlockRef.current?.type === 'callout') {
        expect(latestBlockRef.current.checkKind).toBe('free-text');
        expect(latestBlockRef.current.pinpoint).toBeUndefined();
      }
      conceptView.unmount();

      // 2) TraceStepEditor checkPrompt mode-switch cleanup (starting on step-hp-6 which has MCQ options)
      const latestTraceRef: { current: DebugTrace | null } = { current: null };

      function TraceModeHarness() {
        const [trace, setTrace] = useState<DebugTrace>(SAMPLE_UNREAL_CL.traces[0]);
        return (
          <TraceStepEditor
            doc={SAMPLE_UNREAL_CL}
            trace={trace}
            stepIndex={5}
            onUpdateTrace={(next) => {
              latestTraceRef.current = next;
              setTrace(next);
            }}
            onClose={() => {}}
          />
        );
      }

      render(<TraceModeHarness />);
      const traceKindSelect = screen.getByLabelText('Comprehension check kind');

      // mcq -> free-text clears options
      fireEvent.change(traceKindSelect, { target: { value: 'free-text' } });
      expect(latestTraceRef.current?.steps[5].checkPrompt?.kind).toBe('free-text');
      expect(latestTraceRef.current?.steps[5].checkPrompt?.options).toBeUndefined();

      // free-text -> code-pinpoint sets pinpoint
      fireEvent.change(traceKindSelect, { target: { value: 'code-pinpoint' } });
      expect(latestTraceRef.current?.steps[5].checkPrompt?.kind).toBe('code-pinpoint');
      expect(latestTraceRef.current?.steps[5].checkPrompt?.pinpoint).toBeDefined();
      expect(latestTraceRef.current?.steps[5].checkPrompt?.options).toBeUndefined();

      // code-pinpoint -> mcq clears pinpoint
      fireEvent.change(traceKindSelect, { target: { value: 'mcq' } });
      expect(latestTraceRef.current?.steps[5].checkPrompt?.kind).toBe('mcq');
      expect(latestTraceRef.current?.steps[5].checkPrompt?.pinpoint).toBeUndefined();
    });
  });

  describe('Presentation Mode Predict, Live checkPrompt, Story Rail Omitted Steps & WCAG 2.2 Polish', () => {
    it('supports Predict toggle masking, live checkPrompt MCQ in TraceStepInspector, and one-click Include all omitted trace steps in Story Rail', () => {
      let latestSlides = SAMPLE_UNREAL_CL.presentation ?? [];
      const omitted = computeOmittedTraceSteps(SAMPLE_UNREAL_CL, latestSlides);
      expect(omitted.length).toBeGreaterThan(0);

      function PresentationHarness() {
        const [doc, setDoc] = useState(SAMPLE_UNREAL_CL);
        return (
          <ClarityTooltipProvider>
            <PresentationMode
              open={true}
              doc={doc}
              isAuthorMode={true}
              onClose={() => {}}
              onUpdateSlides={(nextSlides) => {
                latestSlides = nextSlides;
                setDoc((prev) => ({ ...prev, presentation: nextSlides }));
              }}
              onCaptureQuestion={() => {}}
            />
          </ClarityTooltipProvider>
        );
      }

      render(<PresentationHarness />);

      // Open Slides panel and verify omitted trace steps banner + one-click Include all
      const railBtn = screen.getByRole('button', { name: /^Slides$/i });
      fireEvent.click(railBtn);

      const includeAllBtn = screen.getByRole('button', {
        name: new RegExp(`Include all ${omitted.length}`, 'i'),
      });
      fireEvent.click(includeAllBtn);

      const remainingAfterInclude = computeOmittedTraceSteps(SAMPLE_UNREAL_CL, latestSlides);
      expect(remainingAfterInclude).toHaveLength(0);

      // Navigate to the slide for step-hp-6 (which has an MCQ checkPrompt)
      const step6SlideBtn = screen.getByRole('button', {
        name: /Jump to slide \d+: Incoming Server Melee Hit Enters Rewind Lookup/i,
      });
      fireEvent.click(step6SlideBtn);

      // Open Stage Tools popover and toggle Predict Mode on the code slide
      fireEvent.click(screen.getByRole('button', { name: 'Stage Tools' }));
      const stageTools = screen.getByRole('region', { name: 'Stage Tools' });
      const predictBtn = within(stageTools).getByRole('button', { name: /Predict Mode/i });
      fireEvent.click(predictBtn);
      expect(predictBtn.getAttribute('aria-pressed')).toBe('true');

      // Masked state hides changed watch values behind Reveal Step State
      expect(screen.getByRole('button', { name: /Reveal Step State/i })).toBeTruthy();

      // Live MCQ checkPrompt renders directly in TraceStepInspector
      const correctOption = screen.getByRole('button', {
        name: /10\.25s \(0\.60s ping clamped to 0\.15s/i,
      });
      fireEvent.click(correctOption);
      fireEvent.click(screen.getByRole('button', { name: /Check Answer/i }));

      // Checking reveals diagnostic feedback and records recall entry
      expect(screen.getByText(/FMath::Clamp\(0\.60f, 0\.f, 0\.15f\)/i)).toBeTruthy();
      const recallKey = buildTraceStepRecallKey('trace-happy-path', 'step-hp-6');
      expect(loadDocRecallMap(SAMPLE_UNREAL_CL.id)[recallKey]?.selfGrade).toBe('got-it');
    });

    it('supports interactive Code-Pinpoint on step-hp-7 in PresentationMode with directional hints and recallStore persistence', () => {
      clearDocRecallMap(SAMPLE_UNREAL_CL.id);

      const { container } = render(
        <ClarityTooltipProvider>
          <PresentationMode
            open={true}
            doc={SAMPLE_UNREAL_CL}
            isAuthorMode={false}
            onClose={() => {}}
            onUpdateSlides={() => {}}
            onCaptureQuestion={() => {}}
          />
        </ClarityTooltipProvider>
      );

      // Open Slides panel and jump to the step-hp-7 slide
      fireEvent.click(screen.getByRole('button', { name: /^Slides$/i }));
      fireEvent.click(
        screen.getByRole('button', {
          name: /Jump to slide \d+: Live Trace: Clamped Rewind & Frontal Cone Check/i,
        })
      );

      // Arm Pinpoint in Code
      fireEvent.click(screen.getByRole('button', { name: /Pinpoint in Code/i }));

      // Click wrong line 71 -> directional hint ("look ~2 lines lower")
      fireEvent.click(screen.getByRole('button', { name: /Line 71, select for pinpoint check/i }));
      expect(screen.getAllByText(/look ~2 lines lower/i).length).toBeGreaterThan(0);

      // Click target line 73 -> green Pinpointed L73 + recallStore persisted 'got-it'
      fireEvent.click(screen.getByRole('button', { name: /Line 73, select for pinpoint check/i }));
      expect(screen.getAllByText(/Pinpointed L73/i).length).toBeGreaterThan(0);
      expect(container.querySelector('[data-pinpoint-status="correct"]')).not.toBeNull();

      const step7Key = buildTraceStepRecallKey('trace-happy-path', 'step-hp-7');
      expect(loadDocRecallMap(SAMPLE_UNREAL_CL.id)[step7Key]).toMatchObject({
        selfGrade: 'got-it',
        selectedLine: 73,
      });
    });

    it('switches to target file on cross-file pinpoint in TraceStepSlide, cancels cleanly back to step.fileId, and shows polite notice when pinpoint.fileId is missing', () => {
      clearDocRecallMap(SAMPLE_UNREAL_CL.id);

      const trace = SAMPLE_UNREAL_CL.traces[0];
      const baseStep = trace.steps.find((s) => s.id === 'step-hp-7')!;
      const cppFile = SAMPLE_UNREAL_CL.files.find((f) => f.id === 'file-parry-ability-cpp')!;
      const crossFileStep = {
        ...baseStep,
        checkPrompt: {
          kind: 'code-pinpoint' as const,
          question: 'Pinpoint where PredictionKeyId is declared in the header.',
          expectedAnswer: 'Line 14 declares int16 PredictionKeyId = 0;.',
          pinpoint: {
            fileId: 'file-parry-ability-h',
            targetLines: [14],
            tolerance: 0,
          },
        },
      };

      const { container, unmount } = render(
        <ClarityTooltipProvider>
          <TraceStepSlide
            doc={SAMPLE_UNREAL_CL}
            trace={trace}
            step={crossFileStep}
            file={cppFile}
            spotlightEnabled={true}
            laserLine={null}
            onToggleLaserLine={vi.fn()}
            onClearLaser={vi.fn()}
            onJumpToRef={vi.fn()}
            onPeekBranch={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      // Initially shows step.fileId (.cpp), not header-only lines
      expect(container.querySelector('[data-pinpoint-target-file]')).toBeNull();
      expect(container.textContent).toContain('ParryGameplayAbility.cpp');
      expect(container.textContent).not.toContain('FVector_NetQuantizeNormal');

      // Arm pinpoint -> switches code stage to file-parry-ability-h and renders target file badge
      fireEvent.click(screen.getByRole('button', { name: /Pinpoint in Code/i }));
      const targetBadge = container.querySelector('[data-pinpoint-target-file="file-parry-ability-h"]');
      expect(targetBadge).not.toBeNull();
      expect(targetBadge?.textContent).toContain('ParryGameplayAbility.h');
      expect(container.textContent).toContain('FVector_NetQuantizeNormal');

      // Pick target line 14 in the target header file -> confirms correct hit and persists recall
      fireEvent.click(screen.getByRole('button', { name: /Line 14, select for pinpoint check/i }));
      expect(container.querySelector('[data-pinpoint-status="correct"]')).not.toBeNull();
      expect(screen.getAllByText(/Pinpointed L14/i).length).toBeGreaterThan(0);

      const recallKey = buildTraceStepRecallKey(trace.id, crossFileStep.id);
      expect(loadDocRecallMap(SAMPLE_UNREAL_CL.id)[recallKey]).toMatchObject({
        selfGrade: 'got-it',
        selectedLine: 14,
      });

      // Cancel / Done restores original step.fileId (.cpp)
      fireEvent.click(screen.getByRole('button', { name: /Cancel pinpoint challenge/i }));
      expect(container.querySelector('[data-pinpoint-target-file]')).toBeNull();
      expect(container.textContent).toContain('ParryGameplayAbility.cpp');
      expect(container.textContent).not.toContain('FVector_NetQuantizeNormal');
      unmount();

      // Missing pinpoint.fileId shows polite dismissible role="status" notice without arming on step.fileId
      const missingFileStep = {
        ...baseStep,
        checkPrompt: {
          kind: 'code-pinpoint' as const,
          question: 'Locate the missing file line.',
          expectedAnswer: 'Line 5.',
          pinpoint: {
            fileId: 'file-not-in-changelist',
            targetLines: [5],
            tolerance: 0,
          },
        },
      };

      const missingView = render(
        <ClarityTooltipProvider>
          <TraceStepSlide
            doc={SAMPLE_UNREAL_CL}
            trace={trace}
            step={missingFileStep}
            file={cppFile}
            spotlightEnabled={true}
            laserLine={null}
            onToggleLaserLine={vi.fn()}
            onClearLaser={vi.fn()}
            onJumpToRef={vi.fn()}
            onPeekBranch={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      fireEvent.click(screen.getByRole('button', { name: /Pinpoint in Code/i }));
      const notice = screen.getByRole('status');
      expect(notice.textContent).toContain(
        'Target file for pinpoint check is not present in this changelist.'
      );
      expect(missingView.container.querySelector('[data-pinpoint-banner="true"]')).toBeNull();

      // Dismissing the notice removes it cleanly
      fireEvent.click(screen.getByRole('button', { name: /Dismiss missing pinpoint file notice/i }));
      expect(
        screen.queryByText(/Target file for pinpoint check is not present in this changelist/i)
      ).toBeNull();
    });

    it('renders ClarityTooltip popup on focus/hover, stacks ConfirmDialog at z-[75], and provides visible focus-within ring on CommandPalette search', async () => {
      const tooltipView = render(
        <ClarityTooltipProvider delay={0}>
          <ClarityTooltip label="Toggle Predict Mode" shortcut="V">
            <button type="button">Predict Trigger</button>
          </ClarityTooltip>
        </ClarityTooltipProvider>
      );

      // Focusing the ClarityTooltip trigger opens the popup with label & shortcut in DOM
      const tooltipTrigger = screen.getByRole('button', { name: 'Predict Trigger' });
      fireEvent.focus(tooltipTrigger);
      await waitFor(() => {
        expect(screen.getByText('Toggle Predict Mode')).toBeTruthy();
        expect(screen.getByText('V')).toBeTruthy();
      });
      tooltipView.unmount();

      const dialogView = render(
        <ConfirmDialog
          open={true}
          title="Delete slide?"
          description="Removes slide from deck."
          confirmLabel="Delete"
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      );

      // ConfirmDialog renders above PresentationMode (z-[75]) with >=24px close target
      const alertDialog = screen.getByRole('alertdialog');
      expect(alertDialog.className).toContain('z-[75]');
      dialogView.unmount();

      render(
        <CommandPalette
          open={true}
          doc={SAMPLE_UNREAL_CL}
          onClose={() => {}}
          onOpenTab={() => {}}
          onJumpToConcept={() => {}}
          onJumpToFile={() => {}}
          onJumpToTraceStep={() => {}}
          onJumpToQa={() => {}}
          onOpenPresentation={() => {}}
          onOpenAi={() => {}}
        />
      );

      // CommandPalette search input container carries visible focus-within ring
      const searchInput = screen.getByPlaceholderText(/Search files \(file:42\)/i);
      expect(searchInput.parentElement?.className).toContain('focus-within:ring-2');
    });

    it('StandaloneRoot passive mount honors data-default-theme without writing to localStorage until explicit user toggle', async () => {
      window.localStorage.clear();
      document.documentElement.dataset.defaultTheme = 'light';
      document.documentElement.dataset.theme = 'light';
      (window as unknown as Record<string, unknown>).__CLARITY_BUNDLE__ = SAMPLE_UNREAL_CL;
      const themeEvents: string[] = [];
      const onThemeEvent = (e: Event) => {
        themeEvents.push(String((e as CustomEvent).detail));
      };
      window.addEventListener('code-clarity:theme', onThemeEvent);

      try {
        render(<StandaloneRoot />);

        // Passive mount must apply light theme ONCE WITHOUT poisoning localStorage
        expect(document.documentElement.dataset.theme).toBe('light');
        expect(window.localStorage.getItem(STANDALONE_THEME_STORAGE_KEY)).toBeNull();
        expect(themeEvents).toEqual(['light']);

        // Explicit user toggle via unified Display Preferences menu switches to dark, persists, and dispatches ONCE
        themeEvents.length = 0;
        const prefsTrigger = screen.getByRole('button', {
          name: /Display and reading preferences/i,
        });
        fireEvent.click(prefsTrigger);
        const darkThemeItem = await screen.findByRole('menuitemradio', { name: /Dark Theme/i });
        fireEvent.click(darkThemeItem);
        expect(document.documentElement.dataset.theme).toBe('dark');
        expect(window.localStorage.getItem(STANDALONE_THEME_STORAGE_KEY)).toBe('dark');
        expect(themeEvents).toEqual(['dark']);
      } finally {
        window.removeEventListener('code-clarity:theme', onThemeEvent);
        delete document.documentElement.dataset.defaultTheme;
        delete (window as unknown as Record<string, unknown>).__CLARITY_BUNDLE__;
      }
    });

    it('InspectorPane renders External Pinpoint card with self-grade controls on a step without checkPrompt, and DebuggerView notices missing target files', () => {
      clearDocRecallMap(SAMPLE_UNREAL_CL.id);

      const externalReq = {
        id: 'ext-pinpoint-1',
        recallKey: 'callout:ext-1',
        prompt: 'Pinpoint the line declaring ServerEndTime.',
        fileId: 'file-parry-ability-h',
        targetLines: [12],
        tolerance: 0,
        explanation: 'Line 12 declares the window closing timestamp.',
        label: 'External Callout Pinpoint',
      };

      const view = render(
        <ClarityTooltipProvider>
          <DebuggerView
            doc={SAMPLE_UNREAL_CL}
            activeTraceId="trace-happy-path"
            activeStepIndex={0}
            externalPinpoint={externalReq}
            onClearExternalPinpoint={vi.fn()}
            onSelectTrace={vi.fn()}
            onSelectStep={vi.fn()}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      // Step 0 has no checkPrompt, yet InspectorPane renders the dedicated External Pinpoint Card
      const extCard = view.container.querySelector('[data-external-pinpoint-card="true"]') as HTMLElement | null;
      expect(extCard).not.toBeNull();
      expect(extCard?.textContent).toContain('External Callout Pinpoint');

      // Reveal Answer inside the external pinpoint card, then exercise Got it & Review again self-grading
      fireEvent.click(within(extCard!).getByRole('button', { name: /Reveal Answer/i }));
      expect(loadDocRecallMap(SAMPLE_UNREAL_CL.id)[externalReq.recallKey]?.selfGrade).toBe('review');

      fireEvent.click(within(extCard!).getByRole('button', { name: /Got it/i }));
      expect(loadDocRecallMap(SAMPLE_UNREAL_CL.id)[externalReq.recallKey]?.selfGrade).toBe('got-it');

      fireEvent.click(within(extCard!).getByRole('button', { name: /Review again/i }));
      expect(loadDocRecallMap(SAMPLE_UNREAL_CL.id)[externalReq.recallKey]?.selfGrade).toBe('review');
      view.unmount();

      // Missing fileId emits a polite status notice instead of silent fallback
      const missingReq = {
        ...externalReq,
        id: 'ext-pinpoint-missing',
        fileId: 'file-does-not-exist',
      };
      render(
        <ClarityTooltipProvider>
          <DebuggerView
            doc={SAMPLE_UNREAL_CL}
            activeTraceId="trace-happy-path"
            activeStepIndex={0}
            externalPinpoint={missingReq}
            onClearExternalPinpoint={vi.fn()}
            onSelectTrace={vi.fn()}
            onSelectStep={vi.fn()}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );
      expect(
        screen.getByText(/Target file for pinpoint check is not present in this changelist/i)
      ).toBeTruthy();
    });

    it('OverviewView Glossary rejects case-insensitive duplicates and clamps out-of-bounds anchor lines; ConceptBlocksEditor strips check fields when leaving variant="check"', () => {
      const updatedDocs: typeof SAMPLE_UNREAL_CL[] = [];
      const overview = render(
        <ClarityTooltipProvider>
          <OverviewView
            doc={SAMPLE_UNREAL_CL}
            isAuthorMode={true}
            reviewSession={{
              checkedFileIds: [],
              checkedConceptIds: [],
              reviewerNotes: '',
              verdict: 'comment',
              exportFormat: 'github',
            }}
            onStartTrace={vi.fn()}
            onJumpToTraceStep={vi.fn()}
            onJumpToFile={vi.fn()}
            onOpenConcepts={vi.fn()}
            onOpenFlowGraph={vi.fn()}
            onOpenAudit={vi.fn()}
            onOpenPresentation={vi.fn()}
            onOpenQa={vi.fn()}
            onOpenAi={vi.fn()}
            onUpdateDocMeta={vi.fn()}
            onUpdateDoc={(updater) => {
              updatedDocs.push(updater(SAMPLE_UNREAL_CL));
            }}
          />
        </ClarityTooltipProvider>
      );

      // Expand glossary and click Add Term
      const glossaryToggle = screen.getByRole('button', { name: /Domain Glossary/i });
      fireEvent.click(glossaryToggle);
      fireEvent.click(screen.getByRole('button', { name: /Add term/i }));

      // Attempt duplicate term (case-insensitive "fpredictionkey") -> blocked with role="alert"
      const termInput = screen.getByLabelText('Glossary term');
      fireEvent.change(termInput, { target: { value: 'fpredictionkey' } });
      fireEvent.change(screen.getByLabelText('Glossary definition'), {
        target: { value: 'Duplicate term test.' },
      });
      fireEvent.submit(termInput.closest('form')!);
      expect(screen.getByRole('alert').textContent).toMatch(/already exists/i);
      expect(updatedDocs).toHaveLength(0);

      // Valid unique term with out-of-bounds anchor line 9999 -> clamped to file bounds
      fireEvent.change(termInput, {
        target: { value: 'CustomParryTag' },
      });
      fireEvent.change(screen.getByLabelText('Glossary anchor file'), {
        target: { value: 'file-parry-ability-h' },
      });
      fireEvent.change(screen.getByLabelText('Glossary anchor start line'), { target: { value: '9999' } });
      fireEvent.change(screen.getByLabelText('Glossary anchor end line'), { target: { value: '10050' } });
      fireEvent.submit(termInput.closest('form')!);

      expect(updatedDocs).toHaveLength(1);
      const savedTerm = updatedDocs[0].glossary?.find((g) => g.term === 'CustomParryTag');
      const maxHeaderLine = Math.max(
        ...(SAMPLE_UNREAL_CL.files.find((f) => f.id === 'file-parry-ability-h')?.lines.map((l) => l.lineNumber) ?? [1])
      );
      expect(savedTerm?.anchor?.startLine).toBe(maxHeaderLine);
      expect(savedTerm?.anchor?.endLine).toBe(maxHeaderLine);
      overview.unmount();

      // ConceptBlocksEditor: switching callout variant from 'check' -> 'tip' strips checkKind/options/pinpoint/hint/answer
      const latestBlockRef: { current: LearningBlock | null } = { current: null };
      function VariantStripHarness() {
        const keyManager = useStableKeyManager();
        const [concept, setConcept] = useState<ConceptBreakdown>({
          ...SAMPLE_UNREAL_CL.concepts[1],
          blocks: [
            {
              type: 'callout',
              variant: 'check',
              checkKind: 'mcq',
              title: 'Bit check',
              body: 'Check body',
              answer: 'Check answer',
              hint: 'Check hint',
              options: [
                { id: 'a', label: 'A', isCorrect: true },
                { id: 'b', label: 'B', isCorrect: false },
              ],
            },
          ],
        });
        return (
          <ClarityTooltipProvider>
            <ConceptBlocksEditor
              docId="doc-strip"
              files={SAMPLE_UNREAL_CL.files}
              concept={concept}
              newBlockKind="callout"
              previewBlockKeys={new Set()}
              segmentSectionOverrides={{}}
              keyManager={keyManager}
              onChangeNewBlockKind={() => {}}
              onAddBlock={() => {}}
              onUpdateBlock={(idx, nextBlock) => {
                latestBlockRef.current = nextBlock;
                setConcept((prev) => ({
                  ...prev,
                  blocks: prev.blocks.map((b, i) => (i === idx ? nextBlock : b)),
                }));
              }}
              onMoveBlock={() => {}}
              onDeleteBlock={() => {}}
              onToggleBlockPreview={() => {}}
              onSetSegmentSectionOpen={() => {}}
            />
          </ClarityTooltipProvider>
        );
      }

      render(<VariantStripHarness />);
      fireEvent.change(screen.getByLabelText('Block 1 callout variant'), {
        target: { value: 'tip' },
      });
      expect(latestBlockRef.current?.type).toBe('callout');
      if (latestBlockRef.current?.type === 'callout') {
        expect(latestBlockRef.current.variant).toBe('tip');
        expect(latestBlockRef.current.checkKind).toBeUndefined();
        expect(latestBlockRef.current.options).toBeUndefined();
        expect(latestBlockRef.current.pinpoint).toBeUndefined();
        expect(latestBlockRef.current.hint).toBeUndefined();
        expect(latestBlockRef.current.answer).toBeUndefined();
      }
    });

    it('RevisionMultiplesMatrix hides hotspots filter on 1-delta matrix and labels unexecuted suites as Awaiting checks', () => {
      const singleDeltaRevision = {
        id: 'rev-2',
        roundLabel: 'Round 2 (Awaiting CI)',
        createdAt: '2026-12-20T10:00:00Z',
        summary: 'Waiting for CI verification.',
        resolvedQaIds: [],
        fileDeltas: [
          {
            filePath: 'Source/ActionRPG/ActionCharacterMovementComponent.cpp',
            status: 'modified' as const,
            additions: 4,
            deletions: 1,
          },
        ],
        baselineMetrics: {
          filesChanged: 2,
          additions: 40,
          deletions: 5,
          totalQa: 2,
          openQa: 1,
          answeredQa: 1,
          highRiskOpen: 1,
          flaggedAssumptions: 1,
          unverifiedAssumptions: 1,
          verifiedAssumptions: 0,
          verificationPass: 0,
          verificationFail: 0,
          verificationPending: 2,
        },
        metrics: {
          filesChanged: 2,
          additions: 44,
          deletions: 6,
          totalQa: 2,
          openQa: 1,
          answeredQa: 1,
          highRiskOpen: 1,
          flaggedAssumptions: 1,
          unverifiedAssumptions: 1,
          verifiedAssumptions: 0,
          verificationPass: 0,
          verificationFail: 0,
          verificationPending: 2,
        },
      };

      render(
        <ClarityTooltipProvider>
          <RevisionMultiplesMatrix
            doc={{ ...SAMPLE_UNREAL_CL, revisions: [singleDeltaRevision] }}
            revisions={[singleDeltaRevision]}
            fileIndex={makeFileIndex(SAMPLE_UNREAL_CL.files)}
            onJumpToFile={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      expect(screen.queryByRole('button', { name: /Multi-round hotspots/i })).toBeNull();
      expect(screen.getByText('Awaiting checks')).toBeTruthy();
      expect(
        screen.getByText(/Showing file deltas introduced in R2 relative to the R1 Baseline snapshot/i)
      ).toBeTruthy();
    });
  });
});
