import { Loader2, LocateFixed, Search, Star, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  formatDistanceMiles,
  type NearestStationMatch,
} from '../data/njtStationCoords.ts';
import { NJT_LINE_LIST, NJT_STATIONS, STATION_BY_CODE } from '../data/njtStations.ts';
import type { NjtStation, RailLineId } from '../types/transit.ts';

interface StationSidebarProps {
  activeStationCode: string;
  favoriteCodes: string[];
  nearestMatch: NearestStationMatch | null;
  locatingNearest: boolean;
  locationError: string | null;
  autoNearestOnLaunch: boolean;
  onSelectStation: (code: string) => void;
  onToggleFavorite: (code: string) => void;
  onLocateNearest: () => void;
  onToggleAutoNearest: (enabled: boolean) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function StationSidebar({
  activeStationCode,
  favoriteCodes,
  nearestMatch,
  locatingNearest,
  locationError,
  autoNearestOnLaunch,
  onSelectStation,
  onToggleFavorite,
  onLocateNearest,
  onToggleAutoNearest,
  mobileOpen,
  onCloseMobile,
}: StationSidebarProps) {
  const [query, setQuery] = useState('');
  const [lineScope, setLineScope] = useState<RailLineId | 'ALL'>('ALL');

  const favoriteSet = useMemo(() => new Set(favoriteCodes), [favoriteCodes]);

  const favoriteStations = useMemo(() => {
    return favoriteCodes
      .map((code) => STATION_BY_CODE.get(code))
      .filter((s): s is NjtStation => Boolean(s));
  }, [favoriteCodes]);

  const filteredStations = useMemo(() => {
    const q = query.trim().toLowerCase();
    return NJT_STATIONS.filter((station) => {
      if (lineScope !== 'ALL' && !station.lines.includes(lineScope)) {
        return false;
      }
      if (!q) return true;
      return (
        station.name.toLowerCase().includes(q) ||
        station.code.toLowerCase().includes(q) ||
        (station.county?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [query, lineScope]);

  const handleSelect = (code: string) => {
    onSelectStation(code);
    onCloseMobile();
  };

  const isOnNearest =
    nearestMatch !== null && nearestMatch.station.code === activeStationCode;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      {/* Brand Zone */}
      <div className="flex h-[60px] items-center justify-between px-5 border-b border-slate-200 shrink-0">
        <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
          NJT Sight
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close station directory"
          className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Nearest Station GPS Switcher */}
      <div className="px-4 py-3 border-b border-slate-200 shrink-0 space-y-2">
        <button
          type="button"
          onClick={() => {
            onLocateNearest();
            onCloseMobile();
          }}
          disabled={locatingNearest}
          className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors disabled:opacity-60 ${
            isOnNearest
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-400 hover:bg-slate-100'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            {locatingNearest ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : (
              <LocateFixed className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">
              {locatingNearest
                ? 'Finding nearest station...'
                : nearestMatch
                  ? `Nearest: ${nearestMatch.station.name}`
                  : 'Switch to Nearest Station'}
            </span>
          </span>
          {nearestMatch && !locatingNearest && (
            <span
              className={`font-mono text-[11px] tabular-nums shrink-0 ${
                isOnNearest ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              {formatDistanceMiles(nearestMatch.distanceMiles)}
            </span>
          )}
        </button>

        <label className="flex items-center justify-between px-0.5 text-xs text-slate-600 cursor-pointer select-none">
          <span>Auto-select nearest on open</span>
          <input
            type="checkbox"
            checked={autoNearestOnLaunch}
            onChange={(e) => onToggleAutoNearest(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900 cursor-pointer"
          />
        </label>

        {locationError && (
          <p className="px-0.5 text-[11px] leading-snug text-slate-500">
            {locationError}
          </p>
        )}
      </div>

      {/* Starred Favorites (Temple-Swipe Cycle Order) */}
      <div className="px-4 pt-3.5 pb-3 border-b border-slate-200 shrink-0">
        <div className="flex items-center justify-between px-1 mb-2">
          <h2 className="text-xs font-semibold text-slate-500">
            Glasses Favorites
          </h2>
          <span className="text-xs text-slate-400 tabular-nums">
            {favoriteStations.length} pinned
          </span>
        </div>

        {favoriteStations.length === 0 ? (
          <p className="px-1 py-2 text-xs text-slate-500">
            Star any station below to cycle it with temple swipes.
          </p>
        ) : (
          <ul className="space-y-0.5 max-h-48 overflow-y-auto">
            {favoriteStations.map((station, idx) => {
              const isActive = station.code === activeStationCode;
              return (
                <li key={station.code} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleSelect(station.code)}
                    className={`flex flex-1 min-w-0 items-center justify-between rounded-md px-2.5 py-2 text-left text-sm transition-colors ${
                      isActive
                        ? 'bg-slate-900 text-white font-medium'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`font-mono text-[11px] tabular-nums w-4 shrink-0 ${
                          isActive ? 'text-slate-400' : 'text-slate-400'
                        }`}
                      >
                        {idx + 1}.
                      </span>
                      <span className="truncate">{station.name}</span>
                    </span>
                    <span
                      className={`font-mono text-xs tabular-nums ml-2 shrink-0 ${
                        isActive ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {station.code}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(station.code)}
                    aria-label={`Remove ${station.name} from favorites`}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-amber-500 hover:bg-slate-100"
                  >
                    <Star className="h-3.5 w-3.5 fill-amber-500" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Full NJ Transit Rail Directory */}
      <div className="flex flex-1 min-h-0 flex-col px-4 pt-4">
        <div className="flex items-center justify-between px-1 mb-2">
          <h2 className="text-xs font-semibold text-slate-500">
            NJ Transit Rail Directory
          </h2>
          <span className="text-xs text-slate-400 tabular-nums">
            {filteredStations.length} stations
          </span>
        </div>

        {/* Search Input */}
        <div className="relative mb-2.5">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search station, code, county..."
            aria-label="Search NJ Transit rail stations"
            className="w-full rounded-md border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
          />
        </div>

        {/* Line Scope Filter */}
        <div className="flex items-center gap-1 overflow-x-auto pb-2.5 mb-2 border-b border-slate-100">
          <button
            type="button"
            onClick={() => setLineScope('ALL')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
              lineScope === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
            }`}
          >
            All
          </button>
          {NJT_LINE_LIST.map((line) => (
            <button
              key={line.id}
              type="button"
              onClick={() => setLineScope(line.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                lineScope === line.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {line.hudCode}
            </button>
          ))}
        </div>

        {/* Scrollable Station Rows */}
        <div className="flex-1 min-h-0 overflow-y-auto pb-4">
          {filteredStations.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-slate-500">No matching stations found.</p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setLineScope('ALL');
                }}
                className="mt-2 text-xs font-medium text-slate-900 underline underline-offset-4 hover:text-slate-600"
              >
                Reset search
              </button>
            </div>
          ) : (
            <ul className="space-y-0.5">
              {filteredStations.map((station) => {
                const isActive = station.code === activeStationCode;
                const isFav = favoriteSet.has(station.code);
                return (
                  <li key={station.code} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleSelect(station.code)}
                      className={`flex flex-1 min-w-0 items-center justify-between rounded-md px-2.5 py-2 text-left transition-colors ${
                        isActive
                          ? 'bg-slate-100 text-slate-950 font-semibold'
                          : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="truncate text-sm">{station.name}</div>
                        <div className="truncate text-xs text-slate-400">
                          {station.lines.join(' · ')}
                        </div>
                      </div>
                      <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                        {station.code}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(station.code)}
                      aria-label={
                        isFav
                          ? `Unstar ${station.name}`
                          : `Star ${station.name} for glasses swipe list`
                      }
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors ${
                        isFav
                          ? 'text-amber-500 hover:bg-slate-100'
                          : 'text-slate-300 hover:bg-slate-100 hover:text-slate-600'
                      }`}
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${isFav ? 'fill-amber-500' : ''}`}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-[276px] shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[300px] max-w-[85vw] h-full">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
