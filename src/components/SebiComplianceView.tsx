import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CandlestickChart as CandleIcon,
  CheckCircle2,
  Clock,
  ExternalLink,
  RefreshCw,
  Scale,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { getCurrentIstClock, getSebiCasAndFnoSessionState } from '../shared/marketCalendar';
import { formatNativePrice, formatPointDiff, getFuturesSymbol } from '../shared/quantEngine';
import {
  evaluateSebiOrderCompliance,
  MAIN_BENCHMARK_INDICES_META,
  SEBI_RULES_CATALOG,
  type SebiRuleCategory,
  type SebiRulePhase,
  type SebiRulesSyncSnapshot,
} from '../shared/sebiRules';
import type { MarketInstrument } from '../shared/types';

interface SebiComplianceViewProps {
  instruments: MarketInstrument[];
  sebiSnapshot?: SebiRulesSyncSnapshot | null;
  sebiLoading?: boolean;
  onRefreshSebiRules?: () => Promise<void> | void;
  onOpenInstrumentChart: (symbol: string, fullScreen?: boolean) => void;
  onOpenOptionChain: (symbol: string) => void;
}

export const SebiComplianceView: React.FC<SebiComplianceViewProps> = ({
  instruments,
  sebiSnapshot,
  sebiLoading = false,
  onRefreshSebiRules,
  onOpenInstrumentChart,
  onOpenOptionChain,
}) => {
  const [phaseFilter, setPhaseFilter] = useState<'ALL' | SebiRulePhase>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | SebiRuleCategory>('ALL');
  const [localSnapshot, setLocalSnapshot] = useState<SebiRulesSyncSnapshot | null>(null);
  const [localSyncing, setLocalSyncing] = useState(false);

  const activeSnapshot = sebiSnapshot ?? localSnapshot;
  const isSyncing = sebiLoading || localSyncing;

  useEffect(() => {
    if (sebiSnapshot) return;
    let cancelled = false;
    fetch('/api/sebi/rules')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SebiRulesSyncSnapshot | null) => {
        if (!cancelled && data && Array.isArray(data.rules)) {
          setLocalSnapshot(data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sebiSnapshot]);

  const handleManualSync = async () => {
    if (onRefreshSebiRules) {
      await onRefreshSebiRules();
      return;
    }
    setLocalSyncing(true);
    try {
      const res = await fetch('/api/sebi/rules?refresh=1');
      if (res.ok) {
        const data = (await res.json()) as SebiRulesSyncSnapshot;
        if (data && Array.isArray(data.rules)) {
          setLocalSnapshot(data);
        }
      }
    } catch {
      // ignore transient error
    } finally {
      setLocalSyncing(false);
    }
  };

  // Interactive SEBI Pre-Trade Compliance Simulator
  const [simSymbol, setSimSymbol] = useState<string>('NIFTY50');
  const [simOrderMode, setSimOrderMode] = useState<'DIRECT_SPOT' | 'FUTURES' | 'OPTION_CE'>('DIRECT_SPOT');
  const [simOrderType, setSimOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [simExpiringToday, setSimExpiringToday] = useState<boolean>(false);
  const [simTimePreset, setSimTimePreset] = useState<string>('LIVE');
  const [simLots, setSimLots] = useState<string>('1');

  const overrideIstMinutes = useMemo(() => {
    if (simTimePreset === 'LIVE') return null;
    const n = Number(simTimePreset);
    return Number.isFinite(n) ? n : null;
  }, [simTimePreset]);

  const liveIstClock = useMemo(() => getCurrentIstClock(), []);
  const liveCashState = useMemo(
    () =>
      getSebiCasAndFnoSessionState({
        overrideIstMinutes,
        instrumentType: 'CASH_EQUITY',
      }),
    [overrideIstMinutes]
  );
  const liveFnoState = useMemo(
    () =>
      getSebiCasAndFnoSessionState({
        overrideIstMinutes,
        instrumentType: 'INDEX_DERIVATIVE',
        isExpiringToday: simExpiringToday,
      }),
    [overrideIstMinutes, simExpiringToday]
  );

  const allRules = useMemo(
    () => (activeSnapshot?.rules?.length ? activeSnapshot.rules : SEBI_RULES_CATALOG),
    [activeSnapshot]
  );

  const activeCount = useMemo(
    () => allRules.filter((r) => r.phase === 'ACTIVE').length,
    [allRules]
  );
  const upcomingCount = useMemo(
    () => allRules.filter((r) => r.phase === 'UPCOMING').length,
    [allRules]
  );
  const autoSyncedCount = useMemo(
    () => allRules.filter((r) => Boolean(r.autoSynced)).length,
    [allRules]
  );

  const lastSyncedIst = useMemo(() => {
    const iso = activeSnapshot?.autoSync?.lastSyncedAt;
    if (!iso) return liveIstClock.istTimeLabel;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return liveIstClock.istTimeLabel;
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  }, [activeSnapshot?.autoSync?.lastSyncedAt, liveIstClock.istTimeLabel]);

  const filteredRules = useMemo(() => {
    return allRules.filter((rule) => {
      if (phaseFilter !== 'ALL' && rule.phase !== phaseFilter) return false;
      if (categoryFilter !== 'ALL' && rule.category !== categoryFilter) return false;
      return true;
    });
  }, [allRules, phaseFilter, categoryFilter]);

  const simCheck = useMemo(() => {
    const baseInst = instruments.find((i) => i.symbol === simSymbol) || instruments[0];
    const futSym = getFuturesSymbol(baseInst.symbol);
    const futInst = instruments.find((i) => i.symbol === futSym);
    const targetInst = simOrderMode === 'FUTURES' && futInst ? futInst : baseInst;
    const lotsNum = Math.max(1, Math.min(100, Math.floor(Number(simLots) || 1)));
    const qty = lotsNum * Math.max(1, targetInst.lotSize || 1);
    const estPrice =
      simOrderMode === 'OPTION_CE'
        ? Number((targetInst.price * 0.012).toFixed(2))
        : targetInst.price;

    const result = evaluateSebiOrderCompliance({
      instrument: targetInst,
      quantity: qty,
      price: estPrice,
      isOptionOrder: simOrderMode === 'OPTION_CE',
      optionType: simOrderMode === 'OPTION_CE' ? 'CE' : undefined,
      orderType: simOrderType,
      isExpiringContract: simExpiringToday,
      overrideIstMinutes,
    });

    return {
      targetInst,
      qty,
      estPrice,
      result,
    };
  }, [
    instruments,
    simSymbol,
    simOrderMode,
    simOrderType,
    simExpiringToday,
    overrideIstMinutes,
    simLots,
  ]);

  return (
    <div className="space-y-4">
      {/* Compliance KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Active Enforced SEBI Rules
          </div>
          <div className="text-xl font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {activeCount} Enforced
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Spot Index Ban, Weekly Rationalization &amp; Margin Guards
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Upcoming / Future SEBI Rules
          </div>
          <div className="text-xl font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400 mt-1">
            {upcomingCount} Roadmap
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            FutEq Delta OI, T+0 Expansion, UPI ASBA &amp; Kill-Switch SLA
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Main Indian Benchmark Indices
          </div>
          <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
            6 Main Indices
          </div>
          <div className="text-xs text-blue-600 dark:text-blue-400 mt-1">
            Non-Tradable Spot · Trade via Futures &amp; CE/PE Options
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Revised CAS &amp; F&amp;O Rules (Dec 7, 2026)
          </div>
          <div className="text-xl font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400 mt-1">
            VWAP · 10m CAS · 3:45
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            3:00–3:30 VWAP · 3:30–3:40 CAS · Post-Close 3:50–4:00
          </div>
        </div>
      </div>

      {/* SEBI Revised CAS & F&O Trading Rules (Effective December 7, 2026) */}
      <div className="bg-white dark:bg-[#111827] border border-blue-500/30 dark:border-blue-500/35 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Revised CAS &amp; F&amp;O Trading Rules (From December 7, 2026) — Applied Live
              </h2>
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                ENFORCED &amp; AUTO-UPDATED
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              IST Clock: <span className="font-mono font-semibold">{liveIstClock.istTimeLabel}</span> ({liveIstClock.istDate}) · Cash State:{' '}
              <span className="font-semibold text-blue-600 dark:text-blue-400">{liveCashState.phaseLabel}</span> · F&amp;O State:{' '}
              <span className="font-semibold text-indigo-600 dark:text-indigo-400">{liveFnoState.phaseLabel}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={handleManualSync}
            disabled={isSyncing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing SEBI Circulars...' : 'Sync Latest SEBI Rules'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
          {/* 1. VWAP F&O Settlement */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-3 space-y-1.5">
            <div className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center justify-between">
              <span>1. VWAP F&amp;O Settlement</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15">
                3:00–3:30 PM
              </span>
            </div>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
              Expiring stock and index futures &amp; options settle using the{' '}
              <strong>3:00 PM to 3:30 PM IST VWAP</strong> rather than the closing-auction price.
            </p>
          </div>

          {/* 2. 10-Minute Closing Auction */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-3 space-y-1.5">
            <div className="font-bold text-blue-700 dark:text-blue-400 flex items-center justify-between">
              <span>2. 10-Min Closing Auction</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15">
                3:30–3:40 PM
              </span>
            </div>
            <p className="text-slate-700 dark:text-slate-300 leading-snug">
              Regular cash trading in eligible F&amp;O stocks runs until 3:30 PM, then a 10-min CAS (down from 20 min):
            </p>
            <ul className="space-y-0.5 text-[11px] font-mono text-slate-600 dark:text-slate-300">
              <li>• 3:30–3:31 PM: Ref price &amp; order transition</li>
              <li>• 3:31–3:36 PM: Market &amp; Limit place/mod/cancel</li>
              <li>• 3:36 PM+: Limit ONLY · Random close 3:38–3:40 PM</li>
            </ul>
          </div>

          {/* 3. F&O Trading Cut-Offs */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-3 space-y-1.5">
            <div className="font-bold text-indigo-700 dark:text-indigo-400 flex items-center justify-between">
              <span>3. F&amp;O Trading Cut-Offs</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15">
                3:30 / 3:45 PM
              </span>
            </div>
            <ul className="space-y-1 text-slate-700 dark:text-slate-300 leading-snug">
              <li>
                • <strong>Expiring Index Derivatives:</strong> Stop trading strictly at{' '}
                <span className="font-mono font-semibold">3:30 PM IST</span>.
              </li>
              <li>
                • <strong>Non-Expiring Index &amp; Stock Derivatives</strong> (including on expiry days): Run until{' '}
                <span className="font-mono font-semibold">3:45 PM IST</span>.
              </li>
            </ul>
          </div>

          {/* 4. Post-Close Session */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-3 space-y-1.5">
            <div className="font-bold text-amber-700 dark:text-amber-400 flex items-center justify-between">
              <span>4. Post-Close Session</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15">
                3:50–4:00 PM
              </span>
            </div>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
              Cash-market post-close trades execute strictly at the{' '}
              <strong>final closing price</strong> between{' '}
              <span className="font-mono font-semibold">3:50 PM and 4:00 PM IST</span>.
            </p>
          </div>
        </div>
      </div>

      {/* Main Indian Benchmark Indices Status Table */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Scale className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Main Indian Market Benchmark Indices — SEBI &amp; Exchange Rules</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              These 6 indices are the primary benchmarks of the Indian stock market. Spot index prices cannot be bought/sold directly — execute via their Futures or Option Chain (CE/PE).
            </p>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-1 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30">
            SEBI Rule: Spot Non-Tradable · F&amp;O Permitted
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3 text-left font-medium">Main Benchmark Index</th>
                <th className="py-2.5 px-3 text-left font-medium">Exch</th>
                <th className="py-2.5 px-3 text-right font-medium">Live Spot</th>
                <th className="py-2.5 px-3 text-left font-medium">SEBI Expiry Rule</th>
                <th className="py-2.5 px-3 text-right font-medium">Lot / Est. Notional</th>
                <th className="py-2.5 px-3 text-left font-medium">Tradable Routes</th>
                <th className="py-2.5 px-3 text-right font-medium">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {MAIN_BENCHMARK_INDICES_META.map((meta) => {
                const inst = instruments.find((i) => i.symbol === meta.symbol);
                const spotPrice = inst?.price ?? 0;
                const notionalINR = spotPrice * meta.lotSize;
                return (
                  <tr key={meta.symbol} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-sans">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {meta.displayName}{' '}
                        <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400">
                          ({meta.symbol})
                        </span>
                      </div>
                      <div className="text-[11px] text-rose-600 dark:text-rose-400">
                        Spot Non-Tradable · Main Market Benchmark
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{meta.exchange}</td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {formatNativePrice(spotPrice, 'INR')}
                      </div>
                      {inst && (
                        <div
                          className={`text-[11px] whitespace-nowrap ${
                            (inst.change ?? inst.changePct) >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatPointDiff(inst.change, inst.price, inst.prevClose)} (
                          {inst.changePct >= 0 ? '+' : ''}
                          {inst.changePct.toFixed(2)}%)
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-sans">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                          meta.expiryCycle === 'WEEKLY_AND_MONTHLY'
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {meta.expiryCycle === 'WEEKLY_AND_MONTHLY'
                          ? `Weekly + Monthly (${meta.expiryDay})`
                          : `Monthly Only (${meta.expiryDay})`}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="text-slate-900 dark:text-slate-100">Lot {meta.lotSize}</div>
                      <div className="text-[11px] text-slate-500">
                        ₹{Math.round(notionalINR).toLocaleString('en-IN')}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-sans text-[11px]">
                      <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                        {meta.futuresSymbol}
                      </span>{' '}
                      · Options ({meta.strikeStep} step)
                    </td>
                    <td className="py-2.5 px-3 text-right font-sans whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenInstrumentChart(meta.symbol, true)}
                          className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 font-medium inline-flex items-center gap-1 transition-colors"
                        >
                          <CandleIcon className="w-3 h-3" />
                          <span>Full Chart</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenOptionChain(meta.symbol)}
                          className="px-2 py-1 rounded bg-blue-600/15 text-blue-600 dark:text-blue-400 hover:bg-blue-600 hover:text-white font-semibold transition-colors"
                        >
                          Options / Fut
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive SEBI Pre-Trade Compliance Simulator */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Live SEBI Pre-Trade Compliance Checker</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Test whether an order passes SEBI &amp; NSE/BSE rules before routing to the execution engine.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div>
            <label className="block text-slate-500 dark:text-slate-400 mb-1">
              Underlying / Instrument
            </label>
            <select
              value={simSymbol}
              onChange={(e) => setSimSymbol(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              {instruments
                .filter((i) => !i.symbol.endsWith('_FUT'))
                .map((i) => (
                  <option key={i.symbol} value={i.symbol}>
                    {i.symbol} — {i.name} ({i.assetClass})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 dark:text-slate-400 mb-1">Execution Route</label>
            <select
              value={simOrderMode}
              onChange={(e) =>
                setSimOrderMode(e.target.value as 'DIRECT_SPOT' | 'FUTURES' | 'OPTION_CE')
              }
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="DIRECT_SPOT">Direct Cash / Spot Order</option>
              <option value="FUTURES">Index / Stock Futures (*_FUT)</option>
              <option value="OPTION_CE">Option Contract (CE / PE)</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-500 dark:text-slate-400 mb-1">Order Type</label>
            <select
              value={simOrderType}
              onChange={(e) => setSimOrderType(e.target.value as 'MARKET' | 'LIMIT')}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="MARKET">Market Order</option>
              <option value="LIMIT">Limit Order</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-500 dark:text-slate-400 mb-1">
              IST Session Time Test
            </label>
            <select
              value={simTimePreset}
              onChange={(e) => setSimTimePreset(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="LIVE">Live IST Clock</option>
              <option value="915">03:15 PM · VWAP Settlement Window</option>
              <option value="930">03:30 PM · CAS Ref/Transition (3:30–3:31)</option>
              <option value="933">03:33 PM · CAS Market &amp; Limit (3:31–3:36)</option>
              <option value="937">03:37 PM · CAS Limit-Only (3:36–3:40)</option>
              <option value="942">03:42 PM · Extended F&amp;O Cut-Off (3:30–3:45)</option>
              <option value="955">03:55 PM · Post-Close Final Price (3:50–4:00)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">Lots</label>
              <input
                type="number"
                min={1}
                max={100}
                value={simLots}
                onChange={(e) => setSimLots(e.target.value)}
                className="w-full px-2.5 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">Expiry Day?</label>
              <button
                type="button"
                onClick={() => setSimExpiringToday((v) => !v)}
                className={`w-full py-2 px-2 rounded-lg border font-semibold transition-colors ${
                  simExpiringToday
                    ? 'bg-amber-500/20 border-amber-500 text-amber-800 dark:text-amber-300'
                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {simExpiringToday ? 'Expiring Today' : 'Non-Expiring'}
              </button>
            </div>
          </div>
        </div>

        <div
          className={`p-3 rounded-lg border text-xs space-y-1.5 ${
            simCheck.result.allowed
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-900 dark:text-rose-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
            <div className="flex items-center gap-1.5">
              {simCheck.result.allowed ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              )}
              <span>
                {simCheck.result.allowed
                  ? `COMPLIANT · Order Permitted on ${simCheck.targetInst.symbol} (${simOrderType})`
                  : `BLOCKED BY SEBI RULE · ${simCheck.targetInst.symbol} (${simOrderType})`}
              </span>
            </div>
            <span className="font-mono">
              {simCheck.result.casSessionState.istTimeLabel} · Qty {simCheck.qty} · Notional ₹
              {Math.round(simCheck.result.notionalINR).toLocaleString('en-IN')} · Brokerage ₹20
            </span>
          </div>

          <div className="text-[11px] font-medium text-blue-700 dark:text-blue-300">
            • Session Window: {simCheck.result.casSessionState.phaseLabel} —{' '}
            {simCheck.result.casSessionState.detailMessage}
          </div>

          {simCheck.result.blockers.map((b, i) => (
            <div key={i} className="flex items-start gap-1.5 text-[11px]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <span>{b}</span>
            </div>
          ))}
          {simCheck.result.warnings.map((w, i) => (
            <div key={i} className="text-[11px] opacity-90">
              • {w}
            </div>
          ))}
          <div className="text-[11px] opacity-85">
            • Settlement &amp; Expiry Policy: {simCheck.result.expiryRuleSummary}
          </div>
        </div>
      </div>

      {/* Filterable SEBI Active + Upcoming Rules Matrix */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                SEBI Regulations &amp; Live Circular Auto-Updates ({filteredRules.length})
              </h3>
              <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 text-[10px] font-bold">
                AUTO-APPLY ACTIVE · NO PROMPT ({autoSyncedCount} Live Circulars)
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              New SEBI, NSE &amp; BSE rule updates sync automatically every 15m and apply without confirmation · Last synced{' '}
              <span className="font-mono font-medium">{lastSyncedIst} IST</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
              {(
                [
                  ['ALL', 'All Phases'],
                  ['ACTIVE', 'Enforced Now'],
                  ['UPCOMING', 'Upcoming / Future'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPhaseFilter(id)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    phaseFilter === id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | SebiRuleCategory)}
              className="h-8 px-2.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">All Categories</option>
              <option value="INDEX_TRADING">Indices &amp; Strikes</option>
              <option value="FNO_RISK">F&amp;O &amp; Risk Limits</option>
              <option value="ALGO_API">Algo &amp; API Rules</option>
              <option value="SETTLEMENT_MARGIN">Margin, T+0 &amp; UPI</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredRules.map((rule) => (
            <div
              key={rule.id}
              className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                rule.autoSynced
                  ? 'bg-blue-500/5 dark:bg-blue-950/20 border-blue-500/30'
                  : rule.phase === 'ACTIVE'
                  ? 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800'
                  : 'bg-amber-500/5 border-amber-500/30'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                  {rule.code}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {rule.autoSynced && (
                    <span className="px-2 py-0.5 rounded font-semibold text-[10px] bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
                      AUTO-SYNCED
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold text-[10px] ${
                      rule.phase === 'ACTIVE'
                        ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {rule.phase === 'ACTIVE' ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : (
                      <Clock className="w-3 h-3" />
                    )}
                    {rule.phase === 'ACTIVE' ? 'ENFORCED NOW' : 'UPCOMING / FUTURE'}
                  </span>
                </div>
              </div>

              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                {rule.title}
              </div>

              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {rule.authority} · {rule.effectiveWindow}
                {rule.sourceName ? ` · ${rule.sourceName}` : ''}
              </div>

              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{rule.summary}</p>

              <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800/80 space-y-1 text-[11px]">
                <div className="text-slate-600 dark:text-slate-400">
                  <strong className="text-slate-800 dark:text-slate-200">Trader Impact:</strong>{' '}
                  {rule.impactOnTraders}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-blue-700 dark:text-blue-300">
                  <span>
                    <strong>Terminal Control:</strong> {rule.terminalGuardNote}
                  </span>
                  {rule.sourceUrl && (
                    <a
                      href={rule.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold underline hover:text-blue-500"
                    >
                      <span>Circular Source</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
