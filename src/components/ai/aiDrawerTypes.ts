import type { AIProviderKind, AISettings, AssumptionItem, ClarityDocument } from '@shared/schema';

export interface BridgeTools {
  git: boolean;
  p4: boolean;
  gh?: boolean;
  claude: boolean;
  codex: boolean;
  gemini: boolean;
}

export type CLIProviderId = 'cli-gemini' | 'cli-codex' | 'cli-claude';

export interface ModelOption {
  id: string;
  label: string;
  description?: string;
}

export interface CLIProviderStatus {
  installed: boolean;
  signedIn: boolean;
  authHint: string;
  installCmd: string;
  loginCmd: string;
  models: ModelOption[];
}

export interface TrueFoundryGatewayStatus {
  configured: boolean;
  hasApiKey: boolean;
  baseUrl: string | null;
  defaultModel: string | null;
  allowPrivateGateway: boolean;
}

export interface DiscoverNotice {
  tone: 'success' | 'error';
  message: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  contextLabel?: string;
  failedPrompt?: string;
  failedContextLabel?: string;
}

export interface AIAgentDrawerProps {
  open: boolean;
  doc: ClarityDocument;
  settings: AISettings;
  bridgeOnline: boolean;
  bridgeTools: BridgeTools;
  isAuthorMode: boolean;
  queuedPrompt: { prompt: string; contextLabel?: string; nonce: number } | null;
  openSettingsNonce?: number;
  onClose: () => void;
  onUpdateSettings: (next: AISettings) => void;
  onSaveReplyToQa: (question: string, answer: string, contextLabel?: string) => void;
  onProposeConceptFromText: (title: string, relevance: string) => void;
  onPromoteRisk?: (
    statement: string,
    guard: string,
    contextLabel?: string,
    status?: AssumptionItem['status'],
    severity?: AssumptionItem['severity']
  ) => void;
  onScanProposals: () => void;
}

export const DEFAULT_CLI_STATUS: Record<CLIProviderId, CLIProviderStatus> = {
  'cli-gemini': {
    installed: false,
    signedIn: false,
    authHint: 'Sign in with Google via Gemini CLI (no API key needed)',
    installCmd: 'npm install -g @google/gemini-cli',
    loginCmd: 'gemini',
    models: [
      { id: 'auto', label: 'auto (Gemini default)' },
      { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash' },
      { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro' },
      { id: 'gemini-3.1-flash-lite', label: 'gemini-3.1-flash-lite' },
    ],
  },
  'cli-codex': {
    installed: false,
    signedIn: false,
    authHint: 'Sign in with your OpenAI / ChatGPT account via Codex CLI',
    installCmd: 'npm install -g @openai/codex',
    loginCmd: 'codex login',
    models: [
      { id: 'auto', label: 'auto (Codex default)' },
      { id: 'gpt-5.4', label: 'gpt-5.4' },
      { id: 'gpt-5.3-codex', label: 'gpt-5.3-codex' },
      { id: 'gpt-5.2-codex', label: 'gpt-5.2-codex' },
      { id: 'o3', label: 'o3' },
      { id: 'o4-mini', label: 'o4-mini' },
    ],
  },
  'cli-claude': {
    installed: false,
    signedIn: false,
    authHint: 'Sign in with your Anthropic / Claude subscription via Claude Code',
    installCmd: 'npm install -g @anthropic-ai/claude-code',
    loginCmd: 'claude',
    models: [
      { id: 'auto', label: 'auto (Claude default)' },
      { id: 'sonnet', label: 'sonnet (Latest Sonnet)' },
      { id: 'opus', label: 'opus (Latest Opus)' },
      { id: 'haiku', label: 'haiku (Fast Haiku)' },
    ],
  },
};

export const API_MODEL_PRESETS: Record<
  'truefoundry' | 'openai-compatible' | 'anthropic' | 'gemini',
  ModelOption[]
> = {
  truefoundry: [
    { id: 'openai-main/gpt-4o-mini', label: 'openai-main/gpt-4o-mini' },
    { id: 'openai-main/gpt-4o', label: 'openai-main/gpt-4o' },
    { id: 'anthropic/claude-sonnet-4', label: 'anthropic/claude-sonnet-4' },
    { id: 'google/gemini-2.5-pro', label: 'google/gemini-2.5-pro' },
    { id: 'google/gemini-2.5-flash', label: 'google/gemini-2.5-flash' },
  ],
  'openai-compatible': [
    { id: 'gpt-4o-mini', label: 'gpt-4o-mini (Fast)' },
    { id: 'gpt-4o', label: 'gpt-4o' },
    { id: 'o3-mini', label: 'o3-mini (Reasoning)' },
    { id: 'llama3.2', label: 'llama3.2 (Ollama local)' },
    { id: 'qwen2.5-coder:14b', label: 'qwen2.5-coder:14b (Ollama local)' },
  ],
  anthropic: [
    { id: 'claude-sonnet-4-20250514', label: 'claude-sonnet-4 (Recommended)' },
    { id: 'claude-opus-4-20250514', label: 'claude-opus-4 (Deepest)' },
    { id: 'claude-3-5-haiku-20241022', label: 'claude-3-5-haiku (Fast)' },
  ],
  gemini: [
    { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Fast)' },
    { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro (Deepest)' },
    { id: 'gemini-2.0-flash-lite', label: 'gemini-2.0-flash-lite' },
  ],
};

export const PROVIDER_LABELS: Record<AIProviderKind, string> = {
  'cli-gemini': 'Gemini CLI',
  'cli-codex': 'Codex CLI',
  'cli-claude': 'Claude Code',
  truefoundry: 'TrueFoundry Gateway',
  'openai-compatible': 'OpenAI / Local LLM',
  anthropic: 'Anthropic Claude',
  gemini: 'Google Gemini',
  demo: 'Offline Demo',
};

export function isCliProvider(provider: AIProviderKind): provider is CLIProviderId {
  return provider === 'cli-gemini' || provider === 'cli-codex' || provider === 'cli-claude';
}

export function makeWelcomeMsg(
  docId: string,
  clId: string,
  authorMode: boolean,
  bridgeOnline = false
): ChatMessage {
  if (authorMode) {
    return {
      id: `welcome-${docId}`,
      role: 'assistant',
      text: `Ready on **${clId}**. Ask about any diff line, design choice, or edge case, or request a Mermaid diagram. Connect your preferred model anytime in Settings.`,
    };
  }
  return {
    id: `welcome-${docId}`,
    role: 'assistant',
    text: bridgeOnline
      ? `Ask private questions about **${clId}** grounded in this briefing. Configure a provider in Settings for live answers, or try a quick prompt below.`
      : `Ask private questions about **${clId}** grounded in this briefing. Add an API key in Settings to use a live model, or try a quick prompt below.`,
  };
}

export function deriveConceptTitle(
  userPrompt: string,
  replyText: string,
  contextLabel?: string
): string {
  if (contextLabel && !/^step\s+\d+/i.test(contextLabel)) {
    const clean = contextLabel.replace(/^Concept:\s*/i, '').trim();
    if (clean.length >= 4 && clean.length <= 68) return clean;
  }
  const heading = replyText.match(/^#{1,3}\s+(.+)$/m)?.[1];
  if (heading) {
    const cleaned = heading.replace(/[*`]/g, '').replace(/Grounded Overview\s*·\s*/i, '').trim();
    if (cleaned.length >= 4) return cleaned.slice(0, 68);
  }
  const bold = replyText.match(/\*\*([^*]{4,60})\*\*/)?.[1];
  if (bold) return bold.trim();
  const sentence = userPrompt
    .replace(/^(explain|what is|how does|break down|go deeper on)\s+/i, '')
    .trim();
  return sentence.split(/[?.!\n]/)[0].trim().slice(0, 64) || 'Key Concept from AI Chat';
}
