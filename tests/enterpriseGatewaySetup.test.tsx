// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  buildGatewayModelsCandidateUrls,
  buildOpenAIChatUrl,
} from '@shared/aiProtocol';
import type { AISettings, ClarityDocument } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import * as aiClient from '@/lib/aiClient';
import { AIAgentDrawer, type BridgeTools } from '@/components/AIAgentDrawer';
import {
  getTrueFoundryEnvStatus,
  resolveChatDispatch,
  resolveOpenAICompatibleCredentials,
} from '../server/aiProxyUpstream';
import { assertResolvedHostSafe } from '../server/safeFetch';
import { HttpError, isExplicitPrivateGatewayOriginAllowed } from '../server/security';

const ONLINE_TOOLS: BridgeTools = {
  git: true,
  p4: false,
  gh: true,
  claude: false,
  codex: false,
  gemini: false,
};

function makeDoc(id: string): ClarityDocument {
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

const ENV_KEYS = [
  'TRUEFOUNDRY_BASE_URL',
  'TRUEFOUNDRY_API_KEY',
  'TRUEFOUNDRY_MODEL',
  'CLARITY_ALLOW_PRIVATE_GATEWAY',
  'CLARITY_ALLOWED_GATEWAY_ORIGINS',
] as const;

function saveEnv(): Record<string, string | undefined> {
  const snapshot: Record<string, string | undefined> = {};
  for (const key of ENV_KEYS) snapshot[key] = process.env[key];
  return snapshot;
}

function restoreEnv(snapshot: Record<string, string | undefined>): void {
  for (const key of ENV_KEYS) {
    if (snapshot[key] === undefined) delete process.env[key];
    else process.env[key] = snapshot[key];
  }
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe('1. Shared gateway URL normalization (shared/aiProtocol.ts)', () => {
  it('builds chat completion URLs cleanly across root, /v1, subpath, /chat/completions, and /models inputs', () => {
    expect(buildOpenAIChatUrl('https://gateway.truefoundry.ai')).toBe(
      'https://gateway.truefoundry.ai/chat/completions'
    );
    expect(buildOpenAIChatUrl('https://tenant.truefoundry.cloud/api/llm/')).toBe(
      'https://tenant.truefoundry.cloud/api/llm/chat/completions'
    );
    expect(buildOpenAIChatUrl('https://api.openai.com/v1/')).toBe(
      'https://api.openai.com/v1/chat/completions'
    );
    expect(buildOpenAIChatUrl('https://gateway.truefoundry.ai/chat/completions/')).toBe(
      'https://gateway.truefoundry.ai/chat/completions'
    );
    expect(buildOpenAIChatUrl('https://gateway.truefoundry.ai/models')).toBe(
      'https://gateway.truefoundry.ai/chat/completions'
    );
  });

  it('builds /models discovery candidate URLs without duplicating /v1 or appending onto /chat/completions', () => {
    expect(buildGatewayModelsCandidateUrls('https://gateway.truefoundry.ai/')).toEqual([
      'https://gateway.truefoundry.ai/models',
      'https://gateway.truefoundry.ai/v1/models',
    ]);
    expect(buildGatewayModelsCandidateUrls('https://api.openai.com/v1/')).toEqual([
      'https://api.openai.com/v1/models',
    ]);
    expect(
      buildGatewayModelsCandidateUrls('https://tenant.truefoundry.cloud/api/llm/chat/completions')
    ).toEqual([
      'https://tenant.truefoundry.cloud/api/llm/models',
      'https://tenant.truefoundry.cloud/api/llm/v1/models',
    ]);
    expect(
      buildGatewayModelsCandidateUrls('https://litellm.corp.example/v1/chat/completions')
    ).toEqual(['https://litellm.corp.example/v1/models']);
    expect(buildGatewayModelsCandidateUrls('https://gateway.truefoundry.ai/models')).toEqual([
      'https://gateway.truefoundry.ai/models',
    ]);
  });
});

describe('2. Server TrueFoundry env status & opt-in private VPC gateway security', () => {
  it('exposes safe TrueFoundry env status without leaking the API key and uses TRUEFOUNDRY_MODEL fallback', async () => {
    const snap = saveEnv();
    try {
      process.env.TRUEFOUNDRY_BASE_URL = 'https://tenant.truefoundry.cloud/api/llm';
      process.env.TRUEFOUNDRY_API_KEY = 'tfy-super-secret-value';
      process.env.TRUEFOUNDRY_MODEL = 'anthropic/claude-sonnet-4';
      delete process.env.CLARITY_ALLOW_PRIVATE_GATEWAY;

      const status = getTrueFoundryEnvStatus();
      expect(status).toEqual({
        configured: true,
        hasApiKey: true,
        baseUrl: 'https://tenant.truefoundry.cloud/api/llm',
        defaultModel: 'anthropic/claude-sonnet-4',
        allowPrivateGateway: false,
      });
      expect(JSON.stringify(status)).not.toContain('tfy-super-secret-value');

      const dispatch = await resolveChatDispatch(
        {
          provider: 'truefoundry',
          apiKey: '',
          baseUrl: 'https://tenant.truefoundry.cloud/api/llm',
          model: '',
          useLocalBridge: true,
        },
        'sys',
        [],
        'hello'
      );
      expect(dispatch.kind).toBe('openai');
      if (dispatch.kind === 'openai') {
        expect(dispatch.apiKey).toBe('tfy-super-secret-value');
        expect(dispatch.model).toBe('anthropic/claude-sonnet-4');
        expect(dispatch.allowPrivateNetwork).toBe(false);
      }
    } finally {
      restoreEnv(snap);
    }
  });

  it('permits RFC1918/CGNAT VPC gateway IPs ONLY for explicitly configured origins when CLARITY_ALLOW_PRIVATE_GATEWAY=true, while still blocking metadata/link-local and unconfigured hosts', async () => {
    const snap = saveEnv();
    try {
      process.env.TRUEFOUNDRY_BASE_URL = 'https://llm-gateway.corp.internal/api/llm';
      process.env.TRUEFOUNDRY_API_KEY = 'tfy-vpc-token';
      process.env.CLARITY_ALLOWED_GATEWAY_ORIGINS = 'https://litellm.corp.internal';
      delete process.env.CLARITY_ALLOW_PRIVATE_GATEWAY;

      // Default (opt-in disabled): private gateway origin is NOT allowed
      expect(
        isExplicitPrivateGatewayOriginAllowed('https://llm-gateway.corp.internal/api/llm', true)
      ).toBe(false);
      await expect(
        assertResolvedHostSafe(new URL('https://llm-gateway.corp.internal/api/llm'), {
          allowPrivateNetwork: false,
          dnsLookupImpl: async () => [{ address: '10.20.30.40', family: 4 }],
        })
      ).rejects.toBeInstanceOf(HttpError);

      // Opt-in enabled: configured TrueFoundry & allowed gateway origins permit RFC1918/CGNAT
      process.env.CLARITY_ALLOW_PRIVATE_GATEWAY = 'true';

      const tfResolved = resolveOpenAICompatibleCredentials({
        provider: 'truefoundry',
        baseUrl: 'https://llm-gateway.corp.internal/api/llm',
      });
      expect(tfResolved.allowPrivateNetwork).toBe(true);
      expect(tfResolved.apiKey).toBe('tfy-vpc-token');

      const litellmResolved = resolveOpenAICompatibleCredentials({
        provider: 'openai-compatible',
        baseUrl: 'https://litellm.corp.internal/v1',
        apiKey: 'sk-litellm',
      });
      expect(litellmResolved.allowPrivateNetwork).toBe(true);

      // Unconfigured internal host remains disallowed even with opt-in flag enabled
      const unconfigured = resolveOpenAICompatibleCredentials({
        provider: 'openai-compatible',
        baseUrl: 'https://random-internal.corp.internal/v1',
        apiKey: 'sk-other',
      });
      expect(unconfigured.allowPrivateNetwork).toBe(false);

      // RFC1918 + CGNAT resolve cleanly when allowPrivateNetwork is true
      await expect(
        assertResolvedHostSafe(new URL('https://llm-gateway.corp.internal/api/llm'), {
          allowPrivateNetwork: true,
          dnsLookupImpl: async () => [
            { address: '10.20.30.40', family: 4 },
            { address: '100.64.12.3', family: 4 },
          ],
        })
      ).resolves.toBeUndefined();

      // Cloud metadata (169.254.169.254) and IPv6 link-local (fe80::1) stay STRICTLY blocked
      await expect(
        assertResolvedHostSafe(new URL('https://llm-gateway.corp.internal/api/llm'), {
          allowPrivateNetwork: true,
          dnsLookupImpl: async () => [{ address: '169.254.169.254', family: 4 }],
        })
      ).rejects.toBeInstanceOf(HttpError);

      await expect(
        assertResolvedHostSafe(new URL('https://llm-gateway.corp.internal/api/llm'), {
          allowPrivateNetwork: true,
          dnsLookupImpl: async () => [{ address: 'fe80::1', family: 6 }],
        })
      ).rejects.toBeInstanceOf(HttpError);
    } finally {
      restoreEnv(snap);
    }
  });
});

describe('3. Enterprise AI settings UX (TrueFoundry env detection & Custom Gateway preset)', () => {
  it('auto-fills server TRUEFOUNDRY_BASE_URL + model on switch, offers 1-click Use server URL when mismatched, and supports Custom Gateway preset', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          providers: {},
          gateways: {
            truefoundry: {
              configured: true,
              hasApiKey: true,
              baseUrl: 'https://acme.truefoundry.cloud/api/llm',
              defaultModel: 'anthropic/claude-sonnet-4',
              allowPrivateGateway: false,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    vi.spyOn(aiClient, 'discoverGatewayModels').mockResolvedValue([
      { id: 'anthropic/claude-sonnet-4', label: 'anthropic/claude-sonnet-4' },
      { id: 'openai-main/gpt-4o', label: 'openai-main/gpt-4o' },
    ]);

    function Harness({ initial }: { initial: AISettings }) {
      const [settings, setSettings] = useState<AISettings>(initial);
      return (
        <AIAgentDrawer
          open
          doc={makeDoc('enterprise-ui-doc')}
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

    const { unmount } = render(
      <Harness
        initial={makeSettings({
          provider: 'openai-compatible',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-4o-mini',
        })}
      />
    );

    const drawer = screen.getByRole('dialog', { name: 'Interactive AI Agent' });

    // Clicking "Custom Gateway" opens Advanced connection options and reveals Base URL immediately
    fireEvent.click(within(drawer).getByRole('button', { name: 'Custom Gateway' }));
    const advDetails = within(drawer)
      .getByText('Advanced connection options')
      .closest('details') as HTMLDetailsElement;
    expect(advDetails.open).toBe(true);
    expect((within(advDetails).getByLabelText('Base URL') as HTMLInputElement).value).toBe('');

    // Wait for /api/ai/providers response, then switch to TrueFoundry
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith('/api/ai/providers');
    });

    fireEvent.change(within(drawer).getByLabelText('Provider'), {
      target: { value: 'truefoundry' },
    });

    // Server baseUrl and model are auto-populated and Server env ready badge is shown
    expect((within(drawer).getByLabelText('Gateway URL') as HTMLInputElement).value).toBe(
      'https://acme.truefoundry.cloud/api/llm'
    );
    expect(within(drawer).getByText('Server env ready')).toBeTruthy();

    // Fetch Models succeeds with positive status message
    fireEvent.click(within(drawer).getByRole('button', { name: /Fetch Models/i }));
    expect(
      await within(drawer).findByText(/Connected — loaded 2 model\(s\) from gateway\./i)
    ).toBeTruthy();

    // Changing Gateway URL away from server URL shows 1-click "Use server URL" recovery button
    fireEvent.change(within(drawer).getByLabelText('Gateway URL'), {
      target: { value: 'https://gateway.truefoundry.ai' },
    });
    const useServerUrlBtn = within(drawer).getByRole('button', { name: 'Use server URL' });
    fireEvent.click(useServerUrlBtn);
    expect((within(drawer).getByLabelText('Gateway URL') as HTMLInputElement).value).toBe(
      'https://acme.truefoundry.cloud/api/llm'
    );

    unmount();
  });
});
