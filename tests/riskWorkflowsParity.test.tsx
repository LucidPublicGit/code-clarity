// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { applyAutoDraft } from '@shared/autoDraft';
import { parseUnifiedDiff } from '@shared/diffParser';
import { buildReviewSummaryJson, formatReviewSummary } from '@shared/reviewSummary';
import { summarizeRiskDispositions } from '@shared/riskSemantics';
import type { AssumptionItem, ClarityDocument, CodeLine } from '@shared/schema';
import { validateClarityDocument } from '@shared/validate';
import { CommandPalette } from '@/components/CommandPalette';
import { ChangeMapSlide } from '@/components/presentation/DeckSlideViews';
import { TraceCodeRow } from '@/components/presentation/TraceCodeRow';
import { TraceStepSlide } from '@/components/presentation/TraceStepSlide';
import { SAMPLE_UNREAL_CL } from '@/data/sampleUnrealCl';

afterEach(() => {
  cleanup();
});

describe('Risk Workflows Parity — Presentation Mode, Review Exports, Sample CL & Auto-Draft', () => {
  describe('1. Presentation Mode (ChangeMapSlide)', () => {
    it('separates open TODO & Needs Check risks from Handled safeguards without painting verified items red', () => {
      const doc: ClarityDocument = {
        ...SAMPLE_UNREAL_CL,
        assumptions: [
          ...(SAMPLE_UNREAL_CL.assumptions ?? []),
          {
            id: 'asm-check-1',
            statement: 'Simulated proxies receive dash montage cues on packet loss.',
            category: 'networking',
            severity: 'high',
            ifViolated: 'Remote observers miss dash VFX.',
            guardOrMitigation: 'Verify RepNotify triggers on simulated proxies.',
            status: 'unverified',
            anchor: {
              fileId: 'file-action-cmc-cpp',
              filePath: 'ActionCharacterMovementComponent.cpp',
              startLine: 84,
              endLine: 94,
              label: 'ActionCharacterMovementComponent.cpp:84-94',
            },
          },
        ],
      };

      render(<ChangeMapSlide doc={doc} />);

      const risksTab = screen.getByRole('tab', { name: /Risks \(2 open\)/i });
      fireEvent.click(risksTab);

      const panel = screen.getByRole('tabpanel');

      // Open section shows action-first items with status-specific badges & mitigation headings
      expect(within(panel).getByText(/Action Needed \/ Open Risks \(2\)/i)).toBeTruthy();
      expect(within(panel).getByText(/high · TODO/i)).toBeTruthy();
      expect(within(panel).getByText(/Required Fix \(TODO\):/i)).toBeTruthy();
      expect(within(panel).getByText(/high · Needs Check/i)).toBeTruthy();
      expect(within(panel).getByText(/Guard \/ Check Needed:/i)).toBeTruthy();

      // Verified safeguards live in a separate positive section, never styled with danger tokens
      expect(within(panel).getByText(/Safeguards Handled in This Change \(3\)/i)).toBeTruthy();
      const handledBadges = within(panel).getAllByText(/· Handled$/i);
      expect(handledBadges).toHaveLength(3);
      for (const badge of handledBadges) {
        expect(badge.className).toContain('--cc-positive');
        expect(badge.className).not.toContain('--cc-danger');
      }
      expect(within(panel).getAllByText(/Handled in Changes:/i)).toHaveLength(3);
    });

    it('shows handled count in the Risks tab and a calm all-clear banner when no open risks remain', () => {
      const allHandledDoc: ClarityDocument = {
        ...SAMPLE_UNREAL_CL,
        assumptions: (SAMPLE_UNREAL_CL.assumptions ?? []).map((a) => ({
          ...a,
          status: 'verified',
        })),
      };

      render(<ChangeMapSlide doc={allHandledDoc} />);

      const risksTab = screen.getByRole('tab', { name: /Risks \(4 handled\)/i });
      fireEvent.click(risksTab);

      expect(screen.getByText(/No open TODOs or critical risks/i)).toBeTruthy();
      expect(screen.getByText(/All recorded risks are handled in this diff\./i)).toBeTruthy();
      expect(screen.getByText(/Safeguards Handled in This Change \(4\)/i)).toBeTruthy();
    });

    it('shows "No risks or assumptions recorded yet." when there are 0 assumptions', () => {
      const emptyAssumptionsDoc: ClarityDocument = {
        ...SAMPLE_UNREAL_CL,
        assumptions: [],
      };

      render(<ChangeMapSlide doc={emptyAssumptionsDoc} />);

      const risksTab = screen.getByRole('tab', { name: /Risks \(0\)/i });
      fireEvent.click(risksTab);

      const panel = screen.getByRole('tabpanel');
      expect(within(panel).getByText(/No risks or assumptions recorded yet\./i)).toBeTruthy();
      expect(within(panel).queryByText(/All recorded risks are handled in this diff\./i)).toBeNull();
    });

    it('uses "Needs Verification" heading when todoCount === 0 and needsCheckCount > 0', () => {
      const needsCheckOnlyDoc: ClarityDocument = {
        ...SAMPLE_UNREAL_CL,
        assumptions: [
          {
            id: 'asm-check-only',
            statement: 'Verify retry backoff cap under high packet loss.',
            category: 'networking',
            severity: 'high',
            ifViolated: 'Excessive retry traffic.',
            guardOrMitigation: 'Inspect exponential backoff clamp.',
            status: 'unverified',
          },
        ],
      };

      render(<ChangeMapSlide doc={needsCheckOnlyDoc} />);

      const risksTab = screen.getByRole('tab', { name: /Risks \(1 open\)/i });
      fireEvent.click(risksTab);

      const panel = screen.getByRole('tabpanel');
      expect(within(panel).getByText(/Needs Verification \(1\)/i)).toBeTruthy();
      expect(within(panel).queryByText(/Action Needed \/ Open Risks/i)).toBeNull();
    });

    it('includes medium and low unverified (Needs Check) items in the open list and tab count', () => {
      const docWithMediumAndLowChecks: ClarityDocument = {
        ...SAMPLE_UNREAL_CL,
        assumptions: [
          ...(SAMPLE_UNREAL_CL.assumptions ?? []),
          {
            id: 'asm-med-check',
            statement: 'Dash cooldown timer respects time dilation changes.',
            category: 'state',
            severity: 'medium',
            ifViolated: 'Cooldown drifts during slow-mo.',
            guardOrMitigation: 'Verify timer uses world delta seconds.',
            status: 'unverified',
          },
          {
            id: 'asm-low-check',
            statement: 'Debug draw logs stay compiled out in shipping builds.',
            category: 'performance',
            severity: 'low',
            ifViolated: 'Minor log noise in non-shipping builds.',
            guardOrMitigation: 'Verify #if !UE_BUILD_SHIPPING guard.',
            status: 'unverified',
          },
        ],
      };

      render(<ChangeMapSlide doc={docWithMediumAndLowChecks} />);

      // 1 flagged (asm-2) + 1 medium unverified + 1 low unverified = 3 open
      const risksTab = screen.getByRole('tab', { name: /Risks \(3 open\)/i });
      fireEvent.click(risksTab);

      const panel = screen.getByRole('tabpanel');
      expect(within(panel).getByText(/Action Needed \/ Open Risks \(3\)/i)).toBeTruthy();
      expect(within(panel).getByText(/high · TODO/i)).toBeTruthy();
      expect(within(panel).getByText(/medium · Needs Check/i)).toBeTruthy();
      expect(within(panel).getByText(/low · Needs Check/i)).toBeTruthy();
      expect(
        within(panel).getByText(/Dash cooldown timer respects time dilation changes\./i)
      ).toBeTruthy();
      expect(
        within(panel).getByText(/Debug draw logs stay compiled out in shipping builds\./i)
      ).toBeTruthy();

      // Handled section container uses calm receding surface background
      const handledHeading = within(panel).getByText(/Safeguards Handled in This Change \(3\)/i);
      const handledSection = handledHeading.closest('.rounded-xl');
      expect(handledSection?.className).toContain('bg-[var(--cc-bg-surface)]');
      expect(handledSection?.className).not.toContain('bg-[var(--cc-positive-soft)]');
    });
  });

  describe('1b. Presentation Mode (TraceCodeRow & TraceStepSlide)', () => {
    const sampleLine: CodeLine = {
      lineNumber: 42,
      text: '  bOutSuccess = true;',
      change: 'added',
    };

    it('TraceCodeRow renders action-first status-aware pills and never paints verified safeguards red', () => {
      const risks: AssumptionItem[] = [
        {
          id: 'r-verified-high',
          statement: 'Dash speed is clamped to MaxDashSpeed.',
          category: 'state',
          severity: 'high',
          ifViolated: 'Speed spikes on steep ramps.',
          guardOrMitigation: 'FMath::Clamp applied on line 42.',
          status: 'verified',
        },
        {
          id: 'r-unverified-med',
          statement: 'Replayed move restores saved dash direction.',
          category: 'networking',
          severity: 'medium',
          ifViolated: 'Minor client correction jitter.',
          guardOrMitigation: 'Check SetMoveFor replay path.',
          status: 'unverified',
        },
        {
          id: 'r-flagged-high',
          statement: 'bOutSuccess is currently missing assignment.',
          category: 'networking',
          severity: 'high',
          ifViolated: 'NetSerialize fails silently.',
          guardOrMitigation: 'TODO: set bOutSuccess = true.',
          status: 'flagged',
        },
      ];

      const { container } = render(
        <TraceCodeRow
          idx={0}
          line={sampleLine}
          language="cpp"
          isInActiveRange={true}
          isPointerLine={true}
          isLaser={false}
          isActiveFocusLine={true}
          isDimmed={false}
          risks={risks}
          onRowElementChange={() => {}}
          onFocusLine={() => {}}
          onToggleLaserLine={() => {}}
        />
      );

      const pills = Array.from(container.querySelectorAll<HTMLElement>('[data-line-risk]'));
      expect(pills.map((el) => el.dataset.lineRisk)).toEqual([
        'r-flagged-high',
        'r-unverified-med',
        'r-verified-high',
      ]);

      // Flagged high -> High · TODO with danger styling
      expect(pills[0].textContent).toContain('High · TODO');
      expect(pills[0].className).toContain('--cc-danger');
      expect(pills[0].getAttribute('aria-label')).toContain('Action Needed (TODO)');

      // Unverified medium -> Med · Check with signal styling
      expect(pills[1].textContent).toContain('Med · Check');
      expect(pills[1].className).toContain('--cc-signal');
      expect(pills[1].getAttribute('aria-label')).toContain('Needs Check');

      // Verified high -> Handled with calm positive styling, never danger
      expect(pills[2].textContent).toContain('Handled');
      expect(pills[2].textContent).not.toContain('High Risk');
      expect(pills[2].className).toContain('--cc-positive');
      expect(pills[2].className).not.toContain('--cc-danger');
      expect(pills[2].getAttribute('aria-label')).toContain('Handled in Diff');
    });

    it('TraceStepSlide header splits open TODO/Check counts from calm Handled counts', () => {
      const trace = SAMPLE_UNREAL_CL.traces[0];
      const step = trace.steps[0];
      const file = SAMPLE_UNREAL_CL.files.find((f) => f.id === step.fileId) ?? SAMPLE_UNREAL_CL.files[0];

      // Build a doc whose anchored risks on this file are 1 flagged + 2 verified
      const mixedDoc: ClarityDocument = {
        ...SAMPLE_UNREAL_CL,
        assumptions: [
          {
            id: 'step-flagged',
            statement: 'Missing validation guard.',
            category: 'state',
            severity: 'high',
            ifViolated: 'Invalid state.',
            guardOrMitigation: 'TODO: add check.',
            status: 'flagged',
            anchor: {
              fileId: file.id,
              filePath: file.path,
              startLine: step.startLine,
            },
          },
          {
            id: 'step-verified-1',
            statement: 'Verified null check.',
            category: 'lifetime',
            severity: 'high',
            ifViolated: 'Null deref.',
            guardOrMitigation: 'Checked in diff.',
            status: 'verified',
            anchor: {
              fileId: file.id,
              filePath: file.path,
              startLine: step.startLine,
            },
          },
        ],
      };

      const { container, rerender } = render(
        <TraceStepSlide
          doc={mixedDoc}
          trace={trace}
          step={step}
          file={file}
          spotlightEnabled={false}
          laserLine={null}
          onToggleLaserLine={() => {}}
          onClearLaser={() => {}}
          onJumpToRef={() => {}}
          onPeekBranch={() => {}}
        />
      );

      const openPill = container.querySelector<HTMLElement>('[data-slide-open-risks]');
      const handledPill = container.querySelector<HTMLElement>('[data-slide-handled-risks]');
      expect(openPill?.textContent).toContain('1 TODO in file');
      expect(openPill?.className).toContain('--cc-danger');
      expect(handledPill?.textContent).toContain('1 Handled in file');
      expect(handledPill?.className).toContain('--cc-positive');
      expect(handledPill?.className).not.toContain('--cc-danger');

      // When only verified safeguards are anchored, no red danger pill is shown
      const handledOnlyDoc: ClarityDocument = {
        ...mixedDoc,
        assumptions: mixedDoc.assumptions?.filter((a) => a.status === 'verified'),
      };

      rerender(
        <TraceStepSlide
          doc={handledOnlyDoc}
          trace={trace}
          step={step}
          file={file}
          spotlightEnabled={false}
          laserLine={null}
          onToggleLaserLine={() => {}}
          onClearLaser={() => {}}
          onJumpToRef={() => {}}
          onPeekBranch={() => {}}
        />
      );

      expect(container.querySelector('[data-slide-open-risks]')).toBeNull();
      const handledOnlyPill = container.querySelector<HTMLElement>('[data-slide-handled-risks]');
      expect(handledOnlyPill?.textContent).toContain('1 Handled in file');
      expect(handledOnlyPill?.className).toContain('--cc-positive');
      expect(handledOnlyPill?.className).not.toContain('--cc-danger');
    });
  });

  describe('2. Review Summary Exports (github, slack, swarm & JSON)', () => {
    const docWithMixedRisks: ClarityDocument = {
      ...SAMPLE_UNREAL_CL,
      assumptions: [
        ...(SAMPLE_UNREAL_CL.assumptions ?? []),
        {
          id: 'asm-check-2',
          statement: 'DashDirection rejects zero-length input before burning cooldown.',
          category: 'state',
          severity: 'high',
          ifViolated: 'Player wastes cooldown on zero vector.',
          guardOrMitigation: 'Verify SizeSquared2D() guard in RequestDash().',
          status: 'unverified',
          anchor: {
            fileId: 'file-action-cmc-cpp',
            filePath: 'ActionCharacterMovementComponent.cpp',
            startLine: 15,
            label: 'ActionCharacterMovementComponent.cpp:15',
          },
        },
      ],
    };

    const baseParams = {
      doc: docWithMixedRisks,
      checkedFileIds: new Set(['file-action-cmc-h']),
      checkedConceptIds: new Set(['concept-ue-prediction']),
      reviewerNotes: 'Please fix bOutSuccess before submit.',
      verdict: 'needs-changes' as const,
    };

    it('preserves headings and surfaces TODO vs Needs Check, mitigations, and handled counts in GitHub format', () => {
      const md = formatReviewSummary({ ...baseParams, format: 'github' });
      expect(md).toContain('#### ⚠️ Flagged / Unverified Assumptions');
      expect(md).toContain('**Handled Risks in Diff:** 3/5 verified');
      expect(md).toContain('— *TODO*');
      expect(md).toContain('*Required Fix (TODO):*');
      expect(md).toContain('— *Needs Check*');
      expect(md).toContain('*Guard / Check Needed:* Verify SizeSquared2D() guard in RequestDash().');
    });

    it('preserves headings and surfaces TODO vs Needs Check, mitigations, and handled counts in Swarm format', () => {
      const swarm = formatReviewSummary({ ...baseParams, format: 'swarm' });
      expect(swarm).toContain('High-Severity / Flagged Assumptions:');
      expect(swarm).toContain('Risks Handled in Diff: 3/5 verified');
      expect(swarm).toContain('(TODO)');
      expect(swarm).toContain('Required Fix (TODO):');
      expect(swarm).toContain('(Needs Check)');
      expect(swarm).toContain('Guard / Check Needed — Note: Verify SizeSquared2D() guard in RequestDash().');
    });

    it('preserves headings and surfaces TODO vs Needs Check, mitigations, and handled counts in Slack format', () => {
      const slack = formatReviewSummary({ ...baseParams, format: 'slack' });
      expect(slack).toContain('*Flagged / Unverified Risks:*');
      expect(slack).toContain('• Risks: 2 open (1 TODO, 1 to check) · 3 handled in diff');
      expect(slack).toContain('— _TODO_');
      expect(slack).toContain('Required Fix (TODO):');
      expect(slack).toContain('— _Needs Check_');
      expect(slack).toContain('Guard / Check Needed: Verify SizeSquared2D() guard in RequestDash().');
    });

    it('keeps buildReviewSummaryJson backward-compatible while surfacing handled count', () => {
      const json = buildReviewSummaryJson(baseParams);
      expect(json.risks).toEqual({
        flagged: 1,
        unverified: 1,
        handled: 3,
        total: 5,
      });
    });
  });

  describe('3. Sample CL (SAMPLE_UNREAL_CL) & Auto-Draft Semantics', () => {
    it('SAMPLE_UNREAL_CL has 1 open TODO (asm-2), 3 handled safeguards, and passes v1.0 schema validation', () => {
      const summary = summarizeRiskDispositions(SAMPLE_UNREAL_CL.assumptions);
      expect(summary.total).toBe(4);
      expect(summary.todoCount).toBe(1);
      expect(summary.openCriticalCount).toBe(1);
      expect(summary.handledCount).toBe(3);

      const asm2 = SAMPLE_UNREAL_CL.assumptions?.find((a) => a.id === 'asm-2');
      expect(asm2?.status).toBe('flagged');
      expect(asm2?.statement).toMatch(/currently missing/i);
      expect(asm2?.guardOrMitigation).toMatch(/TODO before submit/i);

      for (const id of ['asm-1', 'asm-3', 'asm-4']) {
        const item = SAMPLE_UNREAL_CL.assumptions?.find((a) => a.id === id);
        expect(item?.status).toBe('verified');
      }

      const validation = validateClarityDocument(SAMPLE_UNREAL_CL);
      expect(validation.valid).toBe(true);
      expect(validation.errors).toEqual([]);
    });

    it('applyAutoDraft produces check-oriented guardOrMitigation text for unverified heuristic assumptions', () => {
      const diff = [
        'diff --git a/src/net/move.cpp b/src/net/move.cpp',
        '--- a/src/net/move.cpp',
        '+++ b/src/net/move.cpp',
        '@@ -1,2 +1,5 @@',
        ' void PackMove() {',
        '+  const auto* data = static_cast<const FMove*>(ptr);',
        '+  data->NetSerialize(Ar, Map, bOk);',
        ' }',
      ].join('\n');

      const { doc } = applyAutoDraft(parseUnifiedDiff(diff), { now: '2026-12-23T00:00:00Z' });
      expect((doc.assumptions ?? []).length).toBeGreaterThanOrEqual(2);
      for (const asm of doc.assumptions ?? []) {
        expect(asm.status).toBe('unverified');
        expect(asm.guardOrMitigation).toMatch(/^Check in diff:/);
      }
    });
  });

  describe('4. CommandPalette Risk Disposition Badges & Action-First Ordering', () => {
    it('sorts risks action-first, recedes handled high-severity safeguards in positive tone, and indexes status keywords', () => {
      const doc: ClarityDocument = {
        ...SAMPLE_UNREAL_CL,
        assumptions: [
          {
            id: 'cp-handled-high',
            statement: 'Handled high-severity safeguard in palette',
            category: 'security',
            severity: 'high',
            ifViolated: 'Auth bypass.',
            guardOrMitigation: 'Enforced in middleware.',
            status: 'verified',
          },
          {
            id: 'cp-check-med',
            statement: 'Needs check medium invariant in palette',
            category: 'state',
            severity: 'medium',
            ifViolated: 'Stale cache.',
            guardOrMitigation: 'Confirm TTL.',
            status: 'unverified',
          },
          {
            id: 'cp-todo-high',
            statement: 'Flagged high TODO risk in palette',
            category: 'networking',
            severity: 'high',
            ifViolated: 'Packet drop.',
            guardOrMitigation: 'Add retry guard.',
            status: 'flagged',
          },
        ],
      };

      render(
        <CommandPalette
          open
          doc={doc}
          onClose={vi.fn()}
          onJumpToFile={vi.fn()}
          onJumpToTraceStep={vi.fn()}
          onJumpToConcept={vi.fn()}
          onJumpToQa={vi.fn()}
          onOpenTab={vi.fn()}
          onOpenPresentation={vi.fn()}
          onOpenAi={vi.fn()}
        />
      );

      // Empty initial view is curated (Quick Actions, Files, Concepts) — risks appear on search
      expect(screen.queryByText('Flagged high TODO risk in palette')).toBeNull();

      const searchInput = screen.getByRole('combobox');
      fireEvent.change(searchInput, { target: { value: 'palette' } });

      const todoItem = screen.getByText('Flagged high TODO risk in palette');
      const checkItem = screen.getByText('Needs check medium invariant in palette');
      const handledItem = screen.getByText('Handled high-severity safeguard in palette');

      // Action-first order in DOM: TODO -> Needs Check -> Handled
      expect(
        todoItem.compareDocumentPosition(checkItem) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(
        checkItem.compareDocumentPosition(handledItem) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();

      // Disposition badges reflect status + severity and handled recedes in positive tone
      const todoBadge = screen.getByText('TODO · High');
      expect(todoBadge.getAttribute('style')).toContain('var(--cc-danger)');

      const checkBadge = screen.getByText('Needs Check · Medium');
      expect(checkBadge.getAttribute('style')).toContain('var(--cc-signal)');

      const handledBadge = screen.getByText('Handled · High');
      expect(handledBadge.getAttribute('style')).toContain('var(--cc-positive)');
      expect(handledBadge.getAttribute('style')).not.toContain('var(--cc-danger)');

      // Typing "handled" filters immediately via disposition keywords
      fireEvent.change(searchInput, { target: { value: 'handled' } });
      expect(screen.getByText('Handled high-severity safeguard in palette')).toBeTruthy();
      expect(screen.queryByText('Flagged high TODO risk in palette')).toBeNull();
    });
  });
});
