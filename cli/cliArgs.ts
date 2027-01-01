import { CLARITY_WRITING_RULES } from '../shared/writingGuide';

export interface CommandFlagSpec {
  valueFlags?: readonly string[];
  booleanFlags?: readonly string[];
}

export const COMMAND_FLAG_SPECS: Record<string, CommandFlagSpec> = {
  'from-git': {
    valueFlags: ['out', 'title', 'author', 'bundle-name', 'bridge'],
    booleanFlags: ['help', 'auto-draft', 'save', 'open'],
  },
  'from-p4': {
    valueFlags: ['out', 'cwd', 'port', 'client', 'user', 'title', 'author', 'bundle-name', 'bridge'],
    booleanFlags: ['help', 'auto-draft', 'save', 'open'],
  },
  'from-pr': {
    valueFlags: ['out', 'repo', 'cwd', 'title', 'author', 'bundle-name', 'bridge'],
    booleanFlags: ['help', 'auto-draft', 'save', 'open'],
  },
  'from-diff': {
    valueFlags: ['out', 'title', 'author', 'vcs', 'cl', 'repo', 'bundle-name', 'bridge'],
    booleanFlags: ['help', 'auto-draft', 'save', 'open'],
  },
  'auto-draft': {
    valueFlags: ['out'],
    booleanFlags: ['help', 'json'],
  },
  inspect: {
    valueFlags: [],
    booleanFlags: ['help'],
  },
  merge: {
    valueFlags: ['out'],
    booleanFlags: ['help', 'append', 'json'],
  },
  revision: {
    valueFlags: [
      'out',
      'git',
      'range',
      'p4',
      'cwd',
      'port',
      'client',
      'user',
      'pr',
      'repo',
      'diff',
      'label',
      'summary',
      'resolve-qa',
    ],
    booleanFlags: ['help', 'json'],
  },
  validate: {
    valueFlags: [],
    booleanFlags: ['help', 'json'],
  },
  'export-html': {
    valueFlags: ['out', 'theme'],
    booleanFlags: ['help', 'json', 'no-mermaid-render'],
  },
  summary: {
    valueFlags: ['format', 'review', 'out', 'verdict'],
    booleanFlags: ['help', 'json'],
  },
  check: {
    valueFlags: ['review', 'max-open-critical'],
    booleanFlags: ['help', 'require-all-reviewed', 'json'],
  },
  prompt: {
    valueFlags: ['target', 'out'],
    booleanFlags: ['help'],
  },
};

export const COMMAND_HELP: Record<string, string> = {
  'from-git': `Usage:
  code-clarity from-git [repoPath=.] [target=HEAD] [options]

Extract a Git commit, range, or working-tree diff into a v1.0 .clarity.json bundle.
Writes JSON to stdout when -o / --out is omitted.

Targets:
  HEAD | <sha> | <branch> | <base..head> | <base...head> | staged | unstaged

Options:
  -o, --out <file>      Write bundle to file path instead of stdout
  --auto-draft          Run instant local auto-draft immediately (no AI needed)
  --title <title>       Override bundle title
  --author <name>       Override bundle author
  --save                Save bundle to the local Code Clarity library (bridge or bundles/local/)
  --bundle-name <name>  Custom saved bundle name (implies --save when used with --open)
  --open                Save bundle and open it directly in the Code Clarity web UI
  --bridge <url>        Local bridge URL override (default: CODE_CLARITY_URL or http://127.0.0.1:4318)
  -h, --help            Show this help message
`,
  'from-p4': `Usage:
  code-clarity from-p4 [cl|default] [options]

Extract a Perforce changelist (submitted \`p4 describe -du\`, shelved \`-S -du\`,
or pending unshelved opened diff) or pending default CL (\`p4 diff -du\`) into a bundle.

Options:
  --cwd <dir>           Perforce workspace directory (default: current directory)
  --port <p4port>       Override P4PORT (-p)
  --client <p4client>   Override P4CLIENT (-c)
  --user <p4user>       Override P4USER (-u)
  --auto-draft          Run instant local auto-draft immediately (no AI needed)
  --title <title>       Override bundle title
  --author <name>       Override bundle author
  -o, --out <file>      Write bundle to file path instead of stdout
  --save                Save bundle to the local Code Clarity library (bridge or bundles/local/)
  --bundle-name <name>  Custom saved bundle name (default: cl-<num> or p4-<client>-default)
  --open                Save bundle and open it directly in the Code Clarity web UI
  --bridge <url>        Local bridge URL override (default: CODE_CLARITY_URL or http://127.0.0.1:4318)
  -h, --help            Show this help message
`,
  'from-pr': `Usage:
  code-clarity from-pr <pr-url-or-number> [options]

Extract a GitHub Pull Request via \`gh pr diff\` (with direct GitHub .diff
fallback for full PR URLs) into a v1.0 .clarity.json bundle.

Options:
  --repo, --cwd <dir>   Local repository directory for numeric PR lookup
  --auto-draft          Run instant local auto-draft immediately (no AI needed)
  --title <title>       Override bundle title
  --author <name>       Override bundle author
  -o, --out <file>      Write bundle to file path instead of stdout
  --save                Save bundle to the local Code Clarity library (bridge or bundles/local/)
  --bundle-name <name>  Custom saved bundle name
  --open                Save bundle and open it directly in the Code Clarity web UI
  --bridge <url>        Local bridge URL override (default: CODE_CLARITY_URL or http://127.0.0.1:4318)
  -h, --help            Show this help message
`,
  'from-diff': `Usage:
  code-clarity from-diff <file.diff|-> [options]

Import a unified diff from a file or stdin (\`-\`) into a v1.0 .clarity.json bundle.

Options:
  --vcs <perforce|git|diff>  VCS metadata type (default: diff)
  --cl <id>                  Changelist / PR / diff identifier
  --repo <name>              Repository or client name
  --auto-draft               Run instant local auto-draft immediately (no AI needed)
  --title <title>            Override bundle title
  --author <name>            Override bundle author
  -o, --out <file>           Write bundle to file path instead of stdout
  --save                     Save bundle to the local Code Clarity library
  --bundle-name <name>       Custom saved bundle name
  --open                     Save bundle and open it directly in the Code Clarity web UI
  --bridge <url>             Local bridge URL override (default: CODE_CLARITY_URL or http://127.0.0.1:4318)
  -h, --help                 Show this help message
`,
  'auto-draft': `Usage:
  code-clarity auto-draft <file.clarity.json> [-o out.clarity.json] [--json]

Deterministically pre-fill file categories, changeMap, static-check assumptions,
baseline traces, and presentation slides with ZERO LLM tokens.

Options:
  -o, --out <file>    Write output to a separate file (defaults to in-place)
  --json              Emit machine-readable JSON output
  -h, --help          Show this help message
`,
  inspect: `Usage:
  code-clarity inspect <file.clarity.json>

Print a compact, low-token digest of fileIds, line bounds, and changed hunks
so coding agents never need to read raw files[].lines JSON.

Options:
  -h, --help          Show this help message
`,
  merge: `Usage:
  code-clarity merge <base.clarity.json> <enrichment.json> [options]

Merge a small agent-authored enrichment patch into a full .clarity.json bundle
without rewriting files[].lines, then strictly validate the resulting bundle.

Options:
  -o, --out <file>    Write merged bundle to a separate file (defaults to in-place)
  --append            Merge concepts, traces, qa, assumptions, decisions, and
                      conceptProposals additively by id instead of replacing
  --json              Emit machine-readable validation JSON to stdout
  -h, --help          Show this help message
`,
  revision: `Usage:
  code-clarity revision <base.clarity.json> --git <repo> [--range <rev>] [options]
  code-clarity revision <base.clarity.json> --p4 <cl|default> [--cwd <dir>] [--port <p>] [--client <c>] [--user <u>] [options]
  code-clarity revision <base.clarity.json> --pr <url|num> [--repo <dir>] [options]
  code-clarity revision <base.clarity.json> --diff <file> [options]

Apply a Round 2+ revision diff onto an existing .clarity.json bundle while
preserving concepts, traces, assumptions, and Q&A, remapping line numbers,
and flagging affected items with needsRecheck.

Sources (provide exactly one):
  --git <repo>        Load revision diff from a local Git repository
  --range <rev>       Git target/range for --git (default: HEAD)
  --p4 <cl|default>   Load revision diff from a Perforce changelist or default CL
  --pr <url|num>      Load revision diff from a GitHub PR URL or number
  --diff <file>       Load revision diff from a unified diff file on disk

Source Options:
  --cwd <dir>         Workspace directory for --p4 or --pr
  --port <p4port>     Override P4PORT (-p) for --p4
  --client <p4client> Override P4CLIENT (-c) for --p4
  --user <p4user>     Override P4USER (-u) for --p4
  --repo <dir>        Local repository directory for numeric --pr lookup

Revision & Output Options:
  --label <name>      Custom revision round label (e.g. "Round 2")
  --summary <text>    Override auto-generated revision summary
  --resolve-qa <ids>  Comma-separated Q&A IDs resolved in this revision
  -o, --out <file>    Write updated bundle to a separate file (defaults to in-place)
  --json              Emit machine-readable JSON summary and validation status
  -h, --help          Show this help message
`,
  validate: `Usage:
  code-clarity validate <file.clarity.json> [--json]

Strictly validate a .clarity.json bundle against the v1.0 schema.
Exits 0 on success or 1 when errors are present.

Options:
  --json              Emit machine-readable JSON ({ valid, errors, warnings, issues, summary })
  -h, --help          Show this help message
`,
  'export-html': `Usage:
  code-clarity export-html <bundle.clarity.json> [-o out.clarity.html] [--theme dark|light] [--no-mermaid-render] [--json]

Validate and inject a .clarity.json bundle into public/standalone-template.html
to produce a self-contained single-file .clarity.html viewer.

By default, Mermaid diagrams are pre-rendered headlessly for both dark and light
themes (with graceful source fallback when rendering is skipped or unavailable).

Options:
  -o, --out <file>       Output HTML file path (defaults to replacing .clarity.json with .clarity.html)
  --theme <dark|light>   Embed a default theme hint when the reviewer has no saved preference
                         (omit to let the viewer honor OS prefers-color-scheme)
  --no-mermaid-render    Skip headless Mermaid SVG pre-rendering (emit copyable source fallback)
  --json                 Emit machine-readable JSON output (including validation & Mermaid stats)
  -h, --help             Show this help message
`,
  summary: `Usage:
  code-clarity summary <bundle.clarity.json> [options]

Generate a copy-ready review summary (GitHub PR Markdown, Perforce Swarm,
Slack mrkdwn, or structured CI JSON) from a .clarity.json bundle and an
optional .review.json feedback patch.

Options:
  --format <pr|github|swarm|slack|json>      Output format (default: pr, or json when --json is set)
  --review <file.review.json>                Merge a .review.json feedback patch before summarizing
  --verdict <approve|comment|needs-changes>  Override review verdict (default: patch verdict or comment)
  -o, --out <file>                           Write summary to file instead of stdout
  --json                                     Emit machine-readable JSON output (and structured JSON errors)
  -h, --help                                 Show this help message
`,
  check: `Usage:
  code-clarity check <bundle.clarity.json> [options]

Evaluate deterministic merge-readiness CI gates for a .clarity.json bundle
and optional .review.json feedback patch. Exits 0 when ready, or 1 when
blockers are present.

Options:
  --review <file.review.json>       Merge a .review.json feedback patch before evaluating gates
  --max-open-critical <n>           Maximum allowed open critical risks — flagged TODOs or high-severity unverified (default: 0)
  --require-all-reviewed            Fail if any changed file is not checked off in the review
  --json                            Emit machine-readable JSON ({ valid, ready, blockers, metrics, file, reviewFile? })
  -h, --help                        Show this help message
`,
  prompt: `Usage:
  code-clarity prompt [--target <ref>] [--out <file.clarity.json>]

Print a structured coding-agent prompt (for Claude Code, Codex, Cursor,
or Antigravity) to generate and validate a complete .clarity.json bundle.

Options:
  --target <ref>      Git/PR target hint to embed in the prompt (default: HEAD)
  --out <file>        Target output bundle path (default: review.clarity.json)
  -h, --help          Show this help message
`,
};

function isKnownFlagToken(
  token: string,
  valueSet: Set<string>,
  booleanSet: Set<string>
): boolean {
  if (token === '-h' || token === '--help') return true;
  if ((token === '-o' || token.startsWith('-o=')) && valueSet.has('out')) return true;
  if (token.startsWith('--') && token.length > 2) {
    const eq = token.indexOf('=');
    const key = eq === -1 ? token.slice(2) : token.slice(2, eq);
    return valueSet.has(key) || booleanSet.has(key);
  }
  return false;
}

export function hasHelpFlag(args: string[], spec?: CommandFlagSpec): boolean {
  const valueSet = new Set(spec?.valueFlags ?? ['out']);
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '--') return false;
    if (token === '-h' || token === '--help') return true;
    if (token === '-o' && valueSet.has('out')) {
      const next = args[i + 1];
      if (next && next !== '-h' && next !== '--help') {
        i++;
      }
      continue;
    }
    if (token.startsWith('--') && !token.includes('=')) {
      const key = token.slice(2);
      if (valueSet.has(key)) {
        const next = args[i + 1];
        if (next && next !== '-h' && next !== '--help') {
          i++;
        }
      }
    }
  }
  return false;
}

export function parseCliArgs(
  args: string[],
  spec: CommandFlagSpec,
  commandName?: string
): { positionals: string[]; flags: Map<string, string> } {
  const valueSet = new Set(spec.valueFlags ?? []);
  const booleanSet = new Set(spec.booleanFlags ?? ['help']);
  const positionals: string[] = [];
  const flags = new Map<string, string>();
  const cmdSuffix = commandName ? ` for command "${commandName}"` : '';

  const readValue = (flagLabel: string, idx: number): { value: string; nextIndex: number } => {
    const next = args[idx + 1];
    if (
      next === undefined ||
      next === '--' ||
      isKnownFlagToken(next, valueSet, booleanSet)
    ) {
      throw new Error(`Missing value after ${flagLabel}`);
    }
    return { value: next, nextIndex: idx + 1 };
  };

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '--') {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (token === '-h' || token === '--help') {
      flags.set('help', 'true');
    } else if (token === '-o') {
      if (!valueSet.has('out')) {
        throw new Error(`Unknown flag "-o"${cmdSuffix}. Run with --help to see supported options.`);
      }
      const { value, nextIndex } = readValue('-o', i);
      flags.set('out', value);
      i = nextIndex;
    } else if (token.startsWith('-o=')) {
      if (!valueSet.has('out')) {
        throw new Error(`Unknown flag "-o"${cmdSuffix}. Run with --help to see supported options.`);
      }
      const val = token.slice(3);
      if (!val) throw new Error('Missing value for -o');
      flags.set('out', val);
    } else if (token.startsWith('--') && token.length > 2) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        const key = token.slice(2, eq);
        const val = token.slice(eq + 1);
        if (booleanSet.has(key)) {
          throw new Error(`Flag "--${key}" is a boolean flag and does not accept a value.`);
        }
        if (!valueSet.has(key)) {
          throw new Error(
            `Unknown flag "--${key}"${cmdSuffix}. Run with --help to see supported options.`
          );
        }
        if (val.length === 0) {
          throw new Error(`Missing value for --${key}`);
        }
        flags.set(key, val);
      } else {
        const key = token.slice(2);
        if (booleanSet.has(key)) {
          flags.set(key, 'true');
        } else if (valueSet.has(key)) {
          const { value, nextIndex } = readValue(`--${key}`, i);
          flags.set(key, value);
          i = nextIndex;
        } else {
          throw new Error(
            `Unknown flag "--${key}"${cmdSuffix}. Run with --help to see supported options.`
          );
        }
      }
    } else {
      positionals.push(token);
    }
  }

  return { positionals, flags };
}

export function buildAgentPrompt(target?: string, outFile?: string): string {
  const targetHint = target || 'HEAD';
  const outputPath = outFile || 'review.clarity.json';
  const patchPath = outputPath.replace(/\.clarity\.json$/i, '') + '.patch.json';
  const htmlPath = outputPath.replace(/\.clarity\.json$/i, '') + '.clarity.html';

  return `# Code Clarity — Token-Efficient Brief Generation

Target: \`${targetHint}\` → Output: \`${outputPath}\`

## Script-First Workflow (Never read or rewrite raw files[].lines JSON!)
1. Scaffold + zero-token instant local draft in one command (or run \`auto-draft ${outputPath}\` separately on an existing bundle):
   - Git:       \`npm run clarity -- from-git . ${targetHint} --auto-draft -o ${outputPath}\`
   - P4:        \`npm run clarity -- from-p4 <cl|default> --auto-draft -o ${outputPath}\`
   - GitHub PR: \`npm run clarity -- from-pr <pr-url-or-number> --auto-draft -o ${outputPath}\`
2. Inspect compact line/symbol digest (tiny context):
   - \`npm run clarity -- inspect ${outputPath}\`
3. Write ONLY a small enrichment patch to \`${patchPath}\` (omit \`files[]\` and \`vcs\`).
4. Merge + strictly validate in one command:
   - \`npm run clarity -- merge ${outputPath} ${patchPath}\` (add \`--append\` to merge by \`id\` without replacing existing items; add \`--json\` for machine-readable output)
5. Optional — apply Round 2+ revisions while preserving concepts/traces/Q&A:
   - \`npm run clarity -- revision ${outputPath} --git . --range ${targetHint} --label "Round 2"\` (or \`--p4 <cl>\`, \`--pr <url|num>\`, \`--diff <file>\`)
6. Optional — export a zero-setup standalone HTML briefing (\`${htmlPath}\`) for reviewers:
   - \`npm run clarity -- export-html ${outputPath}\` (run \`npm run build:standalone\` once if the template has not been built yet; pre-renders dark + light Mermaid SVG diagrams headlessly by default; pass \`--theme dark|light\` to set a default theme hint or \`--no-mermaid-render\` to emit source fallback)

## Rules
${CLARITY_WRITING_RULES}
- Propose underlying mechanisms/subsystems in \`conceptProposals[]\` (not file summaries) and leave every \`status\` as \`"pending"\` for human confirmation. When authoring \`concepts[]\`, follow the 5-part Concept Breakdown Blueprint above (system anatomy → lifecycle with real symbols → anchored \`code-example\` worked example → invariants/failure modes → active-recall check).
- Use exact \`fileId\`s and line bounds from \`inspect\`. Order \`traces[]\` by runtime execution (Happy Path + Edge Case linked via \`branches\`).
- Set \`assumptions[].status\` accurately: \`"flagged"\` = TODO / fix pending, \`"unverified"\` = needs reviewer check, \`"verified"\` = already handled in this diff with a cited guard in \`guardOrMitigation\`.
- Define recurring domain acronyms and internal symbols in \`glossary[]\` to pre-train unfamiliar reviewers, and include at least one active-recall check (\`mcq\`, \`code-pinpoint\`, or trace \`checkPrompt\`).

## Enrichment Patch Shape (\`${patchPath}\`)
\`\`\`json
{
  "title": "Plain-English headline",
  "summary": "2-3 clear sentences: what problem this solves and the high-level fix.",
  "fileMeta": { "<fileId>": { "category": "core|wiring|test|config", "summary": "1-line role" } },
  "glossary": [{ "id": "term-1", "term": "SymbolOrAcronym", "aliases": ["ShortAlias"], "definition": "1 plain-English sentence defining the term.", "category": "Domain" }],
  "conceptProposals": [{ "id": "prop-1", "title": "...", "category": "...", "difficulty": "foundational|intermediate|deep-dive", "relevance": "1 sentence", "touchedSymbols": ["Sym"], "status": "pending" }],
  "concepts": [{ "id": "concept-1", "title": "...", "category": "...", "difficulty": "foundational|intermediate|deep-dive", "tldr": "1-2 plain sentences", "whyItMattersHere": "1 sentence", "relatedFiles": ["f.ts"], "blocks": [] }],
  "traces": [{ "id": "trace-happy", "title": "...", "badge": "Happy Path", "description": "1 sentence", "steps": [{ "id": "s1", "title": "...", "phase": "Entry", "fileId": "<fileId>", "startLine": 1, "endLine": 5, "narrative": "1-2 plain sentences", "whyThisMatters": "1 impact sentence", "callStack": [{ "fn": "fn", "fileId": "<fileId>", "fileName": "f.ts", "line": 1 }], "watches": [{ "name": "x", "value": "1", "previousValue": "0", "changed": true }], "inlineAnnotations": [{ "line": 1, "label": "short note", "tone": "info" }], "checkPrompt": { "question": "Which branch handles invalid input?", "expectedAnswer": "Line 2 returns early.", "kind": "mcq|code-pinpoint|free-text", "options": [{ "id": "opt-a", "label": "Early return guard", "isCorrect": true, "explanation": "Prevents invalid state." }, { "id": "opt-b", "label": "Silent clamp", "isCorrect": false }], "pinpoint": { "fileId": "<fileId>", "targetLines": [2], "tolerance": 1 } }, "branches": [] }] }],
  "assumptions": [{ "id": "asm-1", "statement": "1 sentence", "category": "state", "severity": "medium", "ifViolated": "1 sentence", "guardOrMitigation": "1 sentence", "status": "verified|unverified|flagged" }],
  "decisions": [{ "id": "dec-1", "title": "...", "context": "...", "chosenApproach": "...", "rationale": "...", "alternatives": [{ "name": "...", "summary": "...", "pros": ["..."], "cons": ["..."], "rejectedBecause": "..." }] }],
  "verification": { "summary": "...", "cases": [{ "id": "v1", "name": "...", "kind": "automated|manual|benchmark", "status": "pass|fail|pending", "commandOrSetup": "...", "result": "..." }] },
  "qa": [{ "id": "qa-1", "question": "Distinct question?", "askedBy": "Review", "role": "reviewer", "status": "answered|unanswered", "tags": ["..."], "anchor": { "fileId": "<fileId>", "startLine": 1, "label": "f.ts:1" }, "answer": "Direct plain answer" }]
}
\`\`\`

## Visual \`LearningBlock\` Shapes (for \`concepts[].blocks\` & \`qa[].answerBlocks\`)
- \`bar-chart\` *(measured/calculated quantities on one unit only; order baseline → new; never fabricate numbers)*:
  \`{ "type": "bar-chart", "title": "...", "subtitle": "optional", "unit": "bits|bytes|ms", "baselineIndex": 0, "higherIsBetter": false, "showDelta": true, "targetValue": 64, "targetLabel": "Budget", "items": [{ "label": "Before (baseline)", "value": 96, "detail": "optional", "tone": "rose|amber|sky|emerald|violet", "segments": [{ "label": "Header", "value": 32, "tone": "sky" }] }] }\`
- \`interactive-flow\` *(multi-actor step-by-step handoffs across lanes; unique stage \`id\`s)*:
  \`{ "type": "interactive-flow", "title": "...", "caption": "optional", "lanes": ["Client", "Server"], "stages": [{ "id": "st-1", "label": "1. Send", "laneIndex": 0, "summary": "...", "stateBadge": "optional", "transitionLabel": "RPC ->", "highlight": "normal|warning|success" }] }\`
- \`mermaid\` *(quote labels containing \`()/[]:\`; never hardcode hex \`style\`/\`fill\` colors)*:
  \`{ "type": "mermaid", "title": "...", "caption": "optional", "chart": "flowchart LR\\n  A[\\"Input (A)\\"] --> B[\\"Output\\"]" }\`
- \`comparison\` *(structured A-vs-B tradeoffs)*:
  \`{ "type": "comparison", "title": "...", "leftLabel": "Before", "rightLabel": "After", "leftTone": "neutral|danger|positive|accent", "rightTone": "neutral|danger|positive|accent", "rows": [{ "aspect": "...", "left": "...", "right": "..." }] }\`
- \`mental-model\` / \`code-example\` *(annotate with \`highlightLines\`, \`callouts\`, \`anchor\`, and optional \`pinpointCheck\`)* / \`callout\` *(supports \`variant: "check"\` with \`checkKind: "mcq" | "code-pinpoint" | "free-text"\`)*:
  \`{ "type": "mental-model", "title": "...", "explanation": "concrete subsystem anatomy", "analogy": "reinforcing analogy", "keyInsight": "..." }\`, \`{ "type": "code-example", "title": "...", "language": "ts", "caption": "input -> state -> output", "code": "...", "highlightLines": [2], "callouts": [{ "line": 2, "text": "role in mechanism", "tone": "positive" }], "anchor": { "fileId": "<fileId>", "startLine": 1, "endLine": 8, "label": "f.ts:1-8" }, "pinpointCheck": { "prompt": "Click the guard line", "targetLines": [2], "explanation": "...", "hint": "optional" } }\`, \`{ "type": "callout", "variant": "tip|warning|pitfall|check", "title": "...", "body": "...", "answer": "...", "checkKind": "mcq|code-pinpoint|free-text", "options": [{ "id": "a", "label": "...", "isCorrect": true, "explanation": "..." }], "pinpoint": { "fileId": "<fileId>", "targetLines": [2] }, "hint": "optional" }\`
`;
}

export function printHelp(): void {
  console.log(`Code Clarity CLI — Capture, draft, validate, and share .clarity.json review bundles

Usage:
  code-clarity <command> [options]
  npm run clarity -- <command> [options]

Quickstart:
  # Capture a Git diff and run instant zero-token auto-draft in one step
  npm run clarity -- from-git . HEAD~1..HEAD --auto-draft -o review.clarity.json

  # Or capture a GitHub PR (or Perforce CL via from-p4) with --auto-draft
  npm run clarity -- from-pr https://github.com/org/repo/pull/123 --auto-draft -o review.clarity.json

  # Export a self-contained single-file HTML briefing for async reviewers
  npm run clarity -- export-html review.clarity.json -o review.clarity.html

1. Capture a Change:
  from-git [repoPath=.] [target=HEAD] [--auto-draft] [-o out.clarity.json] [--title <t>] [--author <a>]
      Extract a Git diff/commit (HEAD, staged, unstaged, SHA, or base..head)
      into a v1.0 .clarity.json bundle. Writes JSON to stdout when -o is omitted.

  from-p4 [cl|default] [--auto-draft] [--cwd dir] [--port p4port] [--client p4client] [--user p4user] [--save] [--open] [-o out.clarity.json]
      Extract a Perforce changelist (submitted, shelved, or pending unshelved)
      or pending default CL into a bundle. Use --open to save and launch in Studio.

  from-pr <pr-url-or-number> [--auto-draft] [--repo dir] [--title <t>] [--author <a>] [--save] [--open] [-o out.clarity.json]
      Extract a GitHub Pull Request via \`gh pr diff\` (or direct GitHub .diff
      fallback for full PR URLs) into a v1.0 .clarity.json bundle.

  from-diff <file.diff|-> [--auto-draft] [--vcs perforce|git|diff] [--cl <id>] [--save] [--open] [-o out.clarity.json]
      Import any unified diff file or piped stdin (\`-\`) into a .clarity.json bundle.

2. Draft & Enrich:
  auto-draft <file.clarity.json> [-o out.clarity.json] [--json]
      Deterministically pre-fill changeMap, static-check assumptions, baseline
      traces, and presentation slides with ZERO LLM tokens.

  inspect <file.clarity.json>
      Print a compact, low-token digest of fileIds, line bounds, and changed
      hunks so agents never need to read raw files[].lines JSON.

  merge <base.clarity.json> <enrichment.json> [-o out.clarity.json] [--append] [--json]
      Merge a small agent-authored enrichment patch into a full .clarity.json
      without rewriting files[].lines, then strictly validate the output.

  revision <base.clarity.json> --git <repo> [--range <rev>] | --p4 <cl> | --pr <url|num> | --diff <file> [--label <name>] [-o out.clarity.json] [--json]
      Apply a Round 2+ revision diff onto an existing .clarity.json bundle while
      preserving concepts, traces, assumptions, and Q&A, remapping line numbers,
      and flagging affected items with needsRecheck.

  prompt [--target <ref>] [--out <file.clarity.json>]
      Print a structured coding-agent prompt (for Claude Code, Codex, Cursor,
      or Antigravity) to generate and validate a complete .clarity.json bundle.

3. Validate & Share:
  validate <file.clarity.json> [--json]
      Strictly validate a .clarity.json bundle against the v1.0 schema
      (required fields, file ID references, line ranges, learning blocks,
      and concept proposal statuses). Exits 0 on success or 1 with errors.

  export-html <bundle.clarity.json> [-o out.clarity.html] [--theme dark|light] [--no-mermaid-render] [--json]
      Validate and inject a .clarity.json bundle into public/standalone-template.html
      to produce a self-contained single-file .clarity.html viewer. Pre-renders
      dark + light Mermaid SVGs headlessly by default (pass --no-mermaid-render
      for copyable source fallback).

  summary <bundle.clarity.json> [--format pr|swarm|slack|json] [--review <file.review.json>] [--verdict approve|comment|needs-changes] [-o <path>] [--json]
      Generate a copy-ready review summary for GitHub PRs, Perforce Swarm,
      Slack, or structured CI JSON from a bundle and optional .review.json patch.

  check <bundle.clarity.json> [--review <file.review.json>] [--max-open-critical 0] [--require-all-reviewed] [--json]
      Evaluate deterministic merge-readiness CI gates (critical risks, follow-up
      files, review coverage, verdict, verification failures). Exits 0 if ready,
      or 1 with actionable blockers.

Help:
  <command> --help, -h
      Show detailed usage and options for a specific subcommand.
`);
}
