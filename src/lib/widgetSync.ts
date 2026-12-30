import { evenHubBridge } from './evenHubBridge.ts';
import {
  WIDGET_STORAGE_KEYS,
  type WidgetStationMode,
} from './evenG2Widget.ts';

export interface WidgetSyncInput {
  mode: WidgetStationMode;
  nearestStationCode?: string | null;
  pinnedStationCode: string;
  coordinates?: { latitude: number; longitude: number } | null;
  sessionToken?: string | null;
}

const lastWrittenValues = new Map<string, string>();

async function writeWidgetStorageKey(
  key: string,
  value: string,
  options?: { nativeOnly?: boolean },
): Promise<void> {
  if (lastWrittenValues.get(key) === value) return;
  lastWrittenValues.set(key, value);

  if (!options?.nativeOnly && typeof window !== 'undefined') {
    try {
      if (value) {
        window.localStorage.setItem(key, value);
      } else {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore restricted browser storage
    }
  }

  if (evenHubBridge.isRunningInEvenHubWebView()) {
    await evenHubBridge.setNativeStorage(key, value);
  }
}

/**
 * Syncs widget configuration into Even App's native localStorage keys
 * referenced by public/widget/manifest.json (`config.*.source.localStorage`).
 *
 * Defaults to nearest-station mode with latest rounded GPS coordinates and
 * resolved nearest station code so the Even G2 Dashboard Widget works out of
 * the box without extra configuration.
 */
export async function syncEvenG2WidgetConfig(input: WidgetSyncInput): Promise<void> {
  const stationCode =
    input.mode === 'pinned'
      ? input.pinnedStationCode
      : input.nearestStationCode || input.pinnedStationCode;

  const latStr =
    input.mode === 'nearest' &&
    input.coordinates &&
    Number.isFinite(input.coordinates.latitude)
      ? input.coordinates.latitude.toFixed(4)
      : '';

  const lngStr =
    input.mode === 'nearest' &&
    input.coordinates &&
    Number.isFinite(input.coordinates.longitude)
      ? input.coordinates.longitude.toFixed(4)
      : '';

  const authHeader =
    input.sessionToken && !input.sessionToken.startsWith('local_')
      ? `Bearer ${input.sessionToken}`
      : '';

  await Promise.all([
    writeWidgetStorageKey(WIDGET_STORAGE_KEYS.mode, input.mode),
    writeWidgetStorageKey(WIDGET_STORAGE_KEYS.station, stationCode),
    writeWidgetStorageKey(WIDGET_STORAGE_KEYS.lat, latStr),
    writeWidgetStorageKey(WIDGET_STORAGE_KEYS.lng, lngStr),
    writeWidgetStorageKey(WIDGET_STORAGE_KEYS.auth, authHeader, { nativeOnly: true }),
  ]);
}

export async function clearEvenG2WidgetAuth(): Promise<void> {
  await writeWidgetStorageKey(WIDGET_STORAGE_KEYS.auth, '', { nativeOnly: true });
}
