// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import {
  buildTraceStepRecallKey,
  saveDocRecallEntry,
} from '@/lib/recallStore';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';
import { CommandPalette } from '@/components/CommandPalette';
import { OverviewView } from '@/components/OverviewView';
import { ReviewReadinessView, type ReviewSessionState } from '@/components/ReviewReadinessView';
import {
  getMermaidInitConfig,
  getMermaidInitializedTheme,
  resetMermaidThemeCache,
} from '@/components/learning/MermaidCard';
import { exportStandaloneHtml, STANDALONE_BUNDLE_PLACEHOLDER } from '@/lib/exporter';

const presentationMountSpy = vi.fn();

vi.mock('@/components/PresentationMode', () => ({
  PresentationMode: (props: { open: boolean; onClose: () => void }) => {
    presentationMountSpy(props.open);
    return (
      <div data-testid="presentation-mode-stub" data-open={String(props.open)}>
        Presentation Stub
      </div>
    );
  },
}));

const mermaidInitializeSpy = vi.fn();
const mermaidRenderSpy = vi.fn(async (_id: string, _chart: string) => ({
  svg: '<svg viewBox="0 0 120 60" xmlns="http://www.w3.org/2000/svg"><text>Diagram</text></svg>',
}));

vi.mock('mermaid', () => ({
  default: {
    initialize: mermaidInitializeSpy,
    render: mermaidRenderSpy,
  },
}));

import { StandaloneRoot } from '@/standaloneMain';

function makeRichDoc(): ClarityDocument {
  const base = structuredClone(SAMPLE_UNREAL_CL);
  return {
    ...base,
    id: 'cl-parity-test',
    files: [
      {
        id: 'file-win',
        path: 'Engine\\Source\\Runtime\\Dash\\ActionDashComponent.cpp',
        language: 'cpp',
        status: 'modified',
        category: 'core',
        additions: 24,
        deletions: 6,
        summary: 'Applies predicted dash impulse on autonomous proxy.',
        lines: [
          { lineNumber: 1, text: 'void UActionDashComponent::ApplyDash() {}', change: 'added' },
        ],
      },
      {
        id: 'file-safe',
        path: 'src/utils/formatting.ts',
        language: 'typescript',
        status: 'modified',
        category: 'wiring',
        additions: 5,
        deletions: 1,
        summary: 'Formats telemetry labels.',
        lines: [{ lineNumber: 1, text: 'export const fmt = (v: string) => v;', change: 'added' }],
      },
    ],
    changeMap: {
      summary: 'Touches movement prediction boundary.',
      blastRadius: 'high',
      subsystems: ['Movement', 'Replication'],
      boundaries: [
        {
          id: 'bnd-1',
          from: 'Client Prediction',
          to: 'Server Authority',
          protocol: 'ServerMove RPC',
          riskNote: 'Mismatch causes rubber-banding',
          severity: 'high',
          fileIds: ['file-win'],
        },
      ],
    },
    assumptions: [
      {
        id: 'asm-high-1',
        statement: 'DashDirection is normalized before ServerMove serialization.',
        category: 'networking',
        severity: 'high',
        ifViolated: 'NaN velocity corrupts server movement state.',
        guardOrMitigation: 'Validate with GetSafeNormal2D().',
        status: 'flagged',
        anchor: {
          fileId: 'file-win',
          filePath: 'Engine\\Source\\Runtime\\Dash\\ActionDashComponent.cpp',
          startLine: 1,
          label: 'ActionDashComponent.cpp:1',
        },
      },
    ],
    decisions: [
      {
        id: 'dec-packed-rpc',
        title: 'Pack Dash Flags into FActionNetworkMoveData',
        context: 'Need deterministic server replay without extra RPC.',
        chosenApproach: 'Extend FCharacterNetworkMoveData with quantized dash vector',
        rationale: 'Preserves atomic client prediction and server reconciliation.',
        alternatives: [
          {
            name: 'Separate ServerDash RPC',
            summary: 'Send an independent reliable RPC.',
            pros: ['Smaller struct'],
            cons: ['Out-of-order relative to ServerMove'],
            rejectedBecause: 'Causes desync under packet jitter.',
          },
        ],
      },
    ],
    verification: {
      summary: 'Verified on 2-client PIE with 150ms simulated latency.',
      cases: [
        {
          id: 'ver-jitter',
          name: 'PIE 150ms Jitter Dash Reconciliation',
          kind: 'automated',
          status: 'pass',
          commandOrSetup: 'RunUnrealTests --filter=DashReconcile',
          result: 'Zero client corrections over 500 dashes.',
        },
      ],
    },
    glossary: [
      {
        id: 'glos-saved-move',
        term: 'FSavedMove_Character',
        aliases: ['SavedMove'],
        definition: 'Pooled client movement frame replayed during server reconciliation.',
        category: 'Unreal Networking',
      },
    ],
    traces: [
      {
        id: 'trace-dash',
        title: 'Dash Prediction Flow',
        badge: 'Core',
        description: 'Client dash request to server replay.',
        steps: [
          {
            id: 'step-1',
            title: 'Queue Dash Input',
            phase: 'Client',
            fileId: 'file-win',
            startLine: 1,
            endLine: 1,
            narrative: 'Stores dash direction in saved move.',
            whyThisMatters: 'Required for rollback replay.',
            callStack: [],
            watches: [],
            checkPrompt: {
              question: 'Why must dash input be saved in FSavedMove?',
              expectedAnswer: 'So client replay reproduces the same impulse after correction.',
            },
          },
        ],
      },
    ],
  };
}

function makeReviewSession(): ReviewSessionState {
  return {
    checkedFileIds: [],
    checkedConceptIds: [],
    verdict: 'comment',
    exportFormat: 'github',
    reviewerNotes: '',
  };
}

beforeEach(() => {
  localStorage.clear();
  presentationMountSpy.mockClear();
  mermaidInitializeSpy.mockClear();
  mermaidRenderSpy.mockClear();
  resetMermaidThemeCache({ clearSvgCache: true });
  document.documentElement.dataset.theme = 'dark';
  delete (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__;
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Shell, Command Palette, Overview, Readiness Gate & Mermaid Export Parity', () => {
  it('CommandPalette uses shortName for Windows backslash paths and indexes Decisions, Verification cases, Glossary terms, and Needs-Review recall jump', () => {
    const doc = makeRichDoc();
    const traceRecallKey = buildTraceStepRecallKey('trace-dash', 'step-1');
    saveDocRecallEntry(doc.id, {
      id: traceRecallKey,
      label: 'Queue Dash Input',
      prediction: 'Needs recheck',
      selfGrade: 'review',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    const onClose = vi.fn();
    const onJumpToFile = vi.fn();
    const onJumpToTraceStep = vi.fn();
    const onJumpToConcept = vi.fn();
    const onJumpToQa = vi.fn();
    const onOpenTab = vi.fn();
    const onOpenAuditSubtab = vi.fn();

    render(
      <CommandPalette
        open
        doc={doc}
        onClose={onClose}
        onJumpToFile={onJumpToFile}
        onJumpToTraceStep={onJumpToTraceStep}
        onJumpToConcept={onJumpToConcept}
        onJumpToQa={onJumpToQa}
        onOpenTab={onOpenTab}
        onOpenAuditSubtab={onOpenAuditSubtab}
        onOpenPresentation={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );

    // 1. Windows backslash path displays short basename in curated empty view, not full backslash path
    expect(screen.getByText('ActionDashComponent.cpp')).toBeTruthy();
    expect(screen.queryByText('Pack Dash Flags into FActionNetworkMoveData')).toBeNull();

    const searchInput = screen.getByRole('combobox');

    // 2. Typing a query surfaces Needs-Review recall jump action and routes to the flagged trace step
    fireEvent.change(searchInput, { target: { value: 'Needs Review' } });
    const recallJumpItem = screen.getByText('Jump to Needs Review recall checks');
    fireEvent.click(recallJumpItem);
    expect(onJumpToTraceStep).toHaveBeenCalledWith('trace-dash', 0);
    expect(onClose).toHaveBeenCalledTimes(1);

    // 3. Design Decision item jumps to Audit -> Decisions
    fireEvent.change(searchInput, { target: { value: 'Pack Dash Flags' } });
    const decisionItem = screen.getByText('Pack Dash Flags into FActionNetworkMoveData');
    fireEvent.click(decisionItem);
    expect(onOpenAuditSubtab).toHaveBeenCalledWith('decisions');

    // 4. Verification Case item jumps to Audit -> Verification
    fireEvent.change(searchInput, { target: { value: 'PIE 150ms' } });
    const verificationItem = screen.getByText('PIE 150ms Jitter Dash Reconciliation');
    fireEvent.click(verificationItem);
    expect(onOpenAuditSubtab).toHaveBeenCalledWith('verification');

    // 5. Glossary Term item jumps to Overview
    fireEvent.change(searchInput, { target: { value: 'FSavedMove' } });
    const glossaryItem = screen.getByText('FSavedMove_Character');
    fireEvent.click(glossaryItem);
    expect(onOpenTab).toHaveBeenCalledWith('overview');
  });

  it('OverviewView renders per-file critical risk indicators in Changelist Footprint rows', () => {
    const doc = makeRichDoc();

    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={doc}
          isAuthorMode={false}
          reviewSession={makeReviewSession()}
          onStartTrace={vi.fn()}
          onJumpToFile={vi.fn()}
          onOpenConcepts={vi.fn()}
          onOpenFlowGraph={vi.fn()}
          onOpenAudit={vi.fn()}
          onOpenQa={vi.fn()}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // file-win has 1 high/flagged assumption + 1 high-severity boundary = 1 TODO · 1 open
    const riskBadge = screen.getByLabelText('2 open critical risks');
    expect(riskBadge).toBeTruthy();
    expect(riskBadge.textContent).toContain('1 TODO · 1 open');

    // file-safe has 0 critical risks
    const safeRow = screen.getByTitle('Open src/utils/formatting.ts in Diff Browser');
    expect(safeRow.querySelector('[aria-label*="critical risk"]')).toBeNull();
  });

  it('StandaloneViewer does not mount PresentationMode when closed, and mounts it lazily when opened', () => {
    (window as Window & { __CLARITY_BUNDLE__?: unknown }).__CLARITY_BUNDLE__ = SAMPLE_UNREAL_CL;

    render(<StandaloneRoot />);

    expect(presentationMountSpy).not.toHaveBeenCalled();
    expect(screen.queryByTestId('presentation-mode-stub')).toBeNull();

    const presentBtn = screen.getByRole('button', { name: /present/i });
    fireEvent.click(presentBtn);

    expect(presentationMountSpy).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('presentation-mode-stub')).toBeTruthy();
  });

  it('ReviewReadinessView wires all 5 Merge-Readiness Gate cards as clickable buttons', () => {
    const doc = makeRichDoc();
    const onJumpToFile = vi.fn();
    const onJumpToTab = vi.fn();
    const onActiveSubtabChange = vi.fn();

    render(
      <ClarityTooltipProvider>
        <ReviewReadinessView
          doc={doc}
          isAuthorMode={false}
          auditingRisks={false}
          reviewSession={makeReviewSession()}
          subtabRequest={{ subtab: 'sign-off', nonce: 1 }}
          onActiveSubtabChange={onActiveSubtabChange}
          onUpdateReviewSession={vi.fn()}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
          onJumpToFile={onJumpToFile}
          onJumpToQa={vi.fn()}
          onJumpToTab={onJumpToTab}
        />
      </ClarityTooltipProvider>
    );

    const checklist = screen.getByLabelText('Merge-Readiness Checklist');
    const gateButtons = Array.from(checklist.querySelectorAll('button'));
    expect(gateButtons.length).toBe(5);

    // Click Files Reviewed gate -> jumps to first unreviewed file
    fireEvent.click(screen.getByRole('button', { name: /Files Reviewed/i }));
    expect(onJumpToFile).toHaveBeenCalledWith('file-win');

    // Click Concepts Understood gate -> jumps to concepts tab
    fireEvent.click(screen.getByRole('button', { name: /Concepts Understood/i }));
    expect(onJumpToTab).toHaveBeenCalledWith('concepts');

    // Click High Risks Verified gate -> switches readiness subtab to assumptions
    fireEvent.click(screen.getByRole('button', { name: /High Risks Verified/i }));
    expect(onActiveSubtabChange).toHaveBeenCalledWith('assumptions');
  });

  it('MermaidCard and exporter share htmlLabels:false config and sync Mermaid theme cache after standalone export', async () => {
    const darkCfg = getMermaidInitConfig('dark');
    const lightCfg = getMermaidInitConfig('light');
    expect(darkCfg.theme).toBe('base');
    expect(darkCfg.htmlLabels).toBe(false);
    expect(darkCfg.flowchart.htmlLabels).toBe(false);
    expect(lightCfg.theme).toBe('base');
    expect(lightCfg.htmlLabels).toBe(false);
    expect(lightCfg.flowchart.htmlLabels).toBe(false);

    const doc = makeRichDoc();
    doc.concepts = [
      {
        id: 'c-mmd',
        title: 'Mermaid Concept',
        category: 'Architecture',
        difficulty: 'foundational',
        tldr: 'Shows diagram.',
        whyItMattersHere: 'Clarifies flow.',
        relatedFiles: ['file-win'],
        blocks: [
          {
            type: 'mermaid',
            title: 'Flow',
            chart: 'flowchart LR\n  A[Client] --> B[Server]',
          },
        ],
      },
    ];

    const template = `<!doctype html><html><head><title>T</title></head><body><script id="clarity-bundle" type="application/json">${STANDALONE_BUNDLE_PLACEHOLDER}</script></body></html>`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => template,
      }))
    );
    const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    const revokeObjectURLSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    document.documentElement.dataset.theme = 'dark';
    await exportStandaloneHtml(doc);

    // Exporter initializes dark, then light, then restores active host theme ('dark')
    expect(mermaidInitializeSpy).toHaveBeenCalledTimes(3);
    expect(mermaidInitializeSpy.mock.calls[0][0]).toMatchObject({
      theme: 'base',
      htmlLabels: false,
      flowchart: { htmlLabels: false },
    });
    expect(mermaidInitializeSpy.mock.calls[2][0]).toEqual(getMermaidInitConfig('dark'));
    expect(getMermaidInitializedTheme()).toBe('dark');

    resetMermaidThemeCache();
    expect(getMermaidInitializedTheme()).toBeNull();

    createObjectURLSpy.mockRestore();
    revokeObjectURLSpy.mockRestore();
    clickSpy.mockRestore();
    vi.unstubAllGlobals();
  });
});
