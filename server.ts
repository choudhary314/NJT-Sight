import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { findNearestNjtStation } from './src/data/njtStationCoords.ts';
import {
  NJT_LINES,
  STATION_BY_CODE,
  VALID_LINE_IDS,
  VALID_STATION_CODES,
} from './src/data/njtStations.ts';
import {
  buildEvenG2WidgetPayload,
  type WidgetStationMode,
} from './src/lib/evenG2Widget.ts';
import { generateDemoDepartures } from './src/server/njtDemoEngine.ts';
import type {
  BackendStatusResponse,
  DataProviderId,
  DeparturesResponse,
  DepartureStatus,
  NjtEnvironment,
  NjtStation,
  RailLineId,
  TrainDeparture,
} from './src/types/transit.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const NJT_SCHEDULE_CACHE_TTL_MS = 25_000;
const TRANSITLAND_SCHEDULE_CACHE_TTL_MS = 45_000; // Preserve Transitland 5,000 req/mo free quota
const TRANSITLAND_STOP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const TOKEN_CACHE_TTL_MS = 23 * 60 * 60 * 1000;
const MAX_SCHEDULE_CACHE_ENTRIES = 200;
const MAX_USER_SESSIONS = 500;
const CONNECT_RATE_WINDOW_MS = 5 * 60 * 1000;
const CONNECT_RATE_MAX_ATTEMPTS = 12;

// Strictly allowlisted upstream transit API hosts
const NJT_PROD_BASE = 'https://raildata.njtransit.com/api/TrainData';
const NJT_TEST_BASE = 'https://testraildata.njtransit.com/api/TrainData';
const TRANSITLAND_API_BASE = 'https://transit.land/api/v2/rest';
const TRANSITLAND_NJT_OPERATOR = 'o-dr5-nj~transit';
const TRANSITLAND_NJT_RAIL_FEED = 'f-dr5-nj~transit~rail';

// Helpful search hints for major NJ Transit hubs where GTFS stop names differ slightly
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

type UserTransitSession =
  | {
      provider: 'njtransit';
      njtToken: string;
      label: string;
      environment: NjtEnvironment;
      expiresAt: number;
    }
  | {
      provider: 'transitland';
      apiKey: string;
      label: string;
      expiresAt: number;
    };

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

let serverEnvToken: CachedToken | null = null;
const userSessions = new Map<string, UserTransitSession>();
const scheduleCache = new Map<string, CachedSchedule>();
const transitlandStopCache = new Map<string, CachedTransitlandStop>();
const connectRateLimits = new Map<string, RateBucket>();

function getNjtBaseUrl(environment: NjtEnvironment): string {
  return environment === 'test' ? NJT_TEST_BASE : NJT_PROD_BASE;
}

function getServerEnvConfig() {
  const njtUsername = (process.env.NJT_USERNAME ?? '').trim();
  const njtPassword = (process.env.NJT_PASSWORD ?? '').trim();
  const njtEnvironment: NjtEnvironment =
    (process.env.NJT_API_ENV ?? 'production').trim().toLowerCase() === 'test'
      ? 'test'
      : 'production';
  const transitlandApiKey = (process.env.TRANSITLAND_API_KEY ?? '').trim();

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

function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+([a-f0-9]{64})$/i);
  return match ? match[1] : null;
}

function pruneExpiredSessions() {
  const now = Date.now();
  for (const [key, session] of userSessions.entries()) {
    if (now >= session.expiresAt) {
      userSessions.delete(key);
    }
  }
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

function parseNjtEasternTimestamp(raw: string | undefined): number {
  if (!raw) return NaN;
  const trimmed = raw.trim();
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
    const m2 = trimmed.match(
      /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i,
    );
    if (!m2) return Date.parse(trimmed);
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
      data.errorMessage || 'NJ Transit rejected these credentials. Verify your Developer Portal login.',
    );
  }

  return tokenValue;
}

async function getServerEnvNjtToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && serverEnvToken && Date.now() < serverEnvToken.expiresAt) {
    return serverEnvToken.value;
  }
  const cfg = getServerEnvConfig();
  const tokenValue = await requestNjtToken(cfg.njtUsername, cfg.njtPassword, cfg.njtEnvironment);
  serverEnvToken = {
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
  return { unauthorized: false, departures: filtered.slice(0, 12) };
}

// ---------- Transitland v2 REST API Helpers ----------

async function verifyTransitlandApiKey(apiKey: string): Promise<void> {
  const url = `${TRANSITLAND_API_BASE}/stops?limit=1`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      apikey: apiKey,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(8000),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Transitland rejected this API key. Check your key in your Transitland dashboard.');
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

async function fetchTransitlandStopCandidates(
  apiKey: string,
  params: URLSearchParams,
): Promise<TransitlandStopCandidate[]> {
  const res = await fetch(`${TRANSITLAND_API_BASE}/stops?${params.toString()}`, {
    method: 'GET',
    headers: {
      apikey: apiKey,
      Accept: 'application/json',
    },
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

  // 1. Primary lookup: NJ Transit Rail GTFS feed
  let candidates = await fetchTransitlandStopCandidates(
    apiKey,
    new URLSearchParams({
      feed_onestop_id: TRANSITLAND_NJT_RAIL_FEED,
      search: searchTerm,
      limit: '15',
    }),
  );

  // 2. Fallback: NJ Transit operator across feeds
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

  // 3. Fallback: Search rail stops in the NY/NJ bounding box
  if (candidates.length === 0) {
    candidates = await fetchTransitlandStopCandidates(
      apiKey,
      new URLSearchParams({
        search: searchTerm,
        bbox: '-75.6,39.2,-73.7,41.5',
        served_by_route_type: '2',
        limit: '15',
      }),
    );
  }

  if (candidates.length === 0) {
    throw new Error(`No Transitland rail stop matched "${station.name}"`);
  }

  const targetLower = station.name.toLowerCase();
  const scored = candidates
    .filter((c): c is TransitlandStopCandidate & { onestop_id: string } => Boolean(c.onestop_id))
    .map((c) => {
      const nameLower = (c.stop_name ?? '').toLowerCase();
      const feedId = (c.feed_version?.feed?.onestop_id ?? '').toLowerCase();
      const hasRailRoute = Boolean(
        c.route_stops?.some((rs) => rs.route?.route_type === 2 || rs.route?.route_type === 1),
      );
      let score = 0;
      if (feedId.includes('nj~transit') && feedId.includes('rail')) score += 80;
      else if (feedId.includes('rail')) score += 50;
      if (hasRailRoute) score += 35;
      if (nameLower === targetLower) score += 40;
      else if (nameLower.includes(targetLower) || targetLower.includes(nameLower)) score += 20;
      if (nameLower.includes('rail') || nameLower.includes('station')) score += 10;
      if (nameLower.includes('bus') || nameLower.includes('gate')) score -= 30;
      return { stop: c, score };
    })
    .sort((a, b) => b.score - a.score);

  const winner = scored[0]?.stop;
  if (!winner?.onestop_id) {
    throw new Error(`Could not resolve Transitland stop ID for "${station.name}"`);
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
  service_date?: string | null;
  trip_headsign?: string | null;
  trip_id?: string | null;
  trip?: {
    trip_headsign?: string | null;
    trip_short_name?: string | null;
    trip_id?: string | null;
    route?: {
      route_short_name?: string | null;
      route_long_name?: string | null;
      route_type?: number | null;
    };
  };
  route?: {
    route_short_name?: string | null;
    route_long_name?: string | null;
    route_type?: number | null;
  };
  stop?: {
    platform_code?: string | null;
    stop_name?: string | null;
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

function parseTransitlandTiming(
  dep: RawTransitlandDeparture,
  now: Date,
): { scheduledLabel: string; minutesAway: number; delaySeconds: number } {
  const block = dep.departure ?? dep.arrival ?? {};
  const delaySeconds = typeof block.delay === 'number' && Number.isFinite(block.delay) ? block.delay : 0;

  // Prefer UTC timestamps when provided by Transitland v2
  const estUtcMs = block.estimated_utc ? Date.parse(block.estimated_utc) : NaN;
  const schedUtcMs = block.scheduled_utc ? Date.parse(block.scheduled_utc) : NaN;

  if (Number.isFinite(estUtcMs) || Number.isFinite(schedUtcMs)) {
    const baseMs = Number.isFinite(schedUtcMs) ? schedUtcMs : estUtcMs;
    const effectiveMs = Number.isFinite(estUtcMs) ? estUtcMs : baseMs + delaySeconds * 1000;
    return {
      scheduledLabel: new Date(baseMs).toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'America/New_York',
      }),
      minutesAway: Math.max(0, Math.round((effectiveMs - now.getTime()) / 60_000)),
      delaySeconds,
    };
  }

  // Fallback to local HH:MM:SS strings or seconds-since-midnight
  const midnightMs = getEasternMidnightMs(now);
  const schedSecs =
    typeof block.scheduled_departure === 'number'
      ? block.scheduled_departure
      : typeof block.scheduled === 'string'
        ? parseHhMmSsToSeconds(block.scheduled)
        : typeof dep.departure_time === 'string'
          ? parseHhMmSsToSeconds(dep.departure_time)
          : null;

  const estSecs =
    typeof block.realtime_departure === 'number'
      ? block.realtime_departure
      : typeof block.estimated === 'string'
        ? parseHhMmSsToSeconds(block.estimated)
        : null;

  const effectiveSecs = estSecs ?? (schedSecs !== null ? schedSecs + delaySeconds : null);
  if (schedSecs !== null && effectiveSecs !== null) {
    const schedDate = new Date(midnightMs + schedSecs * 1000);
    const effectiveMs = midnightMs + effectiveSecs * 1000;
    return {
      scheduledLabel: schedDate.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'America/New_York',
      }),
      minutesAway: Math.max(0, Math.round((effectiveMs - now.getTime()) / 60_000)),
      delaySeconds,
    };
  }

  return { scheduledLabel: '--:--', minutesAway: 0, delaySeconds };
}

async function queryTransitlandDepartures(
  apiKey: string,
  station: NjtStation,
  lineFilter?: RailLineId,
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

  const params = new URLSearchParams({
    next: '7200',
    limit: '18',
  });

  const res = await fetch(
    `${TRANSITLAND_API_BASE}/stops/${encodeURIComponent(stopInfo.onestopId)}/departures?${params.toString()}`,
    {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    },
  );

  if (res.status === 401 || res.status === 403) {
    return { unauthorized: true, departures: [] };
  }
  if (!res.ok) {
    throw new Error(`Transitland departures endpoint returned HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    stops?: Array<{ departures?: RawTransitlandDeparture[] }>;
  };

  const rawDeps = json.stops?.[0]?.departures ?? [];
  const now = new Date();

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

      const { scheduledLabel, minutesAway, delaySeconds } = parseTransitlandTiming(item, now);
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
        scheduledTime: scheduledLabel,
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
  return { unauthorized: false, departures: filtered.slice(0, 12) };
}

function setScheduleCacheEntry(cacheKey: string, payload: DeparturesResponse, ttlMs: number) {
  if (scheduleCache.size >= MAX_SCHEDULE_CACHE_ENTRIES) {
    const firstKey = scheduleCache.keys().next().value;
    if (firstKey) scheduleCache.delete(firstKey);
  }
  scheduleCache.set(cacheKey, {
    payload,
    expiresAt: Date.now() + ttlMs,
  });
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/njtransit/status', (req, res) => {
    const cfg = getServerEnvConfig();
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto = typeof forwardedProto === 'string' ? forwardedProto.split(',')[0] : req.protocol;
    const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
    const detectedUrl =
      process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL
        : `${proto}://${host}`;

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
      appUrl: detectedUrl,
    };
    res.json(payload);
  });

  // Phone / Even Hub user sign-in: supports either NJ Transit RailData or Transitland v2 API key.
  // Credentials/keys are held strictly in server memory behind a random Bearer token (never persisted).
  app.post('/api/njtransit/connect', async (req, res) => {
    const ipKey = req.ip || 'unknown';
    if (!checkConnectRateLimit(ipKey)) {
      res.status(429).json({
        error: 'Too many sign-in attempts. Please wait a few minutes before trying again.',
      });
      return;
    }

    const body = req.body as {
      provider?: unknown;
      username?: unknown;
      password?: unknown;
      environment?: unknown;
      apiKey?: unknown;
      remember30Days?: unknown;
    };

    const provider: DataProviderId = body.provider === 'transitland' ? 'transitland' : 'njtransit';

    if (provider === 'transitland') {
      const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      if (!apiKey) {
        res.status(400).json({ error: 'Please enter your Transitland API key.' });
        return;
      }
      if (apiKey.length > 256) {
        res.status(400).json({ error: 'API key exceeds maximum allowed length.' });
        return;
      }

      try {
        await verifyTransitlandApiKey(apiKey);
        pruneExpiredSessions();
        if (userSessions.size >= MAX_USER_SESSIONS) {
          const oldestKey = userSessions.keys().next().value;
          if (oldestKey) userSessions.delete(oldestKey);
        }

        const sessionToken = crypto.randomBytes(32).toString('hex');
        const expiresAt = Date.now() + TOKEN_CACHE_TTL_MS;
        const maskedSuffix = apiKey.length >= 4 ? `••••${apiKey.slice(-4)}` : 'Connected';
        const label = `Transitland (${maskedSuffix})`;

        userSessions.set(sessionToken, {
          provider: 'transitland',
          apiKey,
          label,
          expiresAt,
        });

        res.json({
          sessionToken,
          provider: 'transitland',
          label,
          expiresAt: new Date(expiresAt).toISOString(),
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to verify your Transitland API key right now.';
        res.status(401).json({ error: message });
      }
      return;
    }

    // Default: NJ Transit Native RailData login
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const environment: NjtEnvironment = body.environment === 'test' ? 'test' : 'production';

    if (!username || !password) {
      res.status(400).json({ error: 'Please enter both your NJ Transit username and password.' });
      return;
    }

    if (username.length > 128 || password.length > 256) {
      res.status(400).json({ error: 'Credentials exceed maximum allowed length.' });
      return;
    }

    try {
      const njtToken = await requestNjtToken(username, password, environment);

      pruneExpiredSessions();
      if (userSessions.size >= MAX_USER_SESSIONS) {
        const oldestKey = userSessions.keys().next().value;
        if (oldestKey) userSessions.delete(oldestKey);
      }

      const sessionToken = crypto.randomBytes(32).toString('hex');
      const expiresAt = Date.now() + TOKEN_CACHE_TTL_MS;

      userSessions.set(sessionToken, {
        provider: 'njtransit',
        njtToken,
        label: username,
        environment,
        expiresAt,
      });

      const remember30Days = body.remember30Days === true;
      res.json({
        sessionToken,
        provider: 'njtransit',
        label: username,
        environment,
        expiresAt: new Date(expiresAt).toISOString(),
        remember30Days,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to verify credentials with NJ Transit right now.';
      res.status(401).json({ error: message });
    }
  });

  app.post('/api/njtransit/disconnect', (req, res) => {
    const bearer = extractBearerToken(req.headers.authorization);
    if (bearer) {
      userSessions.delete(bearer);
    }
    res.json({ disconnected: true });
  });

  app.get('/api/njtransit/departures', async (req, res) => {
    const rawStation =
      typeof req.query.station === 'string' ? req.query.station.trim().toUpperCase() : 'NY';
    const rawLine =
      typeof req.query.line === 'string' ? req.query.line.trim().toUpperCase() : '';

    if (!VALID_STATION_CODES.has(rawStation)) {
      res.status(400).json({ error: 'Invalid NJ Transit station code.' });
      return;
    }

    if (rawLine && !VALID_LINE_IDS.has(rawLine)) {
      res.status(400).json({ error: 'Invalid NJ Transit rail line filter.' });
      return;
    }

    const station = STATION_BY_CODE.get(rawStation)!;
    const lineFilter = rawLine ? (rawLine as RailLineId) : undefined;

    // 1. Check for user-supplied phone session via Authorization: Bearer
    const bearer = extractBearerToken(req.headers.authorization);
    if (bearer) {
      const session = userSessions.get(bearer);
      if (!session || Date.now() >= session.expiresAt) {
        userSessions.delete(bearer);
        res.status(401).json({
          error: 'Your transit session expired. Please reconnect in Account & Setup.',
          sessionExpired: true,
        });
        return;
      }

      if (session.provider === 'transitland') {
        const cacheKey = `tl:${rawStation}:${lineFilter ?? 'ALL'}`;
        const cached = scheduleCache.get(cacheKey);
        if (cached && Date.now() < cached.expiresAt) {
          res.json(cached.payload);
          return;
        }

        try {
          const result = await queryTransitlandDepartures(session.apiKey, station, lineFilter);
          if (result.unauthorized) {
            userSessions.delete(bearer);
            res.status(401).json({
              error: 'Transitland rejected your API key. Please reconnect in Account & Setup.',
              sessionExpired: true,
            });
            return;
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
          res.json(payload);
          return;
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Unable to reach Transitland API';
          const fallbackDepartures = generateDemoDepartures(station, lineFilter);
          const payload: DeparturesResponse = {
            station,
            source: 'demo',
            provider: 'demo',
            updatedAt: new Date().toISOString(),
            nextRefreshSeconds: Math.round(TRANSITLAND_SCHEDULE_CACHE_TTL_MS / 1000),
            departures: fallbackDepartures,
            notice: `Transitland feed temporarily unavailable (${message}). Showing live-ticking demo departures.`,
          };
          res.json(payload);
          return;
        }
      }

      // NJ Transit native user session
      const cacheKey = `user:${session.environment}:${rawStation}:${lineFilter ?? 'ALL'}`;
      const cached = scheduleCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        res.json(cached.payload);
        return;
      }

      try {
        const result = await queryNjtScheduleWithToken(
          session.njtToken,
          session.environment,
          station,
          lineFilter,
        );
        if (result.unauthorized) {
          userSessions.delete(bearer);
          res.status(401).json({
            error: 'NJ Transit token expired. Please reconnect your NJ Transit account.',
            sessionExpired: true,
          });
          return;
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
        res.json(payload);
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to reach NJ Transit API';
        const fallbackDepartures = generateDemoDepartures(station, lineFilter);
        const payload: DeparturesResponse = {
          station,
          source: 'demo',
          provider: 'demo',
          updatedAt: new Date().toISOString(),
          nextRefreshSeconds: Math.round(NJT_SCHEDULE_CACHE_TTL_MS / 1000),
          departures: fallbackDepartures,
          notice: `Live NJ Transit feed temporarily unreachable (${message}). Showing live-ticking demo departures.`,
        };
        res.json(payload);
        return;
      }
    }

    // 2. Optional server-wide env credentials fallback
    const cfg = getServerEnvConfig();
    if (cfg.configured && cfg.provider === 'njtransit') {
      const cacheKey = `env:njt:${cfg.njtEnvironment}:${rawStation}:${lineFilter ?? 'ALL'}`;
      const cached = scheduleCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        res.json(cached.payload);
        return;
      }

      try {
        let token = await getServerEnvNjtToken(false);
        let result = await queryNjtScheduleWithToken(token, cfg.njtEnvironment, station, lineFilter);
        if (result.unauthorized) {
          token = await getServerEnvNjtToken(true);
          result = await queryNjtScheduleWithToken(token, cfg.njtEnvironment, station, lineFilter);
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
        res.json(payload);
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to reach NJ Transit API';
        const fallbackDepartures = generateDemoDepartures(station, lineFilter);
        const payload: DeparturesResponse = {
          station,
          source: 'demo',
          provider: 'demo',
          updatedAt: new Date().toISOString(),
          nextRefreshSeconds: Math.round(NJT_SCHEDULE_CACHE_TTL_MS / 1000),
          departures: fallbackDepartures,
          notice: `Live NJ Transit feed unavailable (${message}). Showing live-ticking simulated departures.`,
        };
        res.json(payload);
        return;
      }
    }

    if (cfg.configured && cfg.provider === 'transitland') {
      const cacheKey = `env:tl:${rawStation}:${lineFilter ?? 'ALL'}`;
      const cached = scheduleCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        res.json(cached.payload);
        return;
      }

      try {
        const result = await queryTransitlandDepartures(cfg.transitlandApiKey, station, lineFilter);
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
        res.json(payload);
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to reach Transitland API';
        const fallbackDepartures = generateDemoDepartures(station, lineFilter);
        const payload: DeparturesResponse = {
          station,
          source: 'demo',
          provider: 'demo',
          updatedAt: new Date().toISOString(),
          nextRefreshSeconds: Math.round(TRANSITLAND_SCHEDULE_CACHE_TTL_MS / 1000),
          departures: fallbackDepartures,
          notice: `Transitland feed unavailable (${message}). Showing live-ticking simulated departures.`,
        };
        res.json(payload);
        return;
      }
    }

    // 3. Instant Demo Mode
    const demoDepartures = generateDemoDepartures(station, lineFilter);
    const payload: DeparturesResponse = {
      station,
      source: 'demo',
      provider: 'demo',
      updatedAt: new Date().toISOString(),
      nextRefreshSeconds: Math.round(NJT_SCHEDULE_CACHE_TTL_MS / 1000),
      departures: demoDepartures,
    };
    res.json(payload);
  });

  // Even G2 Dashboard Widget endpoint (Card 352x288 & Expanded 576x288)
  // Defaults to nearest station (via lat/lng or synced station code) with next train per rail line.
  app.get('/api/njtransit/widget', async (req, res) => {
    const rawMode =
      typeof req.query.mode === 'string' ? req.query.mode.trim().toLowerCase() : 'nearest';
    const mode: WidgetStationMode = rawMode === 'pinned' ? 'pinned' : 'nearest';
    const rawStation =
      typeof req.query.station === 'string' ? req.query.station.trim().toUpperCase() : '';
    const rawLat = typeof req.query.lat === 'string' ? req.query.lat.trim() : '';
    const rawLng = typeof req.query.lng === 'string' ? req.query.lng.trim() : '';

    let station = STATION_BY_CODE.get('NY')!;
    let distanceMiles: number | null = null;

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
          station = match.station;
          distanceMiles = match.distanceMiles;
        }
      }
    } else if (rawStation && VALID_STATION_CODES.has(rawStation)) {
      station = STATION_BY_CODE.get(rawStation)!;
    }

    if (distanceMiles === null && rawStation && VALID_STATION_CODES.has(rawStation)) {
      station = STATION_BY_CODE.get(rawStation)!;
    }

    const bearer = extractBearerToken(req.headers.authorization);
    let departures: TrainDeparture[] | null = null;
    let source: 'live' | 'demo' = 'demo';
    let provider: DataProviderId | 'demo' = 'demo';
    let sessionExpired = false;

    if (bearer) {
      const session = userSessions.get(bearer);
      if (!session || Date.now() >= session.expiresAt) {
        userSessions.delete(bearer);
        sessionExpired = true;
      } else if (session.provider === 'transitland') {
        try {
          const result = await queryTransitlandDepartures(session.apiKey, station);
          if (result.unauthorized) {
            userSessions.delete(bearer);
            sessionExpired = true;
          } else {
            departures = result.departures;
            source = 'live';
            provider = 'transitland';
          }
        } catch {
          // Fall through
        }
      } else {
        try {
          const result = await queryNjtScheduleWithToken(
            session.njtToken,
            session.environment,
            station,
          );
          if (result.unauthorized) {
            userSessions.delete(bearer);
            sessionExpired = true;
          } else {
            departures = result.departures;
            source = 'live';
            provider = 'njtransit';
          }
        } catch {
          // Fall through
        }
      }
    }

    if (departures === null) {
      const cfg = getServerEnvConfig();
      if (cfg.configured && cfg.provider === 'njtransit') {
        try {
          let token = await getServerEnvNjtToken(false);
          let result = await queryNjtScheduleWithToken(token, cfg.njtEnvironment, station);
          if (result.unauthorized) {
            token = await getServerEnvNjtToken(true);
            result = await queryNjtScheduleWithToken(token, cfg.njtEnvironment, station);
          }
          if (!result.unauthorized) {
            departures = result.departures;
            source = 'live';
            provider = 'njtransit';
            sessionExpired = false;
          }
        } catch {
          // Fall through
        }
      } else if (cfg.configured && cfg.provider === 'transitland') {
        try {
          const result = await queryTransitlandDepartures(cfg.transitlandApiKey, station);
          if (!result.unauthorized) {
            departures = result.departures;
            source = 'live';
            provider = 'transitland';
            sessionExpired = false;
          }
        } catch {
          // Fall through
        }
      }
    }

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
      mode,
      distanceMiles,
      sessionExpired,
    });
    res.json(widgetPayload);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Production build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NJT Sight server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start NJT Sight server:', error);
  process.exit(1);
});
