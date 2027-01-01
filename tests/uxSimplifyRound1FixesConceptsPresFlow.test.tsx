// @vitest-environment happy-dom
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ConceptBreakdown, LearningBlock } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import {
  buildRecallKey,
  clearDocRecallMap,
  saveDocRecallEntry,
} from '@/lib/recallStore';
import { CodeExampleCard } from '@/components/learning/CodeAndTableCards';
import { ConceptBlocksEditor } from '@/components/concepts/ConceptBlocksEditor';
import { ConceptConfirmationGate } from '@/components/concepts/ConceptConfirmationGate';
import type { StableKeyManager } from '@/components/concepts/conceptHelpers';
import { ConceptSlide } from '@/components/presentation/DeckSlideViews';
import { FlowGraphCanvas } from '@/components/flow/FlowGraphCanvas';
import { FlowTreeView } from '@/components/flow/FlowTreeView';
import type { CallTreeNode, FlowGraphLayout } from '@/components/flow/flowTypes';

function makeKeyManager(): StableKeyManager {
  return {
    getStableKeys: (_listId, count, prefix) =>
      Array.from({ length: count }, (_, idx) => `${prefix}-${idx + 1}`),
    swapStableKeys: () => {},
    removeStableKey: () => {},
    appendStableKey: () => {},
    deleteKeyList: () => {},
  };
}

function makeBlocks(count: number): LearningBlock[] {
  return Array.from({ length: count }, (_, idx) => ({
    type: 'callout' as const,
    variant: 'tip' as const,
    title: `Learning Step ${idx + 1}`,
    body: `Detailed explanation for block #${idx + 1}.`,
  }));
}

beforeEach(() => {
  clearDocRecallMap('doc-r1-pinpoint');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Round 1 Fix Packet C — Concepts, Learning Blocks, Presentation & Flow Consistency', () => {
  it('AC-1: CodeExampleCard pinpoint check graded "review" renders "Review Quiz" and never "Re-check"', () => {
    const docId = 'doc-r1-pinpoint';
    const scopeKey = 'concept-retry';
    const title = 'Retry Guard Snippet';
    const recallKey = buildRecallKey(scopeKey, `pinpoint:${title}`, 0);

    saveDocRecallEntry(docId, {
      id: recallKey,
      label: title,
      prediction: 'Revealed L2',
      selfGrade: 'review',
      selectedLine: 2,
      attemptCount: 1,
      updatedAt: '2026-12-29T00:00:00Z',
    });

    const { container } = render(
      <CodeExampleCard
        type="code-example"
        title={title}
        language="typescript"
        code={'const maxRetries = 3;\nif (attempt >= maxRetries) return false;\nreturn true;'}
        pinpointCheck={{
          prompt: 'Which line enforces the retry cap?',
          targetLines: [2],
          explanation: 'Line 2 stops retrying once attempt reaches maxRetries.',
        }}
        docId={docId}
        scopeKey={scopeKey}
        blockIndex={0}
      />
    );

    expect(screen.getByText('Review Quiz')).toBeTruthy();
    expect(screen.queryByText('Re-check')).toBeNull();
    expect(container.textContent).not.toContain('Re-check');
  });

  it('AC-1 (interactive reveal): revealing a CodeExampleCard pinpoint check transitions badge to "Review Quiz"', () => {
    const { container } = render(
      <CodeExampleCard
        type="code-example"
        title="Backoff Delay Calculation"
        language="typescript"
        code={'const baseMs = 100;\nconst delayMs = baseMs * Math.pow(2, attempt);'}
        pinpointCheck={{
          prompt: 'Which line computes exponential delay?',
          targetLines: [2],
          explanation: 'Line 2 doubles the base delay on each retry.',
        }}
        docId="doc-r1-pinpoint"
        scopeKey="concept-backoff"
        blockIndex={1}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Pinpoint Check/i }));
    fireEvent.click(screen.getByRole('button', { name: /Reveal Answer/i }));

    expect(screen.getByText('Review Quiz')).toBeTruthy();
    expect(container.textContent).not.toContain('Re-check');
  });

  it('AC-2: ConceptBlocksEditor renders human-readable .cc-meta-tag block labels instead of raw kebab-case slugs', () => {
    const concept: ConceptBreakdown = {
      id: 'concept-editor-labels',
      title: 'Retry Backoff Strategy',
      category: 'Reliability',
      difficulty: 'intermediate',
      tldr: 'Prevents synchronized retry storms.',
      whyItMattersHere: 'Protects downstream services under load.',
      relatedFiles: [],
      blocks: [
        {
          type: 'mental-model',
          title: 'Traffic Light Analogy',
          analogy: 'Staggered green lights prevent gridlock.',
          explanation: 'Jitter spreads retry traffic across time.',
          keyInsight: 'Randomization breaks thundering herds.',
        },
        {
          type: 'code-example',
          title: 'Jitter Helper',
          language: 'typescript',
          code: 'export const jitter = (ms: number) => ms * Math.random();',
        },
        {
          type: 'mermaid',
          title: 'Retry Sequence',
          chart: 'flowchart LR\n  A --> B',
        },
        {
          type: 'interactive-flow',
          title: 'Backoff Walkthrough',
          lanes: ['Client', 'Server'],
          stages: [
            {
              id: 'stage-1',
              label: 'Attempt 1',
              laneIndex: 0,
              summary: 'Wait 100ms before retrying.',
            },
          ],
        },
        {
          type: 'comparison',
          title: 'Fixed vs Exponential',
          leftLabel: 'Fixed',
          rightLabel: 'Exponential',
          rows: [{ aspect: 'Burst Load', left: 'High', right: 'Spread out' }],
        },
        {
          type: 'bar-chart',
          title: 'Latency Distribution',
          unit: 'ms',
          items: [{ label: 'p95', value: 120 }],
        },
        {
          type: 'callout',
          variant: 'tip',
          title: 'Cap Maximum Delay',
          body: 'Always enforce an upper bound on backoff.',
        },
        {
          type: 'image',
          title: 'Backoff Curve',
          src: 'https://example.com/curve.png',
          alt: 'Exponential backoff curve',
        },
      ],
    };

    const { container } = render(
      <ConceptBlocksEditor
        files={[]}
        concept={concept}
        newBlockKind="callout"
        previewBlockKeys={new Set()}
        segmentSectionOverrides={{}}
        keyManager={makeKeyManager()}
        onChangeNewBlockKind={vi.fn()}
        onAddBlock={vi.fn()}
        onUpdateBlock={vi.fn()}
        onMoveBlock={vi.fn()}
        onDeleteBlock={vi.fn()}
        onToggleBlockPreview={vi.fn()}
        onSetSegmentSectionOpen={vi.fn()}
      />
    );

    const expectedLabels = [
      '#1 · Mental Model',
      '#2 · Code Example',
      '#3 · Mermaid Diagram',
      '#4 · Interactive Flow',
      '#5 · Comparison',
      '#6 · Bar Chart',
      '#7 · Callout',
      '#8 · Image',
    ];

    for (const label of expectedLabels) {
      const badge = screen.getByText(label);
      expect(badge.className).toContain('cc-meta-tag');
    }

    // Raw kebab-case slugs must not appear as visible badge text
    const metaTagTexts = Array.from(container.querySelectorAll('.cc-meta-tag')).map(
      (el) => el.textContent ?? ''
    );
    expect(metaTagTexts.some((t) => /mental-model|code-example|interactive-flow|bar-chart/i.test(t))).toBe(
      false
    );
  });

  it('AC-2: ConceptConfirmationGate uses a universal placeholder without "Move Combining"', () => {
    render(
      <ConceptConfirmationGate
        pendingProposals={[]}
        generatingProposalId={null}
        scanningProposals={false}
        onApproveProposal={vi.fn()}
        onDismissProposal={vi.fn()}
        onProposeMoreConcepts={vi.fn()}
        onAddCustomProposal={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Add Topic/i }));
    const titleInput = screen.getByLabelText('Concept title') as HTMLInputElement;
    expect(titleInput.placeholder).toBe('Concept title (e.g. Retry Backoff Strategy)');
    expect(titleInput.placeholder).not.toContain('Move Combining');
  });

  it('AC-3: ConceptSlide aligns pacing to >= 3 blocks with All Blocks | Step-by-Step, Title Case .cc-meta-tag difficulty, and "Why it matters in this change"', () => {
    const twoBlockConcept: ConceptBreakdown = {
      ...SAMPLE_UNREAL_CL.concepts[0],
      id: 'concept-two-blocks',
      title: 'Short Concept',
      difficulty: 'foundational',
      blocks: makeBlocks(2),
    };

    const threeBlockConcept: ConceptBreakdown = {
      ...SAMPLE_UNREAL_CL.concepts[0],
      id: 'concept-three-blocks',
      title: 'Three-Block Concept',
      difficulty: 'deep-dive',
      blocks: makeBlocks(3),
    };

    // 2 blocks: clean All vertical view with NO pacing switcher
    const { rerender } = render(
      <ConceptSlide concept={twoBlockConcept} doc={SAMPLE_UNREAL_CL} />
    );

    expect(screen.queryByRole('group', { name: 'Concept pacing mode' })).toBeNull();
    const foundationalTag = screen.getByText('Foundational');
    expect(foundationalTag.className).toContain('cc-meta-tag');
    expect(screen.queryByText('foundational')).toBeNull();
    expect(screen.getByText('Why it matters in this change')).toBeTruthy();
    expect(screen.queryByText(/Why it matters in this CL/i)).toBeNull();

    // 3 blocks: offers All Blocks | Step-by-Step toggle, defaulting to All Blocks
    rerender(<ConceptSlide concept={threeBlockConcept} doc={SAMPLE_UNREAL_CL} />);

    const deepDiveTag = screen.getByText('Deep-Dive');
    expect(deepDiveTag.className).toContain('cc-meta-tag');
    expect(screen.queryByText('deep-dive')).toBeNull();
    expect(screen.getByText('Why it matters in this change')).toBeTruthy();

    const pacingGroup = screen.getByRole('group', { name: 'Concept pacing mode' });
    const allBlocksBtn = within(pacingGroup).getByRole('button', { name: /All Blocks/i });
    const stepByStepBtn = within(pacingGroup).getByRole('button', { name: /Step-by-Step/i });
    expect(allBlocksBtn.getAttribute('aria-pressed')).toBe('true');
    expect(stepByStepBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('Detailed explanation for block #3.')).toBeTruthy();

    // Switch to Step-by-Step -> ONE compact stepper row (no redundant bottom pill nav strip)
    fireEvent.click(stepByStepBtn);
    expect(stepByStepBtn.getAttribute('aria-pressed')).toBe('true');
    expect(allBlocksBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('navigation', { name: 'Concept slide beats' })).toBeNull();

    const stepBadge = screen.getByText('Step 1 of 4');
    expect(stepBadge.className).toContain('cc-meta-tag');
    expect(screen.queryByText('Detailed explanation for block #1.')).toBeNull();

    // Advance via Next to block 1
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByText('Step 2 of 4')).toBeTruthy();
    expect(screen.getByText('Detailed explanation for block #1.')).toBeTruthy();
  });

  it('AC-4: FlowGraphCanvas styles lane.trace.badge with .cc-meta-tag and FlowTreeView styles passive module tags with .cc-meta-tag', () => {
    const trace = SAMPLE_UNREAL_CL.traces[0];
    const step = trace.steps[0];
    const file = SAMPLE_UNREAL_CL.files.find((f) => f.id === step.fileId) ?? SAMPLE_UNREAL_CL.files[0];

    const layout: FlowGraphLayout = {
      width: 600,
      height: 260,
      maxLaneRight: 580,
      lanes: [
        {
          trace: { ...trace, badge: 'Happy Path' },
          y: 16,
          height: 220,
          width: 560,
          padTop: 52,
        },
      ],
      nodes: [
        {
          trace: { ...trace, badge: 'Happy Path' },
          traceIndex: 0,
          step,
          stepIndex: 0,
          x: 36,
          y: 72,
          w: 240,
          h: 130,
        },
      ],
      seqEdges: [],
      branchEdges: [],
    };

    const canvasRef = createRef<HTMLElement | null>();
    const { unmount } = render(
      <FlowGraphCanvas
        canvasRef={canvasRef}
        layout={layout}
        zoom={1}
        onZoomChange={vi.fn()}
        selected={{ traceId: trace.id, stepId: step.id }}
        selectedEntry={{ trace, step, stepIndex: 0 }}
        onSelect={vi.fn()}
        fileById={new Map([[file.id, file]])}
        showInlineCode={false}
        traceFilter="all"
        inspectorOpen={false}
      />
    );

    const traceBadge = screen.getByText('Happy Path');
    expect(traceBadge.className).toContain('cc-meta-tag');
    unmount();

    const callTree: CallTreeNode[] = [
      {
        key: '/OuterFrame@ext',
        fn: 'EngineTickDispatcher',
        fileId: 'external-engine',
        fileName: 'EngineLoop.cpp',
        line: 88,
        module: 'External',
        steps: [],
        children: [
          {
            key: '/OuterFrame@ext/DashStep@file-1',
            fn: 'PerformDash',
            fileId: file.id,
            fileName: 'dash.ts',
            line: 12,
            module: 'MovementCore',
            steps: [{ trace, step, stepIndex: 0 }],
            children: [],
          },
        ],
      },
    ];

    render(
      <FlowTreeView
        callTree={callTree}
        collapsedKeys={new Set()}
        onToggleCollapse={vi.fn()}
        onSetCollapsed={vi.fn()}
        selected={{ traceId: trace.id, stepId: step.id }}
        onSelect={vi.fn()}
        traceFilter="all"
        inspectorOpen={false}
      />
    );

    const externalTag = screen.getByText('External');
    const moduleTag = screen.getByText('MovementCore');
    expect(externalTag.className).toContain('cc-meta-tag');
    expect(moduleTag.className).toContain('cc-meta-tag');
  });
});
