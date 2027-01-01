// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, LearningBlock } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { LearningBlockList } from '@/components/LearningBlocks';
import { getBarTone } from '@/components/learning/barChartHelpers';
import { LearningBlockFieldsEditor } from '@/components/concepts/LearningBlockFieldsEditor';
import {
  createDefaultLearningBlock,
  useStableKeyManager,
} from '@/components/concepts/conceptHelpers';
import {
  buildRecallKey,
  clearDocRecallMap,
  loadDocRecallMap,
  saveDocRecallEntry,
} from '@/lib/recallStore';
import {
  buildDemoConceptBreakdown,
  buildDemoConceptProposals,
  buildDemoReply,
} from '@/lib/aiPrompts';
import { auditAssumptionsWithAI } from '@/lib/reviewExporter';
import { DEFAULT_AI_SETTINGS } from '@/lib/aiClient';

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async (id: string) => ({
      svg: `<svg id="${id}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80"><text x="10" y="20">Diagram</text></svg>`,
    })),
  },
}));

function makeAllEightBlocks(): LearningBlock[] {
  return [
    {
      type: 'mental-model',
      title: 'Unique Mental Model Heading',
      analogy: 'Like a double-entry ledger.',
      explanation: 'Explains how each side records identical transitions.',
      keyInsight: 'Both sides stay deterministic.',
    },
    {
      type: 'code-example',
      title: 'Unique Code Example Heading',
      language: 'ts',
      caption: 'Guards negative durations before update.',
      code: 'if (dt <= 0) return;\ncooldown = Math.max(0, cooldown - dt);',
      highlightLines: [1],
      anchor: { fileId: 'file-1', filePath: 'src/timer.ts', startLine: 1, label: 'timer.ts:1' },
      pinpointCheck: {
        prompt: 'Click the guard line.',
        targetLines: [1],
        explanation: 'Line 1 exits early on non-positive dt.',
      },
    },
    {
      type: 'comparison',
      title: 'Unique Comparison Heading',
      leftLabel: 'Before',
      rightLabel: 'After',
      rows: [{ aspect: 'Guard', left: 'None', right: 'Clamped at zero' }],
    },
    {
      type: 'bar-chart',
      title: 'Unique Bar Chart Heading',
      subtitle: 'Measured wire cost per frame',
      unit: 'bits',
      baselineIndex: 0,
      higherIsBetter: false,
      showDelta: true,
      items: [
        { label: 'Raw', value: 96, tone: 'rose' },
        { label: 'Packed', value: 24, tone: 'violet' },
      ],
    },
    {
      type: 'interactive-flow',
      title: 'Unique Interactive Flow Heading',
      caption: 'Walks through request and validation.',
      lanes: ['Client', 'Server'],
      stages: [
        {
          id: 'st-1',
          label: 'Send Input',
          laneIndex: 0,
          summary: 'Client queues input locally.',
        },
        {
          id: 'st-2',
          label: 'Commit State',
          laneIndex: 1,
          summary: 'Server validates and commits.',
        },
      ],
    },
    {
      type: 'mermaid',
      title: 'Unique Mermaid Heading',
      caption: 'High-level pipeline diagram',
      chart: 'flowchart LR\n  A[Client] --> B[Server]',
    },
    {
      type: 'image',
      title: 'Unique Image Heading',
      src: 'https://example.com/capture.png',
      alt: 'Profiler frame capture',
      caption: '60fps frame capture',
    },
    {
      type: 'callout',
      variant: 'check',
      title: 'Unique Callout Heading',
      body: 'What fails when the guard is omitted?',
      answer: 'Negative delta times increase cooldown.',
      anchor: { fileId: 'file-1', filePath: 'src/timer.ts', startLine: 2, label: 'timer.ts:2' },
    },
  ];
}

beforeEach(() => {
  clearDocRecallMap('doc-r3-offset');
  clearDocRecallMap('doc-r3-single-header');
});

afterEach(() => {
  cleanup();
});

describe('Round 3 Fix Packet R3-A — Single Header, Index Offset, Progressive Disclosure & Pure Tokens', () => {
  it('AC-1: renders each block title once (single h3 in collapsible shell) across all 8 block types while retaining card actions and standalone headers', () => {
    const blocks = makeAllEightBlocks();
    const onJumpToAnchor = vi.fn();
    const docId = 'doc-r3-single-header';
    const scopeKey = 'r3-collapsible';

    // Seed a recall entry on the callout block so its Verified badge is exercised in collapsible mode
    const calloutRecallId = buildRecallKey(scopeKey, 'Unique Callout Heading', 7);
    saveDocRecallEntry(docId, {
      id: calloutRecallId,
      label: 'Unique Callout Heading',
      prediction: 'Cooldown increases',
      selfGrade: 'got-it',
      updatedAt: '2026-12-29T00:00:00.000Z',
    });

    const { rerender } = render(
      <LearningBlockList
        blocks={blocks}
        scopeKey={scopeKey}
        docId={docId}
        collapsible
        viewMode="all"
        onJumpToAnchor={onJumpToAnchor}
      />
    );

    blocks.forEach((block, idx) => {
      const wrapper = document.getElementById(`${scopeKey}-block-${idx}`);
      expect(wrapper, `missing wrapper for ${block.type}`).not.toBeNull();

      // Exactly ONE <h3> heading inside each expanded collapsible block (the authoritative shell header)
      const headings = wrapper!.querySelectorAll('h3');
      expect(headings, `expected 1 h3 for ${block.type}`).toHaveLength(1);
      expect(headings[0].textContent).toContain(String(idx + 1).padStart(2, '0'));
      expect(headings[0].textContent).toContain(block.title);

      // Visible HTML text (excluding SVG <title> accessible labels) contains block.title only ONCE
      const clone = wrapper!.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('svg title').forEach((el) => el.remove());
      const matches = clone.textContent?.split(block.title).length ?? 0;
      expect(matches - 1, `duplicate visible title for ${block.type}`).toBe(1);
    });

    // Card-specific actions/badges remain intact without duplicating titles
    const codeWrapper = document.getElementById(`${scopeKey}-block-1`)!;
    expect(within(codeWrapper).getByRole('button', { name: /Jump to timer\.ts:1/i })).toBeTruthy();
    expect(within(codeWrapper).getByRole('button', { name: /Pinpoint Check/i })).toBeTruthy();
    expect(within(codeWrapper).getByRole('button', { name: /Copy Unique Code Example Heading/i })).toBeTruthy();
    expect(within(codeWrapper).getByText('ts')).toBeTruthy();

    const chartWrapper = document.getElementById(`${scopeKey}-block-3`)!;
    expect(within(chartWrapper).getByText(/Measured wire cost per frame/)).toBeTruthy();
    expect(within(chartWrapper).getByText(/Δ -72 bits \(-75%\)/)).toBeTruthy();

    const flowWrapper = document.getElementById(`${scopeKey}-block-4`)!;
    expect(within(flowWrapper).getByRole('button', { name: /^Next$/i })).toBeTruthy();
    expect(within(flowWrapper).getByText('1/2')).toBeTruthy();

    const mermaidWrapper = document.getElementById(`${scopeKey}-block-5`)!;
    expect(within(mermaidWrapper).getByRole('button', { name: /^Source$/i })).toBeTruthy();
    expect(within(mermaidWrapper).getByRole('button', { name: /Expand Unique Mermaid Heading/i })).toBeTruthy();

    const imageWrapper = document.getElementById(`${scopeKey}-block-6`)!;
    expect(within(imageWrapper).getByRole('button', { name: /Open Unique Image Heading in lightbox/i })).toBeTruthy();
    expect(within(imageWrapper).queryByRole('button', { name: /Expand Unique Image Heading image/i })).toBeNull();

    const calloutWrapper = document.getElementById(`${scopeKey}-block-7`)!;
    expect(within(calloutWrapper).getByRole('button', { name: /Jump to timer\.ts:2/i })).toBeTruthy();
    expect(within(calloutWrapper).getByText('Verified')).toBeTruthy();

    // Jump-to-block expandRequest focuses the authoritative shell <h3>
    rerender(
      <LearningBlockList
        blocks={blocks}
        scopeKey={scopeKey}
        docId={docId}
        collapsible
        viewMode="all"
        expandRequest={{ index: 2, nonce: 1 }}
        onJumpToAnchor={onJumpToAnchor}
      />
    );
    const compH3 = document.getElementById(`${scopeKey}-block-2`)!.querySelector('h3');
    expect(document.activeElement).toBe(compH3);
    expect(compH3?.tabIndex).toBe(-1);

    // Non-collapsible standalone rendering still shows each card's own <h3>{block.title}</h3>
    rerender(
      <LearningBlockList
        blocks={blocks}
        scopeKey="r3-standalone"
        docId={docId}
        collapsible={false}
        viewMode="all"
        onJumpToAnchor={onJumpToAnchor}
      />
    );
    const allHeadings = screen.getAllByRole('heading', { level: 3 });
    expect(allHeadings).toHaveLength(blocks.length);
    for (const block of blocks) {
      expect(allHeadings.some((h) => h.textContent?.includes(block.title))).toBe(true);
    }

    // Stepped mode also renders each card's own <h3>{block.title}</h3>
    rerender(
      <LearningBlockList
        blocks={blocks}
        scopeKey="r3-stepped"
        docId={docId}
        collapsible
        viewMode="stepped"
        onJumpToAnchor={onJumpToAnchor}
      />
    );
    const steppedH3 = screen.getByRole('heading', { level: 3 });
    expect(steppedH3.textContent).toContain('Unique Mental Model Heading');
  });

  it('AC-2: uses indexOffset for recall keys and block numbering on 1-element sliced untitled check blocks', () => {
    const docId = 'doc-r3-offset';
    const scopeKey = 'concept-sliced-recall';
    const untitledCheck: LearningBlock = {
      type: 'callout',
      variant: 'check',
      title: '',
      body: 'What happens when a sliced block is graded?',
      answer: 'It persists under its true block index, never colliding with index 0.',
    };

    // Render sliced block at offset 2 and grade it "Got it"
    const { unmount } = render(
      <LearningBlockList
        blocks={[untitledCheck]}
        scopeKey={scopeKey}
        indexOffset={2}
        docId={docId}
        collapsible
      />
    );

    const blockWrapper = document.getElementById(`${scopeKey}-block-2`);
    expect(blockWrapper).not.toBeNull();
    expect(blockWrapper?.getAttribute('data-block-index')).toBe('2');
    expect(blockWrapper?.querySelector('h3')?.textContent).toContain('03');

    fireEvent.click(screen.getByRole('button', { name: /Reveal answer/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Got it$/i }));

    const keyAtTwo = buildRecallKey(scopeKey, '', 2);
    const keyAtZero = buildRecallKey(scopeKey, '', 0);
    expect(keyAtTwo).toBe(`${scopeKey}:idx-2`);
    expect(keyAtZero).toBe(`${scopeKey}:idx-0`);

    const savedAfterOffset2 = loadDocRecallMap(docId);
    expect(savedAfterOffset2[keyAtTwo]?.selfGrade).toBe('got-it');
    expect(savedAfterOffset2[keyAtZero]).toBeUndefined();
    unmount();

    // Render sliced block at offset 0 and grade it "Review again" — must NOT overwrite idx-2
    render(
      <LearningBlockList
        blocks={[untitledCheck]}
        scopeKey={scopeKey}
        indexOffset={0}
        docId={docId}
      />
    );

    expect(screen.queryByText('Verified')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Reveal answer/i }));
    fireEvent.click(screen.getByRole('button', { name: /Review again/i }));

    const savedAfterBoth = loadDocRecallMap(docId);
    expect(savedAfterBoth[keyAtTwo]?.selfGrade).toBe('got-it');
    expect(savedAfterBoth[keyAtZero]?.selfGrade).toBe('review');
  });

  it('AC-3: collapses optional code-example panels by default, uses Title Case tone options, and uses "in this change" in conceptHelpers', () => {
    function EditorHarness({ initial }: { initial: Extract<LearningBlock, { type: 'code-example' }> }) {
      const [block, setBlock] = useState<LearningBlock>(initial);
      const keyManager = useStableKeyManager();
      return (
        <LearningBlockFieldsEditor
          block={block}
          blockIndex={0}
          blockKey="block-0"
          files={SAMPLE_UNREAL_CL.files}
          keyManager={keyManager}
          segmentSectionOverrides={{}}
          onSetSegmentSectionOpen={() => {}}
          onUpdate={setBlock}
        />
      );
    }

    // 1. Plain code-example: all 3 optional panels start collapsed
    const plainSnippet: Extract<LearningBlock, { type: 'code-example' }> = {
      type: 'code-example',
      title: 'Plain Snippet',
      language: 'ts',
      code: 'export const x = 1;',
    };

    const { unmount } = render(<EditorHarness initial={plainSnippet} />);

    const annotationsDetails = document.querySelector(
      'details[data-code-editor-section="annotations"]'
    ) as HTMLDetailsElement | null;
    const anchorDetails = document.querySelector(
      'details[data-code-editor-section="anchor"]'
    ) as HTMLDetailsElement | null;
    const pinpointDetails = document.querySelector(
      'details[data-code-editor-section="pinpoint"]'
    ) as HTMLDetailsElement | null;

    expect(annotationsDetails).not.toBeNull();
    expect(anchorDetails).not.toBeNull();
    expect(pinpointDetails).not.toBeNull();

    expect(annotationsDetails!.open).toBe(false);
    expect(anchorDetails!.open).toBe(false);
    expect(pinpointDetails!.open).toBe(false);

    expect(annotationsDetails!.querySelector('summary')?.textContent).toContain('Highlight Lines');
    expect(anchorDetails!.querySelector('summary')?.textContent).toContain('Code Anchor');
    expect(pinpointDetails!.querySelector('summary')?.textContent).toContain('Pinpoint Check');

    // Expand annotations, add a callout, and verify Title Case tone labels with raw schema values
    annotationsDetails!.open = true;
    fireEvent(annotationsDetails!, new Event('toggle'));
    fireEvent.click(within(annotationsDetails!).getByRole('button', { name: /Add Callout/i }));

    const toneSelect = screen.getByLabelText('Block 1 callout 1 tone') as HTMLSelectElement;
    const options = Array.from(toneSelect.options);
    expect(options.map((o) => o.textContent)).toEqual(['Info', 'Warning', 'Positive']);
    expect(options.map((o) => o.value)).toEqual(['info', 'warning', 'positive']);
    unmount();

    // 2. Populated code-example: populated panels auto-open and display status badges
    const populatedSnippet: Extract<LearningBlock, { type: 'code-example' }> = {
      type: 'code-example',
      title: 'Populated Snippet',
      language: 'ts',
      code: 'const ok = true;',
      highlightLines: [1],
      anchor: {
        fileId: SAMPLE_UNREAL_CL.files[0].id,
        filePath: SAMPLE_UNREAL_CL.files[0].path,
        startLine: 10,
        label: 'ActionCharacterMovementComponent.h:10',
      },
      pinpointCheck: {
        prompt: 'Pick line 1.',
        targetLines: [1],
        explanation: 'Guard line.',
      },
    };

    render(<EditorHarness initial={populatedSnippet} />);
    expect(
      (document.querySelector('details[data-code-editor-section="annotations"]') as HTMLDetailsElement)
        .open
    ).toBe(true);
    expect(
      (document.querySelector('details[data-code-editor-section="anchor"]') as HTMLDetailsElement)
        .open
    ).toBe(true);
    expect(
      (document.querySelector('details[data-code-editor-section="pinpoint"]') as HTMLDetailsElement)
        .open
    ).toBe(true);

    // 3. conceptHelpers defaults say "in this change", never "in this CL"
    const defaultMentalModel = createDefaultLearningBlock('mental-model');
    const defaultComparison = createDefaultLearningBlock('comparison');
    expect(JSON.stringify(defaultMentalModel)).toContain('in this change');
    expect(JSON.stringify(defaultMentalModel)).not.toContain('in this CL');
    expect(JSON.stringify(defaultComparison)).toContain('in this change');
    expect(JSON.stringify(defaultComparison)).not.toContain('in this CL');
  });

  it('AC-4: enforces pure CSS token references in barChartHelpers and removes sample-specific Unreal branches from reviewExporter and aiPrompts', async () => {
    const barHelpersSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/learning/barChartHelpers.tsx'),
      'utf-8'
    );
    expect(barHelpersSrc).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(barHelpersSrc).not.toContain('rgba(');
    expect(getBarTone('violet')).toEqual({
      fill: 'var(--cc-violet)',
      soft: 'var(--cc-violet-soft)',
      border: 'var(--cc-violet-border)',
      swatchClass: 'bg-[var(--cc-violet)]',
    });

    const reviewExporterSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/reviewExporter.ts'),
      'utf-8'
    );
    const aiPromptsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/aiPrompts.ts'),
      'utf-8'
    );

    const forbiddenSampleTokens = [
      'ActionCharacterMovementComponent',
      'CL #48219',
      'FSavedMove',
      'FActionNetworkMoveData',
      'DashCooldownRemaining',
      'isUnrealDashSample',
    ];
    for (const token of forbiddenSampleTokens) {
      expect(reviewExporterSrc, `reviewExporter.ts leaked ${token}`).not.toContain(token);
      expect(aiPromptsSrc, `aiPrompts.ts leaked ${token}`).not.toContain(token);
    }

    // Generic doc-driven demo helpers work cleanly on SAMPLE_UNREAL_CL and generic docs without "this CL"
    const genericDoc: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      id: 'doc-generic-demo',
      vcs: { ...SAMPLE_UNREAL_CL.vcs, changelistId: 'PR #77' },
      files: [],
      concepts: [],
      conceptProposals: [],
      assumptions: [],
      traces: [],
      qa: [],
    };

    const reply = buildDemoReply('Explain bOutSuccess and simulated proxies', SAMPLE_UNREAL_CL);
    expect(reply).toContain('Grounded Overview');
    expect(reply).toContain('this change');
    expect(reply).not.toContain('this CL');

    const proposals = buildDemoConceptProposals(genericDoc);
    expect(proposals).toHaveLength(1);
    expect(proposals[0].title).toContain('this change');
    expect(proposals[0].title).not.toContain('this CL');

    const breakdown = buildDemoConceptBreakdown(proposals[0], genericDoc);
    expect(JSON.stringify(breakdown)).not.toContain('this CL');

    const auditAssumptions = await auditAssumptionsWithAI({
      doc: SAMPLE_UNREAL_CL,
      settings: { ...DEFAULT_AI_SETTINGS, provider: 'demo' },
      bridgeOnline: false,
    });
    expect(auditAssumptions.length).toBeGreaterThan(0);
    expect(JSON.stringify(auditAssumptions)).not.toContain('this CL');
  });
});
