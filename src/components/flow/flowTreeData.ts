import type { CodeFile, CodeLine, DebugTrace } from '@shared/schema';
import type { CallTreeNode, SelectedStepEntry, VisibleTreeEntry } from './flowTypes';

export function buildCallStackTree(traces: DebugTrace[]): CallTreeNode[] {
  const roots: CallTreeNode[] = [];
  const rootMap = new Map<string, CallTreeNode>();

  for (const trace of traces) {
    trace.steps.forEach((step, stepIndex) => {
      // callStack[0] is the active leaf; callStack[length - 1] is the outermost caller
      const frames =
        step.callStack.length > 0
          ? [...step.callStack].reverse()
          : [
              {
                fn: step.title,
                fileId: step.fileId,
                fileName: step.fileId,
                line: step.startLine,
              },
            ];

      let currentList = roots;
      let currentMap = rootMap;
      let pathPrefix = '';

      frames.forEach((frame, depth) => {
        const nodeKey = `${pathPrefix}/${frame.fn}@${frame.fileId}`;
        let node = currentMap.get(nodeKey);
        if (!node) {
          node = {
            key: nodeKey,
            fn: frame.fn,
            fileId: frame.fileId,
            fileName: frame.fileName,
            line: frame.line,
            module: frame.module,
            steps: [],
            children: [],
          };
          currentMap.set(nodeKey, node);
          currentList.push(node);
        }
        if (depth === frames.length - 1) {
          node.steps.push({ trace, step, stepIndex });
        }
        pathPrefix = nodeKey;
        currentList = node.children;
        const childMap = new Map<string, CallTreeNode>();
        for (const c of node.children) childMap.set(c.key, c);
        currentMap = childMap;
      });
    });
  }

  return roots;
}

export function collectExpandableTreeKeys(nodes: CallTreeNode[], acc: string[] = []): string[] {
  for (const node of nodes) {
    if (node.children.length > 0) {
      acc.push(node.key);
      collectExpandableTreeKeys(node.children, acc);
    }
  }
  return acc;
}

export function flattenVisibleTreeEntries(
  nodes: CallTreeNode[],
  collapsedKeys: Set<string>
): VisibleTreeEntry[] {
  const entries: VisibleTreeEntry[] = [];
  const walk = (list: CallTreeNode[], parentKey: string | null) => {
    for (const node of list) {
      const hasChildren = node.children.length > 0;
      const isCollapsed = collapsedKeys.has(node.key);
      entries.push({ node, parentKey, hasChildren, isCollapsed });
      if (hasChildren && !isCollapsed) {
        walk(node.children, node.key);
      }
    }
  };
  walk(nodes, null);
  return entries;
}

export function getFirstDescendantStep(node: CallTreeNode): SelectedStepEntry | undefined {
  if (node.steps.length > 0) return node.steps[0];
  for (const child of node.children) {
    const found = getFirstDescendantStep(child);
    if (found) return found;
  }
  return undefined;
}

export function getFileSnippetLines(
  file: CodeFile | undefined,
  startLine: number,
  endLine: number,
  maxLines: number
): CodeLine[] {
  if (!file) return [];
  return file.lines
    .filter((l) => l.lineNumber >= startLine && l.lineNumber <= endLine)
    .slice(0, maxLines);
}
