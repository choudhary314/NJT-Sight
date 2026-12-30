# NJT Sight

**See your next three NJ Transit trains right inside your Even Realities G2 glasses.**

NJT Sight brings a clean, glanceable NJ Transit rail departure board—destination, track, countdown, and status—straight to your **Even Realities G2** smart glasses. It automatically opens to the NJ Transit station closest to you, lets you flip through your regular stops hands-free, and runs right from your phone inside the Even app with no server required.

- **Interactive Showcase & Visual Guide:** [https://choudhary314.github.io/NJT-Sight/](https://choudhary314.github.io/NJT-Sight/)
- **Download Latest `.ehpk`:** [GitHub Releases](https://github.com/choudhary314/NJT-Sight/releases/latest)
- **Requirements:** Even Realities G2 glasses · Even App `2.2.10` or newer

---

## Even G2 Optical HUD Screenshots & Icon

Ready-to-upload Even Hub listing assets: `24 × 24 px` 8-bit grayscale app icon ([`docs/icon-24x24.png`](./docs/icon-24x24.png)) and `576 × 288 px` PNG HUD screenshots in [`docs/screenshots/`](./docs/screenshots/):

| Through-the-Lens Platform POV (NY Penn) | 1:1 Optical Dark Waveguide (NY Penn) |
| :---: | :---: |
| ![NY Penn Platform POV](docs/screenshots/01-ny-penn-platform-pov.png) | ![NY Penn Optical Dark](docs/screenshots/02-ny-penn-optical-dark.png) |

| Nearest-Station GPS Match (Rahway) | Double-Tap Rail Line Filter (Secaucus · NEC) |
| :---: | :---: |
| ![Nearest Station Rahway](docs/screenshots/03-nearest-gps-rahway.png) | ![Secaucus NEC Filter](docs/screenshots/04-line-filter-secaucus-nec.png) |

| Hoboken Terminal Multi-Line Hub |
| :---: |
| ![Hoboken Terminal Live](docs/screenshots/05-hoboken-terminal-live.png) |

---

## What It Does

- **Finds your closest station automatically:** Uses your phone's GPS on-device (your coordinates never leave your phone) to match you to the nearest of all **158 NJ Transit rail stations** across all **9 rail lines**. Pick another station manually anytime and NJT Sight respects your choice.
- **Hands-free station switching:** Star your regular stops (NY Penn, Newark Penn, Secaucus, Hoboken, Rahway, Woodbridge, Metropark, or any other stop) and swipe through them without pulling out your phone.
- **Clean, framed glasses display:** Separates Destination, Track, Countdown, and Status into framed boxes so text stays crisp and aligned on the G2's monochrome green lenses.
- **Stay signed in for up to 30 days:** Works right away in Demo Mode, connects to a $0/month Cloudflare Worker proxy for live NJ Transit trains and track numbers (with opt-in **30-day Stay Signed In** that silently renews NJ Transit's daily token), or saves a free Transitland key privately inside the Even app until you tap **Disconnect**.

---

## Getting Started on Your Glasses

1. **Download `njt-sight.ehpk`** from the [Releases page](https://github.com/choudhary314/NJT-Sight/releases/latest).
2. **Install it in the Even App** (`2.2.10+`) and open **NJT Sight** with your G2 glasses connected.
3. **Allow location (optional)** so NJT Sight opens straight to your nearest station.
4. **Connect live trains (optional):** Open **Account & Setup** to sign in with your own free [NJ Transit Developer Portal](https://developer.njtransit.com/) account (check **Stay signed in for 30 days** so you only log in once a month) via a free Cloudflare Worker proxy, or paste a free [Transitland](https://www.transit.land/) API key for zero-server scheduled timetables.

### Data Feed Options

| Feed Option | Hosting Cost | What You See |
| :--- | :---: | :--- |
| **Demo Mode** | $0 (on-device) | Realistic simulated departures, tracks, and statuses for testing |
| **Transitland Free Key** | $0 (on-device) | Official published NJ Transit rail schedules* |
| **NJ Transit RailData via Cloudflare Worker** | **$0/mo** (Free Tier) | **True real-time DepartureVision delays, boarding alerts, and live NY Penn / Hoboken track numbers** |

*\*NJ Transit gates its live rail delays and track assignments behind free registered developer credentials at [developer.njtransit.com](https://developer.njtransit.com) and blocks direct browser/WebView requests via CORS. Deploying the included [`worker/`](./worker/README.md) proxy on Cloudflare Workers ($0/month free tier, 100k req/day, zero cold starts) unlocks live NJ Transit data on your glasses.*

---

## Controls (G2 Rear Temple TouchBars & Even R1 Ring)

On Even Realities G2 glasses, the **TouchBars** are built into the **rear temple tips behind your ears** on both arms. You can also use the optional **Even R1 Ring** on your index finger (touchpad facing your thumb) for the exact same controls:

| Gesture (G2 Rear Temple Tip or R1 Ring) | Desktop Preview Key | Action |
| :--- | :---: | :--- |
| **Swipe Up / Back** | `ArrowUp` | Switch to previous favorite station |
| **Swipe Down / Forward** | `ArrowDown` | Switch to next favorite station |
| **Single Tap** | `R` | Refresh departures immediately |
| **Press & Hold** | `L` | Filter by rail line (`All` → `NEC` → `NJCL` → …) |
| **Double Tap** | `Esc` | Open system exit confirmation (`shutDownPageContainer(1)`) |

- **Privacy Policy:** [https://choudhary314.github.io/NJT-Sight/privacy.html](https://choudhary314.github.io/NJT-Sight/privacy.html)

---

## Supported NJ Transit Rail Lines (158 Stations)

- **NEC** — Northeast Corridor (New York Penn ↔ Trenton)
- **NJCL** — North Jersey Coast Line (New York Penn / Hoboken ↔ Long Branch / Bay Head)
- **ME** — Morris & Essex Lines (Morristown Line & Gladstone Branch)
- **MOBO** — Montclair-Boonton Line
- **RVL** — Raritan Valley Line
- **MBPJ** — Main / Bergen County & Port Jervis Lines
- **PVL** — Pascack Valley Line
- **ACRL** — Atlantic City Rail Line
- **PRN** — Princeton Branch (Dinky)

---

## Under the Hood (For Developers)

### 576 × 288 Optical HUD Layout

Even G2 firmware renders `TextContainerProperty` boxes in a proportional font at a fixed `27px` line height. NJT Sight uses **7 non-overlapping framed containers** (within the SDK's 8-container limit) so columns align cleanly without space-padding drift.

```text
+--------------------------------------------------+  +------------------+  y: 0..46
| #1 njt-station  (0,0  422x46)                    |  | #2 njt-clock     |
| NY PENN [NY] | ALL LINES                         |  | 5:12 PM          |
+--------------------------------------------------+  +------------------+
                                                                            4px gap
+--------------------------+  +--------+  +--------+  +------------------+  y: 52..236
| #3 njt-dest *            |  | #4 trk |  | #5 eta |  | #6 njt-status    |
| (0,52  226x184)          |  | 88x184 |  | 92x184 |  | (418,52 158x184) |
|                          |  |        |  |        |  |                  |
| DESTINATION              |  | TRK    |  | IN     |  | STATUS           |
| --------------           |  | ----   |  | ----   |  | ---------        |
| TRENTON                  |  | 7      |  | NOW    |  | BOARDING         |
| LONG BRANCH              |  | 12     |  | 4m     |  | ON TIME          |
| NEWARK PENN              |  | --     |  | 14m    |  | +6M LATE         |
+--------------------------+  +--------+  +--------+  +------------------+
                                                                            4px gap
+------------------------------------------------------------------------+  y: 242..288
| #7 njt-footer  (0,242  576x46)                                         |
| FAV 1/8 | SWIPE: SWITCH | TAP: SYNC | LIVE                             |
+------------------------------------------------------------------------+
  * Container #3 sets isEventCapture: 1 (exactly one capture container per page)
```

### System Architecture

```mermaid
flowchart LR
  subgraph Phone["Even App WebView (Phone / .ehpk)"]
    UI["React Companion UI\n1:1 Preview & Directory"]
    GPS["Location Service\nHaversine over 158 NJT Stations"]
    Store["Even App Private Storage\nEncrypted Session / Key & Proxy URL"]
    HUD["HUD Frame Builder\n7 Framed LVGL Containers"]
    Bridge["EvenHubBridgeClient\n@evenrealities/even_hub_sdk"]
    Transit["Client Transit Service\nStandalone or Proxy"]
  end

  subgraph Glasses["Even Realities G2"]
    LVGL["576x288 Waveguide Display\n4-bit Monochrome Green"]
    Input["Rear Temple TouchBars & R1 Ring"]
  end

  subgraph Providers["Transit Data Sources"]
    Demo["Local Demo Engine"]
    TL["Transitland v2 REST API\nPublished NJT GTFS"]
    Proxy["Cloudflare Worker Proxy\nworker/ ($0/mo Free Tier)"]
    NJT["NJ Transit RailData API\nLive Delays & Tracks"]
  end

  UI --> HUD --> Bridge
  GPS --> UI
  Store <--> Transit
  UI <--> Transit
  Bridge <-->|"Flutter Bridge to BLE"| LVGL
  Input -->|"onEvenHubEvent"| Bridge
  Bridge -->|"Gesture Actions"| UI
  Transit --> Demo
  Transit -->|"Direct HTTPS"| TL
  Transit -.->|"CORS-Safe HTTPS + Bearer"| Proxy
  Proxy -.->|"AES-GCM Token or Secrets"| NJT
```

### Startup, GPS, Session Refresh & Gesture Sequence

```mermaid
sequenceDiagram
  autonumber
  participant User as Commuter
  participant App as NJT Sight WebView
  participant SDK as Even Hub SDK
  participant G2 as Even G2 Glasses
  participant Worker as Cloudflare Worker Proxy
  participant NJT as NJ Transit RailData

  User->>App: Open NJT Sight in Even App
  App->>SDK: waitForEvenAppBridge()
  par Restore Saved Session
    App->>SDK: getLocalStorage("njtsight_njt_session" / proxy URL)
    SDK-->>App: Sealed AES-GCM token (24h or 30d)
  and Nearest Station
    App->>SDK: getAppLocation(Medium)
    SDK-->>App: Phone GPS (lat, lng)
    App->>App: Haversine match -> closest NJT station
  end

  App->>Worker: GET /api/njtransit/departures (Bearer token)
  alt Daily 24h NJT token expired (30-day opt-in active)
    Worker->>NJT: POST /getToken (silent re-auth)
    NJT-->>Worker: Fresh 24h UserToken
    Worker->>Worker: Re-seal AES-GCM token (preserves 30d cap)
  end
  Worker->>NJT: POST /getTrainSchedule19Rec (25s cache)
  NJT-->>Worker: Live departures, delays & track numbers
  Worker-->>App: Departures JSON (+ X-Refreshed-Session-Token if renewed)
  App->>SDK: createStartUpPageContainer(7 framed boxes)
  SDK->>G2: Render 576x288 HUD

  loop Polling & Clock Tick
    App->>SDK: textContainerUpgrade(changed boxes only)
    SDK->>G2: Flicker-free differential update
  end

  User->>G2: Swipe rear temple TouchBar or R1 Ring
  G2-->>SDK: onEvenHubEvent(SCROLL_BOTTOM_EVENT)
  SDK-->>App: Switch favorite (locks manual override)
  App->>Worker: Fetch departures for next favorite
  App->>SDK: textContainerUpgrade(updated columns)
```

### Data Provider Routing

```mermaid
flowchart TD
  Start["Load Station Departures"] --> Mode{"Proxy Configured?"}
  Mode -->|"No (Standalone .ehpk)"| Key{"Transitland Key\nConnected?"}
  Key -->|"Yes"| TL["Transitland v2 REST API\nf-dr5-nj~transit~rail\nPublished NJT GTFS Schedules"]
  Key -->|"No"| Demo["Local NJT Demo Engine\nSimulated Schedules"]

  Mode -->|"Yes (Cloudflare Worker\nworker/)"| Creds{"Worker Mode?"}
  Creds -->|"Public Multi-User\n(SESSION_SECRET + User Login)"| NJT["NJ Transit DepartureVision\nLive Delays, Boarding & Tracks\n(24h or 30d Auto-Refresh Token)"]
  Creds -->|"Private Single-User\n(NJT_USERNAME / NJT_PASSWORD)"| NJT
  Creds -->|"Transitland Key"| TL
  Creds -->|"None"| Demo
```

### Free Live NJ Transit Proxy on Cloudflare Workers ($0/month)

See [`worker/README.md`](./worker/README.md) for the full guide. You can deploy in two modes on Cloudflare's free tier (100,000 requests/day, zero cold starts):

- **Public Multi-User Mode (zero hardcoded NJT credentials—safe to share with everyone):**
  ```bash
  npx wrangler login
  npx wrangler deploy -c worker/wrangler.toml
  npx wrangler secret put SESSION_SECRET -c worker/wrangler.toml
  ```
  Each commuter signs in with their own free NJ Transit login on their phone. Sessions are sealed with `AES-256-GCM` on the Worker (never stored in any server database), saved privately inside the Even app on phone (never browser `localStorage`), and support an opt-in **Stay signed in for 30 days** checkbox that silently renews NJ Transit's 24-hour token.

- **Personal Zero-Login Mode (private Worker just for yourself):**
  ```bash
  npx wrangler secret put NJT_USERNAME -c worker/wrangler.toml
  npx wrangler secret put NJT_PASSWORD -c worker/wrangler.toml
  ```

After deploying, either paste your `https://njt-sight-proxy.<subdomain>.workers.dev` URL inside the phone app (**Account & Setup → Cloudflare Worker Proxy URL**) or set it as a GitHub Actions Repository Variable named `VITE_API_BASE_URL` so your `.ehpk` releases automatically bake in the URL and whitelist its origin in `app.json`.

### Local Development & Manual Packing

```bash
npm install
npm run dev      # Local simulator at http://localhost:3000
npm run build
evenhub pack app.json dist -o njt-sight.ehpk
```

### Automated Builds & GitHub Pages

- **Automated Releases (`.github/workflows/release-evenhub.yml`):** Every push to `main` builds and uploads `njt-sight.ehpk` as an Actions artifact. If `VITE_API_BASE_URL` is set in GitHub Actions Variables, it automatically bakes the proxy URL into the bundle and whitelists its origin in `app.json`. Bumping `version` in `app.json` (or pushing a `v*` tag / clicking **Run workflow**) publishes a GitHub Release with `njt-sight-v<version>.ehpk`, `njt-sight.ehpk`, and `SHA256SUMS.txt`.
- **Cloudflare Worker Auto-Deploy (`.github/workflows/deploy-worker.yml`):** Optionally add `CLOUDFLARE_API_TOKEN` to GitHub Secrets to redeploy `worker/` automatically on changes.
- **GitHub Pages (`/docs`):** Enable **Settings → Pages → Deploy from a branch → `main` / `/docs`** to host the interactive documentation showcase at `https://choudhary314.github.io/NJT-Sight/`.
