import { formatDistanceMiles } from '../data/njtStationCoords.ts';
import { NJT_LINES } from '../data/njtStations.ts';
import type {
  DataProviderId,
  NjtStation,
  RailLineId,
  TrainDeparture,
} from '../types/transit.ts';

export const WIDGET_CARD_WIDTH = 352;
export const WIDGET_CARD_HEIGHT = 288;
export const WIDGET_EXPANDED_WIDTH = 576;
export const WIDGET_EXPANDED_HEIGHT = 288;
export const WIDGET_MAX_ROWS = 5;

export const WIDGET_DEFAULT_ENDPOINT =
  'https://njt-sight-proxy.vatave.workers.dev/api/njtransit/widget';

export const WIDGET_STORAGE_KEYS = {
  mode: 'njtsight_widget_mode',
  station: 'njtsight_widget_station',
  lat: 'njtsight_widget_lat',
  lng: 'njtsight_widget_lng',
  auth: 'njtsight_widget_auth',
} as const;

export type WidgetStationMode = 'nearest' | 'pinned';

export interface WidgetTextContainer {
  containerID: number;
  containerName: string;
  xPosition: number;
  yPosition: number;
  width: number;
  height: number;
  borderWidth: number;
  borderColor: number;
  borderRadius: number;
  paddingLength: number;
  textColor: number;
  content: string;
}

export interface WidgetLayoutView {
  containerTotalNum: number;
  textObject: WidgetTextContainer[];
}

export interface EvenG2WidgetLayout {
  card: WidgetLayoutView;
  expanded: WidgetLayoutView;
}

/**
 * Mirrors public/widget/layout.json 1:1 so the companion preview and
 * hardware Even G2 Dashboard render identical container geometry.
 *
 * - Card view: 352 x 288 px (5 containers, <= 8 limit)
 * - Expanded view: 576 x 288 px (8 containers, <= 8 limit)
 * - Initial content stays <= 32 UTF-8 bytes per container.
 */
export const EVEN_G2_WIDGET_LAYOUT: EvenG2WidgetLayout = {
  card: {
    containerTotalNum: 5,
    textObject: [
      {
        containerID: 1,
        containerName: 'card_hdr',
        xPosition: 0,
        yPosition: 0,
        width: 352,
        height: 44,
        borderWidth: 1,
        borderColor: 11,
        borderRadius: 4,
        paddingLength: 6,
        textColor: 4,
        content: 'NJT SIGHT',
      },
      {
        containerID: 2,
        containerName: 'card_line',
        xPosition: 0,
        yPosition: 48,
        width: 78,
        height: 196,
        borderWidth: 1,
        borderColor: 10,
        borderRadius: 4,
        paddingLength: 6,
        textColor: 4,
        content: 'LINE',
      },
      {
        containerID: 3,
        containerName: 'card_dest',
        xPosition: 82,
        yPosition: 48,
        width: 192,
        height: 196,
        borderWidth: 1,
        borderColor: 12,
        borderRadius: 4,
        paddingLength: 6,
        textColor: 4,
        content: 'NEXT TRAIN',
      },
      {
        containerID: 4,
        containerName: 'card_eta',
        xPosition: 278,
        yPosition: 48,
        width: 74,
        height: 196,
        borderWidth: 1,
        borderColor: 12,
        borderRadius: 4,
        paddingLength: 6,
        textColor: 4,
        content: 'IN',
      },
      {
        containerID: 5,
        containerName: 'card_ftr',
        xPosition: 0,
        yPosition: 248,
        width: 352,
        height: 40,
        borderWidth: 1,
        borderColor: 6,
        borderRadius: 4,
        paddingLength: 5,
        textColor: 2,
        content: 'NEAREST STATION',
      },
    ],
  },
  expanded: {
    containerTotalNum: 8,
    textObject: [
      {
        containerID: 1,
        containerName: 'exp_hdr',
        xPosition: 0,
        yPosition: 0,
        width: 424,
        height: 44,
        borderWidth: 1,
        borderColor: 11,
        borderRadius: 4,
        paddingLength: 6,
        textColor: 4,
        content: 'NJT SIGHT',
      },
      {
        containerID: 2,
        containerName: 'exp_clock',
        xPosition: 428,
        yPosition: 0,
        width: 148,
        height: 44,
        borderWidth: 1,
        borderColor: 8,
        borderRadius: 4,
        paddingLength: 6,
        textColor: 4,
        content: '--:--',
      },
      {
        containerID: 3,
        containerName: 'exp_line',
        xPosition: 0,
        yPosition: 48,
        width: 76,
        height: 196,
        borderWidth: 1,
        borderColor: 10,
        borderRadius: 4,
        paddingLength: 6,
        textColor: 4,
        content: 'LINE',
      },
      {
        containerID: 4,
        containerName: 'exp_dest',
        xPosition: 80,
        yPosition: 48,
        width: 192,
        height: 196,
        borderWidth: 1,
        borderColor: 12,
        borderRadius: 4,
        paddingLength: 6,
        textColor: 4,
        content: 'DESTINATION',
      },
      {
        containerID: 5,
        containerName: 'exp_trk',
        xPosition: 276,
        yPosition: 48,
        width: 72,
        height: 196,
        borderWidth: 1,
        borderColor: 9,
        borderRadius: 4,
        paddingLength: 6,
        textColor: 4,
        content: 'TRK',
      },
      {
        containerID: 6,
        containerName: 'exp_eta',
        xPosition: 352,
        yPosition: 48,
        width: 76,
        height: 196,
        borderWidth: 1,
        borderColor: 12,
        borderRadius: 4,
        paddingLength: 6,
        textColor: 4,
        content: 'IN',
      },
      {
        containerID: 7,
        containerName: 'exp_status',
        xPosition: 432,
        yPosition: 48,
        width: 144,
        height: 196,
        borderWidth: 1,
        borderColor: 7,
        borderRadius: 4,
        paddingLength: 6,
        textColor: 3,
        content: 'STATUS',
      },
      {
        containerID: 8,
        containerName: 'exp_ftr',
        xPosition: 0,
        yPosition: 248,
        width: 576,
        height: 40,
        borderWidth: 1,
        borderColor: 6,
        borderRadius: 4,
        paddingLength: 5,
        textColor: 2,
        content: 'NEAREST STATION',
      },
    ],
  },
};

export interface WidgetLineDeparture {
  lineId: RailLineId;
  lineCode: string;
  lineName: string;
  trainId: string;
  destination: string;
  track: string;
  countdown: string;
  status: string;
  scheduledTime: string;
  minutesAway: number;
  severity: 'normal' | 'boarding' | 'delayed' | 'cancelled';
  hasTrain: boolean;
}

export interface EvenG2WidgetPayload {
  // Flat fields directly referenced by widget/manifest.json responseMap ($.<field>)
  card_hdr: string;
  card_line: string;
  card_dest: string;
  card_eta: string;
  card_ftr: string;
  exp_hdr: string;
  exp_clock: string;
  exp_line: string;
  exp_dest: string;
  exp_trk: string;
  exp_eta: string;
  exp_status: string;
  exp_ftr: string;
  // Structured metadata for companion preview and diagnostics
  meta: {
    stationCode: string;
    stationName: string;
    hudName: string;
    mode: WidgetStationMode;
    distanceMiles: number | null;
    source: 'live' | 'demo';
    provider: DataProviderId | 'demo';
    updatedAt: string;
    lineCount: number;
    sessionExpired?: boolean;
  };
  rows: WidgetLineDeparture[];
}

function formatWidgetStatus(dep: TrainDeparture): {
  label: string;
  severity: WidgetLineDeparture['severity'];
} {
  if (dep.status === 'CANCELLED') {
    return { label: 'CANCELLED', severity: 'cancelled' };
  }
  if (dep.status === 'ALL ABOARD') {
    return { label: 'ALL ABRD', severity: 'boarding' };
  }
  if (dep.status === 'BOARDING') {
    return { label: 'BOARDING', severity: 'boarding' };
  }
  if (dep.status === 'DELAYED') {
    return {
      label: dep.delayMinutes ? `+${dep.delayMinutes}M LATE` : 'DELAYED',
      severity: 'delayed',
    };
  }
  if (dep.status === 'STANDBY') {
    return { label: 'STANDBY', severity: 'delayed' };
  }
  return { label: 'ON TIME', severity: 'normal' };
}

function formatWidgetCountdown(dep: TrainDeparture): string {
  if (dep.status === 'CANCELLED') return '--';
  if (dep.minutesAway <= 0) return 'NOW';
  if (dep.minutesAway < 60) return `${dep.minutesAway}m`;
  const hrs = Math.floor(dep.minutesAway / 60);
  const mins = dep.minutesAway % 60;
  return `${hrs}h${mins > 0 ? mins : ''}`;
}

function toWidgetRow(dep: TrainDeparture): WidgetLineDeparture {
  const lineMeta = NJT_LINES[dep.lineId];
  const { label: status, severity } = formatWidgetStatus(dep);
  return {
    lineId: dep.lineId,
    lineCode: (lineMeta?.hudCode ?? dep.lineCode).slice(0, 5),
    lineName: lineMeta?.shortName ?? dep.lineName,
    trainId: dep.trainId,
    destination: dep.hudDestination.slice(0, 12),
    track: dep.track === 'TBD' ? '--' : dep.track.slice(0, 4),
    countdown: formatWidgetCountdown(dep),
    status,
    scheduledTime: dep.scheduledTime,
    minutesAway: dep.minutesAway,
    severity,
    hasTrain: true,
  };
}

function emptyLineRow(lineId: RailLineId): WidgetLineDeparture {
  const lineMeta = NJT_LINES[lineId];
  return {
    lineId,
    lineCode: lineMeta.hudCode.slice(0, 5),
    lineName: lineMeta.shortName,
    trainId: '',
    destination: 'NO TRAINS',
    track: '--',
    countdown: '--',
    status: 'NONE',
    scheduledTime: '--:--',
    minutesAway: Number.POSITIVE_INFINITY,
    severity: 'normal',
    hasTrain: false,
  };
}

/**
 * Selects the next train for each rail line served by the station.
 *
 * - Multi-line stations: strictly one next train per rail line, sorted by
 *   soonest departure first (preferring non-cancelled trains). Lines without
 *   an active train are appended as placeholders if slots remain.
 * - Single-line stations: shows the next train on that line first, plus the
 *   next train in each opposite/distinct direction so riders see both ways.
 */
export function selectNextTrainPerLine(
  station: NjtStation,
  departures: TrainDeparture[],
  maxRows = WIDGET_MAX_ROWS,
): WidgetLineDeparture[] {
  const sorted = [...departures].sort(
    (a, b) => a.minutesAway - b.minutesAway || a.trainId.localeCompare(b.trainId),
  );

  const discoveredLines = new Set<RailLineId>(station.lines);
  for (const dep of sorted) {
    discoveredLines.add(dep.lineId);
  }
  const allLines = Array.from(discoveredLines);

  if (allLines.length <= 1) {
    const lineId = allLines[0] ?? 'NEC';
    const lineDeps = sorted.filter((d) => d.lineId === lineId);
    if (lineDeps.length === 0) {
      return [emptyLineRow(lineId)];
    }

    const picked: TrainDeparture[] = [];
    const seenDestinations = new Set<string>();
    const nonCancelled = lineDeps.filter((d) => d.status !== 'CANCELLED');
    const pool = nonCancelled.length > 0 ? nonCancelled : lineDeps;

    // First pass: earliest train per distinct destination (e.g., inbound + outbound)
    for (const dep of pool) {
      const destKey = dep.hudDestination.toUpperCase();
      if (!seenDestinations.has(destKey)) {
        seenDestinations.add(destKey);
        picked.push(dep);
        if (picked.length >= Math.min(3, maxRows)) break;
      }
    }

    // Second pass: if only one direction is currently running, show up to 2 upcoming trains
    if (picked.length < 2) {
      for (const dep of pool) {
        if (!picked.includes(dep)) {
          picked.push(dep);
          if (picked.length >= 2) break;
        }
      }
    }

    return picked.slice(0, maxRows).map(toWidgetRow);
  }

  const activeRows: WidgetLineDeparture[] = [];
  const emptyRows: WidgetLineDeparture[] = [];

  for (const lineId of allLines) {
    const lineDeps = sorted.filter((d) => d.lineId === lineId);
    if (lineDeps.length === 0) {
      emptyRows.push(emptyLineRow(lineId));
      continue;
    }
    const nextTrain = lineDeps.find((d) => d.status !== 'CANCELLED') ?? lineDeps[0];
    activeRows.push(toWidgetRow(nextTrain));
  }

  activeRows.sort((a, b) => a.minutesAway - b.minutesAway);
  return [...activeRows, ...emptyRows].slice(0, maxRows);
}

function formatCompactDistance(distanceMiles: number): string {
  return formatDistanceMiles(distanceMiles).replace(/\s+/g, '').toUpperCase();
}

export function buildEvenG2WidgetPayload(params: {
  station: NjtStation;
  departures: TrainDeparture[];
  source: 'live' | 'demo';
  provider?: DataProviderId | 'demo';
  mode?: WidgetStationMode;
  distanceMiles?: number | null;
  sessionExpired?: boolean;
  now?: Date;
}): EvenG2WidgetPayload {
  const {
    station,
    departures,
    source,
    provider = source === 'live' ? 'njtransit' : 'demo',
    mode = 'nearest',
    distanceMiles = null,
    sessionExpired = false,
    now = new Date(),
  } = params;

  const rows = selectNextTrainPerLine(station, departures, WIDGET_MAX_ROWS);
  const clockLabel = now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'America/New_York',
  });

  const sourceTag =
    source === 'demo'
      ? 'DEMO'
      : provider === 'transitland'
        ? 'LIVE'
        : 'NJT';

  const hasDistance =
    mode === 'nearest' && typeof distanceMiles === 'number' && Number.isFinite(distanceMiles);
  const compactDist = hasDistance ? formatCompactDistance(distanceMiles) : null;

  // Card header (352px wide -> ~23 chars max, preserving code + distance/mode suffix)
  const cardSuffix = hasDistance
    ? `· ${compactDist}`
    : mode === 'nearest'
      ? '· NEAR'
      : '· PIN';
  const cardStationBase = `${station.hudName} [${station.code}]`;
  const cardHdrFull = `${cardStationBase} ${cardSuffix}`;
  const maxCardNameLen = Math.max(6, 23 - station.code.length - cardSuffix.length - 4);
  const card_hdr =
    cardHdrFull.length <= 23
      ? cardHdrFull
      : `${station.hudName.slice(0, maxCardNameLen).trim()} [${station.code}] ${cardSuffix}`;

  // Expanded header (424px wide -> ~29 chars max, preserving code + mode/distance suffix)
  const expModeTag = hasDistance
    ? `NEAR ${compactDist}`
    : mode === 'nearest'
      ? 'NEAREST'
      : 'PINNED';
  const expHdrFull = `${cardStationBase} | ${expModeTag}`;
  const maxExpNameLen = Math.max(8, 29 - station.code.length - expModeTag.length - 6);
  const exp_hdr =
    expHdrFull.length <= 29
      ? expHdrFull
      : `${station.hudName.slice(0, maxExpNameLen).trim()} [${station.code}] | ${expModeTag}`;

  const card_line = ['LINE', ...rows.map((r) => r.lineCode)].join('\n');
  const card_dest = ['NEXT TRAIN', ...rows.map((r) => r.destination.slice(0, 11))].join('\n');
  const card_eta = ['IN', ...rows.map((r) => r.countdown)].join('\n');

  const exp_line = ['LINE', ...rows.map((r) => r.lineCode)].join('\n');
  const exp_dest = ['DESTINATION', ...rows.map((r) => r.destination.slice(0, 12))].join('\n');
  const exp_trk = ['TRK', ...rows.map((r) => r.track)].join('\n');
  const exp_eta = ['IN', ...rows.map((r) => r.countdown)].join('\n');
  const exp_status = ['STATUS', ...rows.map((r) => r.status)].join('\n');

  const totalStationLines = station.lines.length;
  const lineSummary =
    totalStationLines === 1
      ? `${NJT_LINES[station.lines[0]].hudCode} LINE`
      : `${totalStationLines} LINES`;

  const card_ftr = sessionExpired
    ? `RECONNECT APP | ${sourceTag}`
    : `${lineSummary} | ${clockLabel} | ${sourceTag}`;

  const expModeDetail = hasDistance
    ? `NEAREST (${formatDistanceMiles(distanceMiles).toUpperCase()})`
    : mode === 'nearest'
      ? 'NEAREST STATION'
      : 'PINNED STATION';

  const exp_ftr = sessionExpired
    ? `SESSION EXPIRED · OPEN NJT SIGHT | ${sourceTag}`
    : `${expModeDetail} | NEXT PER LINE | ${sourceTag}`;

  return {
    card_hdr,
    card_line,
    card_dest,
    card_eta,
    card_ftr,
    exp_hdr,
    exp_clock: clockLabel,
    exp_line,
    exp_dest,
    exp_trk,
    exp_eta,
    exp_status,
    exp_ftr,
    meta: {
      stationCode: station.code,
      stationName: station.name,
      hudName: station.hudName,
      mode,
      distanceMiles: hasDistance ? Number(distanceMiles.toFixed(2)) : null,
      source,
      provider,
      updatedAt: now.toISOString(),
      lineCount: totalStationLines,
      ...(sessionExpired ? { sessionExpired: true } : {}),
    },
    rows,
  };
}
