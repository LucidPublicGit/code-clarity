/**
 * Pure document context builders, offline demo-mode response generators,
 * and workflow prompt/parser helpers for AI-assisted code review.
 */

import { createUniqueId } from '@shared/idUtils';
import { tryExtractJson } from '@shared/jsonUtils';
import { CLARITY_WRITING_RULES } from '@shared/writingGuide';
import type {
  ClarityDocument,
  CodeExampleCallout,
  CodeFile,
  ConceptBreakdown,
  ConceptProposal,
  LearningBlock,
  QAItem,
} from '@shared/schema';

export function extractTopSymbols(doc: ClarityDocument): string[] {
  const found = new Set<string>();
  const re =
    /\b(?:function|class|struct|interface|type|const|def|fn|void|bool|auto)\s+([A-Za-z_][A-Za-z0-9_:]{2,40})|\b([A-Za-z_][A-Za-z0-9_]{2,32})\s*\(/g;
  const ignore = new Set([
    'if',
    'for',
    'while',
    'switch',
    'return',
    'catch',
    'sizeof',
    'typeof',
    'new',
    'super',
    'export',
    'import',
    'async',
    'await',
  ]);
  for (const file of doc.files) {
    for (const line of file.lines) {
      if (line.change === 'context') continue;
      let match: RegExpExecArray | null;
      re.lastIndex = 0;
      while ((match = re.exec(line.text)) !== null) {
        const sym = (match[1] || match[2] || '').trim();
        if (sym && !ignore.has(sym.toLowerCase())) {
          found.add(sym);
          if (found.size >= 12) return Array.from(found);
        }
      }
    }
  }
  return Array.from(found);
}

export function buildDocumentContext(
  doc: ClarityDocument,
  activeFocus?: string,
  options?: { maxChars?: number; maxLinesPerFile?: number; maxFiles?: number }
): string {
  const maxChars = options?.maxChars ?? 10000;
  const maxLinesPerFile = options?.maxLinesPerFile ?? 45;
  const maxFiles = options?.maxFiles ?? 10;
  const focusLower = (activeFocus ?? '').toLowerCase();

  // Prioritize files matching the active focus, then core files, then largest diffs
  const focusLineMatch = activeFocus?.match(/:(\d+)/);
  const focusLine = focusLineMatch ? Number.parseInt(focusLineMatch[1], 10) : null;

  const sortedFiles = [...doc.files].sort((a, b) => {
    const aName = (a.path.split('/').pop() ?? a.path).toLowerCase();
    const bName = (b.path.split('/').pop() ?? b.path).toLowerCase();
    const aHit = focusLower && focusLower.includes(aName) ? 10000 : 0;
    const bHit = focusLower && focusLower.includes(bName) ? 10000 : 0;
    const aCore = a.category === 'core' ? 1000 : a.category === 'wiring' ? 300 : 0;
    const bCore = b.category === 'core' ? 1000 : b.category === 'wiring' ? 300 : 0;
    return bHit + bCore + b.additions + b.deletions - (aHit + aCore + a.additions + a.deletions);
  });

  const parts: string[] = [
    `CL: ${doc.vcs.changelistId} (${doc.vcs.type}) — ${doc.title}`,
    `Summary: ${doc.summary}`,
    `Stats: ${doc.vcs.stats.filesChanged} file(s), +${doc.vcs.stats.additions}/-${doc.vcs.stats.deletions}`,
  ];
  if (activeFocus) parts.push(`Focus: ${activeFocus}`);

  if (doc.concepts.length > 0) {
    parts.push(`Concepts: ${doc.concepts.map((c) => `${c.title} (${c.category})`).join('; ')}`);
  }

  if (doc.traces.length > 0) {
    const traceSummary = doc.traces
      .slice(0, 4)
      .map((t) => `${t.title} [${t.steps.length} steps: ${t.steps.map((s) => s.phase).slice(0, 6).join(' -> ')}]`)
      .join(' | ');
    parts.push(`Traces: ${traceSummary}`);
  }

  if ((doc.assumptions?.length ?? 0) > 0) {
    const riskSummary = doc.assumptions!
      .slice(0, 8)
      .map(
        (a) =>
          `[${a.severity.toUpperCase()}/${a.status}${a.anchor ? ` @ ${a.anchor.label}` : ''}] ${a.statement}`
      )
      .join('\n  - ');
    parts.push(`Assumptions & Risks:\n  - ${riskSummary}`);
  }

  if ((doc.decisions?.length ?? 0) > 0) {
    const decSummary = doc.decisions!
      .slice(0, 5)
      .map((d) => `${d.title}: chose ${d.chosenApproach}`)
      .join('; ');
    parts.push(`Design Decisions: ${decSummary}`);
  }

  if (doc.verification && doc.verification.cases.length > 0) {
    const pass = doc.verification.cases.filter((c) => c.status === 'pass').length;
    parts.push(
      `Verification: ${pass}/${doc.verification.cases.length} passed — ${doc.verification.summary}`
    );
  }

  if (doc.qa.length > 0) {
    const qaSummary = doc.qa
      .slice(0, 6)
      .map((q) => `[${q.status}${q.anchor ? ` @ ${q.anchor.label}` : ''}] ${q.question}`)
      .join('\n  - ');
    parts.push(`Q&A Threads:\n  - ${qaSummary}`);
  }

  let budget = maxChars - parts.join('\n\n').length;

  for (const file of sortedFiles.slice(0, maxFiles)) {
    if (budget <= 240) break;
    const shortName = file.path.split('/').pop() ?? file.path;
    const isFocused = Boolean(focusLower && focusLower.includes(shortName.toLowerCase()));

    let selectedLines = file.lines.filter((l) => l.change !== 'context' && l.text.trim().length > 0);
    if (isFocused && focusLine !== null) {
      selectedLines = file.lines.filter(
        (l) => Math.abs(l.lineNumber - focusLine) <= 15 && l.text.trim().length > 0
      );
    }
    if (selectedLines.length === 0) {
      selectedLines = file.lines.filter((l) => l.text.trim().length > 0);
    }

    const cap = isFocused ? Math.min(maxLinesPerFile + 15, 60) : Math.min(maxLinesPerFile, 30);
    const snippet = selectedLines
      .slice(0, cap)
      .map(
        (l) =>
          `${l.change === 'added' ? '+' : l.change === 'removed' ? '-' : ' '}${l.lineNumber}:${l.text.trimEnd()}`
      )
      .join('\n');

    const block = `FILE ${shortName} (${file.path}, +${file.additions}/-${file.deletions})${file.summary ? ` — ${file.summary}` : ''}\n${snippet}`;
    if (block.length <= budget) {
      parts.push(block);
      budget -= block.length;
    } else {
      parts.push(block.slice(0, Math.max(0, budget - 16)) + '\n...(truncated)');
      budget = 0;
    }
  }

  return parts.join('\n\n');
}

export function buildDemoReply(prompt: string, doc: ClarityDocument, focus?: string): string {
  const lower = prompt.toLowerCase();

  const topFiles = doc.files.slice(0, 4).map((f) => {
    const short = f.path.split('/').pop() ?? f.path;
    return `\`${short}\` (+${f.additions}/-${f.deletions})`;
  });
  const flaggedRisks = (doc.assumptions ?? []).filter((a) => a.status === 'flagged' || a.severity === 'high');
  const openQas = doc.qa.filter((q) => q.status === 'unanswered');
  const symbols = extractTopSymbols(doc).slice(0, 5);

  const lines: string[] = [
    `### Grounded Overview · ${doc.vcs.changelistId}${focus ? ` (${focus})` : ''}`,
    '',
    `**What changed:** ${doc.summary}`,
    '',
    `- **Touched files (${doc.files.length}):** ${topFiles.join(', ') || 'None loaded'}`,
  ];

  if (symbols.length > 0) {
    lines.push(`- **Key modified symbols:** ${symbols.map((s) => `\`${s}\``).join(', ')}`);
  }

  if (lower.includes('edge') || lower.includes('risk') || lower.includes('bug')) {
    if (flaggedRisks.length > 0) {
      lines.push(
        `- **Tracked high/flagged risks (${flaggedRisks.length}):** ${flaggedRisks
          .slice(0, 2)
          .map((r) => `${r.statement}${r.anchor ? ` (\`${r.anchor.label}\`)` : ''}`)
          .join(' • ')}`
      );
    } else {
      lines.push(
        '- **Suggested checks:** Verify null/empty input handling, error propagation on modified branches, and state cleanup when operations fail partway through.'
      );
    }
  } else if (openQas.length > 0) {
    lines.push(`- **Open review questions (${openQas.length}):** ${openQas[0].question}`);
  } else if (doc.traces.length > 0) {
    lines.push(
      `- **Walkthrough coverage:** ${doc.traces.length} trace scenario(s) spanning ${doc.traces.reduce((acc, t) => acc + t.steps.length, 0)} interactive steps.`
    );
  }

  lines.push(
    '',
    '> *Offline Demo Mode (local summary from this change’s files & metadata). Open **AI Settings** to connect TrueFoundry, Gemini/Codex/Claude CLI, Ollama, or an API key for live AI reasoning.*'
  );
  return lines.join('\n');
}

function extractGroundedSnippet(
  file: CodeFile,
  symbols: string[],
  proposalTitle: string
): {
  code: string;
  highlightLines: number[];
  callouts: CodeExampleCallout[];
  startLine: number;
  endLine: number;
  label: string;
} | null {
  const candidateLines = file.lines.filter((l) => l.change !== 'removed');
  const pool = candidateLines.length > 0 ? candidateLines : file.lines;
  if (pool.length === 0) return null;

  const findMatchIndex = (): number => {
    if (symbols.length > 0) {
      const changedSymIdx = pool.findIndex(
        (l) => l.change !== 'context' && symbols.some((sym) => l.text.includes(sym))
      );
      if (changedSymIdx !== -1) return changedSymIdx;
      const anySymIdx = pool.findIndex((l) => symbols.some((sym) => l.text.includes(sym)));
      if (anySymIdx !== -1) return anySymIdx;
    }
    const changedIdx = pool.findIndex((l) => l.change !== 'context' && l.text.trim().length > 0);
    if (changedIdx !== -1) return changedIdx;
    const nonEmptyIdx = pool.findIndex((l) => l.text.trim().length > 0);
    return nonEmptyIdx !== -1 ? nonEmptyIdx : 0;
  };

  const centerIdx = findMatchIndex();
  const maxLines = 8;
  const startIdx = Math.max(0, Math.min(centerIdx - 2, Math.max(0, pool.length - maxLines)));
  const slice = pool.slice(startIdx, startIdx + maxLines);
  if (slice.length === 0) return null;

  const shortName = file.path.split('/').pop() ?? file.path;
  const highlightLines: number[] = [];
  const callouts: CodeExampleCallout[] = [];

  slice.forEach((line, idx) => {
    const snippetLine = idx + 1;
    const matchedSym = symbols.find((sym) => line.text.includes(sym));
    const isChanged = line.change !== 'context' && line.text.trim().length > 0;
    if ((isChanged || matchedSym) && highlightLines.length < 3) {
      highlightLines.push(snippetLine);
      if (callouts.length < 2) {
        callouts.push({
          line: snippetLine,
          text: matchedSym
            ? `Touches \`${matchedSym}\` (${shortName}:${line.lineNumber}) — ties this symbol into the ${proposalTitle} contract.`
            : `Modified in ${shortName}:${line.lineNumber} — verify state transition and edge-case guard here.`,
          tone: isChanged ? 'positive' : 'info',
        });
      }
    }
  });

  if (highlightLines.length === 0) {
    highlightLines.push(1);
    callouts.push({
      line: 1,
      text: `Entry context in ${shortName}:${slice[0].lineNumber} for ${proposalTitle}.`,
      tone: 'info',
    });
  }

  const startLine = Math.min(...slice.map((l) => l.lineNumber));
  const endLine = Math.max(...slice.map((l) => l.lineNumber));
  const label = startLine === endLine ? `${shortName}:${startLine}` : `${shortName}:${startLine}-${endLine}`;

  return {
    code: slice.map((l) => l.text).join('\n'),
    highlightLines,
    callouts,
    startLine,
    endLine,
    label,
  };
}

export function buildDemoConceptBreakdown(
  proposal: ConceptProposal,
  doc: ClarityDocument
): ConceptBreakdown {
  const matchedFiles = doc.files.filter(
    (f) =>
      proposal.touchedSymbols.length > 0 &&
      proposal.touchedSymbols.some((sym) => f.lines.some((l) => l.text.includes(sym)))
  );
  const candidateFiles =
    matchedFiles.length > 0
      ? matchedFiles
      : [...doc.files].sort((a, b) => {
          const aCore = a.category === 'core' ? 1000 : 0;
          const bCore = b.category === 'core' ? 1000 : 0;
          return bCore + b.additions + b.deletions - (aCore + a.additions + a.deletions);
        });
  const selectedFiles = candidateFiles.slice(0, 3);
  const filesForConcept = selectedFiles.map((f) => f.path.split('/').pop() ?? f.path);
  const primaryFile = selectedFiles[0];
  const primaryFileName = filesForConcept[0] ?? 'the modified module';

  const activeSymbols =
    proposal.touchedSymbols.length > 0
      ? proposal.touchedSymbols.slice(0, 4)
      : extractTopSymbols(doc).slice(0, 4);
  const primarySymbol = activeSymbols[0];
  const symbolListLabel =
    activeSymbols.length > 0 ? activeSymbols.map((s) => `\`${s}\``).join(', ') : `\`${primaryFileName}\``;

  const snippet = primaryFile
    ? extractGroundedSnippet(primaryFile, activeSymbols, proposal.title)
    : null;

  const roleRows =
    activeSymbols.length > 0
      ? activeSymbols.slice(0, 3).map((sym) => {
          const ownerFile = selectedFiles.find((f) => f.lines.some((l) => l.text.includes(sym)));
          const ownerName = ownerFile ? ownerFile.path.split('/').pop() ?? ownerFile.path : primaryFileName;
          return {
            aspect: sym,
            left: `Participates in ${proposal.title} inside ${ownerName}; enforces expected inputs and state transitions.`,
            right: `If bypassed or misordered, callers of ${ownerName} can observe stale, unguarded, or inconsistent state.`,
          };
        })
      : [
          {
            aspect: primaryFileName,
            left: `Applies the core transition (+${primaryFile?.additions ?? 0}/-${primaryFile?.deletions ?? 0}) under valid preconditions.`,
            right: 'Skipping preconditions or partial updates can leak invalid state to downstream callers.',
          },
          {
            aspect: 'Boundary Guard',
            left: 'Rejects or clamps edge inputs before mutating shared state.',
            right: 'Edge inputs propagate silently and cause hard-to-diagnose failures later in the pipeline.',
          },
        ];

  const safeMermaidLabel = (value: string) =>
    value.replace(/["\r\n<>]/g, '').trim() || 'Step';
  const entryLabel = safeMermaidLabel(
    primarySymbol ? `Call ${primarySymbol}` : `Enter ${primaryFileName}`
  );
  const transitionLabel = safeMermaidLabel(
    primarySymbol ? `Apply ${primarySymbol} in ${primaryFileName}` : `Update state in ${primaryFileName}`
  );

  const blocks: LearningBlock[] = [
    {
      type: 'mental-model',
      title: 'System Anatomy & Mental Model (Offline Demo)',
      explanation: `In ${doc.vcs.changelistId}, ${proposal.title} coordinates ${symbolListLabel} across ${filesForConcept.join(', ') || 'this change'}. ${proposal.relevance}`,
      analogy: `Think of this mechanism as a strict handoff contract at the boundary of ${primaryFileName}: valid inputs advance state predictably, while edge cases short-circuit before mutating downstream state.`,
      keyInsight:
        'Trace both the normal state transition and the guard/failure path for every modified symbol before approving.',
    },
    {
      type: 'mermaid',
      title: 'Lifecycle & State Flow',
      caption: `End-to-end decision flow for ${proposal.title} in ${primaryFileName}.`,
      chart: `flowchart LR
    A["${entryLabel}"] --> B{"Precondition Met?"}
    B -- Yes --> C["${transitionLabel}"]
    B -- No --> D["Preserve Safe State"]
    C --> E["Return Output"]`,
    },
    {
      type: 'comparison',
      title: 'Role Map & Failure Modes',
      leftLabel: 'Normal Path (Invariant Held)',
      rightLabel: 'Failure Mode (Guard Omitted)',
      leftTone: 'positive',
      rightTone: 'danger',
      rows: roleRows,
    },
  ];

  if (primaryFile && snippet) {
    blocks.push({
      type: 'code-example',
      title: `Concrete Walkthrough: ${snippet.label}`,
      language: primaryFile.language || 'text',
      caption: `Anchored to ${snippet.label}. Inspect how ${symbolListLabel} transitions inputs into guarded output state.`,
      code: snippet.code,
      highlightLines: snippet.highlightLines,
      callouts: snippet.callouts,
      anchor: {
        fileId: primaryFile.id,
        startLine: snippet.startLine,
        endLine: snippet.endLine,
        label: snippet.label,
      },
    });
  }

  blocks.push({
    type: 'callout',
    variant: 'check',
    title: 'Active-Recall Check',
    body: primarySymbol
      ? `In \`${snippet?.label ?? primaryFileName}\`, what invariant breaks if \`${primarySymbol}\` skips its guard or runs out of order?`
      : `In \`${snippet?.label ?? primaryFileName}\`, what breaks if the primary precondition for "${proposal.title}" is bypassed?`,
    answer: `Inspect the highlighted lines at \`${snippet?.label ?? primaryFileName}\`: verify that edge inputs cannot mutate shared state and that callers receive a consistent result on both normal and failure paths.`,
  });

  return {
    id: createUniqueId('concept'),
    title: proposal.title,
    category: proposal.category,
    difficulty: proposal.difficulty,
    tldr: `How ${proposal.title} coordinates ${symbolListLabel} in ${filesForConcept.join(', ') || doc.vcs.changelistId} and what invariants keep it safe.`,
    whyItMattersHere: proposal.relevance,
    relatedFiles: filesForConcept,
    estimatedMinutes: 3,
    blocks,
  };
}

export function buildConceptBreakdownPrompts(
  proposal: ConceptProposal,
  doc: ClarityDocument
): { systemPrompt: string; userPrompt: string } {
  const existingConcepts =
    doc.concepts.length > 0
      ? `\nExisting Concepts (reference by title in prerequisites[] if this concept builds on them): ${doc.concepts.map((c) => c.title).join('; ')}`
      : '';
  const fileIndex =
    doc.files.length > 0
      ? `\nAvailable fileIds (for code-example.anchor.fileId): ${doc.files
          .slice(0, 12)
          .map((f) => `${f.id}=${f.path}`)
          .join(', ')}`
      : '';

  const systemPrompt = `You are a clear, practical software educator creating deeply understandable concept breakdowns for code reviews.

${CLARITY_WRITING_RULES}

Follow the 5-part Concept Breakdown Blueprint (choose 3-5 high-signal blocks, concrete mechanics over vague prose):
1. System Anatomy / Mental Model ("mental-model"): explain the real underlying subsystem, actors, data structures, and normal vs. edge paths first; use an analogy only to reinforce the concrete model.
2. End-to-End Lifecycle ("interactive-flow" or "mermaid"): show exact step-by-step handoffs and state transitions using real symbols from this CL.
3. Concrete Worked Example ("code-example"): ground directly in modified files/lines from the CL with "highlightLines", 1-based inline "callouts", and "anchor" ({ fileId, startLine, endLine, label }). Map each modified function/hook/field to its mechanism role and walk through concrete input -> state -> output values.
4. Invariants & Failure Modes ("comparison" or "callout" with variant "pitfall"|"warning"): explain explicitly what breaks if a step or guard is omitted.
5. Active-Recall Check ("callout" with variant "check", or "code-example.pinpointCheck"): test the reviewer on the key invariant using real CL symbols/states.

Respond with ONLY a valid JSON object matching this exact TypeScript shape:
- Include "prerequisites" when this concept builds on prior concepts or foundational ideas, and "estimatedMinutes" (1-10) for reading time.
- Only include "bar-chart" when real measured or calculated quantities exist from the CL—never fabricate benchmarks.
{
  "tldr": "1-2 plain-English sentences explaining the mechanism without heavy jargon",
  "whyItMattersHere": "1 concise sentence connecting this mechanism to this specific CL (do not repeat the tldr)",
  "prerequisites": ["optional foundational concept or prior concept title"],
  "estimatedMinutes": 3,
  "blocks": [
    { "type": "mental-model", "title": "...", "explanation": "concrete subsystem anatomy, actors, normal vs. edge path", "analogy": "short reinforcing analogy", "keyInsight": "..." },
    { "type": "interactive-flow", "title": "...", "caption": "optional", "lanes": ["Actor A", "Actor B"], "stages": [{ "id": "stage-1", "label": "1. Step", "laneIndex": 0, "summary": "...", "stateBadge": "optional", "transitionLabel": "optional handoff label", "highlight": "normal|warning|success" }] },
    { "type": "mermaid", "title": "...", "caption": "optional", "chart": "valid mermaid flowchart, sequenceDiagram, or stateDiagram-v2 (quote labels containing ()/[]:, no hardcoded hex style/fill)" },
    { "type": "code-example", "title": "...", "language": "ts|cpp|...", "caption": "concrete input -> state -> output walkthrough", "code": "focused snippet from this CL", "highlightLines": [2], "callouts": [{ "line": 2, "text": "maps this symbol/line to its role in the mechanism", "tone": "info|warning|positive" }], "anchor": { "fileId": "<fileId>", "startLine": 10, "endLine": 18, "label": "File.ext:10-18" } },
    { "type": "comparison", "title": "...", "leftLabel": "Invariant Preserved", "rightLabel": "Guard Omitted / Failure Mode", "leftTone": "positive", "rightTone": "danger", "rows": [{ "aspect": "Symbol or step", "left": "...", "right": "..." }] },
    { "type": "bar-chart", "title": "...", "subtitle": "optional context", "unit": "consistent unit e.g. bits|bytes|ms", "baselineIndex": 0, "higherIsBetter": false, "showDelta": true, "targetValue": 64, "targetLabel": "optional budget", "items": [{ "label": "Baseline / Old", "value": 96, "detail": "optional note", "tone": "rose|amber|sky|emerald|violet", "segments": [{ "label": "Part A", "value": 32, "tone": "sky" }] }] },
    { "type": "callout", "variant": "tip|warning|pitfall|check", "title": "...", "body": "...", "answer": "expected answer (required for check)" }
  ]
}`;

  const userPrompt = `Generate a concrete, symbol-grounded concept breakdown following the 5-part blueprint for:
Title: ${proposal.title}
Category: ${proposal.category}
Relevance: ${proposal.relevance}
Symbols: ${proposal.touchedSymbols.join(', ')}${existingConcepts}${fileIndex}

CL Context:
${buildDocumentContext(doc, proposal.title)}`;

  return { systemPrompt, userPrompt };
}

export function parseConceptBreakdownResponse(
  raw: string,
  proposal: ConceptProposal,
  doc: ClarityDocument,
  providerLabel: string
): ConceptBreakdown {
  const parsed = tryExtractJson(raw) as Partial<ConceptBreakdown> | null;
  if (parsed && Array.isArray(parsed.blocks) && parsed.blocks.length > 0) {
    const matchedRelated = doc.files
      .filter(
        (f) =>
          proposal.touchedSymbols.length > 0 &&
          proposal.touchedSymbols.some((sym) => f.lines.some((l) => l.text.includes(sym)))
      )
      .map((f) => f.path.split('/').pop() ?? f.path);
    const relatedFiles =
      Array.isArray(parsed.relatedFiles) && parsed.relatedFiles.length > 0
        ? parsed.relatedFiles
        : matchedRelated.length > 0
          ? matchedRelated
          : doc.files.slice(0, 3).map((f) => f.path.split('/').pop() ?? f.path);
    const prerequisites = Array.isArray(parsed.prerequisites)
      ? parsed.prerequisites
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .map((p) => p.trim())
      : [];
    const estimatedMinutes =
      typeof parsed.estimatedMinutes === 'number' &&
      Number.isFinite(parsed.estimatedMinutes) &&
      parsed.estimatedMinutes > 0
        ? parsed.estimatedMinutes
        : undefined;

    return {
      id: createUniqueId('concept'),
      title: proposal.title,
      category: proposal.category,
      difficulty: proposal.difficulty,
      tldr: parsed.tldr || proposal.relevance,
      whyItMattersHere: parsed.whyItMattersHere || proposal.relevance,
      relatedFiles,
      ...(prerequisites.length > 0 ? { prerequisites } : {}),
      ...(estimatedMinutes !== undefined ? { estimatedMinutes } : {}),
      blocks: parsed.blocks,
    };
  }

  throw new Error(
    `AI provider (${providerLabel}) returned non-JSON output for "${proposal.title}". Retry or pick a JSON-capable model in AI Settings.`
  );
}

export function buildDemoConceptProposals(doc: ClarityDocument): ConceptProposal[] {
  const existingTitles = new Set(
    [...doc.concepts.map((c) => c.title), ...doc.conceptProposals.map((p) => p.title)].map((t) =>
      t.toLowerCase()
    )
  );

  const symbols = extractTopSymbols(doc);
  const primaryFile = doc.files[0];
  const shortName = primaryFile ? primaryFile.path.split('/').pop() ?? primaryFile.path : 'this change';
  const candidateTitle =
    symbols.length > 0
      ? `State & Boundary Contract around ${symbols[0]}`
      : `Change Architecture in ${shortName}`;

  if (existingTitles.has(candidateTitle.toLowerCase())) {
    return [];
  }

  return [
    {
      id: createUniqueId('prop-ai'),
      title: candidateTitle,
      category: primaryFile?.category === 'core' ? 'Core Logic' : 'Architecture',
      difficulty: 'intermediate',
      relevance: `Explains how ${shortName} (+${primaryFile?.additions ?? 0}/-${primaryFile?.deletions ?? 0}) interacts with surrounding callers and preserves invariants across edge cases.`,
      touchedSymbols: symbols.slice(0, 3),
      status: 'pending',
    },
  ];
}

export function buildProposeConceptsPrompts(doc: ClarityDocument): {
  systemPrompt: string;
  userPrompt: string;
} {
  const systemPrompt = `Analyze the changelist and propose 2-3 core underlying mechanisms or subsystems a reviewer must understand BEFORE approving this CL (not surface file summaries).
Avoid proposing concepts already covered in the existing concepts list.

${CLARITY_WRITING_RULES}

Return ONLY a valid JSON array of objects:
[{ "title": "Plain, descriptive mechanism/subsystem title", "category": "...", "difficulty": "foundational" | "intermediate" | "deep-dive", "relevance": "1 crisp sentence explaining how this mechanism governs the modified symbols in this CL", "touchedSymbols": ["SymbolA", "SymbolB"] }]`;

  return {
    systemPrompt,
    userPrompt: buildDocumentContext(doc),
  };
}

export function parseConceptProposalsResponse(
  raw: string,
  providerLabel: string
): ConceptProposal[] {
  const parsed = tryExtractJson(raw) as Array<Partial<ConceptProposal>> | null;
  if (parsed && Array.isArray(parsed)) {
    return parsed
      .filter((p) => p.title)
      .map((p) => ({
        id: createUniqueId('prop-ai'),
        title: p.title!,
        category: p.category || 'Core Concept',
        difficulty: p.difficulty || 'intermediate',
        relevance: p.relevance || 'Relevant to understanding the logic in this change.',
        touchedSymbols: Array.isArray(p.touchedSymbols) ? p.touchedSymbols : [],
        status: 'pending' as const,
      }));
  }

  throw new Error(
    `AI provider (${providerLabel}) returned an unparseable concept list. Retry or check your model settings.`
  );
}

/**
 * Extracts the first valid JSON object or array from an LLM response,
 * supporting raw JSON, fenced markdown code blocks, and surrounding prose.
 */
export function extractJsonFromText<T>(raw: string): T | null {
  return tryExtractJson(raw) as T | null;
}

export function buildAnswerQAPrompts(
  qa: QAItem,
  doc: ClarityDocument
): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = `You are a senior engineer answering a code review question concisely and clearly.

${CLARITY_WRITING_RULES}

Formatting & Answer Rules:
- Lead with a 1-2 sentence direct plain-English answer (use **bold** for the key takeaway when helpful).
- Format in clean Markdown: wrap symbols, file names, and line refs in inline \`code\` (e.g., \`File.cpp:42\`), use short bullet points for multi-part reasoning or edge cases, and include a short fenced code block only when a concrete fix or snippet clarifies the point.
- Keep it concise, grounded in the changelist, and free of filler; call out any real bug or invariant risk directly.`;

  const metaLines = [
    `Question: ${qa.question}`,
    ...(qa.anchor ? [`Anchored to: ${qa.anchor.label}`] : []),
    ...(qa.tags.length > 0 ? [`Tags: ${qa.tags.join(', ')}`] : []),
  ];

  const userPrompt = `Answer this code review question grounded in the changelist below.
${metaLines.join('\n')}

${buildDocumentContext(doc, qa.anchor?.label)}`;

  return { systemPrompt, userPrompt };
}
