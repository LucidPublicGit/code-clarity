import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { AIChatMessage } from '../shared/aiProtocol';
import {
  HttpError,
  checkBinary,
  isSafeCliOptionValue,
  sanitizeUpstreamError,
} from './security';

const execFileAsync = promisify(execFile);

export const CLI_CHAT_MAX_STDOUT_BYTES = 10 * 1024 * 1024;
export const DEFAULT_TERMINATE_GRACE_MS = 2000;

export type CLIProviderId = 'cli-gemini' | 'cli-codex' | 'cli-claude';

export interface CLIModelOption {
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
  models: CLIModelOption[];
}

export interface CliChatDispatch {
  kind: 'cli';
  provider: CLIProviderId;
  bin: string;
  args: string[];
  cwd: string;
}

export interface CliChatResult {
  stdout: string;
  stderr: string;
  aborted: boolean;
  timedOut: boolean;
  code: number | null;
}

export interface TerminatableChild {
  killed: boolean;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
  kill: (signal?: NodeJS.Signals | number) => boolean;
  once: (event: 'exit' | 'close', listener: (...args: unknown[]) => void) => unknown;
  off?: (event: 'exit' | 'close', listener: (...args: unknown[]) => void) => unknown;
  removeListener?: (event: 'exit' | 'close', listener: (...args: unknown[]) => void) => unknown;
}

const DEFAULT_GEMINI_MODELS: CLIModelOption[] = [
  { id: 'auto', label: 'auto (Gemini CLI default)', description: 'Lets Gemini pick the best model' },
  { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash', description: 'Fast everyday coding & Q&A' },
  { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro', description: 'Deep reasoning & complex architecture' },
  { id: 'gemini-3.1-flash-lite', label: 'gemini-3.1-flash-lite', description: 'Ultra-fast lightweight replies' },
];

const DEFAULT_CODEX_MODELS: CLIModelOption[] = [
  { id: 'auto', label: 'auto (Codex default)', description: 'Uses your ~/.codex/config.toml default' },
  { id: 'gpt-5.4', label: 'gpt-5.4', description: 'Flagship reasoning & code analysis' },
  { id: 'gpt-5.3-codex', label: 'gpt-5.3-codex', description: 'Codex-tuned software engineering model' },
  { id: 'gpt-5.2-codex', label: 'gpt-5.2-codex', description: 'Fast Codex engineering model' },
  { id: 'o3', label: 'o3', description: 'Deep multi-step reasoning' },
  { id: 'o4-mini', label: 'o4-mini', description: 'Fast reasoning & quick reviews' },
];

const DEFAULT_CLAUDE_MODELS: CLIModelOption[] = [
  { id: 'auto', label: 'auto (Claude Code default)', description: 'Uses your Claude Code default model' },
  { id: 'sonnet', label: 'sonnet (Latest Sonnet)', description: 'Fast, balanced code review & diagrams' },
  { id: 'opus', label: 'opus (Latest Opus)', description: 'Deepest architecture & edge-case analysis' },
  { id: 'haiku', label: 'haiku (Latest Haiku)', description: 'Fastest lightweight answers' },
];

const SAFE_CLI_SETUP_SCRIPTS: Record<
  CLIProviderId,
  { title: string; installCmd: string; loginCmd: string; note: string }
> = {
  'cli-gemini': {
    title: 'Code Clarity — Google Subscription OAuth (Gemini CLI)',
    installCmd: 'npm install -g @google/gemini-cli && gemini',
    loginCmd: 'gemini',
    note: 'Choose Login with Google, complete sign-in in your browser, then return to Code Clarity and click Refresh.',
  },
  'cli-codex': {
    title: 'Code Clarity — OpenAI / ChatGPT Sign-In (Codex CLI)',
    installCmd: 'npm install -g @openai/codex && codex login',
    loginCmd: 'codex login',
    note: 'Complete sign-in with your OpenAI / ChatGPT account in your browser, then return to Code Clarity and click Refresh.',
  },
  'cli-claude': {
    title: 'Code Clarity — Anthropic Sign-In (Claude Code CLI)',
    installCmd: 'npm install -g @anthropic-ai/claude-code && claude',
    loginCmd: 'claude',
    note: 'Follow the Claude Code sign-in prompt in your browser, then return to Code Clarity and click Refresh.',
  },
};

export const CLI_PROVIDER_BIN_MAP: Record<CLIProviderId, string> = {
  'cli-gemini': 'gemini',
  'cli-codex': 'codex',
  'cli-claude': 'claude',
};

let cachedGeminiModels: { fetchedAt: number; models: CLIModelOption[] } | null = null;
const terminatingChildren = new WeakSet<object>();

export function isCliProvider(provider: string): provider is CLIProviderId {
  return provider === 'cli-claude' || provider === 'cli-codex' || provider === 'cli-gemini';
}

export async function probeCliAiTools(): Promise<{
  claude: boolean;
  codex: boolean;
  gemini: boolean;
}> {
  const [claude, codex, gemini] = await Promise.all([
    checkBinary('claude'),
    checkBinary('codex'),
    checkBinary('gemini'),
  ]);
  return { claude, codex, gemini };
}

function parseGeminiModelList(stdout: string): CLIModelOption[] {
  const models: CLIModelOption[] = [];
  const lines = stdout.replace(/\r\n/g, '\n').split('\n');
  let current: CLIModelOption | null = null;

  for (const raw of lines) {
    const header = raw.match(/^([a-z0-9._-]+)\s+\(([^)]+)\)\s*$/i);
    if (header) {
      if (current) models.push(current);
      current = { id: header[1].trim(), label: header[2].trim() };
      continue;
    }
    const desc = raw.match(/^\s+Description:\s+(.+)$/);
    if (desc && current) {
      current.description = desc[1].trim();
    }
  }
  if (current) models.push(current);
  return models.length > 0 ? models : DEFAULT_GEMINI_MODELS;
}

async function checkGeminiAuthConfigured(): Promise<{ configured: boolean; authType?: string }> {
  if (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GENAI_USE_GCA ||
    process.env.GOOGLE_GENAI_USE_VERTEXAI
  ) {
    return { configured: true, authType: 'env' };
  }
  const geminiDir = path.join(os.homedir(), '.gemini');
  try {
    await fs.stat(path.join(geminiDir, 'oauth_creds.json'));
    return { configured: true, authType: 'google-oauth' };
  } catch {
    // check settings.json selectedType
  }
  try {
    const raw = await fs.readFile(path.join(geminiDir, 'settings.json'), 'utf-8');
    const parsed = JSON.parse(raw) as {
      selectedAuthType?: string;
      security?: { auth?: { selectedType?: string } };
    };
    const selected = parsed.security?.auth?.selectedType ?? parsed.selectedAuthType;
    if (selected) {
      return { configured: true, authType: selected };
    }
  } catch {
    // not configured yet
  }
  return { configured: false };
}

async function checkCodexAuthConfigured(
  installed: boolean
): Promise<{ configured: boolean; hint: string }> {
  if (process.env.OPENAI_API_KEY) {
    return { configured: true, hint: 'Connected via OPENAI_API_KEY' };
  }
  if (!installed) {
    return { configured: false, hint: 'Install Codex CLI and run `codex login`' };
  }
  try {
    const { stdout, stderr } = await execFileAsync('codex', ['login', 'status'], {
      timeout: 5000,
      shell: false,
    });
    const text = `${stdout} ${stderr}`.trim();
    if (/logged in/i.test(text)) {
      return { configured: true, hint: text.split('\n')[0] || 'Signed in with ChatGPT / OpenAI' };
    }
  } catch {
    // fall through
  }
  try {
    await fs.stat(path.join(os.homedir(), '.codex', 'auth.json'));
    return { configured: true, hint: 'Signed in via ~/.codex/auth.json' };
  } catch {
    return {
      configured: false,
      hint: 'Run `codex login` to sign in with your OpenAI / ChatGPT account',
    };
  }
}

async function checkClaudeAuthConfigured(
  installed: boolean
): Promise<{ configured: boolean; hint: string }> {
  if (process.env.ANTHROPIC_API_KEY) {
    return { configured: true, hint: 'Connected via ANTHROPIC_API_KEY' };
  }
  if (!installed) {
    return {
      configured: false,
      hint: 'Install Claude Code CLI and sign in with your Anthropic account',
    };
  }
  const claudeDir = path.join(os.homedir(), '.claude');
  for (const candidate of ['.credentials.json', 'credentials.json', 'settings.json']) {
    try {
      await fs.stat(path.join(claudeDir, candidate));
      return { configured: true, hint: 'Connected via Claude Code local session' };
    } catch {
      // try next
    }
  }
  return {
    configured: false,
    hint: 'Run `claude` once in Terminal to sign in with your Claude subscription',
  };
}

async function getGeminiModels(installed: boolean): Promise<CLIModelOption[]> {
  if (!installed) return DEFAULT_GEMINI_MODELS;
  const now = Date.now();
  if (cachedGeminiModels && now - cachedGeminiModels.fetchedAt < 5 * 60 * 1000) {
    return cachedGeminiModels.models;
  }
  try {
    const { stdout } = await execFileAsync('gemini', ['--list-models'], {
      timeout: 10000,
      maxBuffer: 1024 * 1024,
      shell: false,
    });
    const models = parseGeminiModelList(stdout);
    cachedGeminiModels = { fetchedAt: now, models };
    return models;
  } catch {
    return DEFAULT_GEMINI_MODELS;
  }
}

export async function getGeminiStatus(): Promise<{
  installed: boolean;
  signedIn: boolean;
  authType?: string;
  models: CLIModelOption[];
}> {
  const installed = await checkBinary('gemini');
  const [auth, models] = await Promise.all([
    checkGeminiAuthConfigured(),
    getGeminiModels(installed),
  ]);
  return {
    installed,
    signedIn: auth.configured,
    authType: auth.authType,
    models,
  };
}

export async function getCliProvidersStatus(): Promise<Record<CLIProviderId, CLIProviderStatus>> {
  const { claude: claudeInstalled, codex: codexInstalled, gemini: geminiInstalled } =
    await probeCliAiTools();
  const [geminiAuth, geminiModels, codexAuth, claudeAuth] = await Promise.all([
    checkGeminiAuthConfigured(),
    getGeminiModels(geminiInstalled),
    checkCodexAuthConfigured(codexInstalled),
    checkClaudeAuthConfigured(claudeInstalled),
  ]);

  return {
    'cli-gemini': {
      installed: geminiInstalled,
      signedIn: geminiAuth.configured,
      authHint: geminiAuth.configured
        ? 'Connected via Google OAuth'
        : 'Sign in with Google in Gemini CLI (no API key needed)',
      installCmd: 'npm install -g @google/gemini-cli',
      loginCmd: 'gemini',
      models: geminiModels,
    },
    'cli-codex': {
      installed: codexInstalled,
      signedIn: codexAuth.configured,
      authHint: codexAuth.hint,
      installCmd: 'npm install -g @openai/codex',
      loginCmd: 'codex login',
      models: DEFAULT_CODEX_MODELS,
    },
    'cli-claude': {
      installed: claudeInstalled,
      signedIn: claudeAuth.configured,
      authHint: claudeAuth.hint,
      installCmd: 'npm install -g @anthropic-ai/claude-code',
      loginCmd: 'claude',
      models: DEFAULT_CLAUDE_MODELS,
    },
  };
}

function escapePosixSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function escapeAppleScriptString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

export async function launchTerminalSetup(
  provider: CLIProviderId,
  action: 'login' | 'install'
): Promise<{ launched: boolean; message: string; command: string; platform: NodeJS.Platform }> {
  const cfg = SAFE_CLI_SETUP_SCRIPTS[provider];
  const command = action === 'install' ? cfg.installCmd : cfg.loginCmd;

  if (process.platform === 'darwin') {
    const extraPath = ['/opt/homebrew/bin', '/usr/local/bin', path.dirname(process.execPath)]
      .filter(Boolean)
      .join(':');
    const shellLine = [
      `export PATH=${escapePosixSingleQuote(extraPath)}:"$PATH"`,
      'clear',
      `printf '%s\\n' ${escapePosixSingleQuote(cfg.title)}`,
      `printf '%s\\n' ${escapePosixSingleQuote(cfg.note)}`,
      'echo ""',
      command,
    ].join('; ');
    const escaped = escapeAppleScriptString(shellLine);
    const script = `tell application "Terminal"\n  activate\n  do script "${escaped}"\nend tell`;
    try {
      await execFileAsync('osascript', ['-e', script], { timeout: 10000, shell: false });
      return {
        launched: true,
        platform: process.platform,
        message: `Opened Terminal to run \`${command}\`. ${cfg.note}`,
        command,
      };
    } catch {
      return {
        launched: false,
        platform: process.platform,
        message: `Could not open macOS Terminal automatically. Open Terminal, run \`${command}\`, complete sign-in, then click Refresh.`,
        command,
      };
    }
  }

  if (process.platform === 'win32') {
    return {
      launched: false,
      platform: process.platform,
      message: `Automatic terminal launch is only supported on macOS. Open PowerShell or Windows Terminal, run \`${command}\`, then click Refresh. ${cfg.note}`,
      command,
    };
  }

  return {
    launched: false,
    platform: process.platform,
    message: `Automatic terminal launch is only supported on macOS. Open your terminal, run \`${command}\`, then click Refresh. ${cfg.note}`,
    command,
  };
}

export function buildCombinedCliPrompt(
  systemPrompt: string,
  history: AIChatMessage[],
  userPrompt: string
): string {
  const historyBlock =
    history.length > 0
      ? `\n\n---\nPrior Conversation:\n${history
          .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
          .join('\n\n')}`
      : '';
  return `${systemPrompt}${historyBlock}\n\n---\n\n${userPrompt}`;
}

export function buildCliCommand(
  provider: CLIProviderId,
  combinedPrompt: string,
  selectedModel?: string
): { bin: string; args: string[] } {
  const model = selectedModel?.trim();
  if (model && model.startsWith('-')) {
    throw new HttpError(400, `Invalid model "${model}": cannot start with "-".`);
  }
  if (model && !isSafeCliOptionValue(model)) {
    throw new HttpError(400, `Invalid model "${model}".`);
  }
  const hasExplicitModel = Boolean(model && model !== 'auto');

  if (provider === 'cli-claude') {
    const args = ['--permission-mode', 'plan'];
    if (hasExplicitModel && model) args.push('--model', model);
    args.push('-p', combinedPrompt);
    return { bin: 'claude', args };
  }

  if (provider === 'cli-codex') {
    const args = ['exec', '--sandbox', 'read-only', '--ephemeral', '--skip-git-repo-check'];
    if (hasExplicitModel && model) args.push('-m', model);
    args.push('--', combinedPrompt);
    return { bin: 'codex', args };
  }

  // cli-gemini
  const args: string[] = [];
  if (hasExplicitModel && model) args.push('-m', model);
  args.push('--approval-mode', 'plan', '-o', 'text', '-p', combinedPrompt);
  return { bin: 'gemini', args };
}

export function detectCliAuthError(provider: CLIProviderId, combinedText: string): boolean {
  return (
    (provider === 'cli-gemini' && combinedText.includes('Please set an Auth method')) ||
    (provider === 'cli-codex' && /not logged in|codex login/i.test(combinedText)) ||
    (provider === 'cli-claude' && /not logged in|please login|anthropic_api_key/i.test(combinedText))
  );
}

/**
 * Gracefully terminates a spawned CLI child process:
 * 1. Sends `SIGTERM`.
 * 2. Arms an `.unref()`'d timer (`graceMs`, default 2000 ms) that escalates to `SIGKILL`
 *    if the child has not exited yet (ignoring `child.killed`, which flips true on `SIGTERM`).
 * 3. Clears the escalation timer immediately upon `'exit'` or `'close'`.
 */
export function terminateChildGracefully(
  child: TerminatableChild,
  graceMs = DEFAULT_TERMINATE_GRACE_MS
): () => void {
  if (child.exitCode != null || child.signalCode != null) {
    return () => {};
  }
  if (terminatingChildren.has(child)) {
    return () => {};
  }
  terminatingChildren.add(child);

  let done = false;
  let killTimer: ReturnType<typeof setTimeout> | null = null;

  const clearEscalation = () => {
    if (done) return;
    done = true;
    if (killTimer !== null) {
      clearTimeout(killTimer);
      killTimer = null;
    }
    const detach = child.off?.bind(child) ?? child.removeListener?.bind(child);
    if (detach) {
      detach('exit', clearEscalation);
      detach('close', clearEscalation);
    }
  };

  child.once('exit', clearEscalation);
  child.once('close', clearEscalation);

  try {
    child.kill('SIGTERM');
  } catch {
    clearEscalation();
    return clearEscalation;
  }

  const effectiveGrace = Number.isFinite(graceMs) && graceMs >= 0 ? graceMs : DEFAULT_TERMINATE_GRACE_MS;
  killTimer = setTimeout(() => {
    killTimer = null;
    if (done || child.exitCode != null || child.signalCode != null) {
      clearEscalation();
      return;
    }
    try {
      child.kill('SIGKILL');
    } catch {
      // Ignore ESRCH if the process exited right before SIGKILL
    }
    clearEscalation();
  }, effectiveGrace);

  if (typeof killTimer.unref === 'function') {
    killTimer.unref();
  }

  return clearEscalation;
}

export async function runCliChat(
  dispatch: CliChatDispatch,
  signal: AbortSignal,
  timeoutMs: number
): Promise<CliChatResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      resolve({ stdout: '', stderr: '', aborted: true, timedOut: false, code: null });
      return;
    }

    const child = spawn(dispatch.bin, dispatch.args, {
      cwd: dispatch.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });

    const stdoutChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBuf = '';
    let settled = false;
    let timedOut = false;

    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      terminateChildGracefully(child);
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        stdout: Buffer.concat(stdoutChunks).toString('utf-8'),
        stderr: stderrBuf,
        aborted: true,
        timedOut: false,
        code: null,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      terminateChildGracefully(child);
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        stdout: Buffer.concat(stdoutChunks).toString('utf-8'),
        stderr: stderrBuf,
        aborted: false,
        timedOut: true,
        code: null,
      });
    }, timeoutMs);

    signal.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > CLI_CHAT_MAX_STDOUT_BYTES) {
        terminateChildGracefully(child);
        if (settled) return;
        settled = true;
        cleanup();
        reject(new HttpError(502, `${dispatch.bin} output exceeded the 10 MB limit.`));
        return;
      }
      stdoutChunks.push(chunk);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBuf.length < 32768) {
        stderrBuf += chunk.toString('utf-8');
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        stdout: Buffer.concat(stdoutChunks).toString('utf-8'),
        stderr: stderrBuf,
        aborted: signal.aborted,
        timedOut,
        code,
      });
    });
  });
}

export async function streamCliChat(options: {
  dispatch: CliChatDispatch;
  signal: AbortSignal;
  timeoutMs: number;
  sendEvent: (payload: { delta?: string; done?: boolean; error?: string }) => void;
  endStream: () => void;
  maxStdoutBytes?: number;
}): Promise<void> {
  const { dispatch, signal, timeoutMs, sendEvent, endStream } = options;
  const maxStdoutBytes =
    typeof options.maxStdoutBytes === 'number' &&
    Number.isFinite(options.maxStdoutBytes) &&
    options.maxStdoutBytes > 0
      ? options.maxStdoutBytes
      : CLI_CHAT_MAX_STDOUT_BYTES;

  await new Promise<void>((resolve) => {
    if (signal.aborted) {
      endStream();
      resolve();
      return;
    }

    const child = spawn(dispatch.bin, dispatch.args, {
      cwd: dispatch.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });

    let stderrBuf = '';
    let stdoutSample = '';
    let stdoutBytes = 0;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      endStream();
      resolve();
    };

    const onAbort = () => {
      terminateChildGracefully(child);
      finish();
    };

    const timer = setTimeout(() => {
      if (settled) return;
      terminateChildGracefully(child);
      sendEvent({ error: `${dispatch.bin} timed out after ${Math.round(timeoutMs / 1000)}s.` });
      finish();
    }, timeoutMs);

    signal.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      if (settled) return;
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxStdoutBytes) {
        terminateChildGracefully(child);
        const limitLabel =
          maxStdoutBytes === CLI_CHAT_MAX_STDOUT_BYTES
            ? '10 MB'
            : `${maxStdoutBytes} bytes`;
        sendEvent({ error: `${dispatch.bin} output exceeded the ${limitLabel} limit.` });
        finish();
        return;
      }
      const text = chunk.toString('utf-8');
      if (stdoutSample.length < 4096) stdoutSample += text;
      if (text) sendEvent({ delta: text });
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (settled) return;
      if (stderrBuf.length < 8192) {
        stderrBuf += chunk.toString('utf-8');
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      const msg = err.message || String(err);
      if (/ENOENT/i.test(msg)) {
        sendEvent({
          error: `\`${dispatch.bin}\` is not installed yet. Open AI Settings (gear icon) and click "Install & Sign in".`,
        });
      } else {
        sendEvent({ error: sanitizeUpstreamError(msg, `${dispatch.bin} process error.`) });
      }
      finish();
    });

    child.on('close', (code) => {
      if (settled) return;
      if (signal.aborted) {
        finish();
        return;
      }
      const combinedErr = `${stdoutSample}\n${stderrBuf}`;
      if (detectCliAuthError(dispatch.provider, combinedErr)) {
        sendEvent({
          error: `Sign-in required for ${dispatch.bin}. Open AI Settings (gear icon) and click "Sign in" to connect your account.`,
        });
        finish();
        return;
      }
      if (code !== 0) {
        sendEvent({
          error: sanitizeUpstreamError(
            stderrBuf.trim(),
            `${dispatch.bin} exited with code ${code ?? 'unknown'}.`,
            300
          ),
        });
        finish();
        return;
      }
      sendEvent({ done: true });
      finish();
    });
  });
}
