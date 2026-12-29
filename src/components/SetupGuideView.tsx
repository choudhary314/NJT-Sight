import { Check, Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import type { BackendStatusResponse, NjtSessionInfo } from '../types/transit.ts';
import { NjtAccountPanel } from './NjtAccountPanel.tsx';

interface SetupGuideViewProps {
  backendStatus: BackendStatusResponse | null;
  activeStationCode: string;
  session: NjtSessionInfo | null;
  onConnected: (session: NjtSessionInfo) => void;
  onDisconnected: () => void;
}

export function SetupGuideView({
  backendStatus,
  activeStationCode,
  session,
  onConnected,
  onDisconnected,
}: SetupGuideViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const appUrl =
    backendStatus?.appUrl ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://your-app-url.run.app');

  const cliInstallCmd = `npm install -g @evenrealities/evenhub-cli`;
  const cliQrCmd = `evenhub qr --url "${appUrl}"`;
  const cliPackCmd = `evenhub init njt-sight && evenhub pack`;

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const activeFeedSummary = session
    ? session.provider === 'transitland'
      ? `Live via Transitland (${session.label})`
      : `Live via NJ Transit (${session.label} · ${session.environment ?? 'production'})`
    : backendStatus?.configured
      ? `Live (${backendStatus.provider === 'transitland' ? 'Transitland' : 'NJ Transit'} server default)`
      : 'Demo Mode (Connect above for live trains)';

  return (
    <div className="space-y-6">
      {/* Live User Credential Form right at the top for Even Hub phone users */}
      <NjtAccountPanel
        session={session}
        serverEnvConfigured={Boolean(backendStatus?.configured)}
        onConnected={onConnected}
        onDisconnected={onDisconnected}
      />

      {/* Architecture Summary */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-lg font-bold text-slate-900">
          How This Works on Your Even Realities G2 Glasses
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 max-w-3xl">
          When someone installs this plugin from Even Hub onto their phone, they open this{' '}
          <span className="font-medium text-slate-900">Account &amp; Setup</span> view inside the
          Even Realities app, connect either a free{' '}
          <span className="font-medium text-slate-900">Transitland API key</span> (instant) or
          their <span className="font-medium text-slate-900">NJ Transit Developer Portal</span>{' '}
          login (live track numbers), and stream departures directly to their G2 lenses.
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-5">
          <div>
            <div className="text-xs font-medium text-slate-500">Active Data Feed</div>
            <div className="mt-1 text-sm font-semibold text-slate-900">
              {activeFeedSummary}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500">Token &amp; Schedule Cache</div>
            <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
              23h session · {session?.provider === 'transitland' ? 45 : backendStatus?.cacheSeconds ?? 25}s departures
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500">Active Test Station</div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900">
              {activeStationCode}
            </div>
          </div>
        </div>
      </section>

      {/* Step 01 */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h3 className="text-base font-bold text-slate-900">
              01. Pick a Free Live Data Provider
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              For the fastest setup, sign up on{' '}
              <span className="font-medium text-slate-900">Transitland</span> and generate a free
              Explorer API key (5,000 requests/month, NJ Transit Rail GTFS &amp; GTFS-RT). For
              dynamic last-minute track numbers and boarding alerts at NY Penn and Hoboken, register
              for a free <span className="font-medium text-slate-900">NJ Transit RailData</span>{' '}
              account.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="https://www.transit.land/explore/operators"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Transitland Portal
              <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
            </a>
            <a
              href="https://developer.njtransit.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              NJ Transit Portal
              <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
            </a>
          </div>
        </div>
      </section>

      {/* Step 02 */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h3 className="text-base font-bold text-slate-900">
          02. Sideload or Publish on Even Hub
        </h3>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600 max-w-3xl">
          Enable <span className="font-medium text-slate-900">Developer Mode</span> inside the
          Even Realities mobile app and scan a sideload QR code pointing at this hosted URL, or
          package it as an <span className="font-mono text-xs">.ehpk</span> plugin for Even Hub.
          Users enter their own NJ Transit login right on their phone after installing.
        </p>

        <div className="mt-4 space-y-3">
          {[
            { id: 'cli1', label: 'Install the Even Hub CLI', cmd: cliInstallCmd },
            { id: 'cli2', label: 'Generate a sideload QR code for your Even G2 app', cmd: cliQrCmd },
            { id: 'cli3', label: 'Optional: Package as a distributable .ehpk plugin', cmd: cliPackCmd },
          ].map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-950 px-4 py-3"
            >
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">{item.label}</div>
                <code className="mt-0.5 block font-mono text-xs text-slate-100 break-all">
                  {item.cmd}
                </code>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(item.id, item.cmd)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                {copiedId === item.id ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-slate-400" />
                    Copy
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Step 03: Gesture Mapping */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-bold text-slate-900">
            03. Glasses Temple Touchpad &amp; R1 Ring Controls
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Every gesture works identically on physical Even G2 frames and in the browser simulator.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 pl-6 pr-3">Hardware Input</th>
                <th className="py-2.5 px-3">Keyboard Shortcut</th>
                <th className="py-2.5 pl-3 pr-6">Commuter Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              <tr className="h-[42px]">
                <td className="py-2 pl-6 pr-3 font-medium text-slate-900">Swipe Up / Down</td>
                <td className="py-2 px-3 font-mono text-xs text-slate-600">Arrow Up / Down</td>
                <td className="py-2 pl-3 pr-6 text-slate-600">
                  Cycle through your starred favorite NJ Transit stations
                </td>
              </tr>
              <tr className="h-[42px]">
                <td className="py-2 pl-6 pr-3 font-medium text-slate-900">Single Tap</td>
                <td className="py-2 px-3 font-mono text-xs text-slate-600">R</td>
                <td className="py-2 pl-3 pr-6 text-slate-600">
                  Force an immediate departure &amp; track refresh
                </td>
              </tr>
              <tr className="h-[42px]">
                <td className="py-2 pl-6 pr-3 font-medium text-slate-900">Double Tap</td>
                <td className="py-2 px-3 font-mono text-xs text-slate-600">L</td>
                <td className="py-2 pl-3 pr-6 text-slate-600">
                  Cycle active rail line filter at multi-line hubs (NY Penn, Newark, Secaucus)
                </td>
              </tr>
              <tr className="h-[42px]">
                <td className="py-2 pl-6 pr-3 font-medium text-slate-900">Long Press</td>
                <td className="py-2 px-3 font-mono text-xs text-slate-600">B</td>
                <td className="py-2 pl-3 pr-6 text-slate-600">
                  Step optical micro-LED brightness across 4 luminance levels
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
