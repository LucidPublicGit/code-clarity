// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AISettings, ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import * as aiClient from '@/lib/aiClient';
import { AIAgentDrawer, type BridgeTools } from '@/components/AIAgentDrawer';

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

function makeDoc(id: string): ClarityDocument {
  return {
    ...SAMPLE_UNREAL_CL,
    id,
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
  localStorage.clear();
  sessionStorage.clear();
});

describe('UX Simplification Wave 1 — AI Drawer Settings, Honest Demo Cue & Error Recovery', () => {
  it('1. Offline mode omits Local CLI options from Provider select, orders API providers intuitively, avoids CLI in welcome text, and recovers offline CLI selection', () => {
    const onUpdateSettings = vi.fn();

    function OfflineHarness({
      initialSettings,
      isAuthorMode,
    }: {
      initialSettings: AISettings;
      isAuthorMode: boolean;
    }) {
      const [settings, setSettings] = useState<AISettings>(initialSettings);
      return (
        <AIAgentDrawer
          open
          doc={makeDoc(`offline-doc-${isAuthorMode ? 'author' : 'reviewer'}`)}
          settings={settings}
          bridgeOnline={false}
          bridgeTools={OFFLINE_TOOLS}
          isAuthorMode={isAuthorMode}
          queuedPrompt={null}
          onClose={vi.fn()}
          onUpdateSettings={(next) => {
            onUpdateSettings(next);
            setSettings(next);
          }}
          onSaveReplyToQa={vi.fn()}
          onProposeConceptFromText={vi.fn()}
          onPromoteRisk={vi.fn()}
          onScanProposals={vi.fn()}
        />
      );
    }

    // Reviewer offline: welcome text avoids mentioning CLI and hides redundant Reviewer badge
    const { unmount } = render(
      <OfflineHarness initialSettings={makeSettings({ provider: 'demo' })} isAuthorMode={false} />
    );

    const drawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });
    const log = within(drawer).getByRole('log', { name: 'AI chat messages' });
    expect(log.textContent).not.toMatch(/\bCLI\b/i);
    expect(within(drawer).queryByText('Reviewer')).toBeNull();

    // Open Settings via Configure AI button on Demo banner
    fireEvent.click(within(drawer).getByRole('button', { name: 'Configure AI' }));

    const providerSelect = within(drawer).getByLabelText('Provider') as HTMLSelectElement;
    const optionValues = Array.from(providerSelect.options).map((o) => o.value);
    const optionLabels = Array.from(providerSelect.options).map((o) => o.textContent?.trim());

    expect(optionValues).not.toContain('cli-gemini');
    expect(optionValues).not.toContain('cli-codex');
    expect(optionValues).not.toContain('cli-claude');
    expect(optionValues).toEqual([
      'openai-compatible',
      'anthropic',
      'gemini',
      'truefoundry',
      'demo',
    ]);
    expect(optionLabels).toEqual([
      'OpenAI / Local LLM / OpenRouter',
      'Anthropic Claude',
      'Google Gemini',
      'Enterprise Gateway (TrueFoundry)',
      'Demo Mode (Simulated)',
    ]);

    unmount();

    // Offline with a CLI provider still selected: shows pre-send warning + Settings recovery banner
    render(
      <OfflineHarness
        initialSettings={makeSettings({ provider: 'cli-gemini', model: 'auto' })}
        isAuthorMode={false}
      />
    );

    const offlineCliDrawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });
    const preSendAlert = within(offlineCliDrawer).getByRole('alert');
    expect(preSendAlert.textContent).toMatch(/local tools server/i);

    fireEvent.click(within(preSendAlert).getByRole('button', { name: 'Switch Provider' }));

    // Inside Settings, recovery banner offers direct switch to API key provider or Demo Mode
    const settingsAlert = within(offlineCliDrawer).getByRole('alert');
    expect(settingsAlert.textContent).toMatch(/currently offline/i);

    const cliSelect = within(offlineCliDrawer).getByLabelText('Provider') as HTMLSelectElement;
    const cliSelectValues = Array.from(cliSelect.options).map((o) => o.value);
    expect(cliSelectValues).not.toContain('cli-gemini');
    expect(cliSelectValues).not.toContain('cli-codex');
    expect(cliSelectValues).not.toContain('cli-claude');

    fireEvent.click(within(settingsAlert).getByRole('button', { name: 'Use API Key Provider' }));
    expect(onUpdateSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        provider: 'openai-compatible',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
      })
    );
  });

  it('2. Settings swaps into a full drawer view with Back to Chat / Done, removes duplicate header model select, and shows honest Demo cue without key-storage labels', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ providers: {} }), { status: 200 })
    );

    function DemoSettingsHarness() {
      const [settings, setSettings] = useState<AISettings>(makeSettings({ provider: 'demo' }));
      return (
        <AIAgentDrawer
          open
          doc={makeDoc('demo-view-swap-doc')}
          settings={settings}
          bridgeOnline={true}
          bridgeTools={ONLINE_TOOLS}
          isAuthorMode={true}
          queuedPrompt={null}
          onClose={vi.fn()}
          onUpdateSettings={setSettings}
          onSaveReplyToQa={vi.fn()}
          onProposeConceptFromText={vi.fn()}
          onPromoteRisk={vi.fn()}
          onScanProposals={vi.fn()}
        />
      );
    }

    render(<DemoSettingsHarness />);
    const drawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });

    // No duplicate model <select> in header
    expect(within(drawer).queryByLabelText('Select AI model')).toBeNull();

    // Author welcome copy is concise (no 6-tool jargon list)
    const chatLog = within(drawer).getByRole('log', { name: 'AI chat messages' });
    expect(chatLog.textContent).not.toMatch(/TrueFoundry/i);
    expect(chatLog.textContent).not.toMatch(/Claude Code/i);

    // Honest inline Demo Mode banner in drawer
    expect(within(drawer).getByText(/Demo Mode \(simulated\)/i)).toBeTruthy();
    const configureBtn = within(drawer).getByRole('button', { name: 'Configure AI' });

    // Opening Settings swaps out chat thread, quick actions, and composer completely
    fireEvent.click(configureBtn);
    expect(within(drawer).queryByRole('log', { name: 'AI chat messages' })).toBeNull();
    expect(within(drawer).queryByLabelText('Ask AI prompt')).toBeNull();
    expect(within(drawer).queryByRole('group', { name: 'Quick prompts' })).toBeNull();

    // Honest 1-sentence Demo explanation inside Settings and NO key-storage label on Demo
    expect(within(drawer).getByText(/simulated locally from this briefing/i)).toBeTruthy();
    expect(within(drawer).queryByText(/Key stored for this tab only/i)).toBeNull();
    expect(within(drawer).queryByText(/Saved in browser/i)).toBeNull();

    // Online bridge includes Local AI CLIs optgroup with plain-language label
    const providerSelect = within(drawer).getByLabelText('Provider') as HTMLSelectElement;
    const optgroups = Array.from(providerSelect.querySelectorAll('optgroup')).map((g) => g.label);
    expect(optgroups).toContain('Local AI CLIs (No API Key)');
    expect(optgroups.join(' ')).not.toMatch(/Subscription OAuth/i);

    // Switching to CLI provider also omits key-storage label
    fireEvent.change(providerSelect, { target: { value: 'cli-gemini' } });
    expect(within(drawer).queryByText(/Key stored for this tab only/i)).toBeNull();
    expect(within(drawer).queryByText(/Saved in browser/i)).toBeNull();

    // Switching to an API key provider shows the key-storage label
    fireEvent.change(providerSelect, { target: { value: 'anthropic' } });
    expect(within(drawer).getByText(/Key stored for this tab only/i)).toBeTruthy();

    // Back to Chat swaps cleanly back to chat view
    fireEvent.click(within(drawer).getByRole('button', { name: /Back to Chat/i }));
    expect(within(drawer).getByRole('log', { name: 'AI chat messages' })).toBeTruthy();
    expect(within(drawer).getByLabelText('Ask AI prompt')).toBeTruthy();

    // Header provider status button re-opens Settings, and Done returns to Chat
    fireEvent.click(within(drawer).getByRole('button', { name: /Anthropic Claude/i }));
    expect(within(drawer).getByLabelText('Provider')).toBeTruthy();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Done' }));
    expect(within(drawer).getByRole('log', { name: 'AI chat messages' })).toBeTruthy();
  });

  it('3. Failed AI request renders Retry, Restore to input, and Open Settings recovery buttons and recovers cleanly', async () => {
    const streamSpy = vi
      .spyOn(aiClient, 'streamAICompletion')
      .mockRejectedValueOnce(new Error('401 Unauthorized: invalid API key'))
      .mockImplementationOnce(async ({ onDelta }) => {
        onDelta('Recovered answer grounded in DashController.cpp.');
        return 'Recovered answer grounded in DashController.cpp.';
      });

    render(
      <AIAgentDrawer
        open
        doc={makeDoc('error-recovery-doc')}
        settings={makeSettings({ provider: 'openai-compatible', model: 'gpt-4o-mini' })}
        bridgeOnline={false}
        bridgeTools={OFFLINE_TOOLS}
        isAuthorMode={false}
        queuedPrompt={{
          prompt: 'Why is the dash cooldown reset here?',
          contextLabel: 'DashController.cpp:42',
          nonce: 1,
        }}
        onClose={vi.fn()}
        onUpdateSettings={vi.fn()}
        onSaveReplyToQa={vi.fn()}
        onProposeConceptFromText={vi.fn()}
        onPromoteRisk={vi.fn()}
        onScanProposals={vi.fn()}
      />
    );

    const drawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });

    // Error bubble appears with Retry, Restore to input, and Open Settings
    expect(await within(drawer).findByText(/401 Unauthorized: invalid API key/i)).toBeTruthy();
    const retryBtn = within(drawer).getByRole('button', { name: 'Retry' });
    const restoreBtn = within(drawer).getByRole('button', { name: 'Restore to input' });
    const openSettingsBtn = within(drawer).getByRole('button', { name: 'Open Settings' });

    // Restore to input populates the composer textarea with the failed prompt
    fireEvent.click(restoreBtn);
    const composer = within(drawer).getByLabelText('Ask AI prompt') as HTMLTextAreaElement;
    expect(composer.value).toBe('Why is the dash cooldown reset here?');

    // Open Settings switches directly to Settings, and Back to Chat restores chat view
    fireEvent.click(openSettingsBtn);
    expect(within(drawer).getByLabelText('Provider')).toBeTruthy();
    fireEvent.click(within(drawer).getByRole('button', { name: /Back to Chat/i }));

    // Retry re-sends the failed prompt and displays the recovered assistant reply
    fireEvent.click(within(drawer).getByRole('button', { name: 'Retry' }));

    expect(
      await within(drawer).findByText('Recovered answer grounded in DashController.cpp.')
    ).toBeTruthy();
    expect(streamSpy).toHaveBeenCalledTimes(2);
    expect(within(drawer).queryByText(/401 Unauthorized: invalid API key/i)).toBeNull();
    // Ensure the user prompt was not duplicated in the chat log on retry
    const chatLog = within(drawer).getByRole('log', { name: 'AI chat messages' });
    expect(within(chatLog).getAllByText('Why is the dash cooldown reset here?')).toHaveLength(1);
    expect(retryBtn).toBeTruthy();
  });

  it('4. Assistant replies show unified Save to Q&A with Saved ✓ confirmation and secondary promotions tucked under Promote with per-action confirmation', async () => {
    vi.spyOn(aiClient, 'streamAICompletion').mockImplementation(async ({ onDelta }) => {
      onDelta('Ensure dash timer is cleared on deactivation to prevent stale callbacks.');
      return 'Ensure dash timer is cleared on deactivation to prevent stale callbacks.';
    });

    const onSaveReplyToQa = vi.fn();
    const onPromoteRisk = vi.fn();
    const onProposeConceptFromText = vi.fn();

    // First verify Reviewer mode uses "Save to Q&A" (NOT "Save Locally") and omits Queue Concept
    const { unmount } = render(
      <AIAgentDrawer
        open
        doc={makeDoc('actions-reviewer-doc')}
        settings={makeSettings({ provider: 'demo' })}
        bridgeOnline={false}
        bridgeTools={OFFLINE_TOOLS}
        isAuthorMode={false}
        queuedPrompt={null}
        onClose={vi.fn()}
        onUpdateSettings={vi.fn()}
        onSaveReplyToQa={onSaveReplyToQa}
        onProposeConceptFromText={onProposeConceptFromText}
        onPromoteRisk={onPromoteRisk}
        onScanProposals={vi.fn()}
      />
    );

    const reviewerDrawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });
    fireEvent.click(within(reviewerDrawer).getByRole('button', { name: 'Find edge cases' }));

    const saveQaBtn = await within(reviewerDrawer).findByRole('button', { name: 'Save to Q&A' });
    expect(within(reviewerDrawer).queryByText(/Save Locally/i)).toBeNull();

    // Secondary promotion buttons are tucked away until Promote is expanded
    expect(within(reviewerDrawer).queryByRole('button', { name: 'Flag as TODO' })).toBeNull();
    expect(within(reviewerDrawer).queryByRole('button', { name: 'Log Risk Check' })).toBeNull();

    // Save to Q&A shows immediate Saved ✓ confirmation and prevents duplicate saves
    fireEvent.click(saveQaBtn);
    expect(onSaveReplyToQa).toHaveBeenCalledTimes(1);
    const savedBtn = within(reviewerDrawer).getByRole('button', {
      name: 'Saved ✓',
    }) as HTMLButtonElement;
    expect(savedBtn.disabled).toBe(true);

    // Open Promote disclosure -> Flag as TODO and Log Risk Check available, Queue Concept hidden in Reviewer mode
    const promoteBtn = within(reviewerDrawer).getByRole('button', { name: 'Promote' });
    expect(promoteBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(promoteBtn);
    expect(promoteBtn.getAttribute('aria-expanded')).toBe('true');

    expect(within(reviewerDrawer).queryByRole('button', { name: 'Queue Concept' })).toBeNull();

    fireEvent.click(within(reviewerDrawer).getByRole('button', { name: 'Flag as TODO' }));
    expect(onPromoteRisk).toHaveBeenCalledTimes(1);
    expect(
      (within(reviewerDrawer).getByRole('button', { name: 'Flagged ✓' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);

    fireEvent.click(within(reviewerDrawer).getByRole('button', { name: 'Log Risk Check' }));
    expect(onPromoteRisk).toHaveBeenCalledTimes(2);
    expect(
      (within(reviewerDrawer).getByRole('button', { name: 'Logged ✓' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);

    // Escape closes the Promote disclosure
    fireEvent.keyDown(within(reviewerDrawer).getByRole('group', { name: 'Promote reply actions' }), {
      key: 'Escape',
    });
    expect(promoteBtn.getAttribute('aria-expanded')).toBe('false');

    unmount();

    // Verify Author mode includes Queue Concept under Promote with Queued ✓ confirmation
    render(
      <AIAgentDrawer
        open
        doc={makeDoc('actions-author-doc')}
        settings={makeSettings({ provider: 'demo' })}
        bridgeOnline={false}
        bridgeTools={OFFLINE_TOOLS}
        isAuthorMode={true}
        queuedPrompt={null}
        onClose={vi.fn()}
        onUpdateSettings={vi.fn()}
        onSaveReplyToQa={onSaveReplyToQa}
        onProposeConceptFromText={onProposeConceptFromText}
        onPromoteRisk={onPromoteRisk}
        onScanProposals={vi.fn()}
      />
    );

    const authorDrawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });
    fireEvent.click(within(authorDrawer).getByRole('button', { name: 'Find edge cases' }));
    await within(authorDrawer).findByRole('button', { name: 'Save to Q&A' });

    fireEvent.click(within(authorDrawer).getByRole('button', { name: 'Promote' }));
    fireEvent.click(within(authorDrawer).getByRole('button', { name: 'Queue Concept' }));
    expect(onProposeConceptFromText).toHaveBeenCalledTimes(1);
    expect(
      (within(authorDrawer).getByRole('button', { name: 'Queued ✓' }) as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it('5. Plain-language settings, progressive Advanced disclosure, theme-safe checkbox accents, and ergonomic typography', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ providers: {} }), { status: 200 })
    );

    function SettingsAuditHarness() {
      const [settings, setSettings] = useState<AISettings>(
        makeSettings({
          provider: 'openai-compatible',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-4o-mini',
        })
      );
      return (
        <AIAgentDrawer
          open
          doc={makeDoc('plain-language-settings-doc')}
          settings={settings}
          bridgeOnline={true}
          bridgeTools={ONLINE_TOOLS}
          isAuthorMode={false}
          queuedPrompt={null}
          openSettingsNonce={1}
          onClose={vi.fn()}
          onUpdateSettings={setSettings}
          onSaveReplyToQa={vi.fn()}
          onProposeConceptFromText={vi.fn()}
          onPromoteRisk={vi.fn()}
          onScanProposals={vi.fn()}
        />
      );
    }

    render(<SettingsAuditHarness />);
    const drawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });

    // Plain-language labels: zero CORS / localStorage / Subscription OAuth jargon
    expect(drawer.textContent).not.toMatch(/CORS/i);
    expect(drawer.textContent).not.toMatch(/localStorage/i);
    expect(drawer.textContent).not.toMatch(/Subscription OAuth/i);
    expect(
      within(drawer).getByText('Keep API key for this tab only (cleared on close)')
    ).toBeTruthy();

    // Standard OpenAI preset tucks Base URL, Custom model ID, and Proxy checkbox inside collapsed <details>
    const advSummary = within(drawer).getByText('Advanced connection options');
    const advDetails = advSummary.closest('details') as HTMLDetailsElement;
    expect(advDetails).not.toBeNull();
    expect(advDetails.open).toBe(false);

    const baseUrlInput = within(advDetails).getByLabelText('Base URL');
    expect(baseUrlInput).toBeTruthy();
    expect(within(advDetails).getByLabelText('Custom model ID')).toBeTruthy();
    expect(within(advDetails).getByText('Proxy requests via local tools server')).toBeTruthy();

    // Checkboxes use var(--cc-accent), never hardcoded accent-blue-400
    const checkboxes = drawer.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes.length).toBeGreaterThanOrEqual(2);
    for (const cb of checkboxes) {
      expect(cb.className).toContain('accent-[var(--cc-accent)]');
      expect(cb.className).not.toContain('accent-blue-400');
    }

    // Switching to TrueFoundry keeps Gateway URL directly visible outside <details> and uses "Gateway API Token"
    const providerSelect = within(drawer).getByLabelText('Provider');
    fireEvent.change(providerSelect, { target: { value: 'truefoundry' } });
    const gatewayUrlInput = within(drawer).getByLabelText('Gateway URL');
    expect(gatewayUrlInput.closest('details')).toBeNull();
    expect(within(drawer).getByLabelText('Gateway API Token')).toBeTruthy();
    expect(drawer.textContent).not.toMatch(/PAT \/ Virtual Account Token/i);

    // Return to Chat and verify stepped-up typography (text-sm title, text-[13px] messages & composer)
    fireEvent.click(within(drawer).getByRole('button', { name: 'Done' }));
    const titleEl = within(drawer).getByText('Ask AI').closest('div');
    expect(titleEl?.className).toContain('text-sm');

    const composerEl = within(drawer).getByLabelText('Ask AI prompt');
    expect(composerEl.className).toContain('text-[13px]');

    const logEl = within(drawer).getByRole('log', { name: 'AI chat messages' });
    const firstBubble = logEl.firstElementChild;
    expect(firstBubble?.className).toContain('text-[13px]');

    // Static hygiene checks across all owned AI drawer components
    const ownedFiles = [
      'src/components/AIAgentDrawer.tsx',
      'src/components/ai/AIProviderSettings.tsx',
      'src/components/ai/AIQuickActions.tsx',
      'src/components/ai/AIChatComposer.tsx',
      'src/components/ai/AIChatMessages.tsx',
      'src/components/ai/aiDrawerTypes.ts',
    ];
    for (const relPath of ownedFiles) {
      const content = readFileSync(resolve(process.cwd(), relPath), 'utf8');
      expect(content, `${relPath} should not use text-[10px]`).not.toContain('text-[10px]');
      expect(content, `${relPath} should not use hardcoded accent-blue-400`).not.toContain(
        'accent-blue-400'
      );
    }
  });
});
