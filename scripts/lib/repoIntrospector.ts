import fs from 'fs';
import path from 'path';
import {
  DEFAULT_FAVORITE_CODES,
  NJT_LINES,
  NJT_STATIONS,
  STATION_BY_CODE,
} from '../../src/data/njtStations.ts';
import {
  buildEvenG2HudFrame,
  G2_DISPLAY_HEIGHT,
  G2_DISPLAY_WIDTH,
  G2_LINE_HEIGHT_PX,
} from '../../src/lib/evenG2Hud.ts';

export interface AppManifestInfo {
  packageId: string;
  name: string;
  version: string;
  minAppVersion: string;
  minSdkVersion: string;
  permissions: Array<{
    name: string;
    desc: string;
    whitelist?: string[];
  }>;
}

export interface WidgetManifestInfo {
  enabled: boolean;
  pollIntervalSeconds?: number;
  endpoint?: string;
  storageKeys: string[];
  bindingCount: number;
  card?: {
    width: number;
    height: number;
    containerCount: number;
    containers: string[];
  };
  expanded?: {
    width: number;
    height: number;
    containerCount: number;
    containers: string[];
  };
}

export interface DiscoveredApiRoute {
  method: string;
  path: string;
  runtimes: Array<'Cloudflare Worker' | 'Local Express'>;
  purpose: string;
}

export type ModuleLayer = 'ui' | 'lib' | 'data' | 'worker';

export interface DiscoveredModule {
  id: string;
  filePath: string;
  label: string;
  layer: ModuleLayer;
  imports: string[];
}

export interface DiscoveredWorkflow {
  file: string;
  name: string;
  triggers: string[];
}

export interface RepoArchitectureSnapshot {
  schemaVersion: 1;
  app: AppManifestInfo;
  sdkVersion: string;
  transit: {
    stationCount: number;
    lineCount: number;
    hubCount: number;
    defaultFavoriteCount: number;
    lines: Array<{ id: string; hudCode: string; name: string }>;
  };
  hud: {
    width: number;
    height: number;
    lineHeightPx: number;
    containerCount: number;
    containers: Array<{
      id: number;
      name: string;
      x: number;
      y: number;
      width: number;
      height: number;
      isEventCapture: boolean;
    }>;
  };
  widget: WidgetManifestInfo;
  routes: DiscoveredApiRoute[];
  upstreamHosts: string[];
  modules: DiscoveredModule[];
  workflows: DiscoveredWorkflow[];
}

const ROUTE_PURPOSES: Record<string, string> = {
  'GET /': 'Health check & configured provider/environment status',
  'GET /api/njtransit/status': 'Reports proxy reachability, provider mode, and cache TTL',
  'POST /api/njtransit/connect':
    'Authenticates NJ Transit or Transitland credentials and seals AES-256-GCM Bearer token (24h or 30d)',
  'POST /api/njtransit/disconnect': 'Clears active transit session',
  'GET /api/njtransit/departures':
    'Fetches cached live/demo departures for a station and optional rail line filter',
  'GET /api/njtransit/widget':
    'Even G2 Dashboard Widget payload (nearest station by lat/lng or pinned stop, next train per line)',
};

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

function collectTsFiles(dir: string, repoRoot: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full, repoRoot));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      results.push(path.relative(repoRoot, full).split(path.sep).join('/'));
    }
  }
  return results.sort();
}

function classifyLayer(relPath: string): ModuleLayer | null {
  if (relPath === 'src/main.tsx' || relPath.startsWith('src/types/')) return null;
  if (relPath === 'src/App.tsx' || relPath.startsWith('src/components/')) return 'ui';
  if (relPath.startsWith('src/lib/')) return 'lib';
  if (relPath.startsWith('src/data/') || relPath.startsWith('src/server/')) return 'data';
  if (relPath.startsWith('worker/src/')) return 'worker';
  return null;
}

function toSafeMermaidId(relPath: string): string {
  return (
    'm_' +
    relPath
      .replace(/\.(ts|tsx)$/, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
  );
}

function toFriendlyModuleLabel(relPath: string): string {
  if (relPath === 'worker/src/index.ts') return 'worker/index.ts';
  return path.basename(relPath);
}

function resolveRelativeImport(
  fromRelPath: string,
  specifier: string,
  repoRoot: string,
): string | null {
  if (!specifier.startsWith('.')) return null;
  const fromDir = path.dirname(path.join(repoRoot, fromRelPath));
  const candidateBase = path.resolve(fromDir, specifier);
  const candidates = [
    candidateBase,
    `${candidateBase}.ts`,
    `${candidateBase}.tsx`,
    path.join(candidateBase, 'index.ts'),
    path.join(candidateBase, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return path.relative(repoRoot, candidate).split(path.sep).join('/');
    }
  }
  return null;
}

/**
 * Strips // and /* *\/ comments while keeping string/template literals intact
 * so import and route scanners never match commented-out code.
 */
function stripComments(source: string): string {
  let out = '';
  let i = 0;
  const len = source.length;
  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    // String or template literal
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        const c = source[i];
        out += c;
        if (c === '\\' && i + 1 < len) {
          out += source[i + 1];
          i += 2;
          continue;
        }
        i += 1;
        if (c === quote) break;
      }
      continue;
    }

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i + 1 < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }
  return out;
}

function hasOnlyTypeSpecifiers(importClause: string): boolean {
  const trimmed = importClause.trim();
  if (!trimmed) return false;
  if (/^type\b/.test(trimmed)) return true;

  // Check named-only import `{ type A, type B }`
  const namedOnly = trimmed.match(/^\{([\s\S]*)\}$/);
  if (!namedOnly) return false;
  const parts = namedOnly[1]
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 && parts.every((p) => /^type\s+/.test(p));
}

function extractRelativeRuntimeImports(sourceText: string): string[] {
  const clean = stripComments(sourceText);
  const specifiers: string[] = [];

  // 1. import <clause> from '<specifier>'
  const importFromRe = /\bimport\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g;
  for (const match of clean.matchAll(importFromRe)) {
    const clause = match[1];
    const spec = match[2];
    if (!spec.startsWith('.')) continue;
    if (hasOnlyTypeSpecifiers(clause)) continue;
    specifiers.push(spec);
  }

  // 2. Side-effect import '<specifier>'
  const sideEffectRe = /^\s*import\s+['"]([^'"]+)['"]/gm;
  for (const match of clean.matchAll(sideEffectRe)) {
    const spec = match[1];
    if (spec.startsWith('.')) specifiers.push(spec);
  }

  return specifiers;
}

function scanModules(repoRoot: string): DiscoveredModule[] {
  const files = [
    ...collectTsFiles(path.join(repoRoot, 'src'), repoRoot),
    ...collectTsFiles(path.join(repoRoot, 'worker', 'src'), repoRoot),
  ];

  const validPaths = new Set<string>();
  for (const f of files) {
    if (classifyLayer(f) !== null) validPaths.add(f);
  }

  const modules: DiscoveredModule[] = [];
  for (const relPath of files) {
    const layer = classifyLayer(relPath);
    if (!layer) continue;

    const absPath = path.join(repoRoot, relPath);
    const sourceText = fs.readFileSync(absPath, 'utf8');

    const imports = new Set<string>();
    for (const spec of extractRelativeRuntimeImports(sourceText)) {
      const resolved = resolveRelativeImport(relPath, spec, repoRoot);
      if (resolved && validPaths.has(resolved) && resolved !== relPath) {
        imports.add(resolved);
      }
    }

    modules.push({
      id: toSafeMermaidId(relPath),
      filePath: relPath,
      label: toFriendlyModuleLabel(relPath),
      layer,
      imports: Array.from(imports).sort(),
    });
  }

  return modules;
}

function extractWorkerRoutes(filePath: string): Array<{ method: string; path: string }> {
  if (!fs.existsSync(filePath)) return [];
  const clean = stripComments(fs.readFileSync(filePath, 'utf8'));
  const found = new Map<string, { method: string; path: string }>();

  const methodThenPath =
    /request\.method\s*===\s*['"](GET|POST|PUT|DELETE|PATCH)['"]\s*&&\s*pathname\s*===\s*['"]([^'"]+)['"]/g;
  for (const match of clean.matchAll(methodThenPath)) {
    const key = `${match[1]} ${match[2]}`;
    found.set(key, { method: match[1], path: match[2] });
  }

  const pathThenMethod =
    /pathname\s*===\s*['"]([^'"]+)['"]\s*&&\s*request\.method\s*===\s*['"](GET|POST|PUT|DELETE|PATCH)['"]/g;
  for (const match of clean.matchAll(pathThenMethod)) {
    const key = `${match[2]} ${match[1]}`;
    found.set(key, { method: match[2], path: match[1] });
  }

  return Array.from(found.values());
}

function extractExpressRoutes(filePath: string): Array<{ method: string; path: string }> {
  if (!fs.existsSync(filePath)) return [];
  const clean = stripComments(fs.readFileSync(filePath, 'utf8'));
  const found = new Map<string, { method: string; path: string }>();

  const expressRe = /\bapp\.(get|post|put|delete|patch)\s*\(\s*['"](\/api\/[^'"]+)['"]/g;
  for (const match of clean.matchAll(expressRe)) {
    const method = match[1].toUpperCase();
    const routePath = match[2];
    const key = `${method} ${routePath}`;
    found.set(key, { method, path: routePath });
  }

  return Array.from(found.values());
}

function discoverUpstreamHosts(repoRoot: string): string[] {
  const targets = [
    path.join(repoRoot, 'worker', 'src', 'index.ts'),
    path.join(repoRoot, 'src', 'lib', 'clientTransitService.ts'),
  ];
  const hosts = new Set<string>();
  const urlRegex = /https:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi;
  for (const file of targets) {
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(urlRegex)) {
      const host = match[1].toLowerCase();
      if (
        (host.includes('njtransit.com') ||
          host === 'transit.land' ||
          host.endsWith('.workers.dev')) &&
        !host.includes('yourname') &&
        !host.includes('example.')
      ) {
        hosts.add(host);
      }
    }
  }
  return Array.from(hosts).sort();
}

function discoverWorkflows(repoRoot: string): DiscoveredWorkflow[] {
  const workflowsDir = path.join(repoRoot, '.github', 'workflows');
  if (!fs.existsSync(workflowsDir)) return [];

  const workflows: DiscoveredWorkflow[] = [];
  for (const file of fs.readdirSync(workflowsDir).sort()) {
    if (!file.endsWith('.yml') && !file.endsWith('.yaml')) continue;
    const text = fs.readFileSync(path.join(workflowsDir, file), 'utf8');
    const nameMatch = text.match(/^name:\s*(.+)$/m);
    const name = nameMatch ? nameMatch[1].trim().replace(/^['"]|['"]$/g, '') : file;

    const triggers: string[] = [];
    if (/^\s{2}push:/m.test(text)) triggers.push('push');
    if (/^\s{2}pull_request:/m.test(text)) triggers.push('pull_request');
    if (/^\s{2}workflow_dispatch:/m.test(text)) triggers.push('workflow_dispatch');
    if (/^\s{2}schedule:/m.test(text)) triggers.push('schedule');

    workflows.push({ file, name, triggers });
  }
  return workflows;
}

function inspectWidget(repoRoot: string): WidgetManifestInfo {
  const manifestPath = path.join(repoRoot, 'public', 'widget', 'manifest.json');
  const layoutPath = path.join(repoRoot, 'public', 'widget', 'layout.json');
  if (!fs.existsSync(manifestPath) || !fs.existsSync(layoutPath)) {
    return { enabled: false, storageKeys: [], bindingCount: 0 };
  }

  const manifest = readJson<{
    config?: Record<string, { source?: { localStorage?: string } }>;
    data?: { interval?: number; endpoint?: string };
    bindings?: Record<string, unknown>;
  }>(manifestPath);

  const layout = readJson<{
    card?: { containerTotalNum?: number; textObject?: Array<{ containerName?: string }> };
    expanded?: { containerTotalNum?: number; textObject?: Array<{ containerName?: string }> };
  }>(layoutPath);

  const storageKeys = Object.values(manifest.config ?? {})
    .map((entry) => entry?.source?.localStorage)
    .filter((k): k is string => typeof k === 'string' && k.length > 0);

  return {
    enabled: true,
    pollIntervalSeconds: manifest.data?.interval ?? 60,
    endpoint: manifest.data?.endpoint,
    storageKeys,
    bindingCount: Object.keys(manifest.bindings ?? {}).length,
    card: {
      width: 352,
      height: 288,
      containerCount: layout.card?.containerTotalNum ?? layout.card?.textObject?.length ?? 0,
      containers: (layout.card?.textObject ?? [])
        .map((c) => c.containerName ?? '')
        .filter(Boolean),
    },
    expanded: {
      width: 576,
      height: 288,
      containerCount:
        layout.expanded?.containerTotalNum ?? layout.expanded?.textObject?.length ?? 0,
      containers: (layout.expanded?.textObject ?? [])
        .map((c) => c.containerName ?? '')
        .filter(Boolean),
    },
  };
}

export function introspectRepo(repoRoot: string): RepoArchitectureSnapshot {
  const appJson = readJson<{
    package_id: string;
    name: string;
    version: string;
    min_app_version: string;
    min_sdk_version: string;
    permissions?: Array<{ name: string; desc: string; whitelist?: string[] }>;
  }>(path.join(repoRoot, 'app.json'));

  const pkgJson = readJson<{
    dependencies?: Record<string, string>;
  }>(path.join(repoRoot, 'package.json'));

  const sampleStation = STATION_BY_CODE.get('NY') ?? NJT_STATIONS[0];
  const sampleHud = buildEvenG2HudFrame({
    station: sampleStation,
    departures: [],
    lineFilter: null,
    source: 'live',
    favoriteIndex: 0,
    favoriteTotal: DEFAULT_FAVORITE_CODES.length,
    now: new Date('2026-12-29T22:12:00Z'),
  });

  const workerRoutes = extractWorkerRoutes(path.join(repoRoot, 'worker', 'src', 'index.ts'));
  const expressRoutes = extractExpressRoutes(path.join(repoRoot, 'server.ts'));

  const mergedRoutes = new Map<string, DiscoveredApiRoute>();
  for (const r of workerRoutes) {
    const key = `${r.method} ${r.path}`;
    mergedRoutes.set(key, {
      method: r.method,
      path: r.path,
      runtimes: ['Cloudflare Worker'],
      purpose: ROUTE_PURPOSES[key] ?? 'API endpoint',
    });
  }
  for (const r of expressRoutes) {
    const key = `${r.method} ${r.path}`;
    const existing = mergedRoutes.get(key);
    if (existing) {
      if (!existing.runtimes.includes('Local Express')) {
        existing.runtimes.push('Local Express');
      }
    } else {
      mergedRoutes.set(key, {
        method: r.method,
        path: r.path,
        runtimes: ['Local Express'],
        purpose: ROUTE_PURPOSES[key] ?? 'API endpoint',
      });
    }
  }

  return {
    schemaVersion: 1,
    app: {
      packageId: appJson.package_id,
      name: appJson.name,
      version: appJson.version,
      minAppVersion: appJson.min_app_version,
      minSdkVersion: appJson.min_sdk_version,
      permissions: appJson.permissions ?? [],
    },
    sdkVersion: pkgJson.dependencies?.['@evenrealities/even_hub_sdk'] ?? appJson.min_sdk_version,
    transit: {
      stationCount: NJT_STATIONS.length,
      lineCount: Object.keys(NJT_LINES).length,
      hubCount: NJT_STATIONS.filter((s) => s.hub).length,
      defaultFavoriteCount: DEFAULT_FAVORITE_CODES.length,
      lines: Object.values(NJT_LINES).map((line) => ({
        id: line.id,
        hudCode: line.hudCode,
        name: line.name,
      })),
    },
    hud: {
      width: G2_DISPLAY_WIDTH,
      height: G2_DISPLAY_HEIGHT,
      lineHeightPx: G2_LINE_HEIGHT_PX,
      containerCount: sampleHud.containers.length,
      containers: sampleHud.containers.map((c) => ({
        id: c.containerID,
        name: c.containerName,
        x: c.xPosition,
        y: c.yPosition,
        width: c.width,
        height: c.height,
        isEventCapture: c.isEventCapture === 1,
      })),
    },
    widget: inspectWidget(repoRoot),
    routes: Array.from(mergedRoutes.values()),
    upstreamHosts: discoverUpstreamHosts(repoRoot),
    modules: scanModules(repoRoot),
    workflows: discoverWorkflows(repoRoot),
  };
}
