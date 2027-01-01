/**
 * Compact writing & anti-redundancy guidance shared across AI prompts and CLI skills.
 * Kept intentionally terse to minimize per-call prompt tokens.
 */

export const CLARITY_WRITING_RULES = `Style:
- Plain English first: short sentences, active voice, concrete examples.
- Technical terms only when they help the reader; briefly clarify non-obvious terms once.
- Lead with the takeaway; prefer bullets, tables, or diagrams over long paragraphs.
- No repetition (single source of truth): Summary = problem + fix (2-3 sentences); Concepts = mental models/visuals; Steps = what runs here (1-2 sentences) + 1-line impact (link instead of restating); Assumptions = 1-line risk + guard; Decisions = tradeoffs vs alternatives; Q&A = distinct questions only.

Visuals, Charts & Diagrams:
- Pick the right visual block:
  - bar-chart: honest measured or calculated quantities on one consistent unit (bytes, bits, ms, calls).
  - interactive-flow: multi-actor step-by-step handoffs across lanes (add concise transitionLabel values on stage transitions).
  - mermaid: sequence, architecture, state-machine, or packet-layout diagrams.
  - comparison: structured A-vs-B tradeoffs (optionally set leftTone/rightTone: neutral|danger|positive|accent).
- Bar-chart integrity:
  - Always order baseline/old → new.
  - Set baselineIndex and higherIsBetter when comparing against a baseline; set showDelta: true only when a single before→after comparison is meaningful.
  - Use targetValue + targetLabel when a concrete budget or threshold exists.
  - Never mix incompatible units (e.g., per-tick idle cost vs per-event burst cost) on one flat scale.
  - Use segments[] for byte, bit, or latency breakdowns whose sum matches item.value.
  - Never fabricate benchmark numbers—use only measured results or exact calculated sizes/counts.
- Mermaid rules:
  - Quote node labels containing parentheses, brackets, or colons (e.g., A["Serialize (Net)"]).
  - Never hardcode hex style/fill colors that break Light/Dark themes.

Concept Breakdown Blueprint (progress concrete → interactive, ≤ 5 blocks):
1. System Anatomy / Mental Model: explain the underlying subsystem/mechanism, key actors/data structures, and normal vs. edge paths first; use an analogy only to reinforce the concrete model.
2. Lifecycle / End-to-End Flow: use interactive-flow or mermaid with real CL symbols showing step-by-step handoffs and state transitions.
3. Concrete Worked Example (CL-Grounded): use code-example with highlightLines, line callouts[], and anchor tying modified functions/hooks/fields to their mechanism role, plus a concrete input → state → output walkthrough.
4. Invariants & Failure Modes: explain what breaks if a step or guard is omitted via comparison or callout (variant: "pitfall"|"warning").
5. Active-Recall Check: finish with callout (variant: "check") or code-example.pinpointCheck testing the key invariant.

Pedagogy & Structure:
- Set prerequisites[] and estimatedMinutes when concepts build on prior ones; define recurring domain/codebase jargon in glossary[] ({ term, aliases?, definition, conceptId? }).
- Include at least one active-recall check across concepts or traces: callout (variant: "check", checkKind: "free-text" | "mcq" | "code-pinpoint", options[], pinpoint), code-example.pinpointCheck, or checkPrompt ({ question, expectedAnswer, hint?, kind?, options?, pinpoint? }) on 1-2 pivotal trace steps.
- Set explicit severity (high|medium|low) on every changeMap.boundaries[] entry.
- Risk status contract (assumptions[].status): \`flagged\` = TODO / fix pending before merge, \`unverified\` = needs reviewer check, \`verified\` = already handled in this diff with a cited guard in \`guardOrMitigation\`.`;

export const CLARITY_CHAT_STYLE = `Style: Plain, clear English. Start with the direct answer in 1-2 sentences, then short bullets or a small diagram only if helpful. Use technical terms only when useful; don't repeat visible context.`;
