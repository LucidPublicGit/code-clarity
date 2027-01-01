# Coding-Agent Skill: Token-Efficient Code Clarity Bundles

Instead of having an AI agent read and rewrite thousands of lines of raw diff JSON, Code Clarity uses a **script-first pipeline** that offloads diff parsing, heuristic pre-filling, merging, HTML packaging, and schema validation to zero-token local scripts — cutting token usage by **70–85%**.

## Script-First Workflow

Run with `npm run clarity -- <command>` (or `code-clarity <command>` if linked via `npm link`). Pass `--help` / `-h` to any subcommand for full options.

```bash
# 1. Extract diff (Git, Perforce, or GitHub PR) + zero-token heuristic draft
npm run clarity -- from-git /path/to/repo HEAD -o review.clarity.json
# or Perforce:  npm run clarity -- from-p4 63104 --cwd /path/to/ws -o review.clarity.json
# or GitHub PR: npm run clarity -- from-pr https://github.com/org/repo/pull/123 -o review.clarity.json
npm run clarity -- auto-draft review.clarity.json

# 2. Give the agent ONLY the tiny line/symbol digest (never raw files[].lines JSON)
npm run clarity -- inspect review.clarity.json

# 3. Agent writes a small enrichment patch (review.patch.json) — omitting files[] and vcs

# 4. Deterministically merge patch into review.clarity.json + validate in one step
npm run clarity -- merge review.clarity.json review.patch.json
# Use --append to merge concepts, traces, qa, assumptions, and decisions by id additively
# Use --json for structured machine-readable validation output ({ valid, errors, warnings, issues, summary })

# 5. Optional: Validate standalone in CI or export a zero-setup standalone HTML briefing
npm run clarity -- validate review.clarity.json --json
npm run build:standalone   # once, to generate public/standalone-template.html
npm run clarity -- export-html review.clarity.json -o review.clarity.html
# Pre-renders dark + light Mermaid SVGs headlessly by default (pass --no-mermaid-render to fall back to copyable Mermaid source).
```

## Async Review Feedback Round-Trip (`.review.json`)

1. Share the exported `review.clarity.html` standalone briefing with reviewers (works offline in Dark or Light/Projector theme, with Command Palette `⌘K` and optional AI Agent Drawer `⌘J`).
2. Reviewers inspect the walkthrough, log questions, flag assumptions, record a verdict, and click **Export Feedback (`.review.json`)**.
3. Open the bundle in the main Code Clarity studio (rename saved bundles anytime in the library) and import the reviewer's `.review.json` patch to merge their Q&A, verdict, checklist progress, and assumption statuses back into the source `.clarity.json`.

## Setup by Agent

- **Antigravity:** Auto-discovers [`.agents/skills/code-clarity-brief/SKILL.md`](../.agents/skills/code-clarity-brief/SKILL.md) in this repo. Copy that folder into any repo's `.agents/skills/` or `~/.gemini/antigravity/skills/` to reuse globally.
- **Claude Code:** Copy `.agents/skills/code-clarity-brief/SKILL.md` to `.claude/skills/code-clarity-brief/SKILL.md`.
- **Codex CLI:** Pipe the compact prompt directly:
  ```bash
  npm run clarity -- prompt --target HEAD --out review.clarity.json | codex exec -
  ```
- **Cursor:** Reference `.agents/skills/code-clarity-brief/SKILL.md` from `.cursor/rules/code-clarity-brief.mdc`.

## Why This Saves So Many Tokens

| Step | Old Full-Rewrite Approach | New Script-First Pipeline |
| --- | --- | --- |
| Read diff context | Agent reads entire `.clarity.json` (`files[].lines`) | `inspect` outputs compact hunks & bounds (**10–20× smaller**) |
| Boilerplate metadata | Agent generates categories, boundaries, slides | `auto-draft` generates deterministically (**0 tokens**) |
| Write output | Agent re-emits full JSON including all code lines | Agent writes small `*.patch.json`; `merge` (`--append` optional) splices & validates (**70–90% fewer output tokens**) |
| CI / tool validation | Parse free-form stderr text | `validate --json` / `merge --json` returns structured JSON with exit code `0`/`1` |
| In-app AI calls (`⌘J`) | Sent up to 240 diff lines on every query | `buildDocumentContext` prioritizes focused file/line window (±12 lines) with strict char budget |

## Revision Rounds (Round 2+)

Preserve approved concepts, traces, assumptions, and Q&A across review rounds directly from the CLI (automatically remapping line numbers and flagging affected items with `needsRecheck`):

```bash
npm run clarity -- revision review.clarity.json --git /path/to/repo --range HEAD~1..HEAD --label "Round 2"
# or Perforce:  npm run clarity -- revision review.clarity.json --p4 63104 --user <p4user> --label "Round 2"
# or GitHub PR: npm run clarity -- revision review.clarity.json --pr https://github.com/org/repo/pull/123 --label "Round 2"
# or diff file: npm run clarity -- revision review.clarity.json --diff round2.diff --label "Round 2" -o round2.clarity.json --json
```

You can also apply revisions via `POST /api/vcs/revision` (`git`, `perforce`, `github-pr`, or `diff`) or the UI's **Upload Revision Round** flow (`shared/revisionDiff.ts`).
