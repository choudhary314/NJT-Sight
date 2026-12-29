import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  NJT_LINES,
  STATION_BY_CODE,
  VALID_LINE_IDS,
  VALID_STATION_CODES,
} from './src/data/njtStations.ts';
import { generateDemoDepartures } from './src/server/njtDemoEngine.ts';
import type {
  BackendStatusResponse,
  DeparturesResponse,
  DepartureStatus,
  NjtEnvironment,
  RailLineId,
  TrainDeparture,
} from './src/types/transit.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SCHEDULE_CACHE_TTL_MS = 25_000;
const TOKEN_CACHE_TTL_MS = 23 * 60 * 60 * 1000; // NJT tokens last 24h; expire at 23h
const MAX_SCHEDULE_CACHE_ENTRIES = 200;
const MAX_USER_SESSIONS = 500;
const CONNECT_RATE_WINDOW_MS = 5 * 60 * 1000;
const CONNECT_RATE_MAX_ATTEMPTS = 12;

// Strictly allowlisted upstream NJ Transit RailData hosts
const NJT_PROD_BASE = 'https://raildata.njt.gov/api/TrainData';
const NJT_TEST_BASE = 'https://testraildata.njtransit.com/api/TrainData';

interface CachedToken {
  value: string;
  expiresAt: number;
}

interface UserNjtSession {
  njtToken: string;
  username: string;
  environment: NjtEnvironment;
  expiresAt: number;
}

interface CachedSchedule {
  payload: DeparturesResponse;
  expiresAt: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

let serverEnvToken: CachedToken | null = null;
const userSessions = new Map<string, UserNjtSession>();
const scheduleCache = new Map<string, CachedSchedule>();
const connectRateLimits = new Map<string, RateBucket>();

function getBaseUrl(environment: NjtEnvironment): string {
  return environment === 'test' ? NJT_TEST_BASE : NJT_PROD_BASE;
}

function getServerEnvNjtConfig() {
  const username = (process.env.NJT_USERNAME ?? '').trim();
  const password = (process.env.NJT_PASSWORD ?? '').trim();
  const environment: NjtEnvironment =
    (process.env.NJT_API_ENV ?? 'production').trim().toLowerCase() === 'test'
      ? 'test'
      : 'production';
  const configured = Boolean(username && password);
  return { username, password, environment, configured };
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

async function requestNjtToken(
  username: string,
  password: string,
  environment: NjtEnvironment,
): Promise<string> {
  const baseUrl = getBaseUrl(environment);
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

async function getServerEnvToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && serverEnvToken && Date.now() < serverEnvToken.expiresAt) {
    return serverEnvToken.value;
  }
  const { username, password, environment } = getServerEnvNjtConfig();
  const tokenValue = await requestNjtToken(username, password, environment);
  serverEnvToken = {
    value: tokenValue,
    expiresAt: Date.now() + TOKEN_CACHE_TTL_MS,
  };
  return tokenValue;
}

function mapNjtLineNameToId(rawLine: string, fallbackLines: RailLineId[]): RailLineId {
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

function toHudShortDestination(dest: string): string {
  const cleaned = dest
    .replace(/\s+STATION$/i, '')
    .replace(/\s+TERMINAL$/i, '')
    .replace(/NEW YORK PENN/i, 'NY PENN')
    .replace(/PHILADELPHIA 30TH.*/i, 'PHILA 30TH')
    .replace(/MONTCLAIR STATE.*/i, 'MONTCLAIR ST')
    .trim()
    .toUpperCase();
  return cleaned.length > 13 ? cleaned.slice(0, 13).trim() : cleaned;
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
  stationCode: string,
  lineFilter?: RailLineId,
): Promise<{ unauthorized: boolean; departures: TrainDeparture[] }> {
  const station = STATION_BY_CODE.get(stationCode);
  if (!station) {
    throw new Error('Unknown station code');
  }

  const baseUrl = getBaseUrl(environment);
  const body = new FormData();
  body.append('token', token);
  body.append('station', stationCode);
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
      const dest = (item.DESTINATION ?? '').trim();
      const trainId = (item.TRAIN_ID ?? '').trim();
      if (!dest || !trainId) return null;

      const parsedTime = item.SCHED_DEP_DATE ? Date.parse(item.SCHED_DEP_DATE) : NaN;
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

      const lineId = mapNjtLineNameToId(
        `${item.LINE ?? ''} ${item.LINEABBREVIATION ?? ''}`,
        station.lines,
      );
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

function setScheduleCacheEntry(cacheKey: string, payload: DeparturesResponse) {
  if (scheduleCache.size >= MAX_SCHEDULE_CACHE_ENTRIES) {
    const firstKey = scheduleCache.keys().next().value;
    if (firstKey) scheduleCache.delete(firstKey);
  }
  scheduleCache.set(cacheKey, {
    payload,
    expiresAt: Date.now() + SCHEDULE_CACHE_TTL_MS,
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
    const cfg = getServerEnvNjtConfig();
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto = typeof forwardedProto === 'string' ? forwardedProto.split(',')[0] : req.protocol;
    const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
    const detectedUrl =
      process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL
        : `${proto}://${host}`;

    const payload: BackendStatusResponse = {
      configured: cfg.configured,
      mode: cfg.configured ? 'live' : 'demo',
      environment: cfg.environment,
      cacheSeconds: Math.round(SCHEDULE_CACHE_TTL_MS / 1000),
      appUrl: detectedUrl,
    };
    res.json(payload);
  });

  // Phone / Even Hub user sign-in: exchanges NJ Transit credentials once for a 23h server-held token.
  // Password is never persisted to disk, memory, or client storage.
  app.post('/api/njtransit/connect', async (req, res) => {
    const ipKey = req.ip || 'unknown';
    if (!checkConnectRateLimit(ipKey)) {
      res.status(429).json({
        error: 'Too many sign-in attempts. Please wait a few minutes before trying again.',
      });
      return;
    }

    const body = req.body as {
      username?: unknown;
      password?: unknown;
      environment?: unknown;
    };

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
        njtToken,
        username,
        environment,
        expiresAt,
      });

      res.json({
        sessionToken,
        username,
        environment,
        expiresAt: new Date(expiresAt).toISOString(),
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
          error: 'Your NJ Transit session expired. Please sign in again on your phone.',
          sessionExpired: true,
        });
        return;
      }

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
          rawStation,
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
          updatedAt: new Date().toISOString(),
          nextRefreshSeconds: Math.round(SCHEDULE_CACHE_TTL_MS / 1000),
          departures: result.departures,
        };
        setScheduleCacheEntry(cacheKey, payload);
        res.json(payload);
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to reach NJ Transit API';
        const fallbackDepartures = generateDemoDepartures(station, lineFilter);
        const payload: DeparturesResponse = {
          station,
          source: 'demo',
          updatedAt: new Date().toISOString(),
          nextRefreshSeconds: Math.round(SCHEDULE_CACHE_TTL_MS / 1000),
          departures: fallbackDepartures,
          notice: `Live NJ Transit feed temporarily unreachable (${message}). Showing live-ticking demo departures.`,
        };
        res.json(payload);
        return;
      }
    }

    // 2. Optional server-wide env credentials fallback (if self-hosted)
    const cfg = getServerEnvNjtConfig();
    if (cfg.configured) {
      const cacheKey = `env:${cfg.environment}:${rawStation}:${lineFilter ?? 'ALL'}`;
      const cached = scheduleCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        res.json(cached.payload);
        return;
      }

      try {
        let token = await getServerEnvToken(false);
        let result = await queryNjtScheduleWithToken(token, cfg.environment, rawStation, lineFilter);
        if (result.unauthorized) {
          token = await getServerEnvToken(true);
          result = await queryNjtScheduleWithToken(token, cfg.environment, rawStation, lineFilter);
        }
        if (result.unauthorized) {
          throw new Error('NJ Transit authentication rejected');
        }

        const payload: DeparturesResponse = {
          station,
          source: 'live',
          updatedAt: new Date().toISOString(),
          nextRefreshSeconds: Math.round(SCHEDULE_CACHE_TTL_MS / 1000),
          departures: result.departures,
        };
        setScheduleCacheEntry(cacheKey, payload);
        res.json(payload);
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to reach NJ Transit API';
        const fallbackDepartures = generateDemoDepartures(station, lineFilter);
        const payload: DeparturesResponse = {
          station,
          source: 'demo',
          updatedAt: new Date().toISOString(),
          nextRefreshSeconds: Math.round(SCHEDULE_CACHE_TTL_MS / 1000),
          departures: fallbackDepartures,
          notice: `Live NJ Transit feed unavailable (${message}). Showing live-ticking simulated departures.`,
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
      updatedAt: new Date().toISOString(),
      nextRefreshSeconds: Math.round(SCHEDULE_CACHE_TTL_MS / 1000),
      departures: demoDepartures,
    };
    res.json(payload);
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
