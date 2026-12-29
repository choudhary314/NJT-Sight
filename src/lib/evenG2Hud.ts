import type { NjtStation, RailLineId, TrainDeparture } from '../types/transit.ts';

export const G2_DISPLAY_WIDTH = 576;
export const G2_DISPLAY_HEIGHT = 288;
export const G2_LINE_HEIGHT_PX = 27;

/**
 * Matches @evenrealities/even_hub_sdk TextContainerProperty fields cleanly.
 * Exactly one container per page must set isEventCapture: 1.
 *
 * Firmware constraints (Even G2 LVGL):
 * - borderWidth: 0..5
 * - borderColor: 0..15 (4-bit monochrome green grayscale)
 * - borderRadius: 0..10
 * - textColor: 0..4
 * - max 8 text containers per page
 */
export interface HudTextContainer {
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
  content: string;
  textColor: number;
  isEventCapture: 0 | 1;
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
  containers: HudTextContainer[];
  payloadBytes: number;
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
  brightnessLevel?: 1 | 2 | 3 | 4;
  loading?: boolean;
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
    brightnessLevel = 4,
    loading = false,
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
      ? 'DEMO'
      : provider === 'transitland'
        ? 'LIVE'
        : 'NJT';

  // Keep header station text strictly 1 line inside 404px inner width (~26 chars max in G2 proportional font)
  const fullHeaderStation = `${stationTitle} | ${lineLabel}`;
  const compactHeaderStation = `${stationTitle} | ${lineFilter ?? 'ALL'}`;
  const headerStationContent =
    fullHeaderStation.length <= 26
      ? fullHeaderStation
      : compactHeaderStation.slice(0, 26);

  const topThree = departures.slice(0, 3);
  const rows: EvenG2HudRow[] = topThree.map((dep) => {
    const dest = dep.hudDestination.slice(0, 13);
    const trackShort = dep.track === 'TBD' ? '--' : dep.track.slice(0, 4);
    const trackLabel = dep.track === 'TBD' ? 'TRK --' : `TRK ${dep.track}`;
    const countdownLabel = formatCountdown(dep);
    const { label: statusLabel, severity } = formatHudStatus(dep);

    return {
      trainId: dep.trainId,
      destination: dest,
      trackLabel,
      countdownLabel,
      statusLabel,
      lineCode: dep.lineCode,
      severity,
      formattedLine: `${dest} | ${trackShort} | ${countdownLabel} | ${statusLabel}`,
    };
  });

  // Build aligned 4-column content: every column uses the exact same 5-line rhythm
  // (1 header + 1 ASCII rule + 3 data rows = 5 * 27px = 135px inside 166px inner height)
  let destLines: string[];
  let trackLines: string[];
  let etaLines: string[];
  let statusLines: string[];

  if (rows.length > 0) {
    destLines = ['DESTINATION', '--------------', ...rows.map((r) => r.destination)];
    trackLines = [
      'TRK',
      '----',
      ...topThree.map((dep) => (dep.track === 'TBD' ? '--' : dep.track.slice(0, 4))),
    ];
    etaLines = ['IN', '----', ...rows.map((r) => r.countdownLabel)];
    statusLines = ['STATUS', '---------', ...rows.map((r) => r.statusLabel)];
  } else if (loading) {
    destLines = ['DESTINATION', '--------------', 'LOADING...', station.hudName.slice(0, 13)];
    trackLines = ['TRK', '----', '--', ''];
    etaLines = ['IN', '----', '--', ''];
    statusLines = ['STATUS', '---------', 'SYNCING', ''];
  } else {
    destLines = ['DESTINATION', '--------------', 'NO TRAINS', 'DOUBLE TAP', 'ALL LINES'];
    trackLines = ['TRK', '----', '--', '', ''];
    etaLines = ['IN', '----', '--', '', ''];
    statusLines = ['STATUS', '---------', 'NONE', '', ''];
  }

  const favIndicator =
    favoriteIndex >= 0
      ? `FAV ${favoriteIndex + 1}/${favoriteTotal}`
      : 'STATION';

  const footerLabel = gestureBanner
    ? gestureBanner.toUpperCase().slice(0, 38)
    : `${favIndicator} | SWIPE: SWITCH | TAP: SYNC | ${sourceLabel}`;

  // Firmware text brightness strictly 0..4
  const primaryColor = Math.max(1, Math.min(4, Math.round(brightnessLevel)));
  const secondaryColor = Math.max(1, Math.min(4, primaryColor - 1));
  const footerColor = Math.max(1, Math.min(4, primaryColor - 2));

  // Scale hardware border brightness gently with brightnessLevel (strictly 0..15)
  const scaleBorder = (base: number) =>
    Math.max(2, Math.min(15, Math.round((base * primaryColor) / 4)));

  // 7 non-overlapping framed hardware containers across the 576x288 G2 canvas:
  // Row 1 (y: 0..46):   [1: njt-station 422px] [2: njt-clock 148px]
  // Row 2 (y: 52..236): [3: njt-dest 226px] [4: njt-track 88px] [5: njt-eta 92px] [6: njt-status 158px]
  // Row 3 (y: 242..288):[7: njt-footer 576px]
  const containers: HudTextContainer[] = [
    {
      containerID: 1,
      containerName: 'njt-station',
      xPosition: 0,
      yPosition: 0,
      width: 422,
      height: 46,
      borderWidth: 1,
      borderColor: scaleBorder(11),
      borderRadius: 4,
      paddingLength: 8,
      content: headerStationContent,
      textColor: primaryColor,
      isEventCapture: 0,
    },
    {
      containerID: 2,
      containerName: 'njt-clock',
      xPosition: 428,
      yPosition: 0,
      width: 148,
      height: 46,
      borderWidth: 1,
      borderColor: scaleBorder(8),
      borderRadius: 4,
      paddingLength: 8,
      content: clockLabel,
      textColor: primaryColor,
      isEventCapture: 0,
    },
    {
      containerID: 3,
      containerName: 'njt-dest',
      xPosition: 0,
      yPosition: 52,
      width: 226,
      height: 184,
      borderWidth: 1,
      borderColor: scaleBorder(12),
      borderRadius: 4,
      paddingLength: 8,
      content: destLines.join('\n'),
      textColor: primaryColor,
      isEventCapture: 1,
    },
    {
      containerID: 4,
      containerName: 'njt-track',
      xPosition: 230,
      yPosition: 52,
      width: 88,
      height: 184,
      borderWidth: 1,
      borderColor: scaleBorder(9),
      borderRadius: 4,
      paddingLength: 8,
      content: trackLines.join('\n'),
      textColor: primaryColor,
      isEventCapture: 0,
    },
    {
      containerID: 5,
      containerName: 'njt-eta',
      xPosition: 322,
      yPosition: 52,
      width: 92,
      height: 184,
      borderWidth: 1,
      borderColor: scaleBorder(12),
      borderRadius: 4,
      paddingLength: 8,
      content: etaLines.join('\n'),
      textColor: primaryColor,
      isEventCapture: 0,
    },
    {
      containerID: 6,
      containerName: 'njt-status',
      xPosition: 418,
      yPosition: 52,
      width: 158,
      height: 184,
      borderWidth: 1,
      borderColor: scaleBorder(7),
      borderRadius: 4,
      paddingLength: 8,
      content: statusLines.join('\n'),
      textColor: secondaryColor,
      isEventCapture: 0,
    },
    {
      containerID: 7,
      containerName: 'njt-footer',
      xPosition: 0,
      yPosition: 242,
      width: G2_DISPLAY_WIDTH,
      height: 46,
      borderWidth: 1,
      borderColor: scaleBorder(6),
      borderRadius: 4,
      paddingLength: 8,
      content: footerLabel,
      textColor: footerColor,
      isEventCapture: 0,
    },
  ];

  const payloadBytes = new TextEncoder().encode(
    JSON.stringify({
      containerTotalNum: containers.length,
      textObject: containers,
    }),
  ).length;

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
  CreateStartUpPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk';

const API_BASE = '${appUrl}';
const activeStation = '${stationCode}';
let initialized = false;

async function pushDeparturesToGlasses(bridge: Awaited<ReturnType<typeof waitForEvenAppBridge>>) {
  const res = await fetch(\`\${API_BASE}/api/njtransit/departures?station=\${activeStation}\`);
  const data = await res.json();
  const top3 = data.departures.slice(0, 3) as Array<{
    hudDestination: string;
    track: string;
    minutesAway: number;
    status: string;
  }>;

  const dest = ['DESTINATION', '--------------', ...top3.map((t) => t.hudDestination.slice(0, 13))].join('\\n');
  const trk = ['TRK', '----', ...top3.map((t) => (t.track === 'TBD' ? '--' : t.track))].join('\\n');
  const eta = ['IN', '----', ...top3.map((t) => (t.minutesAway <= 0 ? 'NOW' : \`\${t.minutesAway}m\`))].join('\\n');
  const status = ['STATUS', '---------', ...top3.map((t) => t.status)].join('\\n');

  if (!initialized) {
    const result = await bridge.createStartUpPageContainer(
      new CreateStartUpPageContainer({
        containerTotalNum: 5,
        textObject: [
          new TextContainerProperty({
            containerID: 1, containerName: 'njt-station',
            xPosition: 0, yPosition: 0, width: 576, height: 46,
            borderWidth: 1, borderColor: 11, borderRadius: 4, paddingLength: 8,
            content: \`\${data.station.hudName} [\${data.station.code}]\`, textColor: 4, isEventCapture: 0,
          }),
          new TextContainerProperty({
            containerID: 2, containerName: 'njt-dest',
            xPosition: 0, yPosition: 52, width: 226, height: 184,
            borderWidth: 1, borderColor: 12, borderRadius: 4, paddingLength: 8,
            content: dest, textColor: 4, isEventCapture: 1,
          }),
          new TextContainerProperty({
            containerID: 3, containerName: 'njt-track',
            xPosition: 230, yPosition: 52, width: 88, height: 184,
            borderWidth: 1, borderColor: 9, borderRadius: 4, paddingLength: 8,
            content: trk, textColor: 4, isEventCapture: 0,
          }),
          new TextContainerProperty({
            containerID: 4, containerName: 'njt-eta',
            xPosition: 322, yPosition: 52, width: 92, height: 184,
            borderWidth: 1, borderColor: 12, borderRadius: 4, paddingLength: 8,
            content: eta, textColor: 4, isEventCapture: 0,
          }),
          new TextContainerProperty({
            containerID: 5, containerName: 'njt-status',
            xPosition: 418, yPosition: 52, width: 158, height: 184,
            borderWidth: 1, borderColor: 7, borderRadius: 4, paddingLength: 8,
            content: status, textColor: 3, isEventCapture: 0,
          }),
        ],
      }),
    );
    if (result === StartUpPageCreateResult.success) initialized = true;
  } else {
    for (const [id, name, content] of [
      [2, 'njt-dest', dest],
      [3, 'njt-track', trk],
      [4, 'njt-eta', eta],
      [5, 'njt-status', status],
    ] as const) {
      await bridge.textContainerUpgrade(
        new TextContainerUpgrade({ containerID: id, containerName: name, content }),
      );
    }
  }
}

async function main() {
  const bridge = await waitForEvenAppBridge();
  await pushDeparturesToGlasses(bridge);
  setInterval(() => pushDeparturesToGlasses(bridge), 30_000);
}

main();`;
}
