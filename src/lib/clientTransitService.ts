import { NJT_LINES, STATION_BY_CODE } from '../data/njtStations.ts';
import { generateDemoDepartures } from '../server/njtDemoEngine.ts';
import { evenHubBridge } from './evenHubBridge.ts';
import { clearEvenG2WidgetAuth } from './widgetSync.ts';
import type {
  BackendStatusResponse,
  DataProviderId,
  DeparturesResponse,
  DepartureStatus,
  NjtEnvironment,
  NjtSessionInfo,
  NjtStation,
  RailLineId,
  TrainDeparture,
} from '../types/transit.ts';

const TRANSITLAND_API_BASE = 'https://transit.land/api/v2/rest';
const TRANSITLAND_NJT_OPERATOR = 'o-dr5-nj~transit';
const TRANSITLAND_NJT_RAIL_FEED = 'f-dr5-nj~transit~rail';
const TRANSITLAND_CACHE_TTL_MS = 45_000;
const TRANSITLAND_STOP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const EVEN_STORAGE_TRANSITLAND_KEY = 'njtsight_transitland_apikey';
const EVEN_STORAGE_NJT_SESSION_KEY = 'njtsight_njt_session';
const PROXY_URL_STORAGE_KEY = 'njtsight_proxy_url';

const TRANSITLAND_SEARCH_HINTS: Record<string, string> = {
  NY: 'New York Penn',
  NP: 'Newark Penn',
  SEC: 'Secaucus',
  HB: 'Hoboken',
  ND: 'Newark Broad',
  NA: 'Newark Liberty',
  TR: 'Trenton',
  PH: 'Philadelphia 30th',
  MSU: 'Montclair State',
  PJ: 'Princeton Junction',
};

export function normalizeProxyUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid URL starting with https:// (for example, https://njt-sight-proxy.yourname.workers.dev).');
  }
  const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error('Proxy URL must use https:// (or http://localhost for local testing).');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Do not include credentials in the proxy URL.');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

// Optional build-time hosted proxy URL (e.g. Cloudflare Worker via VITE_API_BASE_URL)
const BUILD_TIME_API_BASE = (() => {
  const raw = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').trim();
  if (!raw) return '';
  try {
    return normalizeProxyUrl(raw);
  } catch {
    return '';
  }
})();

let runtimeCustomProxyUrl = (() => {
  if (typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(PROXY_URL_STORAGE_KEY) ?? '';
    return saved ? normalizeProxyUrl(saved) : '';
  } catch {
    return '';
  }
})();

export function getBuildTimeProxyBaseUrl(): string {
  return BUILD_TIME_API_BASE;
}

export function getCustomProxyBaseUrl(): string {
  return runtimeCustomProxyUrl;
}

export function getActiveProxyBaseUrl(): string {
  return runtimeCustomProxyUrl || BUILD_TIME_API_BASE;
}

export async function hydrateSavedProxyUrl(): Promise<string> {
  if (evenHubBridge.isRunningInEvenHubWebView()) {
    const saved = (await evenHubBridge.getNativeStorage(PROXY_URL_STORAGE_KEY))?.trim();
    if (saved) {
      try {
        runtimeCustomProxyUrl = normalizeProxyUrl(saved);
      } catch {
        // Ignore invalid saved entry
      }
    }
  }
  return getActiveProxyBaseUrl();
}

export async function setCustomProxyBaseUrl(rawUrl: string): Promise<string> {
  const normalized = normalizeProxyUrl(rawUrl);
  runtimeCustomProxyUrl = normalized;
  clientScheduleCache.clear();
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(PROXY_URL_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(PROXY_URL_STORAGE_KEY);
      }
    } catch {
      // Storage unavailable
    }
  }
  if (evenHubBridge.isRunningInEvenHubWebView()) {
    await evenHubBridge.setNativeStorage(PROXY_URL_STORAGE_KEY, normalized);
    // Switching proxy invalidates tokens sealed by a previous Worker's SESSION_SECRET
    await evenHubBridge.setNativeStorage(EVEN_STORAGE_NJT_SESSION_KEY, '');
  }
  return normalized;
}

export interface RuntimeModeStatus extends BackendStatusResponse {
  backendAvailable: boolean;
  proxyBaseUrl: string;
}

interface StandaloneSession {
  provider: 'transitland';
  apiKey: string;
  label: string;
  expiresAt: number;
}

// Held strictly in JS memory (never localStorage or sessionStorage)
const standaloneSessions = new Map<string, StandaloneSession>();
const clientStopCache = new Map<
  string,
  { onestopId: string; stopName: string; expiresAt: number }
>();
const clientScheduleCache = new Map<
  string,
  { payload: DeparturesResponse; expiresAt: number }
>();

function apiUrl(path: string): string {
  return `${getActiveProxyBaseUrl()}${path}`;
}

export async function probeRuntimeStatus(): Promise<RuntimeModeStatus> {
  const activeBase = getActiveProxyBaseUrl();
  const fallbackAppUrl =
    activeBase ||
    (typeof window !== 'undefined' && window.location.origin.startsWith('http')
      ? window.location.origin
      : 'standalone://evenhub');

  try {
    const res = await fetch(apiUrl('/api/njtransit/status'), {
      signal: AbortSignal.timeout(4000),
    });
    const contentType = res.headers.get('content-type') ?? '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as BackendStatusResponse;
      return {
        ...data,
        backendAvailable: true,
        proxyBaseUrl: activeBase,
      };
    }
  } catch {
    // No backend server reachable (e.g., standalone .ehpk running locally on phone)
  }

  return {
    configured: false,
    mode: 'demo',
    provider: 'demo',
    environment: 'production',
    cacheSeconds: 45,
    appUrl: fallbackAppUrl,
    backendAvailable: false,
    proxyBaseUrl: activeBase,
  };
}

// ---------- Direct Browser / Phone WebView Transitland Client ----------

function mapLineNameToId(rawLine: string, fallbackLines: RailLineId[]): RailLineId {
  const upper = rawLine.toUpperCase();
  if (upper.includes('NORTHEAST') || upper.includes('NEC')) return 'NEC';
  if (upper.includes('COAST') || upper.includes('NJCL')) return 'NJCL';
  if (upper.includes('MORRIS') || upper.includes('GLADSTONE') || upper.includes('M&E')) return 'ME';
  if (upper.includes('MONTCLAIR') || upper.includes('BOONTON')) return 'MOBO';
  if (upper.includes('RARITAN')) return 'RVL';
  if (upper.includes('PASCACK')) return 'PVL';
  if (upper.includes('MAIN') || upper.includes('BERGEN') || upper.includes('PORT JERVIS')) return 'MBPJ';
  if (upper.includes('ATLANTIC')) return 'ACRL';
  if (upper.includes('PRINCETON')) return 'PRN';
  return fallbackLines[0] ?? 'NEC';
}

function toHudShortDestination(dest: string): string {
  const cleaned = dest
    .replace(/\s+STATION$/i, '')
    .replace(/\s+TERMINAL$/i, '')
    .replace(/NEW YORK PENN/i, 'NY PENN')
    .replace(/PENN STATION NEW YORK/i, 'NY PENN')
    .replace(/PHILADELPHIA 30TH.*/i, 'PHILA 30TH')
    .replace(/MONTCLAIR STATE.*/i, 'MONTCLAIR ST')
    .trim()
    .toUpperCase();
  return cleaned.length > 13 ? cleaned.slice(0, 13).trim() : cleaned;
}

function getEasternMidnightMs(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const s = Number(parts.find((p) => p.type === 'second')?.value ?? '0');
  return now.getTime() - (h * 3600 + m * 60 + s) * 1000;
}

function parseHhMmSsToSeconds(timeStr: string): number | null {
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? '0');
}

interface TransitlandStopCandidate {
  onestop_id?: string;
  stop_name?: string;
  feed_version?: { feed?: { onestop_id?: string } };
  route_stops?: Array<{ route?: { route_type?: number } }>;
}

interface TransitlandDepartureTime {
  estimated?: string | null;
  scheduled?: string | null;
  estimated_utc?: string | null;
  scheduled_utc?: string | null;
  realtime_departure?: number | null;
  scheduled_departure?: number | null;
  delay?: number | null;
}

interface RawTransitlandDeparture {
  departure?: TransitlandDepartureTime;
  arrival?: TransitlandDepartureTime;
  departure_time?: string | null;
  trip_headsign?: string | null;
  trip_id?: string | null;
  trip?: {
    trip_headsign?: string | null;
    trip_short_name?: string | null;
    trip_id?: string | null;
    route?: {
      route_short_name?: string | null;
      route_long_name?: string | null;
    };
  };
  route?: {
    route_short_name?: string | null;
    route_long_name?: string | null;
  };
  stop?: {
    platform_code?: string | null;
  };
}

async function fetchDirectTransitlandStops(
  apiKey: string,
  params: URLSearchParams,
  signal?: AbortSignal,
): Promise<TransitlandStopCandidate[]> {
  const res = await fetch(`${TRANSITLAND_API_BASE}/stops?${params.toString()}`, {
    method: 'GET',
    headers: {
      apikey: apiKey,
      Accept: 'application/json',
    },
    signal,
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('UNAUTHORIZED_TRANSITLAND');
  }
  if (!res.ok) {
    throw new Error(`Transitland returned HTTP ${res.status}`);
  }
  const json = (await res.json()) as { stops?: TransitlandStopCandidate[] };
  return Array.isArray(json.stops) ? json.stops : [];
}

async function resolveDirectTransitlandStop(
  apiKey: string,
  station: NjtStation,
  signal?: AbortSignal,
): Promise<{ onestopId: string; stopName: string }> {
  const cached = clientStopCache.get(station.code);
  if (cached && Date.now() < cached.expiresAt) {
    return { onestopId: cached.onestopId, stopName: cached.stopName };
  }

  const searchTerm = TRANSITLAND_SEARCH_HINTS[station.code] ?? station.name;

  let candidates = await fetchDirectTransitlandStops(
    apiKey,
    new URLSearchParams({
      feed_onestop_id: TRANSITLAND_NJT_RAIL_FEED,
      search: searchTerm,
      limit: '15',
    }),
    signal,
  );

  if (candidates.length === 0) {
    candidates = await fetchDirectTransitlandStops(
      apiKey,
      new URLSearchParams({
        served_by_onestop_ids: TRANSITLAND_NJT_OPERATOR,
        search: searchTerm,
        limit: '15',
      }),
      signal,
    );
  }

  if (candidates.length === 0) {
    candidates = await fetchDirectTransitlandStops(
      apiKey,
      new URLSearchParams({
        search: searchTerm,
        bbox: '-75.6,39.2,-73.7,41.5',
        served_by_route_type: '2',
        limit: '15',
      }),
      signal,
    );
  }

  const targetLower = station.name.toLowerCase();
  const scored = candidates
    .filter((c): c is TransitlandStopCandidate & { onestop_id: string } => Boolean(c.onestop_id))
    .map((c) => {
      const nameLower = (c.stop_name ?? '').toLowerCase();
      const feedId = (c.feed_version?.feed?.onestop_id ?? '').toLowerCase();
      const hasRail = Boolean(
        c.route_stops?.some((rs) => rs.route?.route_type === 2 || rs.route?.route_type === 1),
      );
      let score = 0;
      if (feedId.includes('nj~transit') && feedId.includes('rail')) score += 80;
      else if (feedId.includes('rail')) score += 50;
      if (hasRail) score += 35;
      if (nameLower === targetLower) score += 40;
      else if (nameLower.includes(targetLower) || targetLower.includes(nameLower)) score += 20;
      if (nameLower.includes('bus') || nameLower.includes('gate')) score -= 30;
      return { stop: c, score };
    })
    .sort((a, b) => b.score - a.score);

  const winner = scored[0]?.stop;
  if (!winner?.onestop_id) {
    throw new Error(`No Transitland rail stop matched "${station.name}"`);
  }

  const resolved = {
    onestopId: winner.onestop_id,
    stopName: winner.stop_name ?? station.name,
  };
  clientStopCache.set(station.code, {
    ...resolved,
    expiresAt: Date.now() + TRANSITLAND_STOP_CACHE_TTL_MS,
  });
  return resolved;
}

async function fetchDirectTransitlandDepartures(
  apiKey: string,
  station: NjtStation,
  lineFilter: RailLineId | null,
  signal?: AbortSignal,
): Promise<DeparturesResponse> {
  const cacheKey = `${station.code}:${lineFilter ?? 'ALL'}`;
  const cached = clientScheduleCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.payload;
  }

  const stopInfo = await resolveDirectTransitlandStop(apiKey, station, signal);
  const res = await fetch(
    `${TRANSITLAND_API_BASE}/stops/${encodeURIComponent(stopInfo.onestopId)}/departures?next=7200&limit=18`,
    {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Accept: 'application/json',
      },
      signal,
    },
  );

  if (res.status === 401 || res.status === 403) {
    throw new Error('UNAUTHORIZED_TRANSITLAND');
  }
  if (!res.ok) {
    throw new Error(`Transitland departures returned HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    stops?: Array<{ departures?: RawTransitlandDeparture[] }>;
  };

  const rawDeps = json.stops?.[0]?.departures ?? [];
  const now = new Date();
  const midnightMs = getEasternMidnightMs(now);

  const mapped: TrainDeparture[] = rawDeps
    .map((item, idx): TrainDeparture | null => {
      const routeObj = item.trip?.route ?? item.route;
      const headsign = (
        item.trip?.trip_headsign ??
        item.trip_headsign ??
        routeObj?.route_long_name ??
        ''
      ).trim();
      if (!headsign) return null;

      const block = item.departure ?? item.arrival ?? {};
      const delaySeconds =
        typeof block.delay === 'number' && Number.isFinite(block.delay) ? block.delay : 0;

      let scheduledTime = '--:--';
      let minutesAway = 0;

      const estUtcMs = block.estimated_utc ? Date.parse(block.estimated_utc) : NaN;
      const schedUtcMs = block.scheduled_utc ? Date.parse(block.scheduled_utc) : NaN;

      if (Number.isFinite(estUtcMs) || Number.isFinite(schedUtcMs)) {
        const baseMs = Number.isFinite(schedUtcMs) ? schedUtcMs : estUtcMs;
        const effectiveMs = Number.isFinite(estUtcMs) ? estUtcMs : baseMs + delaySeconds * 1000;
        scheduledTime = new Date(baseMs).toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
          hour12: true,
          timeZone: 'America/New_York',
        });
        minutesAway = Math.max(0, Math.round((effectiveMs - now.getTime()) / 60_000));
      } else {
        const schedSecs =
          typeof block.scheduled_departure === 'number'
            ? block.scheduled_departure
            : typeof block.scheduled === 'string'
              ? parseHhMmSsToSeconds(block.scheduled)
              : typeof item.departure_time === 'string'
                ? parseHhMmSsToSeconds(item.departure_time)
                : null;
        const estSecs =
          typeof block.realtime_departure === 'number'
            ? block.realtime_departure
            : typeof block.estimated === 'string'
              ? parseHhMmSsToSeconds(block.estimated)
              : null;
        const effectiveSecs = estSecs ?? (schedSecs !== null ? schedSecs + delaySeconds : null);
        if (schedSecs !== null && effectiveSecs !== null) {
          scheduledTime = new Date(midnightMs + schedSecs * 1000).toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
            timeZone: 'America/New_York',
          });
          minutesAway = Math.max(
            0,
            Math.round((midnightMs + effectiveSecs * 1000 - now.getTime()) / 60_000),
          );
        }
      }

      const lineRaw = `${routeObj?.route_long_name ?? ''} ${routeObj?.route_short_name ?? ''}`;
      const lineId = mapLineNameToId(lineRaw, station.lines);
      const lineMeta = NJT_LINES[lineId];

      let status: DepartureStatus = 'ON TIME';
      let delayMinutes: number | undefined;
      if (delaySeconds >= 180) {
        status = 'DELAYED';
        delayMinutes = Math.max(1, Math.round(delaySeconds / 60));
      } else if (minutesAway <= 1) {
        status = 'BOARDING';
      }

      const trainId = (
        item.trip?.trip_short_name ??
        item.trip?.trip_id ??
        item.trip_id ??
        `TL${idx + 1}`
      )
        .replace(/^.*:/, '')
        .slice(0, 8);

      const platformCode = (item.stop?.platform_code ?? '').trim();

      return {
        trainId,
        destination: headsign,
        hudDestination: toHudShortDestination(headsign),
        lineId,
        lineName: lineMeta.shortName,
        lineCode: lineMeta.hudCode,
        scheduledTime,
        minutesAway,
        track: platformCode || 'TBD',
        status,
        delayMinutes,
        stopsPreview: [],
      };
    })
    .filter((d): d is TrainDeparture => d !== null)
    .sort((a, b) => a.minutesAway - b.minutesAway);

  const filtered = lineFilter ? mapped.filter((d) => d.lineId === lineFilter) : mapped;
  const payload: DeparturesResponse = {
    station,
    source: 'live',
    provider: 'transitland',
    updatedAt: new Date().toISOString(),
    nextRefreshSeconds: Math.round(TRANSITLAND_CACHE_TTL_MS / 1000),
    departures: filtered.slice(0, 12),
  };

  clientScheduleCache.set(cacheKey, {
    payload,
    expiresAt: Date.now() + TRANSITLAND_CACHE_TTL_MS,
  });
  return payload;
}

// ---------- Unified Connect / Disconnect / Fetch Operations ----------

export type ConnectCredentialsInput =
  | { provider: 'transitland'; apiKey: string }
  | {
      provider: 'njtransit';
      username: string;
      password: string;
      environment: NjtEnvironment;
      remember30Days?: boolean;
    };

export async function connectTransitProvider(
  input: ConnectCredentialsInput,
  backendAvailable: boolean,
): Promise<NjtSessionInfo> {
  if (backendAvailable) {
    const response = await fetch(apiUrl('/api/njtransit/connect'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    const data = (await response.json().catch(() => ({}))) as Partial<NjtSessionInfo> & {
      error?: string;
    };
    if (!response.ok || !data.sessionToken || !data.label || !data.expiresAt || !data.provider) {
      throw new Error(data.error || 'Could not verify credentials. Please try again.');
    }
    const connectedSession: NjtSessionInfo = {
      sessionToken: data.sessionToken,
      provider: data.provider,
      label: data.label,
      environment: data.environment,
      expiresAt: data.expiresAt,
      remember30Days: Boolean(data.remember30Days),
    };

    if (evenHubBridge.isRunningInEvenHubWebView()) {
      if (input.provider === 'transitland') {
        await evenHubBridge.setNativeStorage(EVEN_STORAGE_TRANSITLAND_KEY, input.apiKey.trim());
        await evenHubBridge.setNativeStorage(EVEN_STORAGE_NJT_SESSION_KEY, '');
      } else if (connectedSession.provider === 'njtransit') {
        // Persist only the Worker-sealed AES-GCM session token (never the user's password)
        await evenHubBridge.setNativeStorage(
          EVEN_STORAGE_NJT_SESSION_KEY,
          JSON.stringify({
            ...connectedSession,
            proxyBaseUrl: getActiveProxyBaseUrl(),
          }),
        );
      }
    }

    return connectedSession;
  }

  // Standalone .ehpk on phone (no proxy configured)
  if (input.provider === 'njtransit') {
    throw new Error(
      'NJ Transit RailData blocks direct phone WebView requests (CORS). Save your Cloudflare Worker proxy URL in Account & Setup (or build with VITE_API_BASE_URL) to unlock live NJ Transit departures and track numbers.',
    );
  }

  const trimmedKey = input.apiKey.trim();
  const verifyRes = await fetch(`${TRANSITLAND_API_BASE}/stops?limit=1`, {
    method: 'GET',
    headers: {
      apikey: trimmedKey,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(8000),
  });

  if (verifyRes.status === 401 || verifyRes.status === 403) {
    throw new Error('Transitland rejected this API key. Check your key in your Transitland dashboard.');
  }
  if (!verifyRes.ok) {
    throw new Error(`Transitland returned HTTP ${verifyRes.status} while verifying your API key.`);
  }

  const sessionToken = `local_${crypto.randomUUID().replace(/-/g, '')}`;
  const expiresAt = Date.now() + 23 * 60 * 60 * 1000;
  const maskedSuffix = trimmedKey.length >= 4 ? `••••${trimmedKey.slice(-4)}` : 'Connected';
  const label = `Transitland (${maskedSuffix})`;

  standaloneSessions.set(sessionToken, {
    provider: 'transitland',
    apiKey: trimmedKey,
    label,
    expiresAt,
  });

  if (evenHubBridge.isRunningInEvenHubWebView()) {
    await evenHubBridge.setNativeStorage(EVEN_STORAGE_TRANSITLAND_KEY, trimmedKey);
  }

  return {
    sessionToken,
    provider: 'transitland',
    label,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

export async function restoreSavedEvenTransitSession(
  backendAvailable: boolean,
): Promise<NjtSessionInfo | null> {
  if (!evenHubBridge.isRunningInEvenHubWebView()) return null;

  // 1. Prefer a valid saved NJ Transit encrypted proxy session when proxy is reachable
  if (backendAvailable) {
    const rawNjtSession = (
      await evenHubBridge.getNativeStorage(EVEN_STORAGE_NJT_SESSION_KEY)
    )?.trim();
    if (rawNjtSession) {
      try {
        const parsed = JSON.parse(rawNjtSession) as Partial<NjtSessionInfo> & {
          proxyBaseUrl?: string;
        };
        const expiresMs = parsed.expiresAt ? Date.parse(parsed.expiresAt) : NaN;
        const matchesProxy = (parsed.proxyBaseUrl ?? '') === getActiveProxyBaseUrl();

        if (
          parsed.provider === 'njtransit' &&
          typeof parsed.sessionToken === 'string' &&
          parsed.sessionToken.length > 0 &&
          typeof parsed.label === 'string' &&
          parsed.label.length > 0 &&
          typeof parsed.expiresAt === 'string' &&
          Number.isFinite(expiresMs) &&
          expiresMs > Date.now() + 60_000 &&
          matchesProxy
        ) {
          return {
            sessionToken: parsed.sessionToken,
            provider: 'njtransit',
            label: parsed.label,
            environment: parsed.environment === 'test' ? 'test' : 'production',
            expiresAt: parsed.expiresAt,
            remember30Days: Boolean(parsed.remember30Days),
          };
        }
      } catch {
        // Malformed saved session — wipe below
      }
      await evenHubBridge.setNativeStorage(EVEN_STORAGE_NJT_SESSION_KEY, '');
    }
  }

  // 2. Fallback: restore saved Transitland API key
  const savedKey = (await evenHubBridge.getNativeStorage(EVEN_STORAGE_TRANSITLAND_KEY))?.trim();
  if (!savedKey) return null;

  if (backendAvailable) {
    try {
      return await connectTransitProvider(
        { provider: 'transitland', apiKey: savedKey },
        true,
      );
    } catch {
      return null;
    }
  }

  // Standalone phone .ehpk: hydrate session immediately without wasting an extra verification API call
  const sessionToken = `local_${crypto.randomUUID().replace(/-/g, '')}`;
  const expiresAt = Date.now() + 23 * 60 * 60 * 1000;
  const maskedSuffix = savedKey.length >= 4 ? `••••${savedKey.slice(-4)}` : 'Connected';
  const label = `Transitland (${maskedSuffix})`;

  standaloneSessions.set(sessionToken, {
    provider: 'transitland',
    apiKey: savedKey,
    label,
    expiresAt,
  });

  return {
    sessionToken,
    provider: 'transitland',
    label,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

export async function disconnectTransitProvider(
  sessionToken: string,
  backendAvailable: boolean,
): Promise<void> {
  await clearEvenG2WidgetAuth();
  if (evenHubBridge.isRunningInEvenHubWebView()) {
    await evenHubBridge.setNativeStorage(EVEN_STORAGE_TRANSITLAND_KEY, '');
    await evenHubBridge.setNativeStorage(EVEN_STORAGE_NJT_SESSION_KEY, '');
  }

  if (sessionToken.startsWith('local_')) {
    standaloneSessions.delete(sessionToken);
    clientScheduleCache.clear();
    return;
  }

  if (backendAvailable) {
    await fetch(apiUrl('/api/njtransit/disconnect'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${sessionToken}` },
    }).catch(() => {});
  }
}

export async function loadStationDepartures(params: {
  stationCode: string;
  lineFilter: RailLineId | null;
  sessionToken: string | null;
  backendAvailable: boolean;
  signal?: AbortSignal;
}): Promise<{
  data: DeparturesResponse;
  sessionExpired?: boolean;
  refreshedSessionToken?: string;
}> {
  const { stationCode, lineFilter, sessionToken, backendAvailable, signal } = params;
  const station = STATION_BY_CODE.get(stationCode) ?? STATION_BY_CODE.get('NY')!;

  // 1. Standalone phone session (Transitland directly from phone WebView)
  if (sessionToken && sessionToken.startsWith('local_')) {
    const localSession = standaloneSessions.get(sessionToken);
    if (!localSession || Date.now() >= localSession.expiresAt) {
      standaloneSessions.delete(sessionToken);
      return {
        data: {
          station,
          source: 'demo',
          provider: 'demo',
          updatedAt: new Date().toISOString(),
          nextRefreshSeconds: 30,
          departures: generateDemoDepartures(station, lineFilter ?? undefined),
        },
        sessionExpired: true,
      };
    }

    try {
      const liveData = await fetchDirectTransitlandDepartures(
        localSession.apiKey,
        station,
        lineFilter,
        signal,
      );
      return { data: liveData };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (err instanceof Error && err.message === 'UNAUTHORIZED_TRANSITLAND') {
        standaloneSessions.delete(sessionToken);
        if (evenHubBridge.isRunningInEvenHubWebView()) {
          void evenHubBridge.setNativeStorage(EVEN_STORAGE_TRANSITLAND_KEY, '');
        }
        return {
          data: {
            station,
            source: 'demo',
            provider: 'demo',
            updatedAt: new Date().toISOString(),
            nextRefreshSeconds: 30,
            departures: generateDemoDepartures(station, lineFilter ?? undefined),
          },
          sessionExpired: true,
        };
      }
      const msg = err instanceof Error ? err.message : 'Transitland unreachable';
      return {
        data: {
          station,
          source: 'demo',
          provider: 'demo',
          updatedAt: new Date().toISOString(),
          nextRefreshSeconds: 45,
          departures: generateDemoDepartures(station, lineFilter ?? undefined),
          notice: `Transitland feed temporarily unavailable (${msg}). Showing local demo departures.`,
        },
      };
    }
  }

  // 2. Express backend proxy when available
  if (backendAvailable) {
    const query = new URLSearchParams({ station: station.code });
    if (lineFilter) query.set('line', lineFilter);

    const headers: HeadersInit = {};
    if (sessionToken) {
      headers.Authorization = `Bearer ${sessionToken}`;
    }

    const res = await fetch(apiUrl(`/api/njtransit/departures?${query.toString()}`), {
      signal,
      headers,
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        sessionExpired?: boolean;
      };
      if (res.status === 401 && body.sessionExpired) {
        if (evenHubBridge.isRunningInEvenHubWebView()) {
          void evenHubBridge.setNativeStorage(EVEN_STORAGE_NJT_SESSION_KEY, '');
        }
        return {
          data: {
            station,
            source: 'demo',
            provider: 'demo',
            updatedAt: new Date().toISOString(),
            nextRefreshSeconds: 30,
            departures: generateDemoDepartures(station, lineFilter ?? undefined),
          },
          sessionExpired: true,
        };
      }
      throw new Error(body.error || `Server responded with HTTP ${res.status}`);
    }

    const refreshedToken = res.headers.get('X-Refreshed-Session-Token')?.trim() || undefined;
    if (refreshedToken && evenHubBridge.isRunningInEvenHubWebView()) {
      void evenHubBridge.getNativeStorage(EVEN_STORAGE_NJT_SESSION_KEY).then((raw) => {
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          void evenHubBridge.setNativeStorage(
            EVEN_STORAGE_NJT_SESSION_KEY,
            JSON.stringify({ ...parsed, sessionToken: refreshedToken }),
          );
        } catch {
          // Ignore malformed entry
        }
      });
    }

    const data = (await res.json()) as DeparturesResponse;
    return { data, refreshedSessionToken: refreshedToken };
  }

  // 3. Standalone phone Demo Mode (100% local, zero server needed)
  return {
    data: {
      station,
      source: 'demo',
      provider: 'demo',
      updatedAt: new Date().toISOString(),
      nextRefreshSeconds: 30,
      departures: generateDemoDepartures(station, lineFilter ?? undefined),
    },
  };
}
