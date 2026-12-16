#!/usr/bin/env node
// Runs Angular CLI (`ng`) with build-time `--define` constants loaded from the environment or `.env.local`.
// Keeps environment-specific identifiers (such as GOOGLE_CLIENT_ID) out of source control without adding
// packages, while letting `tsc`, Vitest, and Playwright fakes run with zero local config.
//
//   node scripts/ng-with-env.mjs <serve|build> [...ng args]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = resolve(ROOT, '.env.local');
const NG_BIN = createRequire(import.meta.url).resolve('@angular/cli/bin/ng.js');

function readEnvValue(filePath, key) {
  let content;
  try {
    content = readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return '';
    throw error;
  }
  let found = '';
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const body = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eq = body.indexOf('=');
    if (eq === -1) continue;
    if (body.slice(0, eq).trim() !== key) continue;
    let value = body.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    found = value;
  }
  return found;
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('Usage: node scripts/ng-with-env.mjs <serve|build> [...args]');
  process.exit(1);
}

const rawClientId = process.env['GOOGLE_CLIENT_ID'] ?? readEnvValue(ENV_FILE, 'GOOGLE_CLIENT_ID');
const clientId = rawClientId.trim();

const child = spawn(
  process.execPath,
  [NG_BIN, args[0], `--define=__GOOGLE_CLIENT_ID__=${JSON.stringify(clientId)}`, ...args.slice(1)],
  { stdio: 'inherit' },
);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    child.kill(signal);
  });
}

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});
