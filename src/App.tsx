import { Loader2, LocateFixed, Menu, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DepartureBoard } from './components/DepartureBoard.tsx';
import { EvenG2HudSimulator } from './components/EvenG2HudSimulator.tsx';
import { EvenG2WidgetPreview } from './components/EvenG2WidgetPreview.tsx';
import { PayloadInspectorView } from './components/PayloadInspectorView.tsx';
import { SetupGuideView } from './components/SetupGuideView.tsx';
import { StationSidebar } from './components/StationSidebar.tsx';
import {
  formatDistanceMiles,
  type NearestStationMatch,
} from './data/njtStationCoords.ts';
import { STATION_BY_CODE } from './data/njtStations.ts';
import {
  getActiveProxyBaseUrl,
  hydrateSavedProxyUrl,
  loadStationDepartures,
  probeRuntimeStatus,
  restoreSavedEvenTransitSession,
  type RuntimeModeStatus,
} from './lib/clientTransitService.ts';
import { buildEvenG2HudFrame } from './lib/evenG2Hud.ts';
import { buildEvenG2WidgetPayload } from './lib/evenG2Widget.ts';
import {
  evenHubBridge,
  type BridgeConnectionState,
  type BridgeDispatchRecord,
  type G2GestureAction,
} from './lib/evenHubBridge.ts';
import { locateNearestNjtStation } from './lib/locationService.ts';
import {
  loadCommuterPreferences,
  saveCommuterPreferences,
  type CommuterPreferences,
} from './lib/storage.ts';
import { syncEvenG2WidgetConfig } from './lib/widgetSync.ts';
import type {
  DeparturesResponse,
  NjtSessionInfo,
  RailLineId,
} from './types/transit.ts';

type WorkspaceTab = 'hud' | 'widget' | 'payload' | 'guide';

export default function App() {
  const [prefs, setPrefs] = useState<CommuterPreferences>(() => loadCommuterPreferences());
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('hud');
  const [lineFilter, setLineFilter] = useState<RailLineId | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [backendStatus, setBackendStatus] = useState<RuntimeModeStatus | null>(null);
  const [njtSession, setNjtSession] = useState<NjtSessionInfo | null>(null);
  const [feed, setFeed] = useState<DeparturesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [gestureBanner, setGestureBanner] = useState<string | null>(null);
  const [dispatchLog, setDispatchLog] = useState<BridgeDispatchRecord[]>([]);
  const [clockTick, setClockTick] = useState(() => new Date());

  const [bridgeState, setBridgeState] = useState<BridgeConnectionState>(() =>
    evenHubBridge.getState(),
  );
  const [nearestMatch, setNearestMatch] = useState<NearestStationMatch | null>(null);
  const [nearestCoords, setNearestCoords] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [widgetFeed, setWidgetFeed] = useState<DeparturesResponse | null>(null);
  const [widgetLoading, setWidgetLoading] = useState(false);
  const [locatingNearest, setLocatingNearest] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const manualStationOverrideRef = useRef(false);
  const autoLocateStageRef = useRef<'none' | 'browser' | 'even'>('none');
  const savedKeyRestoredRef = useRef(false);
  const gestureTimeoutRef = useRef<number | null>(null);

  const activeStation = useMemo(() => {
    return STATION_BY_CODE.get(prefs.activeStation) ?? STATION_BY_CODE.get('NY')!;
  }, [prefs.activeStation]);

  // Dashboard widget defaults to nearest station (falling back to active station until GPS resolves)
  const widgetStation = useMemo(() => {
    if (prefs.widgetMode === 'pinned') {
      return STATION_BY_CODE.get(prefs.widgetPinnedStation) ?? activeStation;
    }
    return nearestMatch?.station ?? activeStation;
  }, [prefs.widgetMode, prefs.widgetPinnedStation, nearestMatch, activeStation]);

  // Keep Even App native widget storage synchronized for background Dashboard polling
  useEffect(() => {
    void syncEvenG2WidgetConfig({
      mode: prefs.widgetMode,
      nearestStationCode: nearestMatch?.station.code ?? activeStation.code,
      pinnedStationCode: prefs.widgetPinnedStation,
      coordinates: nearestCoords,
      sessionToken: njtSession?.sessionToken ?? null,
    });
  }, [
    prefs.widgetMode,
    prefs.widgetPinnedStation,
    nearestMatch?.station.code,
    nearestCoords,
    activeStation.code,
    njtSession?.sessionToken,
    bridgeState.isEvenWebView,
  ]);

  // Persist user preferences to localStorage
  useEffect(() => {
    saveCommuterPreferences(prefs);
  }, [prefs]);

  // Keep HUD clock fresh every 15 seconds
  useEffect(() => {
    const id = window.setInterval(() => setClockTick(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const refreshBackendStatus = useCallback(async () => {
    await hydrateSavedProxyUrl();
    const status = await probeRuntimeStatus();
    setBackendStatus(status);
    return status;
  }, []);

  // Probe whether a Cloudflare Worker / Express proxy is reachable or if running standalone inside .ehpk
  useEffect(() => {
    let cancelled = false;
    void hydrateSavedProxyUrl().then(() =>
      probeRuntimeStatus().then((status) => {
        if (!cancelled) setBackendStatus(status);
      }),
    );
    return () => {
      cancelled = true;
    };
  }, [bridgeState.isEvenWebView]);

  // Auto-restore Transitland API key saved in Even App's private per-app storage
  useEffect(() => {
    if (!backendStatus || !bridgeState.isEvenWebView) return;
    if (savedKeyRestoredRef.current || njtSession) return;
    savedKeyRestoredRef.current = true;

    let cancelled = false;
    void restoreSavedEvenTransitSession(backendStatus.backendAvailable).then((restored) => {
      if (cancelled || !restored) return;
      setNjtSession(restored);
      if (restored.provider === 'transitland') {
        setPrefs((prev) =>
          prev.refreshSeconds < 60 ? { ...prev, refreshSeconds: 60 } : prev,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [backendStatus, bridgeState.isEvenWebView, njtSession]);

  const flashHudBanner = useCallback((message: string) => {
    setGestureBanner(message);
    if (gestureTimeoutRef.current !== null) {
      window.clearTimeout(gestureTimeoutRef.current);
    }
    gestureTimeoutRef.current = window.setTimeout(() => {
      setGestureBanner(null);
    }, 2600);
  }, []);

  const fetchDepartures = useCallback(
    async (
      stationCode: string,
      selectedLine: RailLineId | null,
      sessionToken: string | null,
      backendAvailable: boolean,
      signal?: AbortSignal,
    ) => {
      setLoading(true);
      setError(null);
      const timeoutController = new AbortController();
      const timeoutId = window.setTimeout(() => timeoutController.abort(), 10_000);
      const onCallerAbort = () => timeoutController.abort();
      signal?.addEventListener('abort', onCallerAbort, { once: true });

      try {
        const result = await loadStationDepartures({
          stationCode,
          lineFilter: selectedLine,
          sessionToken,
          backendAvailable,
          signal: timeoutController.signal,
        });
        if (result.sessionExpired) {
          setNjtSession(null);
          flashHudBanner('SESSION EXPIRED');
        } else if (result.refreshedSessionToken) {
          const nextToken = result.refreshedSessionToken;
          setNjtSession((prev) =>
            prev && prev.sessionToken !== nextToken
              ? { ...prev, sessionToken: nextToken }
              : prev,
          );
        }
        setFeed(result.data);
      } catch (err) {
        if (signal?.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') {
          setError('Departure sync timed out. Tap to retry.');
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load NJ Transit departures.');
      } finally {
        window.clearTimeout(timeoutId);
        signal?.removeEventListener('abort', onCallerAbort);
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [flashHudBanner],
  );

  // Fetch departures once runtime mode is detected, on station/line/session change, and on interval
  useEffect(() => {
    if (!backendStatus) return;
    const controller = new AbortController();
    const token = njtSession?.sessionToken ?? null;
    void fetchDepartures(
      activeStation.code,
      lineFilter,
      token,
      backendStatus.backendAvailable,
      controller.signal,
    );

    const intervalId = window.setInterval(() => {
      void fetchDepartures(
        activeStation.code,
        lineFilter,
        token,
        backendStatus.backendAvailable,
      );
    }, prefs.refreshSeconds * 1000);

    const unsubResume = evenHubBridge.subscribeLifecycleResume(() => {
      setClockTick(new Date());
      void fetchDepartures(
        activeStation.code,
        lineFilter,
        token,
        backendStatus.backendAvailable,
      );
    });

    return () => {
      controller.abort();
      window.clearInterval(intervalId);
      unsubResume();
    };
  }, [
    backendStatus,
    activeStation.code,
    lineFilter,
    njtSession?.sessionToken,
    prefs.refreshSeconds,
    fetchDepartures,
  ]);

  const handleLocateNearest = useCallback(
    async (options?: { isAuto?: boolean }) => {
      const isAuto = Boolean(options?.isAuto);
      if (isAuto && manualStationOverrideRef.current) return;

      if (!isAuto) {
        // Explicit user tap re-enables nearest mode until the user manually switches again
        manualStationOverrideRef.current = false;
      }

      setLocatingNearest(true);
      setLocationError(null);
      try {
        const result = await locateNearestNjtStation({ highAccuracy: !isAuto });
        if (!result.ok) {
          if (!isAuto) {
            setLocationError(result.error);
          }
          return;
        }

        setNearestMatch(result.match);
        setNearestCoords(result.coordinates);

        // Never override if the user manually picked a station while GPS was resolving
        if (isAuto && manualStationOverrideRef.current) {
          return;
        }

        setLineFilter(null);
        setPrefs((prev) => ({
          ...prev,
          activeStation: result.match.station.code,
        }));
        const distLabel = formatDistanceMiles(result.match.distanceMiles).toUpperCase();
        flashHudBanner(`NEAREST: ${result.match.station.hudName} (${distLabel})`);
      } finally {
        setLocatingNearest(false);
      }
    },
    [flashHudBanner],
  );

  // Auto-switch to nearest station on app launch when enabled (and retry via native bridge if Flutter injects late)
  useEffect(() => {
    if (!prefs.autoNearestOnLaunch) return;
    if (manualStationOverrideRef.current) return;

    const targetStage: 'browser' | 'even' = bridgeState.isEvenWebView ? 'even' : 'browser';
    if (autoLocateStageRef.current === 'even') return;
    if (autoLocateStageRef.current === targetStage) return;

    autoLocateStageRef.current = targetStage;
    void handleLocateNearest({ isAuto: true });
  }, [prefs.autoNearestOnLaunch, bridgeState.isEvenWebView, handleLocateNearest]);

  const handleSelectStation = useCallback((code: string) => {
    manualStationOverrideRef.current = true;
    setLineFilter(null);
    setPrefs((prev) => ({ ...prev, activeStation: code }));
  }, []);

  const handleToggleFavorite = useCallback((code: string) => {
    setPrefs((prev) => {
      const exists = prev.favorites.includes(code);
      const nextFavorites = exists
        ? prev.favorites.filter((c) => c !== code)
        : [...prev.favorites, code];
      return { ...prev, favorites: nextFavorites };
    });
  }, []);

  const handleGesture = useCallback(
    (gesture: G2GestureAction) => {
      if (gesture === 'swipe_up' || gesture === 'swipe_down') {
        const favs = prefs.favorites;
        if (favs.length === 0) {
          flashHudBanner('NO FAVORITES PINNED');
          return;
        }
        const currentIdx = favs.indexOf(activeStation.code);
        let nextIdx = 0;
        if (currentIdx === -1) {
          nextIdx = 0;
        } else if (gesture === 'swipe_down') {
          nextIdx = (currentIdx + 1) % favs.length;
        } else {
          nextIdx = (currentIdx - 1 + favs.length) % favs.length;
        }
        const nextCode = favs[nextIdx];
        const nextStation = STATION_BY_CODE.get(nextCode);
        manualStationOverrideRef.current = true;
        setLineFilter(null);
        setPrefs((prev) => ({ ...prev, activeStation: nextCode }));
        flashHudBanner(`SWITCHED TO ${nextStation?.hudName ?? nextCode}`);
        return;
      }

      if (gesture === 'single_tap') {
        void fetchDepartures(
          activeStation.code,
          lineFilter,
          njtSession?.sessionToken ?? null,
          backendStatus?.backendAvailable ?? false,
        );
        flashHudBanner('SYNCED WITH NJ TRANSIT');
        return;
      }

      if (gesture === 'double_tap') {
        // Required by Even Hub review guidelines: root-page double-tap triggers
        // native exit confirmation dialog via bridge.shutDownPageContainer(1).
        if (evenHubBridge.isRunningInEvenHubWebView()) {
          void evenHubBridge.requestSystemExit();
        } else {
          flashHudBanner('EXIT DIALOG (G2 SYSTEM)');
        }
        return;
      }

      if (gesture === 'long_press') {
        const availableLines = activeStation.lines;
        if (availableLines.length <= 1) {
          flashHudBanner(`${availableLines[0] ?? 'SINGLE'} LINE STATION`);
          return;
        }
        if (lineFilter === null) {
          setLineFilter(availableLines[0]);
          flashHudBanner(`FILTER: ${availableLines[0]} LINE`);
        } else {
          const idx = availableLines.indexOf(lineFilter);
          if (idx === -1 || idx === availableLines.length - 1) {
            setLineFilter(null);
            flashHudBanner('FILTER: ALL LINES');
          } else {
            const nextLine = availableLines[idx + 1];
            setLineFilter(nextLine);
            flashHudBanner(`FILTER: ${nextLine} LINE`);
          }
        }
      }
    },
    [
      prefs.favorites,
      activeStation,
      lineFilter,
      njtSession?.sessionToken,
      backendStatus?.backendAvailable,
      fetchDepartures,
      flashHudBanner,
    ],
  );

  const handleStepBrightness = useCallback(() => {
    setPrefs((prev) => {
      const nextBrightness = ((prev.brightnessLevel % 4) + 1) as 1 | 2 | 3 | 4;
      flashHudBanner(`OPTICAL BRIGHTNESS ${nextBrightness}/4`);
      return { ...prev, brightnessLevel: nextBrightness };
    });
  }, [flashHudBanner]);

  // Subscribe to physical Even G2 hardware temple/R1 events when in Even Hub WebView
  useEffect(() => {
    return evenHubBridge.subscribeHardwareGestures(handleGesture);
  }, [handleGesture]);

  // Keyboard shortcuts for desktop testing
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        handleGesture('swipe_up');
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        handleGesture('swipe_down');
      } else if (event.key.toLowerCase() === 'r') {
        handleGesture('single_tap');
      } else if (event.key.toLowerCase() === 'l') {
        handleGesture('long_press');
      } else if (event.key.toLowerCase() === 'b') {
        handleStepBrightness();
      } else if (event.key === 'Escape') {
        handleGesture('double_tap');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleGesture, handleStepBrightness]);

  // Subscribe to Even Hub SDK connection state & dispatch events
  useEffect(() => {
    const unsubState = evenHubBridge.subscribeState(setBridgeState);
    const unsubDispatch = evenHubBridge.subscribeDispatches((record) => {
      setDispatchLog((prev) => [record, ...prev].slice(0, 12));
    });
    return () => {
      unsubState();
      unsubDispatch();
    };
  }, []);

  const hudFrame = useMemo(() => {
    const favIndex = prefs.favorites.indexOf(activeStation.code);
    const activeProvider =
      feed?.provider ?? njtSession?.provider ?? backendStatus?.provider ?? 'demo';
    return buildEvenG2HudFrame({
      station: activeStation,
      departures: feed?.station.code === activeStation.code ? feed.departures : [],
      lineFilter,
      source: feed?.source ?? (njtSession ? 'live' : backendStatus?.mode ?? 'demo'),
      provider: activeProvider,
      favoriteIndex: favIndex,
      favoriteTotal: prefs.favorites.length,
      brightnessLevel: prefs.brightnessLevel,
      loading,
      gestureBanner,
      now: clockTick,
    });
  }, [
    activeStation,
    feed,
    lineFilter,
    njtSession,
    backendStatus?.mode,
    backendStatus?.provider,
    prefs.favorites,
    prefs.brightnessLevel,
    loading,
    gestureBanner,
    clockTick,
  ]);

  // Load dedicated unfiltered departures for the widget preview when its target station
  // differs from the active HUD station (e.g., HUD is browsing another stop while widget tracks nearest)
  const refreshWidgetDepartures = useCallback(async () => {
    if (!backendStatus) return;
    setWidgetLoading(true);
    try {
      const result = await loadStationDepartures({
        stationCode: widgetStation.code,
        lineFilter: null,
        sessionToken: njtSession?.sessionToken ?? null,
        backendAvailable: backendStatus.backendAvailable,
      });
      setWidgetFeed(result.data);
    } catch {
      // Preview falls back cleanly to active feed or empty state
    } finally {
      setWidgetLoading(false);
    }
  }, [backendStatus, widgetStation.code, njtSession?.sessionToken]);

  useEffect(() => {
    if (activeTab !== 'widget' || !backendStatus) return;
    if (feed?.station.code === widgetStation.code && lineFilter === null) {
      setWidgetFeed(feed);
      return;
    }
    void refreshWidgetDepartures();
  }, [activeTab, backendStatus, widgetStation.code, feed, lineFilter, refreshWidgetDepartures]);

  const widgetPayload = useMemo(() => {
    const matchingFeed =
      widgetFeed?.station.code === widgetStation.code
        ? widgetFeed
        : feed?.station.code === widgetStation.code && lineFilter === null
          ? feed
          : null;
    const activeProvider =
      matchingFeed?.provider ?? njtSession?.provider ?? backendStatus?.provider ?? 'demo';
    return buildEvenG2WidgetPayload({
      station: widgetStation,
      departures: matchingFeed?.departures ?? [],
      source: matchingFeed?.source ?? (njtSession ? 'live' : backendStatus?.mode ?? 'demo'),
      provider: activeProvider,
      mode: prefs.widgetMode,
      distanceMiles:
        prefs.widgetMode === 'nearest' &&
        nearestMatch?.station.code === widgetStation.code
          ? nearestMatch.distanceMiles
          : null,
      now: clockTick,
    });
  }, [
    widgetFeed,
    feed,
    lineFilter,
    widgetStation,
    njtSession,
    backendStatus?.mode,
    backendStatus?.provider,
    prefs.widgetMode,
    nearestMatch,
    clockTick,
  ]);

  // Push updated HUD frame to Even Hub bridge (and record in Payload Inspector)
  useEffect(() => {
    void evenHubBridge.dispatchFrame(hudFrame).catch(() => {
      // Errors are surfaced via bridgeState and dispatchLog
    });
  }, [hudFrame]);

  const appUrl =
    backendStatus?.appUrl ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://your-app-url.run.app');

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      {/* Left Navigation Sidebar (Nearest Station + Favorites + Full NJ Transit Rail Directory) */}
      <StationSidebar
        activeStationCode={activeStation.code}
        favoriteCodes={prefs.favorites}
        nearestMatch={nearestMatch}
        locatingNearest={locatingNearest}
        locationError={locationError}
        autoNearestOnLaunch={prefs.autoNearestOnLaunch}
        onSelectStation={handleSelectStation}
        onToggleFavorite={handleToggleFavorite}
        onLocateNearest={() => void handleLocateNearest({ isAuto: false })}
        onToggleAutoNearest={(enabled) =>
          setPrefs((prev) => ({ ...prev, autoNearestOnLaunch: enabled }))
        }
        mobileOpen={mobileDrawerOpen}
        onCloseMobile={() => setMobileDrawerOpen(false)}
      />

      {/* Right Main Column */}
      <div className="flex flex-1 min-w-0 flex-col">
        {/* Top Bar Contract: Single Row, 3 Clean Zones */}
        <header className="sticky top-0 z-30 flex h-[60px] items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          {/* Zone 1: Contextual Breadcrumb & Mobile Drawer Trigger */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open NJ Transit station directory"
              className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 shrink-0"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap">
                NJ Transit
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">
                {activeStation.name}
              </span>
              <span className="font-mono text-xs text-slate-500 whitespace-nowrap shrink-0">
                {activeStation.code}
              </span>
              {nearestMatch?.station.code === activeStation.code && (
                <span className="hidden md:inline font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                  · {formatDistanceMiles(nearestMatch.distanceMiles)}
                </span>
              )}
            </div>
          </div>

          {/* Zone 2: Primary View Navigation */}
          <nav
            aria-label="Workspace Views"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {(
              [
                { id: 'hud', label: 'HUD & Departures' },
                { id: 'widget', label: 'Dashboard Widget' },
                { id: 'payload', label: 'Even Hub Payload' },
                { id: 'guide', label: 'Account & Setup' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  activeTab === tab.id
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Nearest Station & Refresh Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleLocateNearest({ isAuto: false })}
              disabled={locatingNearest}
              aria-label="Switch to nearest NJ Transit station"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
            >
              {locatingNearest ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LocateFixed className="h-3.5 w-3.5 text-slate-500" />
              )}
              <span className="hidden sm:inline">Nearest</span>
            </button>
            <button
              type="button"
              onClick={() => handleGesture('single_tap')}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 sm:px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh Feed</span>
              <span className="sm:hidden">Sync</span>
            </button>
          </div>
        </header>

        {/* Mobile View Switcher (keeps top bar 1-row while remaining accessible on phone WebView) */}
        <div className="flex md:hidden items-center gap-1 border-b border-slate-200 bg-white px-4 py-2 overflow-x-auto">
          {(
            [
              { id: 'hud', label: 'HUD & Departures' },
              { id: 'widget', label: 'Dashboard Widget' },
              { id: 'payload', label: 'Even Hub Payload' },
              { id: 'guide', label: 'Account & Setup' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                activeTab === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Main Viewport Content */}
        <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 py-6 sm:px-8 sm:py-8">
          {activeTab === 'hud' && (
            <div className="space-y-6">
              <EvenG2HudSimulator
                frame={hudFrame}
                loading={loading}
                brightnessLevel={prefs.brightnessLevel}
                lensBackdrop={prefs.lensBackdrop}
                bridgeState={bridgeState}
                onTriggerGesture={handleGesture}
                onStepBrightness={handleStepBrightness}
                onForcePushToGlasses={() => {
                  void evenHubBridge.forcePushToGlasses(hudFrame);
                  flashHudBanner('PUSHED TO EVEN G2');
                }}
                onToggleBackdrop={() =>
                  setPrefs((prev) => ({
                    ...prev,
                    lensBackdrop:
                      prev.lensBackdrop === 'platform' ? 'optical_dark' : 'platform',
                  }))
                }
              />

              <DepartureBoard
                station={activeStation}
                departures={feed?.station.code === activeStation.code ? feed.departures : []}
                source={feed?.source ?? (njtSession ? 'live' : backendStatus?.mode ?? 'demo')}
                provider={
                  feed?.provider ?? njtSession?.provider ?? backendStatus?.provider ?? 'demo'
                }
                updatedAt={feed?.updatedAt ?? null}
                notice={feed?.notice}
                loading={loading}
                error={error}
                lineFilter={lineFilter}
                refreshSeconds={prefs.refreshSeconds}
                isFavorite={prefs.favorites.includes(activeStation.code)}
                onSelectLineFilter={setLineFilter}
                onChangeRefreshSeconds={(sec) =>
                  setPrefs((prev) => ({ ...prev, refreshSeconds: sec }))
                }
                onToggleFavorite={() => handleToggleFavorite(activeStation.code)}
                onRetry={() =>
                  void fetchDepartures(
                    activeStation.code,
                    lineFilter,
                    njtSession?.sessionToken ?? null,
                    backendStatus?.backendAvailable ?? false,
                  )
                }
                onOpenSetupGuide={() => setActiveTab('guide')}
              />
            </div>
          )}

          {activeTab === 'widget' && (
            <EvenG2WidgetPreview
              payload={widgetPayload}
              widgetStation={widgetStation}
              activeStation={activeStation}
              widgetMode={prefs.widgetMode}
              nearestMatch={nearestMatch}
              nearestCoords={nearestCoords}
              locatingNearest={locatingNearest}
              loading={loading || widgetLoading}
              lensBackdrop={prefs.lensBackdrop}
              favoriteCodes={prefs.favorites}
              proxyBaseUrl={getActiveProxyBaseUrl()}
              hasWorkerAuth={Boolean(
                njtSession?.sessionToken && !njtSession.sessionToken.startsWith('local_'),
              )}
              isEvenWebView={bridgeState.isEvenWebView}
              onChangeWidgetMode={(mode) =>
                setPrefs((prev) => ({
                  ...prev,
                  widgetMode: mode,
                  ...(mode === 'pinned'
                    ? { widgetPinnedStation: prev.widgetPinnedStation || activeStation.code }
                    : {}),
                }))
              }
              onPinStation={(code) =>
                setPrefs((prev) => ({
                  ...prev,
                  widgetMode: 'pinned',
                  widgetPinnedStation: code,
                }))
              }
              onLocateNearest={() => void handleLocateNearest({ isAuto: false })}
              onRefreshWidget={() => {
                if (widgetStation.code === activeStation.code && lineFilter === null) {
                  void fetchDepartures(
                    activeStation.code,
                    null,
                    njtSession?.sessionToken ?? null,
                    backendStatus?.backendAvailable ?? false,
                  );
                } else {
                  void refreshWidgetDepartures();
                }
              }}
              onToggleBackdrop={() =>
                setPrefs((prev) => ({
                  ...prev,
                  lensBackdrop:
                    prev.lensBackdrop === 'platform' ? 'optical_dark' : 'platform',
                }))
              }
            />
          )}

          {activeTab === 'payload' && (
            <PayloadInspectorView
              frame={hudFrame}
              dispatchLog={dispatchLog}
              appUrl={appUrl}
            />
          )}

          {activeTab === 'guide' && (
            <SetupGuideView
              backendStatus={backendStatus}
              activeStationCode={activeStation.code}
              session={njtSession}
              onRefreshProxyStatus={refreshBackendStatus}
              onConnected={(nextSession) => {
                setNjtSession(nextSession);
                if (nextSession.provider === 'transitland') {
                  setPrefs((prev) => ({ ...prev, refreshSeconds: 60 }));
                }
                setActiveTab('hud');
                flashHudBanner(
                  nextSession.provider === 'transitland'
                    ? 'TRANSITLAND CONNECTED'
                    : 'NJT LIVE CONNECTED',
                );
              }}
              onDisconnected={() => {
                setNjtSession(null);
                flashHudBanner('SWITCHED TO DEMO FEED');
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
