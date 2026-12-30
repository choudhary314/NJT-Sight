import {
  ChevronDown,
  ChevronUp,
  Eye,
  Grid,
  Layers,
  LogOut,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { useState } from 'react';
import platformPovImage from '../assets/images/njt_platform_pov_1798573713532.jpg';
import {
  G2_DISPLAY_HEIGHT,
  G2_DISPLAY_WIDTH,
  type EvenG2HudFrame,
  type HudTextContainer,
} from '../lib/evenG2Hud.ts';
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
  onStepBrightness: () => void;
  onForcePushToGlasses: () => void;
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

function getContainerPositionStyle(container: HudTextContainer) {
  return {
    left: `${(container.xPosition / G2_DISPLAY_WIDTH) * 100}%`,
    top: `${(container.yPosition / G2_DISPLAY_HEIGHT) * 100}%`,
    width: `${(container.width / G2_DISPLAY_WIDTH) * 100}%`,
    height: `${(container.height / G2_DISPLAY_HEIGHT) * 100}%`,
  };
}

export function EvenG2HudSimulator({
  frame,
  brightnessLevel,
  lensBackdrop,
  bridgeState,
  onTriggerGesture,
  onStepBrightness,
  onForcePushToGlasses,
  onToggleBackdrop,
}: EvenG2HudSimulatorProps) {
  const [showContainerBounds, setShowContainerBounds] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <section
      aria-label="Even G2 576 by 288 Optical HUD Preview"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Instrument Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Even G2 Optical HUD Preview
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            576 × 288 px · {frame.containers.length} framed containers · {frame.payloadBytes} bytes · LUM {brightnessLevel}/4 ·{' '}
            {bridgeState.isEvenWebView ? bridgeState.lastStatus : '1:1 Hardware Preview'}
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
            Container IDs
          </button>
        </div>
      </div>

      {/* Optical Waveguide Hardware Casing */}
      <div className="bg-[#0B0F14] px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[740px]">
          {/* Exact 2:1 (576x288) Waveguide Lens Viewport rendering exact frame.containers */}
          <div className="relative aspect-[2/1] w-full overflow-hidden rounded-lg border border-slate-700/80 bg-[#050907] shadow-[inset_0_0_40px_rgba(0,0,0,0.85)]">
            {/* Optional Commuter Platform Through-the-Lens Backdrop */}
            {lensBackdrop === 'platform' && !imgFailed ? (
              <>
                <img
                  src={PLATFORM_POV_IMAGE}
                  alt="Commuter point of view looking down an NJ Transit station platform"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="absolute inset-0 h-full w-full object-cover opacity-50 scale-[1.02] blur-[1px]"
                />
                <div
                  className="absolute inset-0 bg-gradient-to-b from-[#040906]/84 via-[#040906]/72 to-[#040906]/86"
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

            {/* 1:1 576x288 Hardware Container Canvas */}
            <div className="relative z-10 h-full w-full p-2.5 sm:p-3.5">
              <div className="relative h-full w-full">
                {frame.containers.map((container) => {
                  const lines = container.content.split('\n');
                  return (
                    <div
                      key={container.containerID}
                      style={getContainerPositionStyle(container)}
                      className={`absolute overflow-hidden rounded-[4px] border bg-[#050D08]/35 px-1.5 py-1 sm:px-2 sm:py-1.5 ${getBorderColorClass(
                        container.borderColor,
                      )} ${
                        showContainerBounds
                          ? 'outline outline-1 outline-dashed outline-[#6EFFA6]'
                          : ''
                      }`}
                    >
                      {showContainerBounds && (
                        <span className="pointer-events-none absolute right-1 top-0.5 font-mono text-[8px] sm:text-[9px] text-[#6EFFA6]/90 bg-[#050D08]/90 px-1 rounded">
                          #{container.containerID} {container.containerName}
                          {container.isEventCapture === 1 ? ' *' : ''}
                        </span>
                      )}

                      <div
                        className={`flex h-full flex-col justify-start font-sans text-[9px] sm:text-[13px] md:text-[15px] leading-[1.32] tracking-tight font-medium ${getTextBrightnessClass(
                          container.textColor,
                        )}`}
                      >
                        {lines.map((line, lineIdx) => (
                          <div
                            key={lineIdx}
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
                onClick={() => onTriggerGesture('long_press')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
              >
                <Layers className="h-3.5 w-3.5 text-slate-400" />
                Hold: Cycle Line
              </button>
              <button
                type="button"
                onClick={() => onTriggerGesture('double_tap')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5 text-slate-400" />
                Double Tap: Exit
              </button>
              <button
                type="button"
                onClick={onStepBrightness}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
              >
                <Sun className="h-3.5 w-3.5 text-slate-400" />
                Brightness {brightnessLevel}/4
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
