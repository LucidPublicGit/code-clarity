// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { CLARITY_WRITING_RULES } from '@shared/writingGuide';
import { validateClarityDocument } from '@shared/validate';
import type { ClarityDocument, ConceptProposal } from '@shared/schema';
import { buildAgentPrompt } from '../cli/cliArgs';
import {
  buildConceptBreakdownPrompts,
  buildDemoConceptBreakdown,
} from '@/lib/aiPrompts';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { AppHeaderToolbar } from '@/components/shell/AppHeaderToolbar';
import { OverviewView } from '@/components/OverviewView';
import { ConceptsView } from '@/components/ConceptsView';
import { LearningBlockList } from '@/components/LearningBlocks';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';

afterEach(() => {
  cleanup();
});

function makeNonUnrealTsDoc(): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'doc-ts-rate-limiter',
    title: 'Add Sliding-Window Rate Limiter to API Gateway',
    summary: 'Prevents burst traffic from overwhelming upstream workers using a sliding-window token bucket.',
    createdAt: '2026-12-21T00:00:00Z',
    updatedAt: '2026-12-21T00:00:00Z',
    author: 'Alex',
    vcs: {
      type: 'git',
      changelistId: 'PR #912',
      stats: { filesChanged: 1, additions: 6, deletions: 1 },
    },
    files: [
      {
        id: 'file-limiter-ts',
        path: 'src/gateway/rateLimiter.ts',
        language: 'ts',
        status: 'modified',
        category: 'core',
        additions: 6,
        deletions: 1,
        lines: [
          { lineNumber: 1, oldLineNumber: 1, text: 'export function checkRateLimit(bucket: Bucket, nowMs: number): boolean {', change: 'context' },
          { lineNumber: 2, text: '  const elapsed = Math.max(0, nowMs - bucket.lastRefillMs);', change: 'added' },
          { lineNumber: 3, text: '  bucket.tokens = Math.min(bucket.capacity, bucket.tokens + elapsed * bucket.ratePerMs);', change: 'added' },
          { lineNumber: 4, text: '  bucket.lastRefillMs = nowMs;', change: 'added' },
          { lineNumber: 5, text: '  if (bucket.tokens < 1) return false;', change: 'added' },
          { lineNumber: 6, text: '  bucket.tokens -= 1;', change: 'added' },
          { lineNumber: 7, text: '  return true;', change: 'added' },
          { lineNumber: 8, oldLineNumber: 2, text: '}', change: 'context' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
  };
}

describe('Phase 1 — Generalized Concept Breakdown Pipeline & Sample UE Breakdown', () => {
  it('embeds the domain-agnostic 5-part Concept Breakdown Blueprint across writingGuide, CLI prompt, and SKILL.md', () => {
    expect(CLARITY_WRITING_RULES).toContain('Concept Breakdown Blueprint');
    expect(CLARITY_WRITING_RULES).toMatch(/System Anatomy/i);
    expect(CLARITY_WRITING_RULES).toMatch(/Worked Example/i);
    expect(CLARITY_WRITING_RULES).toMatch(/Invariants & Failure Modes/i);

    const agentPrompt = buildAgentPrompt('HEAD', 'out.clarity.json');
    expect(agentPrompt).toContain('Concept Breakdown Blueprint');
    expect(agentPrompt).toContain('highlightLines');

    const skillPath = path.resolve(process.cwd(), '.agents/skills/code-clarity-brief/SKILL.md');
    const skillText = fs.readFileSync(skillPath, 'utf-8');
    expect(skillText).toContain('Concept Breakdown Blueprint');
    expect(skillText).toMatch(/pre-renders dark \+ light Mermaid SVG/i);
  });

  it('generates domain-agnostic 5-block grounded concept breakdowns for non-Unreal CLs', () => {
    const doc = makeNonUnrealTsDoc();
    const proposal: ConceptProposal = {
      id: 'prop-token-bucket',
      title: 'Sliding-Window Token Bucket Refill & Burst Guard',
      category: 'Traffic Control',
      difficulty: 'foundational',
      relevance: 'Explains how checkRateLimit refills tokens proportionally to elapsed time and rejects bursts below 1 token.',
      touchedSymbols: ['checkRateLimit', 'Bucket'],
      status: 'pending',
    };

    const prompts = buildConceptBreakdownPrompts(proposal, doc);
    expect(prompts.systemPrompt).toContain('Concept Breakdown Blueprint');
    expect(prompts.userPrompt).toContain('file-limiter-ts');

    const demo = buildDemoConceptBreakdown(proposal, doc);
    expect(demo.relatedFiles).toContain('rateLimiter.ts');
    expect(demo.blocks).toHaveLength(5);
    const types = demo.blocks.map((b) => b.type);
    expect(types).toEqual(['mental-model', 'mermaid', 'comparison', 'code-example', 'callout']);

    const codeBlock = demo.blocks.find((b) => b.type === 'code-example');
    expect(codeBlock?.type).toBe('code-example');
    if (codeBlock?.type === 'code-example') {
      expect(codeBlock.code).toContain('checkRateLimit');
      expect(codeBlock.anchor?.fileId).toBe('file-limiter-ts');
      expect(codeBlock.highlightLines?.length).toBeGreaterThan(0);
    }

    // Must not leak Unreal-specific terminology into a TypeScript rate-limiter CL
    const serialized = JSON.stringify(demo);
    expect(serialized).not.toMatch(/ServerMove|ClientAdjustPosition|FSavedMove|Unreal/i);
  });

  it('emits non-fatal pedagogical hints for missing flow, missing code grounding, and unannotated code-examples', () => {
    const doc = makeNonUnrealTsDoc();
    doc.concepts = [
      {
        id: 'concept-vague',
        title: 'Abstract Rate Limiting',
        category: 'Traffic Control',
        difficulty: 'foundational',
        tldr: 'Limits requests over time.',
        whyItMattersHere: 'Protects upstream services.',
        relatedFiles: ['rateLimiter.ts'],
        blocks: [
          {
            type: 'mental-model',
            title: 'Bucket Analogy',
            analogy: 'Like water in a bucket.',
            explanation: 'Tokens refill steadily.',
            keyInsight: 'Reject when empty.',
          },
          {
            type: 'callout',
            variant: 'check',
            title: 'Quick Check',
            body: 'What happens when empty?',
            answer: 'Returns false.',
          },
        ],
      },
      {
        id: 'concept-unannotated',
        title: 'Unannotated Snippet Concept',
        category: 'Traffic Control',
        difficulty: 'intermediate',
        tldr: 'Shows a bare snippet.',
        whyItMattersHere: 'Demonstrates validation hint.',
        relatedFiles: ['rateLimiter.ts'],
        blocks: [
          {
            type: 'comparison',
            title: 'Before vs After',
            leftLabel: 'Old',
            rightLabel: 'New',
            rows: [{ aspect: 'Guard', left: 'None', right: 'Token bucket' }],
          },
          {
            type: 'code-example',
            title: 'Bare Code',
            language: 'ts',
            code: 'if (bucket.tokens < 1) return false;',
          },
        ],
      },
    ];

    const res = validateClarityDocument(doc);
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    const hints = res.pedagogicalHints ?? [];
    expect(hints.some((h) => /lifecycle\/flow|comparison/i.test(h))).toBe(true);
    expect(hints.some((h) => /code-example|relatedTraceStepIds/i.test(h))).toBe(true);
    expect(hints.some((h) => /no anchor, highlightLines, or callouts/i.test(h))).toBe(true);
  });

  it('validates SAMPLE_UNREAL_CL cleanly with 5-block GAS prediction & rewind concepts and zero >5-block hints', () => {
    const res = validateClarityDocument(SAMPLE_UNREAL_CL);
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.warnings).toEqual([]);
    expect((res.pedagogicalHints ?? []).some((h) => /blocks \(> 5\)/i.test(h))).toBe(false);

    const predictionConcept = SAMPLE_UNREAL_CL.concepts.find(
      (c) => c.id === 'concept-gas-prediction'
    );
    expect(predictionConcept).toBeDefined();
    expect(predictionConcept!.blocks).toHaveLength(5);
    const predText = JSON.stringify(predictionConcept);
    expect(predText).toContain('FPredictionKey');
    expect(predText).toContain('FScopedPredictionWindow');
    expect(predText).toContain('CanActivateAbility');
    expect(predText).toContain('ActivateAbility');
    expect(predText).toContain('EndAbility');
    expect(predictionConcept!.blocks.map((b) => b.type)).toEqual([
      'mental-model',
      'interactive-flow',
      'mermaid',
      'code-example',
      'callout',
    ]);

    const rewindConcept = SAMPLE_UNREAL_CL.concepts.find(
      (c) => c.id === 'concept-rewind-ringbuffer'
    );
    expect(rewindConcept).toBeDefined();
    expect(rewindConcept!.blocks).toHaveLength(5);
    expect(rewindConcept!.blocks.map((b) => b.type)).toEqual([
      'bar-chart',
      'mermaid',
      'comparison',
      'code-example',
      'callout',
    ]);
    expect(JSON.stringify(rewindConcept)).toContain('EvaluateLagCompensatedParry');
  });
});

describe('Phase 1 — Streamlined Header, Overview & Concepts UX', () => {
  it('AppHeaderToolbar consolidates display preferences with radio menu semantics and hides Undo/Redo when unavailable', () => {
    const onToggleTheme = vi.fn();
    render(
      <ClarityTooltipProvider>
        <AppHeaderToolbar
          isAuthorMode={true}
          canUndo={false}
          canRedo={false}
          theme="dark"
          aiOpen={false}
          aiProviderLabel="Demo"
          bridgeOnline={false}
          exportMenuOpen={false}
          onExportMenuOpenChange={vi.fn()}
          onOpenPalette={vi.fn()}
          onUndo={vi.fn()}
          onRedo={vi.fn()}
          onAutoDraft={vi.fn()}
          onToggleTheme={onToggleTheme}
          onToggleMode={vi.fn()}
          onExportJson={vi.fn()}
          onExportStandaloneHtml={vi.fn()}
          onSaveToLocalBundles={vi.fn()}
          onRequestResetToSample={vi.fn()}
          onOpenPresent={vi.fn()}
          onToggleAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    expect(screen.queryByRole('button', { name: /auto-draft/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^undo$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^redo$/i })).toBeNull();

    const displayBtn = screen.getByRole('button', { name: /display and reading preferences/i });
    fireEvent.click(displayBtn);

    const radioItems = screen.getAllByRole('menuitemradio');
    expect(radioItems.length).toBe(4);
    const darkRadio = radioItems.find((el) => /dark theme/i.test(el.textContent ?? ''));
    expect(darkRadio?.getAttribute('aria-checked')).toBe('true');

    const lightRadio = radioItems.find((el) => /light \/ projector theme/i.test(el.textContent ?? ''));
    expect(lightRadio).toBeTruthy();
    fireEvent.click(lightRadio!);
    expect(onToggleTheme).toHaveBeenCalledTimes(1);
  });

  it('OverviewView surfaces the guided "How to Review This Change" path, sample orientation hint, and interactive step navigation', () => {
    const onStartTrace = vi.fn();
    const onOpenConcepts = vi.fn();
    const onOpenFlowGraph = vi.fn();
    const onOpenDiff = vi.fn();
    const onOpenAudit = vi.fn();
    const onOpenQa = vi.fn();
    render(
      <ClarityTooltipProvider>
        <OverviewView
          doc={SAMPLE_UNREAL_CL}
          isAuthorMode={true}
          isSampleDoc={true}
          onStartTrace={onStartTrace}
          onOpenConcepts={onOpenConcepts}
          onOpenFlowGraph={onOpenFlowGraph}
          onOpenDiff={onOpenDiff}
          onOpenAudit={onOpenAudit}
          onOpenPresentation={vi.fn()}
          onOpenImport={vi.fn()}
          onOpenQa={onOpenQa}
          onOpenAi={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    const guideToggle = screen.getByRole('button', { name: /how to review this change/i });
    expect(guideToggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText(/exploring the sample changelist/i)).toBeTruthy();
    expect(screen.getByLabelText(/comprehension and review progress/i)).toBeTruthy();
    // No duplicate Present button inside Overview hero bar
    expect(screen.queryByRole('button', { name: /^present/i })).toBeNull();

    // Expand concise 3-step review guide (01 Orient, 02 Inspect, 03 Resolve & Sign Off) and click each lens
    fireEvent.click(guideToggle);
    expect(guideToggle.getAttribute('aria-expanded')).toBe('true');

    const guideRegion = screen.getByLabelText(/how to review this change/i);
    expect(guideRegion.textContent).toContain('01');
    expect(guideRegion.textContent).toContain('Orient');
    expect(guideRegion.textContent).toContain('02');
    expect(guideRegion.textContent).toContain('Inspect');
    expect(guideRegion.textContent).toContain('03');
    expect(guideRegion.textContent).toContain('Resolve & Sign Off');

    fireEvent.click(within(guideRegion).getByRole('button', { name: /^Concepts/i }));
    expect(onOpenConcepts).toHaveBeenCalledTimes(1);

    fireEvent.click(within(guideRegion).getByRole('button', { name: /^Flow Graph/i }));
    expect(onOpenFlowGraph).toHaveBeenCalledTimes(1);

    fireEvent.click(within(guideRegion).getByRole('button', { name: /^Debugger/i }));
    expect(onStartTrace).toHaveBeenCalledTimes(1);

    fireEvent.click(within(guideRegion).getByRole('button', { name: /^Diff Browser/i }));
    expect(onOpenDiff).toHaveBeenCalledTimes(1);

    fireEvent.click(within(guideRegion).getByRole('button', { name: /^Audit & Review/i }));
    expect(onOpenAudit).toHaveBeenCalledTimes(1);

    fireEvent.click(within(guideRegion).getByRole('button', { name: /^Q&A/i }));
    expect(onOpenQa).toHaveBeenCalledTimes(1);

    fireEvent.click(within(guideRegion).getByRole('button', { name: /^Sign-Off/i }));
    expect(onOpenAudit).toHaveBeenLastCalledWith('sign-off');
  });

  it('ConceptsView supports Connected Context toggle, collapsible numbered blocks without duplicate titles, and Beat-by-Beat progression', () => {
    render(
      <ClarityTooltipProvider>
        <ConceptsView
          doc={SAMPLE_UNREAL_CL}
          selectedConceptId="concept-ue-prediction"
          isAuthorMode={false}
          generatingProposalId={null}
          onSelectConcept={vi.fn()}
          onApproveProposal={vi.fn()}
          onDismissProposal={vi.fn()}
          onProposeMoreConcepts={vi.fn()}
          onAddCustomProposal={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onAskAboutConcept={vi.fn()}
        />
      </ClarityTooltipProvider>
    );

    // No duplicate Guided / Expert Skim toggle inside ConceptsView
    expect(screen.queryByRole('group', { name: /reading depth/i })).toBeNull();

    // Connected Context starts collapsed for visual calm, expands on click to show inline previews, and collapses cleanly
    const connectedToggle = screen.getByRole('button', { name: /connected context/i });
    expect(connectedToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(connectedToggle);
    expect(connectedToggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/files \(inline preview\)/i)).toBeTruthy();
    expect(screen.getByText(/trace steps \(inline preview\)/i)).toBeTruthy();
    fireEvent.click(connectedToggle);
    expect(connectedToggle.getAttribute('aria-expanded')).toBe('false');

    // Collapsing block 01 turns it into a 1-line summary bar with aria-expanded="false"
    const collapseButtons = screen.getAllByRole('button', { name: /collapse/i });
    expect(collapseButtons.length).toBeGreaterThan(0);
    fireEvent.click(collapseButtons[0]);
    const expandButton = screen.getByRole('button', { expanded: false, name: /01/i });
    expect(expandButton).toBeTruthy();

    // Switch to Step-by-Step mode and advance from Step 1 to Step 2 via Next:
    const stepBtn = screen.getByRole('button', { name: /step-by-step/i });
    fireEvent.click(stepBtn);
    expect(screen.getAllByText(/step 1 of 5/i).length).toBeGreaterThan(0);

    const nextButtons = screen.getAllByRole('button', { name: /next:/i });
    expect(nextButtons.length).toBeGreaterThan(0);
    fireEvent.click(nextButtons[0]);
    expect(screen.getAllByText(/step 2 of 5/i).length).toBeGreaterThan(0);
  });

  it('LearningBlockList honors Expert Skim mental-model folding in Beat-by-Beat mode', () => {
    const blocks = SAMPLE_UNREAL_CL.concepts[0].blocks;
    render(
      <LearningBlockList
        blocks={blocks}
        scopeKey="skim-stepped-test"
        readingDepth="skim"
        viewMode="stepped"
        collapsible
      />
    );

    // First block is a mental-model and should be folded in Expert Skim even in Beat-by-Beat mode
    const expandAnalogyBtn = screen.getByRole('button', {
      expanded: false,
      name: /mental model/i,
    });
    expect(expandAnalogyBtn).toBeTruthy();
    fireEvent.click(expandAnalogyBtn);
    expect(screen.getByRole('button', { name: /collapse analogy/i })).toBeTruthy();
  });
});
