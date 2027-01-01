import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { Command } from 'cmdk';
import {
  BookMarked,
  BookOpen,
  Bug,
  CheckCircle2,
  Clock,
  CornerDownLeft,
  Eye,
  FileCode2,
  Flag,
  Keyboard,
  MessageSquare,
  Moon,
  PenLine,
  Presentation,
  Redo2,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Undo2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { shortName } from '@shared/pathUtils';
import { anchorMatchesFile } from '@shared/reviewGuidance';
import { getRiskStatusMeta, sortRisksActionFirst } from '@shared/riskSemantics';
import type { AssumptionItem, ClarityDocument, CodeFile, VerificationCase } from '@shared/schema';
import { cn } from '@/lib/cn';
import type { ReadingDepth } from '@/lib/readingDepth';
import { useDocRecallSummary } from '@/lib/recallStore';
import { formatShortcut, NAV_TABS, type TabId } from '@/lib/workspaceShell';

export type CommandPaletteTab = TabId;

export interface CommandPaletteProps {
  open: boolean;
  doc: ClarityDocument;
  canUndo?: boolean;
  canRedo?: boolean;
  theme?: 'dark' | 'light';
  readingDepth?: ReadingDepth;
  isAuthorMode?: boolean;
  visibleTabIds?: readonly TabId[];
  onClose: () => void;
  onJumpToFile: (fileId: string, line?: number) => void;
  onJumpToTraceStep: (traceId: string, stepIndex: number) => void;
  onJumpToConcept: (conceptId: string) => void;
  onJumpToGlossaryTerm?: (termKey: string) => void;
  onJumpToQa: (qaId: string) => void;
  onOpenTab: (tab: CommandPaletteTab) => void;
  onOpenAuditSubtab?: (
    subtab: 'change-map' | 'assumptions' | 'decisions' | 'verification' | 'revisions'
  ) => void;
  onOpenPresentation: () => void;
  onOpenAi: () => void;
  onOpenImport?: () => void;
  onToggleTheme?: () => void;
  onToggleReadingDepth?: () => void;
  onToggleMode?: () => void;
  onOpenHelp?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

type ItemGroup =
  | 'files'
  | 'traces'
  | 'concepts'
  | 'assumptions'
  | 'decisions'
  | 'verification'
  | 'glossary'
  | 'qa'
  | 'actions';

interface PaletteItem {
  id: string;
  group: ItemGroup;
  title: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: 'accent' | 'positive' | 'signal' | 'danger' | 'neutral';
  shortcut?: string;
  featuredInEmpty?: boolean;
  keywords: string;
  icon: ReactNode;
  onSelect: () => void;
}

const GROUP_LABELS: Record<ItemGroup, string> = {
  files: 'Files',
  traces: 'Trace Steps',
  concepts: 'Concepts',
  assumptions: 'Assumptions & Risks',
  decisions: 'Design Decisions',
  verification: 'Verification Cases',
  glossary: 'Glossary Terms',
  qa: 'Q&A Threads',
  actions: 'Quick Actions',
};

const FILE_CATEGORY_LABELS: Record<NonNullable<CodeFile['category']>, string> = {
  core: 'Core Logic',
  wiring: 'Wiring',
  test: 'Tests',
  config: 'Config',
};

const FILE_STATUS_LABELS: Record<CodeFile['status'], string> = {
  added: 'Added',
  modified: 'Modified',
  deleted: 'Deleted',
  renamed: 'Renamed',
};

const RISK_SEVERITY_LABELS: Record<AssumptionItem['severity'], string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const VERIFICATION_KIND_LABELS: Record<VerificationCase['kind'], string> = {
  automated: 'Automated',
  manual: 'Manual',
  benchmark: 'Benchmark',
  visual: 'Visual',
};

const VERIFICATION_STATUS_LABELS: Record<VerificationCase['status'], string> = {
  pass: 'Passed',
  fail: 'Failed',
  pending: 'Pending',
};

const TAB_EXTRA_KEYWORDS: Record<TabId, string> = {
  overview: 'summary home change map stats',
  concepts: 'mental models diagrams architecture learn',
  flow: 'execution diagram callgraph call tree subsystem',
  diff: 'code diffs notes critical changes',
  debugger: 'trace step walkthrough watches call stack',
  audit: 'readiness risks assumptions decisions verification sign-off blast radius',
  qa: 'questions answers threads discussion comments',
};

const EMPTY_GROUP_ORDER: ItemGroup[] = ['actions', 'files', 'concepts'];

const SEARCH_GROUP_ORDER: ItemGroup[] = [
  'files',
  'traces',
  'concepts',
  'assumptions',
  'decisions',
  'verification',
  'glossary',
  'qa',
  'actions',
];

function parseFileLineQuery(raw: string): { textQuery: string; lineNumber?: number } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.*?):(\d+)$/);
  if (!match) {
    return { textQuery: trimmed };
  }
  const line = Number.parseInt(match[2], 10);
  if (!Number.isFinite(line) || line < 1) {
    return { textQuery: trimmed };
  }
  return {
    textQuery: match[1].trim(),
    lineNumber: line,
  };
}

function scoreMatch(query: string, title: string, keywords: string): number {
  const q = query.toLowerCase().trim();
  if (!q) return 1;

  const titleLower = title.toLowerCase();
  const haystack = `${titleLower} ${keywords.toLowerCase()}`;

  // Exact or prefix match on title
  if (titleLower === q) return 120;
  if (titleLower.startsWith(q)) return 100;

  // Substring match on title
  const titleIdx = titleLower.indexOf(q);
  if (titleIdx !== -1) return 85 - Math.min(titleIdx, 20);

  // Substring match on full searchable text
  const hayIdx = haystack.indexOf(q);
  if (hayIdx !== -1) return 65 - Math.min(Math.floor(hayIdx / 10), 15);

  // Multi-token AND match
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => haystack.includes(t))) {
    const titleHits = tokens.filter((t) => titleLower.includes(t)).length;
    return 50 + titleHits * 8;
  }

  // Subsequence fuzzy match on title
  let qi = 0;
  let consecutive = 0;
  let maxConsecutive = 0;
  for (let i = 0; i < titleLower.length && qi < q.length; i++) {
    if (titleLower[i] === q[qi]) {
      qi++;
      consecutive++;
      if (consecutive > maxConsecutive) maxConsecutive = consecutive;
    } else {
      consecutive = 0;
    }
  }
  if (qi === q.length) {
    return 25 + maxConsecutive * 3;
  }

  return 0;
}

function badgeStyle(tone: PaletteItem['badgeTone']): {
  backgroundColor: string;
  borderColor: string;
  color: string;
} {
  switch (tone) {
    case 'accent':
      return {
        backgroundColor: 'var(--cc-accent-soft)',
        borderColor: 'var(--cc-accent-border)',
        color: 'var(--cc-accent)',
      };
    case 'positive':
      return {
        backgroundColor: 'var(--cc-positive-soft)',
        borderColor: 'var(--cc-positive-border)',
        color: 'var(--cc-positive)',
      };
    case 'signal':
      return {
        backgroundColor: 'var(--cc-signal-soft)',
        borderColor: 'var(--cc-signal-border)',
        color: 'var(--cc-signal)',
      };
    case 'danger':
      return {
        backgroundColor: 'var(--cc-danger-soft)',
        borderColor: 'var(--cc-danger-border)',
        color: 'var(--cc-danger)',
      };
    default:
      return {
        backgroundColor: 'var(--cc-bg-surface)',
        borderColor: 'var(--cc-border-default)',
        color: 'var(--cc-text-muted)',
      };
  }
}

export function CommandPalette({
  open,
  doc,
  canUndo = false,
  canRedo = false,
  theme = 'dark',
  readingDepth = 'guided',
  isAuthorMode = false,
  visibleTabIds,
  onClose,
  onJumpToFile,
  onJumpToTraceStep,
  onJumpToConcept,
  onJumpToGlossaryTerm,
  onJumpToQa,
  onOpenTab,
  onOpenAuditSubtab,
  onOpenPresentation,
  onOpenAi,
  onOpenImport,
  onToggleTheme,
  onToggleReadingDepth,
  onToggleMode,
  onOpenHelp,
  onUndo,
  onRedo,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recallSummary = useDocRecallSummary(doc);

  useEffect(() => {
    if (open) {
      setQuery('');
    }
  }, [open]);

  const { textQuery, lineNumber } = useMemo(() => parseFileLineQuery(query), [query]);
  const visibleTabSet = useMemo<Set<TabId> | null>(
    () => (visibleTabIds ? new Set(visibleTabIds) : null),
    [visibleTabIds]
  );

  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];
    const isTabVisible = (tabId: TabId): boolean => !visibleTabSet || visibleTabSet.has(tabId);

    // 1. Files (supports Filename.cpp:42 or file:42 syntax)
    if (isTabVisible('diff')) {
      for (const file of doc.files) {
        const fileShortName = shortName(file.path) || file.path;
        const lineHint = lineNumber ? `:${lineNumber}` : '';
        const categoryLabel = file.category
          ? (FILE_CATEGORY_LABELS[file.category] ?? file.category)
          : undefined;
        const statusLabel = FILE_STATUS_LABELS[file.status] ?? file.status;
        items.push({
          id: `file:${file.id}`,
          group: 'files',
          title: `${fileShortName}${lineHint}`,
          subtitle: lineNumber
            ? `Open line ${lineNumber} in Diff Browser (${file.path})`
            : `Open in Diff Browser · ${file.path} · +${file.additions} / -${file.deletions}`,
          badge: lineNumber ? `Line ${lineNumber}` : (categoryLabel ?? statusLabel),
          badgeTone: lineNumber
            ? 'accent'
            : file.status === 'added'
              ? 'positive'
              : file.status === 'deleted'
                ? 'danger'
                : 'neutral',
          keywords: `${file.path} ${fileShortName} ${file.language} ${file.category ?? ''} ${categoryLabel ?? ''} ${file.status} ${statusLabel} ${file.summary ?? ''}`,
          icon: <FileCode2 className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-accent)' }} />,
          onSelect: () => {
            onJumpToFile(file.id, lineNumber);
            onClose();
          },
        });
      }
    }

    // 2. Trace Steps
    if (isTabVisible('debugger') || isTabVisible('flow')) {
      for (const trace of doc.traces) {
        trace.steps.forEach((step, stepIndex) => {
          items.push({
            id: `trace:${trace.id}:${step.id}`,
            group: 'traces',
            title: step.title,
            subtitle: `${trace.title} · Step ${stepIndex + 1} · ${step.narrative}`,
            badge: step.phase,
            badgeTone: 'accent',
            keywords: `${step.title} ${step.phase} ${step.narrative} ${trace.title} step ${stepIndex + 1}`,
            icon: <Bug className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-positive)' }} />,
            onSelect: () => {
              onJumpToTraceStep(trace.id, stepIndex);
              onClose();
            },
          });
        });
      }
    }

    // 3. Concepts
    if (isTabVisible('concepts')) {
      for (const concept of doc.concepts) {
        items.push({
          id: `concept:${concept.id}`,
          group: 'concepts',
          title: concept.title,
          subtitle: concept.tldr,
          badge: concept.category,
          badgeTone: 'neutral',
          keywords: `${concept.title} ${concept.category} ${concept.tldr} ${concept.difficulty}`,
          icon: <BookOpen className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-accent)' }} />,
          onSelect: () => {
            onJumpToConcept(concept.id);
            onClose();
          },
        });
      }
    }

    // 4. Assumptions & Risks (action-first sorted; disposition-aware icons & badges)
    if (isTabVisible('audit')) {
      for (const assumption of sortRisksActionFirst(doc.assumptions ?? [])) {
        const meta = getRiskStatusMeta(assumption.status);
        const severityLabel = RISK_SEVERITY_LABELS[assumption.severity] ?? assumption.severity;
        const anchorLabel = assumption.anchor?.label ?? assumption.anchor?.filePath ?? '';
        const riskIcon =
          meta.tone === 'danger' ? (
            <Flag className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-danger)' }} />
          ) : meta.tone === 'signal' ? (
            <Clock className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-signal)' }} />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-positive)' }} />
          );
        items.push({
          id: `assumption:${assumption.id}`,
          group: 'assumptions',
          title: assumption.statement,
          subtitle: anchorLabel ? `${anchorLabel} · ${assumption.ifViolated}` : assumption.ifViolated,
          badge: `${meta.shortLabel} · ${severityLabel}`,
          badgeTone: meta.tone,
          keywords: `${assumption.statement} ${assumption.category} ${assumption.severity} ${severityLabel} ${assumption.status} ${meta.shortLabel} ${meta.label} ${anchorLabel} ${assumption.anchor?.filePath ?? ''} assumption risk`,
          icon: riskIcon,
          onSelect: () => {
            const anchor = assumption.anchor;
            const matchedFile = anchor
              ? doc.files.find((f) => anchorMatchesFile(anchor, f))
              : undefined;
            if (matchedFile && isTabVisible('diff')) {
              onJumpToFile(matchedFile.id, anchor?.startLine);
            } else if (onOpenAuditSubtab) {
              onOpenAuditSubtab('assumptions');
            } else {
              onOpenTab('audit');
            }
            onClose();
          },
        });
      }

      // 5. Design Decisions
      for (const decision of doc.decisions ?? []) {
        const altNames = decision.alternatives.map((a) => a.name).join(' ');
        items.push({
          id: `decision:${decision.id}`,
          group: 'decisions',
          title: decision.title,
          subtitle: decision.chosenApproach || decision.context,
          badge:
            decision.alternatives.length > 0
              ? `${decision.alternatives.length} alt${decision.alternatives.length === 1 ? '' : 's'}`
              : undefined,
          badgeTone: 'accent',
          keywords: `${decision.title} ${decision.context} ${decision.chosenApproach} ${decision.rationale} ${altNames} decision tradeoff architecture`,
          icon: <Scale className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-accent)' }} />,
          onSelect: () => {
            if (onOpenAuditSubtab) {
              onOpenAuditSubtab('decisions');
            } else {
              onOpenTab('audit');
            }
            onClose();
          },
        });
      }

      // 6. Verification Cases
      for (const vCase of doc.verification?.cases ?? []) {
        const kindLabel = VERIFICATION_KIND_LABELS[vCase.kind] ?? vCase.kind;
        const statusLabel = VERIFICATION_STATUS_LABELS[vCase.status] ?? vCase.status;
        items.push({
          id: `verification:${vCase.id}`,
          group: 'verification',
          title: vCase.name,
          subtitle: vCase.result || vCase.commandOrSetup,
          badge: `${kindLabel} · ${statusLabel}`,
          badgeTone:
            vCase.status === 'pass' ? 'positive' : vCase.status === 'fail' ? 'danger' : 'signal',
          keywords: `${vCase.name} ${vCase.kind} ${kindLabel} ${vCase.status} ${statusLabel} ${vCase.result} ${vCase.commandOrSetup ?? ''} verification test check`,
          icon: (
            <ShieldCheck
              className="w-4 h-4 shrink-0"
              style={{
                color:
                  vCase.status === 'pass'
                    ? 'var(--cc-positive)'
                    : vCase.status === 'fail'
                      ? 'var(--cc-danger)'
                      : 'var(--cc-signal)',
              }}
            />
          ),
          onSelect: () => {
            if (onOpenAuditSubtab) {
              onOpenAuditSubtab('verification');
            } else {
              onOpenTab('audit');
            }
            onClose();
          },
        });
      }
    }

    // 7. Glossary Terms
    if (isTabVisible('overview')) {
      for (const term of doc.glossary ?? []) {
        const termKey = term.id ?? term.term;
        items.push({
          id: `glossary:${termKey}`,
          group: 'glossary',
          title: term.term,
          subtitle: term.definition,
          badge: term.category || undefined,
          badgeTone: 'neutral',
          keywords: `${term.term} ${(term.aliases ?? []).join(' ')} ${term.definition} ${term.category ?? ''} glossary term definition`,
          icon: <BookMarked className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-accent)' }} />,
          onSelect: () => {
            if (onJumpToGlossaryTerm) {
              onJumpToGlossaryTerm(termKey);
            } else {
              onOpenTab('overview');
            }
            onClose();
          },
        });
      }
    }

    // 8. Q&A Threads
    if (isTabVisible('qa')) {
      for (const qa of doc.qa) {
        items.push({
          id: `qa:${qa.id}`,
          group: 'qa',
          title: qa.question,
          subtitle: qa.tags.length > 0 ? `#${qa.tags.join('  #')}` : `Asked by ${qa.askedBy}`,
          badge: qa.status === 'answered' ? 'Answered' : 'Open',
          badgeTone: qa.status === 'answered' ? 'positive' : 'signal',
          keywords: `${qa.question} ${qa.tags.join(' ')} ${qa.askedBy} ${qa.status} ${qa.anchor?.label ?? ''} qa thread question`,
          icon: <MessageSquare className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-signal)' }} />,
          onSelect: () => {
            onJumpToQa(qa.id);
            onClose();
          },
        });
      }
    }

    // 9. Quick Actions (top 4–5 featured in empty view; all searchable on any query)
    items.push({
      id: 'action:ai',
      group: 'actions',
      title: 'Ask AI',
      subtitle: isAuthorMode
        ? 'Open the AI Agent drawer to explain code or generate traces and concepts'
        : 'Open the AI Agent drawer to ask questions about this changelist',
      shortcut: formatShortcut('⌘J'),
      featuredInEmpty: true,
      keywords: 'ask ai agent assistant drawer generate explain prompt',
      icon: <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-accent)' }} />,
      onSelect: () => {
        onOpenAi();
        onClose();
      },
    });

    if (onOpenImport) {
      items.push({
        id: 'action:import',
        group: 'actions',
        title: 'Load / Import Changes',
        subtitle: 'Import a Git diff, GitHub PR, Perforce CL, or .clarity.json / .diff / .patch file',
        featuredInEmpty: true,
        keywords: 'load cl import changes diff patch git github pr perforce p4 changelist file json',
        icon: <Upload className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-text-secondary)' }} />,
        onSelect: () => {
          onOpenImport();
          onClose();
        },
      });
    }

    items.push({
      id: 'action:presentation',
      group: 'actions',
      title: 'Presentation Mode',
      subtitle: 'Launch full-screen slide walkthrough of this review brief',
      shortcut: 'P',
      featuredInEmpty: true,
      keywords: 'present presentation mode slides deck fullscreen walkthrough',
      icon: <Presentation className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-accent)' }} />,
      onSelect: () => {
        onOpenPresentation();
        onClose();
      },
    });

    if (onToggleTheme) {
      items.push({
        id: 'action:theme',
        group: 'actions',
        title: theme === 'light' ? 'Switch to Dark Theme' : 'Switch to Light Theme',
        subtitle: 'Toggle between dark obsidian and light studio themes',
        featuredInEmpty: true,
        keywords: 'theme dark light mode toggle appearance color',
        icon:
          theme === 'light' ? (
            <Moon className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-accent)' }} />
          ) : (
            <Sun className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-signal)' }} />
          ),
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      });
    }

    if (onOpenHelp) {
      items.push({
        id: 'action:help',
        group: 'actions',
        title: 'Keyboard Shortcuts & Quick Guide',
        subtitle: 'View keyboard shortcuts and a quick guide to workspace views',
        shortcut: '?',
        featuredInEmpty: true,
        keywords: 'help shortcuts keyboard keys quick guide views cheatsheet ?',
        icon: <Keyboard className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-accent)' }} />,
        onSelect: () => {
          onOpenHelp();
          onClose();
        },
      });
    }

    const visibleNeedsReviewItems = recallSummary.items.filter((item) => {
      if (item.selfGrade !== 'review') return false;
      if (item.kind === 'concept') return isTabVisible('concepts');
      if (item.kind === 'trace-step') return isTabVisible('debugger') || isTabVisible('flow');
      if (item.kind === 'qa') return isTabVisible('qa');
      return true;
    });
    const visibleNeedsReviewCount = visibleTabSet
      ? visibleNeedsReviewItems.length
      : recallSummary.needsReview;
    if (visibleNeedsReviewCount > 0) {
      const firstNeedsReview = visibleNeedsReviewItems[0] ?? null;
      items.push({
        id: 'action:needs-review-recall',
        group: 'actions',
        title: 'Jump to Needs Review recall checks',
        subtitle: firstNeedsReview
          ? `${visibleNeedsReviewCount} check${visibleNeedsReviewCount === 1 ? '' : 's'} needing review · Next: ${firstNeedsReview.label}`
          : `${visibleNeedsReviewCount} recall check${visibleNeedsReviewCount === 1 ? '' : 's'} flagged for review`,
        badge: `${visibleNeedsReviewCount} to review`,
        badgeTone: 'signal',
        featuredInEmpty: true,
        keywords: 'recall needs review re-check self check quiz practice revisit',
        icon: <RotateCcw className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-signal)' }} />,
        onSelect: () => {
          if (firstNeedsReview) {
            if (firstNeedsReview.kind === 'concept') {
              onJumpToConcept(firstNeedsReview.targetId);
            } else if (
              firstNeedsReview.kind === 'trace-step' &&
              firstNeedsReview.traceId !== undefined &&
              firstNeedsReview.stepIndex !== undefined
            ) {
              onJumpToTraceStep(firstNeedsReview.traceId, firstNeedsReview.stepIndex);
            } else if (firstNeedsReview.kind === 'qa') {
              onJumpToQa(firstNeedsReview.targetId);
            } else {
              onOpenTab(isTabVisible('concepts') ? 'concepts' : 'overview');
            }
          } else {
            onOpenTab(isTabVisible('concepts') ? 'concepts' : 'overview');
          }
          onClose();
        },
      });
    }

    if (onToggleReadingDepth) {
      const isSkim = readingDepth === 'skim';
      items.push({
        id: 'action:reading-depth',
        group: 'actions',
        title: isSkim ? 'Switch to Guided Reading' : 'Switch to Expert Skim',
        subtitle: isSkim
          ? 'Full mental models, analogies & inline glossary underlines'
          : 'Compact layout, collapsed guides & faster code scanning',
        keywords: 'reading depth expert skim guided mode concise brief learning prose',
        icon: isSkim ? (
          <BookOpen className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-accent)' }} />
        ) : (
          <Zap className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-signal)' }} />
        ),
        onSelect: () => {
          onToggleReadingDepth();
          onClose();
        },
      });
    }

    if (onToggleMode) {
      items.push({
        id: 'action:mode',
        group: 'actions',
        title: isAuthorMode ? 'Switch to Reviewer View' : 'Switch to Author Mode',
        subtitle: isAuthorMode
          ? 'Focus on reading, auditing, and signing off without edit controls'
          : 'Unlock authoring controls to edit concepts, traces, and notes',
        keywords: 'author reviewer view mode edit readonly workspace role',
        icon: isAuthorMode ? (
          <Eye className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-accent)' }} />
        ) : (
          <PenLine className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-positive)' }} />
        ),
        onSelect: () => {
          onToggleMode();
          onClose();
        },
      });
    }

    if (onUndo && canUndo) {
      items.push({
        id: 'action:undo',
        group: 'actions',
        title: 'Undo Last Change',
        subtitle: 'Revert the most recent edit to this review brief',
        shortcut: formatShortcut('⌘Z'),
        featuredInEmpty: true,
        keywords: 'undo revert history back',
        icon: <Undo2 className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-text-secondary)' }} />,
        onSelect: () => {
          onUndo();
          onClose();
        },
      });
    }

    if (onRedo && canRedo) {
      items.push({
        id: 'action:redo',
        group: 'actions',
        title: 'Redo Change',
        subtitle: 'Re-apply the previously undone edit',
        shortcut: formatShortcut('⇧⌘Z'),
        keywords: 'redo forward history',
        icon: <Redo2 className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-text-secondary)' }} />,
        onSelect: () => {
          onRedo();
          onClose();
        },
      });
    }

    for (const tab of NAV_TABS) {
      if (!isTabVisible(tab.id)) continue;
      const TabIcon = tab.icon;
      items.push({
        id: `tab:${tab.id}`,
        group: 'actions',
        title: `Go to ${tab.fullLabel}`,
        subtitle: tab.description,
        keywords: `tab view ${tab.id} ${tab.label} ${tab.fullLabel} ${tab.description} ${TAB_EXTRA_KEYWORDS[tab.id]}`,
        icon: <TabIcon className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-text-secondary)' }} />,
        onSelect: () => {
          onOpenTab(tab.id);
          onClose();
        },
      });
    }

    return items;
  }, [
    doc,
    recallSummary,
    lineNumber,
    visibleTabSet,
    canUndo,
    canRedo,
    theme,
    readingDepth,
    isAuthorMode,
    onClose,
    onJumpToFile,
    onJumpToTraceStep,
    onJumpToConcept,
    onJumpToGlossaryTerm,
    onJumpToQa,
    onOpenTab,
    onOpenAuditSubtab,
    onOpenPresentation,
    onOpenAi,
    onOpenImport,
    onToggleTheme,
    onToggleReadingDepth,
    onToggleMode,
    onOpenHelp,
    onUndo,
    onRedo,
  ]);

  const groupedResults = useMemo(() => {
    const hasQuery = query.trim().length > 0;
    const isLineSearch = lineNumber !== undefined;

    const scored: Array<{ item: PaletteItem; score: number }> = [];

    for (const item of allItems) {
      // When user explicitly types `file:42` or `:42`, restrict to files
      if (isLineSearch && item.group !== 'files') {
        continue;
      }

      if (!textQuery) {
        scored.push({ item, score: 1 });
        continue;
      }

      const s = scoreMatch(textQuery, item.title, item.keywords);
      if (s > 0) {
        scored.push({ item, score: s });
      }
    }

    const groupOrder = hasQuery || isLineSearch ? SEARCH_GROUP_ORDER : EMPTY_GROUP_ORDER;
    const emptyLimits: Partial<Record<ItemGroup, number>> = {
      actions: 7,
      files: 4,
      concepts: 3,
    };

    const groups: Array<{ group: ItemGroup; label: string; items: PaletteItem[] }> = [];
    for (const g of groupOrder) {
      const groupItems = scored
        .filter((entry) => {
          if (entry.item.group !== g) return false;
          if (!hasQuery && !isLineSearch && g === 'actions') {
            return Boolean(entry.item.featuredInEmpty);
          }
          return true;
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, hasQuery || isLineSearch ? 12 : (emptyLimits[g] ?? 0))
        .map((entry) => entry.item);

      if (groupItems.length > 0) {
        groups.push({
          group: g,
          label: GROUP_LABELS[g],
          items: groupItems,
        });
      }
    }

    return groups;
  }, [allItems, query, textQuery, lineNumber]);

  const totalVisibleResults = useMemo(
    () => groupedResults.reduce((sum, section) => sum + section.items.length, 0),
    [groupedResults]
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop
          className="cc-animate-fade fixed inset-0 z-50 backdrop-blur-sm"
          style={{ backgroundColor: 'var(--cc-scrim)' }}
        />
        <Dialog.Popup
          initialFocus={inputRef}
          data-command-palette="true"
          className={cn(
            'cc-animate-modal fixed inset-x-0 mx-auto top-[max(1rem,6dvh)] sm:top-[10dvh] z-50',
            'w-[calc(100%-1.5rem)] max-w-2xl max-h-[80dvh] overflow-hidden rounded-xl shadow-2xl flex flex-col outline-none'
          )}
          style={{
            backgroundColor: 'var(--cc-bg-elevated)',
            border: '1px solid var(--cc-border-default)',
            color: 'var(--cc-text-primary)',
          }}
        >
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Command
            label="Command palette"
            shouldFilter={false}
            loop
            className="flex flex-col min-h-0 flex-1 overflow-hidden"
          >
            {/* Search Input Row */}
            <div
              className="flex items-center gap-2.5 px-3.5 py-3 shrink-0 rounded-t-xl focus-within:ring-2 focus-within:ring-[var(--cc-accent)] focus-within:ring-inset transition-shadow"
              style={{ borderBottom: '1px solid var(--cc-border-default)' }}
            >
              <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-text-muted)' }} />
              <Command.Input
                ref={inputRef}
                value={query}
                onValueChange={setQuery}
                onKeyDown={(e) => {
                  if (
                    query.trim() === '' &&
                    e.key === '?' &&
                    !e.metaKey &&
                    !e.ctrlKey &&
                    !e.altKey &&
                    onOpenHelp
                  ) {
                    e.preventDefault();
                    onClose();
                    onOpenHelp();
                  }
                }}
                placeholder="Search files (file:42), concepts, risks, Q&A, or commands…"
                className="flex-1 bg-transparent text-sm outline-none focus-visible:outline-none placeholder:opacity-70"
                style={{
                  color: 'var(--cc-text-primary)',
                  border: 'none',
                }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="min-w-6 min-h-6 inline-flex items-center justify-center p-1 rounded-md transition-colors hover:opacity-100 opacity-75"
                  style={{ color: 'var(--cc-text-muted)' }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <kbd className="cc-kbd cc-desktop-kbd">Esc</kbd>
            </div>

            {/* Results List */}
            <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
              {query.trim()
                ? totalVisibleResults === 0
                  ? 'No matching results.'
                  : `${totalVisibleResults} ${totalVisibleResults === 1 ? 'result' : 'results'} available.`
                : `${totalVisibleResults} suggested ${totalVisibleResults === 1 ? 'item' : 'items'}.`}
            </div>
            <Command.List
              label="Command palette results"
              className="flex-1 overflow-y-auto cc-scroll-thin cc-overscroll-contain py-2"
            >
              <Command.Empty className="px-4 py-10 text-center">
                <p className="text-sm font-medium" style={{ color: 'var(--cc-text-secondary)' }}>
                  No matching files, steps, concepts, or actions
                </p>
                <p className="mt-1 text-xs" style={{ color: 'var(--cc-text-muted)' }}>
                  Try a file name, <span className="cc-inline-code">Filename.cpp:42</span>, a concept, or a tab name.
                </p>
              </Command.Empty>

              {groupedResults.map((section) => (
                <Command.Group
                  key={section.group}
                  heading={section.label}
                  className={cn(
                    'mb-2 last:mb-0',
                    '[&_[cmdk-group-heading]]:px-3.5 [&_[cmdk-group-heading]]:py-1.5',
                    '[&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-mono',
                    '[&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider',
                    '[&_[cmdk-group-heading]]:text-[var(--cc-text-muted)]',
                    '[&_[cmdk-group-items]]:px-1.5'
                  )}
                >
                  {section.items.map((item) => {
                    const pill = item.badge ? badgeStyle(item.badgeTone) : null;

                    return (
                      <Command.Item
                        key={item.id}
                        value={item.id}
                        onSelect={() => item.onSelect()}
                        className={cn(
                          'group w-full text-left flex items-center gap-3 px-2.5 py-2 rounded-lg border border-transparent transition-colors cursor-pointer select-none',
                          'data-[selected=true]:bg-[var(--cc-bg-hover)] data-[selected=true]:border-[var(--cc-accent-border)]'
                        )}
                      >
                        <span
                          className="flex items-center justify-center w-6 h-6 rounded-md shrink-0"
                          style={{ backgroundColor: 'var(--cc-bg-surface)' }}
                        >
                          {item.icon}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className="block text-sm font-medium truncate"
                            style={{ color: 'var(--cc-text-primary)' }}
                          >
                            {item.title}
                          </span>
                          {item.subtitle && (
                            <span
                              className="block text-xs truncate mt-0.5"
                              style={{ color: 'var(--cc-text-muted)' }}
                            >
                              {item.subtitle}
                            </span>
                          )}
                        </span>
                        {item.badge && pill && (
                          <span
                            className="shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded border"
                            style={pill}
                          >
                            {item.badge}
                          </span>
                        )}
                        {item.shortcut && <kbd className="cc-kbd cc-desktop-kbd shrink-0">{item.shortcut}</kbd>}
                        <CornerDownLeft
                          className="hidden group-data-[selected=true]:block w-3.5 h-3.5 shrink-0 cc-desktop-kbd"
                          style={{ color: 'var(--cc-accent)' }}
                        />
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              ))}
            </Command.List>

            {/* Footer Hints */}
            <div
              className="px-3.5 py-2 flex items-center justify-between gap-3 text-[11px] shrink-0"
              style={{
                backgroundColor: 'var(--cc-bg-surface)',
                borderTop: '1px solid var(--cc-border-subtle)',
                color: 'var(--cc-text-muted)',
              }}
            >
              <div className="flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <kbd className="cc-kbd">↑</kbd>
                  <kbd className="cc-kbd">↓</kbd>
                  <span>Navigate</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="cc-kbd">↵</kbd>
                  <span>Open</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="cc-kbd">?</kbd>
                  <span>Shortcuts</span>
                </span>
              </div>
              <span className="hidden sm:inline font-mono">
                Tip: <span style={{ color: 'var(--cc-text-secondary)' }}>file.cpp:42</span> jumps to line
              </span>
            </div>
          </Command>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
