import { describe, expect, it } from 'vitest';
import type { CodeFile, CodeLine, DebugTrace, TraceStep } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import {
  buildFileStepLandmarks,
  computeStepFlowEntries,
  countStepsByFile,
  findInspectedCallerFrame,
  formatMethodCall,
  normalizeFunctionKey,
  parseStackSymbol,
} from '@/components/debugger/executionFlow';
import { computeViewportPrefixOffsets } from '@/components/debugger/codeViewportHelpers';
import { buildSplitRows } from '@/components/debugger/types';

function makeFile(id: string, path: string): CodeFile {
  return {
    id,
    path,
    language: 'typescript',
    status: 'modified',
    additions: 1,
    deletions: 0,
    lines: [{ lineNumber: 1, text: 'export const x = 1;', change: 'added' }],
  };
}

function makeStep(overrides: Partial<TraceStep> & { id: string }): TraceStep {
  return {
    title: 'Step title',
    phase: 'Phase',
    fileId: 'file-a',
    startLine: 10,
    endLine: 12,
    narrative: 'Narrative',
    whyThisMatters: 'Why it matters',
    callStack: [],
    watches: [],
    ...overrides,
  };
}

describe('debugger/executionFlow', () => {
  describe('normalizeFunctionKey & parseStackSymbol', () => {
    it('normalizes whitespace and trailing parens while preserving case and C++ operator()', () => {
      expect(normalizeFunctionKey('  main()  ')).toBe('main');
      expect(normalizeFunctionKey('Service.handleRequest ()')).toBe('Service.handleRequest');
      expect(normalizeFunctionKey('UParryGameplayAbility::ActivateAbility')).toBe(
        'UParryGameplayAbility::ActivateAbility'
      );
      expect(normalizeFunctionKey('ns::Foo::~Foo()')).toBe('ns::Foo::~Foo');
      expect(normalizeFunctionKey('Foo::operator()')).toBe('Foo::operator()');
      expect(normalizeFunctionKey('Foo::operator()()')).toBe('Foo::operator()');
      expect(normalizeFunctionKey('   ')).toBe('');
      expect(normalizeFunctionKey('()')).toBe('');
    });

    it('parses C++ scoped methods, nested namespaces, destructors, and operator overloads', () => {
      expect(parseStackSymbol('UParryRewindComponent::EvaluateLagCompensatedParry')).toEqual({
        owner: 'UParryRewindComponent',
        method: 'EvaluateLagCompensatedParry',
        full: 'UParryRewindComponent::EvaluateLagCompensatedParry',
      });

      expect(parseStackSymbol('ns::Foo::~Foo')).toEqual({
        owner: 'ns::Foo',
        method: '~Foo',
        full: 'ns::Foo::~Foo',
      });

      expect(parseStackSymbol('ns::Foo::~Foo()')).toEqual({
        owner: 'ns::Foo',
        method: '~Foo',
        full: 'ns::Foo::~Foo',
      });

      expect(parseStackSymbol('Foo::operator==')).toEqual({
        owner: 'Foo',
        method: 'operator==',
        full: 'Foo::operator==',
      });

      expect(parseStackSymbol('Foo::operator()()')).toEqual({
        owner: 'Foo',
        method: 'operator()',
        full: 'Foo::operator()',
      });

      expect(parseStackSymbol('Foo::operator->')).toEqual({
        owner: 'Foo',
        method: 'operator->',
        full: 'Foo::operator->',
      });

      expect(parseStackSymbol('Foo::operator/')).toEqual({
        owner: 'Foo',
        method: 'operator/',
        full: 'Foo::operator/',
      });
    });

    it('parses JS/TS/Java/Python dotted methods, arrows, module slashes, and plain functions', () => {
      expect(parseStackSymbol('Service.handleRequest')).toEqual({
        owner: 'Service',
        method: 'handleRequest',
        full: 'Service.handleRequest',
      });

      expect(parseStackSymbol('pkg.sub.Class.method()')).toEqual({
        owner: 'pkg.sub.Class',
        method: 'method',
        full: 'pkg.sub.Class.method',
      });

      expect(parseStackSymbol('obj.fn')).toEqual({
        owner: 'obj',
        method: 'fn',
        full: 'obj.fn',
      });

      expect(parseStackSymbol('ptr->dispatch()')).toEqual({
        owner: 'ptr',
        method: 'dispatch',
        full: 'ptr->dispatch',
      });

      expect(parseStackSymbol('auth/verifyToken')).toEqual({
        owner: 'auth',
        method: 'verifyToken',
        full: 'auth/verifyToken',
      });

      expect(parseStackSymbol('pkg/sub.Handle')).toEqual({
        owner: 'pkg/sub',
        method: 'Handle',
        full: 'pkg/sub.Handle',
      });

      expect(parseStackSymbol('main()')).toEqual({
        owner: null,
        method: 'main',
        full: 'main',
      });

      expect(parseStackSymbol('  helperFn  ')).toEqual({
        owner: null,
        method: 'helperFn',
        full: 'helperFn',
      });
    });

    it('avoids splitting prose titles on slash/arrow and handles empty/whitespace gracefully', () => {
      expect(parseStackSymbol('Validate / Apply')).toEqual({
        owner: null,
        method: 'Validate / Apply',
        full: 'Validate / Apply',
      });

      expect(parseStackSymbol('Client -> Server')).toEqual({
        owner: null,
        method: 'Client -> Server',
        full: 'Client -> Server',
      });

      expect(parseStackSymbol('')).toEqual({
        owner: null,
        method: 'anonymous',
        full: 'anonymous',
      });

      expect(parseStackSymbol('   \t\n  ')).toEqual({
        owner: null,
        method: 'anonymous',
        full: 'anonymous',
      });

      expect(parseStackSymbol('()')).toEqual({
        owner: null,
        method: 'anonymous',
        full: 'anonymous',
      });
    });

    it('formats method calls without appending duplicate parentheses to already-parenthesized signatures', () => {
      expect(formatMethodCall('foo')).toBe('foo()');
      expect(formatMethodCall('operator()')).toBe('operator()');
      expect(formatMethodCall('Bar(int)')).toBe('Bar(int)');
      expect(formatMethodCall('fn(a, b)')).toBe('fn(a, b)');
      expect(formatMethodCall('~ParryAbility')).toBe('~ParryAbility()');
    });
  });

  describe('computeStepFlowEntries on SAMPLE_UNREAL_CL.traces[0]', () => {
    const happyTrace = SAMPLE_UNREAL_CL.traces[0];
    const entries = computeStepFlowEntries(happyTrace, SAMPLE_UNREAL_CL.files);

    it('derives all 8 steps with exact transition kinds, labels, and details', () => {
      expect(entries).toHaveLength(8);
      expect(entries.map((entry) => entry.transition.kind)).toEqual([
        'start',
        'switch',
        'same-fn',
        'call-in',
        'return',
        'switch',
        'return',
        'switch',
      ]);

      expect(entries[0].transition).toEqual({
        kind: 'start',
        label: 'Entry',
        detail: 'Starts in CanActivateAbility()',
        fromStepIndex: null,
        fromMethod: null,
        toMethod: 'CanActivateAbility',
        fileChanged: false,
        boundaryShift: null,
      });

      expect(entries[1].transition).toMatchObject({
        kind: 'switch',
        label: 'Switches to',
        detail: 'CanActivateAbility() → ActivateAbility()',
        fromStepIndex: 0,
        fromMethod: 'CanActivateAbility',
        toMethod: 'ActivateAbility',
        fileChanged: false,
      });

      expect(entries[2].transition).toMatchObject({
        kind: 'same-fn',
        label: 'Continues',
        detail: 'Continues in ActivateAbility()',
        fromStepIndex: 1,
        fromMethod: 'ActivateAbility',
        toMethod: 'ActivateAbility',
      });

      expect(entries[3].transition).toMatchObject({
        kind: 'call-in',
        label: 'Calls into',
        detail: 'ActivateAbility() calls into RecordParryWindow()',
        fromStepIndex: 2,
        fromMethod: 'ActivateAbility',
        toMethod: 'RecordParryWindow',
      });

      expect(entries[4].transition).toMatchObject({
        kind: 'return',
        label: 'Returns to',
        detail: 'Returns from RecordParryWindow() to ActivateAbility()',
        fromStepIndex: 3,
        fromMethod: 'RecordParryWindow',
        toMethod: 'ActivateAbility',
      });

      expect(entries[6].transition).toMatchObject({
        kind: 'return',
        label: 'Returns to',
        detail: 'Returns from FindActiveAtTime() to EvaluateLagCompensatedParry()',
        fromStepIndex: 5,
        fromMethod: 'FindActiveAtTime',
        toMethod: 'EvaluateLagCompensatedParry',
      });
    });

    it('detects Vanguard <-> Vanguard (Server) boundary shifts accurately', () => {
      expect(entries.map((entry) => entry.transition.boundaryShift)).toEqual([
        null,
        null,
        null,
        { from: 'Vanguard', to: 'Vanguard (Server)' },
        { from: 'Vanguard (Server)', to: 'Vanguard' },
        { from: 'Vanguard', to: 'Vanguard (Server)' },
        null,
        { from: 'Vanguard (Server)', to: 'Vanguard' },
      ]);
    });

    it('orders call stacks top-down (Entry -> Active) and tracks isNewFrame and relatedStepIndices', () => {
      // Step 0: reversed from schema [CanActivateAbility, TryActivateAbility]
      expect(entries[0].framesTopDown.map((n) => n.symbol.method)).toEqual([
        'TryActivateAbility',
        'CanActivateAbility',
      ]);
      expect(entries[0].framesTopDown.map((n) => n.role)).toEqual(['Entry', 'Active']);
      expect(entries[0].framesTopDown.map((n) => n.depthFromRoot)).toEqual([0, 1]);
      expect(entries[0].framesTopDown.map((n) => n.originalIndex)).toEqual([1, 0]);
      expect(entries[0].framesTopDown.every((n) => !n.isNewFrame)).toBe(true);
      expect(entries[0].depth).toBe(1);
      expect(entries[0].fileLabel).toBe('ParryGameplayAbility.cpp');
      expect(entries[0].fileExists).toBe(true);

      // Step 3: ActivateAbility (existing from step 2) -> RecordParryWindow (new)
      expect(entries[3].framesTopDown.map((n) => n.symbol.method)).toEqual([
        'ActivateAbility',
        'RecordParryWindow',
      ]);
      expect(entries[3].framesTopDown.map((n) => n.isNewFrame)).toEqual([false, true]);
      expect(entries[3].framesTopDown[0].relatedStepIndices).toEqual([1, 2, 3, 4]);
      expect(entries[3].framesTopDown[1].relatedStepIndices).toEqual([3]);

      // Step 6: ResolveIncomingMeleeHit (new) -> EvaluateLagCompensatedParry (carried from step 5 caller)
      expect(entries[6].framesTopDown.map((n) => n.symbol.method)).toEqual([
        'ResolveIncomingMeleeHit',
        'EvaluateLagCompensatedParry',
      ]);
      expect(entries[6].framesTopDown.map((n) => n.isNewFrame)).toEqual([true, false]);
      expect(entries[6].framesTopDown[1].relatedStepIndices).toEqual([5, 6]);
    });
  });

  describe('computeStepFlowEntries edge cases', () => {
    it('returns [] for null or empty traces', () => {
      const files = [makeFile('file-a', 'src/a.ts')];
      expect(computeStepFlowEntries(null, files)).toEqual([]);

      const emptyTrace: DebugTrace = {
        id: 'empty',
        title: 'Empty',
        badge: '0 steps',
        description: 'None',
        steps: [],
      };
      expect(computeStepFlowEntries(emptyTrace, files)).toEqual([]);
    });

    it('synthesizes a fallback Active frame when callStack is empty', () => {
      const files = [makeFile('file-a', 'src/services/orderService.ts')];
      const trace: DebugTrace = {
        id: 'fallback-trace',
        title: 'Fallback',
        badge: '1 step',
        description: 'No stack',
        steps: [
          makeStep({
            id: 's1',
            title: 'OrderService.submit',
            fileId: 'file-a',
            startLine: 25,
            endLine: 30,
            callStack: [],
          }),
        ],
      };

      const entries = computeStepFlowEntries(trace, files);
      expect(entries).toHaveLength(1);
      expect(entries[0].depth).toBe(0);
      expect(entries[0].entryFrame).toBeNull();
      expect(entries[0].fileLabel).toBe('orderService.ts');
      expect(entries[0].fileExists).toBe(true);
      expect(entries[0].framesTopDown).toHaveLength(1);

      const fallback = entries[0].framesTopDown[0];
      expect(fallback.frame).toEqual({
        fn: 'OrderService.submit',
        fileId: 'file-a',
        fileName: 'orderService.ts',
        line: 25,
      });
      expect(fallback.symbol).toEqual({
        owner: 'OrderService',
        method: 'submit',
        full: 'OrderService.submit',
      });
      expect(fallback.isActiveLeaf).toBe(true);
      expect(fallback.isEntryFrame).toBe(false);
      expect(fallback.role).toBe('Active');
      expect(fallback.isExternal).toBe(false);
      expect(fallback.isNewFrame).toBe(false);
      expect(fallback.relatedStepIndices).toEqual([0]);
    });

    it('handles external frames, multi-file transitions, and deep 4-frame stacks', () => {
      const files = [
        makeFile('file-router', 'src/http/router.ts'),
        makeFile('file-service', 'src/domain/authService.ts'),
      ];
      const trace: DebugTrace = {
        id: 'deep-trace',
        title: 'Deep Stack',
        badge: '3 steps',
        description: '4-frame stack across files and external runtime',
        steps: [
          makeStep({
            id: 's1',
            fileId: 'file-router',
            startLine: 12,
            callStack: [
              {
                fn: 'Router.dispatch',
                fileId: 'file-router',
                fileName: 'router.ts',
                line: 12,
                module: 'Edge',
              },
              {
                fn: 'http.Server.emit',
                fileId: 'node-http-internal',
                fileName: 'node:http',
                line: 410,
                module: 'NodeRuntime',
              },
            ],
          }),
          makeStep({
            id: 's2',
            fileId: 'file-service',
            startLine: 44,
            callStack: [
              {
                fn: 'Crypto.verifySig',
                fileId: 'file-service',
                fileName: 'authService.ts',
                line: 44,
                module: 'Auth',
              },
              {
                fn: 'AuthService.validateToken',
                fileId: 'file-service',
                fileName: 'authService.ts',
                line: 31,
                module: 'Auth',
              },
              {
                fn: 'Router.dispatch',
                fileId: 'file-router',
                fileName: 'router.ts',
                line: 18,
                module: 'Edge',
              },
              {
                fn: 'http.Server.emit',
                fileId: 'node-http-internal',
                fileName: 'node:http',
                line: 410,
                module: 'NodeRuntime',
              },
            ],
          }),
          makeStep({
            id: 's3',
            fileId: 'missing-file',
            startLine: 9,
            callStack: [
              {
                fn: 'Audit.write',
                fileId: 'missing-file',
                fileName: 'audit.ts',
                line: 9,
              },
            ],
          }),
        ],
      };

      const entries = computeStepFlowEntries(trace, files);
      expect(entries).toHaveLength(3);

      // Step 1: 4-frame deep stack (Entry -> Caller -> Caller -> Active)
      const step1 = entries[1];
      expect(step1.depth).toBe(3);
      expect(step1.framesTopDown.map((n) => n.role)).toEqual([
        'Entry',
        'Caller',
        'Caller',
        'Active',
      ]);
      expect(step1.framesTopDown.map((n) => n.symbol.method)).toEqual([
        'emit',
        'dispatch',
        'validateToken',
        'verifySig',
      ]);
      expect(step1.framesTopDown.map((n) => n.isExternal)).toEqual([true, false, false, false]);
      expect(step1.framesTopDown.map((n) => n.isNewFrame)).toEqual([false, false, true, true]);
      expect(step1.transition).toEqual({
        kind: 'call-in',
        label: 'Calls into',
        detail: 'dispatch() calls into verifySig()',
        fromStepIndex: 0,
        fromMethod: 'dispatch',
        toMethod: 'verifySig',
        fileChanged: true,
        boundaryShift: { from: 'Edge', to: 'Auth' },
      });

      // Step 2: missing file & missing module -> fileExists false, boundaryShift null
      const step2 = entries[2];
      expect(step2.fileExists).toBe(false);
      expect(step2.fileLabel).toBe('missing-file');
      expect(step2.activeFrame.isExternal).toBe(true);
      expect(step2.transition.fileChanged).toBe(true);
      expect(step2.transition.boundaryShift).toBeNull();
      expect(step2.transition.kind).toBe('switch');
    });

    it('classifies recursive self-calls as call-in, recursive pops as return, and same-depth continuation as same-fn', () => {
      const files = [makeFile('file-rec', 'src/tree.ts')];
      const trace: DebugTrace = {
        id: 'recursive-trace',
        title: 'Recursive Walk',
        badge: '4 steps',
        description: 'Self-recursive descent, continuation, and unwind',
        steps: [
          makeStep({
            id: 'r1',
            fileId: 'file-rec',
            startLine: 10,
            callStack: [{ fn: 'Tree.foo', fileId: 'file-rec', fileName: 'tree.ts', line: 10 }],
          }),
          makeStep({
            id: 'r2',
            fileId: 'file-rec',
            startLine: 12,
            callStack: [
              { fn: 'Tree.foo', fileId: 'file-rec', fileName: 'tree.ts', line: 12 },
              { fn: 'Tree.foo', fileId: 'file-rec', fileName: 'tree.ts', line: 10 },
            ],
          }),
          makeStep({
            id: 'r3',
            fileId: 'file-rec',
            startLine: 14,
            callStack: [
              { fn: 'Tree.foo', fileId: 'file-rec', fileName: 'tree.ts', line: 14 },
              { fn: 'Tree.foo', fileId: 'file-rec', fileName: 'tree.ts', line: 10 },
            ],
          }),
          makeStep({
            id: 'r4',
            fileId: 'file-rec',
            startLine: 16,
            callStack: [{ fn: 'Tree.foo', fileId: 'file-rec', fileName: 'tree.ts', line: 16 }],
          }),
        ],
      };

      const entries = computeStepFlowEntries(trace, files);
      expect(entries).toHaveLength(4);
      expect(entries.map((entry) => entry.transition.kind)).toEqual([
        'start',
        'call-in',
        'same-fn',
        'return',
      ]);

      expect(entries[1].transition).toMatchObject({
        kind: 'call-in',
        label: 'Calls into',
        detail: 'foo() calls into foo()',
      });
      // Outer recursive frame existed on r1; inner newly pushed recursive frame is flagged New
      expect(entries[1].framesTopDown[0].isNewFrame).toBe(false);
      expect(entries[1].framesTopDown[1].isNewFrame).toBe(true);
      // Same-depth continuation flags neither frame as New
      expect(entries[2].framesTopDown.every((node) => !node.isNewFrame)).toBe(true);
      expect(entries[2].transition).toMatchObject({
        kind: 'same-fn',
        label: 'Continues',
        detail: 'Continues in foo()',
      });
      expect(entries[3].framesTopDown[0].isNewFrame).toBe(false);
      expect(entries[3].transition).toMatchObject({
        kind: 'return',
        label: 'Returns to',
        detail: 'Returns from foo() to foo()',
      });
    });
  });

  describe('buildFileStepLandmarks, countStepsByFile & findInspectedCallerFrame', () => {
    const files = [
      makeFile('file-a', 'src/a.ts'),
      makeFile('file-b', 'src/b.ts'),
    ];
    const trace: DebugTrace = {
      id: 'landmarks-trace',
      title: 'Landmarks',
      badge: '3 steps',
      description: 'Tests same-line steps and same-file vs cross-file callers',
      steps: [
        makeStep({
          id: 'step-1',
          title: 'First visit on line 20',
          phase: 'Init',
          fileId: 'file-a',
          startLine: 20,
          callStack: [
            { fn: 'A.init', fileId: 'file-a', fileName: 'a.ts', line: 20 },
          ],
        }),
        makeStep({
          id: 'step-2',
          title: 'Second visit on line 20',
          phase: 'Loop',
          fileId: 'file-a',
          startLine: 20,
          callStack: [
            { fn: 'A.inner', fileId: 'file-a', fileName: 'a.ts', line: 20 },
            { fn: 'A.outer', fileId: 'file-a', fileName: 'a.ts', line: 8 },
            { fn: 'B.entry', fileId: 'file-b', fileName: 'b.ts', line: 4 },
          ],
        }),
        makeStep({
          id: 'step-3',
          title: 'Step in file B',
          phase: 'Finish',
          fileId: 'file-b',
          startLine: 40,
          callStack: [
            { fn: 'B.finish', fileId: 'file-b', fileName: 'b.ts', line: 40 },
            { fn: 'B.entry', fileId: 'file-b', fileName: 'b.ts', line: 4 },
          ],
        }),
      ],
    };
    const entries = computeStepFlowEntries(trace, files);

    it('groups multiple steps on the same line and filters ancestor callers by activeFileId', () => {
      const landmarksA = buildFileStepLandmarks(entries, 1, 'file-a');
      expect(landmarksA.stepCountInFile).toBe(2);
      expect(landmarksA.stepsByLine.get(20)).toHaveLength(2);
      expect(landmarksA.stepsByLine.get(20)?.map((l) => [l.stepIndex, l.isActiveStep])).toEqual([
        [0, false],
        [1, true],
      ]);

      // Ancestor A.outer (file-a:8) is included; active leaf A.inner (file-a:20) and cross-file B.entry (file-b:4) are excluded
      expect(Array.from(landmarksA.callersByLine.keys())).toEqual([8]);
      expect(landmarksA.callersByLine.get(8)?.[0]).toMatchObject({
        role: 'Caller',
        depthFromRoot: 1,
        isEntryFrame: false,
        symbol: { owner: 'A', method: 'outer', full: 'A.outer' },
      });

      // Viewing file-b while step 1 is active shows cross-file Entry caller B.entry on line 4
      const landmarksB = buildFileStepLandmarks(entries, 1, 'file-b');
      expect(landmarksB.stepCountInFile).toBe(1);
      expect(landmarksB.stepsByLine.get(40)?.[0]).toMatchObject({
        stepIndex: 2,
        isActiveStep: false,
      });
      expect(Array.from(landmarksB.callersByLine.keys())).toEqual([4]);
      expect(landmarksB.callersByLine.get(4)?.[0]).toMatchObject({
        role: 'Entry',
        depthFromRoot: 0,
        isEntryFrame: true,
        symbol: { owner: 'B', method: 'entry', full: 'B.entry' },
      });

      // Null activeFileId returns empty landmarks
      const emptyLandmarks = buildFileStepLandmarks(entries, 1, null);
      expect(emptyLandmarks.stepCountInFile).toBe(0);
      expect(emptyLandmarks.stepsByLine.size).toBe(0);
      expect(emptyLandmarks.callersByLine.size).toBe(0);
    });

    it('counts steps by fileId across traces including null traces', () => {
      expect(countStepsByFile(null).size).toBe(0);

      const counts = countStepsByFile(trace);
      expect(counts.get('file-a')).toBe(2);
      expect(counts.get('file-b')).toBe(1);
      expect(counts.size).toBe(2);

      const unrealCounts = countStepsByFile(SAMPLE_UNREAL_CL.traces[0]);
      expect(unrealCounts.get('file-parry-ability-cpp')).toBe(8);
    });

    it('finds inspected ancestor caller frames and returns null for active leaf or misses', () => {
      const activeEntry = entries[1];

      // Inspecting active leaf returns null
      expect(findInspectedCallerFrame(activeEntry, { fileId: 'file-a', line: 20 })).toBeNull();

      // Inspecting same-file caller returns A.outer
      const sameFileCaller = findInspectedCallerFrame(activeEntry, { fileId: 'file-a', line: 8 });
      expect(sameFileCaller?.symbol.full).toBe('A.outer');
      expect(sameFileCaller?.role).toBe('Caller');

      // Inspecting cross-file Entry caller returns B.entry
      const crossFileCaller = findInspectedCallerFrame(activeEntry, { fileId: 'file-b', line: 4 });
      expect(crossFileCaller?.symbol.full).toBe('B.entry');
      expect(crossFileCaller?.role).toBe('Entry');

      // Unmatched line or null arguments return null
      expect(findInspectedCallerFrame(activeEntry, { fileId: 'file-a', line: 99 })).toBeNull();
      expect(findInspectedCallerFrame(null, { fileId: 'file-a', line: 8 })).toBeNull();
      expect(findInspectedCallerFrame(activeEntry, null)).toBeNull();
    });
  });

  describe('computeViewportPrefixOffsets with fileStepLandmarks', () => {
    const visibleLines: CodeLine[] = Array.from({ length: 20 }, (_, idx) => {
      const lineNumber = idx + 1;
      return {
        lineNumber,
        oldLineNumber: lineNumber,
        text: `const line${lineNumber} = computeValue(${lineNumber});`,
        change: lineNumber === 5 ? 'added' : 'context',
      };
    });
    const splitRows = buildSplitRows(visibleLines);
    const virtualFile: CodeFile = {
      id: 'file-virt',
      path: 'src/virtualized.ts',
      language: 'typescript',
      status: 'modified',
      additions: 1,
      deletions: 0,
      lines: visibleLines,
    };
    const trace: DebugTrace = {
      id: 'virt-landmarks-trace',
      title: 'Virtualized Landmarks',
      badge: '1 step',
      description: 'Step landmark on line 5 and caller landmark on line 10',
      steps: [
        makeStep({
          id: 'virt-step-1',
          fileId: 'file-virt',
          startLine: 5,
          endLine: 6,
          callStack: [
            { fn: 'Worker.inner', fileId: 'file-virt', fileName: 'virtualized.ts', line: 5 },
            { fn: 'Worker.outer', fileId: 'file-virt', fileName: 'virtualized.ts', line: 10 },
          ],
        }),
      ],
    };
    const flowEntries = computeStepFlowEntries(trace, [virtualFile]);
    const fileStepLandmarks = buildFileStepLandmarks(flowEntries, 0, 'file-virt');

    it('increases total height and downstream row offsets when step and caller landmarks are present in full unified mode', () => {
      const baseParams = {
        isVirtualized: true,
        diffMode: 'full' as const,
        splitRows,
        visibleLines,
        wrapLines: false,
        viewportWidth: 960,
        inlineAnnotationMap: new Map(),
        risksByLine: new Map(),
        qasByLine: new Map(),
        selectedLineNumber: null,
      };

      const withoutLandmarks = computeViewportPrefixOffsets(baseParams);
      const withLandmarks = computeViewportPrefixOffsets({
        ...baseParams,
        fileStepLandmarks,
      });

      const stepRowIdx = visibleLines.findIndex((l) => l.lineNumber === 5);
      const callerRowIdx = visibleLines.findIndex((l) => l.lineNumber === 10);

      expect(stepRowIdx).toBe(4);
      expect(callerRowIdx).toBe(9);
      expect(withLandmarks.offsets[stepRowIdx]).toBe(withoutLandmarks.offsets[stepRowIdx]);

      const stepRowHeightBase =
        withoutLandmarks.offsets[stepRowIdx + 1] - withoutLandmarks.offsets[stepRowIdx];
      const stepRowHeightWithLandmarks =
        withLandmarks.offsets[stepRowIdx + 1] - withLandmarks.offsets[stepRowIdx];
      expect(stepRowHeightWithLandmarks).toBeGreaterThan(stepRowHeightBase);

      const callerRowHeightBase =
        withoutLandmarks.offsets[callerRowIdx + 1] - withoutLandmarks.offsets[callerRowIdx];
      const callerRowHeightWithLandmarks =
        withLandmarks.offsets[callerRowIdx + 1] - withLandmarks.offsets[callerRowIdx];
      expect(callerRowHeightWithLandmarks).toBeGreaterThan(callerRowHeightBase);

      expect(withLandmarks.offsets[stepRowIdx + 1]).toBeGreaterThan(
        withoutLandmarks.offsets[stepRowIdx + 1]
      );
      expect(withLandmarks.offsets[callerRowIdx + 1]).toBeGreaterThan(
        withoutLandmarks.offsets[callerRowIdx + 1]
      );
      expect(withLandmarks.totalHeight).toBeGreaterThan(withoutLandmarks.totalHeight);
    });

    it('increases total height and downstream row offsets when step and caller landmarks are present in split mode', () => {
      const baseParams = {
        isVirtualized: true,
        diffMode: 'split' as const,
        splitRows,
        visibleLines,
        wrapLines: false,
        viewportWidth: 960,
        inlineAnnotationMap: new Map(),
        risksByLine: new Map(),
        qasByLine: new Map(),
        selectedLineNumber: null,
      };

      const withoutLandmarks = computeViewportPrefixOffsets(baseParams);
      const withLandmarks = computeViewportPrefixOffsets({
        ...baseParams,
        fileStepLandmarks,
      });

      const stepRowIdx = splitRows.findIndex((row) => row.right?.lineNumber === 5);
      const callerRowIdx = splitRows.findIndex((row) => row.right?.lineNumber === 10);

      expect(stepRowIdx).toBeGreaterThanOrEqual(0);
      expect(callerRowIdx).toBeGreaterThan(stepRowIdx);
      expect(withLandmarks.offsets[stepRowIdx]).toBe(withoutLandmarks.offsets[stepRowIdx]);

      const stepRowHeightBase =
        withoutLandmarks.offsets[stepRowIdx + 1] - withoutLandmarks.offsets[stepRowIdx];
      const stepRowHeightWithLandmarks =
        withLandmarks.offsets[stepRowIdx + 1] - withLandmarks.offsets[stepRowIdx];
      expect(stepRowHeightWithLandmarks).toBeGreaterThan(stepRowHeightBase);

      const callerRowHeightBase =
        withoutLandmarks.offsets[callerRowIdx + 1] - withoutLandmarks.offsets[callerRowIdx];
      const callerRowHeightWithLandmarks =
        withLandmarks.offsets[callerRowIdx + 1] - withLandmarks.offsets[callerRowIdx];
      expect(callerRowHeightWithLandmarks).toBeGreaterThan(callerRowHeightBase);

      expect(withLandmarks.offsets[stepRowIdx + 1]).toBeGreaterThan(
        withoutLandmarks.offsets[stepRowIdx + 1]
      );
      expect(withLandmarks.offsets[callerRowIdx + 1]).toBeGreaterThan(
        withoutLandmarks.offsets[callerRowIdx + 1]
      );
      expect(withLandmarks.totalHeight).toBeGreaterThan(withoutLandmarks.totalHeight);
    });
  });
});
