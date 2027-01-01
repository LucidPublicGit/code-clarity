# Human Learning Science & Information Display in Code Clarity

> **Why this document exists:** Code Clarity is a briefing studio designed to make complex (especially AI-generated) changelists rapidly understandable, inspectable, and reviewable by humans. Rather than relying on intuition or generic UI polish, Code Clarity grounds its layout, interaction model, authoring rules, and evaluation rubrics in peer-reviewed cognitive science, multimedia learning research, empirical software engineering, and information visualization theory.

---

## Table of Contents

1. [Empirical Foundations & Meta-Analytic Effect Sizes](#1-empirical-foundations--meta-analytic-effect-sizes)
   - [Quick-Reference Synthesis Table](#quick-reference-synthesis-table)
   - [1.1 Cognitive Load Theory & Working Memory Capacity](#11-cognitive-load-theory--working-memory-capacity)
   - [1.2 Cognitive Theory of Multimedia Learning (Mayer)](#12-cognitive-theory-of-multimedia-learning-mayer)
   - [1.3 Expertise Reversal Effect](#13-expertise-reversal-effect)
   - [1.4 Worked Examples, Notional Machines & Predictive Execution Tracing](#14-worked-examples-notional-machines--predictive-execution-tracing)
   - [1.5 Retrieval Practice (Testing Effect) & Self-Explanation](#15-retrieval-practice-testing-effect--self-explanation)
   - [1.6 Empirical Code Review Comprehension](#16-empirical-code-review-comprehension)
   - [1.7 Information Visualization & Visual Perception](#17-information-visualization--visual-perception)
2. [Code Clarity's 7 Pedagogical & Information-Display Categories](#2-code-claritys-7-pedagogical--information-display-categories)
   - [Evaluation Rubric & Round 1 Blind Baseline (Mean: 6.0 / 10)](#evaluation-rubric--round-1-blind-baseline-mean-60--10)
   - [Category-by-Category Rubrics & Failure Modes](#category-by-category-rubrics--failure-modes)
   - [Mapping the Current Improvement Program (#1–#9)](#mapping-the-current-improvement-program-19)
3. [Deferred Ideas & Future Reference Backlog](#3-deferred-ideas--future-reference-backlog)
   - [Near-Term (Low–Medium Effort)](#near-term-lowmedium-effort)
   - [Mid-Term (Medium Effort)](#mid-term-medium-effort)
   - [Long-Term / Horizon (High Effort)](#long-term--horizon-high-effort)
4. [Author & Engineer Design Checklist](#4-author--engineer-design-checklist)
5. [Primary References](#5-primary-references)

---

## 1. Empirical Foundations & Meta-Analytic Effect Sizes

### Quick-Reference Synthesis Table

| Framework / Principle | Core Source(s) | Empirical Effect Size / Finding | Primary Code Clarity Application |
| :--- | :--- | :--- | :--- |
| **Working Memory Capacity** | Cowan (2001) vs. Miller (1956) | **~4 chunks (3–5 items)** active focus (vs. Miller's 7 ± 2) | Cap active visual/state units per view, step, and card (`OverviewView`, `InspectorPane`, `ConceptDetailPanel`) |
| **Cognitive Load Theory (CLT)** | Sweller (1988); Sweller, Ayres & Kalyuga (2011) | Manage Intrinsic, cut Extraneous, invest Germane | Single-source-of-truth writing rules (`shared/writingGuide.ts`), grouped file taxonomy (`core \| wiring \| test \| config`) |
| **Multimedia Learning (Overall)** | Mayer (1990–2022); Noetel et al. (2022) | **Hedges' g ≈ 0.37** across full multimedia corpus | Pair concise text with domain diagrams (`MermaidCard`, `InteractiveFlowCard`, `BarChartCard`) |
| **Coherence Principle** | Mayer (2020) | **d ≈ 0.86** | Strip decorative chrome, seductive details, and redundant prose across cards and presenter stage |
| **Spatial Contiguity & Split-Attention** | Mayer (2020); Sweller & Chandler | **d ≈ 0.82** (Contiguity); **d ≈ 0.50–0.70** (Split-Attention) | Inline ghost annotations, risk/Q&A line badges, in-place Peek modals (`CodeViewport`, `DebuggerModals`, `ConceptDetailPanel`) |
| **Signaling / Cueing Principle** | Mayer (2020); Schneider et al. (2018); Alpizar et al. (2020) | **d ≈ 0.38–0.70** | Code Spotlight dimming, schema-backed severity tokens (`--cc-danger`, `--cc-signal`, `--cc-positive`), laser highlighter |
| **Segmenting Principle** | Mayer & Chandler (2001); Rey et al. (2019) | **d ≈ 0.32–0.79** | Learner-paced trace beats (`DebuggerView`), stepped `InteractiveFlowCard`, collapsible concept sections, Story Rail slides |
| **Pre-Training & Advance Organizers** | Mayer (2020); Ausubel (1960) | **d ≈ 0.50–1.0+** | Executive summary + Blast-Radius Change Map + Concept Confirmation Gate before line-level diffs |
| **Expertise Reversal Effect** | Kalyuga, Ayres, Chandler & Sweller (2003) | Reversal of gains when experts face novice scaffolding | Adaptive reading depth (`Guided` vs. `Expert Skim`) so veterans bypass novice prose without losing risk/invariant fidelity |
| **Worked Examples & Visual/Predictive Tracing** | Sweller & Cooper (1985); Sorva (2013); Guo (2013); Nelson, Xie & Ko (2017) | **d ≈ 0.40–0.80+** (Worked Examples); **d ≈ 0.50–1.0+**, up to **60% higher comprehension** (Predictive Tracing) | Interactive Debugger walkthroughs (`DebugTrace`), `previousValue → value` watch diffs, call stack notional machine, predict-before-reveal tracing |
| **Retrieval Practice & Self-Explanation** | Dunlosky et al. (2013); Adesope et al. (2017); Rowland (2014); Yang et al. (2021) | **High Utility**; **g = 0.61** (118 studies, 41k+ participants); **g = 0.50** (Rowland, Yang) | Active-recall `callout[variant="check"]` cards (`ImageAndCalloutCards.tsx`) with persisted prediction & self-grading |
| **Empirical Code Review Comprehension** | Bacchelli & Bird (ICSE 2013) | **#1 bottleneck** in modern code review is code & change understanding | Narrative-first architecture (`Overview → Concepts → Flow → Debugger → Audit → Q&A`) instead of flat alphabetical file diffs |
| **Preattentive Processing & InfoVis** | Treisman (1985); Tufte (1983/2001); Shneiderman (1996) | **<250 ms** pop-out via hue, position, form, size; Lie Factor ≈ 1.0 | Semantic status dots, zero-based charts (`chartMath.ts`, `BarChartCard.tsx`), Overview → Zoom/Filter → Details-on-Demand |

---

### 1.1 Cognitive Load Theory & Working Memory Capacity

**Mechanism:** John Sweller's **Cognitive Load Theory (CLT)** partitions mental effort during learning into three additive components competing for a tiny working-memory budget:
1. **Intrinsic Load** — the inherent *element interactivity* of the domain (for instance, simultaneously tracking Unreal client-side move prediction, bit-packed wire serialization, and server rollback reconciliation). Intrinsic load cannot be wished away, only managed by sequencing concepts and pre-training prerequisites.
2. **Extraneous Load** — unproductive cognitive overhead induced by poor information design (hunting across disconnected tabs, deciphering noisy UI chrome, re-reading duplicated summaries, or mentally reconstructing state from raw diffs).
3. **Germane Load** — effortful, productive schema construction and mental-model integration. Removing extraneous load frees working memory for germane comprehension.

**Working Memory Reality (Cowan vs. Miller):** While George Miller's 1956 paper popularized `7 ± 2` items, Nelson Cowan's (2001) synthesis established that without covert rehearsal or prior chunking, the true **focus of attention holds roughly ~4 chunks (3–5 items)**. Unfamiliar codebases deny reviewers pre-existing domain chunks, pushing them straight up against that 4-item ceiling.

**Design Takeaways for Code Clarity:**
- Group files by architectural role (`core | wiring | test | config` in `shared/schema.ts` and `FileTreePane.tsx`) rather than dumping 25 alphabetical paths.
- Enforce **single source of truth** across sections via `CLARITY_WRITING_RULES` (`shared/writingGuide.ts`): summaries state problem + fix in 2–3 sentences; concepts hold mental models; trace steps hold 1–2 sentence runtime narration and *link* to concepts/risks instead of restating them.
- Highlight only the 2–4 *changed* watch variables (`changed: true`) per trace step rather than forcing reviewers to scan an undifferentiated wall of 20 unchanged fields.

---

### 1.2 Cognitive Theory of Multimedia Learning (Mayer)

**Mechanism:** Richard Mayer's **Cognitive Theory of Multimedia Learning (CTML)** rests on dual-channel processing (visual/pictorial and auditory/verbal channels), limited per-channel capacity, and active schema integration. Across 30+ years of experimental studies (1990–2022, synthesized in Mayer 2020 and Noetel et al. 2022), multimedia design principles yield an overall effect of **Hedges' g ≈ 0.37**, while the highest-leverage individual principles reach large practical gains:

- **Coherence Principle (`d ≈ 0.86`):** Excluding extraneous words, decorative graphics, unnecessary badges, and "seductive details" produces one of the largest gains in the entire learning-science corpus. Every pixel of chrome that does not clarify the changelist steals working memory from the code itself.
  - *Code Clarity takeaway:* Minimal 1px hairline structure (`--cc-border-subtle`), collapsible side rails in `DebuggerView.tsx`, distraction-free `PresentationMode.tsx`, and concise `tldr` + bulleted blocks.
- **Spatial Contiguity Principle (`d ≈ 0.82`) & Split-Attention Effect (Sweller, `d ≈ 0.50–0.70`):** When a learner must visually bounce between a code line in one pane and its explanation, invariant, or variable value in another tab, working memory decays during every saccade. Physically integrating annotations with the visual referent eliminates split attention.
  - *Code Clarity takeaway:* Inline ghost annotations (`InlineAnnotation`) rendered directly beside active code lines in `CodeViewport.tsx`, line-anchored risk/Q&A meta badges (`LineMetaBadges.tsx`), and **in-place Peek modals** (`DebuggerModals.tsx`, `ConceptDetailPanel.tsx`) so reviewers inspect linked concepts, risks, or code snippets without losing their place via tab-hopping.
- **Signaling / Cueing Principle (`d ≈ 0.38–0.70`):** Explicit visual cues guide selective attention toward structurally important code lines, state mutations, or risk boundaries without adding extra content.
  - *Code Clarity takeaway:* **Code Spotlight** dimming in `CodeViewport.tsx` and `TraceStepSlide.tsx` (dimming non-active lines while illuminating `startLine..endLine`), clickable **Laser Line Highlighter** in `PresentationMode.tsx`, and schema-backed severity/tone cues (`high | medium | low`, `mutated | warning | net`).
- **Segmenting Principle (`d ≈ 0.32–0.79`):** Breaking complex causal chains into **learner-paced beats** lets reviewers consolidate each transition before advancing, outperforming continuous walls of prose or unpaced auto-playing explanations.
  - *Code Clarity takeaway:* Step-by-step `DebugTrace` playback with explicit keyboard pacing (`←`, `→`, `Space`, `R`), stage-by-stage `InteractiveFlowCard.tsx` timelines, sectioned `ConceptsView` breakdowns, and customizable `StoryRailPanel.tsx` presentation slides.
- **Pre-Training Principle (`d ≈ 0.50–1.0+`) & Advance Organizers (Ausubel, 1960):** Learners comprehend complex systems dramatically better when introduced to key domain concepts, subsystem boundaries, and terminology *before* encountering detailed procedural steps or line-level diffs.
  - *Code Clarity takeaway:* The canonical workspace progression — **Overview** (Advance Organizer: Executive Summary + Blast-Radius Change Map) → **Concepts** (Pre-Training with explicit **Concept Confirmation Gate** in `ConceptConfirmationGate.tsx` + `MentalModelCard`) → **Flow Graph** (`FlowGraphView.tsx`) → **Debugger** (line-level deltas and runtime traces).

---

### 1.3 Expertise Reversal Effect

**Mechanism:** Slava Kalyuga, Paul Ayres, Paul Chandler, and John Sweller (2003) demonstrated that instructional designs are **not** monotonically helpful across skill levels. Heavy scaffolding—analogies, verbose step narratives, expanded prerequisite explainers—produces strong positive effects for newcomers, but becomes **redundant extraneous load** for domain experts who already possess automated schemas. Forcing experts to process redundant scaffolding slows comprehension and can actively degrade performance (*expertise reversal*).

**Design Takeaways for Code Clarity:**
- A code review tool serves **two distinct audiences** on the exact same `.clarity.json` bundle:
  1. **Cross-team / onboarding / unfamiliar reviewers** who need `Guided` depth (analogies, full mental-model blocks, expanded step narratives, recall checks).
  2. **Senior subsystem owners** who need `Expert Skim` depth (compressed TL;DRs, high-severity assumptions/invariants, watch-variable state deltas, verification pass/fail ratios, and direct jumps to core diff hunks).
- Difficulty tags on `ConceptBreakdown` (`foundational | intermediate | deep-dive`) and adaptive reading-depth controls allow each reviewer to dial scaffolding up or down without mutating the underlying document.

---

### 1.4 Worked Examples, Notional Machines & Predictive Execution Tracing

**Mechanism:** Three converging threads of computing-education research explain why raw diffs fail humans and why interactive execution walkthroughs succeed:
1. **Worked-Example Effect (`d ≈ 0.40–0.80+`; Sweller & Cooper, 1985; Renkl, 2014):** Studying concrete, step-by-step annotated execution examples builds accurate mental schemas with far lower cognitive load than unguided trial-and-error reconstruction from static diffs.
2. **Notional Machines (Juha Sorva, 2013):** Programming errors and review blind spots stem largely from mismatches between a human's mental model and the runtime's actual abstract machine (call stack frames, ownership/lifetime, mutation order, wire serialization). Making the **notional machine** explicit and visually inspectable bridges that gap.
3. **Visual & Predictive Execution Tracing (Philip Guo *Python Tutor*, SIGCSE 2013; Nelson, Xie & Ko *PLTutor*, ICER 2017 — `d ≈ 0.50–1.0+`, up to ~60% higher comprehension gains):** Simply *showing* state transitions helps, but asking the reader to **predict the next state or branch before revealing it** forces active mental simulation of the notional machine and exposes subtle misconceptions immediately when the prediction diverges from reality.

**Design Takeaways for Code Clarity:**
- `DebuggerView.tsx` + `InspectorPane.tsx` operationalize a domain-agnostic notional machine via three synchronized panes: active code slice (`CodeViewport.tsx`), **Call Stack** (`StackFrame[]`), and **Watch Variables** (`WatchVariable[]` showing `previousValue → value`, `scope`, and `changed` diff highlighting).
- **Interactive What-If Branch pills** (`TraceBranch[]`) let reviewers explore failure/edge paths (e.g., packet loss, rollback, invalid input) directly from the branching line rather than treating execution as a single happy path.
- **Predict-before-reveal tracing** turns passive stepping into active notional-machine verification: reviewers can mentally or explicitly predict the next watch-variable mutation or branch outcome before stepping to reveal the actual transition.

---

### 1.5 Retrieval Practice (Testing Effect) & Self-Explanation

**Mechanism:** Passive rereading creates an *illusion of competence* (fluency feels like mastery). Decades of memory research establish that **active retrieval**—pulling an explanation or prediction out of memory before seeing the answer—dramatically strengthens durable comprehension and transfer:
- **Dunlosky et al. (2013)** evaluated ten widely used learning techniques and rated **Practice Testing (Retrieval Practice)** and **Distributed Practice** as the only two **High Utility** strategies (while passive rereading and highlighting scored *Low Utility*).
- **Adesope, Trevisan & Sundararajan (2017)** meta-analyzed **118 studies (41,000+ participants)** and found an overall **Hedges' g = 0.61** advantage for retrieval practice over restudying.
- **Rowland (2014)** (**g = 0.50**) and **Yang et al. (2021)** (**g = 0.50**) corroborated consistent medium-to-large effects across laboratory and authentic instructional settings, amplified when **corrective feedback** immediately follows the retrieval attempt.
- **Self-Explanation (Chi et al., 1994; Bisra et al., 2018, g ≈ 0.55):** Prompting learners to articulate *why* a step preserves an invariant or *what fails* if a guard is removed transfers directly to bug-spotting and design review.

**Design Takeaways for Code Clarity:**
- `CalloutCard` (`src/components/learning/ImageAndCalloutCards.tsx`) implements `variant: 'check'` as a **predict-before-reveal active-recall block** with a persisted prediction input, answer reveal, and explicit self-grading (`Got it` vs. `Review again`) stored locally per document (`code-clarity.recall.v2:*` via `src/lib/recallStore.ts`).
- Trace steps pair *what runs* (`narrative`) with *why it exists* (`whyThisMatters`), and `AssumptionItem` pairs `statement` with `ifViolated` + `guardOrMitigation` to trigger invariant self-explanation.
- Concept understanding checkboxes (`checkedConceptIds`) and file review checkboxes (`checkedFileIds`) convert passive scrolling into explicit metacognitive checkpoints that round-trip via `.review.json` (`ReviewFeedbackPatch`).

---

### 1.6 Empirical Code Review Comprehension

**Mechanism:** Alberto Bacchelli and Christian Bird's landmark ICSE 2013 study (*"Expectations, Outcomes, and Challenges of Modern Code Review"*) examined modern code review at scale and overturned the folk belief that reviews are primarily mechanical bug-hunting checklists:
- **Code and change understanding is the #1 bottleneck** in modern code review. Reviewers spend the majority of their effort reconstructing *intent*, *context*, *control flow*, and *why this design was chosen over alternatives*.
- Beyond defect detection, teams rely on reviews for **knowledge transfer, shared mental models, team awareness, and architectural alignment**.
- In the era of **AI-generated changelists**, this bottleneck intensifies sharply: LLMs can emit hundreds of syntactically plausible lines across 10 files in seconds, creating an acute asymmetry between generation speed and human comprehension speed.

**Design Takeaways for Code Clarity:**
- Replace the traditional alphabetical diff list with a **structured narrative briefing**: Executive Summary → Core Concepts → Subsystem Flow Graph → Step-Through Execution Trace → Audit & Review Readiness (Blast Radius, Hidden Assumptions, ADR-Lite Design Decisions, Verification Proof, Revision Deltas) → Anchored Q&A.
- Support both **synchronous narrative walkthroughs** (`PresentationMode.tsx`, keyboard `P`, Story Rail, Presenter Notes, Live Q&A capture `Q`) and **asynchronous self-paced comprehension** (single-file standalone `.clarity.html` export + `.review.json` feedback merge).

---

### 1.7 Information Visualization & Visual Perception

**Mechanism:** Three foundational perceptual frameworks govern how technical information is displayed without overwhelming working memory:

1. **Preattentive Visual Attributes (<250 ms Pop-Out; Treisman, 1985; Healey & Enns, 2012):**
   The early visual cortex extracts a small set of features in parallel in **under 250 milliseconds** before conscious serial scanning: **hue**, **spatial position**, **form/shape**, and **size/length**. Preattentive pop-out only works when visual channels are *scarce and semantically consistent*—putting bright saturated colors on every badge destroys pop-out and turns the screen into visual noise.
   - *Code Clarity takeaway:* Reserve semantic tokens (`--cc-danger` for high risk/failures, `--cc-signal` for active execution/warnings, `--cc-positive` for verified/passing, `--cc-accent` for primary focus) strictly for meaning-bearing cues, paired with shape/icon redundancy for color-vision accessibility.

2. **Edward Tufte — Data-Ink Ratio & Graphical Integrity (*The Visual Display of Quantitative Information*, 1983/2001):**
   - **Data-Ink Ratio:** Maximize the proportion of visual marks dedicated to non-redundant data; eliminate heavy borders, redundant gridlines, and decorative "chartjunk."
   - **Graphical Integrity (Lie Factor ≈ 1.0):** Visual proportions must faithfully reflect numerical values. Bar charts must use zero-based baselines, consistent units, honest measured/calculated figures (never fabricated benchmarks), and explicit baseline/target references.
   - *Code Clarity takeaway:* Enforced both in rendering (`BarChartCard.tsx`, `src/lib/chartMath.ts`, `BlastRadiusGraph.tsx`) and in authoring/validation (`CLARITY_WRITING_RULES` in `shared/writingGuide.ts`, `shared/validateBlocks.ts` checking stacked segment sums, unit consistency, and baseline/target integrity).

3. **Ben Shneiderman — Visual Information-Seeking Mantra (1996):**
   > *"Overview first, zoom and filter, then details-on-demand."*
   - *Code Clarity takeaway:*
     - **Overview first:** `OverviewView.tsx` (summary, blast-radius indicator, verification pass-ratio bar, proportional per-file diff churn bars, workspace index).
     - **Zoom and filter:** `FlowGraphView.tsx` (zoomable/pannable architecture graph + tree view), `ConceptsView.tsx` (filterable concept sidebar), `ReviewReadinessView.tsx` (severity/status filters in `AssumptionsTab.tsx`), `CommandPalette.tsx` (`⌘K`).
     - **Details-on-demand:** Line-level `CodeViewport.tsx` (Full / Unified / Split diff modes), hover/click inspection in `FlowInspector.tsx`, and in-place Peek modals (`DebuggerModals.tsx`, `ConceptDetailPanel.tsx`, `BranchPeekModal.tsx`).

---

## 2. Code Clarity's 7 Pedagogical & Information-Display Categories

To evaluate Code Clarity objectively from a human-learning perspective (not just engineering quality), we audit the product across **7 pedagogical and information-display categories**, scored blind on a `0–10` scale against cognitive-science rubrics.

### Evaluation Rubric & Blind Review-Loop Progression (`6.0 → 9.1 / 10`)

| # | Category | Grounding Principle(s) | Round 1 Blind | Round 2 Blind | Primary Gains Shipped |
| :-: | :--- | :--- | :-: | :-: | :--- |
| **1** | **Cognitive Load & Progressive Disclosure** | Sweller CLT, Cowan ~4-chunk limit, Mayer Coherence (`d ≈ 0.86`) & Segmenting, Shneiderman Mantra | **6.9 / 10** | **9.1 / 10** | Beat-by-Beat concept stepping, collapsible `All Blocks` & quick-jump outline, collapsible `InspectorPane` accordions, slimmer `CodeViewportToolbar`, collapsible ADRs & Q&A folding, inline `Show all (+N more)` expanders. |
| **2** | **Spatial & Temporal Contiguity** | Mayer Spatial Contiguity (`d ≈ 0.82`), Sweller Split-Attention (`d ≈ 0.50–0.70`) | **6.3 / 10** | **9.1 / 10** | `CodeExampleCard` line highlights/callouts/Debugger jumps, interactive click/keyboard `BlastRadiusGraph` cross-filtering files & cards, full Unified/Split diff badge & hover parity + clickable removed lines, expandable ±6-line code excerpts, `pushNavSnapshot()` on What-If jumps. |
| **3** | **Pre-Training, Advance Organizers & Adaptive Scaffolding** | Ausubel Advance Organizers, Mayer Pre-Training (`d ≈ 0.50–1.0+`), Kalyuga Expertise Reversal, Bacchelli & Bird | **5.8 / 10** | **9.2 / 10** | Persistent `Guided` vs. `Expert Skim` depth mode collapsing novice analogies in Skim mode, adaptive Overview pre-training CTA, `foundational → intermediate → deep-dive` ordering + clickable prerequisites, honest `Auto-draft` provenance badges, unified Overview Comprehension & Readiness strip, CLI `pedagogicalHints`. |
| **4** | **Visual Signaling, Hierarchy & Dual-Coding Integrity** | Mayer Signaling (`d ≈ 0.38–0.70`), Paivio Dual Coding, Preattentive <250 ms, Tufte Graphical Integrity | **6.6 / 10** | **9.1 / 10** | Explicit schema `ChangeMapBoundary.severity` replacing regex risk coloring, pure-React XSS-safe Markdown (`src/lib/markdown.tsx`) across all views, cross-lane What-If causal highlighting, shared `WatchScopeBadge` color semantics, proportional churn micro-bars. |
| **5** | **Notional Machine & Interactive Execution Tracing** | Sweller Worked Examples (`d ≈ 0.40–0.80+`), Sorva Notional Machines, Guo/PLTutor (`d ≈ 0.50–1.0+`) | **5.4 / 10** | **9.0 / 10** | Interactive **Predict Mode** (masking mutated watches, `whyThisMatters`, timeline deltas, and inline ghost annotations until revealed), step-level `checkPrompt` Predict & Verify cards, cross-step **Variable Evolution Timeline (1..N)**, `DebugTrace.description` Scenario Goal strip, interactive Flow Call Stack. |
| **6** | **Active Recall, Elaboration & Comprehension Verification** | Dunlosky High Utility, Adesope (`g = 0.61`), Rowland (`g = 0.50`), Yang (`g = 0.50`), Self-Explanation | **5.2 / 10** | **9.1 / 10** | Unified doc-scoped `recallStore.ts` (`code-clarity.recall.v2:*`) spanning concepts & trace steps, never auto-spoiling on reload, `Retry / Re-test` loop, `"Needs Review"` study queue, 5-signal Merge-Readiness Gate, `.review.json` recall round-trip, visual Q&A `answerBlocks` authoring UI, `ConceptBreakdown.needsRecheck` visibility. |
| **7** | **Presentation & Async Sharing Pedagogical Craft** | Mayer Segmenting & Coherence, Bacchelli & Bird Live Walkthroughs | **6.1 / 10** | **9.0 / 10** | Projector-friendly beat pagination on `ConceptSlide` (with clickable `relatedFiles` peek), `ChangeMapSlide` (with embedded interactive `BlastRadiusGraph` + layer churn bar), `DecisionsSlide`, and `QaSlide`; live walkthrough timer & in-stage Dark/Light theme toggle; trace-slide Risk/Q&A badges; `standalone.html` theme-hint & `prefers-color-scheme` parity + full reset. |
| | **Overall Unweighted Mean** | | **6.0 / 10** | **9.1 / 10** | **Δ `+3.1` across all 7 criteria** (strictly blind read-only evaluator; fresh combined code review verdict: `APPROVE`). |

---

### Implemented Improvement Program (#1–#9)

| Item | Improvement Shipped | Target Categories | Key Code Clarity Files |
| :-: | :--- | :--- | :--- |
| **#1** | **Pedagogical Schema, Provenance, Advisories & Safe Markdown** | 2, 3, 4, 5, 6 | `shared/schema.ts`, `shared/validate.ts`, `shared/validateBlocks.ts`, `shared/autoDraft.ts`, `shared/writingGuide.ts`, `src/lib/markdown.tsx`, `src/data/sampleUnrealCl.ts` |
| **#2** | **Unified Active Recall Store, Retry Queue & `.review.json` Round-Trip** | 3, 6, 7 | `src/lib/recallStore.ts`, `src/lib/workspaceShell.ts`, `src/lib/reviewExporter.ts`, `src/components/shell/standaloneOverlay.ts`, `src/components/shell/reviewPatchImport.ts`, `src/components/learning/ImageAndCalloutCards.tsx`, `src/components/LearningBlocks.tsx` |
| **#3** | **Notional Machine Upgrade (Predict Mode, Variable Timeline, Collapsible Inspector)** | 1, 4, 5, 6 | `src/components/DebuggerView.tsx`, `src/components/debugger/DebuggerControlBar.tsx`, `src/components/debugger/InspectorPane.tsx`, `src/components/debugger/VariableTimeline.tsx`, `src/components/debugger/DebuggerModals.tsx` |
| **#4** | **Chunked Concepts, `Guided`/`Skim` Calibration, Prereq Ordering & Annotated `CodeExampleCard`** | 1, 2, 3, 4, 6 | `src/lib/readingDepth.ts`, `src/components/ConceptsView.tsx`, `src/components/concepts/ConceptSidebarList.tsx`, `src/components/concepts/ConceptDetailPanel.tsx`, `src/components/learning/CodeAndTableCards.tsx`, `src/components/shell/AppHeaderToolbar.tsx` |
| **#5** | **Interactive `BlastRadiusGraph`, Schema Risk Signaling & Cross-Lane Flow Causality** | 1, 2, 4, 5 | `src/components/readiness/blastRadiusHelpers.ts`, `src/components/readiness/BlastRadiusGraph.tsx`, `src/components/readiness/BlastRadiusTab.tsx`, `src/components/readiness/AssumptionsTab.tsx`, `src/components/readiness/DecisionsTab.tsx`, `src/components/readiness/shared.tsx`, `src/components/flow/FlowGraphCanvas.tsx`, `src/components/flow/FlowEdgeLayer.tsx`, `src/components/flow/FlowInspector.tsx` |
| **#6** | **Chunked Presentation Beats, Live Timer/Theme Toggle, Merge-Readiness Gate & Standalone Parity** | 1, 2, 4, 6, 7 | `src/components/PresentationMode.tsx`, `src/components/presentation/*`, `src/components/readiness/RevisionsTab.tsx`, `standalone.html`, `src/lib/exporter.ts`, `cli/code-clarity.ts` |
| **#7** | **Unified Overview Readiness Dashboard, Adaptive Pre-Training CTA & Shell Wiring** | 1, 3, 4, 6 | `src/components/OverviewView.tsx`, `src/App.tsx`, `src/standaloneMain.tsx`, `src/components/shell/StandaloneHeaderToolbar.tsx` |
| **#8** | **Rich Q&A `answerBlocks` Visual Authoring, Markdown Answers & Compact Folding** | 1, 2, 4, 6 | `src/components/QAView.tsx`, `src/lib/aiPrompts.ts`, `src/components/shell/useWorkspaceReviewActions.ts` |
| **#9** | **Unified vs. Split Diff Contiguity Parity, Clickable Removed Lines & Slim Debugger Chrome** | 1, 2 | `src/components/debugger/LineMetaBadges.tsx`, `src/components/debugger/SplitDiffPane.tsx`, `src/components/debugger/UnifiedDiffPane.tsx`, `src/components/debugger/CodeViewportToolbar.tsx` |

---

## 3. Deferred Ideas & Future Reference Backlog

The following ideas are high-value extensions grounded in learning science and information visualization, intentionally deferred from the current improvement wave to preserve scope focus and simplicity. They are organized by effort/horizon for future planning.

### Near-Term (Low–Medium Effort)

#### 1. Headless / Zero-Browser Mermaid SVG Pre-Rendering in CLI `export-html`
- **Target Principle:** *Multimedia Learning & Visual Coherence (Mayer)* + *Graphical Integrity (Tufte)* across offline async reviews.
- **Problem Today:** Exporting `.clarity.html` from the web UI pre-renders crisp Dark + Light SVGs (`src/lib/exporter.ts`), whereas the CLI `export-html` path (`cli/code-clarity.ts`, `shared/htmlExport.ts`) currently falls back to a copyable Mermaid source block because no headless renderer runs in Node CLI mode.
- **Future Direction:** Add an optional headless SVG rendering step (e.g., lightweight SVG renderer or optional Playwright/Chromium hook with graceful fallback) in `cli/code-clarity.ts` so CI-generated standalone `.clarity.html` artifacts deliver full dual-theme visual diagrams offline with zero browser pre-step.

#### 2. Interactive Code-Pinpoint & Multiple-Choice Comprehension Checks
- **Target Principle:** *Retrieval Practice / Testing Effect* (Adesope `g = 0.61`; Rowland `g = 0.50`) with *Spatial Contiguity* (`d ≈ 0.82`).
- **Why It Matters:** Free-text prediction inputs in `callout[variant="check"]` are valuable for deep self-explanation, but carry typing friction during fast reviews. Lower-friction active recall—such as **"Click the line that enforces invariant X"** inside `CodeViewport.tsx` or a 3-option diagnostic multiple-choice check with targeted distractor feedback—increases retrieval participation while directly anchoring memory to code locations.
- **Schema Sketch:** Extend `LearningBlock` (`shared/schema.ts`) or `TraceStep` with an optional `code-pinpoint` / `mcq` check variant (`prompt`, `targetFileId`, `targetLines[]` or `choices[]`, `explanation`), backwards-compatible with existing `1.0` documents.

#### 3. Terminology Auto-Glossary & Jargon Density / Readability Linter
- **Target Principle:** *Pre-Training Principle* (`d ≈ 0.50–1.0+`) & *Cognitive Load Theory* (managing intrinsic vocabulary load).
- **Why It Matters:** Unfamiliar acronyms and engine-specific symbols (`FSavedMove`, `FCharacterNetworkMoveData`, `NetSerialize`) spike intrinsic load for cross-team reviewers. Authors routinely overestimate shared vocabulary (*curse of knowledge*).
- **Future Direction:**
  - Add a zero-token heuristic pass in `cli/code-clarity.ts` (`validate` / `inspect`) and author mode reporting readability metrics (sentence length, Flesch-Kincaid grade, undefined domain-jargon density) against `CLARITY_WRITING_RULES`.

#### 4. Authoring GUI Parity & Remaining Round 2 Polish Backlog
- **Target Principle:** *Spatial Contiguity*, *Retrieval Practice*, and *Notional Machine Authorability*.
- **Concrete High-Signal Follow-Ups Noted in Round 2:**
  - Add GUI editor fields for `code-example` `highlightLines`/`callouts`/`anchor` and `callout.anchor` (`ConceptBlocksEditor.tsx`), `prerequisites`/`estimatedMinutes` (`ConceptDetailPanel.tsx`), and `TraceStep.checkPrompt` + `watch.scope` (`TraceStepEditor.tsx`).
  - Include Q&A `answerBlocks` check callouts in `enumerateDocRecallItems` (`src/lib/recallStore.ts`) and surface Active Recall mastery in generated Swarm/GitHub/Slack Markdown summaries (`src/lib/reviewExporter.ts`).
  - Add syntax highlighting (`highlightLine`) to fenced code blocks inside `RichProse` (`src/lib/markdown.tsx`), live `checkPrompt` / Predict toggle on `TraceStepSlide`, and a Story Rail one-click banner to add omitted trace steps beyond the default auto-deck cap.
  - Add `--theme light|dark` default-hint parity to CLI `export-html` (`cli/code-clarity.ts`).
  - Auto-extract a lightweight **inline hover glossary** so first encounters with domain terms show 1-line definitions in place (Spatial Contiguity) without bloating prose for experts (Expertise Reversal).

---

### Mid-Term (Medium Effort)

#### 4. Small-Multiples Diff Comparison for Multi-Round Revisions
- **Target Principle:** *Edward Tufte's Small Multiples* + *Preattentive Pattern Comparison*.
- **Why It Matters:** Currently `RevisionsTab.tsx` (`shared/revisionDiff.ts`) lists Round 1 → Round 2 file deltas and resolved Q&As sequentially. When a changelist evolves across Round 1 → Round 2 → Round 3, reviewers want to verify at a glance that risk, blast radius, and complexity are *monotonically converging*.
- **Future Direction:** Render compact, identically scaled **Small Multiples** cards side-by-side per revision round showing blast-radius severity, open high-risk assumptions, verification pass ratio, and core-file churn delta on shared axes.

#### 5. Synchronized Voiceover / Audio Narration in Presentation Mode
- **Target Principle:** *Mayer's Modality Principle* (`d ≈ 0.72–0.88` in dual-channel multimedia studies): when visual attention is already occupied by dense source code and diagrams, offloading explanatory narration to the **auditory channel** frees visual working memory instead of forcing eyes to alternate between code lines and text boxes.
- **Future Direction:** Allow authors to record (or attach) per-slide short voice clips or optional local TTS narration tied to `PresentationSlide` (`PresentationMode.tsx`), synchronized with Code Spotlight line steps and Laser Line highlights for asynchronous walkthroughs inside `.clarity.html`.

#### 6. Adaptive Pacing & Local-Only Cognitive Load Telemetry
- **Target Principle:** *Cognitive Load Theory* + *Formative Feedback for Authors*.
- **Why It Matters:** Authors rarely know which concept card or trace step caused reviewers to stall, re-read three times, or bounce repeatedly between tabs.
- **Future Direction:** Add an **opt-in, strictly local-only** comprehension telemetry layer (stored only in browser storage and optionally summarized in `.review.json` if the reviewer consents) tracking benign pacing signals: time-on-concept, step back-tracking frequency, and `Review again` recall flags—giving authors concrete evidence of which sections need a clearer diagram or tighter segmenting.

---

### Long-Term / Horizon (High Effort)

#### 7. Cross-PR Spaced Repetition & Onboarding Retention Deck
- **Target Principle:** *Distributed Practice / Spacing Effect* (Dunlosky et al., 2013 — **High Utility**; Cepeda et al., 2006) + *Retrieval Practice*.
- **Why It Matters:** Teams repeatedly review changelists touching the same gnarly subsystems (networking, auth, concurrency, memory ownership), yet comprehension from last month's review evaporates by next quarter.
- **Future Direction:** Aggregate approved `ConceptBreakdown` mental models and `callout[variant="check"]` retrieval cards across saved studio bundles (`src/lib/storage.ts`) into a personal or team **Onboarding Retention Deck** scheduled via **SM-2 or FSRS** spaced-repetition intervals, turning past code reviews into compounding institutional memory.

#### 8. Live Sandboxed / Symbolic Execution & Interactive "Play With Inputs" Trace Runner
- **Target Principle:** *Interactive Notional Machines* (Sorva, 2013) + *Constructivist Experimentation* (Guo *Python Tutor*).
- **Why It Matters:** Today's `DebugTrace` walkthroughs are curated static snapshots—fast, safe, and language-agnostic (supporting C++, Unreal, Rust, Go, Python, TypeScript). However, for pure algorithmic or state-machine changes, letting reviewers tweak an input value and watch `WatchVariable` diffs recompute live deepens causal transfer.
- **Future Direction:** Support optional sandboxed micro-execution (WebAssembly / isolated JS/TS or Python Pyodide worker) or symbolic trace templates for pure functions so reviewers can run "What-If" custom inputs safely alongside curated traces.

#### 9. Collaborative Synchronous Presentation & Multi-Reviewer Consensus Heatmaps
- **Target Principle:** *Social Constructivism*, *Bacchelli & Bird Team Mental-Model Alignment*, and *Preattentive Spatial Attention*.
- **Why It Matters:** Live architecture reviews over screen-share suffer from passive silence—junior engineers hesitate to interrupt when lost, and presenters cannot see which lines drew scrutiny from multiple async reviewers.
- **Future Direction:**
  - **Synchronous walkthrough room** (opt-in local/LAN or WebRTC sync for `PresentationMode.tsx`): shared live Laser Line pointer, slide sync, and anonymous one-click **"Slow down / Unclear"** pulse signals for the presenter.
  - **Multi-reviewer consensus heatmaps:** When merging multiple `.review.json` feedback patches (`reviewPatchImport.ts`), visualize subtle gutter heatmaps showing where multiple reviewers flagged risks, anchored questions, or lingered—directing live discussion to genuine comprehension hotspots.

---

## 4. Author & Engineer Design Checklist

Use this quick gate when building new UI features or authoring `.clarity.json` briefs:

- [ ] **~4-Chunk Budget (Cowan):** Does this card, slide, or step ask the reviewer to hold more than 3–5 new items at once? If yes, chunk or group it.
- [ ] **Coherence (Mayer `d ≈ 0.86`):** Can any badge, border, icon, or repeated sentence be deleted without losing technical signal? Delete it.
- [ ] **Spatial Contiguity (Mayer `d ≈ 0.82`):** Is every explanation, state delta, and risk warning placed inline with (or one in-place Peek away from) the exact code lines it references?
- [ ] **Pre-Training First (Ausubel / Mayer):** Does the reviewer see *why* and *core mental models* before wading into line-level diffs?
- [ ] **Expertise Reversal Guard (Kalyuga):** Can a domain expert skim invariants, state deltas, and core hunks in seconds without being blocked by novice prose?
- [ ] **Active vs. Passive (Adesope `g = 0.61` / Guo):** Does the walkthrough invite at least one prediction, self-explanation, or active recall check rather than pure passive scrolling?
- [ ] **Graphical Integrity (Tufte):** Do all charts use zero-based scales, consistent units, explicit baselines/targets, and strictly measured or calculated values?
- [ ] **Preattentive Discipline (<250 ms):** Are `--cc-danger`, `--cc-signal`, and `--cc-positive` reserved strictly for semantic meaning (never decoration), with accessible text/shape pairing in both Dark and Light/Projector themes?

---

## 5. Primary References

- **Adesope, O. O., Trevisan, D. A., & Sundararajan, N. (2017).** Rethinking the Use of Tests: A Meta-Analysis of Practice Testing. *Review of Educational Research*, 87(3), 659–701. (118 studies, 41,000+ participants; Hedges' *g* = 0.61)
- **Alpizar, D., Adesope, O. O., & Wong, R. M. (2020).** A meta-analysis of signaling principle in multimedia learning environments. *Educational Technology Research and Development*, 68, 2095–2119.
- **Ausubel, D. P. (1960).** The use of advance organizers in the learning and retention of meaningful verbal material. *Journal of Educational Psychology*, 51(5), 267–272.
- **Bacchelli, A., & Bird, C. (2013).** Expectations, Outcomes, and Challenges of Modern Code Review. *Proceedings of ICSE 2013*, 712–721.
- **Bisra, K., Liu, Q., Nesbit, J. C., Salimi, F., & Winne, P. H. (2018).** Inducing Self-Explanation: A Meta-Analysis. *Educational Psychology Review*, 30, 703–725.
- **Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006).** Distributed practice in verbal recall tasks: A review and quantitative synthesis. *Psychological Bulletin*, 132(3), 354–380.
- **Chi, M. T. H., de Leeuw, N., Chiu, M.-H., & LaVancher, C. (1994).** Eliciting self-explanations improves understanding. *Cognitive Science*, 18(3), 439–477.
- **Cowan, N. (2001).** The magical number 4 in short-term memory: A reconsideration of mental storage capacity. *Behavioral and Brain Sciences*, 24(1), 87–114.
- **Dunlosky, J., Rawson, K. A., Marsh, E. J., Nathan, M. J., & Willingham, D. T. (2013).** Improving Students' Learning With Effective Learning Techniques: Promising Directions From Cognitive and Educational Psychology. *Psychological Science in the Public Interest*, 14(1), 4–58.
- **Guo, P. J. (2013).** Online Python Tutor: Embeddable Web-Based Program Visualization for CS Education. *Proceedings of SIGCSE 2013*, 579–584.
- **Healey, C. G., & Enns, J. T. (2012).** Attention and Visual Memory in Visualization and Computer Graphics. *IEEE Transactions on Visualization and Computer Graphics*, 18(7), 1170–1188.
- **Kalyuga, S., Ayres, P., Chandler, P., & Sweller, J. (2003).** The Expertise Reversal Effect. *Educational Psychologist*, 38(1), 23–31.
- **Mayer, R. E. (2020).** *Multimedia Learning* (3rd ed.). Cambridge University Press.
- **Miller, G. A. (1956).** The magical number seven, plus or minus two: Some limits on our capacity for processing information. *Psychological Review*, 63(2), 81–97.
- **Nelson, G. L., Xie, B., & Ko, A. J. (2017).** Comprehension First: Evaluating a Novel Pedagogy and Tutoring System for Program Tracing in CS1 (*PLTutor*). *Proceedings of ICER 2017*, 2–11.
- **Noetel, M., Griffith, S., Delaney, O., Harris, N. R., Sanders, T., Parker, P., del Pozo Cruz, B., & Lonsdale, C. (2022).** Multimedia Design for Learning: Systematic Review and Meta-Analysis. *Review of Educational Research*, 92(3), 413–454.
- **Renkl, A. (2014).** Toward an Instructionally Oriented Theory of Example-Based Learning. *Cognitive Science*, 38(1), 1–37.
- **Rey, G. D., Beege, M., Nebel, S., Wirzberger, M., Schmitt, T. H., & Schneider, S. (2019).** A Meta-Analysis of the Segmenting Effect. *Educational Psychology Review*, 31, 389–419.
- **Rowland, C. A. (2014).** The effect of testing versus restudy on retention: A meta-analytic review of the testing effect. *Psychological Bulletin*, 140(6), 1432–1463. (*g* = 0.50)
- **Schneider, S., Beege, M., Nebel, S., & Rey, G. D. (2018).** A meta-analysis of how signaling affects learning with media. *Educational Research Review*, 23, 1–24.
- **Shneiderman, B. (1996).** The Eyes Have It: A Task by Data Type Taxonomy for Information Visualizations. *Proceedings of IEEE Symposium on Visual Languages*, 336–343.
- **Sorva, J. (2013).** Notional Machines and Introductory Programming Education. *ACM Transactions on Computing Education (TOCE)*, 13(2), Article 8.
- **Sweller, J. (1988).** Cognitive load during problem solving: Effects on learning. *Cognitive Science*, 12(2), 257–285.
- **Sweller, J., Ayres, P., & Kalyuga, S. (2011).** *Cognitive Load Theory*. Springer.
- **Sweller, J., & Cooper, G. A. (1985).** The Use of Worked Examples as a Substitute for Problem Solving in Learning Algebra. *Cognition and Instruction*, 2(1), 59–89.
- **Treisman, A. (1985).** Preattentive processing in vision. *Computer Vision, Graphics, and Image Processing*, 31(2), 156–177.
- **Tufte, E. R. (1983 / 2001).** *The Visual Display of Quantitative Information* (2nd ed.). Graphics Press.
- **Yang, C., Luo, L., Vadillo, M. A., Yu, R., & Shanks, D. R. (2021).** Testing (Quizzing) Boosts Classroom Learning: A Systematic and Meta-Analytic Review. *Psychological Bulletin*, 147(4), 399–435. (*g* = 0.50)
