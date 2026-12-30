import {
  Check,
  Copy,
  Eye,
  Grid,
  Loader2,
  LocateFixed,
  Pin,
  RefreshCw,
} from 'lucide-react';
import { useState } from 'react';
import platformPovImage from '../assets/images/njt_platform_pov_1798573713532.jpg';
import {
  formatDistanceMiles,
  type NearestStationMatch,
} from '../data/njtStationCoords.ts';
import { NJT_LINES, STATION_BY_CODE } from '../data/njtStations.ts';
import {
  EVEN_G2_WIDGET_LAYOUT,
  WIDGET_CARD_HEIGHT,
  WIDGET_CARD_WIDTH,
  WIDGET_DEFAULT_ENDPOINT,
  WIDGET_EXPANDED_HEIGHT,
  WIDGET_EXPANDED_WIDTH,
  WIDGET_STORAGE_KEYS,
  type EvenG2WidgetPayload,
  type WidgetStationMode,
  type WidgetTextContainer,
} from '../lib/evenG2Widget.ts';
import type { LensBackdropMode } from '../lib/storage.ts';
import type { NjtStation } from '../types/transit.ts';

interface EvenG2WidgetPreviewProps {
  payload: EvenG2WidgetPayload;
  widgetStation: NjtStation;
  activeStation: NjtStation;
  widgetMode: WidgetStationMode;
  nearestMatch: NearestStationMatch | null;
  nearestCoords: { latitude: number; longitude: number } | null;
  locatingNearest: boolean;
  loading: boolean;
  lensBackdrop: LensBackdropMode;
  favoriteCodes: string[];
  proxyBaseUrl: string;
  hasWorkerAuth: boolean;
  isEvenWebView: boolean;
  onChangeWidgetMode: (mode: WidgetStationMode) => void;
  onPinStation: (stationCode: string) => void;
  onLocateNearest: () => void;
  onRefreshWidget: () => void;
  onToggleBackdrop: () => void;
}

function getBorderColorClass(borderColor: number): string {
  if (borderColor >= 11) return 'border-[#4BF28A]/85';
  if (borderColor >= 8) return 'border-[#38E57C]/60';
  if (borderColor >= 6) return 'border-[#38E57C]/42';
  return 'border-[#38E57C]/28';
}

function getTextBrightnessClass(textColor: number): string {
  if (textColor >= 4) return 'g2-phosphor-high';
  if (textColor === 3) return 'g2-phosphor-mid';
  return 'g2-phosphor-low';
}

function resolveContainerContent(
  container: WidgetTextContainer,
  payload: EvenG2WidgetPayload,
): string {
  const key = container.containerName as keyof EvenG2WidgetPayload;
  const bound = payload[key];
  return typeof bound === 'string' ? bound : container.content;
}

function WidgetWaveguideCanvas(props: {
  title: string;
  dimensionsLabel: string;
  widthPx: number;
  heightPx: number;
  containers: WidgetTextContainer[];
  payload: EvenG2WidgetPayload;
  lensBackdrop: LensBackdropMode;
  showBounds: boolean;
  imgFailed: boolean;
  onImgError: () => void;
}) {
  const {
    title,
    dimensionsLabel,
    widthPx,
    heightPx,
    containers,
    payload,
    lensBackdrop,
    showBounds,
    imgFailed,
    onImgError,
  } = props;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span className="font-medium text-slate-200">{title}</span>
        <span className="font-mono tabular-nums">
          {dimensionsLabel} · {containers.length} containers
        </span>
      </div>

      <div
        style={{ aspectRatio: `${widthPx} / ${heightPx}` }}
        className="relative w-full overflow-hidden rounded-lg border border-slate-700/80 bg-[#050907] shadow-[inset_0_0_40px_rgba(0,0,0,0.85)]"
      >
        {lensBackdrop === 'platform' && !imgFailed ? (
          <>
            <img
              src={platformPovImage}
              alt="Commuter point of view looking down an NJ Transit station platform"
              referrerPolicy="no-referrer"
              onError={onImgError}
              className="absolute inset-0 h-full w-full object-cover opacity-45 scale-[1.02] blur-[1px]"
            />
            <div
              className="absolute inset-0 bg-gradient-to-b from-[#040906]/85 via-[#040906]/75 to-[#040906]/88"
              aria-hidden="true"
            />
          </>
        ) : (
          <div
            className="absolute inset-0 bg-gradient-to-b from-[#070D09] via-[#050A07] to-[#040806]"
            aria-hidden="true"
          />
        )}

        <div
          className="g2-waveguide-grid pointer-events-none absolute inset-0"
          aria-hidden="true"
        />

        <div className="relative z-10 h-full w-full p-2 sm:p-3">
          <div className="relative h-full w-full">
            {containers.map((container) => {
              const content = resolveContainerContent(container, payload);
              const lines = content.split('\n');
              return (
                <div
                  key={container.containerID}
                  style={{
                    left: `${(container.xPosition / widthPx) * 100}%`,
                    top: `${(container.yPosition / heightPx) * 100}%`,
                    width: `${(container.width / widthPx) * 100}%`,
                    height: `${(container.height / heightPx) * 100}%`,
                  }}
                  className={`absolute overflow-hidden rounded-[4px] border bg-[#050D08]/35 px-1.5 py-1 ${getBorderColorClass(
                    container.borderColor,
                  )} ${
                    showBounds
                      ? 'outline outline-1 outline-dashed outline-[#6EFFA6]'
                      : ''
                  }`}
                >
                  {showBounds && (
                    <span className="pointer-events-none absolute right-1 top-0.5 font-mono text-[8px] text-[#6EFFA6]/90 bg-[#050D08]/90 px-1 rounded">
                      #{container.containerID} {container.containerName}
                    </span>
                  )}

                  <div
                    className={`flex h-full flex-col justify-start font-sans text-[9px] sm:text-[11px] lg:text-[12px] leading-[1.34] tracking-tight font-medium ${getTextBrightnessClass(
                      container.textColor,
                    )}`}
                  >
                    {lines.map((line, idx) => (
                      <div
                        key={idx}
                        className="truncate whitespace-pre tabular-nums"
                      >
                        {line || '\u00A0'}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function EvenG2WidgetPreview({
  payload,
  widgetStation,
  activeStation,
  widgetMode,
  nearestMatch,
  nearestCoords,
  locatingNearest,
  loading,
  lensBackdrop,
  favoriteCodes,
  proxyBaseUrl,
  hasWorkerAuth,
  isEvenWebView,
  onChangeWidgetMode,
  onPinStation,
  onLocateNearest,
  onRefreshWidget,
  onToggleBackdrop,
}: EvenG2WidgetPreviewProps) {
  const [showBounds, setShowBounds] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  const widgetEndpointBase = proxyBaseUrl
    ? `${proxyBaseUrl.replace(/\/+$/, '')}/api/njtransit/widget`
    : WIDGET_DEFAULT_ENDPOINT;

  const queryParams = new URLSearchParams({
    mode: widgetMode,
    station: widgetStation.code,
  });
  if (widgetMode === 'nearest' && nearestCoords) {
    queryParams.set('lat', nearestCoords.latitude.toFixed(4));
    queryParams.set('lng', nearestCoords.longitude.toFixed(4));
  }
  const fullPollUrl = `${widgetEndpointBase}?${queryParams.toString()}`;
  const payloadJson = JSON.stringify(payload, null, 2);

  const handleCopyPayload = async () => {
    try {
      await navigator.clipboard.writeText(payloadJson);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="space-y-6">
      {/* Even G2 Dashboard Widget Preview Card */}
      <section
        aria-label="Even G2 Dashboard Widget Preview"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Even G2 Dashboard Widget Preview
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Card (352 × 288) &amp; Expanded (576 × 288) views · Next train on each line at{' '}
              <span className="font-medium text-slate-700">{widgetStation.name}</span>
              {widgetMode === 'nearest' && nearestMatch
                ? ` (${formatDistanceMiles(nearestMatch.distanceMiles)})`
                : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRefreshWidget}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Sync
            </button>
            <button
              type="button"
              onClick={onToggleBackdrop}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Eye className="h-3.5 w-3.5 text-slate-500" />
              {lensBackdrop === 'platform' ? 'Platform POV' : 'Optical Dark'}
            </button>
            <button
              type="button"
              onClick={() => setShowBounds((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                showBounds
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Grid className="h-3.5 w-3.5" />
              Container IDs
            </button>
          </div>
        </div>

        {/* Widget Mode Bar: Nearest Station (Default) vs Pinned Station */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 px-5 py-3 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600">Widget Station:</span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => onChangeWidgetMode('nearest')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  widgetMode === 'nearest'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LocateFixed className="h-3.5 w-3.5" />
                Nearest (Default)
              </button>
              <button
                type="button"
                onClick={() => onChangeWidgetMode('pinned')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  widgetMode === 'pinned'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Pin className="h-3.5 w-3.5" />
                Pinned Station
              </button>
            </div>
          </div>

          {widgetMode === 'nearest' ? (
            <button
              type="button"
              onClick={onLocateNearest}
              disabled={locatingNearest}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
            >
              {locatingNearest ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LocateFixed className="h-3.5 w-3.5 text-slate-500" />
              )}
              Update Nearest GPS
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Pinned dashboard widget station"
                value={widgetStation.code}
                onChange={(e) => onPinStation(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
              >
                {Array.from(
                  new Set([widgetStation.code, activeStation.code, ...favoriteCodes]),
                ).map((code) => {
                  const st = STATION_BY_CODE.get(code);
                  if (!st) return null;
                  return (
                    <option key={code} value={code}>
                      {st.name} ({st.code})
                    </option>
                  );
                })}
              </select>
              {activeStation.code !== widgetStation.code && (
                <button
                  type="button"
                  onClick={() => onPinStation(activeStation.code)}
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Use {activeStation.hudName}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Dual Optical Waveguide Preview: Card (352x288) + Expanded (576x288) */}
        <div className="bg-[#0B0F14] px-4 py-6 sm:px-8 sm:py-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
            <div className="lg:col-span-5">
              <WidgetWaveguideCanvas
                title="Dashboard Card View"
                dimensionsLabel="352 × 288 px"
                widthPx={WIDGET_CARD_WIDTH}
                heightPx={WIDGET_CARD_HEIGHT}
                containers={EVEN_G2_WIDGET_LAYOUT.card.textObject}
                payload={payload}
                lensBackdrop={lensBackdrop}
                showBounds={showBounds}
                imgFailed={imgFailed}
                onImgError={() => setImgFailed(true)}
              />
            </div>

            <div className="lg:col-span-7">
              <WidgetWaveguideCanvas
                title="Dashboard Expanded View"
                dimensionsLabel="576 × 288 px"
                widthPx={WIDGET_EXPANDED_WIDTH}
                heightPx={WIDGET_EXPANDED_HEIGHT}
                containers={EVEN_G2_WIDGET_LAYOUT.expanded.textObject}
                payload={payload}
                lensBackdrop={lensBackdrop}
                showBounds={showBounds}
                imgFailed={imgFailed}
                onImgError={() => setImgFailed(true)}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Next Train on Each Line Summary Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            Next Train per Line at {widgetStation.name} ({widgetStation.code})
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {widgetStation.lines.length > 1
              ? `Multi-line station: displays the earliest upcoming train on each of the ${widgetStation.lines.length} served rail lines.`
              : `Single-line station (${NJT_LINES[widgetStation.lines[0]].name}): displays the next upcoming train in each active direction.`}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pl-5 pr-3 font-medium">Line</th>
                <th className="py-2.5 px-3 font-medium">Destination</th>
                <th className="py-2.5 px-3 font-medium">Track</th>
                <th className="py-2.5 px-3 font-medium">Departs In</th>
                <th className="py-2.5 px-3 font-medium">Scheduled</th>
                <th className="py-2.5 pl-3 pr-5 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payload.rows.map((row, idx) => (
                <tr key={`${row.lineId}-${row.trainId || idx}`} className="h-[42px]">
                  <td className="py-2 pl-5 pr-3">
                    <span
                      className="inline-flex items-center rounded px-2 py-0.5 font-mono text-[11px] font-semibold text-white"
                      style={{ backgroundColor: NJT_LINES[row.lineId].accentHex }}
                    >
                      {row.lineCode}
                    </span>
                  </td>
                  <td className="py-2 px-3 font-medium text-slate-900">
                    {row.destination}
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-700">{row.track}</td>
                  <td className="py-2 px-3 font-mono font-semibold text-slate-900 tabular-nums">
                    {row.countdown}
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-600 tabular-nums">
                    {row.scheduledTime}
                  </td>
                  <td className="py-2 pl-3 pr-5 text-right font-mono text-slate-700">
                    {row.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Even Hub Background Widget Sync Diagnostics */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Even Hub Widget Sync &amp; Manifest Payload
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Even App polls <code className="font-mono text-slate-700">widget/manifest.json</code> every 60s using native storage bindings ({isEvenWebView ? 'Even App Native Storage active' : 'Browser Preview mode'}).
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyPayload}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {copiedJson ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copied JSON
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-slate-500" />
                Copy Widget JSON
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 px-5 py-4 border-b border-slate-200 bg-slate-50/70 text-xs">
          <div>
            <div className="font-semibold text-slate-700 mb-1">Active Poll URL</div>
            <div className="font-mono text-[11px] text-slate-600 break-all bg-white border border-slate-200 rounded-md px-2.5 py-2">
              {fullPollUrl}
            </div>
          </div>
          <div>
            <div className="font-semibold text-slate-700 mb-1">Synced Storage Bindings</div>
            <div className="font-mono text-[11px] text-slate-600 bg-white border border-slate-200 rounded-md px-2.5 py-2 space-y-0.5">
              <div>{WIDGET_STORAGE_KEYS.mode} = {widgetMode}</div>
              <div>{WIDGET_STORAGE_KEYS.station} = {widgetStation.code}</div>
              <div>
                {WIDGET_STORAGE_KEYS.lat}/{WIDGET_STORAGE_KEYS.lng} ={' '}
                {widgetMode === 'nearest' && nearestCoords
                  ? `${nearestCoords.latitude.toFixed(4)}, ${nearestCoords.longitude.toFixed(4)}`
                  : '(fallback to station)'}
              </div>
              <div>
                {WIDGET_STORAGE_KEYS.auth} = {hasWorkerAuth ? 'Bearer ••••••••' : '(none / demo or worker secret)'}
              </div>
            </div>
          </div>
        </div>

        <pre className="overflow-x-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-200 max-h-[340px]">
          <code>{payloadJson}</code>
        </pre>
      </section>
    </div>
  );
}
