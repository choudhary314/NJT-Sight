import {
  ChevronDown,
  ChevronUp,
  Eye,
  Grid,
  Layers,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { useState } from 'react';
import platformPovImage from '../assets/images/njt_platform_pov_1798573713532.jpg';
import type { EvenG2HudFrame } from '../lib/evenG2Hud.ts';
import type {
  BridgeConnectionState,
  G2GestureAction,
} from '../lib/evenHubBridge.ts';
import type { LensBackdropMode } from '../lib/storage.ts';

const PLATFORM_POV_IMAGE = platformPovImage;

interface EvenG2HudSimulatorProps {
  frame: EvenG2HudFrame;
  loading: boolean;
  brightnessLevel: 1 | 2 | 3 | 4;
  lensBackdrop: LensBackdropMode;
  bridgeState: BridgeConnectionState;
  onTriggerGesture: (gesture: G2GestureAction) => void;
  onForcePushToGlasses: () => void;
  onToggleBackdrop: () => void;
}

const BRIGHTNESS_OPACITY: Record<1 | 2 | 3 | 4, string> = {
  1: 'opacity-55',
  2: 'opacity-72',
  3: 'opacity-88',
  4: 'opacity-100',
};

export function EvenG2HudSimulator({
  frame,
  loading,
  brightnessLevel,
  lensBackdrop,
  bridgeState,
  onTriggerGesture,
  onForcePushToGlasses,
  onToggleBackdrop,
}: EvenG2HudSimulatorProps) {
  const [showContainerBounds, setShowContainerBounds] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <section
      aria-label="Even G2 576 by 288 Optical HUD Simulator"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Instrument Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Even G2 Optical HUD Preview
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            576 × 288 px · 4-bit monochrome green · {frame.payloadBytes} bytes ·{' '}
            {bridgeState.isEvenWebView ? bridgeState.lastStatus : 'Browser Simulator'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {bridgeState.isEvenWebView && (
            <button
              type="button"
              onClick={onForcePushToGlasses}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-900 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Push to G2
            </button>
          )}
          <button
            type="button"
            onClick={onToggleBackdrop}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 transition-colors"
          >
            <Eye className="h-3.5 w-3.5 text-slate-500" />
            {lensBackdrop === 'platform' ? 'Platform POV' : 'Optical Dark'}
          </button>
          <button
            type="button"
            onClick={() => setShowContainerBounds((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              showContainerBounds
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Grid className="h-3.5 w-3.5" />
            Container Bounds
          </button>
        </div>
      </div>

      {/* Optical Waveguide Hardware Casing */}
      <div className="bg-[#0B0F14] px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[740px]">
          {/* Exact 2:1 (576x288) Waveguide Lens Viewport */}
          <div className="relative aspect-[2/1] w-full overflow-hidden rounded-lg border border-slate-700/80 bg-[#050907] shadow-[inset_0_0_40px_rgba(0,0,0,0.85)]">
            {/* Optional Commuter Platform Through-the-Lens Backdrop */}
            {lensBackdrop === 'platform' && !imgFailed ? (
              <>
                <img
                  src={PLATFORM_POV_IMAGE}
                  alt="Commuter point of view looking down an NJ Transit station platform"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="absolute inset-0 h-full w-full object-cover opacity-55 scale-[1.02] blur-[1px]"
                />
                <div
                  className="absolute inset-0 bg-gradient-to-b from-[#040906]/82 via-[#040906]/68 to-[#040906]/84"
                  aria-hidden="true"
                />
              </>
            ) : (
              <div
                className="absolute inset-0 bg-gradient-to-b from-[#070D09] via-[#050A07] to-[#040806]"
                aria-hidden="true"
              />
            )}

            {/* Micro-LED Waveguide Pixel Matrix */}
            <div className="g2-waveguide-grid pointer-events-none absolute inset-0" aria-hidden="true" />

            {/* 576x288 Container Stack */}
            <div
              className={`relative z-10 flex h-full flex-col justify-between p-4 sm:p-6 font-mono transition-opacity duration-150 ${BRIGHTNESS_OPACITY[brightnessLevel]}`}
            >
              {/* Container 1: njt-header (y: 0..48) */}
              <div
                className={`flex items-center justify-between pb-2 border-b border-[#38E57C]/30 ${
                  showContainerBounds ? 'outline outline-1 outline-dashed outline-[#4BF28A]/60 px-1.5 py-0.5' : ''
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="g2-phosphor-high text-xs sm:text-sm md:text-base font-bold tracking-wide truncate">
                    {frame.stationTitle}
                  </span>
                  <span className="g2-phosphor-low text-[10px] sm:text-xs whitespace-nowrap shrink-0">
                    / {frame.lineLabel}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="g2-phosphor-low hidden sm:inline text-[10px] sm:text-xs">
                    {frame.sourceLabel}
                  </span>
                  <span className="g2-phosphor-high text-xs sm:text-sm font-semibold tabular-nums">
                    {frame.clockLabel}
                  </span>
                </div>
              </div>

              {/* Container 2: njt-departures (y: 56..236) — Next 3 Trains */}
              <div
                className={`flex-1 flex flex-col justify-center py-2 ${
                  showContainerBounds ? 'outline outline-1 outline-dashed outline-[#4BF28A]/60 px-1.5 my-1' : ''
                }`}
              >
                {loading && frame.rows.length === 0 ? (
                  <div className="space-y-3 py-2">
                    {[0, 1, 2].map((idx) => (
                      <div
                        key={idx}
                        className="h-5 w-full rounded bg-[#38E57C]/15"
                      />
                    ))}
                  </div>
                ) : frame.rows.length === 0 ? (
                  <div className="py-4 text-center">
                    <p className="g2-phosphor-mid text-xs sm:text-sm font-semibold">
                      NO UPCOMING TRAINS FOR THIS FILTER
                    </p>
                    <p className="g2-phosphor-low text-[11px] sm:text-xs mt-1">
                      DOUBLE TAP TEMPLE TO SHOW ALL LINES
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5 sm:space-y-3.5">
                    {frame.rows.map((row, index) => {
                      const isPrimary = index === 0 || row.severity === 'boarding';
                      const isMuted = row.severity === 'cancelled';
                      return (
                        <div
                          key={`${row.trainId}-${index}`}
                          className="grid grid-cols-[minmax(0,1.45fr)_auto_auto_auto] items-baseline gap-2 sm:gap-4"
                        >
                          <div className="min-w-0 flex items-baseline gap-2">
                            <span
                              className={`truncate text-xs sm:text-base md:text-lg font-bold tracking-tight ${
                                isMuted
                                  ? 'g2-phosphor-low line-through'
                                  : isPrimary
                                    ? 'g2-phosphor-high'
                                    : 'g2-phosphor-mid'
                              }`}
                            >
                              {row.destination}
                            </span>
                            <span className="g2-phosphor-low hidden md:inline text-[11px] shrink-0">
                              {row.lineCode}
                            </span>
                          </div>

                          <span
                            className={`text-[11px] sm:text-sm md:text-base font-semibold tabular-nums whitespace-nowrap ${
                              isMuted ? 'g2-phosphor-low' : 'g2-phosphor-high'
                            }`}
                          >
                            {row.trackLabel}
                          </span>

                          <span
                            className={`text-xs sm:text-base md:text-lg font-bold tabular-nums text-right min-w-[3.2rem] whitespace-nowrap ${
                              isMuted ? 'g2-phosphor-low' : 'g2-phosphor-high'
                            }`}
                          >
                            {row.countdownLabel}
                          </span>

                          <span
                            className={`text-[10px] sm:text-xs md:text-sm font-semibold tabular-nums text-right min-w-[5.2rem] sm:min-w-[6.2rem] whitespace-nowrap ${
                              row.severity === 'boarding'
                                ? 'g2-phosphor-high underline underline-offset-4'
                                : row.severity === 'delayed'
                                  ? 'g2-phosphor-mid'
                                  : isMuted
                                    ? 'g2-phosphor-low'
                                    : 'g2-phosphor-low'
                            }`}
                          >
                            {row.statusLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Container 3: njt-footer (y: 244..288) */}
              <div
                className={`flex items-center justify-between pt-2 border-t border-[#38E57C]/25 ${
                  showContainerBounds ? 'outline outline-1 outline-dashed outline-[#4BF28A]/60 px-1.5 py-0.5' : ''
                }`}
              >
                <span className="g2-phosphor-low text-[10px] sm:text-xs truncate">
                  {frame.footerLabel}
                </span>
                <span className="g2-phosphor-low text-[10px] sm:text-xs tabular-nums shrink-0 ml-3">
                  LUM {brightnessLevel}/4
                </span>
              </div>
            </div>
          </div>

          {/* Hardware Temple Touchpad & R1 Ring Gesture Bar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onTriggerGesture('swipe_up')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
              >
                <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                Swipe Up: Prev Favorite
              </button>
              <button
                type="button"
                onClick={() => onTriggerGesture('swipe_down')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
              >
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                Swipe Down: Next Favorite
              </button>
              <button
                type="button"
                onClick={() => onTriggerGesture('single_tap')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5 text-slate-400" />
                Tap: Sync Now
              </button>
              <button
                type="button"
                onClick={() => onTriggerGesture('double_tap')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
              >
                <Layers className="h-3.5 w-3.5 text-slate-400" />
                Double Tap: Cycle Line
              </button>
              <button
                type="button"
                onClick={() => onTriggerGesture('long_press')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
              >
                <Sun className="h-3.5 w-3.5 text-slate-400" />
                Long Press: Brightness
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
