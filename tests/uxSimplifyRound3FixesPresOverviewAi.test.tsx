// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AISettings, ClarityDocument, ConceptBreakdown, PresentationSlide } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import {
  buildRecallKey,
  enumerateDocRecallItems,
  loadDocRecallMap,
  saveDocRecallEntry,
} from '@/lib/recallStore';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { PresentationMode } from '@/components/PresentationMode';
import { ChangeMapSlide, ConceptSlide, OverviewSlide } from '@/components/presentation/DeckSlideViews';
import {
  DecisionsSlide,
  QaSlide,
  VerificationSlide,
} from '@/components/presentation/ReadinessAndQaSlides';
import { OverviewView } from '@/components/OverviewView';
import { ShareExportMenu } from '@/components/shell/ShareExportMenu';
import { AIAgentDrawer, type BridgeTools } from '@/components/AIAgentDrawer';
import { AIQuickActions } from '@/components/ai/AIQuickActions';
import { StandaloneRoot } from '@/standaloneMain';

const OFFLINE_TOOLS: BridgeTools = {
  git: false,
  p4: false,
  gh: false,
  claude: false,
  codex: false,
  gemini: false,
};

const ONLINE_TOOLS: BridgeTools = {
  git: true,
  p4: false,
  gh: true,
  claude: true,
  codex: false,
  gemini: true,
};

function makeMinimalStandaloneDoc(id = 'round3-minimal-standalone'): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id,
    title: 'Clamp Retry Delay',
    summary: 'Caps exponential backoff so stalled sockets recover cleanly.',
    createdAt: '2026-04-01T10:00:00.000Z',
    updatedAt: '2026-04-01T10:00:00.000Z',
    author: 'alex',
    vcs: {
      type: 'git',
      changelistId: 'PR #912',
      branchOrStream: 'main',
      stats: { filesChanged: 1, additions: 3, deletions: 1 },
    },
    changeMap: {
      summary: 'Isolated to retry helper.',
      blastRadius: 'low',
      subsystems: ['Networking'],
      boundaries: [],
    },
    files: [
      {
        id: 'file-retry',
        path: 'src/net/retry.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 3,
        deletions: 1,
        lines: [
          { lineNumber: 1, text: 'export function nextDelayMs(attempt: number) {', change: 'context' },
          { lineNumber: 2, text: '  return Math.min(30_000, 250 * 2 ** attempt);', change: 'added' },
          { lineNumber: 3, text: '}', change: 'context' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
  };
}

function makeSettings(overrides: Partial<AISettings> = {}): AISettings {
  return {
    provider: 'demo',
    apiKey: '',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    useLocalBridge: true,
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__;
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = '';
});

describe('Round 3 Fix Packet R3-B — Presentation, Overview, ShareExportMenu & AI Drawer', () => {
  it('1. Pinning a line in PresentationMode renders strictly ONE clear-pin pill (in TraceStepSlide header, zero duplicate in PresenterFooter) and clears cleanly', () => {
    const primaryTrace = SAMPLE_UNREAL_CL.traces[0];
    const firstStep = primaryTrace.steps[0];
    const targetFile =
      SAMPLE_UNREAL_CL.files.find((f) => f.id === firstStep.fileId) ?? SAMPLE_UNREAL_CL.files[0];
    const clickableLine =
      targetFile.lines.find((l) => l.change !== 'removed')?.lineNumber ?? firstStep.startLine;

    const slides: PresentationSlide[] = [
      {
        id: 'slide-trace-only',
        kind: 'trace-step',
        title: firstStep.title,
        subtitle: `${primaryTrace.title} · ${firstStep.phase}`,
        traceId: primaryTrace.id,
        refId: firstStep.id,
        enabled: true,
      },
    ];

    const doc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      presentation: slides,
    };

    render(
      <ClarityTooltipProvider>
        <PresentationMode
          open={true}
          doc={doc}
          isAuthorMode={false}
          onClose={vi.fn()}
          onUpdateSlides={vi.fn()}
          onCaptureQuestion={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const dialog = screen.getByRole('dialog', { name: 'Guided Presentation Mode' });
    const footer = within(dialog).getByRole('contentinfo');

    // Click a code line to pin it
    const lineBtn = within(dialog).getByRole('button', {
      name: new RegExp(`^Line ${clickableLine}, click to pin line$`, 'i'),
    });
    fireEvent.click(lineBtn);

    // Strictly ONE clear-pin button across the whole presentation stage (inside TraceStepSlide header)
    const pinnedButtons = within(dialog).getAllByRole('button', {
      name: new RegExp(`Pinned L${clickableLine}`, 'i'),
    });
    expect(pinnedButtons).toHaveLength(1);
    expect(pinnedButtons[0].textContent).toContain(`Pinned L${clickableLine} ×`);

    // PresenterFooter renders ZERO pinned-line badge/button
    expect(within(footer).queryByRole('button', { name: /Pinned L/i })).toBeNull();
    expect(footer.textContent).not.toMatch(/Pinned L\d+/i);

    // Clicking the single clear-pin pill removes the pin cleanly
    fireEvent.click(pinnedButtons[0]);
    expect(
      within(dialog).queryByRole('button', { name: new RegExp(`Pinned L${clickableLine}`, 'i') })
    ).toBeNull();
  });

  it('2. OverviewSlide & ChangeMapSlide unify "Impact" wording, and Decisions/Verification/Q&A slides show role-aware empty states and human-readable status badges', () => {
    const emptyDoc: ClarityDocument = {
      ...makeMinimalStandaloneDoc('round3-empty-slides'),
      changeMap: {
        summary: 'Touches networking and retry timers.',
        blastRadius: 'high',
        subsystems: ['Networking'],
        boundaries: [],
      },
      decisions: [],
      verification: undefined,
      qa: [],
    };

    // OverviewSlide & ChangeMapSlide use "High Impact" (never "Blast Radius")
    const { unmount: unmountOverview } = render(<OverviewSlide doc={emptyDoc} />);
    expect(screen.getByText('High Impact')).toBeTruthy();
    expect(screen.queryByText(/Blast Radius/i)).toBeNull();
    unmountOverview();

    const { unmount: unmountChangeMap } = render(<ChangeMapSlide doc={emptyDoc} />);
    expect(screen.getByText('High Impact')).toBeTruthy();
    expect(screen.queryByText(/Blast Radius/i)).toBeNull();
    unmountChangeMap();

    // DecisionsSlide: non-authoring copy by default / Reviewer mode, authoring CTA in Author mode
    const { rerender: rerenderDec, unmount: unmountDec } = render(
      <DecisionsSlide doc={emptyDoc} isAuthorMode={false} />
    );
    expect(screen.getByText('No design decisions were included in this briefing.')).toBeTruthy();
    expect(screen.queryByText(/Audit & Review/i)).toBeNull();

    rerenderDec(<DecisionsSlide doc={emptyDoc} isAuthorMode={true} />);
    expect(
      screen.getByText(
        'Add design decisions in the Audit & Review view to present trade-offs and rejected alternatives.'
      )
    ).toBeTruthy();
    unmountDec();

    // VerificationSlide: non-authoring copy when empty (undefined OR 0 cases) in Reviewer mode, authoring CTA in Author mode
    const { rerender: rerenderVer, unmount: unmountVer } = render(
      <VerificationSlide doc={emptyDoc} isAuthorMode={false} />
    );
    expect(screen.getByText('No verification checks were included in this briefing.')).toBeTruthy();
    expect(screen.queryByText(/Audit & Review/i)).toBeNull();

    rerenderVer(
      <VerificationSlide
        doc={{ ...emptyDoc, verification: { summary: 'No cases yet', cases: [] } }}
        isAuthorMode={false}
      />
    );
    expect(screen.getByText('No verification checks were included in this briefing.')).toBeTruthy();

    rerenderVer(<VerificationSlide doc={emptyDoc} isAuthorMode={true} />);
    expect(
      screen.getByText('Add test runs, benchmarks, or manual verification proof in Audit & Review.')
    ).toBeTruthy();

    // VerificationSlide populated: human-readable Passed / Failed / Pending badges (never raw pass / fail / pending)
    const populatedVerifDoc: ClarityDocument = {
      ...emptyDoc,
      verification: {
        summary: 'Mixed verification evidence.',
        cases: [
          {
            id: 'v-pass',
            name: 'Retry Unit Suite',
            kind: 'automated',
            status: 'pass',
            result: 'All assertions succeeded.',
          },
          {
            id: 'v-fail',
            name: 'Timeout Edge Test',
            kind: 'manual',
            status: 'fail',
            result: 'Observed 1 timeout.',
          },
          {
            id: 'v-pending',
            name: 'Soak Load Benchmark',
            kind: 'benchmark',
            status: 'pending',
            result: 'Awaiting nightly runner.',
          },
        ],
      },
    };
    rerenderVer(<VerificationSlide doc={populatedVerifDoc} isAuthorMode={false} />);
    expect(screen.getByText('Passed')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getByText('Pending')).toBeTruthy();
    expect(screen.queryByText(/^pass$/i)).toBeNull();
    expect(screen.queryByText(/^fail$/i)).toBeNull();
    expect(screen.queryByText(/^pending$/)).toBeNull();
    unmountVer();

    // QaSlide: human-readable Open / Answered badges (never raw unanswered / lowercase answered)
    const qaDoc: ClarityDocument = {
      ...emptyDoc,
      qa: [
        {
          id: 'qa-open',
          question: 'Should max delay be configurable?',
          askedBy: 'Sam',
          role: 'reviewer',
          status: 'unanswered',
          tags: [],
        },
        {
          id: 'qa-answered',
          question: 'Does jitter apply after clamping?',
          answer: 'Yes, jitter is bounded inside the 30s ceiling.',
          askedBy: 'Morgan',
          role: 'reviewer',
          status: 'answered',
          tags: [],
        },
      ],
    };
    const { unmount: unmountQa } = render(<QaSlide doc={qaDoc} onCaptureClick={vi.fn()} />);
    expect(screen.getByText('Open')).toBeTruthy();
    expect(screen.getByText('Answered')).toBeTruthy();
    expect(screen.queryByText(/^unanswered$/i)).toBeNull();
    expect(screen.queryByText(/^answered$/)).toBeNull();
    unmountQa();

    // PresentationMode forwards isAuthorMode={false} down to DecisionsSlide and VerificationSlide
    const slidesDoc: ClarityDocument = {
      ...emptyDoc,
      presentation: [
        { id: 's-dec', kind: 'decisions', title: 'Decisions', enabled: true },
        { id: 's-ver', kind: 'verification', title: 'Verification', enabled: true },
      ],
    };
    render(
      <ClarityTooltipProvider>
        <PresentationMode
          open={true}
          doc={slidesDoc}
          isAuthorMode={false}
          onClose={vi.fn()}
          onUpdateSlides={vi.fn()}
          onCaptureQuestion={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(screen.getByText('No design decisions were included in this briefing.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Next Slide/i }));
    expect(screen.getByText('No verification checks were included in this briefing.')).toBeTruthy();
  });

  it('3. Minimal StandaloneRoot omits Concepts/Flow Graph/Debugger from Overview review guide, and Overview shows "quiz/quizzes to review" & "Impact"', () => {
    const minimalDoc = makeMinimalStandaloneDoc('round3-standalone-guide');
    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = minimalDoc;

    const { unmount: unmountStandalone } = render(<StandaloneRoot />);

    // Expand "How to Review This Change" in OverviewView
    fireEvent.click(screen.getByRole('button', { name: /How to Review This Change/i }));
    const guidePanel = document.getElementById('cc-overview-review-guide');
    expect(guidePanel).not.toBeNull();

    // Dead-end tabs (Concepts, Flow Graph, Debugger) are omitted and empty Orient step is dropped
    expect(within(guidePanel!).queryByRole('button', { name: /^Concepts$/i })).toBeNull();
    expect(within(guidePanel!).queryByRole('button', { name: /^Flow Graph$/i })).toBeNull();
    expect(within(guidePanel!).queryByRole('button', { name: /^Debugger$/i })).toBeNull();
    expect(guidePanel!.querySelectorAll('ol > li')).toHaveLength(2);
    expect(within(guidePanel!).getByRole('button', { name: /^Diff Browser$/i })).toBeTruthy();
    expect(within(guidePanel!).getByRole('button', { name: /^Audit & Review$/i })).toBeTruthy();
    expect(within(guidePanel!).getByRole('button', { name: /^Q&A$/i })).toBeTruthy();
    expect(within(guidePanel!).getByRole('button', { name: /^Sign-Off$/i })).toBeTruthy();

    // Architecture & Readiness header uses "Low Impact" (never "Blast radius")
    expect(screen.getByText('Low Impact')).toBeTruthy();
    expect(screen.queryByText(/Blast radius/i)).toBeNull();
    unmountStandalone();

    // Overview recall-quiz cue uses "1 quiz to review →" / "2 quizzes to review →" (never "to re-check")
    const recallDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      id: 'round3-recall-cue-doc',
    };
    const enumerated = enumerateDocRecallItems(recallDoc);
    expect(enumerated.length).toBeGreaterThanOrEqual(2);

    saveDocRecallEntry(recallDoc.id, {
      id: enumerated[0].id,
      label: enumerated[0].label,
      prediction: 'Guess 1',
      selfGrade: 'review',
      updatedAt: '2026-04-01T10:00:00.000Z',
    });

    const { rerender } = render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={recallDoc}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={vi.fn()}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.getByRole('button', { name: /1 quiz to review →/i })).toBeTruthy();
    expect(screen.queryByText(/to re-check/i)).toBeNull();

    // Add a second quiz needing review -> plural "2 quizzes to review →"
    saveDocRecallEntry(recallDoc.id, {
      id: enumerated[1].id,
      label: enumerated[1].label,
      prediction: 'Guess 2',
      selfGrade: 'review',
      updatedAt: '2026-04-01T10:05:00.000Z',
    });

    rerender(
      <ClarityTooltipProvider>
        <OverviewView
          doc={recallDoc}
          isAuthorMode={false}
          onStartTrace={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={vi.fn()}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );
    expect(screen.getByRole('button', { name: /2 quizzes to review →/i })).toBeTruthy();
    expect(screen.queryByText(/to re-check/i)).toBeNull();
  });

  it('4. ShareExportMenu hides Save to Local Bundles in Reviewer mode even when bridgeOnline is true', () => {
    const baseProps = {
      open: true,
      onOpenChange: vi.fn(),
      onExportJson: vi.fn(),
      onExportStandaloneHtml: vi.fn(),
      onSaveToLocalBundles: vi.fn(),
      onAutoDraft: vi.fn(),
      onRequestResetToSample: vi.fn(),
    };

    const { rerender } = render(
      <ClarityTooltipProvider>
        <ShareExportMenu {...baseProps} bridgeOnline={true} isAuthorMode={false} />
      </ClarityTooltipProvider>
    );

    const reviewerMenu = screen.getByRole('menu', { name: 'Share and export options' });
    expect(
      within(reviewerMenu).queryByRole('menuitem', { name: /Save to Local Bundles/i })
    ).toBeNull();
    expect(
      within(reviewerMenu).queryByRole('menuitem', { name: /Auto-Draft Missing Sections/i })
    ).toBeNull();
    expect(
      within(reviewerMenu).getByRole('menuitem', { name: /Download reviewer briefing \.html/i })
    ).toBeTruthy();

    // Author mode + bridgeOnline shows Save to Local Bundles
    rerender(
      <ClarityTooltipProvider>
        <ShareExportMenu {...baseProps} bridgeOnline={true} isAuthorMode={true} />
      </ClarityTooltipProvider>
    );
    const authorOnlineMenu = screen.getByRole('menu', { name: 'Share and export options' });
    expect(
      within(authorOnlineMenu).getByRole('menuitem', { name: /Save to Local Bundles/i })
    ).toBeTruthy();

    // Author mode + bridgeOffline hides Save to Local Bundles
    rerender(
      <ClarityTooltipProvider>
        <ShareExportMenu {...baseProps} bridgeOnline={false} isAuthorMode={true} />
      </ClarityTooltipProvider>
    );
    const authorOfflineMenu = screen.getByRole('menu', { name: 'Share and export options' });
    expect(
      within(authorOfflineMenu).queryByRole('menuitem', { name: /Save to Local Bundles/i })
    ).toBeNull();
  });

  it('5. AIProviderSettings hides TrueFoundry local env hint offline, standardizes "local tools server", and AIQuickActions/AIAgentDrawer avoid "this CL"', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ providers: {} }), { status: 200 })
    );

    // 5a. TrueFoundry when offline: hides TRUEFOUNDRY_API_KEY local tools server hint
    const { rerender, unmount } = render(
      <AIAgentDrawer
        open
        doc={makeMinimalStandaloneDoc('round3-ai-tfy')}
        settings={makeSettings({
          provider: 'truefoundry',
          baseUrl: 'https://gateway.truefoundry.ai',
          model: 'openai-main/gpt-4o-mini',
        })}
        bridgeOnline={false}
        bridgeTools={OFFLINE_TOOLS}
        isAuthorMode={false}
        queuedPrompt={null}
        openSettingsNonce={1}
        onClose={vi.fn()}
        onUpdateSettings={vi.fn()}
        onSaveReplyToQa={vi.fn()}
        onProposeConceptFromText={vi.fn()}
        onPromoteRisk={vi.fn()}
        onScanProposals={vi.fn()}
      />
    );

    const offlineDrawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });
    expect(offlineDrawer.textContent).not.toMatch(/TRUEFOUNDRY_API_KEY/i);
    expect(offlineDrawer.textContent).not.toMatch(/local helper/i);

    // 5b. TrueFoundry when online: displays local tools server env hint + proxy checkbox wording
    rerender(
      <AIAgentDrawer
        open
        doc={makeMinimalStandaloneDoc('round3-ai-tfy')}
        settings={makeSettings({
          provider: 'truefoundry',
          baseUrl: 'https://gateway.truefoundry.ai',
          model: 'openai-main/gpt-4o-mini',
        })}
        bridgeOnline={true}
        bridgeTools={ONLINE_TOOLS}
        isAuthorMode={false}
        queuedPrompt={null}
        openSettingsNonce={1}
        onClose={vi.fn()}
        onUpdateSettings={vi.fn()}
        onSaveReplyToQa={vi.fn()}
        onProposeConceptFromText={vi.fn()}
        onPromoteRisk={vi.fn()}
        onScanProposals={vi.fn()}
      />
    );

    const onlineDrawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });
    expect(onlineDrawer.textContent).toMatch(/TRUEFOUNDRY_API_KEY/i);
    expect(onlineDrawer.textContent).toMatch(/local tools server environment/i);
    expect(onlineDrawer.textContent).toMatch(/Proxy requests via local tools server/i);
    expect(onlineDrawer.textContent).not.toMatch(/local helper/i);
    unmount();

    // 5c. Offline CLI alert & Settings recovery banner use "local tools server", and Clear button title avoids "this CL"
    const { unmount: unmountCli } = render(
      <AIAgentDrawer
        open
        doc={makeMinimalStandaloneDoc('round3-ai-cli-offline')}
        settings={makeSettings({ provider: 'cli-gemini', model: 'auto' })}
        bridgeOnline={false}
        bridgeTools={OFFLINE_TOOLS}
        isAuthorMode={false}
        queuedPrompt={null}
        onClose={vi.fn()}
        onUpdateSettings={vi.fn()}
        onSaveReplyToQa={vi.fn()}
        onProposeConceptFromText={vi.fn()}
        onPromoteRisk={vi.fn()}
        onScanProposals={vi.fn()}
      />
    );

    const cliDrawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });
    const clearBtn = within(cliDrawer).getByRole('button', { name: 'Clear chat thread' });
    expect(clearBtn.getAttribute('title')).toBe('Clear chat thread for this change');
    expect(clearBtn.getAttribute('title')).not.toMatch(/\bthis CL\b/);

    const alert = within(cliDrawer).getByRole('alert');
    expect(alert.textContent).toMatch(/local tools server/i);
    expect(alert.textContent).not.toMatch(/local helper/i);

    fireEvent.click(within(alert).getByRole('button', { name: 'Switch Provider' }));
    const settingsAlert = within(cliDrawer).getByRole('alert');
    expect(settingsAlert.textContent).toMatch(/local tools server/i);
    expect(settingsAlert.textContent).not.toMatch(/local helper/i);
    unmountCli();

    // 5d. AIQuickActions prompts use "this change" instead of "this CL"
    const onSendPrompt = vi.fn();
    render(
      <AIQuickActions
        isAuthorMode={false}
        onScanProposals={vi.fn()}
        onSendPrompt={onSendPrompt}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Find edge cases' }));
    fireEvent.click(screen.getByRole('button', { name: 'Plain-English summary' }));
    expect(onSendPrompt).toHaveBeenCalledTimes(2);
    for (const [prompt] of onSendPrompt.mock.calls as Array<[string]>) {
      expect(prompt).toContain('this change');
      expect(prompt).not.toMatch(/\bthis CL\b/);
    }
  });

  it('6. ConceptSlide Step-by-Step mode passes indexOffset={safeBeat - 1} so untitled self-check blocks preserve their real recallStore key', () => {
    const concept: ConceptBreakdown = {
      ...SAMPLE_UNREAL_CL.concepts[0],
      id: 'concept-step-offset',
      title: 'Backoff Invariants',
      blocks: [
        {
          type: 'callout',
          variant: 'tip',
          title: 'Intro Tip',
          body: 'First learning block.',
        },
        {
          type: 'callout',
          variant: 'tip',
          title: 'Second Tip',
          body: 'Second learning block.',
        },
        {
          type: 'callout',
          variant: 'check',
          title: '',
          body: 'What is the maximum retry delay after clamping?',
          answer: '30,000 ms (30 seconds).',
        },
      ],
    };

    const doc: ClarityDocument = {
      ...makeMinimalStandaloneDoc('round3-concept-offset-doc'),
      concepts: [concept],
    };

    render(<ConceptSlide concept={concept} doc={doc} />);

    // Switch to Step-by-Step and advance to Beat 3 (block index 2: the untitled self-check)
    fireEvent.click(screen.getByRole('button', { name: /Step-by-Step/i }));
    const nextBtn = screen.getByRole('button', { name: /Next/i });
    fireEvent.click(nextBtn); // Beat 1 (block index 0)
    fireEvent.click(nextBtn); // Beat 2 (block index 1)
    fireEvent.click(nextBtn); // Beat 3 (block index 2)

    expect(screen.getByText('What is the maximum retry delay after clamping?')).toBeTruthy();

    // Reveal answer and grade "Got it"
    fireEvent.click(screen.getByRole('button', { name: /Reveal answer/i }));
    fireEvent.click(screen.getByRole('button', { name: /Got it/i }));

    const stored = loadDocRecallMap(doc.id);
    const expectedKey = buildRecallKey(concept.id, '', 2);
    const wrongZeroKey = buildRecallKey(concept.id, '', 0);
    expect(stored[expectedKey]?.selfGrade).toBe('got-it');
    expect(stored[wrongZeroKey]).toBeUndefined();
  });
});
