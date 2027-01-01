// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AISettings, ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { AIAgentDrawer, type BridgeTools } from '@/components/AIAgentDrawer';
import { AIChatComposer } from '@/components/ai/AIChatComposer';
import { AIChatMessages } from '@/components/ai/AIChatMessages';
import type { ChatMessage } from '@/components/ai/aiDrawerTypes';

const OFFLINE_TOOLS: BridgeTools = {
  git: false,
  p4: false,
  gh: false,
  claude: false,
  codex: false,
  gemini: false,
};

function makeDoc(id = 'ergonomics-doc'): ClarityDocument {
  return { ...SAMPLE_UNREAL_CL, id };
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

function setScrollMetrics(
  el: HTMLElement,
  metrics: { scrollHeight: number; clientHeight: number; scrollTop: number }
) {
  Object.defineProperty(el, 'scrollHeight', {
    configurable: true,
    value: metrics.scrollHeight,
  });
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    value: metrics.clientHeight,
  });
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    writable: true,
    value: metrics.scrollTop,
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe('AI Drawer Ergonomics — Focus, Settings Escape/Reset, Smart Auto-Scroll & IME-Safe Composer', () => {
  it('1. Opening AIAgentDrawer focuses the chat composer textarea directly', async () => {
    function DrawerToggleHarness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open AI
          </button>
          <AIAgentDrawer
            open={open}
            doc={makeDoc('focus-doc')}
            settings={makeSettings()}
            bridgeOnline={false}
            bridgeTools={OFFLINE_TOOLS}
            isAuthorMode={false}
            queuedPrompt={null}
            onClose={() => setOpen(false)}
            onUpdateSettings={vi.fn()}
            onSaveReplyToQa={vi.fn()}
            onProposeConceptFromText={vi.fn()}
            onPromoteRisk={vi.fn()}
            onScanProposals={vi.fn()}
          />
        </>
      );
    }

    render(<DrawerToggleHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open AI' }));

    const drawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });
    const composer = within(drawer).getByLabelText('Ask AI prompt');

    await waitFor(() => {
      expect(document.activeElement).toBe(composer);
    });
  });

  it('2. Closing and reopening AIAgentDrawer resets showSettings back to Chat', async () => {
    const baseProps = {
      doc: makeDoc('reset-settings-doc'),
      settings: makeSettings(),
      bridgeOnline: false,
      bridgeTools: OFFLINE_TOOLS,
      isAuthorMode: false,
      queuedPrompt: null,
      onClose: vi.fn(),
      onUpdateSettings: vi.fn(),
      onSaveReplyToQa: vi.fn(),
      onProposeConceptFromText: vi.fn(),
      onPromoteRisk: vi.fn(),
      onScanProposals: vi.fn(),
    };

    const { rerender } = render(<AIAgentDrawer {...baseProps} open={true} />);
    const drawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });

    // Switch into Settings
    fireEvent.click(within(drawer).getByRole('button', { name: 'Configure AI provider and model' }));
    expect(within(drawer).getByLabelText('Provider')).toBeTruthy();
    expect(within(drawer).queryByLabelText('Ask AI prompt')).toBeNull();

    // Close drawer, then reopen
    rerender(<AIAgentDrawer {...baseProps} open={false} />);
    rerender(<AIAgentDrawer {...baseProps} open={true} />);

    const reopenedDrawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });
    expect(within(reopenedDrawer).queryByLabelText('Provider')).toBeNull();
    const composer = within(reopenedDrawer).getByLabelText('Ask AI prompt');
    expect(composer).toBeTruthy();

    await waitFor(() => {
      expect(document.activeElement).toBe(composer);
    });
  });

  it('3. Pressing Escape while Settings is open returns to Chat and focuses the composer without closing the drawer', async () => {
    const onClose = vi.fn();

    render(
      <AIAgentDrawer
        open={true}
        doc={makeDoc('escape-settings-doc')}
        settings={makeSettings()}
        bridgeOnline={false}
        bridgeTools={OFFLINE_TOOLS}
        isAuthorMode={false}
        queuedPrompt={null}
        onClose={onClose}
        onUpdateSettings={vi.fn()}
        onSaveReplyToQa={vi.fn()}
        onProposeConceptFromText={vi.fn()}
        onPromoteRisk={vi.fn()}
        onScanProposals={vi.fn()}
      />
    );

    const drawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });

    // Enter Settings
    fireEvent.click(within(drawer).getByRole('button', { name: 'Configure AI provider and model' }));
    const providerSelect = within(drawer).getByLabelText('Provider');
    expect(providerSelect).toBeTruthy();

    // Pressing Escape inside Settings returns to Chat without closing the drawer
    fireEvent.keyDown(providerSelect, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
    expect(within(drawer).queryByLabelText('Provider')).toBeNull();
    const composer = within(drawer).getByLabelText('Ask AI prompt');
    expect(composer).toBeTruthy();

    await waitFor(() => {
      expect(document.activeElement).toBe(composer);
    });

    // Re-enter Settings and verify document-level Escape is also intercepted cleanly
    fireEvent.click(within(drawer).getByRole('button', { name: 'Configure AI provider and model' }));
    expect(within(drawer).getByLabelText('Provider')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(within(drawer).queryByLabelText('Provider')).toBeNull();
    expect(within(drawer).getByLabelText('Ask AI prompt')).toBeTruthy();

    // Pressing Escape now that Settings is closed dismisses the drawer normally
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('4. AIChatComposer guards Enter during IME composition (isComposing / keyCode 229), submits on normal Enter, and auto-grows up to max height before resetting', () => {
    const onSubmit = vi.fn();

    function ComposerHarness() {
      const [input, setInput] = useState('日本語テスト');
      return (
        <AIChatComposer
          input={input}
          busy={false}
          onChangeInput={setInput}
          onClearContext={vi.fn()}
          onSubmit={() => {
            onSubmit(input);
            setInput('');
          }}
          onStop={vi.fn()}
        />
      );
    }

    render(<ComposerHarness />);
    const textarea = screen.getByLabelText('Ask AI prompt') as HTMLTextAreaElement;

    // Mock scrollHeight exceeding max-h-36 (144px) to verify auto-grow clamp
    Object.defineProperty(textarea, 'scrollHeight', {
      configurable: true,
      get: () => (textarea.value ? 220 : 48),
    });

    // Trigger input update so auto-grow effect measures mocked scrollHeight
    fireEvent.change(textarea, { target: { value: 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5\nLine 6\nLine 7' } });
    expect(textarea.style.height).toBe('144px');
    expect(textarea.className).toContain('max-h-36');
    expect(textarea.className).toContain('overflow-y-auto');

    // Enter with nativeEvent.isComposing = true must NOT submit
    const composingEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      isComposing: true,
    });
    textarea.dispatchEvent(composingEvent);
    expect(onSubmit).not.toHaveBeenCalled();

    // Enter with keyCode 229 (legacy IME processing key) must NOT submit
    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 229 });
    expect(onSubmit).not.toHaveBeenCalled();

    // Shift+Enter must NOT submit
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });
    expect(onSubmit).not.toHaveBeenCalled();

    // Normal Enter submits and resets input + inline height cleanly
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(textarea.value).toBe('');
    expect(textarea.style.height).toBe('');
  });

  it('5. AIChatMessages suppresses auto-scroll when scrolled up, reveals "Jump to latest", uses instant scroll during streaming deltas, and sets aria-busy cleanly', () => {
    const baseMessages: ChatMessage[] = [
      { id: 'welcome-1', role: 'assistant', text: 'Welcome to the briefing.' },
      { id: 'u-1', role: 'user', text: 'Explain the retry clamp.' },
      { id: 'a-1', role: 'assistant', text: 'Chunk 1.' },
    ];

    const baseProps = {
      settings: makeSettings(),
      isAuthorMode: false,
      onSaveReplyToQa: vi.fn(),
      onProposeConceptFromText: vi.fn(),
    };

    const { rerender } = render(
      <AIChatMessages
        {...baseProps}
        messages={baseMessages}
        busy={true}
        streamingMsgId="a-1"
      />
    );

    const logEl = screen.getByRole('log', { name: 'AI chat messages' });
    expect(logEl.getAttribute('aria-busy')).toBe('true');
    expect(logEl.getAttribute('aria-live')).toBe('off');

    const scrollToSpy = vi.fn();
    logEl.scrollTo = scrollToSpy;

    // Initially near bottom: streaming delta uses instant ('auto') scroll
    setScrollMetrics(logEl, { scrollHeight: 1000, clientHeight: 400, scrollTop: 580 });
    rerender(
      <AIChatMessages
        {...baseProps}
        messages={[
          ...baseMessages.slice(0, 2),
          { id: 'a-1', role: 'assistant', text: 'Chunk 1. Chunk 2.' },
        ]}
        busy={true}
        streamingMsgId="a-1"
      />
    );
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 1000, behavior: 'auto' });
    expect(within(logEl).queryByRole('button', { name: /Jump to latest/i })).toBeNull();

    // User scrolls up well away from the bottom (1000 - 100 - 400 = 500 >= 64)
    scrollToSpy.mockClear();
    setScrollMetrics(logEl, { scrollHeight: 1000, clientHeight: 400, scrollTop: 100 });
    fireEvent.scroll(logEl);

    // "Jump to latest" appears inside the scroll container
    const jumpBtn = within(logEl).getByRole('button', { name: /Jump to latest/i });
    expect(jumpBtn).toBeTruthy();

    // New streamed chunk arrives while scrolled up -> forced scroll-to-bottom is suppressed
    setScrollMetrics(logEl, { scrollHeight: 1200, clientHeight: 400, scrollTop: 100 });
    rerender(
      <AIChatMessages
        {...baseProps}
        messages={[
          ...baseMessages.slice(0, 2),
          { id: 'a-1', role: 'assistant', text: 'Chunk 1. Chunk 2. Chunk 3.' },
        ]}
        busy={true}
        streamingMsgId="a-1"
      />
    );
    expect(scrollToSpy).not.toHaveBeenCalled();

    // Clicking "Jump to latest" scrolls smoothly to bottom, hides the button, and re-engages sticky scroll
    fireEvent.click(jumpBtn);
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 1200, behavior: 'smooth' });
    expect(within(logEl).queryByRole('button', { name: /Jump to latest/i })).toBeNull();

    // Subsequent streamed chunk auto-scrolls again with instant behavior
    scrollToSpy.mockClear();
    setScrollMetrics(logEl, { scrollHeight: 1300, clientHeight: 400, scrollTop: 900 });
    rerender(
      <AIChatMessages
        {...baseProps}
        messages={[
          ...baseMessages.slice(0, 2),
          { id: 'a-1', role: 'assistant', text: 'Chunk 1. Chunk 2. Chunk 3. Chunk 4.' },
        ]}
        busy={true}
        streamingMsgId="a-1"
      />
    );
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 1300, behavior: 'auto' });

    // Finishing stream clears aria-busy, restores polite log mode, and announces completion once
    rerender(
      <AIChatMessages
        {...baseProps}
        messages={[
          ...baseMessages.slice(0, 2),
          { id: 'a-1', role: 'assistant', text: 'Chunk 1. Chunk 2. Chunk 3. Chunk 4.' },
        ]}
        busy={false}
        streamingMsgId={null}
      />
    );
    expect(logEl.getAttribute('aria-busy')).toBe('false');
    expect(logEl.getAttribute('aria-live')).toBe('polite');
    const statuses = within(logEl).getAllByRole('status');
    expect(statuses.some((s) => s.textContent?.includes('AI response complete.'))).toBe(true);
  });
});
