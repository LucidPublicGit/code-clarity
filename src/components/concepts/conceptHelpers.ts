import { useRef } from 'react';
import type { LearningBlock } from '@shared/schema';
import { MERMAID_HEADER_RE } from '@shared/validate';
import { createUniqueId } from '@shared/idUtils';

export const DIFFICULTY_DOT: Record<string, string> = {
  foundational: 'bg-[var(--cc-positive)]',
  intermediate: 'bg-[var(--cc-accent)]',
  'deep-dive': 'bg-[var(--cc-signal)]',
};

export const BAR_TONES = ['sky', 'emerald', 'amber', 'rose', 'violet'] as const;
export type BarTone = (typeof BAR_TONES)[number];

export function roundClean(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const rounded = Number(value.toPrecision(12));
  return Object.is(rounded, -0) ? 0 : rounded;
}

export const MERMAID_TEMPLATES: Array<{ label: string; chart: string }> = [
  {
    label: 'Sequence',
    chart: [
      'sequenceDiagram',
      '  participant Client',
      '  participant Server',
      '  Client->>Server: Request / RPC',
      '  Server-->>Client: Validated Response',
    ].join('\n'),
  },
  {
    label: 'Flowchart',
    chart: [
      'flowchart LR',
      '  A[Input] --> B{Guard Check}',
      '  B -->|Valid| C[Commit State]',
      '  B -->|Invalid| D[Reject / Fallback]',
    ].join('\n'),
  },
  {
    label: 'State',
    chart: [
      'stateDiagram-v2',
      '  [*] --> Idle',
      '  Idle --> Active: Trigger',
      '  Active --> Cooldown: Complete',
      '  Cooldown --> Idle: Timer Elapsed',
    ].join('\n'),
  },
  {
    label: 'Packet/Block',
    chart: [
      'block-beta',
      '  columns 4',
      '  Header["Header (1b)"] Payload["Payload (32b)"] Flags["Flags (8b)"] Checksum["CRC (16b)"]',
    ].join('\n'),
  },
];

export function checkMermaidHeader(chart: string): { valid: boolean; keyword: string | null } {
  const lines = chart.split(/\r?\n/);
  let inFrontmatter = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (i === 0 && trimmed === '---') {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter) {
      if (trimmed === '---') {
        inFrontmatter = false;
      }
      continue;
    }
    if (trimmed.startsWith('%%')) continue;
    const match = trimmed.match(MERMAID_HEADER_RE);
    return match ? { valid: true, keyword: match[1] } : { valid: false, keyword: null };
  }
  return { valid: false, keyword: null };
}

export function createDefaultLearningBlock(
  kind: LearningBlock['type'],
  defaultLanguage = 'ts'
): LearningBlock {
  switch (kind) {
    case 'mental-model':
      return {
        type: 'mental-model',
        title: 'New Mental Model',
        analogy: 'Relate this mechanism to an everyday physical system.',
        explanation: 'Explain how the analogy maps to the code in this change.',
        keyInsight: 'State the single invariant reviewers must remember.',
      };
    case 'mermaid':
      return {
        type: 'mermaid',
        title: 'Flow Diagram',
        caption: 'Edit Mermaid source below.',
        chart: 'flowchart LR\n  A[Input] --> B[Guard Check]\n  B --> C[State Update]',
      };
    case 'code-example':
      return {
        type: 'code-example',
        title: 'Annotated Snippet',
        language: defaultLanguage || 'ts',
        caption: '',
        code: '// Key pattern or invariant\n',
      };
    case 'interactive-flow':
      return {
        type: 'interactive-flow',
        title: 'Interactive Flow',
        caption: 'Step through how control and state move across lanes.',
        lanes: ['Client', 'Server'],
        stages: [
          {
            id: createUniqueId('stage'),
            label: 'Initial Request',
            laneIndex: 0,
            summary: 'Describe what happens in the starting lane.',
            stateBadge: 'pending',
            highlight: 'normal',
          },
          {
            id: createUniqueId('stage'),
            label: 'Authoritative Update',
            laneIndex: 1,
            summary: 'Describe how the target lane validates and commits state.',
            stateBadge: 'committed',
            highlight: 'success',
          },
        ],
      };
    case 'bar-chart':
      return {
        type: 'bar-chart',
        title: 'Metric Comparison',
        subtitle: 'Before vs. after impact',
        unit: 'ms',
        items: [
          { label: 'Before', value: 120, detail: 'Baseline measurement', tone: 'rose' },
          { label: 'After', value: 45, detail: 'Optimized path', tone: 'emerald' },
        ],
      };
    case 'comparison':
      return {
        type: 'comparison',
        title: 'Approach Comparison',
        leftLabel: 'Before',
        rightLabel: 'After',
        rows: [
          {
            aspect: 'Behavior',
            left: 'Previous behavior or constraint',
            right: 'Updated behavior in this change',
          },
        ],
      };
    case 'image':
      return {
        type: 'image',
        title: 'Visual Proof',
        src: '',
        alt: 'Describe what this diagram or screenshot demonstrates',
        caption: '',
      };
    case 'callout':
    default:
      return {
        type: 'callout',
        variant: 'check',
        title: 'Active-Recall Check',
        body: 'What edge case breaks if this guard is removed?',
        answer: 'Explain the exact failure mode here.',
      };
  }
}

export interface StableKeyManager {
  getStableKeys: (listId: string, count: number, prefix: string) => string[];
  swapStableKeys: (listId: string, a: number, b: number) => void;
  removeStableKey: (listId: string, index: number) => void;
  appendStableKey: (listId: string, prefix: string) => void;
  deleteKeyList: (listId: string) => void;
}

/**
 * Stable client-side React keys for editable blocks & nested lists (never leaked into persisted JSON).
 */
export function useStableKeyManager(): StableKeyManager {
  const keySeqRef = useRef(0);
  const stableKeysRef = useRef<Map<string, string[]>>(new Map());

  const nextClientKey = (prefix: string) => {
    keySeqRef.current += 1;
    return `${prefix}-${keySeqRef.current}`;
  };

  const getStableKeys = (listId: string, count: number, prefix: string): string[] => {
    let keys = stableKeysRef.current.get(listId);
    if (!keys) {
      keys = [];
      stableKeysRef.current.set(listId, keys);
    }
    while (keys.length < count) {
      keys.push(nextClientKey(prefix));
    }
    if (keys.length > count) {
      keys.length = count;
    }
    return keys;
  };

  const swapStableKeys = (listId: string, a: number, b: number) => {
    const keys = stableKeysRef.current.get(listId);
    if (!keys || a < 0 || b < 0 || a >= keys.length || b >= keys.length) return;
    [keys[a], keys[b]] = [keys[b], keys[a]];
  };

  const removeStableKey = (listId: string, index: number) => {
    const keys = stableKeysRef.current.get(listId);
    if (!keys || index < 0 || index >= keys.length) return;
    keys.splice(index, 1);
  };

  const appendStableKey = (listId: string, prefix: string) => {
    const keys = stableKeysRef.current.get(listId);
    if (!keys) return;
    keys.push(nextClientKey(prefix));
  };

  const deleteKeyList = (listId: string) => {
    stableKeysRef.current.delete(listId);
  };

  return {
    getStableKeys,
    swapStableKeys,
    removeStableKey,
    appendStableKey,
    deleteKeyList,
  };
}
