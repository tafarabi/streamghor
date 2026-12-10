// Builds the self-update site from apps/web/dist:
//   <out>/app/version.json  read by the Android app (src/lib/updater.ts) and the PC hub (apps/hub/src/updater.ts)
//   <out>/app/bundle.zip     Android downloads this whole
//   <out>/app/<files>        the hub downloads these one by one, checked against the SHA-256 in version.json
// usage: node scripts/make-update.mjs <version> <minNative> <hubLevel> [dist] [out]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const [version, minNative, hubLevel, dist = 'apps/web/dist', out = 'site'] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !Number(minNative) || !Number(hubLevel)) {
  console.error('usage: node scripts/make-update.mjs <version x.y.z> <minNative> <hubLevel> [dist] [out]');
  process.exit(1);
}
const app = resolve(out, 'app');
mkdirSync(app, { recursive: true });
cpSync(dist, app, { recursive: true });

const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const files = walk(resolve(dist)).map((f) => ({ p: relative(resolve(dist), f).split('\\').join('/'), h: createHash('sha256').update(readFileSync(f)).digest('hex') }));
if (!files.some((f) => f.p === 'index.html')) throw new Error('no index.html in ' + dist);

const releases = 'https://github.com/tafarabi/streamghor/releases/latest';
writeFileSync(
  join(app, 'version.json'),
  JSON.stringify({
    version,
    minHub: Number(hubLevel),
    minNative: Number(minNative),
    hub: { level: Number(hubLevel), url: releases },
    android: { level: Number(minNative), url: releases },
    files,
  }),
);
execFileSync('zip', ['-qr', join(app, 'bundle.zip'), '.'], { cwd: resolve(dist) });
console.log(`update ${version}: ${files.length} files -> ${app}`);
