#!/usr/bin/env node
// Release guard for tsumiki-kakeibo.
// Fails when files that belong to tamago-friends (or that override the
// tsumiki-kakeibo Pages config) are present in the repository root.
//
// Usage: node scripts/check-release.mjs [repo-root]
// Default root: current working directory.

import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || process.cwd());
const errors = [];
const warnings = [];

// wrangler.toml is the single source of truth for the Cloudflare Pages
// config. wrangler.jsonc/json next to it would win over it and point the
// project at another app (this caused the 2027-01-01 / 2027-01-02 outage).
const FORBIDDEN_ROOT_ENTRIES = [
  'wrangler.jsonc',
  'wrangler.json',
  'dist', // tamago-friends build output; tsumiki serves from "./"
  'sw.js',
  '_headers',
  'robots.txt',
  'guide.html',
  'parent.html',
  'css',
  'js',
  'data',
  'assets',
  'vendor',
];

const FORBIDDEN_HTML_MARKERS = ['たまごフレンズ', 'tamago-friends'];

function exists(p) {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

for (const name of FORBIDDEN_ROOT_ENTRIES) {
  const p = path.join(root, name);
  if (exists(p)) {
    errors.push(
      `forbidden entry in repo root: ${name} (belongs to tamago-friends / conflicting config; remove it).`,
    );
  }
}

// 1) wrangler.toml must exist and be the tsumiki-kakeibo config.
const wranglerToml = path.join(root, 'wrangler.toml');
if (!exists(wranglerToml)) {
  errors.push('missing wrangler.toml at repo root.');
} else {
  const toml = fs.readFileSync(wranglerToml, 'utf8');
  if (!/^\s*name\s*=\s*["']tsumiki-kakeibo["']\s*$/m.test(toml)) {
    errors.push('wrangler.toml: `name = "tsumiki-kakeibo"` not found.');
  }
  if (!/^\s*pages_build_output_dir\s*=\s*["']\.\/?["']\s*$/m.test(toml)) {
    errors.push('wrangler.toml: `pages_build_output_dir = "./"` not found.');
  }
}

// 2) index.html must be the tsumiki-kakeibo app, not tamago-friends.
const indexHtml = path.join(root, 'index.html');
if (!exists(indexHtml)) {
  errors.push('missing index.html at repo root.');
} else {
  const html = fs.readFileSync(indexHtml, 'utf8');
  if (!/<title>\s*つみき家計簿\s*<\/title>/.test(html)) {
    errors.push('index.html: <title>つみき家計簿</title> not found.');
  }
  if (/<title>\s*たまごフレンズ\s*<\/title>/.test(html)) {
    errors.push('index.html is the tamago-friends page (title たまごフレンズ).');
  }
  for (const marker of FORBIDDEN_HTML_MARKERS) {
    if (html.includes(marker)) {
      errors.push(`index.html contains tamago-friends marker: ${marker}`);
    }
  }
  if (Buffer.byteLength(html, 'utf8') < 100000) {
    warnings.push(
      `index.html is only ${Buffer.byteLength(html, 'utf8')} bytes — check the release payload.`,
    );
  }

  // 2b) app-version must be a real release timestamp (YYYY.MM.DD-HH:MM).
  //     A source placeholder like __APP_VERSION__ must be stamped before release;
  //     the app shows "開発版" and its update check stops working if it is left in.
  const verMatch =
    html.match(/<meta[^>]*name=["']app-version["'][^>]*content=["']([^"']*)["'][^>]*>/i) ||
    html.match(/<meta[^>]*content=["']([^"']*)["'][^>]*name=["']app-version["'][^>]*>/i);
  if (!verMatch) {
    errors.push('index.html: <meta name="app-version"> not found.');
  } else if (!/^\d{4}\.\d{2}\.\d{2}-\d{2}:\d{2}$/.test(verMatch[1])) {
    errors.push(
      `index.html: app-version "${verMatch[1]}" is not a release version (YYYY.MM.DD-HH:MM) — stamp it before release (e.g. a leftover __APP_VERSION__ placeholder).`,
    );
  }
}

// 3) Any other HTML at repo root must not be a tamago-friends page.
for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
  if (!entry.isFile() || !/\.html?$/i.test(entry.name) || entry.name === 'index.html') {
    continue;
  }
  const html = fs.readFileSync(path.join(root, entry.name), 'utf8');
  if (/<title>\s*たまごフレンズ\s*<\/title>/.test(html) || html.includes('tamago-friends')) {
    errors.push(`${entry.name}: tamago-friends page present at repo root.`);
  }
}

// 4) manifest.webmanifest must describe つみき.
const manifestPath = path.join(root, 'manifest.webmanifest');
if (exists(manifestPath)) {
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const name = String(manifest.name || manifest.short_name || '');
    if (!name.includes('つみき')) {
      errors.push(`manifest.webmanifest: unexpected name "${name}".`);
    }
  } catch (e) {
    errors.push(`manifest.webmanifest is not valid JSON: ${e.message}`);
  }
} else {
  errors.push('missing manifest.webmanifest at repo root.');
}

// 5) Every root-level JSON file must parse (transit-okinawa.json,
//    etc-tolls.json).
for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
  try {
    JSON.parse(fs.readFileSync(path.join(root, entry.name), 'utf8'));
  } catch (e) {
    errors.push(`${entry.name} is not valid JSON: ${e.message}`);
  }
}

for (const w of warnings) console.warn(`WARN: ${w}`);
if (errors.length > 0) {
  console.error('RELEASE GUARD: FAILED');
  for (const e of errors) console.error(` - ${e}`);
  process.exit(1);
}
console.log(`RELEASE GUARD: OK (${root})`);
