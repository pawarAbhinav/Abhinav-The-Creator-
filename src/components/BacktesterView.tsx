import React, { useEffect, useMemo, useState } from 'react';
import {
  OPTION_PAYOFF_CATEGORIES,
  OPTION_PAYOFF_STRATEGIES,
  OPTION_PAYOFF_STRATEGY_MAP,
} from '../shared/optionStrategyDefs';
import {
  CURRENCIES,
  formatCurrencyValue,
  formatNativePrice,
  getOptionStrikeStep,
} from '../shared/quantEngine';
import { ALL_TIMEFRAMES } from '../shared/types';
import type {
  BacktestPoint,
  BacktestRequest,
  BacktestResult,
  BacktestStrikeSelection,
  BacktestTradeMode,
  CurrencyCode,
  MarketInstrument,
  OptionChainSnapshot,
  OptionPayoffStrategyId,
  StrategyType,
  Timeframe,
} from '../shared/types';
import { EquityCurveChart } from './EquityCurveChart';
import { StrategyPayoffGallery, StrategyPayoffThumbnail } from './StrategyPayoffGrid';

interface BacktesterViewProps {
  instruments: MarketInstrument[];
  selectedSymbol: string;
  currency: CurrencyCode;
  onDeployStrategy: (payload: {
    name: string;
    symbol: string;
    strategyType: StrategyType;
    timeframe: Timeframe;
    stopLossPct: number;
    takeProfitPct: number;
    trailingStopPct: number;
    profitLockEnabled: boolean;
    fastPeriod: number;
    slowPeriod: number;
    rsiPeriod: number;
    tradeMode?: BacktestTradeMode;
    selectedStrike?: number | null;
    optionPayoffStrategy?: OptionPayoffStrategyId | null;
  }) => Promise<void>;
  onOpenEquityFullScreen?: (points: BacktestPoint[], title: string) => void;
  preferredPayoffStrategy?: OptionPayoffStrategyId | null;
  onConsumePreferredPayoffStrategy?: () => void;
}

const STRATEGY_LABELS: Record<StrategyType, string> = {
  PROFIT_LOCK_TRAILING: 'Profit-Lock Trailing Engine',
  EMA_CROSSOVER: 'EMA 9/21 Trend Crossover',
  RSI_MEAN_REVERSION: 'RSI 14 Mean Reversion',
  BOLLINGER_BREAKOUT: 'Bollinger Volatility Breakout',
  VWAP_MOMENTUM: 'VWAP Institutional Momentum',
  SUPERTREND_MOMENTUM: 'Supertrend Momentum (ATR 10/3)',
  MACD_ICHIMOKU_TREND: 'MACD + Ichimoku Cloud Trend',
  ORB_PIVOT_BREAKOUT: 'Opening Range & Pivot Breakout',
};

type SegmentFilter = 'ALL' | 'INDICES' | 'STOCKS' | 'FNO' | 'COMMODITIES_FX';

const TRADE_MODE_LABELS: Record<BacktestTradeMode, string> = {
  OPTIONS_AUTO_CE_PE: 'Options: Auto CE & PE',
  OPTIONS_CE_ONLY: 'Options: Call (CE) Only',
  OPTIONS_PE_ONLY: 'Options: Put (PE) Only',
  OPTIONS_MULTI_LEG: 'Options: Multi-Leg Strategy (36)',
  SPOT_FUTURES: 'Spot / Futures',
};

export const BacktesterView: React.FC<BacktesterViewProps> = ({
  instruments,
  selectedSymbol,
  currency,
  onDeployStrategy,
  onOpenEquityFullScreen,
  preferredPayoffStrategy,
  onConsumePreferredPayoffStrategy,
}) => {
  const [segmentFilter, setSegmentFilter] = useState<SegmentFilter>('ALL');
  const [capitalInput, setCapitalInput] = useState<string>('10000000');
  const [form, setForm] = useState<BacktestRequest>({
    symbol: selectedSymbol || 'NIFTY50',
    timeframe: '15m',
    strategyType: 'PROFIT_LOCK_TRAILING',
    barsCount: 240,
    initialCapitalUSD: Math.round(10_000_000 / CURRENCIES.INR.rateFromUSD),
    positionSizePct: 40,
    stopLossPct: 0.75,
    takeProfitPct: 2.5,
    trailingStopPct: 0.45,
    profitLockEnabled: true,
    fastPeriod: 9,
    slowPeriod: 21,
    rsiPeriod: 14,
    slippageBps: 1,
    commissionBps: 0,
    tradeMode: 'OPTIONS_AUTO_CE_PE',
    strikeSelection: 'ATM',
    selectedStrike: null,
    expiryKind: 'WEEKLY',
    lotsPerTrade: 1,
    optionPayoffStrategy: null,
  });

  const [optionChain, setOptionChain] = useState<OptionChainSnapshot | null>(null);
  const [strikesLoading, setStrikesLoading] = useState(false);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deployedMsg, setDeployedMsg] = useState<string | null>(null);
  const [showStrategySymbols, setShowStrategySymbols] = useState(true);

  const runBacktest = async (reqPayload: BacktestRequest) => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reqPayload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Backtest failed');
      setResult(data as BacktestResult);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Backtest execution error');
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    runBacktest(form);
    // Run initial verification on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedSymbol) {
      setForm((prev) =>
        prev.symbol === selectedSymbol
          ? prev
          : { ...prev, symbol: selectedSymbol, selectedStrike: null }
      );
    }
  }, [selectedSymbol]);

  useEffect(() => {
    if (!preferredPayoffStrategy) return;
    setForm((prev) => {
      const next: BacktestRequest = {
        ...prev,
        symbol: selectedSymbol || prev.symbol,
        tradeMode: 'OPTIONS_MULTI_LEG',
        optionPayoffStrategy: preferredPayoffStrategy,
      };
      void runBacktest(next);
      return next;
    });
    setShowStrategySymbols(true);
    onConsumePreferredPayoffStrategy?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preferredPayoffStrategy]);

  // Fetch all live option strikes whenever the selected symbol changes
  useEffect(() => {
    let cancelled = false;
    setStrikesLoading(true);
    fetch(`/api/market/options?symbol=${encodeURIComponent(form.symbol)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: OptionChainSnapshot | null) => {
        if (!cancelled && data && Array.isArray(data.rows)) {
          setOptionChain(data);
        }
      })
      .catch(() => {
        if (!cancelled) setOptionChain(null);
      })
      .finally(() => {
        if (!cancelled) setStrikesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [form.symbol]);

  const handleDeploy = async () => {
    const payoffDef = form.optionPayoffStrategy
      ? OPTION_PAYOFF_STRATEGY_MAP[form.optionPayoffStrategy]
      : null;
    const strikeTag =
      isOptionsMode && form.selectedStrike ? ` · Strike ${form.selectedStrike}` : '';
    const payoffTag = payoffDef ? ` · ${payoffDef.name}` : '';
    await onDeployStrategy({
      name: `${form.symbol}${strikeTag}${payoffTag} ${STRATEGY_LABELS[form.strategyType]}`,
      symbol: form.symbol,
      strategyType: form.strategyType,
      timeframe: form.timeframe,
      stopLossPct: form.stopLossPct,
      takeProfitPct: form.takeProfitPct,
      trailingStopPct: form.trailingStopPct,
      profitLockEnabled: form.profitLockEnabled,
      fastPeriod: form.fastPeriod,
      slowPeriod: form.slowPeriod,
      rsiPeriod: form.rsiPeriod,
      tradeMode: form.tradeMode,
      selectedStrike: isOptionsMode ? form.selectedStrike ?? null : null,
      optionPayoffStrategy: isOptionsMode ? form.optionPayoffStrategy ?? null : null,
    });
    setDeployedMsg(
      `Deployed ${form.symbol}${strikeTag}${payoffTag} automated strategy to Live Algo Engine.`
    );
    setTimeout(() => setDeployedMsg(null), 4000);
  };

  const activeInst = instruments.find((i) => i.symbol === form.symbol) || instruments[0];
  const isOptionsMode = (form.tradeMode ?? 'OPTIONS_AUTO_CE_PE') !== 'SPOT_FUTURES';

  const strikeOptions = useMemo(() => {
    const step = getOptionStrikeStep(activeInst);
    const decimals = step < 0.02 ? 4 : step % 1 !== 0 ? 2 : 0;
    const roundK = (v: number) => Number(v.toFixed(decimals));
    const map = new Map<
      number,
      { strike: number; isATM: boolean; callLtp?: number; putLtp?: number }
    >();

    if (optionChain && optionChain.underlying === activeInst.symbol) {
      for (const r of optionChain.rows) {
        map.set(r.strike, {
          strike: r.strike,
          isATM: r.isATM,
          callLtp: r.call.ltp,
          putLtp: r.put.ltp,
        });
      }
    }

    const spot = activeInst.price || 100;
    const atm = roundK(Math.round(spot / step) * step);
    for (let off = -15; off <= 15; off++) {
      const k = Math.max(step, roundK(atm + off * step));
      if (!map.has(k)) {
        map.set(k, { strike: k, isATM: k === atm });
      }
    }

    return Array.from(map.values()).sort((a, b) => a.strike - b.strike);
  }, [activeInst, optionChain]);

  const filteredGroups = useMemo(() => {
    const matchSeg = (inst: MarketInstrument) => {
      if (segmentFilter === 'ALL') return true;
      if (segmentFilter === 'COMMODITIES_FX') {
        return inst.assetClass === 'COMMODITIES' || inst.assetClass === 'CURRENCY';
      }
      return inst.assetClass === segmentFilter;
    };
    const scoped = instruments.filter(matchSeg);
    return {
      indices: scoped.filter((i) => i.assetClass === 'INDICES'),
      stocks: scoped.filter((i) => i.assetClass === 'STOCKS'),
      fno: scoped.filter((i) => i.assetClass === 'FNO'),
      commFx: scoped.filter((i) => i.assetClass === 'COMMODITIES' || i.assetClass === 'CURRENCY'),
      all: scoped,
    };
  }, [instruments, segmentFilter]);

  const handleSegmentChange = (seg: SegmentFilter) => {
    setSegmentFilter(seg);
    const matchesCurrent =
      seg === 'ALL' ||
      (seg === 'COMMODITIES_FX'
        ? activeInst.assetClass === 'COMMODITIES' || activeInst.assetClass === 'CURRENCY'
        : activeInst.assetClass === seg);
    if (!matchesCurrent) {
      const firstMatch = instruments.find((i) =>
        seg === 'COMMODITIES_FX'
          ? i.assetClass === 'COMMODITIES' || i.assetClass === 'CURRENCY'
          : i.assetClass === seg
      );
      if (firstMatch) {
        setForm((prev) => ({ ...prev, symbol: firstMatch.symbol }));
      }
    }
  };

  return (
    <div className="space-y-4">
      {/* Configuration Panel */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Historical Strategy Backtester — Indices &amp; Stocks Options (CE / PE) + Spot/Futures
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Simulate automated CE &amp; PE options or spot/futures execution across every Indian Index &amp; Stock over live exchange OHLCV bars.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDeploy}
              disabled={!result}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Deploy to Live Algo
            </button>
            <button
              type="button"
              onClick={() => runBacktest(form)}
              disabled={running}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {running ? 'Running Backtest...' : 'Run Backtest'}
            </button>
          </div>
        </div>

        {/* Quick Segment Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
              Universe:
            </span>
            {(
              [
                ['ALL', `All (${instruments.length})`],
                ['INDICES', 'Every Index Options'],
                ['STOCKS', 'Every Stock Options'],
                ['FNO', 'Futures'],
                ['COMMODITIES_FX', 'MCX & FX'],
              ] as [SegmentFilter, string][]
            ).map(([seg, label]) => (
              <button
                key={seg}
                type="button"
                onClick={() => handleSegmentChange(seg)}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                  segmentFilter === seg
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            Selected: <span className="font-semibold text-slate-900 dark:text-white">{activeInst.symbol}</span> · Lot{' '}
            <span className="font-semibold text-blue-600 dark:text-blue-400">{activeInst.lotSize ?? 1}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-1">
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Symbol</label>
            <select
              value={form.symbol}
              onChange={(e) => setForm({ ...form, symbol: e.target.value, selectedStrike: null })}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-medium rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              {filteredGroups.indices.length > 0 && (
                <optgroup label="Indian Indices (Options CE/PE)">
                  {filteredGroups.indices.map((inst) => (
                    <option key={inst.symbol} value={inst.symbol}>
                      {inst.symbol} · {inst.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {filteredGroups.stocks.length > 0 && (
                <optgroup label="NSE Stocks (Options CE/PE & Cash)">
                  {filteredGroups.stocks.map((inst) => (
                    <option key={inst.symbol} value={inst.symbol}>
                      {inst.symbol} · {inst.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {filteredGroups.fno.length > 0 && (
                <optgroup label="Futures Contracts">
                  {filteredGroups.fno.map((inst) => (
                    <option key={inst.symbol} value={inst.symbol}>
                      {inst.symbol} ({inst.exchange})
                    </option>
                  ))}
                </optgroup>
              )}
              {filteredGroups.commFx.length > 0 && (
                <optgroup label="Commodities & Currency">
                  {filteredGroups.commFx.map((inst) => (
                    <option key={inst.symbol} value={inst.symbol}>
                      {inst.symbol} ({inst.assetClass})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Strategy Model</label>
            <select
              value={form.strategyType}
              onChange={(e) => setForm({ ...form, strategyType: e.target.value as StrategyType })}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-medium rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              {Object.entries(STRATEGY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Trade Execution Mode</label>
            <select
              value={form.tradeMode ?? 'OPTIONS_AUTO_CE_PE'}
              onChange={(e) => {
                const nextMode = e.target.value as BacktestTradeMode;
                setForm({
                  ...form,
                  tradeMode: nextMode,
                  optionPayoffStrategy:
                    nextMode === 'SPOT_FUTURES'
                      ? null
                      : nextMode === 'OPTIONS_MULTI_LEG' && !form.optionPayoffStrategy
                      ? 'BULL_CALL_SPREAD'
                      : form.optionPayoffStrategy,
                });
              }}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-semibold rounded-lg bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200"
            >
              {Object.entries(TRADE_MODE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Options Payoff Strategy ({OPTION_PAYOFF_STRATEGIES.length})
            </label>
            <select
              value={form.optionPayoffStrategy ?? ''}
              disabled={!isOptionsMode}
              onChange={(e) => {
                const val = (e.target.value || null) as OptionPayoffStrategyId | null;
                setForm({
                  ...form,
                  optionPayoffStrategy: val,
                  tradeMode: val ? 'OPTIONS_MULTI_LEG' : 'OPTIONS_AUTO_CE_PE',
                });
              }}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-semibold rounded-lg bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 disabled:opacity-45"
            >
              <option value="">Single-Leg Auto (CE / PE)</option>
              {OPTION_PAYOFF_CATEGORIES.map((cat) => (
                <optgroup
                  key={cat.id}
                  label={`${cat.label} (${OPTION_PAYOFF_STRATEGIES.filter((s) => s.category === cat.id).length})`}
                >
                  {OPTION_PAYOFF_STRATEGIES.filter((s) => s.category === cat.id).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Option Strike Price ({strikeOptions.length})
            </label>
            <select
              value={form.selectedStrike ? String(form.selectedStrike) : ''}
              disabled={!isOptionsMode}
              onChange={(e) =>
                setForm({
                  ...form,
                  selectedStrike: e.target.value ? Number(e.target.value) : null,
                })
              }
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-mono font-semibold rounded-lg bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 disabled:opacity-45"
            >
              <option value="">
                {strikesLoading
                  ? `Loading ${activeInst.symbol} strikes...`
                  : `Auto (${form.strikeSelection ?? 'ATM'} Dynamic)`}
              </option>
              {strikeOptions.map((st) => (
                <option key={st.strike} value={String(st.strike)}>
                  {st.strike.toLocaleString('en-IN')}
                  {st.isATM ? ' (ATM)' : ''}
                  {st.callLtp !== undefined && st.putLtp !== undefined
                    ? ` · CE ₹${st.callLtp.toFixed(1)} | PE ₹${st.putLtp.toFixed(1)}`
                    : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              {form.selectedStrike ? 'Offset (Fixed Strike)' : 'Dynamic Strike Offset'}
            </label>
            <select
              value={form.strikeSelection ?? 'ATM'}
              disabled={!isOptionsMode || Boolean(form.selectedStrike)}
              onChange={(e) =>
                setForm({ ...form, strikeSelection: e.target.value as BacktestStrikeSelection })
              }
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 disabled:opacity-45"
            >
              <option value="ATM">ATM (At-The-Money)</option>
              <option value="ITM_1">1 ITM (In-The-Money)</option>
              <option value="ITM_2">2 ITM (Deep ITM)</option>
              <option value="OTM_1">1 OTM (Out-Of-Money)</option>
              <option value="OTM_2">2 OTM (Far OTM)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Expiry Cycle</label>
            <select
              value={form.expiryKind ?? 'WEEKLY'}
              disabled={!isOptionsMode}
              onChange={(e) =>
                setForm({ ...form, expiryKind: e.target.value as 'WEEKLY' | 'MONTHLY' })
              }
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-medium rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 disabled:opacity-45"
            >
              <option value="WEEKLY">Weekly Expiry</option>
              <option value="MONTHLY">Monthly Expiry</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1 truncate">
              Lots / Trade (×{activeInst.lotSize ?? 1} qty)
            </label>
            <input
              type="number"
              min={1}
              max={100}
              disabled={!isOptionsMode}
              value={form.lotsPerTrade ?? 1}
              onChange={(e) =>
                setForm({ ...form, lotsPerTrade: Math.max(1, Number(e.target.value) || 1) })
              }
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 disabled:opacity-45"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Timeframe</label>
            <select
              value={form.timeframe}
              onChange={(e) => setForm({ ...form, timeframe: e.target.value as Timeframe })}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              {ALL_TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Historical Bars</label>
            <input
              type="number"
              min={80}
              max={500}
              value={form.barsCount}
              onChange={(e) => setForm({ ...form, barsCount: Number(e.target.value) || 200 })}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1 truncate">
              Capital (₹ · {formatCurrencyValue(form.initialCapitalUSD, currency)})
            </label>
            <input
              type="number"
              min={100000}
              step={500000}
              value={capitalInput}
              onChange={(e) => {
                const raw = e.target.value;
                setCapitalInput(raw);
                const parsed = Number(raw);
                if (Number.isFinite(parsed) && parsed > 0) {
                  setForm({
                    ...form,
                    initialCapitalUSD: Math.max(1000, Math.round(parsed / CURRENCIES.INR.rateFromUSD)),
                  });
                }
              }}
              onBlur={() => {
                const clamped = Math.max(100_000, Number(capitalInput) || 10_000_000);
                setCapitalInput(String(clamped));
                setForm({
                  ...form,
                  initialCapitalUSD: Math.max(1000, Math.round(clamped / CURRENCIES.INR.rateFromUSD)),
                });
              }}
              className="w-full px-2.5 py-1.5 text-xs leading-4 font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Alloc / Trade (%)</label>
            <input
              type="number"
              min={5}
              max={100}
              value={form.positionSizePct}
              onChange={(e) => setForm({ ...form, positionSizePct: Number(e.target.value) || 35 })}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Stop Loss (%)</label>
            <input
              type="number"
              step={0.1}
              min={0.2}
              max={20}
              value={form.stopLossPct}
              onChange={(e) => setForm({ ...form, stopLossPct: Number(e.target.value) || 0.75 })}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Take Profit (%)</label>
            <input
              type="number"
              step={0.1}
              min={0.4}
              max={50}
              value={form.takeProfitPct}
              onChange={(e) => setForm({ ...form, takeProfitPct: Number(e.target.value) || 2.5 })}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Trailing Lock (%)</label>
            <input
              type="number"
              step={0.05}
              min={0.1}
              max={15}
              value={form.trailingStopPct}
              onChange={(e) => setForm({ ...form, trailingStopPct: Number(e.target.value) || 0.45 })}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Slippage (bps)</label>
            <input
              type="number"
              min={0}
              max={50}
              value={form.slippageBps}
              onChange={(e) => setForm({ ...form, slippageBps: Number(e.target.value) || 0 })}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Brokerage ₹20/ord + Extra (bps)
            </label>
            <input
              type="number"
              min={0}
              max={50}
              value={form.commissionBps}
              onChange={(e) => setForm({ ...form, commissionBps: Number(e.target.value) || 0 })}
              className="w-full h-8 px-2.5 py-0 text-xs leading-normal font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.profitLockEnabled}
                onChange={(e) => setForm({ ...form, profitLockEnabled: e.target.checked })}
                className="rounded border-slate-300 dark:border-slate-700 accent-blue-600"
              />
              <span>Trailing Profit-Lock Guard</span>
            </label>
          </div>
        </div>

        {/* Visual 36 Options Payoff Strategy Cards Selector */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Strategy Payoff Symbols (36 Multi-Leg Templates · Bullish / Bearish / Neutral / Others)
              </span>
              {form.optionPayoffStrategy && OPTION_PAYOFF_STRATEGY_MAP[form.optionPayoffStrategy] && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <StrategyPayoffThumbnail
                    strategy={OPTION_PAYOFF_STRATEGY_MAP[form.optionPayoffStrategy]}
                    className="w-6 h-4"
                  />
                  <span>{OPTION_PAYOFF_STRATEGY_MAP[form.optionPayoffStrategy].name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        optionPayoffStrategy: null,
                        tradeMode: 'OPTIONS_AUTO_CE_PE',
                      })
                    }
                    className="ml-1 text-[10px] underline hover:opacity-80"
                  >
                    Reset
                  </button>
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowStrategySymbols((v) => !v)}
              className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              {showStrategySymbols ? 'Hide Strategy Symbols' : 'Browse All 36 Strategy Symbols'}
            </button>
          </div>

          {showStrategySymbols && (
            <StrategyPayoffGallery
              compact
              selectedStrategyId={form.optionPayoffStrategy ?? null}
              onSelectStrategy={(strat) => {
                const updated: BacktestRequest = {
                  ...form,
                  optionPayoffStrategy: strat.id,
                  tradeMode: 'OPTIONS_MULTI_LEG',
                };
                setForm(updated);
                runBacktest(updated);
              }}
            />
          )}
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}

      {deployedMsg && (
        <div className="px-4 py-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-700 dark:text-emerald-300">
          {deployedMsg}
        </div>
      )}

      {/* Quant Performance Metrics */}
      {result && (
        <>
          {result.tradeModeSummary && (
            <div className="px-4 py-2.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-blue-600/15 text-blue-700 dark:text-blue-300 font-semibold">
                  {result.tradeModeSummary.optionPayoffStrategy &&
                  OPTION_PAYOFF_STRATEGY_MAP[result.tradeModeSummary.optionPayoffStrategy]
                    ? OPTION_PAYOFF_STRATEGY_MAP[result.tradeModeSummary.optionPayoffStrategy].name
                    : TRADE_MODE_LABELS[result.tradeModeSummary.tradeMode]}
                </span>
                {result.tradeModeSummary.isOptions && (
                  <>
                    <span className="font-mono text-slate-600 dark:text-slate-300">
                      Strike:{' '}
                      <strong>
                        {result.tradeModeSummary.selectedStrike
                          ? `${result.tradeModeSummary.selectedStrike.toLocaleString('en-IN')} (Selected)`
                          : `${result.tradeModeSummary.strikeSelection} (Dynamic)`}
                      </strong>{' '}
                      · {result.tradeModeSummary.expiryKind} · Lot Size{' '}
                      {result.tradeModeSummary.lotSize}
                    </span>
                    <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                      {result.tradeModeSummary.ceTrades} CE
                    </span>
                    <span className="text-slate-400">/</span>
                    <span className="font-mono text-rose-600 dark:text-rose-400 font-semibold">
                      {result.tradeModeSummary.peTrades} PE
                    </span>
                  </>
                )}
                {activeInst.assetClass === 'INDICES' &&
                  !result.tradeModeSummary.isOptions && (
                    <span className="text-amber-600 dark:text-amber-400">
                      SEBI Note: Spot indices trade in live markets via Index Futures or CE/PE Options.
                    </span>
                  )}
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Data:{' '}
                {result.tradeModeSummary.dataSource === 'LIVE_EXCHANGE_HISTORY'
                  ? 'Live Exchange OHLCV History'
                  : 'Historical Model Series'}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">Net Profit</div>
              <div
                className={`text-sm font-mono tabular-nums font-semibold mt-1 ${
                  result.metrics.netProfitUSD >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {result.metrics.netProfitUSD >= 0 ? '+' : ''}
                {formatCurrencyValue(result.metrics.netProfitUSD, currency)}
              </div>
            </div>
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">Net Return</div>
              <div
                className={`text-sm font-mono tabular-nums font-semibold mt-1 ${
                  result.metrics.netReturnPct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {result.metrics.netReturnPct >= 0 ? '+' : ''}
                {result.metrics.netReturnPct.toFixed(2)}%
              </div>
            </div>
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-1">
                {result.metrics.winRatePct.toFixed(1)}%
              </div>
            </div>
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">Profit Factor</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-1">
                {result.metrics.profitFactor.toFixed(2)}
              </div>
            </div>
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">Sharpe Ratio</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400 mt-1">
                {result.metrics.sharpeRatio.toFixed(2)}
              </div>
            </div>
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">Sortino Ratio</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-1">
                {result.metrics.sortinoRatio.toFixed(2)}
              </div>
            </div>
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">Max Drawdown</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400 mt-1">
                -{result.metrics.maxDrawdownPct.toFixed(2)}%
              </div>
            </div>
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">Total Trades</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-1">
                {result.metrics.totalTrades} ({result.metrics.winningTrades}W/{result.metrics.losingTrades}L)
              </div>
            </div>
          </div>

          <EquityCurveChart
            points={result.equityCurve}
            currency={currency}
            onOpenFullScreen={
              onOpenEquityFullScreen
                ? () =>
                    onOpenEquityFullScreen(
                      result.equityCurve,
                      `${form.symbol} · ${STRATEGY_LABELS[form.strategyType]} Equity Curve`
                    )
                : undefined
            }
          />

          {/* Historical Backtest Trade Ledger */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Simulated Historical Trade Executions ({result.trades.length})
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Expectancy: {formatCurrencyValue(result.metrics.expectancyUSD, currency)} / trade
              </span>
            </div>
            {result.trades.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No signals triggered in this bar window. Try increasing historical bars or loosening entry thresholds.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3 text-left font-medium">#</th>
                      <th className="py-2 px-3 text-left font-medium">Contract / Side</th>
                      <th className="py-2 px-3 text-left font-medium">Entry Time</th>
                      <th className="py-2 px-3 text-left font-medium">Exit Time</th>
                      <th className="py-2 px-3 text-right font-medium">Spot In → Out</th>
                      <th className="py-2 px-3 text-right font-medium">Entry → Exit</th>
                      <th className="py-2 px-3 text-right font-medium">Lots (Qty)</th>
                      <th className="py-2 px-3 text-right font-medium">IV %</th>
                      <th className="py-2 px-3 text-right font-medium">Fees</th>
                      <th className="py-2 px-3 text-right font-medium">Net P&L</th>
                      <th className="py-2 px-3 text-right font-medium">Exit Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                    {result.trades.map((tr) => (
                      <tr key={tr.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2 px-3 text-slate-500">{tr.id}</td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {tr.contractSymbol ? (
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  tr.optionType === 'CE'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                }`}
                              >
                                {tr.optionType}
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {tr.contractSymbol}
                              </span>
                            </div>
                          ) : (
                            <span
                              className={`font-semibold ${
                                tr.side === 'LONG'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {tr.side}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {new Date(tr.entryTime * 1000).toLocaleString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {new Date(tr.exitTime * 1000).toLocaleString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {tr.underlyingEntryPrice !== undefined && tr.underlyingExitPrice !== undefined
                            ? `${formatNativePrice(
                                tr.underlyingEntryPrice,
                                activeInst.nativeCurrency
                              )} → ${formatNativePrice(
                                tr.underlyingExitPrice,
                                activeInst.nativeCurrency
                              )}`
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {formatNativePrice(tr.entryPrice, activeInst.nativeCurrency)} →{' '}
                          {formatNativePrice(tr.exitPrice, activeInst.nativeCurrency)}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {tr.lots ? `${tr.lots}L (${tr.quantity})` : tr.quantity}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400">
                          {tr.ivPct !== undefined ? `${tr.ivPct.toFixed(1)}%` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-500 whitespace-nowrap">
                          {formatCurrencyValue(tr.feesUSD, currency)}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-semibold whitespace-nowrap ${
                            tr.netPnlUSD >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {tr.netPnlUSD >= 0 ? '+' : ''}
                          {formatCurrencyValue(tr.netPnlUSD, currency)} ({tr.returnPct >= 0 ? '+' : ''}
                          {tr.returnPct}%)
                        </td>
                        <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400 font-sans whitespace-nowrap">
                          {tr.exitReason.replace('_', ' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
