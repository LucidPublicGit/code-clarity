<div align="center">

# Code Clarity

**Turn sprawling Git, Perforce, and GitHub PR diffs into interactive, visual code-review briefings.**

Understand complex changes in minutes, walk reviewers through execution step by step, catch hidden assumptions, and share zero-setup offline `.clarity.html` briefings.

[![Local-First](https://img.shields.io/badge/architecture-local--first-10b981?style=flat-square)](SECURITY.md)
[![VCS](https://img.shields.io/badge/VCS-Git%20%7C%20Perforce%20%7C%20GitHub%20PRs-3b82f6?style=flat-square)](#quick-start)
[![Export](https://img.shields.io/badge/export-offline%20.clarity.html-8b5cf6?style=flat-square)](#portable-sharing--async-review-round-trip)
[![TypeScript](https://img.shields.io/badge/stack-TypeScript%20%2B%20React%2019-0ea5e9?style=flat-square)](#build--development)

[Visual Tour](#visual-tour) · [Built-In Demo](#built-in-interactive-demo) · [Quick Start](#quick-start) · [Sample Workflows](#sample-workflows--outputs) · [CLI & Coding Agents](#cli--coding-agent-pipeline) · [Security](SECURITY.md)

<br />

<img src="docs/images/overview-dark.png" alt="Code Clarity Overview — Executive summary, review progress, open TODO risks, and verification breakdown" width="100%" />

</div>

---

## Why Code Clarity?

Reading a large diff—especially an AI-generated changelist or cross-cutting systems PR—in raw file-by-file order forces every reviewer to reconstruct the mental model from scratch.

**Code Clarity** pairs your actual diff with a structured, interactive studio built around [proven human-learning principles](docs/HUMAN-LEARNING-SCIENCE.md):

- **Orient before reading lines:** Start with a plain-English executive summary, blast-radius layers (`Core Logic` / `Wiring & Headers` / `Tests`), and domain glossary popovers.
- **Step through runtime execution:** Walk reviewers through Happy Path and Edge Case traces in an IDE-style interactive debugger with Call Stacks, Variable Watches, and What-If branches.
- **Verify assumptions & ship async:** Track high-risk invariants, design alternatives (ADR-lite), verification proof, and Round 1 → Round 2+ diffs—then export a single self-contained `.clarity.html` file reviewers can open offline in any browser.

---

## Visual Tour

### Interactive Step-Through Debugger
Step through execution in runtime order (`←`, `→`, `Space`, `R`) with **Code Spotlight** dimming, **Call Stack** frames, **Watch variable diffs** (`prev → next`), line-anchored cautions, **What-If branch** jumps, and active-recall **Predict & Verify** checks (MCQ, free-text, or click-the-line Code Pinpoint).

<img src="docs/images/debugger-walkthrough.png" alt="Interactive Debugger with Code Spotlight, Call Stack, Variable Watches, inline cautions, and Code-Pinpoint check" width="100%" />

---

### Visual Core Concepts — Dark & Light / Projector Themes
Proposes key underlying domain concepts touched by a changelist and waits for confirmation before generating visual breakdowns: mental models, interactive multi-lane swimlane diagrams, cached Mermaid diagrams, segmented metric bar charts, before/after comparison tables, and annotated code pairs. Switch effortlessly between **Dark** and **Light / Projector** themes.

<table>
  <tr>
    <td width="50%">
      <img src="docs/images/concepts-visuals.png" alt="Core Concepts view with segmented SVG bar chart and Mermaid architecture diagram" width="100%" />
      <br />
      <sub><strong>Quantitative Charts &amp; Diagrams (Dark Theme):</strong> Segmented bar charts with baseline deltas, target markers, and downloadable Mermaid SVGs.</sub>
    </td>
    <td width="50%">
      <img src="docs/images/concepts-light-theme.png" alt="Core Concepts view in Light Projector theme showing interactive 3-lane swimlane flow diagram" width="100%" />
      <br />
      <sub><strong>Interactive Swimlanes (Light / Projector Theme):</strong> Step through multi-actor handoffs with keyboard navigation and live stage narratives.</sub>
    </td>
  </tr>
</table>

---

### Execution Flow & Branch Map
Zoom out to see every scenario lane, state mutation badge, and alternate edge-case fork at a glance—synchronized with the code snippet, call stack tree, and risks for the focused step.

<img src="docs/images/flow-graph.png" alt="Execution Flow Graph showing step blocks, What-If branches, and synchronized code/state panel" width="100%" />

---

### Audit, Blast Radius & Review Readiness
Automatically groups changed files into **Core Logic**, **Wiring & Headers**, **Tests**, and **Config**, visualizes cross-file dependencies and risk heat, tracks **Assumptions & TODOs**, records **Design Decisions (ADR-lite)** and **Verification Proof**, and compares **Revision Rounds** (`Round 1 → Round 2 → Round 3`).

<img src="docs/images/audit-readiness.png" alt="Audit and Review Readiness view showing Layer Churn Distribution and Cross-File Impact Map" width="100%" />

---

### Guided Presentation Mode (`P`)
Turn any review briefing into a full-screen Keynote + IDE walkthrough for live design reviews and team demos—complete with a customizable Story Rail, Code Spotlight, live clickable **Laser Line Highlighter**, Presenter Notes (`N`), and instant live question capture (`Q`).

<img src="docs/images/presentation-mode.png" alt="Guided Presentation Mode showing full-screen Live Code Trace slide with Code Spotlight and Predict & Verify" width="100%" />

---

## Built-In Interactive Demo

Launch Code Clarity and explore immediately—no repository or API key required. The studio opens with a full multi-file Unreal Engine Gameplay Ability System (GAS) demo changelist (**`CL #63104`: Predicted GameplayTag Parry Windows & Bounded 150ms Server Rewind**) showcasing:

- **3 files across all architectural layers:** `ParryGameplayAbility.h` (wiring), `ParryGameplayAbility.cpp` (core), and `ParryRewindAutomationTest.cpp` (test)
- **2 visual concepts** with mental models, interactive 3-lane swimlanes, Mermaid sequence/flowcharts, segmented latency bar charts, and active-recall checks
- **2 interactive debugger traces** (8-step Happy Path + 4-step Stagger Interrupt & Rollback edge case) with What-If branches and an intentional open reviewer catch (`EndAbility` cancel-truncation TODO)
- **3 revision rounds**, 4 verification cases, 11 glossary terms, and an 11-slide Presentation deck

---

## Quick Start

**Requirements:** Node.js 20+ (and optionally `git`, `p4`, or `gh` CLI for direct VCS import).

- **macOS / Linux:** `./scripts/setup.sh`
- **Windows (PowerShell):** `.\scripts\setup.ps1`
- **Check environment anytime:** `npm run doctor`

Or run manually:

```bash
npm install
npm run dev
```

- **Web Studio:** `http://localhost:5178`
- **Local Tools Server** (`git`, `p4`, `gh`, revision diffs, local CLI agents, API proxy): `http://127.0.0.1:4318`

---

## Which View Should I Use?

| View | Use it when you want to… |
| --- | --- |
| **Overview** | Get the 30-second executive summary, open TODO risks, verification status, and guided next step. |
| **Concepts** | Understand the underlying systems, swimlanes, charts, and recall checks before reading diffs. |
| **Flow** | Visualize execution paths, What-If branches, and caller/callee trees across scenarios. |
| **Diff** | Browse file-by-file unified/split diffs, word-level highlights, critical risks, and anchored notes. |
| **Debugger** | Step through runtime execution with Code Spotlight, call stacks, variable watches, and Predict Mode. |
| **Audit** | Inspect architectural layers, cross-file impact, assumptions, ADR decisions, verification, and sign-off. |
| **Q&A** | Ask or resolve line-anchored questions and merge async `.review.json` reviewer feedback. |

---

## Sample Workflows & Outputs

<details>
<summary><strong>Sample 1: Capture a Git, Perforce, or GitHub PR briefing in one command</strong></summary>

```bash
# Local Git commit, range, staged, or unstaged diff
npm run clarity -- from-git /path/to/repo HEAD~1..HEAD --auto-draft --open

# Perforce changelist (submitted, shelved -S, or pending unshelved)
npm run clarity -- from-p4 63104 --auto-draft --open

# GitHub Pull Request (URL or PR number via gh CLI / public .diff fallback)
npm run clarity -- from-pr https://github.com/org/repo/pull/123 --auto-draft -o pr-123.clarity.json

# Any unified diff file or stdin (-)
git diff main...HEAD | npm run clarity -- from-diff - --vcs git --cl "PR #123" --auto-draft -o pr-123.clarity.json
```

**Example terminal output (0 LLM tokens):**

```text
Wrote pr-123.clarity.json [auto-drafted, 0 tokens] (3 file(s), +127/-1, 3 boundary(s), 4 risk(s), 8 trace step(s))
```

</details>

<details>
<summary><strong>Sample 2: Token-efficient AI enrichment patch (<code>review.patch.json</code>)</strong></summary>

Instead of asking an AI agent to rewrite thousands of lines of raw diff JSON, run `inspect` for a compact hunk digest and merge a tiny patch (cutting token usage by **70–85%**):

```json
{
  "title": "Fix Missed High-Latency Parries with Predicted GameplayTag Windows and Server Rewind",
  "summary": "Gates parry activation with a predicted GAS GameplayTag window and rewinds a clamped 150ms server ring buffer so fair parries register without lag-switch exploits.",
  "fileMeta": {
    "file-parry-ability-cpp": {
      "category": "core",
      "summary": "Implements predicted GameplayTag gating, ring buffer recording, and 150ms clamped rewind."
    }
  },
  "assumptions": [
    {
      "id": "asm-cancel-truncate",
      "statement": "EndAbility() must truncate active ServerEndTime when bWasCancelled is true.",
      "category": "state",
      "severity": "high",
      "ifViolated": "Lagged melee hits can falsely parry after a mid-window stagger.",
      "guardOrMitigation": "Call RewindComp->TruncateActiveWindow() inside EndAbility() on cancel.",
      "status": "flagged",
      "anchor": {
        "fileId": "file-parry-ability-cpp",
        "startLine": 87,
        "endLine": 95,
        "label": "ParryGameplayAbility.cpp:87-95"
      }
    }
  ]
}
```

Merge and strictly validate in one step:

```bash
npm run clarity -- merge pr-123.clarity.json review.patch.json --append --json
```

</details>

<details>
<summary><strong>Sample 3: Copy-ready PR / Swarm / Slack review summary</strong></summary>

```bash
npm run clarity -- summary pr-123.clarity.json --format pr
# Also supports --format swarm | slack | json
```

```markdown
### 💬 Commented — `CL #63104`: Fix Missed High-Latency Parries with Predicted GameplayTag Windows and Server Rewind

- **Scope:** 3 files (+127/-1) · Medium impact
- **Verification:** 4/4 passed
- **Needs Attention Before Merge:**
  - **[HIGH · flagged]** `EndAbility()` must truncate active `FParryWindowSnapshot::ServerEndTime` when `bWasCancelled` is true (`ParryGameplayAbility.cpp:91`)
  - **[OPEN Q&A]** Does `EndAbility()` truncate the active ring-buffer snapshot's `ServerEndTime` if staggered 60ms into a parry? (`ParryGameplayAbility.cpp:87-95`)
```

</details>

---

## Portable Sharing & Async Review Round-Trip

Share complex reviews without asking teammates to install anything:

1. **Export a single offline `.clarity.html`:** Click **Share → Download reviewer briefing `.html`** (or run `npm run clarity -- export-html review.clarity.json -o review.clarity.html`). Mermaid diagrams are pre-rendered into both Dark and Light SVGs headlessly.
2. **Review offline in any browser:** Reviewers inspect diffs, step through traces, check off files/concepts, flag assumptions, add Q&A, and record a verdict (`Approve` / `Comment` / `Needs Changes`).
3. **Round-trip feedback cleanly:** Reviewers click **Export Feedback (`.review.json`)** and send back the tiny patch; authors drop it into Code Clarity to merge every question, verdict, and assumption update back into the source briefing.

---

## CLI & Coding-Agent Pipeline

Run via `npm run clarity -- <command>` or directly via `npx code-clarity <command>` / `node cli/bin.mjs <command>`. Every subcommand supports `--help` / `-h`.

```bash
# 1. Capture + instant zero-token auto-draft
npm run clarity -- from-git /path/to/repo HEAD~1..HEAD --auto-draft -o review.clarity.json

# 2. Print compact digest for a coding agent, then merge + validate a small patch
npm run clarity -- inspect review.clarity.json
npm run clarity -- merge review.clarity.json review.patch.json --append --json

# 3. Round 2+ revisions: apply a new diff while preserving concepts, traces & Q&A
npm run clarity -- revision review.clarity.json --git /path/to/repo --range HEAD~1..HEAD --label "Round 2"

# 4. Export a zero-setup standalone HTML briefing (pre-renders Dark + Light Mermaid SVGs)
npm run build:standalone   # once, if public/standalone-template.html is not built yet
npm run clarity -- export-html review.clarity.json -o review.clarity.html

# Utilities: review summaries, agent prompt, standalone validation
npm run clarity -- summary review.clarity.json --format pr|swarm|slack|json
npm run clarity -- prompt --out review.clarity.json
npm run clarity -- validate review.clarity.json --json
```

See [docs/AGENT-SKILL.md](docs/AGENT-SKILL.md) and [.agents/skills/code-clarity-brief/SKILL.md](.agents/skills/code-clarity-brief/SKILL.md) to wire Antigravity, Claude Code, Codex CLI, or Cursor directly into this pipeline.

---

## Bring-Your-Own AI & Local-First Security

- **Command Palette (`⌘K`):** Jump instantly to any file (`file:42`), concept, trace step, risk, Q&A item, or studio action.
- **Optional AI Agent Drawer (`⌘J`):** Works offline in local **Demo Mode** out of the box (no subscription or API key needed), or connects to your preferred provider:
  - **Enterprise Gateways & Pay-As-You-Go APIs (No CLI Subscription Needed):** **TrueFoundry AI Gateway** (with live `/models` discovery), **OpenAI / Ollama / LM Studio / OpenRouter / Custom Gateway** (LiteLLM, Azure OpenAI, Portkey, vLLM), **Anthropic API**, and **Gemini API**.
  - **Local CLI Subscriptions (Optional):** `gemini`, `codex`, and `claude` — invoked in read-only plan/sandbox modes.
  - Browser API keys stay in `sessionStorage` by default (cleared when the tab closes) unless you opt into `localStorage`.

### Enterprise & Non-Subscription AI Setup (TrueFoundry / Gateways)

**Option 1 — Configure in the UI (zero env vars):**
1. Open **Ask AI (`⌘J`)** → click the **Settings** gear icon.
2. Select **Enterprise Gateway (TrueFoundry)** (or **OpenAI / Local LLM / OpenRouter** → **Custom Gateway** for LiteLLM, Azure OpenAI, Portkey, vLLM, or Ollama).
3. Enter your **Gateway URL** (e.g. `https://gateway.truefoundry.ai` or `https://<tenant>.truefoundry.cloud/api/llm`) and **Gateway API Token**, then click **Fetch Models** to verify and load your allowed workspace models.

**Option 2 — Zero-click Server Environment Variables (Team / Shared Terminal):**

Export these before running `npm run dev` or `npm start` — Code Clarity auto-detects TrueFoundry on startup without pasting keys into the browser:

```bash
export TRUEFOUNDRY_BASE_URL="https://<tenant>.truefoundry.cloud/api/llm"
export TRUEFOUNDRY_API_KEY="tfy-..."
export TRUEFOUNDRY_MODEL="openai-main/gpt-4o-mini"   # optional default model

# Optional: only if your enterprise gateway runs inside a private VPC/VPN/Tailnet
export CLARITY_ALLOW_PRIVATE_GATEWAY="true"
# Optional: comma-separated private origins for non-TrueFoundry gateways (e.g. internal LiteLLM/vLLM)
# export CLARITY_ALLOWED_GATEWAY_ORIGINS="https://litellm.corp.internal"

npm run dev
```

Verify your setup anytime with `npm run doctor`.

- **Tight Local Security:** The local tools server binds to `127.0.0.1` by default and enforces strict `Host` / `Origin` / `Sec-Fetch-Site` checks, DNS-pinned SSRF protection (with explicit origin-scoped opt-in for private VPC gateways), `shell: false` VCS execution, symlink-safe filesystem isolation, pure-React XSS-safe Markdown, and sanitized SVGs. See [SECURITY.md](SECURITY.md) for the full threat model.

---

## Build & Development

```bash
npm run dev          # Vite UI (http://localhost:5178) + local tools server (127.0.0.1:4318)
npm run typecheck    # Strict TypeScript check across app, shared, server, and CLI
npm test             # Run the full Vitest test suite
npm run build        # Build standalone HTML template + production bundle
npm start            # Serve production build via local tools server
```
