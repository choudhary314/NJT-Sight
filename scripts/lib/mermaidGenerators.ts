import type { RepoArchitectureSnapshot } from './repoIntrospector.ts';

export interface GeneratedDiagram {
  id: string;
  title: string;
  subtitle: string;
  mermaid: string;
}

function escapeMermaidLabel(label: string): string {
  return label.replace(/"/g, "'").replace(/\r?\n/g, '\\n');
}

function buildSystemArchitectureDiagram(snap: RepoArchitectureSnapshot): GeneratedDiagram {
  const widgetEnabled = snap.widget.enabled;
  const routeCount = snap.routes.filter((r) => r.path.startsWith('/api/')).length;
  const cardSpec = snap.widget.card
    ? `${snap.widget.card.width}x${snap.widget.card.height} (${snap.widget.card.containerCount} boxes)`
    : '';
  const expSpec = snap.widget.expanded
    ? `${snap.widget.expanded.width}x${snap.widget.expanded.height} (${snap.widget.expanded.containerCount} boxes)`
    : '';

  const lines: string[] = [
    'flowchart LR',
    '  subgraph Phone["Even App WebView (Phone / .ehpk)"]',
    `    UI["React Companion UI\\n1:1 Preview & ${snap.transit.stationCount}-Station Directory"]`,
    `    GPS["Location Service\\nHaversine over ${snap.transit.stationCount} NJT Stations"]`,
    '    Store["Even App Private Storage\\nEncrypted Session, Proxy URL & Widget Keys"]',
    `    HUD["HUD Frame Builder\\n${snap.hud.containerCount} Framed LVGL Containers"]`,
    '    Bridge["EvenHubBridgeClient\\n@evenrealities/even_hub_sdk"]',
    '    Transit["Client Transit Service\\nStandalone or Proxy"]',
  ];

  if (widgetEnabled) {
    lines.push(
      `    WidgetSync["Widget Sync & Manifest\\n${snap.widget.pollIntervalSeconds}s Background Poll"]`,
    );
  }

  lines.push(
    '  end',
    '',
    '  subgraph Glasses["Even Realities G2"]',
    `    LVGL["${snap.hud.width}x${snap.hud.height} Waveguide HUD\\n4-bit Monochrome Green"]`,
    '    Input["Rear Temple TouchBars & R1 Ring"]',
  );

  if (widgetEnabled) {
    lines.push(
      `    DashWidget["G2 Dashboard Widget\\nCard ${cardSpec}\\nExpanded ${expSpec}"]`,
    );
  }

  lines.push(
    '  end',
    '',
    '  subgraph Feeds["Transit Data Sources"]',
    '    Demo["Local Demo Engine"]',
    '    TL["Transitland v2 REST\\nPublished NJT GTFS"]',
    `    Proxy["Cloudflare Worker Proxy\\n${routeCount} API Routes ($0/mo Free Tier)"]`,
    '    NJT["NJ Transit RailData\\nLive Delays & Tracks"]',
    '  end',
    '',
    '  UI --> HUD --> Bridge',
    '  GPS --> UI',
    '  Store <--> Transit',
    '  UI <--> Transit',
    '  Bridge <-->|"Flutter Bridge to BLE"| LVGL',
    '  Input -->|"onEvenHubEvent"| Bridge',
    '  Bridge -->|"Gesture Actions"| UI',
    '  Transit --> Demo',
    '  Transit -->|"Direct HTTPS"| TL',
    '  Transit -.->|"CORS-Safe HTTPS + Bearer"| Proxy',
    '  Proxy -.->|"AES-GCM Token or Secrets"| NJT',
  );

  if (widgetEnabled) {
    lines.push(
      '  UI --> WidgetSync',
      '  WidgetSync --> Store',
      '  Store -.->|"GET /api/njtransit/widget"| Proxy',
      '  Proxy -.->|"Card & Expanded Bindings"| DashWidget',
    );
  }

  return {
    id: 'system-architecture',
    title: 'System Architecture',
    subtitle: widgetEnabled
      ? `Even App WebView ↔ Even Hub SDK ↔ Even G2 HUD + Dashboard Widget (${snap.transit.stationCount} stations, ${routeCount} API routes)`
      : `Even App WebView ↔ Even Hub SDK ↔ Even G2 Glasses (${snap.transit.stationCount} stations, ${routeCount} API routes)`,
    mermaid: lines.join('\n'),
  };
}

function buildRuntimeSequenceDiagram(snap: RepoArchitectureSnapshot): GeneratedDiagram {
  const widgetEnabled = snap.widget.enabled;
  const lines: string[] = [
    'sequenceDiagram',
    '  autonumber',
    '  participant User as Commuter',
    '  participant App as NJT Sight WebView',
    '  participant SDK as Even Hub SDK',
    '  participant G2 as Even G2 Glasses',
    '  participant Worker as Cloudflare Worker',
    '  participant NJT as NJ Transit RailData',
    '',
    '  User->>App: Open NJT Sight in Even App',
    '  App->>SDK: waitForEvenAppBridge()',
    '  par Restore Session',
    '    App->>SDK: getLocalStorage("njtsight_njt_session" / proxy URL)',
    '    SDK-->>App: Sealed AES-GCM token (24h or 30d)',
    '  and Nearest Station',
    '    App->>SDK: getAppLocation(Medium)',
    '    SDK-->>App: Phone GPS (lat, lng)',
    `    App->>App: Haversine match across ${snap.transit.stationCount} stations`,
    '  end',
    '',
    '  App->>Worker: GET /api/njtransit/departures (Bearer token)',
    '  alt Daily 24h NJT token expired (30d opt-in active)',
    '    Worker->>NJT: POST /getToken (silent re-auth)',
    '    NJT-->>Worker: Fresh 24h UserToken',
    '    Worker->>Worker: Re-seal AES-GCM token (keeps 30d cap)',
    '  end',
    '  Worker->>NJT: POST /getTrainSchedule19Rec (25s cache)',
    '  NJT-->>Worker: Live departures, delays & track numbers',
    '  Worker-->>App: Departures JSON (+ X-Refreshed-Session-Token)',
    `  App->>SDK: createStartUpPageContainer(${snap.hud.containerCount} framed boxes)`,
    `  SDK->>G2: Render ${snap.hud.width}x${snap.hud.height} HUD`,
    '',
    '  loop Refresh & Clock Tick',
    '    App->>SDK: textContainerUpgrade(changed boxes only)',
    '    SDK->>G2: Flicker-free partial update',
    '  end',
  ];

  if (widgetEnabled) {
    lines.push(
      '',
      `  loop Background Dashboard Widget (${snap.widget.pollIntervalSeconds}s via widget/manifest.json)`,
      '    App->>SDK: Sync nearest station, lat/lng & Bearer auth to localStorage',
      '    SDK->>Worker: GET /api/njtransit/widget?mode=nearest&lat&lng&station',
      '    Worker-->>SDK: Next train per line (Card 352x288 + Expanded 576x288)',
      '    SDK->>G2: Update Dashboard Card & Expanded views',
      '  end',
    );
  }

  lines.push(
    '',
    '  User->>G2: Swipe rear temple TouchBar or R1 Ring',
    '  G2-->>SDK: onEvenHubEvent(SCROLL_BOTTOM_EVENT)',
    '  SDK-->>App: Switch favorite (locks manual override)',
    '  App->>Worker: Fetch departures for next favorite',
    '  App->>SDK: textContainerUpgrade(updated columns)',
  );

  return {
    id: 'runtime-sequence',
    title: widgetEnabled
      ? 'Launch, GPS, Silent Refresh & Dashboard Widget Sequence'
      : 'Launch, GPS, 30-Day Silent Refresh & Gesture Sequence',
    subtitle: widgetEnabled
      ? `End-to-end session restore, ${snap.widget.pollIntervalSeconds}s background widget polling, and flicker-free HUD updates`
      : 'How NJT Sight restores encrypted sessions, renews daily NJT tokens, and updates flicker-free',
    mermaid: lines.join('\n'),
  };
}

function buildApiAndProviderRoutingDiagram(snap: RepoArchitectureSnapshot): GeneratedDiagram {
  const apiRoutes = snap.routes.filter((r) => r.path.startsWith('/api/'));
  const hasWidgetRoute = apiRoutes.some((r) => r.path === '/api/njtransit/widget');

  const lines: string[] = [
    'flowchart TD',
    '  Start["Transit Data Request"] --> Surface{"Surface"}',
    '  Surface -->|"Full G2 HUD App"| Mode{"Proxy Configured?"}',
  ];

  if (hasWidgetRoute) {
    lines.push(
      '  Surface -->|"G2 Dashboard Widget\\n(GET /api/njtransit/widget)"| WidgetRes{"mode = nearest\\n& lat/lng present?"}',
      '  WidgetRes -->|"Yes"| Nearest["Resolve Nearest Station\\nvia Haversine (158 Stops)"]',
      '  WidgetRes -->|"No"| PinFallback["Use Synced/Pinned Station\\n(Fallback: NY Penn)"]',
      '  Nearest --> PerLine["Select Next Train Per Line\\n(Card 352x288 & Expanded 576x288)"]',
      '  PinFallback --> PerLine',
      '  PerLine --> Creds',
    );
  }

  lines.push(
    '  Mode -->|"No (Standalone .ehpk)"| Key{"Transitland Key\\nConnected?"}',
    '  Key -->|"Yes"| TL["Transitland v2 REST API\\nf-dr5-nj~transit~rail\\nPublished NJT GTFS Schedules"]',
    '  Key -->|"No"| Demo["Local NJT Demo Engine\\nSimulated Schedules"]',
    '',
    '  Mode -->|"Yes (Cloudflare Worker\\nworker/src/index.ts)"| Creds{"Auth & Secrets Priority"}',
    '  Creds -->|"1. User Bearer Token\\n(AES-256-GCM 24h or 30d)"| NJT["NJ Transit DepartureVision\\nLive Delays, Boarding & Tracks"]',
    '  Creds -->|"2. Worker Secrets\\n(NJT_USERNAME / PASSWORD)"| NJT',
    '  Creds -->|"3. Transitland Key"| TL',
    '  Creds -->|"4. Fallback"| Demo',
  );

  return {
    id: 'data-provider-routing',
    title: 'Data Provider & Endpoint Routing',
    subtitle: `Live routing across ${apiRoutes.length} API routes: Standalone phone mode vs. $0/month Cloudflare Worker`,
    mermaid: lines.join('\n'),
  };
}

function buildModuleDependencyDiagram(snap: RepoArchitectureSnapshot): GeneratedDiagram {
  const byLayer: Record<'ui' | 'lib' | 'data' | 'worker', typeof snap.modules> = {
    ui: [],
    lib: [],
    data: [],
    worker: [],
  };

  for (const mod of snap.modules) {
    byLayer[mod.layer].push(mod);
  }

  const idByPath = new Map(snap.modules.map((m) => [m.filePath, m.id]));
  const lines: string[] = ['flowchart LR'];

  const layerTitles: Array<{ key: 'ui' | 'lib' | 'data' | 'worker'; title: string }> = [
    { key: 'ui', title: 'UI & Views (src/)' },
    { key: 'lib', title: 'Core Services & Bridges (src/lib/)' },
    { key: 'data', title: 'Transit Data & Demo Engine' },
    { key: 'worker', title: 'Cloudflare Worker (worker/src/)' },
  ];

  for (const { key, title } of layerTitles) {
    const mods = byLayer[key];
    if (mods.length === 0) continue;
    lines.push(`  subgraph layer_${key}["${escapeMermaidLabel(title)}"]`);
    for (const mod of mods) {
      lines.push(`    ${mod.id}["${escapeMermaidLabel(mod.label)}"]`);
    }
    lines.push('  end');
  }

  lines.push('');
  for (const mod of snap.modules) {
    for (const depPath of mod.imports) {
      const targetId = idByPath.get(depPath);
      if (targetId) {
        lines.push(`  ${mod.id} --> ${targetId}`);
      }
    }
  }

  return {
    id: 'module-dependencies',
    title: 'Live TypeScript Module Dependency Graph',
    subtitle: `Auto-generated from live TypeScript imports across ${snap.modules.length} runtime modules in src/ and worker/src/`,
    mermaid: lines.join('\n'),
  };
}

function buildCiPipelineDiagram(snap: RepoArchitectureSnapshot): GeneratedDiagram {
  const lines: string[] = [
    'flowchart LR',
    '  Push["Git Push / PR / Tag"] --> Gate{"Changed Paths & Branch"}',
  ];

  snap.workflows.forEach((wf, idx) => {
    const nodeId = `wf_${idx}`;
    const triggersLabel = wf.triggers.length > 0 ? wf.triggers.join(', ') : 'manual';
    lines.push(
      `  Gate -->|"${escapeMermaidLabel(triggersLabel)}"| ${nodeId}["${escapeMermaidLabel(wf.name)}\\n(${escapeMermaidLabel(wf.file)})"]`,
    );

    if (wf.file.includes('release-evenhub')) {
      lines.push(
        `  ${nodeId} --> OutEhpk["njt-sight-v${escapeMermaidLabel(snap.app.version)}.ehpk\\nGitHub Release & Even Hub Beta"]`,
      );
    } else if (wf.file.includes('deploy-worker')) {
      lines.push(
        `  ${nodeId} --> OutWorker["Cloudflare Workers\\nnjt-sight-proxy.workers.dev"]`,
      );
    } else if (wf.file.includes('update-docs')) {
      lines.push(
        `  ${nodeId} --> OutPages["Auto-Synced Mermaid Docs\\nGitHub Pages & Confluence"]`,
      );
    }
  });

  return {
    id: 'ci-pipeline',
    title: 'CI/CD & Auto-Documentation Pipeline',
    subtitle: `Derived from ${snap.workflows.length} GitHub Actions workflows in .github/workflows/`,
    mermaid: lines.join('\n'),
  };
}

export function generateAllMermaidDiagrams(
  snap: RepoArchitectureSnapshot,
): GeneratedDiagram[] {
  return [
    buildSystemArchitectureDiagram(snap),
    buildRuntimeSequenceDiagram(snap),
    buildApiAndProviderRoutingDiagram(snap),
    buildModuleDependencyDiagram(snap),
    buildCiPipelineDiagram(snap),
  ];
}
