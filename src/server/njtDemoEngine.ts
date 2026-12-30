import { NJT_LINES } from '../data/njtStations.ts';
import type {
  DepartureStatus,
  NjtStation,
  RailLineId,
  TrainDeparture,
} from '../types/transit.ts';

interface RoutePattern {
  lineId: RailLineId;
  destinations: Array<{ name: string; hud: string; stops: string[]; trainPrefix: number }>;
  tracks: string[];
  headwayMins: number;
}

const LINE_PATTERNS: Record<RailLineId, RoutePattern> = {
  NEC: {
    lineId: 'NEC',
    destinations: [
      { name: 'Trenton', hud: 'TRENTON', stops: ['Secaucus', 'Newark Penn', 'Metropark', 'New Brunswick', 'Princeton Jct'], trainPrefix: 3800 },
      { name: 'New York Penn', hud: 'NY PENN', stops: ['Metropark', 'Newark Airport', 'Newark Penn', 'Secaucus'], trainPrefix: 3820 },
      { name: 'Jersey Avenue', hud: 'JERSEY AVE', stops: ['Newark Penn', 'Elizabeth', 'Rahway', 'Metuchen', 'New Brunswick'], trainPrefix: 3700 },
      { name: 'Trenton Express', hud: 'TRENTON EXP', stops: ['Newark Penn', 'Metropark', 'Princeton Jct', 'Hamilton'], trainPrefix: 3900 },
    ],
    tracks: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'A', 'B'],
    headwayMins: 14,
  },
  NJCL: {
    lineId: 'NJCL',
    destinations: [
      { name: 'Long Branch', hud: 'LONG BRANCH', stops: ['Newark Penn', 'Rahway', 'Woodbridge', 'Aberdeen-Matawan', 'Red Bank'], trainPrefix: 3200 },
      { name: 'New York Penn', hud: 'NY PENN', stops: ['Red Bank', 'South Amboy', 'Rahway', 'Newark Penn', 'Secaucus'], trainPrefix: 3220 },
      { name: 'Bay Head', hud: 'BAY HEAD', stops: ['Long Branch', 'Asbury Park', 'Belmar', 'Point Pleasant'], trainPrefix: 3300 },
      { name: 'South Amboy', hud: 'SOUTH AMBOY', stops: ['Newark Penn', 'Elizabeth', 'Rahway', 'Perth Amboy'], trainPrefix: 3500 },
    ],
    tracks: ['1', '2', '3', '5', '7', '9', '11'],
    headwayMins: 22,
  },
  ME: {
    lineId: 'ME',
    destinations: [
      { name: 'Dover', hud: 'DOVER', stops: ['Newark Broad', 'South Orange', 'Summit', 'Morristown', 'Denville'], trainPrefix: 6600 },
      { name: 'New York Penn', hud: 'NY PENN', stops: ['Summit', 'Short Hills', 'Maplewood', 'Newark Broad', 'Secaucus'], trainPrefix: 6620 },
      { name: 'Gladstone', hud: 'GLADSTONE', stops: ['Newark Broad', 'Summit', 'Berkeley Hts', 'Basking Ridge', 'Bernardsville'], trainPrefix: 400 },
      { name: 'Hoboken', hud: 'HOBOKEN', stops: ['Summit', 'South Orange', 'Brick Church', 'Newark Broad'], trainPrefix: 600 },
    ],
    tracks: ['1', '2', '3', '4', '6', '8', '10'],
    headwayMins: 18,
  },
  MOBO: {
    lineId: 'MOBO',
    destinations: [
      { name: 'Montclair State Univ', hud: 'MONTCLAIR ST', stops: ['Newark Broad', 'Bloomfield', 'Bay Street', 'Upper Montclair'], trainPrefix: 6200 },
      { name: 'New York Penn', hud: 'NY PENN', stops: ['Bay Street', 'Bloomfield', 'Newark Broad', 'Secaucus'], trainPrefix: 6220 },
      { name: 'Hackettstown', hud: 'HACKETTSTWN', stops: ['Montclair St', 'Wayne Rt 23', 'Boonton', 'Denville', 'Dover'], trainPrefix: 1000 },
      { name: 'Hoboken', hud: 'HOBOKEN', stops: ['Upper Montclair', 'Bay Street', 'Newark Broad'], trainPrefix: 200 },
    ],
    tracks: ['1', '2', '4', '6', '12'],
    headwayMins: 25,
  },
  RVL: {
    lineId: 'RVL',
    destinations: [
      { name: 'Raritan', hud: 'RARITAN', stops: ['Union', 'Cranford', 'Westfield', 'Plainfield', 'Somerville'], trainPrefix: 5100 },
      { name: 'Newark Penn', hud: 'NEWARK PENN', stops: ['Somerville', 'Plainfield', 'Westfield', 'Cranford', 'Union'], trainPrefix: 5120 },
      { name: 'High Bridge', hud: 'HIGH BRIDGE', stops: ['Cranford', 'Westfield', 'Somerville', 'Raritan', 'Annandale'], trainPrefix: 5400 },
      { name: 'New York Penn', hud: 'NY PENN', stops: ['Union', 'Newark Penn', 'Secaucus'], trainPrefix: 5700 },
    ],
    tracks: ['1', '2', '5', 'A'],
    headwayMins: 26,
  },
  MBPJ: {
    lineId: 'MBPJ',
    destinations: [
      { name: 'Suffern', hud: 'SUFFERN', stops: ['Secaucus', 'Rutherford', 'Ridgewood', 'Waldwick', 'Ramsey'], trainPrefix: 1100 },
      { name: 'Hoboken', hud: 'HOBOKEN', stops: ['Ridgewood', 'Paterson', 'Clifton', 'Secaucus'], trainPrefix: 1120 },
      { name: 'Port Jervis', hud: 'PORT JERVIS', stops: ['Secaucus', 'Ridgewood', 'Suffern', 'Tuxedo', 'Middletown NY'], trainPrefix: 40 },
      { name: 'Waldwick', hud: 'WALDWICK', stops: ['Secaucus', 'Garfield', 'Radburn', 'Ridgewood'], trainPrefix: 1200 },
    ],
    tracks: ['1', '2', '3', 'G', 'H'],
    headwayMins: 20,
  },
  PVL: {
    lineId: 'PVL',
    destinations: [
      { name: 'Spring Valley', hud: 'SPRING VLY', stops: ['Secaucus', 'Essex St', 'Oradell', 'Westwood', 'Pearl River'], trainPrefix: 1600 },
      { name: 'Hoboken', hud: 'HOBOKEN', stops: ['Westwood', 'Oradell', 'New Bridge', 'Secaucus'], trainPrefix: 1620 },
    ],
    tracks: ['1', '2', 'G', 'H'],
    headwayMins: 28,
  },
  ACRL: {
    lineId: 'ACRL',
    destinations: [
      { name: 'Atlantic City', hud: 'ATLANTIC CTY', stops: ['Pennsauken', 'Cherry Hill', 'Lindenwold', 'Hammonton', 'Absecon'], trainPrefix: 4600 },
      { name: 'Philadelphia 30th St', hud: 'PHILA 30TH', stops: ['Absecon', 'Hammonton', 'Lindenwold', 'Cherry Hill'], trainPrefix: 4620 },
    ],
    tracks: ['1', '2', '3'],
    headwayMins: 42,
  },
  PRN: {
    lineId: 'PRN',
    destinations: [
      { name: 'Princeton', hud: 'PRINCETON', stops: ['Princeton'], trainPrefix: 4400 },
      { name: 'Princeton Junction', hud: 'PRINCETON JCT', stops: ['Princeton Junction'], trainPrefix: 4420 },
    ],
    tracks: ['1', 'D'],
    headwayMins: 16,
  },
};

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function formatClock(date: Date): string {
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'America/New_York',
  });
}

export function generateDemoDepartures(
  station: NjtStation,
  lineFilter?: RailLineId,
  now: Date = new Date(),
  limit = 12,
): TrainDeparture[] {
  const activeLines = lineFilter
    ? station.lines.filter((l) => l === lineFilter)
    : station.lines;

  if (activeLines.length === 0) {
    return [];
  }

  // Anchor schedule slots to 1-minute Eastern time epochs so countdowns tick smoothly
  const epochMinute = Math.floor(now.getTime() / 60000);
  const departures: TrainDeparture[] = [];

  for (const lineId of activeLines) {
    const pattern = LINE_PATTERNS[lineId];
    const lineMeta = NJT_LINES[lineId];
    const stationOffset = hashSeed(`${station.code}-${lineId}`) % pattern.headwayMins;

    // Generate next 5 departures per line serving this station
    const firstSlotIndex = Math.ceil((epochMinute - stationOffset) / pattern.headwayMins);

    for (let slot = 0; slot < 5; slot += 1) {
      const targetEpochMin = (firstSlotIndex + slot) * pattern.headwayMins + stationOffset;
      const rawMinutesAway = Math.max(0, targetEpochMin - epochMinute);
      const slotSeed = hashSeed(`${station.code}-${lineId}-${targetEpochMin}`);

      // Filter out destinations that match the current station itself
      const candidates = pattern.destinations.filter(
        (d) =>
          !station.name.toLowerCase().startsWith(d.name.toLowerCase().split(' ')[0]) ||
          pattern.destinations.length === 1,
      );
      const dest = candidates[slotSeed % candidates.length] ?? pattern.destinations[0];

      // Determine realistic status
      let status: DepartureStatus = 'ON TIME';
      let delayMinutes: number | undefined;
      if (rawMinutesAway === 0) {
        status = 'ALL ABOARD';
      } else if (rawMinutesAway <= 2) {
        status = 'BOARDING';
      } else if (slotSeed % 11 === 0) {
        status = 'DELAYED';
        delayMinutes = 5 + (slotSeed % 9);
      } else if (slotSeed % 29 === 0 && rawMinutesAway > 18) {
        status = 'CANCELLED';
      }

      const minutesAway =
        status === 'DELAYED' && delayMinutes ? rawMinutesAway + delayMinutes : rawMinutesAway;

      // Track assignment: Penn Station / Hoboken assign tracks closer to departure (~10 mins out)
      const isMajorTerminal = station.code === 'NY' || station.code === 'HB';
      let track = pattern.tracks[slotSeed % pattern.tracks.length];
      if (isMajorTerminal && minutesAway > 12 && status !== 'BOARDING') {
        track = 'TBD';
      } else if (station.code === 'SEC') {
        track = ['A', 'B', 'C', 'D', 'G', 'H'][slotSeed % 6];
      } else if (!station.hub) {
        track = String((slotSeed % 2) + 1);
      }

      const departureDate = new Date(targetEpochMin * 60000);
      const trainNum = dest.trainPrefix + ((targetEpochMin % 48) * 2 + (slot % 2));

      departures.push({
        trainId: String(trainNum),
        destination: dest.name,
        hudDestination: dest.hud,
        lineId,
        lineName: lineMeta.shortName,
        lineCode: lineMeta.hudCode,
        scheduledTime: formatClock(departureDate),
        minutesAway,
        track,
        status,
        delayMinutes,
        isExpress: dest.name.includes('Express') || trainNum % 7 === 0,
        stopsPreview: dest.stops,
      });
    }
  }

  return departures
    .sort((a, b) => a.minutesAway - b.minutesAway || a.trainId.localeCompare(b.trainId))
    .slice(0, limit);
}
