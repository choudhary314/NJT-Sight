import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  connectTransitProvider,
  disconnectTransitProvider,
  getActiveProxyBaseUrl,
  getCustomProxyBaseUrl,
  setCustomProxyBaseUrl,
  type ConnectCredentialsInput,
  type RuntimeModeStatus,
} from '../lib/clientTransitService.ts';
import { evenHubBridge } from '../lib/evenHubBridge.ts';
import type {
  DataProviderId,
  NjtEnvironment,
  NjtSessionInfo,
} from '../types/transit.ts';

interface NjtAccountPanelProps {
  session: NjtSessionInfo | null;
  serverEnvConfigured: boolean;
  backendAvailable: boolean;
  proxyBaseUrl: string;
  onRefreshProxyStatus: () => Promise<RuntimeModeStatus>;
  onConnected: (session: NjtSessionInfo) => void;
  onDisconnected: () => void;
}

export function NjtAccountPanel({
  session,
  serverEnvConfigured,
  backendAvailable,
  proxyBaseUrl,
  onRefreshProxyStatus,
  onConnected,
  onDisconnected,
}: NjtAccountPanelProps) {
  const [provider, setProvider] = useState<DataProviderId>(
    backendAvailable ? 'njtransit' : 'transitland',
  );
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [environment, setEnvironment] = useState<NjtEnvironment>('production');
  const [remember30Days, setRemember30Days] = useState(() =>
    evenHubBridge.isRunningInEvenHubWebView(),
  );
  const [showPassword, setShowPassword] = useState(false);

  const [proxyInput, setProxyInput] = useState(() => proxyBaseUrl || getActiveProxyBaseUrl());
  const [savingProxy, setSavingProxy] = useState(false);
  const [proxyFeedback, setProxyFeedback] = useState<{
    type: 'ok' | 'error';
    message: string;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSaveProxy = async () => {
    setProxyFeedback(null);
    setError(null);
    setSavingProxy(true);
    try {
      const normalized = await setCustomProxyBaseUrl(proxyInput);
      setProxyInput(normalized);
      const status = await onRefreshProxyStatus();
      if (!normalized) {
        setProxyFeedback({
          type: 'ok',
          message: 'Cleared custom proxy URL. Reverted to default runtime mode.',
        });
      } else if (status.backendAvailable) {
        setProxyFeedback({
          type: 'ok',
          message: status.configured
            ? `Connected to Cloudflare Worker (${status.provider === 'njtransit' ? 'NJ Transit Live Ready' : 'Transitland Ready'}). No phone login needed.`
            : 'Proxy reachable. Sign in with your NJ Transit credentials below (or set NJT_USERNAME / NJT_PASSWORD secrets in Cloudflare).',
        });
      } else {
        setProxyFeedback({
          type: 'error',
          message:
            'Saved URL, but the proxy did not respond at /api/njtransit/status. Check that your Worker is deployed and allows this origin.',
        });
      }
    } catch (err) {
      setProxyFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Invalid proxy URL.',
      });
    } finally {
      setSavingProxy(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    let input: ConnectCredentialsInput;

    if (provider === 'transitland') {
      const trimmedKey = apiKey.trim();
      if (!trimmedKey) {
        setError('Enter your Transitland API key to connect.');
        return;
      }
      input = { provider: 'transitland', apiKey: trimmedKey };
    } else {
      const trimmedUser = username.trim();
      if (!trimmedUser || !password) {
        setError('Enter both your NJ Transit Developer Portal username and password.');
        return;
      }
      input = {
        provider: 'njtransit',
        username: trimmedUser,
        password,
        environment,
        remember30Days,
      };
    }

    setSubmitting(true);

    try {
      const connectedSession = await connectTransitProvider(input, backendAvailable);

      // Clear secret inputs from component state immediately
      setPassword('');
      setApiKey('');

      onConnected(connectedSession);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to connect right now. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDisconnect = async () => {
    if (!session) return;
    setDisconnecting(true);
    try {
      await disconnectTransitProvider(session.sessionToken, backendAvailable);
    } catch {
      // Clear local session regardless
    } finally {
      setDisconnecting(false);
      onDisconnected();
    }
  };

  if (session) {
    const expiresLabel = new Date(session.expiresAt).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });

    const providerLabel =
      session.provider === 'transitland'
        ? 'Transitland v2 REST API'
        : `NJ Transit RailData (${session.environment === 'test' ? 'Test' : 'Production'})`;

    return (
      <section
        aria-label="Connected Transit Data Feed"
        className="bg-white border border-slate-200 rounded-xl p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Live Transit Feed Connected
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {providerLabel} ·{' '}
                <span className="font-mono font-medium text-slate-900">{session.label}</span> ·
                Session valid until <span className="tabular-nums">{expiresLabel}</span>
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                {evenHubBridge.isRunningInEvenHubWebView()
                  ? session.provider === 'njtransit'
                    ? session.remember30Days
                      ? 'Encrypted 30-day session saved privately inside the Even app—automatically refreshes NJ Transit’s daily token until it expires or you tap Disconnect.'
                      : 'Encrypted 24-hour session saved privately inside the Even app (your password is never stored) so you stay signed in across restarts until it expires or you tap Disconnect.'
                    : 'Saved privately inside the Even app on your phone so it reconnects automatically until you tap Disconnect.'
                  : session.remember30Days
                    ? 'Encrypted 30-day auto-refreshing session held in active browser memory (never written to browser storage).'
                    : 'Held strictly in active session memory—never saved to disk or browser storage.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDisconnect}
            disabled={disconnecting}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5 text-slate-500" />
            {disconnecting ? 'Disconnecting...' : 'Disconnect & Use Demo'}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Connect Transit Data Feed on Phone"
      className="bg-white border border-slate-200 rounded-xl p-6"
    >
      <div className="flex items-start gap-3">
        <KeyRound className="h-5 w-5 text-slate-700 mt-0.5 shrink-0" />
        <div className="max-w-2xl">
          <h2 className="text-base font-bold text-slate-900">
            Connect Live NJ Transit Data on Your Phone
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">
            Point NJT Sight to your free Cloudflare Worker proxy for live NJ Transit trains, delays,
            and dynamic track numbers—or connect a Transitland key for zero-server scheduled times.
          </p>
          {serverEnvConfigured && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
              <span>
                <strong>Live feed active automatically via proxy secrets.</strong> You don&apos;t
                need to sign in on your phone unless you want to override the feed for this session.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Provider Switcher */}
      <div className="mt-5 inline-flex items-center rounded-lg bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => {
            setProvider('njtransit');
            setError(null);
          }}
          className={`px-3.5 py-2 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
            provider === 'njtransit'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          NJ Transit RailData (Live Tracks)
        </button>
        <button
          type="button"
          onClick={() => {
            setProvider('transitland');
            setError(null);
          }}
          className={`px-3.5 py-2 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
            provider === 'transitland'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Transitland API Key (Scheduled)
        </button>
      </div>

      {/* Cloudflare Worker Proxy URL Box (shown on NJ Transit tab) */}
      {provider === 'njtransit' && (
        <div className="mt-5 max-w-xl rounded-lg border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor="proxy-url-input"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800"
            >
              <Cloud className="h-3.5 w-3.5 text-slate-500" />
              Cloudflare Worker Proxy URL
            </label>
            <span className="font-mono text-[11px] text-slate-500">
              {backendAvailable ? 'Proxy Reachable' : 'Not Connected'}
            </span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="proxy-url-input"
              type="url"
              value={proxyInput}
              onChange={(e) => setProxyInput(e.target.value)}
              placeholder="https://njt-sight-proxy.yourname.workers.dev"
              className="flex-1 min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleSaveProxy()}
                disabled={savingProxy}
                className="inline-flex items-center justify-center rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                {savingProxy ? 'Testing...' : 'Save & Test'}
              </button>
              {getCustomProxyBaseUrl() && (
                <button
                  type="button"
                  onClick={() => {
                    setProxyInput('');
                    void setCustomProxyBaseUrl('').then(() => onRefreshProxyStatus());
                    setProxyFeedback({ type: 'ok', message: 'Cleared custom proxy URL.' });
                  }}
                  className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Deploy <span className="font-mono">worker/</span> to Cloudflare Workers ($0/mo free tier)
            with your <span className="font-mono">NJT_USERNAME</span> and{' '}
            <span className="font-mono">NJT_PASSWORD</span> secrets to bypass CORS with zero phone
            logins.
          </p>
          {proxyFeedback && (
            <p
              className={`mt-2 text-xs font-medium ${
                proxyFeedback.type === 'ok' ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {proxyFeedback.message}
            </p>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-5 space-y-4 max-w-xl" noValidate>
        {provider === 'transitland' ? (
          <>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="transitland-key"
                  className="text-xs font-semibold text-slate-700"
                >
                  Transitland v2 API Key
                </label>
                <a
                  href="https://www.transit.land/explore/operators"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Get free Explorer key
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <div className="relative">
                <input
                  id="transitland-key"
                  name="apiKey"
                  type={showApiKey ? 'text' : 'password'}
                  autoComplete="off"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Paste your Transitland API key"
                  required
                  className="w-full rounded-md border border-slate-300 bg-white py-2.5 pl-3 pr-10 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((prev) => !prev)}
                  aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded text-slate-400 hover:text-slate-700"
                >
                  {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Free tier includes 5,000 requests/month for NJ Transit scheduled GTFS timetables
                with zero server required. For live delays and dynamic NY Penn track numbers, use
                NJ Transit RailData via Cloudflare Workers.
              </p>
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
              >
                {submitting ? 'Verifying Transitland Key...' : 'Verify & Connect Transitland'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="njt-username"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  NJ Transit Username
                </label>
                <input
                  id="njt-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="developer_username"
                  required
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="njt-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  NJ Transit Password
                </label>
                <div className="relative">
                  <input
                    id="njt-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    required
                    className="w-full rounded-md border border-slate-300 bg-white py-2.5 pl-3 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer select-none rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <input
                type="checkbox"
                checked={remember30Days}
                onChange={(e) => setRemember30Days(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span className="text-xs leading-relaxed text-slate-600">
                <span className="font-semibold text-slate-800">
                  Stay signed in for 30 days
                </span>{' '}
                — seals an encrypted auto-refresh token using the Worker&apos;s secret so NJ
                Transit&apos;s 24-hour token renews silently on your phone without re-entering your
                login.
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-medium text-slate-600">NJ Transit Endpoint</span>
                <div className="inline-flex items-center rounded-md bg-slate-100 p-0.5">
                  {(
                    [
                      { id: 'production', label: 'Production' },
                      { id: 'test', label: 'Test Sandbox' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEnvironment(opt.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                        environment === opt.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
              >
                {submitting ? 'Verifying with NJ Transit...' : 'Verify & Connect NJ Transit'}
              </button>
            </div>
          </>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
          >
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </form>
    </section>
  );
}
