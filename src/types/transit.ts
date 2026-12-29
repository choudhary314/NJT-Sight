export type RailLineId =
  | 'NEC'
  | 'NJCL'
  | 'ME'
  | 'MOBO'
  | 'RVL'
  | 'MBPJ'
  | 'PVL'
  | 'ACRL'
  | 'PRN';

export interface RailLineMeta {
  id: RailLineId;
  name: string;
  shortName: string;
  hudCode: string;
  accentHex: string;
  terminals: [string, string];
}

export interface NjtStation {
  code: string;
  name: string;
  hudName: string;
  lines: RailLineId[];
  hub?: boolean;
  county?: string;
}

export type DepartureStatus =
  | 'ON TIME'
  | 'BOARDING'
  | 'ALL ABOARD'
  | 'DELAYED'
  | 'CANCELLED'
  | 'STANDBY';

export interface TrainDeparture {
  trainId: string;
  destination: string;
  hudDestination: string;
  lineId: RailLineId;
  lineName: string;
  lineCode: string;
  scheduledTime: string;
  minutesAway: number;
  track: string;
  status: DepartureStatus;
  delayMinutes?: number;
  isExpress?: boolean;
  stopsPreview: string[];
}

export type DataProviderId = 'njtransit' | 'transitland';

export interface DeparturesResponse {
  station: NjtStation;
  source: 'live' | 'demo';
  provider: DataProviderId | 'demo';
  updatedAt: string;
  nextRefreshSeconds: number;
  departures: TrainDeparture[];
  notice?: string;
}

export type NjtEnvironment = 'production' | 'test';

export interface NjtSessionInfo {
  sessionToken: string;
  provider: DataProviderId;
  label: string;
  environment?: NjtEnvironment;
  expiresAt: string;
  remember30Days?: boolean;
}

export interface BackendStatusResponse {
  configured: boolean;
  mode: 'live' | 'demo';
  provider: DataProviderId | 'demo';
  environment: NjtEnvironment;
  cacheSeconds: number;
  appUrl: string;
}
