// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ClarityDocument } from '@shared/schema';
import { parseBundleQueryParam } from '@/lib/urlHash';
import { parseZtagOpenedDepotFiles } from '../server/vcsRunner';
import { deriveDefaultBundleName, runFromDiff } from '../cli/code-clarity';

function makePerforceDoc(): ClarityDocument {
  return {
    schemaVersion: '1.0',
    id: 'p4-cl-63104',
    title: 'Perforce CL #63104',
    summary: 'GAS parry rewind tuning.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    author: 'alex',
    vcs: {
      type: 'perforce',
      changelistId: 'CL #63104',
      repoName: 'dev_game_combat',
      stats: { filesChanged: 1, additions: 2, deletions: 1 },
    },
    files: [
      {
        id: 'file-parry-cpp',
        path: '//Vanguard/Main/Source/Vanguard/Combat/ParryGameplayAbility.cpp',
        language: 'cpp',
        status: 'modified',
        additions: 2,
        deletions: 1,
        lines: [
          { lineNumber: 10, oldLineNumber: 10, text: 'void ActivateAbility() {', change: 'context' },
          { lineNumber: 11, text: '  RecordParryWindow();', change: 'added' },
        ],
      },
    ],
    conceptProposals: [],
    concepts: [],
    traces: [],
    qa: [],
  };
}

describe('Perforce pending CL & deep-link helpers', () => {
  it('parses depotFile entries from p4 -ztag opened output and ignores non-depot or option-like paths', () => {
    const raw = [
      '... depotFile //Game/main/Source/Player.cpp',
      '... clientFile //ws/Source/Player.cpp',
      '... action edit',
      '',
      '... depotFile --malicious-flag',
      '... depotFile /etc/passwd',
      '... depotFile //Game/main/Source/Player.h',
      '... depotFile //Game/main/Source/Player.cpp',
    ].join('\n');
    expect(parseZtagOpenedDepotFiles(raw)).toEqual([
      '//Game/main/Source/Player.cpp',
      '//Game/main/Source/Player.h',
    ]);
  });

  it('parses ?bundle= URL query params safely and rejects traversal', () => {
    expect(parseBundleQueryParam('?bundle=cl-63104')).toBe('cl-63104.clarity.json');
    expect(parseBundleQueryParam('?bundle=cl-63104.clarity.json')).toBe('cl-63104.clarity.json');
    expect(parseBundleQueryParam('?foo=bar')).toBeNull();
    expect(parseBundleQueryParam('?bundle=../secret.clarity.json')).toBeNull();
    expect(parseBundleQueryParam('?bundle=sub/file.clarity.json')).toBeNull();
  });

  it('derives deterministic bundle filenames for P4 CLs and GitHub PRs', () => {
    const p4Doc = makePerforceDoc();
    expect(deriveDefaultBundleName(p4Doc)).toBe('cl-63104');
    expect(deriveDefaultBundleName(p4Doc, 'custom-name')).toBe('custom-name');

    const defaultP4Doc: ClarityDocument = {
      ...p4Doc,
      vcs: { ...p4Doc.vcs, changelistId: 'Pending Default CL' },
    };
    expect(deriveDefaultBundleName(defaultP4Doc)).toBe('p4-dev_game_combat-default');

    const prDoc: ClarityDocument = {
      ...p4Doc,
      vcs: { type: 'git', changelistId: 'PR #123', stats: p4Doc.vcs.stats },
    };
    expect(deriveDefaultBundleName(prDoc)).toBe('pr-123');
  });

  it('CLI from-diff imports a unified diff file with --auto-draft into a valid bundle', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-from-diff-'));
    try {
      const diffPath = path.join(tmpDir, 'sample.diff');
      const outPath = path.join(tmpDir, 'out.clarity.json');
      await fs.writeFile(
        diffPath,
        [
          '==== //Vanguard/Main/Source/Combat/Parry.cpp#2 (text) ====',
          '@@ -1,3 +1,4 @@',
          ' void Parry() {',
          '+  MaxRewindSeconds = 0.15f;',
          '   Commit();',
          ' }',
        ].join('\n'),
        'utf-8'
      );

      await runFromDiff([
        diffPath,
        '--vcs',
        'perforce',
        '--cl',
        'CL #9910',
        '--auto-draft',
        '-o',
        outPath,
      ]);

      const written = JSON.parse(await fs.readFile(outPath, 'utf-8')) as ClarityDocument;
      expect(written.vcs.type).toBe('perforce');
      expect(written.vcs.changelistId).toBe('CL #9910');
      expect(written.files.length).toBe(1);
      expect(written.changeMap).toBeDefined();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
