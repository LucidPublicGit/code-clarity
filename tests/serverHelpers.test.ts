import { afterEach, describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  HttpError,
  assertResolvedHostSafe,
  validateExternalBaseUrl,
  isTrustedTrueFoundryUrl,
  validateWorkingDirectory,
  parseGitHubPrUrl,
  importGitDocument,
  importPerforceDocument,
  sanitizeBundleName,
  resolveSafeBundlePath,
} from '../server/index';

function expectHttpError400(fn: () => unknown, label: string): void {
  try {
    fn();
    expect.fail(`Expected ${label} to throw HttpError(400)`);
  } catch (err) {
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(400);
  }
}

describe('validateExternalBaseUrl', () => {
  it('accepts valid public http and https URLs and strips trailing slashes', () => {
    expect(validateExternalBaseUrl('https://api.openai.com/v1/')).toBe('https://api.openai.com/v1');
    expect(
      validateExternalBaseUrl('http://localhost:11434/v1///', { allowLoopback: true })
    ).toBe('http://localhost:11434/v1');
    expect(
      validateExternalBaseUrl('http://127.0.0.1:11434/v1/', { allowLoopback: true })
    ).toBe('http://127.0.0.1:11434/v1');
    expect(
      validateExternalBaseUrl('http://[::1]:11434/v1/', { allowLoopback: true })
    ).toBe('http://[::1]:11434/v1');
    expect(validateExternalBaseUrl('  https://gateway.truefoundry.ai  ')).toBe(
      'https://gateway.truefoundry.ai'
    );
  });

  it('rejects loopback, private, link-local, metadata, and credentialed URLs by default', () => {
    const blockedByDefault = [
      'http://localhost:11434/v1',
      'http://127.0.0.1:8080/v1',
      'http://169.254.169.254/latest/meta-data',
      'http://10.0.0.1/v1',
      'http://192.168.1.1/v1',
      'http://172.16.0.1/v1',
      'http://[::1]:11434/v1',
      'http://[fe80::1]/v1',
      'http://user:pass@api.example.com/v1',
    ];

    for (const bad of blockedByDefault) {
      expectHttpError400(() => validateExternalBaseUrl(bad), bad);
    }
  });

  it('rejects cloud metadata and private non-loopback hosts even with allowLoopback: true', () => {
    const alwaysBlocked = [
      'http://169.254.169.254/latest/meta-data',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://10.0.0.1/v1',
      'http://192.168.1.1/v1',
      'http://172.16.0.1/v1',
      'http://[fe80::1]/v1',
      'http://user:pass@localhost:11434/v1',
    ];

    for (const bad of alwaysBlocked) {
      expectHttpError400(() => validateExternalBaseUrl(bad, { allowLoopback: true }), bad);
    }
  });

  it('rejects non-http(s) protocols with HttpError(400)', () => {
    for (const bad of ['file:///etc/passwd', 'ftp://example.com/v1', 'javascript:alert(1)']) {
      expectHttpError400(() => validateExternalBaseUrl(bad), bad);
    }
  });

  it('rejects malformed URLs with HttpError(400)', () => {
    expectHttpError400(() => validateExternalBaseUrl('not-a-url'), 'malformed URL');
  });
});

describe('assertResolvedHostSafe', () => {
  it('rejects private, link-local, metadata, and loopback IP literals by default', async () => {
    const blockedByDefault = [
      'http://127.0.0.1:11434/v1',
      'http://[::1]:11434/v1',
      'http://169.254.169.254/latest/meta-data',
      'http://10.0.0.1/v1',
      'http://172.16.0.1/v1',
      'http://192.168.1.1/v1',
      'http://[fe80::1]/v1',
      'http://[fc00::1]/v1',
    ];

    for (const rawUrl of blockedByDefault) {
      await expect(assertResolvedHostSafe(new URL(rawUrl))).rejects.toBeInstanceOf(HttpError);
    }
  });

  it('allows loopback literals when allowLoopback is true while still blocking private/metadata IPs', async () => {
    await expect(
      assertResolvedHostSafe(new URL('http://127.0.0.1:11434/v1'), { allowLoopback: true })
    ).resolves.toBeUndefined();
    await expect(
      assertResolvedHostSafe(new URL('http://[::1]:11434/v1'), { allowLoopback: true })
    ).resolves.toBeUndefined();

    for (const alwaysBlocked of [
      'http://169.254.169.254/latest/meta-data',
      'http://10.0.0.1/v1',
      'http://192.168.1.1/v1',
      'http://[fe80::1]/v1',
    ]) {
      await expect(
        assertResolvedHostSafe(new URL(alwaysBlocked), { allowLoopback: true })
      ).rejects.toBeInstanceOf(HttpError);
    }
  });

  it('allows public IP literals', async () => {
    await expect(assertResolvedHostSafe(new URL('https://93.184.216.34'))).resolves.toBeUndefined();
  });
});

describe('isTrustedTrueFoundryUrl', () => {
  const originalEnv = process.env.TRUEFOUNDRY_BASE_URL;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.TRUEFOUNDRY_BASE_URL;
    } else {
      process.env.TRUEFOUNDRY_BASE_URL = originalEnv;
    }
  });

  it('trusts default HTTPS TrueFoundry origins when TRUEFOUNDRY_BASE_URL is unset and rejects attacker URLs', () => {
    delete process.env.TRUEFOUNDRY_BASE_URL;

    expect(isTrustedTrueFoundryUrl('https://gateway.truefoundry.ai')).toBe(true);
    expect(isTrustedTrueFoundryUrl('https://gateway.truefoundry.ai/api/llm/v1')).toBe(true);
    expect(isTrustedTrueFoundryUrl('https://llm-gateway.truefoundry.com/v1')).toBe(true);

    expect(isTrustedTrueFoundryUrl('http://gateway.truefoundry.ai')).toBe(false);
    expect(isTrustedTrueFoundryUrl('https://evil.example.com/v1')).toBe(false);
    expect(isTrustedTrueFoundryUrl('https://gateway.truefoundry.ai.evil.com/v1')).toBe(false);
    expect(isTrustedTrueFoundryUrl('not-a-url')).toBe(false);
  });

  it('matches the configured TRUEFOUNDRY_BASE_URL origin and rejects all others', () => {
    process.env.TRUEFOUNDRY_BASE_URL = 'https://llm.internal-company.example/v1';

    expect(isTrustedTrueFoundryUrl('https://llm.internal-company.example')).toBe(true);
    expect(isTrustedTrueFoundryUrl('https://llm.internal-company.example/api/v2')).toBe(true);

    expect(isTrustedTrueFoundryUrl('https://attacker.example/v1')).toBe(false);
    expect(isTrustedTrueFoundryUrl('https://gateway.truefoundry.ai')).toBe(false);
    expect(isTrustedTrueFoundryUrl('http://llm.internal-company.example/v1')).toBe(false);
  });
});

describe('validateWorkingDirectory', () => {
  const originalAllowedRoots = process.env.CLARITY_ALLOWED_ROOTS;

  afterEach(() => {
    if (originalAllowedRoots === undefined) {
      delete process.env.CLARITY_ALLOWED_ROOTS;
    } else {
      process.env.CLARITY_ALLOWED_ROOTS = originalAllowedRoots;
    }
  });

  it('accepts a valid existing directory and returns its resolved realpath', async () => {
    delete process.env.CLARITY_ALLOWED_ROOTS;
    const result = await validateWorkingDirectory(process.cwd());
    expect(result.error).toBeUndefined();
    expect(result.path).toBe(await fs.realpath(process.cwd()));
  });

  it('rejects empty paths, NUL bytes, non-existent paths, regular files, and restricted system dirs', async () => {
    delete process.env.CLARITY_ALLOWED_ROOTS;

    const emptyErr = (await validateWorkingDirectory('   ')).error;
    const nulErr = (await validateWorkingDirectory('/tmp\0bad')).error;
    const missingErr = (await validateWorkingDirectory('/nonexistent/code-clarity-cwd-check')).error;
    const fileErr = (await validateWorkingDirectory(path.resolve(process.cwd(), 'package.json')))
      .error;
    const restrictedErr = (await validateWorkingDirectory('/etc')).error;

    expect(emptyErr).toMatch(/invalid or not permitted/i);
    expect(nulErr).toMatch(/invalid or not permitted/i);
    expect(missingErr).toMatch(/invalid or not permitted/i);
    expect(fileErr).toMatch(/invalid or not permitted/i);
    expect(restrictedErr).toMatch(/invalid or not permitted/i);
    // Uniform non-enumerating error prevents distinguishing non-existent vs restricted vs file paths
    expect(missingErr).toBe(fileErr);
    expect(fileErr).toBe(restrictedErr);
  });

  it('enforces CLARITY_ALLOWED_ROOTS when configured', async () => {
    const allowedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-allowed-root-'));
    const nestedDir = path.join(allowedDir, 'repo');
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-outside-root-'));
    await fs.mkdir(nestedDir, { recursive: true });

    try {
      process.env.CLARITY_ALLOWED_ROOTS = allowedDir;

      const ok = await validateWorkingDirectory(nestedDir);
      expect(ok.error).toBeUndefined();
      expect(ok.path).toBe(await fs.realpath(nestedDir));

      const denied = await validateWorkingDirectory(outsideDir);
      expect(denied.path).toBeUndefined();
      expect(denied.error).toMatch(/invalid or not permitted/i);
    } finally {
      await fs.rm(allowedDir, { recursive: true, force: true });
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });
});

describe('parseGitHubPrUrl', () => {
  it('parses standard GitHub PR URLs with optional suffixes', () => {
    expect(parseGitHubPrUrl('https://github.com/octocat/hello-world/pull/42')).toEqual({
      owner: 'octocat',
      repo: 'hello-world',
      number: '42',
    });
    expect(parseGitHubPrUrl('https://github.com/org/repo/pull/123/files?w=1')).toEqual({
      owner: 'org',
      repo: 'repo',
      number: '123',
    });
  });

  it('returns null for PR numbers or non-PR URLs', () => {
    expect(parseGitHubPrUrl('42')).toBeNull();
    expect(parseGitHubPrUrl('https://github.com/octocat/hello-world/issues/42')).toBeNull();
    expect(parseGitHubPrUrl('https://gitlab.com/org/repo/merge_requests/1')).toBeNull();
  });
});

describe('importGitDocument security guards', () => {
  it('rejects git targets starting with "-" to prevent flag injection', async () => {
    const result = await importGitDocument({
      repoPath: process.cwd(),
      target: '--output=/tmp/pwned',
    });
    expect(result.document).toBeUndefined();
    expect(result.error).toMatch(/cannot start with "-"/i);
  });

  it('rejects non-existent repoPath', async () => {
    const result = await importGitDocument({
      repoPath: '/nonexistent/path/for/code-clarity-test',
      target: 'HEAD',
    });
    expect(result.document).toBeUndefined();
    expect(result.error).toMatch(/invalid or not permitted/i);
  });

  it('rejects repoPath pointing to a regular file', async () => {
    const result = await importGitDocument({
      repoPath: path.resolve(process.cwd(), 'package.json'),
      target: 'HEAD',
    });
    expect(result.document).toBeUndefined();
    expect(result.error).toMatch(/invalid or not permitted/i);
  });
});

describe('sanitizeBundleName and resolveSafeBundlePath', () => {
  it('sanitizes leading dots and ".." sequences into names accepted by resolveSafeBundlePath', () => {
    const cases: Array<[string, string]> = [
      ['..secret', 'secret'],
      ['...hidden.clarity.json', 'hidden'],
      ['foo..bar', 'foo-bar'],
      ['a...b..c.clarity.json', 'a-b-c'],
      ['../etc/passwd', '-etc-passwd'],
      ['trailing-dot.', 'trailing-dot'],
    ];

    for (const [input, expected] of cases) {
      const safe = sanitizeBundleName(input);
      expect(safe).toBe(expected);
      const resolved = resolveSafeBundlePath(`${safe}.clarity.json`);
      expect(resolved.safeName).toBe(`${expected}.clarity.json`);
    }
  });

  it('returns empty string for empty or dot-only bundle names', () => {
    for (const bad of ['', '   ', '.', '..', '...', '.clarity.json', '..clarity.json']) {
      expect(sanitizeBundleName(bad)).toBe('');
    }
  });
});

describe('importPerforceDocument security guards', () => {
  it('rejects changelist flags like "-s" or "--help" and non-numeric values', async () => {
    for (const badCl of ['-s', '--help', '123abc', 'abc']) {
      const result = await importPerforceDocument({
        cwd: process.cwd(),
        changelist: badCl,
      });
      expect(result.document).toBeUndefined();
      expect(result.error).toBe('Invalid Perforce changelist number.');
    }
  });

  it('rejects port, client, or user starting with "-"', async () => {
    const portRes = await importPerforceDocument({ cwd: process.cwd(), port: '-pwn' });
    expect(portRes.error).toMatch(/cannot start with "-"/i);

    const clientRes = await importPerforceDocument({ cwd: process.cwd(), client: '--flag' });
    expect(clientRes.error).toMatch(/cannot start with "-"/i);

    const userRes = await importPerforceDocument({ cwd: process.cwd(), user: '-u' });
    expect(userRes.error).toMatch(/cannot start with "-"/i);
  });

  it('rejects non-existent cwd and file cwd', async () => {
    const missingRes = await importPerforceDocument({
      cwd: '/nonexistent/path/for/code-clarity-p4-test',
      changelist: '12345',
    });
    expect(missingRes.error).toMatch(/invalid or not permitted/i);

    const fileRes = await importPerforceDocument({
      cwd: path.resolve(process.cwd(), 'package.json'),
      changelist: '12345',
    });
    expect(fileRes.error).toMatch(/invalid or not permitted/i);
  });
});
