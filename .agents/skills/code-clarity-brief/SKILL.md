---
name: code-clarity-brief
description: Generate, validate, and export a Code Clarity (.clarity.json / .clarity.html) review brief from Git, Perforce, or GitHub PRs using a token-efficient script-first pipeline (scaffold → auto-draft → inspect → small patch → merge).
---

# Code Clarity Brief (Token-Efficient Pipeline)

Run scripts for all mechanical work. **Never read or rewrite the full `.clarity.json` file's `files[].lines` array** — use `inspect` and `merge` so you only spend tokens on human judgment. Pass `--help` / `-h` to any subcommand for usage details.

## Pipeline

1. **Scaffold + Zero-Token Pre-Fill** (Git `HEAD`/`staged`/`unstaged`/`base..head`, Perforce CL/`default`, or GitHub PR URL/number):
   ```bash
   npm run clarity -- from-git <repo> <target> -o <out.clarity.json>
   # or Perforce:  npm run clarity -- from-p4 <cl|default> --cwd <ws> -o <out.clarity.json>
   # or GitHub PR: npm run clarity -- from-pr <pr-url-or-number> -o <out.clarity.json>
   npm run clarity -- auto-draft <out.clarity.json>
   ```
   `auto-draft` populates `changeMap`, file categories, baseline `traces`, static-check `assumptions`, and `presentation` slides at **0 LLM tokens**.

2. **Read Only the Compact Digest** (10–20× smaller than raw JSON):
   ```bash
   npm run clarity -- inspect <out.clarity.json>
   ```

3. **Write a Small Enrichment Patch (`<out>.patch.json`)**:
   Include only the high-value fields you are improving (omit `files[]` and `vcs`):
   - `title`, `summary` (2–3 plain-English sentences: problem solved + high-level fix).
   - `fileMeta`: `{ "<fileId>": { "category": "core|wiring|test|config", "summary": "1-line role" } }`.
   - `conceptProposals`: 3–5 core underlying mechanisms/subsystems (not surface file summaries), **always `"status": "pending"`** for human confirmation. When authoring `concepts[]`, follow the 5-part Concept Breakdown Blueprint below.
   - `traces`: Runtime-order Happy Path + Edge Case linked via `branches[]`, using exact `fileId`s and line bounds from `inspect`.
   - `assumptions`, `decisions`, `verification` (real commands/results only), and distinct `qa`.
     - For `assumptions[].status`: use `"flagged"` for known bugs or missing guards (TODO / fix pending; `guardOrMitigation` states the required fix), `"unverified"` for invariants still needing reviewer check (`guardOrMitigation` states what to verify), and `"verified"` for safeguards already implemented in this diff (`guardOrMitigation` cites the exact file/line/guard).
   *(Need exact patch field shapes? Run `npm run clarity -- prompt`.)*

4. **Merge + Strictly Validate in One Step**:
   ```bash
   npm run clarity -- merge <out.clarity.json> <out>.patch.json
   # Add --append to merge concepts/traces/qa/assumptions/decisions by id without overwriting existing entries
   # Add --json for machine-readable validation output ({ valid, errors, warnings, issues, summary })
   ```
   Preserves all diff lines, clamps line bounds safely (including `qa[].anchor` and `assumptions[].anchor`), validates v1.0 schema, and exits `0` when clean. Remove `<out>.patch.json` afterward.
   To validate any bundle standalone in CI or scripts:
   ```bash
   npm run clarity -- validate <out.clarity.json> --json
   ```

5. **Optional — Export Standalone `.clarity.html` for Async Review**:
   ```bash
   npm run clarity -- export-html <out.clarity.json> -o <out.clarity.html>
   ```
   (Run `npm run build:standalone` once if `public/standalone-template.html` has not been built yet. By default, CLI `export-html` pre-renders dark + light Mermaid SVG diagrams headlessly; pass `--no-mermaid-render` to emit a copyable source fallback instead.)
   Reviewers open the single-file `.clarity.html` (supports Dark & Light/Projector theme, Command Palette `⌘K`, and optional AI Drawer `⌘J`) and export a `.review.json` feedback patch that authors can merge back in the main Code Clarity studio.

## Writing & Concept Breakdown Blueprint
- **Plain English first**: short sentences, active voice, concrete examples.
- **Technical only when helpful**: clarify non-obvious symbols/terms once (put recurring jargon in `glossary[]`).
- **Single source of truth**: never repeat the same explanation across `summary`, `concepts`, `traces`, `assumptions`, `decisions`, and `qa` — link instead.
- **Concept Breakdown Blueprint (≤ 5 blocks per concept)**:
  1. **System Anatomy / Mental Model**: explain the real subsystem, actors/data structures, and normal vs. edge paths first (analogy only to reinforce).
  2. **Lifecycle / End-to-End Flow**: `interactive-flow` or `mermaid` showing step-by-step handoffs and state transitions with real CL symbols.
  3. **Concrete Worked Example**: `code-example` with `highlightLines`, `callouts[]`, and `anchor` mapping modified functions/hooks/fields to their role + a concrete input → state → output walkthrough.
  4. **Invariants & Failure Modes**: `comparison` or `callout[variant="pitfall"|"warning"]` showing what breaks if a step/guard is omitted.
  5. **Active-Recall Check**: `callout[variant="check"]` or `code-example.pinpointCheck`.

## Revision Rounds
For Review Round 2+, update the existing bundle directly via CLI instead of regenerating from scratch (preserves concepts, traces, assumptions, and Q&A, remaps line numbers, and flags affected items with `needsRecheck`):
```bash
npm run clarity -- revision <base.clarity.json> --git <repo> [--range <rev>] --label "Round 2" [-o <out.clarity.json>] [--json]
# Also supports: --p4 <cl> [--user <u>], --pr <url|num> [--repo <dir>], or --diff <file>
```
(Also available via `POST /api/vcs/revision` or `applyRevisionDiff` in `shared/revisionDiff.ts`.)
