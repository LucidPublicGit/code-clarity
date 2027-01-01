import { describe, expect, it } from 'vitest';
import {
  inferFileCategory,
  inferLanguage,
  parseUnifiedDiff,
} from '@shared/diffParser';
import { validateClarityDocument } from '@shared/validate';

describe('inferLanguage', () => {
  it('maps common source and shader extensions correctly', () => {
    expect(inferLanguage('Source/Actor.cpp')).toBe('cpp');
    expect(inferLanguage('Source/Actor.h')).toBe('cpp');
    expect(inferLanguage('Source/Actor.hpp')).toBe('cpp');
    expect(inferLanguage('src/app.ts')).toBe('typescript');
    expect(inferLanguage('src/App.tsx')).toBe('typescript');
    expect(inferLanguage('scripts/build.py')).toBe('python');
    expect(inferLanguage('crates/core/src/lib.rs')).toBe('rust');
    expect(inferLanguage('Shaders/Lighting.usf')).toBe('cpp');
    expect(inferLanguage('Shaders/Common.ush')).toBe('cpp');
    expect(inferLanguage('Shaders/Post.hlsl')).toBe('cpp');
    expect(inferLanguage('cmd/server/main.go')).toBe('go');
    expect(inferLanguage('config/settings.json')).toBe('json');
    expect(inferLanguage('scripts/deploy.sh')).toBe('bash');
  });

  it('strips Perforce revision suffixes and handles uppercase extensions', () => {
    expect(inferLanguage('//Depot/Engine/Source/Tick.cpp#14')).toBe('cpp');
    expect(inferLanguage('src/Utils.TS')).toBe('typescript');
    expect(inferLanguage('Shaders/Sky.USF#3')).toBe('cpp');
  });

  it('falls back to plaintext for unknown or missing extensions', () => {
    expect(inferLanguage('assets/data.unknownext')).toBe('plaintext');
    expect(inferLanguage('Makefile')).toBe('plaintext');
    expect(inferLanguage('README')).toBe('plaintext');
  });
});

describe('inferFileCategory', () => {
  it('classifies test files', () => {
    expect(inferFileCategory('tests/diffParser.test.ts')).toBe('test');
    expect(inferFileCategory('src/components/Button.spec.tsx')).toBe('test');
    expect(inferFileCategory('src/__tests__/parser.ts')).toBe('test');
    expect(inferFileCategory('Engine/Source/Automation/NetSpec.cpp')).toBe('test');
    expect(inferFileCategory('test/unit/cache.py')).toBe('test');
  });

  it('classifies config files', () => {
    expect(inferFileCategory('package.json')).toBe('config');
    expect(inferFileCategory('.github/workflows/ci.yml')).toBe('config');
    expect(inferFileCategory('Config/DefaultEngine.ini')).toBe('config');
    expect(inferFileCategory('Source/MyGame/MyGame.Build.cs')).toBe('config');
    expect(inferFileCategory('MyGame.uproject')).toBe('config');
    expect(inferFileCategory('Cargo.toml')).toBe('config');
  });

  it('classifies wiring files', () => {
    expect(inferFileCategory('Source/Net/Replication.h')).toBe('wiring');
    expect(inferFileCategory('Source/Net/Replication.hpp')).toBe('wiring');
    expect(inferFileCategory('src/types/global.d.ts')).toBe('wiring');
    expect(inferFileCategory('Source/Core/CoreModule.cpp')).toBe('wiring');
    expect(inferFileCategory('src/components/index.ts')).toBe('wiring');
    expect(inferFileCategory('server/routes/api.ts')).toBe('wiring');
    expect(inferFileCategory('src/registerPlugins.ts')).toBe('wiring');
  });

  it('classifies core implementation files', () => {
    expect(inferFileCategory('Source/Net/ReplicationGraph.cpp')).toBe('core');
    expect(inferFileCategory('src/lib/traceGenerator.ts')).toBe('core');
    expect(inferFileCategory('crates/engine/src/scheduler.rs')).toBe('core');
  });
});

describe('parseUnifiedDiff', () => {
  it('parses a multi-file git diff with modified, added, deleted, and renamed files', () => {
    const gitDiff = [
      'diff --git a/src/engine/Physics.cpp b/src/engine/Physics.cpp',
      'index 1111111..2222222 100644',
      '--- a/src/engine/Physics.cpp',
      '+++ b/src/engine/Physics.cpp',
      '@@ -10,4 +10,5 @@ void StepPhysics(float dt) {',
      '   const float clamped = ClampDt(dt);',
      '-  Integrate(clamped);',
      '+  IntegrateVelocity(clamped);',
      '+  ResolveCollisions(clamped);',
      '   SyncTransforms();',
      '@@ -40,3 +41,4 @@ void ResetPhysics() {',
      '   Bodies.clear();',
      '+  Contacts.clear();',
      ' }',
      'diff --git a/src/engine/NewSolver.h b/src/engine/NewSolver.h',
      'new file mode 100644',
      'index 0000000..3333333',
      '--- /dev/null',
      '+++ b/src/engine/NewSolver.h',
      '@@ -0,0 +1,2 @@',
      '+#pragma once',
      '+void ResolveCollisions(float dt);',
      'diff --git a/src/engine/OldSolver.cpp b/src/engine/OldSolver.cpp',
      'deleted file mode 100644',
      'index 4444444..0000000',
      '--- a/src/engine/OldSolver.cpp',
      '+++ /dev/null',
      '@@ -1,2 +0,0 @@',
      '-void LegacySolve() {}',
      '-void LegacyReset() {}',
      'diff --git a/src/engine/OldName.ts b/src/engine/NewName.ts',
      'similarity index 90%',
      'rename from src/engine/OldName.ts',
      'rename to src/engine/NewName.ts',
      '@@ -1,2 +1,2 @@',
      '-export const oldFlag = false;',
      '+export const newFlag = true;',
    ].join('\n');

    const doc = parseUnifiedDiff(gitDiff);

    expect(doc.schemaVersion).toBe('1.0');
    expect(doc.vcs.type).toBe('git');
    expect(doc.vcs.changelistId).toBe('GIT-DIFF');
    expect(doc.files).toHaveLength(4);

    // 1. Modified file with two hunks
    const physics = doc.files[0];
    expect(physics.path).toBe('src/engine/Physics.cpp');
    expect(physics.status).toBe('modified');
    expect(physics.language).toBe('cpp');
    expect(physics.category).toBe('core');
    expect(physics.additions).toBe(3);
    expect(physics.deletions).toBe(1);
    expect(physics.lines).toEqual([
      { lineNumber: 10, oldLineNumber: 10, text: '  const float clamped = ClampDt(dt);', change: 'context' },
      { lineNumber: 11, oldLineNumber: 11, text: '  Integrate(clamped);', change: 'removed' },
      { lineNumber: 11, text: '  IntegrateVelocity(clamped);', change: 'added' },
      { lineNumber: 12, text: '  ResolveCollisions(clamped);', change: 'added' },
      { lineNumber: 13, oldLineNumber: 12, text: '  SyncTransforms();', change: 'context' },
      { lineNumber: 41, oldLineNumber: 40, text: '  Bodies.clear();', change: 'context' },
      { lineNumber: 42, text: '  Contacts.clear();', change: 'added' },
      { lineNumber: 43, oldLineNumber: 41, text: '}', change: 'context' },
    ]);

    // 2. Added header file
    const added = doc.files[1];
    expect(added.path).toBe('src/engine/NewSolver.h');
    expect(added.status).toBe('added');
    expect(added.category).toBe('wiring');
    expect(added.additions).toBe(2);
    expect(added.deletions).toBe(0);

    // 3. Deleted file
    const deleted = doc.files[2];
    expect(deleted.path).toBe('src/engine/OldSolver.cpp');
    expect(deleted.status).toBe('deleted');
    expect(deleted.additions).toBe(0);
    expect(deleted.deletions).toBe(2);

    // 4. Renamed file
    const renamed = doc.files[3];
    expect(renamed.path).toBe('src/engine/NewName.ts');
    expect(renamed.status).toBe('renamed');
    expect(renamed.language).toBe('typescript');
    expect(renamed.additions).toBe(1);
    expect(renamed.deletions).toBe(1);

    // Aggregate VCS stats
    expect(doc.vcs.stats).toEqual({
      filesChanged: 4,
      additions: 6,
      deletions: 4,
    });

    // Auto-seeded walkthrough trace & QA
    expect(doc.traces).toHaveLength(1);
    expect(doc.traces[0].steps).toHaveLength(4);
    expect(doc.qa).toHaveLength(1);
    expect(doc.conceptProposals).toHaveLength(1);
  });

  it('parses Perforce p4 describe -du headers and extracts CL preamble metadata', () => {
    const p4Describe = [
      'Change 48219 by alice@ws on 2025/05/01 14:22:00',
      '',
      '\tFix replication lag spike on fast-moving actors',
      '\tAdds velocity-weighted priority boost.',
      '',
      'Affected files ...',
      '',
      '... //Depot/Path/File.cpp#12 edit',
      '... //Depot/Path/File.h#5 edit',
      '',
      'Differences ...',
      '',
      '==== //Depot/Path/File.cpp#12 (text) ====',
      '@@ -100,3 +100,4 @@ void UpdatePriority() {',
      '   float score = BaseScore;',
      '+  score += Velocity.Size() * 0.25f;',
      '   ApplyScore(score);',
      ' }',
      '==== //Depot/Path/File.h#5 (text) ====',
      '@@ -20,2 +20,3 @@ struct FRepState {',
      '   float BaseScore = 1.0f;',
      '+  float VelocityWeight = 0.25f;',
      ' };',
    ].join('\n');

    const doc = parseUnifiedDiff(p4Describe);

    expect(doc.vcs.type).toBe('perforce');
    expect(doc.vcs.changelistId).toBe('CL #48219');
    expect(doc.author).toBe('alice');
    expect(doc.title).toBe('Perforce Changelist 48219');
    expect(doc.vcs.commitMessage).toContain('Fix replication lag spike');
    expect(doc.vcs.commitMessage).not.toContain('Affected files');
    expect(doc.vcs.commitMessage).not.toContain('Differences ...');

    expect(doc.files).toHaveLength(2);
    expect(doc.files[0].path).toBe('//Depot/Path/File.cpp');
    expect(doc.files[0].language).toBe('cpp');
    expect(doc.files[0].category).toBe('core');
    expect(doc.files[0].additions).toBe(1);
    expect(doc.files[0].deletions).toBe(0);
    expect(doc.files[0].lines[1]).toEqual({
      lineNumber: 101,
      text: '  score += Velocity.Size() * 0.25f;',
      change: 'added',
    });

    expect(doc.files[1].path).toBe('//Depot/Path/File.h');
    expect(doc.files[1].category).toBe('wiring');
    expect(doc.files[1].additions).toBe(1);
  });

  it('parses standalone unified diffs without diff --git headers', () => {
    const standalone = [
      '--- a/scripts/sync.py\t2025-05-01 10:00:00',
      '+++ b/scripts/sync.py\t2025-05-01 10:05:00',
      '@@ -5,3 +5,4 @@ def run():',
      ' def run():',
      '-    return False',
      '+    print("syncing")',
      '+    return True',
    ].join('\n');

    const doc = parseUnifiedDiff(standalone);

    expect(doc.vcs.type).toBe('diff');
    expect(doc.vcs.changelistId).toBe('IMPORTED');
    expect(doc.files).toHaveLength(1);

    const file = doc.files[0];
    expect(file.path).toBe('scripts/sync.py');
    expect(file.language).toBe('python');
    expect(file.additions).toBe(2);
    expect(file.deletions).toBe(1);
    expect(file.lines).toEqual([
      { lineNumber: 5, oldLineNumber: 5, text: 'def run():', change: 'context' },
      { lineNumber: 6, oldLineNumber: 6, text: '    return False', change: 'removed' },
      { lineNumber: 6, text: '    print("syncing")', change: 'added' },
      { lineNumber: 7, text: '    return True', change: 'added' },
    ]);
  });

  it('falls back to a single snippet file when given raw code with no diff headers', () => {
    const rawCode = [
      'int ComputeHash(int x) {',
      '  return x * 2654435761u;',
      '}',
    ].join('\r\n');

    const doc = parseUnifiedDiff(rawCode);

    expect(doc.vcs.type).toBe('diff');
    expect(doc.files).toHaveLength(1);

    const snippet = doc.files[0];
    expect(snippet.id).toBe('file-snippet-1');
    expect(snippet.path).toBe('Snippet.cpp');
    expect(snippet.language).toBe('cpp');
    expect(snippet.status).toBe('added');
    expect(snippet.additions).toBe(3);
    expect(snippet.deletions).toBe(0);
    expect(snippet.lines).toEqual([
      { lineNumber: 1, text: 'int ComputeHash(int x) {', change: 'added' },
      { lineNumber: 2, text: '  return x * 2654435761u;', change: 'added' },
      { lineNumber: 3, text: '}', change: 'added' },
    ]);
  });

  it('respects explicit metadata overrides passed via options', () => {
    const diff = [
      'diff --git a/src/index.ts b/src/index.ts',
      '@@ -1,1 +1,2 @@',
      ' export const a = 1;',
      '+export const b = 2;',
    ].join('\n');

    const doc = parseUnifiedDiff(diff, {
      vcsType: 'perforce',
      changelistId: 'CL #99999',
      title: 'Custom Review Title',
      author: 'bob',
      repoName: 'game-core',
      branchOrStream: '//Main/Dev',
    });

    expect(doc.vcs.type).toBe('perforce');
    expect(doc.vcs.changelistId).toBe('CL #99999');
    expect(doc.title).toBe('Custom Review Title');
    expect(doc.author).toBe('bob');
    expect(doc.vcs.repoName).toBe('game-core');
    expect(doc.vcs.branchOrStream).toBe('//Main/Dev');
  });

  it('splits multi-file standalone unified diffs without diff --git headers into separate CodeFile objects', () => {
    const multiStandalone = [
      '--- a/src/alpha.ts\t2026-01-01 10:00:00',
      '+++ b/src/alpha.ts\t2026-01-01 10:01:00',
      '@@ -1,2 +1,3 @@',
      ' export const a = 1;',
      '+export const a2 = 2;',
      ' export const endA = true;',
      '--- a/src/beta.ts\t2026-01-01 10:00:00',
      '+++ b/src/beta.ts\t2026-01-01 10:02:00',
      '@@ -10,2 +10,2 @@',
      '-export const b = "old";',
      '+export const b = "new";',
      ' export const endB = true;',
      '--- /dev/null\t2026-01-01 10:00:00',
      '+++ b/src/gamma.ts\t2026-01-01 10:03:00',
      '@@ -0,0 +1,2 @@',
      '+export const gamma = 3;',
      '+export const delta = 4;',
    ].join('\n');

    const doc = parseUnifiedDiff(multiStandalone);

    expect(doc.files).toHaveLength(3);
    expect(doc.files.map((f) => ({ path: f.path, status: f.status }))).toEqual([
      { path: 'src/alpha.ts', status: 'modified' },
      { path: 'src/beta.ts', status: 'modified' },
      { path: 'src/gamma.ts', status: 'added' },
    ]);
    expect(doc.files[0].additions).toBe(1);
    expect(doc.files[0].deletions).toBe(0);
    expect(doc.files[1].additions).toBe(1);
    expect(doc.files[1].deletions).toBe(1);
    expect(doc.files[2].additions).toBe(2);
    expect(doc.files[2].deletions).toBe(0);
    expect(validateClarityDocument(doc).valid).toBe(true);
  });

  it('assigns lineNumber >= 1 for deleted files (@@ -1,2 +0,0 @@) and passes schema validation', () => {
    const deletedDiff = [
      'diff --git a/src/legacy/Deprecated.cpp b/src/legacy/Deprecated.cpp',
      'deleted file mode 100644',
      'index 4444444..0000000',
      '--- a/src/legacy/Deprecated.cpp',
      '+++ /dev/null',
      '@@ -1,2 +0,0 @@',
      '-void LegacySolve() {}',
      '-void LegacyReset() {}',
    ].join('\n');

    const doc = parseUnifiedDiff(deletedDiff);

    expect(doc.files).toHaveLength(1);
    const deleted = doc.files[0];
    expect(deleted.status).toBe('deleted');
    expect(deleted.lines.map((l) => l.lineNumber)).toEqual([1, 2]);
    expect(deleted.lines.every((l) => l.lineNumber >= 1)).toBe(true);
    expect(deleted.lines.map((l) => l.oldLineNumber)).toEqual([1, 2]);

    const validation = validateClarityDocument(doc);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);
  });

  it('parses C-quoted paths with spaces and --no-prefix git diffs cleanly', () => {
    const diff = [
      'diff --git "a/src/my file.ts" "b/src/my file.ts"',
      'index 1111111..2222222 100644',
      '--- "a/src/my file.ts"',
      '+++ "b/src/my file.ts"',
      '@@ -1,2 +1,3 @@',
      ' export const title = "hello";',
      '+export const subtitle = "world";',
      ' export const done = true;',
      'diff --git src/a.ts src/a.ts',
      'index 3333333..4444444 100644',
      '--- src/a.ts',
      '+++ src/a.ts',
      '@@ -1,1 +1,2 @@',
      ' export const a = 1;',
      '+export const b = 2;',
    ].join('\n');

    const doc = parseUnifiedDiff(diff);

    expect(doc.files).toHaveLength(2);
    expect(doc.files[0].path).toBe('src/my file.ts');
    expect(doc.files[0].language).toBe('typescript');
    expect(doc.files[0].additions).toBe(1);

    expect(doc.files[1].path).toBe('src/a.ts');
    expect(doc.files[1].language).toBe('typescript');
    expect(doc.files[1].additions).toBe(1);
    expect(validateClarityDocument(doc).valid).toBe(true);
  });

  it('deduplicates colliding file.id slugs such as src/foo_bar.ts and src/foo-bar.ts', () => {
    const diff = [
      'diff --git a/src/foo_bar.ts b/src/foo_bar.ts',
      '@@ -1,1 +1,2 @@',
      ' export const one = 1;',
      '+export const two = 2;',
      'diff --git a/src/foo-bar.ts b/src/foo-bar.ts',
      '@@ -1,1 +1,2 @@',
      ' export const three = 3;',
      '+export const four = 4;',
    ].join('\n');

    const doc = parseUnifiedDiff(diff);

    expect(doc.files).toHaveLength(2);
    expect(doc.files[0].path).toBe('src/foo_bar.ts');
    expect(doc.files[1].path).toBe('src/foo-bar.ts');
    expect(doc.files[0].id).toBe('file-src-foo-bar-ts');
    expect(doc.files[1].id).toBe('file-src-foo-bar-ts-2');
    expect(new Set(doc.files.map((f) => f.id)).size).toBe(2);
    expect(validateClarityDocument(doc).valid).toBe(true);
  });
});
