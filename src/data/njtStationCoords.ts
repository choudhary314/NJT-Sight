import { NJT_STATIONS } from './njtStations.ts';
import type { NjtStation } from '../types/transit.ts';

/**
 * WGS84 [latitude, longitude] coordinates for all NJ Transit rail stations.
 */
export const NJT_STATION_COORDS: Record<string, readonly [number, number]> = {
  // Primary Commuter Hubs
  NY: [40.750568, -73.993519], // New York Penn Station
  NP: [40.7347, -74.1642], // Newark Penn Station
  SEC: [40.7615, -74.0757], // Secaucus Junction
  HB: [40.7349, -74.0278], // Hoboken Terminal
  ND: [40.7476, -74.1719], // Newark Broad Street
  ST: [40.7166, -74.3578], // Summit
  TR: [40.2188, -74.7544], // Trenton Transit Center
  NB: [40.4967, -74.4461], // New Brunswick
  PJ: [40.3164, -74.6234], // Princeton Junction
  LB: [40.2974, -73.9889], // Long Branch

  // Northeast Corridor (NEC)
  NA: [40.7044, -74.1905], // Newark Liberty Int'l Airport
  NC: [40.6805, -74.2055], // North Elizabeth
  EZ: [40.6682, -74.2148], // Elizabeth
  LI: [40.6291, -74.2528], // Linden
  RH: [40.6064, -74.2775], // Rahway
  MP: [40.5682, -74.3296], // Metropark
  MU: [40.5405, -74.3612], // Metuchen
  ED: [40.5186, -74.4114], // Edison
  JA: [40.4783, -74.4675], // Jersey Avenue
  HL: [40.2562, -74.7224], // Hamilton

  // North Jersey Coast Line (NJCL)
  AV: [40.5784, -74.2776], // Avenel
  WB: [40.5554, -74.2776], // Woodbridge
  PE: [40.5092, -74.2738], // Perth Amboy
  CH: [40.4844, -74.2797], // South Amboy
  AM: [40.4202, -74.2236], // Aberdeen-Matawan
  HZ: [40.4152, -74.1897], // Hazlet
  MI: [40.3897, -74.1165], // Middletown
  RB: [40.3484, -74.0746], // Red Bank
  LS: [40.3266, -74.0414], // Little Silver
  OF: [40.3125, -74.0119], // Monmouth Park
  EL: [40.2643, -73.9971], // Elberon
  AL: [40.2377, -74.0063], // Allenhurst
  AP: [40.2154, -74.0151], // Asbury Park
  BD: [40.2036, -74.0185], // Bradley Beach
  BM: [40.1806, -74.0273], // Belmar
  SL: [40.1502, -74.0355], // Spring Lake
  MQ: [40.1232, -74.0472], // Manasquan
  PP: [40.0913, -74.0484], // Point Pleasant Beach
  BA: [40.0764, -74.0457], // Bay Head

  // Morris & Essex Lines (Morristown + Gladstone Branch)
  EO: [40.7615, -74.2108], // East Orange
  BC: [40.766, -74.2194], // Brick Church
  OG: [40.772, -74.2333], // Orange
  HI: [40.767, -74.2435], // Highland Avenue
  MT: [40.7547, -74.2535], // Mountain Station
  SO: [40.746, -74.2602], // South Orange
  MW: [40.7311, -74.2754], // Maplewood
  MB: [40.7257, -74.3036], // Millburn
  SH: [40.7254, -74.3242], // Short Hills
  CM: [40.7402, -74.3849], // Chatham
  MA: [40.7573, -74.4152], // Madison
  CN: [40.7788, -74.4437], // Convent Station
  MR: [40.7971, -74.4744], // Morristown
  MX: [40.8286, -74.4785], // Morris Plains
  MV: [40.8759, -74.4818], // Mount Tabor
  DV: [40.8833, -74.4819], // Denville
  DO: [40.8872, -74.5554], // Dover
  MS: [40.8966, -74.6331], // Mount Arlington
  HP: [40.9036, -74.6656], // Lake Hopatcong
  NE: [40.8981, -74.7073], // Netcong
  HQ: [40.8521, -74.8342], // Hackettstown
  NPB: [40.7003, -74.3894], // New Providence
  MH: [40.6951, -74.4036], // Murray Hill
  BH: [40.6826, -74.4432], // Berkeley Heights
  GI: [40.6788, -74.4728], // Gillette
  SG: [40.6728, -74.4894], // Stirling
  MY: [40.6766, -74.5177], // Millington
  LY: [40.6844, -74.5495], // Lyons
  BK: [40.7056, -74.5554], // Basking Ridge
  BV: [40.7186, -74.5709], // Bernardsville
  FH: [40.6901, -74.637], // Far Hills
  PC: [40.7094, -74.6584], // Peapack
  GL: [40.7209, -74.6664], // Gladstone

  // Montclair-Boonton Line (MOBO)
  WA: [40.7834, -74.1977], // Watsessing Avenue
  BL: [40.7924, -74.1999], // Bloomfield
  GR: [40.8029, -74.2054], // Glen Ridge
  BU: [40.8078, -74.2089], // Bay Street (Montclair)
  WN: [40.8172, -74.2096], // Walnut Street
  MC: [40.8303, -74.2073], // Watchung Avenue
  UM: [40.8424, -74.2095], // Upper Montclair
  MN: [40.8501, -74.2093], // Mountain Avenue
  ML: [40.8573, -74.2043], // Montclair Heights
  MSU: [40.8691, -74.1998], // Montclair State University
  LF: [40.8768, -74.2259], // Little Falls
  WR: [40.9006, -74.2569], // Wayne / Route 23
  LP: [40.9259, -74.3025], // Lincoln Park
  TV: [40.9234, -74.3435], // Towaco
  BN: [40.903, -74.4079], // Boonton
  MNL: [40.8886, -74.4337], // Mountain Lakes

  // Raritan Valley Line (RVL)
  UN: [40.6834, -74.2319], // Union
  RS: [40.665, -74.2654], // Roselle Park
  XC: [40.6561, -74.3037], // Cranford
  GW: [40.6512, -74.3227], // Garwood
  WF: [40.6506, -74.3469], // Westfield
  FW: [40.6406, -74.3845], // Fanwood
  NH: [40.6292, -74.4029], // Netherwood
  PF: [40.6186, -74.4193], // Plainfield
  DN: [40.5892, -74.4648], // Dunellen
  BB: [40.5608, -74.5308], // Bound Brook
  BW: [40.5597, -74.5515], // Bridgewater
  SM: [40.5658, -74.6143], // Somerville
  RT: [40.5673, -74.6335], // Raritan
  NS: [40.6001, -74.6777], // North Branch
  WH: [40.6152, -74.7707], // White House
  LN: [40.6413, -74.8359], // Lebanon
  AN: [40.6448, -74.8789], // Annandale
  HG: [40.6664, -74.8962], // High Bridge

  // Main / Bergen County & Port Jervis Lines (MBPJ)
  KG: [40.8099, -74.1165], // Kingsland
  LH: [40.8124, -74.1243], // Lyndhurst
  DK: [40.835, -74.1361], // Delawanna
  PS: [40.8589, -74.1342], // Passaic
  CL: [40.8693, -74.1381], // Clifton
  PN: [40.9154, -74.1672], // Paterson
  HW: [40.9491, -74.1563], // Hawthorne
  GLR: [40.9625, -74.1337], // Glen Rock - Main Line
  RF: [40.8271, -74.1008], // Rutherford
  WS: [40.8548, -74.0981], // Wesmont
  GD: [40.8812, -74.114], // Garfield
  PL: [40.8927, -74.1031], // Plauderville
  BI: [40.9227, -74.1167], // Broadway (Fair Lawn)
  RN: [40.9412, -74.1173], // Radburn
  GB: [40.9623, -74.1257], // Glen Rock - Boro Hall
  RD: [40.9802, -74.1204], // Ridgewood
  HH: [41.0018, -74.1162], // Ho-Ho-Kus
  WK: [41.0157, -74.1237], // Waldwick
  AZ: [41.031, -74.131], // Allendale
  RM: [41.0569, -74.1419], // Ramsey
  R17: [41.0749, -74.1463], // Ramsey Route 17
  MZ: [41.089, -74.1476], // Mahwah
  SF: [41.1146, -74.1518], // Suffern
  TX: [41.1939, -74.1846], // Tuxedo
  HM: [41.3189, -74.1342], // Harriman
  PV: [41.3738, -74.6946], // Port Jervis

  // Pascack Valley Line (PVL)
  WL: [40.8442, -74.0819], // Wood-Ridge
  TE: [40.8614, -74.0604], // Teterboro
  ES: [40.8781, -74.0493], // Essex Street
  AG: [40.8944, -74.0437], // Anderson Street
  NM: [40.9125, -74.0346], // New Bridge Landing
  RE: [40.9277, -74.0355], // River Edge
  OR: [40.9539, -74.0289], // Oradell
  EM: [40.976, -74.0273], // Emerson
  WW: [40.9906, -74.0329], // Westwood
  HD: [41.0022, -74.0408], // Hillsdale
  WD: [41.0247, -74.0462], // Woodcliff Lake
  PR: [41.0365, -74.0407], // Park Ridge
  MNV: [41.0472, -74.0297], // Montvale
  PD: [41.0574, -74.022], // Pearl River
  NN: [41.0885, -74.0145], // Nanuet
  SV: [41.1128, -74.0436], // Spring Valley

  // Atlantic City Rail Line (ACRL)
  PH: [39.9557, -75.182], // Philadelphia 30th Street
  PNS: [39.9772, -75.0609], // Pennsauken Transit Center
  CY: [39.9271, -75.0419], // Cherry Hill
  LW: [39.8336, -75.0005], // Lindenwold
  AT: [39.7764, -74.8965], // Atco
  HN: [39.6345, -74.8002], // Hammonton
  EC: [39.5276, -74.647], // Egg Harbor City
  AB: [39.4239, -74.5023], // Absecon
  AC: [39.3635, -74.4414], // Atlantic City

  // Princeton Branch (Dinky)
  PRN: [40.3426, -74.659], // Princeton
};

const EARTH_RADIUS_MILES = 3958.7613;

export function haversineMiles(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface NearestStationMatch {
  station: NjtStation;
  distanceMiles: number;
}

export function findNearestNjtStation(
  latitude: number,
  longitude: number,
): NearestStationMatch | null {
  let best: NearestStationMatch | null = null;
  for (const station of NJT_STATIONS) {
    const coords = NJT_STATION_COORDS[station.code];
    if (!coords) continue;
    const distanceMiles = haversineMiles(latitude, longitude, coords[0], coords[1]);
    if (!best || distanceMiles < best.distanceMiles) {
      best = { station, distanceMiles };
    }
  }
  return best;
}

export function formatDistanceMiles(miles: number): string {
  if (miles < 0.1) return '<0.1 mi';
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}
