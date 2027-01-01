// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClarityDocument, CodeFile } from '@shared/schema';
import { CrossFileImpactGraph } from '@/components/readiness/CrossFileImpactGraph';
import { BlastRadiusTab } from '@/components/readiness/BlastRadiusTab';
import {
  ReviewReadinessView,
  type ReviewSessionState,
} from '@/components/ReviewReadinessView';
import { OverviewView } from '@/components/OverviewView';
import { buildFileIndex } from '@/components/readiness/shared';

afterEach(() => {
  cleanup();
});

function makeImpactDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  const files: CodeFile[] = [
    {
      id: 'f-core',
      path: 'src/auth/tokenValidator.ts',
      language: 'typescript',
      category: 'core',
      status: 'modified',
      additions: 24,
      deletions: 6,
      summary: 'Enforces strict audience and expiry checks on session tokens.',
      lines: [
        { lineNumber: 1, text: "import { loadAuthConfig } from '../config/authConfig';", change: 'added' },
        { lineNumber: 2, text: 'export function validateToken(raw: string): boolean {', change: 'context' },
        { lineNumber: 3, text: '  const cfg = loadAuthConfig();', change: 'added' },
        { lineNumber: 4, text: '  return raw.startsWith(cfg.issuer);', change: 'added' },
        { lineNumber: 5, text: '}', change: 'context' },
      ],
    },
    {
      id: 'f-wiring',
      path: 'src/api/sessionMiddleware.ts',
      language: 'typescript',
      category: 'wiring',
      status: 'modified',
      additions: 14,
      deletions: 3,
      summary: 'Wires tokenValidator into incoming HTTP request middleware.',
      lines: [
        { lineNumber: 1, text: "import { validateToken } from '../auth/tokenValidator';", change: 'added' },
        { lineNumber: 2, text: 'export function requireSession(header: string) {', change: 'context' },
        { lineNumber: 3, text: '  if (!validateToken(header)) throw new Error("401");', change: 'added' },
        { lineNumber: 4, text: '}', change: 'context' },
      ],
    },
    {
      id: 'f-config',
      path: 'src/config/authConfig.ts',
      language: 'typescript',
      category: 'config',
      status: 'modified',
      additions: 8,
      deletions: 2,
      summary: 'Configures token issuer and clock skew tolerance.',
      lines: [
        { lineNumber: 1, text: 'export function loadAuthConfig() {', change: 'context' },
        { lineNumber: 2, text: '  return { issuer: "clarity-auth", skewSec: 30 };', change: 'added' },
        { lineNumber: 3, text: '}', change: 'context' },
      ],
    },
    {
      id: 'f-test',
      path: 'tests/tokenValidator.test.ts',
      language: 'typescript',
      category: 'test',
      status: 'added',
      additions: 32,
      deletions: 0,
      summary: 'Unit tests for tokenValidator expiry and issuer enforcement.',
      lines: [
        { lineNumber: 1, text: "import { validateToken } from '../src/auth/tokenValidator';", change: 'added' },
        { lineNumber: 2, text: 'test("rejects invalid issuer", () => expect(validateToken("bad")).toBe(false));', change: 'added' },
      ],
    },
  ];

  return {
    schemaVersion: '1.0',
    id: 'impact-graph-doc-1',
    title: 'Strict Token Audience Validation',
    summary: 'Hardens token validation across auth core, HTTP middleware, config, and tests.',
    createdAt: '2026-02-01T00:00:00.000Z',
    updatedAt: '2026-02-01T00:00:00.000Z',
    author: 'alex',
    vcs: {
      type: 'git',
      changelistId: 'PR #404',
      branchOrStream: 'feat/strict-token-aud',
      stats: { filesChanged: 4, additions: 78, deletions: 11 },
    },
    files,
    conceptProposals: [],
    concepts: [
      {
        id: 'c-auth',
        title: 'Token Audience Enforcement',
        category: 'Security',
        difficulty: 'foundational',
        tldr: 'Every token must match the configured issuer before reaching handlers.',
        whyItMattersHere: 'Prevents cross-tenant token replay.',
        relatedFiles: ['src/auth/tokenValidator.ts', 'src/api/sessionMiddleware.ts'],
        blocks: [],
      },
    ],
    traces: [],
    changeMap: {
      summary: 'Auth validation spans core validator, middleware wiring, config, and test suite.',
      blastRadius: 'high',
      subsystems: ['Auth Core', 'HTTP Middleware', 'Config'],
      boundaries: [
        {
          id: 'bnd-auth-mw',
          from: 'HTTP Middleware',
          to: 'Auth Core',
          protocol: 'validateToken()',
          riskNote: 'Clock skew mismatch can lock out valid sessions.',
          severity: 'high',
          fileIds: ['f-core', 'f-wiring'],
        },
      ],
    },
    assumptions: [
      {
        id: 'a-high-1',
        statement: 'Clock skew tolerance of 30s covers all regional auth nodes.',
        severity: 'high',
        status: 'flagged',
        anchor: {
          fileId: 'f-core',
          filePath: 'src/auth/tokenValidator.ts',
          startLine: 3,
          endLine: 4,
          label: 'tokenValidator.ts:3-4',
        },
      },
    ],
    decisions: [],
    verification: {
      summary: 'Unit suite passing.',
      cases: [
        {
          id: 'v-1',
          title: 'Rejects forged issuer',
          kind: 'unit',
          status: 'pass',
        },
      ],
    },
    qa: [],
    revisions: [],
    ...overrides,
  };
}

function makeSession(overrides: Partial<ReviewSessionState> = {}): ReviewSessionState {
  return {
    verdict: 'comment',
    exportFormat: 'github',
    reviewerNotes: '',
    checkedFileIds: ['f-wiring'],
    needsFollowUpFileIds: ['f-config'],
    checkedConceptIds: [],
    ...overrides,
  };
}

describe('CrossFileImpactGraph', () => {
  it('groups files into Core Logic, Wiring & Headers, Config, and Tests columns and renders cross-file SVG edges', () => {
    const doc = makeImpactDoc();
    const onJumpToFile = vi.fn();

    render(<CrossFileImpactGraph doc={doc} onJumpToFile={onJumpToFile} />);

    const svg = screen.getByRole('group', { name: /Cross-file impact graph with 4 changed files/i });
    expect(svg.tagName.toLowerCase()).toBe('svg');

    // Layer column headers
    expect(svg.textContent).toContain('CORE LOGIC (1)');
    expect(svg.textContent).toContain('WIRING & HEADERS (1)');
    expect(svg.textContent).toContain('CONFIG (1)');
    expect(svg.textContent).toContain('TESTS (1)');

    // Each file node carries its expected layer attribute
    const coreNode = svg.querySelector('[data-file-node="f-core"]');
    const wiringNode = svg.querySelector('[data-file-node="f-wiring"]');
    const configNode = svg.querySelector('[data-file-node="f-config"]');
    const testNode = svg.querySelector('[data-file-node="f-test"]');
    expect(coreNode?.getAttribute('data-layer')).toBe('core');
    expect(wiringNode?.getAttribute('data-layer')).toBe('wiring');
    expect(configNode?.getAttribute('data-layer')).toBe('config');
    expect(testNode?.getAttribute('data-layer')).toBe('test');

    // Directed import edges (marker-end) and related cross-file paths are rendered
    const edgePaths = svg.querySelectorAll('g[aria-hidden="true"] > path');
    expect(edgePaths.length).toBeGreaterThanOrEqual(2);
    const directedImportEdges = svg.querySelectorAll('g[aria-hidden="true"] > path[marker-end]');
    expect(directedImportEdges.length).toBeGreaterThanOrEqual(1);
  });

  it('renders risk-heat rings, risk badges, and reviewed / needs-follow-up status indicators', () => {
    const doc = makeImpactDoc();
    const checkedFileIds = new Set(['f-wiring']);
    const needsFollowUpFileIds = new Set(['f-config']);

    render(
      <CrossFileImpactGraph
        doc={doc}
        checkedFileIds={checkedFileIds}
        needsFollowUpFileIds={needsFollowUpFileIds}
        onJumpToFile={vi.fn()}
      />
    );

    const svg = screen.getByRole('group', { name: /Cross-file impact graph/i });

    // f-core has 1 flagged high-severity assumption + 1 high-severity boundary => 1 TODO · 1 open
    const coreNode = svg.querySelector('[data-file-node="f-core"]') as SVGGElement;
    expect(coreNode.getAttribute('data-risk-count')).toBe('2');
    expect(coreNode.textContent).toContain('1 TODO · 1 open');
    expect(coreNode.querySelector('polygon')).toBeTruthy();
    // Risk-heat ring rect has fill="none" and danger stroke around node bounds
    const riskRing = coreNode.querySelector('rect[fill="none"][stroke="var(--cc-danger)"]');
    expect(riskRing).toBeTruthy();

    // f-wiring is reviewed
    const wiringNode = svg.querySelector('[data-file-node="f-wiring"]') as SVGGElement;
    expect(wiringNode.getAttribute('aria-label')).toContain('Reviewed');
    expect(wiringNode.querySelector('circle[fill="var(--cc-positive-soft)"]')).toBeTruthy();

    // f-config is marked needs-follow-up
    const configNode = svg.querySelector('[data-file-node="f-config"]') as SVGGElement;
    expect(configNode.getAttribute('aria-label')).toContain('Follow-up');
    expect(configNode.querySelector('circle[fill="var(--cc-signal-soft)"]')).toBeTruthy();

    // Focusing a node updates the live status bar with risk and triage status
    fireEvent.focus(coreNode);
    const liveBar = screen.getByRole('status');
    expect(liveBar.textContent).toContain('src/auth/tokenValidator.ts');
    expect(liveBar.textContent).toContain('2 critical risks');
  });

  it('calls onJumpToFile on SVG node click and on Enter / Space key press', () => {
    const doc = makeImpactDoc();
    const onJumpToFile = vi.fn();

    render(<CrossFileImpactGraph doc={doc} onJumpToFile={onJumpToFile} />);

    const svg = screen.getByRole('group', { name: /Cross-file impact graph/i });
    const coreNode = svg.querySelector('[data-file-node="f-core"]') as SVGGElement;
    const wiringNode = svg.querySelector('[data-file-node="f-wiring"]') as SVGGElement;
    const testNode = svg.querySelector('[data-file-node="f-test"]') as SVGGElement;

    fireEvent.click(coreNode);
    expect(onJumpToFile).toHaveBeenNthCalledWith(1, 'f-core');

    fireEvent.focus(wiringNode);
    fireEvent.keyDown(wiringNode, { key: 'Enter' });
    expect(onJumpToFile).toHaveBeenNthCalledWith(2, 'f-wiring');

    fireEvent.focus(testNode);
    fireEvent.keyDown(testNode, { key: ' ' });
    expect(onJumpToFile).toHaveBeenNthCalledWith(3, 'f-test');

    // Escape clears active focus/hover status without navigating
    fireEvent.keyDown(testNode, { key: 'Escape' });
    expect(onJumpToFile).toHaveBeenCalledTimes(3);
  });

  it('switches to the accessible Table view with file rows, layer, risk count, triage status, related files, and Open in Diff buttons', () => {
    const doc = makeImpactDoc();
    const onJumpToFile = vi.fn();

    render(
      <CrossFileImpactGraph
        doc={doc}
        checkedFileIds={new Set(['f-wiring'])}
        needsFollowUpFileIds={new Set(['f-config'])}
        onJumpToFile={onJumpToFile}
      />
    );

    const tableToggle = screen.getByRole('button', { name: 'Table' });
    fireEvent.click(tableToggle);
    expect(tableToggle.getAttribute('aria-pressed')).toBe('true');

    const table = screen.getByRole('table');
    const tbody = table.querySelector('tbody') as HTMLTableSectionElement;
    const rows = within(tbody).getAllByRole('row');
    expect(rows).toHaveLength(4);

    // Column headers present
    expect(within(table).getByRole('columnheader', { name: 'Layer' })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'File' })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'Critical Risks' })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'Status' })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'Related Files' })).toBeTruthy();

    const findRowByFileName = (fileName: string) =>
      rows.find((r) => {
        const fileCell = within(r).getAllByRole('cell')[1];
        return fileCell?.textContent?.includes(fileName);
      });

    // Check core file row details & Open in Diff button
    const coreRow = findRowByFileName('tokenValidator.ts');
    expect(coreRow).toBeTruthy();
    expect(coreRow?.textContent).toContain('Core');
    expect(coreRow?.textContent).toContain('2');
    expect(coreRow?.textContent).toContain('Unreviewed');
    expect(coreRow?.textContent).toContain('sessionMiddleware');

    // Check reviewed and follow-up triage statuses appear in their rows
    const wiringRow = findRowByFileName('sessionMiddleware.ts');
    expect(wiringRow?.textContent).toContain('Reviewed');
    const configRow = findRowByFileName('authConfig.ts');
    expect(configRow?.textContent).toContain('Follow-up');

    // Clicking "Open in Diff" calls onJumpToFile with the matching file id
    const openCoreBtn = within(coreRow!).getByRole('button', {
      name: /Open tokenValidator\.ts in Diff Browser/i,
    });
    fireEvent.click(openCoreBtn);
    expect(onJumpToFile).toHaveBeenCalledWith('f-core');
  });

  it('orients directed import arrows from importer to imported file even when Wiring imports Core right-to-left', () => {
    const doc = makeImpactDoc();
    render(<CrossFileImpactGraph doc={doc} onJumpToFile={vi.fn()} />);

    const svg = screen.getByRole('group', { name: /Cross-file impact graph/i });
    const coreNode = svg.querySelector('[data-file-node="f-core"]') as SVGGElement;
    const wiringNode = svg.querySelector('[data-file-node="f-wiring"]') as SVGGElement;

    // Extract node card body rect coordinates (rx="10")
    const coreBody = coreNode.querySelector('rect[rx="10"]') as SVGRectElement;
    const wiringBody = wiringNode.querySelector('rect[rx="10"]') as SVGRectElement;
    const coreX = Number(coreBody.getAttribute('x'));
    const coreW = Number(coreBody.getAttribute('width'));
    const wiringX = Number(wiringBody.getAttribute('x'));

    // Wiring column sits to the right of Core column
    expect(wiringX).toBeGreaterThan(coreX + coreW);

    // f-wiring (sessionMiddleware.ts) imports f-core (tokenValidator.ts)
    const importEdge = svg.querySelector(
      'g[aria-hidden="true"] > path[data-relation="imports"][data-edge-from="f-wiring"][data-edge-to="f-core"]'
    ) as SVGPathElement;
    expect(importEdge).toBeTruthy();
    expect(importEdge.getAttribute('marker-end')).toBeTruthy();

    const d = importEdge.getAttribute('d') ?? '';
    const match = d.match(
      /^M\s+([0-9.-]+)\s+[0-9.-]+\s+C\s+[0-9.-]+\s+[0-9.-]+,\s+[0-9.-]+\s+[0-9.-]+,\s+([0-9.-]+)\s+[0-9.-]+$/
    );
    expect(match).toBeTruthy();

    const startX = Number(match![1]);
    const endX = Number(match![2]);

    // Starts at Wiring node's left edge and points right-to-left into Core node's right edge
    expect(startX).toBe(wiringX);
    expect(endX).toBe(coreX + coreW + 6);
    expect(startX).toBeGreaterThan(endX);
  });

  it('renders a graceful empty state when doc.files is empty', () => {
    const emptyDoc = makeImpactDoc({
      files: [],
      vcs: {
        type: 'git',
        changelistId: 'PR #405',
        stats: { filesChanged: 0, additions: 0, deletions: 0 },
      },
    });

    render(<CrossFileImpactGraph doc={emptyDoc} onJumpToFile={vi.fn()} />);

    expect(screen.getByText('No changed files to map')).toBeTruthy();
    expect(screen.queryByRole('group', { name: /Cross-file impact graph/i })).toBeNull();
  });
});

describe('CrossFileImpactGraph mounted integration', () => {
  it('mounts inside BlastRadiusTab and ReviewReadinessView and navigates via onJumpToFile', () => {
    const doc = makeImpactDoc();
    const onJumpToFile = vi.fn();

    // Direct BlastRadiusTab mount
    const { unmount } = render(
      <BlastRadiusTab
        doc={doc}
        isAuthorMode={false}
        fileIndex={buildFileIndex(doc.files)}
        checkedFileIds={new Set(['f-wiring'])}
        needsFollowUpFileIds={new Set(['f-config'])}
        onUpdateDoc={vi.fn()}
        onJumpToFile={onJumpToFile}
      />
    );

    expect(screen.getByText('Cross-File Dependency & Impact Map')).toBeTruthy();
    const impactSection = screen.getByLabelText('Cross-File Impact Graph');
    const coreNode = impactSection.querySelector('[data-file-node="f-core"]') as SVGGElement;
    expect(coreNode).toBeTruthy();
    fireEvent.click(coreNode);
    expect(onJumpToFile).toHaveBeenCalledWith('f-core');

    // Verify reviewed & follow-up props flowed into BlastRadiusTab's graph
    const wiringNode = impactSection.querySelector('[data-file-node="f-wiring"]') as SVGGElement;
    const configNode = impactSection.querySelector('[data-file-node="f-config"]') as SVGGElement;
    expect(wiringNode.getAttribute('aria-label')).toContain('Reviewed');
    expect(configNode.getAttribute('aria-label')).toContain('Follow-up');

    unmount();

    // Mounted through ReviewReadinessView with reviewSession
    const onJumpFromReadiness = vi.fn();
    render(
      <ReviewReadinessView
        doc={doc}
        isAuthorMode={false}
        auditingRisks={false}
        reviewSession={makeSession()}
        onUpdateReviewSession={vi.fn()}
        onUpdateDoc={vi.fn()}
        onJumpToAnchor={vi.fn()}
        onJumpToFile={onJumpFromReadiness}
        onJumpToQa={vi.fn()}
      />
    );

    const readinessImpact = screen.getByLabelText('Cross-File Impact Graph');
    const readinessConfigNode = readinessImpact.querySelector(
      '[data-file-node="f-config"]'
    ) as SVGGElement;
    expect(readinessConfigNode.getAttribute('aria-label')).toContain('Follow-up');
    fireEvent.click(readinessConfigNode);
    expect(onJumpFromReadiness).toHaveBeenCalledWith('f-config');
  });

  it('omits duplicate Cross-File Impact Preview from OverviewView, reflects reviewSession triage in Footprint, and navigates via onJumpToFile and Full Change Map -> onOpenAudit', () => {
    const doc = makeImpactDoc();
    const onJumpToFile = vi.fn();
    const onOpenAudit = vi.fn();

    render(
      <OverviewView
        doc={doc}
        isAuthorMode={false}
        reviewSession={makeSession()}
        onStartTrace={vi.fn()}
        onJumpToFile={onJumpToFile}
        onOpenConcepts={vi.fn()}
        onOpenFlowGraph={vi.fn()}
        onOpenAudit={onOpenAudit}
        onOpenQa={vi.fn()}
        onOpenAi={vi.fn()}
      />
    );

    // Duplicate Cross-File Impact Preview card was removed from OverviewView
    expect(screen.queryByLabelText('Cross-File Impact Preview')).toBeNull();
    expect(screen.queryByLabelText('Cross-File Impact Graph')).toBeNull();

    // OverviewFootprintCard reflects reviewSession triage sets and links to files & full Change Map
    const footprintCard = screen.getByTestId('overview-guided-reading-path');
    expect(footprintCard.textContent).toContain('1/4 reviewed');

    const wiringBtn = within(footprintCard).getByRole('button', {
      name: /sessionMiddleware\.ts/i,
    });
    expect(within(wiringBtn).getByLabelText('Reviewed')).toBeTruthy();

    const configBtn = within(footprintCard).getByRole('button', {
      name: /authConfig\.ts/i,
    });
    expect(configBtn.textContent).toContain('Follow-up');

    fireEvent.click(wiringBtn);
    expect(onJumpToFile).toHaveBeenCalledWith('f-wiring');

    const fullChangeMapBtn = within(footprintCard).getByRole('button', {
      name: /Full Change Map/i,
    });
    fireEvent.click(fullChangeMapBtn);
    expect(onOpenAudit).toHaveBeenCalledWith('change-map');
  });
});
