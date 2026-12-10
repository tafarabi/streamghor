<div align="center">

# StreamGhor

**সব BDIX মুভি, সিরিজ আর লাইভ টিভি, এক ঘরে।**

A home for every BDIX FTP and Live TV server in Bangladesh. Movies, series, anime and live TV from all the servers your ISP can reach, in one app, on any screen.

ফ্রি · ওপেন সোর্স · বিজ্ঞাপন নেই · বাংলা, English ও हिन्दी ভয়েস সার্চ

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-22c55e.svg)](LICENSE)
![Platforms](https://img.shields.io/badge/Android%20%7C%20Android%20TV%20%7C%20Samsung%20%7C%20LG%20%7C%20Windows%20%7C%20Web-e50914)

</div>

---

## Why it is useful

| | |
|---|---|
| **Zero setup** | Open the app and it finds every server that works on your ISP automatically. |
| **Latest first** | New uploads from every reachable server merged into Just added, Trending, Bangla, Hindi, Hollywood, South, Korean, Anime. |
| **One title, many servers** | The same movie on 4 servers shows as 1 card. The fastest server plays; if it fails, the next one does. |
| **Voice search in Bangla, English and Hindi** | Say "জেইলার", "पठान" or "avengers". Works with the TV remote mic. Typos are fine. |
| **Every screen** | Android phone, Android TV / Google TV / Mi Box, Samsung (Tizen), LG (webOS), Windows/Mac/Linux, and any browser through the Hub. |
| **Live TV** | Bangla, sports and news channels from LiveTV/IPTV servers, with CH+/CH- on the remote. |
| **Plays everything** | Built-in player with HLS, plus one-click Open in VLC / MX Player for HEVC/MKV/AC3 files. |
| **No accounts, no tracking** | Personal sessions never leave your device. |

## Install

This fork ships **no prebuilt binaries**. Build it yourself (see [Build](#build)); the APK lands in `apps/web/android/app/build/outputs/apk/release/`. Once you host your own release, these are the targets the project supports:

| Device | How |
|---|---|
| Android phone / tablet | Install the built `app-release.apk`. If Play Protect warns, tap Scan app, then Install. |
| Android TV / Google TV / Mi Box / Fire TV | Same APK, installed with "Downloader" or a USB stick ([guide](docs/INSTALL.md#android-tv)). |
| Windows / Mac / Linux | Run the Hub (`apps/hub`). It opens in your browser and prints a link for every TV and phone in the house. |
| Samsung smart TV (2018+, Tizen 4+) | Build the `.wgt` from `apps/tv`, turn on Developer Mode, install with [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) ([guide](docs/INSTALL.md#samsung--lg-tv)). |
| LG smart TV (webOS) | Build the `.ipk` from `apps/tv`, install with LG Developer Mode + webOS Dev Manager ([guide](docs/INSTALL.md#samsung--lg-tv)). |

> **Why not just a website?** BDIX servers live on private addresses (`10.x`, `172.16.x`) and do not let other websites read them. So the app has to run inside your network: on your phone or TV, or on the Hub on your PC.

## How it works

```
          +--------------- Directory server (optional, off by default) ----------------+
          |  public server list - "works on ISP X" stats - posters/info (TMDB proxy)   |
          +---------------^------------------------------------------------+-----------+
        reach reports     |                                                | server list
                          |                                                v
   +----------------------+---- StreamGhor app (your phone / TV / PC) -----------------+
   |  probe servers -> scan newest-first -> merge titles -> rows -> play fastest server |
   +---------------------------------------+--------------------------------------------+
                                           | only inside your ISP
     h5ai FTP - Apache/nginx index - Emby - Jellyfin - PHP movie sites - FlixHub - LiveTV / IPTV
```

* **Connectors** for every server type found on real BDIX networks ([research notes](docs/server-research.md)): h5ai (DhakaFlix, Discovery), autoindex, Emby/Jellyfin, CinePlex-style PHP CMS, FlixHub, Softin ISP CMS, Flussonic LiveTV, M3U.
* **Paste any link** and it is detected automatically. Portal pages add all their partner servers at once.
* **Local scan by default.** StreamGhor ships no server list; it discovers what your own ISP can reach. A community directory is optional and off unless you configure one.

## Configuration

StreamGhor talks to no external backend by default. Set these at build time to use your own (never the upstream project's):

| Variable | Purpose | Default |
|---|---|---|
| `VITE_UPDATE_BASE` | Self-update server (serves `app/version.json` + `app/bundle.zip`). CI sets it to GitHub Pages and publishes an update on every `v*` tag (`scripts/make-update.mjs`). | empty locally, self-updates off |
| `VITE_DIRECTORY_URL` | Your community directory (shared server list + Stremio addon). | empty, local scan only |

Example: `VITE_DIRECTORY_URL=https://your-directory.example.com npm run build -w apps/web`

## Security and privacy

* Only public server addresses are shared, never passwords or session tokens (stripped on the device and on the server).
* The Hub answers only devices on your local network, fetches only BDIX-style addresses, and re-checks every redirect and DNS answer (blocks `localhost`, cloud metadata and other SSRF tricks).
* A directory server, if you run one, has rate limits, size limits, input cleaning, salted-hash IPs (never stored raw), and a token-protected moderation API.
* Server pages are parsed as text. Nothing from a server is ever executed.

See [SECURITY.md](SECURITY.md).

## Build

```bash
git clone https://github.com/tafarabi/streamghor && cd streamghor
npm install
npm test                 # tests against realistic mock servers
npm run mock             # fake BDIX servers on 127.0.0.1:18080-18087
npm run build -w apps/web && node scripts/android-setup.mjs   # web build + native Android project
cd apps/web/android && ./gradlew assembleRelease              # needs JDK 17 + Android SDK
```

Sign the release APK with your own keystore before distributing it.

| Folder | What |
|---|---|
| `packages/core` | Server connectors, filename parser, catalog, search (pure TypeScript, tested). |
| `apps/web` | The app (React + Tailwind + TV spatial navigation). Same code on every platform. |
| `apps/web/android` | Capacitor Android project (phone + Android TV, native HTTP, VLC/MX hand-off, voice). |
| `apps/hub` | PC Hub: serves the app to every TV/phone browser and fetches BDIX listings safely. |
| `apps/tv` | Samsung Tizen and LG webOS packaging. |
| `directory` | Optional community directory: Cloudflare Worker + D1 ([deploy guide](docs/DIRECTORY.md)). |

**Add a new server type?** Write a `Connector` in `packages/core/src/connectors/`, add a mock in `scripts/mock-servers.mjs`, add a test. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

* **Code:** [GNU AGPL-3.0](LICENSE). You may use, study and improve it. If you share a modified version, or run it as a network service, you must publish your full source under the same license and keep the copyright notices intact.
* **Names and logos** are governed by [TRADEMARKS.md](TRADEMARKS.md) and are not covered by the code license. If you redistribute a modified build, give it your own name and icon.

## Disclaimer

StreamGhor is a neutral media browser, like VLC or Kodi. It hosts no videos and ships no server list. It only shows servers that users add and that your own ISP already provides. Respect the rules of your ISP and the rights of content owners. Server owners can ask for a server to be removed via an issue.
