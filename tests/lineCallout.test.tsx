// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { CodeFile, CodeLine, TraceStep } from '@shared/schema';
import { LineCallout } from '@/components/code/LineCallout';
import { FlowCodePanel } from '@/components/flow/FlowCodePanel';
import { LineMetaBadges } from '@/components/debugger/LineMetaBadges';
import { TraceCodeRow } from '@/components/presentation/TraceCodeRow';
import { InlineAnnotationsSection } from '@/components/debugger/TraceEditorSubforms';

const sampleLines: CodeLine[] = [
  { lineNumber: 17, text: 'void UActionCMC::RequestDash(FVector Dir) {', change: 'context' },
  { lineNumber: 18, text: '  bWantsDash = true;', change: 'added' },
  { lineNumber: 19, text: '  PendingDashDirection = Dir.GetSafeNormal2D();', change: 'added' },
];

const sampleFile: CodeFile = {
  id: 'file-cmc',
  path: 'Source/ActionRPG/ActionCMC.cpp',
  language: 'cpp',
  status: 'modified',
  additions: 2,
  deletions: 0,
  lines: sampleLines,
};

const sampleStep: TraceStep = {
  id: 'step-1',
  title: 'Latch dash request',
  phase: 'Client Input',
  fileId: 'file-cmc',
  startLine: 18,
  endLine: 19,
  narrative: 'Latches bWantsDash and stores normalized direction.',
  whyThisMatters: 'Defers velocity mutation to CharacterMovement tick.',
  callStack: [],
  watches: [],
  inlineAnnotations: [
    { line: 18, label: 'bWantsDash = true', tone: 'mutated' },
    { line: 19, label: 'Quantized normal (48 bits)', tone: 'net' },
  ],
};

describe('LineCallout (replaces comment-style // walkthrough annotations)', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders semantic callout cards with line anchor and zero // comment prefix across all tones', () => {
    const cases = [
      { tone: 'info', expectedLabel: 'Note', text: 'Receipt #104 captured', line: 27 },
      { tone: 'mutated', expectedLabel: 'State', text: 'bWantsDash = true', line: 18 },
      { tone: 'warning', expectedLabel: 'Caution', text: 'Anti-cheat clamp', line: 68 },
      { tone: 'net', expectedLabel: 'Network', text: '1 bit when false', line: 53 },
      { tone: 'unknown-tone', expectedLabel: 'Note', text: 'Fallback note', line: 12 },
    ] as const;

    for (const tc of cases) {
      const { container, unmount } = render(
        <LineCallout label={tc.text} tone={tc.tone} lineNumber={tc.line} />
      );

      const note = screen.getByRole('note', {
        name: `${tc.expectedLabel} for line ${tc.line}: ${tc.text}`,
      });
      expect(note.getAttribute('data-callout-line')).toBe(String(tc.line));
      expect(note.getAttribute('aria-label')).toBe(
        `${tc.expectedLabel} for line ${tc.line}: ${tc.text}`
      );
      expect(note.textContent).toContain(tc.expectedLabel);
      expect(note.textContent).not.toContain(`L${tc.line}`);
      expect(note.textContent).toContain(tc.text);
      expect(note.textContent).not.toContain('//');
      expect(note.className).toContain('font-sans');
      expect(note.className).toContain('--cc-callout-bg');
      expect(note.getAttribute('data-callout-placement')).toBe('above');
      const caret = container.querySelector('[aria-hidden="true"].rotate-45');
      expect(caret).toBeTruthy();
      expect(caret?.className).toContain('-bottom-[4.5px]');

      unmount();
    }
  });

  it('renders walkthrough callouts in FlowCodePanel without // comment prefixes', () => {
    const { container } = render(
      <FlowCodePanel
        file={sampleFile}
        step={sampleStep}
        traceId="trace-1"
        contextMode="full"
        onChangeContextMode={() => {}}
        wrapLines={false}
        onToggleWrapLines={() => {}}
      />
    );

    const stateCallout = screen.getByRole('note', {
      name: 'State for line 18: bWantsDash = true',
    });
    const netCallout = screen.getByRole('note', {
      name: 'Network for line 19: Quantized normal (48 bits)',
    });

    expect(stateCallout.getAttribute('data-callout-line')).toBe('18');
    expect(stateCallout.getAttribute('aria-label')).toContain('for line 18');
    expect(stateCallout.textContent).toContain('State');
    expect(stateCallout.textContent).not.toContain('L18');
    expect(netCallout.getAttribute('data-callout-line')).toBe('19');
    expect(netCallout.getAttribute('aria-label')).toContain('for line 19');
    expect(netCallout.textContent).toContain('Network');
    expect(netCallout.textContent).not.toContain('L19');
    expect(container.textContent).not.toContain('// bWantsDash = true');
    expect(container.textContent).not.toContain('// Quantized normal');

    // Callout must appear ABOVE (before in DOM order) the code line it describes
    const line18Row = stateCallout.closest('[data-active-line="true"]');
    expect(line18Row).toBeTruthy();
    const line18Code = line18Row?.querySelector('.flex.items-stretch');
    expect(line18Code).toBeTruthy();
    expect(
      Boolean(stateCallout.compareDocumentPosition(line18Code!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);
  });

  it('renders walkthrough callouts in LineMetaBadges (unified and split) without // comment prefixes', () => {
    for (const variant of ['unified', 'split'] as const) {
      const { container, unmount } = render(
        <LineMetaBadges
          file={sampleFile}
          line={sampleLines[1]}
          annotation={{ label: 'bWantsDash = true', tone: 'mutated' }}
          isSelectedLine={false}
          variant={variant}
          onPeekRisk={vi.fn()}
          onPeekQa={vi.fn()}
          onAskAboutCode={vi.fn()}
          onOpenInlineQa={vi.fn()}
        />
      );

      const note = screen.getByRole('note', {
        name: 'State for line 18: bWantsDash = true',
      });
      expect(note.getAttribute('data-callout-line')).toBe('18');
      expect(note.getAttribute('aria-label')).toContain('for line 18');
      expect(note.textContent).not.toContain('L18');
      expect(container.textContent).not.toContain('// bWantsDash = true');
      unmount();
    }
  });

  it('renders walkthrough callouts in TraceCodeRow without // comment prefixes', () => {
    const { container } = render(
      <TraceCodeRow
        idx={1}
        line={sampleLines[1]}
        language="cpp"
        isInActiveRange={true}
        isPointerLine={true}
        isLaser={false}
        isActiveFocusLine={true}
        isDimmed={false}
        annotation={{ label: 'Anti-cheat clamp', tone: 'warning' }}
        onRowElementChange={() => {}}
        onFocusLine={() => {}}
        onToggleLaserLine={() => {}}
      />
    );

    const note = screen.getByRole('note', {
      name: 'Caution for line 18: Anti-cheat clamp',
    });
    expect(note.getAttribute('data-callout-line')).toBe('18');
    expect(note.getAttribute('aria-label')).toContain('for line 18');
    expect(note.textContent).toContain('Caution');
    expect(note.textContent).not.toContain('L18');
    expect(container.textContent).not.toContain('// Anti-cheat clamp');

    // Callout must appear ABOVE (before in DOM order) the code line it describes
    const codeStrip = container.querySelector('.flex.items-start.pr-4');
    expect(codeStrip).toBeTruthy();
    expect(
      Boolean(note.compareDocumentPosition(codeStrip!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);
  });

  it('presents Line Callouts with readable tone labels in the step editor while preserving schema values', () => {
    render(
      <InlineAnnotationsSection
        annotations={[{ line: 18, label: 'bWantsDash = true', tone: 'mutated' }]}
        keys={['k-1']}
        fileBounds={{ min: 1, max: 100 }}
        onAdd={vi.fn()}
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
      />
    );

    expect(screen.getByText('Line Callouts')).toBeTruthy();
    expect(document.querySelector('[data-section-badge="line-callouts"]')?.textContent).toBe('1');
    const select = screen.getByLabelText('Line callout 1 tone') as HTMLSelectElement;
    expect(select.value).toBe('mutated');
    const optionValues = Array.from(select.options).map((o) => ({
      value: o.value,
      label: o.textContent,
    }));
    expect(optionValues).toEqual([
      { value: 'info', label: 'Note' },
      { value: 'mutated', label: 'State' },
      { value: 'warning', label: 'Caution' },
      { value: 'net', label: 'Network' },
    ]);
  });
});
