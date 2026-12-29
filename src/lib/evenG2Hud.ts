import type { NjtStation, RailLineId, TrainDeparture } from '../types/transit.ts';

export const G2_DISPLAY_WIDTH = 576;
export const G2_DISPLAY_HEIGHT = 288;

export interface TextContainerProperty {
  containerID: number;
  containerName: string;
  xPosition: number;
  yPosition: number;
  width: number;
  height: number;
  text: string;
}

export interface EvenG2HudRow {
  trainId: string;
  destination: string;
  trackLabel: string;
  countdownLabel: string;
  statusLabel: string;
  lineCode: string;
  severity: 'normal' | 'boarding' | 'delayed' | 'cancelled';
  formattedLine: string;
}

export interface EvenG2HudFrame {
  stationCode: string;
  stationTitle: string;
  lineLabel: string;
  clockLabel: string;
  sourceLabel: string;
  footerLabel: string;
  rows: EvenG2HudRow[];
  containers: TextContainerProperty[];
  payloadBytes: number;
}

function padRight(str: string, width: number): string {
  const clean = str.slice(0, width);
  return clean.padEnd(width, ' ');
}

function padLeft(str: string, width: number): string {
  const clean = str.slice(0, width);
  return clean.padStart(width, ' ');
}

function formatHudStatus(dep: TrainDeparture): { label: string; severity: EvenG2HudRow['severity'] } {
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

function formatCountdown(dep: TrainDeparture): string {
  if (dep.status === 'CANCELLED') return '--';
  if (dep.minutesAway <= 0) return 'NOW';
  if (dep.minutesAway < 60) return `${dep.minutesAway}m`;
  const hrs = Math.floor(dep.minutesAway / 60);
  const mins = dep.minutesAway % 60;
  return `${hrs}h${mins > 0 ? mins : ''}`;
}

export function buildEvenG2HudFrame(params: {
  station: NjtStation;
  departures: TrainDeparture[];
  lineFilter: RailLineId | null;
  source: 'live' | 'demo';
  provider?: 'njtransit' | 'transitland' | 'demo';
  favoriteIndex: number;
  favoriteTotal: number;
  gestureBanner?: string | null;
  now?: Date;
}): EvenG2HudFrame {
  const {
    station,
    departures,
    lineFilter,
    source,
    provider = source === 'live' ? 'njtransit' : 'demo',
    favoriteIndex,
    favoriteTotal,
    gestureBanner,
    now = new Date(),
  } = params;

  const clockLabel = now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'America/New_York',
  });

  const lineLabel = lineFilter ? lineFilter : 'ALL LINES';
  const stationTitle = `${station.hudName} [${station.code}]`;
  const sourceLabel =
    source === 'demo'
      ? 'DEMO FEED'
      : provider === 'transitland'
        ? 'TRANSITLAND'
        : 'NJT LIVE';

  const headerLeft = `${stationTitle} · ${lineLabel}`;
  const headerText = `${padRight(headerLeft, 29)} ${padLeft(clockLabel, 8)}`;

  const topThree = departures.slice(0, 3);
  const rows: EvenG2HudRow[] = topThree.map((dep) => {
    const dest = padRight(dep.hudDestination, 13);
    const trackLabel = dep.track === 'TBD' ? 'TRK --' : `TRK ${padLeft(dep.track, 2)}`;
    const countdownLabel = padLeft(formatCountdown(dep), 4);
    const { label: statusLabel, severity } = formatHudStatus(dep);

    const formattedLine = `${dest} ${trackLabel}  ${countdownLabel}  ${padRight(statusLabel, 9)}`;
    return {
      trainId: dep.trainId,
      destination: dep.hudDestination,
      trackLabel,
      countdownLabel: countdownLabel.trim(),
      statusLabel,
      lineCode: dep.lineCode,
      severity,
      formattedLine,
    };
  });

  const trainsText =
    rows.length > 0
      ? rows.map((r) => r.formattedLine).join('\n')
      : 'NO UPCOMING TRAINS FOR THIS FILTER\nDOUBLE TAP TO SHOW ALL LINES';

  const favIndicator =
    favoriteIndex >= 0
      ? `FAV ${favoriteIndex + 1}/${favoriteTotal}`
      : 'STATION VIEW';

  const footerLabel = gestureBanner
    ? gestureBanner.toUpperCase()
    : `${favIndicator} · SWIPE: SWITCH · TAP: SYNC`;

  const containers: TextContainerProperty[] = [
    {
      containerID: 1,
      containerName: 'njt-header',
      xPosition: 0,
      yPosition: 0,
      width: G2_DISPLAY_WIDTH,
      height: 48,
      text: headerText,
    },
    {
      containerID: 2,
      containerName: 'njt-departures',
      xPosition: 0,
      yPosition: 56,
      width: G2_DISPLAY_WIDTH,
      height: 180,
      text: trainsText,
    },
    {
      containerID: 3,
      containerName: 'njt-footer',
      xPosition: 0,
      yPosition: 244,
      width: G2_DISPLAY_WIDTH,
      height: 44,
      text: footerLabel,
    },
  ];

  const payloadBytes = new TextEncoder().encode(JSON.stringify({ textContainers: containers })).length;

  return {
    stationCode: station.code,
    stationTitle,
    lineLabel,
    clockLabel,
    sourceLabel,
    footerLabel,
    rows,
    containers,
    payloadBytes,
  };
}

export function generateEvenHubStarterCode(stationCode: string, appUrl: string): string {
  return `import {
  waitForEvenAppBridge,
  TextContainerProperty,
} from '@evenrealities/even_hub_sdk';

const API_BASE = '${appUrl}';
let activeStation = '${stationCode}';
let initialized = false;

async function pushDeparturesToGlasses(bridge: Awaited<ReturnType<typeof waitForEvenAppBridge>>) {
  const res = await fetch(\`\${API_BASE}/api/njtransit/departures?station=\${activeStation}\`);
  const data = await res.json();
  const top3 = data.departures.slice(0, 3);

  const lines = top3.map((t: { hudDestination: string; track: string; minutesAway: number; status: string }) => {
    const dest = t.hudDestination.padEnd(13, ' ').slice(0, 13);
    const trk = t.track === 'TBD' ? 'TRK --' : \`TRK \${t.track.padStart(2, ' ')}\`;
    const eta = t.minutesAway <= 0 ? ' NOW' : \`\${t.minutesAway}m\`.padStart(4, ' ');
    return \`\${dest} \${trk}  \${eta}  \${t.status}\`;
  });

  const textContainers = [
    new TextContainerProperty({
      containerID: 1,
      containerName: 'njt-header',
      xPosition: 0,
      yPosition: 0,
      width: 576,
      height: 48,
      text: \`\${data.station.hudName} [\${data.station.code}]\`,
    }),
    new TextContainerProperty({
      containerID: 2,
      containerName: 'njt-departures',
      xPosition: 0,
      yPosition: 56,
      width: 576,
      height: 180,
      text: lines.join('\\n'),
    }),
  ];

  if (!initialized) {
    await bridge.createStartUpPageContainer({ textContainers });
    initialized = true;
  } else {
    // Flicker-free differential text update on Even G2
    await bridge.textContainerUpgrade({ textContainers });
  }
}

async function main() {
  const bridge = await waitForEvenAppBridge();
  await pushDeparturesToGlasses(bridge);
  setInterval(() => pushDeparturesToGlasses(bridge), 30_000);
}

main();`;
}
