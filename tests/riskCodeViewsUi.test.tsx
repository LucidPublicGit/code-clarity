// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AssumptionItem, CodeFile, CodeLine } from '@shared/schema';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';
import { LineMetaBadges } from '@/components/debugger/LineMetaBadges';
import {
  buildHunkHeaderFromSlice,
  computeFoldedSplitRows,
} from '@/components/debugger/codeViewportHelpers';
import { DebuggerModals } from '@/components/debugger/DebuggerModals';
import { buildSplitRows, fileMatchesAnchor } from '@/components/debugger/types';
import { DiffInspectorPane } from '@/components/diff/DiffInspectorPane';
import { InspectorPane } from '@/components/debugger/InspectorPane';
import { DiffBrowserView } from '@/components/DiffBrowserView';
import { ClarityTooltipProvider } from '@/components/ui/ClarityTooltip';

afterEach(() => {
  cleanup();
});

const sampleLine: CodeLine = {
  lineNumber: 42,
  text: '  bOutSuccess = SerializeDash(Ar);',
  change: 'added',
};

const sampleFile: CodeFile = {
  id: 'file-dash-cpp',
  path: 'Source/Movement/Dash.cpp',
  language: 'cpp',
  status: 'modified',
  additions: 5,
  deletions: 1,
  lines: [sampleLine],
};

// Multi-hunk variant of sampleFile (Hunk 1 at L5, Hunk 2 at L42) for Change-Heat Minimap tests
const multiHunkSampleFile: CodeFile = {
  ...sampleFile,
  lines: Array.from({ length: 44 }, (_, idx) => {
    const ln = idx + 1;
    if (ln === 5) {
      return { lineNumber: 5, text: '  bDashInitialized = true;', change: 'added' as const };
    }
    if (ln === 42) {
      return sampleLine;
    }
    return {
      lineNumber: ln,
      oldLineNumber: ln,
      text: `  // context line ${ln}`,
      change: 'context' as const,
    };
  }),
};

const flaggedRisk: AssumptionItem = {
  id: 'risk-flagged',
  statement: 'bOutSuccess must be initialized before NetSerialize writes bits',
  category: 'networking',
  severity: 'high',
  status: 'flagged',
  ifViolated: 'Garbage flag propagates to client rollback.',
  guardOrMitigation: 'Initialize bOutSuccess = true at entry of NetSerialize.',
  anchor: { fileId: sampleFile.id, filePath: sampleFile.path, startLine: 42, label: 'Dash.cpp:42' },
};

const unverifiedRisk: AssumptionItem = {
  id: 'risk-unverified',
  statement: 'Server timestamp delta is bounded during packet burst',
  category: 'networking',
  severity: 'high',
  status: 'unverified',
  ifViolated: 'Large delta could over-grant dash cooldown recovery.',
  guardOrMitigation: 'Confirm ClampDeltaSeconds runs before cooldown decrement.',
  anchor: { fileId: sampleFile.id, filePath: sampleFile.path, startLine: 42, label: 'Dash.cpp:42' },
};

const verifiedRisk: AssumptionItem = {
  id: 'risk-verified',
  statement: 'Zero-length dash direction falls back to actor forward vector',
  category: 'state',
  severity: 'high',
  status: 'verified',
  ifViolated: 'NaN velocity could corrupt CharacterMovement.',
  guardOrMitigation: 'Handled by GetSafeNormal2D() with forward fallback.',
  anchor: { fileId: sampleFile.id, filePath: sampleFile.path, startLine: 42, label: 'Dash.cpp:42' },
};

describe('Improvement #4 — Status-Aware Inline Risk Pills, Inspector Cards & Interactive Risk Peek', () => {
  describe('AC-1: LineMetaBadges status-aware pills', () => {
    it('renders distinct status labels, icons, accessible names, and tones for flagged, unverified, and verified risks', () => {
      const onPeekRisk = vi.fn();

      render(
        <LineMetaBadges
          file={sampleFile}
          line={sampleLine}
          risks={[verifiedRisk, unverifiedRisk, flaggedRisk]}
          isSelectedLine={false}
          variant="unified"
          onPeekRisk={onPeekRisk}
          onPeekQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onOpenInlineQa={vi.fn()}
        />
      );

      const flaggedBtn = screen.getByRole('button', {
        name: /High severity · Action Needed \(TODO\): bOutSuccess must be initialized/i,
      });
      const unverifiedBtn = screen.getByRole('button', {
        name: /High severity · Needs Check: Server timestamp delta/i,
      });
      const verifiedBtn = screen.getByRole('button', {
        name: /High severity · Handled in Diff: Zero-length dash direction/i,
      });

      // Distinct WCAG 1.4.1 text labels
      expect(flaggedBtn.textContent).toContain('High · TODO');
      expect(unverifiedBtn.textContent).toContain('High · Check');
      expect(verifiedBtn.textContent).toContain('Handled');
      expect(verifiedBtn.textContent).not.toContain('High Risk');

      // Distinct semantic tones
      expect(flaggedBtn.className).toContain('--cc-danger-soft');
      expect(unverifiedBtn.className).toContain('--cc-signal-soft');
      expect(verifiedBtn.className).toContain('--cc-positive-soft');

      // Each pill renders an icon svg
      expect(flaggedBtn.querySelector('svg')).not.toBeNull();
      expect(unverifiedBtn.querySelector('svg')).not.toBeNull();
      expect(verifiedBtn.querySelector('svg')).not.toBeNull();

      // Clicking opens Risk Peek with the right ID
      fireEvent.click(flaggedBtn);
      expect(onPeekRisk).toHaveBeenCalledWith('risk-flagged');
    });
  });

  describe('AC-2: DebuggerModals interactive Risk Peek', () => {
    it('displays status-accurate header & mitigation heading for flagged vs verified risks and invokes onUpdateRiskStatus', () => {
      const onUpdateRiskStatus = vi.fn();
      const baseProps = {
        peekConcept: null,
        peekQa: null,
        inlineQaDraft: null,
        onCloseConcept: vi.fn(),
        onCloseRisk: vi.fn(),
        onCloseQa: vi.fn(),
        onCloseInlineQa: vi.fn(),
        onChangeInlineQa: vi.fn(),
        onSaveInlineQa: vi.fn(),
        onJumpToConcept: vi.fn(),
        onJumpToQa: vi.fn(),
        onUpdateRiskStatus,
      };

      const { rerender } = render(
        <DebuggerModals {...baseProps} peekRisk={flaggedRisk} />
      );

      expect(screen.getByText(/high · Action Needed \(TODO\)/i)).toBeTruthy();
      expect(screen.getByText(/Required Fix \(TODO\):/i)).toBeTruthy();

      const statusGroup = screen.getByRole('group', { name: /risk status/i });
      const todoBtn = within(statusGroup).getByRole('button', { name: /^TODO$/i });
      const handledBtn = within(statusGroup).getByRole('button', { name: /^Handled$/i });
      const checkBtn = within(statusGroup).getByRole('button', { name: /^Needs Check$/i });

      expect(todoBtn.getAttribute('aria-pressed')).toBe('true');
      expect(handledBtn.getAttribute('aria-pressed')).toBe('false');

      fireEvent.click(handledBtn);
      expect(onUpdateRiskStatus).toHaveBeenCalledWith('risk-flagged', 'verified');

      fireEvent.click(checkBtn);
      expect(onUpdateRiskStatus).toHaveBeenCalledWith('risk-flagged', 'unverified');

      // Re-render as verified safeguard
      rerender(<DebuggerModals {...baseProps} peekRisk={verifiedRisk} />);
      expect(screen.getByText(/high · Handled in Diff/i)).toBeTruthy();
      expect(screen.getByText(/Handled in Changes:/i)).toBeTruthy();
      expect(
        within(screen.getByRole('group', { name: /risk status/i }))
          .getByRole('button', { name: /^Handled$/i })
          .getAttribute('aria-pressed')
      ).toBe('true');
    });
  });

  describe('AC-3: DiffInspectorPane & InspectorPane action-first sorting and status cues', () => {
    it('sorts pending risks before handled safeguards in DiffInspectorPane with distinct borders, labels, open/handled counts, and mitigation preview', () => {
      const { container } = render(
        <DiffInspectorPane
          activeFile={sampleFile}
          activeFileReviewed={false}
          canToggleFileReviewed={false}
          fileCriticalAssumptions={[verifiedRisk, unverifiedRisk, flaggedRisk]}
          allCriticalAssumptions={[verifiedRisk, unverifiedRisk, flaggedRisk]}
          fileCriticalBoundaries={[]}
          allCriticalBoundaries={[]}
          fileNotes={[]}
          relatedConcepts={[]}
          selectedLineNumber={null}
          showRightRail={true}
          mobilePane="inspector"
          onAskAboutCode={vi.fn()}
          onSelectCriticalRisk={vi.fn()}
          onSelectBoundary={vi.fn()}
          onSelectNote={vi.fn()}
          onJumpToQa={vi.fn()}
          onAddNoteForActiveFile={vi.fn()}
          onPeekConcept={vi.fn()}
        />
      );

      // Open badge shows 2 (flagged + high unverified), handled badge shows 1 handled
      expect(screen.getByTestId('diff-critical-open-badge').textContent).toBe('2');
      expect(screen.getByTestId('diff-critical-handled-badge').textContent).toBe('1 handled');

      const cards = Array.from(container.querySelectorAll('[data-risk-card="true"]'));
      expect(cards.map((c) => c.getAttribute('data-risk-status'))).toEqual([
        'flagged',
        'unverified',
        'verified',
      ]);

      // Distinct semantic borders & status labels
      expect(cards[0].className).toContain('border-[var(--cc-danger-border)]');
      expect(cards[0].textContent).toMatch(/high · TODO/i);
      expect(cards[0].textContent).toContain('Initialize bOutSuccess = true');

      expect(cards[1].className).toContain('border-[var(--cc-signal-border)]');
      expect(cards[1].textContent).toMatch(/high · Needs Check/i);
      expect(cards[1].textContent).toContain('Confirm ClampDeltaSeconds');

      expect(cards[2].className).toContain('border-[var(--cc-positive-border)]');
      expect(cards[2].textContent).toMatch(/high · Handled/i);
      // Verified card recedes and does not repeat the mitigation preview line
      expect(cards[2].textContent).not.toContain('Handled in Changes:');
    });

    it('sorts Anchored Risks action-first in InspectorPane and avoids red header when all risks are handled', () => {
      const { container, rerender } = render(
        <InspectorPane
          traces={[]}
          concepts={[]}
          activeTrace={null}
          currentStep={null}
          safeStepIdx={0}
          activeFile={sampleFile}
          fileAssumptions={[verifiedRisk, unverifiedRisk, flaggedRisk]}
          fileQas={[]}
          isAuthorMode={false}
          canUpdateTrace={false}
          showRightRail={true}
          mobilePane="inspector"
          onMarkStepVerified={vi.fn()}
          onEditStep={vi.fn()}
          onAskAboutCode={vi.fn()}
          onJumpToBranch={vi.fn()}
          onFocusLineAndPeekRisk={vi.fn()}
          onFocusLineAndPeekQa={vi.fn()}
          onPeekConcept={vi.fn()}
        />
      );

      expect(screen.getByTestId('inspector-risks-open-badge').textContent).toBe('2 open');
      expect(screen.getByTestId('inspector-risks-handled-badge').textContent).toBe('1 handled');

      // Anchored Risks auto-expands when the file has a flagged TODO
      const risksToggle = screen.getByRole('button', { name: /anchored risks/i });
      expect(risksToggle.getAttribute('aria-expanded')).toBe('true');

      const cards = Array.from(container.querySelectorAll('[data-risk-card="true"]'));
      expect(cards.map((c) => c.getAttribute('data-risk-status'))).toEqual([
        'flagged',
        'unverified',
        'verified',
      ]);
      expect(cards[0].className).toContain('border-[var(--cc-danger-border)]');
      expect(cards[0].textContent).toMatch(/high · TODO/i);
      expect(cards[0].textContent).toContain('Required Fix (TODO):');
      expect(cards[0].textContent).toContain('Initialize bOutSuccess = true');
      expect(cards[1].className).toContain('border-[var(--cc-signal-border)]');
      expect(cards[1].textContent).toMatch(/high · Needs Check/i);
      expect(cards[1].textContent).toContain('Guard / Check Needed:');
      expect(cards[2].className).toContain('border-[var(--cc-positive-border)]');
      expect(cards[2].textContent).toMatch(/high · Handled/i);
      expect(cards[2].textContent).not.toContain('Handled in Changes:');

      // Re-render with ONLY handled safeguards: no red open badge, calm positive header
      rerender(
        <InspectorPane
          traces={[]}
          concepts={[]}
          activeTrace={null}
          currentStep={null}
          safeStepIdx={0}
          activeFile={sampleFile}
          fileAssumptions={[verifiedRisk]}
          fileQas={[]}
          isAuthorMode={false}
          canUpdateTrace={false}
          showRightRail={true}
          mobilePane="inspector"
          onMarkStepVerified={vi.fn()}
          onEditStep={vi.fn()}
          onAskAboutCode={vi.fn()}
          onJumpToBranch={vi.fn()}
          onFocusLineAndPeekRisk={vi.fn()}
          onFocusLineAndPeekQa={vi.fn()}
          onPeekConcept={vi.fn()}
        />
      );

      expect(screen.queryByTestId('inspector-risks-open-badge')).toBeNull();
      expect(screen.getByTestId('inspector-risks-handled-badge').textContent).toBe('1 handled');
    });

    it('excludes verified safeguards from open critical count in DiffBrowserView while forwarding onUpdateRiskStatus to Risk Peek', () => {
      const onUpdateRiskStatus = vi.fn();
      const docWithMixedRisks = {
        ...SAMPLE_UNREAL_CL,
        files: [sampleFile],
        assumptions: [verifiedRisk, flaggedRisk],
        changeMap: undefined,
      };

      const { container } = render(
        <ClarityTooltipProvider>
          <DiffBrowserView
            doc={docWithMixedRisks}
            activeFileId={sampleFile.id}
            onUpdateRiskStatus={onUpdateRiskStatus}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      // Only 1 open critical risk (flaggedRisk), plus 1 handled safeguard (verifiedRisk)
      expect(screen.getByTestId('diff-critical-open-badge').textContent).toBe('1');
      expect(screen.getByTestId('diff-critical-handled-badge').textContent).toBe('1 handled');

      // Click the flagged risk card in the inspector to open Risk Peek and toggle it to Handled
      const flaggedCard = container.querySelector(
        '[data-risk-card="true"][data-risk-status="flagged"]'
      );
      expect(flaggedCard).not.toBeNull();
      fireEvent.click(flaggedCard!);

      const statusGroup = screen.getByRole('group', { name: /risk status/i });
      fireEvent.click(within(statusGroup).getByRole('button', { name: /^Handled$/i }));
      expect(onUpdateRiskStatus).toHaveBeenCalledWith('risk-flagged', 'verified');
    });
  });

  describe('Round 2 Packet 3 — Hunk Risk Counts, DiffInspectorPane, InspectorPane & Risk Peek Live Region', () => {
    it('buildHunkHeaderFromSlice tracks todoRiskCount vs riskCount and excludes verified safeguards', () => {
      const risksByLine = new Map<number, AssumptionItem[]>([
        [42, [verifiedRisk, unverifiedRisk, flaggedRisk]],
      ]);

      const mixedHunk = buildHunkHeaderFromSlice({
        slice: [sampleLine],
        hunkIndex: 0,
        hiddenLines: 0,
        file: sampleFile,
        risksByLine,
      });
      expect(mixedHunk.riskCount).toBe(2);
      expect(mixedHunk.todoRiskCount).toBe(1);

      const unverifiedOnlyHunk = buildHunkHeaderFromSlice({
        slice: [sampleLine],
        hunkIndex: 0,
        hiddenLines: 0,
        file: sampleFile,
        risksByLine: new Map([[42, [unverifiedRisk]]]),
      });
      expect(unverifiedOnlyHunk.riskCount).toBe(1);
      expect(unverifiedOnlyHunk.todoRiskCount).toBe(0);

      const verifiedOnlyHunk = buildHunkHeaderFromSlice({
        slice: [sampleLine],
        hunkIndex: 0,
        hiddenLines: 0,
        file: sampleFile,
        risksByLine: new Map([[42, [verifiedRisk]]]),
      });
      expect(verifiedOnlyHunk.riskCount).toBe(0);
      expect(verifiedOnlyHunk.todoRiskCount).toBe(0);
    });

    it('DiffBrowserView styles hunk header, minimap dot, and symbol-jump pill as signal when only unverified risks exist', () => {
      const docWithUnverifiedOnly = {
        ...SAMPLE_UNREAL_CL,
        files: [multiHunkSampleFile],
        assumptions: [unverifiedRisk],
        changeMap: undefined,
      };

      const { container } = render(
        <ClarityTooltipProvider>
          <DiffBrowserView
            doc={docWithUnverifiedOnly}
            activeFileId={multiHunkSampleFile.id}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      const hunkBadge = container.querySelector('[data-hunk-risk-tone]');
      expect(hunkBadge?.getAttribute('data-hunk-risk-tone')).toBe('signal');
      expect(hunkBadge?.className).toContain('--cc-signal-soft');

      // Hunk jump popover starts closed; opening via hunk counter reveals symbol-jump pill cues
      expect(screen.queryByTestId('hunk-jump-popover')).toBeNull();
      expect(container.querySelector('[data-pill-risk-tone]')).toBeNull();
      const hunkCounter = container.querySelector('[data-hunk-counter="true"]') as HTMLButtonElement;
      expect(hunkCounter).toBeTruthy();
      expect(hunkCounter.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(hunkCounter);
      expect(hunkCounter.getAttribute('aria-expanded')).toBe('true');

      const hunkPopover = screen.getByTestId('hunk-jump-popover');
      const pillBadge = hunkPopover.querySelector('[data-pill-risk-tone]');
      expect(pillBadge?.getAttribute('data-pill-risk-tone')).toBe('signal');
      expect(pillBadge?.className).toContain('--cc-signal-soft');

      const minimapDot = container.querySelector('[data-minimap-risk-tone]');
      expect(minimapDot?.getAttribute('data-minimap-risk-tone')).toBe('signal');
      expect(minimapDot?.className).toContain('--cc-signal');
      expect(minimapDot?.className).toContain('rounded-full');
      expect(minimapDot?.className).not.toContain('rotate-45');
    });

    it('DiffInspectorPane never shows a 0 badge above visible medium Needs Check cards, styles badge as signal, and offers direct Flag TODO quick action', () => {
      const onUpdateRiskStatus = vi.fn();
      const mediumUnverifiedRisk: AssumptionItem = {
        id: 'risk-med-unverified',
        statement: 'Client prediction buffer clears stale dash input on respawn',
        category: 'state',
        severity: 'medium',
        status: 'unverified',
        ifViolated: 'Respawned pawn may trigger buffered dash.',
        guardOrMitigation: 'Verify ResetPredictionBuffer is invoked in Restart().',
        anchor: { fileId: sampleFile.id, filePath: sampleFile.path, startLine: 42, label: 'Dash.cpp:42' },
      };

      const { container } = render(
        <DiffInspectorPane
          activeFile={sampleFile}
          activeFileReviewed={false}
          canToggleFileReviewed={false}
          fileCriticalAssumptions={[mediumUnverifiedRisk, verifiedRisk]}
          allCriticalAssumptions={[mediumUnverifiedRisk, verifiedRisk, flaggedRisk]}
          fileCriticalBoundaries={[]}
          allCriticalBoundaries={[]}
          fileNotes={[]}
          relatedConcepts={[]}
          selectedLineNumber={null}
          showRightRail={true}
          mobilePane="inspector"
          onUpdateRiskStatus={onUpdateRiskStatus}
          onAskAboutCode={vi.fn()}
          onSelectCriticalRisk={vi.fn()}
          onSelectBoundary={vi.fn()}
          onSelectNote={vi.fn()}
          onJumpToQa={vi.fn()}
          onAddNoteForActiveFile={vi.fn()}
          onPeekConcept={vi.fn()}
        />
      );

      const openBadge = screen.getByTestId('diff-critical-open-badge');
      expect(openBadge.textContent).toBe('1');
      expect(openBadge.className).toContain('--cc-signal-soft');
      expect(openBadge.className).not.toContain('--cc-danger-soft');
      expect(container.querySelectorAll('[data-risk-card="true"]').length).toBe(2);
      expect(screen.getByRole('button', { name: /all files \(2 open\)/i })).toBeTruthy();

      const flagButtons = screen.getAllByRole('button', { name: /flag todo/i });
      expect(flagButtons.length).toBe(2);
      fireEvent.click(flagButtons[0]);
      expect(onUpdateRiskStatus).toHaveBeenCalledWith('risk-med-unverified', 'flagged');
    });

    it('InspectorPane auto-expands Anchored Risks for flagged TODOs and high+unverified checks, collapses for medium+unverified, and expands when toggled to flagged', () => {
      const secondFile: CodeFile = {
        ...sampleFile,
        id: 'file-second-cpp',
        path: 'Source/Movement/DashState.cpp',
      };
      const thirdFile: CodeFile = {
        ...sampleFile,
        id: 'file-third-cpp',
        path: 'Source/Movement/DashAudio.cpp',
      };
      const mediumUnverifiedRisk: AssumptionItem = {
        id: 'risk-med-unverified',
        statement: 'Dash audio cue stops cleanly on cancel',
        category: 'state',
        severity: 'medium',
        status: 'unverified',
        ifViolated: 'Audio loop could linger briefly.',
        guardOrMitigation: 'Verify StopDashAudio runs on abort.',
        anchor: { fileId: thirdFile.id, filePath: thirdFile.path, startLine: 42, label: 'DashAudio.cpp:42' },
      };

      const { rerender } = render(
        <InspectorPane
          traces={[]}
          concepts={[]}
          activeTrace={null}
          currentStep={null}
          safeStepIdx={0}
          activeFile={sampleFile}
          fileAssumptions={[flaggedRisk]}
          fileQas={[]}
          isAuthorMode={false}
          canUpdateTrace={false}
          showRightRail={true}
          mobilePane="inspector"
          onMarkStepVerified={vi.fn()}
          onEditStep={vi.fn()}
          onAskAboutCode={vi.fn()}
          onJumpToBranch={vi.fn()}
          onFocusLineAndPeekRisk={vi.fn()}
          onFocusLineAndPeekQa={vi.fn()}
          onPeekConcept={vi.fn()}
        />
      );

      // Immediately expanded without clicking because flaggedRisk is present
      expect(
        screen.getByRole('button', { name: /anchored risks/i }).getAttribute('aria-expanded')
      ).toBe('true');
      expect(screen.getByText(/Required Fix \(TODO\):/i)).toBeTruthy();
      expect(screen.getByTestId('inspector-risks-open-badge').className).toContain('--cc-danger');

      // Switching to a file with high + unverified auto-expands and uses signal tone
      rerender(
        <InspectorPane
          traces={[]}
          concepts={[]}
          activeTrace={null}
          currentStep={null}
          safeStepIdx={0}
          activeFile={secondFile}
          fileAssumptions={[unverifiedRisk]}
          fileQas={[]}
          isAuthorMode={false}
          canUpdateTrace={false}
          showRightRail={true}
          mobilePane="inspector"
          onMarkStepVerified={vi.fn()}
          onEditStep={vi.fn()}
          onAskAboutCode={vi.fn()}
          onJumpToBranch={vi.fn()}
          onFocusLineAndPeekRisk={vi.fn()}
          onFocusLineAndPeekQa={vi.fn()}
          onPeekConcept={vi.fn()}
        />
      );

      expect(
        screen.getByRole('button', { name: /anchored risks/i }).getAttribute('aria-expanded')
      ).toBe('true');
      expect(screen.getByTestId('inspector-risks-open-badge').className).toContain('--cc-signal');

      // Switching to a file with only medium + unverified collapses auto-expansion
      rerender(
        <InspectorPane
          traces={[]}
          concepts={[]}
          activeTrace={null}
          currentStep={null}
          safeStepIdx={0}
          activeFile={thirdFile}
          fileAssumptions={[mediumUnverifiedRisk]}
          fileQas={[]}
          isAuthorMode={false}
          canUpdateTrace={false}
          showRightRail={true}
          mobilePane="inspector"
          onMarkStepVerified={vi.fn()}
          onEditStep={vi.fn()}
          onAskAboutCode={vi.fn()}
          onJumpToBranch={vi.fn()}
          onFocusLineAndPeekRisk={vi.fn()}
          onFocusLineAndPeekQa={vi.fn()}
          onPeekConcept={vi.fn()}
        />
      );

      expect(
        screen.getByRole('button', { name: /anchored risks/i }).getAttribute('aria-expanded')
      ).toBe('false');

      // Toggling that risk to flagged on the same file auto-expands Anchored Risks
      rerender(
        <InspectorPane
          traces={[]}
          concepts={[]}
          activeTrace={null}
          currentStep={null}
          safeStepIdx={0}
          activeFile={thirdFile}
          fileAssumptions={[{ ...mediumUnverifiedRisk, status: 'flagged' }]}
          fileQas={[]}
          isAuthorMode={false}
          canUpdateTrace={false}
          showRightRail={true}
          mobilePane="inspector"
          onMarkStepVerified={vi.fn()}
          onEditStep={vi.fn()}
          onAskAboutCode={vi.fn()}
          onJumpToBranch={vi.fn()}
          onFocusLineAndPeekRisk={vi.fn()}
          onFocusLineAndPeekQa={vi.fn()}
          onPeekConcept={vi.fn()}
        />
      );

      expect(
        screen.getByRole('button', { name: /anchored risks/i }).getAttribute('aria-expanded')
      ).toBe('true');
    });

    it('DebuggerModals announces status changes via a polite live region, supports inline mitigation editing, recedes If violated on verified risks, and omits live region from Q&A modal', () => {
      const onUpdateRiskStatus = vi.fn();
      const onUpdateRiskMitigation = vi.fn();
      const baseProps = {
        peekConcept: null,
        inlineQaDraft: null,
        onCloseConcept: vi.fn(),
        onCloseRisk: vi.fn(),
        onCloseQa: vi.fn(),
        onCloseInlineQa: vi.fn(),
        onChangeInlineQa: vi.fn(),
        onSaveInlineQa: vi.fn(),
        onJumpToConcept: vi.fn(),
        onJumpToQa: vi.fn(),
        onUpdateRiskStatus,
        onUpdateRiskMitigation,
      };

      const { rerender } = render(
        <DebuggerModals {...baseProps} peekRisk={flaggedRisk} peekQa={null} />
      );

      const liveRegion = screen.getByTestId('risk-status-live-region');
      expect(liveRegion.getAttribute('role')).toBe('status');
      expect(liveRegion.getAttribute('aria-live')).toBe('polite');

      const flaggedIfViolated = screen.getByTestId('risk-if-violated-box');
      expect(flaggedIfViolated.className).toContain('border-[var(--cc-danger-border)]');
      expect(flaggedIfViolated.querySelector('strong')?.className).toContain('text-[var(--cc-danger)]');

      const statusGroup = screen.getByRole('group', { name: /risk status/i });
      fireEvent.click(within(statusGroup).getByRole('button', { name: /^Handled$/i }));

      expect(onUpdateRiskStatus).toHaveBeenCalledWith('risk-flagged', 'verified');
      expect(liveRegion.textContent).toBe('Updated risk status to Handled in Diff');

      // Inline mitigation editing when onUpdateRiskMitigation is provided
      fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));
      const textarea = screen.getByLabelText(/Required Fix \(TODO\)/i);
      fireEvent.change(textarea, {
        target: { value: 'Set bOutSuccess = true before serializing flags.' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Save Note/i }));

      expect(onUpdateRiskMitigation).toHaveBeenCalledWith(
        'risk-flagged',
        'Set bOutSuccess = true before serializing flags.'
      );
      expect(liveRegion.textContent).toBe('Updated mitigation note');

      // Verified safeguard recedes the If violated box visually
      rerender(<DebuggerModals {...baseProps} peekRisk={verifiedRisk} peekQa={null} />);
      const verifiedIfViolated = screen.getByTestId('risk-if-violated-box');
      expect(verifiedIfViolated.className).toContain('border-[var(--cc-border-default)]');
      expect(verifiedIfViolated.className).not.toContain('border-[var(--cc-danger-border)]');
      expect(verifiedIfViolated.querySelector('strong')?.className).toContain('text-[var(--cc-text-muted)]');

      // Q&A Peek modal does not render a duplicate risk-status-live-region
      rerender(
        <DebuggerModals
          {...baseProps}
          peekRisk={null}
          peekQa={{
            id: 'qa-1',
            question: 'Why does SerializeDash write bits early?',
            askedBy: 'Reviewer',
            role: 'reviewer',
            status: 'unanswered',
            tags: [],
            createdAt: new Date().toISOString(),
          }}
        />
      );
      expect(screen.queryByTestId('risk-status-live-region')).toBeNull();
    });
  });

  describe('Round 4 Packet 3 — Anchor Matching, Disposition-Accurate Headers, WCAG 1.4.1 Cues & Empty Mitigation Guard', () => {
    it('fileMatchesAnchor does NOT cross-match duplicate basenames across different directories', () => {
      const authIndex: CodeFile = {
        ...sampleFile,
        id: 'file-auth-index',
        path: 'src/auth/index.ts',
      };
      const billingIndex: CodeFile = {
        ...sampleFile,
        id: 'file-billing-index',
        path: 'src/billing/index.ts',
      };

      expect(fileMatchesAnchor(authIndex, { filePath: 'src/billing/index.ts' })).toBe(false);
      expect(fileMatchesAnchor(billingIndex, { filePath: 'src/auth/index.ts' })).toBe(false);
      expect(fileMatchesAnchor(authIndex, { filePath: 'src/auth/index.ts' })).toBe(true);
      expect(fileMatchesAnchor(authIndex, { fileId: 'file-auth-index' })).toBe(true);
      // Basename-only fallback (no slash) still matches
      expect(fileMatchesAnchor(authIndex, { filePath: 'index.ts' })).toBe(true);
    });

    it('DebuggerModals disables Save Note and refuses empty or whitespace-only mitigation submission', () => {
      const onUpdateRiskMitigation = vi.fn();

      render(
        <DebuggerModals
          peekConcept={null}
          peekRisk={flaggedRisk}
          peekQa={null}
          inlineQaDraft={null}
          onCloseConcept={vi.fn()}
          onCloseRisk={vi.fn()}
          onCloseQa={vi.fn()}
          onCloseInlineQa={vi.fn()}
          onChangeInlineQa={vi.fn()}
          onSaveInlineQa={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onUpdateRiskMitigation={onUpdateRiskMitigation}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));
      const textarea = screen.getByLabelText(/Required Fix \(TODO\)/i);
      const saveBtn = screen.getByRole('button', { name: /Save Note/i }) as HTMLButtonElement;

      // Clear to empty string -> button disabled and form submit ignored
      fireEvent.change(textarea, { target: { value: '' } });
      expect(saveBtn.disabled).toBe(true);
      fireEvent.submit(textarea.closest('form')!);
      expect(onUpdateRiskMitigation).not.toHaveBeenCalled();

      // Whitespace-only -> button still disabled and form submit ignored
      fireEvent.change(textarea, { target: { value: '   \n\t  ' } });
      expect(saveBtn.disabled).toBe(true);
      fireEvent.submit(textarea.closest('form')!);
      expect(onUpdateRiskMitigation).not.toHaveBeenCalled();

      // Non-empty text re-enables button and saves trimmed string
      fireEvent.change(textarea, { target: { value: '  Guard added.  ' } });
      expect(saveBtn.disabled).toBe(false);
      fireEvent.click(saveBtn);
      expect(onUpdateRiskMitigation).toHaveBeenCalledWith('risk-flagged', 'Guard added.');
    });

    it('DiffInspectorPane uses signal (Clock) header when only high + unverified exists (0 TODOs) and exposes inline Needs Check downgrade on flagged cards', () => {
      const onUpdateRiskStatus = vi.fn();

      const { rerender } = render(
        <DiffInspectorPane
          activeFile={sampleFile}
          activeFileReviewed={false}
          canToggleFileReviewed={false}
          fileCriticalAssumptions={[unverifiedRisk]}
          allCriticalAssumptions={[unverifiedRisk]}
          fileCriticalBoundaries={[]}
          allCriticalBoundaries={[]}
          fileNotes={[]}
          relatedConcepts={[]}
          selectedLineNumber={null}
          showRightRail={true}
          mobilePane="inspector"
          onUpdateRiskStatus={onUpdateRiskStatus}
          onAskAboutCode={vi.fn()}
          onSelectCriticalRisk={vi.fn()}
          onSelectBoundary={vi.fn()}
          onSelectNote={vi.fn()}
          onJumpToQa={vi.fn()}
          onAddNoteForActiveFile={vi.fn()}
          onPeekConcept={vi.fn()}
        />
      );

      // Header icon & badge are signal (amber Clock), NOT danger (red), when 0 flagged TODOs exist
      const headerIcon = screen.getByTestId('diff-critical-header-icon');
      expect(headerIcon.getAttribute('data-tone')).toBe('signal');
      const openBadge = screen.getByTestId('diff-critical-open-badge');
      expect(openBadge.textContent).toBe('1');
      expect(openBadge.className).toContain('--cc-signal-soft');
      expect(openBadge.className).not.toContain('--cc-danger-soft');

      // Re-render with flagged card: header is danger (Flag) and card exposes inline Needs Check downgrade alongside Mark Handled
      rerender(
        <DiffInspectorPane
          activeFile={sampleFile}
          activeFileReviewed={false}
          canToggleFileReviewed={false}
          fileCriticalAssumptions={[flaggedRisk]}
          allCriticalAssumptions={[flaggedRisk]}
          fileCriticalBoundaries={[]}
          allCriticalBoundaries={[]}
          fileNotes={[]}
          relatedConcepts={[]}
          selectedLineNumber={null}
          showRightRail={true}
          mobilePane="inspector"
          onUpdateRiskStatus={onUpdateRiskStatus}
          onAskAboutCode={vi.fn()}
          onSelectCriticalRisk={vi.fn()}
          onSelectBoundary={vi.fn()}
          onSelectNote={vi.fn()}
          onJumpToQa={vi.fn()}
          onAddNoteForActiveFile={vi.fn()}
          onPeekConcept={vi.fn()}
        />
      );

      expect(screen.getByTestId('diff-critical-header-icon').getAttribute('data-tone')).toBe('danger');
      expect(screen.getByTestId('diff-critical-open-badge').className).toContain('--cc-danger-soft');

      const downgradeBtn = screen.getByRole('button', { name: /^Needs Check$/i });
      expect(screen.getByRole('button', { name: /^Mark Handled$/i })).toBeTruthy();
      fireEvent.click(downgradeBtn);
      expect(onUpdateRiskStatus).toHaveBeenCalledWith('risk-flagged', 'unverified');
    });

    it('renders WCAG 1.4.1 text cues on hunk/pill/file-tree risk badges and distinguishes minimap TODO diamond vs Check circle', () => {
      const secondFile: CodeFile = {
        ...sampleFile,
        id: 'file-second-cpp',
        path: 'Source/Movement/DashCooldown.cpp',
        category: 'core',
      };
      const secondFileUnverified: AssumptionItem = {
        ...unverifiedRisk,
        id: 'risk-second-unverified',
        anchor: {
          fileId: secondFile.id,
          filePath: secondFile.path,
          startLine: 42,
          label: 'DashCooldown.cpp:42',
        },
      };

      const docWithUnverifiedAndFlagged = {
        ...SAMPLE_UNREAL_CL,
        files: [multiHunkSampleFile, secondFile],
        assumptions: [flaggedRisk, secondFileUnverified],
        changeMap: undefined,
      };

      const { container } = render(
        <ClarityTooltipProvider>
          <DiffBrowserView
            doc={docWithUnverifiedAndFlagged}
            activeFileId={multiHunkSampleFile.id}
            checkedFileIds={new Set()}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      // Active file has flagged TODO -> hunk badge & pill say "1 TODO", minimap uses diamond (rotate-45)
      const hunkBadge = container.querySelector('[data-hunk-risk-tone="danger"]');
      expect(hunkBadge?.textContent).toContain('1 TODO');
      expect(hunkBadge?.getAttribute('aria-label')).toMatch(/1 TODO risk/i);

      // Symbol-jump pills live inside the on-demand hunk popover (closed by default)
      expect(screen.queryByTestId('hunk-jump-popover')).toBeNull();
      expect(container.querySelector('[data-pill-risk-tone="danger"]')).toBeNull();
      const hunkCounter = container.querySelector('[data-hunk-counter="true"]') as HTMLButtonElement;
      expect(hunkCounter).toBeTruthy();
      expect(hunkCounter.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(hunkCounter);
      expect(hunkCounter.getAttribute('aria-expanded')).toBe('true');

      const hunkPopover = screen.getByTestId('hunk-jump-popover');
      const pillBadge = hunkPopover.querySelector('[data-pill-risk-tone="danger"]');
      expect(pillBadge?.textContent).toContain('1 TODO');
      expect(pillBadge?.getAttribute('aria-label')).toMatch(/1 TODO risk/i);

      const minimapDiamond = container.querySelector('[data-minimap-risk-tone="danger"]');
      expect(minimapDiamond?.className).toContain('rotate-45');

      // File tree shows "1 TODO" (danger) for sampleFile and "1 open" (signal) for secondFile
      const todoFileBadge = container.querySelector('[data-file-risk-tone="danger"]');
      expect(todoFileBadge?.textContent).toContain('1 TODO');
      const openFileBadge = container.querySelector('[data-file-risk-tone="signal"]');
      expect(openFileBadge?.textContent).toContain('1 open');

      // Next Open Risk File button points to secondFile (0 TODOs) -> signal tone
      const nextCriticalBtn = screen.getByTestId('diff-next-critical-btn');
      expect(nextCriticalBtn.getAttribute('data-critical-tone')).toBe('signal');
      expect(nextCriticalBtn.className).toContain('--cc-signal-soft');
      expect(nextCriticalBtn.textContent).toContain('Next Open Risk File');
    });
  });

  describe('Round 5 Packet 3 — Split Fold Risk Counts, Mixed Hunk Labels & Boundary Tone', () => {
    it('renders "1 TODO · 1 check" (never collapsing checks into "2 TODO") on mixed TODO + check hunks', () => {
      const docWithMixedHunk = {
        ...SAMPLE_UNREAL_CL,
        files: [sampleFile],
        assumptions: [flaggedRisk, unverifiedRisk, verifiedRisk],
        changeMap: undefined,
      };

      const { container } = render(
        <ClarityTooltipProvider>
          <DiffBrowserView
            doc={docWithMixedHunk}
            activeFileId={sampleFile.id}
            checkedFileIds={new Set()}
            onJumpToConcept={vi.fn()}
            onJumpToQa={vi.fn()}
            onAskAboutCode={vi.fn()}
            onAddQaAtLine={vi.fn()}
          />
        </ClarityTooltipProvider>
      );

      const hunkBadge = container.querySelector('[data-hunk-risk-tone="danger"]');
      expect(hunkBadge?.textContent).toContain('1 TODO · 1 check');
      expect(hunkBadge?.textContent).not.toContain('2 TODO');

      // Hunk jump popover starts closed and exposes WCAG pill cues on demand
      expect(screen.queryByTestId('hunk-jump-popover')).toBeNull();
      expect(container.querySelector('[data-pill-risk-tone="danger"]')).toBeNull();
      const hunkCounter = container.querySelector('[data-hunk-counter="true"]') as HTMLButtonElement;
      expect(hunkCounter).toBeTruthy();
      expect(hunkCounter.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(hunkCounter);
      expect(hunkCounter.getAttribute('aria-expanded')).toBe('true');

      const hunkPopover = screen.getByTestId('hunk-jump-popover');
      const pillBadge = hunkPopover.querySelector('[data-pill-risk-tone="danger"]');
      expect(pillBadge?.textContent).toContain('1 TODO · 1 check');
      expect(pillBadge?.textContent).not.toContain('2 TODO');

      const fileBadge = container.querySelector('[data-file-risk-tone="danger"]');
      expect(fileBadge?.textContent).toContain('1 TODO · 1 open');
    });

    it('computeFoldedSplitRows computes real riskCount, todoRiskCount, and noteCount for folded split hunks', () => {
      const lines: CodeLine[] = [];
      for (let i = 1; i <= 20; i++) {
        lines.push({
          lineNumber: i,
          oldLineNumber: i,
          text: i === 15 ? '  bOutSuccess = SerializeDash(Ar);' : `  // line ${i}`,
          change: i === 15 ? 'added' : 'context',
        });
      }
      const splitRows = buildSplitRows(lines);
      const risksByLine = new Map<number, AssumptionItem[]>([
        [15, [flaggedRisk, unverifiedRisk, verifiedRisk]],
      ]);
      const qasByLine = new Map([
        [
          15,
          [
            {
              id: 'qa-split-1',
              question: 'Why serialize here?',
              askedBy: 'Reviewer',
              role: 'reviewer' as const,
              status: 'unanswered' as const,
              tags: [],
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        ],
      ]);

      const folded = computeFoldedSplitRows(splitRows, {
        risksByLine,
        qasByLine,
      });

      expect(folded.hiddenLineCount).toBeGreaterThan(0);
      const header = folded.headers.get(0);
      expect(header).toBeDefined();
      expect(header?.riskCount).toBe(2);
      expect(header?.todoRiskCount).toBe(1);
      expect(header?.noteCount).toBe(1);
    });

    it('DiffInspectorPane styles boundary-only files with amber signal (not red TODO) when 0 flagged assumptions exist', () => {
      render(
        <DiffInspectorPane
          activeFile={sampleFile}
          activeFileReviewed={false}
          canToggleFileReviewed={false}
          fileCriticalAssumptions={[]}
          allCriticalAssumptions={[]}
          fileCriticalBoundaries={[
            {
              id: 'bnd-only',
              from: 'ClientDash',
              to: 'ServerDash',
              protocol: 'Unreal RPC',
              riskNote: 'Changes bit-packed layout.',
              severity: 'high',
              fileIds: [sampleFile.id],
            },
          ]}
          allCriticalBoundaries={[
            {
              id: 'bnd-only',
              from: 'ClientDash',
              to: 'ServerDash',
              protocol: 'Unreal RPC',
              riskNote: 'Changes bit-packed layout.',
              severity: 'high',
              fileIds: [sampleFile.id],
            },
          ]}
          fileNotes={[]}
          relatedConcepts={[]}
          selectedLineNumber={null}
          showRightRail={true}
          mobilePane="inspector"
          onAskAboutCode={vi.fn()}
          onSelectCriticalRisk={vi.fn()}
          onSelectBoundary={vi.fn()}
          onSelectNote={vi.fn()}
          onJumpToQa={vi.fn()}
          onAddNoteForActiveFile={vi.fn()}
          onPeekConcept={vi.fn()}
        />
      );

      expect(screen.getByTestId('diff-critical-header-icon').getAttribute('data-tone')).toBe('signal');
      const openBadge = screen.getByTestId('diff-critical-open-badge');
      expect(openBadge.textContent).toBe('1');
      expect(openBadge.className).toContain('--cc-signal-soft');
      expect(openBadge.className).not.toContain('--cc-danger-soft');
    });
  });
});
