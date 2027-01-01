// @vitest-environment happy-dom
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  AISettings,
  ClarityDocument,
  CodeFile,
  CodeLine,
  DebugTrace,
  TraceStep,
} from '@shared/schema';
import { DEFAULT_AI_SETTINGS, getProviderDisplayLabel } from '@/lib/aiClient';
import { TAB_LABELS, type TabId } from '@/lib/workspaceShell';
import { App } from '@/App';
import { AIAgentDrawer, type BridgeTools } from '@/components/AIAgentDrawer';
import { ConceptsView } from '@/components/ConceptsView';
import { PresentationMode } from '@/components/PresentationMode';
import { FlowTreeView } from '@/components/flow/FlowTreeView';
import type { CallTreeNode } from '@/components/flow/flowTypes';
import { CodeViewport } from '@/components/debugger/CodeViewport';
import { highlightSearchInHtml } from '@/components/debugger/codeViewportHelpers';
import {
  computeFlowLayout,
  FLOW_GEOMETRY,
  hasFlowPillCollision,
  type FlowRect,
  type InteractiveFlowStage,
} from '@/components/learning/flowLayout';
import { TraceStepSlide } from '@/components/presentation/TraceStepSlide';
import { RevisionsTab } from '@/components/readiness/RevisionsTab';
import type { FileIndex, ReviewSessionState } from '@/components/readiness/types';
import { ConfirmDialog } from '@/components/readiness/ConfirmDialog';
import {
  SkipToContentLink,
  StandaloneHeaderToolbar,
  WorkspaceFooter,
  WorkspaceNavTabs,
} from '@/components/shell';
import { terminateChildGracefully, type TerminatableChild } from '../server/cliRunner';
import { fetchSafeGitHubText, HttpError } from '../server/security';

const execFileAsync = promisify(execFile);
const CLI_BIN_PATH = path.resolve(process.cwd(), 'cli/bin.mjs');

const OFFLINE_BRIDGE_TOOLS: BridgeTools = {
  git: false,
  p4: false,
  gh: false,
  claude: false,
  codex: false,
  gemini: false,
};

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

function makeFixtureDoc(overrides: Partial<ClarityDocument> = {}): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'round2-fixture-doc',
    title: 'Dash Movement & State Guards',
    summary: 'Validates dash velocity clamping, net sync, and verification coverage.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alice',
    vcs: {
      type: 'perforce',
      changelistId: 'CL #9402',
      branchOrStream: '//Game/Main',
      stats: { filesChanged: 1, additions: 4, deletions: 1 },
    },
    files: [
      {
        id: 'file-dash',
        path: 'Source/Movement/DashController.cpp',
        language: 'cpp',
        category: 'core',
        status: 'modified',
        additions: 4,
        deletions: 1,
        lines: [
          {
            lineNumber: 1,
            text: 'void UDashController::RequestDash(FVector Dir) {',
            change: 'context',
          },
          {
            lineNumber: 2,
            oldLineNumber: 2,
            text: '  DashVelocity = Dir * 1200.f; // legacy unguarded velocity vector calculation that is intentionally long for horizontal scroll testing',
            change: 'removed',
          },
          {
            lineNumber: 2,
            text: '  if (Dir.IsNearlyZero()) return;',
            change: 'added',
          },
          {
            lineNumber: 3,
            text: '  DashVelocity = Dir.GetSafeNormal() * 1200.f;',
            change: 'added',
          },
          {
            lineNumber: 4,
            text: '  bWantsDash = true;',
            change: 'added',
          },
          {
            lineNumber: 5,
            text: '  CommitDashState();',
            change: 'context',
          },
          {
            lineNumber: 6,
            text: '}',
            change: 'context',
          },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [
      {
        id: 'concept-guard',
        title: 'Zero-Vector Input Guard',
        category: 'Movement',
        difficulty: 'foundational',
        tldr: 'Prevents NaN velocity on empty input.',
        whyItMattersHere: 'Protects replicated physics.',
        relatedFiles: ['DashController.cpp'],
        blocks: [
          {
            type: 'callout',
            variant: 'check',
            title: 'Active-Recall Check',
            body: 'What happens if Dir is near zero before normalization?',
          },
          {
            type: 'mental-model',
            title: 'Safety Clamp Analogy',
            analogy: 'Like a circuit breaker that trips before normalizing zero.',
            explanation: 'Returns early before dividing by zero vector length.',
            keyInsight: 'Guard before dividing by vector length.',
          },
        ],
      },
    ],
    traces: [
      {
        id: 'trace-main',
        title: 'Dash Happy Path',
        badge: 'Happy Path',
        description: 'Client requests dash and commits state.',
        steps: [
          {
            id: 'step-1',
            title: 'Guard Input Direction',
            phase: 'Validate',
            fileId: 'file-dash',
            startLine: 2,
            endLine: 3,
            narrative: 'Rejects near-zero input before normalizing.',
            whyThisMatters: 'Avoids NaN propagation.',
            callStack: [
              {
                fn: 'UDashController::RequestDash',
                fileId: 'file-dash',
                fileName: 'DashController.cpp',
                line: 2,
              },
            ],
            watches: [],
          },
          {
            id: 'step-2',
            title: 'Commit Dash State',
            phase: 'Commit',
            fileId: 'file-dash',
            startLine: 4,
            endLine: 5,
            narrative: 'Commits dash active flag.',
            whyThisMatters: 'Propagates replicated state.',
            callStack: [
              {
                fn: 'UDashController::RequestDash',
                fileId: 'file-dash',
                fileName: 'DashController.cpp',
                line: 4,
              },
            ],
            watches: [],
          },
        ],
      },
    ],
    qa: [],
    verification: {
      summary: 'Automated and manual movement checks.',
      cases: [
        {
          id: 'ver-1',
          name: 'Zero-vector dash input does not produce NaN velocity',
          kind: 'automated',
          status: 'pending',
          result: 'Pending verification run.',
        },
      ],
    },
    presentation: [
      {
        id: 'slide-overview',
        kind: 'overview',
        title: 'Overview Slide',
        subtitle: 'Summary',
        enabled: true,
      },
      {
        id: 'slide-step-1',
        kind: 'trace-step',
        title: 'Live Trace: Guard Input',
        refId: 'step-1',
        traceId: 'trace-main',
        enabled: true,
      },
    ],
    ...overrides,
  };
}

function rectsOverlap(a: FlowRect, b: FlowRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function makeMockTerminatableChild(): TerminatableChild & EventEmitter & {
  killMock: ReturnType<typeof vi.fn>;
} {
  const emitter = new EventEmitter();
  const child = emitter as unknown as TerminatableChild &
    EventEmitter & { killMock: ReturnType<typeof vi.fn> };
  child.killed = false;
  child.exitCode = null;
  child.signalCode = null;
  const killMock = vi.fn((signal?: NodeJS.Signals | number) => {
    if (signal === 'SIGTERM' || signal === 'SIGKILL' || signal === undefined) {
      // Real Node ChildProcess sets `killed = true` immediately on SIGTERM even if the child hangs.
      child.killed = true;
    }
    return true;
  });
  child.killMock = killMock;
  child.kill = killMock as unknown as TerminatableChild['kill'];
  return child;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = '';
});

describe('Round 2 RTL integration & regression coverage', () => {
  describe('1. AIAgentDrawer direct RTL integration', () => {
    it('switches provider in settings, sends a demo prompt, and gates Clear Chat behind ConfirmDialog', async () => {
      const doc = makeFixtureDoc({ id: 'ai-drawer-test-doc' });
      const updatedSettingsLog: AISettings[] = [];

      function Harness() {
        const [settings, setSettings] = useState<AISettings>({
          ...DEFAULT_AI_SETTINGS,
          provider: 'demo',
        });
        return (
          <AIAgentDrawer
            open
            doc={doc}
            settings={settings}
            bridgeOnline={false}
            bridgeTools={OFFLINE_BRIDGE_TOOLS}
            isAuthorMode
            queuedPrompt={null}
            onClose={() => {}}
            onUpdateSettings={(next) => {
              updatedSettingsLog.push(next);
              setSettings(next);
            }}
            onSaveReplyToQa={() => {}}
            onProposeConceptFromText={() => {}}
            onPromoteRisk={() => {}}
            onScanProposals={() => {}}
          />
        );
      }

      render(<Harness />);

      const drawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });
      expect(drawer).toBeTruthy();
      expect(within(drawer).getByText('Offline Demo')).toBeTruthy();

      // Open provider/settings panel and switch provider, then return to demo
      const settingsBtn = within(drawer).getByRole('button', {
        name: 'Configure AI provider and model',
      });
      fireEvent.click(settingsBtn);

      const providerSelect = within(drawer).getByLabelText('Provider') as HTMLSelectElement;
      expect(providerSelect.value).toBe('demo');

      fireEvent.change(providerSelect, { target: { value: 'openai-compatible' } });
      expect(updatedSettingsLog[0]?.provider).toBe('openai-compatible');
      expect(updatedSettingsLog[0]?.baseUrl).toBe('https://api.openai.com/v1');

      fireEvent.change(providerSelect, { target: { value: 'demo' } });
      expect(updatedSettingsLog[updatedSettingsLog.length - 1]?.provider).toBe('demo');

      // Close settings panel and send a prompt in demo mode
      fireEvent.click(settingsBtn);

      const promptInput = within(drawer).getByLabelText('Ask AI prompt');
      fireEvent.change(promptInput, {
        target: { value: 'Explain the edge case in DashController.cpp' },
      });

      const sendBtn = within(drawer).getByRole('button', { name: 'Send message to AI' });
      fireEvent.click(sendBtn);

      expect(
        await within(drawer).findByText('Explain the edge case in DashController.cpp')
      ).toBeTruthy();

      // Wait for demo assistant reply to finish streaming (Clear button becomes enabled when done)
      const clearBtn = within(drawer).getByRole('button', {
        name: 'Clear chat thread',
      }) as HTMLButtonElement;
      await waitFor(
        () => {
          expect(clearBtn.disabled).toBe(false);
          expect(within(drawer).getByText(/Save to Q&A/i)).toBeTruthy();
        },
        { timeout: 3000 }
      );

      // Clicking Clear opens ConfirmDialog (role="alertdialog") and cancelling preserves messages
      fireEvent.click(clearBtn);
      const cancelDialog = screen.getByRole('alertdialog');
      expect(within(cancelDialog).getByText('Clear AI chat history?')).toBeTruthy();
      fireEvent.click(within(cancelDialog).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(within(drawer).getByText('Explain the edge case in DashController.cpp')).toBeTruthy();

      // Re-opening Clear and confirming clears the user prompt and assistant reply
      fireEvent.click(clearBtn);
      const confirmDialog = screen.getByRole('alertdialog');
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Clear Chat' }));

      await waitFor(() => {
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(
          within(drawer).queryByText('Explain the edge case in DashController.cpp')
        ).toBeNull();
        expect(clearBtn.disabled).toBe(true);
      });
    });
  });

  describe('2. Top-level App and Standalone shell RTL integration', () => {
    it('mounts <App /> with skip link, #main-content, workspace tabs, and lazy AIAgentDrawer', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response(JSON.stringify({ ok: false }), { status: 503 }));

      render(<App />);

      // SkipToContentLink points to #main-content
      const skipLink = screen.getByRole('link', { name: 'Skip to main content' });
      expect(skipLink.getAttribute('href')).toBe('#main-content');

      // <main id="main-content"> exists and is programmatically focusable
      const mainLandmark = document.getElementById('main-content');
      expect(mainLandmark).not.toBeNull();
      expect(mainLandmark?.tagName).toBe('MAIN');
      expect(mainLandmark?.getAttribute('tabindex')).toBe('-1');

      // Primary workspace tabs render inside tablist
      const tablists = screen.getAllByRole('tablist', { name: 'Primary views' });
      expect(tablists.length).toBeGreaterThanOrEqual(1);
      const desktopTablist = tablists[0];
      expect(within(desktopTablist).getByRole('tab', { name: /Overview/i })).toBeTruthy();
      expect(within(desktopTablist).getByRole('tab', { name: /Concepts/i })).toBeTruthy();
      expect(within(desktopTablist).getByRole('tab', { name: /^Flow$/i })).toBeTruthy();
      expect(within(desktopTablist).getByRole('tab', { name: /Debugger/i })).toBeTruthy();
      expect(within(desktopTablist).getByRole('tab', { name: /Audit/i })).toBeTruthy();
      expect(within(desktopTablist).getByRole('tab', { name: /Q&A/i })).toBeTruthy();

      // AIAgentDrawer is NOT mounted until opened
      expect(screen.queryByRole('dialog', { name: 'Interactive AI Agent' })).toBeNull();

      // Opening Ask AI mounts the lazy AIAgentDrawer
      const toggleAiBtn = screen.getByRole('button', { name: 'Toggle Ask AI drawer' });
      fireEvent.click(toggleAiBtn);

      const aiDialog = await screen.findByRole('dialog', { name: 'Interactive AI Agent' });
      expect(aiDialog).toBeTruthy();
      expect(fetchSpy).toHaveBeenCalled();
    });

    it('renders standalone shell controls (SkipToContentLink, WorkspaceNavTabs, StandaloneHeaderToolbar, StandaloneExportMenu, lazy AIAgentDrawer)', () => {
      const doc = makeFixtureDoc({ id: 'standalone-shell-doc' });
      const onExportReviewPatch = vi.fn();
      const onDownloadClarityJson = vi.fn();
      const onConfirmResetNotes = vi.fn();

      function StandaloneShellHarness({ initialHasOverlay }: { initialHasOverlay: boolean }) {
        const [activeTab, setActiveTab] = useState<TabId>('overview');
        const [exportMenuOpen, setExportMenuOpen] = useState(false);
        const [hasLocalOverlay, setHasLocalOverlay] = useState(initialHasOverlay);
        const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
        const [aiOpen, setAiOpen] = useState(false);
        const [aiEverOpened, setAiEverOpened] = useState(false);
        const [aiSettings, setAiSettings] = useState<AISettings>({
          ...DEFAULT_AI_SETTINGS,
          provider: 'demo',
        });

        const toggleAi = () => {
          setAiOpen((prev) => {
            const next = !prev;
            if (next) setAiEverOpened(true);
            return next;
          });
        };

        return (
          <div>
            <SkipToContentLink targetId="main-content" />
            <header>
              <WorkspaceNavTabs
                variant="desktop"
                activeTab={activeTab}
                tabBadges={{ overview: 0, concepts: 1, flow: 0, debugger: 0, audit: 2, qa: 1 }}
                onSelectTab={setActiveTab}
              />
              <StandaloneHeaderToolbar
                theme="dark"
                aiOpen={aiOpen}
                aiProviderLabel={getProviderDisplayLabel(aiSettings)}
                exportMenuOpen={exportMenuOpen}
                hasLocalOverlay={hasLocalOverlay}
                onExportMenuOpenChange={setExportMenuOpen}
                onOpenPalette={() => {}}
                onToggleTheme={() => {}}
                onExportReviewPatch={onExportReviewPatch}
                onDownloadClarityJson={onDownloadClarityJson}
                onRequestResetLocalNotes={() => setResetConfirmOpen(true)}
                onOpenPresent={() => {}}
                onToggleAi={toggleAi}
              />
            </header>
            <main id="main-content" tabIndex={-1}>
              <div role="tabpanel" id={`nav-panel-${activeTab}`}>
                Active tab: {TAB_LABELS[activeTab]}
              </div>
            </main>
            <WorkspaceFooter
              statusLabel="Standalone Briefing"
              statusActive
              aiProviderLabel={getProviderDisplayLabel(aiSettings)}
              persistenceLabel={
                hasLocalOverlay ? 'Local reviewer notes saved' : 'Review progress saved locally'
              }
            />
            {(aiOpen || aiEverOpened) && (
              <AIAgentDrawer
                open={aiOpen}
                doc={doc}
                settings={aiSettings}
                bridgeOnline={false}
                bridgeTools={OFFLINE_BRIDGE_TOOLS}
                isAuthorMode={false}
                queuedPrompt={null}
                onClose={() => setAiOpen(false)}
                onUpdateSettings={setAiSettings}
                onSaveReplyToQa={() => {}}
                onProposeConceptFromText={() => {}}
                onPromoteRisk={() => {}}
                onScanProposals={() => {}}
              />
            )}
            <ConfirmDialog
              open={resetConfirmOpen}
              title="Reset local reviewer notes?"
              description="Clears local reviewer edits."
              confirmLabel="Reset Local Notes"
              cancelLabel="Cancel"
              tone="danger"
              onCancel={() => setResetConfirmOpen(false)}
              onConfirm={() => {
                setResetConfirmOpen(false);
                setHasLocalOverlay(false);
                onConfirmResetNotes();
              }}
            />
          </div>
        );
      }

      render(<StandaloneShellHarness initialHasOverlay />);

      // Skip link targets #main-content
      const skipLink = screen.getByRole('link', { name: 'Skip to main content' });
      expect(skipLink.getAttribute('href')).toBe('#main-content');
      expect(document.getElementById('main-content')).not.toBeNull();

      // WorkspaceNavTabs updates active tab panel
      fireEvent.click(screen.getByRole('tab', { name: /Concepts/i }));
      expect(screen.getByRole('tabpanel').textContent).toContain('Concepts');

      // Lazy AI drawer is not mounted initially
      expect(screen.queryByRole('dialog', { name: 'Interactive AI Agent' })).toBeNull();

      // Open StandaloneExportMenu and exercise Download .clarity.json + Reset Local Notes
      const exportTrigger = screen.getByRole('button', {
        name: 'Export briefing or reviewer feedback',
      });
      fireEvent.click(exportTrigger);

      const menu = screen.getByRole('menu', { name: 'Standalone export and local notes options' });
      const downloadClarityItem = within(menu).getByRole('menuitem', {
        name: /Download original briefing \(\.clarity\.json\)/i,
      });
      fireEvent.click(downloadClarityItem);
      expect(onDownloadClarityJson).toHaveBeenCalledTimes(1);

      // Re-open menu and trigger Reset Local Notes -> ConfirmDialog
      fireEvent.click(exportTrigger);
      const resetItem = screen.getByRole('menuitem', { name: /Reset Local Notes/i });
      expect((resetItem as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(resetItem);

      const resetDialog = screen.getByRole('alertdialog');
      expect(within(resetDialog).getByText('Reset local reviewer notes?')).toBeTruthy();
      fireEvent.click(within(resetDialog).getByRole('button', { name: 'Reset Local Notes' }));
      expect(onConfirmResetNotes).toHaveBeenCalledTimes(1);

      // After reset, Reset Local Notes menu item is disabled
      fireEvent.click(exportTrigger);
      const disabledResetItem = screen.getByRole('menuitem', {
        name: /Reset Local Notes/i,
      }) as HTMLButtonElement;
      expect(disabledResetItem.disabled).toBe(true);

      // Opening Ask AI lazily mounts the drawer
      fireEvent.click(screen.getByRole('button', { name: 'Toggle Ask AI drawer' }));
      expect(screen.getByRole('dialog', { name: 'Interactive AI Agent' })).toBeTruthy();
    });
  });

  describe('3. RevisionsTab verification-only .review.json upload', () => {
    it('merges a .review.json patch containing only verificationUpdates and addedVerificationCases (no qa array)', async () => {
      const initialDoc = makeFixtureDoc({ id: 'rev-verif-only-doc' });
      let latestDoc = initialDoc;

      const initialSession: ReviewSessionState = {
        checkedFileIds: [],
        checkedConceptIds: [],
        verdict: 'comment',
        exportFormat: 'github',
        reviewerNotes: '',
      };

      function Harness() {
        const [doc, setDoc] = useState<ClarityDocument>(initialDoc);
        const [session, setSession] = useState<ReviewSessionState>(initialSession);
        return (
          <RevisionsTab
            doc={doc}
            isAuthorMode
            reviewSession={session}
            fileIndex={makeFileIndex(doc.files)}
            qaMap={new Map()}
            unverifiedHighCount={0}
            openQaCount={0}
            onUpdateReviewSession={setSession}
            onUpdateDoc={(updater) => {
              setDoc((prev) => {
                const next = updater(prev);
                latestDoc = next;
                return next;
              });
            }}
            onJumpToFile={() => {}}
          />
        );
      }

      render(<Harness />);

      // Verification-only payload with intentionally NO `qa` array
      const verificationOnlyPatch = {
        schemaVersion: '1.0',
        kind: 'review-feedback',
        documentId: initialDoc.id,
        changelistId: initialDoc.vcs.changelistId,
        reviewer: 'qa-engineer',
        createdAt: '2026-01-02T00:00:00.000Z',
        verdict: 'approve',
        reviewerNotes: 'Verified movement edge cases.',
        checkedFileIds: ['file-dash'],
        checkedConceptIds: [],
        verificationUpdates: [
          {
            id: 'ver-1',
            status: 'pass',
            result: 'Ran DashMovementSpec — 0 NaN vectors observed.',
          },
        ],
        addedVerificationCases: [
          {
            id: 'ver-2',
            name: 'Repeated dash requests respect cooldown',
            kind: 'automated',
            status: 'pass',
            result: 'Second request within 0.5s is ignored.',
          },
        ],
      };

      const fileContent = JSON.stringify(verificationOnlyPatch);
      const patchFile = new File([fileContent], 'reviewer-checks.review.json', {
        type: 'application/json',
      });
      // Ensure `.text()` works consistently across happy-dom versions
      if (typeof patchFile.text !== 'function') {
        Object.defineProperty(patchFile, 'text', {
          value: () => Promise.resolve(fileContent),
        });
      }

      const fileInput = screen.getByLabelText('Upload reviewer feedback JSON file');
      fireEvent.change(fileInput, { target: { files: [patchFile] } });

      await waitFor(() => {
        const statuses = screen.getAllByRole('status');
        const bannerText = statuses.map((el) => el.textContent ?? '').join(' ');
        expect(bannerText).toMatch(/1 added \/ 1 updated verification case/i);
        expect(bannerText).not.toMatch(/invalid|failed/i);
      });

      const cases = latestDoc.verification?.cases ?? [];
      expect(cases.find((c) => c.id === 'ver-1')?.status).toBe('pass');
      expect(cases.find((c) => c.id === 'ver-1')?.result).toContain('DashMovementSpec');
      expect(cases.find((c) => c.id === 'ver-2')?.name).toBe(
        'Repeated dash requests respect cooldown'
      );
    });
  });

  describe('4. Debugger search highlightSearchInHtml & balanced 50/50 SplitDiffPane', () => {
    it('highlightSearchInHtml preserves hljs tags, preserves HTML entities, wraps case-insensitive matches, and rejects XSS', () => {
      // Preserves <span class="hljs-..."> and splits <mark> cleanly across tag boundaries
      const highlighted =
        '<span class="hljs-keyword">const</span> <span class="hljs-title">DashVelocity</span> = <span class="hljs-type">TArray</span>&lt;<span class="hljs-type">FVector</span>&gt;();';
      const matchAcrossTags = highlightSearchInHtml(highlighted, 'dashvelocity', false);
      expect(matchAcrossTags).toContain('<span class="hljs-title"><mark class="cc-search-hit');
      expect(matchAcrossTags).toContain('DashVelocity</mark></span>');
      expect(matchAcrossTags).not.toContain('cc-search-hit-active');

      // Active match adds cc-search-hit-active class
      const activeMatch = highlightSearchInHtml(highlighted, 'const dash', true);
      expect(activeMatch).toContain('cc-search-hit-active');
      expect(activeMatch).toContain(
        '<span class="hljs-keyword"><mark class="cc-search-hit cc-search-hit-active'
      );
      expect(activeMatch).toContain('const</mark></span>');
      expect(activeMatch).toContain('Dash</mark>Velocity');

      // Preserves HTML entities while matching decoded characters (`<FVector>`)
      const entityMatch = highlightSearchInHtml(highlighted, '<fvector>', false);
      expect(entityMatch).toContain('&lt;</mark>');
      expect(entityMatch).toContain('FVector</mark>');
      expect(entityMatch).toContain('&gt;</mark>');
      // Must NOT inject raw unescaped `<FVector>`
      expect(entityMatch).not.toContain('<FVector>');

      // Preserves &amp; entity when matching decoded `&`
      const ampHtml = '<span>a &amp; b</span>';
      const ampMatch = highlightSearchInHtml(ampHtml, 'a & b', false);
      expect(ampMatch).toContain('a &amp; b</mark>');

      // Rejects XSS payloads in query: never interpolates raw query HTML into markup
      const xssQuery = '<img src=x onerror=alert(1)>';
      const escapedSource = '<span>&lt;img src=x onerror=alert(1)&gt;</span>';
      const xssNonMatch = highlightSearchInHtml(highlighted, xssQuery, true);
      expect(xssNonMatch).toBe(highlighted);
      expect(xssNonMatch).not.toContain('<img');
      expect(xssNonMatch).not.toContain('onerror');

      const xssMatchedEscaped = highlightSearchInHtml(escapedSource, xssQuery, false);
      expect(xssMatchedEscaped).toContain('&lt;img src=x onerror=alert(1)&gt;</mark>');
      expect(xssMatchedEscaped).not.toContain('<img');
    });

    it('renders balanced 50/50 SplitDiffPane when wrapLines is false with zero per-line overflow-x-auto and visible search marks', () => {
      const doc = makeFixtureDoc();
      const activeFile = doc.files[0];

      function ViewportHarness() {
        const searchInputRef = useRef<HTMLInputElement | null>(null);
        return (
          <CodeViewport
            activeFile={activeFile}
            activeTraceId={doc.traces[0].id}
            currentStep={doc.traces[0].steps[0]}
            safeStepIdx={0}
            manualFileId={null}
            focusedLine={null}
            diffMode="split"
            wrapLines={false}
            spotlightEnabled={false}
            mobilePane="code"
            selectedLineNumber={null}
            activeFileReviewed={false}
            canToggleFileReviewed={false}
            searchOpen
            searchQuery="DashVelocity"
            searchInputRef={searchInputRef}
            inlineAnnotationMap={new Map()}
            risksByLine={new Map()}
            qasByLine={new Map()}
            onJumpToActiveStep={() => {}}
            onSetFocusedLine={() => {}}
            onSetDiffMode={() => {}}
            onToggleWrapLines={() => {}}
            onToggleSpotlight={() => {}}
            onSelectMobilePane={() => {}}
            onSelectLineNumber={() => {}}
            onSetSearchOpen={() => {}}
            onSetSearchQuery={() => {}}
            onPeekRisk={() => {}}
            onPeekQa={() => {}}
            onAskAboutCode={() => {}}
            onOpenInlineQa={() => {}}
          />
        );
      }

      const { container } = render(<ViewportHarness />);

      const balancedWrapper = container.querySelector('[data-split-layout="balanced"]');
      expect(balancedWrapper).not.toBeNull();

      const leftPane = container.querySelector('[data-split-pane="left"]');
      const rightPane = container.querySelector('[data-split-pane="right"]');
      expect(leftPane).not.toBeNull();
      expect(rightPane).not.toBeNull();

      // Both panes live inside a balanced 2-column grid
      const gridParent = leftPane?.parentElement;
      expect(gridParent).toBe(rightPane?.parentElement);
      expect(gridParent?.className).toContain('grid-cols-2');

      // Zero per-line `.overflow-x-auto` elements inside either split pane
      expect(leftPane?.querySelectorAll('.overflow-x-auto').length).toBe(0);
      expect(rightPane?.querySelectorAll('.overflow-x-auto').length).toBe(0);

      // Search query highlights render <mark class="cc-search-hit..."> inside split rows
      const marks = balancedWrapper?.querySelectorAll('mark.cc-search-hit') ?? [];
      expect(marks.length).toBeGreaterThanOrEqual(2);
      expect(marks[0]?.textContent?.toLowerCase()).toBe('dashvelocity');
    });
  });

  describe('5. Visuals & A11y Round 2 regressions', () => {
    it('TraceStepSlide falls back to in-range non-removed line (and nearest line) when step.startLine has no exact non-removed match', () => {
      const scrolledRowIndices: Array<string | undefined> = [];
      const scrollSpy = vi
        .spyOn(HTMLElement.prototype, 'scrollIntoView')
        .mockImplementation(function (this: HTMLElement) {
          scrolledRowIndices.push(this.dataset.rowIdx);
        });

      const doc = makeFixtureDoc();
      // Non-virtualized case: line 10 is removed, line 11 is in-range non-removed [10, 12]
      const smallFile: CodeFile = {
        id: 'file-fallback',
        path: 'Source/Fallback.cpp',
        language: 'cpp',
        status: 'modified',
        additions: 2,
        deletions: 1,
        lines: [
          { lineNumber: 8, text: 'void Run() {', change: 'context' },
          { lineNumber: 10, oldLineNumber: 10, text: '  OldCall();', change: 'removed' },
          { lineNumber: 11, text: '  NewCall();', change: 'added' },
          { lineNumber: 12, text: '}', change: 'context' },
        ],
      };
      const fallbackStep: TraceStep = {
        id: 'step-fallback-range',
        title: 'Fallback In-Range Step',
        phase: 'Run',
        fileId: smallFile.id,
        startLine: 10,
        endLine: 12,
        narrative: 'Start line was removed; fallback should target line 11 (row idx 2).',
        whyThisMatters: 'Keeps slide scrolled to active code.',
        callStack: [],
        watches: [],
      };
      const trace: DebugTrace = {
        id: 'trace-fallback',
        title: 'Fallback Trace',
        badge: 'Edge',
        description: 'Tests fallback scrolling.',
        steps: [fallbackStep],
      };

      const { rerender } = render(
        <TraceStepSlide
          doc={doc}
          trace={trace}
          step={fallbackStep}
          file={smallFile}
          spotlightEnabled
          laserLine={null}
          onToggleLaserLine={() => {}}
          onClearLaser={() => {}}
          onJumpToRef={() => {}}
          onPeekBranch={() => {}}
        />
      );

      expect(scrollSpy).toHaveBeenCalled();
      expect(scrolledRowIndices).toContain('2');

      // Nearest-line fallback when step.startLine/endLine are outside all file line numbers
      scrolledRowIndices.length = 0;
      const distantStep: TraceStep = {
        ...fallbackStep,
        id: 'step-fallback-nearest',
        startLine: 99,
        endLine: 105,
      };
      rerender(
        <TraceStepSlide
          doc={doc}
          trace={trace}
          step={distantStep}
          file={smallFile}
          spotlightEnabled
          laserLine={null}
          onToggleLaserLine={() => {}}
          onClearLaser={() => {}}
          onJumpToRef={() => {}}
          onPeekBranch={() => {}}
        />
      );
      // Nearest line to 99 is line 12 (row idx 3)
      expect(scrolledRowIndices).toContain('3');

      // Virtualized case (> 250 lines): startLine 210 is removed, fallback scrolls to row idx 210 (line 211)
      const largeLines: CodeLine[] = Array.from({ length: 280 }, (_, idx) => {
        const lineNum = idx + 1;
        if (lineNum === 210) {
          return {
            lineNumber: 210,
            oldLineNumber: 210,
            text: `  // removed line ${lineNum}`,
            change: 'removed',
          };
        }
        return {
          lineNumber: lineNum,
          text: `  const int v${lineNum} = ${lineNum};`,
          change: lineNum === 211 ? 'added' : 'context',
        };
      });
      const largeFile: CodeFile = {
        id: 'file-large-fallback',
        path: 'Source/LargeFallback.cpp',
        language: 'cpp',
        status: 'modified',
        additions: 1,
        deletions: 1,
        lines: largeLines,
      };
      const largeStep: TraceStep = {
        ...fallbackStep,
        id: 'step-large-fallback',
        fileId: largeFile.id,
        startLine: 210,
        endLine: 214,
      };

      const { container } = render(
        <TraceStepSlide
          doc={doc}
          trace={{ ...trace, steps: [largeStep] }}
          step={largeStep}
          file={largeFile}
          spotlightEnabled
          laserLine={null}
          onToggleLaserLine={() => {}}
          onClearLaser={() => {}}
          onJumpToRef={() => {}}
          onPeekBranch={() => {}}
        />
      );

      // Row idx 210 corresponds to lineNumber 211 (first non-removed line in [210, 214])
      const targetVirtualRow = container.querySelector('[data-row-idx="210"]');
      expect(targetVirtualRow).not.toBeNull();
      expect(targetVirtualRow?.textContent).toContain('v211');
    });

    it('FlowTreeView exposes aria-description on multi-step treeitems and cycles steps on repeated Enter/Space', () => {
      const doc = makeFixtureDoc();
      const trace = doc.traces[0];
      const [step1, step2] = trace.steps;

      const callTree: CallTreeNode[] = [
        {
          key: 'root-multi',
          fn: 'UDashController::RequestDash',
          fileId: 'file-dash',
          fileName: 'DashController.cpp',
          line: 2,
          steps: [
            { trace, step: step1, stepIndex: 0 },
            { trace, step: step2, stepIndex: 1 },
          ],
          children: [
            {
              key: 'child-single',
              fn: 'UDashController::CommitDashState',
              fileId: 'file-dash',
              fileName: 'DashController.cpp',
              line: 5,
              steps: [{ trace, step: step2, stepIndex: 1 }],
              children: [],
            },
          ],
        },
      ];

      const selections: Array<{ traceId: string; stepId: string }> = [];

      function TreeHarness() {
        const [selected, setSelected] = useState({ traceId: trace.id, stepId: step1.id });
        return (
          <FlowTreeView
            callTree={callTree}
            collapsedKeys={new Set()}
            onToggleCollapse={() => {}}
            onSetCollapsed={() => {}}
            selected={selected}
            onSelect={(next) => {
              selections.push(next);
              setSelected(next);
            }}
            traceFilter="all"
            inspectorOpen={false}
          />
        );
      }

      render(<TreeHarness />);

      const treeItems = screen.getAllByRole('treeitem');
      const multiStepItem = treeItems[0];
      const singleStepItem = treeItems[1];

      const hintId = multiStepItem.getAttribute('aria-describedby');
      expect(hintId).toBeTruthy();
      expect(multiStepItem.getAttribute('aria-description')).toBeNull();
      const hintEl = hintId ? document.getElementById(hintId) : null;
      expect(hintEl?.textContent ?? '').toMatch(/Enter or Space repeatedly to cycle steps/i);

      // Single-step node does not advertise multi-step cycling
      expect(singleStepItem.getAttribute('aria-describedby')).toBeNull();

      // Pressing Enter cycles from step-1 -> step-2, and Space cycles back to step-1
      fireEvent.keyDown(multiStepItem, { key: 'Enter' });
      expect(selections[0]).toEqual({ traceId: trace.id, stepId: step2.id });

      fireEvent.keyDown(multiStepItem, { key: ' ' });
      expect(selections[1]).toEqual({ traceId: trace.id, stepId: step1.id });
    });

    it('computeFlowLayout multi-lane cross-jump (lane 0 -> lane 2) and loopback transitions have zero pill/node and zero lane-divider overlap', () => {
      const lanes = ['Client Input', 'Server Authority', 'Replication Proxy'];
      const stages: InteractiveFlowStage[] = [
        {
          id: 'st-0',
          label: '1. Queue Dash',
          laneIndex: 0,
          summary: 'Client queues input.',
          transitionLabel: 'Direct broadcast jump 0->2',
          highlight: 'normal',
        },
        {
          id: 'st-1',
          label: '2. Broadcast VFX',
          laneIndex: 2,
          summary: 'Proxy plays visual cue.',
          transitionLabel: 'Correction loopback 2->0',
          highlight: 'warning',
        },
        {
          id: 'st-2',
          label: '3. Reconcile Client',
          laneIndex: 0,
          summary: 'Client replays state.',
          transitionLabel: 'Authoritative check 0->1',
          highlight: 'normal',
        },
        {
          id: 'st-3',
          label: '4. Server Confirm',
          laneIndex: 1,
          summary: 'Server confirms cooldown.',
          transitionLabel: 'Commit proxy 1->2',
          highlight: 'success',
        },
        {
          id: 'st-4',
          label: '5. Proxy Settle',
          laneIndex: 2,
          summary: 'Proxy settles state.',
          transitionLabel: 'Retry reset 2->0',
          highlight: 'warning',
        },
        {
          id: 'st-5',
          label: '6. Idle Ready',
          laneIndex: 0,
          summary: 'Client returns to idle.',
          highlight: 'success',
        },
      ];

      const layout = computeFlowLayout(lanes, stages);
      const labeledEdges = layout.edges.filter((e) => Boolean(e.pillText));

      expect(labeledEdges.length).toBe(5);
      // Confirm multi-lane cross-jump (0 -> 2) and loopback (2 -> 0) are exercised
      expect(layout.nodePositions[0].laneIdx).toBe(0);
      expect(layout.nodePositions[1].laneIdx).toBe(2);
      expect(layout.edges[1].isLoopback).toBe(true);
      expect(layout.edges[4].isLoopback).toBe(true);

      const { LANE_LABEL_W, TOP_PAD, LANE_H } = FLOW_GEOMETRY;
      const PILL_HALF_H = 10;
      const placedPills: FlowRect[] = [];

      for (const edge of labeledEdges) {
        const pillRect: FlowRect = {
          left: edge.labelX - edge.pillWidth / 2,
          right: edge.labelX + edge.pillWidth / 2,
          top: edge.labelY - PILL_HALF_H,
          bottom: edge.labelY + PILL_HALF_H,
        };

        // Zero collision via layout helper against nodes, lane dividers, bounds, and prior pills
        expect(
          hasFlowPillCollision(
            edge.labelX,
            edge.labelY,
            edge.pillWidth,
            layout.nodePositions,
            layout.effectiveLanes.length,
            layout.svgWidth,
            layout.svgHeight,
            placedPills
          )
        ).toBe(false);

        // Explicit geometric assertions: inside SVG & clear of lane header column
        expect(pillRect.left).toBeGreaterThanOrEqual(LANE_LABEL_W);
        expect(pillRect.right).toBeLessThanOrEqual(layout.svgWidth);
        expect(pillRect.top).toBeGreaterThanOrEqual(0);
        expect(pillRect.bottom).toBeLessThanOrEqual(layout.svgHeight);

        // Zero overlap with any stage node
        for (const node of layout.nodePositions) {
          expect(rectsOverlap(pillRect, node)).toBe(false);
        }

        // Zero overlap with any inter-lane divider band or raw lane boundary
        for (let k = 1; k < layout.effectiveLanes.length; k++) {
          const bandDividerY = TOP_PAD + k * LANE_H;
          expect(pillRect.bottom <= bandDividerY - 4 || pillRect.top >= bandDividerY + 4).toBe(
            true
          );
          const rawDividerY = k * LANE_H;
          expect(pillRect.bottom <= rawDividerY || pillRect.top >= rawDividerY).toBe(true);
        }

        // Zero overlap with previously placed pills
        for (const prev of placedPills) {
          expect(rectsOverlap(pillRect, prev)).toBe(false);
        }

        placedPills.push(pillRect);
      }
    });

    it('ConceptsView block delete and PresentationMode slide delete open ConfirmDialog before deleting', () => {
      const doc = makeFixtureDoc();
      const onUpdateConcept = vi.fn();

      render(
        <ConceptsView
          doc={doc}
          selectedConceptId="concept-guard"
          isAuthorMode
          generatingProposalId={null}
          onSelectConcept={() => {}}
          onApproveProposal={() => {}}
          onDismissProposal={() => {}}
          onProposeMoreConcepts={() => {}}
          onAddCustomProposal={() => {}}
          onUpdateConcept={onUpdateConcept}
          onDeleteConcept={() => {}}
          onJumpToTraceStep={() => {}}
          onAskAboutConcept={() => {}}
        />
      );

      // Enter Author editing mode on the concept
      fireEvent.click(screen.getByRole('button', { name: /Edit Concept/i }));

      // Click delete on Block #1 -> opens ConfirmDialog, does NOT delete yet
      fireEvent.click(screen.getByRole('button', { name: 'Delete block 1' }));
      expect(onUpdateConcept).not.toHaveBeenCalled();

      const blockCancelDialog = screen.getByRole('alertdialog');
      expect(within(blockCancelDialog).getByText('Delete learning block?')).toBeTruthy();
      fireEvent.click(within(blockCancelDialog).getByRole('button', { name: 'Cancel' }));
      expect(onUpdateConcept).not.toHaveBeenCalled();

      // Trigger delete again and confirm -> block is removed
      fireEvent.click(screen.getByRole('button', { name: 'Delete block 1' }));
      const blockConfirmDialog = screen.getByRole('alertdialog');
      fireEvent.click(within(blockConfirmDialog).getByRole('button', { name: 'Delete Block' }));
      expect(onUpdateConcept).toHaveBeenCalledTimes(1);
      expect(onUpdateConcept.mock.calls[0][0].blocks).toHaveLength(1);
      expect(onUpdateConcept.mock.calls[0][0].blocks[0].title).toBe('Safety Clamp Analogy');

      cleanup();

      // PresentationMode slide delete confirmation
      const onUpdateSlides = vi.fn();
      render(
        <PresentationMode
          open
          doc={doc}
          isAuthorMode
          onClose={() => {}}
          onUpdateSlides={onUpdateSlides}
          onCaptureQuestion={() => {}}
        />
      );

      // Open Slides panel and click Delete slide on first slide
      fireEvent.click(screen.getByRole('button', { name: 'Slides' }));
      const deleteSlideButtons = screen.getAllByRole('button', { name: 'Delete slide' });
      expect(deleteSlideButtons.length).toBe(2);

      fireEvent.click(deleteSlideButtons[0]);
      expect(onUpdateSlides).not.toHaveBeenCalled();

      const slideCancelDialog = screen.getByRole('alertdialog');
      expect(within(slideCancelDialog).getByText('Delete slide?')).toBeTruthy();
      fireEvent.click(within(slideCancelDialog).getByRole('button', { name: 'Cancel' }));
      expect(onUpdateSlides).not.toHaveBeenCalled();

      fireEvent.click(deleteSlideButtons[0]);
      const slideConfirmDialog = screen.getByRole('alertdialog');
      fireEvent.click(within(slideConfirmDialog).getByRole('button', { name: 'Delete Slide' }));
      expect(onUpdateSlides).toHaveBeenCalledTimes(1);
      expect(onUpdateSlides.mock.calls[0][0]).toHaveLength(1);
      expect(onUpdateSlides.mock.calls[0][0][0].id).toBe('slide-step-1');
    });
  });

  describe('6. Backend & CLI Round 2 security and reliability regressions', () => {
    it('terminateChildGracefully escalates SIGTERM -> SIGKILL after grace period and cancels timer on early exit', () => {
      vi.useFakeTimers();

      // Case 1: Child ignores SIGTERM (even with killed=true) -> escalates to SIGKILL
      const stubbornChild = makeMockTerminatableChild();
      terminateChildGracefully(stubbornChild, 40);

      expect(stubbornChild.killMock).toHaveBeenCalledTimes(1);
      expect(stubbornChild.killMock).toHaveBeenNthCalledWith(1, 'SIGTERM');
      expect(stubbornChild.killed).toBe(true);

      vi.advanceTimersByTime(30);
      expect(stubbornChild.killMock).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(15);
      expect(stubbornChild.killMock).toHaveBeenCalledTimes(2);
      expect(stubbornChild.killMock).toHaveBeenNthCalledWith(2, 'SIGKILL');

      // Case 2: Child exits promptly after SIGTERM -> escalation timer is cleared, no SIGKILL
      const cooperativeChild = makeMockTerminatableChild();
      terminateChildGracefully(cooperativeChild, 50);

      expect(cooperativeChild.killMock).toHaveBeenCalledTimes(1);
      expect(cooperativeChild.killMock).toHaveBeenNthCalledWith(1, 'SIGTERM');

      vi.advanceTimersByTime(10);
      cooperativeChild.exitCode = 0;
      cooperativeChild.emit('exit', 0, null);

      vi.advanceTimersByTime(100);
      expect(cooperativeChild.killMock).toHaveBeenCalledTimes(1);

      // Case 3: Already-exited child is a no-op
      const exitedChild = makeMockTerminatableChild();
      exitedChild.exitCode = 0;
      terminateChildGracefully(exitedChild, 10);
      expect(exitedChild.killMock).not.toHaveBeenCalled();
    });

    it('fetchSafeGitHubText strips Authorization on cross-host redirect to patch-diff.githubusercontent.com and throws HttpError(502) on non-allowlisted host', async () => {
      const publicDns = vi.fn(async () => [{ address: '140.82.121.4', family: 4 }]);

      // Case 1: Allowed cross-host redirect strips Authorization & Cookie headers
      const recordedCalls: Array<{ url: string; headers: Headers }> = [];
      const redirectFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        recordedCalls.push({ url, headers: new Headers(init?.headers) });
        if (recordedCalls.length === 1) {
          return new Response(null, {
            status: 302,
            headers: {
              Location: 'https://patch-diff.githubusercontent.com/raw/acme/game/pull/42.diff',
            },
          });
        }
        return new Response('diff --git a/a.ts b/a.ts\n+export const ok = true;\n', {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        });
      });

      const diffText = await fetchSafeGitHubText('https://github.com/acme/game/pull/42.diff', {
        headers: {
          Authorization: 'Bearer ghp_secret_token_123',
          Cookie: 'session=secret',
          'User-Agent': 'code-clarity-test',
        },
        fetchImpl: redirectFetch as unknown as typeof fetch,
        dnsLookupImpl: publicDns,
      });

      expect(diffText).toContain('export const ok = true;');
      expect(recordedCalls).toHaveLength(2);
      expect(recordedCalls[0].url).toBe('https://github.com/acme/game/pull/42.diff');
      expect(recordedCalls[0].headers.get('authorization')).toBe('Bearer ghp_secret_token_123');
      expect(recordedCalls[1].url).toBe(
        'https://patch-diff.githubusercontent.com/raw/acme/game/pull/42.diff'
      );
      expect(recordedCalls[1].headers.get('authorization')).toBeNull();
      expect(recordedCalls[1].headers.get('cookie')).toBeNull();
      expect(recordedCalls[1].headers.get('user-agent')).toBe('code-clarity-test');

      // Case 2: Redirect to non-allowlisted host throws HttpError(502)
      const evilRedirectFetch = vi.fn(async () => {
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://evil.example.com/steal.diff' },
        });
      });

      let caught: unknown;
      try {
        await fetchSafeGitHubText('https://github.com/acme/game/pull/42.diff', {
          headers: { Authorization: 'Bearer ghp_secret_token_123' },
          fetchImpl: evilRedirectFetch as unknown as typeof fetch,
          dnsLookupImpl: publicDns,
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(HttpError);
      expect((caught as HttpError).status).toBe(502);
      expect((caught as HttpError).message).toMatch(/disallowed host/i);
    });

    it('CLI merge subprocess exits non-zero with structured validation error (no raw TypeError) on schema-invalid base JSON', async () => {
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-r2-merge-invalid-'));
      try {
        const invalidBasePath = path.join(tmpDir, 'invalid-base.clarity.json');
        const patchPath = path.join(tmpDir, 'patch.json');
        const outPath = path.join(tmpDir, 'out.clarity.json');

        await fs.writeFile(
          invalidBasePath,
          JSON.stringify({
            schemaVersion: '1.0',
            id: 'broken-bundle',
            files: 'not-an-array',
          }),
          'utf-8'
        );
        await fs.writeFile(
          patchPath,
          JSON.stringify({ summary: 'Attempted enrichment summary' }),
          'utf-8'
        );

        let failedErr: (Error & { code?: number | string; stdout?: string; stderr?: string }) | null =
          null;
        try {
          await execFileAsync(
            process.execPath,
            [CLI_BIN_PATH, 'merge', invalidBasePath, patchPath, '-o', outPath, '--json'],
            { cwd: process.cwd(), timeout: 20_000 }
          );
        } catch (err) {
          failedErr = err as Error & { code?: number | string; stdout?: string; stderr?: string };
        }

        expect(failedErr).not.toBeNull();
        expect(failedErr?.code).not.toBe(0);

        const stdout = failedErr?.stdout ?? '';
        const stderr = failedErr?.stderr ?? '';
        expect(stdout).not.toMatch(/TypeError/);
        expect(stderr).not.toMatch(/TypeError/);

        const parsed = JSON.parse(stdout) as {
          valid: boolean;
          errors: string[];
          issues: Array<{ level: string; message: string }>;
        };
        expect(parsed.valid).toBe(false);
        expect(Array.isArray(parsed.errors)).toBe(true);
        expect(parsed.errors.length).toBeGreaterThan(0);
        expect(Array.isArray(parsed.issues)).toBe(true);
        expect(parsed.issues.length).toBeGreaterThan(0);
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    }, 25_000);
  });
});
