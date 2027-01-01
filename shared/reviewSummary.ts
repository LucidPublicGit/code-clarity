/**
 * Pure, Node/CLI-safe review summary formatter and JSON summary builder.
 * Zero browser/DOM/React/localStorage imports so it compiles cleanly in both
 * browser builds and `tsconfig.node.json` CLI/server targets.
 */

import { countRecheckAnchors } from './revisionDiff';
import {
  getRiskStatusMeta,
  isOpenCriticalRisk,
  sortRisksActionFirst,
  summarizeRiskDispositions,
} from './riskSemantics';
import type { AssumptionItem, ClarityDocument, CodeAnchor, QAItem } from './schema';

export type ReviewExportFormat = 'swarm' | 'github' | 'slack';
export type CliSummaryFormat = 'pr' | 'github' | 'swarm' | 'slack' | 'json';
export type ReviewVerdict = 'approve' | 'comment' | 'needs-changes';

export interface SummaryRecallSnapshot {
  total: number;
  gotIt: number;
  needsReview: number;
  unanswered?: number;
}

export interface FormatReviewSummaryParams {
  doc: ClarityDocument;
  format: ReviewExportFormat | 'pr';
  checkedFileIds: Set<string>;
  checkedConceptIds: Set<string>;
  needsFollowUpFileIds?: string[] | Set<string>;
  reviewerNotes: string;
  verdict: ReviewVerdict;
  recallSummary?: SummaryRecallSnapshot;
}

export interface ReviewSummaryJson {
  schemaVersion: '1.0';
  kind: 'review-summary';
  documentId: string;
  title: string;
  verdict: ReviewVerdict;
  vcs: {
    type: ClarityDocument['vcs']['type'];
    changelistId: string;
    branchOrStream?: string;
  };
  stats: {
    filesChanged: number;
    additions: number;
    deletions: number;
  };
  coverage: {
    filesChecked: number;
    filesTotal: number;
    conceptsChecked: number;
    conceptsTotal: number;
  };
  filesNeedsFollowUp: number;
  needsFollowUpFileIds: string[];
  recall: {
    total: number;
    gotIt: number;
    needsReview: number;
    unanswered: number;
  };
  risks: {
    flagged: number;
    unverified: number;
    handled: number;
    total: number;
  };
  qa: {
    open: number;
    answered: number;
    total: number;
  };
  verification: {
    passed: number;
    failed: number;
    pending: number;
    total: number;
  };
  reviewerNotes: string;
  formattedMarkdown: string;
}

const VERDICT_META: Record<
  ReviewVerdict,
  { label: string; swarmTag: string; githubBadge: string; slackTag: string }
> = {
  approve: {
    label: 'Approved',
    swarmTag: '[APPROVED]',
    githubBadge: '✅ Approved',
    slackTag: ':white_check_mark: *Approved*',
  },
  comment: {
    label: 'Commented (Questions / Follow-ups)',
    swarmTag: '[COMMENT]',
    githubBadge: '💬 Commented',
    slackTag: ':speech_balloon: *Commented*',
  },
  'needs-changes': {
    label: 'Needs Changes',
    swarmTag: '[NEEDS CHANGES]',
    githubBadge: '🛑 Changes Requested',
    slackTag: ':octagonal_sign: *Needs Changes*',
  },
};

export function normalizeSummaryFormat(
  format: ReviewExportFormat | 'pr'
): ReviewExportFormat {
  return format === 'pr' ? 'github' : format;
}

function baseName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

function formatAnchor(anchor?: CodeAnchor): string {
  if (!anchor) return '';
  if (anchor.label) return anchor.label;
  if (anchor.filePath) {
    const file = baseName(anchor.filePath);
    if (anchor.startLine && anchor.endLine && anchor.endLine !== anchor.startLine) {
      return `${file}:${anchor.startLine}-${anchor.endLine}`;
    }
    if (anchor.startLine) return `${file}:${anchor.startLine}`;
    return file;
  }
  return '';
}

function getOpenRelevantAssumptions(doc: ClarityDocument): AssumptionItem[] {
  return sortRisksActionFirst((doc.assumptions ?? []).filter(isOpenCriticalRisk));
}

function getOpenOrLocalQA(doc: ClarityDocument): QAItem[] {
  return doc.qa.filter((q) => q.status === 'unanswered' || q.role === 'local');
}

function countUnresolvedRechecks(doc: ClarityDocument): number {
  let count = countRecheckAnchors(doc);
  for (const concept of doc.concepts ?? []) {
    if (concept.needsRecheck) count++;
  }
  for (const trace of doc.traces ?? []) {
    for (const step of trace.steps ?? []) {
      if (step.needsRecheck) count++;
    }
  }
  return count;
}

function normalizeIdSet(ids?: string[] | ReadonlySet<string>): Set<string> {
  if (!ids) return new Set();
  const out = new Set<string>();
  for (const id of ids) {
    if (typeof id === 'string' && id.trim().length > 0) {
      out.add(id.trim());
    }
  }
  return out;
}

function isFailedVerificationStatus(status: string): boolean {
  return status === 'fail' || status === 'failed';
}

function formatOpenRiskBreakdown(todoCount: number, highCheckCount: number): string {
  const openParts: string[] = [];
  if (todoCount > 0) openParts.push(`${todoCount} TODO`);
  if (highCheckCount > 0) openParts.push(`${highCheckCount} to check`);
  return openParts.length > 0 ? ` (${openParts.join(', ')})` : '';
}

function formatMinorChecksNote(minorCheckCount: number): string {
  if (minorCheckCount <= 0) return '';
  return ` · ${minorCheckCount} minor ${minorCheckCount === 1 ? 'check' : 'checks'}`;
}

export function formatReviewSummary(params: FormatReviewSummaryParams): string {
  const { doc, checkedFileIds, checkedConceptIds, reviewerNotes, verdict } = params;
  const format = normalizeSummaryFormat(params.format);
  const meta = VERDICT_META[verdict];
  const checkedFiles = doc.files.filter((f) => checkedFileIds.has(f.id));
  const followUpSet = normalizeIdSet(params.needsFollowUpFileIds);
  const followUpFiles = doc.files.filter((f) => followUpSet.has(f.id));
  const checkedConcepts = doc.concepts.filter((c) => checkedConceptIds.has(c.id));
  const riskSummary = summarizeRiskDispositions(doc.assumptions);
  const openRisks = getOpenRelevantAssumptions(doc);
  const openCriticalCount = riskSummary.openCriticalCount;
  const highCheckCount = Math.max(0, openCriticalCount - riskSummary.todoCount);
  const minorCheckCount = Math.max(0, riskSummary.pendingCount - openCriticalCount);
  const openBreakdown = formatOpenRiskBreakdown(riskSummary.todoCount, highCheckCount);
  const minorChecksNote = formatMinorChecksNote(minorCheckCount);
  const openQa = getOpenOrLocalQA(doc);
  const trimmedNotes = reviewerNotes.trim();
  const verificationCases = doc.verification?.cases ?? [];
  const passedCount = verificationCases.filter((c) => c.status === 'pass').length;
  const failedCount = verificationCases.filter((c) => isFailedVerificationStatus(c.status)).length;
  const pendingVerCount = verificationCases.filter((c) => c.status === 'pending').length;
  const recallSummary: SummaryRecallSnapshot = params.recallSummary ?? {
    total: 0,
    gotIt: 0,
    needsReview: 0,
    unanswered: 0,
  };
  const latestRevision =
    doc.revisions && doc.revisions.length > 0
      ? doc.revisions[doc.revisions.length - 1]
      : null;
  const unresolvedRechecks = countUnresolvedRechecks(doc);

  if (format === 'slack') {
    const lines: string[] = [];
    lines.push(`${meta.slackTag} — \`${doc.vcs.changelistId}\` *${doc.title}*`);
    lines.push(
      `_${doc.vcs.branchOrStream ? `${doc.vcs.branchOrStream} · ` : ''}+${doc.vcs.stats.additions}/-${doc.vcs.stats.deletions} across ${doc.files.length} file(s)_`
    );
    lines.push('');

    lines.push(
      `*Verified Coverage:* ${checkedFiles.length}/${doc.files.length} files · ${checkedConcepts.length}/${doc.concepts.length} concepts`
    );
    if (checkedFiles.length > 0) {
      lines.push(
        `• Files: ${checkedFiles.map((f) => `\`${baseName(f.path)}\` (+${f.additions}/-${f.deletions})`).join(', ')}`
      );
    }
    if (checkedConcepts.length > 0) {
      lines.push(`• Concepts: ${checkedConcepts.map((c) => c.title).join('; ')}`);
    }
    if (recallSummary.total > 0) {
      lines.push(
        `• Active recall: ${recallSummary.gotIt}/${recallSummary.total} mastered${recallSummary.needsReview > 0 ? ` (${recallSummary.needsReview} needs review)` : ''}`
      );
    }
    if (latestRevision || unresolvedRechecks > 0) {
      const revParts: string[] = [];
      if (latestRevision) revParts.push(latestRevision.roundLabel);
      if (unresolvedRechecks > 0) revParts.push(`${unresolvedRechecks} needs re-check`);
      lines.push(`• Revision: ${revParts.join(' · ')}`);
    }
    if (verificationCases.length > 0) {
      lines.push(
        `• Verification: ${passedCount} pass, ${failedCount} fail, ${pendingVerCount} pending`
      );
    }
    if (riskSummary.total > 0) {
      lines.push(
        `• Risks: ${openCriticalCount} open${openBreakdown}${minorChecksNote} · ${riskSummary.handledCount} handled in diff`
      );
    }

    if (followUpFiles.length > 0) {
      lines.push('');
      lines.push(`*Files Needing Follow-Up (${followUpFiles.length}):*`);
      for (const file of followUpFiles) {
        lines.push(`• \`${baseName(file.path)}\` (\`${file.path}\`)`);
      }
    }

    if (openRisks.length > 0) {
      lines.push('');
      lines.push('*Flagged / Unverified Risks:*');
      for (const item of openRisks) {
        const riskMeta = getRiskStatusMeta(item.status);
        const loc = formatAnchor(item.anchor);
        const mitigation = item.guardOrMitigation
          ? ` (${riskMeta.mitigationHeading}: ${item.guardOrMitigation})`
          : '';
        lines.push(
          `• [${item.severity.toUpperCase()} · ${item.status}] ${item.statement}${loc ? ` (\`${loc}\`)` : ''} — _${riskMeta.shortLabel}_${mitigation}`
        );
      }
    }

    if (openQa.length > 0) {
      lines.push('');
      lines.push('*Open / Local Q&A:*');
      for (const qa of openQa) {
        const loc = formatAnchor(qa.anchor);
        const tag = qa.status === 'unanswered' ? 'OPEN' : 'LOCAL';
        lines.push(`• [${tag}] ${qa.question}${loc ? ` (\`${loc}\`)` : ''}`);
      }
    }

    if (trimmedNotes) {
      lines.push('');
      lines.push('*Reviewer Notes:*');
      lines.push(trimmedNotes);
    }

    return lines.join('\n');
  }

  if (format === 'swarm') {
    const lines: string[] = [];
    lines.push(
      `${meta.swarmTag} Code Clarity Review — ${doc.vcs.changelistId}: ${doc.title}`
    );
    if (doc.vcs.branchOrStream) {
      lines.push(
        `Stream: ${doc.vcs.branchOrStream} | Diff: +${doc.vcs.stats.additions}/-${doc.vcs.stats.deletions} (${doc.files.length} files)`
      );
    }
    if (latestRevision || unresolvedRechecks > 0) {
      const revParts: string[] = [];
      if (latestRevision) revParts.push(latestRevision.roundLabel);
      if (unresolvedRechecks > 0) revParts.push(`${unresolvedRechecks} needs re-check`);
      lines.push(`Revision: ${revParts.join(' | ')}`);
    }
    lines.push('');

    lines.push(`Files Reviewed (${checkedFiles.length}/${doc.files.length}):`);
    for (const file of doc.files) {
      const mark = checkedFileIds.has(file.id) ? '[x]' : '[ ]';
      lines.push(`- ${mark} ${baseName(file.path)} (+${file.additions}/-${file.deletions})`);
    }

    if (followUpFiles.length > 0) {
      lines.push('');
      lines.push(`Files Needing Follow-Up (${followUpFiles.length}):`);
      for (const file of followUpFiles) {
        lines.push(`- [!] ${baseName(file.path)} (${file.path})`);
      }
    }

    if (doc.concepts.length > 0) {
      lines.push('');
      lines.push(`Concepts Verified (${checkedConcepts.length}/${doc.concepts.length}):`);
      for (const concept of doc.concepts) {
        const mark = checkedConceptIds.has(concept.id) ? '[x]' : '[ ]';
        lines.push(`- ${mark} ${concept.title}`);
      }
    }

    if (recallSummary.total > 0) {
      lines.push('');
      lines.push(
        `Active recall: ${recallSummary.gotIt}/${recallSummary.total} mastered${recallSummary.needsReview > 0 ? `, ${recallSummary.needsReview} needs review` : ''}`
      );
    }

    if (riskSummary.total > 0) {
      lines.push('');
      if (riskSummary.handledCount > 0) {
        if (openCriticalCount > 0 || minorCheckCount > 0) {
          lines.push(
            `Risks: ${openCriticalCount} open${openBreakdown}${minorChecksNote} · Risks Handled in Diff: ${riskSummary.handledCount}/${riskSummary.total} verified`
          );
        } else {
          lines.push(
            `Risks Handled in Diff: ${riskSummary.handledCount}/${riskSummary.total} verified`
          );
        }
      } else {
        lines.push(
          `Risks: ${openCriticalCount} open${openBreakdown}${minorChecksNote} · 0/${riskSummary.total} handled in diff`
        );
      }
    }

    if (openRisks.length > 0) {
      lines.push('');
      lines.push('High-Severity / Flagged Assumptions:');
      for (const item of openRisks) {
        const riskMeta = getRiskStatusMeta(item.status);
        const loc = formatAnchor(item.anchor);
        lines.push(
          `- [${item.severity.toUpperCase()} / ${item.status.toUpperCase()}] ${item.statement}${loc ? ` @ ${loc}` : ''} (${riskMeta.shortLabel})`
        );
        if (item.guardOrMitigation) {
          if (item.status === 'unverified') {
            lines.push(`  ${riskMeta.mitigationHeading} — Note: ${item.guardOrMitigation}`);
          } else {
            lines.push(`  ${riskMeta.mitigationHeading}: ${item.guardOrMitigation}`);
          }
        }
      }
    }

    if (openQa.length > 0) {
      lines.push('');
      lines.push('Open / Local Q&A Items:');
      for (const qa of openQa) {
        const loc = formatAnchor(qa.anchor);
        const tag = qa.status === 'unanswered' ? 'UNANSWERED' : 'LOCAL NOTE';
        lines.push(`- [${tag}]${loc ? ` (${loc})` : ''} ${qa.question}`);
      }
    }

    if (verificationCases.length > 0) {
      lines.push('');
      lines.push(
        `Verification Status: ${passedCount} passed, ${failedCount} failed, ${pendingVerCount} pending`
      );
    }

    if (trimmedNotes) {
      lines.push('');
      lines.push('Reviewer Notes:');
      lines.push(trimmedNotes);
    }

    return lines.join('\n');
  }

  // Default: 'github' PR Markdown
  const lines: string[] = [];
  lines.push(`### ${meta.githubBadge} — \`${doc.vcs.changelistId}\`: ${doc.title}`);
  lines.push('');
  lines.push(
    `**Verdict:** ${meta.label} · **Scope:** ${doc.files.length} file(s) (\`+${doc.vcs.stats.additions}\` / \`-${doc.vcs.stats.deletions}\`)${doc.vcs.branchOrStream ? ` · \`${doc.vcs.branchOrStream}\`` : ''}`
  );
  if (latestRevision || unresolvedRechecks > 0) {
    const revParts: string[] = [];
    if (latestRevision) revParts.push(`\`${latestRevision.roundLabel}\``);
    if (unresolvedRechecks > 0) revParts.push(`${unresolvedRechecks} needs re-check`);
    lines.push(`**Revision:** ${revParts.join(' · ')}`);
  }
  lines.push('');

  lines.push(
    `#### Review Checklist (${checkedFiles.length}/${doc.files.length} files, ${checkedConcepts.length}/${doc.concepts.length} concepts)`
  );
  for (const file of doc.files) {
    const mark = checkedFileIds.has(file.id) ? 'x' : ' ';
    lines.push(
      `- [${mark}] \`${baseName(file.path)}\` (\`+${file.additions}\` / \`-${file.deletions}\`)`
    );
  }
  for (const concept of doc.concepts) {
    const mark = checkedConceptIds.has(concept.id) ? 'x' : ' ';
    lines.push(`- [${mark}] Concept: **${concept.title}**`);
  }

  if (followUpFiles.length > 0) {
    lines.push('');
    lines.push(`#### 🔁 Files Needing Follow-Up (${followUpFiles.length})`);
    for (const file of followUpFiles) {
      lines.push(`- \`${baseName(file.path)}\` (\`${file.path}\`)`);
    }
  }

  if (recallSummary.total > 0) {
    lines.push('');
    lines.push(
      `**Active recall:** ${recallSummary.gotIt}/${recallSummary.total} mastered${recallSummary.needsReview > 0 ? ` · ${recallSummary.needsReview} needs review` : ''}`
    );
  }

  if (riskSummary.total > 0) {
    lines.push('');
    if (riskSummary.handledCount > 0) {
      if (openCriticalCount > 0 || minorCheckCount > 0) {
        lines.push(
          `**Risk Status:** ${openCriticalCount} open${openBreakdown}${minorChecksNote} · **Handled Risks in Diff:** ${riskSummary.handledCount}/${riskSummary.total} verified`
        );
      } else {
        lines.push(
          `**Handled Risks in Diff:** ${riskSummary.handledCount}/${riskSummary.total} verified`
        );
      }
    } else {
      lines.push(
        `**Risk Status:** ${openCriticalCount} open${openBreakdown}${minorChecksNote} · 0/${riskSummary.total} handled in diff`
      );
    }
  }

  if (openRisks.length > 0) {
    lines.push('');
    lines.push('#### ⚠️ Flagged / Unverified Assumptions');
    for (const item of openRisks) {
      const riskMeta = getRiskStatusMeta(item.status);
      const loc = formatAnchor(item.anchor);
      lines.push(
        `- **[${item.severity.toUpperCase()} · ${item.status}]** ${item.statement}${loc ? ` (\`${loc}\`)` : ''} — *${riskMeta.shortLabel}*`
      );
      if (item.guardOrMitigation) {
        lines.push(`  - *${riskMeta.mitigationHeading}:* ${item.guardOrMitigation}`);
      }
      if (item.ifViolated) {
        lines.push(`  - *If violated:* ${item.ifViolated}`);
      }
    }
  }

  if (openQa.length > 0) {
    lines.push('');
    lines.push('#### 💬 Open / Local Q&A');
    for (const qa of openQa) {
      const loc = formatAnchor(qa.anchor);
      const statusLabel = qa.status === 'unanswered' ? 'Open' : 'Local';
      lines.push(`- **${statusLabel}**${loc ? ` (\`${loc}\`)` : ''}: ${qa.question}`);
    }
  }

  if (verificationCases.length > 0) {
    lines.push('');
    lines.push(
      `**Verification Evidence:** ${passedCount} passed · ${failedCount} failed · ${pendingVerCount} pending`
    );
  }

  if (trimmedNotes) {
    lines.push('');
    lines.push('#### Reviewer Notes');
    lines.push(trimmedNotes);
  }

  return lines.join('\n');
}

export function buildReviewSummaryJson(
  params: Omit<FormatReviewSummaryParams, 'format'> & {
    format?: ReviewExportFormat | 'pr';
  }
): ReviewSummaryJson {
  const { doc, checkedFileIds, checkedConceptIds, reviewerNotes, verdict } = params;
  const checkedFiles = doc.files.filter((f) => checkedFileIds.has(f.id));
  const followUpSet = normalizeIdSet(params.needsFollowUpFileIds);
  const needsFollowUpFileIds = Array.from(followUpSet);
  const checkedConcepts = doc.concepts.filter((c) => checkedConceptIds.has(c.id));
  const riskSummary = summarizeRiskDispositions(doc.assumptions);
  const openQa = doc.qa.filter((q) => q.status === 'unanswered').length;
  const answeredQa = doc.qa.filter((q) => q.status === 'answered').length;
  const verificationCases = doc.verification?.cases ?? [];
  const passedCount = verificationCases.filter((c) => c.status === 'pass').length;
  const failedCount = verificationCases.filter((c) => isFailedVerificationStatus(c.status)).length;
  const pendingVerCount = verificationCases.filter((c) => c.status === 'pending').length;

  const recallInput = params.recallSummary ?? {
    total: 0,
    gotIt: 0,
    needsReview: 0,
    unanswered: 0,
  };
  const recallUnanswered =
    recallInput.unanswered ??
    Math.max(0, recallInput.total - recallInput.gotIt - recallInput.needsReview);

  const formattedMarkdown = formatReviewSummary({
    ...params,
    format: normalizeSummaryFormat(params.format ?? 'github'),
  });

  return {
    schemaVersion: '1.0',
    kind: 'review-summary',
    documentId: doc.id,
    title: doc.title,
    verdict,
    vcs: {
      type: doc.vcs.type,
      changelistId: doc.vcs.changelistId,
      ...(doc.vcs.branchOrStream ? { branchOrStream: doc.vcs.branchOrStream } : {}),
    },
    stats: {
      filesChanged: doc.files.length,
      additions: doc.vcs.stats.additions,
      deletions: doc.vcs.stats.deletions,
    },
    coverage: {
      filesChecked: checkedFiles.length,
      filesTotal: doc.files.length,
      conceptsChecked: checkedConcepts.length,
      conceptsTotal: doc.concepts.length,
    },
    filesNeedsFollowUp: needsFollowUpFileIds.length,
    needsFollowUpFileIds,
    recall: {
      total: recallInput.total,
      gotIt: recallInput.gotIt,
      needsReview: recallInput.needsReview,
      unanswered: recallUnanswered,
    },
    risks: {
      flagged: riskSummary.todoCount,
      unverified: riskSummary.needsCheckCount,
      handled: riskSummary.handledCount,
      total: riskSummary.total,
    },
    qa: {
      open: openQa,
      answered: answeredQa,
      total: doc.qa.length,
    },
    verification: {
      passed: passedCount,
      failed: failedCount,
      pending: pendingVerCount,
      total: verificationCases.length,
    },
    reviewerNotes: reviewerNotes.trim(),
    formattedMarkdown,
  };
}

// ---------------------------------------------------------------------------
// Merge-Readiness Gate Engine
// ---------------------------------------------------------------------------

export interface MergeReadinessOptions {
  checkedFileIds?: string[] | ReadonlySet<string>;
  needsFollowUpFileIds?: string[] | ReadonlySet<string>;
  verdict?: ReviewVerdict;
  maxOpenCritical?: number;
  requireAllReviewed?: boolean;
  failOnFailedVerification?: boolean;
}

export type MergeReadinessBlockerKind =
  | 'open-critical-risks'
  | 'needs-followup-files'
  | 'unreviewed-files'
  | 'verdict-needs-changes'
  | 'failed-verification';

export interface MergeReadinessBlocker {
  kind: MergeReadinessBlockerKind;
  message: string;
  items?: string[];
}

export interface MergeReadinessMetrics {
  filesReviewed: number;
  filesNeedsFollowUp: number;
  filesTotal: number;
  openCriticalRisks: number;
  failedVerifications: number;
  openQuestions: number;
  verdict: ReviewVerdict;
}

export interface MergeReadinessResult {
  ready: boolean;
  blockers: MergeReadinessBlocker[];
  metrics: MergeReadinessMetrics;
}

/**
 * Deterministically evaluates merge-readiness for a ClarityDocument given
 * optional reviewer triage state and gate thresholds.
 */
export function evaluateMergeReadiness(
  doc: ClarityDocument,
  options: MergeReadinessOptions = {}
): MergeReadinessResult {
  const checkedSet = normalizeIdSet(options.checkedFileIds);
  const followUpSet = normalizeIdSet(options.needsFollowUpFileIds);
  const verdict: ReviewVerdict = options.verdict ?? 'comment';
  const maxOpenCritical =
    typeof options.maxOpenCritical === 'number' &&
    Number.isFinite(options.maxOpenCritical) &&
    options.maxOpenCritical >= 0
      ? Math.floor(options.maxOpenCritical)
      : 0;
  const requireAllReviewed = options.requireAllReviewed === true;
  const failOnFailedVerification = options.failOnFailedVerification !== false;

  const blockers: MergeReadinessBlocker[] = [];

  // 1. Open critical risks: flagged TODOs (any severity) or high-severity unverified risks
  const openCritical = (doc.assumptions ?? []).filter(isOpenCriticalRisk);
  if (openCritical.length > maxOpenCritical) {
    blockers.push({
      kind: 'open-critical-risks',
      message: `${openCritical.length} open critical risk(s) exceed threshold (${maxOpenCritical}).`,
      items: openCritical.map((a) => `${a.id}: ${a.statement}`),
    });
  }

  // 2. Unresolved files flagged as Needs Follow-Up
  const fileById = new Map(doc.files.map((f) => [f.id, f]));
  const followUpItems: string[] = [];
  for (const id of followUpSet) {
    const file = fileById.get(id);
    followUpItems.push(file ? `${file.path} (${file.id})` : id);
  }
  if (followUpItems.length > 0) {
    blockers.push({
      kind: 'needs-followup-files',
      message: `${followUpItems.length} file(s) are flagged as Needs Follow-Up.`,
      items: followUpItems,
    });
  }

  // 3. Require all changed files reviewed
  const reviewedFiles = doc.files.filter((f) => checkedSet.has(f.id));
  if (requireAllReviewed) {
    const unreviewedFiles = doc.files.filter((f) => !checkedSet.has(f.id));
    if (unreviewedFiles.length > 0) {
      blockers.push({
        kind: 'unreviewed-files',
        message: `${unreviewedFiles.length} changed file(s) have not been reviewed.`,
        items: unreviewedFiles.map((f) => f.path),
      });
    }
  }

  // 4. Review verdict check
  if (verdict === 'needs-changes') {
    blockers.push({
      kind: 'verdict-needs-changes',
      message: 'Review verdict is "needs-changes".',
    });
  }

  // 5. Failed verification cases
  const failedVerificationCases = (doc.verification?.cases ?? []).filter((c) =>
    isFailedVerificationStatus(c.status)
  );
  if (failOnFailedVerification && failedVerificationCases.length > 0) {
    blockers.push({
      kind: 'failed-verification',
      message: `${failedVerificationCases.length} verification case(s) failed.`,
      items: failedVerificationCases.map((c) => `${c.id}: ${c.name}`),
    });
  }

  const openQuestions = doc.qa.filter((q) => q.status === 'unanswered').length;

  return {
    ready: blockers.length === 0,
    blockers,
    metrics: {
      filesReviewed: reviewedFiles.length,
      filesNeedsFollowUp: followUpSet.size,
      filesTotal: doc.files.length,
      openCriticalRisks: openCritical.length,
      failedVerifications: failedVerificationCases.length,
      openQuestions,
      verdict,
    },
  };
}
