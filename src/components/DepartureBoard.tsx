import { AlertTriangle, ArrowRight, Star } from 'lucide-react';
import { NJT_LINES } from '../data/njtStations.ts';
import type {
  DataProviderId,
  DepartureStatus,
  NjtStation,
  RailLineId,
  TrainDeparture,
} from '../types/transit.ts';

interface DepartureBoardProps {
  station: NjtStation;
  departures: TrainDeparture[];
  source: 'live' | 'demo';
  provider: DataProviderId | 'demo';
  updatedAt: string | null;
  notice?: string;
  loading: boolean;
  error: string | null;
  lineFilter: RailLineId | null;
  refreshSeconds: 15 | 30 | 60;
  isFavorite: boolean;
  onSelectLineFilter: (line: RailLineId | null) => void;
  onChangeRefreshSeconds: (sec: 15 | 30 | 60) => void;
  onToggleFavorite: () => void;
  onRetry: () => void;
  onOpenSetupGuide: () => void;
}

function getStatusClasses(status: DepartureStatus): string {
  switch (status) {
    case 'BOARDING':
    case 'ALL ABOARD':
      return 'text-amber-700 font-semibold';
    case 'DELAYED':
    case 'STANDBY':
      return 'text-amber-700 font-medium';
    case 'CANCELLED':
      return 'text-red-700 font-semibold';
    default:
      return 'text-emerald-700 font-medium';
  }
}

export function DepartureBoard({
  station,
  departures,
  source,
  provider,
  updatedAt,
  notice,
  loading,
  error,
  lineFilter,
  refreshSeconds,
  isFavorite,
  onSelectLineFilter,
  onChangeRefreshSeconds,
  onToggleFavorite,
  onRetry,
  onOpenSetupGuide,
}: DepartureBoardProps) {
  const formattedUpdated = updatedAt
    ? new Date(updatedAt).toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      })
    : '--';

  return (
    <section
      aria-label="Station Departure Board"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Board Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-bold text-slate-900">
              {station.name}
            </h2>
            <button
              type="button"
              onClick={onToggleFavorite}
              aria-label={isFavorite ? 'Remove station from favorites' : 'Pin station to favorites'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-slate-100 transition-colors"
            >
              <Star
                className={`h-4 w-4 ${
                  isFavorite ? 'fill-amber-500 text-amber-500' : 'text-slate-400'
                }`}
              />
            </button>
          </div>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Station Code {station.code} · {station.lines.length}{' '}
            {station.lines.length === 1 ? 'Line' : 'Lines'} ·{' '}
            {source === 'demo'
              ? 'Demo Schedule Mode'
              : provider === 'transitland'
                ? 'Transitland v2 Live'
                : 'NJ Transit RailData Live'}{' '}
            · Updated {formattedUpdated}
          </p>
        </div>

        {/* Auto-Refresh Cadence Selector */}
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">Poll</span>
          <div className="inline-flex items-center rounded-md bg-slate-100 p-0.5">
            {([15, 30, 60] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onChangeRefreshSeconds(sec)}
                className={`px-2.5 py-1 text-xs font-medium rounded tabular-nums whitespace-nowrap transition-colors ${
                  refreshSeconds === sec
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Line Filter Tabs (only when station serves multiple lines) */}
      {station.lines.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto px-5 py-2.5 bg-slate-50/70 border-b border-slate-200">
          <button
            type="button"
            onClick={() => onSelectLineFilter(null)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
              lineFilter === null
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            All Lines
          </button>
          {station.lines.map((lineId) => {
            const meta = NJT_LINES[lineId];
            return (
              <button
                key={lineId}
                type="button"
                onClick={() => onSelectLineFilter(lineId)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  lineFilter === lineId
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                {meta.shortName}
              </button>
            );
          })}
        </div>
      )}

      {/* Demo Mode or Upstream Notice Banner */}
      {(source === 'demo' || notice) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
          <span>
            {notice ??
              'Running in live-ticking Demo Schedule Mode. Connect a free Transitland API key or NJ Transit RailData login on your phone for live trains.'}
          </span>
          <button
            type="button"
            onClick={onOpenSetupGuide}
            className="inline-flex items-center gap-1 font-semibold text-slate-900 hover:text-slate-700 whitespace-nowrap shrink-0"
          >
            Connect Live Feed
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div className="flex items-center justify-between gap-4 px-5 py-4 bg-red-50/60 border-b border-red-200 text-sm text-red-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-red-900 border border-red-200 hover:bg-red-50 whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Departure Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
              <th className="py-2.5 pl-5 pr-3">Train</th>
              <th className="py-2.5 px-3">Destination</th>
              <th className="py-2.5 px-3">Line</th>
              <th className="py-2.5 px-3 text-right">Scheduled</th>
              <th className="py-2.5 px-3 text-right">Track</th>
              <th className="py-2.5 px-3 text-right">Departs In</th>
              <th className="py-2.5 pl-3 pr-5 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {loading && departures.length === 0 ? (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i} className="h-[44px]">
                  <td colSpan={7} className="px-5 py-2.5">
                    <div className="h-4 w-full rounded bg-slate-100" />
                  </td>
                </tr>
              ))
            ) : departures.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-10 text-center">
                  <p className="text-sm text-slate-600">
                    No upcoming departures match the selected rail line at {station.name}.
                  </p>
                  {lineFilter && (
                    <button
                      type="button"
                      onClick={() => onSelectLineFilter(null)}
                      className="mt-3 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Show All Lines
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              departures.map((dep, idx) => {
                const onHud = idx < 3;
                return (
                  <tr
                    key={`${dep.trainId}-${dep.scheduledTime}-${idx}`}
                    className={`h-[44px] transition-colors hover:bg-slate-50 ${
                      onHud ? 'bg-slate-50/40' : ''
                    }`}
                  >
                    <td className="py-2.5 pl-5 pr-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      <span>#{dep.trainId}</span>
                      {onHud && (
                        <span className="ml-2 text-[11px] font-semibold text-emerald-700">
                          HUD {idx + 1}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900">
                        {dep.destination}
                      </div>
                      {dep.stopsPreview.length > 0 && (
                        <div className="text-xs text-slate-400 truncate max-w-[280px]">
                          {dep.stopsPreview.join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                      {dep.lineName}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs text-slate-700 text-right tabular-nums whitespace-nowrap">
                      {dep.scheduledTime}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs font-semibold text-slate-900 text-right tabular-nums whitespace-nowrap">
                      {dep.track === 'TBD' ? '--' : dep.track}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs font-semibold text-slate-900 text-right tabular-nums whitespace-nowrap">
                      {dep.status === 'CANCELLED'
                        ? '--'
                        : dep.minutesAway <= 0
                          ? 'Now'
                          : `${dep.minutesAway} min`}
                    </td>
                    <td
                      className={`py-2.5 pl-3 pr-5 text-xs text-right whitespace-nowrap ${getStatusClasses(
                        dep.status,
                      )}`}
                    >
                      {dep.status === 'DELAYED' && dep.delayMinutes
                        ? `Delayed +${dep.delayMinutes}m`
                        : dep.status === 'ON TIME'
                          ? 'On Time'
                          : dep.status === 'BOARDING'
                            ? 'Boarding'
                            : dep.status === 'ALL ABOARD'
                              ? 'All Aboard'
                              : dep.status === 'CANCELLED'
                                ? 'Cancelled'
                                : 'Standby'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
