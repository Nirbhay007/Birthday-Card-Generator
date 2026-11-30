#!/usr/bin/env node
/**
 * One-command QA runner.
 *
 *   npm run qa                 # full suite
 *   npm run qa:smoke           # @smoke subset
 *   npm run qa:ui              # Playwright UI mode
 *   npm run qa:setup           # DB + Prisma only, no tests
 *
 * Steps: start Docker Postgres -> generate Prisma client -> Playwright.
 * Schema push + table wipe happen in qa/global-setup.js so a direct
 * `npx playwright test` also works after the database is running.
 *
 * Docker is skipped when:
 *  - QA_SKIP_DOCKER=1 (you started a local Postgres yourself), or
 *  - something already accepts TCP connections on the QA database host/port
 *    (e.g. a PGlite socket server or a native Postgres on 127.0.0.1:5433).
 * Set QA_FORCE_DOCKER=1 to always use the Docker container.
 */

const { spawnSync } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const { repoRoot, processEnv, assertLocalDatabase, DB_URL } = require('./env');

const passthrough = process.argv.slice(2);
const setupOnly = passthrough.includes('--setup-only');
const args = passthrough.filter((a) => a !== '--setup-only');

function run(command, commandArgs, { env = processEnv(), allowFailure = false } = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: repoRoot,
    env,
    stdio: 'inherit',
    shell: false,
  });

  if (result.error) {
    throw result.error;
  }
  if (!allowFailure && result.status !== 0) {
    process.exit(result.status ?? 1);
  }
  return result.status;
}

function npxBin() {
  return process.platform === 'win32' ? 'npx.cmd' : 'npx';
}

const DOCKER_PORT = 5433; // qa/docker-compose.yml publishes 127.0.0.1:5433

function databaseAddress(url = DB_URL) {
  try {
    const parsed = new URL(url);
    return {
      host: parsed.hostname.replace(/^\[|\]$/g, '') || '127.0.0.1',
      port: Number(parsed.port) || 5432,
    };
  } catch {
    return { host: '127.0.0.1', port: 5433 };
  }
}

/** Resolve true when something accepts TCP connections on host:port. */
function isPortOpen({ host, port }, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

async function ensureDatabase() {
  if (process.env.QA_SKIP_DOCKER === '1') {
    console.log('QA_SKIP_DOCKER=1 — assuming a database is already reachable.');
    return;
  }

  const address = databaseAddress();
  const forced = process.env.QA_FORCE_DOCKER === '1';
  if (!forced && (await isPortOpen(address))) {
    console.log(
      `A database is already listening on ${address.host}:${address.port}; skipping Docker.\n` +
        '(Set QA_FORCE_DOCKER=1 to start the Docker container anyway.)'
    );
    return;
  }

  // The compose file only ever publishes 127.0.0.1:5433; starting it cannot
  // help a QA_DATABASE_URL that points somewhere else.
  if (!forced && address.port !== DOCKER_PORT) {
    console.error(
      `\nNothing is listening on ${address.host}:${address.port} (from QA_DATABASE_URL).\n` +
        'Start that database, or unset QA_DATABASE_URL to use the Docker one on :5433.\n'
    );
    process.exit(1);
  }

  const info = spawnSync('docker', ['info'], { stdio: 'ignore' });
  if (info.error || info.status !== 0) {
    console.error(
      '\nDocker is not running (or not installed)' +
        (forced ? ' and QA_FORCE_DOCKER=1 is set.\n' : `, and nothing is listening on ${address.host}:${address.port}.\n`) +
        'Start Docker Desktop, then re-run: npm run qa\n' +
        'Or start any local Postgres on that port (or point QA_DATABASE_URL at one)\n' +
        'and re-run; QA_SKIP_DOCKER=1 skips this check entirely.\n'
    );
    process.exit(1);
  }

  console.log('\n▶ Starting QA Postgres (Docker, 127.0.0.1:5433)...');
  run('docker', [
    'compose',
    '-f',
    path.join('qa', 'docker-compose.yml'),
    'up',
    '-d',
    '--wait',
    '--wait-timeout',
    '120',
  ]);
}

async function main() {
  assertLocalDatabase(DB_URL);
  console.log(`\nQA database: ${DB_URL.replace(/:\/\/[^@]+@/, '://***@')}`);
  console.log('QA site:     http://127.0.0.1:3100\n');

  await ensureDatabase();

  console.log('▶ Generating Prisma client for local Postgres...');
  run(npxBin(), ['prisma', 'generate']);

  if (setupOnly) {
    console.log('▶ Pushing schema and wiping QA tables...');
    run(npxBin(), ['prisma', 'db', 'push', '--skip-generate']);
    console.log('\nQA database is ready. Run: npm run qa:test\n');
    return;
  }

  console.log('▶ Running Playwright...\n');
  const status = run(npxBin(), ['playwright', 'test', ...args], { allowFailure: true });
  process.exit(status ?? 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
