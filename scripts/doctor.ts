#!/usr/bin/env tsx
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

interface CheckResult {
  name: string;
  required: boolean;
  status: 'ok' | 'warn' | 'missing';
  detail: string;
  fix?: string;
}

async function commandVersion(cmd: string, args: string[]): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { timeout: 5000 });
    const first = (stdout || stderr).trim().split('\n')[0]?.trim();
    return first || 'installed';
  } catch {
    return null;
  }
}

async function commandSucceeds(cmd: string, args: string[]): Promise<boolean> {
  try {
    await execFileAsync(cmd, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.stat(p);
    return true;
  } catch {
    return false;
  }
}

async function hasGeminiSettingsAuth(geminiDir: string): Promise<boolean> {
  try {
    const raw = await fs.readFile(path.join(geminiDir, 'settings.json'), 'utf-8');
    const parsed = JSON.parse(raw) as {
      selectedAuthType?: string;
      security?: { auth?: { selectedType?: string } };
    };
    return Boolean(parsed.security?.auth?.selectedType ?? parsed.selectedAuthType);
  } catch {
    return false;
  }
}

async function runDoctor(): Promise<void> {
  const results: CheckResult[] = [];
  const home = os.homedir();

  // 1. Node.js >= 20
  const major = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
  results.push({
    name: 'Node.js (>= 20)',
    required: true,
    status: major >= 20 ? 'ok' : 'missing',
    detail: `v${process.versions.node}`,
    fix:
      major >= 20
        ? undefined
        : 'Install Node 20+ (macOS: `brew install node` | Windows: `winget install OpenJS.NodeJS.LTS`)',
  });

  // 2. Git
  const gitVer = await commandVersion('git', ['--version']);
  results.push({
    name: 'Git CLI',
    required: false,
    status: gitVer ? 'ok' : 'warn',
    detail: gitVer || 'Not found (needed for local Git CL import)',
    fix: gitVer ? undefined : 'Install Git (macOS: `xcode-select --install` | Windows: `winget install Git.Git`)',
  });

  // 3. Perforce (p4)
  const p4Ver = await commandVersion('p4', ['-V']);
  results.push({
    name: 'Perforce CLI (p4)',
    required: false,
    status: p4Ver ? 'ok' : 'warn',
    detail: p4Ver ? 'Installed' : 'Not on PATH (optional — pasted `p4 describe -du` diffs still work)',
    fix: p4Ver ? undefined : 'Install Helix CLI (p4) from Perforce or paste `p4 describe -du <CL>` in Load CL',
  });

  // 4. GitHub CLI (gh)
  const ghVer = await commandVersion('gh', ['--version']);
  const ghSignedIn =
    Boolean(process.env.GITHUB_TOKEN || process.env.GH_TOKEN) ||
    (ghVer ? await commandSucceeds('gh', ['auth', 'status']) : false);
  results.push({
    name: 'GitHub CLI (gh)',
    required: false,
    status: ghVer && ghSignedIn ? 'ok' : 'warn',
    detail: !ghVer
      ? 'Not installed (optional — full GitHub PR URLs still work via direct fallback)'
      : ghSignedIn
        ? `${ghVer} · signed in`
        : `${ghVer} · installed, sign-in needed (public PR URLs still work)`,
    fix: !ghVer
      ? 'Install GitHub CLI (macOS: `brew install gh` | Windows: `winget install GitHub.cli`) and run `gh auth login`'
      : ghSignedIn
        ? undefined
        : 'Run `gh auth login` (or set `GH_TOKEN` / `GITHUB_TOKEN`) for private repos & numeric PR lookup',
  });

  // 5. Google Gemini CLI (OAuth) — aligned with server/aiProxy.ts checkGeminiAuthConfigured
  const geminiVer = await commandVersion('gemini', ['--version']);
  const geminiDir = path.join(home, '.gemini');
  const geminiSignedIn =
    Boolean(
      process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_GENAI_USE_GCA ||
        process.env.GOOGLE_GENAI_USE_VERTEXAI
    ) ||
    (await fileExists(path.join(geminiDir, 'oauth_creds.json'))) ||
    (await hasGeminiSettingsAuth(geminiDir));
  results.push({
    name: 'Google Gemini CLI (OAuth)',
    required: false,
    status: geminiVer && geminiSignedIn ? 'ok' : 'warn',
    detail: !geminiVer
      ? 'Not installed (optional — enables Google subscription OAuth)'
      : geminiSignedIn
        ? `v${geminiVer} · signed in`
        : `v${geminiVer} · installed, sign-in needed`,
    fix: !geminiVer
      ? 'npm install -g @google/gemini-cli && gemini'
      : geminiSignedIn
        ? undefined
        : 'Run `gemini` once and choose "Login with Google" (or click Sign in inside Code Clarity)',
  });

  // 6. OpenAI Codex CLI — aligned with server/aiProxy.ts checkCodexAuthConfigured
  const codexVer = await commandVersion('codex', ['--version']);
  const codexStatus = codexVer ? await commandVersion('codex', ['login', 'status']) : null;
  const codexHasAuthFile = await fileExists(path.join(home, '.codex', 'auth.json'));
  const codexSignedIn =
    Boolean(process.env.OPENAI_API_KEY) ||
    Boolean(codexStatus && /logged in/i.test(codexStatus)) ||
    codexHasAuthFile;
  results.push({
    name: 'OpenAI Codex CLI',
    required: false,
    status: codexVer && codexSignedIn ? 'ok' : 'warn',
    detail: !codexVer
      ? 'Not installed (optional — enables ChatGPT/OpenAI OAuth)'
      : codexSignedIn
        ? `${codexVer} · ${codexStatus && /logged in/i.test(codexStatus) ? codexStatus : 'signed in'}`
        : `${codexVer} · installed, sign-in needed`,
    fix: !codexVer
      ? 'npm install -g @openai/codex && codex login'
      : codexSignedIn
        ? undefined
        : 'Run `codex login` (or click Sign in inside Code Clarity)',
  });

  // 7. Claude Code CLI — aligned with server/aiProxy.ts checkClaudeAuthConfigured
  const claudeVer = await commandVersion('claude', ['--version']);
  const claudeDir = path.join(home, '.claude');
  const claudeSignedIn =
    Boolean(process.env.ANTHROPIC_API_KEY) ||
    (await fileExists(path.join(claudeDir, '.credentials.json'))) ||
    (await fileExists(path.join(claudeDir, 'credentials.json'))) ||
    (await fileExists(path.join(claudeDir, 'settings.json')));
  results.push({
    name: 'Claude Code CLI',
    required: false,
    status: claudeVer && claudeSignedIn ? 'ok' : 'warn',
    detail: !claudeVer
      ? 'Not installed (optional — enables Claude subscription CLI)'
      : claudeSignedIn
        ? `${claudeVer} · connected`
        : `${claudeVer} · installed, sign-in needed`,
    fix: !claudeVer
      ? 'npm install -g @anthropic-ai/claude-code && claude'
      : claudeSignedIn
        ? undefined
        : 'Run `claude` once to sign in',
  });

  // 8. TrueFoundry / Enterprise AI Gateway env (optional — no CLI subscription needed)
  const tfyBase = process.env.TRUEFOUNDRY_BASE_URL?.trim();
  const tfyHasKey = Boolean(process.env.TRUEFOUNDRY_API_KEY?.trim());
  const tfyModel = process.env.TRUEFOUNDRY_MODEL?.trim();
  const privateGw =
    process.env.CLARITY_ALLOW_PRIVATE_GATEWAY?.trim().toLowerCase() === 'true' ||
    process.env.CLARITY_ALLOW_PRIVATE_GATEWAY?.trim() === '1';
  const hasTfyEnv = Boolean(tfyBase || tfyHasKey);
  const tfyParts = [
    tfyBase || 'default gateway',
    tfyHasKey ? 'API key set' : 'no server API key',
    ...(tfyModel ? [`model=${tfyModel}`] : []),
    ...(privateGw ? ['private VPC allowed'] : []),
  ];
  results.push({
    name: 'TrueFoundry AI Gateway',
    required: false,
    status: hasTfyEnv ? 'ok' : 'warn',
    detail: hasTfyEnv
      ? `Configured via env (${tfyParts.join(' · ')})`
      : 'No subscription needed — configure in Ask AI (⌘J) → Enterprise Gateway (TrueFoundry), or export TRUEFOUNDRY_BASE_URL + TRUEFOUNDRY_API_KEY',
  });

  // 9. Global coding-agent skill
  const globalAgySkill = await fileExists(
    path.join(home, '.gemini', 'antigravity', 'skills', 'code-clarity-brief', 'SKILL.md')
  );
  const globalClaudeSkill = await fileExists(
    path.join(home, '.claude', 'skills', 'code-clarity-brief', 'SKILL.md')
  );
  results.push({
    name: 'Global Agent Skill',
    required: false,
    status: globalAgySkill || globalClaudeSkill ? 'ok' : 'warn',
    detail:
      globalAgySkill || globalClaudeSkill
        ? `Installed (${[globalAgySkill && 'Antigravity', globalClaudeSkill && 'Claude'].filter(Boolean).join(', ')})`
        : 'Repo-local only (run `./scripts/setup.sh` or `setup.ps1` to install globally)',
  });

  console.log('\nCode Clarity — Environment Doctor\n');
  const icon = { ok: '✓', warn: '•', missing: '✗' } as const;
  let hasRequiredFailure = false;

  for (const r of results) {
    if (r.required && r.status === 'missing') hasRequiredFailure = true;
    const tag = r.required ? '[REQUIRED]' : '[OPTIONAL]';
    console.log(`  ${icon[r.status]} ${r.name.padEnd(28)} ${tag}  ${r.detail}`);
    if (r.fix) {
      console.log(`      → Fix: ${r.fix}`);
    }
  }

  console.log('\nQuick start: `npm run dev`  (Web: http://localhost:5178 · Bridge: http://127.0.0.1:4318)\n');
  if (hasRequiredFailure) process.exit(1);
}

runDoctor().catch((err) => {
  console.error(err);
  process.exit(1);
});
