#!/usr/bin/env node
/**
 * Builds the Smart TV apps from the web build (apps/web/dist):
 *   build/StreamGhor-Samsung.wgt   Samsung (Tizen 4+ … newest). Install with Apps2Samsung
 *                              (PC, Android or iPhone app + TV Developer Mode); it signs the
 *                              package with the user's own Samsung certificate, so ours stays unsigned.
 *   build/StreamGhor-LG.ipk        LG (webOS). Install with webOS Dev Manager / ares-install.
 *   build/tizen, build/webos   the same files unpacked (for Tizen Studio / ares-package by hand)
 * The web build is the same for every TV: old engines (Tizen 5 ≈ Chrome 63) get the legacy
 * bundle + lite mode at runtime, newer TVs get the modern bundle. Nothing here is per-model.
 * usage: APP_VERSION=0.2.123 node scripts/package-tv.mjs
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url).pathname;
const dist = root + 'apps/web/dist';
const build = root + 'build';
const version = /^\d+\.\d+\.\d+$/.test(process.env.APP_VERSION ?? '') ? process.env.APP_VERSION : null;
if (!existsSync(dist + '/index.html')) throw new Error('build apps/web first');

for (const tv of ['tizen', 'webos']) {
  const out = `${build}/${tv}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(dist, out, { recursive: true });
  cpSync(`${root}apps/tv/${tv}`, out, { recursive: true });
  cpSync(`${root}apps/tv/icon.png`, `${out}/icon.png`);
}

// TV apps open index.html from the device's disk (file://). There a `crossorigin` script or
// stylesheet is refused by CORS, so old TVs (Tizen 4 ≈ Chrome 56) load nothing → black screen.
// Strip it from the page, and from SystemJS, which adds it to the chunks it loads.
for (const tv of ['tizen', 'webos']) {
  const out = `${build}/${tv}`;
  // and ES modules never load from file://, so every TV gets the legacy bundle directly
  const html = readFileSync(`${out}/index.html`, 'utf8')
    .replace(/\s+crossorigin(="[^"]*")?/g, '')
    .replace(/<script type="module"[^>]*>[\s\S]*?<\/script>\s*/g, '')
    .replace(/<script nomodule>[\s\S]*?<\/script>\s*/g, '')
    .replace(/<script nomodule /g, '<script ');
  writeFileSync(`${out}/index.html`, html);
  const { readdirSync } = await import('node:fs');
  for (const f of readdirSync(`${out}/assets`).filter((f) => /^polyfills-legacy.*\.js$/.test(f))) {
    const js = readFileSync(`${out}/assets/${f}`, 'utf8');
    writeFileSync(`${out}/assets/${f}`, js.replace(/[\w$]+\.indexOf\([\w$]+\+"\/"\)&&\([\w$]+\.crossOrigin="anonymous"\)/g, '0'));
  }
}

// Version from CI, so a new package always installs over the old one.
if (version) {
  const cfg = `${build}/tizen/config.xml`;
  writeFileSync(cfg, readFileSync(cfg, 'utf8').replace(/(<widget[^>]*\sversion=")[^"]*"/, `$1${version}"`));
  const app = `${build}/webos/appinfo.json`;
  writeFileSync(app, JSON.stringify({ ...JSON.parse(readFileSync(app, 'utf8')), version }, null, 2));
}

// .wgt = zip of the app folder's *contents* (config.xml and index.html at the top level).
// A zip of the folder itself (tizen/config.xml) installs but opens to a blank screen.
rmSync(`${build}/StreamGhor-Samsung.wgt`, { force: true });
execFileSync('zip', ['-q', '-r', '-9', `${build}/StreamGhor-Samsung.wgt`, '.', '-x', '.*'], { cwd: `${build}/tizen` });
console.log('✓ build/StreamGhor-Samsung.wgt');

// .ipk needs LG's packager; skip quietly when it isn't installed (local builds).
try {
  rmSync(`${build}/ipk`, { recursive: true, force: true });
  execFileSync('npx', ['--yes', '-p', '@webos-tools/cli@3', 'ares-package', '--no-minify', '-o', `${build}/ipk`, `${build}/webos`], { stdio: 'ignore' });
  const { readdirSync } = await import('node:fs');
  const ipk = readdirSync(`${build}/ipk`).find((f) => f.endsWith('.ipk'));
  if (ipk) {
    cpSync(`${build}/ipk/${ipk}`, `${build}/StreamGhor-LG.ipk`);
    console.log('✓ build/StreamGhor-LG.ipk');
  }
} catch {
  console.log('… skipped the LG .ipk (ares-package not available)');
}
