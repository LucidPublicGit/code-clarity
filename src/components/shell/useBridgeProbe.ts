import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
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

const STARTUP_RETRY_DELAY_MS = 1500;
const AI_SETTINGS_STORAGE_KEY = 'code-clarity.ai-settings.v1';

interface HealthProbeResponse {
  ok?: boolean;
  tools?: Partial<BridgeTools>;
}

interface ProvidersProbeResponse {
  providers?: { 'cli-gemini'?: { signedIn?: boolean } };
  gateways?: {
    truefoundry?: {
      hasApiKey?: boolean;
      baseUrl?: string | null;
      defaultModel?: string | null;
    };
  };
}

export interface UseBridgeProbeResult {
  bridgeOnline: boolean;
  bridgeTools: BridgeTools;
  probingBridge: boolean;
  refreshBridge: () => Promise<boolean>;
}

function hasStoredAiSettings(): boolean {
  try {
    return Boolean(localStorage.getItem(AI_SETTINGS_STORAGE_KEY));
  } catch {
    return false;
  }
}

/**
 * Probes the optional local bridge on startup (with one bounded retry for late-starting local
 * servers) and exposes a guarded manual `refreshBridge` trigger. When no user AI settings are
 * stored yet, auto-connects TrueFoundry if `TRUEFOUNDRY_API_KEY` is configured on the local
 * server, or falls back to local Gemini CLI when signed in.
 */
export function useBridgeProbe(
  setAiSettings: Dispatch<SetStateAction<AISettings>>
): UseBridgeProbeResult {
  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [bridgeTools, setBridgeTools] = useState<BridgeTools>(EMPTY_BRIDGE_TOOLS);
  const [probingBridge, setProbingBridge] = useState(false);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startupRetryConsumedRef = useRef(false);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const probeOnce = useCallback(
    async ({ allowStartupRetry }: { allowStartupRetry: boolean }): Promise<boolean> => {
      clearRetryTimer();
      if (!allowStartupRetry) {
        startupRetryConsumedRef.current = true;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const seq = ++requestSeqRef.current;

      if (mountedRef.current) {
        setProbingBridge(true);
      }

      let isOnline = false;

      try {
        const res = await fetch('/api/health', { signal: controller.signal });
        const data = (res.ok ? await res.json() : null) as HealthProbeResponse | null;

        if (!mountedRef.current || requestSeqRef.current !== seq) {
          return false;
        }

        if (data?.ok) {
          isOnline = true;
          const nextTools: BridgeTools = data.tools
            ? { ...EMPTY_BRIDGE_TOOLS, ...data.tools }
            : EMPTY_BRIDGE_TOOLS;
          setBridgeOnline(true);
          setBridgeTools(nextTools);

          if (!hasStoredAiSettings()) {
            fetch('/api/ai/providers', { signal: controller.signal })
              .then((r) => (r.ok ? r.json() : null))
              .then((pData: ProvidersProbeResponse | null) => {
                if (!mountedRef.current || requestSeqRef.current !== seq) return;
                const tfy = pData?.gateways?.truefoundry;
                if (tfy?.hasApiKey) {
                  setAiSettings((prev) =>
                    prev.provider === 'demo'
                      ? {
                          ...prev,
                          provider: 'truefoundry',
                          baseUrl: tfy.baseUrl || 'https://gateway.truefoundry.ai',
                          model: tfy.defaultModel || 'openai-main/gpt-4o-mini',
                          useLocalBridge: true,
                        }
                      : prev
                  );
                  return;
                }
                if (nextTools.gemini && pData?.providers?.['cli-gemini']?.signedIn) {
                  setAiSettings((prev) =>
                    prev.provider === 'demo'
                      ? { ...prev, provider: 'cli-gemini', model: 'auto' }
                      : prev
                  );
                }
              })
              .catch(() => {});
          }
        } else {
          setBridgeOnline(false);
          setBridgeTools(EMPTY_BRIDGE_TOOLS);
        }
      } catch {
        if (!mountedRef.current || requestSeqRef.current !== seq) {
          return false;
        }
        setBridgeOnline(false);
        setBridgeTools(EMPTY_BRIDGE_TOOLS);
      } finally {
        if (mountedRef.current && requestSeqRef.current === seq) {
          setProbingBridge(false);
        }
      }

      if (
        !isOnline &&
        allowStartupRetry &&
        !startupRetryConsumedRef.current &&
        mountedRef.current &&
        requestSeqRef.current === seq
      ) {
        startupRetryConsumedRef.current = true;
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          if (!mountedRef.current) return;
          void probeOnce({ allowStartupRetry: false });
        }, STARTUP_RETRY_DELAY_MS);
      }

      return isOnline;
    },
    [clearRetryTimer, setAiSettings]
  );

  const refreshBridge = useCallback(
    () => probeOnce({ allowStartupRetry: false }),
    [probeOnce]
  );

  useEffect(() => {
    mountedRef.current = true;
    startupRetryConsumedRef.current = false;
    void probeOnce({ allowStartupRetry: true });

    return () => {
      mountedRef.current = false;
      clearRetryTimer();
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [clearRetryTimer, probeOnce]);

  return { bridgeOnline, bridgeTools, probingBridge, refreshBridge };
}
