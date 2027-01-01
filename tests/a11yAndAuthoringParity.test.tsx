// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AISettings, ClarityDocument, CodeFile } from '@shared/schema';
import { InteractiveFlowCard } from '@/components/learning/InteractiveFlowCard';
import { CalloutCard } from '@/components/learning/ImageAndCalloutCards';
import { ConceptsView } from '@/components/ConceptsView';
import { AIChatMessages } from '@/components/ai/AIChatMessages';
import type { ChatMessage } from '@/components/ai/aiDrawerTypes';
import { QAView } from '@/components/QAView';
import { AssumptionsTab } from '@/components/readiness/AssumptionsTab';
import { DecisionsTab } from '@/components/readiness/DecisionsTab';
import { VerificationTab } from '@/components/readiness/VerificationTab';
import type { FileIndex } from '@/components/readiness/types';
import { loadDocRecallMap } from '@/lib/recallStore';

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async (id: string) => ({
      svg: `<svg id="${id}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><text x="10" y="20">Flow</text></svg>`,
    })),
  },
}));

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

function makeDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'a11y-parity-doc',
    title: 'Accessibility & Authoring Parity Doc',
    summary: 'Validates WCAG 2.2 AA attributes, pure-React chat prose, and authoring parity.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'git',
      changelistId: 'PR #42',
      branchOrStream: 'main',
      stats: { filesChanged: 1, additions: 12, deletions: 2 },
    },
    files: [
      {
        id: 'file-1',
        path: 'src/net/Session.ts',
        language: 'typescript',
        category: 'core',
        status: 'modified',
        additions: 12,
        deletions: 2,
        lines: Array.from({ length: 20 }, (_, i) => ({
          lineNumber: i + 1,
          text: `const step${i + 1} = ${i + 1};`,
          change: i === 9 ? 'added' : 'context',
        })),
      },
    ],
    conceptProposals: [],
    concepts: [
      {
        id: 'concept-a',
        title: 'Session Handshake',
        category: 'Networking',
        difficulty: 'intermediate',
        tldr: 'Validates session tokens before opening streams.',
        whyItMattersHere: 'Prevents replay attacks.',
        relatedFiles: ['Session.ts'],
        blocks: [],
      },
      {
        id: 'concept-b',
        title: 'Token Rotation',
        category: 'Security',
        difficulty: 'foundational',
        tldr: 'Rotates short-lived keys every 15 minutes.',
        whyItMattersHere: 'Limits blast radius.',
        relatedFiles: ['Session.ts'],
        blocks: [],
      },
    ],
    traces: [
      {
        id: 'trace-1',
        title: 'Handshake Trace',
        scenario: 'Client connects with valid token',
        steps: [
          {
            id: 'step-1',
            phase: 'Connect',
            title: 'Verify token',
            fileId: 'file-1',
            startLine: 10,
            endLine: 10,
            narrative: 'Checks signature.',
            watches: [],
          },
        ],
      },
    ],
    qa: [
      {
        id: 'qa-1',
        question: 'Why does handshake check nonce first?',
        askedBy: 'bob',
        role: 'reviewer',
        status: 'answered',
        answer: 'To reject replayed packets before signature verification.',
        tags: ['security'],
        createdAt: '2026-01-01T00:00:00.000Z',
        anchor: {
          fileId: 'file-1',
          filePath: 'src/net/Session.ts',
          startLine: 10,
          endLine: 10,
          label: 'Session.ts:10',
        },
      },
      {
        id: 'qa-2',
        question: 'Can token rotation drop active sockets?',
        askedBy: 'carol',
        role: 'author',
        status: 'unanswered',
        tags: ['lifecycle'],
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    assumptions: [
      {
        id: 'asm-1',
        statement: 'Clocks are skewed by less than 30 seconds',
        category: 'networking',
        severity: 'high',
        ifViolated: 'Valid tokens are rejected.',
        guardOrMitigation: 'Allow 60s leeway.',
        status: 'unverified',
      },
    ],
    decisions: [
      {
        id: 'dec-1',
        title: 'Use stateless JWT handshakes',
        context: 'Initial handshake context',
        chosenApproach: 'Sign compact claims with Ed25519',
        rationale: 'Avoids database roundtrip on connect.',
        alternatives: [],
      },
    ],
    verification: {
      summary: 'Handshake verification suite',
      cases: [
        {
          id: 'ver-1',
          name: 'Nonce replay rejection test',
          kind: 'automated',
          status: 'pass',
          commandOrSetup: 'npm test -- handshake',
          result: 'Passed in 120ms',
        },
      ],
    },
    ...overrides,
  };
}

const DEFAULT_AI_SETTINGS: AISettings = {
  provider: 'demo',
  model: 'demo',
  apiKey: '',
  baseUrl: '',
};

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('AC-1: Critical ARIA & Landmark Fixes', () => {
  it('InteractiveFlowCard uses role="group" on SVG so interactive role="button" stage nodes are exposed', () => {
    const { container } = render(
      <InteractiveFlowCard
        type="interactive-flow"
        title="Handshake Sequence"
        lanes={['Client', 'Server']}
        stages={[
          { id: 's1', label: 'Send Hello', laneIndex: 0, summary: 'Client sends nonce.' },
          { id: 's2', label: 'Verify Token', laneIndex: 1, summary: 'Server validates signature.' },
        ]}
      />
    );

    const flowGroup = screen.getByRole('group', { name: /Handshake Sequence/i });
    expect(flowGroup.tagName.toLowerCase()).toBe('svg');
    expect(flowGroup.getAttribute('role')).toBe('group');
    expect(flowGroup.getAttribute('aria-label')).toContain('Handshake Sequence');
    expect(container.querySelector('svg[role="img"]')).toBeNull();

    const stageButtons = within(flowGroup).getAllByRole('button');
    expect(stageButtons).toHaveLength(2);
    expect(stageButtons[0].getAttribute('aria-label')).toContain('Send Hello');
    expect(stageButtons[1].getAttribute('aria-label')).toContain('Verify Token');
  });

  it('ConceptsView renders zero nested <main> landmarks and uses a labeled section for concept details', () => {
    const doc = makeDoc();
    const { container } = render(
      <ConceptsView
        doc={doc}
        selectedConceptId="concept-a"
        isAuthorMode={true}
        generatingProposalId={null}
        checkedConceptIds={new Set()}
        onToggleConceptChecked={vi.fn()}
        onSelectConcept={vi.fn()}
        onApproveProposal={vi.fn()}
        onDismissProposal={vi.fn()}
        onProposeMoreConcepts={vi.fn()}
        onAddCustomProposal={vi.fn()}
        onUpdateConcept={vi.fn()}
        onJumpToTraceStep={vi.fn()}
        onAskAboutConcept={vi.fn()}
      />
    );

    expect(container.querySelectorAll('main')).toHaveLength(0);
    const detailsSection = screen.getByRole('region', { name: 'Concept details' });
    expect(detailsSection.tagName.toLowerCase()).toBe('section');

    // AC-2: ConceptDetailPanel aria-pressed & min-h-[24px] edit-chip buttons
    const understoodBtn = screen.getByRole('button', { name: /^Mark Understood$/i });
    expect(understoodBtn.getAttribute('aria-pressed')).toBe('false');

    const editBtn = screen.getByRole('button', { name: /Edit Concept/i });
    expect(editBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(editBtn);

    const doneEditBtn = screen.getByRole('button', { name: /Done Editing/i });
    expect(doneEditBtn.getAttribute('aria-pressed')).toBe('true');

    const prereqGroup = screen.getByRole('group', { name: 'Concept prerequisites' });
    const prereqChips = within(prereqGroup).getAllByRole('button');
    expect(prereqChips.length).toBeGreaterThan(0);
    for (const chip of prereqChips) {
      expect(chip.className).toContain('min-h-[24px]');
    }

    const filesGroup = screen.getByRole('group', { name: 'Related files' });
    for (const chip of within(filesGroup).getAllByRole('button')) {
      expect(chip.className).toContain('min-h-[24px]');
    }

    const traceGroup = screen.getByRole('group', { name: 'Related trace steps' });
    for (const chip of within(traceGroup).getAllByRole('button')) {
      expect(chip.className).toContain('min-h-[24px]');
    }
  });
});

describe('AC-2: ARIA Live Regions, Pressed States, Groups & 24px Targets', () => {
  it('CalloutCard MCQ auto-grades with role="status" aria-live="polite" without redundant self-check buttons, and free-text checks expose aria-pressed self-check toggles', () => {
    const { unmount } = render(
      <CalloutCard
        type="callout"
        variant="check"
        checkKind="mcq"
        title="Nonce Validation"
        body="Which check runs first?"
        options={[
          { id: 'opt-a', label: 'Nonce replay check', isCorrect: true, explanation: 'Fast O(1) check.' },
          { id: 'opt-b', label: 'Full cert chain', isCorrect: false, explanation: 'Too expensive.' },
        ]}
      />
    );

    const optABtn = screen.getByRole('button', { name: /Nonce replay check/i });
    const optBBtn = screen.getByRole('button', { name: /Full cert chain/i });
    fireEvent.click(optABtn);
    expect(optABtn.getAttribute('aria-pressed')).toBe('true');
    expect(optBBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: /Check Answer/i }));

    const statusBanner = screen.getByRole('status');
    expect(statusBanner.getAttribute('aria-live')).toBe('polite');
    expect(statusBanner.textContent).toContain('Correct (A)');
    expect(screen.getByText('Verified')).toBeTruthy();

    // Auto-graded MCQs intentionally omit redundant manual Got it / Review again buttons
    expect(screen.queryByRole('button', { name: 'Got it' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Review again' })).toBeNull();

    // Retry / Re-test allows re-attempting and auto-grades an incorrect choice
    fireEvent.click(screen.getByRole('button', { name: /Retry \/ Re-test/i }));
    fireEvent.click(screen.getByRole('button', { name: /Full cert chain/i }));
    fireEvent.click(screen.getByRole('button', { name: /Check Answer/i }));
    expect(screen.getByRole('status').textContent).toContain('Not quite (B)');
    expect(screen.getByText('Review Quiz')).toBeTruthy();

    unmount();

    // Free-text prediction checks retain manual self-check toggles with aria-pressed
    render(
      <CalloutCard
        type="callout"
        variant="check"
        title="Nonce Prediction"
        body="Why run the nonce check before signature verification?"
        answer="It rejects replayed packets in O(1) before expensive crypto."
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reveal answer' }));
    const gotItBtn = screen.getByRole('button', { name: 'Got it' });
    const reviewBtn = screen.getByRole('button', { name: 'Review again' });
    expect(gotItBtn.getAttribute('aria-pressed')).toBe('false');
    expect(reviewBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(gotItBtn);
    expect(gotItBtn.getAttribute('aria-pressed')).toBe('true');
    expect(reviewBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(reviewBtn);
    expect(gotItBtn.getAttribute('aria-pressed')).toBe('false');
    expect(reviewBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('AssumptionsTab and VerificationTab expose role="group" with aria-label on status toggle containers', () => {
    const doc = makeDoc();
    render(
      <>
        <AssumptionsTab
          doc={doc}
          isAuthorMode={true}
          auditingRisks={false}
          fileIndex={makeFileIndex(doc.files)}
          onUpdateDoc={vi.fn()}
          onJumpToAnchor={vi.fn()}
        />
        <VerificationTab
          doc={doc}
          isAuthorMode={true}
          passCount={1}
          failCount={0}
          pendingVerCount={0}
          onUpdateDoc={vi.fn()}
        />
      </>
    );

    const asmGroup = screen.getByRole('group', {
      name: /Verification status for Clocks are skewed by less than 30 seconds/i,
    });
    expect(within(asmGroup).getAllByRole('button')).toHaveLength(3);

    const verGroup = screen.getByRole('group', {
      name: /Verification status for Nonce replay rejection test/i,
    });
    expect(within(verGroup).getAllByRole('button')).toHaveLength(3);
  });
});

describe('AC-3: Pure-React RichProse & Live Log in AI Chat', () => {
  it('AIChatMessages exposes role="log", role="status" thinking indicator, and pure-React RichProse rendering with zero dangerouslySetInnerHTML', () => {
    const messages: ChatMessage[] = [
      {
        id: 'm1',
        role: 'user',
        text: 'Explain the check.',
      },
      {
        id: 'm2',
        role: 'assistant',
        text: [
          'See [Safe Docs](https://example.com/docs) and [Bad Link](javascript:alert(1)).',
          '',
          '```ts',
          'const ok = true;',
          '```',
        ].join('\n'),
      },
    ];

    render(
      <AIChatMessages
        messages={messages}
        busy={true}
        streamingMsgId={null}
        settings={DEFAULT_AI_SETTINGS}
        isAuthorMode={true}
        onSaveReplyToQa={vi.fn()}
        onProposeConceptFromText={vi.fn()}
      />
    );

    const logEl = screen.getByRole('log', { name: 'AI chat messages' });
    expect(logEl.getAttribute('aria-live')).toBe('polite');

    const thinkingStatuses = screen.getAllByRole('status');
    const thinkingEl = thinkingStatuses.find((el) => el.textContent?.includes('Thinking with'));
    expect(thinkingEl).toBeDefined();

    // Safe http(s) link rendered; javascript: link stripped to plain text
    const safeLink = screen.getByRole('link', { name: 'Safe Docs' });
    expect(safeLink.getAttribute('href')).toBe('https://example.com/docs');
    expect(screen.queryByRole('link', { name: 'Bad Link' })).toBeNull();
    expect(logEl.textContent).toContain('Bad Link');

    // RichProse renders fenced code block with copy control
    expect(screen.getByRole('button', { name: 'Copy ts code' })).toBeTruthy();

    // Static check: zero dangerouslySetInnerHTML in AIChatMessages.tsx
    const source = readFileSync(
      resolve(process.cwd(), 'src/components/ai/AIChatMessages.tsx'),
      'utf8'
    );
    expect(source).not.toContain('dangerouslySetInnerHTML');
  });
});

describe('AC-4: Authoring Parity in Q&A, Decisions & Verification', () => {
  it('QAView provides search clear button, 24px compact controls, and non-polluting answerBlock Preview/Edit toggle', () => {
    const doc = makeDoc();
    render(
      <QAView
        doc={doc}
        highlightedQaId={null}
        pendingAnchor={null}
        isAuthorMode={true}
        answeringQaId={null}
        onClearPendingAnchor={vi.fn()}
        onAddQa={vi.fn()}
        onUpdateQa={vi.fn()}
        onDeleteQa={vi.fn()}
        onAskAiToAnswer={vi.fn()}
        onTogglePin={vi.fn()}
        onJumpToAnchor={vi.fn()}
      />
    );

    // Search clear (×) button
    const searchInput = screen.getByRole('textbox', {
      name: 'Search questions, answers, and tags',
    });
    expect(screen.queryByRole('button', { name: 'Clear Q&A search' })).toBeNull();
    fireEvent.change(searchInput, { target: { value: 'nonce' } });
    expect(screen.getByText('Why does handshake check nonce first?')).toBeTruthy();
    expect(screen.queryByText('Can token rotation drop active sockets?')).toBeNull();

    const clearBtn = screen.getByRole('button', { name: 'Clear Q&A search' });
    expect(clearBtn.className).toContain('min-h-[24px]');
    expect(clearBtn.className).toContain('min-w-[24px]');
    fireEvent.click(clearBtn);
    expect((searchInput as HTMLInputElement).value).toBe('');
    expect(screen.getByText('Can token rotation drop active sockets?')).toBeTruthy();

    // AC-2: 24px targets on full-width question-row disclosure button and Expand context button
    const questionToggleBtn = screen.getByRole('button', {
      name: 'Why does handshake check nonce first?',
    });
    expect(questionToggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(questionToggleBtn.className).toContain('min-h-[24px]');
    expect(questionToggleBtn.className).toContain('min-w-[24px]');

    // Shared AnchorCodeSnippet buttons use min-h-[24px] and toggle context cleanly
    const expandContextBtn = screen.getByRole('button', { name: /Expand context/i });
    expect(expandContextBtn.className).toContain('min-h-[24px]');
    expect(expandContextBtn.getAttribute('aria-expanded')).toBe('false');

    const jumpAnchorBtn = screen.getByRole('button', { name: /Jump to L10/i });
    expect(jumpAnchorBtn.className).toContain('min-h-[24px]');

    fireEvent.click(expandContextBtn);
    const collapseContextBtn = screen.getByRole('button', { name: /Collapse context/i });
    expect(collapseContextBtn.getAttribute('aria-expanded')).toBe('true');
    expect(collapseContextBtn.className).toContain('min-h-[24px]');

    // AnswerBlock Preview / Edit toggle in composer with docId={undefined} (no recallStore pollution)
    fireEvent.click(screen.getByRole('button', { name: 'Add Q&A' }));
    fireEvent.click(screen.getByRole('button', { name: /\+ Attach Visual Block/i }));
    const blockTypeSelect = screen.getByRole('combobox', { name: 'Visual block type' });
    fireEvent.change(blockTypeSelect, { target: { value: 'callout' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Block' }));

    const previewBtn = screen.getByRole('button', { name: 'Preview' });
    expect(previewBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(previewBtn);

    const editToggleBtn = screen.getByRole('button', { name: 'Edit' });
    expect(editToggleBtn.getAttribute('aria-pressed')).toBe('true');

    // Interact with the previewed active-recall check and confirm doc's recallStore is untouched
    const revealBtn = screen.getByRole('button', { name: 'Reveal answer' });
    fireEvent.click(revealBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(Object.keys(loadDocRecallMap(doc.id))).toHaveLength(0);

    // Toggle back to Edit mode
    fireEvent.click(editToggleBtn);
    expect(screen.getByRole('button', { name: 'Preview' })).toBeTruthy();
  });

  it('DecisionsTab supports inline editing of context for an existing decision', () => {
    function Harness() {
      const [doc, setDoc] = useState(() => makeDoc());
      return <DecisionsTab doc={doc} isAuthorMode={true} onUpdateDoc={setDoc} />;
    }

    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit decision' }));

    const contextField = screen.getByRole('textbox', { name: 'Decision context' });
    expect((contextField as HTMLTextAreaElement).value).toBe('Initial handshake context');

    fireEvent.change(contextField, {
      target: { value: 'Updated latency & auth constraint' },
    });

    expect((contextField as HTMLTextAreaElement).value).toBe('Updated latency & auth constraint');
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
    expect(screen.getByText('Updated latency & auth constraint')).toBeTruthy();
  });

  it('VerificationTab supports inline editing of kind for an existing verification case', () => {
    function Harness() {
      const [doc, setDoc] = useState(() => makeDoc());
      return (
        <VerificationTab
          doc={doc}
          isAuthorMode={true}
          passCount={1}
          failCount={0}
          pendingVerCount={0}
          onUpdateDoc={setDoc}
        />
      );
    }

    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit verification case' }));

    const kindSelect = screen.getByRole('combobox', { name: 'Verification case kind' });
    expect((kindSelect as HTMLSelectElement).value).toBe('automated');

    fireEvent.change(kindSelect, { target: { value: 'benchmark' } });
    expect((kindSelect as HTMLSelectElement).value).toBe('benchmark');
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
    expect(screen.getByText('benchmark')).toBeTruthy();
  });
});
