import {
  findNearestNjtStation,
} from '../../src/data/njtStationCoords.ts';
import {
  NJT_LINES,
  STATION_BY_CODE,
  VALID_LINE_IDS,
  VALID_STATION_CODES,
} from '../../src/data/njtStations.ts';
import {
  buildEvenG2WidgetPayload,
  type WidgetStationMode,
} from '../../src/lib/evenG2Widget.ts';
import { generateDemoDepartures } from '../../src/server/njtDemoEngine.ts';
import type {
  BackendStatusResponse,
  DataProviderId,
  DeparturesResponse,
  DepartureStatus,
  NjtEnvironment,
  NjtStation,
  RailLineId,
  TrainDeparture,
} from '../../src/types/transit.ts';

export interface WorkerEnv {
  NJT_USERNAME?: string;
  NJT_PASSWORD?: string;
  NJT_API_ENV?: string;
  TRANSITLAND_API_KEY?: string;
  SESSION_SECRET?: string;
  PROXY_ACCESS_KEY?: string;
  ALLOWED_ORIGINS?: string;
  ALLOW_NULL_ORIGIN?: string;
}

const NJT_PROD_BASE = 'https://raildata.njtransit.com/api/TrainData';
const NJT_TEST_BASE = 'https://testraildata.njtransit.com/api/TrainData';
const TRANSITLAND_API_BASE = 'https://transit.land/api/v2/rest';
const TRANSITLAND_NJT_OPERATOR = 'o-dr5-nj~transit';
const TRANSITLAND_NJT_RAIL_FEED = 'f-dr5-nj~transit~rail';

const NJT_SCHEDULE_CACHE_TTL_MS = 25_000;
const TRANSITLAND_SCHEDULE_CACHE_TTL_MS = 45_000;
const TRANSITLAND_STOP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const TOKEN_CACHE_TTL_MS = 23 * 60 * 60 * 1000;
const LONG_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 16_384;
const MAX_SCHEDULE_CACHE_ENTRIES = 200;
const CONNECT_RATE_WINDOW_MS = 5 * 60 * 1000;
const CONNECT_RATE_MAX_ATTEMPTS = 12;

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

interface CachedToken {
  value: string;
  expiresAt: number;
}

interface CachedSchedule {
  payload: DeparturesResponse;
  expiresAt: number;
}

interface CachedTransitlandStop {
  onestopId: string;
  stopName: string;
  expiresAt: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

type SessionPayload =
  | {
      provider: 'njtransit';
      njtToken: string;
      njtTokenExpiresAt: number;
      label: string;
      environment: NjtEnvironment;
      expiresAt: number;
      remember30Days?: boolean;
      autoRefresh?: {
        username: string;
        password: string;
      };
    }
  | {
      provider: 'transitland';
      apiKey: string;
      label: string;
      expiresAt: number;
    };

// Per-isolate caches (fast warm hits with zero KV cost)
let envNjtToken: CachedToken | null = null;
const scheduleCache = new Map<string, CachedSchedule>();
const transitlandStopCache = new Map<string, CachedTransitlandStop>();
const connectRateLimits = new Map<string, RateBucket>();
let fallbackSessionKeyMaterial: Uint8Array<ArrayBuffer> | null = null;

function getNjtBaseUrl(environment: NjtEnvironment): string {
  return environment === 'test' ? NJT_TEST_BASE : NJT_PROD_BASE;
}

function getEnvConfig(env: WorkerEnv) {
  const njtUsername = (env.NJT_USERNAME ?? '').trim();
  const njtPassword = (env.NJT_PASSWORD ?? '').trim();
  const njtEnvironment: NjtEnvironment =
    (env.NJT_API_ENV ?? 'production').trim().toLowerCase() === 'test'
      ? 'test'
      : 'production';
  const transitlandApiKey = (env.TRANSITLAND_API_KEY ?? '').trim();

  if (njtUsername && njtPassword) {
    return {
      configured: true,
      provider: 'njtransit' as const,
      njtUsername,
      njtPassword,
      njtEnvironment,
      transitlandApiKey,
    };
  }
  if (transitlandApiKey) {
    return {
      configured: true,
      provider: 'transitland' as const,
      njtUsername,
      njtPassword,
      njtEnvironment,
      transitlandApiKey,
    };
  }
  return {
    configured: false,
    provider: 'demo' as const,
    njtUsername,
    njtPassword,
    njtEnvironment,
    transitlandApiKey,
  };
}

// ---------- CORS & Security Headers ----------

function isOriginAllowed(origin: string | null, env: WorkerEnv): string | null {
  if (!origin) return null;

  const allowNull = (env.ALLOW_NULL_ORIGIN ?? 'true').toLowerCase() === 'true';
  if (origin === 'null') {
    return allowNull ? 'null' : null;
  }

  const configuredList = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);

  const normalized = origin.replace(/\/$/, '');
  if (configuredList.includes(normalized)) {
    return origin;
  }

  // Allow local WebView/dev loopback origins (e.g. http://localhost:xxxx or http://127.0.0.1:xxxx)
  try {
    const parsed = new URL(origin);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return origin;
    }
    if (
      parsed.protocol === 'even:' ||
      parsed.protocol === 'evenhub:' ||
      parsed.protocol === 'file:'
    ) {
      return origin;
    }
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'evenrealities.com' ||
        parsed.hostname.endsWith('.evenrealities.com'))
    ) {
      return origin;
    }
  } catch {
    return null;
  }

  return null;
}

function buildSecurityHeaders(request: Request, env: WorkerEnv): Headers {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  });

  const allowedOrigin = isOriginAllowed(request.headers.get('Origin'), env);
  if (allowedOrigin) {
    headers.set('Access-Control-Allow-Origin', allowedOrigin);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-Proxy-Key',
    );
    headers.set('Access-Control-Expose-Headers', 'X-Refreshed-Session-Token');
    headers.set('Access-Control-Max-Age', '86400');
  }

  return headers;
}

function jsonResponse(
  request: Request,
  env: WorkerEnv,
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = buildSecurityHeaders(request, env);
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(JSON.stringify(body), { status, headers });
}

// Constant-time string compare for optional PROXY_ACCESS_KEY
function timingSafeEqualString(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function checkProxyAccessKey(request: Request, env: WorkerEnv): boolean {
  const requiredKey = (env.PROXY_ACCESS_KEY ?? '').trim();
  if (!requiredKey) return true;
  const supplied = (request.headers.get('X-Proxy-Key') ?? '').trim();
  if (!supplied) return false;
  return timingSafeEqualString(supplied, requiredKey);
}

function checkConnectRateLimit(ipKey: string): boolean {
  const now = Date.now();
  const existing = connectRateLimits.get(ipKey);
  if (!existing || now >= existing.resetAt) {
    if (connectRateLimits.size >= 1000) {
      const oldestKey = connectRateLimits.keys().next().value;
      if (oldestKey) connectRateLimits.delete(oldestKey);
    }
    connectRateLimits.set(ipKey, { count: 1, resetAt: now + CONNECT_RATE_WINDOW_MS });
    return true;
  }
  if (existing.count >= CONNECT_RATE_MAX_ATTEMPTS) {
    return false;
  }
  existing.count += 1;
  return true;
}

// ---------- Stateless Encrypted Bearer Tokens (AES-256-GCM via Web Crypto) ----------

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array<ArrayBuffer> | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function getSessionCryptoKey(env: WorkerEnv): Promise<CryptoKey> {
  const configuredSecret = (env.SESSION_SECRET ?? '').trim();
  let rawKey: Uint8Array<ArrayBuffer>;
  if (configuredSecret) {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(configuredSecret),
    );
    rawKey = new Uint8Array(digest);
  } else {
    if (!fallbackSessionKeyMaterial) {
      fallbackSessionKeyMaterial = crypto.getRandomValues(
        new Uint8Array(new ArrayBuffer(32)),
      );
    }
    rawKey = fallbackSessionKeyMaterial;
  }

  return crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

async function sealSessionToken(
  payload: SessionPayload,
  env: WorkerEnv,
): Promise<string> {
  const key = await getSessionCryptoKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext),
  );
  return `v1.${toBase64Url(iv)}.${toBase64Url(ciphertext)}`;
}

async function openSessionToken(
  token: string,
  env: WorkerEnv,
): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const iv = fromBase64Url(parts[1]);
  const ciphertext = fromBase64Url(parts[2]);
  if (!iv || iv.length !== 12 || !ciphertext) return null;

  try {
    const key = await getSessionCryptoKey(env);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext,
    );
    const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as SessionPayload;
    if (!parsed || typeof parsed.expiresAt !== 'number' || Date.now() >= parsed.expiresAt) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const trimmed = authHeader.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^Bearer\s+([A-Za-z0-9._-]{20,2048})$/i);
  if (match) return match[1];
  const bare = trimmed.match(/^([A-Za-z0-9._-]{20,2048})$/);
  return bare ? bare[1] : null;
}

function resolveWidgetTarget(url: URL): {
  station: NjtStation;
  mode: WidgetStationMode;
  distanceMiles: number | null;
} {
  const rawMode = (url.searchParams.get('mode') ?? 'nearest').trim().toLowerCase();
  const mode: WidgetStationMode = rawMode === 'pinned' ? 'pinned' : 'nearest';
  const rawStation = (url.searchParams.get('station') ?? '').trim().toUpperCase();
  const rawLat = (url.searchParams.get('lat') ?? '').trim();
  const rawLng = (url.searchParams.get('lng') ?? '').trim();

  if (mode === 'nearest' && rawLat && rawLng) {
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      const match = findNearestNjtStation(lat, lng);
      if (match) {
        return {
          station: match.station,
          mode: 'nearest',
          distanceMiles: match.distanceMiles,
        };
      }
    }
  }

  if (rawStation && VALID_STATION_CODES.has(rawStation)) {
    return {
      station: STATION_BY_CODE.get(rawStation)!,
      mode,
      distanceMiles: null,
    };
  }

  return {
    station: STATION_BY_CODE.get('NY')!,
    mode,
    distanceMiles: null,
  };
}

// ---------- Transit Formatting Helpers ----------

function mapLineNameToId(rawLine: string, fallbackLines: RailLineId[]): RailLineId {
  const upper = rawLine.toUpperCase();
  if (upper.includes('NORTHEAST') || upper.includes('NEC')) return 'NEC';
  if (upper.includes('COAST') || upper.includes('NJCL')) return 'NJCL';
  if (
    upper.includes('MORRIS') ||
    upper.includes('GLADSTONE') ||
    upper.includes('M&E')
  ) {
    return 'ME';
  }
  if (upper.includes('MONTCLAIR') || upper.includes('BOONTON') || upper.includes('MOBO')) {
    return 'MOBO';
  }
  if (upper.includes('RARITAN') || upper.includes('RVL')) return 'RVL';
  if (upper.includes('PASCACK') || upper.includes('PVL')) return 'PVL';
  if (
    upper.includes('MAIN') ||
    upper.includes('BERGEN') ||
    upper.includes('PORT JERVIS') ||
    upper.includes('MBPJ')
  ) {
    return 'MBPJ';
  }
  if (upper.includes('ATLANTIC') || upper.includes('ACRL')) return 'ACRL';
  if (upper.includes('PRINCETON') || upper.includes('DINKY')) return 'PRN';
  return fallbackLines[0] ?? 'NEC';
}

const MONTH_ABBR_TO_INDEX: Record<string, number> = {
  JAN: 0,
  FEB: 1,
  MAR: 2,
  APR: 3,
  MAY: 4,
  JUN: 5,
  JUL: 6,
  AUG: 7,
  SEP: 8,
  OCT: 9,
  NOV: 10,
  DEC: 11,
};

function getEasternWallAsUtcMs(utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));

  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
  return Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );
}

// Parses NJ Transit Eastern wall-clock dates like "29-Dec-2026 07:18:00 PM" accurately even on UTC Workers
function parseNjtEasternTimestamp(raw: string | undefined): number {
  if (!raw) return NaN;
  const trimmed = raw.trim();

  // Format 1: "29-Dec-2026 07:18:00 PM"
  const m1 = trimmed.match(
    /^(\d{1,2})-([A-Za-z]{3})-(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i,
  );
  let year: number;
  let monthIdx: number;
  let day: number;
  let hour: number;
  let minute: number;
  let second: number;

  if (m1) {
    day = Number(m1[1]);
    monthIdx = MONTH_ABBR_TO_INDEX[m1[2].toUpperCase()] ?? -1;
    year = Number(m1[3]);
    hour = Number(m1[4]) % 12;
    if (m1[7].toUpperCase() === 'PM') hour += 12;
    minute = Number(m1[5]);
    second = Number(m1[6] ?? '0');
  } else {
    // Format 2: "12/29/2026 7:18:00 PM"
    const m2 = trimmed.match(
      /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i,
    );
    if (!m2) {
      return Date.parse(trimmed);
    }
    monthIdx = Number(m2[1]) - 1;
    day = Number(m2[2]);
    year = Number(m2[3]);
    hour = Number(m2[4]) % 12;
    if (m2[7].toUpperCase() === 'PM') hour += 12;
    minute = Number(m2[5]);
    second = Number(m2[6] ?? '0');
  }

  if (monthIdx < 0 || monthIdx > 11) return NaN;

  const wallAsUtc = Date.UTC(year, monthIdx, day, hour, minute, second);
  const offset1 = getEasternWallAsUtcMs(wallAsUtc) - wallAsUtc;
  const approxUtc = wallAsUtc - offset1;
  const offset2 = getEasternWallAsUtcMs(approxUtc) - approxUtc;
  return wallAsUtc - offset2;
}

function cleanNjtDestination(rawDest: string): string {
  return rawDest
    .replace(/&#9992;?/g, ' (EWR)')
    .replace(/&#\d+;?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeStatus(
  rawStatus: string,
  secLate?: number,
): { status: DepartureStatus; delayMinutes?: number } {
  const s = rawStatus.trim().toUpperCase();
  if (s.includes('CANCEL')) return { status: 'CANCELLED' };
  if (s.includes('ALL ABOARD')) return { status: 'ALL ABOARD' };
  if (s.includes('BOARD')) return { status: 'BOARDING' };
  if (s.includes('STAND BY') || s.includes('STANDBY')) return { status: 'STANDBY' };
  if (s.includes('LATE') || s.includes('DELAY') || (typeof secLate === 'number' && secLate >= 180)) {
    const mins =
      typeof secLate === 'number' && secLate > 0 ? Math.max(1, Math.round(secLate / 60)) : undefined;
    return { status: 'DELAYED', delayMinutes: mins };
  }
  return { status: 'ON TIME' };
}

function toHudShortDestination(dest: string): string {
  const cleaned = dest
    .replace(/\s*\(EWR\)/gi, '')
    .replace(/\s*-SEC\b/gi, '')
    .replace(/\s+STATION$/i, '')
    .replace(/\s+TERMINAL$/i, '')
    .replace(/^MSU$/i, 'MONTCLAIR ST')
    .replace(/NEW YORK PENN/i, 'NY PENN')
    .replace(/PENN STATION NEW YORK/i, 'NY PENN')
    .replace(/PHILADELPHIA 30TH.*/i, 'PHILA 30TH')
    .replace(/MONTCLAIR STATE.*/i, 'MONTCLAIR ST')
    .replace(/JERSEY AVENUE/i, 'JERSEY AVE')
    .trim()
    .toUpperCase();
  return cleaned.length > 13 ? cleaned.slice(0, 13).trim() : cleaned;
}

function setScheduleCacheEntry(
  cacheKey: string,
  payload: DeparturesResponse,
  ttlMs: number,
) {
  if (scheduleCache.size >= MAX_SCHEDULE_CACHE_ENTRIES) {
    const firstKey = scheduleCache.keys().next().value;
    if (firstKey) scheduleCache.delete(firstKey);
  }
  scheduleCache.set(cacheKey, {
    payload,
    expiresAt: Date.now() + ttlMs,
  });
}

// ---------- NJ Transit Native RailData Helpers ----------

async function requestNjtToken(
  username: string,
  password: string,
  environment: NjtEnvironment,
): Promise<string> {
  const baseUrl = getNjtBaseUrl(environment);
  const formData = new FormData();
  formData.append('username', username);
  formData.append('password', password);

  const response = await fetch(`${baseUrl}/getToken`, {
    method: 'POST',
    body: formData,
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new Error(`NJ Transit returned HTTP ${response.status} while verifying credentials.`);
  }

  const data = (await response.json()) as {
    UserToken?: string;
    token?: string;
    errorMessage?: string;
  };
  const tokenValue = data.UserToken || data.token;
  if (!tokenValue) {
    throw new Error(
      data.errorMessage ||
        'NJ Transit rejected these credentials. Verify your Developer Portal login.',
    );
  }

  return tokenValue;
}

async function getWorkerEnvNjtToken(env: WorkerEnv, forceRefresh = false): Promise<string> {
  if (!forceRefresh && envNjtToken && Date.now() < envNjtToken.expiresAt) {
    return envNjtToken.value;
  }
  const cfg = getEnvConfig(env);
  const tokenValue = await requestNjtToken(cfg.njtUsername, cfg.njtPassword, cfg.njtEnvironment);
  envNjtToken = {
    value: tokenValue,
    expiresAt: Date.now() + TOKEN_CACHE_TTL_MS,
  };
  return tokenValue;
}

interface RawNjtItem {
  TRAIN_ID?: string;
  DESTINATION?: string;
  LINE?: string;
  LINEABBREVIATION?: string;
  SCHED_DEP_DATE?: string;
  TRACK?: string;
  STATUS?: string;
  SEC_LATE?: string | number;
  STOPS?: Array<{ NAME?: string }>;
}

async function queryNjtScheduleWithToken(
  token: string,
  environment: NjtEnvironment,
  station: NjtStation,
  lineFilter?: RailLineId,
  limit = 12,
): Promise<{ unauthorized: boolean; departures: TrainDeparture[] }> {
  const baseUrl = getNjtBaseUrl(environment);
  const body = new FormData();
  body.append('token', token);
  body.append('station', station.code);
  body.append('line', '');

  const res = await fetch(`${baseUrl}/getTrainSchedule19Rec`, {
    method: 'POST',
    body,
    signal: AbortSignal.timeout(8000),
  });

  if (res.status === 401 || res.status === 403) {
    return { unauthorized: true, departures: [] };
  }
  if (!res.ok) {
    throw new Error(`NJ Transit schedule endpoint returned HTTP ${res.status}`);
  }
  const json = (await res.json()) as { ITEMS?: RawNjtItem[]; errorMessage?: string };
  if (json.errorMessage && /token/i.test(json.errorMessage)) {
    return { unauthorized: true, departures: [] };
  }

  const items = Array.isArray(json.ITEMS) ? json.ITEMS : [];
  const nowMs = Date.now();

  const mapped: TrainDeparture[] = items
    .map((item): TrainDeparture | null => {
      const lineStr = `${item.LINE ?? ''} ${item.LINEABBREVIATION ?? ''}`.toUpperCase();
      // Exclude Amtrak trains from NJ Transit commuter board
      if (lineStr.includes('AMTRAK') || lineStr.includes('AMTK')) return null;

      const dest = cleanNjtDestination(item.DESTINATION ?? '');
      const trainId = (item.TRAIN_ID ?? '').trim();
      if (!dest || !trainId) return null;

      const parsedTime = parseNjtEasternTimestamp(item.SCHED_DEP_DATE);
      const secLateNum = Number(item.SEC_LATE ?? 0);
      const { status, delayMinutes } = normalizeStatus(item.STATUS ?? 'ON TIME', secLateNum);

      const effectiveDepMs = Number.isFinite(parsedTime)
        ? parsedTime + (Number.isFinite(secLateNum) && secLateNum > 0 ? secLateNum * 1000 : 0)
        : nowMs + 5 * 60_000;

      const minutesAway = Math.max(0, Math.round((effectiveDepMs - nowMs) / 60_000));
      const scheduledTime = Number.isFinite(parsedTime)
        ? new Date(parsedTime).toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
            timeZone: 'America/New_York',
          })
        : '--:--';

      const lineId = mapLineNameToId(lineStr, station.lines);
      const lineMeta = NJT_LINES[lineId];
      const trackVal = (item.TRACK ?? '').trim();

      return {
        trainId,
        destination: dest,
        hudDestination: toHudShortDestination(dest),
        lineId,
        lineName: lineMeta.shortName,
        lineCode: lineMeta.hudCode,
        scheduledTime,
        minutesAway,
        track: trackVal || 'TBD',
        status,
        delayMinutes,
        stopsPreview: Array.isArray(item.STOPS)
          ? item.STOPS.map((s) => (s.NAME ?? '').trim()).filter(Boolean).slice(0, 6)
          : [],
      };
    })
    .filter((d): d is TrainDeparture => d !== null);

  const filtered = lineFilter ? mapped.filter((d) => d.lineId === lineFilter) : mapped;
  return { unauthorized: false, departures: filtered.slice(0, limit) };
}

// ---------- Transitland v2 Helpers (optional fallback) ----------

async function verifyTransitlandApiKey(apiKey: string): Promise<void> {
  const res = await fetch(`${TRANSITLAND_API_BASE}/stops?limit=1`, {
    method: 'GET',
    headers: { apikey: apiKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error('Transitland rejected this API key.');
  }
  if (res.status === 429) {
    throw new Error('Transitland API rate limit reached for this key.');
  }
  if (!res.ok) {
    throw new Error(`Transitland returned HTTP ${res.status} while verifying your API key.`);
  }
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

async function fetchTransitlandStopCandidates(
  apiKey: string,
  params: URLSearchParams,
): Promise<TransitlandStopCandidate[]> {
  const res = await fetch(`${TRANSITLAND_API_BASE}/stops?${params.toString()}`, {
    method: 'GET',
    headers: { apikey: apiKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error('UNAUTHORIZED_TRANSITLAND');
  }
  if (!res.ok) {
    throw new Error(`Transitland stop lookup returned HTTP ${res.status}`);
  }
  const json = (await res.json()) as { stops?: TransitlandStopCandidate[] };
  return Array.isArray(json.stops) ? json.stops : [];
}

async function resolveTransitlandStop(
  apiKey: string,
  station: NjtStation,
): Promise<{ onestopId: string; stopName: string }> {
  const cached = transitlandStopCache.get(station.code);
  if (cached && Date.now() < cached.expiresAt) {
    return { onestopId: cached.onestopId, stopName: cached.stopName };
  }

  const searchTerm = TRANSITLAND_SEARCH_HINTS[station.code] ?? station.name;
  let candidates = await fetchTransitlandStopCandidates(
    apiKey,
    new URLSearchParams({
      feed_onestop_id: TRANSITLAND_NJT_RAIL_FEED,
      search: searchTerm,
      limit: '15',
    }),
  );

  if (candidates.length === 0) {
    candidates = await fetchTransitlandStopCandidates(
      apiKey,
      new URLSearchParams({
        served_by_onestop_ids: TRANSITLAND_NJT_OPERATOR,
        search: searchTerm,
        limit: '15',
      }),
    );
  }

  const targetLower = station.name.toLowerCase();
  const scored = candidates
    .filter((c): c is TransitlandStopCandidate & { onestop_id: string } => Boolean(c.onestop_id))
    .map((c) => {
      const nameLower = (c.stop_name ?? '').toLowerCase();
      const feedId = (c.feed_version?.feed?.onestop_id ?? '').toLowerCase();
      let score = 0;
      if (feedId.includes('nj~transit') && feedId.includes('rail')) score += 80;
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
  transitlandStopCache.set(station.code, {
    ...resolved,
    expiresAt: Date.now() + TRANSITLAND_STOP_CACHE_TTL_MS,
  });
  return resolved;
}

async function queryTransitlandDepartures(
  apiKey: string,
  station: NjtStation,
  lineFilter?: RailLineId,
  limit = 12,
): Promise<{ unauthorized: boolean; departures: TrainDeparture[] }> {
  let stopInfo: { onestopId: string; stopName: string };
  try {
    stopInfo = await resolveTransitlandStop(apiKey, station);
  } catch (err) {
    if (err instanceof Error && err.message === 'UNAUTHORIZED_TRANSITLAND') {
      return { unauthorized: true, departures: [] };
    }
    throw err;
  }

  const res = await fetch(
    `${TRANSITLAND_API_BASE}/stops/${encodeURIComponent(stopInfo.onestopId)}/departures?next=7200&limit=18`,
    {
      method: 'GET',
      headers: { apikey: apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    },
  );
  if (res.status === 401 || res.status === 403) {
    return { unauthorized: true, departures: [] };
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

      return {
        trainId,
        destination: headsign,
        hudDestination: toHudShortDestination(headsign),
        lineId,
        lineName: lineMeta.shortName,
        lineCode: lineMeta.hudCode,
        scheduledTime,
        minutesAway,
        track: (item.stop?.platform_code ?? '').trim() || 'TBD',
        status,
        delayMinutes,
        stopsPreview: [],
      };
    })
    .filter((d): d is TrainDeparture => d !== null)
    .sort((a, b) => a.minutesAway - b.minutesAway);

  const filtered = lineFilter ? mapped.filter((d) => d.lineId === lineFilter) : mapped;
  return { unauthorized: false, departures: filtered.slice(0, limit) };
}

// ---------- Request Body Reader with Size Cap ----------

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return null;
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return null;
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ---------- Worker Fetch Entrypoint ----------

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'OPTIONS') {
      const headers = buildSecurityHeaders(request, env);
      return new Response(null, { status: 204, headers });
    }

    // Friendly health check at /
    if (request.method === 'GET' && pathname === '/') {
      const cfg = getEnvConfig(env);
      return jsonResponse(request, env, {
        service: 'njt-sight-proxy',
        ok: true,
        configured: cfg.configured,
        provider: cfg.provider,
        environment: cfg.njtEnvironment,
      });
    }

    // Enforce optional PROXY_ACCESS_KEY on all /api/* routes if configured
    if (pathname.startsWith('/api/') && !checkProxyAccessKey(request, env)) {
      return jsonResponse(request, env, { error: 'Unauthorized proxy access key.' }, 401);
    }

    // 1. GET /api/njtransit/status
    if (request.method === 'GET' && pathname === '/api/njtransit/status') {
      const cfg = getEnvConfig(env);
      const cacheSeconds =
        cfg.provider === 'transitland'
          ? Math.round(TRANSITLAND_SCHEDULE_CACHE_TTL_MS / 1000)
          : Math.round(NJT_SCHEDULE_CACHE_TTL_MS / 1000);

      const payload: BackendStatusResponse = {
        configured: cfg.configured,
        mode: cfg.configured ? 'live' : 'demo',
        provider: cfg.provider,
        environment: cfg.njtEnvironment,
        cacheSeconds,
        appUrl: url.origin,
      };
      return jsonResponse(request, env, payload);
    }

    // 2. POST /api/njtransit/connect
    if (request.method === 'POST' && pathname === '/api/njtransit/connect') {
      const ipKey = request.headers.get('CF-Connecting-IP') || 'unknown';
      if (!checkConnectRateLimit(ipKey)) {
        return jsonResponse(
          request,
          env,
          { error: 'Too many sign-in attempts. Please wait a few minutes.' },
          429,
        );
      }

      const body = await readJsonBody(request);
      if (!body) {
        return jsonResponse(request, env, { error: 'Invalid or oversized JSON payload.' }, 400);
      }

      const provider: DataProviderId =
        body.provider === 'transitland' ? 'transitland' : 'njtransit';

      if (provider === 'transitland') {
        const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
        if (!apiKey || apiKey.length > 256) {
          return jsonResponse(
            request,
            env,
            { error: 'Please enter a valid Transitland API key.' },
            400,
          );
        }

        try {
          await verifyTransitlandApiKey(apiKey);
          const expiresAt = Date.now() + TOKEN_CACHE_TTL_MS;
          const maskedSuffix = apiKey.length >= 4 ? `••••${apiKey.slice(-4)}` : 'Connected';
          const label = `Transitland (${maskedSuffix})`;
          const sessionToken = await sealSessionToken(
            { provider: 'transitland', apiKey, label, expiresAt },
            env,
          );
          return jsonResponse(request, env, {
            sessionToken,
            provider: 'transitland',
            label,
            expiresAt: new Date(expiresAt).toISOString(),
          });
        } catch (err) {
          return jsonResponse(
            request,
            env,
            { error: err instanceof Error ? err.message : 'Unable to verify Transitland key.' },
            401,
          );
        }
      }

      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const environment: NjtEnvironment = body.environment === 'test' ? 'test' : 'production';
      const remember30Days = body.remember30Days === true;

      if (!username || !password || username.length > 128 || password.length > 256) {
        return jsonResponse(
          request,
          env,
          { error: 'Please enter valid NJ Transit credentials.' },
          400,
        );
      }

      try {
        const njtToken = await requestNjtToken(username, password, environment);
        const now = Date.now();
        const njtTokenExpiresAt = now + TOKEN_CACHE_TTL_MS;
        const expiresAt = now + (remember30Days ? LONG_SESSION_TTL_MS : TOKEN_CACHE_TTL_MS);
        const sessionToken = await sealSessionToken(
          {
            provider: 'njtransit',
            njtToken,
            njtTokenExpiresAt,
            label: username,
            environment,
            expiresAt,
            remember30Days,
            ...(remember30Days ? { autoRefresh: { username, password } } : {}),
          },
          env,
        );
        return jsonResponse(request, env, {
          sessionToken,
          provider: 'njtransit',
          label: username,
          environment,
          expiresAt: new Date(expiresAt).toISOString(),
          remember30Days,
        });
      } catch (err) {
        return jsonResponse(
          request,
          env,
          {
            error:
              err instanceof Error
                ? err.message
                : 'Unable to verify credentials with NJ Transit.',
          },
          401,
        );
      }
    }

    // 3. POST /api/njtransit/disconnect
    if (request.method === 'POST' && pathname === '/api/njtransit/disconnect') {
      return jsonResponse(request, env, { disconnected: true });
    }

    // 4. GET /api/njtransit/departures
    if (request.method === 'GET' && pathname === '/api/njtransit/departures') {
      const rawStation = (url.searchParams.get('station') ?? 'NY').trim().toUpperCase();
      const rawLine = (url.searchParams.get('line') ?? '').trim().toUpperCase();

      if (!VALID_STATION_CODES.has(rawStation)) {
        return jsonResponse(request, env, { error: 'Invalid NJ Transit station code.' }, 400);
      }
      if (rawLine && !VALID_LINE_IDS.has(rawLine)) {
        return jsonResponse(request, env, { error: 'Invalid NJ Transit rail line filter.' }, 400);
      }

      const station = STATION_BY_CODE.get(rawStation)!;
      const lineFilter = rawLine ? (rawLine as RailLineId) : undefined;

      // 4a. Check per-user encrypted Bearer session first
      const bearer = extractBearerToken(request.headers.get('Authorization'));
      if (bearer) {
        const session = await openSessionToken(bearer, env);
        if (!session) {
          return jsonResponse(
            request,
            env,
            {
              error: 'Your transit session expired. Please reconnect in Account & Setup.',
              sessionExpired: true,
            },
            401,
          );
        }

        if (session.provider === 'transitland') {
          const cacheKey = `tl:${rawStation}:${lineFilter ?? 'ALL'}`;
          const cached = scheduleCache.get(cacheKey);
          if (cached && Date.now() < cached.expiresAt) {
            return jsonResponse(request, env, cached.payload);
          }

          try {
            const result = await queryTransitlandDepartures(session.apiKey, station, lineFilter);
            if (result.unauthorized) {
              return jsonResponse(
                request,
                env,
                { error: 'Transitland rejected your API key.', sessionExpired: true },
                401,
              );
            }
            const payload: DeparturesResponse = {
              station,
              source: 'live',
              provider: 'transitland',
              updatedAt: new Date().toISOString(),
              nextRefreshSeconds: Math.round(TRANSITLAND_SCHEDULE_CACHE_TTL_MS / 1000),
              departures: result.departures,
            };
            setScheduleCacheEntry(cacheKey, payload, TRANSITLAND_SCHEDULE_CACHE_TTL_MS);
            return jsonResponse(request, env, payload);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Unable to reach Transitland API';
            return jsonResponse(request, env, {
              station,
              source: 'demo',
              provider: 'demo',
              updatedAt: new Date().toISOString(),
              nextRefreshSeconds: Math.round(TRANSITLAND_SCHEDULE_CACHE_TTL_MS / 1000),
              departures: generateDemoDepartures(station, lineFilter),
              notice: `Transitland temporarily unavailable (${msg}). Showing demo departures.`,
            } satisfies DeparturesResponse);
          }
        }

        let activeNjtToken = session.njtToken;
        let refreshedSealedToken: string | undefined;

        const refreshNjtSessionToken = async (): Promise<boolean> => {
          if (!session.autoRefresh || Date.now() >= session.expiresAt) {
            return false;
          }
          try {
            const freshToken = await requestNjtToken(
              session.autoRefresh.username,
              session.autoRefresh.password,
              session.environment,
            );
            activeNjtToken = freshToken;
            refreshedSealedToken = await sealSessionToken(
              {
                ...session,
                njtToken: freshToken,
                njtTokenExpiresAt: Date.now() + TOKEN_CACHE_TTL_MS,
              },
              env,
            );
            return true;
          } catch {
            return false;
          }
        };

        // Proactively refresh NJ Transit's 24h token if past its window before serving cached/live data
        if (
          typeof session.njtTokenExpiresAt === 'number' &&
          Date.now() >= session.njtTokenExpiresAt
        ) {
          const refreshed = await refreshNjtSessionToken();
          if (!refreshed) {
            return jsonResponse(
              request,
              env,
              { error: 'NJ Transit token expired. Please reconnect.', sessionExpired: true },
              401,
            );
          }
        }

        const extraHeaders = refreshedSealedToken
          ? { 'X-Refreshed-Session-Token': refreshedSealedToken }
          : undefined;

        const cacheKey = `user:${session.environment}:${rawStation}:${lineFilter ?? 'ALL'}`;
        const cached = scheduleCache.get(cacheKey);
        if (cached && Date.now() < cached.expiresAt) {
          return jsonResponse(request, env, cached.payload, 200, extraHeaders);
        }

        try {
          let result = await queryNjtScheduleWithToken(
            activeNjtToken,
            session.environment,
            station,
            lineFilter,
          );
          if (result.unauthorized && !refreshedSealedToken) {
            const refreshed = await refreshNjtSessionToken();
            if (refreshed) {
              result = await queryNjtScheduleWithToken(
                activeNjtToken,
                session.environment,
                station,
                lineFilter,
              );
            }
          }
          if (result.unauthorized) {
            return jsonResponse(
              request,
              env,
              { error: 'NJ Transit token expired. Please reconnect.', sessionExpired: true },
              401,
            );
          }
          const payload: DeparturesResponse = {
            station,
            source: 'live',
            provider: 'njtransit',
            updatedAt: new Date().toISOString(),
            nextRefreshSeconds: Math.round(NJT_SCHEDULE_CACHE_TTL_MS / 1000),
            departures: result.departures,
          };
          setScheduleCacheEntry(cacheKey, payload, NJT_SCHEDULE_CACHE_TTL_MS);
          return jsonResponse(
            request,
            env,
            payload,
            200,
            refreshedSealedToken
              ? { 'X-Refreshed-Session-Token': refreshedSealedToken }
              : undefined,
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to reach NJ Transit API';
          return jsonResponse(
            request,
            env,
            {
              station,
              source: 'demo',
              provider: 'demo',
              updatedAt: new Date().toISOString(),
              nextRefreshSeconds: Math.round(NJT_SCHEDULE_CACHE_TTL_MS / 1000),
              departures: generateDemoDepartures(station, lineFilter),
              notice: `Live NJ Transit feed temporarily unreachable (${msg}). Showing demo departures.`,
            } satisfies DeparturesResponse,
            200,
            refreshedSealedToken
              ? { 'X-Refreshed-Session-Token': refreshedSealedToken }
              : undefined,
          );
        }
      }

      // 4b. Worker Secrets default (Recommended zero-login commuter mode)
      const cfg = getEnvConfig(env);
      if (cfg.configured && cfg.provider === 'njtransit') {
        const cacheKey = `env:njt:${cfg.njtEnvironment}:${rawStation}:${lineFilter ?? 'ALL'}`;
        const cached = scheduleCache.get(cacheKey);
        if (cached && Date.now() < cached.expiresAt) {
          return jsonResponse(request, env, cached.payload);
        }

        try {
          let token = await getWorkerEnvNjtToken(env, false);
          let result = await queryNjtScheduleWithToken(
            token,
            cfg.njtEnvironment,
            station,
            lineFilter,
          );
          if (result.unauthorized) {
            token = await getWorkerEnvNjtToken(env, true);
            result = await queryNjtScheduleWithToken(
              token,
              cfg.njtEnvironment,
              station,
              lineFilter,
            );
          }
          if (result.unauthorized) {
            throw new Error('NJ Transit authentication rejected');
          }

          const payload: DeparturesResponse = {
            station,
            source: 'live',
            provider: 'njtransit',
            updatedAt: new Date().toISOString(),
            nextRefreshSeconds: Math.round(NJT_SCHEDULE_CACHE_TTL_MS / 1000),
            departures: result.departures,
          };
          setScheduleCacheEntry(cacheKey, payload, NJT_SCHEDULE_CACHE_TTL_MS);
          return jsonResponse(request, env, payload);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to reach NJ Transit API';
          return jsonResponse(request, env, {
            station,
            source: 'demo',
            provider: 'demo',
            updatedAt: new Date().toISOString(),
            nextRefreshSeconds: Math.round(NJT_SCHEDULE_CACHE_TTL_MS / 1000),
            departures: generateDemoDepartures(station, lineFilter),
            notice: `Live NJ Transit feed unavailable (${msg}). Showing demo departures.`,
          } satisfies DeparturesResponse);
        }
      }

      if (cfg.configured && cfg.provider === 'transitland') {
        const cacheKey = `env:tl:${rawStation}:${lineFilter ?? 'ALL'}`;
        const cached = scheduleCache.get(cacheKey);
        if (cached && Date.now() < cached.expiresAt) {
          return jsonResponse(request, env, cached.payload);
        }

        try {
          const result = await queryTransitlandDepartures(
            cfg.transitlandApiKey,
            station,
            lineFilter,
          );
          if (result.unauthorized) {
            throw new Error('Transitland API key rejected');
          }
          const payload: DeparturesResponse = {
            station,
            source: 'live',
            provider: 'transitland',
            updatedAt: new Date().toISOString(),
            nextRefreshSeconds: Math.round(TRANSITLAND_SCHEDULE_CACHE_TTL_MS / 1000),
            departures: result.departures,
          };
          setScheduleCacheEntry(cacheKey, payload, TRANSITLAND_SCHEDULE_CACHE_TTL_MS);
          return jsonResponse(request, env, payload);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to reach Transitland API';
          return jsonResponse(request, env, {
            station,
            source: 'demo',
            provider: 'demo',
            updatedAt: new Date().toISOString(),
            nextRefreshSeconds: Math.round(TRANSITLAND_SCHEDULE_CACHE_TTL_MS / 1000),
            departures: generateDemoDepartures(station, lineFilter),
            notice: `Transitland feed unavailable (${msg}). Showing demo departures.`,
          } satisfies DeparturesResponse);
        }
      }

      // 4c. Demo fallback when no secrets or session are active
      return jsonResponse(request, env, {
        station,
        source: 'demo',
        provider: 'demo',
        updatedAt: new Date().toISOString(),
        nextRefreshSeconds: Math.round(NJT_SCHEDULE_CACHE_TTL_MS / 1000),
        departures: generateDemoDepartures(station, lineFilter),
      } satisfies DeparturesResponse);
    }

    // 5. GET /api/njtransit/widget (Even G2 Dashboard Widget — Card 352x288 & Expanded 576x288)
    // Defaults to nearest station (from lat/lng or synced station code) with next train per rail line.
    if (request.method === 'GET' && pathname === '/api/njtransit/widget') {
      const target = resolveWidgetTarget(url);
      const station = target.station;
      const bearer = extractBearerToken(request.headers.get('Authorization'));

      let departures: TrainDeparture[] | null = null;
      let source: 'live' | 'demo' = 'demo';
      let provider: DataProviderId | 'demo' = 'demo';
      let sessionExpired = false;
      let extraHeaders: Record<string, string> | undefined;

      // 5a. Per-user encrypted Bearer session (when connected in companion app)
      if (bearer) {
        const session = await openSessionToken(bearer, env);
        if (!session) {
          sessionExpired = true;
        } else if (session.provider === 'transitland') {
          const cacheKey = `widget:tl:${station.code}`;
          const cached = scheduleCache.get(cacheKey);
          if (cached && Date.now() < cached.expiresAt) {
            departures = cached.payload.departures;
            source = 'live';
            provider = 'transitland';
          } else {
            try {
              const result = await queryTransitlandDepartures(session.apiKey, station, undefined, 24);
              if (result.unauthorized) {
                sessionExpired = true;
              } else {
                departures = result.departures;
                source = 'live';
                provider = 'transitland';
                setScheduleCacheEntry(
                  cacheKey,
                  {
                    station,
                    source: 'live',
                    provider: 'transitland',
                    updatedAt: new Date().toISOString(),
                    nextRefreshSeconds: Math.round(TRANSITLAND_SCHEDULE_CACHE_TTL_MS / 1000),
                    departures: result.departures,
                  },
                  TRANSITLAND_SCHEDULE_CACHE_TTL_MS,
                );
              }
            } catch {
              // Fall through to Worker secrets / demo
            }
          }
        } else {
          let activeNjtToken = session.njtToken;
          let refreshedSealedToken: string | undefined;

          const refreshNjtSessionToken = async (): Promise<boolean> => {
            if (!session.autoRefresh || Date.now() >= session.expiresAt) {
              return false;
            }
            try {
              const freshToken = await requestNjtToken(
                session.autoRefresh.username,
                session.autoRefresh.password,
                session.environment,
              );
              activeNjtToken = freshToken;
              refreshedSealedToken = await sealSessionToken(
                {
                  ...session,
                  njtToken: freshToken,
                  njtTokenExpiresAt: Date.now() + TOKEN_CACHE_TTL_MS,
                },
                env,
              );
              return true;
            } catch {
              return false;
            }
          };

          if (
            typeof session.njtTokenExpiresAt === 'number' &&
            Date.now() >= session.njtTokenExpiresAt
          ) {
            const refreshed = await refreshNjtSessionToken();
            if (!refreshed) {
              sessionExpired = true;
            }
          }

          if (!sessionExpired) {
            const cacheKey = `widget:user:${session.environment}:${station.code}`;
            const cached = scheduleCache.get(cacheKey);
            if (cached && Date.now() < cached.expiresAt) {
              departures = cached.payload.departures;
              source = 'live';
              provider = 'njtransit';
            } else {
              try {
                let result = await queryNjtScheduleWithToken(
                  activeNjtToken,
                  session.environment,
                  station,
                  undefined,
                  19,
                );
                if (result.unauthorized && !refreshedSealedToken) {
                  const refreshed = await refreshNjtSessionToken();
                  if (refreshed) {
                    result = await queryNjtScheduleWithToken(
                      activeNjtToken,
                      session.environment,
                      station,
                      undefined,
                      19,
                    );
                  }
                }
                if (result.unauthorized) {
                  sessionExpired = true;
                } else {
                  departures = result.departures;
                  source = 'live';
                  provider = 'njtransit';
                  setScheduleCacheEntry(
                    cacheKey,
                    {
                      station,
                      source: 'live',
                      provider: 'njtransit',
                      updatedAt: new Date().toISOString(),
                      nextRefreshSeconds: Math.round(NJT_SCHEDULE_CACHE_TTL_MS / 1000),
                      departures: result.departures,
                    },
                    NJT_SCHEDULE_CACHE_TTL_MS,
                  );
                }
              } catch {
                // Fall through to Worker secrets / demo
              }
            }
          }

          if (refreshedSealedToken) {
            extraHeaders = { 'X-Refreshed-Session-Token': refreshedSealedToken };
          }
        }
      }

      // 5b. Worker Secrets default (zero-login personal/shared Worker)
      if (departures === null) {
        const cfg = getEnvConfig(env);
        if (cfg.configured && cfg.provider === 'njtransit') {
          const cacheKey = `widget:env:njt:${cfg.njtEnvironment}:${station.code}`;
          const cached = scheduleCache.get(cacheKey);
          if (cached && Date.now() < cached.expiresAt) {
            departures = cached.payload.departures;
            source = 'live';
            provider = 'njtransit';
            sessionExpired = false;
          } else {
            try {
              let token = await getWorkerEnvNjtToken(env, false);
              let result = await queryNjtScheduleWithToken(
                token,
                cfg.njtEnvironment,
                station,
                undefined,
                19,
              );
              if (result.unauthorized) {
                token = await getWorkerEnvNjtToken(env, true);
                result = await queryNjtScheduleWithToken(
                  token,
                  cfg.njtEnvironment,
                  station,
                  undefined,
                  19,
                );
              }
              if (!result.unauthorized) {
                departures = result.departures;
                source = 'live';
                provider = 'njtransit';
                sessionExpired = false;
                setScheduleCacheEntry(
                  cacheKey,
                  {
                    station,
                    source: 'live',
                    provider: 'njtransit',
                    updatedAt: new Date().toISOString(),
                    nextRefreshSeconds: Math.round(NJT_SCHEDULE_CACHE_TTL_MS / 1000),
                    departures: result.departures,
                  },
                  NJT_SCHEDULE_CACHE_TTL_MS,
                );
              }
            } catch {
              // Fall through to demo
            }
          }
        } else if (cfg.configured && cfg.provider === 'transitland') {
          const cacheKey = `widget:env:tl:${station.code}`;
          const cached = scheduleCache.get(cacheKey);
          if (cached && Date.now() < cached.expiresAt) {
            departures = cached.payload.departures;
            source = 'live';
            provider = 'transitland';
            sessionExpired = false;
          } else {
            try {
              const result = await queryTransitlandDepartures(
                cfg.transitlandApiKey,
                station,
                undefined,
                24,
              );
              if (!result.unauthorized) {
                departures = result.departures;
                source = 'live';
                provider = 'transitland';
                sessionExpired = false;
                setScheduleCacheEntry(
                  cacheKey,
                  {
                    station,
                    source: 'live',
                    provider: 'transitland',
                    updatedAt: new Date().toISOString(),
                    nextRefreshSeconds: Math.round(TRANSITLAND_SCHEDULE_CACHE_TTL_MS / 1000),
                    departures: result.departures,
                  },
                  TRANSITLAND_SCHEDULE_CACHE_TTL_MS,
                );
              }
            } catch {
              // Fall through to demo
            }
          }
        }
      }

      // 5c. Graceful Demo fallback so the glasses Dashboard always renders cleanly
      if (departures === null) {
        departures = generateDemoDepartures(station, undefined, new Date(), 30);
        source = 'demo';
        provider = 'demo';
      }

      const widgetPayload = buildEvenG2WidgetPayload({
        station,
        departures,
        source,
        provider,
        mode: target.mode,
        distanceMiles: target.distanceMiles,
        sessionExpired,
      });

      return jsonResponse(request, env, widgetPayload, 200, extraHeaders);
    }

    return jsonResponse(request, env, { error: 'Not found' }, 404);
  },
};
