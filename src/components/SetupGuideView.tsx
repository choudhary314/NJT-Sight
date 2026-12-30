import { Check, Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import type { RuntimeModeStatus } from '../lib/clientTransitService.ts';
import type { NjtSessionInfo } from '../types/transit.ts';
import { NjtAccountPanel } from './NjtAccountPanel.tsx';

interface SetupGuideViewProps {
  backendStatus: RuntimeModeStatus | null;
  activeStationCode: string;
  session: NjtSessionInfo | null;
  onRefreshProxyStatus: () => Promise<RuntimeModeStatus>;
  onConnected: (session: NjtSessionInfo) => void;
  onDisconnected: () => void;
}

export function SetupGuideView({
  backendStatus,
  activeStationCode,
  session,
  onRefreshProxyStatus,
  onConnected,
  onDisconnected,
}: SetupGuideViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const workerDeployCmd = `npx wrangler login && npx wrangler deploy -c worker/wrangler.toml`;
  const workerSecretsCmd = `npx wrangler secret put NJT_USERNAME -c worker/wrangler.toml && npx wrangler secret put NJT_PASSWORD -c worker/wrangler.toml`;
  const cliPackCmd = `npm install && npm run build && npx @evenrealities/evenhub-cli pack app.json dist -o njt-sight.ehpk`;

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const backendAvailable = backendStatus?.backendAvailable ?? false;

  const activeFeedSummary = session
    ? session.provider === 'transitland'
      ? `Scheduled via Transitland (${session.label})`
      : `Live via NJ Transit (${session.label} · ${session.environment ?? 'production'})`
    : backendStatus?.configured
      ? `Live (${backendStatus.provider === 'transitland' ? 'Transitland' : 'NJ Transit'} proxy secrets)`
      : 'Demo Mode (Connect above for live trains)';

  return (
    <div className="space-y-6">
      {/* Live User Credential & Cloudflare Worker Proxy Form right at the top */}
      <NjtAccountPanel
        session={session}
        serverEnvConfigured={Boolean(backendStatus?.configured)}
        backendAvailable={backendAvailable}
        proxyBaseUrl={backendStatus?.proxyBaseUrl ?? ''}
        onRefreshProxyStatus={onRefreshProxyStatus}
        onConnected={onConnected}
        onDisconnected={onDisconnected}
      />

      {/* Architecture Summary */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-lg font-bold text-slate-900">
          How This Works on Your Even Realities G2 Glasses
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 max-w-3xl">
          NJT Sight runs inside an Even Hub <span className="font-mono text-xs">.ehpk</span> bundle
          on your phone. For real-time NJ Transit departures, delays, and dynamic NY Penn / Hoboken
          track numbers, deploy the included{' '}
          <span className="font-mono text-xs">worker/</span> folder to{' '}
          <span className="font-medium text-slate-900">Cloudflare Workers</span> ($0/month free
          tier) so your glasses bypass NJ Transit&apos;s browser CORS block with zero cold starts.
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-5">
          <div>
            <div className="text-xs font-medium text-slate-500">Runtime Mode</div>
            <div className="mt-1 text-sm font-semibold text-slate-900">
              {backendAvailable
                ? backendStatus?.proxyBaseUrl
                  ? 'Connected to Cloudflare Worker'
                  : 'Connected to Local Proxy'
                : 'Standalone Phone Mode (Zero Server)'}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500">Active Data Feed</div>
            <div className="mt-1 text-sm font-semibold text-slate-900">
              {activeFeedSummary}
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
              01. Deploy Your Free Cloudflare Worker Proxy ($0/mo)
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              Run the commands below from the repo root to deploy the NJ Transit proxy to
              Cloudflare&apos;s free tier (100,000 requests/day) and store your{' '}
              <span className="font-medium text-slate-900">NJ Transit Developer Portal</span> login
              as encrypted Worker secrets. Then paste your{' '}
              <span className="font-mono text-xs">workers.dev</span> URL above or save it as{' '}
              <span className="font-mono text-xs">VITE_API_BASE_URL</span> in GitHub Actions
              Variables.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="https://developer.njtransit.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              NJ Transit Portal
              <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
            </a>
            <a
              href="https://dash.cloudflare.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Cloudflare Dashboard
              <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
            </a>
          </div>
        </div>
      </section>

      {/* Step 02 */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h3 className="text-base font-bold text-slate-900">
          02. Deploy Worker &amp; Pack .ehpk
        </h3>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600 max-w-3xl">
          Setting <span className="font-mono text-xs">VITE_API_BASE_URL</span> in GitHub Repo
          Variables lets the release workflow bake your Worker URL and whitelist its origin in{' '}
          <span className="font-mono text-xs">app.json</span> automatically.
        </p>

        <div className="mt-4 space-y-3">
          {[
            { id: 'cli1', label: '1. Deploy the NJ Transit Cloudflare Worker', cmd: workerDeployCmd },
            { id: 'cli2', label: '2. Save NJ Transit credentials as encrypted secrets', cmd: workerSecretsCmd },
            { id: 'cli3', label: '3. Optional: Build and pack njt-sight.ehpk locally', cmd: cliPackCmd },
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
                <td className="py-2 pl-6 pr-3 font-medium text-slate-900">Long Press</td>
                <td className="py-2 px-3 font-mono text-xs text-slate-600">L</td>
                <td className="py-2 pl-3 pr-6 text-slate-600">
                  Cycle active rail line filter at multi-line hubs (NY Penn, Newark, Secaucus)
                </td>
              </tr>
              <tr className="h-[42px]">
                <td className="py-2 pl-6 pr-3 font-medium text-slate-900">Double Tap</td>
                <td className="py-2 px-3 font-mono text-xs text-slate-600">Esc</td>
                <td className="py-2 pl-3 pr-6 text-slate-600">
                  Open native G2 system exit confirmation dialog and close WebView
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
