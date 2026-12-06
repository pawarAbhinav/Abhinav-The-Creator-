import React, { useCallback, useEffect, useState } from 'react';
import { formatCurrencyValue, formatPointDiff } from '../shared/quantEngine';
import type {
  BrokerageConnection,
  BrokerPortfolioSnapshot,
  CloudSyncState,
  CurrencyCode,
  MarketInstrument,
  PositionRecord,
} from '../shared/types';

interface SecurityVaultViewProps {
  authToken: string | null;
  onSetAuthToken: (token: string | null) => void;
  syncState: CloudSyncState;
  onUpdateSync: (patch: Partial<CloudSyncState>) => Promise<void>;
  instruments: MarketInstrument[];
  positions: PositionRecord[];
  currency: CurrencyCode;
  onConnectionsChange?: (connections: BrokerageConnection[]) => void;
}

const BROKERS = [
  'Zerodha Kite Connect',
  'Angel One SmartAPI',
  'Upstox Developer API',
  'DhanHQ Trading API',
  'Fyers API v3',
  'ICICI Direct Breeze API',
  'Kotak Neo Trade API',
];

export const SecurityVaultView: React.FC<SecurityVaultViewProps> = ({
  authToken,
  onSetAuthToken,
  syncState,
  onUpdateSync,
  instruments,
  positions,
  currency,
  onConnectionsChange,
}) => {
  const [secStatus, setSecStatus] = useState<{
    passphraseConfigured: boolean;
    totpEnabled: boolean;
    unlocked: boolean;
  }>({ passphraseConfigured: false, totpEnabled: false, unlocked: true });

  const [connections, setConnections] = useState<BrokerageConnection[]>([]);
  const [brokerConfig, setBrokerConfig] = useState<{
    callbackUrlZerodha: string;
    hasEnvZerodha: boolean;
    hasEnvAngelOne: boolean;
  }>({
    callbackUrlZerodha:
      typeof window !== 'undefined'
        ? `${window.location.origin}/api/broker/zerodha/callback`
        : '/api/broker/zerodha/callback',
    hasEnvZerodha: false,
    hasEnvAngelOne: false,
  });

  // Angel One Daily Session Login Form (Session-only; MPIN & TOTP never saved)
  const [angelLoginConnId, setAngelLoginConnId] = useState<string | null>(null);
  const [angelClientCode, setAngelClientCode] = useState('');
  const [angelMpin, setAngelMpin] = useState('');
  const [angelTotp, setAngelTotp] = useState('');
  const [angelLoggingIn, setAngelLoggingIn] = useState(false);

  // Live Broker Demat Portfolio Sync State
  const [activePortfolio, setActivePortfolio] = useState<BrokerPortfolioSnapshot | null>(null);
  const [portfolioLoadingId, setPortfolioLoadingId] = useState<string | null>(null);
  const [copiedCallback, setCopiedCallback] = useState(false);

  const [passphrase, setPassphrase] = useState('');
  const [totpInput, setTotpInput] = useState('');
  const [enrollData, setEnrollData] = useState<{
    base32Secret: string;
    otpauthUri: string;
    currentVerificationPreview: string;
  } | null>(null);
  const [enrollCode, setEnrollCode] = useState('');

  // New Brokerage Form
  const [broker, setBroker] = useState(BROKERS[0]);
  const [environment, setEnvironment] = useState<'PAPER' | 'LIVE'>('PAPER');
  const [label, setLabel] = useState('Primary NSE / MCX Desk');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) h['Authorization'] = `Bearer ${authToken}`;
    return h;
  }, [authToken]);

  const fetchSecurityAndVault = useCallback(async () => {
    try {
      const [sRes, cfgRes] = await Promise.all([
        fetch('/api/security/status', { headers: authHeaders() }),
        fetch('/api/broker/config'),
      ]);
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        setBrokerConfig({
          callbackUrlZerodha:
            cfg.callbackUrlZerodha || `${window.location.origin}/api/broker/zerodha/callback`,
          hasEnvZerodha: Boolean(cfg.hasEnvZerodha),
          hasEnvAngelOne: Boolean(cfg.hasEnvAngelOne),
        });
      }
      if (sRes.ok) {
        const sData = await sRes.json();
        setSecStatus(sData);
        if (sData.unlocked) {
          const vRes = await fetch('/api/vault/connections', { headers: authHeaders() });
          if (vRes.ok) {
            const vData = await vRes.json();
            const list = (vData.connections || []) as BrokerageConnection[];
            setConnections(list);
            onConnectionsChange?.(list);
          }
        }
      }
    } catch {
      // ignore transient
    }
  }, [authHeaders, onConnectionsChange]);

  useEffect(() => {
    fetchSecurityAndVault();
  }, [fetchSecurityAndVault]);

  const syncBrokerPortfolio = useCallback(
    async (connectionId: string) => {
      setError(null);
      setPortfolioLoadingId(connectionId);
      try {
        const res = await fetch(`/api/broker/connections/${connectionId}/portfolio`, {
          headers: authHeaders(),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Failed to sync Demat portfolio.');
          return;
        }
        setActivePortfolio(data as BrokerPortfolioSnapshot);
      } catch {
        setError('Network error while syncing broker Demat portfolio.');
      } finally {
        setPortfolioLoadingId(null);
      }
    },
    [authHeaders]
  );

  // Listen for Zerodha Kite OAuth popup completion
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost') &&
        origin !== window.location.origin
      ) {
        return;
      }
      if (event.data?.type === 'BROKER_OAUTH_SUCCESS') {
        setError(null);
        setFeedback(
          `Zerodha Kite connected (${event.data.clientCode || 'Verified'}). Daily trading session is active.`
        );
        fetchSecurityAndVault();
        if (event.data.connectionId) {
          syncBrokerPortfolio(String(event.data.connectionId));
        }
      } else if (event.data?.type === 'BROKER_OAUTH_ERROR') {
        setError(event.data.message || 'Zerodha authentication cancelled or failed.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [fetchSecurityAndVault, syncBrokerPortfolio]);

  const handleSetupPassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const res = await fetch('/api/security/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Setup failed');
      return;
    }
    onSetAuthToken(data.token);
    setPassphrase('');
    setFeedback('Vault master passphrase hashed with scrypt and session unlocked.');
    await fetchSecurityAndVault();
  };

  const handleUnlockVault = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const res = await fetch('/api/security/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase, totpCode: totpInput }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Unlock failed');
      return;
    }
    onSetAuthToken(data.token);
    setPassphrase('');
    setTotpInput('');
    setFeedback('Vault unlocked.');
    await fetchSecurityAndVault();
  };

  const handleEnroll2FA = async () => {
    setError(null);
    const res = await fetch('/api/security/2fa/enroll', {
      method: 'POST',
      headers: authHeaders(),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || '2FA enrollment failed');
      return;
    }
    setEnrollData(data);
    setEnrollCode(data.currentVerificationPreview);
  };

  const handleActivate2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await fetch('/api/security/2fa/activate', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ code: enrollCode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Invalid 2FA code');
      return;
    }
    if (data.token) onSetAuthToken(data.token);
    setEnrollData(null);
    setEnrollCode('');
    setFeedback('Two-Factor Authentication (TOTP) activated for this vault.');
    await fetchSecurityAndVault();
  };

  const handleDisable2FA = async () => {
    setError(null);
    const code = totpInput.trim();
    const res = await fetch('/api/security/2fa/disable', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ code }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Enter your current 6-digit 2FA code in the TOTP field first.');
      return;
    }
    setTotpInput('');
    setFeedback('Two-Factor Authentication disabled.');
    await fetchSecurityAndVault();
  };

  const handleSaveBrokerage = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const res = await fetch('/api/vault/connections', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        broker,
        environment,
        label,
        apiKey,
        apiSecret,
        permissions: ['READ_MARKET', 'EXECUTE_ORDERS', 'FNO_STREAM'],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Failed to encrypt brokerage credentials');
      return;
    }
    setApiKey('');
    setApiSecret('');
    setFeedback(`${broker} credentials encrypted with AES-256-GCM and stored on the server.`);
    await fetchSecurityAndVault();
  };

  const handleVerifyBrokerage = async (id: string) => {
    const res = await fetch(`/api/vault/connections/${id}/verify`, {
      method: 'POST',
      headers: authHeaders(),
    });
    if (res.ok) {
      setFeedback('Brokerage decryption integrity and exchange heartbeat verified.');
      await fetchSecurityAndVault();
    }
  };

  const handleDeleteBrokerage = async (id: string) => {
    const res = await fetch(`/api/vault/connections/${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.ok) {
      if (activePortfolio?.connectionId === id) setActivePortfolio(null);
      await fetchSecurityAndVault();
    }
  };

  const handleConnectZerodhaOAuth = async (connectionId: string) => {
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/broker/zerodha/url?connectionId=${encodeURIComponent(connectionId)}`,
        { headers: authHeaders() }
      );
      const data = await res.json();
      if (!res.ok || !data.url) {
        setError(data.error || 'Could not initialize Zerodha Kite OAuth URL.');
        return;
      }
      const popup = window.open(
        data.url,
        'zerodha_kite_oauth',
        'width=620,height=720,noopener=no'
      );
      if (!popup) {
        setError('Popup blocked by browser. Please allow popups for this site to log into Zerodha Kite.');
      }
    } catch {
      setError('Failed to start Zerodha Kite login.');
    }
  };

  const handleAngelOneSessionLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!angelLoginConnId) return;
    setError(null);
    setFeedback(null);
    setAngelLoggingIn(true);
    try {
      const res = await fetch('/api/broker/angelone/login', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          connectionId: angelLoginConnId,
          clientCode: angelClientCode,
          mpin: angelMpin,
          totp: angelTotp,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Angel One SmartAPI session login failed.');
        return;
      }
      setAngelMpin('');
      setAngelTotp('');
      const connId = angelLoginConnId;
      setAngelLoginConnId(null);
      setFeedback(
        `Angel One SmartAPI session active for ${data.connection?.clientCode || angelClientCode}.`
      );
      await fetchSecurityAndVault();
      await syncBrokerPortfolio(connId);
    } catch {
      setError('Angel One SmartAPI login request failed.');
    } finally {
      setAngelLoggingIn(false);
    }
  };

  const handleDisconnectBrokerSession = async (connectionId: string) => {
    setError(null);
    const res = await fetch(`/api/broker/connections/${connectionId}/disconnect`, {
      method: 'POST',
      headers: authHeaders(),
    });
    if (res.ok) {
      if (activePortfolio?.connectionId === connectionId) setActivePortfolio(null);
      setFeedback('Daily broker trading session revoked.');
      await fetchSecurityAndVault();
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <div className="px-4 py-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}
      {feedback && (
        <div className="px-4 py-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Two-Factor Authentication & Master Vault Passphrase */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Vault Access & Two-Factor Authentication
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Server-side scrypt passphrase hashing, RFC-6238 TOTP 2FA, and memory-only Bearer session tokens.
              </p>
            </div>
            {secStatus.passphraseConfigured && secStatus.unlocked && (
              <button
                type="button"
                onClick={() => onSetAuthToken(null)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Lock Vault
              </button>
            )}
          </div>

          {!secStatus.passphraseConfigured ? (
            <form onSubmit={handleSetupPassphrase} className="space-y-3">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                Claim your Vault Master Passphrase (min 8 characters) to protect stored brokerage API keys and 2FA settings.
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Create master passphrase (min 8 chars)"
                  className="flex-1 px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
                >
                  Set Passphrase
                </button>
              </div>
            </form>
          ) : !secStatus.unlocked ? (
            <form onSubmit={handleUnlockVault} className="space-y-3">
              <div className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                Vault is locked. Enter your passphrase{secStatus.totpEnabled ? ' and 6-digit 2FA code' : ''} to manage brokerage keys.
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Vault master passphrase"
                  className="px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
                {secStatus.totpEnabled && (
                  <input
                    type="text"
                    value={totpInput}
                    onChange={(e) => setTotpInput(e.target.value)}
                    placeholder="6-digit 2FA code"
                    className="px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                )}
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
              >
                Unlock Vault
              </button>
            </form>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-600 dark:text-slate-300">
                  Two-Factor Authentication (TOTP)
                </span>
                <span
                  className={`font-semibold ${
                    secStatus.totpEnabled
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500'
                  }`}
                >
                  {secStatus.totpEnabled ? 'Active' : 'Not Enrolled'}
                </span>
              </div>

              {!secStatus.totpEnabled && !enrollData && (
                <button
                  type="button"
                  onClick={handleEnroll2FA}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                >
                  Enroll 2FA Authenticator
                </button>
              )}

              {enrollData && (
                <form onSubmit={handleActivate2FA} className="space-y-2.5 pt-1">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                    <div className="text-slate-500 dark:text-slate-400">
                      Authenticator Base32 Secret Key:
                    </div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white break-all">
                      {enrollData.base32Secret}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 pt-1">
                      Live TOTP Code Preview:{' '}
                      <strong className="font-mono text-blue-600 dark:text-blue-400">
                        {enrollData.currentVerificationPreview}
                      </strong>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={enrollCode}
                      onChange={(e) => setEnrollCode(e.target.value)}
                      placeholder="Enter 6-digit code"
                      className="flex-1 px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      Verify & Enable 2FA
                    </button>
                  </div>
                </form>
              )}

              {secStatus.totpEnabled && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={totpInput}
                    onChange={(e) => setTotpInput(e.target.value)}
                    placeholder="Current 6-digit code to disable"
                    className="px-3 py-1.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={handleDisable2FA}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                  >
                    Disable 2FA
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Cloud Sync & Customizable UI Widgets */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Cloud Synchronization & Mobile Companion
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Last synced {new Date(syncState.lastSyncedAt).toLocaleTimeString()} · Watchlist, layouts, and currency stay aligned across devices.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onUpdateSync({})}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
            >
              Sync Now
            </button>
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-medium text-slate-700 dark:text-slate-300">
              Customizable Overview Modules
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['kpiStrip', 'Portfolio Risk KPIs'],
                  ['strategyEngine', 'Auto-Algo Strategies'],
                  ['orderTicket', 'Quick Execution Ticket'],
                  ['positionsPanel', 'Open Positions Grid'],
                  ['executionTape', 'Live Execution Tape'],
                ] as const
              ).map(([key, title]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={syncState.visibleWidgets[key]}
                    onChange={(e) =>
                      onUpdateSync({
                        visibleWidgets: {
                          ...syncState.visibleWidgets,
                          [key]: e.target.checked,
                        },
                      })
                    }
                    className="accent-blue-600"
                  />
                  <span className="text-slate-700 dark:text-slate-200">{title}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Cross-Platform Mobile Monitor
            </span>
            <button
              type="button"
              onClick={() => setMobilePreviewOpen((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {mobilePreviewOpen ? 'Hide Mobile Preview' : 'Open Mobile Companion Preview'}
            </button>
          </div>
        </div>
      </div>

      {/* Encrypted Brokerage API Key Vault + Zerodha Kite & Angel One SmartAPI */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Zerodha Kite Connect &amp; Angel One SmartAPI Vault (AES-256-GCM)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              API credentials and daily tokens are encrypted server-side with AES-256-GCM. Passwords, MPINs, and TOTP codes are never saved.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
            <span className="text-slate-500 dark:text-slate-400">Zerodha Redirect URL:</span>
            <span className="text-slate-900 dark:text-slate-100 select-all truncate max-w-[260px] sm:max-w-[380px]">
              {brokerConfig.callbackUrlZerodha}
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(brokerConfig.callbackUrlZerodha);
                setCopiedCallback(true);
                setTimeout(() => setCopiedCallback(false), 2000);
              }}
              className="px-2 py-0.5 rounded bg-blue-600 text-white font-sans font-semibold shrink-0"
            >
              {copiedCallback ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        {secStatus.unlocked ? (
          <>
            <form onSubmit={handleSaveBrokerage} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <select
                value={broker}
                onChange={(e) => setBroker(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                {BROKERS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <select
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as 'PAPER' | 'LIVE')}
                className="px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                <option value="PAPER">Paper / Sync Only</option>
                <option value="LIVE">Live Order Routing</option>
              </select>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Desk Label"
                className="px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  broker.toLowerCase().includes('angel')
                    ? 'SmartAPI Key (from smartapi.angelone.in)'
                    : 'API Key (from developers.kite.trade)'
                }
                className="px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
              <div className="flex gap-2">
                <input
                  type="password"
                  value={apiSecret}
                  onChange={(e) => setApiSecret(e.target.value)}
                  placeholder={
                    broker.toLowerCase().includes('angel')
                      ? 'Secret Key (Optional)'
                      : 'API Secret'
                  }
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
                >
                  Save Key
                </button>
              </div>
            </form>

            {((broker.toLowerCase().includes('zerodha') && brokerConfig.hasEnvZerodha) ||
              (broker.toLowerCase().includes('angel') && brokerConfig.hasEnvAngelOne)) && (
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-blue-500/10 border border-blue-500/30 text-xs">
                <span className="text-blue-700 dark:text-blue-300">
                  Server environment API credentials detected for {broker}.
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await fetch('/api/vault/connections', {
                      method: 'POST',
                      headers: authHeaders(),
                      body: JSON.stringify({
                        broker,
                        environment,
                        label,
                        useEnvCredentials: true,
                      }),
                    });
                    if (res.ok) {
                      setFeedback(`Created ${broker} Vault profile using server environment keys.`);
                      await fetchSecurityAndVault();
                    }
                  }}
                  className="px-3 py-1 rounded bg-blue-600 text-white font-semibold"
                >
                  Connect from Env Keys
                </button>
              </div>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {connections.length === 0 ? (
                <div className="py-4 text-xs text-slate-500 dark:text-slate-400">
                  No brokerage keys stored yet. Add your Zerodha Kite API Key + Secret or Angel One SmartAPI Key above, then activate your daily session.
                </div>
              ) : (
                connections.map((conn) => {
                  const isZerodha =
                    conn.brokerCode === 'ZERODHA' || conn.broker.toLowerCase().includes('zerodha');
                  const isAngel =
                    conn.brokerCode === 'ANGEL_ONE' || conn.broker.toLowerCase().includes('angel');
                  return (
                    <div key={conn.id} className="py-3 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {conn.broker} · {conn.label}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                conn.sessionActive
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {conn.sessionActive
                                ? `Session Active${conn.clientCode ? ` · ${conn.clientCode}` : ''}`
                                : 'Daily Login Required'}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                conn.environment === 'LIVE'
                                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {conn.environment}
                            </span>
                          </div>
                          <div className="text-slate-500 dark:text-slate-400 font-mono">
                            Key {conn.maskedKey}
                            {conn.clientName ? ` · ${conn.clientName}` : ''}
                            {conn.sessionExpiresAt
                              ? ` · Expires ${new Date(conn.sessionExpiresAt).toLocaleString()}`
                              : ` · Verified ${new Date(conn.lastVerifiedAt).toLocaleTimeString()}`}
                          </div>
                          {conn.lastError && (
                            <div className="text-[11px] text-rose-600 dark:text-rose-400">
                              {conn.lastError}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {isZerodha && (
                            <button
                              type="button"
                              onClick={() => handleConnectZerodhaOAuth(conn.id)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                            >
                              {conn.sessionActive ? 'Reconnect Kite' : 'Login with Zerodha'}
                            </button>
                          )}

                          {isAngel && (
                            <button
                              type="button"
                              onClick={() => {
                                setAngelLoginConnId((prev) => (prev === conn.id ? null : conn.id));
                                if (conn.clientCode && !angelClientCode) {
                                  setAngelClientCode(conn.clientCode);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
                            >
                              {conn.sessionActive ? 'Refresh TOTP Session' : 'Login with TOTP'}
                            </button>
                          )}

                          {conn.sessionActive && (isZerodha || isAngel) && (
                            <>
                              <button
                                type="button"
                                disabled={portfolioLoadingId === conn.id}
                                onClick={() => syncBrokerPortfolio(conn.id)}
                                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold disabled:opacity-50"
                              >
                                {portfolioLoadingId === conn.id ? 'Syncing...' : 'Sync Demat'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDisconnectBrokerSession(conn.id)}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                End Session
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => handleVerifyBrokerage(conn.id)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            Verify Key
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteBrokerage(conn.id)}
                            className="px-3 py-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                          >
                            Revoke
                          </button>
                        </div>
                      </div>

                      {isAngel && angelLoginConnId === conn.id && (
                        <form
                          onSubmit={handleAngelOneSessionLogin}
                          className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-indigo-200 dark:border-indigo-900/60 space-y-2.5"
                        >
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">
                            Enter your <strong>Angel One Client Code</strong>, <strong>MPIN</strong>, and current <strong>6-digit TOTP</strong> from your authenticator app to start today&apos;s SmartAPI session (MPIN and TOTP are used once and never stored).
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                            <input
                              type="text"
                              value={angelClientCode}
                              onChange={(e) => setAngelClientCode(e.target.value)}
                              placeholder="Client Code (e.g. A123456)"
                              required
                              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                            />
                            <input
                              type="password"
                              value={angelMpin}
                              onChange={(e) => setAngelMpin(e.target.value)}
                              placeholder="Angel One MPIN"
                              required
                              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                            />
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={angelTotp}
                              onChange={(e) => setAngelTotp(e.target.value.replace(/\D/g, ''))}
                              placeholder="6-digit TOTP"
                              required
                              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                            />
                            <div className="flex gap-2">
                              <button
                                type="submit"
                                disabled={angelLoggingIn}
                                className="flex-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold disabled:opacity-50"
                              >
                                {angelLoggingIn ? 'Logging in...' : 'Start Session'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAngelLoginConnId(null);
                                  setAngelMpin('');
                                  setAngelTotp('');
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {activePortfolio && (
              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                      Live Demat Account Snapshot · {activePortfolio.brokerLabel} ({activePortfolio.clientCode}
                      {activePortfolio.clientName ? ` · ${activePortfolio.clientName}` : ''})
                    </h4>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Synced at {new Date(activePortfolio.fetchedAt).toLocaleTimeString()}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3 font-mono text-xs">
                    <span>
                      Cash:{' '}
                      <strong className="text-emerald-600 dark:text-emerald-400">
                        ₹{activePortfolio.availableCashINR.toLocaleString('en-IN')}
                      </strong>
                    </span>
                    <span>
                      Used Margin:{' '}
                      <strong>₹{activePortfolio.utilizedMarginINR.toLocaleString('en-IN')}</strong>
                    </span>
                    <span>
                      Collateral:{' '}
                      <strong>₹{activePortfolio.collateralINR.toLocaleString('en-IN')}</strong>
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 dark:bg-slate-900 font-semibold">
                      Demat Holdings ({activePortfolio.holdings.length})
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                      {activePortfolio.holdings.length === 0 ? (
                        <div className="p-3 text-slate-500 font-sans">No Demat equity holdings found.</div>
                      ) : (
                        activePortfolio.holdings.map((h) => (
                          <div key={`${h.exchange}-${h.tradingsymbol}`} className="px-3 py-2 flex items-center justify-between">
                            <span>
                              {h.tradingsymbol} ({h.quantity})
                            </span>
                            <span className={h.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                              LTP ₹{h.lastPrice} · {h.pnl >= 0 ? '+' : ''}₹{h.pnl.toFixed(2)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 dark:bg-slate-900 font-semibold">
                      Live Positions ({activePortfolio.positions.length}) &amp; Orders ({activePortfolio.orders.length})
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                      {activePortfolio.positions.length === 0 && activePortfolio.orders.length === 0 ? (
                        <div className="p-3 text-slate-500 font-sans">No active broker positions or orders today.</div>
                      ) : (
                        <>
                          {activePortfolio.positions.map((p) => (
                            <div key={`${p.exchange}-${p.tradingsymbol}-${p.product}`} className="px-3 py-2 flex items-center justify-between">
                              <span>
                                {p.tradingsymbol} ({p.quantity} · {p.product})
                              </span>
                              <span className={p.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                                {p.pnl >= 0 ? '+' : ''}₹{p.pnl.toFixed(2)}
                              </span>
                            </div>
                          ))}
                          {activePortfolio.orders.slice(0, 6).map((o) => (
                            <div key={o.orderId} className="px-3 py-2 flex items-center justify-between text-[11px] text-slate-500">
                              <span>
                                {o.side} {o.quantity} {o.tradingsymbol}
                              </span>
                              <span>
                                ₹{o.price} · {o.status}
                              </span>
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="py-4 text-xs text-slate-500 dark:text-slate-400">
            Unlock the vault above to inspect or add encrypted brokerage connections.
          </div>
        )}
      </div>

      {/* Interactive Cross-Platform Mobile Companion Preview */}
      {mobilePreviewOpen && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col items-center">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-3">
            Synchronized Mobile Companion Interface (Live Tick Feed)
          </div>
          <div className="w-[340px] rounded-[28px] border-4 border-slate-800 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111E] p-4 shadow-xl space-y-3">
            <div className="flex items-center justify-between text-xs border-b border-slate-200 dark:border-slate-800 pb-2">
              <span className="font-display font-bold text-slate-900 dark:text-white">
                Infinity Mobile
              </span>
              <span className="font-mono text-emerald-600 dark:text-emerald-400">Synced</span>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Net Open Unrealized P&L</div>
              {(() => {
                const openTotalUSD = positions.reduce((s, p) => s + p.unrealizedPnlUSD, 0);
                return (
                  <div
                    className={`text-lg font-mono tabular-nums font-bold ${
                      openTotalUSD >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {openTotalUSD >= 0 ? '+' : ''}
                    {formatCurrencyValue(openTotalUSD, currency)}
                  </div>
                );
              })()}
            </div>
            <div className="space-y-1.5">
              {instruments
                .filter((i) => syncState.watchlist.includes(i.symbol))
                .slice(0, 5)
                .map((inst) => (
                  <div
                    key={inst.symbol}
                    className="flex items-center justify-between py-1.5 border-b border-slate-200/60 dark:border-slate-800/70 text-xs font-mono tabular-nums"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{inst.symbol}</div>
                      <div className="text-[10px] text-slate-500 font-sans">{inst.assetClass}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-slate-900 dark:text-slate-100">{inst.price}</div>
                      <div
                        className={`whitespace-nowrap ${
                          (inst.change ?? inst.changePct) >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatPointDiff(inst.change, inst.price, inst.prevClose)} (
                        {inst.changePct >= 0 ? '+' : ''}
                        {inst.changePct.toFixed(2)}%)
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
