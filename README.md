# Code Clarity

Interactive, snappy briefing studio for understanding, presenting, and getting AI-generated changelists approved in code reviews (Perforce `p4`, Git, GitHub PRs, or unified diffs).

## What It Does

- **Multi-Source CL & PR Import:** Load changes directly from local **Git** (`HEAD`, `staged`, `unstaged`, SHA, or `base..head`), **Perforce** (`p4 describe -du` with automatic shelved `-S -du` fallback), **GitHub Pull Requests** (URL or PR number via `gh` CLI or direct public `.diff` fallback), or pasted unified diffs. Save, organize, and **rename** bundles in your local studio library.
- **Core Concepts with Confirmation Gate:** Proposes key domain concepts touched by a CL (e.g., Unreal GAS `FPredictionKey` lifecycle, GameplayTag activation gating, bounded server rewind ring buffers) and waits for your explicit confirmation before generating visual breakdowns.
- **Proven Human-Learning Breakdowns:** Mental models & analogies, cached Mermaid sequence/flow diagrams, interactive multi-lane flow timelines, SVG metric/bit-budget bar charts, before/after comparison tables, annotated code snippets, embedded images, and active-recall checks.
- **Interactive Fake "Debug" Walkthrough + AI Trace Generator + Step Editor:** IDE-styled step-through debugger with scenario switching, **Code Spotlight** dimming, **Interactive What-If Branch pills**, keyboard stepping (`←`, `→`, `Space`, `R`), Call Stack frames, Watch variable diffs (`prev → next`), line-anchored runtime callouts, one-click AI Trace Generation, and an inline Author Step Editor.
- **Audit & Review Readiness Suite:**
  - **Blast-Radius & Change Map:** Groups files into Core Logic vs. Wiring/Headers vs. Tests/Config and maps subsystem boundary crossings.
  - **Assumptions, Invariants & Risk Audit Matrix:** Tracks hidden AI assumptions with severity/status filters and one-click AI Risk Audit.
  - **Design Decisions & Alternatives Considered (ADR-Lite):** Side-by-side chosen approach vs. rejected alternatives.
  - **Verification & Proof Evidence:** Automated test outputs, manual test matrices, benchmarks, and screenshots.
  - **Revision Rounds (Round 1 → Round 2) & Review Sign-Off Exporter:** Diffs new revisions onto an existing bundle while preserving concepts/traces/Q&A, marks resolved Q&As, and exports copy-ready review summaries for **Perforce Swarm**, **GitHub PRs**, or **Slack**.
- **Guided Presentation Mode (`P`) & Light / Projector Theme:** Full-screen Keynote + IDE presenter overlay with customizable Story Rail, Code Spotlight, live clickable **Laser Line Highlighter**, Presenter Notes (`N`), instant live question capture (`Q`), and a **Light / Projector & Dark theme toggle** for bright conference rooms and screenshares.
- **Command Palette (`⌘K`) & Bring-Your-Own-AI Agent Drawer (`⌘J`):**
  - **Command Palette (`⌘K`):** Instantly jump to any file, concept, trace step, Q&A item, or studio action (leaving `⌘P` free for native print).
  - **AI Agent Drawer (`⌘J`):** Universal 1-click model picker supporting **TrueFoundry AI Gateway** (with live `/models` discovery for `provider_account/model_name`), **Google Subscription OAuth (`gemini` CLI)**, **OpenAI / ChatGPT (`codex` CLI)**, **Claude Code (`claude` CLI)**, **OpenAI / Ollama / OpenRouter**, **Anthropic API**, and **Gemini API** (API keys stay in browser `sessionStorage` by default, with optional persistent `localStorage`).
- **Portable Sharing (`.clarity.json` + Standalone `.clarity.html`) & `.review.json` Feedback Round-Trip:**
  - Export a versioned `.clarity.json` or a zero-setup single-file standalone `.clarity.html` viewer to share asynchronously.
  - Reviewers opening the standalone `.clarity.html` can add Q&A, check off files/concepts, flag assumptions, record a verdict, and click **Export Feedback (`.review.json`)** — then authors import and merge that `.review.json` patch right back into the main studio.

## Quick Start (One-Command Setup)

- **macOS / Linux:** `./scripts/setup.sh`
- **Windows (PowerShell):** `.\scripts\setup.ps1`
- **Check environment anytime:** `npm run doctor`

Or run manually:
```bash
npm install
npm run dev
```

- Web UI: `http://localhost:5178`
- Local Tools Server (`git`, `p4`, `gh`, revision diffs, local CLI agents, TrueFoundry/API proxy): `http://127.0.0.1:4318`

## Which View Should I Use?

| View | Use it when you want to… |
| --- | --- |
| **Overview** | Get the 30-second executive summary, blast radius, key files, and review progress. |
| **Concepts** | Understand the underlying systems, diagrams, and quick recall checks before reading lines. |
| **Flow** | Trace execution paths and call stacks visually across scenarios. |
| **Diff** | Browse file-by-file code diffs, critical risks, and anchored notes. |
| **Debugger** | Step through runtime execution with Code Spotlight, call stack, variable watches, and What-If branches. |
| **Audit** | Inspect architectural layers (Core/Wiring/Tests), blast radius, assumptions, decisions, verification, and sign-off. |
| **Q&A** | Ask or resolve line-anchored review questions and track async `.review.json` feedback. |

## CLI & Coding-Agent Skill (Token-Efficient Pipeline)

Run via `npm run clarity -- <command>` or directly via the portable bin (`npx code-clarity <command>` / `node cli/bin.mjs <command>`). Every subcommand supports `--help` / `-h`.

```bash
# 1. Capture + instant local auto-draft (no AI needed) in ONE command
npm run clarity -- from-git /path/to/repo HEAD~1..HEAD --auto-draft -o review.clarity.json
# or Perforce (submitted, shelved, or pending unshelved):
npm run clarity -- from-p4 63104 --auto-draft --open
# or pipe any unified diff (file or stdin `-`):
npm run clarity -- from-diff changes.diff --vcs perforce --cl "CL #63104" --auto-draft --open
# or GitHub PR: npm run clarity -- from-pr https://github.com/org/repo/pull/123 --auto-draft -o review.clarity.json
# (`--save` saves into the local studio library; `--open` saves and launches `http://127.0.0.1:4318/?bundle=...` directly)
# (Need to draft an existing bundle separately? Run: npm run clarity -- auto-draft review.clarity.json)

# 2. Optional AI enrichment: print a tiny digest, then merge + validate a small patch
npm run clarity -- inspect review.clarity.json
npm run clarity -- merge review.clarity.json review.patch.json
# Add --append to merge concepts/traces/qa/assumptions/decisions by id instead of replacing
# Add --json for machine-readable CI/agent output

# 3. Round 2+ revisions: apply a new diff while preserving concepts, traces & Q&A
npm run clarity -- revision review.clarity.json --git /path/to/repo --range HEAD~1..HEAD --label "Round 2"
# Also supports --p4 <cl>, --pr <url|num>, or --diff <file>, plus -o <out.clarity.json> and --json

# 4. Validate & share a zero-setup standalone HTML briefing for async reviewers
npm run build:standalone   # once, if public/standalone-template.html is not built yet
npm run clarity -- export-html review.clarity.json -o review.clarity.html
# Pre-renders dark + light Mermaid SVG diagrams headlessly by default
# (pass --theme dark|light for a default theme hint or --no-mermaid-render for source fallback)

# Print coding-agent prompt, generate a copy-ready PR/Swarm/Slack/JSON review summary, validate standalone, or inspect help
npm run clarity -- summary review.clarity.json --format pr|swarm|slack|json
npm run clarity -- prompt --out review.clarity.json
npm run clarity -- validate review.clarity.json --json
npm run clarity -- --help
```

See [docs/AGENT-SKILL.md](docs/AGENT-SKILL.md) and [.agents/skills/code-clarity-brief/SKILL.md](.agents/skills/code-clarity-brief/SKILL.md) for wiring coding agents directly into your workflow.

## Build & Production Preview

```bash
npm run build
npm start
```
