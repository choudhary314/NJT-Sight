import { DEFAULT_FAVORITE_CODES, VALID_STATION_CODES } from '../data/njtStations.ts';
import type { WidgetStationMode } from './evenG2Widget.ts';

const STORAGE_KEY = 'railsight_g2_prefs_v1';
const MIGRATED_FAVORITES_CODES = ['RH', 'WB', 'MP'];

export type LensBackdropMode = 'platform' | 'optical_dark';

export interface CommuterPreferences {
  activeStation: string;
  favorites: string[];
  refreshSeconds: 15 | 30 | 60;
  brightnessLevel: 1 | 2 | 3 | 4;
  lensBackdrop: LensBackdropMode;
  autoNearestOnLaunch: boolean;
  widgetMode: WidgetStationMode;
  widgetPinnedStation: string;
  favoritesMigratedV2?: boolean;
}

const DEFAULT_PREFS: CommuterPreferences = {
  activeStation: 'NY',
  favorites: DEFAULT_FAVORITE_CODES,
  refreshSeconds: 30,
  brightnessLevel: 4,
  lensBackdrop: 'platform',
  autoNearestOnLaunch: true,
  widgetMode: 'nearest',
  widgetPinnedStation: 'NY',
  favoritesMigratedV2: true,
};

export function loadCommuterPreferences(): CommuterPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<CommuterPreferences>;

    const baseFavorites = Array.isArray(parsed.favorites)
      ? parsed.favorites.filter((code): code is string => typeof code === 'string' && VALID_STATION_CODES.has(code))
      : DEFAULT_PREFS.favorites;

    const mergedFavorites = parsed.favoritesMigratedV2
      ? baseFavorites
      : Array.from(new Set([...baseFavorites, ...MIGRATED_FAVORITES_CODES]));

    const activeStation =
      typeof parsed.activeStation === 'string' && VALID_STATION_CODES.has(parsed.activeStation)
        ? parsed.activeStation
        : DEFAULT_PREFS.activeStation;

    const refreshSeconds =
      parsed.refreshSeconds === 15 || parsed.refreshSeconds === 30 || parsed.refreshSeconds === 60
        ? parsed.refreshSeconds
        : DEFAULT_PREFS.refreshSeconds;

    const brightnessLevel =
      parsed.brightnessLevel === 1 ||
      parsed.brightnessLevel === 2 ||
      parsed.brightnessLevel === 3 ||
      parsed.brightnessLevel === 4
        ? parsed.brightnessLevel
        : DEFAULT_PREFS.brightnessLevel;

    const lensBackdrop: LensBackdropMode =
      parsed.lensBackdrop === 'optical_dark' || parsed.lensBackdrop === 'platform'
        ? parsed.lensBackdrop
        : DEFAULT_PREFS.lensBackdrop;

    const autoNearestOnLaunch =
      typeof parsed.autoNearestOnLaunch === 'boolean'
        ? parsed.autoNearestOnLaunch
        : DEFAULT_PREFS.autoNearestOnLaunch;

    const widgetMode: WidgetStationMode =
      parsed.widgetMode === 'pinned' || parsed.widgetMode === 'nearest'
        ? parsed.widgetMode
        : DEFAULT_PREFS.widgetMode;

    const widgetPinnedStation =
      typeof parsed.widgetPinnedStation === 'string' &&
      VALID_STATION_CODES.has(parsed.widgetPinnedStation)
        ? parsed.widgetPinnedStation
        : activeStation;

    return {
      activeStation,
      favorites: mergedFavorites.length > 0 ? mergedFavorites : DEFAULT_PREFS.favorites,
      refreshSeconds,
      brightnessLevel,
      lensBackdrop,
      autoNearestOnLaunch,
      widgetMode,
      widgetPinnedStation,
      favoritesMigratedV2: true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveCommuterPreferences(prefs: CommuterPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode errors
  }
}
