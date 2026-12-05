/**
 * StreamGhor Hub — double-click on any PC, then open the printed address on any
 * TV / phone / tablet browser in the same Wi-Fi. The Hub:
 *   • serves the app
 *   • fetches BDIX server listings for those browsers (they can't, because of CORS)
 *
 * Security: it only answers devices on your local network, only fetches http(s)
 * addresses that are allowed for BDIX servers, never loopback / cloud-metadata
 * addresses (checked AFTER DNS resolution, to stop DNS-rebinding tricks), and
 * caps request/response sizes and time.
 */
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { lookup } from 'node:dns/promises';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { HUB_LEVEL, installedWeb, updateWeb } from './updater';
import { loadLibrary, resolveForAddon } from './library';
import { shareShelf } from './shelf';
import { handleStremio, manifest, type HttpClient } from '../../../packages/core/src/index';
import { homedir, networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { exec, execSync, spawn } from 'node:child_process';
import { isAllowedServerUrl, isForbiddenHost, isPrivateIPv4, netPolicy } from '../../../packages/core/src/net';

// development only: lets the Hub reach the local mock servers on 127.0.0.1
if (process.env.BDIX_DEV) netPolicy.allowLoopback = true;

const PORT = Number(process.env.PORT || 7777);
const EMBEDDED = resolve(process.env.BDIX_WEB_DIR || join(__dirname, 'web'));
const EMBEDDED_VERSION = (() => {
  try {
    return readFileSync(join(EMBEDDED, '.version'), 'utf8').trim();
  } catch {
    return 'dev';
  }
})();
// newest UI first; older ones stay so a page that is already open can still load its files
let webDirs: string[] = [EMBEDDED];
let webVersion = EMBEDDED_VERSION;
const installed = process.env.NO_UPDATE ? null : installedWeb(EMBEDDED_VERSION);
if (installed) {
  webDirs = [installed.dir, EMBEDDED];
  webVersion = installed.version;
}
async function autoUpdate() {
  if (process.env.NO_UPDATE || webVersion === 'dev') return;
  const v = await updateWeb(webVersion, (s) => console.log('  ' + s));
  const fresh = v ? installedWeb(EMBEDDED_VERSION) : null;
  if (fresh) {
    webDirs = [fresh.dir, ...webDirs.filter((d) => d !== fresh.dir && existsSync(d))];
    webVersion = fresh.version;
  }
}
const MAX_REQ = 64 * 1024;
const MAX_RES = 8 * 1024 * 1024;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.ico': 'image/x-icon',
};

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address);
}

function isLocalClient(req: IncomingMessage) {
  const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  return ip === '127.0.0.1' || ip === '::1' || isPrivateIPv4(ip);
}

interface Target {
  url: URL;
  address: string;
  family: number;
}
async function safeTarget(raw: string): Promise<Target> {
  if (!isAllowedServerUrl(raw)) throw new Error('URL not allowed');
  const url = new URL(raw);
  // resolve the name and re-check the real address (DNS rebinding protection)
  const { address, family } = await lookup(url.hostname);
  if (isForbiddenHost(address)) throw new Error('Address not allowed');
  return { url, address, family };
}

type Init = { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal };
/**
 * One request to an address safeTarget() has checked, never following redirects itself.
 * Plain http connects to exactly that address, so a second DNS answer cannot point it somewhere
 * else. https is left to fetch: a swapped address fails the certificate check.
 */
function fetchPinned(t: Target, init: Init): Promise<Response> {
  if (t.url.protocol !== 'http:') return fetch(t.url, { ...init, redirect: 'manual' });
  return new Promise((ok, fail) => {
    const req = httpRequest(
      t.url,
      {
        method: init.method ?? 'GET',
        headers: init.headers,
        signal: init.signal,
        lookup: ((_host: string, o: { all?: boolean }, cb: (e: null, a: unknown, f?: number) => void) =>
          cb(null, o?.all ? [{ address: t.address, family: t.family }] : t.address, t.family)) as never,
      },
      (res) => {
        const headers = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          try {
            if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
          } catch {
            /* a header fetch would refuse too */
          }
        }
        const status = res.statusCode ?? 502;
        const empty = status === 204 || status === 304 || status < 200 || init.method === 'HEAD';
        if (empty) res.resume();
        ok(new Response(empty ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>), { status: status < 200 ? 502 : status, headers }));
      },
    );
    req.on('error', fail);
    req.end(init.body);
  });
}

/** Checked request that follows up to 5 redirects, re-checking every hop. */
async function safeFetch(raw: string, init: Init): Promise<{ r: Response; url: string }> {
  let target = await safeTarget(raw);
  for (let hop = 0; ; hop++) {
    const r = await fetchPinned(target, init);
    const loc = r.headers.get('location');
    if (hop < 5 && r.status >= 300 && r.status < 400 && loc) {
      r.body?.cancel().catch(() => {});
      target = await safeTarget(new URL(loc, target.url).toString());
      continue;
    }
    return { r, url: target.url.toString() };
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_REQ) {
        fail(new Error('Request too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', fail);
  });
}

async function proxy(req: IncomingMessage, res: ServerResponse) {
  const body = JSON.parse(await readBody(req)) as { url: string; method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number };
  const method = ['GET', 'POST', 'HEAD'].includes(body.method ?? 'GET') ? body.method ?? 'GET' : 'GET';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.min(body.timeoutMs ?? 15000, 30000));
  try {
    const { r, url } = await safeFetch(body.url, {
      method,
      headers: Object.fromEntries(Object.entries(body.headers ?? {}).filter(([k]) => /^(accept|content-type|x-emby-[a-z-]+|authorization)$/i.test(k))),
      body: method === 'POST' ? body.body : undefined,
      signal: ctrl.signal,
    });
    const reader = r.body?.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    if (reader && method !== 'HEAD')
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_RES) {
          ctrl.abort();
          break;
        }
        parts.push(value);
      }
    const headers: Record<string, string> = {};
    r.headers.forEach((v, k) => (headers[k] = v));
    send(res, 200, JSON.stringify({ status: r.status, url, headers, text: Buffer.concat(parts).toString('utf8') }), 'application/json');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Probe many servers at once (used by auto-discovery). Browsers allow only ~6 parallel
 * requests to the hub, so the hub does the fan-out itself and streams one JSON line per
 * result: {"i":3,"ok":true,"ms":42}
 */
async function probeMany(req: IncomingMessage, res: ServerResponse) {
  const body = JSON.parse(await readBody(req)) as { urls?: unknown; timeoutMs?: number };
  const urls = Array.isArray(body.urls) ? body.urls.filter((u): u is string => typeof u === 'string').slice(0, 2000) : [];
  const timeout = Math.min(Math.max(body.timeoutMs ?? 3000, 500), 8000);
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  let next = 0;
  let closed = false;
  res.on('close', () => (closed = true));
  const one = async (i: number) => {
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    let ok = false;
    try {
      const r = await fetchPinned(await safeTarget(urls[i]), { signal: ctrl.signal });
      ok = (r.status >= 200 && r.status < 400) || r.status === 401;
      r.body?.cancel().catch(() => {});
    } catch {
      ok = false;
    } finally {
      clearTimeout(timer);
    }
    if (!closed) res.write(JSON.stringify({ i, ok, ms: Date.now() - t0 }) + '\n');
  };
  await Promise.all(
    Array.from({ length: Math.min(64, urls.length) }, async () => {
      while (next < urls.length && !closed) await one(next++);
    }),
  );
  res.end();
}

/**
 * Shared library: servers, catalog, "continue watching" … live on the PC, so every browser,
 * phone and TV that opens this hub sees the same StreamGhor.
 */
const LIB = process.env.STREAMGHOR_LIBRARY_DIR || join(process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'StreamGhor') : join(homedir(), '.streamghor'), 'library');
const keyFile = (key: string) => (/^[a-zA-Z0-9:._-]{1,120}$/.test(key) ? join(LIB, key.replace(/:/g, '~') + '.json') : null);

function readBig(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((ok, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        fail(new Error('Too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', fail);
  });
}

let onLibraryChanged: (() => void) | null = null;

async function storeApi(req: IncomingMessage, res: ServerResponse, key: string) {
  const file = keyFile(decodeURIComponent(key));
  if (!file) return send(res, 400, 'bad key');
  if (req.method === 'GET') {
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(data);
    } catch {
      return send(res, 404, 'null', 'application/json');
    }
  }
  if (req.method === 'PUT') {
    const body = await readBig(req, 64 * 1024 * 1024);
    JSON.parse(body.toString('utf8')); // must be valid JSON
    mkdirSync(LIB, { recursive: true });
    const tmp = file + '.tmp';
    writeFileSync(tmp, body);
    renameSync(tmp, file);
    // new titles arrived from a scan → share them with the Stremio addon a little later
    if (/^items:/.test(decodeURIComponent(key))) onLibraryChanged?.();
    return send(res, 204, '');
  }
  if (req.method === 'DELETE') {
    rmSync(file, { force: true });
    return send(res, 204, '');
  }
  send(res, 405, 'Method not allowed');
}

// ── Stremio addon (this PC): http://127.0.0.1:7777/stremio/manifest.json ─────────────────
const nodeHttp: HttpClient = async (req) => {
  const { r, url } = await safeFetch(req.url, { method: req.method ?? 'GET', headers: req.headers, body: req.body, signal: AbortSignal.timeout(req.timeoutMs ?? 15000) });
  const headers: Record<string, string> = {};
  r.headers.forEach((v, k) => (headers[k] = v));
  let text = req.method === 'HEAD' ? '' : await r.text();
  if (text.length > MAX_RES) text = text.slice(0, MAX_RES);
  return { status: r.status, url, headers, text };
};

const ADDON_MANIFEST = manifest({
  id: 'net.streamghor.local',
  version: '1.0.0',
  name: 'স্ট্রিমঘর · StreamGhor (এই PC)',
  description: 'আপনার ISP-র সব BDIX FTP মুভি ও সিরিজ — স্ট্রিমঘর PC অ্যাপ থেকে। All BDIX FTP movies & series your ISP gives you, via the StreamGhor PC app.',
  logo: `http://127.0.0.1:${PORT}/icon.svg`,
});

async function stremio(req: IncomingMessage, res: ServerResponse, path: string) {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }
  const lib = loadLibrary(LIB);
  const out = await handleStremio(path.split('?')[0], { catalog: () => lib.catalog, resolve: (t) => resolveForAddon(lib, t, nodeHttp) }, ADDON_MANIFEST);
  res.writeHead(out.status, { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `max-age=${out.cache ?? 0}` });
  res.end(JSON.stringify(out.body));
}

async function findFile(urlPath: string): Promise<string | null> {
  for (const root of webDirs) {
    const file = normalize(join(root, urlPath));
    if (!file.startsWith(root + sep) && file !== root) return null;
    try {
      const st = await stat(file);
      if (st.isFile()) return file;
      if (st.isDirectory() && (await stat(join(file, 'index.html'))).isFile()) return join(file, 'index.html');
    } catch {
      /* try the next (older) UI */
    }
  }
  return null;
}

async function serveStatic(req: IncomingMessage, res: ServerResponse) {
  const urlPath = decodeURIComponent(new URL(req.url || '/', 'http://x').pathname);
  if (urlPath.includes('\0')) return send(res, 400, 'Bad request');
  const file = (await findFile(urlPath)) ?? join(webDirs[0], 'index.html');
  let data = await readFile(file);
  if (file.endsWith('index.html')) data = Buffer.from(data.toString().replace('<head>', '<head><script>window.__BDIX_HUB__=true</script>'));
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': file.endsWith('.html') ? 'no-cache' : 'public, max-age=604800',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}

function send(res: ServerResponse, status: number, body: string, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

const server = createServer(async (req, res) => {
  if (!isLocalClient(req)) return send(res, 403, 'StreamGhor Hub only serves your local network');
  // another website open in a browser on this network must not drive the hub: a browser always
  // names the page a POST/PUT/DELETE comes from, and it has to be the hub's own address
  const origin = req.headers.origin;
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' && origin && origin !== `http://${req.headers.host}`) return send(res, 403, 'Cross-site request refused');
  try {
    if (req.method === 'POST' && req.url === '/proxy') return await proxy(req, res);
    if (req.method === 'POST' && req.url === '/probe') return await probeMany(req, res);
    if (req.url?.startsWith('/store/')) return await storeApi(req, res, req.url.slice(7));
    if (req.url?.startsWith('/stremio/')) return await stremio(req, res, req.url.slice(8));
    if (req.method === 'POST' && req.url === '/hub-quit') {
      // a newer StreamGhor on this PC asks the older one to step aside (loopback only)
      const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
      if (ip !== '127.0.0.1' && ip !== '::1') return send(res, 403, 'no');
      send(res, 200, 'bye');
      setTimeout(() => process.exit(0), 300);
      return;
    }
    if (req.method === 'GET' && req.url === '/hub-info') return send(res, 200, JSON.stringify({ hub: true, lan: lanAddresses(), port: PORT, level: HUB_LEVEL, webVersion }), 'application/json');
    if (req.method === 'GET' || req.method === 'HEAD') return await serveStatic(req, res);
    send(res, 405, 'Method not allowed');
  } catch (e) {
    send(res, 502, e instanceof Error ? e.message : 'error');
  }
});

/**
 * Open StreamGhor in its own app window (Edge / Chrome) with audio-track switching turned on
 * (Chromium hides it behind a flag) and autoplay allowed. Falls back to the default browser.
 */
/** The browser the user picked as default (Windows), if it's Chromium-based we can open it as an app window. */
function defaultBrowserExe(): string | null {
  if (process.platform !== 'win32') return null;
  try {
    const out = execSync('reg query "HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice" /v ProgId', { encoding: 'utf8', windowsHide: true });
    const prog = /ProgId\s+REG_SZ\s+(\S+)/i.exec(out)?.[1] ?? '';
    const pf = [process.env['PROGRAMFILES(X86)'], process.env.PROGRAMFILES, process.env.LOCALAPPDATA].filter(Boolean) as string[];
    const rel = /^Brave/i.test(prog)
      ? 'BraveSoftware/Brave-Browser/Application/brave.exe'
      : /^Chrome/i.test(prog)
        ? 'Google/Chrome/Application/chrome.exe'
        : /^MSEdge/i.test(prog)
          ? 'Microsoft/Edge/Application/msedge.exe'
          : /^Vivaldi/i.test(prog)
            ? 'Vivaldi/Application/vivaldi.exe'
            : null;
    if (!rel) return null; // Firefox / others → normal default-browser open
    return pf.map((d) => join(d, rel)).find((f) => existsSync(f)) ?? null;
  } catch {
    return null;
  }
}

function findChromium(): string | null {
  const pf = [process.env['PROGRAMFILES(X86)'], process.env.PROGRAMFILES, process.env.LOCALAPPDATA].filter(Boolean) as string[];
  const win = pf.flatMap((d) => [join(d, 'BraveSoftware/Brave-Browser/Application/brave.exe'), join(d, 'Google/Chrome/Application/chrome.exe'), join(d, 'Microsoft/Edge/Application/msedge.exe')]);
  const mac = ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  const lin = ['/usr/bin/brave-browser', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  const list = process.platform === 'win32' ? win : process.platform === 'darwin' ? mac : lin;
  return list.find((f) => existsSync(f)) ?? null;
}

function openBrowser(url: string) {
  if (process.env.NO_OPEN) return;
  // the user's default browser first (Brave/Chrome/Edge…); only if that isn't Chromium-based do we
  // fall back to the plain default-browser open (no audio-track switching there)
  const browser = process.env.STREAMGHOR_DEFAULT_BROWSER ? null : process.platform === 'win32' ? defaultBrowserExe() : findChromium();
  if (browser) {
    const profile = join(process.env.LOCALAPPDATA ?? join(homedir(), '.streamghor'), process.env.LOCALAPPDATA ? 'StreamGhor/browser' : 'browser');
    const child = spawn(
      browser,
      [`--app=${url}`, `--user-data-dir=${profile}`, '--enable-blink-features=AudioVideoTracks', '--test-type', '--disable-features=Translate,TranslateUI', '--disable-translate', '--autoplay-policy=no-user-gesture-required', '--no-first-run', '--no-default-browser-check', '--start-maximized'],
      { detached: true, stdio: 'ignore' },
    );
    child.on('error', () => openDefault(url));
    child.unref();
    return;
  }
  openDefault(url);
}

function openDefault(url: string) {
  const cmd = process.platform === 'win32' ? `cmd /c start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd);
}

/** Windows closes the window instantly on a crash — keep it open so people can read why. */
function fatal(msg: string) {
  console.error(`\n  ✖ ${msg}\n`);
  if (process.platform === 'win32' && process.stdin.isTTY) {
    console.error('  Press Enter to close this window…');
    process.stdin.once('data', () => process.exit(1));
  } else process.exit(1);
}
process.on('uncaughtException', (e) => fatal('StreamGhor Hub stopped: ' + (e instanceof Error ? e.message : String(e))));

let takeover = false;
server.on('error', async (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/hub-info`);
      if (r.ok) {
        const info = (await r.json()) as { level?: number };
        if ((info.level ?? 1) < HUB_LEVEL && !takeover) {
          // an older StreamGhor is running → ask it to close and start this one instead
          takeover = true;
          await fetch(`http://127.0.0.1:${PORT}/hub-quit`, { method: 'POST' }).catch(() => {});
          await new Promise((ok) => setTimeout(ok, 1200));
          server.listen(PORT, '0.0.0.0');
          return;
        }
        if ((info.level ?? 1) < HUB_LEVEL) {
          return fatal('An older StreamGhor is still running. Close its black window (or end "StreamGhor" in Task Manager) and start StreamGhor again.');
        }
        console.log(`\n  StreamGhor is already running → opening http://localhost:${PORT}\n`);
        openBrowser(`http://localhost:${PORT}`);
        setTimeout(() => process.exit(0), 1500);
        return;
      }
    } catch {
      /* another program uses the port */
    }
    return fatal(`Port ${PORT} is used by another program. Close it, or start StreamGhor with a different port (set PORT=7788).`);
  }
  fatal(e.message);
});

server.listen(PORT, '0.0.0.0', async () => {
  const urls = lanAddresses().map((ip) => `http://${ip}:${PORT}`);
  const line = '─'.repeat(52);
  console.log(`\n  ${line}\n   🎬  StreamGhor Hub is running\n  ${line}`);
  console.log(`   This PC:            http://localhost:${PORT}`);
  for (const u of urls) console.log(`   TV / phone / tab:   ${u}`);
  console.log(`\n   Open the address above in any browser on the same Wi-Fi.`);
  console.log(`   Keep this window open while watching. Close it to stop.\n`);
  try {
    const QR = await import('qrcode');
    if (urls[0]) console.log(await QR.toString(urls[0], { type: 'terminal', small: true }));
  } catch {
    /* qr optional */
  }
  openBrowser(`http://localhost:${PORT}`);
  setTimeout(autoUpdate, 5000);
  setInterval(autoUpdate, 6 * 3600_000);
  if (!process.env.NO_SHARE) {
    const share = () => shareShelf(LIB, nodeHttp, (m) => console.log('  ' + m));
    let soon: NodeJS.Timeout | null = null;
    onLibraryChanged = () => {
      if (soon) clearTimeout(soon);
      soon = setTimeout(share, 90_000); // wait until the scan settles
    };
    setTimeout(share, Number(process.env.STREAMGHOR_SHARE_DELAY_MS) || 3 * 60_000);
    setInterval(share, 6 * 3600_000);
  }
});
