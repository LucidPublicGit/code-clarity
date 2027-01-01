import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { AISettings } from '@shared/schema';
import type { BridgeTools } from '@/components/AIAgentDrawer';

const EMPTY_BRIDGE_TOOLS: BridgeTools = {
  git: false,
  p4: false,
  gh: false,
  claude: false,
  codex: false,
  gemini: false,
};

/**
 * Probes the optional local bridge once on startup; only auto-switches to `cli-gemini`
 * when no user AI settings are stored and the local Gemini CLI reports signed-in.
 */
export function useBridgeProbe(setAiSettings: Dispatch<SetStateAction<AISettings>>) {
  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [bridgeTools, setBridgeTools] = useState<BridgeTools>(EMPTY_BRIDGE_TOOLS);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; tools?: BridgeTools } | null) => {
        if (!data?.ok) return;
        setBridgeOnline(true);
        if (!data.tools) return;
        setBridgeTools(data.tools);
        if (data.tools.gemini && !localStorage.getItem('code-clarity.ai-settings.v1')) {
          fetch('/api/ai/providers', { signal: controller.signal })
            .then((r) => (r.ok ? r.json() : null))
            .then(
              (pData: { providers?: { 'cli-gemini'?: { signedIn?: boolean } } } | null) => {
                if (pData?.providers?.['cli-gemini']?.signedIn) {
                  setAiSettings((prev) =>
                    prev.provider === 'demo'
                      ? { ...prev, provider: 'cli-gemini', model: 'auto' }
                      : prev
                  );
                }
              }
            )
            .catch(() => {});
        }
      })
      .catch(() => {
        setBridgeOnline(false);
      });
    return () => controller.abort();
  }, [setAiSettings]);

  return { bridgeOnline, bridgeTools };
}
