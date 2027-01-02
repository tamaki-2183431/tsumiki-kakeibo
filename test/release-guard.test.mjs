import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(repoRoot, 'scripts', 'check-release.mjs');

function runGuard(root) {
  const res = spawnSync(process.execPath, [script, root], { encoding: 'utf8' });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

function makeValidRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsumiki-guard-'));
  fs.writeFileSync(
    path.join(dir, 'wrangler.toml'),
    'name = "tsumiki-kakeibo"\npages_build_output_dir = "./"\ncompatibility_date = "2025-01-01"\n',
  );
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html><html><head><title>つみき家計簿</title><meta name="app-version" content="2027.01.02-10:16"></head><body>${'x'.repeat(
      100001,
    )}</body></html>`,
  );
  fs.writeFileSync(
    path.join(dir, 'manifest.webmanifest'),
    JSON.stringify({ name: 'つみき家計簿', short_name: 'つみき' }),
  );
  fs.writeFileSync(path.join(dir, 'etc-tolls.json'), '{}');
  return dir;
}

test('guard passes on the repository checkout itself', () => {
  const res = runGuard(repoRoot);
  assert.equal(res.status, 0, res.stderr + res.stdout);
  assert.match(res.stdout, /RELEASE GUARD: OK/);
});

test('guard passes on a valid minimal repo', () => {
  const dir = makeValidRepo();
  const res = runGuard(dir);
  assert.equal(res.status, 0, res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('guard fails when wrangler.jsonc (tamago-friends config) is present', () => {
  const dir = makeValidRepo();
  fs.writeFileSync(
    path.join(dir, 'wrangler.jsonc'),
    '{ "name": "tamago-friends", "pages_build_output_dir": "dist" }\n',
  );
  const res = runGuard(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /wrangler\.jsonc/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('guard fails when dist/ is present', () => {
  const dir = makeValidRepo();
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(
    path.join(dir, 'dist', 'index.html'),
    '<!doctype html><title>たまごフレンズ</title>',
  );
  const res = runGuard(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /forbidden entry in repo root: dist/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('guard fails when tamago-friends files are mixed in at repo root', () => {
  const dir = makeValidRepo();
  for (const f of ['sw.js', 'parent.html', 'guide.html', 'robots.txt', '_headers']) {
    fs.writeFileSync(path.join(dir, f), 'tamago-friends');
  }
  for (const d of ['css', 'js', 'data', 'assets', 'vendor']) {
    fs.mkdirSync(path.join(dir, d));
  }
  const res = runGuard(dir);
  assert.equal(res.status, 1);
  for (const f of ['css', 'js', 'data', 'assets', 'vendor', 'sw.js', 'parent.html']) {
    assert.match(res.stderr, new RegExp(f.replace('.', '\\.')));
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('guard fails when index.html is the tamago-friends page', () => {
  const dir = makeValidRepo();
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html><html><head><title>たまごフレンズ</title><meta name="app-version" content="2027.01.02-10:16"></head><body>${'x'.repeat(
      100001,
    )}</body></html>`,
  );
  const res = runGuard(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /title たまごフレンズ/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('guard fails when wrangler.toml is missing or points at another app', () => {
  const dir = makeValidRepo();
  fs.rmSync(path.join(dir, 'wrangler.toml'));
  let res = runGuard(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /missing wrangler\.toml/);
  fs.writeFileSync(
    path.join(dir, 'wrangler.toml'),
    'name = "tamago-friends"\npages_build_output_dir = "dist"\n',
  );
  res = runGuard(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /wrangler\.toml/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('guard fails when a root JSON file is invalid', () => {
  const dir = makeValidRepo();
  fs.writeFileSync(path.join(dir, 'transit-okinawa.json'), '{ not json');
  const res = runGuard(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /transit-okinawa\.json is not valid JSON/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('guard fails when app-version is left as a placeholder', () => {
  const dir = makeValidRepo();
  const html = fs
    .readFileSync(path.join(dir, 'index.html'), 'utf8')
    .replace('2027.01.02-10:16', '__APP_VERSION__');
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  const res = runGuard(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /app-version "__APP_VERSION__"/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('guard fails when app-version meta is missing', () => {
  const dir = makeValidRepo();
  const html = fs
    .readFileSync(path.join(dir, 'index.html'), 'utf8')
    .replace(/<meta name="app-version" content="[^"]*">/, '');
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  const res = runGuard(dir);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /<meta name="app-version"> not found/);
  fs.rmSync(dir, { recursive: true, force: true });
});
