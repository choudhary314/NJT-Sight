# NJT Sight

**Heads-up NJ Transit rail departures for Even Realities G2 smart glasses.**

NJT Sight is an **Even Hub** plugin and companion web application that projects the next three NJ Transit trains—destination, track, countdown, and status—onto the Even G2's `576 × 288` monochrome green optical waveguide display. It runs standalone on your phone inside the Even app (`.ehpk`) with zero server required, or alongside an Express proxy for NJ Transit's native real-time RailData API.

- **Documentation & Interactive Visual Showcase:** [https://choudhary314.github.io/NJT-Sight/](https://choudhary314.github.io/NJT-Sight/)
- **Target Hardware:** Even Realities G2 (`576 × 288 px`, 4-bit monochrome green LVGL canvas)
- **SDK:** `@evenrealities/even_hub_sdk` `0.0.16` (Even App `2.2.10+`)
- **Rail Coverage:** 158 NJ Transit rail stations across all 9 rail lines

---

## Key Features

- **7-Container Framed Optical HUD:** Uses native LVGL container borders (`borderWidth`, `borderColor`, `borderRadius`, `paddingLength`) and fixed `27px` line-height column geometry so proportional firmware fonts stay aligned across Destination, Track, ETA, and Status.
- **Flicker-Free Differential Updates:** Initializes the display once via `createStartUpPageContainer`, then pushes per-container diffs via `textContainerUpgrade` (with automatic `rebuildPageContainer` fallback and BLE reconnect recovery).
- **Automatic Nearest-Station Detection:** Uses Even Hub's native `bridge.getAppLocation()` (with browser Geolocation fallback) and Haversine matching across all 158 NJ Transit stations to auto-select your closest stop on launch—while immediately yielding to any manual station choice or temple swipe.
- **Hands-Free Temple & R1 Ring Controls:** Cycle pinned favorites, force-sync departures, filter rail lines, and step optical brightness (`1–4`) directly from the G2 temple touchpad or R1 ring.
- **Private On-Device Key Persistence:** Saves your Transitland API key inside Even App's private per-app storage (`bridge.setLocalStorage`) so it reconnects automatically across restarts until you tap **Disconnect**.
- **1:1 Optical Simulator & Payload Inspector:** Preview the exact 7-container `576 × 288` layout in any desktop or mobile browser, inspect live SDK JSON payloads, and simulate every hardware gesture.

---

## 576 × 288 Optical HUD Layout

Because the Even G2 firmware renders `TextContainerProperty` strings in a proportional sans-serif font at a fixed `27px` line height, NJT Sight splits the canvas into **7 non-overlapping framed containers** (within the SDK's 8-container text limit) so columns never drift or collapse.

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

### Hardware Container Specification

| ID | Container Name | Position `(x, y)` | Size `(w × h)` | Border (`w / color / r`) | Padding | Text Luminance | Event Capture |
| :-: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `1` | `njt-station` | `(0, 0)` | `422 × 46` | `1px / 11 / 4px` | `8px` | Primary (`1..4`) | `0` |
| `2` | `njt-clock` | `(428, 0)` | `148 × 46` | `1px / 8 / 4px` | `8px` | Primary (`1..4`) | `0` |
| `3` | `njt-dest` | `(0, 52)` | `226 × 184` | `1px / 12 / 4px` | `8px` | Primary (`1..4`) | **`1`** |
| `4` | `njt-track` | `(230, 52)` | `88 × 184` | `1px / 9 / 4px` | `8px` | Primary (`1..4`) | `0` |
| `5` | `njt-eta` | `(322, 52)` | `92 × 184` | `1px / 12 / 4px` | `8px` | Primary (`1..4`) | `0` |
| `6` | `njt-status` | `(418, 52)` | `158 × 184` | `1px / 7 / 4px` | `8px` | Secondary (`1..3`) | `0` |
| `7` | `njt-footer` | `(0, 242)` | `576 × 46` | `1px / 6 / 4px` | `8px` | Muted (`1..2`) | `0` |

---

## System Architecture

```mermaid
flowchart LR
  subgraph Phone["Even App WebView (Phone / .ehpk)"]
    UI["React Companion UI\n1:1 HUD Preview & Station Directory"]
    GPS["Location Service\nHaversine over 158 NJT Stations"]
    Store["Even App Native Storage\nTransitland Key (Private)"]
    HUD["HUD Frame Builder\n7 Framed LVGL Containers"]
    Bridge["EvenHubBridgeClient\n@evenrealities/even_hub_sdk"]
    Transit["Client Transit Service\nAuto-detects Standalone vs Proxy"]
  end

  subgraph Glasses["Even Realities G2 Glasses"]
    LVGL["576x288 Waveguide Display\n4-bit Monochrome Green"]
    Input["Temple Touchpad & R1 Ring\nSwipe / Tap / Double-Tap / Long-Press"]
  end

  subgraph Providers["Transit Data Sources"]
    Demo["Local Demo Engine\nZero-Network Schedule Sim"]
    TL["Transitland v2 REST API\nNJ Transit GTFS Schedule"]
    Proxy["Optional Express Proxy\nserver.ts"]
    NJT["NJ Transit RailData API\nLive Delays & Track Numbers"]
  end

  UI --> HUD --> Bridge
  GPS --> UI
  Store <--> Transit
  UI <--> Transit
  Bridge <-->|"Flutter InAppWebView -> BLE"| LVGL
  Input -->|"onEvenHubEvent"| Bridge
  Bridge -->|"Gesture Actions"| UI

  Transit --> Demo
  Transit -->|"Direct HTTPS"| TL
  Transit -.->|"Optional VITE_API_BASE_URL"| Proxy
  Proxy -.->|"In-Memory Bearer Session"| NJT
```

---

## Startup, GPS & Gesture Lifecycle

```mermaid
sequenceDiagram
  autonumber
  participant User as Commuter (G2 + Phone)
  participant App as NJT Sight WebView
  participant SDK as Even Hub SDK Bridge
  participant G2 as Even G2 Glasses
  participant API as Transit Feed

  User->>App: Open NJT Sight in Even App
  App->>SDK: waitForEvenAppBridge()
  par Restore Saved Key
    App->>SDK: getLocalStorage("njtsight_transitland_apikey")
    SDK-->>App: Saved key (if previously connected)
  and Detect Nearest Station
    App->>SDK: getAppLocation(Medium accuracy)
    SDK-->>App: Phone GPS (lat, lng)
    App->>App: Haversine match -> closest of 158 NJT stations
  end

  App->>API: Fetch upcoming departures for station
  API-->>App: Next trains (destination, track, ETA, status)
  App->>SDK: createStartUpPageContainer(7 framed TextContainers)
  SDK->>G2: Render 576x288 LVGL grid

  loop Polling & Clock Tick
    App->>SDK: textContainerUpgrade(changed containers only)
    SDK->>G2: Flicker-free differential text update
  end

  User->>G2: Swipe Down on temple / R1 ring
  G2-->>SDK: onEvenHubEvent(SCROLL_BOTTOM_EVENT)
  SDK-->>App: Switch to next favorite (locks manual override)
  App->>API: Fetch departures for next favorite
  App->>SDK: textContainerUpgrade(updated columns)
```

---

## Data Providers & Capabilities

```mermaid
flowchart TD
  Start["Load Station Departures"] --> Mode{"Runtime Mode?"}
  Mode -->|"Standalone .ehpk (Phone)"| Key{"Transitland Key\nConnected?"}
  Key -->|"Yes"| TL["Transitland v2 REST API\nf-dr5-nj~transit~rail\nPublished NJT GTFS Schedules"]
  Key -->|"No"| Demo["Local NJT Demo Engine\nSimulated Peak & Off-Peak Trains"]

  Mode -->|"Hosted Express Proxy\n(server.ts)"| Creds{"Active Session?"}
  Creds -->|"NJ Transit RailData"| NJT["NJ Transit DepartureVision\nLive Delays, Boarding & Tracks"]
  Creds -->|"Transitland Key"| TL
  Creds -->|"None"| Demo
```

| Provider | Works Standalone on Phone (`.ehpk`) | Live Delays & Boarding | Live Track Numbers | Credential Storage |
| :--- | :---: | :---: | :---: | :--- |
| **Demo Mode** | Yes (zero setup) | Simulated | Simulated | None |
| **Transitland v2 API** | Yes (direct HTTPS) | Published GTFS schedule* | `--` (not in public GTFS) | Even App private storage (`setLocalStorage`) |
| **NJ Transit RailData** | Requires hosted Express proxy | Yes (real-time DepartureVision) | Yes (live track postings) | Server RAM session token only (24h TTL) |

*\*Note: Verified against Transitland Atlas (`feeds/nj-transit.dmfr.json`)—NJ Transit only publishes static `gtfs` (`rail_data.zip`) to open aggregators and restricts real-time RailData/GTFS-RT behind authenticated developer credentials at [developer.njtransit.com](https://developer.njtransit.com).*

---

## Hardware Controls (Even G2 & R1 Ring)

| Hardware Gesture | Desktop Shortcut | Action |
| :--- | :---: | :--- |
| **Swipe Up** (`SCROLL_TOP_EVENT`) | `ArrowUp` | Switch to previous pinned favorite station |
| **Swipe Down** (`SCROLL_BOTTOM_EVENT`) | `ArrowDown` | Switch to next pinned favorite station |
| **Single Tap** (`CLICK_EVENT`) | `R` | Force-refresh departures immediately |
| **Double Tap** (`DOUBLE_CLICK_EVENT`) | `L` | Cycle rail line filter (`ALL` → `NEC` → `NJCL` → …) |
| **Long Press** (`LONG_PRESS_EVENT`) | `B` | Step waveguide luminance (`LUM 1/4` through `4/4`) |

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

Default glasses favorites include **NY Penn (`NY`)**, **Newark Penn (`NP`)**, **Secaucus Junction (`SEC`)**, **Hoboken (`HB`)**, **Princeton Junction (`PJ`)**, **Rahway (`RH`)**, **Woodbridge (`WB`)**, and **Metropark (`MP`)**, customizable from the sidebar.

---

## Local Development & Packaging for Even Hub

### Prerequisites

- Node.js `20+`
- Even Hub CLI (`npm install -g @evenrealities/evenhub-cli`)
- Even App `2.2.10+` paired with Even Realities G2 glasses

### Run Locally (Web Simulator + Express Proxy)

```bash
npm install
npm run dev
```

Open `http://localhost:3000` to use the 1:1 optical HUD simulator, Departure Board, Payload Inspector, and Account & Setup tools.

### Build & Pack `.ehpk` for Even Hub

```bash
npm install
npm run build
evenhub pack app.json dist -o njt-sight.ehpk
```

Install `njt-sight.ehpk` in the Even Realities app. Permissions declared in `app.json`:
- `network` — whitelisted strictly to `https://transit.land`
- `location` — used on-device to find the nearest NJ Transit rail station

### Hosting the Documentation Site on GitHub Pages

This repository includes a self-contained static showcase in `/docs/index.html` with interactive Even G2 SVG drawings and rendered Mermaid diagrams:

1. Push to GitHub (`main` branch).
2. Open **Settings → Pages** in your GitHub repository.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**, select **`main`** and folder **`/docs`**, and click **Save**.
4. Your site will go live at `https://<your-username>.github.io/NJT-Sight/`.
