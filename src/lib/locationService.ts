import {
  findNearestNjtStation,
  type NearestStationMatch,
} from '../data/njtStationCoords.ts';
import { evenHubBridge } from './evenHubBridge.ts';

export type NearestStationLookupResult =
  | {
      ok: true;
      match: NearestStationMatch;
      coordinates: { latitude: number; longitude: number };
      source: 'even_app' | 'browser';
    }
  | {
      ok: false;
      error: string;
    };

function getBrowserCoordinates(options: {
  highAccuracy: boolean;
  timeoutMs: number;
}): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Location services are not available in this browser.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Location permission denied. Pick any station manually below.'));
        } else if (err.code === err.TIMEOUT) {
          reject(new Error('Location timed out. Try again or pick a station manually.'));
        } else {
          reject(new Error('Unable to determine current location.'));
        }
      },
      {
        enableHighAccuracy: options.highAccuracy,
        timeout: options.timeoutMs,
        maximumAge: options.highAccuracy ? 15_000 : 120_000,
      },
    );
  });
}

export async function locateNearestNjtStation(options?: {
  highAccuracy?: boolean;
}): Promise<NearestStationLookupResult> {
  const highAccuracy = Boolean(options?.highAccuracy);

  // 1. Prefer Even App native location API when running inside Even Hub WebView
  if (evenHubBridge.isRunningInEvenHubWebView()) {
    const appLoc = await evenHubBridge.getAppLocation({
      highAccuracy,
      timeoutMs: 8000,
    });
    if (
      appLoc &&
      Number.isFinite(appLoc.latitude) &&
      Number.isFinite(appLoc.longitude)
    ) {
      const match = findNearestNjtStation(appLoc.latitude, appLoc.longitude);
      if (match) {
        return {
          ok: true,
          match,
          coordinates: {
            latitude: appLoc.latitude,
            longitude: appLoc.longitude,
          },
          source: 'even_app',
        };
      }
    }
  }

  // 2. Fallback to standard browser Geolocation API (desktop/mobile web or WebView fallback)
  try {
    const coords = await getBrowserCoordinates({
      highAccuracy,
      timeoutMs: 8000,
    });
    const match = findNearestNjtStation(coords.latitude, coords.longitude);
    if (!match) {
      return { ok: false, error: 'Could not match coordinates to an NJ Transit station.' };
    }
    return {
      ok: true,
      match,
      coordinates: {
        latitude: coords.latitude,
        longitude: coords.longitude,
      },
      source: 'browser',
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Enable location permission to auto-select your nearest station.',
    };
  }
}
