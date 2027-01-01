#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cliDir = path.dirname(fileURLToPath(import.meta.url));
const entryScript = path.join(cliDir, 'code-clarity.ts');
const userArgs = process.argv.slice(2);

function resolveTsxInvocation() {
  try {
    const require = createRequire(import.meta.url);
    const tsxCli = require.resolve('tsx/cli');
    return { command: process.execPath, args: [tsxCli, entryScript, ...userArgs], shell: false };
  } catch {
    // Fall back to direct tsx dist entry relative to this package
  }

  const localTsxCli = path.resolve(cliDir, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
  if (existsSync(localTsxCli)) {
    return {
      command: process.execPath,
      args: [localTsxCli, entryScript, ...userArgs],
      shell: false,
    };
  }

  if (process.platform !== 'win32') {
    const localBin = path.resolve(cliDir, '..', 'node_modules', '.bin', 'tsx');
    if (existsSync(localBin)) {
      return {
        command: localBin,
        args: [entryScript, ...userArgs],
        shell: false,
      };
    }

    return {
      command: 'tsx',
      args: [entryScript, ...userArgs],
      shell: false,
    };
  }

  console.error(
    'Error: Could not locate `tsx` (`tsx/cli` or `node_modules/tsx/dist/cli.mjs`) to run Code Clarity CLI. Run `npm install` inside the code-clarity package.'
  );
  process.exit(1);
}

const { command, args, shell } = resolveTsxInvocation();

const child = spawn(command, args, {
  stdio: 'inherit',
  shell,
});

child.on('error', (err) => {
  const code = err && typeof err === 'object' && 'code' in err ? err.code : undefined;
  if (code === 'ENOENT') {
    console.error(
      'Error: Could not locate `tsx` to run Code Clarity CLI. Run `npm install` inside the code-clarity package.'
    );
  } else {
    console.error(`Error launching Code Clarity CLI: ${err.message}`);
  }
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
