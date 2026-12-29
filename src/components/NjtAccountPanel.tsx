import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type {
  DataProviderId,
  NjtEnvironment,
  NjtSessionInfo,
} from '../types/transit.ts';

interface NjtAccountPanelProps {
  session: NjtSessionInfo | null;
  serverEnvConfigured: boolean;
  onConnected: (session: NjtSessionInfo) => void;
  onDisconnected: () => void;
}

export function NjtAccountPanel({
  session,
  serverEnvConfigured,
  onConnected,
  onDisconnected,
}: NjtAccountPanelProps) {
  const [provider, setProvider] = useState<DataProviderId>('transitland');
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [environment, setEnvironment] = useState<NjtEnvironment>('production');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    let payload: Record<string, string>;

    if (provider === 'transitland') {
      const trimmedKey = apiKey.trim();
      if (!trimmedKey) {
        setError('Enter your Transitland API key to connect.');
        return;
      }
      payload = { provider: 'transitland', apiKey: trimmedKey };
    } else {
      const trimmedUser = username.trim();
      if (!trimmedUser || !password) {
        setError('Enter both your NJ Transit Developer Portal username and password.');
        return;
      }
      payload = {
        provider: 'njtransit',
        username: trimmedUser,
        password,
        environment,
      };
    }

    setSubmitting(true);

    try {
      const response = await fetch('/api/njtransit/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => ({}))) as Partial<NjtSessionInfo> & {
        error?: string;
      };

      if (!response.ok || !data.sessionToken || !data.label || !data.expiresAt || !data.provider) {
        throw new Error(
          data.error || 'Could not verify credentials. Please check and try again.',
        );
      }

      // Clear secret inputs from component state immediately
      setPassword('');
      setApiKey('');

      onConnected({
        sessionToken: data.sessionToken,
        provider: data.provider,
        label: data.label,
        environment: data.environment,
        expiresAt: data.expiresAt,
      });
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
      await fetch('/api/njtransit/disconnect', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.sessionToken}`,
        },
      });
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
                Held strictly in active session memory—never saved to disk or browser storage.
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
            Choose a free transit data provider right inside the Even Hub app. Credentials are
            verified once on the server and never stored on disk or in browser storage.
          </p>
          {serverEnvConfigured && (
            <p className="mt-2 text-xs text-emerald-700">
              A default server feed is active; signing in here lets you use your own personal
              account or key for this session.
            </p>
          )}
        </div>
      </div>

      {/* Provider Switcher */}
      <div className="mt-5 inline-flex items-center rounded-lg bg-slate-100 p-1">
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
          Transitland API Key (Instant)
        </button>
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
      </div>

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
                Free tier includes 5,000 requests/month across NJ Transit Rail GTFS &amp; GTFS-RT.
                Connecting via Transitland automatically sets polling to 60s and caches stops to
                conserve your quota. Note: dynamic NY Penn track numbers require NJ Transit
                RailData.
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
